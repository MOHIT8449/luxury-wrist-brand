/* LWB phone app look (Mohit, 18 Dec 2026): the Dashboard's "app home" on a PHONE only (760 px and less).
 * Greeting + search + money card + quick buttons above the Dashboard the role already has.
 * Reads only what the page already shows (the money card copies the Dashboard's own tiles and opens
 * them on tap; quick buttons are pages this login's menu allows). No database call, no new right.
 * On a computer this file does nothing. Loaded by erp-shell.js corp(); styles in lwb-app.css. */
(function(){
  "use strict";
  if(window.LWBApp)return;
  const MQ=window.matchMedia("(max-width:760px)");
  const esc=v=>String(v==null?"":v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const QUICK=[["New PO","order-entry.html","cart"],["PO List","warehouse-orders.html","note"],["PO List","my-sales.html#orders","note"],["Approvals","approvals.html","shield"],
    ["Payment","accounts-books.html?v=out&pay=1","cash"],["Cashier","accounts-dashboard.html#cash","cash"],["Ledger","accounts-books.html?v=led","book"],["Stock","inventory.html","stock"],
    ["Loading","loading-dispatch.html","box"],["Trips","driver-trip.html","truck"],["Purchase","purchase-register.html","inbox"],["Targets","sales-targets.html","target"],
    ["Call list","party-calls.html","phone"],["Parties","customer-master.html","users"],["Tasks","tasks.html","tasks"],["Reports","reports.html","chart"],["Gate Pass","gate-pass.html","truck"],["Returns","driver-returns.html","undo"]];
  function hello(){const h=new Date().getHours();return h<12?"Good morning":h<17?"Good afternoon":"Good evening"}
  function tile(label){
    return [...document.querySelectorAll("#bzDash .bz-k")].find(k=>{const s=k.querySelector("small");return s&&s.textContent.trim().toLowerCase()===label});
  }
  function val(k){const b=k&&k.querySelector("b");return b?b.textContent.trim():""}
  function sub(k){const s=k&&k.querySelector("span");return s?s.textContent.trim():""}
  function hero(box){
    const s=tile("sales"),o=tile("outstanding"),c=tile("cash + bank");
    if(!s&&!o&&!c){if(!box.dataset.wait){box.dataset.wait=1;box.className="la-hero plain";box.innerHTML='<span class="la-skel">Loading today…</span>'}return false}
    [s,o,c].forEach(k=>k&&k.classList.add("la-dup"));
    const rg=document.querySelector("#bzDash .bz-rg"),sig=[val(s),val(o),val(c),rg&&rg.textContent].join("|");
    if(box.dataset.sig===sig)return true;
    box.dataset.sig=sig;box.className="la-hero";
    box.innerHTML='<div class="h"><span>Sales'+(rg?" · "+esc(rg.textContent.trim()):"")+"</span></div>"+
      '<button type="button" class="big" data-k="s" aria-label="Sales '+esc(val(s))+'">'+esc(val(s)||"—")+"</button>"+
      '<div class="two">'+(o?'<button type="button" class="due" data-k="o"><small>To collect</small><b>'+esc(val(o))+"</b></button>":"")+
      (c?'<button type="button" class="cash" data-k="c"><small>Cash + Bank</small><b>'+esc(val(c))+"</b></button>":"")+"</div>";
    box.querySelectorAll("[data-k]").forEach(b=>b.onclick=()=>{const k={s,o,c}[b.dataset.k];if(k)k.click()});
    return true;
  }
  function build(){
    const main=document.querySelector("main#dashboard");
    if(!main||!MQ.matches||!window.ERPShell||document.querySelector(".la-home"))return;
    const who=document.querySelector(".erp-side-who b"),roleEl=document.querySelector(".erp-side-who small");
    const name=(who&&who.textContent.trim().split(/\s+/)[0])||"";
    const role=document.body.dataset.laRole||"";if(!role)return;
    const allowed=new Set();
    try{ERPShell.menuForMe(role).forEach(g=>g.items.forEach(i=>allowed.add(i.h.split("#")[0])))}catch(e){}
    const seen=new Set(),q=QUICK.filter(x=>{const p=x[1].split(/[#?]/)[0];if(!allowed.has(p)||seen.has(x[0]))return false;seen.add(x[0]);return true}).slice(0,8);
    const ap=document.getElementById("apPill"),apN=ap&&!ap.hidden&&ap.querySelector("b")?ap.querySelector("b").textContent.trim():"";
    const d=new Date(),day=d.toLocaleDateString("en-IN",{weekday:"short",day:"numeric",month:"short"});
    const el=document.createElement("section");el.className="la-home";el.setAttribute("aria-label","Home");
    el.innerHTML='<div class="la-top"><div class="la-hi"><span class="lg" aria-hidden="true">lwb</span><span class="t"><small>'+esc(day)+"</small><b>"+esc(hello()+(name?", "+name.charAt(0)+name.slice(1).toLowerCase():""))+"</b></span>"+
      (roleEl?'<span class="role">'+esc(roleEl.textContent.trim())+"</span>":"")+"</div>"+
      '<button type="button" class="la-find"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>Search party, PO no, page</button></div>'+
      '<div class="la-hero plain" hidden></div>'+
      '<nav class="la-grid" aria-label="Quick actions">'+q.map(x=>'<a class="la-q" href="'+esc(x[1])+'"><i>'+ERPShell.icon(x[2])+(x[1]==="approvals.html"&&apN&&apN!=="0"?"<em>"+esc(apN)+"</em>":"")+"</i><span>"+esc(x[0])+"</span></a>").join("")+"</nav>";
    main.prepend(el);document.body.classList.add("la-on");
    el.querySelector(".la-find").onclick=()=>{if(window.LWBCmdK)LWBCmdK.open();else{const b=document.querySelector(".adm-find");if(b)b.click()}};
    const box=el.querySelector(".la-hero");
    if(role==="admin"){box.hidden=false;el.querySelector(".la-top").style.paddingBottom="";
      const tick=()=>hero(box);tick();
      const rd=document.getElementById("roleDash");if(rd)new MutationObserver(tick).observe(rd,{childList:true,subtree:true});
    }else el.querySelector(".la-top").style.paddingBottom="16px";
    // Tasks card (task-side.js) sits under the quick buttons as one small strip; a tap on it opens the list.
    const dock=()=>{const t=document.getElementById("taskSide");if(!t||t.parentElement===el||!el.isConnected)return!!t;
      el.appendChild(t);return true};
    if(!dock()){let k=0;const ti=setInterval(()=>{if(dock()||++k>40)clearInterval(ti)},300)}
    // approvals count arrives a little later
    if(ap)new MutationObserver(()=>{const n=!ap.hidden&&ap.querySelector("b")?ap.querySelector("b").textContent.trim():"",i=el.querySelector('.la-q[href="approvals.html"] i');
      if(!i)return;let em=i.querySelector("em");if(n&&n!=="0"){if(!em){em=document.createElement("em");i.appendChild(em)}em.textContent=n}else if(em)em.remove()}).observe(ap,{childList:true,subtree:true,attributes:true});
  }
  function off(){const el=document.querySelector(".la-home");const t=document.getElementById("taskSide"),w=document.querySelector(".tks-wrap");if(t&&w&&t.parentElement===el){t.classList.remove("la-open");w.appendChild(t)}if(el)el.remove();document.body.classList.remove("la-on");document.querySelectorAll(".la-dup").forEach(k=>k.classList.remove("la-dup"))}
  function sync(){if(MQ.matches)build();else off()}
  // Tasks card on any page: one small strip on a phone, a tap on it opens / closes the list.
  document.addEventListener("click",e=>{if(!MQ.matches||!e.target.closest)return;const t=e.target.closest(".tks");if(t&&e.target.closest("h4,.tks-mini"))t.classList.toggle("la-open")});
  window.LWBApp={sync};
  (MQ.addEventListener?MQ.addEventListener.bind(MQ,"change"):MQ.addListener.bind(MQ))(sync);
  let n=0;const t=setInterval(()=>{sync();if(document.querySelector(".la-home")||++n>40)clearInterval(t)},250);
})();
