/* Magic UI look for the Dashboard (Mohit, 18 Dec 2026), with magic-ui.css.
   Number Ticker: big amounts count up to their value (from the old value after a refresh).
   Blur Fade: cards that are drawn in the first seconds come in softly, one after another.
   Magic Card: passes the mouse spot to the card's CSS light.
   Only looks: it never changes a number's final text. */
(function(){
  "use strict";
  if(window.LWBMagicUI)return;
  const reduce=window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches;
  const NUM_SEL=".lh-t h2,.lh-p b,.lh-k b,.bz-k>b,.la-hero .big,.la-hero .two b";
  const FADE_SEL=".lh-ban,.lh-ap,.lh-tiles,.lh-k,.lh-card,.bz-k,.bz-c,.rd-card,.la-hero,.la-q";
  const SPOT_SEL=".lh-k,.bz-k,.lh-card,.bz-c,.rd-card,.lh-q";
  const NUM_RE=/\d[\d,]*(?:\.\d+)?/;
  const t0=performance.now(),FADE_MS=4000;
  const prev=new WeakMap(),faded=new WeakSet();

  // "₹2,21,786" -> {v:221786, dec:0, grp:true}
  function parse(s){const m=NUM_RE.exec(s);if(!m)return null;const raw=m[0];const dec=(raw.split(".")[1]||"").length;
    return {v:parseFloat(raw.replace(/,/g,"")),dec,grp:raw.includes(","),i:m.index,len:raw.length}}
  function fmt(v,p){const s=v.toFixed(p.dec);if(!p.grp)return s;const [a,b]=s.split(".");
    const g=a.length>3?a.slice(0,-3).replace(/\B(?=(\d{2})+(?!\d))/g,",")+","+a.slice(-3):a;return b?g+"."+b:g}
  function textNode(el){const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let n;while((n=w.nextNode()))if(NUM_RE.test(n.nodeValue))return n;return null}

  function tick(el){
    const n=textNode(el);if(!n||n.__mu)return;
    const fin=n.nodeValue,p=parse(fin);if(!p||!isFinite(p.v))return;
    const from=prev.has(el)?prev.get(el):0;prev.set(el,p.v);
    if(reduce||from===p.v||p.v===0)return;
    n.__mu=1;const head=fin.slice(0,p.i),tail=fin.slice(p.i+p.len),dur=900,start=performance.now();let last=null;
    const step=now=>{
      if(last!==null&&n.nodeValue!==last){n.__mu=0;return} // page wrote a new value: stop, keep theirs
      const k=Math.min(1,(now-start)/dur),e=k===1?1:1-Math.pow(2,-10*k);
      last=k===1?fin:head+fmt(from+(p.v-from)*e,p)+tail;n.nodeValue=last;
      if(k<1)requestAnimationFrame(step);else n.__mu=0;
    };
    requestAnimationFrame(step);
  }

  let fadeI=0;
  function fade(el){if(faded.has(el))return;faded.add(el);
    if(reduce||performance.now()-t0>FADE_MS)return;
    el.style.setProperty("--mu-i",String(Math.min(fadeI++,14)));el.classList.add("mu-in");
    el.addEventListener("animationend",()=>{el.classList.remove("mu-in");el.style.removeProperty("--mu-i")},{once:true})}

  function scan(root){
    if(!root||!root.querySelectorAll)return;
    root.querySelectorAll(FADE_SEL).forEach(fade);if(root.matches&&root.matches(FADE_SEL))fade(root);
    root.querySelectorAll(NUM_SEL).forEach(tick);if(root.matches&&root.matches(NUM_SEL))tick(root);
  }
  let queued=false;
  function later(){if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;scan(document.getElementById("dashboard")||document.body)})}

  function start(){
    later();
    new MutationObserver(later).observe(document.body,{childList:true,subtree:true,characterData:true});
    document.addEventListener("pointermove",e=>{
      const el=e.target&&e.target.closest&&e.target.closest(SPOT_SEL);if(!el)return;
      const r=el.getBoundingClientRect();el.style.setProperty("--mx",(e.clientX-r.left)+"px");el.style.setProperty("--my",(e.clientY-r.top)+"px");
    },{passive:true});
  }
  window.LWBMagicUI={parse,fmt};
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start);else start();
})();
