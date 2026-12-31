/* LWB compact All Listings calculator: the landing rate of a pack. The list rate stays as it is (margins are set by grade);
   ROI counts only when it is typed; it is saved on the pack. A margin can be tried as an example (Mohit, 31 Dec 2026). */
(function(root){
  "use strict";
  const round=x=>Math.round(+(x*100).toFixed(6))/100;
  const num=x=>Number(x||0);
  const money=x=>"₹"+Number(x).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
  const esc=x=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  // Existing Rate & Scheme free bottle formula inverted for the requested margin (Mohit, 31 Dec 2026):
  // OMS = free bottles x (GR / case - ₹1) - free bottles x (margin / case).
  // The margin may be below 0: a pack sold under its landing.
  // Give the margin (-> list rate) or keep = the list rate that stays (-> margin). ROI blank = not counted.
  function calculate({gr,caseConfig,mepd,mode,oms,qps,wpl,roi,margin,keep}){
    if(roi===""||roi==null)roi=0;
    if(keep!==undefined){
      const f=mode==="bottles"?num(oms)/num(caseConfig):0,base=num(gr)*(1-num(mepd)/100)-num(qps)-num(wpl)-(f?(num(gr)-num(caseConfig))*f:num(oms));
      if(f&&!(num(keep)>0))return {error:"Set the list rate of this pack first: the free bottle landing needs it."};
      margin=num(keep)>0&&Number.isFinite(base)?round((num(keep)-base)/(1+f)):0;
    }
    if(margin===""||margin==null)return {error:"Enter our margin to get the list rate."};
    const vals=[gr,mepd,oms,qps,wpl,roi,margin].map(Number);
    if([gr,mepd,oms,qps,wpl,roi,margin].some(x=>x===""||x==null)||vals.some(x=>!Number.isFinite(x))||[gr,mepd,oms,qps,wpl,roi].some(x=>Number(x)<0)||Number(gr)<=0||Number(mepd)>100||Number(mepd)!==Math.round(Number(mepd)*10000)/10000||
        [oms,qps,wpl,roi,margin].some(x=>Number(x)!==round(Number(x)))||!["cash","bottles"].includes(mode))return {error:"Enter valid pricing values: 0 or more, 2 decimals. Only the margin can be below 0."};
    const D=num(gr),C=num(caseConfig),F=mode==="bottles"?num(oms):0,M=num(margin);
    if(mode==="bottles"&&(!(C>0)||!(F>0)))return {error:"Free bottles and case configuration must be above zero."};
    const E=D*num(mepd)/100,gross=F?(D/C-1)*F:num(oms),marginDeduction=F?M/C*F:0;
    const G=gross-marginDeduction,J=D-E-G-num(qps)-num(wpl),net=J-num(roi);
    // The margin is kept in paise, so a free bottle pack can come 1 paisa off its whole-rupee rate (675 -> 675.01):
    // take the whole rupee when it gives the same margin. Same rule in lwb_listing_calc_apply.
    let rate=round(J+M);const whole=Math.round(rate);
    if(whole!==rate&&Math.abs(whole-rate)<0.011&&round(F?(whole-(D-E-num(qps)-num(wpl)-gross))/(1+F/C):whole-J)===M)rate=whole;
    if(keep!==undefined)rate=num(keep);
    if(G<0||J<0||net<0||(rate<=0&&keep===undefined))return {error:"Support, landing or rate is invalid."};
    return {mepdAmount:round(E),gross:round(gross),marginDeduction:round(marginDeduction),omsAmount:round(G),landing:round(J),withRoi:round(net),bottle:F?round(D/C-1):0,margin:M,listRate:rate,roiRate:round(net+M)};
  }
  const icon='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h2m4 0h2M8 15h2m4 0h2M8 18h2m4 0h2"/></svg>';
  function button(id,name){return '<button type="button" class="lsc-trigger" data-lsc="'+esc(id)+'" aria-label="Calculate '+esc(name)+'" title="Landing calculator">'+icon+'</button>'}
  const gradeIcon='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h8M3 12h8M3 19h8"/><path d="M15 9l3-5 3 5M16.2 7.3h3.6M16 13h3a2 2 0 0 1 0 4h-3zM16 17h3.4a2 2 0 0 1 0 4H16z"/></svg>';
  function gradeButton(id,name){return '<button type="button" class="lsc-trigger lsg-trigger" data-lsg="'+esc(id)+'" aria-label="Rates of '+esc(name)+'" title="List rate, grade rates and history">'+gradeIcon+'</button>'}
  let closeCurrent=null;
  function close(){if(closeCurrent)closeCurrent()}
  // The popup both buttons use: beside the row on a computer, a sheet on a phone; Esc, a click outside or the cross closes it.
  function frame(anchor,label,html){
    const panel=document.createElement("section");let closed=false;const f={panel,busy:false};
    panel.className="lsc-panel";panel.setAttribute("role","dialog");panel.setAttribute("aria-modal","false");panel.setAttribute("aria-label",label);panel.innerHTML=html;document.body.appendChild(panel);
    const place=f.place=()=>{if(closed)return;if(innerWidth<=760){panel.style.left="";panel.style.top="";return}const r=(anchor.closest(".lsc-price")||anchor).getBoundingClientRect(),q=panel.getBoundingClientRect(),w=q.width,h=q.height,z=w/panel.offsetWidth||1;   // z: the page is zoomed on a computer (erp-fit.js)
      let left=Math.max(8,Math.min(r.right+8,innerWidth-w-8));if(r.right+8+w>innerWidth&&r.left-w-8>=8)left=r.left-w-8;
      panel.style.left=left/z+"px";panel.style.top=Math.max(8,Math.min(r.top,innerHeight-h-8))/z+"px";};
    const cleanup=f.close=()=>{if(f.busy||closed)return;f.closed=closed=true;panel.remove();document.removeEventListener("keydown",onKey,true);document.removeEventListener("pointerdown",onOutside,true);window.removeEventListener("resize",place);window.removeEventListener("scroll",place,true);closeCurrent=null;anchor.setAttribute("aria-expanded","false");if(anchor.isConnected)anchor.focus()};
    function onOutside(e){if(!f.busy&&!panel.contains(e.target)&&!anchor.contains(e.target)&&!e.target.closest("[data-lsc],[data-lsg],.lsc-back"))cleanup()}
    function onKey(e){if(e.key==="Escape"){e.preventDefault();e.stopPropagation();cleanup()}}
    closeCurrent=cleanup;panel.querySelector(".lsc-close").onclick=cleanup;document.addEventListener("keydown",onKey,true);document.addEventListener("pointerdown",onOutside,true);
    window.addEventListener("resize",place);window.addEventListener("scroll",place,true);anchor.setAttribute("aria-expanded","true");
    return f;
  }
  const head=(opts,sub)=>'<header><div><b>'+esc(opts.name)+'</b><small>'+esc(sub)+'</small></div>'+(opts.history?'<button class="lsc-hist" type="button" aria-pressed="false">History</button>':"")+'<button class="lsc-close" type="button" aria-label="Close">×</button></header>'+(opts.history?'<div class="lsc-body lsc-log" hidden></div>':"");
  /* What changed from one ledger entry to the next, newest first. entries: [{at, from, by, note, row}] oldest first; labels: [[key, name]] in the order shown. */
  function changes(entries,labels){
    const out=[];let prev=null;const val=(r,k)=>r[k]==null||r[k]===""?(/^(wpl|qps|oms|fb|roi)$/.test(k)?0:null):Number(r[k]);
    for(const e of entries){
      const list=labels.map(([k,name])=>({k,name,old:prev?val(prev,k):null,now:val(e.row,k)})).filter(x=>prev?x.old!==x.now:x.now!=null&&x.now!==0);
      if(list.length)out.unshift({...e,first:!prev,list});prev=e.row;
    }
    return out;
  }
  const amount=(k,v)=>v==null?"—":k==="mepd"?Number(v).toLocaleString("en-IN")+"%":k==="fb"?Number(v).toLocaleString("en-IN"):"₹"+Number(v).toLocaleString("en-IN",{minimumFractionDigits:v%1?2:0,maximumFractionDigits:2});
  function historyTab(f,opts){
    const b=f.panel.querySelector(".lsc-hist");if(!b)return;const log=f.panel.querySelector(".lsc-log"),rest=[...f.panel.children].filter(x=>x.tagName!=="HEADER"&&x!==log);let loaded=false;
    b.onclick=async()=>{
      const on=log.hidden;b.setAttribute("aria-pressed",String(on));log.hidden=!on;rest.forEach(x=>x.hidden=on);log.scrollTop=0;
      if(on&&!loaded){loaded=true;log.innerHTML='<p class="lsc-empty">Loading history…</p>';
        try{const list=await opts.history();
          log.innerHTML=list.map(e=>'<article><div class="lsc-when"><b>'+esc(e.at)+'</b><small>'+esc([e.by,e.from?"from "+e.from:""].filter(Boolean).join(" · "))+'</small></div>'+(e.first?'<small>First saved rates</small>':"")+
            '<dl>'+e.list.map(x=>'<div><dt>'+esc(x.name)+'</dt><dd>'+(e.first?"":'<s>'+amount(x.k,x.old)+'</s><i>→</i>')+'<b class="'+(!e.first&&x.old!=null&&x.now!=null&&x.k!=="mepd"&&x.k!=="fb"?x.now>x.old?"up":"down":"")+'">'+amount(x.k,x.now)+'</b></dd></div>').join("")+'</dl></article>').join("")||'<p class="lsc-empty">No price change saved yet.</p>'}
        catch(e){loaded=false;log.innerHTML='<p class="lsc-error" role="alert">'+esc(e.message||e)+'</p>'}}
      f.place();
    };
  }
  const chev='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  function open(opts){
    close();if(closeCurrent)return;const p=opts.pack,c=opts.calculated,anchor=opts.anchor;
    const initial={gr:num(p.gr),caseConfig:num(p.case_config),mepd:num(c.mp),mode:num(p.free_bottle)>0?"bottles":"cash",
      oms:num(p.free_bottle)>0?num(p.free_bottle):num(p.oms),qps:num(p.qps),wpl:num(p.wpl),roi:num(p.roi)||"",keep:num(p.slab3_rate)};
    const state={...initial},plain=x=>Number(x).toLocaleString("en-IN",{maximumFractionDigits:2});let more=false,trial=false,margin="";
    const input=(key,label,unit,disabled=false)=>'<label class="lsc-row"><span>'+esc(label)+(unit?' <small>'+esc(unit)+'</small>':"")+'</span><input data-lsc-field="'+key+'" value="'+esc(state[key])+'" inputmode="decimal" autocomplete="off" '+(disabled?"disabled":"")+'></label>';
    const f=frame(anchor,"Landing calculator for "+opts.name,head(opts,(opts.category||"No category")+" · "+p.pack_name+" · "+initial.caseConfig+" / CS")+
      '<div class="lsc-body"><div class="lsc-row lsc-static"><span>GR <small>locked</small></span><b>'+money(initial.gr)+'</b></div>'+
      '<label class="lsc-row"><span>MEPD % <small data-lsc-mepd></small></span><input data-lsc-field="mepd" value="'+esc(state.mepd)+'" inputmode="decimal" autocomplete="off"'+(c.scheme?" disabled":"")+'></label>'+
      '<div class="lsc-switch" role="group" aria-label="OMS type"><button type="button" data-lsc-mode="cash">Cash OMS</button><button type="button" data-lsc-mode="bottles">Free bottles</button></div>'+
      input("oms","OMS","")+
      '<div data-lsc-free><button type="button" class="lsc-more" data-lsc-more aria-expanded="false"><span>OMS</span><b data-lsc-out="omsAmount"></b>'+chev+'</button><div class="lsc-detail" data-lsc-detail hidden></div></div>'+
      '<div class="lsc-three">'+[["qps","QPS ₹"],["wpl","WPL ₹"],["roi","ROI ₹"]].map(([k,l])=>'<label><span>'+l+'</span><input data-lsc-field="'+k+'" value="'+esc(state[k])+'" inputmode="decimal" autocomplete="off"'+(k==="roi"?' placeholder="None"':"")+'></label>').join("")+'</div>'+
      '<div class="lsc-rate"><div><small>Landing rate</small><strong data-lsc-out="withRoi"></strong></div><small data-lsc-roi></small></div>'+
      '<button type="button" class="lsc-more" data-lsc-trial aria-expanded="false"><span>Try a margin <small>example, not saved</small></span>'+chev+'</button>'+
      '<div class="lsc-detail" data-lsc-try hidden><label class="lsc-row"><span>Margin ₹</span><input data-lsc-margin inputmode="decimal" autocomplete="off"></label><div class="lsc-row"><span>Rate <small data-lsc-tland></small></span><b data-lsc-trate>—</b></div></div>'+
      '<div class="lsc-error" role="status"></div></div>'+
      '<footer><button class="lsc-apply" type="button">Save</button></footer>'),panel=f.panel,place=f.place;historyTab(f,opts);
    const $=s=>panel.querySelector(s), fields=panel.querySelectorAll("[data-lsc-field]"), apply=$(".lsc-apply"), error=$(".lsc-error");
    function render(){
      const result=calculate(state);
      panel.querySelectorAll("[data-lsc-mode]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.lscMode===state.mode)));
      $("[data-lsc-free]").hidden=state.mode!=="bottles";
      const omsLabel=panel.querySelector('[data-lsc-field="oms"]').parentElement.querySelector("span");omsLabel.textContent=state.mode==="bottles"?"Free bottles / CS":"OMS cash ₹";
      panel.querySelectorAll("[data-lsc-out]").forEach(el=>el.textContent=result.error?"—":money(result[el.dataset.lscOut]));
      $("[data-lsc-mepd]").textContent=(result.error?"":"− "+money(result.mepdAmount))+(c.scheme?" · category scheme":"");
      $("[data-lsc-roi]").textContent=!result.error&&num(state.roi)?"ROI "+money(state.roi)+" counted":"";
      $("[data-lsc-more]").setAttribute("aria-expanded",String(more));$("[data-lsc-detail]").hidden=!more;
      $("[data-lsc-trial]").setAttribute("aria-expanded",String(trial));$("[data-lsc-try]").hidden=!trial;
      const line=(a,b)=>'<div class="lsc-sub"><span>'+esc(a)+'</span><b>'+esc(b)+'</b></div>',C=plain(state.caseConfig),F=plain(num(state.oms));
      $("[data-lsc-detail]").innerHTML=result.error||state.mode!=="bottles"?"":line("One bottle: "+plain(state.gr)+" ÷ "+C+" − ₹1",money(result.bottle))+line("× "+F+" free bottles",money(result.gross))+
        line("− Our margin on them: "+plain(result.margin)+" ÷ "+C+" × "+F,money(result.marginDeduction))+line("OMS",money(result.omsAmount))+'<small>Our margin = list rate '+esc(money(result.listRate))+' − landing.</small>';
      const t=trial&&margin!==""?calculate({...state,keep:undefined,margin}):null;
      $("[data-lsc-trate]").textContent=t&&!t.error?money(t.roiRate):"—";
      $("[data-lsc-tland]").textContent=t&&!t.error?"landing "+money(t.withRoi)+" + margin":"";   // free bottles: the landing moves with the margin
      const changed=["mepd","mode","oms","qps","wpl","roi"].some(k=>k==="mode"?state[k]!==initial[k]:num(state[k])!==num(initial[k]));
      error.textContent=result.error||(!opts.ready?"Database setup pending — preview only.":result.margin<0&&changed?"List rate "+money(result.listRate)+" is below this landing.":"");
      apply.disabled=f.busy||!!result.error||!opts.ready||!changed;place();return result;
    }
    $("[data-lsc-more]").onclick=()=>{more=!more;render()};$("[data-lsc-trial]").onclick=()=>{trial=!trial;render();if(trial)$("[data-lsc-margin]").focus({preventScroll:true})};
    $('[data-lsc-field="oms"]').addEventListener("focus",()=>{if(state.mode==="bottles"&&!more){more=true;render()}});   // tapping the free bottles opens the sum
    $("[data-lsc-margin]").addEventListener("input",e=>{margin=e.target.value.trim();render()});
    fields.forEach(i=>i.addEventListener("input",()=>{state[i.dataset.lscField]=i.value.trim();render()}));
    panel.querySelectorAll("[data-lsc-mode]").forEach(b=>b.addEventListener("click",()=>{if(f.busy||state.mode===b.dataset.lscMode)return;state.mode=b.dataset.lscMode;state.oms=initial.mode===state.mode?initial.oms:"";$('[data-lsc-field="oms"]').value=state.oms;more=false;render()}));
    apply.onclick=async()=>{
      const result=render();if(apply.disabled||result.error)return;
      f.busy=true;apply.disabled=true;apply.textContent="Saving…";fields.forEach(i=>i.disabled=true);
      try{
        const ok=await opts.save(state,result,initial);
        if(ok){f.busy=false;f.close();return}
      }catch(e){error.textContent=e.message||String(e)}
      finally{f.busy=false;if(!f.closed){fields.forEach(i=>i.disabled=i.dataset.lscField==="mepd"&&!!c.scheme);apply.textContent="Save";apply.disabled=false}}
    };
    render();$(".lsc-close").focus({preventScroll:true});return panel;
  }
  /* All selling rates of one pack: list rate, grade rates and order size rates. Our margin or the rate, typing one gives the other.
     opts: list {code, note, rate}, grades [{code, name, rate, roi}], sizes [{code, name, note, rate}] (parties without a grade),
     landing(list rate) -> landing, toRate(margin, roi), toMargin(rate, roi), roi ₹ (0 = the pack has none), canRoi,
     save({rates:[{code, name, old, rate}], roi: [codes] or null}) -> true when saved. */
  function openGrades(opts){
    close();if(closeCurrent)return;
    const row=(g,kind)=>{const was=g.rate>0?Number(g.rate):null;return {...g,kind,was,wasRoi:!!g.roi,roi:!!g.roi,now:was,margin:was==null?"":String(opts.toMargin(was,g.roi)),text:was==null?"":String(was)}};
    const rows=[row({...opts.list,name:"List rate"},"list"),...opts.grades.map(g=>row(g,"grade")),...opts.sizes.map(g=>row(g,"size"))];
    const roiOk=opts.roi>0&&opts.canRoi;
    const line=(g,i)=>'<div class="lsg-row'+(g.kind==="list"?" lsg-base":"")+'" data-lsg-row="'+i+'"><span><b>'+esc(g.name)+'</b>'+(g.kind==="grade"&&roiOk?'<button type="button" class="lsg-roi" data-lsg-roi="'+i+'" title="This grade gets the company ROI: its margin includes it">ROI</button>':g.roi?'<em title="Margin includes the company ROI">+ROI</em>':"")+'<small></small></span>'+
      '<input data-lsg-m="'+i+'" inputmode="decimal" autocomplete="off" aria-label="Margin of '+esc(g.name)+'" value="'+esc(g.margin)+'"><input data-lsg-r="'+i+'" inputmode="decimal" autocomplete="off" aria-label="Rate of '+esc(g.name)+'" value="'+esc(g.text)+'"></div>';
    const part=k=>rows.map((g,i)=>g.kind===k?line(g,i):"").join("");
    const f=frame(opts.anchor,"Rates of "+opts.name,head(opts,(opts.category||"No category")+" · "+opts.pack)+
      '<div class="lsc-body"><div class="lsc-totals"><div class="lsc-row"><span>Landing <small data-lsg-lwas></small></span><b data-lsg-land></b></div>'+(roiOk?'<div class="lsc-row"><span>With eligible ROI</span><b data-lsg-lroi></b></div>':"")+'</div>'+
      '<div class="lsg-row lsg-head"><span>Rate</span><span>Margin ₹</span><span>Rate ₹</span></div>'+part("list")+
      (opts.grades.length?'<div class="lsg-part">Grades</div>'+part("grade"):"")+(opts.sizes.length?'<div class="lsg-part">By order size <small>parties without a grade</small></div>'+part("size"):"")+
      '<small class="lsc-footnote">Only the rates you change here are saved. A party\'s own rate does not change.</small><div class="lsc-error" role="status"></div></div>'+
      '<footer><button class="lsc-apply" type="button">Save rates</button></footer>'),panel=f.panel;
    historyTab(f,opts);
    const error=panel.querySelector(".lsc-error"),apply=panel.querySelector(".lsc-apply"),inputs=panel.querySelectorAll(".lsg-row input,.lsg-roi");
    const parse=(t,min)=>{const v=Number(t);return t.trim()===""||!Number.isFinite(v)||v!==round(v)||(min&&v<=0)?null:v};
    const changed=()=>rows.filter(g=>g.now!=null&&g.now!==g.was),roiMoved=()=>rows.some(g=>g.roi!==g.wasRoi);
    function render(){
      let bad="",low=[];
      rows.forEach((g,i)=>{const el=panel.querySelector('[data-lsg-row="'+i+'"]'),note=el.querySelector("small"),empty=g.text.trim()===""&&g.margin.trim()==="",wrong=g.now==null&&!(empty&&g.was==null),m=g.now==null?null:opts.toMargin(g.now,g.roi),rb=el.querySelector(".lsg-roi");
        if(wrong)bad=bad||g.name+": enter a rate above 0 with at most 2 decimals.";
        if(m!=null&&m<0)low.push(g.name);if(rb)rb.setAttribute("aria-pressed",String(g.roi));
        el.classList.toggle("bad",wrong);el.classList.toggle("low",m!=null&&m<0);el.classList.toggle("moved",!wrong&&g.now!=null&&g.now!==g.was);
        note.textContent=wrong?"":g.now==null?"Not set":g.now!==g.was?(g.was==null?"was not set":"was "+amount("r",g.was)):g.note||"";});
      const l0=opts.landing(rows[0].was||0),l1=rows[0].now==null?l0:opts.landing(rows[0].now),roi=panel.querySelector("[data-lsg-lroi]");
      panel.querySelector("[data-lsg-land]").textContent=money(l1);panel.querySelector("[data-lsg-lwas]").textContent=l1===l0?"":"was "+money(l0)+": free bottles follow the list rate";if(roi)roi.textContent=money(l1-opts.roi);
      error.textContent=bad||(low.length?"Below the landing: "+low.join(", ")+".":"");
      const k=changed().length;apply.disabled=f.busy||!!bad||!(k||roiMoved());apply.textContent=f.busy?"Saving…":k?"Save "+k+" rate"+(k>1?"s":""):roiMoved()?"Save ROI":"Save rates";f.place();
    }
    const margin=(i,g)=>{g.margin=g.now==null?"":String(opts.toMargin(g.now,g.roi));panel.querySelector('[data-lsg-m="'+i+'"]').value=g.margin};
    panel.addEventListener("click",e=>{const b=e.target.closest("[data-lsg-roi]");if(!b||f.busy)return;const i=+b.dataset.lsgRoi;rows[i].roi=!rows[i].roi;margin(i,rows[i]);render()});
    panel.addEventListener("input",e=>{
      const d=e.target.dataset,byM=d.lsgM!=null;if(!byM&&d.lsgR==null)return;const g=rows[+(byM?d.lsgM:d.lsgR)],v=parse(e.target.value,!byM);
      if(byM){g.margin=e.target.value;const r=v==null?null:opts.toRate(v,g.roi);g.now=r>0?r:null;g.text=g.now==null?"":String(g.now);panel.querySelector('[data-lsg-r="'+d.lsgM+'"]').value=g.text}
      else{g.text=e.target.value;g.now=v;margin(d.lsgR,g)}
      render();
    });
    apply.onclick=async()=>{
      if(apply.disabled)return;let fail="";f.busy=true;inputs.forEach(x=>x.disabled=true);render();
      try{if(await opts.save({rates:changed().map(g=>({code:g.code,name:g.name,old:g.was,rate:g.now})),roi:roiMoved()?rows.filter(g=>g.roi).map(g=>g.code):null})){f.busy=false;f.close();return}}catch(e){fail=e.message||String(e)}
      f.busy=false;inputs.forEach(x=>x.disabled=false);render();if(fail)error.textContent=fail;
    };
    render();panel.querySelector(".lsc-close").focus({preventScroll:true});return panel;
  }
  // Rate of a margin on a pack: the whole rupee when it gives the same margin (675, not 675.01), as in calculate().
  function rateFor(base,factor,margin,toMargin){const r=round(base+margin*factor),w=Math.round(r);return w!==r&&Math.abs(w-r)<0.011&&toMargin(w)===toMargin(r)?w:r}
  /* Asked before every save: what changes, and the grade rates in the same step when the landing changes (grade-step.js). -> null (back) or [{code, rate}] */
  function review({title,lines,note,step}){
    return new Promise(done=>{
      const back=document.createElement("div");back.className="lsc-back";
      back.innerHTML='<section class="lsc-sheet" role="dialog" aria-modal="true" aria-label="'+esc(title)+'"><header><b>'+esc(title)+'</b></header><div class="lsc-sheet-body"><dl>'+
        lines.map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd></div>').join("")+'</dl><div data-lsc-step></div><small>'+esc(note)+'</small><div class="lsc-error" role="alert"></div></div>'+
        '<footer><button type="button" class="lsc-cancel">Back</button><button type="button" class="lsc-apply">Save</button></footer></section>';
      document.body.appendChild(back);
      const st=step&&root.LWBGradeStep?root.LWBGradeStep.create(back.querySelector("[data-lsc-step]"),{}):null;if(st)st.draw(step);
      const end=v=>{document.removeEventListener("keydown",key,true);back.remove();done(v)};
      const key=e=>{if(e.key==="Escape"){e.preventDefault();e.stopPropagation();end(null)}};
      document.addEventListener("keydown",key,true);
      back.addEventListener("input",()=>{back.querySelector(".lsc-error").textContent=""},true);
      back.querySelector(".lsc-cancel").onclick=()=>end(null);
      back.querySelector(".lsc-apply").onclick=()=>{const bad=st?st.bad():"";if(bad){back.querySelector(".lsc-error").textContent=bad;return}end(st?st.rates().map(({code,rate})=>({code,rate})):[])};
      back.querySelector(".lsc-apply").focus({preventScroll:true});
    });
  }
  root.LWBListingCalculator={calculate,button,gradeButton,open,openGrades,rateFor,changes,close,review};
  if(typeof module!=="undefined"&&module.exports)module.exports=root.LWBListingCalculator;
})(typeof window!=="undefined"?window:globalThis);
