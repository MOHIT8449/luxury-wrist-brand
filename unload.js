/* LUXURY WRIST BRAND ERP — Start unloading and damaged plates (unload.js). Mohit, 29 Dec 2026. Needs lwb_unload_setup.sql.
 *
 *   LWBUnload.html(vehicles,{act,mis,role}) / .press(button,vehicles,{client,role,onDone})  -> the same list on Gate Pass > Purchase.
 *   LWBUnload.open({client, role, vehicle, onDone})  -> popup: vehicles to unload; with vehicle it opens that one.
 * One vehicle: Start unloading -> No damage / Damage -> for damage: Scan sticker (plate-scan.js) or No sticker, type,
 * cases, PCS, plate after plate (same item, type and batch = one line) -> photo of the damaged goods, once, at the end
 * -> Submit report. That ends it (Mohit, 29 Dec 2026): the vehicle check of the bill is made by lwb_unload_submit
 * (lwb_unload_submit_setup.sql), no second page. A bill made later gets it by itself.
 */
(function(){
  'use strict';
  const V='20261230a',TYPES=[['DAMAGE','Damage','Leakage / Breakage'],['GASLESS','Gasless',''],['SHORTAGE','Short','']],TL={DAMAGE:'Damage',GASLESS:'Gasless',SHORTAGE:'Short'};
  const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const num=v=>Number(v||0),tm=t=>t?new Date(t).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit'}).toUpperCase():'';
  const dmy=d=>d?String(d).slice(8,10)+'/'+String(d).slice(5,7)+'/'+String(d).slice(0,4):'';
  const plate=v=>{const m=/^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{1,4})$/.exec(v||'');return m?[m[1]+m[2],m[3],m[4]].filter(Boolean).join(' '):v||''};
  const day=t=>new Date(t).toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'}),when=t=>(day(t)===day(Date.now())?'':dmy(day(t)).slice(0,5)+' ')+tm(t);
  const toast=(t,k)=>window.ERPShell&&ERPShell.toast?ERPShell.toast(t,k):0;
  const ut=(c,p,u)=>[num(c)?num(c)+(u==='BOX'?' IC':' cs'):'',num(p)?num(p)+' pcs':''].filter(Boolean).join(' + ');
  const CSS=`.ul-d{width:min(560px,100vw);max-width:100vw;height:100dvh;max-height:100dvh;margin:0 0 0 auto;padding:0;border:0;background:#f3f5f8;color:#102947;font:15px/1.4 var(--erp-font,"Segoe UI",Roboto,Arial,sans-serif)}.ul-d::backdrop{background:rgba(16,41,71,.45)}.ul-d[open]{display:flex;flex-direction:column}.ul-d *{box-sizing:border-box}
.ul-h{display:flex;align-items:center;gap:10px;padding:10px 12px;background:#102947;color:#fff;border-bottom:3px solid #ff6a13}.ul-h>div{flex:1;min-width:0}.ul-h h2{margin:0;font-size:17px;font-weight:800;color:#fff!important}.ul-h small{display:block;color:#c9d5e3;font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ul-h button{min-width:44px;min-height:40px;border:1px solid #5b7391;border-radius:9px;background:none;color:#fff;font-size:17px;cursor:pointer}
.ul-b{flex:1;overflow:auto;padding:10px 12px 16px}.ul-c{background:#fff;border:1px solid #dbe2ea;border-radius:11px;padding:10px 12px;margin-bottom:8px}.ul-c.live{border-color:#ff6a13;border-width:2px}
.ul-r{display:flex;align-items:center;gap:10px}.ul-r>div{flex:1;min-width:0}.ul-r b{font-size:16px;font-weight:800}.ul-c small{display:block;color:#54677e;font-size:12.5px;overflow-wrap:anywhere}
.ul-p{display:inline-block;padding:2px 8px;border-radius:99px;font-size:11.5px;font-weight:700;background:#e8eef5;color:#102947;white-space:nowrap}.ul-p.g{background:#d3f0df;color:#0b5a31}.ul-p.a{background:#ffe9da;color:#8a3500}.ul-p.r{background:#fde2e0;color:#9e1528}
:is(.ul-d,.ul-i) button.n{min-height:46px;border-radius:10px;border:1.5px solid #c6d0db;background:#fff;color:#102947;font:inherit;font-weight:800;padding:0 14px;cursor:pointer;white-space:nowrap}:is(.ul-d,.ul-i) button.o{background:#ff6a13;border-color:#ff6a13}:is(.ul-d,.ul-i) button.k{background:#13824a;border-color:#13824a;color:#fff}:is(.ul-d,.ul-i) button.s{min-height:38px;padding:0 10px;font-size:13.5px}:is(.ul-d,.ul-i) button:disabled{opacity:.5;cursor:wait}
.ul-2{display:flex;gap:8px;margin-top:8px}.ul-2 button{flex:1;min-width:0}.ul-q{font-size:17px;font-weight:800;margin:2px 0 4px}.ul-2 button.on.k{background:#13824a}.ul-2 button.big{min-height:60px;font-size:17px}.ul-2 .bad{background:#fde2e0!important;border-color:#e0928c!important;color:#9e1528!important}.ul-2 .good{background:#d3f0df!important;border-color:#8fcfac!important;color:#0b5a31!important}
.ul-t{font-weight:800;color:#54677e;font-size:12.5px;text-transform:uppercase;letter-spacing:.3px;margin:12px 0 6px}.ul-e{color:#b3261e;font-weight:700;font-size:13.5px;margin-top:8px}.ul-e:empty{display:none}.ul-m{color:#54677e;font-size:13px}
.ul-g{display:grid;grid-template-columns:1fr 1fr;gap:10px}.ul-g label{display:grid;gap:4px;font-size:12.5px;font-weight:700;color:#3b4c61;min-width:0}.ul-g .w{grid-column:1/-1}.ul-g input,.ul-g select{font:inherit;font-size:16px;font-weight:700;color:#102947;height:46px;padding:0 10px;border:1.5px solid #c6d0db;border-radius:9px;width:100%;min-width:0;background:#fff}.ul-g .up{text-transform:uppercase}.ul-g .q{font-size:22px;text-align:center;border-color:#ff6a13}
.ul-ty{display:flex;gap:6px}.ul-ty button{flex:1;min-width:0;min-height:50px;border-radius:10px;border:1.5px solid #c6d0db;background:#fff;color:#102947;font:inherit;font-weight:800;font-size:15px;cursor:pointer;padding:2px 4px;line-height:1.15}.ul-ty button.on{background:#fde2e0;border-color:#c8102e;color:#9e1528}.ul-ty small{font-weight:600;font-size:11px;color:inherit}
.ul-f{display:flex;gap:8px;padding:10px 12px calc(10px + env(safe-area-inset-bottom));background:#fff;border-top:1px solid #dbe2ea}.ul-f button{flex:1;min-width:0;min-height:52px;font-size:16px}.ul-f button.th{flex:0 0 auto}
.ul-qq,.ul-tk{display:flex;align-items:center;gap:10px;margin-top:6px;padding-top:6px;border-top:1px solid #edf0f3}.ul-qq>div,.ul-tk>div{flex:1;min-width:0;overflow-wrap:anywhere}.ul-qq b{font-size:14px;font-weight:800}.ul-qq>b{flex:none;font-size:15.5px;color:#9e1528}.ul-tk b{font-size:13px}.ul-k{border:0;background:none;padding:6px 4px;margin:-6px 0;color:#235695;font:inherit;font-weight:700;cursor:pointer}
.ul-i{color:#102947;font-size:15px;line-height:1.4}.ul-i .ul-w{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,400px),1fr));gap:8px;align-items:start}.ul-i .ul-c{margin:0;min-width:0}`;
  const shotJs=()=>js('shot.js?v=20261229x',()=>!!window.LWBShot);
  const js=(src,ok)=>ok()?Promise.resolve():new Promise((y,n)=>{const s=document.createElement('script');s.src=src;s.onload=y;s.onerror=()=>n(Error('Could not load. Check the internet and try again.'));document.head.append(s)});
  let C,O,D,B,cur=null,F=null,E=[],busy=false,el; // E: photos of the damaged goods, sent with the report
  const rpc=async(f,a)=>{const r=await C.rpc(f,a);if(r.error)throw Error(/lwb_unload_/.test(r.error.message)&&/find|exist|schema cache/i.test(r.error.message)?'Unloading is being set up. Try again in a few minutes.':r.error.message);return r.data};
  const inv=v=>[...new Set([...v.invs,...v.bills.map(b=>b.inv)])];
  const vis=()=>B.vehicles.find(v=>cur&&!v.chk&&v.veh===cur.veh&&(v.unload?v.unload.id:null)===cur.id);
  const sku=id=>B.skus.find(s=>s.id===id)||{};
  const noPh=()=>{E.forEach(x=>URL.revokeObjectURL(x.url));E=[]};
  const pick=v=>{noPh();cur=v?{veh:v.veh,id:v.unload?v.unload.id:null}:null;F=null};

  // One vehicle of the one list (Mohit, 30 Dec 2026): the same card in this popup and on Gate Pass > Purchase.
  const TS={OPEN:['a','Waiting for update'],IN_PROGRESS:['','Update given'],DONE:['g','✓ Settled']};
  function card(v,i,o){
    const u=v.unload,c=v.chk,q=v.query||[],t=v.task,p=(k,x)=>'<span class="ul-p '+k+'">'+x+'</span>',open=u&&u.end&&v.bills.some(b=>!b.checked),n=u?u.plates.length:0;
    const st=c?(q.length?p('r','⚠ '+[...new Set(q.map(x=>x.what))].join(', ')):p('g','✓ No damage')):!u?p('','Not started'):!u.end?p('a','Unloading since '+tm(u.at)):(q.length?p('r','⚠ '+[...new Set(q.map(x=>x.what))].join(', ')):u.damage?p('r',n+' plate'+(n===1?'':'s')+' damaged'):p('g','✓ No damage'))+(open?' '+p('a','Report not complete'):'');
    const bill=b=>'<small data-bill="'+esc(b.id)+'"><b style="font-size:12.5px;color:#102947">'+esc(b.inv)+'</b> · '+esc(b.sup||'')+(num(b.cs)?' · '+num(b.cs).toLocaleString('en-IN')+' cs':'')+(o.mis?' <button type="button" class="ul-k" data-a="mis">＋ Mismatch</button>':'')+'</small>',
      none=v.invs.filter(x=>!v.bills.some(b=>String(b.inv).trim().toUpperCase()===String(x).trim().toUpperCase()));
    return '<div class="ul-c'+(u&&!u.end?' live':'')+'"><div class="ul-r"><div><b>'+esc(plate(v.veh))+'</b> '+st+'<small>'+esc([c?'Checked '+when(c.at)+' by '+(c.by||''):u&&u.end?'Unloaded '+when(u.end)+' by '+(u.by||''):'Came '+when(v.at),v.driver].filter(Boolean).join(' · '))+'</small></div>'+
      (c?(o.mis?'<span data-bill="'+esc(v.bills[0].id)+'"><button type="button" class="n s" data-a="pcheck">Change</button></span>':''):o.act?'<button type="button" class="n '+(u?(u.end?'s':''):'o')+'" data-u="'+(u?'see':'start')+'" data-v="'+i+'">'+(!u?'▶ Start unloading':u.end?'Open':'Continue')+'</button>':'')+'</div>'+
      v.bills.map(bill).join('')+(none.length||!v.bills.length?'<small>'+(none.length?'Inv '+esc(none.join(', '))+' · ':'')+'<span style="color:#8a3500;font-weight:700">Bill pending</span></small>':'')+
      q.map(x=>'<div class="ul-qq"><div><b>'+esc(x.item)+'</b><small>'+esc([x.what,x.batch?'Batch '+x.batch:'',x.note].filter(Boolean).join(' · '))+'</small></div><b>'+esc(x.qty)+'</b></div>').join('')+
      (t&&TS[t.status]?'<div class="ul-tk"><div>'+p(TS[t.status][0],TS[t.status][1])+' <b>'+esc(t.to)+'</b>'+(t.note&&t.note.t?'<small>'+esc(t.note.t)+' · '+esc(t.note.by)+' '+esc(when(t.note.at))+'</small>':'')+'</div>'+(t.status!=='DONE'&&(t.mine||O&&O.role==='admin'||o.role==='admin')?'<button type="button" class="n s" data-u="upd" data-t="'+t.id+'">Give update</button>':'')+'</div>':'')+'</div>';
  }
  function sections(L,o){
    const over=v=>v.chk||v.unload&&v.unload.end,draw=l=>'<div class="ul-w">'+l.map(v=>card(v,L.indexOf(v),o)).join('')+'</div>',
      sec=(t,f)=>{const l=L.filter(f);return l.length?'<div class="ul-t">'+t+' · '+l.length+'</div>'+draw(l.slice(0,8))+(l.length>8?'<details><summary class="ul-t">Show '+(l.length-8)+' more</summary>'+draw(l.slice(8))+'</details>':''):''};
    return sec('Unloading now',v=>v.unload&&!v.unload.end)+sec('To unload',v=>!v.unload&&!v.chk)+sec('Unloaded with a query',v=>over(v)&&(v.query||[]).length)+sec('Unloaded, no damage',v=>over(v)&&!(v.query||[]).length);
  }
  function list(){return ['Unloading','To unload, and unloaded in the last 7 days',sections(B.vehicles,{act:true})||'<div class="ul-c ul-m">No purchase vehicle now.</div>','']}
  // Same item, type and batch = one line; its plates can still be changed one by one.
  function groups(u){const m=new Map();for(const p of u.plates){const k=[p.sku,p.issue,p.batch||''].join('|');if(!m.has(k))m.set(k,[]);m.get(k).push(p)}return [...m.values()]}
  const inBill=(v,p)=>v.bills.some(b=>b.skus.includes(p.sku));
  const line=(v,l)=>{const p=l[0],U=sku(p.sku).u,sum=k=>l.reduce((n,x)=>n+num(x[k]),0),open=l.filter(x=>!x.used);
    return '<div class="ul-c"><div class="ul-r"><div><b>'+esc(p.name)+'</b><small>'+(p.batch?'Batch <b style="font-size:13.5px;color:#102947">'+esc(p.batch)+'</b>':'No batch')+(l.length>1?' · '+l.length+' plates':'')+(open.length?'':' · ✓ sent')+'</small>'+
      (open.length&&v.bills.length&&!inBill(v,p)?'<small style="color:#9e1528;font-weight:700">⚠ This item is not in the bill</small>':'')+'</div>'+
      '<div style="flex:none;text-align:right"><b>'+esc(ut(sum('cs'),sum('pc'),U))+'</b><br><span class="ul-p r">'+TL[p.issue]+'</span></div>'+(l.length===1&&open.length?'<button type="button" class="n s" data-u="edit" data-p="'+p.id+'" aria-label="Change '+esc(p.name)+'">✎</button>':'')+'</div>'+
      (l.length>1&&open.length?'<div class="ul-2" style="flex-wrap:wrap">'+open.map(x=>'<button type="button" class="n s" style="flex:0 0 auto" data-u="edit" data-p="'+x.id+'">'+esc(ut(x.cs,x.pc,U))+' ✎</button>').join('')+'</div>':'')+'</div>'};
  // Photos taken at the end carry "-end" in their name; the pictures of the stickers do not count.
  const ended=u=>u.plates.reduce((n,p)=>n+p.photos.filter(x=>/-end[^/]*$/.test(x)).length,0);
  const needPh=u=>u.plates.some(p=>!p.used&&p.issue!=='SHORTAGE');
  function one(v){
    const u=v.unload,sub=[v.driver,inv(v).length?'Inv '+inv(v).join(', '):''].filter(Boolean).join(' · ');
    if(!u)return [plate(v.veh),sub,'<div class="ul-c"><div class="ul-q">Unloading not started</div><div class="ul-m">Came '+esc(when(v.at))+'</div></div>','<button type="button" class="n o" data-u="start" data-v="'+B.vehicles.indexOf(v)+'">▶ Start unloading</button>'];
    const n=u.plates.length,left=u.plates.filter(p=>!p.used).length,todo=!u.end||v.bills.some(b=>!b.checked)||(left&&v.bills.length),have=ended(u);
    return [plate(v.veh),sub,'<div class="ul-c '+(todo?'live':'')+'"><div class="ul-r"><div><b>'+(u.end?(todo?'Report not complete':'✓ Report sent'):'Unloading since '+tm(u.at))+'</b><small>'+(u.end?tm(u.at)+' to '+tm(u.end)+' · ':'')+'by '+esc(u.by||'')+(u.end&&!v.bills.length?' · joins the purchase bill by itself when it is made':'')+'</small></div>'+(!u.end&&!n?'<button type="button" class="n s" data-u="cancel">Wrong start</button>':'')+'</div></div>'+
      (u.damage&&n?'':'<div class="ul-c"><div class="ul-q">'+(u.damage==null?'Is there any damage?':u.damage?'⚠ Damage':'✓ No damage')+'</div>'+(todo?'<div class="ul-m">Damage, gasless, leakage, breakage or short</div><div class="ul-2"><button type="button" class="n big'+(u.damage===false?' good':'')+'" data-u="no">✓ No damage</button><button type="button" class="n big'+(u.damage?' bad':'')+'" data-u="yes">⚠ Damage</button></div>':'')+'</div>')+
      (n?'<div class="ul-t">Damaged goods · '+n+' plate'+(n>1?'s':'')+'</div>'+groups(u).map(l=>line(v,l)).join(''):'')+
      (u.damage&&todo?'<div class="ul-c"><div class="ul-m">'+(n?'Another damaged plate?':'Scan only the plates with damage.')+'</div><div class="ul-2"><button type="button" class="n '+(n?'':'o ')+'big" data-u="scan">Scan sticker</button><button type="button" class="n big" data-u="none">No sticker</button></div></div>':'')+
      (todo&&needPh(u)?'<div class="ul-c"><div class="ul-r"><div><b style="font-size:14.5px">Photo of the damaged goods'+(have?'':'\u00a0*')+'</b><small>'+(have?have+' saved already':'Once, for all plates')+'</small></div><button type="button" class="n s" data-u="photo">📷 Take photo</button></div>'+(E.length?LWBShot.strip(E,'phx'):'')+'</div>':''),
      todo&&(u.damage===false||n)?'<button type="button" class="n k" data-u="submit">✓ Submit report</button>':''];
  }
  function form(v){
    const bs=new Set(v.bills.flatMap(b=>b.skus)),opt=s=>'<option value="'+esc(s.id)+'"'+(s.id===F.sku?' selected':'')+'>'+esc(s.n)+'</option>',a=B.skus.filter(s=>bs.has(s.id)),z=B.skus.filter(s=>!bs.has(s.id)),s=sku(F.sku);
    const read=!F.nosticker&&F.item;
    return [F.id?'Change damaged plate':F.nosticker?'Damaged plate, no sticker':'Damaged plate',plate(v.veh),
      (read?'<div class="ul-c"><div class="ul-r"><div><small>Sticker</small><b style="font-size:14.5px">'+esc(F.item)+'</b><small>'+esc([F.code?'Code '+F.code:'',F.bb?'Best before '+dmy(F.bb):'',F.plate?'Plate …'+F.plate.slice(-8):''].filter(Boolean).join(' · '))+'</small></div><button type="button" class="n s" data-u="scan">Scan again</button></div></div>':'')+
      '<div class="ul-c"><div class="ul-g"><label class="w">Item *<select data-f="sku"><option value="">Choose the item</option>'+(a.length&&z.length?'<optgroup label="In the bill">'+a.map(opt).join('')+'</optgroup><optgroup label="Other">'+z.map(opt).join('')+'</optgroup>':B.skus.map(opt).join(''))+'</select></label>'+
        '<label>'+(F.nosticker?'Batch (from bottle)':'Batch number *')+'<input class="up" data-f="batch" maxlength="30" autocomplete="off" value="'+esc(F.batch)+'"></label><label>Cases on the plate<input data-f="pcases" inputmode="numeric" maxlength="4" value="'+esc(F.pcases)+'"></label></div></div>'+
      '<div class="ul-c"><div class="ul-g"><div class="w ul-ty" role="group" aria-label="Type">'+TYPES.map(t=>'<button type="button" data-ty="'+t[0]+'" class="'+(F.issue===t[0]?'on':'')+'" aria-pressed="'+(F.issue===t[0])+'">'+t[1]+(t[2]?'<br><small>'+t[2]+'</small>':'')+'</button>').join('')+'</div>'+
        '<label>'+(s.u==='BOX'?'IC':'Cases')+' '+TL[F.issue].toLowerCase().replace('damage','damaged')+'\u00a0*<input class="q" data-f="cs" inputmode="numeric" maxlength="4" placeholder="0" value="'+esc(F.cs)+'"></label><label>Loose PCS<input class="q" style="border-color:#c6d0db" data-f="pc" inputmode="numeric" maxlength="4" placeholder="0" value="'+esc(F.pc)+'"></label></div></div>'+
      '<div class="ul-e" role="alert"></div>',
      (F.id?'<button type="button" class="n th" data-u="del">Remove</button>':'<button type="button" class="n th" data-u="back">Back</button>')+'<button type="button" class="n o" data-u="save">Save plate</button>'];
  }
  function draw(){
    const v=cur&&vis(),[t,s,h,f]=!B?['Unloading','','<div class="ul-c ul-m">Loading…</div>','']:!v?list():F?form(v):one(v),top=el.querySelector('.ul-b'),k=(cur?cur.veh:'')+!!F,keep=top&&top.dataset.k===k?top.scrollTop:0;
    el.innerHTML='<div class="ul-h">'+(cur&&v?'<button type="button" data-u="back" aria-label="Back">‹</button>':'')+'<div><h2>'+esc(t)+'</h2><small>'+esc(s)+'</small></div><button type="button" data-u="x" aria-label="Close">✕</button></div><div class="ul-b" data-k="'+esc(k)+'">'+h+'</div>'+(F?'':'<div class="ul-e" role="alert" style="margin:0;padding:6px 12px 0;background:#fff"></div>')+(f?'<div class="ul-f">'+f+'</div>':'');
    el.querySelector('.ul-b').scrollTop=keep;
  }
  const grab=()=>{if(F)el.querySelectorAll('[data-f]').forEach(i=>{F[i.dataset.f]=i.value.trim()})};
  async function load(){B=await rpc('lwb_unload_board');if(cur&&!vis())cur=null}
  const blank=x=>({id:null,sku:'',batch:'',pcases:'',issue:'DAMAGE',cs:'',pc:'',item:'',code:'',bb:'',plate:'',nosticker:false,scan:null,...x});
  async function scan(){
    grab();await js('plate-scan.js?v='+V,()=>!!window.LWBPlateScan);const ours=r=>{const k=r.code&&B.codes[r.code];return k&&sku(k).id?sku(k):LWBPlateScan.match(r,B.skus)||{}},r=await LWBPlateScan.open({name:x=>ours(x).n});if(!r)return;
    const old=F||blank();if(r.nosticker){F={...old,nosticker:true,item:'',code:'',bb:'',plate:''};return}
    const m=ours(r);
    F={...old,nosticker:false,item:r.item||(r.batch?'Read':''),code:r.code,bb:r.bb,plate:r.plate,batch:r.batch,pcases:r.cases||(m.k?String(m.k):''),sku:m.id||'',scan:r.blob||null};
  }
  // Photos are taken here with the camera, never chosen from files (Mohit, 29 Dec 2026).
  async function photo(){await shotJs();for(const blob of await LWBShot.open({title:'Photo of the damaged goods',max:6-E.length}))E.push({blob,url:URL.createObjectURL(blob),at:[]});return E.length>0}
  async function put(id,b,tag){
    const {data:{session:S}}=await C.auth.getSession();if(!S)throw Error('Login again and retry.');
    const p='PLATE/'+id+'/DAMAGE/'+S.user.id.replace(/-/g,'')+'-'+Date.now()+'-'+tag+Math.random().toString(36).slice(2,8)+'.jpg',r=await C.storage.from('lwb-documents').upload(p,b,{contentType:'image/jpeg',upsert:false});
    if(r.error)throw Error('A photo did not go: '+r.error.message+'. Press the button again.');await rpc('lwb_unload_photo',{p_plate:id,p_path:p,p_mime:'image/jpeg',p_size:b.size||0});
  }
  async function save(v){
    grab();const w=/^\d*$/,er=t=>{throw Error(t)};
    if(!F.sku)er('Choose the item.');if(!F.nosticker&&!F.batch)er('Type the batch number, or go back and press No sticker.');
    if(!w.test(F.cs)||!w.test(F.pc)||!w.test(F.pcases))er('Cases and PCS must be whole numbers.');if(!(num(F.cs)+num(F.pc)))er('Enter the damaged cases or PCS.');
    const id=await rpc('lwb_unload_plate',{p:{id:F.id||undefined,unload:v.unload.id,sku:F.sku,issue:F.issue,cs:F.cs,pc:F.pc,batch:F.batch,nosticker:F.nosticker,plate:F.plate,code:F.code,bb:F.bb,pcases:F.pcases}});
    F.id=id; // a failed picture is sent again without a second plate
    if(F.scan){await put(id,F.scan,'s');F.scan=null}
    toast('Plate added','success');F=null;
  }
  async function submit(v){
    const u=v.unload,L=u.plates.filter(p=>!p.used&&p.issue!=='SHORTAGE');
    // No photo yet: the camera opens by itself.
    if(L.length&&!E.length&&!ended(u)&&!await photo())throw Error('Take a photo of the damaged goods.');
    const b=el.querySelector('[data-u=submit]');if(b){b.disabled=true;b.textContent='Sending…'}
    // Every bill that has damage gets the photos: one plate of each carries them.
    const to=[...new Map(L.map(p=>[(v.bills.find(x=>x.skus.includes(p.sku))||{}).id||'',p.id])).values()];
    for(const x of E)for(const id of to)if(!x.at.includes(id)){await put(id,x.blob,'end');x.at.push(id)}
    const r=await rpc('lwb_unload_submit',{p_id:u.id});noPh();await load();if(O.onDone)O.onDone();draw();
    if(r.left.length&&r.bills)throw Error('Not sent: '+r.left.join(', ')+'. The item is not in the bill, or the quantity is more than the bill. Press ✎ to correct it, then Submit report again.');
    toast('Report of '+plate(v.veh)+' sent','success');
  }
  async function act(b){
    const a=b.dataset.u,v=vis();
    if(a==='x')return el.close();
    if(a==='back'){if(F)F=null;else{noPh();cur=null}return draw()}
    if(busy)return;busy=true;const er=t=>{const e=el.querySelector('.ul-e');if(e)e.textContent=t;else toast(t,'error')};
    try{
      if(a==='upd')return await update(b.dataset.t,async()=>{await load();draw()});
      if(a==='see')pick(B.vehicles[b.dataset.v]);
      else if(a==='start'){const x=B.vehicles[b.dataset.v];b.disabled=true;const id=await rpc('lwb_unload_start',{p_vehicle:x.veh});cur={veh:x.veh,id};await load()}
      else if(a==='no'||a==='yes'){if(a==='yes')js('plate-scan.js?v='+V,()=>!!window.LWBPlateScan).then(()=>LWBPlateScan.reader()).catch(()=>{});// the reader loads while the next screen is read
        await rpc('lwb_unload_do',{p_id:v.unload.id,p_do:a==='no'?'NO_DAMAGE':'DAMAGE'});await load()}
      else if(a==='cancel'){if(b.dataset.sure!=='1'){b.dataset.sure='1';b.textContent='Remove start?';return}await rpc('lwb_unload_do',{p_id:v.unload.id,p_do:'CANCEL'});cur=null;await load()}
      else if(a==='submit'){try{await submit(v)}catch(e){draw();throw e}}
      else if(a==='scan')await scan();
      else if(a==='none'){F=blank({nosticker:true})}
      else if(a==='edit'){const p=v.unload.plates.find(x=>x.id===num(b.dataset.p));F=blank({id:p.id,sku:p.sku,batch:p.batch||'',pcases:p.pcases||'',issue:p.issue,cs:p.cs||'',pc:p.pc||'',item:p.plate||p.code?p.name:'',code:p.code||'',bb:p.bb||'',plate:p.plate||'',nosticker:p.nosticker})}
      else if(a==='photo'){if(E.length<6)await photo()}
      else if(a==='del'){if(b.dataset.sure!=='1'){b.dataset.sure='1';b.textContent='Remove?';return}await rpc('lwb_unload_plate_remove',{p_id:F.id});F=null;await load()}
      else if(a==='save'){b.disabled=true;b.textContent='Saving…';try{await save(v)}catch(e){b.disabled=false;b.textContent='Save plate';throw e}await load()}
      draw();
    }catch(e){b.disabled=false;er(e.message||String(e))}finally{busy=false}
  }
  const css=()=>{if(!document.getElementById('ulCss')){const s=document.createElement('style');s.id='ulCss';s.textContent=CSS;document.head.append(s)}};
  async function update(id,done){await js('vehicle-query.js?v=20261230a',()=>!!window.LWBVehicleQuery);await LWBVehicleQuery.open(C,num(id),{onDone:done})}
  // Gate Pass > Purchase: the same list on the page. A press opens the vehicle here.
  function html(L,o){css();const h=sections(L,o);return h?'<div class="ul-i">'+h+'</div>':''}
  async function press(b,L,o){const v=L[b.dataset.v];C=o.client;if(b.dataset.u==='upd')return update(b.dataset.t,o.onDone);return open({...o,vehicle:v.veh,id:v.unload?v.unload.id:null,start:b.dataset.u==='start'})}
  async function open(o){
    C=o.client;O=o;B=null;F=null;noPh();cur=null;busy=false;
    css();
    if(!el||!el.isConnected){el=document.createElement('dialog');el.className='ul-d';document.body.append(el);
      el.addEventListener('click',e=>{if(e.target===el)return F?0:el.close();const t=e.target.closest('[data-ty]'),b=e.target.closest('[data-u]');const px=e.target.closest('[data-phx]');if(px){if(busy)return;const x=E.splice(px.dataset.phx,1)[0];URL.revokeObjectURL(x.url);return draw()}if(t){grab();F.issue=t.dataset.ty;draw()}else if(b)act(b)});
      el.addEventListener('input',()=>{const e=el.querySelector('.ul-e');if(e)e.textContent=''});
      el.addEventListener('change',e=>{if(e.target.dataset.f==='sku'){grab();const k=sku(F.sku).k;if(k&&!F.pcases)F.pcases=String(k);draw()}});
      el.addEventListener('cancel',e=>{if(F){e.preventDefault();F=null;draw()}});el.addEventListener('close',()=>{if(O.onDone)O.onDone()})}
    draw();if(!el.open)el.showModal();
    try{await load();if(o.vehicle){const k=String(o.vehicle).toUpperCase().replace(/[^A-Z0-9]/g,'');const L=B.vehicles.filter(v=>v.veh===k&&!v.chk),v='id' in o?L.find(v=>(v.unload?v.unload.id:null)===o.id):L[0];pick(v);if(v&&!v.unload&&o.start){draw();const b=el.querySelector('[data-u=start]');if(b)return act(b)}}draw()}
    catch(e){el.querySelector('.ul-b').innerHTML='<div class="ul-c ul-e">'+esc(e.message)+'</div>'}
  }
  window.LWBUnload={open,html,press};
})();
