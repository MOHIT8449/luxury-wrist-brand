/* LUXURY WRIST BRAND ERP — one-tap WhatsApp share (Mohit, 6 Dec 2026).
   LWBShare.url(text, mobile)   -> https://wa.me/91XXXXXXXXXX?text=...  (no mobile = WhatsApp asks whom to send)
   LWBShare.wa(text, mobile)    -> opens WhatsApp straight away with the text filled in
   LWBShare.open({to, text, title, client}) -> small popup: To (optional), message, Godown location, Office address,
                                My location, This page link, Copy, Send on WhatsApp
   Emoji outside the basic set (📍 🏢 …) are taken out of the WhatsApp text: WhatsApp on a computer shows them as "�".
   LWBShare.SITE                -> https://luxurywristbrand.com (the only domain for links)
   To: type a name (party, driver, truck, team, staff, company, service) to pick from your Dial Book (same who-sees-what);
   the full number comes from lwb_dial_call only at send time, so every send is in the Dial Book call log.
   Location is read only when the user taps "📍 My location" (one time, nothing is saved or tracked). */
(function(){
  if(window.LWBShare)return;
  const SITE="https://luxurywristbrand.com";
  const mobile10=v=>{let d=String(v||"").replace(/\D/g,"");if(d.length===12&&d.startsWith("91"))d=d.slice(2);if(d.length===11&&d.startsWith("0"))d=d.slice(1);return /^[6-9]\d{9}$/.test(d)?d:""};
  const clean=t=>String(t||"").replace(/[\u{10000}-\u{10FFFF}]\uFE0F?/gu,"").replace(/[ \t]+\n/g,"\n").replace(/^[ \t]+/gm,"");
  const url=(text,mobile)=>{const m=mobile10(mobile),t=clean(text);return "https://wa.me/"+(m?"91"+m:"")+(t?"?text="+encodeURIComponent(t):"")};
  // Places with a Google Maps PLACE link first: WhatsApp shows the photo card with name + stars (Mohit, 6 Dec 2026).
  const GODOWN={url:"https://maps.app.goo.gl/ymaoBJxw1BLY1hnu8",head:"*LUXURY WRIST BRAND - Godown (Warehouse)*",
    addr:"Shade No. 15, Dev Campus, Ram Katha Ground, Luxury Wareshouse, Simada Canal, Surat, Gujarat 395013"};
  const OFFICE={url:"https://maps.google.com/?q=Unitech+Business+Hub,+Yogi+Chowk,+Surat+395010",head:"*LUXURY WRIST BRAND - Head Office*",
    addr:"402, Unitech Business Hub, Yogi Chowk, Surat 395010"};
  let info=null,BOOK,bookAt=0;
  // Dial Book contacts (lwb_dial_book): names + half-hidden numbers only. Kept 5 minutes.
  async function book(client){
    if(BOOK!==undefined&&Date.now()-bookAt<3e5)return BOOK;
    const c=client||window.__lwbBellClient;
    try{const r=c?await c.rpc("lwb_dial_book"):null;BOOK=r&&!r.error&&r.data&&Array.isArray(r.data.contacts)?r.data.contacts:null}catch(e){BOOK=null}
    bookAt=Date.now();return BOOK;
  }
  async function me(client){
    if(info)return info;
    const c=client||window.__lwbBellClient;
    try{if(c){const r=await c.rpc("lwb_share_info");if(!r.error&&r.data)info=r.data}}catch(e){}
    return info||{};
  }
  const contact=i=>i&&i.my_name?"Contact: "+i.my_name+(i.my_mobile?" - "+i.my_mobile:""):"";
  function placeText(p,i){return [p.url,"",p.head,p.addr,contact(i)].filter((x,k)=>x||k===1).join("\n")}
  function wa(text,mobile){
    const u=url(text,mobile);
    // Open WhatsApp ONCE (Mohit, 7 Dec 2026). window.open(...,"noopener") always returns null, so the old
    // "if(!w)" fallback opened wa.me a second time and WhatsApp Desktop added the text again (godown block twice).
    let w=null;try{w=window.open(u,"_blank");if(w)w.opener=null}catch(e){}
    if(!w)location.href=u;
  }
  const say=(t,k)=>{if(window.ERPShell&&ERPShell.toast)ERPShell.toast(t,k||"success");else alert(t)};
  async function copy(text){
    try{await navigator.clipboard.writeText(text);return true}catch(e){}
    const t=document.createElement("textarea");t.value=text;t.style.position="fixed";t.style.opacity="0";document.body.appendChild(t);t.select();
    let ok=false;try{ok=document.execCommand("copy")}catch(e){}t.remove();return ok;
  }
  // This page on the real domain (never a preview address).
  const pageLink=()=>SITE+"/"+(location.pathname.split("/").pop()||"")+(location.search||"")+(location.hash||"");

  let css=false;
  function style(){
    if(css)return;css=true;
    const s=document.createElement("style");
    s.textContent=
      ".lwb-ws-back{position:fixed;inset:0;z-index:2147483000;background:rgba(15,23,42,.45);display:flex;align-items:flex-end;justify-content:center}"+
      "@media(min-width:640px){.lwb-ws-back{align-items:center}}"+
      ".lwb-ws{background:#fff;width:100%;max-width:440px;border-radius:14px 14px 0 0;padding:14px 14px 12px;box-shadow:0 -8px 30px rgba(0,0,0,.2);font:14px/1.4 'Segoe UI',Roboto,Arial,sans-serif;color:#111827;box-sizing:border-box;max-height:92vh;overflow:auto}"+
      "@media(min-width:640px){.lwb-ws{border-radius:14px}}"+
      ".lwb-ws h3{margin:0 0 10px;font-size:16px;display:flex;align-items:center;gap:8px}.lwb-ws h3 .x{margin-left:auto;border:0;background:none;font-size:22px;line-height:1;cursor:pointer;color:#6b7280}"+
      ".lwb-ws label{display:block;font-size:12px;font-weight:600;color:#4b5563;margin:6px 0 3px}"+
      ".lwb-ws input,.lwb-ws textarea{width:100%;box-sizing:border-box;border:1px solid #cfd6de;border-radius:8px;padding:8px 10px;font:inherit}"+
      ".lwb-ws textarea{min-height:150px;resize:vertical}"+
      ".lwb-ws .chips{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0 0}"+
      ".lwb-ws .chip{border:1px solid #d1d5db;background:#f9fafb;border-radius:16px;padding:5px 10px;font:600 12px inherit;cursor:pointer;color:#374151}"+
      ".lwb-ws .acts{display:flex;gap:8px;margin-top:12px}"+
      ".lwb-ws .acts button[hidden]{display:none}.lwb-ws .acts .ns{background:#ecfdf5;border-color:#16a34a;color:#166534}.lwb-ws .acts button{flex:1;border-radius:8px;padding:10px;font:700 14px inherit;cursor:pointer;border:1px solid #d1d5db;background:#fff;color:#111827}"+
      ".lwb-ws .acts .go{background:#16a34a;border-color:#16a34a;color:#fff;flex:2}"+
      ".lwb-ws .hint{font-size:11.5px;color:#6b7280;margin-top:4px}"+
      ".lwb-ws .tobox{position:relative}.lwb-ws .sug{position:absolute;left:0;right:0;top:100%;z-index:2;background:#fff;border:1px solid #cfd6de;border-radius:8px;box-shadow:0 8px 20px rgba(0,0,0,.15);max-height:240px;overflow:auto;margin-top:2px}"+
      ".lwb-ws .sug button{display:flex;width:100%;gap:8px;align-items:center;text-align:left;border:0;border-bottom:1px solid #f1f5f9;background:#fff;padding:7px 10px;font:inherit;cursor:pointer}"+
      ".lwb-ws .sug button:hover,.lwb-ws .sug button.on{background:#f0fdf4}.lwb-ws .sug b{flex:1;font-size:13px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}"+
      ".lwb-ws .sug small{color:#6b7280;font-size:11.5px;white-space:nowrap}.lwb-ws .kd{font:700 10.5px inherit;padding:1px 6px;border-radius:8px;background:#e0f2fe;color:#075985;white-space:nowrap}"+
      ".lwb-ws .kd.PARTY{background:#fef3c7;color:#92400e}.lwb-ws .kd.DRIVER,.lwb-ws .kd.VEHICLE{background:#dcfce7;color:#166534}"+
      ".lwb-ws .picked{display:flex;align-items:center;gap:6px;margin-top:4px;font-size:12.5px}.lwb-ws .picked b{color:#166534}.lwb-ws .picked button{border:0;background:none;color:#b91c1c;cursor:pointer;font:600 12px inherit}";
    document.head.appendChild(s);
  }
  const ICON='<svg viewBox="0 0 24 24" width="18" height="18" fill="#16a34a" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.8-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z"/></svg>';

  function open(o){
    o=o||{};style();
    const back=document.createElement("div");back.className="lwb-ws-back";
    back.innerHTML='<div class="lwb-ws" role="dialog" aria-modal="true" data-nocaps><h3>'+ICON+'<span></span><button type="button" class="x" aria-label="Close">×</button></h3>'+
      '<label>To (name or number, optional)</label><div class="tobox"><input type="search" autocomplete="off" maxlength="60" placeholder="Search party / driver / staff, or type 10 digits" class="to"><div class="sug" hidden></div></div><div class="picked" hidden></div>'+
      '<label>Message</label><textarea class="msg" placeholder="Type anything to send"></textarea>'+
      '<div class="chips"><button type="button" class="chip gd">🏭 Godown location</button><button type="button" class="chip of">🏢 Office address</button><button type="button" class="chip loc">📍 My location now</button><button type="button" class="chip pg">🔗 This page link</button></div>'+
      '<div class="acts"><button type="button" class="cp">Copy</button><button type="button" class="ns" hidden>Photo card</button><button type="button" class="go">Send on WhatsApp</button></div>'+
      '<div class="hint">WhatsApp opens with this message ready. Tap Send there.</div></div>';
    const q=s=>back.querySelector(s),msg=q(".msg"),to=q(".to");
    q("h3 span").textContent=o.title||"Share on WhatsApp";
    msg.value=o.text||"";to.value=o.to||"";
    // ---- To: search the Dial Book ----
    const KL={PARTY:"Party",TEAM:"Team",STAFF:"Staff",DRIVER:"Driver",VEHICLE:"Truck",SERVICE:"Service",COMPANY:"Company"};
    const sug=q(".sug"),pk=q(".picked");let pick=null,hits=[],act=-1;
    const e=x=>String(x==null?"":x).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
    const norm=x=>String(x||"").toUpperCase().replace(/[^A-Z0-9]/g,"");
    function showPick(){pk.hidden=!pick;if(pick)pk.innerHTML='To: <b>'+e(pick.name)+'</b> <span class="kd '+e(pick.kind)+'">'+e(KL[pick.kind]||pick.kind)+'</span> <small>'+e(pick.masked||"")+'</small><button type="button">✕ Remove</button>'}
    pk.addEventListener("click",ev=>{if(ev.target.closest("button")){pick=null;showPick();to.value="";to.focus()}});
    function drawSug(){
      const t=to.value.trim(),n=norm(t),d=t.replace(/\D/g,"");
      if(pick||t.length<2||/^[\d\s+-]+$/.test(t)&&d.length>=10){sug.hidden=true;return}
      sug.hidden=false;sug.innerHTML='<button type="button" disabled><small>Searching…</small></button>';
      book(o.client).then(L=>{
        if(to.value.trim()!==t)return;
        if(!L){sug.innerHTML='<button type="button" disabled><small>Dial Book not available for this login. Type the 10-digit number.</small></button>';return}
        hits=L.filter(x=>norm(x.name).includes(n)||norm(x.sub).includes(n)||norm(x.vehicle_no).includes(n)||d.length>=4&&String(x.last4||"")===d.slice(-4)).slice(0,30);act=-1;
        sug.innerHTML=hits.length?hits.map((x,i)=>'<button type="button" data-i="'+i+'"><span class="kd '+e(x.kind)+'">'+e(KL[x.kind]||x.kind)+'</span><b>'+e(x.name)+'</b><small>'+e(x.masked||"")+'</small></button>').join(""):
          '<button type="button" disabled><small>No contact found. Type the 10-digit number.</small></button>';
      });
    }
    to.addEventListener("input",()=>{if(pick){pick=null;showPick()}drawSug()});
    to.addEventListener("keydown",ev=>{
      if(sug.hidden||!hits.length)return;
      if(ev.key==="ArrowDown"||ev.key==="ArrowUp"){ev.preventDefault();act=(act+(ev.key==="ArrowDown"?1:-1)+hits.length)%hits.length;sug.querySelectorAll("[data-i]").forEach((b,i)=>b.classList.toggle("on",i===act))}
      if(ev.key==="Enter"&&act>=0){ev.preventDefault();choose(hits[act])}
    });
    function choose(x){pick=x;to.value=x.name;sug.hidden=true;showPick();msg.focus()}
    sug.addEventListener("mousedown",ev=>{const b=ev.target.closest("[data-i]");if(b){ev.preventDefault();choose(hits[+b.dataset.i])}});
    const add=t=>{msg.value=(msg.value.trim()?msg.value.replace(/\s+$/,"")+"\n":"")+t;msg.focus()};
    const close=()=>{back.remove();document.removeEventListener("keydown",esc)};
    const esc=e=>{if(e.key==="Escape")close()};
    document.addEventListener("keydown",esc);
    back.addEventListener("click",e=>{if(e.target===back)close()});
    q(".x").onclick=close;
    q(".pg").onclick=()=>{const l=pageLink();if(!msg.value.includes(l))add(l)};
    // Godown / office: the place card message. Replaces an earlier place / location block, keeps typed words.
    const strip=()=>{msg.value=msg.value.split("\n").filter(l=>!/^(https:\/\/(maps\.app\.goo\.gl|maps\.google\.com)\S*|\*LUXURY WRIST BRAND - .*\*|Shade No\. 15.*|402, Unitech.*|Contact: .*|.*Location( now)?:.*|\(approx.*\))$/.test(l.replace(/^[^\w(*h]+/,""))).join("\n").replace(/\n{3,}/g,"\n\n").trim()};
    const place=async(p,b)=>{b.disabled=true;const i=await me(o.client);b.disabled=false;
      const pl=p===GODOWN?{...GODOWN,url:i.godown_map_url||GODOWN.url}:p;
      strip();msg.value=placeText(pl,i)+(msg.value?"\n\n"+msg.value:"");msg.focus()};
    q(".gd").onclick=e=>place(GODOWN,e.currentTarget);
    q(".of").onclick=e=>place(OFFICE,e.currentTarget);
    q(".loc").onclick=()=>{
      const b=q(".loc");
      if(!navigator.geolocation){say("This phone / browser cannot give the location.","error");return}
      b.disabled=true;b.textContent="📍 Finding…";
      navigator.geolocation.getCurrentPosition(p=>{
        const la=p.coords.latitude.toFixed(6),lo=p.coords.longitude.toFixed(6),acc=Math.round(p.coords.accuracy||0);
        b.disabled=false;b.textContent="📍 My location now";
        me(o.client).then(i=>{
          strip();
          add((i.my_name?i.my_name+" - ":"")+"Location now: https://maps.google.com/?q="+la+","+lo+(acc>50?"\n(approx. "+(acc>=1000?(acc/1000).toFixed(1)+" km":acc+" m")+")":""));
          if(acc>300)say("This device gives only an approximate location ("+(acc>=1000?(acc/1000).toFixed(1)+" km":acc+" m")+"). For the godown use Godown location; for your own spot use the phone with GPS on.","error");
        });
      },e=>{b.disabled=false;b.textContent="📍 My location now";say(e&&e.code===1?"Location permission is off. Allow location for this site and try again.":"Location not found. Turn on GPS and try again.","error")},
      {enableHighAccuracy:true,timeout:15000,maximumAge:30000});
    };
    q(".cp").onclick=async()=>{if(!msg.value.trim()){say("Type a message first.","error");return}say(await copy(msg.value)?"Copied.":"Could not copy.",undefined)};
    // Phone (iPhone): WhatsApp does not make the photo card for text that comes through a wa.me link.
    // "Photo card" uses the phone's own share menu with the link as a link, then the user picks WhatsApp + the chat.
    const ns=q(".ns");
    if(navigator.share&&matchMedia("(pointer:coarse)").matches){
      ns.hidden=false;q(".hint").textContent="Photo card: phone share menu > WhatsApp > pick the chat (shows the godown photo). Send on WhatsApp: opens the chat picked in To.";
    }
    ns.onclick=async()=>{
      const t=clean(msg.value).trim();if(!t){say("Type a message first.","error");msg.focus();return}
      const m=t.match(/https:\/\/\S+/),link=m?m[0]:"";
      const rest=link?t.replace(link,"").replace(/^\s+/,""):t;
      try{await navigator.share(link?{text:rest,url:link}:{text:t});close()}
      catch(e){if(e&&e.name!=="AbortError")say("Share menu did not open: "+(e.message||e),"error")}
    };
    q(".go").onclick=async()=>{
      const raw=to.value.trim();
      if(!pick&&raw&&!mobile10(raw)){say("Pick a name from the list, type a 10-digit mobile, or leave To empty.","error");to.focus();return}
      if(!msg.value.trim()){say("Type a message first.","error");msg.focus();return}
      if(!pick){wa(msg.value,raw);close();return}
      // Dial Book contact: full number only now, logged as "WhatsApp Share" in the call log.
      const w=window.open("","_blank");
      const c=o.client||window.__lwbBellClient;
      const r=c?await c.rpc("lwb_dial_call",{p_kind:pick.kind,p_ref:String(pick.ref),p_source:"WhatsApp Share"}):{error:{message:"Not logged in"}};
      if(r.error||!r.data||!mobile10(r.data.mobile)){if(w)w.close();say((r.error&&r.error.message)||"Number not found for this contact.","error");return}
      const u=url(msg.value,r.data.mobile);if(w)w.location.href=u;else location.href=u;close();
    };
    document.body.appendChild(back);
    if(o.to&&!mobile10(o.to))drawSug();
    (o.text?to:msg).focus();
    return {close};
  }

  window.LWBShare={SITE,url,wa,open,copy,mobile10,ICON,clean,GODOWN,OFFICE,placeText};
})();
