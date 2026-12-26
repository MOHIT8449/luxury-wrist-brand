/* LUXURY WRIST BRAND ERP — two small helpers on every page, loaded by erp-shell.js (26 Dec 2026, Mohit's reel
   "make your app production ready").

   1. Back keeps your place. A list loads its rows after the page opens, so after Back the browser starts at the top.
      The place is remembered in this tab (30 minutes) and used only for Back / Forward, once the rows are there.
      The moment the user scrolls, taps or types, it stops.
   2. A script error on a staff screen is counted for Admin (System Test Report > Errors on staff screens):
      page, error text, file:line and role. Never what was typed. If the page breaks while it opens, a bar offers
      Refresh. No internet and cancelled calls are not errors. */
(function(){
  if(window.LWBCare||window.top!==window)return;
  const PAGE=(location.pathname.split("/").pop()||"index").replace(/\.html$/,"");
  const KEY="lwb_place:"+location.pathname+location.search;

  // ---- 1. place on the page ----
  function save(){
    const els={};
    document.querySelectorAll("[id]").forEach(n=>{if(n.scrollTop>40&&!n.closest(".erp-side,dialog"))els[n.id]=n.scrollTop});
    try{
      if(scrollY>40||Object.keys(els).length)sessionStorage.setItem(KEY,JSON.stringify({y:scrollY,els,at:Date.now()}));
      else sessionStorage.removeItem(KEY);
    }catch(e){}
  }
  let old=null;
  try{
    const nav=performance.getEntriesByType("navigation")[0];
    if(nav&&nav.type==="back_forward")old=JSON.parse(sessionStorage.getItem(KEY)||"null");
  }catch(e){}
  addEventListener("pagehide",save);
  if(old&&Date.now()-old.at<18e5){
    const t0=Date.now(),stops=["wheel","touchstart","pointerdown","keydown"];let steady=0,timer=0;
    const stop=()=>{clearInterval(timer);stops.forEach(k=>removeEventListener(k,stop,true))};
    stops.forEach(k=>addEventListener(k,stop,{capture:true,passive:true}));
    timer=setInterval(()=>{
      let ok=true;
      const put=(n,y,now)=>{
        if(n.scrollHeight-n.clientHeight<y-2){ok=false;return}      // rows are not there yet
        if(Math.abs(now-y)>2){ok=false;n===document.documentElement?scrollTo({top:y,behavior:"instant"}):n.scrollTop=y}
      };
      put(document.documentElement,old.y||0,scrollY);
      for(const id in old.els){const n=document.getElementById(id);if(n)put(n,old.els[id],n.scrollTop);else ok=false}
      steady=ok?steady+1:0;
      if(steady>=8||Date.now()-t0>12000)stop();
    },100);
  }

  // ---- 2. script errors ----
  const seen=new Set(),born=Date.now();let client=null;
  const SKIP=/^script error\.?$|ResizeObserver|AbortError|aborted|failed to fetch|load failed|networkerror|network request failed|loading chunk|extension:\/\//i;
  function send(message,place){
    message=String(message||"").replace(/\s+/g," ")
      .replace(/https?:\/\/\S+/g,"(link)").replace(/\d{4,}/g,"#").replace(/(["'`]).{25,}?\1/g,"$1…$1").slice(0,200);
    if(!message||SKIP.test(message)||navigator.onLine===false)return false;
    const k=message+"|"+place;if(seen.has(k)||seen.size>=5)return false;seen.add(k);
    setTimeout(()=>{
      try{
        if(!window.supabase)return;
        client=window.__lwbBellClient||(window.__lwbBellClient=window.supabase.createClient("https://qstgwhbgbznxemajtave.supabase.co","sb_publishable_YA2Pow327REqgrWPzVCZiA_nw1F32_o"));
        client.rpc("lwb_page_trouble",{p_page:PAGE,p_message:message,p_place:place,p_phone:matchMedia("(max-width:760px)").matches}).then(()=>{},()=>{});
      }catch(e){}
    },1500);
    return true;
  }
  const at=(file,line)=>{const f=String(file||"").split(/[?#]/)[0].split("/").pop();return f?f+(line?":"+line:""):""};
  function bar(){
    if(document.getElementById("lwbOops")||document.getElementById("lwbOld")||!document.body)return;
    const b=document.createElement("div");b.id="lwbOops";b.setAttribute("role","alert");
    b.style.cssText="position:fixed;left:10px;right:10px;bottom:calc(74px + env(safe-area-inset-bottom));margin:0 auto;max-width:460px;z-index:2147483000;display:flex;align-items:center;gap:8px;padding:10px 12px;border-radius:12px;background:#0f2742;color:#fff;font:600 13.5px/1.35 system-ui,sans-serif;box-shadow:0 8px 28px rgba(15,39,66,.35)";
    b.innerHTML='<span style="flex:1">Part of this page did not open. Saved entries are safe.</span><button type="button" data-r style="border:0;border-radius:9px;background:#ff6a13;color:#0f2742;font:700 14px system-ui,sans-serif;padding:0 14px;min-height:40px;cursor:pointer">Refresh</button><button type="button" data-x aria-label="Close" style="border:0;background:transparent;color:#fff;font:700 18px system-ui,sans-serif;min-width:40px;min-height:40px;cursor:pointer">✕</button>';
    b.querySelector("[data-r]").onclick=()=>location.reload();b.querySelector("[data-x]").onclick=()=>b.remove();
    document.body.appendChild(b);
  }
  const onError=e=>{
    const own=!e.filename||e.filename.startsWith(location.origin);
    if(e.target&&e.target!==window){ // a script file of ours that did not load
      const s=e.target;if(s.tagName==="SCRIPT"&&s.src&&s.src.startsWith(location.origin)&&navigator.onLine!==false){send("Script file did not load",at(s.src));bar()}
      return;
    }
    if(own&&send(e.message,at(e.filename,e.lineno))&&Date.now()-born<8000)bar();
  },onReject=e=>{
    const r=e.reason,m=r&&(r.message||r.error_description)||(typeof r==="string"?r:"");
    if(r&&r.name==="AbortError")return;
    const f=/\/([\w.-]+\.(?:js|html))[^:\s]*:(\d+)/.exec(r&&r.stack||"");
    send(m,f?f[1]+":"+f[2]:"");
  };
  const early=window.__lwbErr||[];window.__lwbErr=null;
  early.forEach(e=>(e.type==="error"?onError:onReject)(e));
  addEventListener("error",onError,true);addEventListener("unhandledrejection",onReject);
  window.LWBCare={save};
})();
