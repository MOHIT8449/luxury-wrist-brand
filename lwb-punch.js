// Punch login (Mohit, 18 Dec 2026, lwb_punch_login_setup.sql): Sales Head, Accounts, Driver and Godown Manager
// use the ERP only while punched in on PagarGuru. The database refuses their calls (hint lwb_punch) when not;
// this script shows the full-screen "Punch in first" screen with "Check my punch" and "Log out".
// Used by login.html (after the password / OTP) and erp-shell.js (every page).
(function(){
  if(window.LWBPunch)return;
  const T={
    no_punch:["आज आपका PagarGuru पंच-इन नहीं मिला","PagarGuru में पंच-इन करें, फिर “पंच चेक करें” दबाएँ। पंच आने में 5–8 मिनट लग सकते हैं।","No punch-in found on PagarGuru today. Punch in, then tap Check my punch."],
    out:["आप पंच-आउट हो चुके हैं","ERP सिर्फ पंच-इन से पंच-आउट तक खुलता है। कल पंच-इन के बाद फिर खुलेगा।","You have punched out. The ERP opens again at your next punch-in."],
    no_link:["आपका लॉगिन PagarGuru से जुड़ा नहीं है","Admin से कहें कि “Punch Login” पेज पर आपका नाम PagarGuru से जोड़ दें।","Your login is not linked to PagarGuru. Ask Admin to link it."],
  };
  let shown=null,onOkFn=null,client=null;
  const css=`.lwbp{position:fixed;inset:0;z-index:2147483000;background:#f4f6f8;display:flex;align-items:center;justify-content:center;padding:16px;font:15px system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1d2733}
  .lwbp-c{background:#fff;border:1px solid #dfe4ea;border-radius:14px;max-width:420px;width:100%;padding:22px 18px;text-align:center;box-shadow:0 8px 28px rgba(0,47,55,.08)}
  .lwbp-i{font-size:40px;line-height:1}.lwbp h2{font-size:19px;margin:10px 0 6px;color:#002f37}
  .lwbp p{margin:0 0 6px;color:#445;font-size:14px}.lwbp .en{color:#7a8592;font-size:12.5px}
  .lwbp-t{display:flex;justify-content:center;gap:8px;flex-wrap:wrap;margin:10px 0 2px;font-size:13px}
  .lwbp-t span{background:#f1f4f7;border-radius:999px;padding:4px 10px;color:#334}.lwbp-t b{color:#002f37}
  .lwbp-b{display:flex;gap:8px;margin-top:14px}.lwbp-b button{flex:1;height:44px;border-radius:9px;font:inherit;font-weight:700;cursor:pointer;border:1.5px solid #002f37}
  .lwbp-go{background:#002f37;color:#fff}.lwbp-out{background:#fff;color:#002f37}.lwbp-b button:disabled{opacity:.6}
  .lwbp-m{min-height:18px;margin-top:8px;font-size:13px;font-weight:600}.lwbp-m.bad{color:#b00020}.lwbp-m.ok{color:#0f7a3a}`;
  const tm=v=>{if(!v)return"";const d=new Date(String(v).replace(" ","T"));return isNaN(d)?"":d.toLocaleTimeString("en-IN",{hour:"numeric",minute:"2-digit"})};
  const esc=s=>String(s==null?"":s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  function show(st){
    const t=T[st&&st.why]||T.no_punch;
    if(!document.getElementById("lwbpCss")){const s=document.createElement("style");s.id="lwbpCss";s.textContent=css;document.head.appendChild(s)}
    if(!shown){shown=document.createElement("div");shown.className="lwbp";shown.setAttribute("role","dialog");shown.setAttribute("aria-modal","true");document.body.appendChild(shown)}
    shown.innerHTML='<div class="lwbp-c"><div class="lwbp-i">'+(st&&st.why==="out"?"🏁":"⏰")+'</div><h2>'+esc(t[0])+'</h2><p>'+esc(t[1])+'</p><p class="en">'+esc(t[2])+'</p>'+
      ((st&&(st.in||st.out))?'<div class="lwbp-t">'+(st.in?'<span>पंच-इन <b>'+esc(tm(st.in))+'</b></span>':'')+(st.out?'<span>पंच-आउट <b>'+esc(tm(st.out))+'</b></span>':'')+'</div>':'')+
      '<div class="lwbp-b">'+(st&&st.why==="no_link"?'':'<button type="button" class="lwbp-go" id="lwbpGo">🔄 पंच चेक करें</button>')+'<button type="button" class="lwbp-out" id="lwbpOut">लॉग आउट</button></div><div class="lwbp-m" id="lwbpMsg"></div></div>';
    const go=document.getElementById("lwbpGo");if(go)go.onclick=checkNow;
    document.getElementById("lwbpOut").onclick=async()=>{try{await client.auth.signOut()}catch(e){try{await client.auth.signOut({scope:"local"})}catch(_){}}location.replace("login.html")};
  }
  function msg(t,ok){const m=document.getElementById("lwbpMsg");if(m){m.textContent=t||"";m.className="lwbp-m "+(ok?"ok":"bad")}}
  function hide(){if(shown){shown.remove();shown=null}}
  async function status(){const r=await client.rpc("lwb_punch_status");if(r.error)return null;return r.data}
  async function checkNow(){
    const go=document.getElementById("lwbpGo");if(go)go.disabled=true;msg("PagarGuru से पंच देख रहे हैं...",true);
    let st=null;
    try{const {data,error}=await client.functions.invoke("lwb-pagarguru-sync",{body:{action:"me"}});if(!error&&data&&data.state)st=data.state}catch(e){}
    if(!st)st=await status();
    if(st&&st.ok){hide();if(onOkFn)onOkFn(st);else location.reload();return}
    if(st)show(st);
    msg(st&&st.why==="out"?"आप पंच-आउट हैं।":"अभी पंच-इन नहीं मिला। PagarGuru में पंच के 5–8 मिनट बाद फिर दबाएँ।");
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
