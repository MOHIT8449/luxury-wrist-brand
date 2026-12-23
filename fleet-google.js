// Native Google roadmap and overlays for both live vehicles and day history.
// No map service is contacted until the ERP has authorised GPS access.
window.LWBFleetMap = (() => {
  const night = [
    ['all','geometry','#182e42'],['water','geometry','#092034'],['landscape','geometry','#1d3345'],
    ['poi','geometry','#233c47'],['poi.park','geometry','#154641'],['road','geometry','#395065'],
    ['road.arterial','geometry','#476075'],['road.highway','geometry','#876941'],
    ['all','labels.text.stroke','#13283b'],['all','labels.text.fill','#adc4d5'],
    ['administrative.locality','labels.text.fill','#fff4ce'],['road.highway','labels.text.fill','#ffdd9e']
  ].map(([featureType,elementType,color])=>({featureType,elementType,stylers:[{color}]}));
  const pos=p=>Array.isArray(p)?{lat:+p[0],lng:+p[1]}:{lat:+p.lat,lng:+p.lng};
  const valid=p=>p!=null&&p.lat!=null&&p.lng!=null&&String(p.lat).trim()!==''&&String(p.lng).trim()!==''&&
    Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180&&(+p.lat!==0||+p.lng!==0);
  const id=k=>document.getElementById(k);
  let map,gm,loading=false,ready=false,dark=false,timer,items=[],traffic,info;
  function error(){
    clearTimeout(timer);
    ready=false;
    id('mapNote').hidden=false;
    id('mapNote').textContent='Google Maps unavailable. Reload to retry.';
    id('mapTools').hidden=true;
  }
  function start(key,onReady){
    if(loading)return;
    if(!key){error();return}
    loading=true;
    window.gm_authFailure=error;
    timer=setTimeout(error,18000);
    window.__lwbFleetMap=async()=>{
      try{
        gm=window.google.maps;
        await gm.importLibrary('maps');
        map=new gm.Map(id('map'),{center:{lat:21.195,lng:72.84},zoom:12,mapTypeId:'roadmap',
          styles:null,streetViewControl:false,mapTypeControl:false,fullscreenControl:false,
          gestureHandling:'cooperative',clickableIcons:false,zoomControl:true});
        traffic=new gm.TrafficLayer();
        info=new gm.InfoWindow();
        clearTimeout(timer);ready=true;
        id('mapNote').hidden=true;
        id('mapTools').hidden=false;
        id('mapTheme').onclick=()=>{
          dark=!dark;map.setOptions({styles:dark?night:null});
          id('mapTheme').textContent=dark?'Light map':'Dark map';
        };
        id('mapTraffic').onclick=()=>{
          const show=!traffic.getMap();traffic.setMap(show?map:null);
          id('mapTraffic').setAttribute('aria-pressed',String(show));
        };
      }catch{error();return}
      onReady();
    };
    if(window.google?.maps?.importLibrary){window.__lwbFleetMap();return}
    const s=document.createElement('script');
    s.onerror=error;s.async=true;
    s.src='https://maps.googleapis.com/maps/api/js?key='+encodeURIComponent(key)+'&loading=async&region=IN&language=en&callback=__lwbFleetMap';
    document.head.appendChild(s);
  }
  function clear(){
    info?.close();
    for(const overlay of items)overlay.setMap(null);
    items=[];
  }
  function pin(p,label,title,color,action,top=false){
    if(!ready||!valid(p))return;
    const position=new gm.LatLng(pos(p));
    const overlay=new gm.OverlayView();
    overlay.onAdd=function(){
      const b=document.createElement('button');
      b.type='button';b.className='fm-pin'+(top?' picked':'');
      b.textContent=label;b.title=title;b.setAttribute('aria-label',title);
      b.style.setProperty('--pin',color);
      b.onclick=()=>{
        if(action){action();return}
        const text=document.createElement('span');text.textContent=title;
        info.setContent(text);info.setPosition(position);info.open({map});
      };
      gm.OverlayView.preventMapHitsAndGesturesFrom(b);
      this.getPanes().overlayMouseTarget.appendChild(b);this.button=b;
    };
    overlay.draw=function(){
      const px=this.getProjection().fromLatLngToDivPixel(position);
      if(px&&this.button){this.button.style.left=px.x+'px';this.button.style.top=px.y+'px'}
    };
    overlay.onRemove=function(){this.button?.remove()};
    overlay.setMap(map);items.push(overlay);
  }
  function line(path,color,width=5,dashed=false,arrows=false){
    if(!ready||path.length<2)return;
    const icons=[];
    if(dashed)icons.push({icon:{path:'M 0,-1 0,1',strokeOpacity:1,scale:3},offset:'0',repeat:'14px'});
    if(arrows)icons.push({icon:{path:gm.SymbolPath.FORWARD_CLOSED_ARROW,scale:2.5,fillColor:color,fillOpacity:1,strokeOpacity:1},offset:'40px',repeat:'120px'});
    items.push(new gm.Polyline({map,path:path.map(pos),strokeColor:color,strokeOpacity:dashed?0:0.95,
      strokeWeight:width,clickable:false,icons}));
  }
  function zoom(p,z=15){
    if(ready&&valid(p)){map.setCenter(pos(p));map.setZoom(z)}
  }
  function fit(points){
    if(!ready)return;
    const validPoints=points.filter(p=>Array.isArray(p)?valid({lat:p[0],lng:p[1]}):valid(p)).map(pos);
    if(!validPoints.length){zoom({lat:21.195,lng:72.84},12);return}
    const bounds=new gm.LatLngBounds();
    validPoints.forEach(p=>bounds.extend(p));
    if(bounds.getNorthEast().equals(bounds.getSouthWest())){zoom(validPoints[0]);return}
    map.fitBounds(bounds,{top:68,left:46,right:50,bottom:42});
  }
  // One explicit estimate per request, never per GPS refresh.
  async function estimate(from,to){
    if(!ready||!valid(from)||!valid(to))throw Error();
    const {DirectionsService}=await gm.importLibrary('routes');
    const result=await new DirectionsService().route({origin:pos(from),destination:pos(to),travelMode:'DRIVING',
      region:'in',drivingOptions:{departureTime:new Date(),trafficModel:'bestguess'}});
    const route=result.routes[0],leg=route.legs[0];
    return {path:route.overview_path.map(p=>[p.lat(),p.lng()]),km:(leg.distance.value/1000).toFixed(1),
      seconds:(leg.duration_in_traffic||leg.duration).value,at:Date.now(),notice:[route.copyrights,...(route.warnings||[])].filter(Boolean).join(' ')};
  }
  return {start,clear,valid,fit,pin,line,zoom,estimate,ready:()=>ready};
})();
