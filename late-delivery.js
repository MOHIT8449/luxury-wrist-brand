/* Late delivery update (Mohit, 27 Dec 2026). Admin / Sales Head only. Needs lwb_late_delivery_ask_setup.sql.
   A PO that left the godown is delivered the same day. Still open after the time limit (8 PM) -> its Sales Head gets
   this popup and says what happened. "Delivered" goes to Admin, who confirms it here; only then is the PO Delivered.
   Shown 8 AM - 10 PM IST, "Later" = 15 minutes. LWBLateDelivery.open() or ?late=1 (the task's Open button) opens it any time. */
(function(){
  if(window.LWBLateDelivery)return;
  const KEY="lwbLateDlvAt",GAP=15*60e3,POLL=5*60e3;
  const OTHER=".gdn-bd,.plc-bd,.rrk-bd,.lra-ov,.lsr,.lwb-wn,.erp-dlg,dialog[open]"; // one popup at a time
  const ANS=[["DELIVERED","✓ Delivered"],["ON_WAY","On the way"],["SHOP_CLOSED","Shop closed"],["COMING_BACK","Coming back"],["NOT_SENT","Not sent yet"]];
  const NAME={DELIVERED:"Delivered",ON_WAY:"On the way",SHOP_CLOSED:"Shop closed",COMING_BACK:"Coming back",NOT_SENT:"Not sent yet"};
  const esc=t=>String(t==null?"":t).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const css=`.ldl-bd{position:fixed;inset:0;background:rgba(16,41,71,.45);z-index:9996;display:flex;align-items:center;justify-content:center;padding:10px}
.ldl{background:#fff;border-radius:12px;width:min(620px,100%);max-height:calc(100dvh - 20px);display:flex;flex-direction:column;overflow:hidden;box-shadow:0 18px 50px rgba(0,0,0,.3);font:14px/1.4 var(--erp-font,"Segoe UI",Roboto,Arial,sans-serif);color:#1b2f4b;border-top:5px solid #c8102e}
.ldl *{box-sizing:border-box}.ldl-h{padding:11px 14px 8px;border-bottom:1px solid #e3e7ec}.ldl-h h3{margin:0;font-size:16.5px;display:flex;gap:8px;align-items:center}.ldl-h h3 span{margin-left:auto;background:#fdecef;color:#9e1528;border-radius:999px;font-size:12px;padding:2px 9px;font-weight:800;white-space:nowrap}
.ldl-h p{margin:3px 0 0;color:#5b6875;font-size:13px}
.ldl-l{overflow:auto;overscroll-behavior:contain;padding:8px 14px;flex:1;min-height:0}.ldl-l h4{margin:6px 0;font-size:13px;color:#5b6875}
.ldl-c{border:1px solid #d9e0e7;border-radius:10px;padding:8px 10px;margin-bottom:8px}.ldl-c.on{border-color:#13824a;background:#f6fcf8}
.ldl-t{display:flex;gap:8px;align-items:baseline}.ldl-t b{overflow-wrap:anywhere}.ldl-t em{margin-left:auto;font-style:normal;font-weight:800;color:#c8102e;font-size:12.5px;white-space:nowrap}
.ldl-m{color:#5b6875;font-size:12.5px;margin:1px 0 7px;overflow-wrap:anywhere}.ldl-m a{color:#1a5fb4;font-weight:700;text-decoration:none;white-space:nowrap}
.ldl-w{background:#fff2dc;color:#8a5300;border-radius:7px;padding:4px 8px;font-size:12.5px;margin-bottom:7px;overflow-wrap:anywhere}
.ldl-a{display:flex;flex-wrap:wrap;gap:6px}.ldl button{font:inherit;font-weight:700;cursor:pointer;color:#1b2f4b;background:#fff;border:1.5px solid #cfd6de;border-radius:8px;white-space:nowrap}
.ldl-a button{height:36px;padding:0 10px;font-size:13px}.ldl-a button[aria-pressed=true]{border-color:#1a4170;background:#e8f0fb}.ldl-a button[data-v=DELIVERED]{color:#0d6b36}.ldl-a button[data-v=DELIVERED][aria-pressed=true]{border-color:#13824a;background:#13824a;color:#fff}
.ldl-x{display:flex;gap:6px;margin-top:7px;align-items:end}.ldl-x[hidden]{display:none}.ldl-x label{font-size:12px;color:#5b6875;flex:0 0 146px;min-width:0}.ldl-x label+label{flex:1 1 0}
.ldl input{display:block;width:100%;min-width:0;height:36px;border:1.5px solid #d5dce3;border-radius:7px;padding:0 8px;font:inherit;font-size:14px;color:inherit;background:#fff}
.ldl-d{color:#5b6875;font-size:12.5px;padding:3px 0;border-top:1px solid #eef1f4;overflow-wrap:anywhere}
.ldl-e{color:#9e1528;background:#fdecef;padding:7px 14px;font-size:13px}.ldl-e[hidden]{display:none}
.ldl-f{display:flex;gap:6px;padding:9px 14px calc(9px + env(safe-area-inset-bottom));border-top:1px solid #e3e7ec}.ldl-f button{flex:1;height:42px;min-width:0}.ldl .go{background:#13824a;border-color:#13824a;color:#fff}.ldl button:disabled{opacity:.45;cursor:default}
.ldl button:focus-visible,.ldl input:focus-visible{outline:2px solid #1a5fb4;outline-offset:1px}`;
  let DB=null,ROLE_ME="",bd=null,busy=false;
  const ist=(o)=>new Date(Date.now()+(o||0)*864e5).toLocaleDateString("en-CA",{timeZone:"Asia/Kolkata"});
  const hm=()=>new Date().toLocaleTimeString("en-GB",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit",hour12:false});
  const dm=d=>d.slice(8,10)+"/"+d.slice(5,7);
  const when=t=>new Date(t).toLocaleString("en-GB",{timeZone:"Asia/Kolkata",day:"2-digit",month:"2-digit",hour:"numeric",minute:"2-digit",hour12:true}).replace(",","");
  const due=()=>{try{return Date.now()>=Number(localStorage.getItem(KEY)||0)}catch(e){return true}};
  const later=()=>{try{localStorage.setItem(KEY,String(Date.now()+GAP))}catch(e){}};
  const toast=(t,k)=>window.ERPShell&&ERPShell.toast?ERPShell.toast(t,k):alert(t);
  const clean=e=>String(e&&e.message||e).replace(/^.*?ERROR:\s*/,"");
  const close=()=>{if(bd)bd.remove();bd=null};

  async function check(force){
    if(!DB||bd||busy)return;
    const h=Number(hm().slice(0,2));
    if(!force&&(h<8||h>=22||!due()||document.querySelector(OTHER)))return;
    busy=true;
    const {data,error}=await DB.rpc("lwb_late_dlv_board").then(r=>r,e=>({error:e}));
    busy=false;
    if(error||!data){if(force)toast("Could not open the late deliveries. Try again.","error");return}
    if(!data.ask.length&&!data.confirm.length&&!(force&&data.told.length)){if(force)toast("No late delivery is waiting for you.","success");return}
    if(bd||!force&&document.querySelector(OTHER))return;
    show(data);
  }
  function head(r){
    const n=Math.round((Date.parse(ist())-Date.parse(new Date(r.since).toLocaleDateString("en-CA",{timeZone:"Asia/Kolkata"})))/864e5);
    const tel=String(r.driver_mobile||"").replace(/\D/g,"").slice(-10);
    return '<div class="ldl-t"><b>'+esc(r.order_no)+" · "+esc(r.party)+"</b><em>"+(n<1?"Today":n===1?"1 day":n+" days")+'</em></div><div class="ldl-m">'+
      (r.stage==="OUT"?"Out for delivery ":"Loaded ")+esc(when(r.since))+(r.stage==="OUT"?"":", not marked Out")+" · "+esc(r.vehicle_no||"No vehicle no.")+" · "+esc(r.driver_name||"No driver")+
      (tel.length===10?' · <a href="tel:+91'+tel+'">📞 Call driver</a>':"")+"</div>";
  }
  function show(d){
    if(!document.getElementById("ldl-css")){const s=document.createElement("style");s.id="ldl-css";s.textContent=css;document.head.append(s)}
    const n=d.ask.length+d.confirm.length,pick={},next=hm()<d.limit?0:1;
    bd=document.createElement("div");bd.className="ldl-bd";
    bd.innerHTML='<div class="ldl" role="dialog" aria-modal="true" aria-label="Late deliveries"><div class="ldl-h"><h3>🚚 '+(d.ask.length||!d.confirm.length?"Late deliveries":"Confirm delivered")+(n?"<span>"+n+(n===1?" PO":" POs")+"</span>":"")+"</h3><p>"+
      (d.ask.length?"These POs are still open. What happened to each one?":d.confirm.length?"The Sales Head says these are delivered. Confirm to close the PO and free the vehicle.":"Answers already given.")+'</p></div><div class="ldl-l">'+
      (d.confirm.length&&d.ask.length?"<h4>Sales Head says delivered: confirm</h4>":"")+
      d.confirm.map(r=>'<div class="ldl-c" data-u="'+r.upd_id+'">'+head(r)+'<div class="ldl-w">'+esc(r.by_name||"Sales Head")+": delivered on <b>"+dm(r.on_date)+"</b>"+(r.note?" · "+esc(r.note):"")+
        '</div><div class="ldl-a"><button type="button" data-v="DELIVERED" data-ok="1" aria-pressed="false">✓ Confirm delivered</button><button type="button" data-ok="0" aria-pressed="false">Not delivered</button></div></div>').join("")+
      (d.confirm.length&&d.ask.length?"<h4>Your update</h4>":"")+
      d.ask.map((r,i)=>'<div class="ldl-c" data-i="'+i+'">'+head(r)+
        (r.back_note?'<div class="ldl-w">Admin sent it back: '+esc(r.back_note)+"</div>":r.answer?'<div class="ldl-w">Last answer: <b>'+esc(NAME[r.answer])+"</b>"+(r.note?" · "+esc(r.note):"")+"</div>":"")+
        '<div class="ldl-a" role="group" aria-label="'+esc(r.order_no)+'">'+ANS.filter(a=>a[0]!=="NOT_SENT"||r.stage==="LOADED").map(a=>'<button type="button" data-v="'+a[0]+'" aria-pressed="false">'+a[1]+"</button>").join("")+
        '</div><div class="ldl-x" hidden><label><span></span><input type="date"></label><label>Note (optional)<input type="text" maxlength="200" class="nt"></label></div></div>').join("")+
      (d.told.length?"<h4>Already answered</h4>"+d.told.map(r=>'<div class="ldl-d"><b>'+esc(r.order_no)+"</b> · "+esc(r.party)+" · <b>"+esc(NAME[r.answer])+"</b> · "+(r.answer==="DELIVERED"?"waiting for Admin":"asked again "+dm(r.on_date))+" · "+esc(r.by_name||"")+(r.note?" · "+esc(r.note):"")+"</div>").join(""):"")+
      '</div><div class="ldl-e" role="alert" hidden></div><div class="ldl-f">'+(n?'<button type="button" class="go" data-a="go" disabled>Save</button><button type="button" data-a="later">Later (15 min)</button>':'<button type="button" data-a="later">Close</button>')+"</div></div>";
    document.body.append(bd);
    const go=bd.querySelector('[data-a="go"]'),err=bd.querySelector(".ldl-e");
    const count=()=>{const k=bd.querySelectorAll(".ldl-c.on").length;go.disabled=!k;go.textContent=k?"Save "+k+(k===1?" PO":" POs"):"Save"};
    bd.addEventListener("click",e=>{
      const b=e.target.closest("button");if(!b)return;
      if(b.dataset.a==="later"){later();close();return}
      if(b.dataset.a==="go"){save();return}
      const c=b.closest(".ldl-c"),on=b.getAttribute("aria-pressed")!=="true";
      c.querySelectorAll(".ldl-a button").forEach(x=>x.setAttribute("aria-pressed",String(on&&x===b)));c.classList.toggle("on",on);
      if(c.dataset.i){
        const r=d.ask[c.dataset.i],x=c.querySelector(".ldl-x"),i=x.querySelector("input"),v=b.dataset.v;
        x.hidden=!on;pick[c.dataset.i]=on?v:"";
        if(on){
          x.querySelector("span").textContent=v==="DELIVERED"?"Delivered on":"Ask me again on";
          i.min=v==="DELIVERED"?r.order_day:ist(next);i.max=v==="DELIVERED"?ist():ist(7);i.value=v==="DELIVERED"?ist():ist(next);
        }
      }
      count();
    });
    async function save(){
      const items=[...bd.querySelectorAll(".ldl-c.on[data-i]")].map(c=>({order_id:d.ask[c.dataset.i].order_id,answer:pick[c.dataset.i],date:c.querySelector("input").value||null,note:c.querySelector(".nt").value.trim()||null}));
      const ids=k=>[...bd.querySelectorAll('.ldl-c.on[data-u] [data-ok="'+k+'"][aria-pressed=true]')].map(b=>Number(b.closest(".ldl-c").dataset.u));
      const yes=ids(1),no=ids(0),bad=[];
      go.disabled=true;go.textContent="Saving…";err.hidden=true;
      const run=async(fn,p)=>{const r=await DB.rpc(fn,p).then(x=>x,e=>({error:e}));if(r.error)bad.push(clean(r.error));else if(r.data&&r.data.errors)bad.push(...r.data.errors)};
      if(items.length)await run("lwb_late_dlv_answer",{p_items:items});
      if(yes.length)await run("lwb_late_dlv_confirm",{p_ids:yes,p_ok:true});
      if(no.length)await run("lwb_late_dlv_confirm",{p_ids:no,p_ok:false});
      if(bad.length){count();err.textContent=bad.join(" · ");err.hidden=false;return}
      later();close();
      toast(items.some(x=>x.answer==="DELIVERED")&&ROLE_ME!=="admin"?"Update saved. Admin confirms the delivered ones.":"Update saved.","success");
    }
  }
  window.LWBLateDelivery={
    init(o){
      const role=String(o&&o.role||"").toLowerCase();if(!["admin","manager"].includes(role)||!o.db||DB)return;
      if(window.LWBViewAs&&window.LWBViewAs.on&&window.LWBViewAs.on())return; // View as: view only
      DB=o.db;ROLE_ME=role;
      check(new URLSearchParams(location.search).get("late")==="1");
      setInterval(()=>{if(!document.hidden)check()},POLL);
      document.addEventListener("visibilitychange",()=>{if(!document.hidden)check()});
    },
    open:()=>check(true)
  };
})();
