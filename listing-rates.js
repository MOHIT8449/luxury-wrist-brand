/* LUXURY WRIST BRAND ERP — selling rates of one pack: list rate, grade rates, order size rates and the price history (Mohit, 31 Dec 2026).
   Used by All Listings (A / B button) and Edit SKU ("Change rates"), in the place of the old Rate & Scheme page.
   LWBListingRates.open({db, anchor, pack, name, category, slabs, own, roi, roiCodes, canRoi, calc, saved})
     slabs: rows of lwb_rate_slabs; own: {code: rate}; roi: ROI ₹ of the pack; roiCodes: Set of grades that get it;
     calc(pack) -> {J: landing, mg(rate) -> margin, rt(margin) -> rate}; saved(result) runs after a save. */
(function(root){
  "use strict";
  const n=v=>{const x=Number(v);return Number.isFinite(x)?x:0},r2=v=>Math.round(+(v*100).toFixed(6))/100;
  const rs=v=>"₹"+Number(v).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
  const on=x=>x.active!==false,kind=x=>x.kind||"rule";
  // Date-wise price changes of one pack, from the Rate Ledger.
  async function history(db,pack,slabs){
    const [h,pp]=await Promise.all([db.from("lwb_rate_history").select("id,created_at,valid_from,created_by,rows").order("created_at",{ascending:false}).limit(500),db.rpc("lwb_rate_history_people")]);
    if(h.error)throw Error("History could not be loaded. Try again.");
    const who=pp.error?{}:pp.data||{},base=(slabs.find(x=>x.is_base)||{code:"s3"}).code,day=d=>new Date(d).toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata",day:"2-digit",month:"short",year:"numeric"});
    const labels=[["land","Landing"],[base,"List rate"],...slabs.filter(x=>on(x)&&!x.is_base).sort((a,b)=>(kind(a)==="rule")-(kind(b)==="rule")).map(x=>[x.code,x.name]),["gr","GR"],["mepd","MEPD"],["oms","OMS"],["fb","Free bottles"],["qps","QPS"],["wpl","WPL"],["roi","ROI"]];
    const list=(h.data||[]).slice().reverse().map(e=>{const at=day(e.created_at),from=e.valid_from?day(e.valid_from+"T00:00:00+05:30"):"";
      return {at:at+", "+new Date(e.created_at).toLocaleTimeString("en-IN",{timeZone:"Asia/Kolkata",hour:"numeric",minute:"2-digit"}).toUpperCase(),from:from===at?"":from,by:who[e.created_by]||"",row:(e.rows||[]).find(x=>x.name===pack.pack_name)}}).filter(e=>e.row);
    return root.LWBListingCalculator.changes(list,labels);
  }
  function open(o){
    const {pack,slabs}=o,c=o.calc(pack),roi=n(o.roi),base=slabs.find(x=>x.is_base)||{code:"s3"},own=x=>{const v=o.own[x.code];return v==null||v===""?null:+v};
    const ticks=o.roiCodes||new Set();
    return root.LWBListingCalculator.openGrades({anchor:o.anchor,name:o.name,category:o.category,pack:pack.pack_name+" · "+n(pack.case_config)+" / CS",roi,canRoi:!!o.canRoi,
      list:{code:base.code,note:base.name||"",rate:n(pack.slab3_rate)},
      grades:slabs.filter(x=>on(x)&&!x.is_base&&kind(x)!=="rule").map(x=>({code:x.code,name:x.name,rate:own(x),roi:roi>0&&ticks.has(x.code)})),
      sizes:slabs.filter(x=>on(x)&&!x.is_base&&kind(x)==="rule").map(x=>({code:x.code,name:x.name,rate:own(x),roi:false})),
      landing:list=>r2(o.calc({...pack,slab3_rate:list}).J),
      toMargin:(rate,ro)=>r2(c.mg(rate)+(ro?roi:0)),toRate:(m,ro)=>c.rt(r2(m-(ro?roi:0))),history:()=>history(o.db,pack,slabs),
      save:async({rates,roi:codes})=>{
        const lines=rates.map(g=>[g.name,(g.old==null?"not set":rs(g.old))+" → "+rs(g.rate)]);
        if(codes)lines.push(["Grades with ROI",slabs.filter(x=>codes.includes(x.code)).map(x=>x.name).join(", ")||"none"]);
        const ok=await root.LWBListingCalculator.review({title:"Save rates of "+pack.pack_name+"?",lines,note:"Used from today on every SKU of this pack. Old bills do not change."});
        if(!ok)return false;
        const {data,error}=await o.db.rpc("lwb_listing_rates_save",{p_pack:pack.id,p_rates:rates.map(({code,old,rate})=>({code,old,rate})),p_roi:codes});
        if(error)throw Error(error.message||"Rates not saved.");
        if(root.ERPShell&&root.ERPShell.toast)root.ERPShell.toast(rates.length?"Saved. "+rates.length+" rate"+(rates.length>1?"s":"")+" updated.":"Saved. ROI updated.","success");
        await o.saved(data);return true;
      }});
  }
  root.LWBListingRates={open,history};
})(window);
