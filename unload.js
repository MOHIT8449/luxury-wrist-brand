/* LUXURY WRIST BRAND ERP — Start unloading and damaged plates (unload.js). Mohit, 29 Dec 2026. Needs lwb_unload_setup.sql.
 *
 *   LWBUnload.open({client, role, vehicle, onDone})  -> popup: vehicles to unload; with vehicle it opens that one.
 * One vehicle: Start unloading -> No damage / Damage -> for damage: Scan sticker (plate-scan.js) or No sticker, type,
 * cases, PCS, photo of the damaged goods -> Unloading finished. Only plates with damage are added.
 * Stock and the claim still come from the vehicle check (purchase-damage.js), which fills itself from these plates.
 */
(function(){
  'use strict';
  const V='20261229w',TYPES=[['DAMAGE','Damage','Leakage / Breakage'],['GASLESS','Gasless',''],['SHORTAGE','Short','']],TL={DAMAGE:'Damage',GASLESS:'Gasless',SHORTAGE:'Short'};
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
.ul-d button.n{min-height:46px;border-radius:10px;border:1.5px solid #c6d0db;background:#fff;color:#102947;font:inherit;font-weight:800;padding:0 14px;cursor:pointer;white-space:nowrap}.ul-d button.o{background:#ff6a13;border-color:#ff6a13}.ul-d button.k{background:#13824a;border-color:#13824a;color:#fff}.ul-d button.s{min-height:38px;padding:0 10px;font-size:13.5px}.ul-d button:disabled{opacity:.5;cursor:wait}
.ul-2{display:flex;gap:8px;margin-top:8px}.ul-2 button{flex:1;min-width:0}.ul-q{font-size:17px;font-weight:800;margin:2px 0 4px}.ul-2 button.on.k{background:#13824a}.ul-2 button.big{min-height:60px;font-size:17px}.ul-2 .bad{background:#fde2e0!important;border-color:#e0928c!important;color:#9e1528!important}.ul-2 .good{background:#d3f0df!important;border-color:#8fcfac!important;color:#0b5a31!important}
.ul-t{font-weight:800;color:#54677e;font-size:12.5px;text-transform:uppercase;letter-spacing:.3px;margin:12px 0 6px}.ul-e{color:#b3261e;font-weight:700;font-size:13.5px;margin-top:8px}.ul-e:empty{display:none}.ul-m{color:#54677e;font-size:13px}
.ul-g{display:grid;grid-template-columns:1fr 1fr;gap:10px}.ul-g label{display:grid;gap:4px;font-size:12.5px;font-weight:700;color:#3b4c61;min-width:0}.ul-g .w{grid-column:1/-1}.ul-g input,.ul-g select{font:inherit;font-size:16px;font-weight:700;color:#102947;height:46px;padding:0 10px;border:1.5px solid #c6d0db;border-radius:9px;width:100%;min-width:0;background:#fff}.ul-g .up{text-transform:uppercase}.ul-g .q{font-size:22px;text-align:center;border-color:#ff6a13}
.ul-ty{display:flex;gap:6px}.ul-ty button{flex:1;min-width:0;min-height:50px;border-radius:10px;border:1.5px solid #c6d0db;background:#fff;color:#102947;font:inherit;font-weight:800;font-size:15px;cursor:pointer;padding:2px 4px;line-height:1.15}.ul-ty button.on{background:#fde2e0;border-color:#c8102e;color:#9e1528}.ul-ty small{font-weight:600;font-size:11px;color:inherit}
.ul-ph{display:flex;gap:6px;flex-wrap:wrap;align-items:center}.ul-ph img{width:58px;height:58px;object-fit:cover;border-radius:8px;border:1px solid #dbe2ea}
.ul-f{display:flex;gap:8px;padding:10px 12px calc(10px + env(safe-area-inset-bottom));background:#fff;border-top:1px solid #dbe2ea}.ul-f button{flex:1;min-width:0;min-height:52px;font-size:16px}.ul-f button.th{flex:0 0 auto}`;
  const js=(src,ok)=>ok()?Promise.resolve():new Promise((y,n)=>{const s=document.createElement('script');s.src=src;s.onload=y;s.onerror=()=>n(Error('Could not load. Check the internet and try again.'));document.head.append(s)});
  let C,O,D,B,cur=null,F=null,busy=false,el;
  const rpc=async(f,a)=>{const r=await C.rpc(f,a);if(r.error)throw Error(/lwb_unload_/.test(r.error.message)&&/find|exist|schema cache/i.test(r.error.message)?'Unloading is being set up. Try again in a few minutes.':r.error.message);return r.data};
  const inv=v=>[...new Set([...v.invs,...v.bills.map(b=>b.inv)])];
  const vis=()=>B.vehicles.find(v=>cur&&v.veh===cur.veh&&(v.unload?v.unload.id:null)===cur.id);
  const sku=id=>B.skus.find(s=>s.id===id)||{};
  const pick=v=>{cur=v?{veh:v.veh,id:v.unload?v.unload.id:null}:null;F=null};

  function list(){
    const row=v=>{const u=v.unload,n=u?u.plates.length:0,st=!u?'':u.end?'<span class="ul-p '+(u.damage?'r':'g')+'">'+(u.damage?n+' plate'+(n===1?'':'s')+' damaged':'✓ No damage')+'</span>':'<span class="ul-p a">Unloading since '+tm(u.at)+'</span>';
      return '<div class="ul-c'+(u&&!u.end?' live':'')+'"><div class="ul-r"><div><b>'+esc(plate(v.veh))+'</b> '+st+'<small>'+esc(['Came '+when(v.at),v.driver,inv(v).length?'Inv '+inv(v).join(', '):''].filter(Boolean).join(' · '))+'</small></div>'+
        '<button type="button" class="n '+(u?(u.end?'s':''):'o')+'" data-u="'+(u?'see':'start')+'" data-v="'+B.vehicles.indexOf(v)+'">'+(!u?'▶ Start unloading':u.end?'Open':'Continue')+'</button></div></div>'};
    const sec=(t,l)=>l.length?'<div class="ul-t">'+t+' · '+l.length+'</div>'+l.map(row).join(''):'';
    const L=B.vehicles;return [ 'Unloading','Purchase vehicles of today and yesterday',(L.length?sec('Unloading now',L.filter(v=>v.unload&&!v.unload.end))+sec('To unload',L.filter(v=>!v.unload))+sec('Finished',L.filter(v=>v.unload&&v.unload.end)):'<div class="ul-c ul-m">No purchase vehicle to unload. The vehicle comes here after + Add purchase or its purchase bill.</div>'),''];
  }
  const line=(p,x)=>'<div class="ul-c"><div class="ul-r"><div><b>'+esc(p.name)+'</b><small>'+(p.batch?'Batch <b style="font-size:13.5px;color:#102947">'+esc(p.batch)+'</b>':'No batch')+(p.nosticker?' · no sticker':'')+(p.photos.length?' · '+p.photos.length+' photo'+(p.photos.length>1?'s':''):'')+(p.used?' · ✓ in the vehicle check':'')+'</small></div>'+
    '<div style="flex:none;text-align:right"><b>'+esc(ut(p.cs,p.pc,sku(p.sku).u))+'</b><br><span class="ul-p r">'+TL[p.issue]+'</span></div>'+(p.used?'':'<button type="button" class="n s" data-u="edit" data-p="'+p.id+'" aria-label="Change '+esc(p.name)+'">✎</button>')+'</div></div>';
  function one(v){
    const u=v.unload,sub=[v.driver,inv(v).length?'Inv '+inv(v).join(', '):''].filter(Boolean).join(' · ');
    if(!u)return [plate(v.veh),sub,'<div class="ul-c"><div class="ul-q">Unloading not started</div><div class="ul-m">Came '+esc(when(v.at))+'</div></div>','<button type="button" class="n o" data-u="start" data-v="'+B.vehicles.indexOf(v)+'">▶ Start unloading</button>'];
    const n=u.plates.length,wait=v.bills.filter(b=>!b.checked),left=u.plates.filter(p=>!p.used).length;
    const chk=wait.length||left?(v.bills.length?v.bills.filter(b=>!b.checked||(left&&u.plates.some(p=>!p.used&&b.skus.includes(p.sku)))).map(b=>'<button type="button" class="n '+(u.end?'o':'')+'" data-u="check" data-b="'+esc(b.id)+'">Vehicle check · '+esc(b.inv)+'</button>').join(''):''):'';
    return [plate(v.veh),sub,'<div class="ul-c live"><div class="ul-r"><div><b>'+(u.end?'✓ Unloading finished':'Unloading since '+tm(u.at))+'</b><small>'+(u.end?tm(u.at)+' to '+tm(u.end)+' · ':'')+'by '+esc(u.by||'')+'</small></div>'+(!u.end&&!n?'<button type="button" class="n s" data-u="cancel">Wrong start</button>':'')+'</div></div>'+
      '<div class="ul-c"><div class="ul-q">'+(u.damage==null?'Is there any damage?':u.damage?'⚠ Damage':'✓ No damage')+'</div><div class="ul-m">Damage, gasless, leakage, breakage or short</div>'+
        (u.damage&&n?'':'<div class="ul-2"><button type="button" class="n big'+(u.damage===false?' good':'')+'" data-u="no">✓ No damage</button><button type="button" class="n big'+(u.damage?' bad':'')+'" data-u="yes">⚠ Damage</button></div>')+
        (u.damage?'<div class="ul-m" style="margin-top:10px">Scan only the plates with damage.</div><div class="ul-2"><button type="button" class="n o big" data-u="scan">Scan sticker</button><button type="button" class="n big" data-u="none">No sticker</button></div>':'')+'</div>'+
      (n?'<div class="ul-t">Damaged plates · '+n+'</div>'+u.plates.map(line).join(''):'')+
      (u.damage!=null&&chk?'<div class="ul-c"><div class="ul-m">'+(left?'Next: open the vehicle check. The damaged plates are filled in already.':'Next: vehicle check of the bill.')+'</div><div class="ul-2" style="flex-wrap:wrap">'+chk+'</div></div>':u.damage&&left&&!v.bills.length?'<div class="ul-c ul-m">The purchase bill is not made yet. These plates fill into its vehicle check by themselves.</div>':''),
      u.end?'':'<button type="button" class="n k" data-u="finish">✓ Unloading finished</button>'];
  }
  function form(v){
    const bs=new Set(v.bills.flatMap(b=>b.skus)),opt=s=>'<option value="'+esc(s.id)+'"'+(s.id===F.sku?' selected':'')+'>'+esc(s.n)+'</option>',a=B.skus.filter(s=>bs.has(s.id)),z=B.skus.filter(s=>!bs.has(s.id)),s=sku(F.sku);
    const read=!F.nosticker&&F.item;
    return [F.id?'Change damaged plate':F.nosticker?'Damaged plate, no sticker':'Damaged plate',plate(v.veh),
      (read?'<div class="ul-c"><div class="ul-r"><div><small>Sticker</small><b style="font-size:14.5px">'+esc(F.item)+'</b><small>'+esc([F.code?'Code '+F.code:'',F.bb?'Best before '+dmy(F.bb):'',F.plate?'Plate …'+F.plate.slice(-8):''].filter(Boolean).join(' · '))+'</small></div><button type="button" class="n s" data-u="scan">Scan again</button></div></div>':'')+
      '<div class="ul-c"><div class="ul-g"><label class="w">Item *<select data-f="sku"><option value="">Choose the item</option>'+(a.length&&z.length?'<optgroup label="In the bill">'+a.map(opt).join('')+'</optgroup><optgroup label="Other">'+z.map(opt).join('')+'</optgroup>':B.skus.map(opt).join(''))+'</select></label>'+
        '<label>'+(F.nosticker?'Batch (from bottle)':'Batch number *')+'<input class="up" data-f="batch" maxlength="30" autocomplete="off" value="'+esc(F.batch)+'"></label><label>Cases on the plate<input data-f="pcases" inputmode="numeric" maxlength="4" value="'+esc(F.pcases)+'"></label></div></div>'+
      '<div class="ul-c"><div class="ul-g"><div class="w ul-ty" role="group" aria-label="Type">'+TYPES.map(t=>'<button type="button" data-ty="'+t[0]+'" class="'+(F.issue===t[0]?'on':'')+'" aria-pressed="'+(F.issue===t[0])+'">'+t[1]+(t[2]?'<br><small>'+t[2]+'</small>':'')+'</button>').join('')+'</div>'+
        '<label>'+(s.u==='BOX'?'IC':'Cases')+' '+TL[F.issue].toLowerCase().replace('damage','damaged')+' *<input class="q" data-f="cs" inputmode="numeric" maxlength="4" placeholder="0" value="'+esc(F.cs)+'"></label><label>Loose PCS<input class="q" style="border-color:#c6d0db" data-f="pc" inputmode="numeric" maxlength="4" placeholder="0" value="'+esc(F.pc)+'"></label></div></div>'+
      '<div class="ul-c"><div class="ul-r"><div><b style="font-size:14.5px">Photo of the damaged goods</b><small>'+(F.have?F.have+' saved already':'Helps the company accept the claim')+'</small></div><button type="button" class="n s" data-u="photo">📷 Add photo</button></div>'+(F.ph.length?'<div class="ul-ph" style="margin-top:8px">'+F.ph.map(x=>'<img alt="Damaged goods" src="'+x.url+'">').join('')+'</div>':'')+'</div><div class="ul-e" role="alert"></div>',
      (F.id?'<button type="button" class="n th" data-u="del">Remove</button>':'<button type="button" class="n th" data-u="back">Back</button>')+'<button type="button" class="n o" data-u="save">Save plate</button>'];
  }
  function draw(){
    const v=cur&&vis(),[t,s,h,f]=!B?['Unloading','','<div class="ul-c ul-m">Loading…</div>','']:!v?list():F?form(v):one(v),top=el.querySelector('.ul-b'),k=(cur?cur.veh:'')+!!F,keep=top&&top.dataset.k===k?top.scrollTop:0;
    el.innerHTML='<div class="ul-h">'+(cur&&v?'<button type="button" data-u="back" aria-label="Back">‹</button>':'')+'<div><h2>'+esc(t)+'</h2><small>'+esc(s)+'</small></div><button type="button" data-u="x" aria-label="Close">✕</button></div><div class="ul-b" data-k="'+esc(k)+'">'+h+'</div>'+(f?'<div class="ul-f">'+f+'</div>':'')+'<input type="file" accept="image/*" capture="environment" multiple hidden>';
    el.querySelector('.ul-b').scrollTop=keep;
  }
  const grab=()=>{if(F)el.querySelectorAll('[data-f]').forEach(i=>{F[i.dataset.f]=i.value.trim()})};
  async function load(){B=await rpc('lwb_unload_board');if(cur&&!vis())cur=null}
  const blank=x=>({id:null,sku:'',batch:'',pcases:'',issue:'DAMAGE',cs:'',pc:'',item:'',code:'',bb:'',plate:'',nosticker:false,scan:null,ph:[],have:0,...x});
  async function scan(){
    grab();await js('plate-scan.js?v='+V,()=>!!window.LWBPlateScan);const r=await LWBPlateScan.open();if(!r)return;
    const old=F||blank();if(r.nosticker){F={...old,nosticker:true,item:'',code:'',bb:'',plate:''};return}
    const known=r.code&&B.codes[r.code],m=known&&sku(known).id?sku(known):LWBPlateScan.match(r,B.skus)||{};
    F={...old,nosticker:false,item:r.item||(r.batch?'Read':''),code:r.code,bb:r.bb,plate:r.plate,batch:r.batch,pcases:r.cases||(m.k?String(m.k):''),sku:m.id||'',scan:r.blob||null};
  }
  // Phone photos are large: 1280 px is enough for a claim.
  const shrink=f=>new Promise((ok,bad)=>{const i=new Image(),u=URL.createObjectURL(f);i.onload=()=>{const s=Math.min(1,1280/Math.max(i.width,i.height)),c=document.createElement('canvas');c.width=Math.round(i.width*s);c.height=Math.round(i.height*s);c.getContext('2d').drawImage(i,0,0,c.width,c.height);URL.revokeObjectURL(u);c.toBlob(b=>b?ok(b):bad(Error('Photo could not be read')),'image/jpeg',.76)};i.onerror=()=>bad(Error('Photo could not be read'));i.src=u});
  async function save(v){
    grab();const w=/^\d*$/,er=t=>{throw Error(t)};
    if(!F.sku)er('Choose the item.');if(!F.nosticker&&!F.batch)er('Type the batch number, or go back and press No sticker.');
    if(!w.test(F.cs)||!w.test(F.pc)||!w.test(F.pcases))er('Cases and PCS must be whole numbers.');if(!(num(F.cs)+num(F.pc)))er('Enter the damaged cases or PCS.');
    const {data:{session:S}}=await C.auth.getSession();if(!S)er('Login again and retry.');
    const id=await rpc('lwb_unload_plate',{p:{id:F.id||undefined,unload:v.unload.id,sku:F.sku,issue:F.issue,cs:F.cs,pc:F.pc,batch:F.batch,nosticker:F.nosticker,plate:F.plate,code:F.code,bb:F.bb,pcases:F.pcases}});
    F.id=id; // a failed photo is sent again without a second plate
    const put=async b=>{const p='PLATE/'+id+'/DAMAGE/'+S.user.id.replace(/-/g,'')+'-'+Date.now()+'-'+Math.random().toString(36).slice(2,8)+'.jpg',r=await C.storage.from('lwb-documents').upload(p,b,{contentType:'image/jpeg',upsert:false});if(r.error)throw Error('Plate saved, but a photo did not go: '+r.error.message+'. Press Save plate again.');await rpc('lwb_unload_photo',{p_plate:id,p_path:p,p_mime:'image/jpeg',p_size:b.size||0})};
    if(F.scan){await put(F.scan);F.scan=null;F.have++}
    while(F.ph.length){await put(F.ph[0].blob);URL.revokeObjectURL(F.ph[0].url);F.ph.shift();F.have++}
    toast('Damaged plate saved','success');F=null;
  }
  async function check(bill){await js('purchase-damage.js?v='+V,()=>!!window.LWBPurchaseDamage);el.close();LWBPurchaseDamage.form({client:C,id:bill,role:O.role,onDone:()=>O.onDone&&O.onDone()})}
  async function act(b){
    const a=b.dataset.u,v=vis();
    if(a==='x')return el.close();
    if(a==='back'){if(F){F=null}else cur=null;return draw()}
    if(busy)return;busy=true;const er=t=>{const e=el.querySelector('.ul-e');if(e)e.textContent=t;else toast(t,'error')};
    try{
      if(a==='see')pick(B.vehicles[b.dataset.v]);
      else if(a==='start'){const x=B.vehicles[b.dataset.v];b.disabled=true;const id=await rpc('lwb_unload_start',{p_vehicle:x.veh});cur={veh:x.veh,id};await load()}
      else if(a==='no'||a==='yes'){if(a==='yes')js('plate-scan.js?v='+V,()=>!!window.LWBPlateScan).then(()=>LWBPlateScan.reader()).catch(()=>{});// the reader loads while the next screen is read
        await rpc('lwb_unload_do',{p_id:v.unload.id,p_do:a==='no'?'NO_DAMAGE':'DAMAGE'});await load()}
      else if(a==='cancel'){if(b.dataset.sure!=='1'){b.dataset.sure='1';b.textContent='Remove start?';return}await rpc('lwb_unload_do',{p_id:v.unload.id,p_do:'CANCEL'});cur=null;await load()}
      else if(a==='finish'){await rpc('lwb_unload_do',{p_id:v.unload.id,p_do:'FINISH'});toast('Unloading of '+plate(v.veh)+' finished','success');await load();const w=vis(),l=w?w.bills.filter(x=>!x.checked):[];if(O.onDone)O.onDone();if(l.length===1){busy=false;return check(l[0].id)}}
      else if(a==='scan')await scan();
      else if(a==='none'){F=blank({nosticker:true})}
      else if(a==='edit'){const p=v.unload.plates.find(x=>x.id===num(b.dataset.p));F=blank({id:p.id,sku:p.sku,batch:p.batch||'',pcases:p.pcases||'',issue:p.issue,cs:p.cs||'',pc:p.pc||'',item:p.plate||p.code?p.name:'',code:p.code||'',bb:p.bb||'',plate:p.plate||'',nosticker:p.nosticker,have:p.photos.length})}
      else if(a==='photo'){grab();el.querySelector('input[type=file]').click();return}
      else if(a==='del'){if(b.dataset.sure!=='1'){b.dataset.sure='1';b.textContent='Remove?';return}await rpc('lwb_unload_plate_remove',{p_id:F.id});F=null;await load()}
      else if(a==='save'){b.disabled=true;b.textContent='Saving…';try{await save(v)}catch(e){b.disabled=false;b.textContent='Save plate';throw e}await load()}
      else if(a==='check'){busy=false;return check(b.dataset.b)}
      draw();
    }catch(e){b.disabled=false;er(e.message||String(e))}finally{busy=false}
  }
  async function open(o){
    C=o.client;O=o;B=null;F=null;cur=null;busy=false;
    if(!document.getElementById('ulCss')){const s=document.createElement('style');s.id='ulCss';s.textContent=CSS;document.head.append(s)}
    if(!el||!el.isConnected){el=document.createElement('dialog');el.className='ul-d';document.body.append(el);
      el.addEventListener('click',e=>{if(e.target===el)return F?0:el.close();const t=e.target.closest('[data-ty]'),b=e.target.closest('[data-u]');if(t){grab();F.issue=t.dataset.ty;draw()}else if(b)act(b)});
      el.addEventListener('change',async e=>{if(e.target.type==='file'){grab();const l=[...e.target.files].slice(0,6);try{for(const f of l){if(F.ph.length>=6)break;const blob=await shrink(f);F.ph.push({blob,url:URL.createObjectURL(blob)})}}catch(x){toast(x.message,'error')}draw()}
        else if(e.target.dataset.f==='sku'){grab();const k=sku(F.sku).k;if(k&&!F.pcases)F.pcases=String(k);draw()}});
      el.addEventListener('cancel',e=>{if(F){e.preventDefault();F=null;draw()}});el.addEventListener('close',()=>{if(O.onDone)O.onDone()})}
    draw();if(!el.open)el.showModal();
    try{await load();if(o.vehicle){const k=String(o.vehicle).toUpperCase().replace(/[^A-Z0-9]/g,'');pick(B.vehicles.find(v=>v.veh===k))}draw()}
    catch(e){el.querySelector('.ul-b').innerHTML='<div class="ul-c ul-e">'+esc(e.message)+'</div>'}
  }
  window.LWBUnload={open};
})();
