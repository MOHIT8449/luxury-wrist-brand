/* LUXURY WRIST BRAND ERP — the main button stays above the phone keyboard (Mohit, 29 Dec 2026, design rule 9).
   A phone keyboard covers the bottom of the page: a popup's Save / Submit was behind it, and people had to close the
   keyboard to find the button. While a box is being typed in on a phone / tablet:
     - the popup is fitted into the part of the screen that is still visible;
     - the row with its main button sticks to the bottom of that part (just above the keyboard);
     - on a page without a popup, the button row of the same card does the same.
   Only position and height, only while the keyboard is open; everything is put back when it closes.
   No click, value or save is touched. Loaded by erp-shell.js on every ERP page, and by cashbook.html.
   Leave a popup or a button row out: data-nokb. */
(function(){
  "use strict";
  if(window.LWBKb||!window.visualViewport)return;
  const D=document,vv=window.visualViewport;
  const NOTYPE=/^(button|submit|reset|checkbox|radio|file|range|color|image|hidden|date|month|time|week|datetime-local)$/i;
  const typing=el=>!!el&&(el.tagName==="TEXTAREA"||el.isContentEditable||(el.tagName==="INPUT"&&!NOTYPE.test(el.type)&&!el.readOnly));
  // Words of a button that finishes the work. "Search", "Add SKU" or "Cancel" alone are not one.
  const GO=/^\W*(?:(?:save|submit|confirm|approve|give|send|create|update|record|receive|done|verify|mark|continue|post)\b|next:)/i;
  let fullH=0,fullW=0,kept=[],now=null,raf=0;

  // How much of the screen the keyboard covers, 0 when it is closed. A page the browser itself makes shorter needs nothing.
  function covered(){
    if(innerWidth!==fullW){fullW=innerWidth;fullH=0}
    fullH=Math.max(fullH,innerHeight);
    if(vv.scale>1.05)return 0;
    const h=innerHeight-vv.height;return h>120?h:0;
  }
  const seen=e=>{const r=e.getBoundingClientRect();return r.width>1&&r.height>1&&getComputedStyle(e).visibility!=="hidden"};
  function put(el,styles){
    let k=kept.find(x=>x.el===el);if(!k){k={el,was:{}};kept.push(k)}
    for(const p in styles){if(!(p in k.was))k.was[p]=[el.style.getPropertyValue(p),el.style.getPropertyPriority(p)];el.style.setProperty(p,styles[p],"important")}
  }
  function back(){
    kept.forEach(k=>{for(const p in k.was){const [v,i]=k.was[p];v?k.el.style.setProperty(p,v,i):k.el.style.removeProperty(p)}});
    kept=[];now=null;
  }
  // The outermost popup round the box: an open <dialog>, or a fixed layer.
  function popupOf(el){
    let hit=null;for(let x=el.parentElement;x&&x!==D.body;x=x.parentElement){
      if(x.hasAttribute("data-nokb"))return null;
      if((x.tagName==="DIALOG"&&x.open)||getComputedStyle(x).position==="fixed")hit=x;
    }
    return hit;
  }
  // The row holding the main button: the last one after the box, so "Save" of an earlier part is never picked.
  function rowOf(box,el){
    const all=[...box.querySelectorAll('button,input[type=submit]')].filter(b=>!b.closest("[data-nokb],table,.erp-dlg-x")&&GO.test(b.value||b.textContent||"")&&seen(b)&&
      (el.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING));
    const b=all[all.length-1];if(!b)return null;
    let r=b;
    while(r.parentElement&&r.parentElement!==box&&!r.parentElement.contains(el)&&r.parentElement.getBoundingClientRect().height<=96)r=r.parentElement;
    return r.contains(el)?null:{b,r};
  }
  const scale=e=>{const w=e.offsetWidth;return w?e.getBoundingClientRect().width/w||1:1};   // A- / A+ and tablet fit draw at another size
  const solid=e=>{for(let x=e;x;x=x.parentElement){const c=getComputedStyle(x).backgroundColor;if(!/, 0\)$|^transparent$/.test(c))return c}return "#fff"};

  function stick(box,el,kb,inPopup){
    const f=rowOf(box,el);if(!f)return;
    const edge=vv.offsetTop+vv.height,r=f.b.getBoundingClientRect(),cs=getComputedStyle(f.r);
    if(cs.position==="fixed")return;
    if(r.bottom<=edge-2&&r.top>=vv.offsetTop&&cs.position!=="sticky")return;            // already in sight
    const bottom=inPopup?"0px":Math.round((innerHeight-edge)/scale(f.r))+"px";
    const s={position:"sticky",bottom,"z-index":"6"};
    if(f.r!==f.b){s["background-color"]=solid(f.r);if(parseFloat(cs.paddingTop)<6)s["padding-top"]="6px";if(parseFloat(cs.paddingBottom)<6)s["padding-bottom"]="6px"}
    put(f.r,s);
  }
  function fit(){
    raf=0;const el=D.activeElement,kb=typing(el)?covered():0;
    D.documentElement.classList.toggle("lwb-kb",kb>0);
    if(!kb){if(now)back();return}
    D.documentElement.style.setProperty("--lwb-kb",Math.round(innerHeight-vv.offsetTop-vv.height)+"px");
    const key=[Math.round(vv.height),Math.round(vv.offsetTop)].join(),same=now&&now.el===el&&now.key===key;if(same)return;
    const at=[];for(let x=el.parentElement;x;x=x.parentElement)if(x.scrollTop)at.push([x,x.scrollTop]);
    back();now={el,key};
    const top=vv.offsetTop,h=vv.height,pop=popupOf(el);
    if(pop){
      const z=scale(pop),px=n=>Math.round(n/z)+"px";
      if(pop.tagName==="DIALOG"){
        put(pop,{top:px(top+6),bottom:"auto","margin-top":"0","margin-bottom":"0","max-height":px(h-12)});
        if(getComputedStyle(pop).overflowY==="visible"||getComputedStyle(pop).overflowY==="hidden"&&pop.scrollHeight>pop.clientHeight+2&&![...pop.querySelectorAll("*")].some(x=>/auto|scroll/.test(getComputedStyle(x).overflowY)&&x.contains(el)))put(pop,{"overflow-y":"auto"});
      }else{
        const r=pop.getBoundingClientRect();
        if(r.height>h-4||r.bottom>top+h){
          put(pop,{top:px(top),bottom:px(innerHeight-top-h),height:"auto","max-height":px(h)});
          if(r.width>innerWidth-4)put(pop,{"padding-top":"6px","padding-bottom":"6px"});
          // The card inside the dark layer: no taller than what is left, unless the layer itself scrolls.
          const card=[...pop.children].find(c=>c.contains(el));
          if(card&&!/auto|scroll/.test(getComputedStyle(pop).overflowY)&&card.getBoundingClientRect().height>h-12){
            put(card,{"max-height":px(h-12)});
            const inner=[...card.querySelectorAll("*")].some(x=>x.contains(el)&&/auto|scroll/.test(getComputedStyle(x).overflowY));
            if(!inner)put(card,{"overflow-y":"auto"});
          }
        }
      }
      stick(pop,el,kb,true);
    }else{
      const card=el.closest("form,.erp-card,.panel,.card,section");
      if(card&&!el.closest("[data-nokb]"))stick(card,el,kb,false);
    }
    at.forEach(([x,t])=>{if(x!==D.documentElement&&x!==D.body)x.scrollTop=t});
    // Keep the box itself in sight, clear of the button row.
    const row=kept.map(k=>k.el).find(e=>e.style.position==="sticky"),r=el.getBoundingClientRect(),low=top+h-(row?row.getBoundingClientRect().height:0)-8;
    if(r.bottom>low||r.top<top+4)el.scrollIntoView({block:"center"});
  }
  const soon=()=>{if(!raf)raf=requestAnimationFrame(fit)};
  D.addEventListener("focusin",()=>{soon();setTimeout(soon,350)});
  D.addEventListener("focusout",()=>setTimeout(soon,80));   // moving to the next box keeps everything in place
  vv.addEventListener("resize",soon);vv.addEventListener("scroll",soon);
  window.LWBKb={fit,open:()=>D.documentElement.classList.contains("lwb-kb")};
})();
