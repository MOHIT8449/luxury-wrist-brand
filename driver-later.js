/* Driver: assign later (Mohit, 21 Dec 2026; lwb_driver_later_setup.sql).
 * More vehicles than drivers: a vehicle can be saved and loaded with no driver; any FREE driver takes it later.
 *   LWBDriverLater.pending(a)        -> true when an assignment row has a vehicle but no driver yet.
 *   LWBDriverLater.badge()           -> "Driver pending" badge HTML.
 *   LWBDriverLater.pick({db, ids, vehicle, onDone}) -> popup: every driver, free first; busy ones greyed with the reason.
 *     Saves with lwb_load_set_driver (the server checks the driver is free again). onDone(result) after a save.
 * No driver is tied to a vehicle: the list is the same for every vehicle.
 */
(function(){
  'use strict';
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const blank=v=>!String(v??'').trim();
  const pending=a=>!!a&&!blank(a.vehicle_no)&&blank(a.driver_name)&&blank(a.driver_mobile);
  const badge=()=>'<span class="dlBadge" title="Vehicle saved with Driver: assign later. Pick a free driver before Out for delivery.">👤 Driver pending</span>';
  const css=`span.dlBadge{display:inline-block!important;background:#fff4e0!important;color:#8a4b00!important;border:1px solid #f1c27d!important;border-radius:99px!important;padding:1px 8px!important;font:800 11.5px/1.5 system-ui,Arial,sans-serif!important;white-space:nowrap;vertical-align:middle;margin:2px 4px 2px 0}
button.dlBtn{display:inline-block;border:1px solid #c98a1b!important;background:#fff8ea!important;color:#7a4300!important;border-radius:8px!important;padding:5px 10px!important;min-height:0!important;font:800 12.5px/1.2 system-ui,Arial,sans-serif!important;cursor:pointer;white-space:nowrap;box-shadow:none!important;width:auto!important;margin:2px 0}
button.dlBtn:hover{background:#ffefcc!important}
.dlCell{display:inline-flex;flex-wrap:wrap;align-items:center;gap:4px;max-width:100%;vertical-align:middle}.dlCell>*{margin:0!important}
.dlOv{position:fixed;inset:0;background:#09162599;z-index:9999;display:flex;align-items:center;justify-content:center;padding:10px}
.dlBox{background:#fff;border-radius:14px;width:min(460px,100%);max-height:92vh;display:flex;flex-direction:column;box-shadow:0 18px 50px #0006;font:14px system-ui,Arial,sans-serif;color:#102947}
.dlHd{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid #e6eaef}.dlHd h3{margin:0;font-size:16px;flex:1;min-width:0}
.dlHd .x{border:0!important;background:#eef1f5!important;color:#102947!important;border-radius:8px!important;width:34px;height:34px;padding:0!important;font:700 16px/34px system-ui,Arial,sans-serif!important;cursor:pointer;flex:none}
.dlSub{padding:8px 14px 0;color:#5c6b7a;font-size:12.5px}.dlSub b{color:#1a4170}
.dlQ{display:block;box-sizing:border-box;width:calc(100% - 28px)!important;margin:8px 14px!important;padding:8px 10px;border:1px solid #d0d5dd;border-radius:9px;font-size:14px;flex:none}
.dlList{overflow:auto;padding:0 14px 6px;display:flex;flex-direction:column;gap:6px}
.dlRow{box-sizing:border-box;display:flex;align-items:center;gap:8px;border:1px solid #dfe5ec;border-radius:10px;padding:8px 10px;background:#fff;text-align:left;width:100%;font:inherit;color:inherit}
.dlRow.free{cursor:pointer;border-color:#a6dfbd}.dlRow.free:hover{background:#effaf3}
.dlRow.busy{background:#f6f7f9;color:#6b7280}
.dlRow .n{flex:1;min-width:0}.dlRow .n b{display:block;font-size:14px}.dlRow .n small{display:block;font-size:12px;color:#6b7280;overflow-wrap:anywhere}
.dlSt{font:800 11px/1.5 system-ui,Arial,sans-serif;border-radius:99px;padding:1px 8px;white-space:nowrap}
.dlSt.FREE{background:#e3f6ea;color:#0c6b37}.dlSt.OUT{background:#fde8e8;color:#a11320}.dlSt.LOADING{background:#fff1d6;color:#8a4b00}
.dlErr{margin:6px 14px;padding:8px 10px;border-radius:9px;background:#fff5f5;border:1px solid #f1b5b5;color:#7a1d1d;font-size:13px}.dlErr[hidden]{display:none}
.dlFt{padding:10px 14px;border-top:1px solid #e6eaef;color:#5c6b7a;font-size:12px}`;
  function addCss(){if(document.getElementById('dlCss'))return;const s=document.createElement('style');s.id='dlCss';s.textContent=css;document.head.appendChild(s);}
  const ST={FREE:'Free',OUT:'Out · delivery open',LOADING:'In loading'};
  function msg(e){return String(e&&e.message||e||'Could not save').replace(/^.*?ERROR:\s*/,'');}
  async function pick(o){
    addCss();
    const {db,ids,vehicle,onDone}=o||{};
    if(!db||!ids||!ids.length)return;
    const ov=document.createElement('div');ov.className='dlOv';
    ov.innerHTML='<div class="dlBox" role="dialog" aria-modal="true" aria-label="Pick driver"><div class="dlHd"><h3>👤 Pick driver · '+esc(vehicle||'')+'</h3><button type="button" class="x" aria-label="Close">✕</button></div>'+
      '<div class="dlSub"><b>'+ids.length+' PO</b> on this vehicle. Only a free driver can take it (earlier delivery entered).</div>'+
      '<input class="dlQ" placeholder="Search driver name or mobile" aria-label="Search driver"><div class="dlErr" hidden></div><div class="dlList"><div class="dlSub">Loading drivers…</div></div>'+
      '<div class="dlFt">Any free driver can take any vehicle. A busy driver becomes free once their delivery is entered, or Admin marks it Delivered.</div></div>';
    document.body.appendChild(ov);
    const box=ov.querySelector('.dlBox'),list=ov.querySelector('.dlList'),q=ov.querySelector('.dlQ'),err=ov.querySelector('.dlErr');
    let rows=[],busy=false;
    const close=()=>{ov.remove();document.removeEventListener('keydown',key);};
    const key=e=>{if(e.key==='Escape'&&!busy)close();};
    document.addEventListener('keydown',key);
    ov.addEventListener('click',e=>{if(e.target===ov&&!busy)close();});
    ov.querySelector('.x').onclick=()=>{if(!busy)close();};
    const paint=()=>{const t=q.value.trim().toLowerCase(),hit=rows.filter(d=>!t||String(d.name).toLowerCase().includes(t)||String(d.mobile).includes(t.replace(/\D/g,'')||'§'));
      list.innerHTML=hit.length?hit.map(d=>d.state==='FREE'
        ?'<button type="button" class="dlRow free" data-i="'+rows.indexOf(d)+'"><span class="n"><b>'+esc(d.name)+'</b><small>'+esc(d.mobile)+'</small></span><span class="dlSt FREE">Free</span></button>'
        :'<div class="dlRow busy" aria-disabled="true"><span class="n"><b>'+esc(d.name)+'</b><small>'+esc((d.vehicle_no?d.vehicle_no+' · ':'')+(d.why||''))+'</small></span><span class="dlSt '+esc(d.state)+'">'+esc(ST[d.state]||d.state)+'</span></div>').join('')
        :'<div class="dlSub">No driver found. Add drivers in Employee Master (Work / Post = Driver) with a mobile.</div>';};
    q.oninput=paint;
    list.onclick=async e=>{const b=e.target.closest('.dlRow.free');if(!b||busy)return;const d=rows[Number(b.dataset.i)];if(!d)return;
      if(!confirm('Give '+(vehicle||'this vehicle')+' to '+d.name+' ('+d.mobile+')?'))return;
      busy=true;err.hidden=true;b.style.opacity=.6;
      const r=await db.rpc('lwb_load_set_driver',{p_order_ids:ids,p_name:d.name,p_mobile:d.mobile});
      busy=false;b.style.opacity='';
      if(r.error){err.textContent=msg(r.error);err.hidden=false;return;}
      close();if(onDone)await onDone(r.data||{driver_name:d.name});};
    const r=await db.rpc('lwb_load_driver_choices');
    if(r.error){list.innerHTML='';err.textContent='Could not load drivers: '+msg(r.error);err.hidden=false;return;}
    rows=Array.isArray(r.data)?r.data:[];paint();
    if(matchMedia('(min-width:700px)').matches)q.focus();
    return box;
  }
  addCss();
  window.LWBDriverLater={pending,badge,pick,css:addCss};
})();
