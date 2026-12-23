/* Shop location to confirm (lwb_party_loc_confirm_setup.sql, Mohit voice 21 Dec 2026). Admin / Sales Head only.
   A salesman saves the GPS point, shop photo and landmark on party-shops.html. (22 Dec 2026, Mohit: a driver's location is
   never asked here.) This popup shows each one waiting (map pin, photos, landmark, who, time) with Confirm or Reject, like the new-party check.
   Confirm = the location is permanent. Reject = location, photos and landmark are cleared; the salesman saves them again.
   Opens by itself once per login while any is waiting ("Later" hides it until the next login), again when a new
   one comes in, and any time from Approvals > Shop location check (LWBPartyLoc.open(id)). */
(function(){
  if(window.LWBPartyLoc)return;
  const esc=t=>String(t==null?"":t).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const when=t=>t?new Date(t).toLocaleString("en-IN",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",hour12:true,timeZone:"Asia/Kolkata"}):"";
  const km=m=>m==null?"":m<1000?Math.round(m)+" m":(m/1000).toFixed(1)+" km";
  const errText=e=>String((e&&e.message)||e||"Something went wrong").replace(/^.*?ERROR:\s*/,"");
  const css=`.plc-bd{position:fixed;inset:0;background:rgba(0,0,0,.4);z-index:9998;display:flex;align-items:center;justify-content:center;padding:12px}
.plc{background:#fff;border-radius:12px;width:min(560px,100%);max-height:92vh;display:flex;flex-direction:column;box-shadow:0 14px 44px rgba(0,0,0,.28);font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#102947;overflow:hidden}
.plc-h{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #e6eaee}
.plc-h b{font-size:16px;flex:1;min-width:0}.plc-h small{display:block;font-weight:600;color:#5b6b78;font-size:12px}
.plc-x{border:0;background:#eef1f4;border-radius:8px;width:32px;height:32px;font-size:16px;cursor:pointer;flex:none}
.plc-b{overflow:auto;padding:10px 12px}
.plc-p{display:flex;align-items:flex-start;gap:8px}.plc-p .n{flex:1;min-width:0}.plc-p .n b{font-size:16px;display:block;overflow-wrap:anywhere}
.plc-mut{color:#5d728c;font-size:12.5px}
.plc-tag{flex:none;background:#fef3c7;color:#92400e;border-radius:999px;font-size:11.5px;font-weight:800;padding:2px 9px;white-space:nowrap}
.plc-tag.ok{background:#dcf3e4;color:#0f7a3d}.plc-tag.no{background:#fdecea;color:#b42318}
.plc-ro [data-prev],.plc-ro [data-next],.plc-ro [data-later],.plc-ro [data-no],.plc-ro [data-ok]{display:none!important}
.plc-map{height:190px;border-radius:10px;margin:8px 0 6px;background:#e9ecf0;border:1px solid #d6dce3;overflow:hidden;position:relative}
.plc-map .msg{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#5d728c;font-size:13px}
.plc-ph{display:flex;gap:8px;margin:6px 0}
.plc-ph a,.plc-ph span{flex:1;min-width:0;height:96px;border-radius:9px;border:1px solid #d6dce3;background:#f6f8fa center/cover no-repeat;display:flex;align-items:flex-end;text-decoration:none}
.plc-ph i{font-style:normal;font-size:11.5px;font-weight:800;color:#fff;background:rgba(16,41,71,.78);border-radius:0 8px 0 8px;padding:2px 7px}
.plc-ph span{align-items:center;justify-content:center;color:#7d90a8;font-size:12px}
.plc-kv{display:grid;grid-template-columns:auto 1fr;gap:3px 10px;margin:6px 0 2px;font-size:13px}
.plc-kv span{color:#5d728c}.plc-kv b{font-weight:700;overflow-wrap:anywhere}
.plc-acc.ok{color:#0f7a3d}.plc-acc.bad{color:#b42318}
.plc-f{display:flex;gap:6px;align-items:center;padding:10px 12px;border-top:1px solid #e6eaee;flex-wrap:nowrap}
.plc-f a,.plc-f button{height:38px;border-radius:9px;padding:0 12px;font-weight:800;font-size:13.5px;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;text-decoration:none;border:1px solid #c3ccd7;background:#fff;color:#102947;white-space:nowrap}
.plc-f .nav{padding:0 10px;min-width:38px}.plc-f .sp{flex:1}
.plc-f .ok{background:#0f7a3d;border-color:#0f7a3d;color:#fff}.plc-f .no{color:#b42318;border-color:#f3b8b0}
.plc-f[hidden],.plc-why[hidden],.plc-err[hidden]{display:none!important}
.plc-err{padding:8px 12px;background:#fdecea;color:#b42318;font-weight:700;font-size:13px}
.plc-why{display:flex;gap:6px;align-items:center;padding:10px 12px;border-top:1px solid #e6eaee}
.plc-why input{flex:1;min-width:0;height:38px;border:1.5px solid #c3ccd7;border-radius:9px;padding:0 10px;font:inherit}
.plc-why button{height:38px;border-radius:9px;padding:0 12px;font-weight:800;font-size:13.5px;border:1px solid #c3ccd7;background:#fff;color:#102947;cursor:pointer;white-space:nowrap}
.plc-why .no{background:#b42318;border-color:#b42318;color:#fff}
.plc-why button:disabled,.plc-f button:disabled{opacity:.55;cursor:default}
@media (max-width:480px){.plc-bd{padding:0;align-items:flex-end}.plc{border-radius:14px 14px 0 0;max-height:96vh}.plc-map{height:170px}.plc-ph a,.plc-ph span{height:84px}
.plc-f a,.plc-f button{padding:0 9px;font-size:13px}.plc-f .later{display:none}}`;
  let ONE=false;   // opened for one shop (Check / Undo / Approvals): closes after the decision, no next shop
  let SB=false;   // sendBack(): a saved shop goes back to its salesman; the reason row is open at once
  let RO=false;   // view(): one shop, only to look at (Saved shops on party-shops.html)
  let DB=null,ROLE="",LIST=[],IX=0,map=null,loader=null,urls=new Map();
  function leaflet(){
    if(window.L)return Promise.resolve();
    return loader||(loader=new Promise((ok,bad)=>{const l=document.createElement("link"),s=document.createElement("script");
      l.rel="stylesheet";l.href="assets/leaflet/leaflet.css";s.src="assets/leaflet/leaflet.js";s.onload=ok;s.onerror=()=>{loader=null;bad()};document.head.append(l,s)}));
  }
  async function signed(path){
    if(!path)return null;if(urls.has(path))return urls.get(path);
    try{const {data,error}=await DB.storage.from("lwb-delivery-pod").createSignedUrl(path,1800);if(error)throw error;urls.set(path,data.signedUrl);return data.signedUrl}catch(e){return null}
  }
  async function loadList(db){
    try{const {data,error}=await (db||DB).rpc("lwb_party_loc_list");if(error)throw error;return Array.isArray(data)?data:[]}catch(e){return []}
  }
  const seenKey="lwbPlcSeen";
  const seen=()=>{try{return JSON.parse(sessionStorage.getItem(seenKey)||"[]")}catch(e){return []}};
  const key=p=>p.id+"@"+(p.at||"");
  function toast(t,k){if(window.ERPShell&&ERPShell.toast)ERPShell.toast(t,k||"success")}

  function close(){document.querySelectorAll(".plc-bd").forEach(x=>x.remove());if(map){try{map.remove()}catch(e){}map=null}}
  function later(){try{sessionStorage.setItem(seenKey,JSON.stringify([...new Set(seen().concat(LIST.map(key)))]))}catch(e){}close()}

  const again=()=>"the salesman gets a task to save it again";
  const tag=p=>!RO||p.status==="WAITING"?'<span class="plc-tag">Unconfirmed</span>':p.status==="REJECTED"?'<span class="plc-tag no">Rejected</span>':'<span class="plc-tag ok">✓ Confirmed</span>';
  const foot=p=>SB?'<b style="color:#b42318">The location and photo are removed.</b> '+(p.owner_name?"<b>"+esc(p.owner_name)+"</b> gets a task to save this shop again.":"Nobody gets a task: this party has no salesman or Sales Head, or it only picks up from the godown.")
    :!RO?'Check the pin is at this shop. Confirm keeps it for every next trip. Reject removes it; '+again(p)+'.'
    :p.status==="WAITING"?"Waiting for the Sales Head or Admin to confirm."
    :p.status==="REJECTED"?"Not accepted"+(p.reason?": "+esc(p.reason):"")+". The shop must be saved again."
    :"Confirmed"+(p.ok_by?" by "+esc(p.ok_by):"")+(p.ok_at?" · "+esc(when(p.ok_at)):"")+". Drivers go straight to this pin.";
  function body(p){
    const acc=p.acc==null?"":Math.round(Number(p.acc));
    return '<div class="plc-p"><div class="n"><b>'+esc(p.party)+'</b><span class="plc-mut">'+esc([p.code,p.area||p.city,p.address].filter(Boolean).join(" · "))+'</span></div>'+tag(p)+'</div>'+
      '<div class="plc-map" id="plcMap"><div class="msg">Loading map…</div></div>'+
      '<div class="plc-ph">'+[["shop_photo","Shop board"],["shop_photo2","Shop front"]].map(([k,t])=>p[k]?'<a href="#" target="_blank" rel="noopener" data-ph="'+esc(p[k])+'"><i>'+t+'</i></a>':'<span>No '+t.toLowerCase()+' photo</span>').join("")+'</div>'+
      '<div class="plc-kv">'+
        '<span>Landmark</span><b>'+(p.landmark?esc(p.landmark):'<span class="plc-mut">Not given</span>')+'</b>'+
        '<span>Saved by</span><b>'+esc(p.by||(p.by_sales?"Salesman":"Office"))+(p.order_no?' <span class="plc-mut">· '+esc(p.order_no)+'</span>':"")+'</b>'+
        '<span>Saved at</span><b>'+esc(when(p.at))+'</b>'+
        '<span>GPS</span><b>'+(acc!==""?'<span class="plc-acc '+(acc<=50?"ok":"bad")+'">± '+acc+' m</span> · ':p.by_sales?'<span class="plc-acc bad">Picked on the map, not at the shop</span> · ':"")+Number(p.lat).toFixed(5)+", "+Number(p.lng).toFixed(5)+(p.godown_m!=null?' <span class="plc-mut">· '+km(p.godown_m)+' from godown</span>':"")+'</b>'+
      '</div>'+
      '<div class="plc-mut" style="margin-top:6px">'+foot(p)+'</div>';
  }
  async function draw(){
    const bd=document.querySelector(".plc-bd");if(!bd)return;
    if(!LIST.length){close();return}
    if(IX>=LIST.length)IX=LIST.length-1;
    why(SB);
    const p=LIST[IX];
    bd.querySelector(".plc-h b").innerHTML=SB?'↩ Send back to the salesman':RO?'📍 Saved shop':'📍 Shop location to confirm<small>'+(IX+1)+' of '+LIST.length+' · saved by '+(p.by_sales?'a salesman at the shop':'the office')+'</small>';
    bd.querySelector(".plc-b").innerHTML=body(p);
    bd.querySelector("[data-prev]").disabled=IX===0;bd.querySelector("[data-next]").disabled=IX>=LIST.length-1;
    bd.querySelector("[data-gm]").href="https://www.google.com/maps/search/?api=1&query="+p.lat+","+p.lng;
    bd.querySelectorAll("[data-ph]").forEach(async a=>{const u=await signed(a.dataset.ph);if(u){a.href=u;a.style.backgroundImage='url("'+u.replace(/"/g,"%22")+'")'}});
    if(map){try{map.remove()}catch(e){}map=null}
    const box=bd.querySelector("#plcMap");
    try{
      await leaflet();if(!document.body.contains(box))return;
      box.innerHTML="";
      map=L.map(box,{scrollWheelZoom:false,attributionControl:true}).setView([+p.lat,+p.lng],17);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
      L.marker([+p.lat,+p.lng]).addTo(map).bindTooltip(String(p.party||"").slice(0,28),{permanent:true,direction:"top",offset:[-15,-14]});
      if(p.acc!=null&&Number(p.acc)>0)L.circle([+p.lat,+p.lng],{radius:Math.min(Number(p.acc),300),color:"#0f7a3d",weight:1,fillOpacity:.08}).addTo(map);
    }catch(e){box.innerHTML='<div class="msg">Map not available. Use Google Maps below.</div>'}
  }
  // One popup only (Mohit, 22 Dec 2026): Confirm saves at once, Reject asks the reason inside this popup.
  // (A second dialog opened under this one and could not be seen.)
  function why(on){
    const bd=document.querySelector(".plc-bd");if(!bd)return;
    bd.querySelector(".plc-why").hidden=!on;bd.querySelector(".plc-f").hidden=on;say("");
    const i=bd.querySelector(".plc-why input");i.value="";if(on)i.focus();
  }
  function say(t){const m=document.querySelector(".plc-bd .plc-err");if(m){m.textContent=t;m.hidden=!t}}
  async function decide(ok){
    const bd=document.querySelector(".plc-bd");if(!bd)return;const p=LIST[IX];if(!p)return;
    const note=ok?null:bd.querySelector(".plc-why input").value.trim()||null;
    say("");
    const btns=bd.querySelectorAll(".plc-f button,.plc-why button");btns.forEach(b=>b.disabled=true);
    const {data,error}=await (SB?DB.rpc("lwb_party_loc_send_back",{p_id:p.id,p_note:note}):DB.rpc("lwb_party_loc_decide",{p_id:p.id,p_ok:!!ok,p_note:note}));
    btns.forEach(b=>b.disabled=false);
    if(error){const m=errText(error);if(/Already checked/i.test(m)){LIST.splice(IX,1);await draw();say(p.party+": already checked by someone else.");toast(p.party+": already checked by someone else.");
        document.dispatchEvent(new CustomEvent("lwb-party-loc-decided",{detail:{id:p.id}}));return}
      say("Not saved: "+m);return}
    toast(ok?"Location confirmed · "+p.party:(SB?"Sent back · ":"Location rejected · ")+p.party+". "+(data&&data.to?data.to+" got a task to save it again.":"No task: no salesman or Sales Head, or it only picks up from the godown."));
    LIST.splice(IX,1);
    document.dispatchEvent(new CustomEvent("lwb-party-loc-decided",{detail:{id:p.id,ok:!!ok}}));
    if(ONE||SB)close();else draw();
  }
  async function show(opt){
    opt=opt||{};
    if(!DB)return 0;
    const one=opt.view;
    SB=!!opt.back;
    if(one){RO=true;LIST=[one];IX=0;return frame()}
    const all=await loadList();
    const s=seen();
    LIST=opt.force?all:all.filter(p=>!s.includes(key(p)));
    if(!LIST.length){if(opt.force&&window.ERPShell&&ERPShell.alert)ERPShell.alert("No shop location is waiting for a check.",{title:"Shop locations"});return 0}
    RO=false;ONE=!!opt.id;
    IX=Math.max(0,opt.id?LIST.findIndex(p=>p.id===opt.id):0);
    return frame();
  }
  async function frame(){
    if(!document.getElementById("plcCss")){const st=document.createElement("style");st.id="plcCss";st.textContent=css;document.head.appendChild(st)}
    close();
    const bd=document.createElement("div");bd.className="plc-bd"+(RO?" plc-ro":"");
    bd.innerHTML='<div class="plc" role="dialog" aria-modal="true" aria-label="Shop location to confirm"><div class="plc-h"><b></b><button type="button" class="plc-x" aria-label="Later">✕</button></div>'+
      '<div class="plc-b"></div><div class="plc-err" role="alert" hidden></div>'+
      '<div class="plc-why" hidden><input type="text" maxlength="200" placeholder="Reason (optional), e.g. pin is not at the shop" aria-label="Reason for reject"><button type="button" data-back>Back</button><button type="button" class="no" data-reject>✗ Reject</button></div>'+
      '<div class="plc-f"><button type="button" class="nav" data-prev aria-label="Previous">‹</button><button type="button" class="nav" data-next aria-label="Next">›</button>'+
      '<a data-gm target="_blank" rel="noopener">🗺 Maps</a><span class="sp"></span><button type="button" class="later" data-later>Later</button>'+
      '<button type="button" class="no" data-no>✗ Reject</button><button type="button" class="ok" data-ok>✓ Confirm</button></div></div>';
    document.body.appendChild(bd);
    bd.addEventListener("click",e=>{
      if(e.target===bd||e.target.closest(".plc-x")||e.target.closest("[data-later]")){RO?close():later();return}
      if(e.target.closest("[data-prev]")){IX=Math.max(0,IX-1);draw();return}
      if(e.target.closest("[data-next]")){IX=Math.min(LIST.length-1,IX+1);draw();return}
      if(e.target.closest("[data-ok]")){decide(true);return}
      if(e.target.closest("[data-no]")){why(true);return}
      if(e.target.closest("[data-back]")){SB?close():why(false);return}
      if(e.target.closest("[data-reject]")){decide(false);return}
      const ph=e.target.closest("[data-ph]");if(ph&&!ph.href.startsWith("http")){e.preventDefault()}
    });
    bd.querySelector(".plc-why input").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();decide(false)}});
    if(SB){bd.querySelector(".plc").setAttribute("aria-label","Send back to the salesman");bd.querySelector("[data-back]").textContent="Cancel";bd.querySelector("[data-reject]").textContent="↩ Send back"}
    await draw();
    return LIST.length;
  }
  // A new PARTY_LOC_CHECK bell while the page is open: open the popup for it (checked every 2 minutes, quietly).
  let last=0,timer=null;
  async function poll(){
    try{
      if(document.hidden||document.querySelector(".plc-bd"))return;
      const all=await loadList();const s=seen();const fresh=all.filter(p=>!s.includes(key(p))&&Date.parse(p.at||0)>last);
      if(fresh.length)await show({});
    }catch(e){}
  }
  async function init({db,role}){
    role=String(role||"").toLowerCase();
    if(!db||!["admin","manager"].includes(role))return;
    DB=db;ROLE=role;
    await show({});
    last=Date.now();
    clearInterval(timer);timer=setInterval(()=>{poll().then(()=>{last=Date.now()-1000})},120000);
  }
  window.LWBPartyLoc={init,open:id=>show({force:true,id}),view:p=>show({view:p}),sendBack:p=>show({view:p,back:true}),list:db=>loadList(db||DB),
    use:db=>{DB=DB||db}};
})();
