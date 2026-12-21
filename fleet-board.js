(() => {
  const key=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const bays=['A','B','C','D','E'].map(x=>'Shutter '+x).concat('Rajnigandha');
  const kg=n=>Number(n).toLocaleString('en-IN',{maximumFractionDigits:1})+' kg';
  let tab='',plate='',snapshot,ctx,request=0,stamp;
  const host=()=>document.getElementById('fleetBoard');
  function group(rows){
    const m=new Map();
    for(const r of rows){
      // Old assignments without a trip ID cannot reliably distinguish rounds.
      const id=r.trip||'legacy';
      if(!m.has(id))m.set(id,[]);
      m.get(id).push(r);
    }
    return [...m.values()].map(list=>({
      state:['On road','Loading','Waiting','Ready','Completed'].find(s=>list.some(x=>x.state===s)),
      weight:list.every(x=>+x.kg>0)?list.reduce((n,x)=>n+Number(x.kg),0):null,
      known:list.reduce((n,x)=>n+(+x.kg>0?Number(x.kg):0),0),
      legacy:!list[0].trip,
      bay:list.find(x=>x.bay)?.bay
    }));
  }

  // All vehicles at once: today's 3-trip target, trips used, kg loaded vs capacity, day score.
  const TARGET=3;
  const tone={Completed:'done','On road':'road',Loading:'load',Ready:'ready',Waiting:'wait'};
  const tons=n=>(n/1000).toLocaleString('en-IN',{maximumFractionDigits:1})+' t';
  const esc=v=>String(v).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
  function dayOf(k,cap,moves,previous){
    const trips=group(moves.filter(x=>key(x.plate)===k));
    const legacy=trips.some(t=>t.legacy),missing=trips.some(t=>t.weight==null);
    const loaded=trips.reduce((n,t)=>n+(t.weight??t.known),0);
    const counted=trips.reduce((n,t)=>n+Math.min(cap||0,t.weight??t.known),0);
    const score=cap>0?Math.round(100*counted/(TARGET*cap)):null;
    const done=trips.filter(t=>t.state==='Completed').length;
    const now=trips.find(t=>t.state!=='Completed');
    return {k,cap,trips,legacy,missing,loaded,counted,score,done,now,older:previous.some(x=>key(x.plate)===k)};
  }
  function truckSvg(d){
    // body split in TARGET bays (one per trip); each bay filled to that trip's kg / capacity
    const n=Math.max(TARGET,d.trips.length),w=150/n;
    const bays=Array.from({length:n},(_,i)=>{
      const t=d.trips[i],x=40+i*w;
      if(!t)return '<rect x="'+(x+1.5)+'" y="7" width="'+(w-3)+'" height="38" rx="2" class="fbE"/>';
      const kgv=t.weight??t.known,f=d.cap>0?Math.min(1,kgv/d.cap):(kgv?1:0),h=Math.max(f?3:0,38*f);
      return '<rect x="'+(x+1.5)+'" y="7" width="'+(w-3)+'" height="38" rx="2" class="fbE"/>'+
        '<rect x="'+(x+1.5)+'" y="'+(45-h)+'" width="'+(w-3)+'" height="'+h+'" rx="2" class="fbF '+tone[t.state]+'"/>'+
        (t.weight==null?'<text x="'+(x+w/2)+'" y="30" class="fbQ">?</text>':'');
    }).join('');
    return '<svg viewBox="0 0 196 64" class="fbTk" aria-hidden="true">'+
      '<path d="M44 3h150l-4 4H40z" class="fbTop"/><path d="M190 7l4-4v42l-4 4z" class="fbSide"/>'+
      '<rect x="38" y="5" width="154" height="42" rx="3" class="fbBody"/>'+bays+
      '<path d="M2 47V30l9-15h25v32z" class="fbCab"/><path d="M8 29l6-10h15v10z" class="fbWin"/>'+
      '<rect x="0" y="46" width="194" height="5" rx="2" class="fbCh"/>'+
      [18,150,172].map(c=>'<circle cx="'+c+'" cy="54" r="7" class="fbWh"/><circle cx="'+c+'" cy="54" r="2.6" class="fbHub"/>').join('')+
      '</svg>';
  }
  function fleetGrid(vehicles,moves,previous){
    const days=[...vehicles].map(([k,cap])=>dayOf(k,cap,moves,previous));
    const capd=days.filter(d=>d.cap>0);
    const target=capd.reduce((n,d)=>n+TARGET*d.cap,0),counted=capd.reduce((n,d)=>n+d.counted,0);
    const trips=days.reduce((n,d)=>n+d.trips.length,0),done=days.reduce((n,d)=>n+d.done,0);
    const loaded=days.reduce((n,d)=>n+d.loaded,0),score=target?Math.round(100*counted/target):null;
    const free=days.filter(d=>!d.trips.length).length;
    const sc=v=>v==null?'na':v>=80?'hi':v>=50?'mid':'lo';
    let h='<div class="fbSum">'+
      '<div class="fbScore '+sc(score)+'"><b>'+(score==null?'–':score+'%')+'</b>Fleet score</div>'+
      '<div><b>'+days.length+'</b>Vehicles</div>'+
      '<div><b>'+trips+' / '+days.length*TARGET+'</b>Trips today</div>'+
      '<div><b>'+done+'</b>Completed</div>'+
      '<div><b>'+free+'</b>No trip yet</div>'+
      '<div><b>'+tons(loaded)+' / '+tons(target)+'</b>Load / day target</div></div>';
    h+='<div class="fbKey"><span class="done">Completed</span><span class="road">On road</span><span class="load">Loading</span><span class="ready">Ready</span><span class="wait">Waiting</span><span class="emp">Open trip</span></div>';
    days.sort((a,b)=>(b.score??-1)-(a.score??-1)||b.trips.length-a.trips.length||a.k.localeCompare(b.k));
    h+='<div class="fbFleet">'+days.map(d=>{
      const st=d.now?d.now.state:d.done?'Completed':'Free';
      const notes=[d.missing?'<em class="bad">Weight missing</em>':'',d.legacy?'<em class="bad">No trip ID</em>':'',d.older?'<em class="bad">Earlier PO open</em>':'',!d.cap?'<em class="bad">Capacity missing</em>':''].join('');
      return '<button type="button" class="fbV'+(d.k===plate?' sel':'')+'" data-plate="'+esc(d.k)+'">'+
        '<span class="fbVh"><b>'+esc(d.k)+'</b><i class="fbSt '+(tone[st]||'free')+'">'+st+'</i></span>'+
        truckSvg(d)+
        '<span class="fbVn"><span><b>'+d.trips.length+'/'+TARGET+'</b> trips · <b>'+d.done+'</b> done</span>'+
        '<span class="fbPct '+sc(d.score)+'">'+(d.score==null?'–':d.score+'%')+'</span></span>'+
        '<span class="fbBar"><i class="'+sc(d.score)+'" style="width:'+Math.min(100,d.score||0)+'%"></i></span>'+
        '<span class="fbVm">'+tons(d.loaded)+' of '+(d.cap?tons(TARGET*d.cap)+' ('+TARGET+' × '+tons(d.cap)+')':'?')+'</span>'+
        (notes?'<span class="fbVm">'+notes+'</span>':'')+
        '</button>';
    }).join('')+'</div>';
    return h;
  }
  function paint(){
    const root=host();
    if(!root||!snapshot)return;
    const {fleet,moves:all}=snapshot;
    const previous=all.filter(x=>x.previous);
    const moves=all.filter(x=>!x.previous);
    const flagged=bays.map(b=>previous.filter(x=>x.bay===b&&['Loading','Ready'].includes(x.state)));
    const vehicles=new Map(fleet.map(v=>[key(v.plate),Number(v.kg)]));
    vehicles.delete('');
    const active=moves.filter(x=>['Loading','Ready'].includes(x.state));
    const parked=bays.map(b=>active.filter(x=>x.bay===b));
    const free=parked.slice(0,5).filter((x,i)=>!x.length&&!flagged[i].length).length;
    const queue=[...new Set(moves.filter(x=>x.state==='Waiting').map(x=>key(x.plate)).filter(k=>k&&!active.some(y=>key(y.plate)===k)))];
    const counts=s=>new Set(moves.filter(x=>x.state===s).map(x=>key(x.plate)).filter(Boolean)).size;
    let html='<div class="fbTabs">'+['Trips','Shutters','Order list'].map(t=>'<button type="button" class="'+(t===tab?'on':'')+'" data-view="'+t+'">'+t+'</button>').join('')+'</div>';
    html+='<div class="fbLine"><b>'+free+'/5 front free · R '+(parked[5].length?'busy':flagged[5].length?'check':'free')+'</b><button type="button" data-refresh>↻ '+stamp+'</button></div>';
    if(previous.length){
      const groups=new Map();
      for(const x of previous){
        const label=[key(x.plate)||'No plate',bays.includes(x.bay)||x.bay==='Main Entry Gate'?x.bay:'Other',x.state].join(' · ');
        groups.set(label,(groups.get(label)||0)+1);
      }
      html+='<details><summary>Check '+previous.length+' older PO · excluded from today</summary>'+[...groups].map(([k,n])=>'<div>'+k+' · '+n+' PO</div>').join('')+'</details>';
    }
    if(tab==='Trips'){
      if(!vehicles.has(plate))plate=vehicles.keys().next().value||'';
      const rows=moves.filter(x=>key(x.plate)===plate);
      const cap=vehicles.get(plate),trips=group(rows);
      const uncertain=rows.some(x=>!x.trip);
      const outstanding=previous.some(x=>key(x.plate)===plate);
      let room=0;
      html+=fleetGrid(vehicles,moves,previous);
      html+='<div class="fbLine"><b>Today · '+vehicles.size+' vehicles</b><select aria-label="Vehicle">'+[...vehicles.keys()].map(k=>'<option '+(plate===k?'selected':'')+'>'+k+'</option>').join('')+'</select></div>';
      if(plate){
        const current=trips.find(t=>t.state!=='Completed')||{};
        html+='<div class="fbTruck"><i></i><div><div style="width:'+((cap&&current.weight)?Math.min(100,100*current.weight/cap):0)+'%"></div></div></div>';
        html+='<div class="fbLine"><b>'+(current.weight?kg(current.weight)+' assigned':current.state?'Weight unavailable':'No active trip')+'</b>'+(cap?kg(cap)+' max':'Capacity missing')+'</div>';
        html+='<div class="fbCells">'+Array.from({length:Math.max(uncertain?0:3,trips.length)},(_,i)=>{
          const t=trips[i],available=!t?cap:['Waiting','Loading'].includes(t.state)&&t.weight!=null?Math.max(0,cap-t.weight):0;
          room+=available||0;
          return '<div>'+(uncertain?'Group ':'Trip ')+(i+1)+'<b>'+(t?t.state:'Available')+'</b>'+(cap&&available?kg(available)+' free':t&&t.weight>cap&&cap?'Over capacity':t&&t.weight?kg(t.weight):'')+'</div>';
        }).join('')+'</div>';
        if(outstanding)html+='<div>Earlier work open · verify vehicle before assigning.</div>';
        if(uncertain)html+='Missing trip ID · legacy orders grouped. Daily balance unavailable.';
        else if(!outstanding&&cap&&trips.every(t=>t.weight!==null))html+='<b>'+kg(room)+' open · 3-trip plan</b>';
        if(current.bay&&bays.includes(current.bay))html+=' <button type="button" data-view="Shutters">'+current.bay+' →</button>';
        if(ctx.assign)html+='<div class="fbLine"><select aria-label="Pending PO" id="fbPO" style="flex:1"><option value="">Choose pending PO</option></select><button class="fbGold" type="button" data-assign>Assign vehicle</button></div>';
      }else html+='No active vehicles in Fleet Master.';
    }
    if(tab==='Shutters'){
      html+='<div class="fbCells"><div><b>'+queue.length+'</b>Waiting</div><div><b>'+counts('Loading')+'</b>Loading</div><div><b>'+counts('Ready')+'</b>Ready</div></div>';
      const cell=(rows,i)=>{
        if(!rows.length&&flagged[i].length)return '<button type="button" data-bay="'+i+'" class="busy"><b>'+(i===5?'Rajnigandha':bays[i].slice(-1))+'</b>Check</button>';
        const keys=[...new Set(rows.map(r=>key(r.plate)||'?'))];
        return '<button type="button" data-bay="'+i+'" class="'+(rows.length?'busy':'')+'"><b>'+(i===5?'Rajnigandha':bays[i].slice(-1))+'</b>'+(rows.length?'<i class="fbMini"></i>'+keys.map(k=>k.slice(-4)).join(' / ')+'<br>'+(keys.length>1?'Conflict':rows.some(r=>r.state==='Loading')?'Loading':'Ready'):'Free')+'</button>';
      };
      html+='<div class="fbYard">'+parked.slice(0,5).map(cell).join('')+'<b>Main<br>Gate<br>↕</b><span>Loading yard · Right side →</span>'+cell(parked[5],5)+'</div>';
      if(active.some(x=>!bays.includes(x.bay)))html+='<small>Some vehicles have no mapped shutter. Confirm availability.</small>';
      html+='<div class="fbLine"><b>Waiting</b><select id="fbWait" aria-label="Waiting vehicle">'+queue.map(k=>'<option>'+k+'</option>').join('')+'</select></div><div id="fbHelp">Tap a shutter for details'+(ctx.open?' or choose a waiting vehicle and tap a free shutter.':'.')+'</div>';
    }
    root.innerHTML=html;
    const po=root.querySelector('#fbPO');
    if(po)for(const o of ctx.pending())po.add(new Option([o.order_no,o.customer_name].filter(Boolean).join(' · '),o.id));
    root.onchange=e=>{if(e.target.matches('select:not([id])')){plate=e.target.value;paint()}};
    root.onclick=e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.dataset.view){tab=b.dataset.view;paint();if(tab==='Order list')ctx.list().scrollIntoView({block:'start'});}
      if(b.dataset.plate!=null){plate=b.dataset.plate;paint();root.querySelector('.fbTruck')?.scrollIntoView({block:'center',behavior:'smooth'});return;}
      if(b.hasAttribute('data-refresh'))ctx.reload();
      if(b.hasAttribute('data-assign')){if(po.value)ctx.assign(po.value,plate);else po.focus();}
      if(b.dataset.bay!=null){
        const i=Number(b.dataset.bay),r=parked[i],wait=root.querySelector('#fbWait').value;
        if(!r.length&&flagged[i].length){
          root.querySelector('#fbHelp').textContent='Earlier PO still open · check '+bays[i]+' with godown staff before use.';
          return;
        }
        const k=r.length?key(r[0].plate):wait;
        root.querySelector('#fbHelp').textContent=bays[i]+' · '+(r.length?[...new Set(r.map(x=>key(x.plate)+' · '+x.state))].join(', '):'Available');
        if(ctx.open&&k&&(!r.length||new Set(r.map(x=>key(x.plate))).size===1))ctx.open(k,bays[i],!!r.length);
      }
    };
  }
  async function show(c){
    ctx=c;tab ||= c.assign?'Trips':'Shutters';
    const n=++request;
    try{
      const {data,error}=await c.db.rpc('lwb_fleet_board');
      if(n!==request)return;
      if(error||!data?.moves)throw Error();
      snapshot=data;stamp=new Date().toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'});
      paint();
    }catch{if(n===request)host().textContent='Fleet overview unavailable · use order list below.'}
  }
  window.LWBFleet={show,key};
})();
