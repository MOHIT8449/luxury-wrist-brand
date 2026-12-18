/* Purchase stages (Mohit, 27 Nov 2026, lwb_purchase_stages_setup.sql).
   LWBPurchaseStage.dispatch({client, truck, onDone}) = popup "Company dispatched": vehicle no., invoice no. / date and
   the cases the company really sent per SKU (starts with the ECRS ordered cases). Also "Not coming" (company did not send).
   28 Nov: + Transport; "Same driver" tick (blank mobile = the vehicle's saved driver, alert still goes); every driver kept.
   Driver mobile + name (27 Nov, lwb_ecrs_on_way_setup.sql): saved on the vehicle and "on the way" goes to GM + Sales Head.
   onDone(kind, onWay) — onWay = {notified, again} when a driver mobile was saved. driver = {masked, name} already saved.
   truck = {id, no, day, rows:[{sku_id,name,cs}], sent_rows, vehicle_no, invoice_no, invoice_date, closed_at}.
   18 Dec 2026 (lwb_direct_dispatch_setup.sql): saves with lwb_ecrs_confirm (the 10 AM "confirm company loading" task).
   truck.dest = 'DIRECT' (+ party_name, pallets, sheets): pallets / sheets on the truck are asked too; onDone gets the
   confirm result as a 3rd value ({party, mobile, final_cases, po_cases, ...}) for the party's WhatsApp. */
(function(){
  'use strict';
  const esc=v=>String(v==null?"":v).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const num=v=>{const n=Number(v);return isFinite(n)?n:0};
  const fmt=v=>num(v).toLocaleString("en-IN",{maximumFractionDigits:2});
  const dmy=d=>d?String(d).slice(8,10)+"/"+String(d).slice(5,7)+"/"+String(d).slice(0,4):"";
  const today=()=>new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Kolkata"});
  function css(){
    if(document.getElementById("pstCss"))return;
    const s=document.createElement("style");s.id="pstCss";
    s.textContent=`.pst-back{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:950;display:flex;align-items:flex-start;justify-content:center;padding:4vh 10px;overflow:auto}
.pst-pop{width:min(600px,100%);background:#fff;border-radius:12px;box-shadow:0 24px 60px rgba(15,23,42,.3);color:#1f2a37;font-size:14px}
.pst-h{display:flex;align-items:center;gap:8px;padding:11px 14px;border-bottom:1px solid #e3e7ec}.pst-h h3{margin:0;font-size:16px;flex:1;min-width:0}
.pst-h h3 small{display:block;font-size:12.5px;color:#6b7785;font-weight:500}
.pst-x{border:1px solid #e3e7ec;background:#fff;border-radius:6px;width:32px;height:32px;font-size:15px;cursor:pointer;flex:none}
.pst-b{padding:10px 14px}
.pst-f{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:10px}
.pst-f label{display:flex;flex-direction:column;gap:3px;font-size:12px;color:#6b7785;min-width:0}
.pst-f input,.pst-f select,.pst-t input{height:34px;border:1px solid #cfd6de;border-radius:6px;padding:0 8px;font:inherit;font-size:14px;min-width:0;width:100%;background:#fff;color:#1f2a37}
.pst-t{border-collapse:collapse;width:100%;font-size:13.5px}
.pst-t th,.pst-t td{border-bottom:1px solid #e3e7ec;padding:5px 6px;text-align:right}
.pst-t th:first-child,.pst-t td:first-child{text-align:left}
.pst-t th{background:#f6f7f9;font-size:11px;text-transform:uppercase;color:#2b3440}
.pst-t td input{width:84px;height:30px;text-align:right}
.pst-t tfoot td{font-weight:800;background:#fafbfc}
.pst-d{display:inline-block;min-width:40px;padding:1px 6px;border-radius:4px;font-size:12px;font-weight:800}
.pst-d.m{background:#fdecef;color:#c8102e}.pst-d.ok{background:#e4f6e9;color:#0d6b36}.pst-d.p{background:#e8f0fe;color:#1a56c4}
.pst-same{margin:0 0 8px;padding:7px 10px;border-radius:6px;font-weight:800;font-size:13.5px}.pst-same.ok{background:#e4f6e9;color:#0d6b36}.pst-same.bad{background:#fdecef;color:#c8102e}
.pst-hint{font-size:12px;color:#6b7785;margin:8px 0 0}
.pst-b .pst-sd{display:flex;flex-direction:row;font-weight:600;color:#2b3440;gap:6px;align-items:flex-start;margin:0 0 6px;padding:7px 10px;border-radius:6px;background:#f4f7fb;font-size:13px;line-height:1.35}.pst-sd input{margin-top:2px;width:auto;height:auto;flex:none}.pst-sd small{color:#6b7785}
.pst-dd{margin:0 0 8px;padding:7px 10px;border-radius:6px;background:#fff7e6;color:#7a4b00;font-size:13px;line-height:1.35}
.pst-as{margin:0 0 8px;font-size:12.5px;color:#1d4d33}.pst-as:empty{display:none}
.pst-err{background:#ffebeb;color:#9b2020;padding:7px 10px;border-radius:6px;margin-top:8px;font-size:13px}
.pst-ft{display:flex;gap:6px;padding:10px 14px;border-top:1px solid #e3e7ec}
.pst-ft button{height:36px;padding:0 12px;border-radius:6px;border:1px solid #e3e7ec;background:#fff;color:#1f2a37;font:inherit;font-size:13.5px;font-weight:700;cursor:pointer;flex:1 1 auto;min-width:0;white-space:nowrap}
.pst-ft .go{background:#1a56c4;border-color:#1a56c4;color:#fff}.pst-ft .wa{background:#13824a;border-color:#13824a;color:#fff}.pst-ft .no{color:#b42318;border-color:#f0c2c2}
@media(max-width:540px){.pst-back{padding:0}.pst-pop{border-radius:0;min-height:100%}.pst-f{grid-template-columns:1fr 1fr}.pst-f label:first-child{grid-column:1/-1}.pst-f label:nth-child(3){grid-column:auto}.pst-f label:nth-child(6){grid-column:1/-1}.pst-t td input{width:68px}.pst-lg{display:none}.pst-ft{flex-wrap:wrap}.pst-ft button{flex:1 1 40%}}`;
    document.head.appendChild(s);
  }
  function dispatch({client,truck,onDone,driver}){
    css();const drv=driver||null;
    const t=truck,sent=new Map((Array.isArray(t.sent_rows)?t.sent_rows:[]).map(r=>[String(r.sku_id),num(r.cs)]));
    const rows=(t.rows||[]).map(r=>({sku_id:String(r.sku_id),name:r.name||"",cs:num(r.cs),sent:sent.has(String(r.sku_id))?sent.get(String(r.sku_id)):num(r.cs)}));
    const back=document.createElement("div");back.className="pst-back";
    back.innerHTML=`<div class="pst-pop" role="dialog" aria-modal="true" aria-label="Company dispatch">
      <div class="pst-h"><h3>🚚 Company dispatch · ECRS Order ${esc(t.no||"")}<small>Ordered ${esc(dmy(t.day))}${t.closed_at?" · marked Not coming":""}</small></h3><button type="button" class="pst-x" data-x aria-label="Close">✕</button></div>
      <div class="pst-b">
        <div class="pst-f"><label>Vehicle no. *<input id="pstVeh" maxlength="20" placeholder="GJ05..." value="${esc(t.vehicle_no||"")}" autocomplete="off"></label>
          <label>Invoice no. (optional)<input id="pstInv" maxlength="40" value="${esc(t.invoice_no||"")}" autocomplete="off"></label>
          <label>Invoice date *<input id="pstDt" type="date" value="${esc(t.invoice_date||today())}"></label>
          <label>Driver mobile *<input id="pstMob" type="tel" inputmode="numeric" maxlength="14" placeholder="${esc(drv&&drv.masked?"Same: "+drv.masked:"10 digit")}" autocomplete="off"></label>
          <label>Driver name *<input id="pstDrv" maxlength="40" value="${esc(drv&&drv.name||"")}" autocomplete="off"></label>
          <label>Transport *${window.LWBDial&&LWBDial.trInput?LWBDial.trInput(client,"pstTr",drv&&drv.transport):'<input id="pstTr" maxlength="150" autocomplete="off" value="'+esc(drv&&drv.transport||"")+'">'}</label></div>
        ${drv&&drv.masked?`<label class="pst-sd"><input type="checkbox" id="pstSameDrv" checked><span>Same driver came: <b>${esc((drv.name||"Driver")+" "+drv.masked)}</b><br><small>New driver? Type the new mobile above; the old one stays saved too.</small></span></label>`:""}
        ${t.dest==="DIRECT"?`<div class="pst-dd">🚛 Direct dispatch to <b>${esc(t.party_name||"party")}</b><br><small>The party's PO becomes what the company sent. A short truck is never filled from the godown.</small></div>
        <div class="pst-f" style="grid-template-columns:1fr 1fr"><label>Pallets on truck<input id="pstPal" type="number" min="0" step="1" inputmode="numeric" value="${esc(t.pallets??"")}" placeholder="0"></label>
          <label>Sheets on truck<input id="pstSht" type="number" min="0" step="1" inputmode="numeric" value="${esc(t.sheets??"")}" placeholder="0"></label></div>`:""}
        <p class="pst-as" id="pstAs"></p>
        <div id="pstSame" class="pst-same"></div>
        <table class="pst-t"><thead><tr><th>SKU</th><th>Ordered<span class="pst-lg"> CS</span></th><th><span class="pst-lg">Company </span>sent<span class="pst-lg"> CS</span></th><th>Diff</th></tr></thead><tbody>${rows.map((r,i)=>
          `<tr><td>${esc(r.name)}</td><td>${fmt(r.cs)}</td><td><input type="number" min="0" step="1" inputmode="numeric" data-i="${i}" value="${r.sent}" aria-label="Sent cases ${esc(r.name)}"></td><td data-d="${i}"></td></tr>`).join("")}</tbody>
          <tfoot><tr><td>Total</td><td>${fmt(rows.reduce((a,r)=>a+r.cs,0))}</td><td id="pstTot"></td><td id="pstTotD"></td></tr></tfoot></table>
        <p class="pst-hint">Fields with * are needed; only the company invoice no. is optional. Bill cases same: just Save (same driver) or enter the new driver mobile. Different: change the cases. Saving with the driver sends "Vehicle on the way" to the Godown Manager and Sales Head.</p>
        <div id="pstErr" class="pst-err" hidden></div>
      </div>
      <div class="pst-ft"><button type="button" class="go" data-save>Save dispatch</button>${window.LWBDial&&LWBDial.sendLoc?'<button type="button" class="wa" data-savewa title="Save, then send the godown location to this driver on WhatsApp">📍 Save + Location</button>':""}${t.closed_at?'<button type="button" data-open>Open again</button>':'<button type="button" class="no" data-close>✕ Not coming</button>'}<button type="button" data-x>Cancel</button></div></div>`;
    document.body.appendChild(back);
    const $=s=>back.querySelector(s);
    const diff=(a,b)=>{const d=a-b;return d?'<span class="pst-d '+(d<0?"m":"p")+'">'+(d>0?"+":"")+fmt(d)+"</span>":'<span class="pst-d ok">✓</span>'};
    const upd=()=>{rows.forEach((r,i)=>{$('[data-d="'+i+'"]').innerHTML=diff(r.sent,r.cs)});
      const s=rows.reduce((a,r)=>a+r.sent,0),o=rows.reduce((a,r)=>a+r.cs,0);$("#pstTot").textContent=fmt(s);$("#pstTotD").innerHTML=diff(s,o);
      const bad=rows.filter(r=>r.sent!==r.cs).length,sm=$("#pstSame");sm.className="pst-same "+(s===o&&!bad?"ok":"bad");
      sm.innerHTML=s===o&&!bad?"✓ Bill cases same as ECRS order ("+fmt(o)+" cs)":"⚠ Bill is different: "+(s<o?fmt(o-s)+" cs less":s>o?fmt(s-o)+" cs more":"same total")+" · "+bad+" SKU changed"};
    back.querySelectorAll("input[data-i]").forEach(el=>el.addEventListener("input",()=>{rows[+el.dataset.i].sent=Math.max(0,Math.round(num(el.value)));upd()}));
    upd();
    const sd=$("#pstSameDrv");
    let nameCleared=false;
    const asUpd=()=>{const m=$("#pstMob").value.replace(/\D/g,"");if(sd&&m)sd.checked=false;
      if(m&&drv&&drv.name&&!nameCleared&&$("#pstDrv").value===drv.name){$("#pstDrv").value="";nameCleared=true}  // new mobile: old driver's name not kept
      const on=m||sd&&sd.checked,n=$("#pstDrv").value.trim()||(!m&&drv&&drv.name)||"";
      $("#pstAs").innerHTML=on&&window.LWBDial&&LWBDial.saveAs?"📱 Name in phone / Gmail: <b>"+esc(LWBDial.saveAs($("#pstVeh").value||t.vehicle_no||"",n,$("#pstTr").value))+"</b>":""};
    ["#pstMob","#pstDrv","#pstTr","#pstVeh"].forEach(q=>$(q).addEventListener("input",asUpd));$("#pstTr").addEventListener("change",asUpd);if(sd)sd.addEventListener("change",asUpd);asUpd();
    const close=()=>{back.remove();document.removeEventListener("keydown",key)};
    const key=e=>{if(e.key==="Escape")close()};document.addEventListener("keydown",key);
    back.querySelectorAll("[data-x]").forEach(b=>b.onclick=close);
    back.addEventListener("click",e=>{if(e.target===back)close()});
    const err=m=>{$("#pstErr").hidden=!m;$("#pstErr").textContent=m||""};
    const clean=m=>String(m||"").replace(/^.*?ERROR:\s*/,"");
    // "📍 Save + Location" (Mohit, 8 Dec 2026): same save, then WhatsApp the godown location to the driver (Dial Book).
    // The WhatsApp tab is opened at the tap (else the browser blocks it) and filled after saving.
    const sw=$("[data-savewa]");
    $("[data-save]").onclick=()=>save(false);
    if(sw)sw.onclick=()=>save(true);
    const save=async wa=>{
      let w=null;if(wa){try{w=window.open("","_blank")}catch(e){}}
      const res=await save1();
      if(!res){if(w)w.close();return}
      if(wa&&res.veh){const ok=await LWBDial.sendLoc({client,vehicle:res.veh,win:w});if(!ok&&w)w.close()}else if(w)w.close();
      close();if(onDone)onDone("dispatch",res.ow,res.cf);
    };
    const save1=async()=>{
      const vc=window.LWBVeh?LWBVeh.check($("#pstVeh").value):null;
      if(vc&&!vc.empty&&!vc.ok){if($("#pstVeh").lwbVehShow)$("#pstVeh").lwbVehShow();return err("Vehicle no.: "+vc.err)}
      const veh=vc&&vc.ok?vc.value:$("#pstVeh").value.trim(),inv=$("#pstInv").value.trim();
      // Mohit 28 Nov: everything needed except the company invoice no.
      if(!(vc?vc.ok:veh)){if($("#pstVeh").lwbVehShow)$("#pstVeh").lwbVehShow();$("#pstVeh").focus();return err("Type the vehicle no. (like GJ05 BX 4471)")}
      if(!$("#pstDt").value){$("#pstDt").focus();return err("Pick the invoice date")}
      const mob=$("#pstMob").value.replace(/\D/g,"").replace(/^(91|0)(?=\d{10}$)/,""),dname=$("#pstDrv").value.trim()||(!mob&&sd&&sd.checked&&drv&&drv.name)||"";
      if(mob&&!/^[6-9]\d{9}$/.test(mob)){$("#pstMob").focus();return err("Driver mobile: type a 10-digit mobile")}
      if(!mob&&!(sd&&sd.checked)){$("#pstMob").focus();return err("Type the driver mobile (or tick Same driver)")}
      if(!dname){$("#pstDrv").focus();return err("Type the driver name")}
      const trv=$("#pstTr").value;if(!trv||trv==="__new__"){$("#pstTr").focus();return err("Pick the transport")}
      const B=back.querySelectorAll("[data-save],[data-savewa]"),dis=v=>B.forEach(b=>b.disabled=v);
      dis(true);
      const pal=$("#pstPal"),sht=$("#pstSht"),pv=pal&&pal.value!==""?Math.max(0,Math.round(num(pal.value))):null,sv=sht&&sht.value!==""?Math.max(0,Math.round(num(sht.value))):null;
      const args={p_truck:t.id,p_vehicle:veh,p_invoice:inv,p_invoice_date:$("#pstDt").value||null,p_rows:rows.map(x=>({sku_id:x.sku_id,name:x.name,cs:x.sent}))};
      let r=await client.rpc("lwb_ecrs_confirm",{...args,p_pallets:t.dest==="DIRECT"?(pv??0):null,p_sheets:t.dest==="DIRECT"?(sv??0):null});
      if(r.error&&/lwb_ecrs_confirm|schema cache/i.test(r.error.message||"")&&/function|schema cache/i.test(r.error.message||""))r=await client.rpc("lwb_ecrs_dispatch",args);
      const cf=r.data&&typeof r.data==="object"&&!Array.isArray(r.data)?r.data:null;
      if(r.error){dis(false);err(/function|schema cache/i.test(r.error.message)?"Purchase stages are not set up yet (lwb_purchase_stages_setup.sql runs by itself when merged).":"Not saved: "+clean(r.error.message));return null}
      let ow=null;const same=!mob&&sd&&sd.checked&&vc&&vc.ok;
      if(mob||same){const o=rows.reduce((a,x)=>a+x.cs,0);
        const w=await client.rpc("lwb_ecrs_on_way",{p_truck:t.id,p_mobile:mob||"",p_name:dname||null,p_ordered_cs:o,p_transport:trv});
        if(w.error){dis(false);err("Dispatch saved, but driver not saved: "+clean(w.error.message));return null}
        ow=w.data||{}}
      return {ow,veh:ow?veh:null,cf};
    };
    const cl=$("[data-close]"),op=$("[data-open]");
    if(cl)cl.onclick=async()=>{
      const note=await window.prompt("ECRS Order "+(t.no||"")+" will not come (company did not send it).\nReason (optional):","");
      if(note==null)return;
      const r=await client.rpc("lwb_ecrs_close",{p_truck:t.id,p_close:true,p_note:note});
      if(r.error)return err("Not saved: "+clean(r.error.message));
      close();if(onDone)onDone("close");
    };
    if(op)op.onclick=async()=>{
      const r=await client.rpc("lwb_ecrs_close",{p_truck:t.id,p_close:false,p_note:null});
      if(r.error)return err("Not saved: "+clean(r.error.message));
      close();if(onDone)onDone("open");
    };
    if(window.LWBVeh)LWBVeh.attach($("#pstVeh"));
    setTimeout(()=>{const v=$("#pstVeh");if(v)v.focus()},30);
  }
  /* Update an ECRS order (Mohit, 8 Dec 2026, lwb_ecrs_order_edit_setup.sql): SKU-wise pallets, truck size, reason.
     truck = {id,no,day,cap,rows:[{sku_id,name,pal,cs}]}; skus = [{id,name,ppp}] (SKUs that can be added). */
  function editOrder({client,truck,skus,onDone}){
    css();const t=truck,S=new Map((skus||[]).map(s=>[String(s.id),s]));
    const ppp=r=>{const s=S.get(String(r.sku_id));return s&&num(s.ppp)?num(s.ppp):num(r.pal)?num(r.cs)/num(r.pal):0};
    let rows=(t.rows||[]).map(r=>({sku_id:String(r.sku_id),name:r.name||"",pal:num(r.pal),ppp:ppp(r)}));
    const back=document.createElement("div");back.className="pst-back";
    back.innerHTML=`<div class="pst-pop" role="dialog" aria-modal="true" aria-label="Update ECRS order">
      <div class="pst-h"><h3>✏️ Update ECRS Order ${esc(t.no||"")}<small>Ordered ${esc(dmy(t.day))} · change SKU / pallets</small></h3><button type="button" class="pst-x" data-x aria-label="Close">✕</button></div>
      <div class="pst-b"><div id="peSum" class="pst-same"></div>
        <table class="pst-t"><thead><tr><th>SKU</th><th>Pallets</th><th>CS</th><th></th></tr></thead><tbody id="peRows"></tbody>
          <tfoot><tr><td>Total</td><td id="pePal"></td><td id="peCs"></td><td></td></tr></tfoot></table>
        <div class="pst-f" style="grid-template-columns:2fr 1fr;margin:10px 0 0"><label>+ Add SKU<select id="peAdd"></select></label><label>Truck size (plt)<input id="peCap" type="number" min="1" max="60" value="${num(t.cap)||24}"></label></div>
        <div class="pst-f" style="grid-template-columns:1fr;margin:0"><label>Reason *<input id="peWhy" maxlength="300" placeholder="e.g. company changed the SKU" autocomplete="off"></label></div>
        <p class="pst-hint">Only the ECRS order changes. Stock and accounts do not change (stock comes in only with the purchase bill). Old order is kept in the history.</p>
        <div id="peErr" class="pst-err" hidden></div></div>
      <div class="pst-ft"><button type="button" class="go" data-save>Save changes</button><button type="button" data-x>Cancel</button></div></div>`;
    document.body.appendChild(back);
    const $=q=>back.querySelector(q);
    const draw=()=>{
      $("#peRows").innerHTML=rows.map((r,i)=>`<tr><td>${esc(r.name)}</td><td><input type="number" min="0" step="1" inputmode="numeric" data-p="${i}" value="${r.pal}" aria-label="Pallets ${esc(r.name)}"></td><td data-c="${i}">${fmt(r.pal*r.ppp)}</td><td><button type="button" class="pst-x" style="width:28px;height:28px;font-size:13px" data-rm="${i}" aria-label="Remove ${esc(r.name)}">✕</button></td></tr>`).join("")||'<tr><td colspan="4" style="text-align:center;color:#6b7785">No SKU. Add one below.</td></tr>';
      const used=new Set(rows.map(r=>r.sku_id));
      $("#peAdd").innerHTML='<option value="">Choose SKU…</option>'+[...S.values()].filter(s=>!used.has(String(s.id))).sort((a,b)=>String(a.name).localeCompare(String(b.name))).map(s=>`<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("");
      back.querySelectorAll("input[data-p]").forEach(el=>el.addEventListener("input",()=>{rows[+el.dataset.p].pal=Math.max(0,Math.round(num(el.value)));tot()}));
      back.querySelectorAll("[data-rm]").forEach(b=>b.onclick=()=>{rows.splice(+b.dataset.rm,1);draw()});
      tot()};
    const tot=()=>{rows.forEach((r,i)=>{const c=$('[data-c="'+i+'"]');if(c)c.textContent=fmt(r.pal*r.ppp)});
      const p=rows.reduce((a,r)=>a+r.pal,0),c=rows.reduce((a,r)=>a+r.pal*r.ppp,0),cap=Math.max(1,Math.round(num($("#peCap").value))||24);
      $("#pePal").textContent=fmt(p);$("#peCs").textContent=fmt(c);
      const s=$("#peSum");s.className="pst-same "+(p===cap?"ok":"bad");s.textContent=p===cap?"✓ Truck full: "+fmt(p)+"/"+cap+" pallets · "+fmt(c)+" cs":fmt(p)+"/"+cap+" pallets · "+(p<cap?fmt(cap-p)+" pallet space left":fmt(p-cap)+" pallet too many")+" · "+fmt(c)+" cs"};
    $("#peAdd").addEventListener("change",e=>{const s=S.get(e.target.value);if(!s)return;rows.push({sku_id:String(s.id),name:s.name,pal:0,ppp:num(s.ppp)});draw();const ins=back.querySelectorAll("input[data-p]");if(ins.length)ins[ins.length-1].focus()});
    $("#peCap").addEventListener("input",tot);
    draw();
    const close=()=>{back.remove();document.removeEventListener("keydown",key)};
    const key=e=>{if(e.key==="Escape")close()};document.addEventListener("keydown",key);
    back.querySelectorAll("[data-x]").forEach(b=>b.onclick=close);
    back.addEventListener("click",e=>{if(e.target===back)close()});
    const err=m=>{$("#peErr").hidden=!m;$("#peErr").textContent=m||""};
    $("[data-save]").onclick=async()=>{
      const keep=rows.filter(r=>r.pal>0),why=$("#peWhy").value.trim();
      if(!keep.length)return err("Type pallets for at least one SKU (to remove the whole order, use Delete).");
      if(why.length<3){$("#peWhy").focus();return err("Type the reason for the change.")}
      $("[data-save]").disabled=true;
      const r=await client.rpc("lwb_ecrs_truck_update",{p_truck:t.id,p_rows:keep.map(x=>({sku_id:x.sku_id,name:x.name,pal:x.pal})),p_cap:Math.round(num($("#peCap").value))||null,p_reason:why});
      if(r.error){$("[data-save]").disabled=false;return err(/function|schema cache/i.test(r.error.message)?"Not set up yet (lwb_ecrs_order_edit_setup.sql runs by itself when merged).":"Not saved: "+String(r.error.message).replace(/^.*?ERROR:\s*/,""))}
      close();if(onDone)onDone();
    };
    setTimeout(()=>{const i=back.querySelector("input[data-p]");if(i)i.focus()},30);
  }
  window.LWBPurchaseStage={dispatch,editOrder};
})();
