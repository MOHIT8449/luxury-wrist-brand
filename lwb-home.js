/* LWB premium home (Mohit, 18 Dec 2026): the Dashboard on a COMPUTER (761 px and up), built like the design Mohit
 * approved (Flipkart / Amazon style, emerald + gold):
 *   greeting + Today / 7 days / 30 days / Custom chips (they set the one site date filter, LWBPeriod)
 *   Admin: green Sales banner (orders, parties, salesmen, Collection, Outstanding) + "approvals waiting" card
 *   colour quick buttons (only pages this login's menu allows)
 *   Admin: Orders · Cash in hand · Overdue · Pending dispatch cards, Shop by brand, Recent orders, Needs your approval
 * Numbers come from the Business Overview already on the page (#bzDash._M = admin-business.js model) and the
 * approvals the Dashboard already loaded (window.__lwbApSecs); Recent orders, brand names and Collection are read with
 * the login's own session (same rights as before, no new SQL). ✓ / ✗ run the same steps as the Approvals page.
 * The old graphs (day-wise sales, expenses, brand-wise, P&L, top SKUs, order flow, salesmen) stay below.
 * On a phone this file does nothing (lwb-app.js has the phone home). Loaded by erp-shell.js corp(); styles in lwb-premium.css. */
(function(){
  "use strict";
  if(window.LWBHome)return;
  const MQ=window.matchMedia("(min-width:761px)");
  const esc=v=>String(v==null?"":v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const num=v=>{const n=Number(v);return Number.isFinite(n)?n:0};
  const inr=n=>"₹"+Math.round(num(n)).toLocaleString("en-IN");
  const short=n=>{n=num(n);const a=Math.abs(n),s=n<0?"−":"";return a>=1e7?s+"₹"+(a/1e7).toFixed(2).replace(/\.?0+$/,"")+" Cr":a>=1e5?s+"₹"+(a/1e5).toFixed(a>=1e6?1:2).replace(/\.?0+$/,"")+" L":a>=1e3?s+"₹"+Math.round(a/1e3)+" K":s+"₹"+Math.round(a)};
  const QUICK=[["New PO","order-entry.html","cart"],["New Party","customer-master.html#new","users"],["PO List","warehouse-orders.html","note"],["PO List","my-sales.html#orders","note"],
    ["Receipt","accounts-books.html?v=rec","cash"],["Cash Out","accounts-dashboard.html?new=OUT","cash"],["Cashier","accounts-dashboard.html#cash","cash"],["Dispatch","loading-dispatch.html","truck"],
    ["Stock","inventory.html","stock"],["Ledger","accounts-books.html?v=led","book"],["Bills","party-billing.html","bill"],["Purchase","purchase-register.html","inbox"],
    ["Targets","sales-targets.html","target"],["Call list","party-calls.html","phone"],["Tasks","tasks.html","tasks"],["Reports","reports.html","chart"],
    ["WhatsApp","whatsapp-reports.html","chat"],["Gate Pass","gate-pass.html","truck"],["Returns","driver-returns.html","undo"]];
  const TONES=["t1","t3","t2","t4","t6","t5"];
  const CHIPS=[["today","Today"],["7","7 days"],["30","30 days"],["custom","Custom"]];
  const AP_ICON={rate:"cash",rateask:"cash",market:"chart",po:"cart",change:"note",loadqty:"box",rent:"truck",bank:"cash",stock:"stock",dreturn:"undo",sreturn:"undo",labour:"users",payedit:"note",party:"users"};
  let C=null,ROLE="",COMP=null,EL=null,busy=false;
  function client(){
    if(C)return C;
    if(window.__lwbBellClient)return C=window.__lwbBellClient;
    if(!window.supabase)return null;
    return C=window.__lwbBellClient=window.supabase.createClient("https://qstgwhbgbznxemajtave.supabase.co","sb_publishable_YA2Pow327REqgrWPzVCZiA_nw1F32_o");
  }
  function hello(){const h=new Date().getHours();return h<12?"Good morning":h<17?"Good afternoon":"Good evening"}
  const per=()=>window.LWBPeriod?LWBPeriod.get():null;
  const perName=r=>!r?"":r.key==="today"?"TODAY":r.key==="yday"?"YESTERDAY":r.key==="7"?"LAST 7 DAYS":r.key==="30"?"LAST 30 DAYS":r.key==="month"?"THIS MONTH":"CHOSEN DAYS";
  const model=()=>{const b=document.getElementById("bzDash");return b&&b._M?b._M:null};
  const tile=label=>[...document.querySelectorAll("#bzDash .bz-k")].find(k=>{const s=k.querySelector("small");return s&&s.textContent.trim().toLowerCase()===label});
  const val=k=>{const b=k&&k.querySelector("b");return b?b.textContent.trim():""};
  const sub=k=>{const s=k&&k.querySelector("span");return s?s.innerHTML:""};
  const open=k=>{if(k)k.click()};

  function chips(){
    const r=per();if(!r)return"";
    const on=CHIPS.some(c=>c[0]===r.key)?r.key:"custom";
    return '<div class="lh-seg" role="group" aria-label="Period" data-lwb-period-chips>'+CHIPS.map(c=>'<button type="button" data-p="'+c[0]+'"'+(c[0]===on?' class="on" aria-pressed="true"':' aria-pressed="false"')+">"+c[1]+"</button>").join("")+"</div>"+
      (on==="custom"?'<span class="lh-cus"><input type="date" data-f value="'+esc(r.from)+'" max="'+esc(r.today)+'"><span>to</span><input type="date" data-t value="'+esc(r.to)+'" max="'+esc(r.today)+'"></span>':"");
  }
  function bindChips(box){
    box.querySelectorAll("[data-p]").forEach(b=>b.onclick=()=>{const k=b.dataset.p,r=per();if(k==="custom")LWBPeriod.set("custom",r.from,r.to);else LWBPeriod.set(k)});
    const f=box.querySelector("[data-f]"),t=box.querySelector("[data-t]");
    if(f&&t){const go=()=>{if(f.value&&t.value)LWBPeriod.set("custom",f.value<=t.value?f.value:t.value,f.value<=t.value?t.value:f.value)};f.onchange=go;t.onchange=go}
  }
  function drawHead(){const h=EL&&EL.querySelector(".lh-chips");if(!h)return;h.innerHTML=chips();bindChips(h)}

  async function companies(){
    if(COMP)return COMP;const c=client();if(!c)return [];
    try{const r=await c.from("lwb_companies").select("id,name,color");COMP=r.error?[]:(r.data||[])}catch(e){COMP=[]}
    return COMP;
  }
  // Collection = money received (Accounts IN lines) in the chosen days; empty when Accounts is not readable.
  function collection(M){
    const lines=(M&&M.acc&&M.acc.lines)||[];if(!M||!M.acc)return null;
    return lines.filter(l=>l.kind==="IN").reduce((a,l)=>a+num(l.amount),0);
  }

  function banner(M){
    const box=EL.querySelector(".lh-ban");if(!box)return;
    const s=tile("sales"),o=tile("outstanding"),r=per();
    if(!M||!s){box.innerHTML='<div class="lh-t"><small>'+esc(perName(r)||"SALES")+'</small><h2 class="lh-skel">Loading…</h2></div>';return}
    const L=M.L||[],po=new Set(L.map(l=>l.oid)).size,pt=new Set(L.map(l=>l.party).filter(Boolean)).size,sm=new Set(L.map(l=>l.sm).filter(Boolean)).size;
    const col=collection(M);
    box.innerHTML='<button type="button" class="lh-t" data-k="s"><small>'+esc(perName(r))+(r&&r.key==="today"?" · "+esc(new Date().toLocaleDateString("en-IN",{day:"numeric",month:"short",timeZone:"Asia/Kolkata"}).toUpperCase()):"")+"</small>"+
      "<h2>"+esc(inr(M.S?M.S.sales:0))+' <span class="w">sales</span></h2><span>'+po+" order"+(po==1?"":"s")+" · "+pt+" part"+(pt==1?"y":"ies")+" · "+sm+" salesm"+(sm==1?"an":"en")+(sub(s)?" · "+sub(s):"")+"</span></button>"+
      '<div class="lh-ps">'+(col!=null?'<button type="button" class="lh-p" data-k="c"><small>Collection</small><b>'+esc(short(col))+"</b></button>":"")+
      (o?'<button type="button" class="lh-p gold" data-k="o"><small>Outstanding</small><b>'+esc(val(o)||"—")+"</b></button>":"")+"</div>";
    box.querySelector('[data-k="s"]').onclick=()=>open(s);
    const ob=box.querySelector('[data-k="o"]');if(ob)ob.onclick=()=>open(o);
    const cb=box.querySelector('[data-k="c"]');if(cb)cb.onclick=()=>{location.href="accounts-books.html?v=rec"};
  }
  function apSecs(){return (window.__lwbApSecs||[]).filter(s=>s&&s.count)}
  function apCard(){
    const card=EL.querySelector(".lh-ap");if(!card)return;
    const secs=apSecs(),n=secs.reduce((a,s)=>a+num(s.count),0);
    card.classList.toggle("zero",!n);
    card.innerHTML='<div><h3>'+(n?n+" approval"+(n==1?"":"s")+" waiting for you":"Nothing waiting for approval")+"</h3><p>"+
      esc(n?secs.slice(0,3).map(s=>s.count+" "+String(s.title||"").toLowerCase()).join(" · "):"New POs, rate changes and bank entries come here")+"</p></div>"+
      '<div class="lh-row"><a class="lh-btn pri" href="approvals.html">'+(n?"Review now":"Open Approvals")+'</a><a class="lh-btn" href="tasks.html">My tasks</a></div>';
    const em=EL.querySelector('.lh-q[href="approvals.html"] em');if(em){em.hidden=!n;em.textContent=n>99?"99+":String(n)}
  }
  function kpis(M){
    const box=EL.querySelector(".lh-kpis");if(!box)return;
    if(!M){box.innerHTML="";return}
    const L=M.L||[],po=new Set(L.map(l=>l.oid)).size,s=tile("sales"),o=tile("outstanding"),p=tile("pending delivery"),cb=tile("cash + bank");
    const over=o&&o.querySelector("span em")?o.querySelector("span em").textContent.trim():"";
    const k=(cls,icon,label,big,line,key,tone)=>'<button type="button" class="lh-k" data-k="'+key+'"><i class="'+cls+'">'+ERPShell.icon(icon)+"</i><span><small>"+esc(label)+'</small><b class="'+(tone||"")+'">'+esc(big)+"</b><em>"+line+"</em></span></button>";
    box.innerHTML=
      k("t1","cart","Orders",String(po),sub(s)||"&nbsp;","s")+
      k("t2","cash","Cash in hand",M.cash==null?"Not set":short(M.cash),M.acc?'<span class="mut">Bank '+esc(short(M.bank))+"</span>":'<span class="mut">Accounts</span>',"c")+
      k("t4","tasks","Overdue",over||"—",o?'<span class="dn">past credit days</span>':'<span class="mut">Billing &amp; Outstanding</span>',"o",over?"red":"")+
      k("t6","truck","Pending dispatch",val(p)||"—",p&&p.querySelector("span")?'<span class="mut">'+esc(p.querySelector("span").textContent.trim())+"</span>":"&nbsp;","p");
    const map={s,c:cb,o,p};box.querySelectorAll("[data-k]").forEach(b=>b.onclick=()=>open(map[b.dataset.k]));
  }
  async function brands(M){
    const box=EL.querySelector(".lh-brands");if(!box)return;
    if(!M||!M.brand){box.hidden=true;return}
    const comp=await companies();const byId=new Map(comp.map(c=>[String(c.id),c]));
    const cnt=new Map();for(const l of M.L||[]){const k=String(l.brand==null?"":l.brand);if(!cnt.has(k))cnt.set(k,new Set());cnt.get(k).add(l.oid)}
    const rows=[...M.brand].filter(([,b])=>b.sales>0).sort((a,b)=>b[1].sales-a[1].sales);
    if(!rows.length){box.hidden=true;return}box.hidden=false;
    const show=rows.length>6?rows.slice(0,5):rows,rest=rows.length>6?rows.slice(5):[];
    const card=(name,color,big,line,id)=>'<button type="button" class="lh-br" data-b="'+esc(id)+'"><span class="lg" style="background:'+esc(color||"#445161")+'">'+esc(name)+"</span><b>"+esc(big)+"</b><small>"+esc(line)+"</small></button>";
    box.innerHTML='<h4>Shop by brand<a href="companies.html">View all →</a></h4><div class="lh-brs">'+
      show.map(([id,b])=>{const c=byId.get(String(id))||{},n=(cnt.get(String(id))||new Set()).size;return card(c.name||(id?"Brand":"No brand"),c.color,short(b.sales),n+" order"+(n==1?"":"s"),c.name||"")}).join("")+
      (rest.length?card("+ More","#445161",rest.length+" brands",short(rest.reduce((a,x)=>a+x[1].sales,0)),""):"")+"</div>";
    // A tap opens the brand's SKU list from the Brand-wise table below (same popup as before).
    box.querySelectorAll(".lh-br").forEach(b=>b.onclick=()=>{const n=b.dataset.b.toLowerCase();
      const tr=[...document.querySelectorAll("#bzDash .bz-t tbody tr")].find(t=>{const x=t.querySelector("td b");return x&&n&&x.textContent.trim().toLowerCase()===n});
      if(tr)tr.click();else location.href="companies.html"});
  }
  const ST={delivered:["Delivered","ok"],dispatched:["Dispatched","ok"],invoiced:["Billed","blue"],loaded:["Loaded","blue"],approved:["Approved","new"],
    pending:["Pending approval","pend"],pending_approval:["Pending approval","pend"],submitted:["Pending approval","pend"],cancelled:["Cancelled","red"],rejected:["Rejected","red"],on_hold:["On hold","red"]};
  async function orders(M){
    const box=EL.querySelector(".lh-orders");if(!box)return;const c=client();if(!c)return;
    let rows=[];
    try{const r=await c.from("orders").select("id,order_no,order_date,created_at,customer_name,sales_person,status,total_amount").order("created_at",{ascending:false}).limit(8);rows=r.error?[]:(r.data||[])}catch(e){}
    const comp=await companies(),byId=new Map(comp.map(x=>[String(x.id),x.name]));
    const br=new Map();for(const l of (M&&M.CL)||[]){if(!br.has(l.oid))br.set(l.oid,new Set());if(l.brand!=null&&byId.get(String(l.brand)))br.get(l.oid).add(byId.get(String(l.brand)))}
    const day=v=>{const d=new Date(v);return isNaN(d)?"":d.toLocaleDateString("en-IN",{day:"numeric",month:"short",timeZone:"Asia/Kolkata"})};
    box.innerHTML='<h4>Recent orders<a href="warehouse-orders.html">All orders →</a></h4>'+(rows.length?'<table class="lh-tb" data-noreflow><thead><tr><th class="po">PO #</th><th>Party</th><th class="n am">Amount</th><th class="st">Status</th><th class="vw"></th></tr></thead><tbody>'+
      rows.map(o=>{const st=String(o.status||"").toLowerCase(),s=ST[st]||[st?st.charAt(0).toUpperCase()+st.slice(1).replace(/_/g," "):"—","new"];const b=[...(br.get(o.id)||[])].join(", ");
        return '<tr><td class="mut">'+esc(o.order_no||"—")+"</td><td><b>"+esc(o.customer_name||"—")+'</b><small class="mut">'+esc([o.sales_person,day(o.order_date||o.created_at),b].filter(Boolean).join(" · "))+'</small></td><td class="n"><b>'+esc(inr(o.total_amount))+'</b></td><td><span class="lh-bd '+s[1]+'">'+esc(s[0])+'</span></td><td><a class="lh-btn sm" href="warehouse-orders.html?find='+encodeURIComponent(o.order_no||"")+'">View</a></td></tr>'}).join("")+"</tbody></table>":'<div class="lh-empty">No orders yet.</div>');
  }
  function apList(){
    const box=EL.querySelector(".lh-aps");if(!box)return;
    const secs=apSecs(),n=secs.reduce((a,s)=>a+num(s.count),0);
    const items=[];for(const s of secs)for(const it of (s.items||[]))items.push({s,it});
    const top=items.sort((a,b)=>String(b.it.when||"").localeCompare(String(a.it.when||""))).slice(0,5);
    box.innerHTML='<h4>Needs your approval<a href="approvals.html">'+(n?"All "+n+" →":"Approvals →")+"</a></h4>"+(top.length?top.map(({s,it},i)=>{
      const ok=(it.acts||[]).find(a=>a.kind==="ok"&&!a.ask&&!it.field),no=(it.acts||[]).find(a=>a.kind==="no");
      const line=[it.party,it.amount!=null&&it.amount!==""?inr(it.amount):"",it.person?"by "+it.person:""].filter(Boolean).join(" · ");
      return '<div class="lh-a" data-i="'+i+'"><i class="t'+(i%6+1)+'">'+ERPShell.icon(AP_ICON[s.key]||"shield")+'</i><a class="tx" href="'+esc(s.page||"approvals.html")+'"><b>'+esc(s.title)+(it.ref?" · "+esc(it.ref):"")+"</b><small>"+esc(line||(it.lines||[])[0]||"")+"</small></a>"+
        '<span class="act">'+(ok?'<button type="button" class="yes" data-a="ok" title="'+esc(ok.t)+'" aria-label="Approve">'+ERPShell.icon("check")+"</button>":"")+
        (no?'<button type="button" class="no" data-a="no" title="'+esc(no.t)+'" aria-label="Reject">✕</button>':"")+(!ok&&!no?'<a class="lh-btn sm" href="approvals.html">Open</a>':"")+"</span></div>"}).join(""):'<div class="lh-empty">✓ Nothing waiting for your approval.</div>');
    box.querySelectorAll(".lh-a [data-a]").forEach(b=>b.onclick=async()=>{
      const {s,it}=top[Number(b.closest(".lh-a").dataset.i)],kind=b.dataset.a,a=(it.acts||[]).find(x=>x.kind===kind);if(!a||busy)return;
      const c=client();if(!c)return;
      let why=null;
      if(kind==="ok"){const q=a.confirm||("Approve "+s.title+(it.ref?" · "+it.ref:"")+(it.party?"\n"+it.party:"")+"?");if(!(await (ERPShell.confirm||window.confirm)(q)))return}
      else if(!a.ask&&a.confirm){if(!(await (ERPShell.confirm||window.confirm)(a.confirm)))return}
      else{why=await (ERPShell.prompt||window.prompt)(a.ask||"Why is it rejected?");if(why==null||!String(why).trim())return}
      busy=true;b.disabled=true;
      try{await (kind==="ok"?a.run(c,it,undefined):a.run(c,it,undefined,why));
        it._done=true;s.items=s.items.filter(x=>x!==it);s.count=Math.max(0,num(s.count)-1);
        if(ERPShell.toast)ERPShell.toast(kind==="ok"?"Approved":"Rejected");
        const pill=document.getElementById("apPill");if(pill&&pill.querySelector("b")){const t=apSecs().reduce((x,y)=>x+num(y.count),0);pill.querySelector("b").textContent=t>99?"99+":String(t)}
        apCard();apList();
      }catch(e){(ERPShell.alert||window.alert)((e&&e.message)||"Could not save. Please open Approvals.")}
      finally{busy=false;b.disabled=false}
    });
  }
  let tmr=0;
  function paint(){clearTimeout(tmr);tmr=setTimeout(()=>{if(!EL||!EL.isConnected)return;const M=model();
    banner(M);kpis(M);brands(M);
    const sig=M?String((M.L||[]).length)+"|"+(M.S&&M.S.sales):"";if(EL.dataset.osig!==sig){EL.dataset.osig=sig;orders(M)}
    ["sales","outstanding","cash + bank","pending delivery"].forEach(l=>{const t=tile(l);if(t)t.classList.add("lh-dup")});
    document.body.classList.toggle("lh-dups",!!M);
  },120)}

  function build(){
    const main=document.querySelector("main#dashboard");
    if(!main||!MQ.matches||!window.ERPShell||document.querySelector(".lh-home"))return;
    ROLE=document.body.dataset.laRole||"";if(!ROLE)return;
    const who=document.querySelector(".erp-side-who b"),name=(who&&who.textContent.trim().split(/\s+/)[0])||"";
    const allowed=new Set();try{ERPShell.menuForMe(ROLE).forEach(g=>g.items.forEach(i=>allowed.add(i.h.split("#")[0])))}catch(e){}
    const seen=new Set(),q=QUICK.filter(x=>{const p=x[1].split(/[#?]/)[0];if(!allowed.has(p)||seen.has(x[0]))return false;seen.add(x[0]);return true}).slice(0,10);
    const admin=ROLE==="admin";
    EL=document.createElement("section");EL.className="lh-home";EL.setAttribute("aria-label","Home");
    EL.innerHTML='<div class="lh-hi"><h1>'+esc(hello()+(name?", "+name.charAt(0)+name.slice(1).toLowerCase():""))+"</h1><small>Here’s "+(admin?"your business":"your work")+' at a glance</small><span class="grow"></span><div class="lh-chips"></div></div>'+
      (admin?'<div class="lh-top"><div class="lh-ban"></div><div class="lh-ap"></div></div>':"")+
      (q.length?'<nav class="lh-tiles" aria-label="Quick actions" style="--n:'+q.length+'">'+q.map((x,i)=>'<a class="lh-q" href="'+esc(x[1])+'"><i class="'+TONES[i%TONES.length]+'">'+ERPShell.icon(x[2])+(x[1]==="approvals.html"?"<em hidden></em>":"")+"</i><span>"+esc(x[0])+"</span></a>").join("")+"</nav>":"")+
      (admin?'<div class="lh-kpis"></div><div class="lh-two"><section class="lh-card lh-orders"></section><div class="lh-mid"><section class="lh-card lh-aps"></section><section class="lh-card lh-brands" hidden></section></div><div class="lh-tk"></div></div>':"");
    const head=main.querySelector(":scope>.erp-pagehead,:scope>.tks-wrap>.tks-body>.erp-pagehead");
    if(head)head.after(EL);else main.prepend(EL);
    // One top row (Mohit, 18 Dec 2026 "no blank space"): greeting · party / PO search · brand · refresh · dates.
    // The search box and the brand / refresh row are moved here (same elements, same ids), and go back on a phone.
    const hi=EL.querySelector(".lh-hi"),hs=document.getElementById("heroSearch"),sb=hs&&hs.closest(".hero-search");
    if(admin&&sb){HOME_SB={el:sb,from:sb.parentNode,next:sb.nextSibling};hi.querySelector(".grow").replaceWith(sb)}
    if(admin&&head){HOME_HEAD=head;hi.querySelector(".lh-chips").before(head)}
    if(admin)dock();
    document.body.classList.add("lh-on");
    drawHead();if(window.LWBPeriod)LWBPeriod.on(()=>{drawHead();paint()});
    if(admin){
      paint();apCard();apList();
      const rd=document.getElementById("roleDash")||main;new MutationObserver(m=>{if(m.some(x=>!EL.contains(x.target)))paint()}).observe(rd,{childList:true,subtree:true,characterData:true});
      document.addEventListener("lwb:approvals",()=>{apCard();apList()});
      document.addEventListener("lwb:bizready",paint);
    }
  }
  // Team pending (task-side.js) sits in the third column of the home instead of a rail beside the whole page.
  let HOME_SB=null,HOME_HEAD=null,dk=0;
  function dock(){clearInterval(dk);let n=0;const go=()=>{const ts=document.getElementById("taskSide"),slot=EL&&EL.querySelector(".lh-tk");
      if(ts&&slot&&ts.parentNode!==slot){slot.append(ts);document.body.classList.add("lh-tks")}return !!ts};
    if(!go())dk=setInterval(()=>{if(go()||++n>60)clearInterval(dk)},500)}
  function off(){clearInterval(dk);
    const ts=document.getElementById("taskSide"),w=document.querySelector(".tks-wrap");if(ts&&w&&EL&&EL.contains(ts))w.append(ts);
    if(HOME_SB&&HOME_SB.from)HOME_SB.from.insertBefore(HOME_SB.el,HOME_SB.next&&HOME_SB.next.parentNode===HOME_SB.from?HOME_SB.next:null);
    const m=document.querySelector("main#dashboard"),hb=m&&(m.querySelector(".tks-body")||m);if(HOME_HEAD&&hb)hb.prepend(HOME_HEAD);
    HOME_SB=HOME_HEAD=null;document.body.classList.remove("lh-tks");
    document.querySelector(".lh-home")?.remove();EL=null;document.body.classList.remove("lh-on","lh-dups");document.querySelectorAll(".lh-dup").forEach(k=>k.classList.remove("lh-dup"))}
  function sync(){if(MQ.matches)build();else off()}
  window.LWBHome={sync,paint};
  (MQ.addEventListener?MQ.addEventListener.bind(MQ,"change"):MQ.addListener.bind(MQ))(sync);
  let n=0;const t=setInterval(()=>{sync();if(document.querySelector(".lh-home")||++n>40)clearInterval(t)},250);
})();
