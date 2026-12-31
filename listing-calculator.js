/* LWB compact All Listings calculator. The list rate is pre-ROI; ROI is an eligible-party preview. */
(function(root){
  "use strict";
  const round=x=>Math.round(+(x*100).toFixed(6))/100;
  const num=x=>Number(x||0);
  const money=x=>"₹"+Number(x).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
  const esc=x=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  // Existing Rate & Scheme free bottle formula inverted for the requested margin.
  // The margin may be below 0: a pack sold under its landing.
  function calculate({gr,caseConfig,mepd,mode,oms,qps,wpl,roi,margin}){
    if(margin===""||margin==null)return {error:"Enter our margin to get the list rate."};
    const vals=[gr,mepd,oms,qps,wpl,roi,margin].map(Number);
    if([gr,mepd,oms,qps,wpl,roi,margin].some(x=>x===""||x==null)||vals.some(x=>!Number.isFinite(x))||[gr,mepd,oms,qps,wpl,roi].some(x=>Number(x)<0)||Number(gr)<=0||Number(mepd)>100||Number(mepd)!==Math.round(Number(mepd)*10000)/10000||
        [oms,qps,wpl,roi,margin].some(x=>Number(x)!==round(Number(x)))||!["cash","bottles"].includes(mode))return {error:"Enter valid pricing values: 0 or more, 2 decimals. Only the margin can be below 0."};
    const D=num(gr),C=num(caseConfig),F=mode==="bottles"?num(oms):0,M=num(margin);
    if(mode==="bottles"&&(!(C>0)||!(F>0)))return {error:"Free bottles and case configuration must be above zero."};
    const E=D*num(mepd)/100,gross=F?D/C*F:num(oms),marginDeduction=F?M/C*F:0;
    const G=gross-marginDeduction,J=D-E-G-num(qps)-num(wpl),net=J-num(roi);
    // The margin is kept in paise, so a free bottle pack can come 1 paisa off its whole-rupee rate (675 -> 675.01):
    // take the whole rupee when it gives the same margin. Same rule in lwb_listing_calc_apply.
    let rate=round(J+M);const whole=Math.round(rate);
    if(whole!==rate&&Math.abs(whole-rate)<0.011&&round(F?(whole-(D-E-num(qps)-num(wpl)-gross))/(1+F/C):whole-J)===M)rate=whole;
    if(G<0||J<0||net<0||rate<=0)return {error:"Support, landing or rate is invalid."};
    return {mepdAmount:round(E),gross:round(gross),marginDeduction:round(marginDeduction),omsAmount:round(G),landing:round(J),withRoi:round(net),listRate:rate,roiRate:round(net+M)};
  }
  const icon='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h2m4 0h2M8 15h2m4 0h2M8 18h2m4 0h2"/></svg>';
  function button(id,name){return '<button type="button" class="lsc-trigger" data-lsc="'+esc(id)+'" aria-label="Calculate '+esc(name)+'" title="Landing calculator">'+icon+'</button>'}
  let closeCurrent=null;
  function close(){if(closeCurrent)closeCurrent()}
  function open(opts){
    close();if(closeCurrent)return;const p=opts.pack,c=opts.calculated,anchor=opts.anchor;
    const initial={gr:num(p.gr),caseConfig:num(p.case_config),mepd:num(c.mp),mode:num(p.free_bottle)>0?"bottles":"cash",
      oms:num(p.free_bottle)>0?num(p.free_bottle):num(p.oms),qps:num(p.qps),wpl:num(p.wpl),roi:num(opts.roi),
      margin:num(p.slab3_rate)>0?c.mg(num(p.slab3_rate)):""};
    const state={...initial};let busy=false,closed=false;
    const panel=document.createElement("section");panel.className="lsc-panel";panel.setAttribute("role","dialog");panel.setAttribute("aria-modal","false");panel.setAttribute("aria-label","Landing calculator");
    const input=(key,label,unit,disabled=false)=>'<label class="lsc-row"><span>'+esc(label)+(unit?' <small>'+esc(unit)+'</small>':"")+'</span><input data-lsc-field="'+key+'" value="'+esc(state[key])+'" inputmode="decimal" autocomplete="off" '+(disabled?"disabled":"")+'></label>';
    panel.innerHTML='<header><div><b>'+esc(opts.name)+'</b><small>'+esc(opts.category||"No category")+' · '+esc(p.pack_name)+' · '+esc(initial.caseConfig)+' / CS</small></div><button class="lsc-close" type="button" aria-label="Close">×</button></header>'+
      '<div class="lsc-body"><div class="lsc-row lsc-static"><span>GR <small>locked</small></span><b>'+money(initial.gr)+'</b></div>'+
      input("mepd","MEPD","%",!!c.scheme)+'<div class="lsc-sub"><span>'+(c.scheme?"Active category scheme":"MEPD deduction")+'</span><b data-lsc-out="mepdAmount"></b></div>'+
      '<div class="lsc-switch" role="group" aria-label="OMS type"><button type="button" data-lsc-mode="cash">Cash OMS</button><button type="button" data-lsc-mode="bottles">Free bottles</button></div>'+
      input("oms","OMS","")+
      '<div data-lsc-free><div class="lsc-sub"><span>Gross bottle value</span><b data-lsc-out="gross"></b></div><div class="lsc-sub"><span>− Margin adjustment</span><b data-lsc-out="marginDeduction"></b></div></div>'+
      '<div class="lsc-row lsc-static"><span>Net OMS</span><b data-lsc-out="omsAmount"></b></div>'+
      input("qps","QPS","₹")+input("wpl","WPL","₹")+input("roi","ROI support","₹")+
      '<div class="lsc-totals"><div class="lsc-row"><span>Landing</span><b data-lsc-out="landing"></b></div><div class="lsc-row"><span>With eligible ROI</span><b data-lsc-out="withRoi"></b></div></div>'+
      input("margin","Our Margin","₹")+
      '<div class="lsc-rate"><div><small>Final List Rate</small><strong data-lsc-out="listRate"></strong></div><div><small>With ROI*</small><b data-lsc-out="roiRate"></b></div></div>'+
      '<small class="lsc-footnote">*Only for eligible party/grade. List rate excludes ROI.</small><div class="lsc-error" role="status"></div></div>'+
      '<footer><button class="lsc-apply" type="button">Apply</button></footer>';
    document.body.appendChild(panel);
    const $=s=>panel.querySelector(s), fields=panel.querySelectorAll("[data-lsc-field]"), apply=$(".lsc-apply"), error=$(".lsc-error");
    const place=()=>{if(closed)return;if(innerWidth<=760){panel.style.left="";panel.style.top="";return}const r=anchor.getBoundingClientRect(),q=panel.getBoundingClientRect(),w=q.width,h=q.height,z=w/panel.offsetWidth||1;   // z: the page is zoomed on a computer (erp-fit.js)
      let left=Math.max(8,Math.min(r.right+8,innerWidth-w-8));if(r.right+8+w>innerWidth&&r.left-w-8>=8)left=r.left-w-8;
      panel.style.left=left/z+"px";panel.style.top=Math.max(8,Math.min(r.top,innerHeight-h-8))/z+"px";};
    function render(){
      const result=calculate(state);
      panel.querySelectorAll("[data-lsc-mode]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.lscMode===state.mode)));
      $("[data-lsc-free]").hidden=state.mode!=="bottles";
      const omsLabel=panel.querySelector('[data-lsc-field="oms"]').parentElement.querySelector("span");omsLabel.textContent=state.mode==="bottles"?"Free bottles / CS":"OMS cash ₹";
      panel.querySelectorAll("[data-lsc-out]").forEach(el=>el.textContent=result.error?"—":money(result[el.dataset.lscOut]));
      error.textContent=result.error||(!opts.ready?"Database setup pending — preview only.":num(state.margin)<0?"List rate is below the landing.":"");
      apply.disabled=busy||!!result.error||!opts.ready;place();return result;
    }
    fields.forEach(i=>i.addEventListener("input",()=>{state[i.dataset.lscField]=i.value.trim();render()}));
    panel.querySelectorAll("[data-lsc-mode]").forEach(b=>b.addEventListener("click",()=>{if(busy||state.mode===b.dataset.lscMode)return;state.mode=b.dataset.lscMode;state.oms=initial.mode===state.mode?initial.oms:"";$('[data-lsc-field="oms"]').value=state.oms;render()}));
    function cleanup(){if(busy||closed)return;closed=true;panel.remove();document.removeEventListener("keydown",onKey,true);document.removeEventListener("pointerdown",onOutside,true);window.removeEventListener("resize",place);window.removeEventListener("scroll",place,true);closeCurrent=null;anchor.setAttribute("aria-expanded","false");if(anchor.isConnected)anchor.focus()}
    function onOutside(e){if(!busy&&!panel.contains(e.target)&&!anchor.contains(e.target)&&!e.target.closest("[data-lsc]"))cleanup()}
    function onKey(e){if(e.key==="Escape"){e.preventDefault();e.stopPropagation();cleanup()}}
    closeCurrent=cleanup;$(".lsc-close").onclick=cleanup;document.addEventListener("keydown",onKey,true);document.addEventListener("pointerdown",onOutside,true);
    window.addEventListener("resize",place);window.addEventListener("scroll",place,true);
    apply.onclick=async()=>{
      const result=render();if(apply.disabled||result.error)return;
      busy=true;apply.disabled=true;apply.textContent="Applying…";fields.forEach(i=>i.disabled=true);
      try{
        const ok=await opts.save(state,result,initial);
        if(ok){busy=false;cleanup();return}
      }catch(e){error.textContent=e.message||String(e)}
      finally{busy=false;if(!closed){fields.forEach(i=>i.disabled=i.dataset.lscField==="mepd"&&!!c.scheme);apply.textContent="Apply";apply.disabled=false}}
    };
    anchor.setAttribute("aria-expanded","true");
    render();$(".lsc-close").focus({preventScroll:true});return panel;
  }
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
  root.LWBListingCalculator={calculate,button,open,close,review};
  if(typeof module!=="undefined"&&module.exports)module.exports=root.LWBListingCalculator;
})(typeof window!=="undefined"?window:globalThis);
