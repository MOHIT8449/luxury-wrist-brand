/* Driver app screens of driver-trip.html (Mohit, 23 Dec 2026; preview approved the same day).
   Today (deliver now / next orders / delivered today) -> full-screen map -> "You have reached" + slide to confirm delivery ->
   Delivered (next order, or Return to godown) and "Go to another place" (lwb_driver_side_stop_setup.sql).
   Loaded before the page script and uses its state and functions when called (data, pos, goods, today, nav, deliver, reached...).
   The gate steps (load check, OTP) and the office view stay in driver-trip.html. */
(function(){
  if(window.LWBDriverApp)return;
  let sides=[],sideOn=false;          // places of this trip; sideOn = the database part is there
  let atKey="",notKey="",sliding=false,sheetSig="",doneInfo=null,page=null,findT=null;
  const svg=(d,s,w)=>'<svg width="'+(s||24)+'" height="'+(s||24)+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(w||2.4)+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+d+'"/></svg>';
  const I={call:"M5 3h4l2 5-2.5 1.5a12 12 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z",x:"M6 6l12 12M18 6L6 18",ok:"M5 12.5l5 5L20 7",go:"M6 6l6 6-6 6M13 6l6 6-6 6",
    up:"M12 21V4M6 10l6-6 6 6",right:"M6 21v-8a4 4 0 0 1 4-4h9M14 4l5 5-5 5",left:"M18 21v-8a4 4 0 0 0-4-4H5M10 4L5 9l5 5",u:"M7 21V9a5 5 0 0 1 10 0v7M13 12l4 4 4-4",wait:"M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",end:"M6 21V4h12l-3 4 3 4H6"};
  const trip=()=>data&&data.trip;
  const side=()=>sides.find(s=>s.status==="GOING")||null;
  const sent=()=>sides.filter(s=>s.status==="SENT");
  const cur=()=>{const t=trip();return t&&t.status==="STARTED"?t.stops[nextIx(t)]||null:null};
  const cs=n=>num(n)+(Number(n)===1?" case":" cases");
  const rpcFail=e=>toast(setupMsg(e.message||String(e)),"error");

  // ---------- where the driver is going now (used by the page's route + voice code) ----------
  function dest(){
    const s=side();if(!s)return null;
    return {key:"side"+s.id,lat:s.lat,lng:s.lng,q:[s.name,s.address,"Surat","Gujarat"].filter(Boolean).join(", "),name:s.name,side:1};
  }
  function arrived(d){
    if(!d)return false;
    const st=d.shop&&cur();if(st&&st.reached_at)return true;
    if(atKey===d.key)return true;
    if(notKey===d.key||d.lat==null||!pos||(pos.acc||0)>150||(d.shop&&!d.saved)||d.key==="godown")return false;
    if(geoM(pos.lat,pos.lng,d.lat,d.lng)<=120){atKey=d.key;return true}
    return false;
  }

  // ---------- Today ----------
  const okIcon=bad=>'<svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="14" fill="'+(bad?"#c4231d":"#0f7a43")+'"/><path d="'+(bad?"M9.5 9.5l9 9M18.5 9.5l-9 9":"M8 14.5l4 4 8-8.5")+'" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function nums(d){
    const e=navEta&&nav.path&&d&&nav.key===d.key?navEta:null;
    const m=e?e.left:d&&pos&&d.lat!=null?geoM(pos.lat,pos.lng,d.lat,d.lng):null;
    return (m!=null?"<div><b>"+(m/1000).toFixed(1)+"</b><span>km away</span></div>":"")+(e?"<div><b>"+Math.max(1,Math.round(e.sec/60))+"</b><span>min"+(e.traffic?" with traffic":"")+"</span></div>":"");
  }
  function drawToday(){
    const t=trip(),R=el("left"),s=cur(),sd=side(),d=navDest();
    const T=today||[],done=T.filter(x=>DONE.includes(x.state)),okN=done.filter(x=>x.state!=="NOT_DELIVERED").length,total=today?T.length:t?t.stops.length:0;
    const later=t?t.stops.filter(x=>!x.done&&x!==s):[],inTrip=new Set(t?t.stops.map(x=>x.order_id):[]),load=T.filter(x=>(x.state==="LOADING"||x.state==="PENDING")&&!inTrip.has(x.order_id));
    const head='<div class="da-hd"><div><h1>Today</h1><div class="da-mut">'+esc(new Date().toLocaleDateString("en-IN",{weekday:"short",day:"numeric",month:"short",timeZone:"Asia/Kolkata"}))+(t&&t.vehicle_no?" · "+esc(t.vehicle_no):"")+"</div></div>"+
      (total?"<div><b>"+okN+"</b> of "+total+" delivered</div>":"")+"</div>"+
      (total?'<div class="da-bars" aria-hidden="true">'+Array.from({length:total},(_,i)=>'<i class="'+(i<okN?"ok":i<done.length?"no":i===done.length&&t?"now":"")+'"></i>').join("")+"</div>":"");
    let now="";
    if(sd)now='<div class="da-now"><div><div class="k">Going to another place</div><div class="da-nm">'+esc(sd.name)+'</div><div class="da-mut">'+esc(sd.note||sd.address||"")+'</div></div><div class="da-nums" id="daNums">'+nums(d)+"</div>"+
      '<button type="button" class="da-btn org" data-da="drive">Start driving</button><button type="button" class="da-link" data-da="sideno">Not going there</button></div>';
    else if(s)now='<div class="da-now tp-tap" data-ord="'+esc(s.order_id)+'"><div><div class="k">Deliver now</div><div class="da-nm">'+esc(s.party)+'</div><div class="da-mut">'+esc([s.city,s.order_no].filter(Boolean).join(" · "))+(s.lat==null?" · location not saved":"")+"</div></div>"+
      '<div class="da-nums"><div><b>'+num(s.cases)+'</b><span>cases</span></div><div class="da-nums" id="daNums">'+nums(d)+"</div></div>"+
      '<button type="button" class="da-btn org" data-da="drive">Start driving</button></div>';
    else if(t)now='<div class="da-now"><div><div class="k">Trip T-'+esc(t.id)+'</div><div class="da-nm">All orders delivered</div></div><button type="button" class="da-btn org" data-da="drive">Return to godown</button>'+
      (sideOn?'<button type="button" class="da-btn out" data-da="place">Go to another place</button>':"")+"</div>";
    else{const l=data.last;now='<div class="da-now"><div class="da-nm">'+(load.some(x=>x.state==="LOADING")?"Vehicle is loading":l?"Back at godown":"No trip right now")+'</div><div class="da-mut">'+
      (l?"Trip T-"+esc(l.id)+" closed at "+tm(l.closed_at)+". ":"")+"Your trip shows here after loading.</div></div>"+cashCard(l,true)}
    const row=(x,right)=>'<div class="da-row tp-tap" data-ord="'+esc(x.order_id)+'"><div><div class="da-nm">'+esc(x.party)+'</div><div class="da-mut">'+esc([x.city,x.order_no].filter(Boolean).join(" · "))+(x.cases?" · "+cs(x.cases):"")+"</div></div>"+right+"</div>";
    el("top").innerHTML="";
    R.innerHTML='<div class="da da-today">'+head+
      (!sd&&sent().length&&t?'<div class="da-list">'+sent().map(x=>'<div class="da-row" style="cursor:default"><div><div class="da-mut">Sent by office</div><div class="da-nm">'+esc(x.name)+"</div>"+(x.note?'<div class="da-mut">'+esc(x.note)+"</div>":"")+'</div><button type="button" class="da-sm" data-da="sidego" data-id="'+esc(x.id)+'">Go</button></div>').join("")+"</div>":"")+
      now+(t?cashCard(t,true):"")+
      (later.length?"<div><h2>Next order"+(later.length>1?"s":"")+'</h2><div class="da-list">'+later.map(x=>row(x,'<button type="button" class="da-sm" data-pick="'+esc(x.order_id)+'">Go first</button>')).join("")+"</div></div>":"")+
      (load.length?'<div><h2>Next trip</h2><div class="da-list">'+load.map(x=>row(x,'<b class="da-mut">'+(x.state==="LOADING"?"Loading":"Loaded")+"</b>")).join("")+"</div></div>":"")+
      '<div><h2>Delivered today</h2><div class="da-list">'+(done.length?done.map(x=>{const bad=x.state==="NOT_DELIVERED";return '<div class="da-row tp-tap" data-ord="'+esc(x.order_id)+'">'+okIcon(bad)+'<div><div class="da-nm">'+esc(x.party)+'</div><div class="da-mut">'+
        esc([x.city,cs(x.cases)].filter(Boolean).join(" · "))+(x.state==="PARTIAL"?" · part delivered":bad?" · not delivered":"")+'</div></div><b class="'+(bad?"bad":"t")+'">'+tm(x.at)+"</b></div>"}).join(""):'<div class="da-row da-mut" style="cursor:default">Nothing delivered yet.</div>')+"</div></div></div>";
  }

  // ---------- Map: turn card on top, sheet below ----------
  const iconOf=m=>{m=String(m||"").toLowerCase();return m==="arrive"?I.end:/uturn/.test(m)?I.u:/right/.test(m)?I.right:/left/.test(m)?I.left:I.up};
  function turn(d,p){   // same place as the page's old navShow
    const b=el("navbar");if(!b)return;
    if(!d){b.hidden=true;return}
    b.hidden=false;b.className="tp-nav da";
    const card=(ic,big,sm,cls)=>'<div class="da-turn '+(cls||"")+'">'+svg(ic,36,2.6)+"<div><b>"+big+"</b><small>"+sm+"</small></div></div>";
    if(arrived(d))b.innerHTML=card(I.ok,"You have reached",esc(d.name),"here");
    else if(!pos)b.innerHTML=card(I.wait,"Finding your location","Turn on phone location, or use Google Maps");
    else if(!nav.path)b.innerHTML=card(I.wait,nav.fail?"Way not found":"Finding the way",nav.fail?"Use Open in Google Maps":esc(d.name));
    else if(p.left<=80)b.innerHTML=card(I.end,"Almost there",esc(d.name));
    else{const h=p.st?turnOf(p.st.m)[1]:"Arrive at destination";b.innerHTML=card(iconOf(p.st&&p.st.m),km(p.toTurn)+", "+h.toLowerCase(),esc(p.st&&p.st.txt||"Towards "+d.name))}
    const e=el("daEta");if(e)e.innerHTML=etaHtml(d);
    const n=el("daNums");if(n)n.innerHTML=nums(d);
    if(fsOn)sheet();
  }
  function etaHtml(d){
    const e=navEta&&nav.path&&nav.key===d.key?navEta:null;
    if(!e)return '<span>'+(pos?nav.fail?"Way not found":"Finding the way…":"Waiting for location…")+"</span>";
    return "<b>"+Math.max(1,Math.round(e.sec/60))+" min</b><span>"+km(e.left)+"</span>"+(e.late>=120?'<span class="late">Traffic, +'+Math.round(e.late/60)+" min</span>":!e.traffic?"<span>without traffic</span>":"");
  }
  function sheet(){
    const b=el("fsbar"),d=navDest();if(!b)return;b.classList.add("da");
    if(!d){if(fsOn)fsSet(false);b.innerHTML="";sheetSig="";return}
    if(sliding)return;                               // never redraw under the driver's finger
    const s=d.shop?cur():null,sd=side(),at=arrived(d),L=s&&goods.get(s.order_id)||[],fresh=!!s&&needShop(s);
    const phone=s?s.mobile:sd?sd.mobile:null,gm=navUrl(s?place(s):sd?(sd.lat!=null?sd.lat+","+sd.lng:encodeURIComponent(d.q)):gPlace(data.godown));
    const sub=s?[s.city,cs(s.cases)].filter(Boolean).join(" · "):sd?sd.note||sd.address||"":"The trip closes by itself at the godown";
    const h='<button type="button" class="da-close" data-da="close" aria-label="Close map">'+svg(I.x,20)+"</button>"+
      (at?"":'<div class="da-eta" id="daEta"></div>')+
      '<div class="da-pty"'+(at?' style="padding-right:50px"':"")+'><div><div class="da-nm">'+esc(s||sd?d.name:"Return to godown")+'</div><div class="da-mut">'+esc(sub)+"</div></div>"+(phone?'<a href="tel:'+esc(phone)+'" aria-label="Call">'+svg(I.call,22,2)+"</a>":"")+"</div>"+
      (s&&!at?shopInfo(s):"")+
      (at?(s?(L.length?'<div class="da-goods"><div><b>Unload here</b></div>'+L.map(x=>"<div><span>"+esc(x.sku)+"</span><b>"+cs(x.cases)+"</b></div>").join("")+"</div>":""):"")+
          '<button type="button" class="da-slide" id="daSlide" aria-label="'+(s?"Slide to confirm delivery":"Slide when work is done")+'"><i>'+svg(I.go,24,2.8)+"</i>"+(s?"Slide to confirm delivery":"Slide when work is done")+"</button>"+
          (s&&s.reached_at?"":'<button type="button" class="da-link" data-da="notyet">Not there yet</button>')
        :(fresh?'<div class="da-warn">'+(s.lat==null?"Location not saved yet. This is the way to the address. Call the shop if you cannot find it.":"Shop location is not confirmed yet. Save it again at the shop door.")+"</div>":"")+
          '<div class="da-2"><a class="da-btn wht" target="_blank" rel="noopener" href="'+gm+'">Open in Google Maps</a><button type="button" class="da-btn '+(fresh?"org":"wht")+'" style="font-size:15px;min-height:48px" data-da="here">I have reached</button></div>'+
          (fresh?'<button type="button" class="da-link" data-da="noloc">Location not working? Deliver without it</button>':""));
    if(h!==sheetSig||!b.firstChild){b.innerHTML=h;sheetSig=h;const k=el("daSlide");if(k)slide(k);if(map)setTimeout(()=>map.invalidateSize(),60)}
    const e=el("daEta");if(e)e.innerHTML=etaHtml(d);
  }
  // Drag the knob to the end = done. A tap does nothing, so no accidental delivery. Keyboard: Enter.
  function slide(b){
    const k=b.querySelector("i");let x0=null,dx=0;const max=()=>b.clientWidth-k.offsetWidth-10;
    const reset=()=>{k.style.transition="transform .2s";k.style.transform="";b.classList.remove("busy")};
    const fire=async()=>{if(b.classList.contains("busy"))return;b.classList.add("busy");k.style.transform="translateX("+max()+"px)";let ok=false;try{ok=await finish()}finally{if(!ok)reset()}};
    b.onpointerdown=e=>{if(b.classList.contains("busy"))return;x0=e.clientX;dx=0;sliding=true;try{b.setPointerCapture(e.pointerId)}catch(_){}k.style.transition="none"};
    b.onpointermove=e=>{if(x0==null)return;const z=b.getBoundingClientRect().width/b.offsetWidth||1;dx=Math.max(0,Math.min(max(),(e.clientX-x0)/z));   // z: web pages show at 85%
      k.style.transform="translateX("+dx+"px)"};
    b.onpointerup=b.onpointercancel=e=>{if(x0==null)return;x0=null;sliding=false;if(e.type==="pointerup"&&dx>=max()*0.85)fire();else reset()};
    b.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();fire()}};
  }
  async function finish(){
    const sd=side(),s=cur();
    if(sd){
      let c=pos;const {data:r,error}=await client.rpc("lwb_dtrip_side_done",{p_side:sd.id,p_done:true,p_lat:c?c.lat:null,p_lng:c?c.lng:null});
      if(error){rpcFail(error);return false}
      sides=r||[];done({title:"Work done",sub:sd.name});await load();return true;
    }
    return s?deliver(s.order_id,null,true):false;
  }
  // Called by the page when a delivery is saved.
  function delivered(s){done({title:"Delivered",sub:s.party+" · "+cs(s.cases)+" · "+tm(new Date())})}

  // ---------- Full-screen pages ----------
  function openPage(cls,html){closePage();page=document.createElement("div");page.className="da da-page "+cls;page.innerHTML="<div>"+html+"</div>";document.body.append(page);page.scrollTop=0}
  function closePage(){if(page){page.remove();page=null}doneInfo=null}
  function done(info){
    if(fsOn)fsSet(false);atKey=notKey="";
    openPage("done","");doneInfo=info;drawDone(true);
  }
  function drawDone(wait){
    if(!doneInfo||!page)return;
    const t=trip(),s=cur(),n=sent().length,more=t?pending(t).length-1:0;
    page.firstChild.innerHTML='<svg class="tick" width="92" height="92" viewBox="0 0 104 104" aria-hidden="true"><circle cx="52" cy="52" r="52" fill="#102947"/><path d="M32 53l14 14 27-30" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></svg>'+
      '<h1 role="status">'+esc(doneInfo.title)+'</h1><div style="font-weight:700;font-size:16px;overflow-wrap:anywhere">'+esc(doneInfo.sub)+'</div><div class="sp"></div>'+
      (wait?"":(s?'<div class="da-card"><div><div class="da-mut">Next order</div><div class="da-nm">'+esc(s.party)+'</div><div class="da-mut">'+esc([s.city,cs(s.cases)].filter(Boolean).join(" · "))+(pos&&s.lat!=null?" · "+km(geoM(pos.lat,pos.lng,s.lat,s.lng)):"")+
          '</div></div><button type="button" class="da-btn" data-da="drive">Go to next order</button>'+(more>0?'<button type="button" class="da-link" style="color:#235695" data-da="today">Choose another order</button>':"")+"</div>"
        :t?'<button type="button" class="da-btn" style="min-height:58px" data-da="drive">Return to godown</button>':"")+
      (t&&sideOn?'<button type="button" class="da-btn out" data-da="place">Go to another place'+(n?" ("+n+" sent by office)":"")+"</button>":"")+
      '<button type="button" class="da-link" data-da="today">Today\'s orders</button>');
  }
  function placePage(){
    if(fsOn)fsSet(false);
    openPage("place",'<button type="button" class="da-link" style="align-self:flex-start" data-da="today">Back</button><h1>Where are you going?</h1>'+
      sent().map(x=>'<div class="da-now"><div><div class="k">Sent by office</div><div class="da-nm">'+esc(x.name)+'</div><div class="da-mut">'+esc(x.note||x.address||"")+'</div></div><button type="button" class="da-btn org" data-da="sidego" data-id="'+esc(x.id)+'">Go here</button></div>').join("")+
      '<label for="daFind">'+(sent().length?"Or choose a shop":"Choose a shop")+'</label><input id="daFind" type="search" autocomplete="off" placeholder="Shop name"><div id="daHits"></div><div class="da-mut">The office sees where you are going.</div>');
    const i=el("daFind");i.oninput=()=>{clearTimeout(findT);findT=setTimeout(async()=>{
      const q=i.value.trim(),h=el("daHits");if(!h)return;if(q.length<2){h.innerHTML="";return}
      const {data:r,error}=await client.rpc("lwb_dtrip_side_find",{p_q:q});if(!el("daHits")||i.value.trim()!==q)return;
      h.innerHTML='<div class="da-list">'+(error?'<div class="da-row da-mut">'+esc(setupMsg(error.message))+"</div>":(r||[]).length?r.map(x=>'<div class="da-row" style="cursor:default"><div><div class="da-nm">'+esc(x.name)+'</div><div class="da-mut">'+esc(x.city||"")+(x.pin?"":(x.city?" · ":"")+"location not saved")+
        '</div></div><button type="button" class="da-sm" data-da="shopgo" data-id="'+esc(x.id)+'">Go</button></div>').join(""):'<div class="da-row da-mut">No shop with this name.</div>')+"</div>"},300)};
  }
  async function sideGo(args,b){
    b.disabled=true;const {data:r,error}=await client.rpc("lwb_dtrip_side_go",args);
    if(error){b.disabled=false;rpcFail(error);await load();return}
    sides=r||[];closePage();drive();load();
  }
  function drive(){
    closePage();const d=navDest();if(!d)return;
    try{sessionStorage.setItem("lwbDaDrive",trip().id+"|"+d.key)}catch(e){}
    ensureMap();fsSet(true);navTick();
  }
  // Page reloaded on the way (Google Maps opened, phone slept): back to the map of the same place.
  function resume(){
    const d=navDest();let k="";try{k=sessionStorage.getItem("lwbDaDrive")||""}catch(e){}
    if(!fsOn&&!page&&d&&k===trip().id+"|"+d.key)fsSet(true);
  }
  function closed(){try{sessionStorage.removeItem("lwbDaDrive")}catch(e){}}

  function draw(){
    if(page&&doneInfo)drawDone();
    drawToday();ensureMap();
    navTick();sheet();resume();
  }
  // Truck of the driver, turned to the way he drives.
  const truck=h=>'<svg width="46" height="46" viewBox="-23 -23 46 46"><circle r="22" fill="#235695" fill-opacity=".2"/><g transform="rotate('+(Number(h)||0)+')"><rect x="-8" y="-6" width="16" height="22" rx="2.5" fill="#fff" stroke="#102947" stroke-width="1.8"/><path d="M-8 -7v-6q0-4 4-4h8q4 0 4 4v6z" fill="#ff6a13" stroke="#102947" stroke-width="1.8"/><rect x="-5" y="-14" width="10" height="4" rx="1.2" fill="#102947"/></g></svg>';
  function pin(d){
    const ll=d.lat!=null?[d.lat,d.lng]:nav.path&&nav.path[nav.path.length-1];if(!ll)return;
    L.marker(ll,{interactive:false,icon:L.divIcon({className:"da-pin",iconSize:[40,52],iconAnchor:[20,51],html:'<svg width="40" height="52" viewBox="-20 -51 40 52"><path d="M0 0C-5 -12 -18 -19 -18 -32A18 18 0 0 1 18 -32C18 -19 5 -12 0 0Z" fill="'+(d.key==="godown"?"#102947":"#ff6a13")+'" stroke="#fff" stroke-width="2.4"/><circle cy="-32" r="7" fill="#fff"/></svg>'})}).addTo(navLayer);
  }

  document.addEventListener("click",async e=>{
    const b=e.target.closest("[data-da]");if(!b||!me||me.role!=="driver")return;
    e.preventDefault();e.stopPropagation();
    const a=b.dataset.da,d=navDest();
    if(a==="drive")drive();
    else if(a==="close"){closed();fsSet(false)}
    else if(a==="today"){closePage();window.scrollTo(0,0)}
    else if(a==="place")placePage();
    else if(a==="sidego")sideGo({p_side:Number(b.dataset.id),p_customer:null},b);
    else if(a==="shopgo")sideGo({p_side:null,p_customer:b.dataset.id},b);
    else if(a==="sideno"){const s=side();if(!s||!await confirm("Not going to "+s.name+"?"))return;
      const {data:r,error}=await client.rpc("lwb_dtrip_side_done",{p_side:s.id,p_done:false,p_lat:null,p_lng:null});if(error){rpcFail(error);return}sides=r||[];load()}
    else if(a==="notyet"&&d){notKey=d.key;atKey="";turn(d,nav.path&&pos?navProgress():null);sheet()}
    else if((a==="here"||a==="noloc")&&d){
      const s=d.shop?cur():null;
      if(d.key==="godown"){b.disabled=true;await back(true);b.disabled=false;return}
      if(a==="here"&&s&&needShop(s)){b.dataset.id=s.order_id;shopSheet(trip(),s,b);return}
      notKey="";atKey=d.key;navTick();sheet();
    }
  },true);

  // ---------- Office (Live Trips): send a driver who is out to another place ----------
  let live=null;
  const officeHtml=t=>{
    if(!live||!["STARTED","RETURNING"].includes(t.status))return "";
    const L=live[t.id]||[];
    return L.map(s=>'<div class="da-side"><span>📍 <b>'+esc(s.name)+"</b>"+(s.note?" · "+esc(s.note):"")+' <span class="tp-mut">· '+(s.status==="DONE"?"done "+tm(s.done_at):s.status==="GOING"?"going there since "+tm(s.going_at):"sent "+tm(s.at)+", not started")+(s.how==="DRIVER"?" · chosen by driver":"")+"</span></span>"+
      (s.status==="SENT"?'<button type="button" data-sidex="'+esc(s.id)+'">Take back</button>':"")+"</div>").join("")+
      '<div class="tp-btns"><button type="button" data-sidesend="'+esc(t.id)+'">📍 Send to another place</button></div>';
  };
  function sendSheet(id){
    const t=(data.trips||[]).find(x=>String(x.id)===String(id));if(!t)return;closeOrd();
    let cust=null,ft=null;const sh=document.createElement("div");sh.className="tp-sheet";
    sh.innerHTML='<div class="bx"><div class="tp-row"><div class="tp-grow"><b style="font-size:16px">Send to another place</b><span class="tp-mut">'+esc(t.driver_name||"Driver")+" · "+esc(t.vehicle_no||"")+'</span></div><button type="button" class="x" aria-label="Close">✕</button></div>'+
      '<div class="da-send" style="margin-top:10px"><input id="sdName" maxlength="120" autocomplete="off" placeholder="Shop or place name" aria-label="Shop or place name"><div class="hit" id="sdHits"></div>'+
      '<input id="sdNote" maxlength="200" autocomplete="off" placeholder="What to do there, e.g. pick up 20 cases" aria-label="What to do there"><input id="sdLink" autocomplete="off" placeholder="Google Maps link (for a new place)" aria-label="Google Maps link">'+
      '<div class="tp-btns"><button type="button" class="pr" id="sdGo">Send to driver</button></div></div></div>';
    document.body.append(sh);
    const q=x=>sh.querySelector(x),nm=q("#sdName");nm.focus();
    sh.addEventListener("click",e=>{if(e.target===sh||e.target.closest(".x")){sh.remove();return}
      const h=e.target.closest("[data-c]");if(h){cust=h.dataset.c;nm.value=h.dataset.n;sh.querySelectorAll("[data-c]").forEach(x=>x.classList.toggle("on",x===h))}});
    nm.oninput=()=>{cust=null;clearTimeout(ft);ft=setTimeout(async()=>{const v=nm.value.trim();if(v.length<2){q("#sdHits").innerHTML="";return}
      const {data:r}=await client.rpc("lwb_dtrip_side_find",{p_q:v});if(nm.value.trim()!==v||cust)return;
      q("#sdHits").innerHTML=(r||[]).map(x=>'<button type="button" data-c="'+esc(x.id)+'" data-n="'+esc(x.name)+'">'+esc(x.name)+(x.city?" · "+esc(x.city):"")+(x.pin?"":" · no location")+"</button>").join("")},300)};
    q("#sdGo").onclick=async e=>{
      const b=e.currentTarget,link=q("#sdLink").value.trim();if(b.disabled)return;
      if(nm.value.trim().length<3){toast("Type the shop or place name.","error");nm.focus();return}
      b.disabled=true;
      try{
        let pt=null;
        if(link){const {data:{session}}=await client.auth.getSession(),r=await fetch("/api/map-link?u="+encodeURIComponent(link),{headers:{authorization:"Bearer "+session.access_token}}),j=await r.json().catch(()=>({}));
          if(!r.ok||j.lat==null)throw Error(j.error||"The point could not be read from this link.");pt=j}
        const {error}=await client.rpc("lwb_dtrip_side_send",{p_trip:Number(id),p_name:nm.value.trim(),p_note:q("#sdNote").value.trim()||null,p_customer:cust,p_lat:pt?pt.lat:null,p_lng:pt?pt.lng:null});
        if(error)throw error;
        sh.remove();toast("Sent to "+(t.driver_name||"the driver"),"success");load();
      }catch(er){rpcFail(er);b.disabled=false}
    };
  }
  document.addEventListener("click",async e=>{
    if(!me||me.role==="driver")return;
    const s=e.target.closest("[data-sidesend]"),x=e.target.closest("[data-sidex]");if(!s&&!x)return;
    e.preventDefault();e.stopPropagation();
    if(s){sendSheet(s.dataset.sidesend);return}
    x.disabled=true;const {error}=await client.rpc("lwb_dtrip_side_cancel",{p_side:Number(x.dataset.sidex)});if(error)rpcFail(error);load();
  },true);

  window.LWBDriverApp={draw,turn,sheet,dest,delivered,truck,pin,officeHtml,closed,
    going:()=>!!side(),
    // Answers of lwb_dtrip_side_my / _live; an error (database part not there yet) only hides "another place".
    set(r,office){const ok=!!r&&!r.error&&r.data!=null;if(office){live=ok?r.data:null;return}sideOn=ok;sides=ok&&Array.isArray(r.data)?r.data:[]}};
})();
