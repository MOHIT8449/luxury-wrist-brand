/* Grade rates step (Mohit, 23 Dec 2026): when a rate or scheme changes a landing, the same screen asks right below:
   keep the grade rates as they are, or change them now. No reminder comes later (lwb_roi_when_used_setup.sql).
   Used by Edit SKU / SKU Master price form (sku-price.js) and Rate & Scheme (rates.html).
   const st = LWBGradeStep.create(box, {onChange});
   st.draw({later, packs:[{id, name, before, after, mg0(rate), mg1(rate), parties:[{party, rate, roi, grade}],
                           grades:[{code, name, rate, roi}]}]})   // before / after = landing without ROI; mg0 / mg1 = margin at the
                                                                  // old / new landing; roi = ROI ₹ used on that grade (0 = none)
   st.rates() -> [{pack_id, code, rate}]   only the grade rates changed here ([] = keep)
   st.bad()   -> text when a typed rate is not a number above 0, else ""
   st.reset() */
(function(){
  "use strict";
  const n=v=>Number(v)||0,r2=v=>Math.round(+(v*100).toFixed(6))/100,up5=v=>Math.ceil(r2(v)/5)*5;
  const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const rs=v=>n(v).toLocaleString("en-IN",{minimumFractionDigits:v%1?2:0,maximumFractionDigits:2});
  const mt=m=>'<b class="'+(m<0?"neg":m<5?"lo":"ok")+'">'+(m>0?"+":m<0?"−":"")+rs(Math.abs(m))+"</b>";
  const roiTag=v=>v>0?'<i class="gst-roi" title="ROI ₹'+rs(v)+' is used here: margin = rate − (landing − ROI)">ROI</i>':"";
  function css(){
    if(document.getElementById("gstCss"))return;const s=document.createElement("style");s.id="gstCss";
    s.textContent=`.gst{border:1.5px solid #ff6a13;border-radius:10px;background:#fff;margin:12px 0;overflow:hidden;font-size:13.5px;color:#16243b}
.gst-h{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:10px 12px;background:#fff8f3}.gst-h>div:first-child{flex:1 1 220px}.gst-h b{font-size:15px;color:#102947}.gst-h small{display:block;color:#5d728c;font-size:12.5px}
.gst-seg{display:inline-flex;border:1.5px solid #1a4170;border-radius:8px;overflow:hidden}
.gst-seg button{border:0!important;border-radius:0!important;box-shadow:none!important;background:#fff;color:#1a4170;height:34px;min-height:0!important;padding:0 14px;margin:0;font:inherit;font-weight:700;font-size:13px;cursor:pointer;white-space:nowrap}.gst-seg button[aria-pressed=true]{background:#1a4170;color:#fff}
.gst-b{max-height:460px;overflow:auto}.gst-w{padding:7px 12px;background:#fff4e0;color:#8a5a00;font-size:12.5px}
.gst-p{border-top:1px solid #e1e4e7}.gst-p>summary{display:flex;flex-wrap:wrap;gap:2px 10px;align-items:baseline;padding:8px 12px;cursor:pointer}.gst-p>summary b{color:#102947}.gst-p>summary span{color:#5d728c}
.gst-r{display:grid;grid-template-columns:minmax(90px,1.2fr) minmax(120px,1.2fr) minmax(130px,1.4fr);gap:8px;align-items:center;padding:4px 12px;border-top:1px solid #f0f2f5}
.gst-r.h{color:#5d728c;font-size:11.5px;font-weight:700;background:#fafbfc}.gst-r .m{text-align:right;white-space:nowrap}.gst-r .m s{color:#8e9fb4;text-decoration:none}
.gst-r .v{display:flex;align-items:center;gap:6px;font-weight:700}.gst-r .v s{color:#8e9fb4;font-weight:500}
.gst-r input{width:84px;height:32px;min-height:0!important;border:1.5px solid #c3ccd7;border-radius:7px;padding:0 8px;margin:0;font:inherit;font-weight:700;background:#fff}.gst-r input.chg{border-color:#ff6a13!important;background:#fff8f3!important}.gst-r input.bad{border-color:#c62828}
.gst-roi{font-style:normal;margin-left:4px;padding:0 4px;border-radius:6px;background:#13824a;color:#fff;font-size:10px;font-weight:800}
.gst .ok{color:#13824a}.gst .lo{color:#b26b00}.gst .neg{color:#c62828}
.gst-q{padding:6px 12px;border-top:1px solid #f0f2f5}.gst-q button{height:30px;min-height:0!important;margin:0;padding:0 12px;border:1px solid #1a4170;border-radius:7px;background:#fff;color:#1a4170;font:inherit;font-weight:700;font-size:12.5px;cursor:pointer;box-shadow:none}
.gst-pp{border-top:1px solid #f0f2f5;padding:6px 12px;font-size:12.5px;color:#5d728c}.gst-pp summary{cursor:pointer}.gst-pp div{display:flex;gap:10px;padding:3px 0;color:#16243b}.gst-pp div span{flex:1;min-width:0;overflow-wrap:anywhere}
@media(max-width:600px){.gst-seg{width:100%}.gst-seg button{flex:1;padding:0 6px}.gst-r{grid-template-columns:minmax(0,.8fr) 84px minmax(0,1.5fr);gap:6px}.gst-r .m{white-space:normal}.gst-r .v s{display:none}.gst-r input{font-size:16px;width:84px}.gst-b{max-height:none}}`;
    document.head.appendChild(s);
  }
  function create(box,o){
    o=o||{};let D={packs:[]},change=false,ed=new Map(),open=new Map();
    const k=(p,g)=>p.id+"|"+g.code;
    const val=(p,g)=>change&&ed.has(k(p,g))?ed.get(k(p,g)):g.rate==null?"":String(g.rate);
    const okv=v=>v!==""&&Number(v)>0;
    const isCh=(p,g)=>{const v=val(p,g);return change&&ed.has(k(p,g))&&!(v===""&&g.rate==null)&&Number(v)!==Number(g.rate??NaN)};
    const marg=(p,g)=>{const v=val(p,g),old=g.rate==null?null:r2(p.mg0(n(g.rate))+n(g.roi)),nw=okv(v)?r2(p.mg1(Number(v))+n(g.roi)):null;
      return (old==null||old===nw?"":"<s>"+(old>0?"+":old<0?"−":"")+rs(Math.abs(old))+" → </s>")+(nw==null?"—":mt(nw))+(nw==null?"":roiTag(n(g.roi)))};
    function parties(p){
      const L=(p.parties||[]).filter(x=>!x.grade&&!x.asked),A=(p.parties||[]).filter(x=>x.asked),G=(p.parties||[]).filter(x=>x.grade&&n(x.diff));
      return (L.length?'<details class="gst-pp"'+(open.get("pp"+p.id)?" open":"")+' data-k="pp'+esc(p.id)+'"><summary><b>'+L.length+" part"+(L.length===1?"y has its":"ies have their")+' own rate</b> on this pack (Party Rate Offer). It does not change here.</summary>'+
          L.map(x=>{const m=r2(p.mg1(n(x.rate))+n(x.roi));return "<div><span>"+esc(x.party)+"</span><b>₹"+rs(x.rate)+"</b>"+mt(m)+roiTag(n(x.roi))+"</div>"}).join("")+"</details>":"")+
        (A.length?'<div class="gst-pp">'+esc(A.map(x=>x.party+" ₹"+rs(x.rate)).join(", "))+": the approved rate request ends; the party gets the grade rate.</div>":"")+
        (G.length?'<div class="gst-pp">'+esc(G.map(x=>x.party).join(", "))+": the special ± on the grade ends; the party gets the grade rate.</div>":"");
    }
    function row(p,g){
      const v=val(p,g),c=isCh(p,g);
      return '<div class="gst-r"><span><b>'+esc(g.name)+'</b></span><span class="v">'+(change?'<input inputmode="decimal" data-g="'+esc(k(p,g))+'" value="'+esc(v)+'" placeholder="Set rate" aria-label="'+esc(p.name+" "+g.name)+' rate" class="'+(c?"chg":"")+(c&&!okv(v)?" bad":"")+'">'+(g.rate==null?"":"<s>was "+rs(g.rate)+"</s>"):g.rate==null?'<span class="lo">Not set</span>':"₹"+rs(g.rate))+
        '</span><span class="m">'+marg(p,g)+"</span></div>";
    }
    function paint(){
      if(!D.packs.length){box.innerHTML="";return}
      css();const N=D.packs.length,a=document.activeElement,fk=a&&box.contains(a)&&a.dataset.g,sc=box.querySelector(".gst-b"),top=sc?sc.scrollTop:0,pos=fk?a.selectionStart:0;
      box.innerHTML='<div class="gst" role="group" aria-label="Grade rates"><div class="gst-h"><div><b>Grade rates</b><small>'+(N===1?"The landing changes.":"The landing of "+N+" packs changes.")+' Change the grade rates too?</small></div>'+
        '<div class="gst-seg"><button type="button" data-c="0" aria-pressed="'+!change+'">Keep as it is</button><button type="button" data-c="1" aria-pressed="'+change+'">Change grade rates</button></div></div>'+
        (change&&D.later?'<div class="gst-w">'+esc(D.later)+"</div>":"")+
        '<div class="gst-b">'+D.packs.map(p=>{const d=r2(p.after-p.before),op=open.has(p.id)?open.get(p.id):N<=2;
          return '<details class="gst-p"'+(op?" open":"")+' data-k="'+esc(p.id)+'"><summary><b>'+esc(p.name)+"</b><span>Landing ₹"+rs(p.before)+" → <b>₹"+rs(p.after)+'</b></span><b class="'+(d<0?"ok":"neg")+'">'+(d<0?"▼":"▲")+" ₹"+rs(Math.abs(d))+"</b></summary>"+
            '<div class="gst-r h"><span>Grade</span><span>'+(change?"New rate ₹ / case":"Rate ₹ / case")+'</span><span class="m">Margin</span></div>'+p.grades.map(g=>row(p,g)).join("")+
            (change?'<div class="gst-q"><button type="button" data-same="'+esc(p.id)+'">'+(d<0?"Lower":"Raise")+" all by ₹"+rs(Math.abs(d))+" (to the next ₹5)</button></div>":"")+parties(p)+"</details>"}).join("")+"</div></div>";
      const s2=box.querySelector(".gst-b");if(s2)s2.scrollTop=top;
      if(fk){const i=[...box.querySelectorAll("[data-g]")].find(x=>x.dataset.g===fk);if(i){i.focus({preventScroll:true});try{i.setSelectionRange(pos,pos)}catch(e){}}}
    }
    const tell=()=>{if(o.onChange)o.onChange()};
    box.addEventListener("click",e=>{
      const c=e.target.closest("[data-c]"),s=e.target.closest("[data-same]");
      if(c){change=c.dataset.c==="1";paint();tell();return}
      if(s){const p=D.packs.find(x=>String(x.id)===s.dataset.same);if(p)p.grades.forEach(g=>{if(g.rate!=null)ed.set(k(p,g),String(up5(n(g.rate)+p.after-p.before)))});paint();tell()}
    });
    box.addEventListener("input",e=>{const g=e.target.dataset.g;if(!g)return;e.stopPropagation();ed.set(g,e.target.value.trim());paint();tell()});
    box.addEventListener("toggle",e=>{if(e.target.dataset&&e.target.dataset.k)open.set(e.target.dataset.k,e.target.open)},true);
    const each=f=>D.packs.forEach(p=>p.grades.forEach(g=>{if(isCh(p,g))f(p,g,val(p,g))}));
    return {draw(d){D=d||{packs:[]};paint()},
      rates(){const a=[];each((p,g,v)=>{if(okv(v))a.push({pack_id:p.id,code:g.code,rate:r2(Number(v))})});return a},
      bad(){let t="";each((p,g,v)=>{if(!okv(v)&&!t)t=p.name+" · "+g.name+": type a rate above 0."});return t},
      text(){const a=[];each((p,g,v)=>a.push((D.packs.length>1?p.name+" ":"")+g.name+" "+(g.rate==null?"not set":"₹"+rs(g.rate))+" → ₹"+rs(Number(v))));return a},
      reset(){change=false;ed=new Map();open=new Map();D={packs:[]};paint()},get open(){return D.packs.length>0},get change(){return change}};
  }
  window.LWBGradeStep={create};
})();
