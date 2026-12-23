/* LUXURY WRIST BRAND ERP — small live map of the vehicle in the PO tracking popup (Mohit, 10 Dec 2026).
   "Out for delivery" -> a Rapido-style small map: the truck now, the party pin, the road it took today,
   how far it still is, and "Reached" when the GPS saw it at the party.
   Only for Admin, Sales Head, Godown Manager (lwb_gps_can_view): others see nothing, as for GPS Vehicles.
   Data: /api/gps (live, token stays on the server), lwb_gps_trips (party pin + reached time),
   lwb_gps_points_day (today's road). LWBPoMap.show(box, {db, order_no, vehicle_no, since}). */
(function(){
  "use strict";
  if(window.LWBPoMap)return;
  const key=v=>String(v||"").toUpperCase().replace(/[^A-Z0-9]/g,"");
  const same=(a,b)=>!!a&&!!b&&(a===b||(a.length>=6&&b.includes(a))||(b.length>=6&&a.includes(b)));
  const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const time=v=>v?new Date(v).toLocaleTimeString("en-IN",{hour:"2-digit",minute:"2-digit",hour12:true,timeZone:"Asia/Kolkata"}):"";
  const ago=v=>{if(!v)return "no time";const m=Math.round((Date.now()-new Date(v))/6e4);return m<1?"just now":m<60?m+" min ago":Math.floor(m/60)+" h "+(m%60)+" min ago"};
  function meters(a,b,c,d){const R=6371000,r=x=>x*Math.PI/180,h=Math.sin(r(c-a)/2)**2+Math.cos(r(a))*Math.cos(r(c))*Math.sin(r(d-b)/2)**2;return 2*R*Math.asin(Math.min(1,Math.sqrt(h)))}
  let css=false,leaflet=null,gKey=null,gReady=null;
  function addCss(){
    if(css)return;css=true;
    const s=document.createElement("style");s.textContent=
      ".pm{border:1px solid #dfe5ec;border-radius:10px;overflow:hidden;margin:10px 0;background:#fff}"+
      ".pm-top{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:7px 10px;font-size:12.5px;color:#56677a;border-bottom:1px solid #eef1f5}"+
      ".pm-top b{color:#1b2f4b}.pm-top .grow{flex:1}.pm-top a{color:#235695;font-weight:700;text-decoration:none;white-space:nowrap}"+
      ".pm-bd{font-size:11px;font-weight:800;border-radius:10px;padding:2px 8px;white-space:nowrap}"+
      ".pm-bd.run{background:#e3f3ea;color:#16803c}.pm-bd.idle{background:#fff2dc;color:#8a5a00}.pm-bd.off{background:#fdecef;color:#c0262d}.pm-bd.lost{background:#eef1f5;color:#56677a}.pm-bd.ok{background:#16803c;color:#fff}"+
      ".pm-km{font-size:15px;font-weight:800;color:#235695;white-space:nowrap}"+
      ".pm-map{height:220px;background:#ebedef}"+
      ".pm-msg{padding:10px;font-size:12.5px;color:#56677a}"+
      ".pm-mk{display:grid;place-items:center;border-radius:50%;color:#fff;font:15px/1 Arial;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)}"+
      ".pm-pin{width:24px;height:24px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);display:grid;place-items:center;border:2px solid #fff;box-shadow:0 2px 5px rgba(0,0,0,.4)}"+
      ".pm-pin span{transform:rotate(45deg);color:#fff;font:800 11px/1 Arial}.pm-pin.g{background:#16803c}.pm-pin.p{background:#c0262d}"+
      ".leaflet-tooltip.pm-lbl{background:#102947;color:#fff;border:0;border-radius:4px;font:700 11px/1.1 Arial,sans-serif;padding:3px 6px}.leaflet-tooltip.pm-lbl:before{border-top-color:#111}"+
      "@media(max-width:560px){.pm-map{height:190px}}";
    document.head.appendChild(s);
  }
  function loadLeaflet(){
    if(window.L)return Promise.resolve();
    if(leaflet)return leaflet;
    leaflet=new Promise((ok,bad)=>{
      const l=document.createElement("link");l.rel="stylesheet";l.href="assets/leaflet/leaflet.css";document.head.appendChild(l);
      const s=document.createElement("script");s.src="assets/leaflet/leaflet.js";s.onload=ok;s.onerror=bad;document.head.appendChild(s);
    });
    return leaflet;
  }
  // Google map tiles when the server has the key (same look as GPS Vehicles); CARTO until then.
  function google(k){
    if(!k)return Promise.resolve(false);
    if(gReady&&gKey===k)return gReady;
    gKey=k;
    gReady=new Promise(ok=>{
      window.__pmG=()=>{const m=document.createElement("script");m.src="assets/leaflet/Leaflet.GoogleMutant.js";m.onload=()=>ok(true);m.onerror=()=>ok(false);document.head.appendChild(m)};
      if(window.google&&window.google.maps){window.__pmG();return}
      const s=document.createElement("script");s.onerror=()=>ok(false);
      s.src="https://maps.googleapis.com/maps/api/js?key="+encodeURIComponent(k)+"&region=IN&language=en&loading=async&callback=__pmG";
      document.head.appendChild(s);
    });
    return gReady;
  }
  function state(v){
    if(v.lat==null||!v.at||Date.now()-new Date(v.at)>30*6e4)return ["lost","No GPS data"];
    if((v.speed||0)>3||v.motion===true)return ["run","Running"];
    if(v.ignition===true)return ["idle","Standing, engine ON"];
    return ["off","Stopped"];
  }
  let map=null;
  async function show(box,o){
    if(!box)return;
    box.hidden=true;box.innerHTML="";
    if(map){try{map.remove()}catch(e){}map=null}
    const db=o&&o.db,vk=key(o&&o.vehicle_no);
    if(!db||!vk)return;
    const id=String(o.order_no||"")+"|"+vk;box.dataset.pm=id;
    const can=await db.rpc("lwb_gps_can_view");
    if(can.error||!can.data||!can.data.ok||box.dataset.pm!==id)return;
    addCss();
    box.hidden=false;
    box.innerHTML='<div class="pm"><div class="pm-msg">🛰 Loading live vehicle…</div></div>';
    try{
      const {data:{session}}=await db.auth.getSession();
      const [r,t,p,,ph0]=await Promise.all([
        fetch("/api/gps",{headers:{authorization:"Bearer "+(session&&session.access_token)},cache:"no-store"}).then(x=>x.json().then(j=>x.ok?j:Promise.reject(Error(j.error||"GPS error")))),
        db.rpc("lwb_gps_trips",{p_day:null}),
        db.rpc("lwb_gps_points_day",{p_day:null,p_vehicle:vk}),
        loadLeaflet(),
        // Driver's phone (Driver login): shown when the vehicle GPS device is silent (16 Dec 2026).
        db.rpc("lwb_po_driver_phone",{p_order_no:String(o.order_no||"")}).then(x=>x,()=>({data:null}))]);
      if(box.dataset.pm!==id)return;
      let v=(r.vehicles||[]).find(x=>same(key(x.name||x.id),vk));
      const td=t.data||{},trip=(td.trips||[]).find(x=>same(x.vehicle_key,vk)&&String(x.order_no)===String(o.order_no));
      const g=td.godown&&td.godown.lat!=null?td.godown:null;
      const ph=ph0&&ph0.data&&ph0.data.lat!=null&&Date.now()-new Date(ph0.data.at)<=30*6e4?ph0.data:null;
      if(!v&&!ph){box.innerHTML='<div class="pm"><div class="pm-msg">🛰 '+esc(o.vehicle_no)+' has no GPS device in Reflect Tracker, so no live map.</div></div>';return}
      let [st,stT]=v?state(v):["lost","No GPS data"];const reached=trip&&trip.reached_at;
      // Vehicle GPS silent but the driver's phone is live: the phone is the truck on the map.
      const usePh=st==="lost"&&ph;
      if(usePh){v={name:(v&&v.name)||o.vehicle_no,lat:ph.lat,lng:ph.lng,speed:ph.speed?Math.round(ph.speed):0,at:ph.at};st="run";stT="📱 Driver phone live"}
      const far=trip&&trip.lat!=null&&v.lat!=null?meters(v.lat,v.lng,trip.lat,trip.lng)/1000:null;
      const since=o.since?new Date(o.since).getTime():Date.now()-6*36e5;
      const road=(Array.isArray(p.data)?p.data:[]).filter(x=>new Date(x[1]).getTime()>=since-10*6e4).map(x=>[Number(x[2]),Number(x[3])]);
      box.innerHTML='<div class="pm"><div class="pm-top">🚚 <b>'+esc(v.name||o.vehicle_no)+"</b>"+
        (reached?'<span class="pm-bd ok">✓ Reached party '+time(reached)+"</span>":'<span class="pm-bd '+st+'">'+stT+(v.speed?" · "+v.speed+" km/h":"")+"</span>")+
        (!reached&&far!=null?'<span class="pm-km">'+(far<1?Math.round(far*1000)+" m":far.toFixed(1)+" km")+'</span><span>to party</span>':"")+
        (trip&&trip.lat==null?'<span>Party not pinned on map</span>':"")+
        '<span class="grow"></span><span>'+esc(ago(v.at))+'</span><a href="vehicle-gps.html?route='+encodeURIComponent(vk)+'">Open GPS ↗</a></div><div class="pm-map"></div></div>';
      if(v.lat==null)return;
      const el=box.querySelector(".pm-map");
      map=L.map(el,{zoomControl:true,attributionControl:true});
      let base=L.tileLayer("https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",{maxZoom:20,subdomains:"abcd",attribution:"&copy; OpenStreetMap &copy; CARTO"}).addTo(map);
      google(r.maps_key).then(okG=>{if(okG&&map&&L.gridLayer.googleMutant){const gl=L.gridLayer.googleMutant({type:"roadmap",maxZoom:21});gl.addTo(map);map.removeLayer(base);base=gl}});
      const pts=[[v.lat,v.lng]];
      const pin=(c,txt)=>L.divIcon({className:"",html:'<div class="pm-pin '+c+'"><span>'+txt+"</span></div>",iconSize:[24,24],iconAnchor:[4,28]});
      if(road.length>1){L.polyline(road,{color:"#235695",weight:4,opacity:.85}).addTo(map);pts.push(...road)}
      if(g){L.marker([g.lat,g.lng],{icon:pin("g","G")}).bindTooltip("Godown").addTo(map);pts.push([g.lat,g.lng])}
      if(trip&&trip.lat!=null){
        L.marker([trip.lat,trip.lng],{icon:pin("p",reached?"✓":"P"),zIndexOffset:200}).bindTooltip(esc(trip.party_name),{className:"pm-lbl",direction:"right",offset:[14,-14],permanent:true}).addTo(map);
        if(!reached)L.polyline([[v.lat,v.lng],[trip.lat,trip.lng]],{color:"#5b6b78",weight:2,dashArray:"6 6"}).addTo(map);
        pts.push([trip.lat,trip.lng]);
      }
      const col={run:"#16803c",idle:"#d4a106",off:"#c0262d",lost:"#8a94a0"}[st];
      L.marker([v.lat,v.lng],{icon:L.divIcon({className:"",html:'<div class="pm-mk" style="width:28px;height:28px;background:'+col+'">🚚</div>',iconSize:[28,28],iconAnchor:[14,14]}),zIndexOffset:500})
        .bindTooltip(esc(key(v.name||o.vehicle_no))+(v.speed?" · "+v.speed+" km/h":""),{className:"pm-lbl",direction:"top",offset:[0,-15],permanent:true}).addTo(map);
      setTimeout(()=>{if(!map)return;map.invalidateSize();pts.length>1?map.fitBounds(pts,{padding:[28,28],maxZoom:16}):map.setView(pts[0],14)},50);
    }catch(e){if(box.dataset.pm===id)box.innerHTML='<div class="pm"><div class="pm-msg">⚠ Live map: '+esc(e.message||e)+"</div></div>"}
  }
  function hide(box){if(map){try{map.remove()}catch(e){}map=null}if(box){box.hidden=true;box.innerHTML="";box.dataset.pm=""}}
  window.LWBPoMap={show,hide};
})();
