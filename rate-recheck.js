/* Rate recheck popup (lwb_party_grade_setup.sql, Mohit 4 Dec 2026). Admin / Sales Head only.
   When a landing changes (GR / OMS / MEPD / scheme) the database gives each Admin / Sales Head one task
   "Verify rates: landing changed"; a salesman's "Lower rate asked" also comes as a task. This popup shows the
   open ones once per session (Later hides it until the next login), with Open and Checked buttons.
   7 Dec 2026: rate requests are approved / rejected right in this popup (no Party Rate Offer page link);
   Rate card's "Rate requests" button opens it any time via LWBRateRecheck.open(). */
(function(){
  const esc=t=>String(t==null?"":t).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const css=`.rrk-bd{position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:9998;display:flex;align-items:center;justify-content:center;padding:16px}
.rrk{background:#fff;border-radius:12px;width:min(520px,100%);max-height:86vh;overflow:auto;box-shadow:0 14px 44px rgba(0,0,0,.28);font:14px/1.45 inherit}
.rrk-h{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid #e6ebee}.rrk-h b{font-size:16px;flex:1}
.rrk-x{border:0;background:#eef1f4;border-radius:8px;width:32px;height:32px;font-size:16px;cursor:pointer}
.rrk-it{padding:10px 14px;border-bottom:1px solid #eef1f4}.rrk-t{display:flex;gap:6px;align-items:center;font-weight:800;color:#002f37}
.rrk-u{background:#c8102e;color:#fff;border-radius:999px;font-size:11px;padding:1px 8px;font-weight:800}
.rrk-d{color:#33475b;font-size:13px;margin:4px 0 8px;white-space:pre-line}
.rrk-a{display:flex;gap:6px;flex-wrap:wrap}.rrk-a a,.rrk-a button{height:32px;border-radius:8px;padding:0 10px;font-weight:700;font-size:13px;display:inline-flex;align-items:center;cursor:pointer;text-decoration:none;border:1px solid #c9d1cf;background:#fff;color:#002f37}
.rrk-a .go{background:#00434d;border-color:#00434d;color:#fff}.rrk-a .ok{background:#0f7a3d;border-color:#0f7a3d;color:#fff}.rrk-a .no{color:#b42318;border-color:#f3b8b0}
.rrk-sec{padding:6px 14px;background:#f6f8fa;font-size:11.5px;font-weight:800;color:#5b6b78;text-transform:uppercase;letter-spacing:.3px}
.rrk-ask{background:#fffdf7}.rrk-fix{color:#6b7a7e;text-decoration:line-through}.rrk-want{color:#c8102e;font-size:15px}.rrk-diff{color:#8a5a00;font-weight:700;font-size:12px}
.rrk-m{color:#6b7a7e;font-size:12px}.rrk-keep{font-size:12.5px;display:inline-flex;gap:4px;align-items:center;color:#33475b;margin-right:auto}
.rrk-a{align-items:center}`;
  const money=n=>{const v=Number(n);return Number.isFinite(v)?(Math.round(v*100)/100).toLocaleString("en-IN"):"0"};
  const ago=t=>t?new Date(t).toLocaleString("en-IN",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"}):"";
  let DB=null,ROLE="";
  /* 9 Dec 2026 (Mohit): a rate request rings only the salesman's own Sales Head. Admin gets a quiet bell, so this popup
     does not open by itself for Admin's asks; Admin opens them from the bell or the Rate card "Rate requests" button. */
  const isAdmin=()=>String(ROLE||"").toLowerCase()==="admin";
  /* Rate requests are decided right here (Mohit, 7 Dec 2026): Party Rate Offer page is off the menu, so no link to it. */
  async function loadAsks(db){
    try{const {data,error}=await db.rpc("lwb_rate_ask_list",{p_days:15});if(error)throw error;return (data||[]).filter(a=>a.status==="PENDING")}catch(e){return []}
  }
  const askHtml=a=>'<div class="rrk-it rrk-ask" data-ask="'+esc(a.id)+'"><div class="rrk-t"><span class="rrk-u">ASK</span>'+esc(a.party)+'</div>'+
    '<div class="rrk-d">'+esc(a.order_no||"")+' · '+esc(a.sku)+' · '+money(a.qty)+' cs<br><span class="rrk-fix">Fixed ₹'+money(a.fixed)+'</span> → <b class="rrk-want">Asked ₹'+money(a.asked)+'</b> <span class="rrk-diff">−₹'+money(Number(a.fixed)-Number(a.asked))+' / cs</span>'+
    '<br><small class="rrk-m">“'+esc(a.note||"")+'” · '+esc(a.by||"")+' · '+esc(ago(a.at))+'</small></div><div class="rrk-a">'+
    (a.can_change?'<label class="rrk-keep"><input type="checkbox" data-keep> Keep for this party</label><button type="button" class="ok" data-askok>Approve</button>':'<small class="rrk-m">PO moved ahead</small>')+
    '<button type="button" class="no" data-askno>Reject</button></div></div>';
  const taskHtml=t=>'<div class="rrk-it" data-id="'+t.id+'"><div class="rrk-t">'+(t.priority==="URGENT"?'<span class="rrk-u">URGENT</span>':"")+esc(t.title)+'</div>'+
    '<div class="rrk-d">'+esc(String(t.details||"").replace(/ \| /g,"\n"))+'</div><div class="rrk-a">'+
    '<a class="go" href="rates.html#slab-rate">Open Slab Rate</a><button type="button" class="ok" data-done="'+t.id+'">Checked ✓</button></div></div>';
  async function show(force){
    const db=DB;if(!db)return 0;
    const {data:s}=await db.auth.getSession();const me=s&&s.session&&s.session.user;if(!me)return 0;
    const [tq,asks]=await Promise.all([
      db.from("lwb_tasks").select("id,title,details,priority,created_at").eq("assigned_to",me.id).in("status",["OPEN","IN_PROGRESS"]).eq("title","Verify rates: landing changed").order("created_at",{ascending:false}).limit(8),
      loadAsks(db)]);
    let seen=[];try{seen=JSON.parse(sessionStorage.getItem("lwbRrkSeen")||"[]")}catch(e){}
    const tasks=(tq.data||[]).filter(t=>force||!seen.includes(t.id)),ak=asks.filter(a=>force||(!isAdmin()&&!seen.includes("a"+a.id)));
    if(!tasks.length&&!ak.length){if(force)alert("No rate request or rate check waiting.");return 0}
    if(!document.getElementById("rrkCss")){const st=document.createElement("style");st.id="rrkCss";st.textContent=css;document.head.appendChild(st)}
    document.querySelectorAll(".rrk-bd").forEach(x=>x.remove());
    const bd=document.createElement("div");bd.className="rrk-bd";
    const count=()=>bd.querySelectorAll(".rrk-it").length;
    bd.innerHTML='<div class="rrk" role="dialog" aria-label="Rates to check"><div class="rrk-h"><b>Rates to check · <span class="rrk-n">'+(tasks.length+ak.length)+'</span></b><button type="button" class="rrk-x" aria-label="Later">✕</button></div>'+
      (ak.length?'<div class="rrk-sec">Rate requests from salesmen</div>'+ak.map(askHtml).join(""):"")+
      (tasks.length?'<div class="rrk-sec">Landing changed</div>'+tasks.map(taskHtml).join(""):"")+'</div>';
    document.body.appendChild(bd);
    const later=()=>{try{sessionStorage.setItem("lwbRrkSeen",JSON.stringify(seen.concat(tasks.map(t=>t.id),ak.map(a=>"a"+a.id))))}catch(e){}bd.remove()};
    const gone=it=>{it.remove();const n=count();if(!n){bd.remove();return}bd.querySelector(".rrk-n").textContent=n;bd.querySelectorAll(".rrk-sec").forEach(h=>{const nx=h.nextElementSibling;if(!nx||nx.classList.contains("rrk-sec"))h.remove()})};
    bd.querySelector(".rrk-x").onclick=later;
    bd.addEventListener("click",async e=>{
      if(e.target===bd){later();return}
      const ok=e.target.closest("[data-askok]"),no=e.target.closest("[data-askno]");
      if(ok||no){
        const it=(ok||no).closest("[data-ask]"),keep=!!it.querySelector("[data-keep]:checked");
        it.querySelectorAll("button").forEach(b=>b.disabled=true);
        const {error}=await db.rpc("lwb_rate_ask_decide",{p_item:it.dataset.ask,p_ok:!!ok,p_keep:!!ok&&keep});
        if(error){it.querySelectorAll("button").forEach(b=>b.disabled=false);alert("Not saved: "+String(error.message).replace(/^.*?ERROR:\s*/,""));return}
        const t=ok?(keep?"Approved and kept as this party's rate.":"Approved. The PO has the new rate."):"Rejected. The PO keeps the fixed rate.";
        if(window.ERPShell&&ERPShell.toast)ERPShell.toast(t,"success");
        gone(it);document.dispatchEvent(new CustomEvent("lwb-rate-ask-decided"));return;
      }
      const b=e.target.closest("[data-done]");if(!b)return;b.disabled=true;
      const {error}=await db.rpc("lwb_task_update",{p_id:+b.dataset.done,p_status:"DONE",p_note:"Rates checked after the landing change"});
      if(error){b.disabled=false;alert("Not saved: "+error.message);return}
      gone(b.closest(".rrk-it"));
    });
    return tasks.length+ak.length;
  }
  async function init({db,role}){
    if(!db||!["admin","manager"].includes(String(role||"").toLowerCase()))return;
    DB=db;ROLE=role;await show(false);
  }
  async function pending(db){return (await loadAsks(db||DB)).length}
  window.LWBRateRecheck={init,open:()=>show(true),pending,asks:db=>loadAsks(db||DB)};
})();
