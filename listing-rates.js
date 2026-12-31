/* LUXURY WRIST BRAND ERP — grade rates of one pack and the price history (Mohit, 31 Dec 2026).
   No list rate on any page (Mohit, 31 Dec 2026). The base row stays in the database only because the landing of a free bottle pack takes off our
   margin on those bottles: it is kept equal to the rate of grade C, in the same save.
   The old rates by party / transport / weight are switched off (lwb_grade_rates_only_setup.sql).
   Used by All Listings (A / B button) and Edit SKU ("Change rates"), in the place of the old Rate & Scheme page.
   LWBListingRates.open({db, anchor, pack, name, category, slabs, own, roi, calc, saved})
     slabs: rows of lwb_rate_slabs; own: {code: rate}; roi: ROI ₹ typed on the pack (0 = none, or not shown to this user);
     it counts in the margin of every rate of this pack and nowhere else (no ROI mark per grade since 31 Dec 2026, Mohit);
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
    const who=pp.error?{}:pp.data||{},day=d=>new Date(d).toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata",day:"2-digit",month:"short",year:"numeric"});
    const labels=[["land","Landing"],...slabs.filter(x=>on(x)&&!x.is_base&&kind(x)!=="rule").map(x=>[x.code,x.name]),["gr","GR"],["mepd","MEPD"],["oms","OMS"],["fb","Free bottles"],["qps","QPS"],["wpl","WPL"],["roi","ROI"]];
    const list=(h.data||[]).slice().reverse().map(e=>{const at=day(e.created_at),from=e.valid_from?day(e.valid_from+"T00:00:00+05:30"):"";
      return {at:at+", "+new Date(e.created_at).toLocaleTimeString("en-IN",{timeZone:"Asia/Kolkata",hour:"numeric",minute:"2-digit"}).toUpperCase(),from:from===at?"":from,by:who[e.created_by]||"",row:(e.rows||[]).find(x=>x.name===pack.pack_name)}}).filter(e=>e.row);
    return root.LWBListingCalculator.changes(list,labels);
  }
  function open(o){
    const {pack,slabs}=o,c=o.calc(pack),roi=n(o.roi),base=slabs.find(x=>x.is_base),own=x=>{const v=o.own[x.code];return v==null||v===""?null:+v};
    return root.LWBListingCalculator.openGrades({anchor:o.anchor,name:o.name,category:o.category,pack:pack.pack_name+" · "+n(pack.case_config)+" / CS",roi,
      grades:slabs.filter(x=>on(x)&&!x.is_base&&kind(x)!=="rule").map(x=>({code:x.code,name:x.name,rate:own(x),ref:x.name==="C"})),
      landing:rate=>r2(rate==null?c.J:o.calc({...pack,slab3_rate:rate}).J),
      toMargin:rate=>r2(c.mg(rate)+roi),toRate:m=>c.rt(r2(m-roi)),history:()=>history(o.db,pack,slabs),
      save:async({rates})=>{
        const lines=rates.map(g=>[g.name,(g.old==null?"not set":rs(g.old))+" → "+rs(g.rate)]);
        const ok=await root.LWBListingCalculator.review({title:"Save rates of "+pack.pack_name+"?",lines,note:"Used from today on every SKU of this pack. Old bills do not change."});
        if(!ok)return false;
        const list=n(pack.slab3_rate),c1=rates.find(g=>slabs.some(x=>x.code===g.code&&x.name==="C"));
        const {data,error}=await o.db.rpc("lwb_listing_rates_save",{p_pack:pack.id,p_rates:rates.map(({code,old,rate})=>({code,old,rate})).concat(base&&c1&&c1.rate!==list?[{code:base.code,old:list||null,rate:c1.rate}]:[]),p_roi:null});
        if(error)throw Error(error.message||"Rates not saved.");
        if(root.ERPShell&&root.ERPShell.toast)root.ERPShell.toast("Saved. "+rates.length+" rate"+(rates.length>1?"s":"")+" updated.","success");
        await o.saved(data);return true;
      }});
  }
  root.LWBListingRates={open,history};
})(window);
