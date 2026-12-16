/* LUXURY WRIST BRAND ERP — Ctrl K search (Mohit, 17 Dec 2026).
   "Party ka naam likhte hi wahin se naya order, payment entry ya ledger khol sakein."
   Loaded by erp-shell.js on every ERP page. Opens with Ctrl K / Cmd K, or a tap / click on the top-bar search.

   One box finds:
     1. Parties (Customer / Party Master; RLS decides what each login can see — a salesman only his parties)
     2. For the marked party: New order · Receive payment · Ledger · Outstanding — only the ones this login
        may open (same page list as the menu); the page itself checks again
     3. Recent orders of that party (last 5)
     4. Pages / modules (same matching as Module Search)
   Empty box: recent parties and quick actions. ↑ ↓ move, Enter opens, Tab jumps section, Esc closes.
   A word that matches nothing (e.g. a Cashbook code) is handed back to the shell (onWord) as before.
   Read only: nothing is written to the database. */
(function(){
  if(window.LWBCmdK)return;
  const D=document,RKEY="lwbCmdRecent";
  const css=`
.lwb-ck{position:fixed;inset:0;z-index:2147482500;background:rgba(0,30,36,.42);display:flex;align-items:flex-start;justify-content:center;padding:9vh 12px 12px;box-sizing:border-box;font:14px/1.4 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.lwb-ck[hidden]{display:none}
.lwb-ck *{box-sizing:border-box}
.lwb-ck .bx{width:640px;max-width:100%;max-height:78vh;display:flex;flex-direction:column;background:#fff;color:#0f1f23;border-radius:14px;box-shadow:0 24px 60px rgba(0,30,36,.35);overflow:hidden;border-top:3px solid #c9a24a}
.lwb-ck .in{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid #e1e7e6}
.lwb-ck .in svg{width:20px;height:20px;color:#00434d;flex:none}
.lwb-ck .in input{flex:1;min-width:0;border:0!important;outline:0!important;box-shadow:none!important;text-transform:none!important;height:auto!important;min-height:0!important;margin:0!important;font:500 16px/1.3 inherit;font-family:inherit;color:#0f1f23;background:transparent!important;padding:4px 0!important}
.lwb-ck kbd{font:600 11px/1 inherit;font-family:inherit;border:1px solid #d5dcdb;border-bottom-width:2px;border-radius:5px;padding:3px 6px;color:#5f6f73;background:#f7f9f8;white-space:nowrap}
.lwb-ck .x{border:0;background:#f3f5f4;color:#334247;border-radius:8px;height:30px;padding:0 10px;font:600 12px inherit;font-family:inherit;cursor:pointer}
.lwb-ck .ls{overflow-y:auto;overscroll-behavior:contain;padding:4px 0 6px}
.lwb-ck .g{font-size:11px;font-weight:700;color:#5f6f73;text-transform:uppercase;letter-spacing:.06em;padding:10px 16px 4px;display:flex;gap:8px;align-items:center}
.lwb-ck .g .n{font-weight:600;text-transform:none;letter-spacing:0;color:#8a989b}
.lwb-ck a.it{display:flex;align-items:center;gap:10px;padding:8px 16px;min-height:40px;color:#334247;text-decoration:none;cursor:pointer}
.lwb-ck a.it .ic{width:28px;height:28px;border-radius:8px;display:grid;place-items:center;background:#eaf4f3;color:#00434d;flex:none}
.lwb-ck a.it .ic svg{width:16px;height:16px}
.lwb-ck a.it.pa .ic{background:#fbf6e9;color:#8a6a1c}
.lwb-ck a.it.ac .ic{background:#00434d;color:#fff}
.lwb-ck a.it .t{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lwb-ck a.it .t b{color:#0f1f23;font-weight:650}
.lwb-ck a.it .s{margin-left:auto;color:#5f6f73;font-size:12px;white-space:nowrap;flex:none;text-align:right}
.lwb-ck a.it .s b{color:#0f1f23;font-weight:700}
.lwb-ck a.it .s .due{color:#c4231d;font-weight:700}
.lwb-ck a.it.on{background:#eaf4f3;box-shadow:inset 3px 0 0 #c9a24a}
.lwb-ck a.it.on .t b{color:#00434d}
.lwb-ck a.it:hover{background:#f3f8f7}
.lwb-ck mark{background:none;color:#8a6a1c;font-weight:800}
.lwb-ck .pill{display:inline-block;font-size:11px;font-weight:700;padding:1px 7px;border-radius:20px;margin-left:6px;vertical-align:1px}
.lwb-ck .p-ok{background:#e8f6ee;color:#0f7a43}.lwb-ck .p-w{background:#fff4e2;color:#a85f00}.lwb-ck .p-b{background:#fdeeed;color:#c4231d}.lwb-ck .p-n{background:#eef2f1;color:#334247}
.lwb-ck .em{padding:18px 16px;color:#5f6f73;text-align:center}
.lwb-ck .ft{display:flex;gap:14px;padding:8px 16px;border-top:1px solid #e1e7e6;background:#f7f9f8;font-size:12px;color:#5f6f73;flex-wrap:wrap}
.lwb-ck .ft span{display:inline-flex;gap:5px;align-items:center}
.lwb-ck .ft .r{margin-left:auto}
.lwb-ck .in input.q:focus,.lwb-ck .in input.q:focus-visible{outline:0!important;box-shadow:none!important;border:0!important}
.lwb-ck .in:focus-within{background:#fbf6e9}
@media (max-width:640px){
  .lwb-ck{padding:0;align-items:stretch}
  .lwb-ck .bx{max-height:none;height:100%;border-radius:0;border-top:0}
  .lwb-ck .in{padding:10px 12px;border-bottom:2px solid #c9a24a}
  .lwb-ck .in kbd{display:none}
  .lwb-ck .ls{flex:1}
  .lwb-ck a.it{padding:9px 12px;min-height:48px}
  .lwb-ck .g{padding:12px 12px 4px}
  .lwb-ck .ft{display:none}
}
@media (min-width:641px){.lwb-ck .x{display:none}}
@media (prefers-reduced-motion:no-preference){.lwb-ck .bx{animation:lwbCkIn .14s ease-out}@keyframes lwbCkIn{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}}`;
  const P={
    search:'<circle cx="11" cy="11" r="7"/><path d="M21 21l-4-4"/>',
    party:'<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6 7-6s7 2 7 6"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',
    cash:'<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18M7 15h3"/>',
    book:'<path d="M4 19V5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2zM8 7h8"/>',
    due:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    doc:'<path d="M6 2h9l5 5v15H6zM14 2v6h6"/>',
    page:'<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M9 21V9"/>',
    clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'};
  const ico=k=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(P[k]||P.page)+"</svg>";
  const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const clean=s=>String(s==null?"":s).replace(/\s+/g," ").trim();
  const norm=s=>clean(s).toLowerCase().replace(/श्री/g,"shree ").replace(/\b(shri|sri|shre)\b/g,"shree").replace(/\s+/g," ").trim();
  const words=q=>norm(q).split(" ").filter(Boolean);
  const inr=n=>"₹"+Math.round(Number(n)||0).toLocaleString("en-IN");
  function hl(text,ws){let t=esc(text);ws.filter(w=>w.length>0).forEach(w=>{const re=new RegExp("("+w.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+")","ig");t=t.replace(re,"<mark>$1</mark>")});return t}

  // ---- data ----
  function client(){
    if(!window.supabase||!window.supabase.createClient)return null;
    if(!client.c)client.c=window.supabase.createClient("https://qstgwhbgbznxemajtave.supabase.co","sb_publishable_YA2Pow327REqgrWPzVCZiA_nw1F32_o");
    return client.c;
  }
  function uid(){try{const a=JSON.parse(localStorage.getItem("sb-qstgwhbgbznxemajtave-auth-token")||"null");return (a&&a.user&&a.user.id)||""}catch(e){return ""}}
  let parties=null,pLoad=null,pTried=false; // pTried: one wait per opening, so a failed read never loops
  function loadParties(){
    const u=uid();if(parties&&parties.u===u)return Promise.resolve(parties);
    if(pLoad)return pLoad;
    try{const c=JSON.parse(sessionStorage.getItem("lwbCkP:"+u)||"null");if(c&&c.u===u&&Date.now()-c.t<30*60e3){parties=c;return Promise.resolve(c)}}catch(e){}
    pLoad=(async()=>{
      try{
        const db=client();if(!db||!u)return null;
        const r=await db.from("lwb_customer_master").select("customer_name,city,area").eq("is_active",true).order("customer_name").limit(5000);
        const seen=new Set(),list=[];
        for(const x of (r&&r.data)||[]){const n=clean(x.customer_name);if(!n||seen.has(n.toLowerCase()))continue;seen.add(n.toLowerCase());list.push({n,k:norm(n),c:clean(x.area||x.city||"")})}
        parties={t:Date.now(),u,list};
        if(list.length)try{sessionStorage.setItem("lwbCkP:"+u,JSON.stringify(parties))}catch(e){}
        return parties;
      }catch(e){return null}finally{pLoad=null}
    })();
    return pLoad;
  }
  const ordCache=new Map();
  async function loadOrders(name){
    if(ordCache.has(name))return ordCache.get(name);
    const db=client();if(!db)return [];
    try{
      const r=await db.from("orders").select("id,order_no,order_date,status,total_amount").eq("customer_name",name).order("order_date",{ascending:false}).limit(5);
      const rows=(r&&r.data)||[];ordCache.set(name,rows);return rows;
    }catch(e){return []}
  }
  function recent(){try{return JSON.parse(localStorage.getItem(RKEY)||"[]").filter(x=>typeof x==="string").slice(0,5)}catch(e){return []}}
  function remember(n){try{const a=[n,...recent().filter(x=>x!==n)].slice(0,8);localStorage.setItem(RKEY,JSON.stringify(a))}catch(e){}}

  // ---- what this login may open ----
  let cfg={items:[],role:"",can:()=>false,find:null,onWord:null};
  function partyActions(n){
    const c=cfg.can,e=encodeURIComponent(n),out=[],role=cfg.role;
    if(c("order-entry.html")&&role!=="driver")out.push({i:"plus",t:"New order for <b>"+esc(n)+"</b>",h:"order-entry.html?party="+e,s:"N",ac:1});
    if(c("accounts-books.html")){
      if(role==="admin"||role==="accounts")out.push({i:"cash",t:"Receive payment from <b>"+esc(n)+"</b>",h:"accounts-books.html?v=out&party="+e+"&pay=1",s:"P"});
      out.push({i:"book",t:"Ledger · <b>"+esc(n)+"</b>",h:"accounts-books.html?v=led&party="+e,s:"L"});
      out.push({i:"due",t:"Outstanding bills · <b>"+esc(n)+"</b>",h:"accounts-books.html?v=out&party="+e,s:"O"});
    }else if(c("party-ledger.html"))out.push({i:"book",t:"Ledger · <b>"+esc(n)+"</b>",h:"party-ledger.html?party="+e,s:"L"});
    return out;
  }
  function orderHref(o){
    if(cfg.can("warehouse-orders.html"))return "warehouse-orders.html?find="+encodeURIComponent(o.order_no||"");
    if(cfg.can("my-sales.html"))return "my-sales.html#orders";
    return "";
  }
  function stPill(s){
    const v=String(s||"").toLowerCase();
    const k=/deliver|complete/.test(v)?"ok":/cancel|reject/.test(v)?"b":/pending|draft|wait/.test(v)?"w":"n";
    return v?'<span class="pill p-'+k+'">'+esc(v.replace(/_/g," "))+"</span>":"";
  }
  const dmy=d=>{const x=String(d||"").slice(0,10).split("-");return x.length===3?x[2]+"/"+x[1]:""};

  // ---- UI ----
  let root,inp,ls,rows=[],pos=0,openedAt=0,lastQ=null,focusParty="";
  function build(){
    if(root)return;
    const st=D.createElement("style");st.id="lwb-ck-css";st.textContent=css;D.head.appendChild(st);
    root=D.createElement("div");root.className="lwb-ck";root.hidden=true;root.setAttribute("role","dialog");root.setAttribute("aria-modal","true");root.setAttribute("aria-label","Search");root.dataset.nosuggest="";root.dataset.nocaps="";
    root.innerHTML='<div class="bx"><div class="in">'+ico("search")+'<input class="q" type="text" autocomplete="off" spellcheck="false" placeholder="Party, order no. or page… e.g. shree, ledger" aria-label="Search party, order or page"><kbd>Esc</kbd><button type="button" class="x">Close</button></div>'+
      '<div class="ls" role="listbox"></div>'+
      '<div class="ft"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Tab</kbd> next section</span><span class="r">Ctrl K from any page</span></div></div>';
    D.body.appendChild(root);
    inp=root.querySelector("input");ls=root.querySelector(".ls");
    root.addEventListener("mousedown",e=>{if(e.target===root)close()});
    root.querySelector(".x").onclick=close;
    inp.addEventListener("input",()=>{focusParty="";render()});
    inp.addEventListener("keydown",key);
    ls.addEventListener("mousemove",e=>{const a=e.target.closest("a.it");if(a){const n=Number(a.dataset.n);if(n!==pos){pos=n;mark()}}});
    ls.addEventListener("click",e=>{const a=e.target.closest("a.it");if(!a)return;e.preventDefault();go(Number(a.dataset.n))});
  }
  function mark(){ls.querySelectorAll("a.it").forEach(a=>{const on=Number(a.dataset.n)===pos;a.classList.toggle("on",on);a.setAttribute("aria-selected",String(on));if(on)a.scrollIntoView({block:"nearest"})})}
  function go(n){
    const r=rows[n];if(!r)return;
    if(r.party&&!r.h){focusParty=r.party;remember(r.party);render();return}
    if(r.party)remember(r.party);
    if(r.h){close();location.href=r.h}
  }
  function key(e){
    if(focusParty&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&/^[npolNPOL]$/.test(e.key)){const n=rows.findIndex(r=>r.k===e.key.toUpperCase());e.preventDefault();if(n>=0)go(n);return}
    if(e.key==="Escape"){e.preventDefault();e.stopPropagation();if(focusParty){focusParty="";render()}else close();return}
    if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();if(!rows.length)return;pos=(pos+(e.key==="ArrowDown"?1:rows.length-1))%rows.length;mark();return}
    if(e.key==="Tab"&&rows.length){e.preventDefault();const g=rows[pos]&&rows[pos].g;let n=pos;for(let i=1;i<=rows.length;i++){const j=(pos+(e.shiftKey?-i:i)+rows.length)%rows.length;if(rows[j].g!==g){n=j;break}}
      if(e.shiftKey){const g2=rows[n].g;while(n>0&&rows[n-1].g===g2)n--}pos=n;mark();return}
    if(e.key==="Enter"){e.preventDefault();
      if(rows[pos])return go(pos);
      const w=inp.value.trim();if(w&&cfg.onWord&&/^[A-Za-z0-9_-]{3,64}$/.test(w)){close();cfg.onWord(w)}
    }
  }
  function section(title,list,note){
    if(!list.length)return "";
    let h='<div class="g">'+esc(title)+(note?'<span class="n">'+esc(note)+"</span>":"")+"</div>";
    list.forEach(r=>{r.g=title;const n=rows.length;rows.push(r);
      h+='<a class="it'+(r.cls?" "+r.cls:"")+'" role="option" data-n="'+n+'" href="'+esc(r.h||"#")+'"><span class="ic">'+ico(r.i)+'</span><span class="t">'+r.t+'</span><span class="s">'+(r.s||"")+"</span></a>"});
    return h;
  }
  let seq=0;
  async function render(){
    const my=++seq,q=inp.value,ws=words(q);rows=[];pos=0;let h="";
    const P=parties&&parties.u===uid()?parties.list:null;
    if(focusParty){
      h+=section("Party",[{i:"party",cls:"pa",t:"<b>"+esc(focusParty)+"</b>",party:focusParty,h:"",s:"press a letter · Esc back"}]);
      h+=section("Do it for this party",partyActions(focusParty).map(a=>({...a,k:a.s,cls:a.ac?"ac":"",party:focusParty,s:a.s?"<kbd>"+a.s+"</kbd>":""})));
      h+='<div data-ord></div>';
      ls.innerHTML=h;pos=Math.min(1,rows.length-1);mark();
      fillOrders(my,focusParty);return;
    }
    if(!ws.length){
      const rc=recent();
      h+=section("Recent parties",rc.map(n=>({i:"clock",cls:"pa",t:"<b>"+esc(n)+"</b>",party:n,s:"open actions ›"})));
      const quick=[];
      if(cfg.can("order-entry.html")&&cfg.role!=="driver")quick.push({i:"plus",cls:"ac",t:"<b>New order</b>",h:"order-entry.html"});
      if(cfg.can("accounts-books.html")){quick.push({i:"book",t:"<b>Ledger &amp; Outstanding</b>",h:"accounts-books.html"})}
      if(cfg.can("warehouse-orders.html"))quick.push({i:"doc",t:"<b>PO / Sales list</b>",h:"warehouse-orders.html"});
      else if(cfg.can("my-sales.html"))quick.push({i:"doc",t:"<b>My orders</b>",h:"my-sales.html#orders"});
      h+=section("Quick actions",quick);
      if(!rows.length)h+='<div class="em">Type a party name, order no. or page name</div>';
      ls.innerHTML=h;mark();
      if(!P)loadParties();
      return;
    }
    // parties
    let pm=[];
    if(P){
      for(const p of P){if(ws.every(w=>p.k.includes(w))){pm.push({p,s:(p.k.startsWith(ws[0])?0:p.k.includes(" "+ws[0])?1:2)});}}
      pm.sort((a,b)=>a.s-b.s||a.p.n.localeCompare(b.p.n));
    }
    const top=pm.slice(0,5).map(x=>x.p);
    h+=section("Parties",top.map(p=>({i:"party",cls:"pa",t:"<b>"+hl(p.n,ws)+"</b>",party:p.n,s:(p.c?esc(p.c)+" · ":"")+"actions ›"})),pm.length>5?pm.length+" found":"");
    // actions for the best party
    if(top[0])h+=section("Do it for "+top[0].n,partyActions(top[0].n).map(a=>({...a,cls:a.ac?"ac":"",party:top[0].n,s:""})));
    // order no.
    const oq=q.trim();
    if(/\d{3,}/.test(oq)&&(cfg.can("warehouse-orders.html")||cfg.can("my-sales.html")))h+=section("Order",[{i:"doc",t:"Find order <b>"+esc(oq)+"</b> in PO list",h:cfg.can("warehouse-orders.html")?"warehouse-orders.html?find="+encodeURIComponent(oq):"my-sales.html#orders"}]);
    // pages
    const pages=(cfg.find?cfg.find(cfg.items,q):[]).slice(0,6);
    h+=section("Pages",pages.map(i=>({i:"page",t:"<b>"+hl(i.t,ws)+"</b>",h:i.h,s:esc(i.g||"Home")})));
    if(top[0]&&orderHref({}))h+='<div data-ord></div>';
    if(!rows.length)h+='<div class="em">'+(P||pTried?"Nothing found for “"+esc(q.trim())+"”":"Loading parties…")+"</div>";
    ls.innerHTML=h;mark();
    if(!P&&!pTried){pTried=true;loadParties().then(r=>{if(r&&my===seq&&!root.hidden)render()})}
    else if(top[0]&&orderHref({}))fillOrders(my,top[0].n);
  }
  async function fillOrders(my,name){
    if(!orderHref({}))return;
    const list=await loadOrders(name);
    if(my!==seq||root.hidden)return;
    const slot=ls.querySelector("[data-ord]");if(!slot||!list.length)return;
    const keep=pos;
    let h="";const start=rows.length;
    const rs=list.map(o=>({i:"doc",t:"<b>"+esc(o.order_no||"PO")+"</b>",h:orderHref(o),party:name,s:esc(dmy(o.order_date))+" · <b>"+inr(o.total_amount)+"</b>"+stPill(o.status)}));
    h=section("Recent orders · "+name,rs);
    slot.outerHTML=h;pos=keep;mark();
    void start;
  }
  function open(seed){
    build();
    if(!root.hidden){inp.focus();return}
    focusParty="";pTried=false;root.hidden=false;D.body.style.overflow="hidden";openedAt=Date.now();
    inp.value=seed||"";render();
    setTimeout(()=>{inp.focus();if(seed)inp.setSelectionRange(inp.value.length,inp.value.length)},0);
    loadParties().then(r=>{if(r&&!root.hidden)render()});
  }
  function close(){if(!root||root.hidden)return;root.hidden=true;D.body.style.overflow="";seq++}
  function mount(o){cfg={...cfg,...o}}
  D.addEventListener("keydown",e=>{
    if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&String(e.key).toLowerCase()==="k"){e.preventDefault();e.stopPropagation();if(root&&!root.hidden)close();else open("")}
  },true);
  window.LWBCmdK={open,close,mount,isOpen:()=>!!root&&!root.hidden};
})();
