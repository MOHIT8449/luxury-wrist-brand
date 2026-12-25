/* LUXURY WRIST BRAND ERP — names on icon buttons (25 Dec 2026, "9 web app patterns": Tooltip).
   The browser's own hint is slow and tiny on a computer and never shows on a phone.
     Computer: rest the mouse on (or Tab to) a button / link that has a title -> dark label at once.
     Phone:    press and hold a button that is only an icon -> its name shows, and that press does nothing else.
   Text = the button's own title (icon-only buttons also: aria-label). Nothing to change on a page.
   Opt out: data-notip on the button or a block around it. Loaded by erp-shell.js. */
(function(){
  "use strict";
  if(window.LWBTip)return;
  const D=document,HOLD=550;
  const css=".lwb-tip{position:fixed;left:0;top:0;z-index:2147483200;max-width:260px;padding:6px 10px;border-radius:8px;background:#102947;color:#fff;font:600 12.5px/1.35 Inter,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;box-shadow:0 6px 20px rgba(11,30,54,.3);pointer-events:none;white-space:pre-line;overflow-wrap:anywhere;text-align:center}"+
    "@media print{.lwb-tip{display:none!important}}";
  let box=null,owner=null,kept=null,timer=0,hide=0,press=null,eat=0;
  const bare=b=>!/[\p{L}\p{N}]/u.test(b.innerText||"");
  function find(t,touch){
    const b=t&&t.closest&&t.closest("button,a,[role=button]");
    if(!b||b.closest("[data-notip],.erp-i,#map,.gm-style"))return null;
    if(touch&&(b.tagName==="A"||b.disabled))return null;
    const icon=bare(b);if(touch&&!icon)return null;
    const text=(b.getAttribute("title")||(icon&&b.getAttribute("aria-label"))||"").trim();
    return text?{b,text}:null;
  }
  function close(){
    clearTimeout(timer);clearTimeout(hide);timer=0;
    if(box){box.remove();box=null}
    // Give the title back, unless the page wrote a new one meanwhile.
    if(owner&&kept!=null&&!owner.hasAttribute("title"))owner.setAttribute("title",kept);
    owner=null;kept=null;
  }
  function show(f){
    close();
    if(!f.b.isConnected)return;
    if(!D.getElementById("lwb-tip-css")){const s=D.createElement("style");s.id="lwb-tip-css";s.textContent=css;D.head.appendChild(s)}
    owner=f.b;kept=owner.getAttribute("title");if(kept!=null)owner.removeAttribute("title");   // no second, browser hint
    box=D.createElement("div");box.className="lwb-tip";box.setAttribute("role","tooltip");box.textContent=f.text;
    (owner.closest("dialog[open]")||D.body).appendChild(box);
    const F=window.LWBFit,r=F?F.rect(owner):owner.getBoundingClientRect(),vw=F?F.vw():innerWidth,w=box.offsetWidth,h=box.offsetHeight;
    box.style.left=Math.max(8,Math.min(r.left+r.width/2-w/2,vw-w-8))+"px";
    box.style.top=(r.top-h-8>=8?r.top-h-8:r.bottom+8)+"px";
  }
  D.addEventListener("pointerover",e=>{
    if(e.pointerType!=="mouse"||e.buttons)return;
    if(owner&&owner.contains(e.target))return;
    close();const f=find(e.target);if(f)timer=setTimeout(()=>show(f),300);
  },true);
  D.addEventListener("pointerout",e=>{if(e.pointerType==="mouse"&&!e.relatedTarget)close()},true);
  D.addEventListener("focusin",e=>{let k=false;try{k=e.target.matches(":focus-visible")}catch(_){}
    if(!k||(window.matchMedia&&matchMedia("(pointer:coarse)").matches))return;const f=find(e.target);if(f&&f.b===e.target&&bare(f.b))show(f)},true);
  D.addEventListener("focusout",e=>{if(owner&&e.target===owner)close()},true);   // the page may move the focus elsewhere by itself
  D.addEventListener("keydown",close,true);
  D.addEventListener("scroll",()=>{if(owner||timer)close();press=null},true);
  D.addEventListener("pointerdown",e=>{
    close();press=null;eat=0;
    if(e.pointerType!=="touch"||!e.isPrimary)return;
    const f=find(e.target,true);if(!f)return;
    press={x:e.clientX,y:e.clientY,b:f.b,on:false};const p=press;
    timer=setTimeout(()=>{if(press===p){p.on=true;show(f)}},HOLD);
  },true);
  D.addEventListener("pointermove",e=>{if(press&&!press.on&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>10){press=null;clearTimeout(timer)}},true);
  const up=()=>{if(press&&press.on){eat=Date.now();hide=setTimeout(close,1600)}else if(press)clearTimeout(timer);press=null};
  D.addEventListener("pointerup",up,true);D.addEventListener("pointercancel",up,true);
  D.addEventListener("contextmenu",e=>{if(press&&press.b.contains(e.target))e.preventDefault()},true);
  // The press that showed the name must not also press the button.
  window.addEventListener("click",e=>{if(eat&&Date.now()-eat<500){eat=0;e.preventDefault();e.stopImmediatePropagation()}},true);
  window.LWBTip={close};
})();
