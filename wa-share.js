/* LUXURY WRIST BRAND ERP — one-tap WhatsApp share (Mohit, 6 Dec 2026).
   LWBShare.url(text, mobile)   -> https://wa.me/91XXXXXXXXXX?text=...  (no mobile = WhatsApp asks whom to send)
   LWBShare.wa(text, mobile)    -> opens WhatsApp straight away with the text filled in
   LWBShare.open({to, text, title, client}) -> small popup: To (optional), message, Godown location, Office address,
                                My location, This page link, Copy, Send on WhatsApp
   Emoji outside the basic set (📍 🏢 …) are taken out of the WhatsApp text: WhatsApp on a computer shows them as "�".
   LWBShare.SITE                -> https://luxurywristbrand.com (the only domain for links)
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
  let info=null;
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
    let w=null;try{w=window.open(u,"_blank","noopener")}catch(e){}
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
      ".lwb-ws .acts button{flex:1;border-radius:8px;padding:10px;font:700 14px inherit;cursor:pointer;border:1px solid #d1d5db;background:#fff;color:#111827}"+
      ".lwb-ws .acts .go{background:#16a34a;border-color:#16a34a;color:#fff;flex:2}"+
      ".lwb-ws .hint{font-size:11.5px;color:#6b7280;margin-top:4px}";
    document.head.appendChild(s);
  }
  const ICON='<svg viewBox="0 0 24 24" width="18" height="18" fill="#16a34a" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.8-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z"/></svg>';

  function open(o){
    o=o||{};style();
    const back=document.createElement("div");back.className="lwb-ws-back";
    back.innerHTML='<div class="lwb-ws" role="dialog" aria-modal="true" data-nocaps><h3>'+ICON+'<span></span><button type="button" class="x" aria-label="Close">×</button></h3>'+
      '<label>To (WhatsApp number, optional)</label><input type="tel" inputmode="numeric" maxlength="14" placeholder="10 digits · empty = choose in WhatsApp" class="to">'+
      '<label>Message</label><textarea class="msg" placeholder="Type anything to send"></textarea>'+
      '<div class="chips"><button type="button" class="chip gd">🏭 Godown location</button><button type="button" class="chip of">🏢 Office address</button><button type="button" class="chip loc">📍 My location now</button><button type="button" class="chip pg">🔗 This page link</button></div>'+
      '<div class="acts"><button type="button" class="cp">Copy</button><button type="button" class="go">Send on WhatsApp</button></div>'+
      '<div class="hint">WhatsApp opens with this message ready. Tap Send there.</div></div>';
    const q=s=>back.querySelector(s),msg=q(".msg"),to=q(".to");
    q("h3 span").textContent=o.title||"Share on WhatsApp";
    msg.value=o.text||"";to.value=o.to||"";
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
    q(".go").onclick=()=>{
      const raw=to.value.trim();
      if(raw&&!mobile10(raw)){say("Enter a valid 10-digit mobile, or leave To empty.","error");to.focus();return}
      if(!msg.value.trim()){say("Type a message first.","error");msg.focus();return}
      wa(msg.value,raw);close();
    };
    document.body.appendChild(back);
    (o.text?to:msg).focus();
    return {close};
  }

  window.LWBShare={SITE,url,wa,open,copy,mobile10,ICON,clean,GODOWN,OFFICE,placeText};
})();
