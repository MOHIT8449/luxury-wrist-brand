/* LUXURY WRIST BRAND ERP — "What's new" popup (Mohit, 2 Dec 2026).
   After every system update a side panel opens with the numbered list of changes for this
   login's role, in English or Hindi (toggle). "OK, seen" saves the newest number seen
   (lwb_whats_new_mark + this phone), so it does not open again until the next update.
   The ✨ button in the top bar opens it any time (older updates too).
   The list itself is whats-new.json: EVERY PR adds its own entry there (see CLAUDE.md).
   ADMIN ONLY (Mohit, 16 Dec 2026): no other role gets the panel, the ✨ button, the red count
   or the popup, and the server (functions/_middleware.js) gives whats-new.json only to an Admin login.
   Loaded by erp-shell.js (bell), init({db,user,role,mount}). */
(function(){
  if(window.LWBWhatsNew)return;
  const LANG_KEY="lwbWnLang",SEEN_KEY="lwbWnSeen:",NEW_DAYS=14,MAX_ROWS=40,CHECK_MS=10*60*1000;
  const ROLE={admin:["Admin","एडमिन"],manager:["Sales Head","सेल्स हेड"],accounts:["Accounts","अकाउंट्स"],cashier:["Cashier","कैशियर"],
    sales:["Salesman","सेल्समैन"],warehouse:["Godown","गोडाउन"],transport:["Transport","ट्रांसपोर्ट"],driver:["Driver","ड्राइवर"],"*":["Everyone","सभी"]};
  const TXT={
    en:{h:"What's new",sub:"System updates for you",nw:n=>n+" new",ok:"OK, seen",close:"Close",open:"Open page",earlier:"Earlier updates",none:"No updates yet.",all:"All roles (Admin view)"},
    hi:{h:"क्या नया है",sub:"आपके लिए सिस्टम अपडेट",nw:n=>n+" नए",ok:"OK, देख लिया",close:"बंद करें",open:"पेज खोलें",earlier:"पहले के अपडेट",none:"अभी कोई अपडेट नहीं।",all:"सभी रोल (एडमिन व्यू)"}
  };
  const esc=v=>String(v==null?"":v).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  let S={db:null,user:null,role:"",items:[],seen:0,btn:null,panel:null,lang:"en"};
  try{S.lang=localStorage.getItem(LANG_KEY)==="hi"?"hi":"en"}catch(e){}

  function css(){
    if(document.getElementById("lwbWnCss"))return;
    const st=document.createElement("style");st.id="lwbWnCss";
    st.textContent=[
      ".lwb-wn-btn{position:relative;cursor:pointer;padding:0;font:inherit}",
      ".lwb-wn-btn .lwb-wn-dot{position:absolute;top:-6px;right:-6px;min-width:17px;height:17px;padding:0 4px;border-radius:9px;background:#d92d20;color:#fff;font:700 10.5px/17px system-ui,sans-serif;text-align:center;box-shadow:0 0 0 2px #fff}",
      ".lwb-wn-back{position:fixed;inset:0;background:rgba(10,25,30,.38);z-index:2147482990}",
      ".lwb-wn{position:fixed;top:0;right:0;bottom:0;width:min(420px,100vw);background:#fff;z-index:2147482991;display:flex;flex-direction:column;box-shadow:-10px 0 30px rgba(0,0,0,.18);font-family:inherit;color:#10262b;animation:lwbWnIn .22s ease-out}",
      "@keyframes lwbWnIn{from{transform:translateX(30px);opacity:.3}to{transform:none;opacity:1}}",
      ".lwb-wn-hd{display:flex;align-items:center;gap:8px;padding:10px 12px;background:var(--lwb-teal,#002f37);color:#fff}",
      ".lwb-wn-hd .tt{flex:1;min-width:0}.lwb-wn-hd b{display:block;font-size:16px;line-height:1.2}.lwb-wn-hd small{display:block;font-size:11.5px;color:#c9d6d6}",
      ".lwb-wn-new{background:var(--lwb-gold,#c9b26a);color:var(--lwb-teal,#002f37);font-weight:800;font-size:11.5px;border-radius:10px;padding:2px 8px;white-space:nowrap}",
      ".lwb-wn-lang{display:flex;border:1px solid rgba(255,255,255,.35);border-radius:8px;overflow:hidden;flex:none}",
      ".lwb-wn-lang button{border:0;background:transparent;color:#fff;font:600 12px system-ui,sans-serif;padding:5px 8px;cursor:pointer}",
      ".lwb-wn-lang button.on{background:#fff;color:var(--lwb-teal,#002f37)}",
      ".lwb-wn-x{border:0;background:transparent;color:#fff;font-size:22px;line-height:1;cursor:pointer;padding:0 2px;flex:none}",
      ".lwb-wn-list{flex:1;overflow-y:auto;overflow-x:hidden;padding:8px 10px;margin:0;list-style:none}",
      ".lwb-wn-it{display:flex;gap:9px;padding:8px 9px;border:1px solid var(--erp-line,#e3e6e2);border-radius:8px;margin-bottom:6px;background:#fff}",
      ".lwb-wn-it.nw{border-color:#e4d6ad;background:#fffcf3;box-shadow:inset 3px 0 0 var(--lwb-gold,#c9b26a)}",
      ".lwb-wn-no{flex:none;width:22px;height:22px;border-radius:50%;background:var(--lwb-teal,#002f37);color:#fff;font:700 12px/22px system-ui,sans-serif;text-align:center}",
      ".lwb-wn-it:not(.nw) .lwb-wn-no{background:#c5cdcd}",
      ".lwb-wn-bd{flex:1;min-width:0}.lwb-wn-bd b{display:block;font-size:13.5px;line-height:1.3}",
      ".lwb-wn-bd p{margin:2px 0 4px;font-size:12.5px;line-height:1.4;color:#33464a;overflow-wrap:anywhere}",
      ".lwb-wn-meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px;font-size:11px;color:var(--erp-muted,#6b7785)}",
      ".lwb-wn-tag{background:#eef2f2;border-radius:6px;padding:1px 6px}.lwb-wn-tag.nwb{background:#d92d20;color:#fff;font-weight:700}",
      ".lwb-wn-meta a{margin-left:auto;color:var(--lwb-teal,#002f37);font-weight:700;text-decoration:none;white-space:nowrap}",
      ".lwb-wn-sep{font-size:11.5px;font-weight:700;color:var(--erp-muted,#6b7785);margin:10px 2px 6px;text-transform:uppercase;letter-spacing:.03em}",
      ".lwb-wn-empty{color:var(--erp-muted,#6b7785);font-size:13px;padding:20px 6px;text-align:center}",
      ".lwb-wn-ft{display:flex;gap:8px;padding:9px 10px;border-top:1px solid var(--erp-line,#e3e6e2);background:#faf9f5}",
      ".lwb-wn-ft button{flex:1;min-height:38px;border-radius:8px;font:700 13.5px system-ui,sans-serif;cursor:pointer}",
      ".lwb-wn-ok{background:var(--lwb-teal,#002f37);color:#fff;border:1px solid var(--lwb-teal,#002f37)}",
      ".lwb-wn-cl{background:#fff;color:#33464a;border:1px solid var(--erp-line,#e3e6e2);flex:0 0 auto!important;padding:0 14px}",
      "@media (max-width:700px){.lwb-wn{top:auto;width:100vw;max-height:88vh;border-radius:14px 14px 0 0;box-shadow:0 -10px 30px rgba(0,0,0,.2);animation-name:lwbWnUp}.lwb-wn-hd{border-radius:14px 14px 0 0}",
      "@keyframes lwbWnUp{from{transform:translateY(40px);opacity:.3}to{transform:none;opacity:1}}",
      "body.erp.erp-compact .erp-top .lwb-wn-btn{width:32px;height:32px}}"
    ].join("\n");
    document.head.appendChild(st);
  }

  const today=()=>{const d=new Date(Date.now()+330*60000);return d.toISOString().slice(0,10)};
  const daysAgo=n=>{const d=new Date(Date.now()+330*60000-n*86400000);return d.toISOString().slice(0,10)};
  function fmtDate(s){const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s||"");return m?m[3]+"/"+m[2]+"/"+m[1]:""}
  function mine(items){
    const r=S.role;
    if(r!=="admin")return [];
    return items.filter(i=>i&&Number.isInteger(i.id)&&i.en&&i.hi)
      .sort((a,b)=>b.id-a.id).slice(0,MAX_ROWS);
  }
  // New = above the last number this login pressed OK on, and not older than 14 days
  // (a new employee does not get months of old updates).
  const isNew=i=>i.id>S.seen&&String(i.date||"")>=daysAgo(NEW_DAYS);
  const newOnes=()=>S.items.filter(isNew);

  async function load(){
    try{
      if(S.role!=="admin")return false;
      let tok="";try{const {data}=await S.db.auth.getSession();tok=(data&&data.session&&data.session.access_token)||""}catch(e){}
      const r=await fetch("whats-new.json?t="+Date.now(),{cache:"no-store",headers:tok?{authorization:"Bearer "+tok}:{}});if(!r.ok)return false;
      const j=await r.json();S.items=mine(Array.isArray(j.items)?j.items:[]);return true;
    }catch(e){return false}
  }
  function localSeen(){try{return parseInt(localStorage.getItem(SEEN_KEY+S.user.id)||"0",10)||0}catch(e){return 0}}
  async function loadSeen(){
    let v=localSeen();
    try{const {data,error}=await S.db.rpc("lwb_whats_new_last");if(!error&&Number.isInteger(data))v=Math.max(v,data)}catch(e){}
    S.seen=v;
  }
  async function markSeen(){
    const top=S.items.reduce((m,i)=>Math.max(m,i.id),0);if(top<=S.seen)return;
    S.seen=top;try{localStorage.setItem(SEEN_KEY+S.user.id,String(top))}catch(e){}
    try{await S.db.rpc("lwb_whats_new_mark",{p_id:top})}catch(e){}
  }

  function dot(){
    if(!S.btn)return;const n=newOnes().length;let d=S.btn.querySelector(".lwb-wn-dot");
    if(!n){d&&d.remove();return}
    if(!d){d=document.createElement("span");d.className="lwb-wn-dot";S.btn.appendChild(d)}d.textContent=n>9?"9+":String(n);
  }
  function row(i,n){
    const L=S.lang,t=TXT[L],x=i[L]||i.en,nw=isNew(i);
    const roles=(S.role==="admin"&&Array.isArray(i.roles))?i.roles.map(r=>'<span class="lwb-wn-tag">'+esc((ROLE[r]||[r,r])[L==="en"?0:1])+'</span>').join(""):"";
    const page=/^[a-z0-9-]+\.html(#[\w-]*)?$/.test(i.page||"")?'<a href="'+esc(i.page)+'">'+esc(t.open)+' →</a>':"";
    return '<li class="lwb-wn-it'+(nw?' nw':'')+'"><span class="lwb-wn-no">'+n+'</span><div class="lwb-wn-bd"><b>'+esc(x.t)+'</b><p>'+esc(x.d)+'</p>'+
      '<div class="lwb-wn-meta">'+(nw?'<span class="lwb-wn-tag nwb">NEW</span>':'')+'<span>'+esc(fmtDate(i.date))+'</span>'+roles+page+'</div></div></li>';
  }
  function draw(){
    const p=S.panel;if(!p)return;const L=S.lang,t=TXT[L];
    const nw=S.items.filter(isNew),old=S.items.filter(i=>!isNew(i));let n=0;
    p.querySelector(".tt").innerHTML='<b>✨ '+esc(t.h)+'</b><small>'+esc(S.role==="admin"?t.all:t.sub)+'</small>';
    const badge=p.querySelector(".lwb-wn-new");badge.textContent=t.nw(nw.length);badge.hidden=!nw.length;
    p.querySelectorAll(".lwb-wn-lang button").forEach(b=>b.classList.toggle("on",b.dataset.l===L));
    p.querySelector(".lwb-wn-list").innerHTML=!S.items.length?'<li class="lwb-wn-empty">'+esc(t.none)+'</li>':
      nw.map(i=>row(i,++n)).join("")+(old.length?'<li class="lwb-wn-sep">'+esc(t.earlier)+'</li>'+old.map(i=>row(i,++n)).join(""):"");
    p.querySelector(".lwb-wn-ok").textContent="✓ "+t.ok;p.querySelector(".lwb-wn-cl").textContent=t.close;
  }
  function close(){S.panel&&S.panel.remove();S.back&&S.back.remove();S.panel=S.back=null;document.removeEventListener("keydown",key,true)}
  function key(e){if(e.key==="Escape"&&S.panel){e.stopPropagation();close()}}
  function open(){
    if(S.panel){draw();return}
    css();
    const back=document.createElement("div");back.className="lwb-wn-back";back.onclick=close;
    const p=document.createElement("aside");p.className="lwb-wn";p.setAttribute("role","dialog");p.setAttribute("aria-modal","true");p.setAttribute("aria-label","What's new");
    p.innerHTML='<div class="lwb-wn-hd"><div class="tt"></div><span class="lwb-wn-new"></span>'+
      '<div class="lwb-wn-lang" role="group" aria-label="Language"><button type="button" data-l="en">EN</button><button type="button" data-l="hi">हिंदी</button></div>'+
      '<button class="lwb-wn-x" type="button" aria-label="Close">×</button></div><ol class="lwb-wn-list"></ol>'+
      '<div class="lwb-wn-ft"><button class="lwb-wn-ok" type="button"></button><button class="lwb-wn-cl" type="button"></button></div>';
    p.querySelectorAll(".lwb-wn-lang button").forEach(b=>b.onclick=()=>{S.lang=b.dataset.l;try{localStorage.setItem(LANG_KEY,S.lang)}catch(e){}draw()});
    p.querySelector(".lwb-wn-x").onclick=close;p.querySelector(".lwb-wn-cl").onclick=close;
    p.querySelector(".lwb-wn-ok").onclick=async()=>{await markSeen();dot();close()};
    document.body.append(back,p);S.panel=p;S.back=back;draw();
    document.addEventListener("keydown",key,true);
    setTimeout(()=>{try{p.querySelector(".lwb-wn-ok").focus()}catch(e){}},50);
  }
  function button(mount){
    if(!mount||document.querySelector(".lwb-wn-btn"))return;
    const b=document.createElement("button");b.type="button";b.className="erp-quick-btn lwb-wn-btn";
    b.title="What's new / क्या नया है";b.setAttribute("aria-label","What's new");
    b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 4.6L18.5 9l-4.7 1.6L12 15l-1.8-4.4L5.5 9l4.7-1.4z"/><path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/></svg>';
    b.onclick=open;mount.prepend(b);S.btn=b;
  }
  async function check(auto){
    if(!(await load()))return;
    dot();
    if(auto&&newOnes().length&&!S.panel&&!document.querySelector(".erp-dlg,.lwb-wn"))open();
  }
  async function init(o){
    if(!o||!o.db||!o.user)return;
    S.db=o.db;S.user=o.user;S.role=String(o.role||"").toLowerCase();
    if(S.role!=="admin")return;   // only Admin ever sees system updates
    css();button(o.mount);
    await loadSeen();
    // Open by itself shortly after the page opens, when an update this login has not seen is live.
    setTimeout(()=>check(true),1200);
    // A tab left open: look again every 10 minutes (and when it comes back to screen), so a new update shows at once.
    let last=Date.now();
    setInterval(()=>{if(document.visibilityState==="visible"){last=Date.now();check(true)}},CHECK_MS);
    document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&Date.now()-last>CHECK_MS){last=Date.now();check(true)}});
  }
  window.LWBWhatsNew={init,open,close,_state:S,_mine:mine,_today:today};
})();
