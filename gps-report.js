/* GPS reports (Mohit, 9 Dec 2026): works out the Reflect Tracker style reports from the points we save
   every minute (lwb_gps_points_day rows: [vehicle_key, at, lat, lng, speed, ignition, odometer_km, address]).
   LWBGps.analyse(rows, {overspeed}) -> {km, run, idle, stop, nodata (minutes), maxSpeed, firstRun, lastRun,
     stops[], trips[], ignition[], overspeed[], line[[lat,lng]], last}
   Rules: Running = speed above 3 km/h; Idle = engine ON and standing; Stopped = engine OFF.
   A stop is standing 5 minutes or more. A gap of more than 15 minutes without GPS is "no data". */
(function(root){
  "use strict";
  const RUN_KMPH=3,STOP_MIN=5,GAP_MIN=15;
  const t=v=>new Date(v).getTime();
  function meters(a,b,c,d){const R=6371000,r=x=>x*Math.PI/180,h=Math.sin(r(c-a)/2)**2+Math.cos(r(a))*Math.cos(r(c))*Math.sin(r(d-b)/2)**2;return 2*R*Math.asin(Math.min(1,Math.sqrt(h)))}
  const pt=r=>({at:r[1],ms:t(r[1]),lat:Number(r[2]),lng:Number(r[3]),speed:r[4]==null?null:Number(r[4]),ign:r[5],odo:r[6]==null?null:Number(r[6]),addr:r[7]||null});
  function state(p){if((p.speed||0)>RUN_KMPH)return "run";if(p.ign===true)return "idle";return "stop"}

  function analyse(rows,opt){
    const over=(opt&&opt.overspeed)||60;
    const P=(rows||[]).map(pt).filter(p=>Number.isFinite(p.ms)).sort((a,b)=>a.ms-b.ms);
    const R={km:0,run:0,idle:0,stop:0,nodata:0,maxSpeed:0,firstRun:null,lastRun:null,stops:[],trips:[],ignition:[],overspeed:[],line:[],last:P[P.length-1]||null,points:P.length};
    if(!P.length)return R;
    // Time in each state and distance.
    let gpsKm=0;
    for(let i=0;i<P.length;i++){
      const p=P[i],n=P[i+1],s=state(p);
      p.st=s;R.line.push([p.lat,p.lng]);
      if(p.speed!=null&&p.speed>R.maxSpeed)R.maxSpeed=p.speed;
      if(s==="run"){if(!R.firstRun)R.firstRun=p.at;R.lastRun=p.at}
      if(!n)continue;
      const dm=(n.ms-p.ms)/6e4;
      if(dm>GAP_MIN){R.nodata+=dm;continue}
      R[s]+=dm;
      const d=meters(p.lat,p.lng,n.lat,n.lng);
      if(d>30&&d/1000/(Math.max(dm,0.05)/60)<150)gpsKm+=d/1000;
    }
    const odo=P.filter(p=>p.odo!=null&&p.odo>0);
    const odoKm=odo.length>1?odo[odo.length-1].odo-odo[0].odo:null;
    R.km=Math.round(((odoKm!=null&&odoKm>=0&&odoKm<1500&&(gpsKm===0||Math.abs(odoKm-gpsKm)<gpsKm*0.6+5))?odoKm:gpsKm)*10)/10;
    R.maxSpeed=Math.round(R.maxSpeed);

    // Stops: standing runs of STOP_MIN+ minutes (ends at the next running point, or at the last point).
    let i=0;
    while(i<P.length){
      if(P[i].st==="run"){i++;continue}
      let j=i;while(j+1<P.length&&P[j+1].st!=="run")j++;
      const end=P[j+1]?P[j+1]:P[j],mins=(end.ms-P[i].ms)/6e4;
      if(mins>=STOP_MIN){
        const seg=P.slice(i,j+1);
        R.stops.push({from:P[i].at,to:P[j+1]?P[j+1].at:null,min:Math.round(mins),lat:P[i].lat,lng:P[i].lng,
          addr:seg.map(p=>p.addr).find(Boolean)||null,engine:seg.some(p=>p.ign===true)?"ON":seg.some(p=>p.ign===false)?"OFF":"",i,j});
      }
      i=j+1;
    }
    // Trips: the drive between two stops (or day start / end).
    const marks=[{j:-1,i:0}].concat(R.stops.map(s=>({i:s.i,j:s.j})));
    for(let k=0;k<marks.length;k++){
      const a=marks[k].j+1,b=k+1<marks.length?marks[k+1].i:P.length-1;
      if(b<=a)continue;
      const seg=P.slice(a,b+1);if(!seg.some(p=>p.st==="run"))continue;
      let km=0,mx=0;for(let q=0;q+1<seg.length;q++){const d=meters(seg[q].lat,seg[q].lng,seg[q+1].lat,seg[q+1].lng);if(d>30)km+=d/1000;mx=Math.max(mx,seg[q].speed||0)}
      R.trips.push({from:seg[0].at,to:seg[seg.length-1].at,min:Math.round((seg[seg.length-1].ms-seg[0].ms)/6e4),km:Math.round(km*10)/10,maxSpeed:Math.round(mx),
        fromLat:seg[0].lat,fromLng:seg[0].lng,toLat:seg[seg.length-1].lat,toLng:seg[seg.length-1].lng,
        fromAddr:seg[0].addr,toAddr:seg[seg.length-1].addr});
    }
    // Ignition ON / OFF periods (only when the GPS sends ignition).
    let cur=null;
    for(const p of P){
      if(p.ign!==true&&p.ign!==false)continue;
      if(!cur||cur.on!==p.ign){if(cur)cur.to=p.at;cur={on:p.ign,from:p.at,to:null,lat:p.lat,lng:p.lng,addr:p.addr};R.ignition.push(cur)}
    }
    for(const g of R.ignition)g.min=Math.round(((g.to?t(g.to):P[P.length-1].ms)-t(g.from))/6e4);
    // Over speed: runs above the limit.
    let o=null;
    for(const p of P){
      if((p.speed||0)>over){if(!o){o={from:p.at,to:p.at,maxSpeed:p.speed,lat:p.lat,lng:p.lng,addr:p.addr};R.overspeed.push(o)}else{o.to=p.at;o.maxSpeed=Math.max(o.maxSpeed,p.speed)}}
      else o=null;
    }
    for(const s of R.overspeed){s.min=Math.max(1,Math.round((t(s.to)-t(s.from))/6e4));s.maxSpeed=Math.round(s.maxSpeed)}
    for(const k of ["run","idle","stop","nodata"])R[k]=Math.round(R[k]);
    return R;
  }
  // Group lwb_gps_points_day rows by vehicle.
  function byVehicle(rows){const m=new Map();for(const r of rows||[]){if(!m.has(r[0]))m.set(r[0],[]);m.get(r[0]).push(r)}return m}
  const hm=m=>{m=Math.round(m||0);return m<60?m+" min":Math.floor(m/60)+" h "+String(m%60).padStart(2,"0")+" min"};
  const api={analyse,byVehicle,meters,hm,RUN_KMPH,STOP_MIN,GAP_MIN};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.LWBGps=api;
})(typeof window!=="undefined"?window:globalThis);
