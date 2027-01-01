/* LUXURY WRIST BRAND ERP — Urgent task popup (Mohit, 22 Nov 2026; no siren since 1 Jan 2027, lwb_task_popup_setup.sql)
   An URGENT task reminds the person every 20 minutes (9 AM - 8 PM IST) until it is Done. No sound and no flashing
   for anyone: a popup on whatever ERP page is open + two short vibrations on the phone.
     Done  -> marks the task done, no more reminders.
     Later -> hides the popup; it comes again at the next 20-minute time.
     Open  -> tasks.html?id=..
     Rate request (Mohit, 29 Dec 2026): "Approve / Reject" in place of Done. Done never decided the rate. The task
     closes by itself after the last decision (lwb_rate_ask_siren_setup.sql).
   iPhone browsers have no vibration; Android Chrome vibrates only after the page was touched once.
   ERP closed: the phone alert (sw.js) and the Android app (SirenAlarm) vibrate twice. */
(function(){
  if(window.LWBSiren)return;
  const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  let db=null,box=null,cur=null,back=null,skip=new Set();
  const VIBE=[250,150,250]; // two short vibrations
  function buzz(){try{if(navigator.vibrate&&(!navigator.userActivation||navigator.userActivation.hasBeenActive))navigator.vibrate(VIBE)}catch(e){}}

  const css=`
  .lsr{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;background:rgba(16,41,71,.55);font-family:inherit}
  .lsr-card{width:100%;max-width:440px;max-height:100%;overflow:auto;background:#fff;color:#102947;border-radius:14px;box-shadow:0 18px 60px rgba(16,41,71,.4);animation:lsrIn .2s ease-out}
  @keyframes lsrIn{from{transform:translateY(12px);opacity:0}}
  @media(prefers-reduced-motion:reduce){.lsr-card{animation:none}}
  .lsr-top{display:flex;align-items:center;gap:8px;padding:16px 16px 0}
  .lsr-top svg{flex:0 0 24px;color:#64748B}
  .lsr-top b{font-size:16px;color:#1A4170}
  .lsr-top small{margin-left:auto;font-size:12.5px;color:#64748B;white-space:nowrap}
  .lsr-body{padding:16px}
  .lsr-t{font-size:19px;font-weight:800;line-height:1.3;overflow-wrap:anywhere;margin:0 0 8px}
  .lsr-d{font-size:14px;color:#102947;white-space:pre-wrap;overflow-wrap:anywhere;max-height:110px;overflow:auto;margin:0 0 8px}
  .lsr-m{font-size:13px;color:#64748B;margin-bottom:16px;overflow-wrap:anywhere}
  .lsr-btns{display:flex;gap:8px}
  .lsr-btns button{flex:1 1 auto;min-width:0;height:48px;padding:0 8px;border-radius:10px;font:inherit;font-size:15px;font-weight:700;cursor:pointer;white-space:nowrap;background:#fff;color:#1A4170;border:1px solid #cbd5e1}
  .lsr-btns .lsr-done{flex-grow:2;background:#FF6A13;color:#fff;border-color:#FF6A13}
  .lsr-btns .lsr-done.sure{background:#1A4170;border-color:#1A4170}
  .lsr-btns button:focus-visible{outline:3px solid #1A417066;outline-offset:2px}
  .lsr-foot{font-size:12px;color:#64748B;margin-top:12px}
  @media(max-width:420px){.lsr-btns button{font-size:14px}}`;

  // ---------- Rate request: the PO number at the end of "Lower rate asked: PARTY · LXY-01649" ----------
  const rateAsk=t=>{const m=/^Lower rate asked: .* · (\S+)$/.exec(String(t.title||""));return m?m[1]:""};
  async function decideRate(t,b){
    const po=rateAsk(t),label=b.textContent;b.disabled=true;b.textContent="Opening...";
    try{
      if(!window.LWBRateRecheck)await new Promise((ok,bad)=>{const s=document.createElement("script");s.src="rate-recheck.js?v=20261229c";s.onload=ok;s.onerror=bad;document.head.appendChild(s)});
      const {data,error}=await db.rpc("lwb_rate_ask_list",{p_days:15});if(error)throw error;
      if((data||[]).some(a=>a.status==="PENDING"&&a.order_no===po&&a.can_change)){
        db.rpc("lwb_task_siren_seen",{p_id:t.id}).then(()=>{}).catch(()=>{});
        hide();await LWBRateRecheck.open(db,po);return}
      // nothing left to decide (PO moved ahead, cancelled, or decided elsewhere): the task just closes
      const r=await db.rpc("lwb_task_update",{p_id:t.id,p_status:"DONE",p_note:"No rate left to decide",p_due:null});if(r.error&&!/already done|Open the task again/i.test(r.error.message))throw r.error;
      hide();toast("Nothing left to decide for "+po+".");document.dispatchEvent(new CustomEvent("lwb:task-changed"));
    }catch(e){b.disabled=false;b.textContent=label;alert("Could not open the rate request: "+(e&&e.message||"check the internet and try again"))}
  }

  // ---------- Popup ----------
  function show(t){
    cur=t;
    if(!document.getElementById("lsr-css")){const s=document.createElement("style");s.id="lsr-css";s.textContent=css;document.head.appendChild(s)}
    if(box)box.remove();else back=document.activeElement;
    const rate=rateAsk(t),every=t.every_min||20;
    box=document.createElement("div");box.className="lsr";box.setAttribute("role","alertdialog");box.setAttribute("aria-modal","true");box.setAttribute("aria-label",rate?"Rate request":"Urgent task");
    const by=esc(t.assigned_by_name||"Admin")+(t.assigned_by_role?" ("+esc(t.assigned_by_role)+")":"");
    box.innerHTML='<div class="lsr-card"><div class="lsr-top"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a2 2 0 0 0 3.4 0"/></svg><b>'+(rate?"Rate request":"Urgent task")+"</b><small>Reminder "+(Number(t.siren_count)||1)+'</small></div><div class="lsr-body">'+
      '<p class="lsr-t">'+esc(t.title)+"</p>"+(t.details?'<p class="lsr-d">'+esc(t.details)+"</p>":"")+
      '<div class="lsr-m">TSK-'+esc(t.id)+" · From "+by+(t.due_date?" · Due "+esc(window.LWBDate?LWBDate.d(t.due_date):t.due_date):"")+"</div>"+
      '<div class="lsr-btns">'+(rate?'<button type="button" class="lsr-done" data-s="rate">Approve / Reject</button>':'<button type="button" class="lsr-done" data-s="done">Done</button>')+
      '<button type="button" data-s="later">Later</button><button type="button" data-s="open">Open</button></div>'+
      '<div class="lsr-foot">Later: shows again in '+every+" min, 9 AM - 8 PM, until "+(rate?"the rate is approved or rejected.":"it is done.")+"</div></div></div>";
    document.body.appendChild(box);
    box.addEventListener("click",e=>{const b=e.target.closest("[data-s]");if(b)act(b)});
    box.addEventListener("keydown",e=>{ // Tab stays inside the popup; Esc = Later
      if(e.key==="Escape"){e.stopPropagation();act(box.querySelector('[data-s="later"]'));return}
      if(e.key!=="Tab")return;const f=[...box.querySelectorAll("button:not(:disabled)")];if(!f.length)return;
      const end=e.shiftKey?f[0]:f[f.length-1];if(document.activeElement===end){e.preventDefault();(e.shiftKey?f[f.length-1]:f[0]).focus()}});
    box.querySelector('[data-s="later"]').focus({preventScroll:true}); // Enter typed in a form must not mark it done
    buzz();
  }
  function hide(){if(box){box.remove();box=null;try{back&&back.isConnected&&back.focus({preventScroll:true})}catch(e){}back=null}cur=null}
  async function act(b){
    const s=b.dataset.s,t=cur;if(!t)return;
    if(s==="rate"){decideRate(t,b);return}
    if(s==="done"){
      if(!b.classList.contains("sure")){b.classList.add("sure");b.textContent="Tap again: Done";return}
      b.disabled=true;b.textContent="Saving...";
      const r=await db.rpc("lwb_task_update",{p_id:t.id,p_status:"DONE",p_note:"Done (from the reminder popup)",p_due:null});
      if(r.error){b.disabled=false;b.classList.remove("sure");b.textContent="Done";alert("Could not save: "+r.error.message);return}
      hide();toast("TSK-"+t.id+" done.");document.dispatchEvent(new CustomEvent("lwb:task-changed"));return;
    }
    db.rpc("lwb_task_siren_seen",{p_id:t.id}).then(()=>{}).catch(()=>{});
    if(s==="open"){hide();location.href="tasks.html?id="+encodeURIComponent(t.id);return}
    hide();toast("OK. It shows again in "+(t.every_min||20)+" min if not done.");
  }
  function toast(m){try{window.ERPShell&&ERPShell.toast?ERPShell.toast(m):null}catch(e){}}

  // ---------- Check for my reminders ----------
  async function check(){
    if(!db||document.hidden)return;
    const open=cur;
    const r=await db.rpc("lwb_task_my_sirens",{p_popup:true});
    if(r.error)return;
    // Done / decided / Later on another screen while this popup is open: it closes by itself.
    if(open&&cur===open&&!(r.data||[]).some(x=>String(x.id)===String(open.id))){hide();toast("TSK-"+open.id+" was already handled.")}
    if(box)return;
    const t=(r.data||[]).find(x=>!skip.has(x.id+"@"+x.siren_count));
    if(t){skip.add(t.id+"@"+t.siren_count);show(t)}
  }
  function init(o){
    // Admin gets none (Mohit 9 Dec 2026; lwb_admin_no_siren_setup.sql).
    if(db||String(o.role||"").toLowerCase()==="admin")return;db=o.db;
    check();setInterval(check,60000);
    document.addEventListener("visibilitychange",()=>{if(!document.hidden)check()});
    if(navigator.serviceWorker)navigator.serviceWorker.addEventListener("message",e=>{if(e.data&&e.data.type==="LWB_SIREN")setTimeout(check,300)});
  }
  window.LWBSiren={init,show,hide,check};
})();
