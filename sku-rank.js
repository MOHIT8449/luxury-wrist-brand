/* LUXURY WRIST BRAND ERP — SKU lists: sequence first, then best-selling.
   Mohit (6 Nov 2026): in every SKU drop-down the SKU that sells the most comes first,
   SKUs that do not sell go last.
   Mohit (6 Dec 2026): SKU Master "Sequence" (seq_no, lwb_sku_sequence_setup.sql) decides the order:
   numbered SKUs first (1, 2, 3...), then the rest most sold first.

   LWBSkuRank.load(db)  -> Promise<Map(SKU NAME UPPER -> cases sold, last 90 days)>; cached per page.
                           Also reads the sequence from SKU Master.
   LWBSkuRank.sort(list, nameOf?) -> new array: sequence, then most sold, then A-Z.
   LWBSkuRank.seq(name) -> sequence number or null.  LWBSkuRank.orders(name) -> POs (90 days).
   Source: lwb_sku_sales_rank() (lwb_sku_sales_rank_setup.sql). Until that SQL runs, the latest
   1000 PO lines this login can read are counted instead. Any error = the list stays A-Z. */
(function(){
  if(window.LWBSkuRank)return;
  const key=s=>String(s||"").trim().toUpperCase();
  let rank=new Map(),pos=new Map(),seqs=new Map(),loading=null;
  async function fetchSeq(db){
    const m=new Map();
    for(let p=0;p<20;p++){
      const r=await db.from("sku_master").select("sku_name,seq_no").not("seq_no","is",null).range(p*1000,p*1000+999).then(x=>x,()=>({error:true}));
      if(r.error||!Array.isArray(r.data))break;
      r.data.forEach(x=>{const n=Number(x.seq_no);if(n>0)m.set(key(x.sku_name),n)});
      if(r.data.length<1000)break;
    }
    seqs=m;
  }
  async function fetchRank(db){
    const m=new Map(),po=new Map();
    const r=await db.rpc("lwb_sku_sales_rank",{p_days:90}).then(x=>x,()=>({error:true}));
    if(!r.error&&Array.isArray(r.data)){
      r.data.forEach(x=>{m.set(key(x.sku_key),Number(x.qty)||0);po.set(key(x.sku_key),Number(x.po_count)||0)});
      pos=po;return m;
    }
    const f=await db.from("order_items").select("*").order("id",{ascending:false}).limit(1000).then(x=>x,()=>({error:true}));
    (f.data||[]).forEach(i=>{
      const k=key(i.sku_name);if(!k)return;
      const q=Math.max(Number(i.loaded_qty??i.approved_qty??i.ordered_qty)||0,0);
      m.set(k,(m.get(k)||0)+q);
    });
    return m;
  }
  function load(db){
    if(!db)return Promise.resolve(rank);
    if(!loading)loading=Promise.all([fetchRank(db).then(m=>(rank=m),()=>rank),fetchSeq(db).catch(()=>null)]).then(()=>rank);
    return loading;
  }
  const qtyOf=name=>rank.get(key(name))||0;
  const seqOf=name=>seqs.get(key(name))||null;
  /* Pages that already have the SKU rows (with seq_no) can pass them in, so the order is right
     even before load() finishes. */
  function setSeq(rows){(rows||[]).forEach(x=>{const k=key(x&&x.sku_name),n=Number(x&&x.seq_no);if(!k)return;if(n>0)seqs.set(k,n);else seqs.delete(k)})}
  function cmp(a,b){
    const sa=seqOf(a),sb=seqOf(b);
    if(sa!==sb){if(sa==null)return 1;if(sb==null)return -1;return sa-sb}
    return (qtyOf(b)-qtyOf(a))||String(a||"").localeCompare(String(b||""),"en",{numeric:true});
  }
  function sort(list,nameOf){
    const nm=nameOf||(x=>x);
    return [...(list||[])].sort((a,b)=>cmp(nm(a),nm(b)));
  }
  /* PO / bill lines in sequence order: await LWBSkuRank.lines(db, rows) (any error = rows unchanged). */
  async function lines(db,rows,nameOf){try{await load(db)}catch(e){}return sort(rows||[],nameOf||(x=>x&&x.sku_name))}
  window.LWBSkuRank={load,sort,cmp,setSeq,lines,qty:qtyOf,seq:seqOf,orders:name=>pos.get(key(name))||0};
})();
