/* LWB phone app look (Mohit, 18 Dec 2026): the Dashboard's "app home" on a PHONE only (760 px and less).
 * Greeting + date filter, one swipe stats card, what needs approval and quick buttons above the Dashboard the role already has.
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
  // One stats card (30 Dec 2026): Sales, Orders, To collect, Cash + Bank and Pending delivery sit in one place; swipe or tap a dot.
  const ART={bottles:["coke-pet","thumsup-pet","maaza-pet"].map(n=>'<img src="assets/ui/'+n+'.webp" alt="">').join("")};
  function hero(box){
    const s=tile("sales"),o=tile("outstanding"),c=tile("cash + bank"),p=tile("pending delivery");
    if(!s&&!o&&!c){if(!box.dataset.wait){box.dataset.wait=1;box.className="la-hero plain";box.innerHTML='<span class="la-skel">Loading today…</span>'}return false}
    [s,o,c,p].forEach(k=>k&&k.classList.add("la-dup"));
    const rg=document.querySelector("#bzDash .bz-rg"),M=(document.getElementById("bzDash")||{})._M,L=M&&M.L,uq=f=>L?new Set(L.map(f).filter(x=>x!=null&&x!=="")).size:null;
    const n=uq(l=>l.oid),pt=uq(l=>l.party),sig=[val(s),val(o),val(c),val(p),sub(s),sub(o),sub(c),sub(p),n,pt,rg&&rg.textContent].join("|");
    if(box.dataset.sig===sig)return true;
    if(!window.LWBPhone)return false;
    box.dataset.sig=sig;box.className="la-hero";
    const go=k=>()=>k.click(),svg=i=>ERPShell.icon(i);
    LWBPhone.deck(box,[
      s&&{k:"s",t:"Sales"+(rg?" · "+rg.textContent.trim():""),big:val(s)||"—",sub:sub(s),cls:"k0",go:go(s),x:n==null?"":'<span class="fx"><span><small>Orders</small><b>'+n+"</b></span><span><small>Parties</small><b>"+pt+"</b></span></span>"},
      n!=null&&{k:"n",t:"Orders",big:String(n),sub:"In this period",cls:"k1",art:ART.bottles,go:()=>{location.href="warehouse-orders.html"}},
      o&&{k:"o",t:"To collect",big:val(o)||"—",sub:sub(o),cls:"k3",art:svg("cash"),go:go(o)},
      c&&{k:"c",t:"Cash + Bank",big:val(c)||"—",sub:sub(c),cls:"k2",art:svg("book"),go:go(c)},
      p&&{k:"p",t:"Pending delivery",big:val(p)||"—",sub:sub(p),cls:"k4",art:svg("truck"),go:go(p)}].filter(Boolean));
    return true;
  }
  // The four newest things waiting for this login (same list the Dashboard already loaded); a tap opens that kind in Approvals.
  function needs(box){
    const secs=(window.__lwbApSecs||[]).filter(s=>s&&s.count),n=secs.reduce((a,s)=>a+(Number(s.count)||0),0);
    const top=secs.flatMap(s=>(s.items||[]).map(it=>({s,it}))).sort((a,b)=>String(b.it.when||"").localeCompare(String(a.it.when||""))).slice(0,4);
    box.hidden=!top.length||!window.LWBPhone;if(box.hidden)return;
    box.innerHTML='<h2>Needs your approval<a href="approvals.html">All '+n+" →</a></h2>"+top.map(({s,it})=>{const nm=it.party||it.ref||s.title;
      return '<a class="la-nr" href="approvals.html#'+esc(s.key)+'"><span class="lp-av" aria-hidden="true">'+esc(LWBPhone.initials(nm))+'</span><span class="lp-nm"><b>'+esc(nm)+"</b><small>"+esc([s.title,it.party?it.ref:""].filter(Boolean).join(" · "))+'</small></span><span class="lp-rr"><b>'+(it.amount==null||it.amount===""?"":"₹"+Math.round(Number(it.amount)||0).toLocaleString("en-IN"))+"</b><small>"+esc(it.when?LWBPhone.ago(it.when):"")+"</small></span></a>"}).join("");
  }
  let PER=null,NEED=null;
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
    el.innerHTML='<div class="la-top"><div class="la-hi"><span class="t"><b>'+esc(hello()+(name?", "+name.charAt(0)+name.slice(1).toLowerCase():""))+"</b><small>"+esc([day,roleEl&&roleEl.textContent.trim()].filter(Boolean).join(" · "))+'</small></span><span class="la-per"></span></div></div>'+
      '<div class="la-hero plain" hidden></div><section class="la-need" aria-label="Needs your approval" hidden></section>'+
      '<nav class="la-grid" aria-label="Quick actions">'+q.map(x=>'<a class="la-q" href="'+esc(x[1])+'"><i>'+ERPShell.icon(x[2])+(x[1]==="approvals.html"&&apN&&apN!=="0"?"<em>"+esc(apN)+"</em>":"")+"</i><span>"+esc(x[0])+"</span></a>").join("")+"</nav>";
    main.prepend(el);document.body.classList.add("la-on");
    // The date filter (same element, same choices) sits beside the greeting; it goes back to its row on a computer.
    const ds=()=>{const f=document.querySelector("#dashboard .erp-pagehead .erp-filters"),to=el.querySelector(".la-per");if(!f||!to)return !!(to&&to.firstChild);PER={f,from:f.parentNode,next:f.nextSibling};to.append(f);return true};
    if(!ds()){let k=0;const ti=setInterval(()=>{if(!el.isConnected||ds()||++k>60)clearInterval(ti)},150)}
    const nb=el.querySelector(".la-need");needs(nb);NEED=()=>needs(nb);document.addEventListener("lwb:approvals",NEED);
    const box=el.querySelector(".la-hero");
    if(role==="admin"){box.hidden=false;
      const tick=()=>hero(box);let w=0;const tw=setInterval(()=>{if(hero(box)||++w>60)clearInterval(tw)},150);
      const rd=document.getElementById("roleDash");if(rd)new MutationObserver(tick).observe(rd,{childList:true,subtree:true});
    }
    // Tasks card (task-side.js) sits under the quick buttons as one small strip; a tap on it opens the list.
    const dock=()=>{const t=document.getElementById("taskSide");if(!t||t.parentElement===el||!el.isConnected)return!!t;
      el.appendChild(t);return true};
    if(!dock()){let k=0;const ti=setInterval(()=>{if(dock()||++k>40)clearInterval(ti)},300)}
    // approvals count arrives a little later
    if(ap)new MutationObserver(()=>{const n=!ap.hidden&&ap.querySelector("b")?ap.querySelector("b").textContent.trim():"",i=el.querySelector('.la-q[href="approvals.html"] i');
      if(!i)return;let em=i.querySelector("em");if(n&&n!=="0"){if(!em){em=document.createElement("em");i.appendChild(em)}em.textContent=n}else if(em)em.remove()}).observe(ap,{childList:true,subtree:true,attributes:true});
  }
  function off(){if(PER){PER.from.insertBefore(PER.f,PER.next&&PER.next.parentNode===PER.from?PER.next:null);PER=null}if(NEED){document.removeEventListener("lwb:approvals",NEED);NEED=null}
    const el=document.querySelector(".la-home");const t=document.getElementById("taskSide"),w=document.querySelector(".tks-wrap");if(t&&w&&t.parentElement===el){t.classList.remove("la-open");w.appendChild(t)}if(el)el.remove();document.body.classList.remove("la-on");document.querySelectorAll(".la-dup").forEach(k=>k.classList.remove("la-dup"))}
  function sync(){if(MQ.matches)build();else off()}
  // Tasks card on any page: one small strip on a phone, a tap on it opens / closes the list.
  document.addEventListener("click",e=>{if(!MQ.matches||!e.target.closest)return;const t=e.target.closest(".tks");if(t&&e.target.closest("h4,.tks-mini"))t.classList.toggle("la-open")});
  window.LWBApp={sync};
  (MQ.addEventListener?MQ.addEventListener.bind(MQ,"change"):MQ.addListener.bind(MQ))(sync);
  let n=0;const t=setInterval(()=>{sync();if(document.querySelector(".la-home")||++n>40)clearInterval(t)},250);
})();
