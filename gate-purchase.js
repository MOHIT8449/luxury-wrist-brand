/* Purchase vehicles that came at the gate and whose purchase bill is still to be made (Mohit, 28 Dec 2026).
   The gate person writes them with "+ Add purchase" on the Dashboard (gate-dash.js). Used by New Purchase
   (goods-inward.html) and the Purchase List (purchase-register.html). Database: lwb_gate_purchase_in_setup.sql.
     const g=LWBGatePurchase.mount({client,mount,canMake,onPick})
     await g.load() -> rows    g.open() the list    g.rows()    g.picked(id) marks the one being entered */
(function(){
  "use strict";
  const esc=v=>String(v==null?"":v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const IST={timeZone:"Asia/Kolkata"};
  const when=x=>{const d=new Date(x.at),day=o=>o.toLocaleDateString("en-GB",{...IST,day:"2-digit",month:"short"}),t=d.toLocaleTimeString("en-IN",{...IST,hour:"numeric",minute:"2-digit"}).toUpperCase();
    return (day(d)===day(new Date())?"Today":day(d))+" "+t};
  const veh=v=>window.LWBVeh?window.LWBVeh.fmt(v):v;
  const CSS=`
.gpb{display:flex;align-items:center;gap:6px 10px;flex-wrap:wrap;background:#fff4d6;border:1px solid #f0cf7a;border-left:5px solid #e09b00;border-radius:8px;padding:8px 10px;margin:0 0 12px;font-size:14px;color:#4d3800}
.gpb b.n{font-size:20px;color:#b45309;line-height:1}.gpb .t{flex:1 1 130px;min-width:0;font-weight:700}.gpb .t small{display:block;font-weight:400;color:#7a6431;font-size:12.5px}
.gpb button{height:36px;padding:0 14px;border:0;border-radius:7px;background:#b45309;color:#fff;font:inherit;font-weight:700;cursor:pointer;white-space:nowrap;width:auto;margin:0}
.gpd{border:0;border-radius:12px;padding:0;width:min(640px,calc(100vw - 20px));max-height:86vh;box-shadow:0 16px 44px rgba(0,0,0,.3);color:#1b2733}
.gpd::backdrop{background:rgba(10,25,45,.5)}
.gpd header,.gpd .gph{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid #e3e7ec;position:sticky;top:0;background:#fff;z-index:1}
.gpd h2{margin:0;font-size:17px;flex:1;color:#1b2733}.gpd h2 small{display:block;font-size:12.5px;font-weight:400;color:#64748b}
.gpd .x{width:36px;height:36px;padding:0;border:1px solid #d5dbe2;border-radius:8px;background:#fff;color:#334155;font-size:16px;cursor:pointer;margin:0}
.gpr{display:flex;align-items:center;gap:10px;padding:10px 14px;border-bottom:1px solid #eef1f4}
.gpr .m{flex:1;min-width:0;font-size:13px;color:#64748b;overflow-wrap:anywhere}.gpr .m b{display:block;font-size:16px;color:#0f2a47}.gpr .m .i{color:#b45309;font-weight:700;font-size:14px}
.gpr.on{background:#eefbf1}
.gpr button{height:38px;padding:0 14px;border-radius:7px;font:inherit;font-weight:700;cursor:pointer;white-space:nowrap;width:auto;margin:0;border:0;background:#0f7a3d;color:#fff}
.gpr button.d{background:#fff;color:#64748b;border:1px solid #d5dbe2;font-weight:500;padding:0 10px;font-size:13px}
.gpe{padding:22px 14px;text-align:center;color:#64748b}
@media(max-width:480px){.gpb button{padding:0 10px}.gpr{gap:6px;padding:10px}.gpr button{padding:0 11px}.gpr button.d{padding:0 8px}}`;
  function mount({client,mount,canMake,onPick}){
    if(!document.getElementById("gpCss")){const s=document.createElement("style");s.id="gpCss";s.textContent=CSS;document.head.append(s)}
    let R=[],on=null,dlg=null;
    const s=n=>n+" vehicle"+(n===1?"":"s");
    function bar(){
      if(!R.length){mount.replaceChildren();return}
      const x=R.find(r=>r.id===on);
      mount.innerHTML='<div class="gpb" role="status"><span aria-hidden="true">🚛</span><b class="n">'+R.length+'</b><span class="t">vehicle'+(R.length===1?"":"s")+' came, purchase bill to make<small>'+
        (x?"Now entering: "+esc(x.inv)+" · "+esc(veh(x.veh)):canMake?"Pick one: invoice, vehicle and driver fill by themselves":"Added at the gate. Sales Head or Admin makes the bill")+
        '</small></span><button type="button">'+(canMake?"Pick vehicle":"See list")+"</button></div>";
      mount.querySelector("button").onclick=open;
    }
    function list(){
      dlg.innerHTML='<div class="gph"><h2>'+s(R.length)+" · purchase bill to make<small>"+(canMake?"Added at the gate. Press Make bill: the details fill by themselves":"Added at the gate")+'</small></h2><button type="button" class="x" aria-label="Close">✕</button></div>'+
        (R.length?R.map(r=>'<div class="gpr'+(r.id===on?" on":"")+'"><div class="m"><b>'+esc(veh(r.veh))+'</b><span class="i">Invoice '+esc(r.inv)+"</span><br>"+
          esc([r.driver,r.mobile].filter(Boolean).join(" · ")||"No driver details")+"<br>"+esc(when(r))+(r.by?" · by "+esc(r.by):"")+"</div>"+
          (canMake?'<button type="button" class="d" data-gpd="'+Number(r.id)+'" title="Its bill is already in the Purchase List under another invoice number">Already made</button><button type="button" data-gpm="'+Number(r.id)+'">Make bill</button>':"")+"</div>").join("")
        :'<div class="gpe">All purchase bills are made. ✓</div>');
    }
    function open(){
      if(!dlg){dlg=document.createElement("dialog");dlg.className="gpd";dlg.setAttribute("aria-label","Purchase bills to make");document.body.append(dlg);
        dlg.addEventListener("click",async e=>{
          const b=e.target.closest("button");if(e.target===dlg||b&&b.classList.contains("x"))return dlg.close();if(!b)return;
          const r=R.find(x=>String(x.id)===(b.dataset.gpm||b.dataset.gpd));if(!r)return;
          if(b.dataset.gpm){dlg.close();return onPick(r)}
          if(b.dataset.sure!=="1"){b.dataset.sure="1";b.textContent="Sure?";return}   // second tap takes it off the list
          b.disabled=true;const q=await client.rpc("lwb_gate_purchase_in_done",{p_id:r.id});
          if(q.error){b.disabled=false;b.textContent="Not saved, retry";b.title=q.error.message;return}
          await load();list();
        })}
      list();if(!dlg.open)dlg.showModal();
    }
    async function load(){
      const q=await client.rpc("lwb_gate_purchase_pending");
      R=q.error||!Array.isArray(q.data)?[]:q.data;bar();return R;
    }
    return {load,open,rows:()=>R,picked:id=>{on=id;bar()}};
  }
  window.LWBGatePurchase={mount};
})();
