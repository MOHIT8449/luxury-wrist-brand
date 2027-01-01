// CAPTCHA for public forms (security checklist, Mohit, 19 Dec 2026): Cloudflare Turnstile.
// Used by order.html (Verify mobile) and login.html (Sign In; Forgot password > Send Code).
// LWBCaptcha.token(box) -> a one-time token for the Edge Function, which checks it with Cloudflare
// (lwb-web-order-otp, lwb-forgot-password-wa). Most people see nothing; a box shows only when
// Cloudflare wants a click. "" when Cloudflare could not load; the server then decides.
(function(){
  const SITEKEY="0x4AAAAAAG3xbx5LpMM2Ft9B";
  let loading=null;
  function load(){
    if(window.turnstile)return Promise.resolve(window.turnstile);
    if(loading)return loading;
    loading=new Promise(res=>{
      const s=document.createElement("script");
      s.src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async=true;s.onload=()=>res(window.turnstile||null);s.onerror=()=>{loading=null;res(null)};
      document.head.append(s);
    });
    return loading;
  }
  async function token(box){
    const ts=await load();
    if(!ts||!box)return "";
    return new Promise(res=>{
      let id=null,done=false;
      const finish=t=>{if(done)return;done=true;box.hidden=true;setTimeout(()=>{try{ts.remove(id)}catch(e){}},0);res(t||"")};
      box.hidden=false;box.textContent="";
      id=ts.render(box,{sitekey:SITEKEY,appearance:"interaction-only",action:box.dataset.action||"form",
        callback:finish,"error-callback":()=>finish(""),"expired-callback":()=>finish(""),"timeout-callback":()=>finish("")});
    });
  }
  // The box that stays on the login form (Mohit, 1 Jan 2027). It starts when it is seen, so a browser that is
  // already signed in never loads it. take() -> {token} | {need:true} (Cloudflare wants a tick first) | {token:""}
  // when Cloudflare can not be reached or does not answer: staff must never be locked out by that.
  // again() after a wrong password: a token works only once.
  function mount(box){
    let id=null,ts=null,state="idle",value="",waits=[],started=null;
    const settle=()=>{waits.splice(0).forEach(f=>f())};
    const set=(st,tok)=>{state=st;value=tok||"";settle()};
    const start=()=>started||(started=(async()=>{
      state="wait";ts=await load();
      if(!ts){box.hidden=true;started=null;return set("off")}
      box.hidden=false;
      try{
        id=ts.render(box,{sitekey:SITEKEY,action:box.dataset.action||"form",language:"en",theme:"light",
          size:box.clientWidth&&box.clientWidth<300?"compact":"flexible",
          callback:t=>set("ok",t),"expired-callback":()=>set("wait"),"timeout-callback":()=>set("tick"),
          "before-interactive-callback":()=>set("tick"),"after-interactive-callback":()=>{if(state==="tick")state="wait"},
          "unsupported-callback":()=>set("off"),"error-callback":()=>{set("off");return true}});
      }catch(e){box.hidden=true;started=null;set("off")}
    })());
    if(window.IntersectionObserver){
      const io=new IntersectionObserver(es=>{if(es.some(e=>e.isIntersecting)){io.disconnect();start()}});io.observe(box);
    }
    async function take(ms){
      const end=Date.now()+(ms||6000);
      start();
      while(state==="wait"&&Date.now()<end)
        await new Promise(r=>{const t=setTimeout(r,end-Date.now());waits.push(()=>{clearTimeout(t);r()})});
      if(state==="ok"){const token=value;set("used");return {token}}
      return state==="tick"?{need:true}:{token:""};
    }
    function again(){
      if(id===null||state==="tick"||state==="ok"||state==="wait")return;
      state="wait";value="";try{ts.reset(id)}catch(e){state="off"}
    }
    return {take,again};
  }
  window.LWBCaptcha={token,load,mount};
})();
