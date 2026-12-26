/* Shop location + photo of a party on a form (Mohit voice, 22 Dec 2026): New Party in PO Entry and Party Master.
   Same data as Shop Location + Photo (lwb_party_place_setup.sql).
     const f=LWBPartyPlace.mount(box,{db,saved});   saved = the party's row when it is edited, else null
     at = {lat,lng,acc} the customer sent itself on its WhatsApp order: filled in, can be changed
     f.missing()  -> ["location","photo"] still empty (a pickup-only party misses nothing)
     await f.save(partyId,isNew) -> {to,status}     uploads the photo, saves; keeps the upload when saving fails
   Location: 📍 the phone's GPS at the shop, 🗺 a tap on the map, or a pasted Google Maps link (the office is not at the shop). */
(function(){
  if(window.LWBPartyPlace)return;
  const MAX_ACC=100,BUCKET="lwb-delivery-pod",GODOWN=[21.2103,72.899];
  const esc=t=>String(t==null?"":t).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const css=`.ppl{display:grid;grid-template-columns:1fr 1fr;gap:10px;border:1.5px solid #d5dde8;border-radius:10px;padding:10px;background:#fbfcfe;min-width:0;text-transform:none;font-size:13px;color:#172b48}
.ppl *{box-sizing:border-box}.ppl[hidden],.ppl [hidden]{display:none!important}
.ppl-c{min-width:0;display:flex;flex-direction:column;gap:6px}.ppl-c>b{font-size:13px;display:flex;gap:6px;align-items:center;justify-content:space-between}
.ppl-c>b em{font-style:normal;font-size:11.5px;font-weight:800;color:#b42318;white-space:nowrap}.ppl-c>b em.ok{color:#0f7a3d}.ppl-c>b em.wait{color:#92400e}
.ppl i{font-style:normal}.ppl u{text-decoration:none;display:none}.ppl-c>b span{white-space:nowrap;text-transform:none}
.ppl-r{display:flex;gap:6px}
.ppl .ppl-r button,.ppl-dlg button{flex:1;min-width:0;height:36px;padding:0 8px;border:1px solid #1a4170;border-radius:8px;background:#fff;color:#1a4170;font:700 12.5px/1 inherit;font-family:inherit;white-space:nowrap;cursor:pointer}
.ppl .ppl-r button:disabled{opacity:.55;cursor:default}
.ppl input[type=text],.ppl input[type=url]{width:100%;height:36px;min-height:36px;padding:0 9px;border:1px solid #c3ccd7;border-radius:8px;font:inherit;font-size:13px;background:#fff;color:#172b48}
.ppl-t{font-size:12px;color:#5b6b78;line-height:1.35;overflow-wrap:anywhere;margin:0}.ppl-t b{color:#0f7a3d}.ppl-t.bad{color:#b42318;font-weight:700}.ppl-t a{color:#235695;font-weight:700}
.ppl-img{width:100%;height:84px;border-radius:8px;border:1px dashed #c3ccd7;background:#eef1f4 center/cover no-repeat;display:flex;align-items:center;justify-content:center;font-size:12px;color:#5d728c}
.ppl-img.on{border-style:solid;color:transparent}
.ppl-w{grid-column:1/-1}.ppl label.ppl-pk{display:flex;flex-direction:row;align-items:center;gap:7px;margin:0;font-size:12.5px;font-weight:600;text-transform:none;color:#172b48;cursor:pointer}.ppl .ppl-pk input{width:16px!important;height:16px;min-height:0!important;margin:0;flex:none;padding:0}
.ppl-dlg{border:0;border-radius:12px;padding:0;width:min(620px,calc(100vw - 16px));box-shadow:0 18px 50px rgba(0,0,0,.35);font:14px/1.4 inherit;color:#172b48;margin:auto}
.ppl-dlg::backdrop{background:rgba(11,30,54,.55)}.ppl-dlg p{margin:0;padding:10px 12px;font-weight:700}.ppl-dlg .m{height:min(60vh,420px);background:#e9ecf0}
.ppl-dlg .ppl-r{padding:10px 12px}.ppl-dlg button.go{background:#1a4170;color:#fff}
@media(max-width:480px){.ppl i{display:none}.ppl u{display:inline}.ppl-img{height:72px}.ppl .ppl-r button{padding:0 4px;font-size:12px}}`;
  let loader=null;
  function leaflet(){
    if(window.L)return Promise.resolve();
    return loader||(loader=new Promise((ok,bad)=>{const l=document.createElement("link"),s=document.createElement("script");
      l.rel="stylesheet";l.href="assets/leaflet/leaflet.css";s.src="assets/leaflet/leaflet.js";s.onload=ok;s.onerror=()=>{loader=null;bad(Error("Map not loaded. Check the internet."))};document.head.append(l,s)}));
  }
  // Point in typed text or a full Google Maps link: the place's own pin first, the map centre (@) last. Same rules in functions/api/map-link.js.
  function parse(text){
    let t=String(text||"").trim();try{t=decodeURIComponent(t)}catch(e){}
    const n="(-?\\d{1,3}\\.\\d+)";
    for(const re of ["^"+n+"\\s*,\\s*"+n+"$","!3d"+n+"!4d"+n,"[?&/](?:q|query|ll|destination|daddr|search|place)[=/](?:loc:)?"+n+",[+\\s]*"+n,"@"+n+","+n]){
      const m=t.match(new RegExp(re));if(m&&Math.abs(m[1])<=90&&Math.abs(m[2])<=180)return {lat:Number(m[1]),lng:Number(m[2])};
    }
    return null;
  }
  async function small(file){
    const bmp=await createImageBitmap(file),k=Math.min(1,1600/Math.max(bmp.width,bmp.height)),c=document.createElement("canvas");
    c.width=Math.round(bmp.width*k);c.height=Math.round(bmp.height*k);c.getContext("2d").drawImage(bmp,0,0,c.width,c.height);
    const b=await new Promise(ok=>c.toBlob(ok,"image/jpeg",.78));if(!b)throw Error("Photo not readable");return b;
  }
  async function pick(at){   // map popup: tap or drag the pin -> point, or null
    await leaflet();
    return new Promise(done=>{
      const d=document.createElement("dialog");d.className="ppl-dlg";d.setAttribute("aria-label","Pick the shop on the map");
      d.innerHTML='<p>Tap the shop on the map</p><div class="m"></div><div class="ppl-r"><button type="button" data-no>Cancel</button><button type="button" class="go" data-ok disabled>✓ Use this point</button></div>';
      document.body.append(d);d.showModal();
      let pt=at,mk=null;const ok=d.querySelector("[data-ok]"),map=L.map(d.querySelector(".m")).setView(at?[at.lat,at.lng]:GODOWN,at?17:13);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
      const put=ll=>{pt={lat:ll.lat,lng:ll.lng};ok.disabled=false;if(mk)mk.setLatLng(ll);else{mk=L.marker(ll,{draggable:true}).addTo(map);mk.on("dragend",()=>put(mk.getLatLng()))}};
      if(at)put(at);map.on("click",e=>put(e.latlng));
      let used=false;d.addEventListener("close",()=>{map.remove();d.remove();done(used?pt:null)});
      d.querySelector("[data-no]").onclick=()=>d.close();ok.onclick=()=>{used=true;d.close()};
    });
  }
  function mount(box,{db,saved,at}){
    if(!document.getElementById("ppl-css")){const s=document.createElement("style");s.id="ppl-css";s.textContent=css;document.head.append(s)}
    const has={loc:!!(saved&&saved.geo_lat!=null),photo:saved&&(saved.shop_photo2||saved.shop_photo)||null};
    box.className="ppl";box.hidden=false;
    box.innerHTML='<div class="ppl-c"><b><span>📍 <i>Shop location</i><u>Location</u></span><em data-ls></em></b><div class="ppl-r"><button type="button" data-gps><i>📍 </i>I am here</button><button type="button" data-map><i>🗺 </i>On map</button></div>'+
      '<input type="url" data-link maxlength="600" placeholder="Google Maps link" aria-label="Google Maps link"><p class="ppl-t" data-lt></p></div>'+
      '<div class="ppl-c"><b><span>📷 <i>Shop photo</i><u>Photo</u></span><em data-ps></em></b><div class="ppl-r"><button type="button" data-cam><i>📷 </i>Camera</button><button type="button" data-gal><i>🖼 </i>Gallery</button></div>'+
      '<div class="ppl-img" data-img>No photo</div><input type="file" data-fc accept="image/*" capture="environment" hidden><input type="file" data-fg accept="image/*" hidden></div>'+
      '<input class="ppl-w" type="text" data-lm maxlength="120" placeholder="Landmark (optional), e.g. near temple, lane 3" aria-label="Landmark">'+
      (saved?"":'<p class="ppl-t ppl-w" data-task></p>')+
      '<label class="ppl-pk ppl-w"><input type="checkbox" data-pk><span>Only picks up from our godown (no location or photo needed)</span></label>';
    const $=k=>box.querySelector("[data-"+k+"]");
    let loc=null,pic=null,path=null,url=null,turn=0;
    const lm0=saved&&saved.landmark||"",pk0=!!(saved&&saved.pickup_only);$("lm").value=lm0;$("pk").checked=pk0;
    const missing=()=>$("pk").checked?[]:[!loc&&!has.loc&&"location",!pic&&!has.photo&&"photo"].filter(Boolean);
    const say=(html,bad)=>{$("lt").innerHTML=html;$("lt").className="ppl-t"+(bad?" bad":"")};
    const link=p=>'<a href="https://www.google.com/maps/search/?api=1&query='+p.lat+","+p.lng+'" target="_blank" rel="noopener">See on map</a>';
    function draw(){
      const need=missing(),em=(k,on,t,c)=>{$(k).textContent=t;$(k).className=on?"ok":c||""};
      const wait=has.loc&&!loc&&saved.geo_status==="PENDING";
      em("ls",(loc||has.loc)&&!wait,loc?"✓ Added":wait?"To confirm":has.loc?"✓ Saved":need.includes("location")?"Missing":"",wait?"wait":"");
      if($("task")){$("task").hidden=!need.length;$("task").textContent="Not added now? The "+need.join(" and ")+(need.length>1?" become":" becomes")+" a task for the party's salesman."}
      em("ps",pic||has.photo,pic?"✓ Added":has.photo?"✓ Saved":need.includes("photo")?"Missing":"");
    }
    function setLoc(p,how,acc){loc={lat:p.lat,lng:p.lng,how,acc:acc==null?null:acc};
      say((acc!=null?"<b>± "+acc+" m</b> · ":"")+p.lat.toFixed(5)+", "+p.lng.toFixed(5)+" · "+link(p));draw()}
    if(has.loc)say(Number(saved.geo_lat).toFixed(5)+", "+Number(saved.geo_lng).toFixed(5)+" · "+link({lat:saved.geo_lat,lng:saved.geo_lng}));
    if(has.photo)db.storage.from(BUCKET).createSignedUrl(has.photo,1800).then(({data})=>{if(data&&!pic){$("img").style.backgroundImage='url("'+data.signedUrl.replace(/"/g,"%22")+'")';$("img").classList.add("on")}}).catch(()=>{});
    $("gps").onclick=()=>{
      if(!navigator.geolocation){say("This device gives no location. Use the map.",true);return}
      const my=++turn;$("gps").disabled=true;say("Finding your location…");
      navigator.geolocation.getCurrentPosition(p=>{$("gps").disabled=false;if(my!==turn)return;
        const a=Math.round(p.coords.accuracy||9999);
        if(a>MAX_ACC){say("± "+(a>=1000?(a/1000).toFixed(1)+" km":a+" m")+" is not exact enough. Stand outside the shop, or use the map.",true);return}
        $("link").value="";setLoc({lat:p.coords.latitude,lng:p.coords.longitude},"GPS",a);
      },e=>{$("gps").disabled=false;if(my===turn)say(e.code===1?"Location is not allowed on this phone. Allow it, or use the map.":"Location not found. Turn on GPS, or use the map.",true)},{enableHighAccuracy:true,timeout:15000,maximumAge:0});
    };
    $("map").onclick=async()=>{const my=++turn;try{const p=await pick(loc||(has.loc?{lat:Number(saved.geo_lat),lng:Number(saved.geo_lng)}:null));if(p&&my===turn){$("link").value="";setLoc(p,"MAP")}}catch(e){say(esc(e.message||e),true)}};
    $("link").onchange=async()=>{
      const t=$("link").value.trim();if(!t)return;const my=++turn;
      const u=(t.match(/https?:\/\/\S+/)||[])[0];let p=parse(t);
      if(!p&&u){say("Reading the link…");
        try{const {data:{session}}=await db.auth.getSession();
          const r=await fetch("/api/map-link?u="+encodeURIComponent(u),{headers:{authorization:"Bearer "+(session&&session.access_token||"")}}),j=await r.json();
          if(!r.ok)throw Error(j.error);p=j}catch(e){if(my===turn)say(esc(/JSON|fetch/i.test(e.message)?"Link not read. Pick the shop on the map.":e.message),true);return}}
      if(my!==turn)return;
      if(p)setLoc(p,"MAP");else say("Paste a Google Maps link.",true);
    };
    $("link").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();$("link").onchange()}});
    const file=async e=>{const f=e.target.files&&e.target.files[0];e.target.value="";if(!f)return;
      try{pic=await small(f);path=null;if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(pic);$("img").style.backgroundImage='url("'+url+'")';$("img").classList.add("on");draw()}
      catch(x){if(window.ERPShell&&ERPShell.toast)ERPShell.toast("Photo not readable. Take it again.","error")}};
    $("cam").onclick=()=>$("fc").click();$("gal").onclick=()=>$("fg").click();$("fc").onchange=file;$("fg").onchange=file;
    $("pk").onchange=draw;draw();
    if(at&&!has.loc){setLoc(at,"GPS",at.acc);$("lt").insertAdjacentHTML("beforeend"," · sent by the customer: check it is the shop")}
    const lm=()=>$("lm").value.trim();
    return {missing,changed:()=>!!(loc||pic||lm()!==lm0||$("pk").checked!==pk0),
      async save(id,isNew){
        const put=place=>db.rpc("lwb_party_place_save",{p_id:id,p_new:!!isNew,p_place:place});
        try{
        if(pic&&!path){
          const {data:{session}}=await db.auth.getSession(),rnd=Array.from(crypto.getRandomValues(new Uint8Array(12)),b=>"abcdefghijklmnopqrstuvwxyz0123456789"[b%36]).join("");
          const to=session.user.id+"/party-"+id+"/front-"+rnd+".jpg",up=await db.storage.from(BUCKET).upload(to,pic,{contentType:"image/jpeg",upsert:false});
          if(up.error)throw up.error;path=to;
        }
        const {data,error}=await put({...(loc||{}),photo:path,landmark:lm(),pickup_only:$("pk").checked});
        if(error)throw error;return data||{};
        }catch(e){   // the party itself is saved: its location and photo become the task
          if(!isNew)throw e;
          const r=await put({});return {error:e.message||String(e),to:r.data&&r.data.to};
        }
      }};
  }
  // One line for the message after a save.
  const told=r=>r.error?" Location / photo NOT saved: "+r.error+(r.to?" Task given to "+r.to+".":""):r.to?" Shop location / photo task given to "+r.to+".":"";
  window.LWBPartyPlace={mount,parse,told};
})();
