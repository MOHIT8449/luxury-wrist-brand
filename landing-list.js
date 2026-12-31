/* LUXURY WRIST BRAND ERP — Landing rate list, category wise (Mohit, 23 Dec 2026), opened from All Listings.
   Pack, GR and Landing in category order, no category lines in between (the tick boxes on top choose them; Mohit, 23 Dec 2026); With ROI / Without ROI switch (Admin only, same rule as the
   Rate card: Sales Head always sees landing without ROI); send it as an image or Excel.
   ROI of a pack = same rule as the Rate card (rate-card.js roiOf): the pack's own ROI, else the Party ROI ₹ / case unless one of
   its categories is a "No ROI" category. With ROI = landing without ROI − that ROI. Landing itself is always without ROI: the company
   gives ROI only when it is used on a party (Mohit, 23 Dec 2026).
   A free bottle pack says how many bottles are free on a case, in the list, the image and Excel (Mohit, 23 Dec 2026); that value is already in the landing.
   LWBLandingList.build(packs, {cats, landing, roiSet}) -> [{cat, rows:[{name, gr, free, per, base, roi, why}]}]
   LWBLandingList.open({groups, canRoi, pick, date}) shows the popup. */
(function(){
  const n=v=>(v===""||v==null||isNaN(+v))?0:+v;
  const key=v=>String(v||"").trim().toUpperCase();
  const r2=v=>Math.round(+(v*100).toFixed(6))/100;
  const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const rs=(v,d)=>Number(v).toLocaleString("en-IN",{minimumFractionDigits:d,maximumFractionDigits:d});
  const gr=v=>rs(v,v%1?2:0);
  const NOCAT="No category";

  function roiOf(p,cats,roiSet){
    if(p.roi!=null&&p.roi!=="")return n(p.roi);   // 0 = no ROI on this pack (Edit SKU)
    return roiSet&&roiSet.roi>0&&!cats.some(c=>roiSet.skip.has(key(c)))?n(roiSet.roi):0;
  }
  function build(packs,o){
    const by=new Map();
    packs.filter(p=>p.active!==false).sort((a,b)=>n(a.sort_no)-n(b.sort_no)||String(a.pack_name).localeCompare(b.pack_name)).forEach(p=>{
      const cats=o.cats(p),names=[...new Set(cats.map(c=>String(c).trim()))];
      // A landing is shown only when it can be worked out: GR is a must, and a free bottle pack also needs its list rate.
      const why=!(n(p.gr)>0)?"GR not set":n(p.free_bottle)>0&&!(n(p.slab3_rate)>0)?"List rate not set":"";
      const row={name:p.pack_name,gr:n(p.gr),free:n(p.free_bottle),per:n(p.case_config),base:why?null:r2(o.landing(p)),roi:roiOf(p,cats,o.roiSet),why};
      (names.length?names:[NOCAT]).forEach(c=>{if(!by.has(c))by.set(c,[]);by.get(c).push(row)});
    });
    const g=[...by].map(([cat,rows])=>({cat,rows}));
    return g.filter(x=>x.cat!==NOCAT).concat(g.filter(x=>x.cat===NOCAT));
  }
  // Shown in whole rupees, any paise go up (439.55 -> 440, 165.00 -> 165; Mohit, 23 Dec 2026). ROI comes off first, then it is rounded.
  const land=(r,on)=>r.base==null?null:Math.ceil(r2(r.base-(on?r.roi:0)));

  const btl=v=>Number(v).toLocaleString("en-IN",{maximumFractionDigits:2});
  const freeTxt=r=>r.free>0?btl(r.free)+" free bottle"+(r.free===1?"":"s")+(r.per>0?" on "+btl(r.per):" / case"):"";

  // One flat list; a pack that sits in two ticked categories comes once.
  const flat=groups=>[...new Set(groups.flatMap(g=>g.rows))];

  function css(){
    if(document.getElementById("llCss"))return;
    const s=document.createElement("style");s.id="llCss";
    s.textContent=`
.ll{position:fixed;inset:0;z-index:3600;background:#0b132066;display:grid;place-items:center;padding:12px}
.ll-box{background:#fff;color:#212121;border-radius:10px;box-shadow:0 10px 40px #0004;width:min(620px,100%);max-height:min(820px,calc(100dvh - 24px));display:flex;flex-direction:column;overflow:hidden}
.ll-hd{display:flex;gap:10px;align-items:center;padding:12px 16px;border-bottom:1px solid #e7eaf0}
.ll-hd b{font-size:17px;font-weight:600}
.ll-hd .x{margin-left:auto;border:0;background:none;font-size:20px;cursor:pointer;color:#333;padding:4px 6px}
.ll-sw{display:inline-flex;align-items:center;gap:8px;margin-left:auto;cursor:pointer;font-size:14px;font-weight:600;white-space:nowrap}
.ll-sw+.x{margin-left:0}
.ll-sw input{position:absolute;opacity:0;width:1px;height:1px}
.ll-sw i{width:42px;height:24px;border-radius:12px;background:#aeb7c2;position:relative;transition:background .15s;flex:0 0 auto}
.ll-sw i::after{content:"";position:absolute;left:3px;top:3px;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 1px 3px #0004;transition:left .15s}
.ll-sw input:checked+i{background:#ff6a13}.ll-sw input:checked+i::after{left:21px}
.ll-sw input:focus-visible+i{outline:2px solid #102947;outline-offset:2px}
.ll-cats{display:flex;flex-wrap:wrap;gap:6px;padding:10px 16px;border-bottom:1px solid #e7eaf0}
.ll-cats label{display:inline-flex;align-items:center;gap:6px;border:1px solid #d5dbe4;border-radius:6px;padding:5px 9px;font-size:13px;cursor:pointer;color:#4a5563}
.ll-cats label.on{border-color:#102947;color:#102947;font-weight:600;background:#f2f5f9}
.ll-cats input{width:16px;height:16px;margin:0;accent-color:#102947}
.ll-list{overflow:auto;flex:1;min-height:120px}
.ll-t{width:100%;border-collapse:collapse;font-size:14px;table-layout:fixed}
.ll-t col.g{width:90px}.ll-t col.l{width:120px}
.ll .ll-t th{position:sticky;top:0;background:#102947!important;color:#fff!important;text-align:left;padding:8px 16px;font-size:13px;font-weight:600;z-index:1}
.ll .ll-t th+th,.ll-t td+td{text-align:right}
.ll-t td{padding:7px 16px;border-bottom:1px solid #eef1f5;vertical-align:top}
.ll-t td:first-child{overflow-wrap:anywhere}
.ll-t td.g{color:#5b6675}.ll-t td.l b{font-size:15px;color:#102947}
.ll-t small{display:block;font-size:11.5px;color:#6b7684}.ll-t small.no,.ll-t small.fr{color:#b84300}.ll-t small.fr{font-weight:600}
.ll-none{padding:28px 16px;text-align:center;color:#6b7684}
.ll-ft{display:flex;gap:8px;align-items:center;padding:10px 16px;border-top:1px solid #e7eaf0}
.ll-ft span{flex:1;min-width:0;font-size:12.5px;color:#6b7684}
.ll-ft button{height:38px;border-radius:6px;font:inherit;font-weight:600;font-size:14px;padding:0 14px;cursor:pointer;white-space:nowrap}
.ll .ll-ft #llXls{background:#fff!important;color:#102947!important;border:1px solid #b9c3d0!important}
.ll .ll-ft #llImg{background:#102947!important;color:#fff!important;border:1px solid #102947!important}
.ll-ft button:disabled{opacity:.5;cursor:default}
@media(max-width:760px){.ll{padding:0;place-items:end center}.ll-box{border-radius:12px 12px 0 0;max-height:94dvh}
.ll-hd,.ll-ft,.ll-cats{padding-left:12px;padding-right:12px}.ll-hd b{font-size:16px}.ll-t th,.ll-t td,.ll .ll-t th{padding-left:12px;padding-right:12px}
.ll-t col.g{width:74px}.ll-t col.l{width:104px}.ll-ft{padding-bottom:calc(10px + env(safe-area-inset-bottom))}}`;
    document.head.appendChild(s);
  }

  /* The picture: the same table, drawn 2x so it stays sharp on a phone. */
  function draw(groups,on,date){
    const W=720,P=20,XF=465,XG=560,S=2,F="Inter,Arial,sans-serif",HH=74,TH=36,RH=36,rows=flat(groups);
    const H=HH+TH+RH*rows.length+1;
    const cv=document.createElement("canvas");cv.width=W*S;cv.height=H*S;const c=cv.getContext("2d");c.scale(S,S);
    c.fillStyle="#fff";c.fillRect(0,0,W,H);c.textBaseline="middle";
    const t=(s,x,y,font,col,al,max)=>{c.font=font+" "+F;c.fillStyle=col;c.textAlign=al||"left";
      if(max&&c.measureText(s).width>max){while(s.length>1&&c.measureText(s+"…").width>max)s=s.slice(0,-1);s+="…"}c.fillText(s,x,y)};
    t("Landing rate list",P,28,"700 24px","#102947");t("LUXURY WRIST BRAND · "+date,P,55,"500 15px","#5b6675");
    t(on==null?"":on?"With ROI":"Without ROI",W-P,28,"700 18px","#b84300","right");
    let y=HH;c.fillStyle="#102947";c.fillRect(0,y,W,TH);
    t("Pack",P,y+TH/2,"600 15px","#fff");if(rows.some(r=>r.free>0))t("Free bottles",XF,y+TH/2,"600 15px","#fff","right");t("GR",XG,y+TH/2,"600 15px","#fff","right");t("Landing",W-P,y+TH/2,"600 15px","#fff","right");y+=TH;
    rows.forEach(r=>{const l=land(r,on);
      t(r.name,P,y+RH/2,"500 16px","#212121","left",XF-P-125);if(r.free>0)t(btl(r.free)+(r.per>0?" on "+btl(r.per):""),XF,y+RH/2,"700 16px","#b84300","right");t(r.gr>0?gr(r.gr):"—",XG,y+RH/2,"500 16px","#5b6675","right");
      t(l==null?r.why:"₹"+rs(l,0),W-P,y+RH/2,l==null?"500 14px":"700 17px",l==null?"#b84300":"#102947","right");
      c.fillStyle="#e7eaf0";c.fillRect(0,y+RH-1,W,1);y+=RH});
    return cv;
  }
  function save(blob,file){const u=URL.createObjectURL(blob),a=document.createElement("a");a.href=u;a.download=file;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),2000)}
  const image=(groups,on,date,file)=>send(draw(groups,on,date),file);
  async function send(cv,file){
    const b=await new Promise(ok=>cv.toBlob(ok,"image/png"));if(!b)throw Error("Image could not be made");
    const f=new File([b],file+".png",{type:"image/png"});
    if(matchMedia("(pointer:coarse)").matches&&navigator.canShare&&navigator.canShare({files:[f]})){
      try{await navigator.share({files:[f]});return}catch(e){if(e.name==="AbortError")return}}
    save(b,file+".png");
  }
  function sheetRows(groups,on,date){
    const out=[["LUXURY WRIST BRAND — Landing rate list"],[date+(on==null?"":on?" · With ROI":" · Without ROI")],[],["Category","Pack","Case bottles","Free bottles / case","GR","Landing"]];
    groups.forEach(g=>g.rows.forEach(r=>out.push([g.cat,r.name,r.per||"",r.free||"",r.gr>0?r.gr:"",land(r,on)??r.why])));
    return out;
  }
  async function excel(groups,on,date,file){
    if(!window.XLSX)await new Promise((ok,no)=>{const t=document.createElement("script");t.src="/vendor/xlsx-0.20.3.full.min.js";t.onload=ok;t.onerror=()=>no(Error("Could not load Excel tool. Check internet."));document.head.appendChild(t)});
    const sh=XLSX.utils.aoa_to_sheet(sheetRows(groups,on,date));sh["!cols"]=[{wch:16},{wch:34},{wch:12},{wch:18},{wch:10},{wch:18}];
    const b=XLSX.utils.book_new();XLSX.utils.book_append_sheet(b,sh,"Landing");XLSX.writeFile(b,file+".xlsx");
  }

  function open(o){
    css();
    const groups=o.groups,pick=new Set(o.pick&&groups.some(g=>g.cat===o.pick)?[o.pick]:groups.map(g=>g.cat));
    let on=false;const back=document.activeElement;
    const w=document.createElement("div");w.className="ll";w.id="ll";
    w.innerHTML='<div class="ll-box" role="dialog" aria-modal="true" aria-labelledby="llT"><div class="ll-hd"><b id="llT">Landing rate list</b>'+
      (o.canRoi?'<label class="ll-sw"><span id="llRoiT">Without ROI</span><input type="checkbox" role="switch" id="llRoi" aria-label="With ROI"><i></i></label>':"")+
      '<button type="button" class="x" data-llx aria-label="Close">✕</button></div>'+
      '<div class="ll-cats" id="llCats"></div><div class="ll-list" id="llList"></div>'+
      '<div class="ll-ft"><span id="llNote"></span><button type="button" id="llXls">Excel</button><button type="button" id="llImg">Image</button></div></div>';
    document.body.appendChild(w);
    const $=id=>w.querySelector("#"+id),shown=()=>groups.filter(g=>pick.has(g.cat)),mode=()=>o.canRoi?on:null;
    function paint(){
      const all=pick.size===groups.length;
      $("llCats").innerHTML='<label class="'+(all?"on":"")+'"><input type="checkbox" data-all'+(all?" checked":"")+">All</label>"+
        groups.map((g,i)=>'<label class="'+(pick.has(g.cat)?"on":"")+'"><input type="checkbox" data-i="'+i+'"'+(pick.has(g.cat)?" checked":"")+">"+esc(g.cat)+"</label>").join("");
      const list=shown(),rows=flat(list),k=rows.length;
      $("llList").innerHTML=list.length?'<table class="ll-t" data-cf-off><colgroup><col><col class="g"><col class="l"></colgroup><thead><tr><th>Pack</th><th>GR</th><th>Landing</th></tr></thead><tbody>'+
        rows.map(r=>{const l=land(r,on);
          return "<tr><td>"+esc(r.name)+(r.free>0?'<small class="fr">'+esc(freeTxt(r))+"</small>":"")+'</td><td class="g">'+(r.gr>0?gr(r.gr):"—")+'</td><td class="l">'+(l==null?'<small class="no">'+esc(r.why)+"</small>":"<b>₹"+rs(l,0)+"</b>"+(on&&!r.roi?"<small>No ROI</small>":""))+"</td></tr>"}).join("")+"</tbody></table>"
        :'<div class="ll-none">'+(groups.length?"Tick a category to see its packs.":"No rate pack found.")+"</div>";
      if(o.canRoi)$("llRoiT").textContent=on?"With ROI":"Without ROI";
      const rois=[...new Set(rows.map(r=>r.roi).filter(v=>v>0))];
      $("llNote").textContent=k+" pack"+(k===1?"":"s")+(on&&rois.length===1?" · ROI ₹"+gr(rois[0])+" / case taken off":"");
      $("llXls").disabled=$("llImg").disabled=!list.length;
    }
    function close(){document.removeEventListener("keydown",esck,true);w.remove();if(back&&back.focus)back.focus()}
    const esck=e=>{if(e.key==="Escape"){e.stopPropagation();close()}};
    document.addEventListener("keydown",esck,true);
    w.addEventListener("click",e=>{if(e.target===w||e.target.closest("[data-llx]"))close()});
    w.addEventListener("change",e=>{const t=e.target;
      if(t.id==="llRoi")on=t.checked;
      else if(t.dataset.all!=null){pick.clear();if(t.checked)groups.forEach(g=>pick.add(g.cat))}
      else if(t.dataset.i!=null){const c=groups[+t.dataset.i].cat;t.checked?pick.add(c):pick.delete(c)}
      else return;
      const f=t.id==="llRoi"?null:t.dataset.all!=null?"[data-all]":'[data-i="'+t.dataset.i+'"]';
      paint();if(f)w.querySelector(f).focus()});
    const file=()=>"Landing-rate-list"+(mode()==null?"":on?"-with-ROI":"-without-ROI")+"-"+o.day;
    const run=async(b,fn)=>{b.disabled=true;try{await fn(shown(),mode(),o.date,file())}catch(e){await ERPShell.alert("Rate list not made: "+e.message)}finally{b.disabled=!shown().length}};
    $("llImg").onclick=e=>run(e.currentTarget,image);$("llXls").onclick=e=>run(e.currentTarget,excel);
    paint();w.querySelector(".x").focus({preventScroll:true});
  }
  /* Landing breakup (Mohit, 23 Dec 2026), opened from Rate & Scheme > Landing: Category, Pack, GR, MEPD, OMS, Landing, ROI, With ROI for the
     ticked categories, as an image. Same figures as the Landing table, with paise, so each line adds up. QPS gets a column only
     when a ticked pack has it. Landing is without ROI; the ROI and With ROI columns come with the With ROI switch (Admin only).
     breakup(packs, {cats, parts}) -> [{cat, rows}] ; parts(pack) -> {mepd, oms, qps, roi, land} */
  function breakup(packs,o){
    const by=new Map();
    packs.filter(p=>p.active!==false).forEach(p=>{
      const cat=o.cats(p)[0]||NOCAT,why=!(n(p.gr)>0)?"GR not set":n(p.free_bottle)>0&&!(n(p.slab3_rate)>0)?"List rate not set":"";
      if(!by.has(cat))by.set(cat,[]);
      by.get(cat).push({cat,name:p.pack_name,gr:n(p.gr),free:n(p.free_bottle),per:n(p.case_config),why,...(why?{}:o.parts(p))});
    });
    return [...by].map(([cat,rows])=>({cat,rows}));
  }
  const m2=v=>n(v)?rs(v,n(v)%1?2:0):"0";
  const bCols=(rows,on)=>[["GR",r=>r.gr>0?gr(r.gr):"—"],["MEPD",r=>r.why?"":m2(r.mepd)],["OMS",r=>r.why?"":m2(r.oms)]]
    .concat(rows.some(r=>n(r.qps)>0)?[["QPS",r=>r.why?"":m2(r.qps)]]:[],(rows.some(r=>n(r.wpl)>0)?[["WPL",r=>r.why?"":m2(r.wpl)]]:[]),[["Landing",r=>r.why||"₹"+m2(r.land),1]],
      on?[["ROI",r=>r.why?"":n(r.roi)?m2(r.roi):"No ROI"],["With ROI",r=>r.why?"":"₹"+m2(n(r.land)-n(r.roi)),1]]:[]);
  function drawBreakup(groups,date,on){
    const rows=flat(groups),cols=bCols(rows,on),W=900+Math.max(0,cols.length-4)*100,P=20,S=2,F="Inter,Arial,sans-serif",HH=74,TH=36,RH=44,H=HH+TH+RH*rows.length+1;
    const cv=document.createElement("canvas");cv.width=W*S;cv.height=H*S;const c=cv.getContext("2d");c.scale(S,S);
    c.fillStyle="#fff";c.fillRect(0,0,W,H);c.textBaseline="middle";
    const t=(s,x,y,font,col,al,max)=>{s=String(s);c.font=font+" "+F;c.fillStyle=col;c.textAlign=al||"left";
      if(max&&c.measureText(s).width>max){while(s.length>1&&c.measureText(s+"…").width>max)s=s.slice(0,-1);s+="…"}c.fillText(s,x,y)};
    const XN=150,XL=W-P,X=i=>{let x=XL;for(let j=cols.length-1;j>i;j--)x-=cols[j][2]?112:85;return x},nameMax=X(0)-70-XN;
    t("Landing list"+(on?" · without and with ROI":""),P,28,"700 24px","#102947");t("LUXURY WRIST BRAND · "+date,P,55,"500 15px","#5b6675");
    c.fillStyle="#102947";c.fillRect(0,HH,W,TH);const hy=HH+TH/2,hf="600 15px";
    t("Category",P,hy,hf,"#fff");t("SKU pack",XN,hy,hf,"#fff");cols.forEach((k,i)=>t(k[0],X(i),hy,hf,"#fff","right"));
    rows.forEach((r,j)=>{const y=HH+TH+RH*j,m=y+RH/2;
      t(r.cat,P,m,"500 14px","#5b6675","left",XN-P-10);
      t(r.name,XN,r.free>0?m-8:m,"600 16px","#212121","left",nameMax);if(r.free>0)t(freeTxt(r),XN,m+11,"600 12.5px","#b84300","left",nameMax);
      cols.forEach((k,i)=>{const w=k[2]&&r.why;t(k[1](r),X(i),m,w?"500 14px":k[2]?"700 17px":"500 16px",w?"#b84300":k[2]?k[0]==="With ROI"?"#13824a":"#102947":"#3b4654","right")});
      c.fillStyle="#e7eaf0";c.fillRect(0,y+RH-1,W,1)});
    return cv;
  }
  function cssBreakup(){
    if(document.getElementById("lbCss"))return;
    const s=document.createElement("style");s.id="lbCss";
    s.textContent=`.lb .ll-box{width:min(880px,100%)}
.lb-r{display:grid;grid-template-columns:110px minmax(0,1fr) var(--g);gap:8px;align-items:center;padding:7px 16px;border-bottom:1px solid #eef1f5;font-size:14px}
.lb-r>*{text-align:right;min-width:0}.lb-r>.c,.lb-r>.p{text-align:left;overflow-wrap:anywhere}.lb-r>.c{color:#6b7684;font-size:12.5px}.lb-r>.p{font-weight:600}
.lb-r>.p small{display:block;color:#b84300;font-size:11.5px}.lb-r>.l{font-weight:700;font-size:15px;color:#102947}.lb-r>.l.w{color:#13824a}.lb-r>.l.no{color:#b84300;font-size:12px;font-weight:600}
.lb-r.h{position:sticky;top:0;z-index:1;background:#102947}.lb-r.h>*{color:#fff;font-size:13px;font-weight:600}
@media(max-width:760px){.lb-r{grid-template-columns:var(--gp);gap:2px 5px;padding:7px 12px;font-size:12.5px}.lb-r>.l{font-size:13px}.lb-r.h>*{font-size:12px}
.lb-r>.p{grid-column:1/-2}.lb-r>.c{grid-column:-2/-1;grid-row:1;text-align:right;font-size:11.5px}.lb-r.h>.p,.lb-r.h>.c{display:none}}`;
    document.head.appendChild(s);
  }
  function openBreakup(o){
    css();cssBreakup();
    const groups=o.groups,pick=new Set(groups.some(g=>g.cat===o.pick)?[o.pick]:groups.map(g=>g.cat)),back=document.activeElement;let on=!!o.canRoi;
    const w=document.createElement("div");w.className="ll lb";w.id="lb";
    w.innerHTML='<div class="ll-box" role="dialog" aria-modal="true" aria-labelledby="lbT"><div class="ll-hd"><b id="lbT">Landing list image</b>'+(o.canRoi?'<label class="ll-sw"><span>With ROI</span><input type="checkbox" role="switch" id="lbRoi" checked><i></i></label>':"")+'<button type="button" class="x" data-llx aria-label="Close">✕</button></div>'+
      '<div class="ll-cats"></div><div class="ll-list"></div><div class="ll-ft"><span></span><button type="button" id="llImg">Image</button></div></div>';
    document.body.appendChild(w);
    const q=s=>w.querySelector(s),shown=()=>groups.filter(g=>pick.has(g.cat));
    function paint(){
      const all=pick.size===groups.length,rows=flat(shown()),cols=bCols(rows,on),cl=k=>k[2]?' class="l'+(k[0]==="With ROI"?" w":"")+'"':"";
      q(".ll-cats").innerHTML='<label class="'+(all?"on":"")+'"><input type="checkbox" data-all'+(all?" checked":"")+">All</label>"+
        groups.map((g,i)=>'<label class="'+(pick.has(g.cat)?"on":"")+'"><input type="checkbox" data-i="'+i+'"'+(pick.has(g.cat)?" checked":"")+">"+esc(g.cat)+"</label>").join("");
      q(".ll-list").innerHTML=rows.length?'<div style="--g:'+cols.map(k=>k[2]?"92px":"60px").join(" ")+';--gp:'+cols.map(k=>k[2]?"minmax(0,1.35fr)":"minmax(0,1fr)").join(" ")+'"><div class="lb-r h"><span class="c">Category</span><span class="p">SKU pack</span>'+cols.map(k=>"<span>"+k[0]+"</span>").join("")+"</div>"+
        rows.map(r=>'<div class="lb-r"><span class="c">'+esc(r.cat)+'</span><span class="p">'+esc(r.name)+(r.free>0?"<small>"+esc(freeTxt(r))+"</small>":"")+"</span>"+cols.map(k=>"<span"+(k[2]&&r.why?' class="l no"':cl(k))+">"+esc(k[1](r))+"</span>").join("")+"</div>").join("")+"</div>":'<div class="ll-none">Tick a category to see its packs.</div>';
      q(".ll-ft span").textContent=rows.length+" pack"+(rows.length===1?"":"s");q("#llImg").disabled=!rows.length;
    }
    const close=()=>{document.removeEventListener("keydown",esck,true);w.remove();if(back&&back.focus)back.focus()};
    const esck=e=>{if(e.key==="Escape"){e.stopPropagation();close()}};
    document.addEventListener("keydown",esck,true);
    w.addEventListener("click",e=>{if(e.target===w||e.target.closest("[data-llx]"))close()});
    w.addEventListener("change",e=>{const t=e.target,all=t.dataset.all!=null;
      if(t.id==="lbRoi"){on=t.checked;paint();return}
      if(all){pick.clear();if(t.checked)groups.forEach(g=>pick.add(g.cat))}
      else if(t.dataset.i!=null){const c=groups[+t.dataset.i].cat;t.checked?pick.add(c):pick.delete(c)}else return;
      const f=all?"[data-all]":'[data-i="'+t.dataset.i+'"]';paint();q(f).focus()});
    q("#llImg").onclick=async e=>{const b=e.currentTarget;b.disabled=true;
      try{await send(drawBreakup(shown(),o.date,on),"Landing-list-"+o.day)}catch(x){await ERPShell.alert("Image not made: "+x.message)}finally{b.disabled=!shown().length}};
    paint();q(".x").focus({preventScroll:true});
  }
  /* Landing without ROI, with ROI and the difference, with the ON / OFF switch (Admin; Mohit, 23 Dec 2026). A view only: nothing is saved.
     roiBox({id, land, roi, on, mg}) -> HTML; mg = margin of the List rate without ROI (optional) */
  function roiCss(){if(document.getElementById("lroiCss"))return;const s=document.createElement("style");s.id="lroiCss";s.textContent=ROICSS;document.head.appendChild(s)}
  function roiBox(o){
    roiCss();
    const r=n(o.roi);if(!r)return '<div class="lroi"><span>No ROI on this pack</span></div>';
    const c=(t,j,m,on)=>'<div class="'+(on?"on":"")+'"><small>'+t+"</small><b>₹"+rs(j,2)+"</b>"+(m==null?"":"<em>margin "+(m>0?"+":m<0?"−":"")+"₹"+rs(Math.abs(m),2)+"</em>")+"</div>";
    return '<div class="lroi"><label><input type="checkbox" role="switch" id="'+esc(o.id)+'"'+(o.on?" checked":"")+"><i></i>With ROI</label>"+c("Without ROI",o.land,o.mg,!o.on)+c("With ROI",r2(o.land-r),o.mg==null?null:r2(o.mg+r),o.on)+
      '<div class="df"><small>ROI saves</small><b>₹'+rs(r,2)+"</b><em>per case, when used</em></div></div>";
  }
  const ROICSS=`.lroi{display:flex;flex-wrap:wrap;gap:6px 16px;align-items:center;padding:8px 12px;border-top:1px solid #e1e4e7;flex:1 0 100%;color:#5d728c;font-size:13px}
.lroi small,.lroi em{display:block;font-size:11.5px;font-style:normal}.lroi>div b{font-size:15px}.lroi>div.on b{color:#102947;font-size:17px}.lroi>.df b{color:#13824a}
.lroi label,.roi-sw{display:inline-flex!important;align-items:center;gap:8px;margin:0;font-size:13px;font-weight:700;color:#102947;cursor:pointer;position:relative;white-space:nowrap}
.lroi input,.roi-sw input{position:absolute;opacity:0;width:1px!important;height:1px!important;min-height:0!important}
.lroi i,.roi-sw i{width:40px;height:22px;border-radius:11px;background:#aeb7c2;position:relative;flex:0 0 auto}.lroi i::after,.roi-sw i::after{content:"";position:absolute;left:3px;top:3px;width:16px;height:16px;border-radius:50%;background:#fff;transition:left .15s}
.lroi input:checked+i,.roi-sw input:checked+i{background:#ff6a13}.lroi input:checked+i::after,.roi-sw input:checked+i::after{left:21px}.lroi input:focus-visible+i,.roi-sw input:focus-visible+i{outline:2px solid #102947;outline-offset:2px}
@media(max-width:600px){.lroi{gap:6px 10px}.lroi label{flex:1 0 100%}.lroi>div{flex:1}}`;
  window.LWBLandingList={roiBox,roiCss,breakup,drawBreakup,openBreakup,build,land,roiOf,freeTxt,sheetRows,draw,open};
})();
