/* LUXURY WRIST BRAND ERP — Landing rate list, category wise (Mohit, 23 Dec 2026), opened from All Listings.
   Pack, GR and Landing in category order, no category lines in between (the tick boxes on top choose them; Mohit, 23 Dec 2026), with paise like All Listings; send it as an image or Excel.
   ROI of a pack = only the ROI typed on that listing (All Listings > calculator, or Edit SKU). The company no longer gives ROI on every
   category, so a pack without its own ROI has none (Mohit, 31 Dec 2026). Landing itself is without ROI; a pack that has ROI
   gets a "With ROI" line under it (Admin only; Sales Head sees landing without ROI).
   A free bottle pack says how many bottles are free on a case, in the list, the image and Excel (Mohit, 23 Dec 2026); that value is already in the landing.
   LWBLandingList.build(packs, {cats, landing}) -> [{cat, rows:[{name, gr, free, per, base, roi, why, pack}]}]
   LWBLandingList.open({groups, canRoi, pick, date}) shows the popup. */
(function(){
  const n=v=>(v===""||v==null||isNaN(+v))?0:+v;
  const key=v=>String(v||"").trim().toUpperCase();
  const r2=v=>Math.round(+(v*100).toFixed(6))/100;
  const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const rs=(v,d)=>Number(v).toLocaleString("en-IN",{minimumFractionDigits:d,maximumFractionDigits:d});
  const gr=v=>rs(v,v%1?2:0);
  const NOCAT="No category";

  const roiOf=p=>n(p&&p.roi);   // blank or 0 = no ROI on this pack
  function build(packs,o){
    const by=new Map();
    packs.filter(p=>p.active!==false).sort((a,b)=>n(a.sort_no)-n(b.sort_no)||String(a.pack_name).localeCompare(b.pack_name)).forEach(p=>{
      const cats=o.cats(p),names=[...new Set(cats.map(c=>String(c).trim()))];
      // A landing is shown only when it can be worked out: GR is a must, and a free bottle pack also needs its list rate.
      const why=!(n(p.gr)>0)?"GR not set":n(p.free_bottle)>0&&!(n(p.slab3_rate)>0)?"List rate not set":"";
      const row={name:p.pack_name,gr:n(p.gr),free:n(p.free_bottle),per:n(p.case_config),base:why?null:r2(o.landing(p)),roi:roiOf(p),why,pack:p};
      (names.length?names:[NOCAT]).forEach(c=>{if(!by.has(c))by.set(c,[]);by.get(c).push(row)});
    });
    const g=[...by].map(([cat,rows])=>({cat,rows}));
    return g.filter(x=>x.cat!==NOCAT).concat(g.filter(x=>x.cat===NOCAT));
  }
  // Shown with paise, the same number as All Listings (433.53; Mohit, 31 Dec 2026).
  const land=r=>r.base==null?null:r2(r.base);
  const withRoi=(r,on)=>on&&r.base!=null&&r.roi>0?r2(r.base-r.roi):null;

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
.ll-t col.g{width:90px}.ll-t col.l{width:156px}
.ll .ll-t th{position:sticky;top:0;background:#102947!important;color:#fff!important;text-align:left;padding:8px 16px;font-size:13px;font-weight:600;z-index:1}
.ll .ll-t th+th,.ll-t td+td{text-align:right}
.ll-t td{padding:7px 16px;border-bottom:1px solid #eef1f5;vertical-align:top}
.ll-t td:first-child{overflow-wrap:anywhere}
.ll-t td.g{color:#5b6675}.ll-t td.l b{font-size:15px;color:#102947}
.ll-t small{display:block;font-size:11.5px;color:#6b7684}.ll-t small.no,.ll-t small.fr{color:#b84300}.ll-t small.fr,.ll-t small.wr{font-weight:600}.ll-t small.wr{color:#13824a}
.ll-none{padding:28px 16px;text-align:center;color:#6b7684}
.ll-ft{display:flex;gap:8px;align-items:center;padding:10px 16px;border-top:1px solid #e7eaf0}
.ll-ft span{flex:1;min-width:0;font-size:12.5px;color:#6b7684}
.ll-ft button{height:38px;border-radius:6px;font:inherit;font-weight:600;font-size:14px;padding:0 14px;cursor:pointer;white-space:nowrap}
.ll .ll-ft #llXls{background:#fff!important;color:#102947!important;border:1px solid #b9c3d0!important}
.ll .ll-ft #llImg{background:#102947!important;color:#fff!important;border:1px solid #102947!important}
.ll-ft button:disabled{opacity:.5;cursor:default}
@media(max-width:760px){.ll{padding:0;place-items:end center}.ll-box{border-radius:12px 12px 0 0;max-height:94dvh}
.ll-hd,.ll-ft,.ll-cats{padding-left:12px;padding-right:12px}.ll-hd b{font-size:16px}.ll-t th,.ll-t td,.ll .ll-t th{padding-left:12px;padding-right:12px}
.ll-t col.g{width:74px}.ll-t col.l{width:138px}.ll-ft{padding-bottom:calc(10px + env(safe-area-inset-bottom))}}`;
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
    let y=HH;c.fillStyle="#102947";c.fillRect(0,y,W,TH);
    t("Pack",P,y+TH/2,"600 15px","#fff");if(rows.some(r=>r.free>0))t("Free bottles",XF,y+TH/2,"600 15px","#fff","right");t("GR",XG,y+TH/2,"600 15px","#fff","right");t("Landing",W-P,y+TH/2,"600 15px","#fff","right");y+=TH;
    rows.forEach(r=>{const l=land(r),wr=withRoi(r,on);
      t(r.name,P,y+RH/2,"500 16px","#212121","left",XF-P-125);if(r.free>0)t(btl(r.free)+(r.per>0?" on "+btl(r.per):""),XF,y+RH/2,"700 16px","#b84300","right");t(r.gr>0?gr(r.gr):"—",XG,y+RH/2,"500 16px","#5b6675","right");
      if(wr!=null)t("With ROI ₹"+rs(wr,2),W-P,y+RH/2+10,"600 12.5px","#13824a","right");
      t(l==null?r.why:"₹"+rs(l,2),W-P,y+RH/2-(wr!=null?7:0),l==null?"500 14px":"700 17px",l==null?"#b84300":"#102947","right");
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
    const roi=flat(groups).some(r=>withRoi(r,on)!=null);   // the With ROI column comes only when a pack has it
    const out=[["LUXURY WRIST BRAND — Landing rate list"],[date],[],["Category","Pack","Case bottles","Free bottles / case","GR","Landing",...(roi?["With ROI"]:[])]];
    groups.forEach(g=>g.rows.forEach(r=>out.push([g.cat,r.name,r.per||"",r.free||"",r.gr>0?r.gr:"",land(r)??r.why,...(roi?[withRoi(r,on)??""]:[])])));
    return out;
  }
  async function excel(groups,on,date,file){
    if(!window.XLSX)await new Promise((ok,no)=>{const t=document.createElement("script");t.src="/vendor/xlsx-0.20.3.full.min.js";t.onload=ok;t.onerror=()=>no(Error("Could not load Excel tool. Check internet."));document.head.appendChild(t)});
    const sh=XLSX.utils.aoa_to_sheet(sheetRows(groups,on,date));sh["!cols"]=[{wch:16},{wch:34},{wch:12},{wch:18},{wch:10},{wch:18},{wch:12}];
    const b=XLSX.utils.book_new();XLSX.utils.book_append_sheet(b,sh,"Landing");XLSX.writeFile(b,file+".xlsx");
  }

  function open(o){
    css();
    const groups=o.groups,pick=new Set(o.pick&&groups.some(g=>g.cat===o.pick)?[o.pick]:groups.map(g=>g.cat));
    const on=!!o.canRoi,back=document.activeElement;
    const w=document.createElement("div");w.className="ll";w.id="ll";
    w.innerHTML='<div class="ll-box" role="dialog" aria-modal="true" aria-labelledby="llT"><div class="ll-hd"><b id="llT">Landing rate list</b>'+
      '<button type="button" class="x" data-llx aria-label="Close">✕</button></div>'+
      '<div class="ll-cats" id="llCats"></div><div class="ll-list" id="llList"></div>'+
      '<div class="ll-ft"><span id="llNote"></span><button type="button" id="llXls">Excel</button><button type="button" id="llImg">Image</button></div></div>';
    document.body.appendChild(w);
    const $=id=>w.querySelector("#"+id),shown=()=>groups.filter(g=>pick.has(g.cat));
    function paint(){
      const all=pick.size===groups.length;
      $("llCats").innerHTML='<label class="'+(all?"on":"")+'"><input type="checkbox" data-all'+(all?" checked":"")+">All</label>"+
        groups.map((g,i)=>'<label class="'+(pick.has(g.cat)?"on":"")+'"><input type="checkbox" data-i="'+i+'"'+(pick.has(g.cat)?" checked":"")+">"+esc(g.cat)+"</label>").join("");
      const list=shown(),rows=flat(list),k=rows.length;
      $("llList").innerHTML=list.length?'<table class="ll-t" data-cf-off><colgroup><col><col class="g"><col class="l"></colgroup><thead><tr><th>Pack</th><th>GR</th><th>Landing</th></tr></thead><tbody>'+
        rows.map(r=>{const l=land(r),wr=withRoi(r,on);
          return "<tr><td>"+esc(r.name)+(r.free>0?'<small class="fr">'+esc(freeTxt(r))+"</small>":"")+'</td><td class="g">'+(r.gr>0?gr(r.gr):"—")+'</td><td class="l">'+(l==null?'<small class="no">'+esc(r.why)+"</small>":"<b>₹"+rs(l,2)+"</b>"+(wr!=null?'<small class="wr">With ROI ₹'+rs(wr,2)+"</small>":""))+"</td></tr>"}).join("")+"</tbody></table>"
        :'<div class="ll-none">'+(groups.length?"Tick a category to see its packs.":"No rate pack found.")+"</div>";
      $("llNote").textContent=k+" pack"+(k===1?"":"s");
      $("llXls").disabled=$("llImg").disabled=!list.length;
    }
    function close(){document.removeEventListener("keydown",esck,true);w.remove();if(back&&back.focus)back.focus()}
    const esck=e=>{if(e.key==="Escape"){e.stopPropagation();close()}};
    document.addEventListener("keydown",esck,true);
    w.addEventListener("click",e=>{if(e.target===w||e.target.closest("[data-llx]"))close()});
    w.addEventListener("change",e=>{const t=e.target;
      if(t.dataset.all!=null){pick.clear();if(t.checked)groups.forEach(g=>pick.add(g.cat))}
      else if(t.dataset.i!=null){const c=groups[+t.dataset.i].cat;t.checked?pick.add(c):pick.delete(c)}
      else return;
      const f=t.dataset.all!=null?"[data-all]":'[data-i="'+t.dataset.i+'"]';
      paint();w.querySelector(f).focus()});
    const file=()=>"Landing-rate-list-"+o.day;
    const run=async(b,fn)=>{b.disabled=true;try{await fn(shown(),on,o.date,file())}catch(e){await ERPShell.alert("Rate list not made: "+e.message)}finally{b.disabled=!shown().length}};
    $("llImg").onclick=e=>run(e.currentTarget,image);$("llXls").onclick=e=>run(e.currentTarget,excel);
    paint();w.querySelector(".x").focus({preventScroll:true});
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
  window.LWBLandingList={roiBox,roiCss,build,land,withRoi,roiOf,freeTxt,sheetRows,draw,open};
})();
