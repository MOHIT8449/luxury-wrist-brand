/* SKU Master > ₹ Price (lwb_pack_terms_setup.sql, Mohit 2 Dec 2026)
   Flipkart-style "Edit price" panel for the price group (Rate & Scheme pack) of one SKU:
   GR, MRP, OMS (Cash-off or Free bottles), MEPD %, ROI, QPS, each valid from a date (and to a date),
   live landing, and an Amazon-style price history (pick the field and the time range).
   The same form is the "Price & Scheme" section of Edit SKU (Mohit, 23 Dec 2026): LWBSkuPrice.section(box, skuRow).
   LWBSkuPrice.init(db) once, then LWBSkuPrice.button(td, skuRow) in each SKU row. */
(function(){
  "use strict";
  let db=null,on=false,packs=new Map(),links=new Map(),terms=[],people={},schemes=[],allSkus=()=>[],S={mepd_pct:0},roiSet={roi:0,skip:new Set()},admin=false,cur=null,roiOn=false;
  const FIELDS=[["landing","Landing"],["gr","GR"],["oms","OMS"],["mepd","MEPD"],["qps","QPS"],["wpl","WPL"],["roi","ROI"],["mrp","MRP"]];
  const RANGES=[["week","Week",7],["month","Month",30],["3m","3 Months",91],["year","Year",365],["all","All",0]];
  const n=v=>{const x=Number(v);return Number.isFinite(x)?x:0};
  const r2=v=>Math.round(v*100)/100;
  const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const key=v=>String(v||"").trim().toUpperCase();
  const money=(v,d)=>v==null||v===""?"—":"₹"+Number(v).toLocaleString("en-IN",{minimumFractionDigits:d??(v%1?2:0),maximumFractionDigits:2});
  const pct=v=>v==null||v===""?"—":trim(v)+"%";
  const trim=v=>String(r2(Number(v)*100)/100);
  const ist=()=>new Date(Date.now()+330*60000).toISOString().slice(0,10);
  const addD=(d,k)=>new Date(Date.parse(d+"T00:00:00Z")+k*864e5).toISOString().slice(0,10);
  const diffD=(a,b)=>Math.round((Date.parse(b+"T00:00:00Z")-Date.parse(a+"T00:00:00Z"))/864e5);
  const dm=d=>new Date(d+"T00:00:00Z").toLocaleDateString("en-IN",{day:"2-digit",month:"short",timeZone:"UTC"});
  const md=d=>new Date(d+"T00:00:00Z").toLocaleDateString("en-US",{month:"short",day:"numeric",timeZone:"UTC"});

  async function init(client,opts){
    db=client;if(opts&&opts.skus)allSkus=opts.skus;if(opts&&opts.admin!=null)admin=!!opts.admin;
    const [p,l,s,t,pp,ms,rs]=await Promise.all([db.from("lwb_rate_packs").select("*"),db.from("lwb_rate_pack_skus").select("sku_key,pack_id"),
      db.from("lwb_rate_settings").select("mepd_pct").eq("id",1).maybeSingle(),
      db.from("lwb_pack_terms").select("*").order("created_at").order("id"),db.rpc("lwb_pack_terms_people"),db.from("lwb_mepd_schemes").select("*"),
      db.from("lwb_party_roi_settings").select("roi_per_case,no_roi_categories").eq("id",1).maybeSingle()]);
    if(p.error||l.error||t.error){on=false;return false}
    packs=new Map((p.data||[]).map(x=>[x.id,x]));links=new Map((l.data||[]).map(x=>[key(x.sku_key),x.pack_id]));
    S={mepd_pct:n(s.data&&s.data.mepd_pct)};roiSet={roi:n(rs.data&&rs.data.roi_per_case),skip:new Set(((rs.data&&rs.data.no_roi_categories)||[]).map(key))};terms=t.data||[];people=pp.error?{}:(pp.data||{});schemes=(ms&&ms.data)||[];
    on=true;return true;
  }
  async function reload(){const id=cur&&cur.pack.id;await init(db);if(id&&cur){cur.pack=packs.get(id);}}

  // Same landing as Rate & Scheme (rates.html calcLanding): free bottles are worth the bottle landing.
  // Always without ROI (Mohit, 23 Dec 2026): the company gives ROI only when it is used on a party, so it comes off there, once.
  const BTL_FROM="2026-12-31";   // from this day a free bottle is worth the bottle rate less ₹1 (Mohit); older days keep the old sum
  function landing(v,pack,day){
    const C=n(pack.case_config),D=n(v.gr),H=n(v.qps)+n(v.wpl),E=D*n(v.mepd==null?S.mepd_pct:v.mepd)/100;
    if(v.mode==="bottles"&&n(v.oms)>0&&C){const F=n(v.oms),Q=(D/C-(day&&day<BTL_FROM?0:1))*F,base=D-E-H-Q,P=n(pack.slab3_rate),mg=x=>r2((x-base)/(1+F/C)),O=mg(P),G=Q-(O/C)*F;return {J:r2(D-E-G-H),G:r2(G),E:r2(E),mg}}
    const G=n(v.oms),J=D-E-G-H;return {J:r2(J),G:r2(G),E:r2(E),mg:x=>r2(x-J)};
  }
  // ROI ₹ / case the company gives on this pack when it is used: the pack's own ROI (0 = none), else the Company ROI of Rate & Scheme,
  // none for a "No ROI" category (landing-list.js roiOf).
  function roiFor(v,pack){
    const mine=new Set(skusOf(pack));
    return LWBLandingList.roiOf({roi:v},allSkus().filter(x=>mine.has(key(x.sku_name))).map(x=>x.category),roiSet);
  }
  const skusOf=pack=>[...links].filter(([,id])=>id===pack.id).map(([k])=>k);
  // A category MEPD scheme running today wins over the pack MEPD %, as in Rate & Scheme (rates.html packScheme).
  function schemeOf(pack){
    if(!window.LWBMepd||!schemes.length)return null;
    const mine=new Set(skusOf(pack));let best=null;
    for(const x of allSkus())if(mine.has(key(x.sku_name))){const s=LWBMepd.find(schemes,x.category);if(s&&(!best||String(s.created_at)>String(best.created_at)))best=s}
    return best;
  }
  const landNow=(v,pack)=>{const s=schemeOf(pack);return landing(s?{...v,mepd:n(s.mepd_pct)}:v,pack)};
  const packOf=item=>{const id=links.get(key(item.sku_name));return id?packs.get(id):null};
  function nowVals(pack){
    const fb=n(pack.free_bottle)>0;
    return {gr:n(pack.gr),mrp:pack.mrp,mode:fb?"bottles":"cash",oms:fb?n(pack.free_bottle):pack.oms,mepd:pack.mepd_pct,roi:pack.roi,qps:n(pack.qps),wpl:n(pack.wpl)};
  }

  function button(td,item){
    if(!on)return;const pack=packOf(item);if(!pack)return;
    const b=document.createElement("button");b.type="button";b.className="secondary sp-btn";
    b.innerHTML="₹ "+esc(money(landNow(nowVals(pack),pack).J,2).slice(1));b.title="Price, OMS, MEPD, QPS, ROI and price history";
    b.addEventListener("click",()=>open(item));td.appendChild(b);
  }

  /* ---------- history: value of a field on a day ---------- */
  function cover(pid,f,d){let best=null;for(const t of terms){if(t.pack_id!==pid||t.field!==f||t.valid_from>d||(t.valid_to&&t.valid_to<d))continue;if(!best||t.created_at>best.created_at||(t.created_at===best.created_at&&t.id>best.id))best=t}return best}
  function valueOn(pid,f,d){
    const t=cover(pid,f,d);if(t)return {t,v:n(t.value),mode:t.mode};
    const past=terms.filter(x=>x.pack_id===pid&&x.field===f&&x.valid_from<=d);
    if(f==="qps"||f==="wpl")return {t:null,v:0,none:past.length>0};
    if(!past.length)return null;
    const last=past.reduce((a,b)=>(b.created_at>a.created_at||(b.created_at===a.created_at&&b.id>a.id))?b:a);
    return {t:null,v:n(last.value),mode:last.mode,ended:true,last};
  }
  function dayVals(pack,d){
    const o={},F=["gr","mrp","oms","mepd","roi","qps","wpl"];
    for(const f of F)o[f]=valueOn(pack.id,f,d);
    const v={gr:o.gr?o.gr.v:n(pack.gr),mrp:o.mrp?o.mrp.v:null,mode:o.oms?o.oms.mode:"cash",oms:o.oms?o.oms.v:null,mepd:o.mepd?o.mepd.v:null,roi:o.roi?o.roi.v:null,qps:o.qps?o.qps.v:0,wpl:o.wpl?o.wpl.v:0};
    const L=landing(v,pack,d);return {o,v,L,omsGap:!!(o.oms&&o.oms.ended)||!o.oms};
  }
  function rangeDays(pack,rk){
    const today=ist(),pts=terms.filter(t=>t.pack_id===pack.id);
    let end=today;for(const t of pts){const e=t.valid_to||t.valid_from;if(e>end)end=e}
    if(diffD(today,end)>62)end=addD(today,62);
    const R=RANGES.find(x=>x[0]===rk)||RANGES[2];
    let start=R[2]?addD(today,-R[2]+1):pts.reduce((a,t)=>t.valid_from<a?t.valid_from:a,today);
    if(diffD(start,end)>800)start=addD(end,-800);
    const days=[];for(let d=start;d<=end;d=addD(d,1))days.push(d);return {days,today};
  }
  function periods(pack,days){
    const out=[];let p=null;
    for(const d of days){const x=dayVals(pack,d),k=["gr","mrp","oms","mepd","roi","qps","wpl"].map(f=>x.o[f]?(x.o[f].t?x.o[f].t.id:"e"+(x.o[f].ended?1:0)):"-").join("|")+(x.omsGap?"g":"");
      if(p&&p.k===k){p.to=d;p.n++}else{p={k,from:d,to:d,n:1,x};out.push(p)}}
    return out;
  }

  /* ---------- panel ---------- */
  function open(item){
    const pack=packOf(item);if(!pack)return;
    const skusIn=skusOf(pack);
    let w=document.getElementById("spx");if(w)w.remove();
    w=document.createElement("div");w.id="spx";w.className="spx";w.setAttribute("role","dialog");w.setAttribute("aria-modal","true");
    w.innerHTML='<div class="spd"><div class="sph"><div class="spt"><b id="spName"></b><small id="spSub"></small></div><button type="button" id="spSave" disabled>Save</button><button type="button" class="secondary" id="spX" aria-label="Close">✕</button></div>'+
      '<div class="spb"><div class="spf"><div id="spForm"></div><div id="spStep"></div></div><div class="sps" id="spSum"></div></div><div class="sphist" id="spHist"></div></div>';
    document.body.appendChild(w);document.body.style.overflow="hidden";cur={item,pack,root:w,field:"landing",range:"3m"};
    w.querySelector("#spName").textContent=item.sku_name;
    w.querySelector("#spSub").textContent="Price group "+pack.pack_name+" · "+n(pack.case_config)+" bottles / case · applies to "+skusIn.length+" SKU"+(skusIn.length===1?"":"s")+(skusIn.length>1?" ("+skusIn.slice(0,4).join(", ")+(skusIn.length>4?"…":"")+")":"");
    const close=()=>{w.remove();document.body.style.overflow=""};
    w.querySelector("#spX").onclick=close;w.addEventListener("click",e=>{if(e.target===w)close()});
    document.addEventListener("keydown",function k(e){if(e.key==="Escape"&&document.getElementById("spx")){close();document.removeEventListener("keydown",k)}});
    drawForm();drawHist();
    w.querySelector("#spSave").onclick=save;
  }
  function since(pid,f){const t=cover(pid,f,ist());if(!t)return "";return (t.source==="opening"?"":"since "+dm(t.valid_from))+(t.valid_to?" till "+dm(t.valid_to):"")}
  function drawForm(){
    const {pack}=cur,v=nowVals(pack),today=cur.today=ist(),pid=pack.id,sch=schemeOf(pack);
    const row=(f,label,val,unit,opt)=>{opt=opt||{};const al=opt.al||label.replace(/<[^>]+>/g,"");
      return '<div class="spr" data-f="'+f+'"><label for="sp_'+f+'">'+label+'</label><div class="spin"><input id="sp_'+f+'" inputmode="decimal" value="'+esc(val??"")+'" placeholder="'+esc(opt.ph||"")+'"><span>'+unit+'</span></div>'+
        '<div class="spdt"><input type="date" id="sp_'+f+'_from" value="'+today+'" aria-label="'+esc(al)+' from">'+(opt.to?'<span>to</span><input type="date" id="sp_'+f+'_to" aria-label="'+esc(al)+' to">':'')+'</div>'+
        '<small class="spw">'+(opt.now||"")+'</small></div>'};
    const omsNow=v.mode==="bottles"?trim(v.oms)+" free bottle"+(n(v.oms)===1?"":"s"):money(v.oms);
    const end=f=>{const x=valueOn(pid,f,today);return x&&x.ended?' <b class="spend">ended '+dm(x.last.valid_to)+'</b>':""};
    cur.mode=v.mode;
    el("spForm").innerHTML=
      '<div class="spsec">Price</div>'+
      row("gr","GR / case *",v.gr,"₹",{now:"Now <b>"+money(v.gr)+"</b> "+since(pid,"gr")+end("gr")})+
      row("mrp","MRP / bottle",v.mrp,"₹",{ph:"e.g. 40",now:"Now <b>"+money(v.mrp)+"</b> "+since(pid,"mrp")})+
      '<div class="spsec">OMS <span class="spbadge">company support</span></div>'+
      '<div class="spr"><label>OMS type</label><div class="spseg" id="spMode"><button type="button" data-m="cash">Cash-off</button><button type="button" data-m="bottles">Free bottles</button></div></div>'+
      row("oms",'<span id="spOmsLab">Cash-off / case</span>',v.oms,'<span id="spOmsUnit">₹</span>',{to:true,al:"OMS",now:"Now <b>"+omsNow+"</b> "+since(pid,"oms")+end("oms")})+
      '<div class="spcalc" id="spCalc"></div>'+
      '<div class="spsec">MEPD · ROI · QPS</div>'+
      row("mepd","MEPD %",v.mepd,"%",{to:true,ph:"main "+trim(S.mepd_pct),now:"Now <b>"+(v.mepd==null?"main "+pct(S.mepd_pct):pct(v.mepd))+"</b> "+since(pid,"mepd")+end("mepd")+(sch?' <b class="spend">category scheme '+pct(sch.mepd_pct)+' till '+dm(sch.valid_to)+' wins</b>':"")})+
      row("roi","ROI / case",v.roi,"₹",{ph:"company "+trim(roiFor(null,pack)),now:"Now <b>"+(v.roi==null?(roiFor(null,pack)?"company ROI "+money(roiFor(null,pack)):"no ROI"):n(v.roi)?money(v.roi):"no ROI")+"</b> "+since(pid,"roi")+" · used only on a party / grade marked ROI · 0 = none"})+
      row("qps","QPS / case",v.qps||"","₹",{to:true,ph:"0",now:"Now <b>"+(n(v.qps)?money(v.qps):"no QPS")+"</b> "+(n(v.qps)?since(pid,"qps"):"")})+
      row("wpl","WPL / case",v.wpl||"","₹",{to:true,ph:"0",now:"Now <b>"+(n(v.wpl)?money(v.wpl):"no WPL")+"</b> "+(n(v.wpl)?since(pid,"wpl"):"")})+
      '<div class="spr"><label for="spNote">Note</label><input id="spNote" maxlength="200" placeholder="Circular no. / who informed (optional)" class="spnote"></div>'+
      '<small class="spfoot">A category MEPD scheme on Rate &amp; Scheme wins over the pack MEPD %. A value with a "to" date stops on that date: QPS / WPL then become 0; OMS keeps the last value and shows "enter OMS".</small>';
    const f=el("spForm");
    f.oninput=e=>{const r=e.target.closest(".spr");if(r&&r.dataset.f)sum()};
    f.querySelector("#spMode").addEventListener("click",e=>{const b=e.target.closest("[data-m]");if(!b)return;if(b.dataset.m!==cur.mode){cur.mode=b.dataset.m;const o=nowVals(cur.pack);el("sp_oms").value=o.mode===cur.mode?o.oms??"":""}modeUi();sum()});
    modeUi();sum();
    el("spSum").onchange=e=>{if(e.target.id==="spRoi"){roiOn=e.target.checked;sum();el("spRoi").focus()}};
  }
  const el=id=>cur&&cur.root?cur.root.querySelector("#"+id):null;   // only one form is on the page at a time
  function modeUi(){
    el("spMode").querySelectorAll("[data-m]").forEach(b=>b.classList.toggle("on",b.dataset.m===cur.mode));
    el("spOmsLab").textContent=cur.mode==="bottles"?"Free bottles / case":"Cash-off / case";el("spOmsUnit").textContent=cur.mode==="bottles"?"btl":"₹";
  }
  function formVals(){
    const v=nowVals(cur.pack),g=f=>{const x=el("sp_"+f).value.trim();return x===""?null:Number(x)};
    const o={gr:g("gr"),mrp:g("mrp"),mode:cur.mode,oms:g("oms"),mepd:g("mepd"),roi:g("roi"),qps:g("qps"),wpl:g("wpl")};
    if(o.gr==null)o.gr=v.gr;if(o.qps==null)o.qps=0;if(o.wpl==null)o.wpl=0;return o;
  }
  // Fields that will be saved: another value (or OMS type), or a date range given for the same value.
  function changed(){
    const v=nowVals(cur.pack);
    return ["gr","mrp","oms","mepd","roi","qps","wpl"].filter(f=>{
      const x=el("sp_"+f).value.trim(),b=v[f],has=!(b==null||b===""||((f==="qps"||f==="wpl")&&!n(b)));
      if(x==="")return has;
      if((el("sp_"+f+"_to")&&el("sp_"+f+"_to").value)||el("sp_"+f+"_from").value!==cur.today)return true;
      return (f==="qps"||f==="wpl")&&!has?Number(x)!==0:!has||Number(x)!==n(b)||(f==="oms"&&cur.mode!==v.mode);
    });
  }
  function sum(){
    const pack=cur.pack,sch=schemeOf(pack),old=landNow(nowVals(pack),pack),nv=formVals(),L=landNow(nv,pack),ch=changed(),d=r2(L.J-old.J),P=n(pack.slab3_rate),m=r2(P-L.J);
    el("spCalc").innerHTML=cur.mode==="bottles"?'<b>Free bottles:</b> '+trim(nv.oms||0)+' × (bottle rate − ₹1 − our margin per bottle) = <b>'+money(L.G,2)+'</b> / case off the landing.':'<b>Cash-off:</b> '+money(nv.oms||0)+' comes straight off the landing.';
    el("spSum").innerHTML='<div class="spk"><small>LANDING / CASE</small><b>'+money(L.J,2)+'</b>'+(d?'<span class="'+(d<0?"dn":"up")+'">'+(d<0?"▼":"▲")+" "+money(Math.abs(d),2)+' vs now</span>':'<span class="mu">no change</span>')+'</div>'+
      '<div class="spl"><div><span>GR</span><b>'+money(nv.gr,2)+'</b></div><div><span>− MEPD '+pct(sch?sch.mepd_pct:nv.mepd==null?S.mepd_pct:nv.mepd)+'</span><b>'+money(L.E,2)+'</b></div><div><span>− OMS'+(cur.mode==="bottles"?" ("+trim(nv.oms||0)+" btl)":"")+'</span><b>'+money(L.G,2)+'</b></div>'+
      '<div><span>− QPS</span><b>'+money(nv.qps,2)+'</b></div><div><span>− WPL</span><b>'+money(nv.wpl,2)+'</b></div><div class="t"><span>Landing</span><b>'+money(L.J,2)+'</b></div></div>'+
      (P?'<div class="spm">Base rate <b>'+money(P)+'</b> · margin <b class="'+(m<0?"dn":m<5?"lo":"up")+'">'+sg(m)+'</b></div>':"")+roiBox(L,nv,pack,P);
    drawStep(old,L,ch);
    el("spSave").disabled=!ch.length;
    el("spSave").textContent=ch.length?"Save "+ch.length+" change"+(ch.length>1?"s":""):cur.inline?"Save price & scheme":"Save";
    cur.root.querySelectorAll(".spr[data-f]").forEach(r=>r.classList.toggle("chg",ch.includes(r.dataset.f)));
  }
  const sg=m=>(m>0?"+":"")+money(m,2).replace("₹-","−₹");
  // Admin: landing without and with ROI, and the difference, with an ON / OFF switch. A view only; nothing is saved.
  function roiBox(L,nv,pack,P){
    if(!admin)return "";const r=roiFor(nv.roi,pack);
    return LWBLandingList.roiBox({id:"spRoi",land:L.J,roi:r,on:roiOn,mg:P?L.mg(P):null});
  }
  /* Grade rates step (grade-step.js): opens right below as soon as a typed value changes the landing. */
  async function loadGrades(me){
    const id=me.pack.id,[s,r,ro,pr]=await Promise.all([db.from("lwb_rate_slabs").select("*").order("sort_no"),db.from("lwb_rate_slab_rates").select("pack_id,code,rate").eq("pack_id",id),
      db.from("lwb_rate_slab_roi").select("pack_id,code").eq("pack_id",id),db.rpc("lwb_pack_party_rates",{p_packs:[id]})]);
    if(s.error||r.error)return {error:true};
    const own=new Map((r.data||[]).map(x=>[x.code,x.rate])),tick=new Set((ro.data||[]).map(x=>x.code));
    return {parties:pr.error?[]:(pr.data||[]),list:(s.data||[]).filter(x=>x.active!==false&&!x.is_base&&(x.kind==="grade"||x.kind==="focus")).map(x=>({code:x.code,name:x.name,rate:own.has(x.code)?Number(own.get(x.code)):null,tick:tick.has(x.code)}))};
  }
  async function drawStep(old,L,ch){
    const me=cur,box=el("spStep");if(!box||!window.LWBGradeStep)return;
    if(!me.step)me.step=LWBGradeStep.create(box,{});
    if(old.J===L.J){me.step.draw({packs:[]});return}
    if(!me.grades)me.grades=loadGrades(me);
    const g=await me.grades;
    if(cur!==me||!me.root.isConnected)return;
    // Typed again while the grades were loading: draw today's figures.
    const v=nowVals(me.pack),nv=formVals(),a=landNow(v,me.pack),b=landNow(nv,me.pack);
    if(a.J===b.J||g.error||!g.list.length){me.step.draw({packs:[]});return}
    const from=changed().map(f=>el("sp_"+f+"_from").value).filter(d=>d>me.today).sort()[0],roi=roiFor(nv.roi,me.pack);
    me.step.draw({later:from?"Grade rates have no start date: a grade rate changed here is used from today, not from "+dm(from)+".":"",
      packs:[{id:me.pack.id,name:me.pack.pack_name,before:a.J,after:b.J,mg0:a.mg,mg1:b.mg,parties:g.parties,grades:g.list.map(x=>({code:x.code,name:x.name,rate:x.rate,roi:x.tick?roi:0}))}]});
  }
  const LBL={gr:"GR",mrp:"MRP",oms:"OMS",mepd:"MEPD",roi:"ROI",qps:"QPS",wpl:"WPL"};
  const valTxt=(f,v,mode)=>f==="oms"&&mode==="bottles"?trim(v)+" free bottle"+(n(v)===1?"":"s"):f==="mepd"?pct(v):money(v);
  function oldTxt(f){const v=nowVals(cur.pack);
    if(f==="roi"&&v.roi==null)return "company "+money(roiFor(null,cur.pack));if(f==="mepd"&&v.mepd==null)return "main "+pct(S.mepd_pct);
    return v[f]==null||v[f]===""?"not set":valTxt(f,v[f],v.mode)}
  // What is changed, for which SKUs, and the landing before and after: asked before every save.
  function askText(list){
    const pack=cur.pack,now=nowVals(pack),next={...now},t=cur.today,sk=skusOf(pack);
    for(const x of list)if(x.from<=t&&(!x.to||x.to>=t)){next[x.field]=x.value;if(x.field==="oms")next.mode=x.mode}
    const a=landNow(now,pack).J,b=landNow(next,pack).J,all=landNow(formVals(),pack).J;
    return "Save price & scheme of "+pack.pack_name+"?\n\n"+
      list.map(x=>LBL[x.field]+": "+oldTxt(x.field)+" → "+valTxt(x.field,x.value,x.mode)+" from "+dm(x.from)+(x.to?" to "+dm(x.to):"")).join("\n")+
      "\nLanding today: "+money(a,2)+(a===b?" (no change)":" → "+money(b,2))+(all!==b?"\nLanding when every change is on: "+money(all,2):"")+
      "\n\nChanges "+sk.length+" SKU"+(sk.length===1?"":"s")+": "+sk.join(", ")+
      (cur.step&&cur.step.rates().length?"\n\nGrade rates change now:\n"+cur.step.text().join("\n")+"\nList rate stays the same.":"\n\nList rate and grade rates stay the same.");
  }
  // true = saved (or nothing to save), false = stopped
  async function save(){
    if(!cur||cur.busy)return false;
    const list=[],note=el("spNote").value.trim();
    for(const f of changed()){
      const v=el("sp_"+f).value.trim(),from=el("sp_"+f+"_from").value,to=el("sp_"+f+"_to")?el("sp_"+f+"_to").value:"";
      if(v===""||isNaN(+v)||+v<0){await say("Enter a number for "+LBL[f]+"."+(f==="roi"||f==="qps"?" Type 0 for no "+LBL[f]+".":""));return false}
      if(!from){await say("Enter the From date for "+LBL[f]+".");return false}
      if(to&&to<from){await say(LBL[f]+": the To date is before the From date.");return false}
      list.push({field:f,mode:f==="oms"?cur.mode:null,value:+v,from,to:to||null,note});
    }
    if(!list.length)return true;
    const bad=cur.step?cur.step.bad():"";if(bad){await say(bad);return false}
    const me=cur,rates=me.step?me.step.rates():[];me.busy=true;
    try{
      if(!await ask(askText(list)))return false;
      const b=el("spSave");b.disabled=true;b.textContent="Saving…";
      const {error}=rates.length?await db.rpc("lwb_pack_terms_save_grades",{p_pack:me.pack.id,p_terms:list,p_rates:rates}):await db.rpc("lwb_pack_terms_save",{p_pack:me.pack.id,p_terms:list});
      if(error){await say("Not saved: "+error.message);sum();return false}
      if(me.step)me.step.reset();me.grades=null;
      if(window.LWBEmbed&&LWBEmbed.touched)LWBEmbed.touched();   // All Listings reloads when this popup closes
      await reload();if(cur===me&&me.root.isConnected){drawForm();drawHist();if(me.inline)drawSell();
        // PO profit reads the landing kept per SKU (as after every Rate & Scheme save).
        try{await db.rpc("lwb_pack_limits_sync",{p:[{pack_id:me.pack.id,landing:landNow(nowVals(me.pack),me.pack).J}]})}catch(e){}}
      if(window.ERPShell&&ERPShell.toast)ERPShell.toast(rates.length?"Saved. Landing and "+rates.length+" grade rate"+(rates.length>1?"s":"")+" updated.":"Saved. Landing and history updated.");
      if(typeof window.LWBSkuPriceSaved==="function")window.LWBSkuPriceSaved();
      return true;
    }finally{me.busy=false}
  }
  const ask=m=>window.ERPShell&&ERPShell.confirm?ERPShell.confirm(m,{ok:"Save"}):Promise.resolve(confirm(m));
  const say=m=>window.ERPShell&&ERPShell.alert?ERPShell.alert(m):Promise.resolve(alert(m));

  function drawHist(){
    const {pack}=cur,{days,today}=rangeDays(pack,cur.range),f=cur.field;
    const series=days.map(d=>{const x=dayVals(pack,d);let y=null,lab="";
      if(f==="landing")y=x.omsGap&&!x.o.oms?null:x.L.J;
      else if(f==="oms"){if(x.o.oms){y=x.o.oms.mode==="bottles"?x.L.G:x.o.oms.v;lab=x.o.oms.mode==="bottles"?trim(x.o.oms.v)+" btl":""}}
      else if(f==="mepd")y=x.o.mepd?x.o.mepd.v:S.mepd_pct;else if(f==="roi")y=x.o.roi?x.o.roi.v:roiFor(null,pack);else y=x.o[f]?x.o[f].v:null;
      return {d,y,lab,gap:f==="oms"&&x.omsGap}});
    const ys=series.filter(s=>s.y!=null).map(s=>s.y);
    const pastYs=series.filter(s=>s.y!=null&&s.d<=today).map(s=>s.y);
    let changes=0;for(let i=1;i<series.length;i++)if(series[i].y!==series[i-1].y&&series[i].y!=null&&series[i-1].y!=null)changes++;
    const fmt=v=>v==null?"—":f==="mepd"?pct(v):money(v,v%1?2:0);
    const nv=dayVals(pack,today);
    const nowRows=[["oms","OMS",nv.o.oms?(nv.o.oms.mode==="bottles"?trim(nv.o.oms.v)+" btl":"Cash "+money(nv.o.oms.v)):"—"],["landing","Landing",money(nv.L.J,2)],["gr","GR",money(nv.v.gr)],["mepd","MEPD",pct(nv.v.mepd==null?S.mepd_pct:nv.v.mepd)],["qps","QPS",n(nv.v.qps)?money(nv.v.qps):"—"],["wpl","WPL",n(nv.v.wpl)?money(nv.v.wpl):"—"],["roi","ROI",money(roiFor(nv.v.roi,pack))],["mrp","MRP",money(nv.v.mrp)]];
    nowRows.sort((a,b)=>(b[0]===f)-(a[0]===f));
    const lab=FIELDS.find(x=>x[0]===f)[1],rl=RANGES.find(x=>x[0]===cur.range)[1];
    const last=terms.filter(t=>t.pack_id===pack.id&&(f==="landing"||t.field===f)).slice(-1)[0];
    el("spHist").innerHTML='<div class="sphh"><b>Price history</b><div class="spseg2" id="spFld">'+FIELDS.map(([k,l])=>'<button type="button" data-k="'+k+'"'+(k===f?' class="on"':'')+'>'+l+'</button>').join("")+'</div><span class="grow"></span>'+
      '<div class="spseg2" id="spRng">'+RANGES.map(([k,l])=>'<button type="button" data-k="'+k+'"'+(k===cur.range?' class="on"':'')+'>'+l+'</button>').join("")+'</div></div>'+
      '<div class="spgrid"><div class="spchart">'+chart(series,today,fmt)+'<small>'+(last?"Latest "+(f==="landing"?"entry":lab+" entry")+" "+dm(last.valid_from)+" by "+esc(people[last.created_by]||"Rate & Scheme"):"No change saved yet")+(f==="oms"?" · free bottles shown as ₹ per case":"")+'</small></div>'+
      '<div class="spnow"><div class="nh">NOW · '+dm(today)+'</div>'+nowRows.map(([k,l,v])=>'<div class="nr'+(k===f?" on":"")+'"><i></i>'+l+'<b>'+v+'</b></div>').join("")+
      '<div class="nh" style="margin-top:6px">'+lab.toUpperCase()+' · '+rl.toUpperCase()+'</div><div class="nr"><i></i>Highest<b>'+fmt(ys.length?Math.max(...ys):null)+'</b></div><div class="nr"><i></i>Lowest<b>'+fmt(pastYs.length?Math.min(...pastYs):null)+'</b></div><div class="nr"><i></i>Changes<b>'+changes+'</b></div></div></div>'+
      periodTable(pack,days,today);
    el("spFld").onclick=e=>{const b=e.target.closest("[data-k]");if(b){cur.field=b.dataset.k;drawHist()}};
    el("spRng").onclick=e=>{const b=e.target.closest("[data-k]");if(b){cur.range=b.dataset.k;drawHist()}};
  }
  function chart(series,today,fmt){
    const ph=window.innerWidth<700,W=ph?420:1000,H=ph?220:250,L=ph?44:58,R=ph?8:14,T=16,B=28,N=series.length;
    const ys=series.filter(s=>s.y!=null).map(s=>s.y);
    if(!ys.length)return '<div class="spempty">No value saved for this yet.</div>';
    let lo=Math.min(...ys),hi=Math.max(...ys);if(lo===hi){lo-=Math.max(1,Math.abs(lo)*.1);hi+=Math.max(1,Math.abs(hi)*.1)}
    const raw=(hi-lo)/4,mag=Math.pow(10,Math.floor(Math.log10(raw))),nice=[1,2,2.5,5,10].map(k=>k*mag).find(k=>k>=raw)||raw;
    lo=Math.floor(lo/nice)*nice;hi=Math.ceil(hi/nice)*nice;if(hi-lo<nice*2)hi=lo+nice*2;
    const X=i=>L+(W-L-R)*i/Math.max(1,N),Y=v=>T+(H-T-B)*(hi-v)/(hi-lo);
    const cnt=Math.round((hi-lo)/nice),grid=[...Array(cnt+1).keys()].map(k=>{const v=lo+nice*k;return '<line x1="'+L+'" x2="'+(W-R)+'" y1="'+Y(v).toFixed(1)+'" y2="'+Y(v).toFixed(1)+'" stroke="#ebedef"/><text x="'+(L-8)+'" y="'+(Y(v)+4).toFixed(1)+'" text-anchor="end" font-size="11" fill="#5d728c">'+esc(fmt(r2(v)))+'</text>'}).join("");
    const tk=Math.max(1,Math.round(N/(ph?4:7)));let ticks="";for(let i=0;i<N;i+=tk)ticks+='<text x="'+(X(i)+(W-L-R)/N/2).toFixed(1)+'" y="'+(H-9)+'" text-anchor="middle" font-size="11" fill="#5d728c">'+md(series[i].d)+'</text>';
    let path="",pen=false,labels="",lastLab="",gaps="";
    series.forEach((s,i)=>{
      if(s.y==null){pen=false;if(s.gap)gaps+='<rect x="'+X(i).toFixed(1)+'" y="'+T+'" width="'+((W-L-R)/N+.5).toFixed(1)+'" height="'+(H-T-B)+'" fill="#fff4e0"/>';return}
      const y=Y(s.y).toFixed(1);path+=(pen?" L":" M")+X(i).toFixed(1)+","+y+" L"+X(i+1).toFixed(1)+","+y;pen=true;
      if(s.lab&&s.lab!==lastLab)labels+='<text x="'+(X(i)+4>W-70?W-R-2:X(i)+4).toFixed(1)+'" text-anchor="'+(X(i)+4>W-70?'end':'start')+'" y="'+(Y(s.y)-7).toFixed(1)+'" font-size="12" font-weight="700" fill="#102947">'+esc(s.lab)+'</text>';lastLab=s.lab;
      if(s.gap&&s.y!=null)gaps+='';
    });
    const ti=series.findIndex(s=>s.d===today);
    const fut=ti>=0&&ti<N-1?'<rect x="'+X(ti+1).toFixed(1)+'" y="'+T+'" width="'+(X(N)-X(ti+1)).toFixed(1)+'" height="'+(H-T-B)+'" fill="#f4f5f6"/><text x="'+((X(ti+1)+X(N))/2).toFixed(1)+'" y="'+(H-B-6)+'" text-anchor="middle" font-size="11" fill="#5d728c">planned</text>':"";
    const tl=ti>=0?'<line x1="'+X(ti+.5).toFixed(1)+'" x2="'+X(ti+.5).toFixed(1)+'" y1="'+T+'" y2="'+(H-B)+'" stroke="#c62828" stroke-dasharray="4 3"/><text x="'+(X(ti+.5)+5).toFixed(1)+'" y="'+(T+12)+'" font-size="11" font-weight="700" fill="#c62828">Today</text>':"";
    const dot=ti>=0&&series[ti].y!=null?'<circle cx="'+X(ti+.5).toFixed(1)+'" cy="'+Y(series[ti].y).toFixed(1)+'" r="5" fill="#1a4170" stroke="#fff" stroke-width="2"/>':"";
    return '<svg viewBox="0 0 '+W+' '+H+'" width="100%" role="img" aria-label="Price history chart">'+fut+gaps+grid+ticks+tl+'<path d="'+path+'" fill="none" stroke="#1a4170" stroke-width="2.6"/>'+labels+dot+'</svg>';
  }
  function periodTable(pack,days,today){
    const ps=periods(pack,days);if(!ps.length)return "";
    const cell=(p,prev,f,txt)=>{const ch=prev&&txt(prev.x)!==txt(p.x);const a=p.x.o[f],b=prev&&prev.x.o[f];let d="";
      if(ch&&f==="qps"&&a&&b&&a.v===0&&b.v>0)d="ended";
      else if(ch&&a&&b&&a.mode===b.mode){const k=r2(a.v-b.v);if(k)d=(k>0?"▲ ":"▼ ")+(f==="mepd"?trim(Math.abs(k))+"%":money(Math.abs(k)))}
      else if(ch&&a&&!b)d="new";else if(ch&&f==="qps"&&a&&a.v===0)d="ended";
      return '<td data-l="'+f.toUpperCase()+'" class="'+(ch?"chg":"same")+'"><b>'+txt(p.x)+'</b>'+(d?'<small>'+d+'</small>':"")+'</td>'};
    const T={gr:x=>money(x.v.gr),oms:x=>x.o.oms?(x.o.oms.ended?'<span class="need">Enter OMS</span>':x.o.oms.mode==="bottles"?trim(x.o.oms.v)+" bottles":"Cash "+money(x.o.oms.v)):'<span class="need">Enter OMS</span>',
      mepd:x=>pct(x.v.mepd==null?S.mepd_pct:x.v.mepd),qps:x=>n(x.v.qps)?money(x.v.qps):"—",wpl:x=>n(x.v.wpl)?money(x.v.wpl):"—",roi:x=>money(roiFor(x.v.roi,pack))};
    const rows=ps.map((p,i)=>{const prev=ps[i-1],gap=p.x.o.oms==null||p.x.o.oms.ended;
      const by=["gr","mrp","oms","mepd","roi","qps","wpl"].map(f=>p.x.o[f]&&p.x.o[f].t).filter(t=>t&&t.valid_from===p.from).sort((a,b)=>a.created_at<b.created_at?1:-1)[0];
      return '<tr class="'+(gap?"gap":"")+(p.from>today?" fut":"")+'"><td class="l pd" data-l="Dates"><b>'+md(p.from)+(p.to!==p.from?" – "+(p.to.slice(0,7)===p.from.slice(0,7)?Number(p.to.slice(8)):md(p.to)):"")+'</b><small>'+p.n+" day"+(p.n>1?"s":"")+(p.from>today?" · planned":"")+'</small></td>'+
        cell(p,prev,"gr",T.gr)+cell(p,prev,"oms",T.oms)+cell(p,prev,"mepd",T.mepd)+cell(p,prev,"qps",T.qps)+cell(p,prev,"wpl",T.wpl)+cell(p,prev,"roi",T.roi)+
        '<td class="ld" data-l="Landing">'+(gap?'<span class="need">—</span>':money(p.x.L.J,2))+'</td><td class="l by" data-l="By">'+esc(by?(people[by.created_by]||(by.source==="rate_page"?"Rate & Scheme":"")):"")+'</td></tr>'}).reverse();
    return '<div class="spsec" style="margin:8px 0 4px">Periods <small>newest first · yellow = changed on that date</small></div><table class="sppt" data-cf-off><thead><tr><th class="l">DATES</th><th>GR</th><th>OMS</th><th>MEPD</th><th>QPS</th><th>WPL</th><th>ROI</th><th>LANDING</th><th class="l">BY</th></tr></thead><tbody>'+rows.join("")+'</tbody></table>';
  }

  // styles (one place, so sku-master.html stays as it is)
  const css=document.createElement("style");css.textContent=`
.sp-btn{font-weight:700}
.spstrip{display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:space-between;border:1px solid #d6dce4;background:#f5f6f8;border-radius:8px;padding:8px 10px;margin:6px 0 10px}
.spr.chg .spin{border-color:#ff6a13;background:#fff8f3}
.spi-h{display:flex;flex-wrap:wrap;gap:2px 12px;align-items:baseline;font-size:13.5px;color:#516379;margin:0 0 8px}.spi-h b{color:#102947}.spi-h small{flex-basis:100%;font-size:12px;color:#5d728c}
.spi-sh{color:#b84300}.spi-sh b{color:#b84300}
.spi .sps{position:static;display:flex;flex-wrap:wrap;align-items:stretch;margin:0 0 6px}.spi .spk{flex:0 0 150px}.spi .spk b{font-size:21px}
.spi .spl{flex:1;display:flex;flex-wrap:wrap;align-content:center}.spi .spl div{flex:1 0 auto;flex-direction:column;border:0;padding:6px 10px;font-size:12.5px;color:#5d728c}.spi .spl div b{color:#16243b;font-size:14px}.spi .spl div.t{display:none}
.spi .spm{align-self:center;border:0;padding:6px 12px;max-width:130px}
.spi .spr{grid-template-columns:112px 104px auto minmax(0,1fr)}.spi .spcalc{margin-left:120px}.spi .spdt input{width:122px}
.spi-a{display:flex;gap:8px;margin:10px 0}.spi-a button,.spi-rr button{height:38px;padding:0 16px;font-size:14px;white-space:nowrap}
.spi .sphist{padding:8px 0 12px}.spi .spgrid{grid-template-columns:minmax(0,1fr) 180px}
.spi-r{border-top:1px solid #e1e4e7;padding:4px 0 6px}.spi-rr{display:flex;gap:10px;align-items:center;justify-content:space-between}
.spi-c{display:flex;flex-wrap:wrap;gap:6px}.spi-c span{background:#f4f6fa;border-radius:6px;padding:4px 9px;font-size:12.5px;color:#5d728c}.spi-c b{color:#102947;font-size:13.5px}
.spi-fr{position:fixed;inset:0;z-index:4700;width:100%;height:100%;border:0;background:transparent}
.spx{position:fixed;inset:0;z-index:4600;background:rgba(11,19,32,.45);display:flex;justify-content:flex-end}
.spd{width:min(1040px,100%);height:100%;overflow:auto;background:#fff;box-shadow:-8px 0 30px rgba(0,0,0,.2);display:flex;flex-direction:column}
.sph{position:sticky;top:0;z-index:2;background:#fff;display:flex;align-items:center;gap:8px;padding:10px 14px;border-bottom:1px solid #e1e4e7}
.spt{flex:1;min-width:0}.spt b{display:block;font-size:17px;color:#235695}.spt small{display:block;color:#5d728c;font-size:12px;margin-top:2px}
.sph button{padding:8px 14px;font-size:13px;white-space:nowrap}
.spb{display:grid;grid-template-columns:minmax(0,1fr) 260px;gap:14px;padding:4px 14px 8px}
.spsec{font-weight:800;font-size:13.5px;color:#102947;padding:10px 0 4px;display:flex;align-items:center;gap:6px}.spsec small{color:#5d728c;font-weight:600;font-size:12px}
.spbadge{font-size:10.5px;background:#fff4e0;color:#b26b00;border-radius:999px;padding:1px 7px}
.spr{display:grid;grid-template-columns:140px 130px minmax(0,auto) minmax(0,1fr);gap:8px;align-items:center;padding:3px 0}
.spr label{font-weight:700;font-size:13px;margin:0}
.spin{display:flex;align-items:center;border:1.5px solid #c3ccd7;border-radius:7px;background:#fff;height:34px;padding:0 8px}.spin:focus-within{border-color:#1a4170;box-shadow:0 0 0 3px #e6ebf0}
.spin input,.spin input:focus{border:0!important;outline:0!important;width:100%;min-width:0;font-weight:800;font-size:14px;padding:0!important;height:30px!important;min-height:0!important;background:transparent;box-shadow:none!important}
.spin span{color:#5d728c;font-size:12px;font-weight:600}
.spdt{display:flex;align-items:center;gap:5px}.spdt span{color:#5d728c;font-size:12px}
.spdt input{height:32px!important;min-height:0!important;padding:0 6px!important;font-size:12.5px!important;width:132px;border:1.5px solid #c3ccd7;border-radius:7px}
.spw{color:#5d728c;font-size:12px}.spw b{color:#16243b}.spend{color:#b26b00!important;background:#fff4e0;border-radius:5px;padding:0 5px}
.spseg{display:inline-flex;border:1.5px solid #1a4170;border-radius:8px;overflow:hidden;grid-column:2/-1;justify-self:start}
.spseg button{border:0;background:#fff;color:#1a4170;padding:6px 14px;font-weight:700;font-size:12.5px;border-radius:0;min-height:0}.spseg button.on{background:#1a4170;color:#fff}
.spcalc{margin:2px 0 4px 148px;background:#f8faf9;border:1px dashed #b3becc;border-radius:8px;padding:6px 10px;font-size:12.5px}
.spnote{grid-column:2/-1;height:34px;border:1.5px solid #c3ccd7;border-radius:7px;padding:0 8px}
.spfoot{display:block;color:#5d728c;font-size:11.5px;margin-top:6px}
.sps{position:sticky;top:64px;align-self:start;border:1px solid #e1e4e7;border-radius:10px;overflow:hidden;margin-top:10px}
.spk{padding:10px 12px;background:#e6ebf0}.spk small{display:block;font-size:11px;font-weight:800;color:#495a6e}.spk b{display:block;font-size:24px;color:#102947}.spk span{font-size:12.5px;font-weight:700}
.spl div{display:flex;justify-content:space-between;padding:5px 12px;border-bottom:1px dashed #e1e4e7;font-size:13px}.spl div.t{font-weight:800;border-bottom:0;background:#fafaf8}
.spm{padding:7px 12px;font-size:12.5px;border-top:1px solid #e1e4e7}
.up{color:#13824a}.dn{color:#c62828}.lo{color:#b26b00}.mu{color:#5d728c}
.sphist{border-top:1px solid #e1e4e7;padding:8px 14px 16px;background:#fff}
.sphh{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px}.sphh>b{font-size:15px;color:#102947;margin-right:4px}.sphh .grow{flex:1}
.spseg2{display:inline-flex;flex-wrap:wrap;background:#f1f2f3;border-radius:9px;padding:3px;gap:2px}
.spseg2 button{border:0;background:transparent;color:#323e4c;padding:5px 11px;border-radius:7px;font-weight:600;font-size:12.5px;min-height:0}.spseg2 button.on{background:#fff;color:#102947;font-weight:800;box-shadow:0 1px 3px rgba(0,0,0,.12)}
.spgrid{display:grid;grid-template-columns:minmax(0,1fr) 220px;gap:10px}
.spchart{border:1px solid #e1e4e7;border-radius:9px;padding:6px 8px 4px}.spchart small{display:block;text-align:right;color:#5d728c;font-size:11.5px}
.spempty{padding:40px;text-align:center;color:#5d728c}
.spnow{border:1px solid #e1e4e7;border-radius:9px;padding:8px 10px}
.spnow .nh{font-size:11px;font-weight:800;color:#5d728c;letter-spacing:.4px;padding-bottom:4px;border-bottom:1px solid #e1e4e7;margin-bottom:3px}
.spnow .nr{display:flex;align-items:center;gap:7px;padding:3px 0;font-size:13px;color:#323e4c}.spnow .nr b{margin-left:auto;color:#16243b}
.spnow .nr i{width:9px;height:9px;border-radius:50%;border:2px solid #c3ccd7}.spnow .nr.on{font-weight:800;color:#102947}.spnow .nr.on i{border:0;background:#1a4170}
.sppt{width:100%;border-collapse:collapse}.sppt th{font-size:11px;color:#5d728c;background:#fafaf8;padding:6px 8px;text-align:center;border-bottom:1px solid #e1e4e7}
.sppt td{padding:6px 8px;text-align:center;border-bottom:1px solid #e1e4e7;font-size:13px}.sppt .l{text-align:left}
.sppt td.pd b{display:block}.sppt td small{display:block;font-size:11px;color:#5d728c;font-weight:700}
.sppt td.same{color:#8e9fb4}.sppt td.same b{font-weight:500}.sppt td.chg{background:#fff7d6}.sppt td.chg small{color:#16243b}
.sppt td.ld{font-weight:800;font-size:14px;color:#102947}.sppt td.by{color:#5d728c;font-size:12px}.sppt tr.gap td{background:#fffaf0}.sppt tr.fut td.pd small{color:#235695}
.need{color:#b26b00;font-weight:800;background:#fff4e0;border:1px dashed #f0b45a;border-radius:6px;padding:1px 6px;font-size:11.5px}
@media(max-width:760px){
 .spb{grid-template-columns:1fr;padding:4px 10px}.sps{position:static;order:-1;margin-top:8px}
 .spr{grid-template-columns:1fr 1fr;gap:5px 8px}.spr label{grid-column:1/-1}.spdt{grid-column:1/-1}.spdt input{flex:1;width:auto;font-size:16px!important}.spw{grid-column:1/-1}
 .spin input{font-size:16px}.spcalc{margin-left:0}.spseg{grid-column:1/-1}
 .sphist{padding:8px 10px 16px}.spgrid{grid-template-columns:1fr}.spseg2 button{padding:4px 8px;font-size:12px}
 .sppt thead{display:none}.sppt tr{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border:1px solid #e1e4e7;border-radius:9px;margin:0 0 6px;overflow:hidden}
 .sppt td{border:0;text-align:left;padding:5px 8px}.sppt td::before{content:attr(data-l);display:block;font-size:10px;font-weight:800;color:#5d728c}
 .spi .spk{flex:1 0 100%;padding:7px 12px}.spi .spl{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));flex:1 0 100%}.spi .spl div{padding:5px 8px 5px 12px}.spi .spl span{white-space:nowrap}.spi .spm{max-width:none;flex:1 0 100%;border-top:1px solid #e1e4e7}
 .spi .spr{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:4px 8px;padding:5px 0}.spi .spr label{grid-column:1;grid-row:1}.spi .spr .spw{grid-column:2;grid-row:1;text-align:right}.spi .spr .spin{grid-row:2;grid-column:1}.spi .spr .spdt{grid-row:2;grid-column:2}
 .spi .spr:has([id$=_to]) .spdt{grid-row:3;grid-column:1/-1}.spi .spr:has([id$=_to]) .spin{grid-column:1/-1}
 .spi .spr:not([data-f]) label{grid-column:1/-1}.spi .spseg,.spi .spnote{grid-column:1/-1}.spi .spdt input{width:auto;min-width:0}.spi .spcalc{margin-left:0}
 .spi .spgrid{grid-template-columns:1fr}.spi-a button{flex:1;padding:0 8px}
 .sppt td.pd{grid-column:1/3}.sppt td.pd::before{display:none}.sppt td.by{text-align:right}.sppt td.by::before{text-align:right}
}`;document.head.appendChild(css);


  /* ---------- "Price & Scheme" section of the Edit SKU form ---------- */
  function section(box,item){
    if(!box)return;box.innerHTML="";box.hidden=true;if(!on||!item)return;const pack=packOf(item);box.hidden=false;
    if(!pack){box.innerHTML='<div class="spstrip"><span class="muted">This SKU is not in a rate pack yet, so it has no price to change. Link it from All Listings (Link rate pack) or Rate &amp; Scheme first.</span></div>';return}
    const sk=skusOf(pack),w=document.createElement("div");w.className="spi";
    w.innerHTML='<div class="spi-h"><span>Rate pack <b>'+esc(pack.pack_name)+'</b></span>'+(sk.length>1?'<span class="spi-sh">Shared: a change here changes <b>'+sk.length+' SKUs</b></span><small>'+sk.map(esc).join(" · ")+'</small>':'<span class="muted">only this SKU</span>')+'</div>'+
      '<div class="sps" id="spSum"></div><div class="spf" id="spForm"></div><div id="spStep"></div>'+
      '<div class="spi-a"><button type="button" id="spSave" disabled>Save price &amp; scheme</button><button type="button" class="secondary" id="spHb" aria-expanded="false">Price history</button></div>'+
      '<div class="sphist" id="spHist" hidden></div><div class="spi-r" id="spSell"></div>';
    box.appendChild(w);cur={item,pack,root:w,inline:true,field:"landing",range:"3m"};
    drawForm();drawHist();drawSell();
    el("spSave").onclick=save;
    el("spHb").onclick=e=>{const h=el("spHist");h.hidden=!h.hidden;e.currentTarget.setAttribute("aria-expanded",String(!h.hidden));e.currentTarget.textContent=h.hidden?"Price history":"Hide history"};
    // Enter in this section saves the price, not the whole SKU form.
    w.addEventListener("keydown",e=>{if(e.key==="Enter"&&e.target.tagName==="INPUT"){e.preventDefault();save()}});
  }
  // Selling rates (list + grades): shown here, changed in the same Update rate popup as All Listings.
  async function drawSell(){
    const me=cur,pack=me.pack;
    const [s,r]=await Promise.all([db.from("lwb_rate_slabs").select("*").order("sort_no"),db.from("lwb_rate_slab_rates").select("pack_id,code,rate").eq("pack_id",pack.id)]);
    if(cur!==me||!me.root.isConnected)return;
    const own=new Map((r.data||[]).map(x=>[x.code,x.rate])),bad=s.error||r.error;
    const list=(s.data||[]).filter(x=>x.active!==false&&!x.is_base&&(x.kind==="grade"||x.kind==="focus"));
    const chip=(l,v)=>'<span>'+esc(l)+' <b>'+(n(v)?money(v):"not set")+'</b></span>';
    el("spSell").innerHTML='<div class="spsec">Selling rates <small>per case</small></div><div class="spi-rr"><div class="spi-c">'+(bad?'<span class="muted">Not loaded. Open the SKU again.</span>':chip("List",pack.slab3_rate)+list.map(x=>chip(x.name,own.get(x.code))).join(""))+'</div><button type="button" class="secondary" id="spRates">Change rates</button></div>';
    el("spRates").onclick=openRates;
  }
  async function openRates(){
    if(changed().length){await say("Save the price & scheme changes first, then change the selling rates.");return}
    const me=cur,f=document.createElement("iframe");f.className="spi-fr";f.title="Update rate";f.setAttribute("allowtransparency","true");
    f.src="rates.html?upd="+encodeURIComponent(me.pack.id)+"&embed=1#slab-rate";
    const got=async e=>{
      if(e.origin!==location.origin||e.source!==f.contentWindow||!e.data||!e.data.lwbEmbed)return;
      window.removeEventListener("message",got);f.remove();
      if(e.data.lwbEmbed!=="saved")return;
      if(window.LWBEmbed&&LWBEmbed.touched)LWBEmbed.touched();
      me.grades=null;await reload();if(cur===me&&me.root.isConnected){drawForm();drawHist();drawSell()}
      if(window.ERPShell&&ERPShell.toast)ERPShell.toast("Selling rates saved.");
      if(typeof window.LWBSkuPriceSaved==="function")window.LWBSkuPriceSaved();
    };
    window.addEventListener("message",got);(me.root.closest(".mp-modal")||document.body).appendChild(f);
  }
  const pending=()=>!!(cur&&cur.inline&&cur.root.isConnected&&changed().length);
  window.LWBSkuPrice={init,button,open,section,pending,save,get on(){return on}};
})();
