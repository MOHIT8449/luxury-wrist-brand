/* LUXURY WRIST BRAND ERP — Purchase vehicle with a query: popup to the Sales Head (Mohit, 30 Dec 2026).
 * Needs lwb_vehicle_query_setup.sql, which makes the task (auto_key VEHICLE_QUERY:…) from the unloading report.
 *   LWBVehicleQuery.check(db,{uid,force,onDone})  -> popup for my open queries without an update yet; Later = 30 min.
 *   LWBVehicleQuery.open(db,id,{onDone})          -> the same box for one task (list of Unloading / Gate Pass).
 * "Save update" keeps the task open and the popup stops; "Settled" closes the task. A text is needed for both.
 */
(function(){
  'use strict';
  if(window.LWBVehicleQuery)return;
  const LATER='lwbVehQueryLater',WAIT=30*60e3,esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const plate=v=>{const m=/^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{1,4})$/.exec(v||'');return m?[m[1]+m[2],m[3],m[4]].filter(Boolean).join(' '):v||''};
  const when=t=>t?new Date(t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',hour:'numeric',minute:'2-digit'}).toUpperCase().replace(',',''):'';
  const CSS=`.vq{width:min(480px,calc(100vw - 20px));max-width:none;max-height:calc(100dvh - 24px);padding:0;border:0;border-radius:14px;background:#fff;color:#102947;font:14.5px/1.4 var(--erp-font,"Segoe UI",Roboto,Arial,sans-serif);box-shadow:0 20px 60px rgba(8,22,37,.4);overflow:auto}.vq::backdrop{background:rgba(8,22,37,.55)}
.vq-h{padding:12px 14px;background:#102947;color:#fff;border-bottom:3px solid #ff6a13}.vq-h b{display:block;font-size:18px;font-weight:800}.vq-h small{display:block;color:#c9d5e3;font-size:12.5px}
.vq-b{padding:12px 14px}.vq-l{display:flex;gap:10px;align-items:baseline;padding:7px 0;border-bottom:1px solid #edf0f3}.vq-l>div{flex:1;min-width:0;overflow-wrap:anywhere}.vq-l b{font-weight:800}.vq-l small{display:block;color:#54677e;font-size:12.5px}.vq-l .q{flex:none;font-size:15.5px;color:#9e1528;text-align:right}
.vq-w{display:inline-block;padding:1px 8px;border-radius:99px;font-size:11.5px;font-weight:700;background:#fde2e0;color:#9e1528}.vq label{display:grid;gap:4px;margin-top:12px;font-size:12.5px;font-weight:700;color:#3b4c61}.vq textarea{font:inherit;font-size:16px;color:#102947;width:100%;min-height:74px;padding:8px 10px;border:1.5px solid #c6d0db;border-radius:9px;resize:vertical;box-sizing:border-box}
.vq-e{color:#b3261e;font-weight:700;font-size:13.5px;margin-top:6px}.vq-e:empty{display:none}.vq-n{margin-top:10px;padding:8px 10px;border-radius:9px;background:#eef3f9;font-size:13.5px;overflow-wrap:anywhere}
.vq-f{display:flex;gap:8px;padding:0 14px 14px}.vq-f button{flex:1;min-width:0;min-height:46px;border-radius:10px;border:1.5px solid #c6d0db;background:#fff;color:#102947;font:inherit;font-weight:800;padding:0 8px;cursor:pointer}.vq-f .o{background:#ff6a13;border-color:#ff6a13}.vq-f .k{background:#13824a;border-color:#13824a;color:#fff}.vq-f .th{flex:0 0 auto}.vq-f button:disabled{opacity:.5}.vq a{color:#235695;font-weight:700}`;
  let up=false,last=0;
  const COLS='id,title,status,due_date,assigned_to,assigned_to_name,auto_data,link_id';
  function box(db,t,o){
    if(!document.getElementById('vqCss')){const s=document.createElement('style');s.id='vqCss';s.textContent=CSS;document.head.append(s)}
    up=true;const a=t.auto_data||{},el=document.createElement('dialog');el.className='vq';el.setAttribute('aria-label','Vehicle query');
    const link=/^[a-z0-9-]+\.html([?#]|$)/.test(t.link_id||'')&&!/^gate-pass/.test(t.link_id)?'<div style="margin-top:8px"><a href="'+esc(t.link_id)+'">Open the bill and photos</a></div>':'';
    el.innerHTML='<div class="vq-h"><b>🚛 '+esc(plate(a.veh))+' has a query'+(o.of>1?' ('+o.no+' of '+o.of+')':'')+'</b><small>'+esc([a.inv?'Inv '+a.inv:'Bill not made yet',a.at?'Unloaded '+when(a.at):'',a.by?'by '+a.by:''].filter(Boolean).join(' · '))+'</small></div><div class="vq-b">'+
      (a.q||[]).map(l=>'<div class="vq-l"><div><b>'+esc(l.item)+'</b><small><span class="vq-w">'+esc(l.what)+'</span> '+esc([l.batch?'Batch '+l.batch:'',l.note].filter(Boolean).join(' · '))+'</small></div><b class="q">'+esc(l.qty)+'</b></div>').join('')+link+
      (o.note?'<div class="vq-n"><b>Last update:</b> '+esc(o.note.t)+' <span style="color:#54677e">· '+esc(o.note.by)+' '+esc(when(o.note.at))+'</span></div>':'')+
      '<label>Your update *<textarea maxlength="500" placeholder="e.g. Mail sent to the company, credit note asked"></textarea></label><div class="vq-e" role="alert"></div></div>'+
      '<div class="vq-f"><button type="button" class="th" data-q="later">'+(o.popup?'Later':'Close')+'</button><button type="button" class="o" data-q="save">Save update</button><button type="button" class="k" data-q="done">✓ Settled</button></div>';
    return new Promise(res=>{
      const end=v=>{up=false;el.close();el.remove();res(v)},er=el.querySelector('.vq-e'),tx=el.querySelector('textarea');
      tx.addEventListener('input',()=>{er.textContent=''});
      el.addEventListener('cancel',e=>{e.preventDefault();if(!o.popup)end(null)}); // the popup is answered or put on Later
      el.addEventListener('click',async e=>{
        const b=e.target.closest('[data-q]');if(!b)return;if(b.dataset.q==='later')return end(null);
        const done=b.dataset.q==='done',note=tx.value.trim();if(!note){er.textContent=done?'Write how it was settled.':'Write your update.';return tx.focus()}
        const all=el.querySelectorAll('button');all.forEach(x=>{x.disabled=true});
        try{const {error}=await db.rpc('lwb_task_update',{p_id:t.id,p_status:done?'DONE':t.status==='OPEN'?'IN_PROGRESS':null,p_note:note});if(error)throw error;
          if(window.ERPShell&&ERPShell.toast)ERPShell.toast(done?'Settled, task closed':'Update saved, task stays open','success');if(o.onDone)o.onDone();end(done?'done':'saved')}
        catch(x){all.forEach(x=>{x.disabled=false});er.textContent=x.message||String(x)}
      });
      document.body.append(el);el.showModal();
    });
  }
  async function check(db,o){
    if(up||!o.uid||document.querySelector('dialog[open],.pd-back'))return;
    if(!o.force&&Date.now()-last<5*60e3)return;
    try{if(Date.now()<Number(localStorage.getItem(LATER)||0)&&!o.force)return}catch(e){}
    last=Date.now();
    const {data:rows,error}=await db.from('lwb_tasks').select(COLS).eq('assigned_to',o.uid).eq('status','OPEN').like('auto_key','VEHICLE_QUERY:%').order('id',{ascending:true}).limit(20);
    const data=(rows||[]).filter(t=>t.auto_data&&(t.auto_data.q||[]).length); // nothing to show = no popup
    if(error||!data.length||up)return;
    for(let i=0;i<data.length;i++)if(!await box(db,data[i],{...o,popup:true,no:i+1,of:data.length})){last=0;try{localStorage.setItem(LATER,String(Date.now()+WAIT))}catch(e){}return}
  }
  async function open(db,id,o){
    if(up)return;const {data,error}=await db.from('lwb_tasks').select(COLS).eq('id',id).limit(1);if(error)throw error;
    if(!data||!data[0])throw Error('This task is not open for you.');return box(db,data[0],o||{});
  }
  window.LWBVehicleQuery={check,open};
})();
