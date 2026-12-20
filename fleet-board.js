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
      bay:list.find(x=>x.bay)?.bay
    }));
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
