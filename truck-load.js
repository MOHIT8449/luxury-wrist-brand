/* LUXURY WRIST BRAND ERP: truck view (Mohit, 27 Dec 2026).
 * LWBTruck.assign(o)  Transport Assignment > Assign: tick pending POs, the vehicle fills up, pick driver and Godown Manager, one button.
 *                     It never saves on its own: o.save() goes through the page's normal Save Allocation (trip, busy rule, delivery order).
 *                     PO / Sales > Transport Pending uses it too (po-fill.js).
 * LWBTruck.inside(o)  Loading & Dispatch: the same picture of what goes in each vehicle. View only.
 * One box = 1/72 of the vehicle's capacity in kg, not one real case. The place of a real case is not recorded anywhere. */
(() => {
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
  const nf=n=>Math.round(Number(n)||0).toLocaleString('en-IN');
  const vkey=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  // Picture and the four corners of the goods area (top left, top right, bottom right, bottom left; 1024 px wide),
  // by the model number of fleet-board.js. An unknown model gets the plain closed pickup.
  const ART={
    0:['eicher',[[470,120],[960,142],[960,340],[470,336]]],
    1:['lpt',[[453,58],[949,104],[949,309],[453,309]]],
    2:['bolero',[[622,38],[955,79],[955,319],[622,322]]],
    3:['intra',[[561,45],[943,74],[943,300],[561,306]]],
    4:['dostplus',[[528,50],[928,76],[928,309],[528,317]]],
    5:['badadost',[[491,25],[960,64],[960,311],[491,314]]],
    6:['maxima',[[560,43],[850,66],[850,303],[560,307]]],
    7:['alfa',[[540,41],[842,64],[842,303],[540,307]]],
    10:['ace',[[516,51],[848,68],[848,277],[516,283]]],
    11:['dost',[[480,42],[905,62],[905,287],[480,291]]]};
  const SMALL=['eicher','lpt','bolero','intra','dostplus','badadost','maxima','alfa','ace','dost'];
  const modelOf=type=>window.LWBFleet?.modelIndex?LWBFleet.modelIndex({model:type||''}):-1;
  const artOf=type=>ART[modelOf(type)]||ART[11];
  const carries=type=>![8,9].includes(modelOf(type)); // scooter and forklift take no trips
  // Box colour by brand, from the product name.
  const BRANDS=[[/THUMS|THUMPS/,'Thums Up','#7d1626'],[/MAAZA/,'Maaza','#f5a800'],[/SPRITE/,'Sprite','#0f8a4a'],[/SODA/,'Soda','#64748b'],
    [/KINLEY|WATER|BISLERI/,'Water','#2f9be0'],[/FANTA/,'Fanta','#ff7a1a'],[/MONSTER/,'Monster','#1f2937'],[/LIMCA/,'Limca','#9acb2f'],
    [/RIM ?ZIM/,'RimZim','#7b4bb3'],[/PULPY|MINUTE/,'Minute Maid','#ffb52e'],[/COKE|COCA|DIET/,'Coca-Cola','#d61f26'],[/RAJNI|TULSI|PAN MASALA/,'Rajnigandha','#17457e']];
  const brandOf=name=>{const n=String(name||'').toUpperCase();const b=BRANDS.find(x=>x[0].test(n));return b?{n:b[1],c:b[2]}:{n:'Other',c:'#b9834a'};};
  // Unit square -> the slanted side of the container.
  function persp(q){
    const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=q,sx=x0-x1+x2-x3,sy=y0-y1+y2-y3,dx1=x1-x2,dx2=x3-x2,dy1=y1-y2,dy2=y3-y2;
    const d=dx1*dy2-dx2*dy1,g=(sx*dy2-dx2*sy)/d,h=(dx1*sy-sx*dy1)/d,a=x1-x0+g*x1,b=x3-x0+h*x3,c=y1-y0+g*y1,e=y3-y0+h*y3;
    return (u,v)=>{const w=g*u+h*v+1;return [(a*u+b*v+x0)/w,(c*u+e*v+y0)/w];};
  }
  const pts=l=>l.map(p=>p.map(n=>n.toFixed(1)).join(',')).join(' ');
  const COLS=12,ROWS=6;
  // orders: [{tag, kg, items:[{name,kg}]}] in delivery order. The first delivery sits at the rear door.
  function picture(type,cap,orders,label){
    const [file,quad]=artOf(type),P=persp(quad),total=orders.reduce((n,o)=>n+(Number(o.kg)||0),0);
    const per=(cap>0?cap:Math.max(3500,total))/(COLS*ROWS); // capacity not set: drawn as a 3,500 kg pickup
    let boxes='',pins='',k=0,acc=0;const seen=new Map();
    orders.slice().reverse().forEach(o=>{
      const kg=Number(o.kg)||0;if(!kg)return;
      const from=k,by=new Map(),known=(o.items||[]).reduce((n,x)=>n+x.kg,0);
      for(const x of o.items||[]){const b=brandOf(x.name),r=by.get(b.n)||{...b,kg:0};r.kg+=x.kg;by.set(b.n,r);}
      const list=known>0?[...by.values()].filter(x=>x.kg>0).map(x=>({...x,kg:x.kg*kg/known})):[{n:'',c:'#b9834a',kg}];
      for(const b of list){acc+=b.kg;if(b.n)seen.set(b.n,b.c);
        while((k+.5)*per<acc&&k<COLS*ROWS){
          const c=Math.floor(k/ROWS),r=k%ROWS,bh=.81/ROWS,u0=.012+c*.976/COLS,u1=u0+.976/COLS-.004,v1=.97-r*bh,v0=v1-bh+.006;
          const a=u0+(u1-u0)*.14,z=u0+(u1-u0)*.86,m=v0+(v1-v0)*.26,n=v0+(v1-v0)*.76,t=v0+(v1-v0)*.1;
          boxes+=`<polygon points="${pts([P(u0,v0),P(u1,v0),P(u1,v1),P(u0,v1)])}" fill="${['#dca469','#d49a5e','#e2ad74'][(c*5+r*3)%3]}" stroke="#7a4a1c"/><polygon points="${pts([P(u0,v0),P(u1,v0),P(u1,t),P(u0,t)])}" fill="#f3cd9c"/><polygon points="${pts([P(a,m),P(z,m),P(z,n),P(a,n)])}" fill="${b.c}"/>`;
          k++;
        }}
      if(k>from){const [x,y]=P((from+k)/2/(COLS*ROWS),.085);
        pins+=`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="15" fill="#fff"/><text x="${x.toFixed(1)}" y="${(y+6.5).toFixed(1)}" text-anchor="middle" font-size="19" font-weight="700" fill="#102947">${esc(o.tag)}</text>`;}
    });
    let ribs='';for(let i=1;i<32;i++){const a=P(i/32,0),b=P(i/32,1);ribs+='M'+a.map(n=>n.toFixed(1)).join(' ')+'L'+b.map(n=>n.toFixed(1)).join(' ');}
    const left=cap-total;
    return `<div class="tlTruck"><img src="assets/trucks/${file}.webp" alt="${esc(label)}"><svg viewBox="0 0 1024 522" aria-hidden="true">
<polygon points="${pts(quad)}" fill="#b84300"/><polygon points="${pts([P(.03,.07),P(.97,.07),P(.97,.9),P(.03,.9)])}" fill="#d9560a"/><polygon points="${pts([P(.03,.9),P(.97,.9),P(1,1),P(0,1)])}" fill="#7c2d00"/>
${boxes}<path d="${ribs}" stroke="#ff6a13" stroke-opacity=".5" stroke-width="2.5" fill="none"/><polygon points="${pts(quad)}" fill="#ff6a13" fill-opacity=".13" stroke="#ff6a13" stroke-width="5" stroke-linejoin="round"/>${pins}</svg>
${cap>0?`<div class="tlFree${left<0?' over':''}"><b>${nf(Math.abs(left))} kg</b> ${left<0?'over':'free'}</div>`:''}</div>`+
      (seen.size?`<div class="tlKey">${[...seen].map(([n,c])=>`<span><i style="background:${c}"></i>${esc(n)}</span>`).join('')}</div>`:'');
  }
  function head(no,type,cap,kg){
    const pct=cap>0?Math.round(100*kg/cap):null,over=cap>0&&kg>cap?' over':'';
    return `<div class="tlHead"><div><h2>${esc(no)}</h2><div class="mut">${esc(type||'Model not set')} · ${cap>0?'can carry '+nf(cap)+' kg':'capacity not set'}</div></div>`+
      `<div class="tlMeter"><div>${pct==null?'':`<div class="tlBar${over}"><i style="width:${Math.min(100,pct)}%"></i></div><div class="tlEnds"><span>0</span><span>${nf(cap)} kg</span></div>`}</div>`+
      `<div class="tlPct${over}"><b>${pct==null?'–':pct+'%'}</b>${nf(kg)} kg</div></div></div>`;
  }
  const thumb=type=>`<span class="im" style="background-position:${SMALL.indexOf(artOf(type)[0])*100/9}% 0"></span>`;

  // Items of the POs, for the box colours and the product list: order id -> [{name, qty, kg}].
  async function itemsOf(db,ids){
    const out=new Map();
    for(let i=0;i<ids.length;i+=40){
      const r=await db.from('order_items').select('order_id,sku_name,approved_qty,ordered_qty,unit_weight,total_weight').in('order_id',ids.slice(i,i+40));
      if(r.error)continue; // boxes stay plain, weights come from the PO
      for(const x of r.data||[]){const q=Number(x.approved_qty??x.ordered_qty)||0;if(!q)continue;
        if(!out.has(x.order_id))out.set(x.order_id,[]);
        out.get(x.order_id).push({name:x.sku_name,qty:q,kg:q*(Number(x.unit_weight)||0)||Number(x.total_weight)||0});}
    }
    return out;
  }

  /* ---------- Transport Assignment: Assign ---------- */
  const TICK='<svg viewBox="0 0 24 24" fill="none" stroke="#102947" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12l6 6L20 6"/></svg>';
  const A={o:null,pick:[],set:false,veh:'',drv:null,later:false,gm:'',q:'',all:false,busy:false,msg:null,items:new Map(),had:new Set()};
  let slide=false;
  function assign(o){
    A.o=o;const el=o.mount;el.classList.add('tl');
    if(!el.dataset.on){el.dataset.on=1;el.addEventListener('click',onClick);el.addEventListener('input',e=>{if(e.target.matches('.tlFind')){A.q=e.target.value;paintPend();}});
      try{A.gm=localStorage.getItem('lwbTlGm')||'';}catch(_){}}
    paint();
    const need=[...o.ready(),...o.vehicles().flatMap(v=>v.waiting)].map(x=>x.id).filter(id=>!A.had.has(id));
    if(need.length){need.forEach(id=>A.had.add(id));itemsOf(o.db,need).then(m=>{m.forEach((v,k)=>A.items.set(k,v));paint();});}
  }
  const kgOf=x=>Number(x.total_weight)||0;
  const sum=l=>l.reduce((n,x)=>n+kgOf(x),0);
  function state(){
    const ready=A.o.ready(),by=new Map(ready.map(x=>[x.id,x]));
    A.pick=A.pick.filter(id=>by.has(id));
    const vehicles=A.o.vehicles().filter(v=>carries(v.type));
    const rank=v=>v.busy?2:v.waiting.length?1:0;
    vehicles.sort((a,b)=>rank(a)-rank(b)||(b.own?1:0)-(a.own?1:0)||b.cap-a.cap||a.no.localeCompare(b.no));
    if(!vehicles.some(v=>v.no===A.veh))A.veh=(vehicles.find(v=>!rank(v))||vehicles[0]||{}).no||'';
    const v=vehicles.find(x=>x.no===A.veh)||null,mine=A.pick.map(id=>by.get(id)),old=v?v.waiting:[];
    const drivers=A.o.drivers();if(A.drv!=null&&!drivers.some(d=>d.id===A.drv&&!d.busy))A.drv=null;
    const gms=A.o.managers();if(gms&&!gms.some(g=>g.id===A.gm))A.gm='';
    return {ready,vehicles,v,mine,old,drivers,gms,kg:sum(old)+sum(mine),blind:mine.filter(x=>!kgOf(x)).length};
  }
  // Why Assign can not be pressed yet: {t: button text, w: red reason, el: where to look}
  function stop(s){
    if(!s.v)return {t:'No vehicle',w:'No active vehicle in Fleet Master.'};
    if(s.v.busy)return {t:'Vehicle is busy',w:s.v.busy+'. Pick another vehicle.'};
    if(!s.mine.length)return {t:'Tick orders first'};
    if(s.v.cap>0&&s.kg>s.v.cap)return {t:'Too heavy',w:nf(s.kg-s.v.cap)+' kg too much for this vehicle. Remove an order or pick a bigger vehicle.'};
    if(A.drv==null&&!A.later)return {t:'Pick a driver',go:1};
    if(s.gms&&!A.gm)return {t:'Pick Godown Manager',go:1};
    return null;
  }
  // Until the office sets an order, the driver goes to the nearest party first: letters. After ↑ ↓: 1, 2, 3.
  const tagOf=(i,old)=>A.set?String(old+i+1):String.fromCharCode(65+(old+i)%26);
  // o.search: the page has its own search box (PO / Sales), so this view shows none.
  function paintPend(){
    const box=A.o.mount.querySelector('.tlPendList');if(!box)return;
    const q=(A.o.search?A.o.search():A.q).trim().toLowerCase(),area=A.o.area,list=A.o.ready().filter(x=>!q||[x.order_no,x.customer_name,x.sales_person,area(x.id)].some(t=>String(t||'').toLowerCase().includes(q)));
    const groups=new Map(),blind=[];
    for(const x of list){if(!kgOf(x)){blind.push(x);continue;}const a=area(x.id)||'';if(!groups.has(a))groups.set(a,[]);groups.get(a).push(x);}
    const out=[],other=[];
    for(const [a,l] of groups)(a&&l.length>1?out:other).push([a,l]);
    out.sort((a,b)=>b[1].length-a[1].length||sum(b[1])-sum(a[1]));
    const row=(x,a)=>`<button type="button" class="tlPo" role="checkbox" aria-checked="${A.pick.includes(x.id)}" data-po="${esc(x.id)}"><span class="bx">${TICK}</span><span class="nm">${esc(x.customer_name)}${String(x.priority||'').toUpperCase()==='URGENT'?'<span class="tlUrg">URGENT</span>':''}<small>${esc([x.order_no,a,nf(x.total_qty)+' qty'].filter(Boolean).join(' · '))}</small></span><b${kgOf(x)?'':' class="now"'}>${kgOf(x)?nf(kgOf(x))+' kg':'No weight'}</b></button>`;
    const card=(t,l,body,all)=>`<div class="tlCard tlArea"><header><h3>${esc(t)}</h3>${all?`<button type="button" data-all="${esc(l.map(x=>x.id).join(','))}">${l.every(x=>A.pick.includes(x.id))?'Clear':'Pick all '+l.length}</button>`:''}</header>${body}</div>`;
    const top=box.scrollTop;
    box.innerHTML=out.map(([a,l])=>card(a+' · '+nf(sum(l))+' kg',l,l.map(x=>row(x)).join(''),true)).join('')+
      (other.length?card(out.length?'Other areas':'Orders',[],other.flatMap(([a,l])=>l.map(x=>row(x,a))).join('')):'')+
      (blind.length?card('Weight not set · '+blind.length,[],blind.map(x=>row(x,area(x.id))).join('')):'')||
      `<div class="tlCard mut">${q?'No order matches.':'No approved order is waiting for a vehicle.'}</div>`;
    box.scrollTop=top;
  }
  function paint(){
    const el=A.o.mount,s=state(),{v}=s,why=stop(s),n=s.mine.length,PO=k=>k+(k===1?' order':' orders');
    const drivers=s.drivers.slice().sort((a,b)=>(a.busy?2:a.trip?1:0)-(b.busy?2:b.trip?1:0)),show=A.all?drivers:drivers.filter((d,i)=>i<5||d.id===A.drv);
    const inside=[...s.old.map((x,i)=>({x,tag:tagOf(i,0),old:true})),...s.mine.map((x,i)=>({x,tag:tagOf(i,s.old.length),i}))];
    const go=A.busy?'Saving…':why?why.t:'Assign '+PO(n)+(A.later?', driver later':' to '+String((s.drivers.find(d=>d.id===A.drv)||{}).name||'').split(' ')[0]),off=A.busy||!!why;
    const strip=el.querySelector('.tlVs')?.scrollLeft||0,focus=document.activeElement?.classList?.contains('tlFind')?document.activeElement.selectionStart:null;
    el.innerHTML=`<div class="tlGrid">${A.msg?`<div class="tlOk${A.msg.bad?' bad':''}" role="status">${esc(A.msg.text)}</div>`:''}<section class="tlPend" aria-label="Pending orders"><h2>Pending orders <i>${s.ready.length}</i></h2>${A.o.search?'':`<input class="tlFind" type="search" placeholder="Search party, PO or area" aria-label="Search pending orders" value="${esc(A.q)}">`}<div class="tlPendList"></div></section>
<section class="tlMid" aria-label="Vehicle"><div class="tlVs">${s.vehicles.map(x=>`<button type="button" class="tlV${x.no===A.veh?' on':''}${x.busy?' busy':''}" data-veh="${esc(x.no)}" aria-pressed="${x.no===A.veh}">${thumb(x.type)}<span><b>${esc(x.no)}</b>${x.cap?nf(x.cap)+' kg':'kg not set'}${x.own?'':' · Rent'}<em class="${x.busy?'b':x.waiting.length?'a':'f'}">${x.busy?'Busy':x.waiting.length?PO(x.waiting.length)+' given':'Free'}</em></span></button>`).join('')}</div>
${v?head(v.no,v.type,v.cap,s.kg)+picture(v.type,v.cap,inside.map(r=>({tag:r.tag,kg:kgOf(r.x),items:A.items.get(r.x.id)})),v.no+', '+nf(s.kg)+' kg picked'):''}
${why&&why.w?`<div class="tlWarn bad" role="status">⛔ ${esc(why.w)}</div>`:''}${v&&v.older&&!v.busy?`<div class="tlWarn">⚠ ${PO(v.older)} from an earlier day still wait${v.older===1?'s':''} on this vehicle. New orders go as a separate trip.</div>`:''}${s.blind?`<div class="tlWarn">⚠ Weight is not set for ${PO(s.blind)}. The % does not count ${s.blind===1?'it':'them'}.</div>`:''}</section>
<aside class="tlCard tlSide" aria-label="Assign"><div><h3>${PO(inside.length)} in this vehicle</h3>${inside.length>1&&n?`<div class="mut">${A.set?'1 is delivered first.':'Driver goes to the nearest party first. Use ↑ ↓ to set your own order.'}</div>`:''}
${inside.map(r=>`<div class="tlIn"><i class="${r.old?'old':''}">${r.tag}</i><span class="nm">${esc(r.x.customer_name)}<small>${esc(r.x.order_no)}${r.old?' · already given':''}</small></span><b>${kgOf(r.x)?nf(kgOf(r.x))+' kg':'<span class="now">No weight</span>'}</b>${r.old||n<2?'':`<button type="button" class="tlUp" data-mv="-1" data-i="${r.i}" ${r.i?'':'disabled'} aria-label="Deliver ${esc(r.x.customer_name)} earlier">↑</button><button type="button" class="tlUp" data-mv="1" data-i="${r.i}" ${r.i<n-1?'':'disabled'} aria-label="Deliver ${esc(r.x.customer_name)} later">↓</button>`}</div>`).join('')||'<div class="mut">Tick orders in the list. They fill this vehicle.</div>'}</div>
<div class="tlDrv"><h3>Driver</h3><div class="tlOpt">${show.map(d=>`<button type="button" class="tlO${d.id===A.drv?' on':''}" data-drv="${esc(d.id)}" aria-pressed="${d.id===A.drv}" ${d.busy?'disabled':''}>${esc(d.name)}<small class="${d.busy?'b':d.trip?'a':''}">${d.busy?'Busy':d.trip?'On a trip':'Free'}</small></button>`).join('')}<button type="button" class="tlO${A.later?' on':''}" data-later aria-pressed="${A.later}">Pick driver later<small class="m">Load first</small></button></div>${drivers.length>show.length||A.all?`<button type="button" class="tlMore" data-alld>${A.all?'Show fewer':'All '+drivers.length+' drivers'}</button>`:''}</div>
${s.gms?`<div><h3>Godown Manager</h3><div class="tlOpt">${s.gms.map(g=>`<button type="button" class="tlO${g.id===A.gm?' on':''}" data-gm="${esc(g.id)}" aria-pressed="${g.id===A.gm}">${esc(g.name)}</button>`).join('')}</div></div>`:''}
<div class="tlDo"><button type="button" class="tlGo" data-save ${off?'disabled':''}>${esc(go)}</button><button type="button" class="tlAlt" data-form ${n?'':'disabled'} title="Other vehicle, rent, remarks">More options</button></div></aside>
<div class="tlFoot"><span><b>${PO(n)} · ${v&&v.cap?Math.round(100*s.kg/v.cap)+'%':nf(s.kg)+' kg'}</b>${v?esc(v.no)+' · '+nf(s.kg)+' kg':''}</span>${why&&why.go?`<button type="button" class="tlGo" data-side>${esc(why.t)}</button>`:`<button type="button" class="tlGo" data-save ${off?'disabled':''}>${esc(A.busy||why?go:'Assign')}</button>`}</div></div>`;
    paintPend();el.querySelector('.tlVs').scrollLeft=A.msg&&A.msg.ok?0:strip;
    if(focus!=null){const f=el.querySelector('.tlFind');f.focus();f.setSelectionRange(focus,focus);}
    if(slide){slide=false;const t=el.querySelector('.tlTruck');if(t&&t.animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches)t.animate([{transform:'translateX(28%)',opacity:0},{transform:'none',opacity:1}],{duration:380,easing:'cubic-bezier(.2,.7,.2,1)'});}
  }
  const chosen=()=>({ids:A.pick.slice(),vehicle:A.veh,driver:A.later?null:A.o.drivers().find(d=>d.id===A.drv)||null,later:A.later,manager:A.gm,ordered:A.set&&A.pick.length>1});
  async function onClick(e){
    const b=e.target.closest('button');if(!b||b.disabled||A.busy)return;const d=b.dataset;
    if(d.po){A.pick=A.pick.includes(d.po)?A.pick.filter(x=>x!==d.po):[...A.pick,d.po];}
    else if(d.all){const l=d.all.split(','),on=l.every(x=>A.pick.includes(x));A.pick=on?A.pick.filter(x=>!l.includes(x)):[...A.pick,...l.filter(x=>!A.pick.includes(x))];}
    else if(d.veh){if(d.veh!==A.veh){A.veh=d.veh;slide=true;}}
    else if(d.mv){const i=Number(d.i),j=i+Number(d.mv);[A.pick[i],A.pick[j]]=[A.pick[j],A.pick[i]];A.set=true;}
    else if(d.drv){A.drv=A.drv===d.drv?null:d.drv;A.later=false;}
    else if('later' in d){A.later=!A.later;A.drv=null;}
    else if('alld' in d)A.all=!A.all;
    else if(d.gm){A.gm=d.gm;try{localStorage.setItem('lwbTlGm',A.gm);}catch(_){}}
    else if('side' in d){A.o.mount.querySelector('.tlDrv').scrollIntoView({block:'center',behavior:'smooth'});return;}
    else if('form' in d){A.o.form(chosen());return;}
    else if('save' in d){
      if(stop(state()))return;
      A.busy=true;paint();
      let r=false;try{r=await A.o.save(chosen());}finally{A.busy=false;}
      // true / false when the page shows its own message, else {ok, bad, text} shown on top of this view
      A.msg=r&&r.text?r:null;
      if(r===true||r&&r.ok){A.pick=[];A.set=false;A.drv=null;A.later=false;A.veh='';slide=true;}
    }else return;
    if(!('save' in d))A.msg=null;
    if(A.pick.length<2)A.set=false;
    paint();
    if(A.msg)A.o.mount.querySelector('.tlOk')?.scrollIntoView({block:'center',behavior:'smooth'});
  }

  /* ---------- Loading & Dispatch: what goes in each vehicle (view only) ---------- */
  const L={o:null,at:'',open:'',items:new Map(),had:new Set()};
  const STEP={transport_allocated:['To load','a'],loading:['Loading','a'],loaded:['Loaded','f']};
  // o: {mount, db, trips:()=>[{key,no,type,cap,driver,orders:[{id,order_no,customer_name,total_weight,total_qty,status}]}], load:id=>, canLoad:order=>bool}
  function inside(o){
    L.o=o;const el=o.mount;
    if(!el.dataset.on){el.dataset.on=1;el.classList.add('tl');el.addEventListener('click',e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.dataset.trip){L.at=b.dataset.trip;L.open='';slide=true;paintInside();}
      else if(b.dataset.see){L.open=L.open===b.dataset.see?'':b.dataset.see;paintInside();}
      else if(b.dataset.load)L.o.load(b.dataset.load);});}
    paintInside();
    const need=o.trips().flatMap(t=>t.orders).map(x=>x.id).filter(id=>!L.had.has(id));
    if(need.length){need.forEach(id=>L.had.add(id));itemsOf(o.db,need).then(m=>{m.forEach((v,k)=>L.items.set(k,v));paintInside();});}
  }
  const tagIn=(t,i)=>t.set||t.orders.length===1?i+1:String.fromCharCode(65+i%26);
  function paintInside(){
    const el=L.o.mount,trips=L.o.trips();
    if(!trips.length){el.innerHTML='';return;}
    if(!trips.some(t=>t.key===L.at))L.at=trips[0].key;
    const t=trips.find(x=>x.key===L.at),kg=sum(t.orders),blind=t.orders.filter(x=>!kgOf(x)).length,strip=el.querySelector('.tlVs')?.scrollLeft||0;
    const st=x=>x.orders.every(y=>y.status==='loaded')?['Loaded','f']:x.orders.some(y=>y.status!=='transport_allocated')?['Loading','a']:['To load','a'];
    el.innerHTML=`<div class="tlTop"><h3>In the vehicle</h3><span class="mut">${trips.length} vehicle${trips.length>1?'s':''}</span></div>
<div class="tlVs">${trips.map(x=>`<button type="button" class="tlV${x===t?' on':''}" data-trip="${esc(x.key)}" aria-pressed="${x===t}">${thumb(x.type)}<span><b>${esc(x.no)}</b>${x.orders.length} order${x.orders.length>1?'s':''} · ${nf(sum(x.orders))} kg<em class="${st(x)[1]}">${st(x)[0]}</em></span></button>`).join('')}</div>
<div class="tlTwo"><div>${head(t.no,t.type,t.cap,kg)}${picture(t.type,t.cap,t.orders.map((x,i)=>({tag:tagIn(t,i),kg:kgOf(x),items:L.items.get(x.id)})),t.no+', '+nf(kg)+' kg')}${blind?`<div class="tlWarn">⚠ Weight is not set for ${blind} order${blind>1?'s':''}. The % does not count ${blind>1?'them':'it'}.</div>`:''}</div>
<div class="tlCard"><h3>${t.set?'Load the last delivery first':'Orders in this vehicle'}</h3><div class="mut">${t.driver?'Driver: '+esc(t.driver):'Driver not picked yet'}${t.set?' · 1 is delivered first':''}</div>
${t.orders.map((x,i)=>{const it=L.items.get(x.id)||[],s=STEP[x.status]||['',''];return `<div class="tlIn"><i>${tagIn(t,i)}</i><button type="button" class="nm tlName" data-see="${esc(x.id)}" aria-expanded="${L.open===x.id}">${esc(x.customer_name)}<small>${esc(x.order_no)} · ${nf(x.total_qty)} qty · ${kgOf(x)?nf(kgOf(x))+' kg':'No weight'} · ${s[0]} ${L.open===x.id?'▴':'▾'}</small></button><button type="button" class="tlOpen" data-load="${esc(x.id)}">${L.o.canLoad(x)?'Load':'View'}</button></div>`+
      (L.open===x.id?`<div class="tlItems">${it.map(y=>`<div><span>${esc(y.name)}</span><b>${nf(y.qty)}</b></div>`).join('')||'<span class="mut">No items found.</span>'}</div>`:'');}).join('')}</div></div>`;
    el.querySelector('.tlVs').scrollLeft=strip;
    if(slide){slide=false;const p=el.querySelector('.tlTruck');if(p&&p.animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches)p.animate([{transform:'translateX(28%)',opacity:0},{transform:'none',opacity:1}],{duration:380,easing:'cubic-bezier(.2,.7,.2,1)'});}
  }
  window.LWBTruck={assign,inside,picture,brandOf};
})();
