/* PO / Sales > Transport Pending > Fill vehicle (Mohit, 27 Dec 2026): give the vehicle from the same page where the PO is approved.
 * The picture, ticks and buttons are LWBTruck.assign (truck-load.js), the same as Transport Assignment. This file gives it
 * the page's own orders, drivers and vehicles, and saves. "List" keeps the PO list as it was. Uses the page's globals. */
(() => {
  const $=id=>document.getElementById(id),TABS=new Set(['approved','approved_full','approved_merge']);
  const vkey=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9]/g,''),mkey=v=>String(v||'').replace(/\D/g,'').slice(-10);
  const day=t=>new Date(new Date(t).getTime()+198e5).toISOString().slice(0,10);
  let view='fill';try{if(localStorage.getItem('lwbPoFill')==='list')view='list';}catch(_){}
  let busy=[],given=[],areas=new Map(),key='',at=0,seq=0,ready=false;
  const can=()=>CAN_HEAD&&!VIEW_ONLY&&!!window.LWBTruck;
  const pending=()=>orders.filter(o=>orderStage(o)==='approved'&&eligibleForPoPrint(o)&&!isSelfPickup(o)&&matchesBrand(o,brandPick()));
  // Called by renderOrders for every tab. Returns true when the Fill vehicle view is on screen in place of the list.
  function sync(tab){
    const bar=$('poFillBar'),on=can()&&TABS.has(tab),fill=on&&view==='fill';
    bar.hidden=!on;$('poFill').hidden=!fill;document.body.classList.toggle('po-fill',fill);
    bar.querySelectorAll('button').forEach(b=>{const y=b.dataset.fill===view;b.classList.toggle('on',y);b.setAttribute('aria-selected',y);});
    if(fill){if(ready)show();read();}
    return fill;
  }
  // What the list does not have: busy vehicles, orders already given to a vehicle, party areas. Again when a PO changed, or after a minute.
  async function read(force){
    const wait=orders.filter(o=>orderStage(o)==='transport'),list=pending();
    const k=[...list,...wait].map(o=>o.id+o.status+(o.total_weight||0)).sort().join();
    if(!force&&k===key&&Date.now()-at<60e3)return;
    key=k;at=Date.now();const n=++seq;
    const parts=[];for(let i=0;i<wait.length;i+=100)parts.push(wait.slice(i,i+100).map(o=>o.id));
    const [b,s,...a]=await Promise.all([db.rpc('lwb_load_busy_list'),window.LWBSuggest?LWBSuggest.items(db,list):{items:[]},
      poMasterVehicles.length&&!force?null:loadPoSavedDirectory(),
      ...parts.map(ids=>db.from('dispatch_assignments').select('order_id,vehicle_no,trip_id,drop_no,assigned_at').in('order_id',ids))]);
    if(n!==seq)return;
    busy=b.error?[]:b.data||[];areas=new Map((s.items||[]).map(x=>[x.id,x.area||'']));
    given=a.filter(Boolean).flatMap(r=>r.error?[]:r.data||[]);ready=true;
    if(!$('poFill').hidden)show();
  }
  function vehicles(){
    const today=day(Date.now()),by=new Map();
    for(const a of given){const o=orders.find(x=>x.id===a.order_id),k=vkey(a.vehicle_no);if(!o||!k||orderStage(o)!=='transport')continue;
      const r=by.get(k)||{now:[],older:0};a.trip_id!=null&&a.assigned_at&&day(a.assigned_at)===today?r.now.push([a.drop_no??999,o]):r.older++;by.set(k,r);}
    return poMasterVehicles.map(v=>{const k=vkey(v.vehicle_no),b=busy.find(x=>x.vkey===k),r=by.get(k)||{now:[],older:0};
      return {no:v.vehicle_no,type:v.vehicle_type||'',cap:Number(v.capacity_kg)||0,own:v.ownership!=='TRANSPORTER',older:r.older,
        waiting:r.now.sort((x,y)=>x[0]-y[0]).map(x=>x[1]),busy:b?(b.state==='LOADING'?'In loading: ':'Out for delivery: ')+(b.orders||[]).slice(0,3).join(', '):''};});
  }
  function managers(){
    if(!poGodownManagers)return null;
    const me=poSelfLoader(),l=poGodownManagers.map(m=>({id:String(m.user_id),name:m.full_name,save:m.full_name}));
    if(me&&!l.some(m=>m.id===me.id))l.unshift({id:me.id,name:'Self',save:me.name});
    return l;
  }
  function show(){
    LWBTruck.assign({mount:$('poFill'),db,ready:pending,vehicles,area:id=>areas.get(id)||'',managers,search:()=>$('searchBox').value,
      drivers:()=>poMasterDrivers.map(d=>({id:mkey(d.mobile)||d.driver_name,name:d.driver_name,mobile:d.mobile||'',trip:!!(d.on_trip&&d.on_trip.length),
        busy:!!mkey(d.mobile)&&busy.some(b=>b.mkey&&b.mkey===mkey(d.mobile))})),
      form,save});
  }
  // More options: the page's Transport popup for the ticked POs, with what is already picked filled in.
  async function form(c){
    poSugPlan=c.ids.length>1?{lead:c.ids[0],ids:new Set(c.ids.slice(1)),vno:'',bulk:true}:null;
    await openTransportAllocation(c.ids[0]);
    const put=(id,v)=>{const el=$(id);if(!v||el.disabled)return;el.value=v;el.dispatchEvent(new Event('input'));el.dispatchEvent(new Event('change'));};
    put('poVehicleNo',c.vehicle);
    if(c.driver){put('poDriverName',c.driver.name);put('poDriverMobile',c.driver.mobile);}
    if(c.manager)put('poLoadingManager',c.manager);
    if(window.LWBTrip)setPoDType(LWBTrip.guess(c.vehicle,poMasterVehicles)||'');
    closePoPicker();
  }
  // One trip: the busy rule, the trip, every PO, then the delivery order. The database rules check each step again.
  const OPEN=['approved','approved_next','manager_approved','warehouse_approved'];
  async function save(c){
    try{
      const list=c.ids.map(id=>orders.find(o=>o.id===id)).filter(Boolean),no=vkey(c.vehicle),v=poMasterVehicles.find(x=>vkey(x.vehicle_no)===no)||{};
      const phone=c.driver?mkey(c.driver.mobile):'',gm=(managers()||[]).find(m=>m.id===c.manager);
      if(!list.length)return bad('Tick orders first.');
      if(!c.later&&!/^[6-9]\d{9}$/.test(phone))return bad(c.driver.name+' has no valid 10-digit mobile in Employee Master. The driver app needs it. Add it there, or pick another driver.');
      if(!gm)return bad('Pick the Godown Manager.');
      const join=window.LWBTrip?await LWBTrip.find(db,no,null):null;
      const rule=await db.rpc('lwb_load_rule_check',{p_mobile:phone||null,p_vehicle:no,p_order_ids:c.ids,p_trip:join?Number(join.id):null});
      const open=rule.error?[]:rule.data?.open||[],allowed=new Set(rule.data?.allowed||[]);
      if(open.length&&!c.ids.every(id=>allowed.has(id)))return bad('Not assigned. An earlier delivery is not closed: '+open.map(x=>x.order_no+' '+(x.party||'')+' ('+x.need_text+')').join(', ')+'.'+(rule.data.admin?' To allow it once, press More options.':''));
      let trip=null;
      if(window.LWBTrip){
        const p={vehicle_no:no,kind:LWBTrip.guess(no,poMasterVehicles)||'',driver_name:c.driver?c.driver.name:null,driver_mobile:phone||null,owner:v.transporter_name||null,order_id:String(list[0].id)};
        if(join)p.trip_id=join.id;else if(list.length>1)p.new=true;
        trip=await LWBTrip.open(db,p);
      }
      const base={driver_name:c.driver?c.driver.name:null,driver_mobile:phone||null,vehicle_no:no,loading_person:gm.save,loading_manager_id:gm.id.startsWith('S:')?null:gm.id,
        transporter_name:v.transporter_name||null,remarks:null,assigned_by:currentUser.id};
      const ok=[],failed=[];
      for(const o of list)try{
        const now=await db.from('orders').select('status').eq('id',o.id).single();if(now.error)throw now.error;
        if(!OPEN.includes(normalizedStatus(now.data)))throw Error('already changed by someone else');
        const p={...base,order_id:o.id};if(trip)p.trip_id=trip.id;
        // A PO never gets a second transport row: update the one it has.
        const old=await db.from('dispatch_assignments').select('id').eq('order_id',o.id).limit(1);if(old.error)throw old.error;
        const r=(old.data||[]).length?await db.from('dispatch_assignments').update(p).eq('order_id',o.id).select('id'):await db.from('dispatch_assignments').insert(p).select('id');
        if(r.error)throw r.error;
        if(!(r.data||[]).length)throw Error('transport was not saved, try again');
        const u=await db.from('orders').update({status:'transport_allocated'}).eq('id',o.id).in('status',OPEN).select('id');
        if(u.error)throw Error(c.later&&/Driver pending/.test(u.error.message)?'goes straight to Out for delivery, so it needs the driver now':'vehicle saved, but the PO did not move: '+u.error.message);
        ok.push(o);
      }catch(e){failed.push(o.order_no+': '+(e.message||e));}
      let drops='';
      if(trip&&ok.length&&(c.ordered&&ok.length>1||join)){
        const r=await db.from('dispatch_assignments').select('order_id,drop_no').eq('trip_id',trip.id),mine=new Set(ok.map(o=>o.id));
        const old=(r.data||[]).filter(a=>!mine.has(a.order_id)).sort((a,b)=>(a.drop_no??999)-(b.drop_no??999));
        if(c.ordered||old.some(a=>a.drop_no!=null)){const s=await db.rpc('lwb_trip_drops_set',{p_orders:[...old.map(a=>a.order_id),...ok.map(o=>o.id)]});if(s.error)drops=' Delivery order not saved: '+s.error.message+'.';}
      }
      key='';await loadOrders();await read(true);
      const no2=failed.length?' NOT saved: '+failed.join(' | ')+'.':'';
      if(!ok.length)return bad(no2.trim());
      return {ok:true,bad:!!failed.length||!!drops,text:ok.map(o=>o.order_no).join(', ')+' given to '+no+(trip?' (trip '+trip.trip_no+')':'')+'. '+(c.later?'Driver: pick later, before Out for delivery.':'Driver '+c.driver.name+'.')+' Godown Manager '+gm.save+'.'+drops+no2};
    }catch(e){return bad('Not assigned: '+(e.message||e));}
  }
  const bad=text=>({ok:false,bad:true,text});
  document.addEventListener('click',e=>{const b=e.target.closest('#poFillBar [data-fill]');if(!b)return;view=b.dataset.fill;try{localStorage.setItem('lwbPoFill',view);}catch(_){}renderOrders();});
  window.LWBPoFill={sync};
})();
