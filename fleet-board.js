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
  function dayOf(k,cap,moves,previous,v={}){
    const trips=group(moves.filter(x=>key(x.plate)===k));
    const legacy=trips.some(t=>t.legacy),missing=trips.some(t=>t.weight==null);
    const loaded=trips.reduce((n,t)=>n+(t.weight??t.known),0);
    const counted=trips.reduce((n,t)=>n+Math.min(cap||0,t.weight??t.known),0);
    const score=cap>0?Math.round(100*counted/(TARGET*cap)):null;
    const done=trips.filter(t=>t.state==='Completed').length;
    const now=trips.find(t=>t.state!=='Completed');
    return {k,cap,trips,legacy,missing,loaded,counted,score,done,now,older:previous.some(x=>key(x.plate)===k),
      own:v.own!==false,type:BODY[v.type]?v.type:'',model:v.model||''};
  }
  // Each vehicle drawn in its Body Type shape (Vehicle Master). The cargo area is split in TARGET bays
  // (one per trip), each filled to that trip's kg / capacity and coloured by state. Forklift has no bays.
  const BODY={FORKLIFT:'Forklift',TWO_WHEELER:'2-wheeler',THREE_WHEELER:'3-wheeler',PICKUP:'Pickup',EICHER:'Eicher',TRUCK:'Truck'};
  const wheel=(cx,cy,r)=>'<circle cx="'+cx+'" cy="'+cy+'" r="'+r+'" class="fbWh"/><circle cx="'+cx+'" cy="'+cy+'" r="'+(r*.37).toFixed(1)+'" class="fbHub"/>';
  function baysIn(d,X,Y,W,H){
    const n=Math.max(TARGET,d.trips.length),w=W/n;
    return Array.from({length:n},(_,i)=>{
      const t=d.trips[i],x=X+i*w,e='<rect x="'+(x+1.5)+'" y="'+Y+'" width="'+(w-3)+'" height="'+H+'" rx="2" class="fbE"/>';
      if(!t)return e;
      const kgv=t.weight??t.known,f=d.cap>0?Math.min(1,kgv/d.cap):(kgv?1:0),h=Math.max(f?3:0,H*f);
      return e+'<rect x="'+(x+1.5)+'" y="'+(Y+H-h)+'" width="'+(w-3)+'" height="'+h+'" rx="2" class="fbF '+tone[t.state]+'"/>'+
        (t.weight==null?'<text x="'+(x+w/2)+'" y="'+(Y+H/2+5)+'" class="fbQ">?</text>':'');
    }).join('');
  }
  const SHAPE={
    EICHER:d=>'<path d="M44 3h150l-4 4H40z" class="fbTop"/><path d="M190 7l4-4v42l-4 4z" class="fbSide"/>'+
      '<rect x="38" y="5" width="154" height="42" rx="3" class="fbBody"/>'+baysIn(d,40,7,150,38)+
      '<path d="M2 47V30l9-15h25v32z" class="fbCab"/><path d="M8 29l6-10h15v10z" class="fbWin"/>'+
      '<rect x="0" y="46" width="194" height="5" rx="2" class="fbCh"/>'+wheel(18,54,7)+wheel(150,54,7)+wheel(172,54,7),
    // 10-wheeler: tall cab-over, taller and longer body, front axle + two rear axles, fuel tank.
    TRUCK:d=>'<path d="M44 0h150l-3 3H41z" class="fbTop"/>'+
      '<rect x="38" y="2" width="156" height="45" rx="2" class="fbBody"/>'+baysIn(d,40,4,152,41)+
      '<path d="M2 47V12q0-4 4-4h30v39z" class="fbCab"/><path d="M6 26V12h26v14z" class="fbWin"/><rect x="2" y="36" width="6" height="8" class="fbGr"/>'+
      '<rect x="24" y="40" width="12" height="6" rx="2" class="fbCh"/>'+
      '<rect x="0" y="46" width="196" height="5" rx="2" class="fbCh"/>'+wheel(17,54,7)+wheel(150,54,7)+wheel(167,54,7)+wheel(184,54,7),
    // Bolero / Intra / Dost pickup: bonnet in front, cab, open bed with low sides (no roof on the load).
    PICKUP:d=>'<path d="M2 46V34q0-5 5-6l24-2 14-15q2-2 5-2h20v37z" class="fbCab"/><path d="M36 26l12-13h17v13z" class="fbWin"/>'+
      '<rect x="2" y="30" width="5" height="4" rx="1" class="fbGr"/>'+
      '<rect x="72" y="18" width="122" height="29" rx="1" class="fbBody"/><path d="M72 18h122" class="fbRail"/>'+baysIn(d,74,20,118,25)+
      '<rect x="0" y="45" width="196" height="5" rx="2" class="fbCh"/>'+wheel(26,53,8)+wheel(164,53,8),
    // Bajaj Maxima / Ape cargo: round bubble cab, one small front wheel under it, handle bar, box on the rear axle.
    THREE_WHEELER:d=>'<rect x="66" y="10" width="126" height="37" rx="2" class="fbBody"/>'+baysIn(d,68,12,122,33)+
      '<path d="M8 47V34Q8 6 36 6h26v41z" class="fbCab"/><path d="M15 30Q16 12 36 12h8v18z" class="fbWin"/><path d="M50 12h8v18h-8z" class="fbWin"/>'+
      '<circle cx="11" cy="30" r="2.5" class="fbGr"/><path d="M8 46q12-12 26 0" class="fbLn"/>'+
      '<rect x="30" y="45" width="162" height="4" rx="2" class="fbCh"/>'+wheel(21,54,7)+wheel(160,54,7),
    // Scooter (Access 125): leg shield, floorboard, seat, rear body; trips in the carrier box on the back.
    TWO_WHEELER:d=>'<path d="M34 52L52 14" class="fbLn"/><path d="M46 12h14" class="fbLn"/><circle cx="50" cy="20" r="3" class="fbGr"/>'+
      '<path d="M50 46L60 14h9L62 46z" class="fbCab"/><rect x="58" y="41" width="48" height="6" rx="2" class="fbCab"/>'+
      '<path d="M100 47q2-20 28-20h16q12 0 14 12v8z" class="fbCab"/><path d="M98 27q0-6 8-6h26v6z" class="fbCh"/>'+
      '<rect x="136" y="1" width="54" height="25" rx="3" class="fbBody"/>'+baysIn(d,138,3,50,21)+
      wheel(34,53,9)+wheel(146,53,9),
    // Forklift: counterweight body, seat under the overhead guard, tall mast with forks and a pallet in front.
    FORKLIFT:()=>'<path d="M40 26L46 3h50l6 23" class="fbLn"/>'+
      '<path d="M14 50V34q0-9 9-9h85v25z" class="fbCab"/><path d="M14 36h14v14H14z" class="fbCh"/>'+
      '<rect x="56" y="15" width="18" height="10" rx="3" class="fbCh"/><path d="M84 10l6 14" class="fbLn"/>'+
      '<rect x="112" y="1" width="6" height="51" class="fbCh"/><rect x="120" y="1" width="6" height="51" class="fbCh"/>'+
      '<rect x="126" y="30" width="5" height="22" class="fbCh"/><rect x="126" y="49" width="58" height="4" class="fbCh"/>'+
      '<rect x="134" y="30" width="46" height="15" rx="1" class="fbPal"/><path d="M134 45h46v4h-46z" class="fbBody"/>'+
      wheel(32,53,8)+wheel(94,52,10)
  };
  function truckSvg(d){
    return '<svg viewBox="0 0 196 64" class="fbTk" aria-hidden="true">'+(SHAPE[d.type]||SHAPE.PICKUP)(d)+'</svg>';
  }
  const sc=v=>v==null?'na':v>=80?'hi':v>=50?'mid':'lo';
  const pct=v=>v==null?'–':v+'%';
  // Free own vehicle: own, can carry (capacity set, not a forklift), no trip in hand and trips left today.
  const freeOwn=days=>days.filter(d=>d.own&&d.cap>0&&d.type!=='FORKLIFT'&&!d.now&&d.trips.length<TARGET);
  function sumOf(days){
    const capd=days.filter(d=>d.cap>0);
    const target=capd.reduce((n,d)=>n+TARGET*d.cap,0),counted=capd.reduce((n,d)=>n+d.counted,0);
    return {n:days.length,target,counted,score:target?Math.round(100*counted/target):null,
      trips:days.reduce((n,d)=>n+d.trips.length,0),done:days.reduce((n,d)=>n+d.done,0),
      loaded:days.reduce((n,d)=>n+d.loaded,0),idle:days.filter(d=>!d.trips.length).length};
  }
  function card(d){
    const forklift=d.type==='FORKLIFT';
    const st=forklift&&!d.trips.length?'Godown':d.now?d.now.state:d.done?'Completed':'Free';
    const notes=[d.missing?'<em class="bad">Weight missing</em>':'',d.legacy?'<em class="bad">No trip ID</em>':'',d.older?'<em class="bad">Earlier PO open</em>':'',
      !d.cap&&!forklift?'<em class="bad">Capacity missing</em>':'',!d.type?'<em class="bad">Body type missing</em>':''].join('');
    return '<button type="button" class="fbV'+(d.k===plate?' sel':'')+(d.own?'':' tp')+'" data-plate="'+esc(d.k)+'">'+
      '<span class="fbVh"><b>'+esc(d.k)+'</b><i class="fbSt '+(tone[st]||(st==='Godown'?'gd':'free'))+'">'+st+'</i></span>'+
      '<span class="fbVt">'+esc([BODY[d.type]||'Type?',d.model].filter(Boolean).join(' · '))+'</span>'+
      truckSvg(d)+
      (forklift?'<span class="fbVm">Godown use · not counted in trips</span>':
      '<span class="fbVn"><span><b>'+d.trips.length+'/'+TARGET+'</b> trips · <b>'+d.done+'</b> done</span>'+
      '<span class="fbPct '+sc(d.score)+'">'+pct(d.score)+'</span></span>'+
      '<span class="fbBar"><i class="'+sc(d.score)+'" style="width:'+Math.min(100,d.score||0)+'%"></i></span>'+
      '<span class="fbVm">'+tons(d.loaded)+' of '+(d.cap?tons(TARGET*d.cap)+' ('+TARGET+' × '+tons(d.cap)+')':'?')+'</span>')+
      (notes?'<span class="fbVm">'+notes+'</span>':'')+
      '</button>';
  }
  function section(cls,title,list,extra){
    if(!list.length)return '';
    const s=sumOf(list);
    list.sort((a,b)=>(b.score??-1)-(a.score??-1)||b.trips.length-a.trips.length||a.k.localeCompare(b.k));
    return '<div class="fbSec '+cls+'"><div class="fbSecH"><b>'+title+'</b><span>'+s.n+' vehicle'+(s.n>1?'s':'')+
      (extra?'':' · <b>'+s.trips+'</b>/'+s.n*TARGET+' trips · <b>'+tons(s.loaded)+'</b> · '+s.idle+' no trip')+'</span>'+
      (extra?'<span class="fbVm">'+extra+'</span>':'<span class="fbPct '+sc(s.score)+'">'+pct(s.score)+'</span>')+'</div>'+
      '<div class="fbFleet">'+list.map(card).join('')+'</div></div>';
  }
  function fleetGrid(days){
    const fork=days.filter(d=>d.type==='FORKLIFT'),run=days.filter(d=>d.type!=='FORKLIFT');
    const own=run.filter(d=>d.own),third=run.filter(d=>!d.own);
    const all=sumOf(run),o=sumOf(own),t=sumOf(third);
    // Third-party share of today's load (tonnes); by trips when no weight is known.
    const share=all.loaded>0?Math.round(100*t.loaded/all.loaded):all.trips?Math.round(100*t.trips/all.trips):null;
    let h='<div class="fbSum">'+
      '<div class="fbScore '+sc(o.score)+'"><b>'+pct(o.score)+'</b>Own vehicle use</div>'+
      '<div class="fbShare'+(share>0?' on':'')+'"><b>'+pct(share)+'</b>Third-party share · '+t.trips+' trip'+(t.trips===1?'':'s')+'</div>'+
      '<div><b>'+pct(all.score)+'</b>Fleet score</div>'+
      '<div><b>'+all.trips+' / '+run.length*TARGET+'</b>Trips today</div>'+
      '<div><b>'+all.done+'</b>Completed</div>'+
      '<div><b>'+tons(all.loaded)+' / '+tons(all.target)+'</b>Load / day target</div></div>';
    const idle=freeOwn(own);
    if(t.trips&&idle.length)h+='<div class="fbWarn">⚠ <b>'+t.trips+' third-party trip'+(t.trips>1?'s':'')+' today while '+idle.length+' own vehicle'+(idle.length>1?'s are':' is')+' free:</b> '+
      idle.map(d=>esc(d.k)+' ('+tons(d.cap)+')').join(', ')+'. Use own vehicles first: third-party costs rent.</div>';
    h+='<div class="fbKey"><span class="done">Completed</span><span class="road">On road</span><span class="load">Loading</span><span class="ready">Ready</span><span class="wait">Waiting</span><span class="emp">Open trip</span></div>';
    h+=section('own','Own vehicles',own);
    h+=section('third','Third-party (rent)',third);
    h+=section('fork','Forklifts',fork,'Godown use · not on trips');
    return h;
  }

  // Shutters tab: the godown front drawn as roller shutters with the docked truck's rear, the yard and the gate.
  const bayName=i=>i===5?'Rajnigandha':bays[i].slice(-1);
  const BAY_LABEL={free:'Free',check:'Check',loading:'Loading',ready:'Ready',conflict:'Conflict'};
  function bayState(rows,flag){
    if(!rows.length)return flag?'check':'free';
    if(new Set(rows.map(r=>key(r.plate)||'?')).size>1)return 'conflict';
    return rows.some(r=>r.state==='Loading')?'loading':'ready';
  }
  // Drawn from inside the godown (as in the site photos): dark ribbed steel wall, roller box with a red
  // gate letter, the yard light through an open shutter and the truck's rear backed up to it.
  function shutterSvg(st,tag,letter){
    const open=st==='loading'||st==='ready'||st==='conflict';
    const slats=(y0,y1)=>{let l='';for(let y=y0;y<y1;y+=4)l+='<path d="M15 '+y+'h70" class="gdSl"/>';return l};
    let rib='';for(let x=2;x<100;x+=5)rib+='<path d="M'+x+' 0v94" class="gdRib"/>';
    let s='<svg viewBox="0 0 100 116" class="gdArt" aria-hidden="true">'+
      '<rect width="100" height="94" class="gdWl"/>'+rib+
      '<path d="M0 3h100" class="gdBeam"/>'+
      '<rect x="12" y="20" width="76" height="74" class="gdJamb"/>';
    if(open){
      s+='<rect x="15" y="27" width="70" height="67" class="gdSky"/><path d="M15 50h70v44H15z" class="gdShed"/>';
      for(let x=17;x<85;x+=4)s+='<path d="M'+x+' 52v42" class="gdShedL"/>';
      s+='<rect x="15" y="80" width="70" height="14" class="gdYd"/>'+
        '<rect x="15" y="27" width="70" height="4" class="gdRoll"/>';
    }else{
      s+='<rect x="15" y="27" width="70" height="67" class="gdDoor"/>'+slats(30,94)+'<rect x="15" y="90" width="70" height="4" class="gdBar"/>';
      if(st==='check')s+='<path d="M17 36l66 40M83 36L17 76" class="gdTape"/>';
    }
    s+='<rect x="9" y="13" width="82" height="14" rx="1" class="gdBox0"/><path d="M9 15h82" class="gdBoxHi"/>'+
      '<rect x="68" y="14" width="13" height="15" rx="1" class="gdSign"/><text x="74.5" y="18.4" class="gdSg1">GATE</text><text x="74.5" y="27.3" class="gdSg2">'+esc(letter)+'</text>'+
      '<rect x="40" y="6" width="20" height="5" rx="2" class="gdLamp"/>';
    if(open){
      // rear of the truck at the shutter, doors open while loading
      s+='<rect x="22" y="40" width="56" height="46" rx="2" class="gdTk"/><rect x="21" y="38" width="58" height="4" rx="1" class="gdTkTop"/>';
      if(st==='loading'){
        s+='<rect x="26" y="44" width="48" height="40" class="gdCargo"/>';
        for(const [x,y,c] of [[27,72,''],[39,72,' b'],[51,72,''],[27,61,' b'],[39,61,''],[27,50,'']])s+='<rect x="'+x+'" y="'+y+'" width="11.5" height="11" class="gdBox'+c+'"/>';
        s+='<rect x="15" y="43" width="7" height="42" class="gdLeaf"/><rect x="78" y="43" width="7" height="42" class="gdLeaf"/>';
      }else{
        s+='<rect x="26" y="44" width="23.5" height="40" class="gdLeaf"/><rect x="50.5" y="44" width="23.5" height="40" class="gdLeaf"/><path d="M50 44v40M38 48v32M62 48v32" class="gdLock"/>';
        if(st==='ready')s+='<circle cx="50" cy="62" r="9" class="gdOk"/><path d="M45.5 62l3 3 6-6.5" class="gdTick"/>';
      }
      s+='<rect x="20" y="86" width="60" height="5" class="gdCh"/><rect x="37" y="85.5" width="26" height="8.5" rx="1.2" class="gdPl"/><text x="50" y="92.3" class="gdPt">'+esc(tag)+'</text>'+
        '<rect x="22" y="87" width="5" height="3" class="gdRl"/><rect x="73" y="87" width="5" height="3" class="gdRl"/>';
    }
    // paver floor; a red pallet of cartons waits at the bay only while it is really loading
    s+='<rect y="94" width="100" height="22" class="gdFl"/><path d="M0 99h100M0 105h100M0 111h100" class="gdPv"/>';
    if(st==='loading')s+='<g class="gdMove"><rect x="56" y="104" width="26" height="4" class="gdPal"/><rect x="58" y="108" width="3" height="3" class="gdPal"/><rect x="77" y="108" width="3" height="3" class="gdPal"/><rect x="58" y="96" width="7" height="8" class="gdBtl"/><rect x="65.5" y="96" width="7" height="8" class="gdBtl"/><rect x="73" y="96" width="7" height="8" class="gdBtl"/></g>';
    return s+'</svg>';
  }
  function yardTruck(){
    return '<svg viewBox="0 0 64 28" class="gdYt" aria-hidden="true"><rect x="2" y="3" width="42" height="18" rx="2" class="gdYb"/><path d="M44 8h10l7 7v6H44z" class="gdYc"/><path d="M47 10h6l4 5h-10z" class="gdYw"/><rect x="0" y="20" width="62" height="3" rx="1" class="gdCh"/><circle cx="12" cy="24" r="3.6" class="gdYwh"/><circle cx="52" cy="24" r="3.6" class="gdYwh"/></svg>';
  }
  // Progress like a route: yard → shutter loading → ready → gate. Marker sits on the real stage only.
  const STAGE={free:0,check:0,conflict:1,loading:1,ready:2};
  function stageBar(st){
    const at=STAGE[st];
    return '<span class="gdBar" aria-hidden="true"><i style="width:'+(st==='free'||st==='check'?0:at*50)+'%"></i>'+
      (st==='free'||st==='check'?'':'<em style="left:'+at*50+'%"></em>')+'</span>'+
      '<span class="gdStg"><span>Yard</span><span>Loading</span><span>Ready</span></span>';
  }
  function godown(parked,flagged,queue){
    const bay=i=>{
      const rows=parked[i],st=bayState(rows,flagged[i].length);
      const plates=[...new Set(rows.map(r=>key(r.plate)||'?'))];
      const known=rows.every(r=>+r.kg>0),w=rows.reduce((n,r)=>n+(+r.kg>0?Number(r.kg):0),0);
      return '<button type="button" data-bay="'+i+'" class="gdBay '+st+'" aria-label="'+esc(bays[i]+' · '+BAY_LABEL[st]+(plates.length?' · '+plates.join(', '):''))+'">'+
        shutterSvg(st,plates.length>1?'2 VEH':(plates[0]||'').slice(-4),i<5?bayName(i):'R')+
        '<span class="gdHd"><span class="gdSt">'+BAY_LABEL[st]+'</span></span>'+
        stageBar(st)+
        '<span class="gdVn">'+(plates.length?esc(plates.join(' / ')):st==='check'?'Older PO open':'Bay empty')+'</span>'+
        (rows.length?'<span class="gdMeta"><span>'+rows.length+' PO</span><span class="'+(known?'':'bad')+'">'+(known?kg(w):'kg ?')+'</span></span>':'')+
        '</button>';
    };
    const yard=queue.length?queue.map(k=>'<button type="button" class="gdWait" data-wait="'+esc(k)+'">'+yardTruck()+'<span>'+esc(k)+'</span></button>').join(''):'<span class="gdEmpty">No vehicle waiting</span>';
    return '<div class="gdKey"><span class="free">Free</span><span class="load">Loading</span><span class="ready">Ready</span><span class="bad">Check / conflict</span><span class="wait">Waiting in yard</span></div>'+
      '<div class="gdSite">'+
        '<div class="gdHouse"><div class="gdRoof"><b>LWB GODOWN</b><span>Front loading shutters</span></div><div class="gdWall">'+[0,1,2,3,4].map(bay).join('')+'</div></div>'+
        '<div class="gdGate"><svg viewBox="0 0 60 70" aria-hidden="true"><rect x="6" y="18" width="8" height="46" class="gdPost"/><rect x="46" y="18" width="8" height="46" class="gdPost"/><path d="M14 30h32" class="gdBoom"/><rect x="2" y="12" width="16" height="8" rx="2" class="gdCap"/><rect x="42" y="12" width="16" height="8" rx="2" class="gdCap"/></svg><b>Main Gate</b><span>In / Out</span></div>'+
        '<div class="gdYard"><div class="gdYh">Loading yard · waiting vehicles</div><div class="gdQ">'+yard+'</div></div>'+
        '<div class="gdAnnex"><div class="gdRoof s"><b>Rajnigandha</b><span>Right side</span></div>'+bay(5)+'</div>'+
      '</div>';
  }
  function detail(box,i,rows){
    const st=bayState(rows,0),plates=[...new Set(rows.map(r=>key(r.plate)||'?'))];
    const known=rows.every(r=>+r.kg>0),w=rows.reduce((n,r)=>n+(+r.kg>0?Number(r.kg):0),0);
    const trips=[...new Set(rows.map(r=>r.trip).filter(Boolean))];
    box.innerHTML='<span class="gdDh"><b>'+esc(bays[i])+'</b><span class="gdSt '+st+'">'+BAY_LABEL[st]+'</span></span>'+
      (rows.length?'<span class="gdDp">'+esc(plates.join(' / '))+'</span><span class="gdDm"><span><b>'+rows.length+'</b> PO</span><span><b>'+(known?kg(w):'kg ?')+'</b>'+(known?'':' weight missing')+'</span>'+(trips.length?'<span>Trip <b>'+esc(trips.join(', '))+'</b></span>':'')+'</span>':'<span class="gdDp">Available</span><span class="gdDm">'+(ctx.open?'Choose a waiting vehicle, then tap this shutter to start loading.':'No vehicle at this shutter.')+'</span>');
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
    const info=new Map(fleet.map(v=>[key(v.plate),v]));
    const days=[...vehicles].map(([k,cap])=>dayOf(k,cap,moves,previous,info.get(k)));
    const active=moves.filter(x=>['Loading','Ready'].includes(x.state));
    const parked=bays.map(b=>active.filter(x=>x.bay===b));
    const free=parked.slice(0,5).filter((x,i)=>!x.length&&!flagged[i].length).length;
    const queue=[...new Set(moves.filter(x=>x.state==='Waiting').map(x=>key(x.plate)).filter(k=>k&&!active.some(y=>key(y.plate)===k)))];
    const counts=s=>new Set(moves.filter(x=>x.state===s).map(x=>key(x.plate)).filter(Boolean)).size;
    // One header row (Mohit, 21 Dec 2026): tabs, shutters free, older PO and refresh side by side, no extra lines.
    let older='';
    if(previous.length){
      const groups=new Map();
      for(const x of previous){
        const label=[key(x.plate)||'No plate',bays.includes(x.bay)||x.bay==='Main Entry Gate'?x.bay:'Other',x.state].join(' · ');
        groups.set(label,(groups.get(label)||0)+1);
      }
      older='<details class="fbOld"><summary title="Older PO, excluded from today">⚠ '+previous.length+' older PO</summary><div class="fbOldList">'+[...groups].map(([k,n])=>'<div>'+esc(k)+' · '+n+' PO</div>').join('')+'</div></details>';
    }
    let html='<div class="fbHead"><div class="fbTabs">'+['Trips','Shutters','Order list'].map(t=>'<button type="button" class="'+(t===tab?'on':'')+'" data-view="'+t+'">'+t+'</button>').join('')+'</div>'+
      '<div class="fbMeta"><span class="fbFree" title="Front shutters free · Rajnigandha"><b>'+free+'/5</b> front free · R '+(parked[5].length?'busy':flagged[5].length?'check':'free')+'</span>'+older+
      '<button type="button" data-refresh title="Refresh">↻ '+stamp+'</button></div></div>';
    if(tab==='Trips'){
      if(!vehicles.has(plate))plate=vehicles.keys().next().value||'';
      const rows=moves.filter(x=>key(x.plate)===plate);
      const cap=vehicles.get(plate),trips=group(rows);
      const uncertain=rows.some(x=>!x.trip);
      const outstanding=previous.some(x=>key(x.plate)===plate);
      let room=0;
      html+=fleetGrid(days);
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
      html+=godown(parked,flagged,queue);
      if(active.some(x=>!bays.includes(x.bay)))html+='<small>Some vehicles have no mapped shutter. Confirm availability.</small>';
      html+='<div class="fbLine"><b>Waiting</b><select id="fbWait" aria-label="Waiting vehicle">'+queue.map(k=>'<option>'+k+'</option>').join('')+'</select></div><div id="fbHelp">Tap a shutter for details'+(ctx.open?' or choose a waiting vehicle and tap a free shutter.':'.')+'</div>';
    }
    root.innerHTML=html;
    const po=root.querySelector('#fbPO');
    if(po)for(const o of ctx.pending())po.add(new Option([o.order_no,o.customer_name].filter(Boolean).join(' · '),o.id));
    root.onchange=e=>{if(e.target.matches('select:not([id])')){plate=e.target.value;paint()}
      if(e.target.id==='fbWait')root.querySelectorAll('.gdWait').forEach(x=>x.classList.toggle('sel',x.dataset.wait===e.target.value));};
    root.onclick=e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.dataset.view){tab=b.dataset.view;paint();if(tab==='Order list')ctx.list().scrollIntoView({block:'start'});}
      if(b.dataset.plate!=null){plate=b.dataset.plate;paint();root.querySelector('.fbTruck')?.scrollIntoView({block:'center',behavior:'smooth'});return;}
      if(b.hasAttribute('data-refresh'))ctx.reload();
      if(b.hasAttribute('data-assign')){if(po.value)ctx.assign(po.value,plate);else po.focus();}
      if(b.dataset.wait!=null){const w=root.querySelector('#fbWait');w.value=b.dataset.wait;root.querySelectorAll('.gdWait').forEach(x=>x.classList.toggle('sel',x===b));root.querySelector('#fbHelp').textContent=b.dataset.wait+' · Waiting'+(ctx.open?' · tap a free shutter to start loading.':'');return;}
      if(b.dataset.bay!=null){
        const i=Number(b.dataset.bay),r=parked[i],wait=root.querySelector('#fbWait').value;
        if(!r.length&&flagged[i].length){
          root.querySelector('#fbHelp').textContent='Earlier PO still open · check '+bays[i]+' with godown staff before use.';
          return;
        }
        const k=r.length?key(r[0].plate):wait;
        detail(root.querySelector('#fbHelp'),i,r);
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
  // For Transport Allocation's popup: own vehicles free right now, and whether a plate is an own vehicle.
  function ownFree(){
    if(!snapshot)return null;
    const all=snapshot.moves,prev=all.filter(x=>x.previous),moves=all.filter(x=>!x.previous);
    return freeOwn(snapshot.fleet.filter(v=>key(v.plate)).map(v=>dayOf(key(v.plate),Number(v.kg),moves,prev,v))).map(d=>({plate:d.k,cap:d.cap,type:BODY[d.type]||''}));
  }
  window.LWBFleet={show,key,ownFree};
})();
