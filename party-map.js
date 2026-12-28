/* LUXURY WRIST BRAND ERP — Party Map (Mohit, 28 Dec 2026): which party is in which taluka of Surat district.
   A tab of party-shops.html. The area comes only from the saved shop location, never guessed from the name, address or
   pin code; a party without one is listed under "Not on the map".
   Boundaries: assets/surat-talukas.json (geoBoundaries.org, ODbL). Inside an area the list is
   grouped by the place written in brackets in the party name, e.g. (PANDESARA).
   Party locations stay in the browser: the map server is only asked for street pictures, and only when zoomed in. */
(function(){
  const NEAR=300;      // metres: a shop this close outside a boundary (river bank, coast, border road) belongs to that area
  const GODOWN=150;    // metres: a location this close to our own godown was probably not saved at the shop
  const OUT="Outside Surat district",NONE="Not on the map";
  const KX=111320*Math.cos(21.2*Math.PI/180),KY=110700;   // metres in one degree here
  const css=`
.pm-wrap{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(300px,1fr)}
.pm-map{height:min(66vh,620px);min-height:420px;background:#e8edf3;position:relative;z-index:0}
#mapBox{scroll-margin-top:64px}
.pm-side{border-left:1px solid var(--erp-line);max-height:min(66vh,620px);min-height:420px;overflow:auto}
.pm-map .leaflet-container{font:inherit}
.pm-lb{background:none!important;border:0!important}
.pm-lb span{position:absolute;transform:translate(-50%,-50%);white-space:nowrap;text-align:center;font:600 11.5px/1.15 "Fira Sans",system-ui,sans-serif;color:#102947;text-shadow:0 0 3px #fff,0 0 3px #fff,0 0 3px #fff;pointer-events:none}
.pm-lb b{display:block;font-size:16px;font-weight:800}.pm-lb .z b{color:#8a96a5;font-size:13px}
.pm-area{display:grid;grid-template-columns:minmax(0,1fr) auto 14px;gap:2px 10px;align-items:center;width:100%;border:0;border-bottom:1px solid #f0f2f5;background:none;padding:9px 12px;font:inherit;text-align:left;cursor:pointer;color:#1c2730;border-radius:0!important}
.pm-area:hover{background:#f6f8fb}.pm-area b{font-size:14px}.pm-area .n{font-size:17px;font-weight:800;color:#102947}.pm-area .go{color:#8a96a5}
.pm-area .bar{grid-column:1/-1;height:4px;border-radius:2px;background:#eceff3;overflow:hidden}.pm-area .bar i{display:block;height:100%;background:#1a4170}
.pm-area.zero b,.pm-area.zero .n{color:#8a96a5;font-weight:600}.pm-area.warn .n,.pm-area.warn b{color:#c62828}
.pm-head{display:flex;gap:10px;align-items:center;padding:8px 12px;border-bottom:1px solid var(--erp-line);position:sticky;top:0;background:#fff;z-index:2}
.pm-head b{flex:1;font-size:15px;min-width:0}.pm-head b em{font-style:normal;color:#102947;font-size:17px}
.pm-head .sl-btn{height:36px;flex:none}
.pm-row{display:flex;gap:8px;align-items:center;padding:8px 12px;border-bottom:1px solid #f0f2f5}
.pm-row .who{flex:1;min-width:0;border:0;background:none;padding:0;text-align:left;font:inherit;color:inherit;cursor:pointer;min-height:36px}
.pm-row .who b{display:block;font-size:13.5px;overflow-wrap:anywhere;color:#1c2730}.pm-row .who small{display:block;color:var(--erp-muted);font-size:12px}
.pm-row a,.pm-row .ph{flex:none;width:38px;height:38px;border:1.5px solid var(--erp-line);border-radius:6px!important;background:#fff;display:inline-flex;align-items:center;justify-content:center;text-decoration:none;padding:0!important;cursor:pointer;font-size:16px}
.pm-tag{display:inline-block;font-size:11px;font-weight:700;border-radius:10px;padding:1px 7px;margin-top:2px;background:#fef3c7;color:#92400e}
.pm-tag.r{background:#fdecea;color:#c62828}
.pm-none{padding:16px 12px;color:var(--erp-muted)}
.pm-pop b{display:block;font-size:14px;margin-bottom:2px}.pm-pop a{display:inline-block;margin-top:6px;font-weight:700}
@media(max-width:900px){.pm-wrap{grid-template-columns:minmax(0,1fr)}.pm-map{height:330px;min-height:0}.pm-side{border-left:0;border-top:1px solid var(--erp-line);max-height:none;min-height:0;overflow:visible}.pm-head{position:static}}`;
  const {esc,fmt}=window.LWBSales;
  let geo=null,geoWait=null,map=null,layer=null,dots=null,labels=null,tiles=null,box=null,area="",D=null,byId=new Map();

  // ---- Which area is this point in? ----
  const rings=g=>(g.type==="MultiPolygon"?g.coordinates:[g.coordinates]);
  function inRing(x,y,r){
    let c=false;
    for(let i=0,j=r.length-1;i<r.length;j=i++)if((r[i][1]>y)!==(r[j][1]>y)&&x<(r[j][0]-r[i][0])*(y-r[i][1])/(r[j][1]-r[i][1])+r[i][0])c=!c;
    return c;
  }
  const inside=(x,y,g)=>rings(g).some(p=>inRing(x,y,p[0])&&!p.slice(1).some(h=>inRing(x,y,h)));
  function metres(x,y,g){   // to the nearest boundary line
    let best=Infinity;
    rings(g).forEach(p=>p.forEach(r=>{for(let i=1;i<r.length;i++){
      const ax=(r[i-1][0]-x)*KX,ay=(r[i-1][1]-y)*KY,bx=(r[i][0]-x)*KX,by=(r[i][1]-y)*KY,dx=bx-ax,dy=by-ay,l=dx*dx+dy*dy,
        t=l?Math.max(0,Math.min(1,-(ax*dx+ay*dy)/l)):0;
      best=Math.min(best,Math.hypot(ax+t*dx,ay+t*dy))}}));
    return best;
  }
  function find(features,lat,lng){
    const x=Number(lng),y=Number(lat);
    let f=features.find(k=>inside(x,y,k.geometry));
    if(!f){let m=NEAR;features.forEach(k=>{const d=metres(x,y,k.geometry);if(d<=m){m=d;f=k}})}
    return f?f.properties.a:OUT;
  }

  // "JAI AMBE (VED ROAD)" -> VED ROAD. Only a heading in the list; the area itself comes from the location.
  const placeOf=n=>{const m=String(n||"").toUpperCase().match(/\(([^()]+)\)\s*$/);return m?m[1].trim().replace(/\s+/g," "):""};
  function places(L){
    const G=new Map();L.forEach(p=>{if(!G.has(p.place))G.set(p.place,[]);G.get(p.place).push(p)});
    return [...G].sort((a,b)=>!a[0]-!b[0]||b[1].length-a[1].length||a[0].localeCompare(b[0]));
  }
  const mid=(L,k)=>L.map(p=>Number(p[k])).sort((a,b)=>a-b)[L.length>>1];

  function load(){
    return geoWait||(geoWait=fetch("assets/surat-talukas.json").then(r=>{if(!r.ok)throw Error("map "+r.status);return r.json()}).then(j=>geo=j).catch(e=>{geoWait=null;throw e}));
  }
  const SHADE=["#f1f4f8","#cfe0f3","#a5c6e8","#79a9da","#4d88c4"];
  const shade=n=>SHADE[!n?0:n<10?1:n<20?2:n<60?3:4];
  const areas=()=>Object.keys(geo.labels);
  const inArea=a=>a===NONE?D.rest:D.on.filter(p=>p.area===a);

  function sizeOf(){return map&&map.getSize().x<560}
  function paint(){
    const n={};D.on.forEach(p=>{n[p.area]=(n[p.area]||0)+1});
    layer.setStyle(f=>{const a=f.properties.a,on=area===a;
      return {fillColor:shade(n[a]||0),fillOpacity:map.hasLayer(tiles)?.18:area&&!on?.45:.95,color:on?"#ff6a13":"#fff",weight:on?2.5:1.5}});
    layer.eachLayer(l=>{if(l.feature.properties.a===area)l.bringToFront()});
    labels.clearLayers();const used=[];
    const put=(at,name,c)=>L.marker([at[1],at[0]],{interactive:false,keyboard:false,icon:L.divIcon({className:"pm-lb",iconSize:[0,0],html:"<span"+(c?"":' class="z"')+">"+esc(name)+"<b>"+fmt(c)+"</b></span>"})}).addTo(labels);
    if(!map.hasLayer(tiles)){
      Object.entries(geo.labels).forEach(([a,at])=>{if(area!==a)put(at,a,n[a]||0)});
      if(area)places(inArea(area)).filter(([z,A])=>z&&A.length>=5).forEach(([z,A])=>{   // biggest first; a name that would cover another is left out
        const at=[mid(A,"lng"),mid(A,"lat")],q=map.latLngToContainerPoint([at[1],at[0]]),w=z.length*4+8;
        if(used.some(u=>Math.abs(u.x-q.x)<u.w+w&&Math.abs(u.y-q.y)<34))return;
        used.push({x:q.x,y:q.y,w});put(at,z,A.length)});
    }
    dots.clearLayers();
    const big=map.getZoom()>=11.5;
    D.on.forEach(p=>{
      if(area&&area!==p.area)return;
      const m=L.circleMarker([p.lat,p.lng],{radius:big?7:sizeOf()?2:3,weight:big?1.5:.5,color:"#fff",fillColor:p.odd?"#c62828":"#ff6a13",fillOpacity:.95,interactive:big});
      if(big)m.bindPopup(()=>'<div class="pm-pop"><b>'+esc(p.party)+"</b>"+esc([p.area,p.owner_name||"No salesman"].join(" · "))+'<br><a target="_blank" rel="noopener" href="'+gm(p)+'">🗺 Open in Google Maps</a></div>');
      m.addTo(dots);byId.set(p.id,m);
    });
  }
  const gm=p=>"https://www.google.com/maps/search/?api=1&query="+Number(p.lat)+","+Number(p.lng);
  function fit(){
    const b=L.latLngBounds([]);
    layer.eachLayer(l=>{if(!area||area===OUT||area===NONE||l.feature.properties.a===area)b.extend(l.getBounds())});
    if(area===OUT)inArea(OUT).forEach(p=>b.extend([p.lat,p.lng]));
    map.fitBounds(b,{padding:[8,8],animate:false});
  }
  function pick(a){area=a;fit();street();side();if(a&&innerWidth<=900)box.scrollIntoView({block:"start",behavior:"smooth"})}
  // Streets show only when zoomed in; the whole district is just the taluka shapes.
  function street(){const on=map.getZoom()>=12.5;if(on!==map.hasLayer(tiles))on?tiles.addTo(map):tiles.remove();paint()}

  function side(){
    const S=box.querySelector(".pm-side");S.scrollTop=0;
    if(!area){
      const L=areas().map(a=>[a,inArea(a).length]).sort((x,y)=>y[1]-x[1]||x[0].localeCompare(y[0])),max=Math.max(1,...L.map(x=>x[1])),out=inArea(OUT).length;
      const btn=(a,n,c)=>'<button type="button" class="pm-area '+c+'" data-area="'+esc(a)+'"><b>'+esc(a)+'</b><span class="n">'+fmt(n)+'</span><span class="go">›</span>'+(c?"":'<span class="bar"><i style="width:'+Math.round(n/max*100)+'%"></i></span>')+"</button>";
      S.innerHTML='<div class="pm-head"><b><em>'+fmt(D.on.length)+"</em> of "+fmt(D.on.length+D.rest.length)+" parties on the map</b></div>"+
        (D.rest.length?btn(NONE,D.rest.length,"warn"):"")+(out?btn(OUT,out,"warn"):"")+L.map(([a,n])=>btn(a,n,n?"":"zero")).join("");
      return;
    }
    const L=inArea(area),head='<div class="pm-head"><b>'+esc(area)+" · <em>"+fmt(L.length)+'</em></b><button type="button" class="sl-btn ghost" data-area="">‹ All areas</button></div>';
    if(area===NONE){S.innerHTML=head+'<div class="ps-why">No confirmed or waiting shop location, so the area is not known. Save it at the shop and the party comes on the map by itself.</div>'+L.map(x=>D.row(x,x.pickup)).join("");return}
    const line=p=>'<div class="pm-row"><button type="button" class="who" data-dot="'+esc(p.id)+'"><b>'+esc(p.party)+"</b><small>"+esc([p.code,D.all?p.owner_name||"No salesman":""].filter(Boolean).join(" · "))+"</small>"+
      (p.odd?'<span class="pm-tag r">At our godown, check location</span>':p.status==="WAITING"?'<span class="pm-tag">⏳ To confirm</span>':"")+
      '</button><button type="button" class="ph" data-view="'+esc(p.id)+'" aria-label="Photo of '+esc(p.party)+'">📷</button><a target="_blank" rel="noopener" href="'+gm(p)+'" aria-label="Google Maps, '+esc(p.party)+'">🗺</a></div>';
    const name=(a,b)=>a.party.localeCompare(b.party),G=places(L.sort(name));
    S.innerHTML=head+(L.length?G.map(([z,A])=>'<div class="ps-group">'+esc(z||"Place not in name")+" · "+fmt(A.length)+"</div>"+A.map(line).join("")).join(""):'<div class="pm-none">No party with a saved location here.</div>');
  }

  function build(){
    if(!document.getElementById("pmCss")){const s=document.createElement("style");s.id="pmCss";s.textContent=css;document.head.append(s)}
    box.innerHTML='<div class="pm-wrap"><div class="pm-map" role="region" aria-label="Map of Surat district"></div><div class="pm-side"></div></div>';
    map=L.map(box.querySelector(".pm-map"),{zoomSnap:.25,minZoom:8,maxZoom:18,scrollWheelZoom:false,renderer:L.svg({padding:1})});
    map.attributionControl.setPrefix(false).addAttribution('Boundaries: <a href="https://www.geoboundaries.org" target="_blank" rel="noopener">geoBoundaries</a> (ODbL)');
    tiles=L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'});
    layer=L.geoJSON(geo,{onEachFeature:(f,l)=>l.on("click",()=>{if(area!==f.properties.a)pick(f.properties.a)})}).addTo(map);
    labels=L.layerGroup().addTo(map);dots=L.layerGroup().addTo(map);
    fit();map.on("zoomend",street);
    box.addEventListener("click",e=>{
      const a=e.target.closest("[data-area]");if(a){pick(a.dataset.area);return}
      const d=e.target.closest("[data-dot]"),p=d&&D.on.find(x=>x.id===d.dataset.dot);
      if(p){map.setView([p.lat,p.lng],16,{animate:false});street();const m=byId.get(p.id);if(m)m.openPopup();if(innerWidth<=900)box.scrollIntoView({block:"start",behavior:"smooth"})}
    });
  }
  /* show({box, saved, rest, all, row, leaflet}): saved = shops with a location; rest = parties without one ({..., pickup});
     row(x, pickup) = the page's own line for such a party. Called again on every search, filter and reload. */
  async function show(o){
    const again=box&&map;box=o.box;
    if(!again)box.innerHTML='<div class="pm-none">Loading map…</div>';
    try{await Promise.all([load(),o.leaflet()])}catch(e){if(!map)box.innerHTML='<div class="pm-none">The map could not be loaded. Check the internet and press Refresh.</div>';return}
    if(box.hidden)return;
    D={all:o.all,row:o.row,rest:o.rest,on:o.saved.map(p=>({...p,area:find(geo.features,p.lat,p.lng),place:placeOf(p.party),odd:p.godown_m!=null&&Number(p.godown_m)<GODOWN}))};
    byId=new Map();
    if(!map)build();else map.invalidateSize();
    street();side();
  }
  window.LWBPartyMap={show,find};
})();
