// One marker per active Fleet Master registration, regardless of the number of POs.
(() => {
  const key=s=>String(s||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  let seq=0,map,timer,last='',focus='',loader;
  function leaflet(){
    if(window.L)return Promise.resolve();
    return loader ||= new Promise((ok,bad)=>{
      const l=document.createElement('link'),s=document.createElement('script');
      l.rel='stylesheet';l.href='assets/leaflet/leaflet.css';s.src='assets/leaflet/leaflet.js';
      s.onload=ok;s.onerror=()=>{loader=null;bad()};document.head.append(l,s);
    });
  }
  function gpsFor(k,points,plates){
    const matches=points.filter(v=>{
      const name=key(v.name),id=key(v.id);
      if(plates.has(name))return name===k;
      if(plates.has(id))return id===k;
      return k.length>=6&&name.includes(k)&&[...plates].filter(p=>name.includes(p)).length===1;
    });
    return matches.filter(v=>v.lat!=null&&v.lng!=null&&Math.abs(v.lat)<=90&&Math.abs(v.lng)<=180&&
      (+v.lat||+v.lng)&&Number.isFinite(Date.parse(v.at))).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))[0];
  }
  async function show(db,orders,role,force=false){
    const root=document.getElementById('outFleet');
    if(!root)return;
    if(!['admin','manager','warehouse'].includes(role)||!orders.length){
      seq++;clearTimeout(timer);last='';focus='';map?.remove();map=null;root.hidden=true;root.replaceChildren();return;
    }
    const ids=orders.map(o=>o.id),sig=ids.join(',');
    if(!force&&sig===last)return;
    last=sig;clearTimeout(timer);
    const n=++seq;
    root.hidden=false;
    if(!map)root.textContent='Checking delivery vehicles…';
    try{
      const [f,session]=await Promise.all([db.rpc('lwb_gps_vehicles'),db.auth.getSession()]);
      if(f.error||!session.data.session)throw Error();
      const plates=new Set(f.data.map(v=>key(v.vehicle_no)).filter(Boolean));
      const journey=new Map();
      for(let i=0;i<ids.length;i+=100){
        const r=await db.rpc('lwb_po_journey',{p_ids:ids.slice(i,i+100)});
        if(r.error)throw Error();
        for(const a of r.data||[])journey.set(a.order_id,key(a.vehicle_no));
      }
      if(n!==seq)return;
      const groups=new Map(),other=new Set();let missing=0;
      for(const id of ids){
        const k=journey.get(id);
        if(!k){missing++;continue}
        if(!plates.has(k)){other.add(k);continue}
        groups.set(k,(groups.get(k)||0)+1);
      }
      let points=[],offline=false;
      if(groups.size)try{
        const r=await fetch('/api/gps',{cache:'no-store',headers:{authorization:'Bearer '+session.data.session.access_token},signal:AbortSignal.timeout(15000)});
        if(!r.ok)throw Error();
        points=(await r.json()).vehicles||[];
      }catch{offline=true}
      if(n!==seq)return;
      const data=[...groups].map(([k,count])=>{
        const v=gpsFor(k,points,plates),age=v?(Date.now()-Date.parse(v.at))/60000:Infinity;
        return {k,count,v,live:age>=-1&&age<=30};
      });
      // A fresh driver phone fix is a labelled fallback, never a second marker.
      const pending=data.filter(d=>!d.live);
      async function phone(){
        while(pending.length&&n===seq){
          const d=pending.shift(),o=orders.find(x=>journey.get(x.id)===d.k);
          if(!o?.order_no)continue;
          try{
            const {data:v}=await db.rpc('lwb_po_driver_phone',{p_order_no:String(o.order_no)});
            const age=Date.now()-Date.parse(v?.at);
            if(age>=-60000&&age<=1800000&&v.lat!=null&&v.lng!=null&&Math.abs(v.lat)<=90&&Math.abs(v.lng)<=180&&(+v.lat||+v.lng)){
              d.v=v;d.live=true;d.phone=true;
            }
          }catch{}
        }
      }
      await Promise.all(Array.from({length:Math.min(4,pending.length)},phone));
      if(n!==seq)return;
      const live=data.filter(x=>x.live);
      map?.remove();map=null;
      root.innerHTML='<div class="fbLine"><b>Out for delivery · '+groups.size+' / '+plates.size+' vehicles</b><button type="button">↻ Refresh GPS</button></div>'+
        '<div>'+ids.length+' PO · '+live.length+' on map · '+(groups.size-live.length)+' without fresh GPS</div>'+
        (other.size?'<div>Outside active fleet · '+[...other].join(', ')+'</div>':'')+
        (missing?'<div>'+missing+' PO without vehicle number</div>':'')+
        '<div class="fbMap" hidden></div><div class="fbDetail" hidden></div><div class="fbPins"></div><small>'+(offline?'Vehicle GPS service unavailable':'GPS refreshes every minute · readings older than 30 min excluded')+'</small>';
      root.querySelector('button').onclick=()=>show(db,orders,role,true);
      const box=root.querySelector('.fbMap');
      const detail=root.querySelector('.fbDetail');
      let line,selection=0;
      function all(){
        selection++;focus='';detail.hidden=true;
        if(line){line.remove();line=null}
        map.fitBounds(live.map(d=>d.pin.getLatLng()),{padding:[40,45],maxZoom:15});
      }
      async function choose(d){
        const turn=++selection;
        focus=d.k;
        if(line){line.remove();line=null}
        map.setView(d.pin.getLatLng(),16);
        const list=orders.filter(o=>journey.get(o.id)===d.k);
        const speed=Number.isFinite(d.v.speed)?Math.round(d.v.speed)+' km/h':'Speed unknown';
        detail.hidden=false;
        detail.innerHTML='<div class="fbLine"><b>'+d.k+' · '+d.count+' PO</b><button type="button">All vehicles</button></div><strong>'+speed+'</strong> · '+(d.phone?'Driver phone':'Vehicle GPS')+' · '+new Date(d.v.at).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata'})+'<div></div><small>Checking GPS trail…</small>';
        detail.querySelector('button').onclick=all;
        detail.querySelector('div:last-of-type').textContent=list.map(o=>[o.order_no,o.customer_name].filter(Boolean).join(' · ')).join(' / ');
        const note=detail.querySelector('small');
        try{
          const since=Math.min(...list.map(o=>Date.parse(o.out)).filter(Number.isFinite));
          const {data:pts}=await db.rpc('lwb_gps_points_day',{p_day:null,p_vehicle:d.k});
          if(n!==seq||turn!==selection)return;
          const path=(pts||[]).filter(x=>Date.parse(x[1])>=since&&x[2]!=null&&x[3]!=null&&Math.abs(x[2])<=90&&Math.abs(x[3])<=180).map(x=>[+x[2],+x[3]]);
          if(path.length<2){note.textContent='No GPS trail since dispatch today';return}
          line=L.polyline(path,{color:'#008678',weight:5,opacity:.88}).addTo(map);
          map.fitBounds(line.getBounds().extend(d.pin.getLatLng()),{padding:[35,45],maxZoom:16});
          note.textContent='Recorded GPS trail · today since dispatch';
        }catch{note.textContent='GPS trail unavailable'}
      }
      if(live.length)try{
        await leaflet();if(n!==seq)return;
        box.hidden=false;
        map=L.map(box,{scrollWheelZoom:false});
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
          maxZoom:19, attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        }).addTo(map);
        for(const d of live){
          const pos=[+d.v.lat,+d.v.lng];
          const angle=Number(d.v.course)||0;
          const icon=L.divIcon({className:'fbVan',iconSize:[28,40],html:'<div style="transform:rotate('+angle+'deg)"><i></i></div>'});
          d.pin=L.marker(pos,{icon}).addTo(map).bindTooltip(d.k.slice(-4),{permanent:true,direction:'top',offset:[0,-19]}).on('click',()=>choose(d));
        }
        const selected=live.find(d=>d.k===focus);
        if(selected)choose(selected);else all();
      }catch{box.hidden=false;box.textContent='Map unavailable. See vehicle list below.'}
      if(n!==seq)return;
      for(const d of data){
        const b=document.createElement('button');b.type='button';
        b.innerHTML=d.k+' · '+d.count+' PO<small>'+(d.v?(d.live?(d.phone?'Phone GPS':d.v.speed>3||d.v.motion?'Moving':d.v.speed==null?'GPS':'Stopped'):'Old GPS')+' · '+new Date(d.v.at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'GPS unavailable')+'</small>';
        if(d.pin)b.onclick=()=>choose(d);
        else b.disabled=true;
        root.querySelector('.fbPins').append(b);
      }
    }catch{
      if(n===seq){map?.remove();map=null;root.textContent='Vehicle overview unavailable. Retrying in one minute.'}
    }finally{
      if(n===seq)timer=setTimeout(()=>show(db,orders,role,true),60000);
    }
  }
  window.LWBOutFleet={show};
})();
