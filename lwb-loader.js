/* LUXURY WRIST BRAND — LWB loading sign (Mohit, 11 Dec 2026: option 1 "Gold ring + pulse").
   Every "Loading…" / "Loading..." / "Checking …" placeholder on any page gets the LWB logo
   with a turning gold ring, by itself — no page needs to change:
   - a page-size message (#loading, a block straight in <body>, or a wide plain box): big logo ring above the text;
   - a table cell (td colspan / wide): small ring + text + 3 shimmering skeleton rows;
   - anything else (small box, button, list line): small ring before the text.
   The text itself stays the same (textContent unchanged), so page code that replaces it keeps working.
   LWBLoader.html(text) / LWBLoader.skel(n) give the same markup for page code.
   Loaded by erp-shell.js on every ERP page; public pages add <script src="lwb-loader.js">. */
(function(){
  if(window.LWBLoader)return;
  const cur=document.currentScript,base=cur&&cur.src?cur.src.replace(/[^/]*$/,""):"";
  const LOGO=base+"assets/lwb-loader.webp";
  const css=`
.lwb-ring{position:relative;display:inline-grid;place-items:center;width:var(--lwb-s,26px);height:var(--lwb-s,26px);flex:none;vertical-align:middle}
.lwb-ring::before{content:"";position:absolute;inset:0;border-radius:50%;border:var(--lwb-b,2px) solid rgba(201,162,39,.18);border-top-color:#c9a227;border-right-color:#e6c85a;animation:lwbSpin .9s linear infinite}
.lwb-ring i{display:block;width:72%;height:72%;border-radius:50%;background:url("${LOGO}") center/80% auto no-repeat}
.lwb-ring.big{--lwb-s:84px;--lwb-b:3px}
.lwb-ring.big i{width:81%;height:81%;background:#1f2a37 url("${LOGO}") center/74% auto no-repeat;animation:lwbPulse 1.6s ease-in-out infinite}
.lwb-ring.sm{--lwb-s:28px;margin-right:7px;margin-top:-2px}
.lwb-ring.sm i{width:76%;height:76%;background:#1f2a37 url("${LOGO}") center/78% auto no-repeat}
.lwb-ld{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:14px 0;text-align:center}
.lwb-ld>span:last-child{color:#6b7785;font-weight:600;letter-spacing:.2px}
.lwb-ld-row{display:flex;align-items:center;justify-content:center;color:#6b7785;font-weight:600;padding:2px 0 6px}
.lwb-skel{display:grid;gap:9px;padding:4px 2px 2px}
.lwb-skel b{display:block;height:12px;border-radius:6px;background:linear-gradient(90deg,#eceff3 25%,#f7f1dc 50%,#eceff3 75%);background-size:300% 100%;animation:lwbShine 1.3s linear infinite}
.lwb-skel b:nth-child(1){width:92%}.lwb-skel b:nth-child(2){width:76%}.lwb-skel b:nth-child(3){width:86%}
@keyframes lwbSpin{to{transform:rotate(360deg)}}
@keyframes lwbPulse{0%,100%{transform:scale(.94)}50%{transform:scale(1.02)}}
@keyframes lwbShine{from{background-position:100% 0}to{background-position:0 0}}
@media (prefers-reduced-motion:reduce){.lwb-ring::before,.lwb-ring i,.lwb-skel b{animation-duration:2.5s}}`;
  const st=document.createElement("style");st.id="lwb-loader-css";st.textContent=css;
  (document.head||document.documentElement).appendChild(st);

  const RX=/^\s*(?:[⏳⌛🔄]\s*)?(?:Loading|Checking|Connecting|Fetching)\b[^\n]{0,70}?(?:\.\.\.|…)\s*$/i;
  const SKIP=new Set(["OPTION","SELECT","TEXTAREA","INPUT","SCRIPT","STYLE","TITLE","NOSCRIPT","SVG","HEAD","OPTGROUP"]);
  const BLOCK=new Set(["DIV","P","SECTION","MAIN","ARTICLE","LI","H2","H3","H4"]);
  const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const ring=k=>`<span class="lwb-ring ${k}" aria-hidden="true"><i></i></span>`;
  const skel=n=>`<div class="lwb-skel" aria-hidden="true">${"<b></b>".repeat(n||3)}</div>`;
  const big=t=>`<span class="lwb-ld" role="status">${ring("big")}<span class="lwb-t">${esc(t)}</span></span>`;

  function deco(el){
    if(!el||el.nodeType!==1||SKIP.has(el.tagName)||el.isContentEditable)return;
    if(el.children.length||el.closest(".lwb-t,.lwb-ld,.lwb-ld-row,.lwb-ring,head"))return;
    const t=el.textContent;if(!RX.test(t))return;
    const txt=t.trim();
    if(el.tagName==="TD"||el.tagName==="TH"){
      const wide=(el.colSpan||1)>=2||el.offsetWidth>=220;
      el.innerHTML=`<div class="lwb-ld-row" role="status">${ring("sm")}<span class="lwb-t">${esc(txt)}</span></div>`+(wide?skel(3):"");
      return;
    }
    // A coloured box (status banner, notice) keeps its own look: small ring only.
    const plain=()=>{const c=getComputedStyle(el).backgroundColor;return c==="transparent"||/^rgba\(.*,\s*0\)$/.test(c)};
    const pageSize=el.id==="loading"||el.parentElement===document.body||(BLOCK.has(el.tagName)&&el.offsetWidth>=360&&plain());
    if(pageSize&&BLOCK.has(el.tagName)){el.innerHTML=big(txt);return}
    el.innerHTML=ring("sm")+`<span class="lwb-t">${esc(txt)}</span>`;
  }
  const want=n=>{const t=n.textContent;return t&&t.length<90&&/oading|hecking|onnecting|etching/.test(t)};
  function scan(root){
    if(!root)return;
    if(root.nodeType===3){if(want(root))deco(root.parentElement);return}
    if(root.nodeType!==1||!/oading|hecking|onnecting|etching/.test(root.textContent||""))return;
    const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,{acceptNode:n=>want(n)?1:3});
    const list=[];while(w.nextNode())list.push(w.currentNode.parentElement);
    list.forEach(deco);
  }
  let q=[],busy=false;
  function flush(){busy=false;const l=q;q=[];l.forEach(scan)}
  const mo=new MutationObserver(ms=>{
    for(const m of ms){
      if(m.type==="characterData")q.push(m.target);
      else m.addedNodes.forEach(n=>q.push(n));
    }
    // decorate in the same frame, before paint, so the plain text never flashes
    if(!busy){busy=true;queueMicrotask(flush)}
  });
  // Watch from now on (also catches the page body while it is still being read), then look at what is already there.
  mo.observe(document.documentElement,{childList:true,subtree:true,characterData:true});
  scan(document.body);
  window.LWBLoader={html:big,ring:()=>ring("sm"),skel,decorate:scan};
})();
