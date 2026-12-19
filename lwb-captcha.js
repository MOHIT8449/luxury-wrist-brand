// CAPTCHA for public forms (security checklist, Mohit, 19 Dec 2026): Cloudflare Turnstile.
// Used by order.html (Verify mobile) and login.html (Forgot password > Send Code).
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
  window.LWBCaptcha={token,load};
})();
