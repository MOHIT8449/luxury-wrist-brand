/* LUXURY WRIST BRAND ERP — "View as user" (Mohit, 7 Dec 2026).
   Admin picks a login (Manage Users > 👁 View, or Module Search "view as") and the whole website / app
   opens exactly as that person: same menu, pages, brand, role rules and data (the database row rules
   run for that login, via a real session made by the Edge Function lwb-view-as).
   - VIEW ONLY: the database makes every call of that session read only (lwb_view_as_setup.sql);
     here phone alerts, task siren, uploads, server functions and password changes are also stopped.
   - Purple strip on top: who is viewed, ⚙ Settings (back to Manage Users at his row, Pages / Brands)
     and ✕ Exit (back to Admin). Ends by itself after 2 hours.
   - Admin's own login is kept aside on this device (lwbViewAsAdmin) and put back on Exit. */
(function(){
  if(window.LWBViewAs)return;
  const URL_="https://qstgwhbgbznxemajtave.supabase.co",KEY_="sb_publishable_YA2Pow327REqgrWPzVCZiA_nw1F32_o";
  const TOK="sb-qstgwhbgbznxemajtave-auth-token",ST="lwbViewAs",BAK="lwbViewAsAdmin";
  const ROLE_NAME={manager:"Sales Head",sales:"Salesman",warehouse:"Godown Manager",transport:"Transport",accounts:"Accounts",cashier:"Cashier",driver:"Driver"};
  const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const getJ=k=>{try{return JSON.parse(localStorage.getItem(k)||"null")}catch(e){return null}};
  const tok=()=>getJ(TOK);
  const uidNow=()=>{const t=tok();return(t&&t.user&&t.user.id)||""};
  const nativeFetch=window.fetch.bind(window);
  const toast=m=>{try{if(window.ERPShell&&ERPShell.toast){ERPShell.toast(m);return}}catch(e){}
    const d=document.createElement("div");d.className="va-toast";d.textContent=m;document.body.appendChild(d);setTimeout(()=>d.remove(),3500)};

  // State of this device: on only while the saved login is really the viewed person.
  function state(){
    const s=getJ(ST);if(!s)return null;
    if(uidNow()!==s.target){ // another tab put Admin back, or logged out: view is over here
      // Admin's kept login is dropped too once the view is over here (logged out, or Admin is back),
      // so it does not stay on this device.
      try{localStorage.removeItem(ST);const b=getJ(BAK);if(b&&(!uidNow()||uidNow()===(b.user||{}).id))localStorage.removeItem(BAK)}catch(e){}
      return null;
    }
    return s;
  }
  const on=()=>!!state();

  // Logout tapped while viewing (16 Dec 2026): end the view AND Admin's own login on this device,
  // so the phone is really logged out (before, Logout put Admin's login back and opened Manage Users).
  async function signOutAdmin(bak){
    let a=null;try{a=JSON.parse(bak||"null")}catch(e){}
    if(!a)return;
    let access=a.access_token||"";
    // The kept token can be over an hour old: renew it first so the logout is accepted.
    if(a.refresh_token){
      try{const r=await nativeFetch(URL_+"/auth/v1/token?grant_type=refresh_token",{method:"POST",headers:{apikey:KEY_,"Content-Type":"application/json"},body:JSON.stringify({refresh_token:a.refresh_token})});
        const j=await r.json().catch(()=>({}));if(r.ok&&j.access_token)access=j.access_token}catch(e){}
    }
    if(access)try{await nativeFetch(URL_+"/auth/v1/logout",{method:"POST",headers:{apikey:KEY_,Authorization:"Bearer "+access}})}catch(e){}
  }

  // ---------- Exit: end the view session, put Admin's login back ----------
  let leaving=false;
  async function exit(to,logout){
    if(leaving)return;leaving=true;
    const s=getJ(ST)||{},t=tok(),bak=localStorage.getItem(BAK);
    const h={apikey:KEY_,"Content-Type":"application/json"};if(t&&t.access_token)h.Authorization="Bearer "+t.access_token;
    if(t&&t.access_token&&s.target&&t.user&&t.user.id===s.target){
      try{await nativeFetch(URL_+"/rest/v1/rpc/lwb_view_as_end",{method:"POST",headers:h,body:"{}"})}catch(e){}
      try{await nativeFetch(URL_+"/auth/v1/logout?scope=local",{method:"POST",headers:h})}catch(e){}
    }
    if(logout)await signOutAdmin(bak);
    try{
      if(bak&&!logout)localStorage.setItem(TOK,bak);else localStorage.removeItem(TOK);
      localStorage.removeItem(ST);localStorage.removeItem(BAK);
      ["lwbHiddenPages","lwbDutyCash"].forEach(k=>localStorage.removeItem(k));
      if(logout)localStorage.setItem("lwbPushLogout",String(Date.now()));
    }catch(e){}
    location.replace(bak&&!logout?(to||s.back||"users.html"):"login.html");
  }

  // This page (name + query) for Exit / Switch; a page Admin cannot open (e.g. Driver's My Deliveries) still works for Admin or sends him home.
  const here=()=>(location.pathname.split("/").pop()||"dashboard.html")+location.search;

  // ---------- Start (Admin) ----------
  // Returns true (page moves on) or the error text. `quiet` = caller shows the error itself (picker).
  async function start(target,client,quiet){
    if(on()){toast("Exit the current view first.");return false}
    // A fresh Admin token (supabase-js renews an old one); the saved one can be over an hour old.
    let access="";
    try{if(client){const {data}=await client.auth.getSession();access=(data&&data.session&&data.session.access_token)||""}}catch(e){}
    const t=tok();if(!access)access=(t&&t.access_token)||"";
    if(!t||!access){location.href="login.html";return false}
    let r,j={};
    const ac=new AbortController(),timer=setTimeout(()=>ac.abort(),30e3);
    try{
      r=await nativeFetch(URL_+"/functions/v1/lwb-view-as",{method:"POST",signal:ac.signal,headers:{apikey:KEY_,Authorization:"Bearer "+access,"Content-Type":"application/json"},body:JSON.stringify({target})});
      j=await r.json().catch(()=>({}));
      if(!j.ok&&!j.error)j.error="Server answered "+r.status+(j.message||j.msg?": "+(j.message||j.msg):"")+".";
    }catch(e){j={error:e&&e.name==="AbortError"?"Server did not answer in 30 seconds. Try again.":"Network problem. Try again."}}
    finally{clearTimeout(timer)}
    if(!j.ok||!j.session){const why=j.error||"View could not be opened. Try again.";if(!quiet)await (window.ERPShell?ERPShell.alert:alert)(why);return why}
    const back=(location.pathname.split("/").pop()||"users.html")+location.search;
    try{
      localStorage.setItem(BAK,JSON.stringify(t));
      localStorage.setItem(ST,JSON.stringify({sid:j.session_id,target,name:j.target_name||"",role:j.target_role||"",admin:j.admin_name||"",
        back:/^users\.html/.test(back)?back.replace(/[?#].*$/,""):back,started:Date.now(),until:Date.now()+2*3600e3}));
      ["lwbHiddenPages","lwbDutyCash"].forEach(k=>localStorage.removeItem(k));
      localStorage.setItem(TOK,JSON.stringify(j.session));
    }catch(e){try{localStorage.setItem(TOK,JSON.stringify(t));localStorage.removeItem(ST);localStorage.removeItem(BAK)}catch(x){}return false}
    location.href="dashboard.html";
    return true;
  }

  // ---------- Picker (Admin): search a login, tap 👁 ----------
  async function pick(client){
    if(document.querySelector(".va-back"))return;
    const back=document.createElement("div");back.className="va-back";
    back.innerHTML='<div class="va-dlg" role="dialog" aria-label="View as user"><div class="va-head"><b>👁 View as user</b><button type="button" class="va-x" aria-label="Close">✕</button></div>'
      +'<p class="va-note">See the website / app exactly as this person sees it (menu, pages, brand, data). View only: nothing can be saved.</p>'
      +'<div class="va-tools"><input type="search" placeholder="Search name / mobile" aria-label="Search"></div><div class="va-chips" role="group" aria-label="Role"></div>'
      +'<p class="va-err" role="alert" hidden></p><div class="va-list"><p class="va-muted">Loading…</p></div><div class="va-log"></div></div>';
    document.body.appendChild(back);
    const close=()=>back.remove();
    back.querySelector(".va-x").onclick=close;back.addEventListener("click",e=>{if(e.target===back)close()});
    // Role chips with counts (Mohit, 16 Dec 2026): tap Driver → only drivers; one tap on a name opens his view.
    const q=back.querySelector("input"),chips=back.querySelector(".va-chips"),list=back.querySelector(".va-list"),role={value:""};
    let users=[];
    try{
      const {data,error}=await client.rpc("lwb_admin_users");if(error)throw error;
      users=(data||[]).filter(u=>u.is_active!==false&&u.erp_role&&u.erp_role!=="admin");
    }catch(e){list.innerHTML='<p class="va-muted">Users could not be loaded: '+esc(e.message||e)+'</p>';return}
    const draw=()=>{
      const w=q.value.trim().toLowerCase(),r=role.value;
      const rows=users.filter(u=>(!r||u.erp_role===r)&&(!w||[u.full_name,u.mobile,u.email].some(x=>String(x||"").toLowerCase().includes(w))));
      list.innerHTML=rows.length?rows.map(u=>'<button type="button" class="va-row" data-id="'+esc(u.user_id)+'"><span class="va-n">'+esc(u.full_name||u.mobile||u.email)
        +'</span><span class="va-r va-'+esc(u.erp_role)+'">'+esc(ROLE_NAME[u.erp_role]||u.erp_role)+'</span><small>'+esc(u.mobile||"")+'</small><i>👁 View</i></button>').join("")
        :'<p class="va-muted">No active login found.</p>';
    };
    const n=r=>users.filter(u=>!r||u.erp_role===r).length;
    chips.innerHTML=[["","All"]].concat(Object.entries(ROLE_NAME)).filter(([k])=>!k||n(k)).map(([k,v])=>'<button type="button" class="va-chip'+(k?' va-'+k:'')+'" data-r="'+k+'" aria-pressed="'+(!k)+'">'+esc(v)+' <b>'+n(k)+'</b></button>').join("");
    chips.onclick=e=>{const c=e.target.closest(".va-chip");if(!c)return;role.value=c.dataset.r;chips.querySelectorAll(".va-chip").forEach(x=>x.setAttribute("aria-pressed",String(x===c)));draw()};
    q.oninput=draw;draw();setTimeout(()=>q.focus(),50);
    list.addEventListener("click",async e=>{const b=e.target.closest(".va-row");if(!b||b.disabled)return;
      const err=back.querySelector(".va-err");err.hidden=true;
      list.querySelectorAll(".va-row").forEach(x=>x.disabled=true);b.querySelector("i").textContent="Opening…";
      const res=await start(b.dataset.id,client,true);
      if(res!==true){list.querySelectorAll(".va-row").forEach(x=>x.disabled=false);b.querySelector("i").textContent="👁 View";
        if(typeof res==="string"){err.textContent="⚠ "+res;err.hidden=false}}});
    try{
      const {data}=await client.rpc("lwb_view_as_log");
      if(data&&data.length)back.querySelector(".va-log").innerHTML='<div class="va-lh">Last views</div>'+data.slice(0,5).map(l=>'<div>'+esc(l.admin_name||"Admin")+' → <b>'+esc(l.target_name||"")+'</b> <small>'
        +esc(new Date(l.started_at).toLocaleString("en-IN",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",hour12:false,timeZone:"Asia/Kolkata"}))+'</small></div>').join("");
    }catch(e){}
  }

  // ---------- Look ----------
  const css=document.createElement("style");
  css.textContent=
    "html.lwb-viewas .erp-top{top:30px}html.lwb-viewas .erp-side{top:calc(var(--erp-top) + 30px)}"
   +"html.lwb-viewas .erp-main{padding-top:calc(var(--erp-top) + 44px)!important}html.lwb-viewas body{box-shadow:inset 0 0 0 3px #7c3aed}"
   +".va-strip{position:fixed;inset:0 0 auto 0;height:30px;z-index:60;background:#5b21b6;color:#fff;display:flex;align-items:center;gap:8px;padding:0 10px;font:600 12.5px/1 'Segoe UI',Roboto,Arial,sans-serif;white-space:nowrap;overflow:hidden}"
   +".va-strip .va-who{overflow:hidden;text-overflow:ellipsis;min-width:0;flex:1}.va-strip b{font-weight:800;color:#fde68a}"
   +".va-strip .va-ro{background:#fde68a;color:#5b21b6;border-radius:9px;padding:2px 7px;font-size:11px;font-weight:800}"
   +".va-strip button{flex:none;height:22px;border:0;border-radius:6px;padding:0 9px;font:700 12px 'Segoe UI',Roboto,Arial,sans-serif;cursor:pointer;background:#fff;color:#5b21b6}"
   +".va-strip button.va-exit{background:#fde68a}"
   +"@media(max-width:560px){.va-strip .va-hide{display:none}.va-strip{gap:6px;padding:0 6px}}"
   +".va-toast{position:fixed;left:50%;bottom:70px;transform:translateX(-50%);background:#1f2937;color:#fff;padding:9px 14px;border-radius:8px;font:600 13px 'Segoe UI',Roboto,Arial,sans-serif;z-index:9999}"
   +".va-back{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:9000;display:flex;align-items:flex-start;justify-content:center;padding:6vh 10px}"
   +".va-dlg{background:#fff;border-radius:12px;width:min(520px,100%);max-height:86vh;display:flex;flex-direction:column;box-shadow:0 20px 50px rgba(0,0,0,.25);font:14px 'Segoe UI',Roboto,Arial,sans-serif}"
   +".va-head{display:flex;align-items:center;justify-content:space-between;padding:12px 14px 4px}.va-head b{font-size:16px;color:#5b21b6}"
   +".va-x{border:0;background:none;font-size:18px;cursor:pointer;color:#64748b}.va-note{margin:0 14px 8px;color:#64748b;font-size:12.5px}"
   +".va-tools{display:flex;gap:8px;padding:0 14px 6px}"
   +".va-chips{display:flex;flex-wrap:wrap;gap:5px;padding:0 14px 8px}.va-chip{border:1px solid #e2e8f0;border-radius:14px;padding:3px 9px;font:600 12px 'Segoe UI',Roboto,Arial,sans-serif;cursor:pointer;background:#fff;color:#475569}"
   +".va-chip b{font-weight:800}.va-chip[aria-pressed=true]{background:#5b21b6!important;color:#fff!important;border-color:#5b21b6}"
   +".va-tools input{flex:1;min-width:0}.va-tools input,.va-tools select{height:34px;border:1px solid #cfd6de;border-radius:8px;padding:0 10px;font:inherit;font-size:13px}"
   +".va-list{overflow-y:auto;padding:0 8px 8px;flex:1}.va-row{display:flex;align-items:center;gap:8px;width:100%;border:0;border-bottom:1px solid #eef1f4;background:#fff;padding:8px 6px;cursor:pointer;text-align:left;font:inherit}"
   +".va-row:hover{background:#f5f3ff}.va-row:disabled{opacity:.6;cursor:wait}.va-n{font-weight:700;color:#0f172a;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}"
   +".va-row small{color:#94a3b8;font-size:11.5px}.va-row i{font-style:normal;font-weight:700;color:#5b21b6;font-size:12.5px;white-space:nowrap}"
   +".va-r{font-size:11px;font-weight:700;border-radius:9px;padding:2px 8px;background:#eef2f7;color:#475569;white-space:nowrap}.va-sales{background:#dcfce7;color:#166534}.va-manager{background:#dbeafe;color:#1e40af}"
   +".va-accounts,.va-cashier{background:#fef3c7;color:#92400e}.va-warehouse{background:#ffe4e6;color:#9f1239}.va-driver,.va-transport{background:#e0f2fe;color:#075985}"
   +".va-err{margin:0 14px 8px;padding:8px 10px;border-radius:8px;background:#fee2e2;color:#991b1b;font-weight:700;font-size:13px}.va-err[hidden]{display:none}"
   +".va-muted{color:#94a3b8;font-size:13px;padding:10px 6px;margin:0}.va-log{border-top:1px solid #eef1f4;padding:8px 14px 12px;font-size:12px;color:#475569}.va-log:empty{display:none}.va-lh{font-weight:700;color:#94a3b8;font-size:11px;text-transform:uppercase;letter-spacing:.05em;margin-bottom:3px}.va-log small{color:#94a3b8}";
  (document.head||document.documentElement).appendChild(css);

  function strip(s){
    if(document.querySelector(".va-strip")||!document.body)return;
    document.documentElement.classList.add("lwb-viewas");
    const d=document.createElement("div");d.className="va-strip";d.setAttribute("role","status");
    d.innerHTML='<span aria-hidden="true">👁</span><span class="va-who"><span class="va-hide">Viewing as </span><b>'+esc(s.name||"user")+'</b> · '+esc(ROLE_NAME[s.role]||s.role||"")+'</span>'
      +'<span class="va-ro">VIEW ONLY</span><button type="button" class="va-set" title="Change this user\'s pages, brand, role in Manage Users">⚙ <span class="va-hide">Settings</span></button>'
      +'<button type="button" class="va-sw" title="View as another person">⇄ <span class="va-hide">Switch</span></button>'
      +'<button type="button" class="va-exit" title="Back to your Admin login">✕ Exit</button>';
    document.body.prepend(d);
    d.querySelector(".va-exit").onclick=()=>exit();
    // ⇄ Switch: back to Admin on this same page, then the picker opens again (erp-shell.js reads lwbVaPick).
    d.querySelector(".va-sw").onclick=()=>{try{sessionStorage.setItem("lwbVaPick","1")}catch(e){}exit(here())};
    d.querySelector(".va-set").onclick=()=>exit("users.html?u="+encodeURIComponent(s.target));
  }

  // ---------- While viewing: block what the database cannot see ----------
  const s0=state();
  if(s0){
    document.documentElement.classList.add("lwb-viewas");
    if(Date.now()>(s0.until||0)){toast("View as user ended (2 hours).");setTimeout(()=>exit(),400)}
    else setTimeout(()=>{if(on())exit()},Math.max(1000,s0.until-Date.now()));
    if(document.body)strip(s0);else document.addEventListener("DOMContentLoaded",()=>strip(s0),{once:true});
    const fake=(why)=>Promise.resolve(new Response(JSON.stringify({error:why,message:why,code:"VIEW_ONLY"}),{status:403,headers:{"Content-Type":"application/json"}}));
    let lastToast=0;const roToast=()=>{if(Date.now()-lastToast>4000){lastToast=Date.now();toast("👁 View only: nothing is saved.")}};
    const prev=window.fetch;
    window.fetch=function(input,init){
      let url="",method="GET";
      try{url=typeof input==="string"?input:(input&&input.url)||String(input||"");method=String((init&&init.method)||(input&&input.method)||"GET").toUpperCase()}catch(e){}
      if(url.indexOf(URL_)===0&&on()){
        const p=url.slice(URL_.length);
        if(/^\/functions\/v1\//.test(p)){roToast();return fake("View only")}
        if(/^\/storage\/v1\//.test(p)&&method!=="GET"&&method!=="HEAD"){roToast();return fake("View only")}
        if(/^\/auth\/v1\//.test(p)&&method!=="GET"&&!/^\/auth\/v1\/token\?grant_type=refresh_token/.test(p)){
          if(/^\/auth\/v1\/logout/.test(p)){exit();return fake("View only")}
          roToast();return fake("View only");
        }
      }
      const r=prev.apply(this,arguments);
      if(url.indexOf(URL_+"/rest/v1/")!==0)return r;
      return r.then(res=>{
        if(res&&!res.ok)res.clone().text().then(t=>{
          if(/lwb_view_as_end/.test(t)){toast("View as user has ended.");exit()}
          else if(/read-only transaction|VIEW_ONLY/i.test(t))roToast();
        }).catch(()=>{});
        return res;
      });
    };
  }

  window.LWBViewAs={on,state,start,exit,pick,roleName:r=>ROLE_NAME[r]||r};
})();
