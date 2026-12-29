/* Button motion (Mohit, 23 Dec 2026: 12 button animations from a reference video, in our own colours).
   Only the look: nothing here saves, blocks or delays a click. Styles: lwb-motion.css.
   What you see and where: PROJECT_HANDOFF.md, "Button motion". Reduced motion on the phone / computer = all off.
   Pages may call:  LWBMotion.done(button)                 green tick burst on a button (saved / approved)
                    LWBMotion.progress(button,label)       -> {set(done,total), end(ok)} a filling bar over the button */
(function(){
  "use strict";
  if(window.LWBMotion)return;
  const calm=()=>{try{return matchMedia("(prefers-reduced-motion: reduce)").matches||!Element.prototype.animate}catch(e){return true}};
  const BTN='button,.btn,.erp-btn,.sl-btn,.btn-login,input[type=submit],input[type=button],.erp-newpo';
  const SEG='.erp-pills,.po-tabs,.ab-tabs,.acx-tabs,.hub-tabs,.ld-tabs,.tatabs,.hc-tabs,.tg-seg,.tk-views,.gv-filt,.bz-seg,.lh-seg,.unit-pick .seg';
  const ON='.on,.active,.selected,[aria-selected=true],[aria-pressed=true]';
  const GLOW='.lh-q,.lh-k,.la-q,.bz-k,.tile,[data-glow]';
  const off=b=>b.disabled||b.getAttribute("aria-disabled")==="true";
  const seen=r=>r.width>0&&r.height>0&&r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth;

  // A see-through layer exactly over one control. The control itself is never changed, so page code that
  // rewrites its words or counts its children is safe. It follows the control when the page scrolls.
  function layer(el,cls){
    const d=document.createElement("div");d.className="lm-layer "+cls;d.setAttribute("aria-hidden","true");
    (el.closest("dialog[open]")||document.body).append(d);
    // The ERP zooms itself on small screens (erp-fit.js, A- / A+): measure it and undo it, so the layer sits exactly on the button.
    d.style.width="100px";const zoom=100/(d.getBoundingClientRect().width||100);
    let live=true;
    const place=()=>{if(!live)return;
      const r=el.getBoundingClientRect();
      if(!el.isConnected||!r.width){stop();return}
      d.style.cssText="zoom:"+zoom+";left:"+r.left+"px;top:"+r.top+"px;width:"+r.width+"px;height:"+r.height+"px;border-radius:"+getComputedStyle(el).borderRadius;
      requestAnimationFrame(place)};
    const stop=()=>{live=false;d.remove()};
    place();
    return {d,stop};
  }

  // 08 Ripple: rings run out from the exact spot that was pressed.
  function ripple(b,x,y){
    const r=b.getBoundingClientRect();if(!seen(r)||r.width>640||r.height>120)return;
    const l=layer(b,"lm-ripple"),far=Math.hypot(Math.max(x-r.left,r.right-x),Math.max(y-r.top,r.bottom-y));
    l.d.style.color=getComputedStyle(b).color;
    const color=getComputedStyle(b).color;
    [0,130].forEach((delay,i)=>{
      const c=document.createElement("i");c.style.cssText="left:"+(x-r.left)+"px;top:"+(y-r.top)+"px;color:"+color;l.d.append(c);
      const a=c.animate([{width:"0",height:"0",opacity:i?.45:.7},{width:far*2.1+"px",height:far*2.1+"px",opacity:0}],{duration:560,delay,easing:"cubic-bezier(.2,.7,.3,1)",fill:"both"});
      if(i)a.finished.then(l.stop,l.stop);
    });
  }

  // 12 Success burst: the button closes into a green circle, the tick is drawn, a ring with dots opens.
  let lastBurst=-1e9;
  function done(b){
    b=b||(pressed&&performance.now()-pressedAt<30000?pressed:null);
    if(!b||!b.isConnected||calm()||performance.now()-lastBurst<1500)return false;
    const r=b.getBoundingClientRect();if(!seen(r)||r.width>640||r.height>90)return false;
    const at=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    if(at&&at!==b&&!b.contains(at))return false;                 // hidden behind a popup
    lastBurst=performance.now();
    const l=layer(b,"lm-burst"),h=Math.max(26,Math.min(r.height,48));
    l.d.innerHTML='<b></b><s></s>'+Array.from({length:8},(_,i)=>'<u style="--a:'+(i*45+22)+'deg"></u>').join("")+
      '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path pathLength="1" d="M6 12.5l4 4 8-8.5"/></svg>';
    const q=s=>l.d.querySelector(s),T=1250,ease="cubic-bezier(.3,.8,.3,1)";
    b.animate([{opacity:1},{opacity:0,offset:.1},{opacity:0,offset:.84},{opacity:1}],{duration:T});
    q("b").animate([{width:r.width+"px",height:r.height+"px",opacity:0},{width:r.width*.8+"px",height:r.height+"px",opacity:1,offset:.1},
      {width:h+"px",height:h+"px",offset:.26,easing:"cubic-bezier(.3,1.6,.5,1)"},{width:h+"px",height:h+"px",opacity:1,offset:.82},{width:r.width+"px",height:r.height+"px",opacity:0}],{duration:T,fill:"both"}).finished.then(l.stop,l.stop);
    q("svg").style.width=h*.58+"px";
    q("svg").animate([{opacity:1},{opacity:1,offset:.8},{opacity:0,offset:.86},{opacity:0}],{duration:T,fill:"both"});
    q("path").animate([{strokeDashoffset:1},{strokeDashoffset:0}],{duration:240,delay:T*.27,easing:"ease-out",fill:"both"});
    q("s").animate([{width:h+"px",height:h+"px",opacity:.9},{width:h*2.3+"px",height:h*2.3+"px",opacity:0}],{duration:520,delay:T*.24,easing:ease,fill:"both"});
    l.d.querySelectorAll("u").forEach(u=>{const a="rotate("+u.style.getPropertyValue("--a")+") translateY(-";
      u.animate([{transform:a+h*.5+"px) scale(1)",opacity:1},{transform:a+h*1.22+"px) scale(.35)",opacity:0}],{duration:560,delay:T*.24,easing:ease,fill:"both"})});
    return true;
  }

  // 09 Segment slide: the orange pill travels from the old tab to the new one. Pages often draw their tabs again
  // after a press, so the group is looked up again by its place on the page.
  function slideFrom(g){
    const was=g.querySelector(":scope > :is("+ON+")");if(!was)return;
    const key=g.id?"#"+CSS.escape(g.id):"."+CSS.escape(g.classList[0]||"seg"),n=[...document.querySelectorAll(key)].indexOf(g);
    const i0=[...g.children].indexOf(was),t0=performance.now();
    const rel=(e,box)=>{const r=e.getBoundingClientRect(),b=box.getBoundingClientRect(),z=box.offsetWidth?b.width/box.offsetWidth:1;
      return {x:(r.left-b.left)/z-box.clientLeft+box.scrollLeft,y:(r.top-b.top)/z-box.clientTop+box.scrollTop,w:r.width/z,h:r.height/z}};
    const from=rel(was,g);
    (function look(){
      const box=g.isConnected?g:document.querySelectorAll(key)[n],now=box&&box.querySelector(":scope > :is("+ON+")");
      if(!now||[...box.children].indexOf(now)===i0){if(performance.now()-t0<700)requestAnimationFrame(look);return}
      const st=getComputedStyle(now),bg=st.backgroundColor;if(/, 0\)$|transparent/.test(bg)||!now.offsetWidth)return;
      const to=rel(now,box),pill=document.createElement("span");pill.className="lm-slide";pill.setAttribute("aria-hidden","true");
      pill.style.background=bg;pill.style.borderRadius=st.borderRadius;
      const kids=[...box.children].filter(k=>k.matches("button,a,.tab,.po-tab,.erp-pill")),keep=kids.map(k=>[k,k.getAttribute("style")]);
      const fixed=getComputedStyle(box).position==="static";
      box.classList.add("lm-sliding");if(fixed)box.classList.add("lm-rel");
      kids.forEach(k=>{k.style.setProperty("background-color","transparent","important");k.style.setProperty("background-image","none","important");
        k.style.setProperty("border-color","transparent","important");k.style.setProperty("box-shadow","none","important")});
      box.append(pill);
      const at=p=>({left:p.x+"px",top:p.y+"px",width:p.w+"px",height:p.h+"px"});
      const end=()=>{pill.remove();box.classList.remove("lm-sliding","lm-rel");keep.forEach(([k,s])=>s===null?k.removeAttribute("style"):k.setAttribute("style",s))};
      pill.animate([at(from),at(to)],{duration:340,easing:"cubic-bezier(.35,1.25,.45,1)",fill:"both"}).finished.then(end,end);
    })();
  }

  // 06 Border chase: a light runs around the button while it works. Pages that do not say aria-busy are read by
  // their words: a pressed button that is switched off and says "Saving..." is busy.
  function watch(b){
    if(b._lmWatch)return;
    const look=()=>{
      const busy=!!b._lmNet||b.getAttribute("aria-busy")==="true"||(b.disabled===true&&/\b[A-Za-z]{2,}ing\b[^.…]{0,24}(\.\.\.|…)/.test(b.value||b.textContent||""));   // always true or false: a link has no "disabled"
      if(b.classList.contains("lm-busy")!==busy)b.classList.toggle("lm-busy",busy);
      const ok=b.classList.contains("lwb-confirmed");if(ok&&!b._lmOk)done(b);b._lmOk=ok;
    };
    b._lmLook=look;b._lmOk=b.classList.contains("lwb-confirmed");
    b._lmWatch=new MutationObserver(look);
    b._lmWatch.observe(b,{attributes:true,attributeFilter:["disabled","aria-busy","class"],childList:true,characterData:true,subtree:true});
  }

  // Every press gets an answer (Mohit, 29 Dec 2026): when a press starts a call that has not come back after a
  // quarter second, the same light runs until it ends, also on pages that never say "Saving...". erp-net.js tells
  // about each call ("lwb-net-call"); this script only looks.
  let asked=null,askedAt=-1e9;
  window.addEventListener("lwb-net-call",e=>{
    const b=asked,c=e.detail;if(!b||!b.isConnected||!c||!c.write||performance.now()-askedAt>600)return;
    b._lmCalls=(b._lmCalls||0)+1;
    const t=setTimeout(()=>{if(b._lmCalls>0){b._lmNet=true;b._lmLook&&b._lmLook()}},250);
    const end=()=>{if(asked===b)askedAt=performance.now();   // a save made of several calls stays lit
      setTimeout(()=>{clearTimeout(t);b._lmCalls--;if(b._lmCalls<=0){b._lmCalls=0;b._lmNet=false;b._lmLook&&b._lmLook()}},120)};
    c.ended.then(end,end);
  });

  // 11 Progress morph: the button turns into a bar with the real count (files made, rows saved).
  function progress(b,label){
    if(!b||!b.isConnected||calm())return {set(){},end(){}};
    const l=layer(b,"lm-progress");l.d.innerHTML='<span><em></em><b>0%</b></span><i><u></u></i>';l.d.querySelector("em").textContent=label||"Working";
    let over=false;
    return {
      set(n,total){const p=total>0?Math.max(0,Math.min(100,Math.round(n/total*100))):0;l.d.querySelector("b").textContent=p+"%";l.d.querySelector("u").style.width=p+"%"},
      end(ok){if(over)return;over=true;if(ok){this.set(1,1);setTimeout(()=>{l.stop();done(b)},260)}else l.stop()}
    };
  }

  // 05 Elastic: the icon springs and throws small dots.
  function elastic(a){
    const s=a.querySelector("svg");if(!s)return;
    s.animate([{transform:"scale(1)"},{transform:"scale(.7)",offset:.2},{transform:"scale(1.32)",offset:.48},{transform:"scale(.92)",offset:.72},{transform:"scale(1)"}],{duration:460});
    const l=layer(s,"lm-pop");
    for(let i=0;i<6;i++){const u=document.createElement("u");l.d.append(u);const t="rotate("+(i*60+15)+"deg) translateY(-";
      const an=u.animate([{transform:t+"8px) scale(1)",opacity:1},{transform:t+"25px) scale(.3)",opacity:0}],{duration:480,delay:90,easing:"ease-out",fill:"both"});
      if(i===5)an.finished.then(l.stop,l.stop)}
  }

  // 07 Text roll: <a data-roll="New words"> letters roll up one after another (public pages).
  function roll(a){
    const w=a.textContent.trim(),n=a.dataset.roll;if(!w||!n||a.querySelector(".lm-roll"))return;
    a.setAttribute("aria-label",w);
    const row=(t,c)=>'<span class="'+c+'">'+[...t].map((ch,i)=>'<i style="--i:'+i+'">'+(ch===" "?"&nbsp;":ch.replace(/[&<]/g,x=>"&#"+x.charCodeAt(0)+";"))+"</i>").join("")+"</span>";
    a.innerHTML='<span class="lm-roll" aria-hidden="true">'+row(w,"a")+row(n,"b")+"</span>";
  }

  let pressed=null,pressedAt=0;
  const spot=(el,e)=>{const r=el.getBoundingClientRect(),z=el.offsetWidth?r.width/el.offsetWidth:1;el.style.setProperty("--lm-x",((e.clientX-r.left)/z).toFixed(0)+"px");el.style.setProperty("--lm-y",((e.clientY-r.top)/z).toFixed(0)+"px")};
  const touchOn=(el,ms)=>{el.classList.add("lm-on");clearTimeout(el._lmT);el._lmT=setTimeout(()=>el.classList.remove("lm-on"),ms)};

  document.addEventListener("pointerdown",e=>{
    if(calm()||e.button>0||!(e.target instanceof Element))return;
    // Touch has no hover: liquid fill, text roll, split and glow play while the finger is on the button and just after.
    const f=e.target.closest(".btn,.btn-login,[data-roll],.lm-split,.login-box button");if(f&&e.pointerType!=="mouse")touchOn(f,900);
    const g=e.target.closest(GLOW);if(g){spot(g,e);if(e.pointerType!=="mouse")touchOn(g,700)}
    const nav=e.target.closest(".erp-bnav a,.erp-top .erp-iconbtn");if(nav)elastic(nav);
  },{passive:true,capture:true});

  document.addEventListener("click",e=>{
    if(!(e.target instanceof Element))return;
    const b=e.target.closest(BTN);
    if(b&&!off(b)){
      if(!b.closest(".erp-dlg")&&!b.closest(SEG)){pressed=b;pressedAt=performance.now()}   // "Yes" in a popup is not the button that saves
      watch(b);
      if(b.closest(SEG)||b.closest(".erp-bnav,.erp-side,.erp-top"))asked=null;
      else{asked=b.closest(".erp-dlg")&&pressed?pressed:b;askedAt=performance.now()}   // after "Yes" the light is on the page's own button
    }
    if(calm())return;
    const g=e.target.closest(SEG);if(g&&e.target!==g)slideFrom(g);
    if(b&&!off(b)&&!g&&!b.closest("#map,.gm-style,.leaflet-container,.erp-bnav,.bs-dots")){
      const r=b.getBoundingClientRect(),key=!e.detail;ripple(b,key?r.left+r.width/2:e.clientX,key?r.top+r.height/2:e.clientY)}
  },true);

  // 10 Spotlight and 01 Magnetic follow a mouse.
  let mag=null,raf=0;
  if(matchMedia("(hover:hover) and (pointer:fine)").matches)document.addEventListener("pointermove",e=>{
    if(raf||!(e.target instanceof Element))return;
    raf=requestAnimationFrame(()=>{raf=0;if(calm())return;
      const g=e.target.closest(GLOW);if(g)spot(g,e);
      const m=e.target.closest(".lm-mag");
      if(mag&&mag!==m){mag.style.translate="";mag=null}
      if(m){mag=m;const r=m.getBoundingClientRect(),c=(v,k)=>Math.max(-k,Math.min(k,v));
        m.style.translate=c((e.clientX-r.left-r.width/2)*.16,10).toFixed(1)+"px "+c((e.clientY-r.top-r.height/2)*.28,7).toFixed(1)+"px"}
    })},{passive:true});

  const start=()=>document.querySelectorAll("[data-roll]").forEach(roll);
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start);else start();
  window.LWBMotion={done:b=>done(b),progress};
})();
