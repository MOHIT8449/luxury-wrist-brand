/* Gate Pass duty reminder (Mohit, 9 Dec 2026). Admin / Sales Head only. Needs lwb_gate_duty_nag_vehicle_out_setup.sql.
   If nobody holds today's Gate Pass duty, a popup asks to assign a Godown Manager. "Later" hides it for 5 minutes,
   then it comes back (on every page, every 5 minutes) till Admin or a Sales Head assigns someone, or a Godown Manager
   starts the duty himself. Only 8 AM - 9 PM IST. Assign = lwb_gate_assign (Godown Manager gets a bell at once). */
(function(){
  const KEY="lwbGateNagAt",GAP=5*60e3;
  const esc=t=>String(t==null?"":t).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const css=`.gdn-bd{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:9997;display:flex;align-items:center;justify-content:center;padding:12px}
.gdn{background:#fff;border-radius:12px;width:min(440px,100%);box-shadow:0 18px 50px rgba(0,0,0,.3);padding:14px;font:14px/1.4 var(--erp-font,"Segoe UI",Roboto,Arial,sans-serif);color:#1f2a37;box-sizing:border-box;border-top:5px solid #c8102e}
.gdn *{box-sizing:border-box}.gdn h3{margin:0;font-size:16.5px;display:flex;gap:8px;align-items:center}.gdn h3 .b{margin-left:auto;background:#fdecef;color:#9e1528;border-radius:999px;font-size:11.5px;padding:2px 8px;font-weight:800;white-space:nowrap}
.gdn p{margin:4px 0 10px;color:#4b5763;font-size:13px}.gdn .hi{color:#6b7785;font-size:12.5px}
.gdn .pk{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px}
.gdn .pk button{height:40px;border:1.5px solid #cfd6de;border-radius:8px;background:#fff;font:inherit;font-weight:700;cursor:pointer;color:#1f2a37;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:0 6px}
.gdn .pk button.on{border-color:#13824a;background:#e4f6e9;color:#0d6b36}
.gdn input{width:100%;height:36px;border:1.5px solid #e3e7ec;border-radius:6px;padding:0 8px;font:inherit;margin-bottom:8px}
.gdn .ft{display:flex;gap:6px}.gdn .ft button,.gdn .ft a{flex:1;height:40px;border-radius:8px;border:1px solid #cfd6de;background:#fff;font:inherit;font-weight:700;cursor:pointer;color:#1f2a37;display:flex;align-items:center;justify-content:center;text-decoration:none;white-space:nowrap;min-width:0;padding:0 6px}
.gdn .ft .go{background:#13824a;border-color:#13824a;color:#fff}.gdn .ft .go:disabled{opacity:.45;cursor:default}
.gdn .pd{background:#fff2dc;color:#8a5300;border-radius:8px;padding:6px 8px;font-size:12.5px;margin-bottom:8px}`;
  let DB=null,open=false,timer=0;
  const hourIST=()=>Number(new Date().toLocaleString("en-GB",{timeZone:"Asia/Kolkata",hour:"2-digit",hour12:false}));
  const due=()=>{try{return Date.now()>=Number(localStorage.getItem(KEY)||0)}catch(e){return true}};
  const later=()=>{try{localStorage.setItem(KEY,String(Date.now()+GAP))}catch(e){}};
  const toast=(t,k)=>window.ERPShell&&ERPShell.toast?ERPShell.toast(t,k):alert(t);
  async function check(force){
    if(open||!DB||(!force&&!due()))return;
    const h=hourIST();if(!force&&(h<8||h>=21))return;
    const {data,error}=await DB.rpc("lwb_gate_nag");
    if(error||!data||data.holder){if(!error||error.code!=="PGRST301")later();return}
    show(data);
  }
  function show(d){
    if(!document.getElementById("gdn-css")){const s=document.createElement("style");s.id="gdn-css";s.textContent=css;document.head.append(s)}
    open=true;let pick="";
    const gms=d.gms||[];
    const bd=document.createElement("div");bd.className="gdn-bd";
    bd.innerHTML='<div class="gdn" role="dialog" aria-modal="true"><h3>🚧 Nobody has Gate Pass duty today<span class="b">Assign now</span></h3>'+
      '<p>Pick the Godown Manager who stands at the gate today. He gets a notification at once.<br><span class="hi">आज गेट पास ड्यूटी किसी को नहीं दी है। एक गोडाउन मैनेजर चुनें।</span></p>'+
      (d.pending?'<div class="pd">Handover to <b>'+esc(d.pending.to)+'</b> is waiting for him to take it.</div>':"")+
      (gms.length?'<div class="pk">'+gms.map(g=>'<button type="button" data-id="'+esc(g.id)+'">'+esc(g.name)+"</button>").join("")+"</div>":'<div class="pd">No active Godown Manager found.</div>')+
      '<input maxlength="300" placeholder="Note (optional), e.g. Ramesh on leave">'+
      '<div class="ft"><button type="button" class="go" data-a="go" disabled>✓ Assign</button><button type="button" data-a="later">Later (5 min)</button></div></div>';
    document.body.append(bd);
    const go=bd.querySelector('[data-a="go"]');
    bd.addEventListener("click",async e=>{
      const b=e.target.closest("button");if(!b)return;
      if(b.dataset.id){pick=b.dataset.id;bd.querySelectorAll(".pk button").forEach(x=>x.classList.toggle("on",x===b));go.disabled=false;return}
      if(b.dataset.a==="later"){later();bd.remove();open=false;return}
      if(b.dataset.a==="go"&&pick){
        go.disabled=true;
        const r=await DB.rpc("lwb_gate_assign",{p_user:pick,p_note:bd.querySelector("input").value.trim()||null});
        if(r.error){go.disabled=false;return toast(String(r.error.message||r.error).replace(/^.*?ERROR:\s*/,""),"error")}
        later();bd.remove();open=false;
        toast("Gate Pass duty given to "+(gms.find(g=>g.id===pick)||{}).name,"success");
        if(window.LWBRoleDash&&LWBRoleDash.refresh)LWBRoleDash.refresh();
      }
    });
  }
  window.LWBGateNag={
    init(o){
      const role=String(o&&o.role||"").toLowerCase();if(!["admin","manager"].includes(role)||!o.db||DB)return;
      if(window.LWBViewAs&&window.LWBViewAs.on&&window.LWBViewAs.on())return; // View as: view only
      DB=o.db;check();
      // Bug check fix: no check from a hidden tab, where the login may be out of date (401s on live).
      timer=setInterval(()=>{if(!document.hidden)check()},60e3);
      document.addEventListener("visibilitychange",()=>{if(!document.hidden)check()});
    },
    open:()=>check(true)
  };
})();
