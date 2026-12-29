/* LUXURY WRIST BRAND ERP — "No internet" strip with Retry (Mohit, 21 Dec 2026).
   Staff work on phones and the net drops often. Before this, a Save that could not reach the database
   showed only "Failed to fetch" (or nothing), and people did not know whether it was saved.
   Now, on every ERP page (loaded by erp-shell.js):
     - the phone / browser goes offline, or a call to the database cannot get through
         -> a red strip under the top bar: "No internet" + "Check again" button;
     - the database answers 502 / 503 / 504 (server busy)
         -> an amber strip: "Server not responding";
     - while the strip shows, the connection is checked every 10 s (and on "online" and on the button);
       as soon as it works, a green strip says "Back online — press Save again" for 6 s.
   The page is never reloaded, so whatever the user typed stays in the form. Nothing is saved or
   retried by itself: the user presses Save again. Only shows; no data, no permission changes.
   LWBNet.state() -> "ok" | "net" | "server";  LWBNet.check() -> Promise<boolean>. */
(function(){
  if(window.LWBNet)return;
  const PAGE=(location.pathname.split("/").pop()||"index.html").replace(/\.html$/,"");
  if(/^(index|privacy|terms|404|offline|share|careers)$/.test(PAGE))return;
  const SB="https://qstgwhbgbznxemajtave.supabase.co",KEY="sb_publishable_YA2Pow327REqgrWPzVCZiA_nw1F32_o";
  const isSB=u=>/^https:\/\/[a-z0-9-]+\.supabase\.co\//i.test(u);
  const f0=window.fetch?window.fetch.bind(window):null;
  let state="ok",strip=null,timer=0,hideT=0,checking=false;

  const TXT={
    net:{b:"No internet",s:"Your entries are still on this page. Press Save again once you are back online."},
    server:{b:"Server not responding",s:"Your entries are still on this page. Press Save again in a moment."},
    ok:{b:"Back online",s:"Press Save again for anything that did not save."}
  };

  function css(){
    if(document.getElementById("lwb-net-css"))return;
    const s=document.createElement("style");s.id="lwb-net-css";
    s.textContent=
      ".lwb-net{display:flex;align-items:center;gap:10px;min-height:36px;box-sizing:border-box;padding:4px 8px 4px 14px;"+
        "background:#c8102e;color:#fff;font:600 13px/1.25 'Segoe UI',Roboto,Arial,sans-serif;position:fixed;left:0;right:0;top:0;"+
        "z-index:42;box-shadow:0 2px 8px rgba(0,0,0,.18)}"+
      ".lwb-net.under{top:var(--erp-top,58px)}body.lwb-mt-strip-on .lwb-net.under{top:calc(var(--erp-top,58px) + 34px)}"+
      ".lwb-net.server{background:#b45309}.lwb-net.ok{background:#15803d}"+
      ".lwb-net svg{width:18px;height:18px;flex:none}"+
      ".lwb-net .t{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}"+
      ".lwb-net b{font-weight:800;margin-right:6px}.lwb-net small{font-size:12.5px;font-weight:500;opacity:.92}"+
      ".lwb-net button{flex:none;height:28px;padding:0 12px;border-radius:6px;border:1px solid rgba(255,255,255,.7);"+
        "background:#fff;color:#7a0a1c;font:800 12.5px/1 'Segoe UI',Roboto,Arial,sans-serif;cursor:pointer}"+
      ".lwb-net.server button{color:#7c2d12}.lwb-net.ok button{display:none}"+
      ".lwb-net button[disabled]{opacity:.7;cursor:wait}"+
      "body.lwb-net-on .erp-main{padding-top:calc(var(--erp-top,58px) + var(--lwb-net-h,36px) + 14px)}"+
      "body.lwb-net-on.lwb-mt-strip-on .erp-main{padding-top:calc(var(--erp-top,58px) + 34px + var(--lwb-net-h,36px) + 14px)}"+
      "@media(max-width:760px){.lwb-net{gap:8px;padding:4px 6px 4px 10px;font-size:12.5px}"+
        ".lwb-net small{display:block;font-size:11.5px;white-space:normal;overflow:visible}"+
        ".lwb-net .t{white-space:normal}.lwb-net{min-height:44px}"+
        "body.lwb-net-on .erp-main{padding-top:calc(var(--erp-top,58px) + var(--lwb-net-h,44px) + 10px)}"+
        "body.lwb-net-on.lwb-mt-strip-on .erp-main{padding-top:calc(var(--erp-top,58px) + 34px + var(--lwb-net-h,44px) + 10px)}}"+
      "@media print{.lwb-net{display:none!important}}";
    (document.head||document.documentElement).appendChild(s);
  }
  const ICON={
    net:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M2 8.8a15 15 0 0 1 4.2-2.6M9.5 5.2A15 15 0 0 1 22 8.8M5 12.5a10 10 0 0 1 3.4-2M13.6 10.1A10 10 0 0 1 19 12.5M8.5 16a5 5 0 0 1 7 0"/><path d="M12 20h.01"/><path d="M3 3l18 18"/></svg>',
    server:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    ok:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
  };

  function paint(kind){
    if(!document.body){document.addEventListener("DOMContentLoaded",()=>paint(kind),{once:true});return}
    css();
    if(!strip){
      strip=document.createElement("div");strip.className="lwb-net";strip.setAttribute("role","status");strip.setAttribute("aria-live","polite");
      strip.innerHTML='<span class="i"></span><span class="t"><b></b><small></small></span><button type="button">Check again</button>';
      strip.querySelector("button").addEventListener("click",()=>check(true));
      document.body.appendChild(strip);
    }
    strip.classList.toggle("under",!!document.querySelector(".erp-top"));
    strip.classList.remove("net","server","ok");strip.classList.add(kind);
    strip.querySelector(".i").innerHTML=ICON[kind];
    strip.querySelector("b").textContent=TXT[kind].b;
    strip.querySelector("small").textContent=TXT[kind].s;
    strip.hidden=false;document.body.classList.add("lwb-net-on");
    // The page moves down by the strip's real height (2–3 lines on a phone).
    document.body.style.setProperty("--lwb-net-h",strip.offsetHeight+"px");
  }
  function hide(){
    if(strip)strip.hidden=true;
    if(document.body)document.body.classList.remove("lwb-net-on");
  }

  function bad(kind){
    clearTimeout(hideT);
    state=kind;paint(kind);
    if(!timer)timer=setInterval(()=>check(false),10000);
  }
  function good(){
    if(state==="ok")return;
    state="ok";clearInterval(timer);timer=0;
    paint("ok");clearTimeout(hideT);hideT=setTimeout(hide,6000);
  }

  // One small call that any working connection answers (even a refusal means the net works).
  async function check(byHand){
    if(checking||!f0)return state==="ok";
    checking=true;
    const btn=strip&&strip.querySelector("button");
    if(byHand&&btn){btn.disabled=true;btn.textContent="Checking…"}
    try{
      if(navigator.onLine===false)throw new Error("offline");
      const r=await f0(SB+"/auth/v1/health",{headers:{apikey:KEY},cache:"no-store"});
      if(r.status>=502&&r.status<=504)bad("server");else good();
    }catch(e){bad(navigator.onLine===false?"net":(state==="server"?"server":"net"))}
    finally{
      checking=false;
      if(btn){btn.disabled=false;btn.textContent="Check again"}
    }
    return state==="ok";
  }

  if(f0&&!window.__lwbNetFetch){
    window.__lwbNetFetch=1;
    window.fetch=function(input){
      const u=String((input&&input.url)||input||"");
      const p=f0.apply(null,arguments);
      if(!isSB(u))return p;
      // For the light on a pressed button (lwb-motion.js): only says that a call has started and when it ends.
      try{const m=String((arguments[1]&&arguments[1].method)||(input&&input.method)||"GET").toUpperCase();
        window.dispatchEvent(new CustomEvent("lwb-net-call",{detail:{write:m!=="GET"&&m!=="HEAD"&&!/\/auth\/v1\//.test(u),ended:p}}))}catch(e){}
      return p.then(r=>{
        if(r.status>=502&&r.status<=504)bad("server");
        else if(state!=="ok")good();
        return r;
      },e=>{
        if(!(e&&e.name==="AbortError"))bad("net");
        throw e;
      });
    };
  }
  window.addEventListener("offline",()=>bad("net"));
  window.addEventListener("online",()=>check(false));
  if(navigator.onLine===false)bad("net");

  window.LWBNet={state:()=>state,check:()=>check(true)};
})();
