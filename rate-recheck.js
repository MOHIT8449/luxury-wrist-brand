/* Rate requests popup (Mohit 4 Dec 2026). Admin / Sales Head only. Shows the open "Lower rate asked" requests of
   salesmen once per session (Later hides it until the next login).
   23 Dec 2026 (Mohit): no "Verify rates: landing changed" part any more. The grade rates are asked in the same go as
   the rate / scheme change (grade-step.js), so nothing comes days later.
   7 Dec 2026: rate requests are approved / rejected right in this popup (no Party Rate Offer page link);
   Rate card's "Rate requests" button opens it any time via LWBRateRecheck.open().
   29 Dec 2026 (Mohit): an approved rate becomes the party's rate by itself (rate card + next orders), unless "Only this PO"
   is ticked. It holds until the pack's scheme or the grade rate changes (lwb_rate_ask_party_rate_setup.sql). History tab = who asked which rate, who decided and when (last 90 days). */
(function(){
  const esc=t=>String(t==null?"":t).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const css=`.rrk-bd{position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:9998;display:flex;align-items:center;justify-content:center;padding:16px}
.rrk{background:#fff;border-radius:12px;width:min(520px,100%);max-height:86vh;overflow:auto;box-shadow:0 14px 44px rgba(0,0,0,.28);font:14px/1.45 inherit}
.rrk-h{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid #e6eaee}.rrk-h b{font-size:16px;flex:1}
.rrk-x{border:0;background:#eef1f4;border-radius:8px;width:32px;height:32px;font-size:16px;cursor:pointer}
.rrk-it{padding:10px 14px;border-bottom:1px solid #eef1f4}.rrk-t{display:flex;gap:6px;align-items:center;font-weight:800;color:#102947}
.rrk-u{background:#c8102e;color:#fff;border-radius:999px;font-size:11px;padding:1px 8px;font-weight:800}
.rrk-d{color:#33475b;font-size:13px;margin:4px 0 8px;white-space:pre-line}
.rrk-a{display:flex;gap:6px;flex-wrap:wrap}.rrk-a a,.rrk-a button{height:32px;border-radius:8px;padding:0 10px;font-weight:700;font-size:13px;display:inline-flex;align-items:center;cursor:pointer;text-decoration:none;border:1px solid #c3ccd7;background:#fff;color:#102947}
.rrk-a .go{background:#1a4170;border-color:#1a4170;color:#fff}.rrk-a .ok{background:#0f7a3d;border-color:#0f7a3d;color:#fff}.rrk-a .no{color:#b42318;border-color:#f3b8b0}
.rrk-sec{padding:6px 14px;background:#f6f8fa;font-size:11.5px;font-weight:800;color:#5b6b78;text-transform:uppercase;letter-spacing:.3px}
.rrk-ask{background:#ffffff}.rrk-fix{color:#5d728c;text-decoration:line-through}.rrk-want{color:#c8102e;font-size:15px}.rrk-diff{color:#8a5a00;font-weight:700;font-size:12px}
.rrk-m{color:#5d728c;font-size:12px}.rrk-keep{font-size:12.5px;display:inline-flex;gap:4px;align-items:center;color:#33475b;margin-right:auto}
.rrk-a{align-items:center}
.rrk-tabs{display:flex;gap:6px;padding:8px 14px;background:#f6f8fa;border-bottom:1px solid #e6eaee}
.rrk-tabs button{flex:1 1 0;height:34px;border-radius:8px;border:1px solid #c3ccd7;background:#fff;color:#33475b;font-weight:700;font-size:13px;cursor:pointer}
.rrk-tabs button[aria-selected=true]{background:#102947;border-color:#102947;color:#fff}
.rrk-q{display:block;box-sizing:border-box;width:calc(100% - 28px);margin:10px 14px 4px;height:36px;border:1px solid #c3ccd7;border-radius:8px;padding:0 10px;font:inherit}
.rrk-hi{padding:9px 14px;border-bottom:1px solid #eef1f4;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:1px 10px;align-items:baseline}
.rrk-hi b.p{color:#102947}.rrk-hi small{grid-column:1/-1}.rrk-st{font-weight:800;font-size:12px;color:#0f7a3d}.rrk-st.n{color:#b42318}
.rrk-now{color:#8a5a00;font-weight:700}.rrk-0{padding:18px 14px;color:#5d728c;text-align:center}
.rrk [hidden]{display:none!important}`;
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
    (a.waits_for?'<small class="rrk-m">Waiting for '+esc(a.waits_for)+'</small></div></div>':(a.can_change?'<label class="rrk-keep"><input type="checkbox" data-once> Only this PO</label><button type="button" class="ok" data-askok>Approve</button>':'<small class="rrk-m">PO moved ahead</small>')+
    '<button type="button" class="no" data-askno>Reject</button></div></div>');
  const hiHtml=a=>{const ok=a.status==="APPROVED";return '<div class="rrk-hi"><b class="p">'+esc(a.party)+'</b><span class="rrk-st'+(ok?"":" n")+'">'+(ok?"✓ Approved":"✕ Rejected")+'</span>'+
    '<span class="rrk-d" style="margin:0">'+esc(a.sku)+' · '+money(a.qty)+' cs</span><span><span class="rrk-fix">₹'+money(a.fixed)+'</span> → <b class="rrk-want">₹'+money(a.asked)+'</b></span>'+
    '<small class="rrk-m">'+esc(a.order_no||"")+' · Asked by '+esc(a.by||"-")+', '+esc(ago(a.at))+(a.note?' · “'+esc(a.note)+'”':"")+'<br>'+(ok?"Approved":"Rejected")+' by <b>'+esc(a.decided_by||"-")+'</b>, '+esc(ago(a.decided_at))+
    (ok&&Number(a.rate)!==Number(a.asked)?' · <span class="rrk-now">PO has ₹'+money(a.rate)+' now</span>':"")+'</small></div>'};
  async function fillHistory(db,box){
    box.innerHTML='<div class="rrk-0">Loading…</div>';
    let list;try{const {data,error}=await db.rpc("lwb_rate_ask_list",{p_days:90});if(error)throw error;list=data||[]}catch(e){box.innerHTML='<div class="rrk-0">Could not load the history. Try again.</div>';return}
    list=list.filter(a=>a.status==="APPROVED"||a.status==="REJECTED").sort((x,y)=>String(y.decided_at||"").localeCompare(String(x.decided_at||"")));
    box.innerHTML='<input type="search" class="rrk-q" placeholder="Search party, PO, item, name" aria-label="Search history"><div class="rrk-hl"></div>';
    const q=box.querySelector(".rrk-q"),out=box.querySelector(".rrk-hl");
    const draw=()=>{const w=q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const m=list.filter(a=>{const t=[a.party,a.order_no,a.sku,a.by,a.decided_by].join(" ").toLowerCase();return w.every(x=>t.includes(x))});
      out.innerHTML=m.slice(0,100).map(hiHtml).join("")+(m.length>100?'<div class="rrk-0">Newest 100 of '+m.length+'. Search to see the rest.</div>':m.length?"":'<div class="rrk-0">'+(list.length?"Nothing found.":"No rate decided in the last 90 days.")+'</div>')};
    q.oninput=draw;draw();
  }
  async function show(force,order){
    const db=DB;if(!db)return 0;
    const {data:s}=await db.auth.getSession();const me=s&&s.session&&s.session.user;if(!me)return 0;
    const asks=(await loadAsks(db)).filter(a=>!order||a.order_no===order);   // order = one PO only (from its siren)
    let seen=[];try{seen=JSON.parse(sessionStorage.getItem("lwbRrkSeen")||"[]")}catch(e){}
    const ak=asks.filter(a=>force||(!isAdmin()&&!seen.includes("a"+a.id)));
    if(!ak.length&&!force)return 0;
    if(!document.getElementById("rrkCss")){const st=document.createElement("style");st.id="rrkCss";st.textContent=css;document.head.appendChild(st)}
    document.querySelectorAll(".rrk-bd").forEach(x=>x.remove());
    const bd=document.createElement("div");bd.className="rrk-bd";
    const count=()=>bd.querySelectorAll(".rrk-it").length;
    bd.innerHTML='<div class="rrk" role="dialog" aria-label="Rate requests"><div class="rrk-h"><b>Rate requests · <span class="rrk-n">'+ak.length+'</span></b><button type="button" class="rrk-x" aria-label="Later">✕</button></div>'+
      '<div class="rrk-tabs" role="tablist"><button type="button" role="tab" data-tab="wait">Waiting</button><button type="button" role="tab" data-tab="hist">History</button></div>'+
      '<div data-pane="wait"><div class="rrk-sec">Rate requests from salesmen</div>'+(ak.length?'<div class="rrk-m" style="padding:8px 14px 0">Approve = this party\'s rate for next orders too, until the scheme or grade rate changes.</div>':"")+(ak.map(askHtml).join("")||'<div class="rrk-0">No rate request waiting.</div>')+'</div><div data-pane="hist" hidden></div></div>';
    // Rate card is a modal dialog: outside it the popup would stay behind and could not be tapped.
    (document.querySelector("#rateCardDlg[open]")||document.body).appendChild(bd);
    const tab=k=>{bd.querySelectorAll("[data-tab]").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.tab===k)));bd.querySelectorAll("[data-pane]").forEach(x=>x.hidden=x.dataset.pane!==k);
      if(k==="hist")fillHistory(db,bd.querySelector('[data-pane="hist"]'))};
    tab(ak.length?"wait":"hist");
    const later=()=>{try{sessionStorage.setItem("lwbRrkSeen",JSON.stringify(seen.concat(ak.map(a=>"a"+a.id))))}catch(e){}bd.remove()};
    const gone=it=>{it.remove();const n=count();if(!n){bd.remove();return}bd.querySelector(".rrk-n").textContent=n;bd.querySelectorAll(".rrk-sec").forEach(h=>{const nx=h.nextElementSibling;if(!nx||nx.classList.contains("rrk-sec"))h.remove()})};
    bd.querySelector(".rrk-x").onclick=later;
    bd.addEventListener("click",async e=>{
      if(e.target===bd){later();return}
      const tb=e.target.closest("[data-tab]");if(tb){tab(tb.dataset.tab);return}
      const ok=e.target.closest("[data-askok]"),no=e.target.closest("[data-askno]");
      if(ok||no){
        const it=(ok||no).closest("[data-ask]"),keep=!it.querySelector("[data-once]:checked");
        it.querySelectorAll("button").forEach(b=>b.disabled=true);
        const {error}=await db.rpc("lwb_rate_ask_decide",{p_item:it.dataset.ask,p_ok:!!ok,p_keep:!!ok&&keep});
        if(error){it.querySelectorAll("button").forEach(b=>b.disabled=false);alert("Not saved: "+String(error.message).replace(/^.*?ERROR:\s*/,""));return}
        const t=ok?(keep?"Approved. This is now the party's rate for next orders too.":"Approved for this PO only."):"Rejected. The PO keeps the fixed rate.";
        if(window.ERPShell&&ERPShell.toast)ERPShell.toast(t,"success");
        gone(it);document.dispatchEvent(new CustomEvent("lwb-rate-ask-decided",{detail:{item:it.dataset.ask,ok:!!ok}}));
      }
    });
    return ak.length;
  }
  async function init({db,role}){
    if(!db||!["admin","manager"].includes(String(role||"").toLowerCase()))return;
    DB=db;ROLE=role;await show(false);
  }
  async function pending(db){return (await loadAsks(db||DB)).length}
  window.LWBRateRecheck={init,open:(db,order)=>{if(db)DB=db;return show(true,order)},pending,asks:db=>loadAsks(db||DB)};
})();
