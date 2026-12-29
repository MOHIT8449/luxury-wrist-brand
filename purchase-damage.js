/* LUXURY WRIST BRAND ERP — Godown damage report for purchase vehicles (purchase-damage.js, 6 Nov 2026).
 *
 * Needs lwb_purchase_damage_report_setup.sql. Loaded by the bell (erp-operations-notifications.js)
 * and by the Purchase List.
 *
 *   LWBPurchaseDamage.mark({client, id, kind:'IN'|'OUT', vehicle, onDone}) -> one tap: Vehicle In now / Vehicle empty (Out) now.
 *   LWBPurchaseDamage.form({client, id, role, mode, arrivedAt, onDone}) -> popup: Time In (Out = Vehicle empty button), All OK, or lines (SKU · type · cases · PCS) + photos + note.
 *                                                         Submit = lwb_purchase_damage_report (Admin + Sales Head get the report).
 *   LWBPurchaseDamage.view({client, id, role, onEdit})  -> read-only report: lines, photos, who / when, claim status.
 *   LWBPurchaseDamage.arrivals({client, rows, role, onDone}) -> "Purchase vehicle arrived" popup for unread
 *                                                         PURCHASE_ARRIVED bells (ref_id = purchase bill id).
 * Phone: one column, no left-right scroll; buttons in one row.
 * Damaged plates scanned at Start unloading (unload.js, lwb_unload_setup.sql, 29 Dec 2026) fill the lines by themselves.
 */
(function(){
  'use strict';
  // Damage, Leakage and Breakage are one type (DAMAGE); Gasless is separate (18 Nov 2026, lwb_purchase_gasless_setup.sql).
  // LEAKAGE is only shown for old reports that already have it.
  const ISSUES=[['DAMAGE','Damage / Leakage / Breakage'],['GASLESS','Gasless'],['SHORTAGE','Shortage']];
  const ISSUE_LABEL={DAMAGE:'Damage / Leakage / Breakage',LEAKAGE:'Leakage',GASLESS:'Gasless',SHORTAGE:'Shortage'};
  const issueTxt=k=>ISSUE_LABEL[k]||String(k||'');
  const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const num=v=>Number(v||0);
  const fmt=v=>num(v).toLocaleString('en-IN');
  const dmy=d=>d?String(d).slice(8,10)+'/'+String(d).slice(5,7)+'/'+String(d).slice(0,4):'—';
  const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
  const toast=(t,k)=>window.ERPShell&&ERPShell.toast?ERPShell.toast(t,k):alert(t);
  // Cases field = the unit the SKU is sold in: IC (Rajnigandha) or CS (Coca-Cola).
  const sh=u=>u==='BOX'?'IC':'CS';
  const qtyTxt=(c,p,u)=>[c?fmt(c)+' '+sh(u):'',p?fmt(p)+' pcs':''].filter(Boolean).join(' + ')||'0';
  const unitSum=l=>window.LWBBrand?LWBBrand.packSum(l):fmt(l.reduce((a,x)=>a+x.pcs/x.per,0))+' CS';
  const pick=(o,keys)=>{for(const k of keys)if(o&&o[k]!=null&&o[k]!=='')return o[k];return null};
  // Vehicle Time In / Out: "HH:MM" in IST <-> ISO time. Out earlier than In = next day.
  const hhmm=v=>v?new Date(v).toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false}):'';
  const isoOf=(day,t)=>t?new Date(day+'T'+t+':00+05:30').toISOString():null;
  const durTxt=(a,b)=>{if(!a||!b)return '';const m=Math.round((new Date(b)-new Date(a))/6e4);if(m<0)return '';return (m>=60?Math.floor(m/60)+'h ':'')+(m%60)+'m'};
  const timeTxt=b=>b.time_in?'In '+hhmm(b.time_in)+(b.time_out?' · Out '+hhmm(b.time_out)+' ('+durTxt(b.time_in,b.time_out)+')':' · Out —'):'';
  const vehOf=b=>String(b.vehicle_no||'').toUpperCase().replace(/[^A-Z0-9]/g,'')||'No vehicle no.';

  function css(){
    if(document.getElementById('lwb-pd-css'))return;
    const s=document.createElement('style');s.id='lwb-pd-css';
    s.textContent=`
.pd-back{position:fixed;inset:0;z-index:4700;background:rgba(16,41,71,.5);display:grid;place-items:center;padding:10px}
.pd-pop{width:min(640px,100%);max-height:94vh;overflow-y:auto;overflow-x:hidden;background:#fff;border-radius:12px;box-shadow:0 24px 60px rgba(16,41,71,.3);padding:14px;font:14px/1.4 var(--erp-font,"Segoe UI",Roboto,Arial,sans-serif);color:#1b2f4b;box-sizing:border-box}
.pd-pop *{box-sizing:border-box}
.pd-h{display:flex;gap:8px;align-items:flex-start;margin-bottom:8px}
.pd-h .ic{flex:0 0 36px;height:36px;border-radius:50%;display:grid;place-items:center;background:#fff2dc;font-size:18px}
.pd-h h3{margin:0;font-size:16.5px;line-height:1.25;overflow-wrap:anywhere}
.pd-h small{display:block;color:#6b7785;font-size:12.5px;margin-top:2px;overflow-wrap:anywhere}
.pd-h .x{margin-left:auto;flex:none;border:0;background:none;font-size:20px;line-height:1;padding:2px 4px;cursor:pointer;color:#6b7785}
.pd-skus{margin:0 0 8px;padding:6px 8px;background:#f6f7f9;border-radius:8px;font-size:12.5px;color:#4b5763}
.pd-skus b{color:#1b2f4b;font-weight:600}
.pd-pick{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px}
.pd-pick button{height:40px;border-radius:8px;border:1.5px solid #cfd6de;background:#fff;font:inherit;font-weight:700;font-size:14px;cursor:pointer;color:#1b2f4b;padding:0 6px}
.pd-pick button.on.ok{background:#e4f6e9;border-color:#13824a;color:#0d6b36}
.pd-pick button.on.bad{background:#fdecef;border-color:#c8102e;color:#9e1528}
.pd-time{display:flex;gap:6px;align-items:flex-end;margin-bottom:8px;flex-wrap:wrap}
.pd-time label{display:flex;flex-direction:column;font-size:12.5px;font-weight:700;color:#4b5763;gap:3px;flex:1 1 90px;min-width:0}
.pd-time .pd-opt{font-weight:500;color:#8a949e}
.pd-time input{height:36px;border:1.5px solid #e3e7ec;border-radius:6px;padding:0 6px;font:inherit;font-size:14px;min-width:0;width:100%}
.pd-time button{height:36px;border:1px solid #cfd6de;border-radius:6px;background:#fff;font:inherit;font-size:13px;font-weight:600;cursor:pointer;padding:0 8px;flex:none}
.pd-time label:first-child{flex:1 1 130px}.pd-out{flex:2 1 180px;align-self:center;font-size:12.5px;color:#6b7785}.pd-out b{color:#0d6b36}
.pd-un{margin:0 0 8px;padding:7px 10px;border-radius:8px;background:#fff2dc;color:#6b4100;font-size:13px}
.pd-lab{font-size:12.5px;font-weight:700;color:#4b5763;margin:8px 0 4px}
.pd-line{display:grid;grid-template-columns:minmax(0,1fr) 160px 54px 54px 112px 32px;gap:5px;align-items:center;margin-bottom:5px}
.pd-line select,.pd-line input,.pd-note{height:36px;border:1.5px solid #e3e7ec;border-radius:6px;padding:0 6px;font:inherit;font-size:14px;background:#fff;min-width:0;width:100%}
.pd-line input{text-align:right}.pd-line input.bt{text-align:left;text-transform:uppercase}
.pd-line .rm{height:36px;border:1px solid #e3e7ec;border-radius:6px;background:#fff;cursor:pointer;color:#9e1528;font-size:14px;padding:0}
.pd-hd{display:grid;grid-template-columns:minmax(0,1fr) 160px 54px 54px 112px 32px;gap:5px;font-size:11.5px;font-weight:700;color:#6b7785;text-transform:uppercase;letter-spacing:.2px}
.pd-hd span:nth-child(3),.pd-hd span:nth-child(4){text-align:right}
.pd-add{height:32px;border:1px dashed #9aa6b2;border-radius:6px;background:#fbfcfd;font:inherit;font-size:13px;font-weight:600;cursor:pointer;padding:0 10px;color:#1b2f4b}
.pd-err{color:#b42318;font-size:12.5px;margin-top:4px}
.pd-foot{display:flex;gap:6px;margin-top:10px;position:sticky;bottom:-14px;background:#fff;padding:8px 0 2px}
.pd-foot button{flex:1;height:40px;border-radius:8px;border:1px solid #cfd6de;background:#fff;font:inherit;font-weight:700;font-size:14px;cursor:pointer;color:#1b2f4b;white-space:nowrap;padding:0 8px;min-width:0}
.pd-foot button.go{background:var(--erp-red,#1a4170);border-color:var(--erp-red,#1a4170);color:#fff}
.pd-foot button.ok{background:#13824a;border-color:#13824a;color:#fff}
.pd-foot button:disabled{opacity:.5;cursor:wait}
.pd-pop .ed-wrap{grid-template-columns:1fr}
.pd-card{border:1px solid #e3e7ec;border-left:4px solid #e3a008;border-radius:8px;padding:8px 10px;margin-bottom:8px}
.pd-card b{font-size:14.5px}.pd-card small{display:block;color:#6b7785;font-size:12.5px;overflow-wrap:anywhere}
.pd-card .row{display:flex;gap:6px;margin-top:6px}
.pd-card .row button{flex:1;height:36px;border-radius:7px;border:1px solid #cfd6de;background:#fff;font:inherit;font-weight:700;font-size:13.5px;cursor:pointer;white-space:nowrap;padding:0 6px;min-width:0}
.pd-card .row button.bad{background:#fdecef;border-color:#e9a5b0;color:#9e1528}.pd-card .row button.ok{background:#e4f6e9;border-color:#9fd3b4;color:#0d6b36}
.pd-t{width:100%;border-collapse:collapse;font-size:13.5px;margin:4px 0 8px;table-layout:fixed}
.pd-t th,.pd-t td{border-bottom:1px solid #e3e7ec;padding:5px 6px;text-align:left;overflow-wrap:anywhere}
.pd-t th{font-size:11.5px;color:#6b7785;text-transform:uppercase;background:#f6f7f9}
.pd-t .n{text-align:right;width:96px}.pd-t .ty{width:150px}
.pd-chip{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:700}
.pd-chip.ok{background:#e4f6e9;color:#0d6b36}.pd-chip.bad{background:#fdecef;color:#9e1528}.pd-chip.warn{background:#fff2dc;color:#8a5300}
.pd-meta{font-size:12.5px;color:#4b5763;margin:2px 0 8px}
@media(max-width:560px){
  .pd-back{padding:0;place-items:end stretch}
  .pd-pop{width:100%;max-height:96vh;border-radius:12px 12px 0 0;padding:12px}
  .pd-line,.pd-hd{grid-template-columns:minmax(0,1fr) 50px 44px 100px 30px}
  .pd-line input{padding:0 4px}.pd-line input[type=number]{-moz-appearance:textfield;appearance:textfield}.pd-line input::-webkit-inner-spin-button{display:none}
  .pd-line select.sku{grid-column:1/-1}
  .pd-hd span:first-child{display:none}
  .pd-hd span:nth-child(2){grid-column:1}
  .pd-line{padding-bottom:6px;border-bottom:1px solid #eef0f3;margin-bottom:6px}
  .pd-t .n{width:82px}.pd-t .ty{width:104px}
}`;
    document.head.append(s);
  }
  async function needDocs(){
    if(window.ERPDocs)return true;
    try{await new Promise((ok,bad)=>{const s=document.createElement('script');s.src='erp-docs.js';s.onload=ok;s.onerror=bad;document.head.append(s)});return !!window.ERPDocs}catch(e){return false}
  }
  function shell(html){
    css();
    const back=document.createElement('div');back.className='pd-back';
    back.innerHTML='<div class="pd-pop" role="dialog" aria-modal="true">'+html+'</div>';
    document.body.append(back);
    return back;
  }
  // Bill + lines + SKU names + check, in one go.
  async function loadBill(client,id){
    const [g,it,ck]=await Promise.all([
      client.from('lwb_goods_inward').select('*').eq('id',id).maybeSingle(),
      client.from('lwb_goods_inward_items').select('*').eq('inward_id',id),
      client.from('lwb_purchase_checks').select('*,lwb_purchase_check_items(*)').eq('inward_id',id).maybeSingle()]);
    if(g.error)throw g.error;if(!g.data)throw Error('Purchase bill not found');
    const lines=it.data||[],skuIds=[...new Set(lines.map(l=>l.sku_id).filter(Boolean))];
    let sk=new Map();
    let cos=[];
    if(window.LWBBrand)try{const r=await LWBBrand.load(client);cos=r.all||r.companies||[]}catch(e){}
    if(skuIds.length){let s=await client.from('sku_master').select('id,sku_name,pcs_per_case,company_id,pack_unit').in('id',skuIds);
      if(s.error)s=await client.from('sku_master').select('id,sku_name,pcs_per_case').in('id',skuIds);sk=new Map((s.data||[]).map(x=>[String(x.id),x]))}
    const skus=lines.map(l=>{const s=sk.get(String(l.sku_id))||{};const pack=Math.max(1,num(s.pcs_per_case||pick(l,['pcs_per_case']))||1);
      const cs=num(pick(l,['cases','quantity_cases'])),pc=num(pick(l,['pcs','loose_pcs']));
      const unit=window.LWBBrand?LWBBrand.unitOf(s,cos):'CASE';
      return {id:l.sku_id?String(l.sku_id):'',name:pick(l,['sku_name'])||s.sku_name||'SKU',pack,unit,cs,pc,billed:num(pick(l,['quantity_pcs','total_pcs']))||cs*pack+pc}});
    return {bill:g.data,skus,check:ck.error?null:ck.data};
  }
  const billCases=d=>unitSum(d.skus.map(s=>({pcs:s.cs,per:1,unit:s.unit})));
  const unitOfSku=(d,id)=>(d.skus.find(x=>x.id===String(id||''))||{}).unit||'CASE';
  const subOf=d=>[d.bill.supplier_name,'Inv '+d.bill.invoice_no,'Recd '+dmy(d.bill.received_date),billCases(d)].filter(Boolean).join(' · ');

  /* ---------------- report form ---------------- */
  async function form(o){
    const client=o.client;let d;
    try{d=await loadBill(client,o.id)}catch(e){toast('Could not open the bill: '+(e.message||e),'error');return}
    const ck=d.check;
    let un=null;try{const r=await client.rpc('lwb_unload_for_bill',{p_inward:o.id});if(!r.error)un=r.data||null}catch(e){}
    if(ck&&o.role==='warehouse'&&!['NONE','PENDING'].includes(ck.claim_status)){toast('The claim is already with the company. Ask Admin / Sales Head to change it.','error');return view(o)}
    let mode=o.mode||(ck?(ck.has_damage?'dmg':'ok'):'');
    let lines=(ck&&ck.lwb_purchase_check_items||[]).map(i=>({sku:String(i.sku_id||''),name:i.sku_name,issue:i.issue,cs:i.cases||'',pc:i.pcs||'',bt:i.batch_no||''}));
    // Damaged plates of this vehicle that are in no vehicle check yet.
    const pl=un&&un.plates||[],oth=un&&un.other||[];
    for(const p of pl)lines.push({sku:String(p.sku),name:p.name,issue:p.issue,cs:p.cs||'',pc:p.pc||'',bt:p.batch||'',pid:p.id,ns:p.nosticker});
    if(pl.length)mode='dmg';else if(!mode&&un&&un.damage===false)mode='ok';
    const first=()=>({sku:d.skus.length===1?d.skus[0].id:'',issue:'DAMAGE',cs:'',pc:'',bt:''});
    const back=shell('<div class="pd-h"><span class="ic">🚛</span><div><h3>'+esc(vehOf(d.bill))+' · Vehicle check</h3><small>'+esc(subOf(d))+'</small></div><button type="button" class="x" data-a="close" aria-label="Close">✕</button></div>'+
      '<div class="pd-skus">'+d.skus.map(s=>'<b>'+esc(s.name)+'</b> '+qtyTxt(s.cs,s.pc,s.unit)).join(' · ')+'</div>'+
      (pl.length||oth.length?'<div class="pd-un">'+(pl.length?'<b>'+pl.length+' damaged plate'+(pl.length>1?'s':'')+'</b> from unloading filled in below. Check and submit.':'')+(oth.length?(pl.length?'<br>':'')+'⚠ Not in this bill: '+esc(oth.map(x=>x.name+' '+qtyTxt(x.cs,x.pc)).join(', '))+'. Enter it in the bill that has this item.':'')+'</div>':'')+
      '<div class="pd-pick"><button type="button" class="ok" data-m="ok">✓ All OK</button><button type="button" class="bad" data-m="dmg">⚠ Damage / Gasless</button></div>'+
      // 9 Dec 2026 (Mohit): In and Out are not typed together. Time In here (or "Vehicle In" on the task);
      // Time Out is saved by "🏁 Vehicle empty" when unloading is over.
      '<div class="pd-time"><label><span>Time In <small class="pd-opt">(optional)</small></span><input type="time" class="tin"></label><button type="button" data-now="tin">Now</button><span class="pd-out"></span></div>'+
      '<div class="pd-dmg" hidden><div class="pd-hd"><span>SKU</span><span>Type</span><span>IC / CS</span><span>PCS</span><span>Batch no.</span><span></span></div><div class="pd-lines"></div><button type="button" class="pd-add" data-a="add">+ Add line</button> <button type="button" class="pd-add" data-a="scan">Scan sticker</button><div class="pd-err" hidden></div></div>'+
      // Only the damaged goods, taken here with the camera; no vehicle photo (Mohit, 29 Dec 2026).
      '<div class="pd-shot" hidden><div class="pd-lab">Photo of the damaged goods</div><div class="pd-photos"></div></div>'+
      '<div class="pd-lab">Note</div><input class="pd-note" maxlength="300" placeholder="e.g. 2 cases wet near the door">'+
      '<div class="pd-foot"><button type="button" class="go" data-a="save" disabled>Submit</button><button type="button" data-a="close">Later</button></div>');
    const $=s=>back.querySelector(s);
    $('.pd-note').value=ck&&ck.note||'';
    const day=ck&&ck.verified_on||today();
    $('.tin').value=hhmm(d.bill.time_in||o.arrivedAt||un&&(un.gate_at||un.at)||'');
    const out0=d.bill.time_out||un&&un.end||null;
    $('.pd-out').innerHTML=out0?'<b>Out '+hhmm(out0)+'</b>'+(d.bill.time_in?' · ⏱ '+durTxt(d.bill.time_in,out0):''):'Out: press <b>🏁 Vehicle empty</b> when unloading is over';
    const times=()=>{const a=isoOf(day,$('.tin').value);return [a,a&&out0&&out0>=a?out0:null]};
    const showDur=()=>{};
    let docs=null;
    let pics=[],up=false;const plPics=()=>pl.filter(p=>lines.some(l=>l.pid===p.id)).reduce((n,p)=>n+p.photos.length,0);
    const getPics=async()=>(await LWBShot.list(client,'PURCHASE_BILL',[o.id])).get(String(o.id))||[];
    try{await new Promise((ok,bad)=>{if(window.LWBShot)return ok();const s=document.createElement('script');s.src='shot.js?v=20261229c';s.onload=ok;s.onerror=()=>bad(Error('camera'));document.head.append(s)});
      docs={busy:()=>up,has:()=>pics.length};pics=await getPics()}catch(e){docs=null}
    function drawPics(){
      const n=plPics();if(!docs){$('.pd-photos').textContent='Photos: not available on this page.';return}
      $('.pd-photos').innerHTML='<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button type="button" class="pd-add" data-a="shot"'+(up?' disabled':'')+'>'+(up?'Saving…':'📷 Take photo')+'</button>'+(n?'<span>✓ '+n+' photo'+(n>1?'s':'')+' from unloading</span>':'')+(o.role!=='warehouse'?'<button type="button" class="pd-add" style="margin-left:auto;font-weight:600" data-a="files">Saved files, video</button>':'')+'</div>'+LWBShot.strip(pics);
    }
    // Saved at once on this bill, as before.
    async function shoot(){const l=await LWBShot.open({title:'Photo of the damaged goods',max:Math.max(1,Math.min(6,10-pics.length))});if(!l.length)return;up=true;drawPics();
      try{await LWBShot.save(client,'PURCHASE_BILL',o.id,l)}finally{up=false;pics=await getPics();drawPics()}}
    const skuOpts=v=>'<option value="">Choose SKU</option>'+d.skus.map(s=>'<option value="'+esc(s.id)+'"'+(s.id===v?' selected':'')+'>'+esc(s.name)+' ('+qtyTxt(s.cs,s.pc,s.unit)+')</option>').join('');
    function readLines(){back.querySelectorAll('.pd-line').forEach((r,i)=>{const L=lines[i];if(!L)return;L.sku=r.querySelector('.sku').value;L.issue=r.querySelector('.ty').value;L.cs=r.querySelector('.cs').value;L.pc=r.querySelector('.pc').value;L.bt=r.querySelector('.bt').value})}
    function drawLines(){
      $('.pd-lines').innerHTML=lines.map((L,i)=>'<div class="pd-line"><select class="sku" aria-label="SKU">'+skuOpts(L.sku)+'</select><select class="ty" aria-label="Type">'+(L.issue==='LEAKAGE'?[...ISSUES,['LEAKAGE','Leakage']]:ISSUES).map(([k,l])=>'<option value="'+k+'"'+(k===L.issue?' selected':'')+'>'+l+'</option>').join('')+'</select>'+
        '<input class="cs" type="number" min="0" step="1" inputmode="numeric" placeholder="'+(L.sku?sh(unitOfSku(d,L.sku)):'IC / CS')+'" aria-label="IC / CS" value="'+esc(L.cs)+'"><input class="pc" type="number" min="0" step="1" inputmode="numeric" placeholder="PCS" aria-label="PCS" value="'+esc(L.pc)+'"><input class="bt" maxlength="30" placeholder="Batch" aria-label="Batch no. (for the claim mail)" title="Batch no. printed on the case: needed in the claim mail" value="'+esc(L.bt||'')+'">'+
        '<button type="button" class="rm" data-rm="'+i+'" aria-label="Remove line" title="Remove line">✕</button></div>').join('');
    }
    function draw(){
      back.querySelectorAll('.pd-pick button').forEach(b=>b.classList.toggle('on',b.dataset.m===mode));
      $('.pd-dmg').hidden=$('.pd-shot').hidden=mode!=='dmg';drawPics();
      if(mode==='dmg'&&!lines.length){lines.push(first())}
      if(mode==='dmg')drawLines();
      const s=$('[data-a="save"]');s.disabled=!mode;s.className=mode==='ok'?'ok':'go';
      s.textContent=mode==='ok'?'✓ Submit: All OK':mode==='dmg'?'Submit report':'Submit';
    }
    function collect(){
      readLines();const out=[],err=[];const per=new Map();
      for(const L of lines){
        const c=L.cs===''?0:Number(L.cs),p=L.pc===''?0:Number(L.pc);
        if(!L.sku&&c+p===0)continue;
        if(!L.sku){err.push('Choose the SKU on every line.');continue}
        if(![c,p].every(n=>Number.isInteger(n)&&n>=0)){err.push('Cases and PCS must be whole numbers.');continue}
        if(c+p===0){err.push('Enter cases or PCS on every line.');continue}
        const s=d.skus.find(x=>x.id===L.sku)||{name:L.name||'SKU',pack:1,billed:0};
        const bt=String(L.bt||'').trim().toUpperCase(),k=L.sku+'|'+L.issue+'|'+bt,old=out.find(x=>x.k===k);
        if(old){old.cases+=c;old.pcs+=p}else out.push({k,sku_id:L.sku,sku_name:s.name,pcs_per_case:s.pack,issue:L.issue,cases:c,pcs:p,batch_no:bt});
        per.set(L.sku,(per.get(L.sku)||0)+c*s.pack+p);
        if(s.billed&&per.get(L.sku)>s.billed)err.push(s.name+': more than the bill ('+qtyTxt(s.cs,s.pc,s.unit)+').');
      }
      if(!err.length&&!out.length)err.push('Add at least one line, or press All OK.');
      return {items:out.map(({k,...x})=>x),err:[...new Set(err)]};
    }
    let busy=false,noBatch='';
    const close=()=>{if(docs&&docs.busy()){toast('Photo upload in progress, please wait.','error');return}back.remove()};
    back.addEventListener('click',async e=>{
      if(e.target===back)return close();
      const b=e.target.closest('button');if(!b||!back.contains(b)||b.closest('.ed-root'))return;
      if(b.dataset.a==='shot'){try{await shoot()}catch(x){toast(x.message,'error')}return}
      if(b.dataset.a==='files'){if(await needDocs()){await ERPDocs.open({client,entity:'PURCHASE_BILL',id:o.id,slots:['DAMAGE'],title:'Damage photos and videos'});pics=await getPics();drawPics()}return}
      if(b.dataset.m){readLines();mode=b.dataset.m;return draw()}
      if(b.dataset.now){$('.'+b.dataset.now).value=hhmm(new Date());return showDur()}
      if(b.dataset.rm!=null){readLines();lines.splice(Number(b.dataset.rm),1);if(!lines.length)lines.push(first());return drawLines()}
      const a=b.dataset.a;
      if(a==='close')return close();
      if(a==='add'){readLines();lines.push({...first(),sku:''});drawLines();const l=back.querySelectorAll('.pd-line .sku');l[l.length-1].focus();return}
      if(a==='scan'){
        readLines();
        try{if(!window.LWBPlateScan)await new Promise((ok,bad)=>{const s=document.createElement('script');s.src='plate-scan.js?v=20261229v';s.onload=ok;s.onerror=()=>bad(Error('The sticker reader could not load. Check the internet.'));document.head.append(s)});
          const r=await LWBPlateScan.open();if(!r)return;
          const m=r.nosticker?null:LWBPlateScan.match(r,d.skus.map(s=>({id:s.id,n:s.name}))),k=lines.findIndex(l=>!l.cs&&!l.pc&&!l.bt),L={...first(),bt:r.batch||'',ns:!!r.nosticker};if(m)L.sku=m.id;
          if(k>=0)lines[k]=L;else lines.push(L);drawLines();const c=back.querySelectorAll('.pd-line .cs');c[k>=0?k:c.length-1].focus()}
        catch(x){toast(x.message||String(x),'error')}return}
      if(a==='save'&&!busy){
        let items=[];
        if(mode==='dmg'){const r=collect();const er=$('.pd-err');er.hidden=!r.err.length;er.textContent=r.err.join(' ');if(r.err.length)return;items=r.items;
          // The company claim is made batch-wise: asked once, then Submit again sends it without.
          const nb=[...new Set(lines.filter(l=>l.sku&&!String(l.bt||'').trim()&&!l.ns&&l.issue!=='SHORTAGE'&&(Number(l.cs)||Number(l.pc))&&unitOfSku(d,l.sku)!=='BOX').map(l=>(d.skus.find(s=>s.id===l.sku)||{}).name))].join(', ');
          if(nb&&nb!==noBatch){noBatch=nb;er.hidden=false;er.textContent='Batch no. is empty: '+nb+'. Scan the sticker or type it from the bottle. No batch? Press Submit again.';return}}
        if(docs&&docs.busy())return toast('Photo upload in progress, please wait.','error');
        const [tIn,tOut]=times();
        // Time In / Out optional (Mohit, 18 Nov 2026). Out alone is not saved without In.
        if(tIn&&out0&&out0<tIn){toast('Time In must be before Time Out '+hhmm(out0)+'.','error');$('.tin').focus();return}
        // Damaged goods without a photo: the camera opens by itself.
        if(mode==='dmg'&&docs&&!pics.length&&!plPics()&&items.some(x=>x.issue!=='SHORTAGE')){try{await shoot()}catch(x){return toast(x.message,'error')}}
        const pids=mode==='dmg'?lines.filter(l=>l.pid).map(l=>l.pid):[],photos=(docs?docs.has('DAMAGE'):0)+pl.filter(p=>pids.includes(p.id)).reduce((n,p)=>n+p.photos.length,0);
        const txt=mode==='ok'?(pl.length?'⚠ '+pl.length+' DAMAGED PLATE'+(pl.length>1?'S':'')+' WAS ADDED AT UNLOADING. All OK leaves it out.\n':'')+'All goods OK: no damage, gasless or shortage.':items.map(x=>x.sku_name+' · '+issueTxt(x.issue)+': '+qtyTxt(x.cases,x.pcs,unitOfSku(d,x.sku_id))+(x.batch_no?' · Batch '+x.batch_no:'')).join('\n')+'\nPhotos: '+photos;
        if(mode==='dmg'&&docs&&!photos&&items.some(x=>x.issue!=='SHORTAGE')&&!await confirm('NO PHOTO ADDED\n\nA photo helps the company accept the claim. Submit without a photo?'))return;
        if(!await confirm((mode==='ok'?'SUBMIT: ALL OK?':'SUBMIT DAMAGE REPORT?')+'\n\n'+vehOf(d.bill)+' · Inv '+d.bill.invoice_no+'\n'+txt+(tIn?'\nTime In '+hhmm(tIn)+(tOut?' · Out '+hhmm(tOut)+' ('+durTxt(tIn,tOut)+')':' · Out: when vehicle is empty'):'\nVehicle time not entered')+'\n\nAdmin and Sales Head will get this report.'))return;
        busy=true;b.disabled=true;
        const tm=tIn&&!(d.bill.time_in&&hhmm(d.bill.time_in)===$('.tin').value)?await client.rpc('lwb_purchase_vehicle_time',{p_inward:o.id,p_in:tIn,p_out:tOut}):{};
        if(tm.error){busy=false;b.disabled=false;return toast('Vehicle time not saved: '+tm.error.message,'error')}
        // Plates first: their photos then belong to this bill when the report is sent.
        if(pids.length){const w=await client.rpc('lwb_unload_use',{p_inward:o.id,p_ids:pids,p_undo:false});if(w.error){busy=false;b.disabled=false;return toast('Not submitted: '+w.error.message,'error')}}
        const r=await client.rpc('lwb_purchase_damage_report',{p_inward_id:o.id,p_verified_on:ck&&ck.verified_on||today(),p_note:$('.pd-note').value.trim(),p_items:items});
        if(r.error&&pids.length)await client.rpc('lwb_unload_use',{p_inward:o.id,p_ids:pids,p_undo:true});
        busy=false;b.disabled=false;
        if(r.error)return toast('Not submitted: '+r.error.message,'error');
        // Batch no. of each line (lwb_purchase_claim_batch_setup.sql): written on the fresh lines.
        const bts=items.filter(x=>x.batch_no);
        if(bts.length){const w=await client.rpc('lwb_purchase_check_batches',{p_inward:o.id,p_items:bts});if(w.error)toast('Report saved, but batch no. not saved: '+w.error.message,'error')}
        let msg=mode==='ok'?'Vehicle checked: all OK. Admin and Sales Head informed.':'Damage report sent to Admin and Sales Head. Damaged goods are kept out of saleable stock.';
        // Admin / Sales Head saved damage without a photo: the Godown Manager gets the photo task (as before).
        if(r.data&&r.data.damage&&!r.data.photos&&['admin','manager'].includes(o.role)){const t=await client.rpc('lwb_purchase_photo_task',{p_inward:o.id});if(!t.error&&(t.data||[]).length)msg+=' Godown Manager got a photo task.'}
        toast(msg,'success');back.remove();o.onDone&&o.onDone(r.data);
      }
    });
    draw();
  }

  /* ---------------- read-only report ---------------- */
  async function view(o){
    const client=o.client;let d;
    try{d=await loadBill(client,o.id)}catch(e){toast('Could not open the report: '+(e.message||e),'error');return}
    const ck=d.check,it=(ck&&ck.lwb_purchase_check_items||[]).slice().sort((a,b)=>a.sku_name.localeCompare(b.sku_name)||a.issue.localeCompare(b.issue));
    let who='';
    if(ck&&(ck.updated_by||ck.created_by)){try{const p=await client.from('user_profiles').select('full_name').eq('id',ck.updated_by||ck.created_by).maybeSingle();who=p.data&&p.data.full_name||''}catch(e){}}
    const claim={PENDING:'Claim: mail not sent',SENT:'Claim: awaiting company',APPROVED:'Claim approved',RECEIVED:'Claim amount received',REJECTED:'Claim rejected'}[ck&&ck.claim_status]||'';
    const chip=!ck?'<span class="pd-chip warn">Not checked yet</span>':ck.has_damage?'<span class="pd-chip bad">⚠ Damage reported</span>':'<span class="pd-chip ok">✓ All OK</span>';
    const cs=unitSum(it.map(i=>({pcs:i.cases*Math.max(1,i.pcs_per_case)+i.pcs,per:Math.max(1,i.pcs_per_case),unit:unitOfSku(d,i.sku_id)})));
    const canEdit=['admin','manager','accounts'].includes(o.role)||(o.role==='warehouse'&&(!ck||['NONE','PENDING'].includes(ck.claim_status)));
    const back=shell('<div class="pd-h"><span class="ic">'+(ck&&ck.has_damage?'⚠':'🚛')+'</span><div><h3>'+esc(vehOf(d.bill))+' · Damage report</h3><small>'+esc(subOf(d))+'</small></div><button type="button" class="x" data-a="close" aria-label="Close">✕</button></div>'+
      '<div class="pd-meta">'+chip+(claim&&ck.has_damage?' <span class="pd-chip warn">'+esc(claim)+'</span>':'')+'<br>'+(ck?'Checked '+dmy(ck.verified_on)+(who?' by '+esc(who):''):'The Godown Manager has not checked this vehicle yet.')+(timeTxt(d.bill)?'<br>🕘 '+esc(timeTxt(d.bill)):'')+'</div>'+
      (it.length?'<table class="pd-t"><thead><tr><th>SKU</th><th class="ty">Type</th><th class="n">Qty</th></tr></thead><tbody>'+it.map(i=>'<tr><td>'+esc(i.sku_name)+(i.batch_no?'<br><small>Batch '+esc(i.batch_no)+'</small>':'')+'</td><td class="ty">'+esc(issueTxt(i.issue))+'</td><td class="n">'+qtyTxt(i.cases,i.pcs,unitOfSku(d,i.sku_id))+'</td></tr>').join('')+
        '<tr><td colspan="2"><b>Total</b></td><td class="n"><b>'+esc(cs)+'</b></td></tr></tbody></table><div class="pd-meta">Stock: damage / leakage / breakage moved out of saleable to Damage, gasless to Gasless; shortage taken off saleable (Loss).</div>':'')+
      (ck&&ck.note?'<div class="pd-meta"><b>Note:</b> '+esc(ck.note)+'</div>':'')+
      '<div class="pd-lab">Photos</div><div class="pd-photos"></div>'+
      '<div class="pd-foot">'+(canEdit&&d.bill.time_in&&!d.bill.time_out?'<button type="button" class="ok" data-a="empty">🏁 Vehicle empty</button>':'')+(canEdit?'<button type="button" class="go" data-a="edit">'+(ck?'✏ Change':'Check now')+'</button>':'')+(ck&&ck.has_damage&&['admin','manager'].includes(o.role)?'<button type="button" data-a="claim">Claims →</button>':'')+'<button type="button" data-a="close">Close</button></div>');
    if(await needDocs())ERPDocs.panel({client,mount:back.querySelector('.pd-photos'),entity:'PURCHASE_BILL',id:o.id,slots:['VEHICLE','DAMAGE'],canEdit:false});
    back.addEventListener('click',e=>{
      if(e.target===back)return back.remove();
      const b=e.target.closest('button');if(!b||b.closest('.ed-root'))return;
      if(b.dataset.a==='close')back.remove();
      if(b.dataset.a==='edit'){back.remove();form(o)}
      if(b.dataset.a==='claim')location.href='purchase-claims.html';
      if(b.dataset.a==='empty')mark({client,id:o.id,kind:'OUT',vehicle:vehOf(d.bill),onDone:()=>{back.remove();o.onEdit&&o.onEdit()}});
    });
  }

  /* ---------------- Vehicle In now / Vehicle empty now (9 Dec 2026) ----------------
     One tap saves the time of that moment (lwb_purchase_vehicle_mark): In when the vehicle comes, Out when it is empty. */
  async function mark(o){
    const out=o.kind==='OUT',v=o.vehicle?o.vehicle+': ':'';
    if(!await confirm(out?v+'Vehicle empty? Time Out = now ('+hhmm(new Date())+').':v+'Vehicle came in? Time In = now ('+hhmm(new Date())+').'))return false;
    const r=await o.client.rpc('lwb_purchase_vehicle_mark',{p_inward:o.id,p_kind:out?'OUT':'IN'});
    if(r.error){toast(String(r.error.message||r.error),'error');return false}
    const t=r.data||{};
    toast(out?'Vehicle out '+hhmm(t.time_out)+(t.time_in?' · in godown '+durTxt(t.time_in,t.time_out):''):'Vehicle in '+hhmm(t.time_in),'success');
    o.onDone&&o.onDone(t);return true;
  }

  /* ---------------- "vehicle arrived" popup ---------------- */
  const SNOOZE='lwbPurchaseSnooze';
  let open=false;
  async function ofBrand(client,bills){
    try{
      if(!window.LWBBrand)return bills;
      const info=await LWBBrand.load(client),list=(info.companies||[]).filter(c=>!info.mine||info.mine.includes(c.id)),b=LWBBrand.get(list);
      if(!b||list.length<2)return bills;
      const ids=bills.map(x=>x.id),[g,it,sk]=await Promise.all([client.from('lwb_goods_inward').select('id,company_id').in('id',ids),
        client.from('lwb_goods_inward_items').select('inward_id,sku_id').in('inward_id',ids),client.from('sku_master').select('id,company_id')]);
      const co=new Map((g.data||[]).map(x=>[x.id,x.company_id])),skc=new Map((sk.data||[]).map(x=>[String(x.id),x.company_id])),by=new Map();
      for(const x of it.data||[]){const c=skc.get(String(x.sku_id));if(!c)continue;if(!by.has(x.inward_id))by.set(x.inward_id,new Set());by.get(x.inward_id).add(c)}
      return bills.filter(x=>co.get(x.id)?co.get(x.id)===b:(by.get(x.id)||new Set()).has(b));
    }catch(e){return bills}
  }
  async function arrivals(o){
    if(open)return;
    try{if(Date.now()<Number(localStorage.getItem(SNOOZE)||0))return}catch(e){}
    const client=o.client,byBill=new Map();
    for(const n of o.rows||[])if(n.ref_id&&!byBill.has(n.ref_id))byBill.set(n.ref_id,n);
    if(!byBill.size)return;
    const ids=[...byBill.keys()];
    const [g,c]=await Promise.all([client.from('lwb_goods_inward').select('id,invoice_no,supplier_name,vehicle_no,received_date').in('id',ids),
      client.from('lwb_purchase_checks').select('inward_id').in('inward_id',ids)]);
    if(g.error)return;
    // Old vehicle (Mohit, 18 Dec 2026): a purchase vehicle leaves the godown within 72 hours, so after 72 hours
    // (from the received date or the bell, whichever is earlier) the popup no longer asks for its check.
    // The bill stays "not checked" in the Purchase list; only the popup and the bell stop.
    const OLD=72*3600e3;
    const ageOf=b=>{const n=byBill.get(b.id),t=[Date.parse(n&&n.created_at),b.received_date?Date.parse(String(b.received_date).slice(0,10)+'T00:00:00+05:30'):NaN].filter(x=>!isNaN(x));
      return t.length?Date.now()-Math.min(...t):0};
    const done=new Set((c.data||[]).map(x=>x.inward_id));
    (g.data||[]).forEach(b=>{if(ageOf(b)>OLD)done.add(b.id)});
    const gone=ids.filter(id=>done.has(id)||!(g.data||[]).some(b=>b.id===id));
    // Already checked, older than 72 hours, or bill removed: mark those bells read, no popup.
    if(gone.length)await client.from('erp_notifications').update({is_read:true}).in('id',gone.map(id=>byBill.get(id).id)).eq('notification_type','PURCHASE_ARRIVED');
    let bills=(g.data||[]).filter(b=>!done.has(b.id));
    if(!bills.length){o.onDone&&o.onDone();return}
    // Only bills of the brand chosen on top (Mohit 6 Dec 2026: brands stay separate everywhere). Others wait, still unread.
    bills=await ofBrand(client,bills);
    if(!bills.length)return;
    open=true;
    const msgOf=b=>String(byBill.get(b.id).message||'');
    const back=shell('<div class="pd-h"><span class="ic">🚛</span><div><h3>Purchase vehicle arrived'+(bills.length>1?' ('+bills.length+')':'')+'</h3><small>Check the goods. Any damage, gasless or shortage? Verify the quantity and add photos.</small></div></div>'+
      bills.map(b=>'<div class="pd-card"><b>'+esc(vehOf(b))+'</b><small>'+esc([b.supplier_name,'Inv '+b.invoice_no,(msgOf(b).match(/\b[\d,]+ CS\b/)||[''])[0],'Recd '+dmy(b.received_date)].filter(Boolean).join(' · '))+'</small>'+
        '<div class="row"><button type="button" class="bad" data-dmg="'+esc(b.id)+'">⚠ Report damage</button><button type="button" class="ok" data-ok="'+esc(b.id)+'">✓ All OK</button></div></div>').join('')+
      '<div class="pd-foot"><button type="button" data-a="later">Later (15 min)</button></div>');
    const close=()=>{back.remove();open=false};
    back.addEventListener('click',async e=>{
      const t=e.target.closest('button');if(!t)return;
      if(t.dataset.a==='later'){try{localStorage.setItem(SNOOZE,String(Date.now()+15*60e3))}catch(er){}return close()}
      if(t.dataset.dmg){close();return form({client,id:t.dataset.dmg,role:o.role,mode:'dmg',arrivedAt:byBill.get(t.dataset.dmg).created_at,onDone:o.onDone})}
      if(t.dataset.ok){close();return form({client,id:t.dataset.ok,role:o.role,mode:'ok',arrivedAt:byBill.get(t.dataset.ok).created_at,onDone:o.onDone})}
    });
  }
  window.LWBPurchaseDamage={form,view,arrivals,mark};
})();
