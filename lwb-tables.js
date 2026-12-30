/* LUXURY WRIST BRAND ERP — one behaviour for every table (Mohit, 30 Dec 2026). Look: lwb-tables.css, rules: docs/page-design.md.
   Reads what a page has drawn and only adds classes: numbers go right, a Status column gets a dot in its pill, and
   View / Edit / Print / Download / Delete of one row go into a ⋯ menu when the row has three or more buttons.
   A menu item presses the page's own button, so rights, checks and questions stay the same. No text or number is changed.
   Page's own choice: data-lt2 on a button = always in the ⋯ menu on a computer; data-lt-off on a table = leave it alone. */
(function(){
  if(window.LWBTables)return;
  const D=document,$$=(s,r)=>[...(r||D).querySelectorAll(s)];
  const NUM=/^[₹+\-−]*\s*[₹+\-−]?\s*\d[\d,]*(\.\d+)?\s*(%|cs|ic|pcs|case|cases|kg|km|ltr|lakh|l|cr|dr|days?)?\.?$/i,
    NOT=/mobile|phone|contact|\bno\b|\bno\.|number|code|date|time|^#$|sr\b|gst|pan\b|\bid\b|year|vehicle|a\/c|account|utr|ref|invoice|order|po\b|bill$/i,
    SECOND=/^(view|edit|print|download|pdf|excel|history|details?|copy|share|delete|remove)\b/i,DEL=/^(delete|remove)\b/i;
  const words=b=>(b.getAttribute("data-lt2")||b.textContent).replace(/[^\p{L}\p{N}&/ ]/gu," ").replace(/\s+/g," ").trim()||b.getAttribute("aria-label")||b.title||"";
  const plain=c=>c.querySelector("input,select,textarea")?null:c.textContent.replace(/[▾▴✎✏️]/gu,"").trim();

  function table(t){
    if(t.closest("[data-lt-off],.pb,.fleet-live"))return;
    t.classList.add("lt");
    const head=t.tHead&&t.tHead.rows.length?[...t.tHead.rows].find(r=>!r.classList.contains("lwb-cf-tr"))||t.tHead.rows[0]:null;
    const rows=[...t.tBodies].flatMap(b=>[...b.rows]).filter(r=>!r._lt);
    if(!rows.length||!head)return;
    const n=head.cells.length,full=rows.filter(r=>r.cells.length===n&&![...r.cells].some(c=>c.colSpan>1));
    if([...head.cells].some(c=>c.colSpan>1)||t.tHead.rows.length>1&&!t.tHead.querySelector(".lwb-cf-tr")){rows.forEach(r=>r._lt=1);return}
    const some=full.slice(0,40),foot=t.tFoot?[...t.tFoot.rows].filter(r=>r.cells.length===n):[];
    [...head.cells].forEach((h,i)=>{
      const name=h.textContent.replace(/[▾▴]/g,"").trim();
      if(/^(\w+ )?status$/i.test(name)){full.forEach(r=>status(r.cells[i]));return}
      if(!name||NOT.test(name))return;
      let on=h.classList.contains("lt-n");
      if(!on){const v=some.map(r=>plain(r.cells[i]));if(v.includes(null))return;
        const w=v.filter(x=>x&&!/^[-–—]+$/.test(x));on=w.length>0&&w.filter(x=>NUM.test(x)).length>=w.length*.8}
      if(on){h.classList.add("lt-n");full.concat(foot).forEach(r=>r.cells[i].classList.add("lt-n"))}
    });
    rows.forEach(r=>r._lt=1);
  }
  const bg={};
  function status(td){
    td.classList.add("lt-s");
    const p=$$("span,b,em",td).find(x=>{if(!x.textContent.trim()||x.querySelector("svg,button"))return false;const k=x.tagName+x.className;
      return k in bg?bg[k]:bg[k]=!/^(transparent|rgba\(0, 0, 0, 0\))$/.test(getComputedStyle(x).backgroundColor)});
    if(p&&!/^[^\p{L}\p{N}]/u.test(p.textContent.trim()))p.classList.add("lt-dot");
  }

  /* ---------- ⋯ menu ---------- */
  const DOTS='<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';
  const wide=()=>!window.matchMedia||matchMedia("(min-width:761px)").matches;
  function actions(cell){
    if(cell.querySelector(".lt-more"))return;
    const all=$$("button,a[href]",cell).filter(b=>!b.hidden),own=all.filter(b=>b.hasAttribute("data-lt2"));
    let go=own.length?(wide()?own:[]):all.length>2?all.filter(b=>SECOND.test(words(b))):[];
    if(go.length<2)return;
    go.forEach(b=>b.classList.add("lt-h"));
    const m=D.createElement("button");m.type="button";m.className="lt-more";m.innerHTML=DOTS;m.title="More actions";
    m.setAttribute("aria-label","More actions");m.setAttribute("aria-haspopup","menu");m.setAttribute("aria-expanded","false");
    const last=all[all.length-1],row=last.closest(".act-row");row?row.append(m):last.after(m);
  }
  let open=null;
  function shut(back){if(!open)return;const {btn,el}=open;open=null;el.remove();btn.setAttribute("aria-expanded","false");if(back&&btn.isConnected)btn.focus({preventScroll:true})}
  function show(btn){
    const list=$$(".lt-h",btn.closest("td,.act-row")).sort((a,b)=>DEL.test(words(a))-DEL.test(words(b))),el=D.createElement("div");
    el.className="lt-menu";el.setAttribute("role","menu");
    list.forEach(b=>{const x=D.createElement("button");x.type="button";x.setAttribute("role","menuitem");x.textContent=words(b);x.disabled=!!b.disabled;
      if(DEL.test(words(b)))x.className="lt-del";x.onclick=e=>{e.stopPropagation();shut(true);b.click()};el.append(x)});
    D.body.append(el);btn.setAttribute("aria-expanded","true");open={btn,el,y:btn.getBoundingClientRect().top};
    // Some pages are zoomed to fit the screen, so the place is worked out in the menu's own scale.
    el.style.left=el.style.top="0px";const a=el.getBoundingClientRect(),z=a.width/el.offsetWidth||1,r=btn.getBoundingClientRect(),W=innerWidth,H=innerHeight;
    const x=Math.max(8,Math.min(r.right-a.width<8?r.left:r.right-a.width,W-a.width-8)),y=r.bottom+8+a.height>H-8&&r.top-a.height-8>8?r.top-a.height-8:r.bottom+8;
    el.style.left=(x-a.left)/z+"px";el.style.top=(y-a.top)/z+"px";
    const f=el.querySelector("button:not(:disabled)");if(f)f.focus({preventScroll:true});
  }
  D.addEventListener("click",e=>{const b=e.target.closest&&e.target.closest(".lt-more");
    if(b){e.preventDefault();e.stopPropagation();const same=open&&open.btn===b;shut();if(!same)show(b)}
    else if(open&&!open.el.contains(e.target))shut()},true);
  D.addEventListener("keydown",e=>{if(!open)return;
    if(e.key==="Escape"||e.key==="Tab"){if(e.key==="Escape")e.preventDefault();e.stopImmediatePropagation();shut(true)}
    else if(/^Arrow(Up|Down)$/.test(e.key)){e.preventDefault();e.stopImmediatePropagation();const b=$$("button:not(:disabled)",open.el),i=b.indexOf(D.activeElement);b[(i+(e.key==="ArrowDown"?1:b.length-1))%b.length].focus()}},true);
  addEventListener("scroll",()=>{if(open&&Math.abs(open.btn.getBoundingClientRect().top-open.y)>4)shut()},true);addEventListener("resize",()=>shut());

  function run(){
    const main=D.querySelector(".erp-main");if(!main)return;
    if(open&&!open.btn.isConnected)shut();
    $$("table",main).forEach(t=>{table(t);
      if(!t.closest("[data-lt-off]"))[...t.tBodies].forEach(b=>[...b.rows].forEach(r=>{if(r._lta)return;r._lta=1;[...r.cells].forEach(c=>{if(!c.querySelector("table"))actions(c)})}))});
  }
  let due=0;const later=()=>{if(due)return;due=1;requestAnimationFrame(()=>{due=0;run()})};
  function start(){run();new MutationObserver(later).observe(D.body,{childList:true,subtree:true})}
  D.body?start():D.addEventListener("DOMContentLoaded",start);
  window.LWBTables={run,close:shut};
})();
