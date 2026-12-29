/* LUXURY WRIST BRAND ERP — SKU Master add / edit popup in the Flipkart Seller Hub "Add a Single Listing" style
   (Mohit, 17 Dec 2026). Same fields, ids and save as before (sku-master.html); only the look changes:
   header with Save / Cancel, section tabs with filled counts (e.g. Listing Information (2/4)), sections with the label
   on the left and the box on the right, ⓘ help, red * for required, and a right panel with the photo and the title.
   Works in SKU Master and in All Listings (Add Listing / Edit SKU open this popup over the list). */
(function(){
  const $=id=>document.getElementById(id);
  const panel=$("skuFormPanel"),form=$("skuForm");
  if(!panel||!form||panel.dataset.fk)return;
  panel.dataset.fk="1";
  const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const SECS=[
    ["info","Listing Information",[["skuName","Name exactly as on the bill, e.g. 300ML THUMS UP MRP 20. PO, bills and stock use this name.","",1],
      ["company","Brand this SKU belongs to. It decides the brand filter, the unit and which rate list is used.",""],
      ["packUnit","Coca-Cola sells in Cases, Rajnigandha in IC. Same as company = the brand's unit.",""],
      ["category","Group used by MEPD scheme, filters and the rate pack (e.g. 250ML CSD).",""]]],
    ["price","Price Details",[["mrp","Printed MRP of one full case / IC. Used for MRP billing and the WhatsApp catalog.","INR"]]],
    ["scheme","Price & Scheme",[]],   // GR, OMS, MEPD, ROI, QPS and selling rates of the rate pack (sku-price.js section)
    ["pack","Packing & Weight",[["pcs","Bottles / packs in one case (or IC). Stock is kept in pieces.","PCS",1],
      ["weight","Weight of one case / IC. The PO weight and grade (ton slabs) use it.","KG"],
      ["palletCases","Cases (or IC) on one pallet / carton. Pallet orders use it.",""]]],
    ["tax","Tax Details",[["hsn","HSN code printed on the bill.",""],["gst","GST % for this item.","PERCENTAGE"]]],
    ["status","Status Details",[["active","Inactive SKUs are hidden from PO Entry and lists.",""]]]
  ];
  const st=document.createElement("style");
  st.textContent=`
#skuFormPanel.fkf{max-width:1080px!important;padding:0!important;border-radius:10px!important;overflow:hidden;font-family:inherit;color:#212121}
#skuFormPanel.fkf>.mp-x{display:none}
.fkf-head{display:flex;align-items:center;gap:12px;padding:14px 20px;border-bottom:1px solid #eef0f4;background:#fff;position:sticky;top:0;z-index:3}
.fkf-back{width:38px;height:38px;border:1px solid #dfe3ea;border-radius:6px;background:#fff;color:#235695;font-size:20px;line-height:1;cursor:pointer;display:grid;place-items:center;padding:0!important}
.fkf-head h2{margin:0!important;font-size:21px!important;font-weight:500!important;color:#212121}
.fkf-head .grow{flex:1}
.fkf-head .actions{margin:0!important;display:flex;gap:10px;flex-wrap:nowrap}
.fkf-head .actions button{height:40px;border-radius:6px!important;padding:0 18px!important;font-size:14.5px!important;font-weight:600!important;white-space:nowrap}
.fkf-head #saveBtn{background:#235695!important;color:#fff!important;border:1px solid #235695!important}
.fkf-head #clearBtn,.fkf-head .mp-cancel{background:#fff!important;color:#235695!important;border:1px solid #dfe3ea!important}
.fkf-tabs{display:flex;gap:6px;padding:0 20px;border-bottom:1px solid #eef0f4;overflow-x:auto;scrollbar-width:none;background:#fff;position:sticky;top:67px;z-index:2}
@media(min-width:761px){.fkf-tabs{gap:0;padding:0 12px}.fkf-tab{font-size:13.5px!important;padding:13px 6px!important;gap:5px!important}}
.fkf-tab{border:0;background:none!important;color:#333!important;font:inherit;font-size:15px!important;font-weight:400!important;padding:13px 10px!important;border-bottom:3px solid transparent!important;border-radius:0!important;white-space:nowrap;display:inline-flex;align-items:center;gap:8px;cursor:pointer}
.fkf-tab i{width:17px;height:17px;border-radius:50%;background:#c9ced6;display:inline-grid;place-items:center;color:#fff;font-size:11px;font-style:normal}
.fkf-tab.done i{background:#26a541}
.fkf-tab.on{color:#235695!important;border-bottom-color:#235695!important}
.fkf-body{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:0;background:#fff}
.fkf-main{padding:4px 24px 18px;max-height:calc(100vh - 220px);overflow:auto}
.fkf-sec{padding:16px 0 8px;border-bottom:1px solid #eef0f4}
.fkf-sec:last-child{border-bottom:0}.fkf-sec[hidden]{display:none}
.fkf-sec h3{margin:0 0 12px;font-size:17px;font-weight:500;color:#212121}
#skuForm .fkf-sec .fields{display:block!important}
.fkf-row{display:grid!important;grid-template-columns:170px 26px minmax(0,320px) auto;align-items:center;gap:0 10px;margin:0 0 14px}
.fkf-row[hidden]{display:none!important}
.fkf-row>label{margin:0!important;font-size:14.5px!important;font-weight:400!important;color:#333!important;line-height:1.3}
.fkf-row.req>label::after{content:" *";color:#e0245e;font-size:13px;vertical-align:top}
.fkf-row .erp-i,.fkf-row .fkf-i{width:17px;height:17px;border-radius:50%;border:1.3px solid #8a94a3;color:#6b7684;background:#fff;font:italic 600 11px/1 Georgia,serif;display:inline-grid;place-items:center;padding:0;cursor:help}
.fkf-row input,.fkf-row select{height:44px!important;border:1px solid #dfe3ea!important;border-radius:6px!important;padding:0 14px!important;font-size:14.5px!important;background:#fff!important;width:100%}
.fkf-row input:focus,.fkf-row select:focus{outline:none!important;border-color:#235695!important;box-shadow:0 0 0 2px #23569522!important}
.fkf-row input:disabled{background:#f5f6f8!important;color:#8a94a3}
.fkf-u{font-size:13px;color:#6b7684;letter-spacing:.3px}
#spSkuPrice{margin:4px 0 0}
.fkf-side{border-left:1px solid #eef0f4;padding:18px 18px;background:#fff}
.fkf-side h4{margin:0 0 4px;font-size:14.5px;font-weight:600;color:#333}
.fkf-title{font-size:14px;color:#212121;min-height:20px;margin:0 0 14px;line-height:1.4}
.fkf-title.empty{color:#8a94a3}
.fkf-tiles{display:flex;gap:10px;flex-wrap:wrap}
.fkf-tile{position:relative;width:110px;height:110px;border:1px solid #dfe3ea;border-radius:6px;background:#fafbfc;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;padding:6px;cursor:pointer;font-size:12px;color:#333;overflow:hidden}
.fkf-tile img{position:absolute;inset:6px 6px 24px;width:calc(100% - 12px);height:calc(100% - 30px);object-fit:contain}
.fkf-tile .ph{position:absolute;inset:14px 14px 30px;display:grid;place-items:center;color:#b6bec9;font-size:30px}
.fkf-tile b{font-weight:400;position:relative;background:#fafbfccc;padding:0 3px;border-radius:3px;white-space:nowrap;font-size:11.5px}
.fkf-tile b em{color:#e0245e;font-style:normal}
.fkf-tile .plus{position:absolute;top:5px;right:5px;width:18px;height:18px;border-radius:50%;background:#f0a500;color:#fff;font-weight:700;display:grid;place-items:center;font-size:14px;line-height:1}
.fkf-tip{font-size:12px;color:#6b7684;margin:10px 0 0}
.fkf-done{font-size:13px;color:#137333;background:#e6f6ec;border-radius:6px;padding:8px 10px;margin:14px 0 0}
.fkf-hints small.hint{margin:6px 0 0!important}
@media(max-width:760px){
  .fkf-head{padding:10px 12px;gap:8px}.fkf-head h2{font-size:17px!important}.fkf-back{width:32px;height:32px}
  .fkf-head .actions button{height:36px;padding:0 12px!important;font-size:13.5px!important}.fkf-head #clearBtn{display:none}
  .fkf-tabs{top:57px;padding:0 8px}.fkf-tab{font-size:13.5px!important;padding:10px 6px!important}
  .fkf-body{display:flex;flex-direction:column-reverse}
  .fkf-main{max-height:none;padding:0 14px 14px}
  .fkf-side{border-left:0;border-bottom:1px solid #eef0f4;padding:12px 14px;display:flex;gap:12px;align-items:flex-start}
  .fkf-side>div{flex:1;min-width:0}.fkf-tiles{flex:0 0 auto}.fkf-tile{width:84px;height:84px}.fkf-tip,.fkf-done{display:none}
  .fkf-row{grid-template-columns:minmax(0,1fr) 22px;gap:4px 6px;margin:0 0 12px}
  .fkf-row>label{grid-column:1}.fkf-row .erp-i,.fkf-row .fkf-i{grid-column:2;justify-self:end}
  .fkf-row>input,.fkf-row>select{grid-column:1/-1}
  .fkf-u{grid-column:1/-1;margin-top:-2px}
}`;
  document.head.appendChild(st);

  // --- build: header, tabs, sections, side panel ------------------------------------------------------
  panel.classList.add("fkf");
  const h2=$("formTitle"),acts=form.querySelector(".actions"),cancel=panel.querySelector(".mp-cancel"),x=panel.querySelector(".mp-x");
  const head=document.createElement("div");head.className="fkf-head";
  head.innerHTML='<button type="button" class="fkf-back" aria-label="Back">‹</button>';
  head.appendChild(h2);const g=document.createElement("span");g.className="grow";head.appendChild(g);
  if(cancel)acts.appendChild(cancel);
  head.appendChild(acts);
  form.prepend(head);
  head.querySelector(".fkf-back").onclick=()=>{(x||cancel)&&(x||cancel).click()};
  const tabs=document.createElement("div");tabs.className="fkf-tabs";head.after(tabs);
  const body=document.createElement("div");body.className="fkf-body";tabs.after(body);
  const main=document.createElement("div");main.className="fkf-main";body.appendChild(main);
  const side=document.createElement("div");side.className="fkf-side";body.appendChild(side);
  const oldFields=form.querySelector(".fields");
  for(const [id,title,list] of SECS){
    const sec=document.createElement("section");sec.className="fkf-sec";sec.id="fkf-"+id;
    sec.innerHTML="<h3>"+esc(title)+'</h3><div class="fields"></div>';
    const box=sec.querySelector(".fields");
    for(const [fid,tip,unit,req] of list){
      const inp=$(fid);if(!inp)continue;const row=inp.closest(".fields>div")||inp.parentElement;
      row.classList.add("fkf-row");if(req)row.dataset.req="1";
      const lab=row.querySelector("label"),i=document.createElement("span");i.className="fkf-i";i.textContent="i";i.title=tip;i.setAttribute("data-tip",tip);i.className="erp-i";i.setAttribute("role","img");i.setAttribute("aria-label",tip);
      lab.after(i);
      if(unit){const u=document.createElement("span");u.className="fkf-u";u.textContent=unit;row.appendChild(u)}
      box.appendChild(row);
    }
    if(id==="scheme"){const sp=$("spSkuPrice");if(sp)box.replaceWith(sp);sec.hidden=true}
    main.appendChild(sec);
  }
  // anything left in the old grid (future fields) goes to the first section
  if(oldFields){[...oldFields.children].forEach(r=>{r.classList.add("fkf-row");main.querySelector(".fkf-sec .fields").appendChild(r)});oldFields.remove()}
  const hints=document.createElement("div");hints.className="fkf-hints";panel.querySelectorAll(":scope>small.hint").forEach(h=>hints.appendChild(h));main.appendChild(hints);
  side.innerHTML='<div><h4>Product title will be shown here</h4><div class="fkf-title empty" id="fkfTitle"></div></div><div class="fkf-tiles" id="fkfTiles"></div><div class="fkf-tip" id="fkfTip"></div>';

  // --- live: required stars, counts, title, photo -----------------------------------------------------
  const visible=el=>!!el&&!el.closest("[hidden]");
  const filled=el=>el.tagName==="SELECT"?(el.id==="active"||el.value!==""):String(el.value||"").trim()!=="";
  function stars(){
    main.querySelectorAll(".fkf-row").forEach(r=>{const l=r.querySelector("label");if(!l)return;const t=l.textContent;const req=/\*\s*$/.test(t)||r.dataset.req==="1"&&!/optional/i.test(t);
      if(/\*\s*$/.test(t))l.textContent=t.replace(/\s*\*\s*$/,"");r.classList.toggle("req",req&&!/optional/i.test(l.textContent))});
  }
  let cur="info";
  function refresh(){
    stars();
    const sp=$("spSkuPrice"),sc=$("fkf-scheme");if(sc)sc.hidden=!sp||sp.hidden;   // a new SKU has no rate pack yet
    tabs.innerHTML=SECS.map(([id,title])=>{
      if(id==="scheme")return !sc||sc.hidden?"":'<button type="button" class="fkf-tab'+(cur===id?" on":"")+(sp.querySelector(".spi")?" done":"")+'" data-fkf="scheme"><i>✓</i>'+esc(title)+'</button>';
      const rows=[...main.querySelectorAll("#fkf-"+id+" .fkf-row")].filter(visible),ins=rows.map(r=>r.querySelector("input,select")).filter(Boolean);
      const n=ins.filter(filled).length,all=ins.length;
      return '<button type="button" class="fkf-tab'+(cur===id?" on":"")+(all&&n===all?" done":"")+'" data-fkf="'+id+'"><i>✓</i>'+esc(title)+" ("+n+"/"+all+")</button>"}).join("");
    const nm=String(($("skuName")||{}).value||"").trim(),cat=String(($("category")||{}).value||"").trim(),pcs=String(($("pcs")||{}).value||"").trim();
    const t=$("fkfTitle");t.textContent=nm?[nm,cat,pcs?pcs+" pcs":""].filter(Boolean).join(" · "):"Type the SKU name";t.classList.toggle("empty",!nm);
    const id=typeof editingId!=="undefined"?editingId:null,sku=id&&typeof skus!=="undefined"?skus.find(s=>s.id===id):null,url=sku&&sku.image_url;
    $("fkfTiles").innerHTML='<div class="fkf-tile" id="fkfPhoto" role="button" tabindex="0" title="'+(id?"Add / change photo":"Save the SKU first, then add its photo")+'">'+(url?'<img src="'+esc(url)+'" alt="" onerror="this.outerHTML=\'<span class=ph>🖼</span>\'">':'<span class="ph">🖼</span>')+'<span class="plus">+</span><b>Front view <em>*</em></b></div>';
    $("fkfTip").textContent=id?(url?"Tap the photo to change it.":"No photo yet: tap to add one."):typeof canEdit!=="undefined"&&!canEdit?"Admin / Sales Head add the photo.":"Photo can be added after Save.";
  }
  tabs.addEventListener("click",e=>{const b=e.target.closest("[data-fkf]");if(!b)return;cur=b.dataset.fkf;const s=$("fkf-"+cur);
    if(s){if(main.scrollHeight>main.clientHeight)main.scrollTo({top:s.offsetTop-main.offsetTop,behavior:"smooth"});else s.scrollIntoView({behavior:"smooth",block:"start"})}refresh()});
  main.addEventListener("scroll",()=>{let best="info";for(const [id] of SECS){const s=$("fkf-"+id);if(s&&!s.hidden&&s.offsetTop-main.offsetTop<=main.scrollTop+40)best=id}if(best!==cur){cur=best;refresh()}});
  side.addEventListener("click",e=>{if(!e.target.closest("#fkfPhoto"))return;const id=typeof editingId!=="undefined"?editingId:null;
    if(id&&typeof openPhoto==="function")openPhoto(id);else if(window.ERPShell)ERPShell.toast("Save the SKU first, then add its photo.","info")});
  form.addEventListener("input",refresh);form.addEventListener("change",refresh);
  const modal=panel.closest(".mp-modal");
  if(modal)new MutationObserver(()=>{if(!modal.hidden){cur="info";main.scrollTop=0;setTimeout(refresh,40)}}).observe(modal,{attributes:true,attributeFilter:["hidden"]});
  new MutationObserver(()=>setTimeout(refresh,0)).observe(h2,{childList:true,characterData:true,subtree:true});
  refresh();
})();
