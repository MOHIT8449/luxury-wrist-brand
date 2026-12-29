/* LUXURY WRIST BRAND ERP — shared Gate Pass tablet (Mohit, 28 Dec 2026). Database: lwb_gate_tablet_setup.sql.
   localStorage lwbTablet = {key} makes this browser the gate tablet: every ERP page except the gate pages goes to
   gate-tablet.html (erp-shell.js, login.html). gate-pass.html and driver-returns.html then get this small bar in place of
   the ERP menu: Home, name of the person, Hand over, Lock. The database refuses everything that is not Gate Pass work,
   and stops the login itself when the duty moves on; this file only takes the screen back to the lock screen. */
(function(){
  "use strict";
  const URL_="https://qstgwhbgbznxemajtave.supabase.co",KEY_="sb_publishable_YA2Pow327REqgrWPzVCZiA_nw1F32_o";
  const LS="lwbTablet",AT="lwbTabletAt",IDLE=15*60e3,HOME="gate-tablet.html";
  const esc=v=>String(v==null?"":v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const key=()=>{try{return (JSON.parse(localStorage.getItem(LS)||"null")||{}).key||""}catch(e){return ""}};
  let c1=null,c2=null;
  // c1 = the person's login. c2 = the tablet itself: never logged in, so its calls work while the login is locked or over.
  const login=()=>c1||(c1=window.supabase.createClient(URL_,KEY_));
  const own=()=>c2||(c2=window.supabase.createClient(URL_,KEY_,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:"lwb-gate-tablet"}}));
  async function call(name,args){const {data,error}=await own().rpc("lwb_gate_tablet_"+name,name==="pair"?args:{p_key:key(),...(args||{})});if(error)throw Error(error.message);return data}
  async function edge(body){
    const {data,error}=await own().functions.invoke("lwb-gate-tablet",{body:{key:key(),...body}});
    if(!error)return data||{};
    let i={};try{i=await error.context.json()}catch(e){}
    return {error:i.error||"No answer from the server. Check the internet and try again."};
  }
  function sid(token){try{const p=token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/");return JSON.parse(atob(p+"===".slice((p.length+3)%4))).session_id||""}catch(e){return ""}}
  async function session(){try{const {data}=await login().auth.getSession();return data&&data.session?{id:sid(data.session.access_token),user:data.session.user.id}:null}catch(e){return null}}
  // Is the login of this browser the one that is open on the tablet, and free to work?
  const works=(st,s)=>!!(st&&st.open&&s&&st.open.session===s.id&&!st.open.locked&&st.open.pin&&!(st.target&&st.target.pending));

  const touch=()=>{try{localStorage.setItem(AT,String(Date.now()))}catch(e){}};
  const idle=()=>{let t=0;try{t=Number(localStorage.getItem(AT))||0}catch(e){}return !!t&&Date.now()-t>IDLE};
  function watchTouch(){let last=0;["pointerdown","keydown","touchstart","wheel"].forEach(n=>document.addEventListener(n,e=>{if(e.isTrusted&&!idle()&&Date.now()-last>5000){last=Date.now();touch()}},{passive:true,capture:true}))}
  async function lock(){try{await call("lock")}catch(e){}}

  const css=`.gt-bar{position:sticky;top:0;z-index:60;display:flex;align-items:center;gap:12px;min-height:68px;box-sizing:border-box;padding:8px 20px;background:#102947;color:#fff;border-bottom:3px solid #ff6a13;font-family:Inter,system-ui,sans-serif}
.gt-bar img{height:26px;width:auto;filter:brightness(0) invert(1)}.gt-bar .n{flex:1;min-width:0;font-size:18px;font-weight:800;line-height:1.2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.gt-bar .n small{display:block;font-size:13.5px;font-weight:500;color:#c9d5e3}
.gt-bar button,.gt-bar a{display:flex;align-items:center;min-height:48px;box-sizing:border-box;padding:0 18px;border-radius:12px;border:1.5px solid #8fa3ba;background:transparent;color:#fff!important;font:700 16px Inter,system-ui,sans-serif;text-decoration:none!important;cursor:pointer;white-space:nowrap}
.gt-bar button.h{background:#ff6a13;border-color:#ff6a13;color:#102947!important}
.gt-dlg{width:min(600px,calc(100vw - 24px));box-sizing:border-box;padding:26px;border:0;border-radius:22px;background:#fff;color:#102947;font-family:Inter,system-ui,sans-serif}.gt-dlg::backdrop{background:rgba(16,41,71,.6)}
.gt-dlg h2{margin:0;font-size:25px;font-weight:800;color:#102947}.gt-dlg p{margin:8px 0 16px;font-size:16px;line-height:1.45;color:#4b5f76}.gt-dlg .e{color:#b3261e;font-weight:700}
.gt-dlg button{display:block;width:100%;min-height:58px;margin-top:10px;padding:0 20px;border:1px solid #b9c6d4;border-radius:13px;background:#fff;color:#102947;font:700 18px Inter,system-ui,sans-serif;text-align:left;cursor:pointer}.gt-dlg button.x{margin-top:18px;border-color:transparent;text-align:center}.gt-dlg button:disabled{opacity:.5}
@media(max-width:700px){.gt-bar{padding:6px 10px;gap:6px}.gt-bar img{display:none}.gt-bar .n{font-size:15px}.gt-bar button,.gt-bar a{padding:0 11px;font-size:14px}}
/* the ERP look, without its menu and at full size for fingers */
html:has(body.gt-on){zoom:1!important;--lwb-fit:1!important;--lwb-vz:1!important}body.gt-on .erp-main{margin-left:0!important;padding:14px 20px 30px!important}
/* pages of other work are not on the tablet */
body.gt-on a[href^="damage-register"],body.gt-on a[href^="sheet-pallet"],body.gt-on a[href^="order-entry"],body.gt-on a[href^="driver-returns.html?add"],body.gt-on a[href^="party-ledger"],body.gt-on #addNb,body.gt-on .gp-duty .gp-acts{display:none!important}`;
  function style(){if(document.getElementById("gtCss"))return;const s=document.createElement("style");s.id="gtCss";s.textContent=css;document.head.append(s)}

  function handover(done){
    style();
    const d=document.createElement("dialog");d.className="gt-dlg";
    d.innerHTML='<h2>Hand over Gate Pass</h2><p>Tap who takes it now. This tablet locks and the OTP goes to that person\'s WhatsApp.</p><div class="gt-l">Loading…</div><p class="e" role="alert"></p><button type="button" class="x">Cancel</button>';
    document.body.append(d);d.addEventListener("close",()=>d.remove());d.querySelector(".x").onclick=()=>d.close();d.showModal();
    const er=e=>{d.querySelector(".e").textContent=e.message||String(e)};
    login().rpc("lwb_gate_board").then(({data,error})=>{
      if(error)throw Error(error.message);
      const l=(data.gms||[]).filter(g=>g.id!==(data.holder&&data.holder.user_id));
      d.querySelector(".gt-l").innerHTML=l.map(g=>'<button type="button" data-u="'+esc(g.id)+'">'+esc(g.name)+"</button>").join("")||"No other Godown Manager.";
      d.querySelector(".gt-l").onclick=async e=>{const b=e.target.closest("[data-u]");if(!b)return;d.querySelectorAll("button").forEach(x=>x.disabled=true);
        try{const r=await login().rpc("lwb_gate_handover",{p_user:b.dataset.u,p_note:null});if(r.error)throw Error(r.error.message);d.close();done()}
        catch(x){er(x);d.querySelectorAll("button").forEach(y=>y.disabled=false)}};
    }).catch(er);
  }
  function bar(name,sub,onHome,onLocked){
    style();
    const b=document.createElement("div");b.className="gt-bar";
    b.innerHTML='<img src="assets/lwb-mark.svg" alt="LWB">'+(onHome?'<a href="'+HOME+'">‹ Home</a>':"")+'<div class="n">'+esc(name)+"<small>"+esc(sub||"Gate Pass today")+'</small></div><button type="button" class="h">Hand over</button><button type="button" class="k">Lock</button>';
    b.querySelector(".h").onclick=()=>handover(onLocked);
    b.querySelector(".k").onclick=async e=>{e.target.disabled=true;await lock();onLocked()};
    return b;
  }

  // gate-pass.html / driver-returns.html on the tablet (called by erp-shell.js in place of the ERP menu)
  function mount(opts){
    if(document.querySelector(".gt-bar"))return;
    const out=()=>location.replace(HOME);
    document.body.classList.add("gt-on","erp","erp-compact","erp-corp");document.body.prepend(bar(opts.name||"",null,true,out));
    let busy=false;
    async function check(){
      if(busy)return;busy=true;
      try{if(idle()){await lock();return out()}
        const st=await call("state");if(!works(st,await session()))out()}
      catch(e){/* no internet: the next check */}finally{busy=false}
    }
    window.__lwbTabletCheck=check;
    watchTouch();check();setInterval(()=>{if(!document.hidden)check()},20000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)check()});
  }
  window.LWBTablet={key,call,edge,login,session,works,lock,idle,touch,watchTouch,bar,mount,esc,
    save:k=>localStorage.setItem(LS,JSON.stringify({key:k})),forget:()=>{localStorage.removeItem(LS);localStorage.removeItem(AT)}};
})();
