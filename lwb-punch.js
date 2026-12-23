// Punch login (Mohit, 18 Dec 2026, lwb_punch_login_setup.sql): Sales Head, Accounts, Driver and Godown Manager
// use the ERP only while punched in on PagarGuru. The database refuses their calls (hint lwb_punch) when not;
// this script shows the full-screen "Punch in first" screen with "Check my punch" and "Log out".
// Used by login.html (after the password / OTP) and erp-shell.js (every page).
(function(){
  if(window.LWBPunch)return;
  const T={
    no_punch:["No punch-in found today","Punch in on PagarGuru, then tap Check my punch. Your punch can take 5–8 minutes to reach the ERP."],
    out:["You have punched out","The ERP opens only between punch-in and punch-out. It opens again at your next punch-in."],
    no_link:["Your login is not linked to PagarGuru","Ask Admin to link your login to PagarGuru on the Punch Login page."],
  };
  let shown=null,onOkFn=null,client=null;
  const css=`.lwbp{position:fixed;inset:0;z-index:2147483000;background:#f4f6f8;display:flex;align-items:center;justify-content:center;padding:16px;font:15px system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1d2733}
  .lwbp-c{background:#fff;border:1px solid #dfe4ea;border-radius:14px;max-width:420px;width:100%;padding:22px 18px;text-align:center;box-shadow:0 8px 28px rgba(16,41,71,.08)}
  .lwbp-i{font-size:40px;line-height:1}.lwbp h2{font-size:19px;margin:10px 0 6px;color:#102947}
  .lwbp p{margin:0 0 6px;color:#445;font-size:14px}.lwbp .en{color:#7a8592;font-size:12.5px}
  .lwbp-t{display:flex;justify-content:center;gap:8px;flex-wrap:wrap;margin:10px 0 2px;font-size:13px}
  .lwbp-t span{background:#f1f4f7;border-radius:999px;padding:4px 10px;color:#334}.lwbp-t b{color:#102947}
  .lwbp-b{display:flex;gap:8px;margin-top:14px}.lwbp-b button{flex:1;height:44px;border-radius:9px;font:inherit;font-weight:700;cursor:pointer;border:1.5px solid #102947}
  .lwbp-go{background:#102947;color:#fff}.lwbp-out{background:#fff;color:#102947}.lwbp-b button:disabled{opacity:.6}
  .lwbp-m{min-height:18px;margin-top:8px;font-size:13px;font-weight:600}.lwbp-m.bad{color:#b00020}.lwbp-m.ok{color:#0f7a3a}`;
  const tm=v=>{if(!v)return"";const d=new Date(String(v).replace(" ","T"));return isNaN(d)?"":d.toLocaleTimeString("en-IN",{hour:"numeric",minute:"2-digit"})};
  const esc=s=>String(s==null?"":s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  function show(st){
    const t=T[st&&st.why]||T.no_punch;
    if(!document.getElementById("lwbpCss")){const s=document.createElement("style");s.id="lwbpCss";s.textContent=css;document.head.appendChild(s)}
    if(!shown){shown=document.createElement("div");shown.className="lwbp";shown.setAttribute("role","dialog");shown.setAttribute("aria-modal","true");document.body.appendChild(shown)}
    shown.innerHTML='<div class="lwbp-c"><div class="lwbp-i">'+(st&&st.why==="out"?"🏁":"⏰")+'</div><h2>'+esc(t[0])+'</h2><p>'+esc(t[1])+'</p>'+
      ((st&&(st.in||st.out))?'<div class="lwbp-t">'+(st.in?'<span>Punch-in <b>'+esc(tm(st.in))+'</b></span>':'')+(st.out?'<span>Punch-out <b>'+esc(tm(st.out))+'</b></span>':'')+'</div>':'')+
      '<div class="lwbp-b">'+(st&&st.why==="no_link"?'':'<button type="button" class="lwbp-go" id="lwbpGo">🔄 Check my punch</button>')+'<button type="button" class="lwbp-out" id="lwbpOut">Log out</button></div><div class="lwbp-m" id="lwbpMsg"></div></div>';
    const go=document.getElementById("lwbpGo");if(go)go.onclick=checkNow;
    document.getElementById("lwbpOut").onclick=async()=>{try{await client.auth.signOut()}catch(e){try{await client.auth.signOut({scope:"local"})}catch(_){}}location.replace("login.html")};
  }
  function msg(t,ok){const m=document.getElementById("lwbpMsg");if(m){m.textContent=t||"";m.className="lwbp-m "+(ok?"ok":"bad")}}
  function hide(){if(shown){shown.remove();shown=null}}
  async function status(){const r=await client.rpc("lwb_punch_status");if(r.error)return null;return r.data}
  async function checkNow(){
    const go=document.getElementById("lwbpGo");if(go)go.disabled=true;msg("Checking your punch on PagarGuru...",true);
    let st=null;
    try{const {data,error}=await client.functions.invoke("lwb-pagarguru-sync",{body:{action:"me"}});if(!error&&data&&data.state)st=data.state}catch(e){}
    if(!st)st=await status();
    if(st&&st.ok){hide();if(onOkFn)onOkFn(st);else location.reload();return}
    if(st)show(st);
    msg(st&&st.why==="out"?"You have punched out.":"No punch-in yet. Try again 5–8 minutes after you punch in on PagarGuru.");
    const g=document.getElementById("lwbpGo");if(g){g.disabled=true;setTimeout(()=>{g.disabled=false},45000)}
  }
  // Check now; when not allowed show the screen. onOk runs when the person is (or becomes) allowed.
  async function guard(c,onOk){
    client=c;onOkFn=onOk||null;
    const st=await status();
    if(!st||st.ok){hide();if(onOk)onOk(st);return true}
    show(st);return false;
  }
  window.LWBPunch={guard,show:st=>show(st),hide,status:()=>status()};
})();
