// Vehicles out for delivery: one card per active Fleet Master registration, regardless of the number of POs. No map here (Mohit, 23 Dec 2026).
(() => {
  const key=s=>String(s||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  let seq=0,timer,last='',focus='';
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
      seq++;clearTimeout(timer);last='';focus='';root.hidden=true;root.replaceChildren();return;
    }
    const ids=orders.map(o=>o.id),sig=ids.join(',');
    if(!force&&sig===last)return;
    last=sig;clearTimeout(timer);
    const n=++seq;
    root.hidden=false;
    if(!root.childElementCount)root.textContent='Checking delivery vehicles…';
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
      // A fresh driver phone fix is a labelled fallback, never a second card.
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
      const info=[ids.length+' PO',live.length+' with live GPS'];
      if(groups.size>live.length)info.push((groups.size-live.length)+' without fresh GPS');
      if(missing)info.push(missing+' PO without vehicle number');
      if(other.size)info.push('Outside active fleet: '+[...other].join(', '));
      root.innerHTML='<div class="fbLine"><div class="fbInfo"><b>Out for delivery · '+groups.size+' / '+plates.size+' vehicles</b> <span>'+info.join(' · ')+'</span></div><button type="button">↻ Refresh GPS</button></div>'+
        '<div class="fbPins"></div><div class="fbDetail" hidden></div>'+
        '<small class="fbNote">'+(offline?'Vehicle GPS service unavailable':'GPS refreshes every minute · readings older than 30 min excluded')+'</small>';
      root.querySelector('button').onclick=()=>show(db,orders,role,true);
      const pins=root.querySelector('.fbPins'),detail=root.querySelector('.fbDetail');
      // Tap a vehicle: its POs and speed. Tap again to close.
      function choose(d){
        focus=d?d.k:'';
        for(const b of pins.children){const on=b.dataset.k===focus;b.classList.toggle('on',on);b.setAttribute('aria-expanded',on)}
        detail.hidden=!d;detail.replaceChildren();
        if(!d)return;
        const head=document.createElement('b'),list=document.createElement('div');
        head.textContent=d.k+(d.live&&Number.isFinite(d.v.speed)?' · '+Math.round(d.v.speed)+' km/h':'');
        list.textContent=orders.filter(o=>journey.get(o.id)===d.k).map(o=>[o.order_no,o.customer_name].filter(Boolean).join(' · ')).join(' / ');
        detail.append(head,list);
      }
      for(const d of data){
        const b=document.createElement('button');b.type='button';b.dataset.k=d.k;
        b.innerHTML=d.k+' · '+d.count+' PO<small>'+(d.v?(d.live?(d.phone?'Phone GPS':d.v.speed>3||d.v.motion?'Moving':d.v.speed==null?'GPS':'Stopped'):'Old GPS')+' · '+new Date(d.v.at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'GPS unavailable')+'</small>';
        b.onclick=()=>choose(focus===d.k?null:d);
        pins.append(b);
      }
      choose(data.find(d=>d.k===focus));
    }catch{
      if(n===seq)root.textContent='Vehicle overview unavailable. Retrying in one minute.'
    }finally{
      if(n===seq)timer=setTimeout(()=>show(db,orders,role,true),60000);
    }
  }
  window.LWBOutFleet={show};
})();
