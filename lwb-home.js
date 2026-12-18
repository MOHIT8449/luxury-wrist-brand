/* LWB premium home (Mohit, 18 Dec 2026): the Dashboard's top part on a COMPUTER (761 px and up), Flipkart / Amazon
 * style in our emerald + gold. Greeting, a big Sales banner (Admin: Sales, To collect, Cash + Bank, Net profit copied
 * from the Business Overview tiles, a tap opens the same list), an Approvals card, and one row of colour quick buttons
 * (only pages this login's menu allows). The old Dashboard (graphs, brand-wise, P&L, top SKUs, order flow, salesmen)
 * stays below as it is. Reads only what the page already shows: no database call, no new right.
 * On a phone this file does nothing (lwb-app.js has the phone home). Loaded by erp-shell.js corp(); styles in lwb-premium.css. */
(function(){
  "use strict";
  if(window.LWBHome)return;
  const MQ=window.matchMedia("(min-width:761px)");
  const esc=v=>String(v==null?"":v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const QUICK=[["New PO","order-entry.html","cart"],["PO List","warehouse-orders.html","note"],["PO List","my-sales.html#orders","note"],["Approvals","approvals.html","shield"],
    ["Receipt","accounts-books.html?v=in","cash"],["Payment","accounts-books.html?v=out","cash"],["Cashier","accounts-dashboard.html#cash","cash"],["Ledger","accounts-books.html","book"],
    ["Stock","inventory.html","stock"],["Loading","loading-dispatch.html","box"],["Trips","driver-trip.html","truck"],["Purchase","purchase-register.html","inbox"],
    ["Parties","customer-master.html","users"],["Targets","sales-targets.html","target"],["Call list","party-calls.html","phone"],["Tasks","tasks.html","tasks"],
    ["Reports","reports.html","chart"],["WhatsApp","whatsapp-reports.html","chat"],["Gate Pass","gate-pass.html","truck"],["Returns","driver-returns.html","undo"]];
  const TONES=["t1","t3","t2","t4","t6","t5"];
  function hello(){const h=new Date().getHours();return h<12?"Good morning":h<17?"Good afternoon":"Good evening"}
  const tile=label=>[...document.querySelectorAll("#bzDash .bz-k")].find(k=>{const s=k.querySelector("small");return s&&s.textContent.trim().toLowerCase()===label});
  const val=k=>{const b=k&&k.querySelector("b");return b?b.textContent.trim():""};
  const sub=k=>{const s=k&&k.querySelector("span");return s?s.innerHTML:""};
  function hero(box){
    const s=tile("sales"),o=tile("outstanding"),c=tile("cash + bank"),n=tile("net profit");
    if(!s){if(!box.dataset.wait){box.dataset.wait=1;box.innerHTML='<div class="lh-t"><small>SALES</small><h2 class="lh-skel">Loading…</h2></div>'}return}
    [s,o,c].forEach(k=>k&&k.classList.add("lh-dup"));
    const rg=document.querySelector("#bzDash .bz-rg"),rgt=rg?rg.textContent.trim():"";
    const sig=[val(s),sub(s),val(o),val(c),val(n),rgt].join("|");if(box.dataset.sig===sig)return;box.dataset.sig=sig;
    const pill=(k,key,label,cls)=>k?'<button type="button" class="lh-p '+(cls||"")+'" data-k="'+key+'"><small>'+esc(label)+"</small><b>"+esc(val(k)||"—")+"</b><span>"+sub(k)+"</span></button>":"";
    box.innerHTML='<button type="button" class="lh-t" data-k="s"><small>SALES'+(rgt?" · "+esc(rgt):"")+"</small><h2>"+esc(val(s)||"—")+"</h2><span>"+sub(s)+"</span></button>"+
      '<div class="lh-ps">'+pill(o,"o","To collect","due")+pill(c,"c","Cash + Bank","gold")+pill(n,"n","Net profit",/−|-/.test(val(n))?"neg":"pos")+"</div>";
    box.querySelectorAll("[data-k]").forEach(b=>b.onclick=()=>{const k={s,o,c,n}[b.dataset.k];if(k)k.click()});
    document.body.classList.add("lh-dups");
  }
  function apCount(){const ap=document.getElementById("apPill");return ap&&!ap.hidden&&ap.querySelector("b")?ap.querySelector("b").textContent.trim():""}
  function drawAp(card){
    const n=apCount();if(!card)return;
    if(!n){card.hidden=true;return}card.hidden=false;
    const ap=document.getElementById("apPill"),lines=(ap&&ap.title||"").split("\n").filter(x=>/:\s*\d/.test(x)).slice(0,3).join(" · ");
    card.innerHTML='<div><h3>'+(n==="0"?"Nothing waiting for approval":esc(n)+" approval"+(n==="1"?"":"s")+" waiting for you")+"</h3><p>"+esc(lines||"Rate changes, bank entries, PO edits")+"</p></div>"+
      '<div class="lh-row"><a class="lh-btn pri" href="approvals.html">Review now</a><a class="lh-btn" href="tasks.html">My tasks</a></div>';
    card.classList.toggle("zero",n==="0");
  }
  function build(){
    const main=document.querySelector("main#dashboard");
    if(!main||!MQ.matches||!window.ERPShell||document.querySelector(".lh-home"))return;
    const role=document.body.dataset.laRole||"";if(!role)return;
    const who=document.querySelector(".erp-side-who b"),name=(who&&who.textContent.trim().split(/\s+/)[0])||"";
    const allowed=new Set();try{ERPShell.menuForMe(role).forEach(g=>g.items.forEach(i=>allowed.add(i.h.split("#")[0])))}catch(e){}
    const seen=new Set(),q=QUICK.filter(x=>{const p=x[1].split(/[#?]/)[0];if(!allowed.has(p)||seen.has(x[0]))return false;seen.add(x[0]);return true}).slice(0,10);
    const day=new Date().toLocaleDateString("en-IN",{weekday:"long",day:"numeric",month:"long",timeZone:"Asia/Kolkata"});
    const el=document.createElement("section");el.className="lh-home";el.setAttribute("aria-label","Home");
    const admin=role==="admin";
    el.innerHTML='<div class="lh-hi"><h1>'+esc(hello()+(name?", "+name.charAt(0)+name.slice(1).toLowerCase():""))+"</h1><small>"+esc(day)+" · here’s your business at a glance</small></div>"+
      (admin?'<div class="lh-top"><div class="lh-ban"></div><div class="lh-ap" hidden></div></div>':"")+
      (q.length?'<nav class="lh-tiles" aria-label="Quick actions" style="--n:'+q.length+'">'+q.map((x,i)=>'<a class="lh-q" href="'+esc(x[1])+'"><i class="'+TONES[i%TONES.length]+'">'+ERPShell.icon(x[2])+(x[1]==="approvals.html"?"<em hidden></em>":"")+"</i><span>"+esc(x[0])+"</span></a>").join("")+"</nav>":"");
    const head=main.querySelector(":scope>.erp-pagehead");
    if(head)head.after(el);else main.prepend(el);
    document.body.classList.add("lh-on");
    const ban=el.querySelector(".lh-ban"),card=el.querySelector(".lh-ap");
    const em=el.querySelector('.lh-q[href="approvals.html"] em');
    const apSync=()=>{const n=apCount();if(em){em.hidden=!n||n==="0";em.textContent=n}drawAp(card)};
    if(ban){const tick=()=>hero(ban);tick();const rd=document.getElementById("roleDash")||main;new MutationObserver(tick).observe(rd,{childList:true,subtree:true,characterData:true})}
    apSync();
    const watchAp=()=>{const ap=document.getElementById("apPill");if(!ap)return false;new MutationObserver(apSync).observe(ap,{childList:true,subtree:true,attributes:true,characterData:true});apSync();return true};
    if(!watchAp()){let k=0;const t=setInterval(()=>{if(watchAp()||++k>40)clearInterval(t)},300)}
  }
  function off(){document.querySelector(".lh-home")?.remove();document.body.classList.remove("lh-on","lh-dups");document.querySelectorAll(".lh-dup").forEach(k=>k.classList.remove("lh-dup"))}
  function sync(){if(MQ.matches)build();else off()}
  window.LWBHome={sync};
  (MQ.addEventListener?MQ.addEventListener.bind(MQ,"change"):MQ.addListener.bind(MQ))(sync);
  let n=0;const t=setInterval(()=>{sync();if(document.querySelector(".lh-home")||++n>40)clearInterval(t)},250);
})();
