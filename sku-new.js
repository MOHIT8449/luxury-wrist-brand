/* LUXURY WRIST BRAND ERP — New SKU: Admin / Sales Head press OK (Mohit, 29 Dec 2026; lwb_sku_new_ok_setup.sql)
   The bell (erp-operations-notifications.js) calls check() once per page and again when a SKU_NEW bell comes.
   OK only records "I have seen it": the SKU is live from the moment it is saved. No siren.
     LWBSkuNew.check(db, {force})   -> popup with the SKUs waiting for my OK (Later = asks again after 15 minutes)
     LWBSkuNew.history(db)          -> new SKUs of the last 90 days: who added, who pressed OK and when */
(function(){
  "use strict";
  if(window.LWBSkuNew)return;
  const SNOOZE="lwbSkuNewLater";
  const esc=v=>String(v==null?"":v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const when=v=>{const d=new Date(v),o={timeZone:"Asia/Kolkata"};return d.toLocaleDateString("en-IN",{...o,day:"2-digit",month:"short"})+", "+d.toLocaleTimeString("en-IN",{...o,hour:"numeric",minute:"2-digit"})};
  const toast=(t,k)=>{try{window.ERPShell&&ERPShell.toast&&ERPShell.toast(t,k)}catch(e){}};
  const CSS=`
.skn{position:fixed;inset:0;z-index:4600;background:rgba(16,41,71,.5);display:grid;place-items:center;padding:12px;font:14px/1.4 var(--erp-font,"Segoe UI",Roboto,Arial,sans-serif);color:#1b2f4b}
.skn *{box-sizing:border-box}
.skn-box{width:min(520px,100%);max-height:min(88vh,680px);display:flex;flex-direction:column;background:#fff;border-radius:12px;box-shadow:0 24px 60px rgba(16,41,71,.3);overflow:hidden}
.skn-h{display:flex;gap:8px;align-items:flex-start;padding:14px 16px 10px}
.skn-h h3{margin:0;font-size:17px;line-height:1.25}.skn-h small{display:block;color:#6b7785;font-size:12.5px;margin-top:2px}
.skn-h button{margin-left:auto;flex:none;border:0!important;background:none!important;font-size:20px;line-height:1;padding:2px 4px;cursor:pointer;color:#6b7785!important;min-height:0}
.skn-l{overflow-y:auto;padding:0 16px;flex:1;min-height:0}
.skn-i{display:flex;gap:10px;align-items:center;padding:10px 0;border-top:1px solid #eef1f4}
.skn-i>div{flex:1;min-width:0}.skn-i b{display:block;font-size:14.5px;overflow-wrap:anywhere}
.skn-i small{display:block;color:#6b7785;font-size:12.5px;overflow-wrap:anywhere}.skn-i small.w{color:#a35a00;font-weight:600}
.skn-o{display:flex;flex-wrap:wrap;gap:4px 6px;margin-top:4px}
.skn-o span{font-size:12px;border-radius:6px;padding:2px 7px;background:#fff3e0;color:#a35a00;font-weight:600}.skn-o span.y{background:#e6f6ec;color:#0f7a43}
.skn .skn-ok{flex:none;height:38px;padding:0 14px!important;border:0!important;border-radius:8px!important;background:#1b7f3b!important;color:#fff!important;font:inherit;font-weight:700;cursor:pointer;white-space:nowrap}
.skn .skn-ok:disabled{opacity:.6}
.skn-f{display:flex;gap:8px;padding:12px 16px;border-top:1px solid #eef1f4}
.skn-f button{flex:1}.skn .skn-lt{height:38px;border:1px solid #cfd6de!important;border-radius:8px!important;background:#fff!important;color:#1b2f4b!important;font:inherit;font-weight:600;cursor:pointer;white-space:nowrap}
.skn-e{color:#b42318;font-size:12.5px;padding:0 16px}.skn-e:empty{display:none}
.skn-n{color:#6b7785;text-align:center;padding:22px 0}`;
  let box=null,busy=false;
  function shell(html,label){
    if(!document.getElementById("skn-css")){const s=document.createElement("style");s.id="skn-css";s.textContent=CSS;document.head.appendChild(s)}
    close();box=document.createElement("div");box.className="skn";box.setAttribute("role","dialog");box.setAttribute("aria-modal","true");box.setAttribute("aria-label",label);
    box.innerHTML='<div class="skn-box">'+html+"</div>";document.body.appendChild(box);return box;
  }
  function close(){if(box){box.remove();box=null}}
  const unit=x=>x.unit==="BOX"?"IC":"case";
  const facts=x=>[x.brand||"No brand",x.category,x.pcs?x.pcs+" pcs / "+unit(x):"",Number(x.mrp)>0?"MRP ₹"+Number(x.mrp).toLocaleString("en-IN"):"",x.active===false?"Inactive":""].filter(Boolean).join(" · ");
  async function check(db,o){
    o=o||{};
    if(box||busy)return;
    if(!o.force){try{if(Date.now()<Number(localStorage.getItem(SNOOZE)||0))return}catch(e){}}
    busy=true;let r;try{r=await db.rpc("lwb_sku_new_pending")}catch(e){r={error:e}}finally{busy=false}
    if(r.error){if(o.force)toast("New SKUs could not be loaded: "+(r.error.message||r.error),"error");return}
    const list=r.data||[];
    if(!list.length){if(o.force)history(db);return}
    // Never on top of another popup the person is working in: it comes on the next page.
    if(!o.force&&document.querySelector('.pd-back,.lsr,.mp-modal:not([hidden]),.lwb-op-panel:not([hidden])'))return;
    draw(db,list,o);
  }
  function draw(db,list,o){
    const n=list.length;
    shell('<div class="skn-h"><div><h3>'+(n>1?n+" new SKUs added":"New SKU added")+'</h3><small>Already in use. OK only records that you have seen it.</small></div></div><div class="skn-l">'+
      list.map(x=>'<div class="skn-i"><div><b>'+esc(x.sku)+"</b><small>"+esc(facts(x))+"</small>"+
        (x.pack?"<small>Rate pack: "+esc(x.pack)+"</small>":'<small class="w">No rate pack yet</small>')+
        "<small>Added by "+esc(x.by)+" · "+esc(when(x.at))+"</small></div>"+(n>1?'<button type="button" class="skn-ok" data-ok="'+esc(x.id)+'">✓ OK</button>':"")+"</div>").join("")+
      '</div><div class="skn-e" role="alert"></div><div class="skn-f"><button type="button" class="skn-lt" data-later>Later</button><button type="button" class="skn-ok" data-all>✓ '+(n>1?"OK, seen all "+n:"OK, seen")+"</button></div>","New SKU added");
    box.addEventListener("click",async e=>{
      const b=e.target.closest("button");if(!b)return;
      if("later" in b.dataset){try{localStorage.setItem(SNOOZE,String(Date.now()+15*60e3))}catch(er){}close();return}
      const ids="all" in b.dataset?list.map(x=>x.id):[b.dataset.ok],mine=box;
      mine.querySelectorAll("button").forEach(x=>x.disabled=true);
      let r;try{r=await db.rpc("lwb_sku_new_mark_ok",{p_ids:ids})}catch(er){r={error:er}}
      if(r.error){mine.querySelectorAll("button").forEach(x=>x.disabled=false);mine.querySelector(".skn-e").textContent="OK not saved: "+(r.error.message||r.error);return}
      const left=list.filter(x=>!ids.includes(x.id));
      if(left.length)draw(db,left,o);else{close();toast("OK saved.","success")}
      o.onDone&&o.onDone();
    });
  }
  async function history(db){
    const r=await db.rpc("lwb_sku_new_list",{p_days:90});
    if(r.error){toast("New SKUs could not be loaded: "+r.error.message,"error");return}
    const l=r.data||[];
    shell('<div class="skn-h"><div><h3>New SKUs</h3><small>Last 90 days. OK = seen by Admin / Sales Head.</small></div><button type="button" aria-label="Close" data-x>✕</button></div><div class="skn-l">'+
      (l.length?l.map(x=>'<div class="skn-i"><div><b>'+esc(x.sku)+"</b><small>"+esc([x.brand,x.category].filter(Boolean).join(" · "))+(x.brand||x.category?" · ":"")+"Added by "+esc(x.by)+" · "+esc(when(x.at))+'</small><div class="skn-o">'+
        x.oks.map(k=>'<span class="'+(k.ok_at?"y":"")+'">'+(k.ok_at?"✓ "+esc(k.name)+" · "+esc(when(k.ok_at)):esc(k.name)+" · waiting")+"</span>").join("")+"</div></div></div>").join(""):'<div class="skn-n">No new SKU in the last 90 days.</div>')+"</div>","New SKUs");
    if(l.some(x=>x.oks.some(k=>k.me&&!k.ok_at)))box.querySelector(".skn-box").insertAdjacentHTML("beforeend",'<div class="skn-f"><button type="button" class="skn-ok" data-p>Give my OK</button></div>');
    box.addEventListener("click",e=>{if(e.target===box||e.target.closest("[data-x]"))close();else if(e.target.closest("[data-p]")){close();check(db,{force:true})}});
  }
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&box&&box.querySelector("[data-x]"))close()});
  window.LWBSkuNew={check,history};
})();
