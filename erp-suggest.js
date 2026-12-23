/* LUXURY WRIST BRAND ERP — suggestions under every search box (Mohit, 16 Dec 2026).
   "Party ka naam 'Shree' likhun to neeche Shree Jagdish Stores, Shree Mamta ... sab suggestion aane chahiye."
   Loaded by erp-shell.js (all ERP pages); cashbook.html loads it directly.

   Which boxes: every <input type="search">, and text inputs whose placeholder / label / id says
   search, find, filter or खोज. Skipped: boxes that already have their own list (datalist `list`,
   role="combobox", aria-autocomplete, data-sku-pick, data-party-list), the top bar Module Search and
   the side menu "Find a page" (they list pages already),
   drop-down / column-filter popups, and anything inside data-nosuggest. data-suggest forces it on.

   What is suggested (case-insensitive, every typed word anywhere in the name, names that START with
   what was typed first; "श्री", "shri", "sri" all match "Shree"):
     1. names already on this page (table cells, list rows, cards) — also the rows hidden by the
        current search, because the page is read again each time the box is empty
     2. Party names (Customer / Party Master) and SKU names (SKU Master), tagged "Party" / "SKU";
        RLS decides what each login can see (a salesman only gets his parties)
     3. empty box: the last searches made in this box on this page, tagged "Recent"
   ↑ ↓ move, Enter picks the marked one (plain Enter = the page's own search), Esc closes, tap picks.
   A pick fills the box and fires input + change + keyup, so the page filters exactly as if typed.
   Read only: nothing is written to the database. */
(function(){
  if(window.LWBSearchSuggest)return;
  const D=document,MAXN=10,CAP=6000,MAXNODES=25000;
  const SKIP_IN='.erp-search,.erp-side,.erp-menu-find,.lwb-sel-pop,.lwb-sp,.lwb-cf-pop,.lwb-sug,[data-nosuggest]';
  const WORDY=/search|find|filter|खोज|ढूं?ढ|lookup/i;
  const css=`
.lwb-sug{position:fixed;z-index:2147482000;background:#fff;color:#102947;border:1px solid #ff6a13;border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.2);overflow:hidden;font:14px/1.3 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;box-sizing:border-box}
.lwb-sug ul{list-style:none;margin:0;padding:3px 0;max-height:300px;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
.lwb-sug li{display:flex;align-items:center;gap:8px;padding:7px 10px;cursor:pointer;min-height:22px}
.lwb-sug li .t{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lwb-sug li .g{flex:0 0 auto;font-size:10px;font-weight:700;letter-spacing:.3px;text-transform:uppercase;color:#6b7280;background:#f3f4f6;border-radius:6px;padding:1px 6px}
.lwb-sug li .g.p{color:#235695;background:#eff6ff}.lwb-sug li .g.s{color:#047857;background:#ecfdf5}.lwb-sug li .g.r{color:#92400e;background:#fef3c7}
.lwb-sug li.hi{background:#fef3c7}
.lwb-sug li:hover{background:#fffbea}
.lwb-sug mark{background:none;color:#a16207;font-weight:800}
.lwb-sug .ft{padding:3px 10px;font-size:11px;color:#9ca3af;border-top:1px solid #f3f4f6}
@media (hover:none){.lwb-sug .ft{display:none}}`;
  let styled=false;
  function style(){if(styled)return;styled=true;const s=D.createElement("style");s.id="lwb-sug-css";s.textContent=css;(D.head||D.documentElement).appendChild(s)}

  // ---- matching ----
  const clean=s=>String(s==null?"":s).replace(/\s+/g," ").trim();
  function norm(s){
    return clean(s).toLowerCase().replace(/श्री/g,"shree ").replace(/\b(shri|sri|shre|shree|shree)\b/g,"shree").replace(/\s+/g," ").trim();
  }
  const words=q=>norm(q).split(" ").filter(Boolean);

  // ---- 1. names on this page ----
  const pageVals=new Map(); // norm -> text
  let lastHarvest=0;
  const NOISE=/^[\d\s,.:;\/₹%+×x()#*-]+$/i;
  const SKIP_TAG=/^(SCRIPT|STYLE|NOSCRIPT|BUTTON|LABEL|OPTION|SELECT|TEXTAREA|INPUT|TH|svg|path|TEMPLATE)$/;
  function skipEl(el){
    for(let e=el,n=0;e&&e!==D.body&&n<12;e=e.parentElement,n++){
      if(SKIP_TAG.test(e.tagName))return true;
      if(e.classList&&(e.classList.contains("lwb-sug")||e.classList.contains("erp-top")||e.classList.contains("erp-side")||e.classList.contains("lwb-sel-pop")||e.classList.contains("lwb-cf-pop")||e.classList.contains("lwb-sp")))return true;
      if(e.tagName==="NAV"||e.tagName==="THEAD")return true;
    }
    return false;
  }
  function add(map,t){
    t=clean(t);if(t.length<3||t.length>70||NOISE.test(t))return;
    if((t.match(/[a-zऀ-ॿ]/gi)||[]).length<2)return;
    const k=norm(t);if(!map.has(k)&&map.size<CAP)map.set(k,t);
  }
  function harvest(force){
    const now=Date.now();if(!force&&now-lastHarvest<1500)return;lastHarvest=now;
    const root=D.querySelector(".erp-main")||D.body;if(!root)return;
    const w=D.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    const seen=new Set();let n=0,node;
    while((node=w.nextNode())&&n++<MAXNODES){
      const p=node.parentElement;if(!p||seen.has(p))continue;
      if(!node.nodeValue||!node.nodeValue.trim())continue;
      seen.add(p);
      if(skipEl(p))continue;
      // a cell / name with only small inline tags inside: take its whole text, else this piece only
      const whole=p.childElementCount===0||(p.childElementCount<=3&&![...p.children].some(c=>!/^(B|STRONG|I|EM|MARK|SMALL|SPAN|BR)$/.test(c.tagName)||c.childElementCount));
      const txt=whole?p.textContent:node.nodeValue;
      for(const part of String(txt).split(/\s[·•|]\s|\n/))add(pageVals,part);
    }
  }

  // ---- 2. Party + SKU master (once per tab, 30 min) ----
  let masters=null,mLoading=null;
  function client(){
    if(!window.supabase||!window.supabase.createClient)return null;
    if(!client.c)client.c=window.supabase.createClient("https://qstgwhbgbznxemajtave.supabase.co","sb_publishable_YA2Pow327REqgrWPzVCZiA_nw1F32_o");
    return client.c;
  }
  // Lists are kept per login (bug check fix): after a logout the next person on the same phone / PC
  // must not see the last person's party names or recent searches.
  function uid(){try{const a=JSON.parse(localStorage.getItem("sb-qstgwhbgbznxemajtave-auth-token")||"null");return (a&&a.user&&a.user.id)||""}catch(e){return ""}}
  try{sessionStorage.removeItem("lwbSugM")}catch(e){} // old shared copy
  function loadMasters(){
    if(masters&&masters.u!==uid()){masters=null;mIdx=null;mIdxOf=null}
    if(masters||mLoading)return mLoading;
    const u=uid();if(!u)return null;
    try{const c=JSON.parse(sessionStorage.getItem("lwbSugM:"+u)||"null");if(c&&c.u===u&&Date.now()-c.t<30*60e3){masters=c;return null}}catch(e){}
    mLoading=(async()=>{
      try{
        const db=client();if(!db)return;
        const {data:{session}}=await db.auth.getSession();if(!session||session.user.id!==u)return;
        const [p,s]=await Promise.all([
          db.from("lwb_customer_master").select("customer_name").eq("is_active",true).order("customer_name").limit(5000),
          db.from("sku_master").select("sku_name").order("sku_name").limit(5000)]);
        const uniq=a=>[...new Set(a.map(clean).filter(Boolean))];
        masters={t:Date.now(),u,p:uniq(((p&&p.data)||[]).map(r=>r.customer_name)),s:uniq(((s&&s.data)||[]).map(r=>r.sku_name))};
        if(masters.p.length||masters.s.length)try{sessionStorage.setItem("lwbSugM:"+u,JSON.stringify(masters))}catch(e){}
        if(cur&&!cur.shut)render(); // not when the person closed the list (Esc / pick) meanwhile
      }catch(e){}finally{mLoading=null}
    })();
    return mLoading;
  }
  let mIdx=null,mIdxOf=null;
  function masterIdx(){
    if(!masters)return [];
    if(mIdxOf!==masters){mIdxOf=masters;mIdx=[...masters.p.map(t=>({t,n:norm(t),g:"Party",c:"p"})),...masters.s.map(t=>({t,n:norm(t),g:"SKU",c:"s"}))]}
    return mIdx;
  }

  // ---- 3. recent searches (per page + box) ----
  const rKey=i=>"lwbSugR:"+uid()+":"+location.pathname.replace(/^.*\//,"")+":"+(i.id||i.name||i.placeholder||"q").slice(0,40);
  function recent(i){try{return JSON.parse(localStorage.getItem(rKey(i))||"[]")}catch(e){return []}}
  function remember(i,v){
    v=clean(v);if(v.length<2||!uid())return;
    try{const a=recent(i).filter(x=>norm(x)!==norm(v));a.unshift(v);localStorage.setItem(rKey(i),JSON.stringify(a.slice(0,8)))}catch(e){}
  }

  // ---- which boxes ----
  function want(i){
    if(!i||i.tagName!=="INPUT"||i.readOnly||i.disabled)return false;
    const t=(i.getAttribute("type")||"text").toLowerCase();
    if(t!=="search"&&t!=="text")return false;
    if(i.closest(SKIP_IN))return false;
    if(i.hasAttribute("data-suggest"))return true;
    if(i.hasAttribute("list")||i.getAttribute("role")==="combobox"||i.hasAttribute("aria-autocomplete")||i.hasAttribute("data-sku-pick")||i.hasAttribute("data-party-list"))return false;
    if(t==="search")return true;
    return WORDY.test([i.placeholder,i.getAttribute("aria-label"),i.id,i.name,i.title].join(" "));
  }

  // ---- the list ----
  let cur=null; // {inp, box, ul, items, hi}
  function esc(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
  function marked(text,ws){
    if(!ws.length)return esc(text);
    // mark on the lower-cased text; "shree" also marks shri / sri / श्री in the original
    const alt=w=>w==="shree"?"shree|shri|sri|shre|श्री":w.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
    const re=new RegExp("("+ws.map(alt).sort((a,b)=>b.length-a.length).join("|")+")","gi");
    return String(text).split(re).map((p,k)=>k%2?"<mark>"+esc(p)+"</mark>":esc(p)).join("");
  }
  function rank(n,q,ws){
    if(n.startsWith(q))return 0;
    if(n.split(" ").some(w=>w.startsWith(ws[0])))return 1;
    return 2;
  }
  function find(q){
    const ws=words(q),qn=ws.join(" ");
    const out=[],have=new Set();
    const pick=(list,tag)=>{
      const hits=[];
      for(const x of list){if(have.has(x.n))continue;if(ws.every(w=>x.n.includes(w)))hits.push(x)}
      hits.sort((a,b)=>rank(a.n,qn,ws)-rank(b.n,qn,ws)||a.n.length-b.n.length||a.n.localeCompare(b.n));
      for(const x of hits){if(out.length>=MAXN)break;have.add(x.n);out.push(x)}
    };
    pick([...pageVals].map(([n,t])=>({n,t,g:"",c:""})));
    if(out.length<MAXN)pick(masterIdx());
    return {ws,list:out};
  }
  function render(){
    const c=cur;if(!c)return;
    const v=c.inp.value;let ws=[],list;
    if(!clean(v)){list=recent(c.inp).map(t=>({t,n:norm(t),g:"Recent",c:"r"}))}
    else{({ws,list}=find(v))}
    // nothing to add when the only hit is exactly what is typed
    if(!list.length||(list.length===1&&list[0].n===norm(v))){hide();return}
    c.items=list;c.hi=-1;
    c.ul.innerHTML=list.map((x,k)=>'<li role="option" data-k="'+k+'"><span class="t">'+marked(x.t,ws)+'</span>'+(x.g?'<span class="g '+x.c+'">'+x.g+'</span>':"")+"</li>").join("");
    c.box.style.display="";c.inp.setAttribute("aria-expanded","true");
    place();
  }
  function hide(){if(!cur)return;cur.box.style.display="none";cur.items=[];cur.hi=-1;cur.inp.removeAttribute("aria-expanded")}
  function place(){
    const c=cur;if(!c||c.box.style.display==="none")return;
    if(!c.inp.isConnected||!c.inp.getClientRects().length){close();return}
    const F=window.LWBFit,k=F?F.z():1,vw=F?F.vw():(D.documentElement.clientWidth||innerWidth);
    const vv=window.visualViewport,vTop=vv?vv.offsetTop/k:0,vH=(vv?vv.height:innerHeight)/k;
    const r=F?F.rect(c.inp):c.inp.getBoundingClientRect();
    const w=Math.min(vw-16,Math.max(Math.round(r.width),260));
    c.box.style.width=w+"px";c.box.style.left=Math.max(8,Math.min(Math.round(r.left),vw-w-8))+"px";
    const below=vTop+vH-r.bottom-8,above=r.top-vTop-8,up=below<180&&above>below;
    c.ul.style.maxHeight=Math.max(110,Math.min(300,(up?above:below)-24))+"px";
    if(up){c.box.style.top="";c.box.style.bottom=Math.round(innerHeight/k-r.top+2)+"px"}
    else{c.box.style.bottom="";c.box.style.top=Math.round(r.bottom+2)+"px"}
  }
  function hilite(i){
    const c=cur;if(!c||!c.items.length)return;
    const lis=c.ul.children;
    if(c.hi>=0&&lis[c.hi])lis[c.hi].classList.remove("hi");
    c.hi=(i+c.items.length)%c.items.length;
    const li=lis[c.hi];li.classList.add("hi");
    const t=li.offsetTop,b=t+li.offsetHeight;
    if(t<c.ul.scrollTop)c.ul.scrollTop=t;else if(b>c.ul.scrollTop+c.ul.clientHeight)c.ul.scrollTop=b-c.ul.clientHeight;
  }
  function pick(k){
    const c=cur;if(!c)return;const x=c.items[k];if(!x)return;
    const inp=c.inp;
    hide();
    c.shut=true;
    inp.value=x.t;
    remember(inp,x.t);
    try{inp.dispatchEvent(new InputEvent("input",{bubbles:true,inputType:"insertReplacementText",data:x.t}))}catch(e){inp.dispatchEvent(new Event("input",{bubbles:true}))}
    inp.dispatchEvent(new Event("change",{bubbles:true}));
    inp.dispatchEvent(new KeyboardEvent("keyup",{bubbles:true,key:"Unidentified"}));
    try{inp.focus({preventScroll:true});inp.setSelectionRange(x.t.length,x.t.length)}catch(e){}
    hide(); // the page's own input handler can re-render us: a pick always ends closed
  }
  function open(inp){
    if(cur&&cur.inp===inp)return;
    close();style();
    const box=D.createElement("div");box.className="lwb-sug";box.style.display="none";
    box.setAttribute("data-keys","off");box.setAttribute("data-nocaps","");
    box.innerHTML='<ul role="listbox"></ul><div class="ft">↑ ↓ move · Enter pick · Esc close</div>';
    const ul=box.firstChild;
    box.addEventListener("mousedown",e=>e.preventDefault()); // keep the focus in the box
    ul.addEventListener("click",e=>{const li=e.target.closest("li[data-k]");if(li)pick(+li.dataset.k)});
    D.body.appendChild(box);
    cur={inp,box,ul,items:[],hi:-1};
    inp.setAttribute("autocomplete","off");
    harvest(true);loadMasters();
    render();
  }
  function close(){
    const c=cur;if(!c)return;cur=null;
    c.box.remove();c.inp.removeAttribute("aria-expanded");
  }

  // ---- events (delegated, so boxes added later by a page work too) ----
  D.addEventListener("focusin",e=>{const i=e.target;if(want(i))open(i);else if(cur&&e.target!==cur.inp&&!cur.box.contains(e.target))close()},true);
  D.addEventListener("focusout",e=>{
    const c=cur;if(!c||e.target!==c.inp)return;
    remember(c.inp,c.inp.value);
    setTimeout(()=>{if(cur===c&&D.activeElement!==c.inp)close()},150);
  },true);
  let tm=0;
  D.addEventListener("input",e=>{
    const c=cur;if(!c||e.target!==c.inp||e.isComposing)return;
    c.shut=false; // typing again opens the list again
    if(!clean(c.inp.value))harvest(false); // box emptied: the page shows its full list again
    clearTimeout(tm);tm=setTimeout(render,60);
  });
  D.addEventListener("keydown",e=>{
    const c=cur;if(!c||e.target!==c.inp||e.isComposing||e.keyCode===229)return;
    const open=c.box.style.display!=="none"&&c.items.length,k=e.key;
    if(k==="ArrowDown"||k==="ArrowUp"){
      if(!open)return; // list closed: the page's own arrow keys (e.g. Bank Statement ↓ into the list)
      e.preventDefault();e.stopPropagation();hilite(c.hi+(k==="ArrowDown"?1:-1));
    }else if(k==="Enter"&&open&&c.hi>=0){
      // keep erp-keys.js from jumping to the next field after this pick
      e.preventDefault();e.stopPropagation();c.inp.setAttribute("aria-expanded","true");pick(c.hi);
      const inp=c.inp;setTimeout(()=>{if(!cur||cur.inp!==inp||cur.box.style.display==="none")inp.removeAttribute("aria-expanded")},80);
    }else if(k==="Enter"){remember(c.inp,c.inp.value);c.shut=true;hide()}
    else if((k==="Escape"||k==="Esc")&&open){e.preventDefault();e.stopPropagation();c.shut=true;hide()}
    else if(k==="Tab"&&open&&c.hi>=0){pick(c.hi)}
  },true);
  addEventListener("resize",()=>cur&&place());
  if(window.visualViewport){visualViewport.addEventListener("resize",()=>cur&&place());visualViewport.addEventListener("scroll",()=>cur&&place())}
  D.addEventListener("scroll",e=>{if(cur&&!cur.box.contains(e.target))place()},true);

  window.LWBSearchSuggest={want,find,norm,harvest,close,_vals:pageVals};
})();
