/* LUXURY WRIST BRAND ERP — Add return at the gate, all in one form (gate-return.js). Mohit, 29 Dec 2026:
 * "not from 4-5 places, everything from one place". A party gives back goods, sheets or pallets: one form, one press.
 *   LWBGateReturn.open({client, onDone})      Gate Home (tablet, Dashboard), Gate Pass, Returns.
 * Goods   -> lwb_gate_return_add (waits for Sales Head / salesman), photos lwb_gate_photo_add.
 * Pallets -> lwb_gate_pallet_in_add (waits for Sales Head / Admin); only today's gate holder, Admin, Sales Head.
 * Expiry date (1 Jan 2027): optional on each item, for Inventory > Party-wise returns.
 * Entry only: no stock and no party balance changes before it is verified. Photos: camera only (shot.js).
 */
(function(){
  'use strict';
  const WHY=[['dmg','Damage'],['leak','Leakage / Breakage'],['gas','Gasless'],['exp','Expiry'],['good','Good stock']],KEYS=['good','dmg','gas','leak','exp'];
  const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const num=v=>Number(v||0),ps=(p,s)=>[num(p)||!num(s)?num(p)+' pallets':'',num(s)?num(s)+' sheets':''].filter(Boolean).join(' · ');
  const CSS=`.gr{width:min(620px,100vw);max-width:100vw;height:100dvh;max-height:100dvh;margin:0 0 0 auto;padding:0;border:0;background:#f3f5f8;color:#102947;font:15px/1.4 var(--erp-font,"Segoe UI",Roboto,Arial,sans-serif)}.gr::backdrop{background:rgba(16,41,71,.45)}.gr[open]{display:flex;flex-direction:column}.gr *{box-sizing:border-box}
.gr-h{display:flex;align-items:center;gap:10px;padding:10px 12px;background:#102947;color:#fff;border-bottom:3px solid #ff6a13}.gr-h div{flex:1;min-width:0}.gr-h h2{margin:0;font-size:17px;font-weight:800;color:#fff!important}.gr-h small{color:#c9d5e3;font-size:12.5px}.gr-h button{min-width:44px;min-height:40px;border:1px solid #5b7391;border-radius:9px;background:none;color:#fff;font-size:17px;cursor:pointer}
.gr-b{flex:1;overflow:auto;padding:10px 12px 16px}.gr-c{background:#fff;border:1px solid #dbe2ea;border-radius:11px;padding:10px 12px;margin-bottom:8px}.gr-t{font-size:15.5px;font-weight:800;margin:0 0 8px}.gr-t small{font-weight:600;color:#54677e;font-size:12.5px;margin-left:6px}
.gr-g{display:grid;grid-template-columns:1fr 1fr;gap:10px}.gr-g .w{grid-column:1/-1}.gr label{display:grid;gap:4px;min-width:0;font-size:12.5px;font-weight:700;color:#3b4c61}
.gr input,.gr select{font:inherit;font-size:16px;font-weight:700;color:#102947;height:46px;padding:0 10px;border:1.5px solid #c6d0db;border-radius:9px;width:100%;min-width:0;background:#fff}.gr input::placeholder{font-weight:500;color:#7a8a9c}.gr .q{text-align:center;font-size:19px;border-color:#ff6a13}.gr .up{text-transform:uppercase}
.gr-r{display:grid;grid-template-columns:minmax(0,1fr) 128px 72px 72px 34px;gap:6px;align-items:center;margin-bottom:8px}.gr-r .q{padding:0 4px}.gr-r button{height:46px;border:0;background:none;color:#8a96a3;font-size:17px;cursor:pointer}
.gr-r{padding-bottom:8px;border-bottom:1px solid #eef0f2}.gr-r .on{grid-column:1/-1;display:grid;grid-template-columns:minmax(0,1fr) 180px;align-items:center}
.gr button.n{min-height:46px;border-radius:10px;border:1.5px solid #c6d0db;background:#fff;color:#102947;font:inherit;font-weight:800;padding:0 14px;cursor:pointer}.gr button.o{background:#ff6a13;border-color:#ff6a13}.gr button:disabled{opacity:.5;cursor:wait}
.gr-p{display:flex;align-items:center;gap:10px;margin-top:10px;padding-top:10px;border-top:1px solid #eef0f2}.gr-p b{flex:1;min-width:0;font-size:14px}.gr-p b small{display:block;font-weight:600;color:#54677e;font-size:12.5px}
.gr-bal{color:#8a3500;background:#fff5ee;border-radius:8px;padding:7px 10px;font-size:13.5px;font-weight:700}.gr-warn{color:#9e1528;background:#fde2e0;border-radius:8px;padding:8px 10px;font-size:13.5px;font-weight:700}.gr-warn a{color:#102947}
.gr-m{color:#54677e;font-size:12.5px;margin:0 2px 8px}.gr-e{color:#b3261e;font-weight:700;font-size:14px;padding:8px 12px 0;background:#fff}.gr-e:empty{display:none}
.gr-f{padding:10px 12px calc(10px + env(safe-area-inset-bottom));background:#fff;border-top:1px solid #dbe2ea;display:flex;gap:8px}.gr-f button{flex:1;min-height:54px!important;font-size:17px!important}
.gr-l{display:flex;gap:8px}.gr-l a{flex:1;display:flex;align-items:center;justify-content:center;text-align:center;min-height:46px;padding:4px 8px;border:1.5px solid #c6d0db;border-radius:10px;background:#fff;color:#102947!important;font-weight:700;font-size:14px;text-decoration:none!important}
.gr-ok{text-align:center;padding:34px 16px}.gr-ok i{display:block;font-style:normal;font-size:46px;color:#13824a;line-height:1.1}.gr-ok b{display:block;font-size:21px;margin:8px 0}
@media(max-width:560px){.gr-r{grid-template-columns:minmax(0,1fr) 78px 78px 30px}.gr-r .sk{grid-column:1/-1}}`;
  const js=(src,ok)=>ok()?Promise.resolve():new Promise((y,n)=>{const s=document.createElement('script');s.src=src;s.onload=y;s.onerror=()=>n(Error('Could not load. Check the internet and try again.'));document.head.append(s)});
  let C,O,P,S,F,el,busy=false,ask=0,down=false,late=false;
  // Never redraw while a finger is down: the button under it would be gone and the tap lost.
  const redraw=()=>{if(down||busy)late=true;else{grabSafe();draw()}};
  const row=why=>({sku:'',why:why||'',cs:'',pc:'',on:''});
  const fresh=()=>({party:'',ref:'',note:'',veh:'',order:'',link:[],rows:[row()],p:'',s:'',gph:[],pph:[],sent:null,pal:false,done:''});
  const bal=()=>((P&&P.parties)||[]).find(x=>String(x.party).trim().toUpperCase()===F.party.trim().toUpperCase());
  const entry=()=>F.link.find(x=>x.entry);
  const bad=()=>F.rows.some(r=>r.sku.trim()&&r.why&&r.why!=='good'),pals=()=>num(F.p)+num(F.s)>0;
  const cam=(k,t,s)=>'<div class="gr-p"><b>'+t+'\u00a0*<small>'+s+'</small></b><button type="button" class="n" data-g="'+k+'">📷 Take photo</button></div>'+LWBShot.strip(F[k],k);

  function body(){
    if(F.done)return '<div class="gr-ok"><i>✓</i><b>Sent for verify</b><div>'+F.done+'</div></div>';
    const b=bal(),e=entry();
    return '<div class="gr-c"><div class="gr-g"><label class="w">Party *<input data-f="party" list="grParties" autocomplete="off" placeholder="Type the party name" value="'+esc(F.party)+'"></label>'+
        (e?'<div class="w gr-warn">'+esc(e.driver||'The driver')+' has already entered the goods return of this party ('+esc(e.entry)+'). <a href="driver-returns.html?verify=1">Count that one</a>; here only sheets / pallets.</div>':
        F.link.length?'<label class="w">Goods came with<select data-f="order"><option value="">The party\'s own vehicle</option>'+F.link.map(x=>'<option value="'+esc(x.order_id)+'"'+(x.order_id===F.order?' selected':'')+'>'+esc([x.driver||'Driver',x.vehicle_no,x.order_no].filter(Boolean).join(' · '))+'</option>').join('')+'</select></label>':'')+
        '<label>Vehicle no.<input class="up" data-f="veh" maxlength="14" autocomplete="off" placeholder="GJ05AB1234" value="'+esc(F.veh)+'"></label><label>Old bill / PO no.<input data-f="ref" maxlength="60" autocomplete="off" placeholder="optional" value="'+esc(F.ref)+'"></label></div></div>'+
      (e?'':'<div class="gr-c"><div class="gr-t">📦 Goods <small>leave empty if none</small></div>'+F.rows.map((r,i)=>'<div class="gr-r"><input class="sk" data-r="'+i+'" data-k="sku" list="grSkus" autocomplete="off" placeholder="Type the item" aria-label="Item" value="'+esc(r.sku)+'"><select data-r="'+i+'" data-k="why" aria-label="Reason"><option value="">Reason</option>'+WHY.map(w=>'<option value="'+w[0]+'"'+(w[0]===r.why?' selected':'')+'>'+w[1]+'</option>').join('')+'</select>'+
          '<input class="q" data-r="'+i+'" data-k="cs" inputmode="numeric" maxlength="4" placeholder="CS" aria-label="Cases" value="'+esc(r.cs)+'"><input class="q" data-r="'+i+'" data-k="pc" inputmode="numeric" maxlength="4" placeholder="PCS" aria-label="Loose pcs" value="'+esc(r.pc)+'"><button type="button" data-x="'+i+'" aria-label="Remove item">✕</button><label class="on">Expiry date on the pack<input type="date" data-r="'+i+'" data-k="on" min="2020-01-01" max="2040-12-31" value="'+esc(r.on)+'"></label></div>').join('')+
        '<button type="button" class="n" data-g="more">+ Add item</button>'+(bad()?cam('gph','Photo of the damaged goods','Taken here with the camera'):'')+'</div>')+
      (P.can_add?'<div class="gr-c"><div class="gr-t">▦ Sheets and pallets <small>leave empty if none</small></div>'+(b&&(num(b.p)||num(b.s))?'<div class="gr-bal" style="margin-bottom:8px">With the party now: '+esc(ps(b.p,b.s))+'</div>':'')+
        '<div class="gr-g"><label>Pallets back<input class="q" data-f="p" inputmode="numeric" maxlength="3" placeholder="0" value="'+esc(F.p)+'"></label><label>Sheets back<input class="q" data-f="s" inputmode="numeric" maxlength="4" placeholder="0" value="'+esc(F.s)+'"></label></div>'+(pals()?cam('pph','Photo of the sheets / pallets','Taken here with the camera'):'')+'</div>':'')+
      '<div class="gr-c"><label>Note<input data-f="note" maxlength="300" placeholder="optional" value="'+esc(F.note)+'"></label></div>'+
      '<div class="gr-m">This is only the entry. Stock and the party\'s sheets / pallets change after Sales verifies it.</div>'+
      '<div class="gr-c"><div class="gr-t">🚚 Our delivery vehicle came back?</div><div class="gr-l"><a href="gate-pass.html?tab=ret">Count returned goods</a><a href="gate-pass.html?tab=pal&sub=count">Count pallets</a></div></div>';
  }
  function draw(){
    late=false;const msg=(el.querySelector('.gr-e')||{}).textContent||'',b=el.querySelector('.gr-b'),top=b?b.scrollTop:0,a=document.activeElement,k=a&&el.contains(a)&&a.dataset&&(a.dataset.f?'[data-f="'+a.dataset.f+'"]':a.dataset.k?'[data-r="'+a.dataset.r+'"][data-k="'+a.dataset.k+'"]':'');
    el.innerHTML='<div class="gr-h"><div><h2>Add return</h2><small>Goods, sheets and pallets in one entry</small></div><button type="button" data-g="x" aria-label="Close">✕</button></div><div class="gr-b">'+(P?body():'<div class="gr-c gr-m">Loading…</div>')+'</div><div class="gr-e" role="alert"></div>'+
      (P?'<div class="gr-f">'+(F.done?'<button type="button" class="n" data-g="again">+ Another return</button><button type="button" class="n o" data-g="x">Close</button>':'<button type="button" class="n o" data-g="send">Send for verify</button>')+'</div>':'')+
      '<datalist id="grParties">'+((P&&P.names)||[]).map(n=>'<option value="'+esc(n)+'">').join('')+'</datalist><datalist id="grSkus">'+(S?[...S.values()].map(n=>'<option value="'+esc(n)+'">').join(''):'')+'</datalist>';
    el.querySelector('.gr-b').scrollTop=F.done?0:top;if(k){const f=el.querySelector(k);if(f){f.focus();if(f.setSelectionRange&&f.type!=='date')f.setSelectionRange(f.value.length,f.value.length)}}
    if(!F.done)er(msg);
  }
  const grab=()=>{el.querySelectorAll('[data-f]').forEach(i=>{F[i.dataset.f]=i.value});el.querySelectorAll('[data-k]').forEach(i=>{F.rows[i.dataset.r][i.dataset.k]=i.value})};
  const er=t=>{const e=el.querySelector('.gr-e');if(e)e.textContent=t||''};
  async function shoot(k){const l=await LWBShot.open({title:k==='gph'?'Photo of the damaged goods':'Photo of the sheets / pallets',max:6-F[k].length});for(const b of l)F[k].push({blob:b,url:URL.createObjectURL(b)});draw();return F[k].length>0}
  // Goods that came with a driver who delivered to this party today: his PO is linked.
  async function came(){
    const p=F.party.trim(),n=++ask;F.link=[];F.order='';if(p.length>=3){const r=await C.rpc('lwb_gate_return_driver',{p_party:p});if(n!==ask||F.party.trim()!==p)return;F.link=r.error?[]:r.data||[];if(F.link.length&&!entry())F.order=F.link[0].order_id}
    if(n===ask)redraw()
  }
  const grabSafe=()=>{const o=F.order;grab();F.order=o};
  function lines(){
    const by=new Map(),w=/^\d*$/;
    for(const r of entry()?[]:F.rows){const n=r.sku.trim();if(!n){if(r.cs||r.pc)throw Error('Choose the item.');continue}
      const u=n.toUpperCase();if(!S.has(u))throw Error(n+' is not in the item list. Pick it from the list.');if(!r.why)throw Error('Choose the reason of '+n+'.');
      if(!w.test(r.cs.trim())||!w.test(r.pc.trim())||!(num(r.cs)+num(r.pc)))throw Error('Enter the quantity of '+n+' in whole numbers.');
      const o=by.get(u)||{sku_name:S.get(u)};if(!by.has(u)){for(const k of KEYS)o[k+'_cs']=o[k+'_pcs']=0;by.set(u,o)}o[r.why+'_cs']+=num(r.cs);o[r.why+'_pcs']+=num(r.pc);if(r.on)(o.dates=o.dates||[]).push({k:r.why,cs:num(r.cs),pcs:num(r.pc),on:r.on})}
    return [...by.values()];
  }
  async function send(b){
    grab();er('');const party=F.party.trim();if(!party)throw Error('Choose the party.');
    if(P.names&&!P.names.some(n=>n.toUpperCase()===party.toUpperCase()))throw Error('Pick the party from the list.');
    const L=lines(),w=/^\d*$/;if(!w.test(F.p.trim())||!w.test(F.s.trim()))throw Error('Pallets and sheets must be whole numbers.');
    if(!L.length&&!pals())throw Error('Enter the goods, sheets or pallets that came back.');
    // No photo yet: the camera opens by itself.
    if(L.length&&bad()&&!F.gph.length&&!await shoot('gph'))throw Error('Take a photo of the damaged goods.');
    if(pals()&&!F.pph.length&&!await shoot('pph'))throw Error('Take a photo of the sheets / pallets.');
    b=el.querySelector('[data-g=send]');b.disabled=true;b.textContent='Sending…';
    const say=[];
    if(L.length){
      const p={order_id:F.order||null,party,bill_ref:F.ref.trim()||null,note:F.note.trim()||null,lines:L},key=JSON.stringify(p);
      // Sent already, but a photo or the pallets failed: the same return goes on, no second one.
      if(!F.sent||F.sent.key!==key){const r=await C.rpc('lwb_gate_return_add',{p:{id:F.sent?F.sent.id:null,...p}});if(r.error)throw Error(r.error.message);F.sent={id:r.data.id,no:r.data.return_no,key}}
      const q=F.gph.filter(x=>!x.sent);for(const x of bad()?q:[]){await LWBShot.save(C,'GATE_RETURN',F.sent.id,[x.blob]);x.sent=true}
      say.push('Goods return <b style="display:inline;font-size:inherit">'+esc(F.sent.no)+'</b>: Sales Head or the party\'s salesman verifies.');
    }
    if(pals()){
      if(!F.pal){const {data:{session:s}}=await C.auth.getSession();if(!s)throw Error('Login again and retry.');
        for(const x of F.pph)if(!x.path){const path=s.user.id+'/'+Date.now()+'-'+Math.random().toString(36).slice(2,7)+'.jpg',u=await C.storage.from('lwb-gate-pallet-photos').upload(path,x.blob,{contentType:'image/jpeg'});if(u.error)throw Error('A photo did not go: '+u.error.message);x.path=path}
        const r=await C.rpc('lwb_gate_pallet_in_add',{p:{party,vehicle:F.veh,pallets:F.p.trim(),sheets:F.s.trim(),photos:F.pph.map(x=>x.path),note:F.note.trim()}});if(r.error)throw Error(r.error.message);F.pal=true}
      say.push(esc(ps(F.p,F.s))+': Sales Head verifies.');
    }
    F.gph.concat(F.pph).forEach(x=>URL.revokeObjectURL(x.url));F={...fresh(),done:'<p>'+esc(party.toUpperCase())+'</p>'+say.map(x=>'<p>'+x+'</p>').join('')};
  }
  async function act(b){
    const a=b.dataset.g;if(a==='x')return el.close();if(busy)return;busy=true;
    try{
      if(b.dataset.x){grab();F.rows.splice(b.dataset.x,1);if(!F.rows.length)F.rows.push(row());draw()}
      else if(b.dataset.gph||b.dataset.pph){grab();const k=b.dataset.gph?'gph':'pph';F[k].splice(b.dataset[k],1);draw()}
      else if(a==='more'){grab();F.rows.push(row(F.rows[F.rows.length-1].why));draw();const l=el.querySelectorAll('.sk');l[l.length-1].focus()}
      else if(a==='gph'||a==='pph'){grab();if(F[a].length<6)await shoot(a)}
      else if(a==='again'){F=fresh();er('');draw();el.querySelector('[data-f=party]').focus()}
      else if(a==='send'){try{await send(b);draw()}catch(e){draw();throw e}}
    }catch(e){er(e.message||String(e))}finally{busy=false;if(late&&el.open)redraw()}
  }
  async function open(o){
    C=o.client;O=o;P=null;F=fresh();busy=down=late=false;
    if(!document.getElementById('grCss')){const s=document.createElement('style');s.id='grCss';s.textContent=CSS;document.head.append(s)}
    if(!el||!el.isConnected){el=document.createElement('dialog');el.className='gr';document.body.append(el);
      el.addEventListener('input',()=>er(''));
      el.addEventListener('click',e=>{const b=e.target.closest('[data-g],[data-x],[data-gph],[data-pph]');if(b)act(b)});
      el.addEventListener('change',e=>{const f=e.target.dataset.f,k=e.target.dataset.k;if(f==='party'){grab();came()}else if(f==='p'||f==='s'||k==='why'||k==='sku'){grab();setTimeout(redraw,0)}}); // after the focus moved (Next key)
      el.addEventListener('pointerdown',()=>{down=true});for(const n of ['pointerup','pointercancel'])el.addEventListener(n,()=>setTimeout(()=>{down=false;if(late)redraw()},0));
      el.addEventListener('close',()=>{if(O.onDone)O.onDone()})}
    draw();if(!el.open)el.showModal();
    try{
      const [,g,s]=await Promise.all([js('shot.js?v=20261229x',()=>!!window.LWBShot),C.rpc('lwb_gate_pallet_board',{p_days:1}),C.from('sku_master').select('sku_name').eq('is_active',true).order('sku_name')]);
      if(g.error)throw Error(g.error.message);if(s.error)throw Error(s.error.message);
      S=new Map((s.data||[]).map(x=>[String(x.sku_name).trim().toUpperCase(),String(x.sku_name).trim()]));P=g.data||{};draw();el.querySelector('[data-f=party]').focus();
    }catch(e){el.querySelector('.gr-b').innerHTML='<div class="gr-c gr-warn">'+esc(e.message)+'</div>'}
  }
  window.LWBGateReturn={open};
})();
