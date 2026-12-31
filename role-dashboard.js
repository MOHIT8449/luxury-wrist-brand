/* LUXURY WRIST BRAND ERP — role-wise home Dashboard (Admin, Sales Head, Accounts, Godown Manager, Salesman).
   dashboard.html calls LWBRoleDash.start({client, role, uid, plan}) for these roles; other roles keep the
   old Dashboard. Read-only: it only reads data that the existing pages already read (no SQL of its own).
   Every card loads on its own; a card whose data is not allowed or not installed is simply left out. */
(function(){
  if(window.LWBRoleDash)return;
  const esc=v=>String(v==null?"":v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const num=v=>{const n=Number(v);return Number.isFinite(n)?n:0};
  const fmt=n=>Math.round(num(n)).toLocaleString("en-IN");
  const rs=n=>(num(n)<0?"−":"")+"₹"+Math.abs(Math.round(num(n))).toLocaleString("en-IN");
  const lakh=n=>{n=num(n);const a=Math.abs(n);return a>=1e7?"₹"+(n/1e7).toFixed(2)+" Cr":a>=1e5?"₹"+(n/1e5).toFixed(1)+" L":rs(n)};
  const pct=(a,b)=>b>0?Math.round(a/b*100):null;
  const istDay=v=>{const t=Date.parse(v);return isNaN(t)?"":new Date(t+19800000).toISOString().slice(0,10)};
  const today=()=>istDay(new Date().toISOString());
  const shift=(d,n)=>new Date(Date.parse(d+"T12:00:00Z")+n*864e5).toISOString().slice(0,10);
  const days=(a,b)=>Math.round((Date.parse(b+"T12:00:00Z")-Date.parse(a+"T12:00:00Z"))/864e5);
  const dmy=v=>window.LWBDate?LWBDate.d(v):String(v||"");
  const dm=d=>String(d).slice(8,10)+"/"+String(d).slice(5,7);
  const key=v=>String(v==null?"":v).toUpperCase().replace(/[^A-Z0-9]+/g," ").trim();
  const st=o=>String((o&&o.status)||"").toLowerCase().trim().replace(/[\s-]+/g,"_");
  const WAIT=["","pending","submitted","pending_manager","pending_approval","pending_review","new"];
  const OFF=["cancelled","canceled","rejected"];
  const OPEN=["pending_approval","approved","transport_allocated","loading","loaded"];
  const APPROVAL_HOURS=12;
  const ORDER_COLS="id,order_no,order_date,created_at,customer_name,sales_person,transportation,status,total_qty,total_amount,total_weight,created_by,priority";
  let C=null,ROLE="",UID="",PLAN=null,box=null,seq=0,BIZ=null,BIZFRESH=false;
  // Speed (19 Nov 2026): reads made in the last minute are used again, so changing the brand in the top bar
  // (or the dashboard drawing again) does not ask the database for the same rows. Refresh clears it.
  const MEMO=new Map(),MEMO_MS=60e3;
  function memo(k,f){const h=MEMO.get(k);if(h&&Date.now()-h.at<MEMO_MS)return h.p;
    const p=Promise.resolve().then(f);MEMO.set(k,{p,at:Date.now()});p.then(v=>{if(v==null)MEMO.delete(k)},()=>MEMO.delete(k));return p}
  const rpcM=(name,args)=>memo("rpc:"+name+":"+JSON.stringify(args||{}),()=>safe(C.rpc(name,args)));
  let ITEMS={at:0,by:new Map()};
  // Company / brand filter (brand-filter.js, lwb_company_brand_setup.sql): list = my companies,
  // id = chosen brand ("" = all), map = SKU -> company. Chips for Admin and Sales Head.
  const BR={list:[],id:"",map:null,allow:null,all:[]};
  const BRAND_ROLES=["admin","manager","accounts"];   // accounts: outstanding / on-vehicle POs follow the top bar brand (Mohit 6 Dec 2026)

  /* ---------- small helpers ---------- */
  const safe=p=>Promise.resolve(p).then(r=>r&&r.error?null:r?("data" in r?r.data:r):null).catch(()=>null);
  const hidden=()=>{try{return ERPShell.hiddenPages()}catch(e){return []}};
  // Payment hide ON (erp-shell.js, lwb_pay_hide_setup.sql): no money cards, no links to the closed payment pages.
  const PH=()=>!!(window.ERPShell&&ERPShell.payHidden&&ERPShell.payHidden());
  const can=h=>!hidden().includes(String(h).split(/[?#]/)[0])&&!(window.ERPShell&&ERPShell.payPage&&ERPShell.payPage(h));
  const go=(h,t)=>h&&can(h)?'<a href="'+esc(h)+'">'+t+"</a>":"";
  // Count card → list popup (erp-list.js). lst(title, sub, rows|loader, cols, page) returns an id
  // the card carries in data-list; paint() makes those cards open the list.
  let LISTS=new Map(),LN=0;
  function lst(title,sub,rows,cols,page){
    const id="l"+(++LN);
    LISTS.set(id,()=>({title,sub,cols:cols||OCOLS,rows:typeof rows==="function"?undefined:rows,load:typeof rows==="function"?rows:undefined,
      page:page&&can(page)?page:undefined,pageText:"Open page →",onRow:cols?undefined:o=>{if(o&&o.id&&can("warehouse-orders.html")&&["admin","manager"].includes(ROLE))location.href="warehouse-orders.html?order="+encodeURIComponent(o.id)}}));
    return id;
  }
  const dlA=id=>id?' data-list="'+id+'"':"";
  function kpi(tone,label,value,foot,href,list){
    const tag=href&&can(href)?'a href="'+esc(href)+'"':"div";
    return "<"+tag+' class="rd-kpi rd-'+tone+'"'+dlA(list)+"><small>"+esc(label)+"</small><b>"+value+"</b><span>"+(foot||"")+"</span></"+tag.split(" ")[0]+">";
  }
  // Card titles start with an emoji; show a matching line icon instead.
  const RD_IC={"⚠️":'<path d="M12 3 2 21h20z"/><path d="M12 10v5M12 18h.01"/>',"✔️":'<path d="M4 12l5 5L20 6"/>',"🌙":'<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    "🎯":'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',"🏆":'<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 21h8M9 17h6"/>',
    "🏷️":'<path d="M3 3h8l10 10-8 8L3 11z"/><circle cx="7.5" cy="7.5" r="1.5"/>',"💰":'<rect x="2" y="6" width="20" height="13" rx="2"/><path d="M16 12.5h2M2 10h20"/>',"💳":'<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
    "📅":'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',"📈":'<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',"📍":'<path d="M12 22s7-7 7-12a7 7 0 0 0-14 0c0 5 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>',
    "📝":'<path d="M5 3h10l4 4v14H5z"/><path d="M9 12h6M9 16h6"/>',"📦":'<path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 7v10l9 4 9-4V7M12 11v10"/>',"🔥":'<path d="M12 22a7 7 0 0 0 7-7c0-4-3-6-4-10-2 2-3 4-3 6-1-1-2-2-2-4-2 2-5 5-5 8a7 7 0 0 0 7 7z"/>',
    "🚚":'<path d="M2 6h11v10H2z"/><path d="M13 9h4l4 4v3h-8"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',"🧾":'<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/>'};
  RD_IC["🚛"]=RD_IC["🚚"];
  const rdTitle=t=>{const m=/^(\S+)\s+/.exec(t),p=m&&RD_IC[m[1]];return p?'<span class="rd-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'+p+"</svg></span>"+t.slice(m[0].length):t};
  const card=(title,link,body,note,id)=>'<section class="rd-card"'+(id?' id="'+id+'"':"")+"><h2>"+rdTitle(title)+(link||"")+"</h2>"+body+(note?'<div class="rd-note">'+note+"</div>":"")+"</section>";
  const badge=(c,t)=>'<span class="rd-b rd-b-'+c+'">'+t+"</span>";
  const bar=(p,c)=>'<div class="rd-bar'+(c?" rd-bar-"+c:"")+'"><i style="width:'+Math.max(0,Math.min(100,p||0))+'%"></i></div>';
  const step=(n,label,extra,hot,href,list)=>{const t=href&&can(href)?'a href="'+esc(href)+'"':"div";
    return "<"+t+' class="rd-step'+(hot?" hot":"")+'"'+dlA(list)+'><b>'+n+"</b><small>"+label+"</small>"+(extra?"<i>"+extra+"</i>":"")+"</"+t.split(" ")[0]+">"};
  const dot=(c,html)=>'<div class="rd-alert"><span class="rd-dot rd-dot-'+c+'"></span><span>'+html+"</span></div>";
  const ago=v=>{const m=Math.max(0,Math.round((Date.now()-Date.parse(v))/6e4));return m<60?m+" min":m<1440?Math.floor(m/60)+" h "+(m%60)+" min":Math.floor(m/1440)+" days"};
  const sum=(a,f)=>a.reduce((n,x)=>n+num(f(x)),0);
  const STN=o=>{const s=st(o);return s===""?"Pending":s.replace(/_/g," ").replace(/\b\w/g,c=>c.toUpperCase())};
  const OCOLS=[{t:"PO No.",v:"order_no"},{t:"Date",v:o=>o.order_date||o.created_at,date:true},{t:"Party",v:"customer_name"},
    {t:"Salesman",v:o=>takerOf(o,TEAM||[])},{t:"Cases",v:"total_qty",num:true,sum:true,dec:0},{t:"Weight kg",v:"total_weight",num:true,sum:true,dec:0},
    {t:"Amount",v:"total_amount",money:true,sum:true},{t:"Status",v:o=>(o.priority&&o.priority!=="NORMAL"?o.priority+" · ":"")+STN(o)}];
  const PCOLS=[{t:"Party",v:"party"},{t:"Due",v:"due",money:true,sum:true},{t:"Oldest bill (days)",v:"oldest",num:true,dec:0}];
  const SCOLS=[{t:"SKU",v:"sku"},{t:"In godown",v:"have",num:true,sum:true,dec:0},{t:"Ordered",v:"need",num:true,sum:true,dec:0},{t:"Short",v:"short",num:true,sum:true,dec:0},{t:"Coming",v:"transit",num:true,sum:true,dec:0}];
  const ACOLS=[{t:"Date",v:"date",date:true},{t:"Head",v:"category"},{t:"Party",v:"party"},{t:"Mode",v:"mode"},{t:"PO / Ref",v:l=>[l.order_no,l.ref].filter(Boolean).join(" · ")},{t:"Remark",v:"remark"},{t:"Amount",v:"amount",money:true,sum:true}];
  const delivered=(from,to)=>async()=>{const r=await C.rpc("lwb_po_summary_orders",{p_bucket:"delivered",p_from:from,p_to:to});if(r.error)throw r.error;return r.data||[]};
  const live=o=>!OFF.includes(st(o));
  // Where the pending-delivery POs are stuck, and how many are older than 7 days (Mohit, 16 Nov 2026).
  function pendSplit(rows){
    const G=[["waiting approval",x=>WAIT.includes(x)],["approved, no driver",x=>x==="approved"],["driver assigned",x=>x==="transport_allocated"||x==="allocated"],
      ["loading / loaded",x=>x==="loading"||x==="loaded"],["billed, not marked delivered",x=>x==="invoiced"||x==="dispatched"]];
    const n=new Map(),wk=shift(today(),-6);let old=0,other=0;
    for(const o of rows){const s2=st(o),g=G.find(x=>x[1](s2));if(g)n.set(g[0],(n.get(g[0])||0)+1);else other++;
      const d=String(o.order_date||o.created_at||"").slice(0,10);if(d&&d<wk)old++}
    const parts=G.filter(g=>n.get(g[0])).map(g=>n.get(g[0])+" "+g[0]);if(other)parts.push(other+" other");
    return fmt(rows.length)+" POs: "+parts.join(" · ")+(old?" | "+fmt(old)+" are older than 7 days (oldest on top)":"");
  }

  async function ordersFrom(from){
    const out=[];
    for(let page=0;page<20;page++){
      const r=await C.from("orders").select(ORDER_COLS).gte("order_date",from+"T00:00:00+05:30").order("order_date").range(page*1000,page*1000+999);
      if(r.error)throw r.error;
      out.push(...(r.data||[]));if((r.data||[]).length<1000)break;
    }
    return out;
  }
  // This month (and the last 7 days) plus every order still open, however old.
  function loadOrders(){return memo("orders",loadOrders0)}
  async function loadOrders0(){
    const t=today(),from=[t.slice(0,8)+"01",shift(t,-6)].sort()[0];
    const [a,b]=await Promise.all([ordersFrom(from).catch(()=>null),safe(C.from("orders").select(ORDER_COLS).in("status",OPEN).limit(3000))]);
    if(!a&&!b)return null;
    const m=new Map();for(const o of (a||[]).concat(b||[]))m.set(o.id,o);
    return [...m.values()].map(o=>({...o,day:istDay(o.order_date||o.created_at)}));
  }
  // SKU lines of POs: lines read in the last minute are kept per PO; only missing POs are read,
  // 150 POs a request, 4 requests at a time (was one after another).
  const ITEM_COLS="order_id,sku_name,ordered_qty,approved_qty,loaded_qty,rate";
  async function itemsOf(ids,cols){
    if(Date.now()-ITEMS.at>MEMO_MS)ITEMS={at:Date.now(),by:new Map()};
    const by=ITEMS.by,want=[...new Set((ids||[]).filter(Boolean))],miss=want.filter(id=>!by.has(id));
    const parts=[];for(let i=0;i<miss.length;i+=150)parts.push(miss.slice(i,i+150));
    for(let i=0;i<parts.length;i+=4){
      const rs=await Promise.all(parts.slice(i,i+4).map(part=>{const p=C.from("order_items").select(ITEM_COLS).in("order_id",part).then(r=>({r,part}));
        for(const id of part)by.set(id,p);return p}));
      for(const {r,part} of rs){if(r.error){for(const id of part)by.delete(id);return null}
        const g=new Map(part.map(id=>[id,[]]));for(const x of r.data||[])if(g.has(x.order_id))g.get(x.order_id).push(x);
        for(const [id,l] of g)by.set(id,l)}
    }
    const out=[];
    for(const id of want){let l=by.get(id);if(l&&typeof l.then==="function"){const {r,part}=await l;if(r.error)return null;
      l=(r.data||[]).filter(x=>x.order_id===id);by.set(id,l)}
      if(l)out.push(...l)}
    return out;
  }
  const qtyOf=it=>it.approved_qty!=null?num(it.approved_qty):num(it.ordered_qty);
  // Pack unit: Rajnigandha boxes, Coca-Cola cases. "cs" / "box" per SKU; totals say cases,
  // boxes, or qty when the shown brands sell in both.
  const uOf=sku=>BR.map&&window.LWBBrand&&LWBBrand.unitByName(sku,BR.map,BR.all)==="BOX"?"IC":"cs";
  const qWord=()=>{const L=BR.allow?BR.all.filter(c=>BR.allow.has(c.id)):BR.all.filter(c=>c.active!==false),b=L.filter(c=>c.pack_unit==="BOX").length;
    return !b?"cases":b===L.length?"IC":"qty"};
  const brandOf=sku=>BR.map?(BR.map.get(LWBBrand.skuKey(sku))||""):"";
  const inBrand=sku=>!BR.allow||BR.allow.has(brandOf(sku));
  // With a brand chosen, each order keeps only that brand's share (by line value) of its amount, cases and weight.
  async function brandOrders(orders){
    if(!orders||!BR.allow||!BR.map)return orders;
    const items=await itemsOf(orders.map(o=>o.id));if(!items)return orders;
    const by=new Map();for(const it of items){const x=by.get(it.order_id)||{all:0,mine:0,cs:0};const v=qtyOf(it)*num(it.rate);x.all+=v;if(inBrand(it.sku_name)){x.mine+=v;x.cs+=qtyOf(it)}by.set(it.order_id,x)}
    return orders.map(o=>{const x=by.get(o.id);if(!x||!x.cs)return null;const f=x.all>0?x.mine/x.all:1;
      return {...o,total_amount:num(o.total_amount)*f,total_qty:x.cs,total_weight:num(o.total_weight)*f}}).filter(Boolean);
  }
  // Company targets of the chosen brands as one list: company total (else salesmen summed) + per salesman.
  function brandTargets(list){
    const rows=(list||[]).filter(x=>BR.allow.has(x.company_id)),by=new Map();let total=0;
    for(const c of BR.allow){const r=rows.filter(x=>x.company_id===c),co=r.find(x=>!x.salesman_id);total+=co?num(co.target_amount):sum(r.filter(x=>x.salesman_id),x=>x.target_amount)}
    for(const x of rows)if(x.salesman_id)by.set(x.salesman_id,(by.get(x.salesman_id)||0)+num(x.target_amount));
    return [{salesman_id:null,target_amount:total}].concat([...by].map(([k,v])=>({salesman_id:k,target_amount:v})));
  }
  const loadOrdersB=()=>loadOrders().then(brandOrders);
  async function overview(){
    if(!BR.list.length)return null;
    const t=today();return rpcM("lwb_company_overview",{p_from:t.slice(0,8)+"01",p_to:t}).then(o=>o&&PH()?{...o,outstanding:null,payable:null}:o);
  }
  // Brand-wise: this month's sales vs target, market outstanding, money to pay the company.
  function brandCard(ov){
    if(!ov||!ov.companies||!ov.companies.length)return "";
    const pay=!!ov.payable,out=!!ov.outstanding,G=(o,id)=>(o&&o[id])||{};
    const rows=ov.companies.map(c=>{const M=G(ov.month_sales,c.id),T=G(ov.targets,c.id),D=G(ov.outstanding,c.id),P=G(ov.payable,c.id),p=pct(num(M.amount),num(T.amount));
      return "<tr"+(BR.id===c.id?' class="rd-hl"':"")+'><td><span class="rd-dot" style="background:'+esc(c.color)+'"></span><b>'+esc(c.name)+"</b>"+(num(T.amount)?bar(p,p<50?"red":p<75?"amb":""):"")+'</td><td class="n">'+lakh(M.amount)+"<small>"+(num(T.amount)?p+"% of "+lakh(T.amount):"no target")+"</small></td>"+
        (out?'<td class="n">'+lakh(D.due)+(num(D.overdue)?'<small class="dn">'+lakh(D.overdue)+" late</small>":"")+"</td>":"")+
        (pay?'<td class="n">'+lakh(P.balance)+(num(P.overdue)?'<small class="dn">'+lakh(P.overdue)+" late</small>":P.next_due?"<small>by "+dmy(P.next_due)+"</small>":"")+"</td>":"")+"</tr>"}).join("");
    const none=num(ov.skus_without_company);
    return card("🏷️ Brand-wise — "+new Date().toLocaleDateString("en-IN",{month:"long"}),go("companies.html","Company / Brand →"),'<div class="rd-scroll"><table class="rd-brand"><thead><tr><th>Brand</th><th class="n">Sales</th>'+(out?'<th class="n">To collect</th>':"")+(pay?'<th class="n">To pay co.</th>':"")+"</tr></thead><tbody>"+rows+"</tbody></table></div>",
      !ov.limited&&none?none+" SKU"+(none==1?"":"s")+" without company · set in SKU Master":"Late = past party / company credit days");
  }
  // Cases ordered on approved / not yet loaded orders vs godown stock (lwb_po_stock).
  async function stockCheck(orders){
    if(!orders)return null;
    const open=orders.filter(o=>["approved","transport_allocated","loading"].includes(st(o)));
    const [stock,items]=await Promise.all([rpcM("lwb_po_stock"),itemsOf(open.map(o=>o.id))]);
    if(!stock||!stock.length||!items)return null;
    const g=new Map(stock.map(s=>[key(s.sku_name),s])),need=new Map();
    for(const it of items){if(!inBrand(it.sku_name))continue;const k=key(it.sku_name);const x=need.get(k)||{sku:String(it.sku_name||"").trim(),cases:0};x.cases+=qtyOf(it);need.set(k,x)}
    if(BR.allow&&BR.map)for(const s of stock)if(!need.has(key(s.sku_name))&&!inBrand(s.sku_name))g.delete(key(s.sku_name));
    return [...need.entries()].map(([k,x])=>{const s=g.get(k),have=s?num(s.godown_cases):0;return {sku:x.sku,need:x.cases,have,transit:s?num(s.transit_cases):0,short:Math.max(0,x.cases-have)}})
      .filter(x=>x.need>0).sort((a,b)=>b.short-a.short||(a.have-a.need)-(b.have-b.need));
  }
  async function salesTeam(){
    const t=today(),[team,tg]=await Promise.all([rpcM("lwb_sales_team"),memo("targets:"+t.slice(0,8),()=>safe(C.from("lwb_sales_targets").select("*").eq("month",t.slice(0,8)+"01")))]);
    return {team:team||[],targets:tg||[]};
  }
  // Order is credited to the login that took it, else to its sales person text, else Office.
  // Direct Vehicle (company truck to party, 31 Dec 2026): in no salesman's name, only in the company total
  const isDirect=o=>/^\s*DIRECT/i.test(String(o&&o.transportation||""));
  function takerOf(o,team){if(isDirect(o))return "Direct Vehicle";const t=team.find(x=>x.user_id===o.created_by);return t?t.full_name:String(o.sales_person||"").trim()||"Office"}
  const monthDays=()=>{const t=today(),y=+t.slice(0,4),m=+t.slice(5,7);return new Date(Date.UTC(y,m,0)).getUTCDate()};
  const daysLeft=()=>monthDays()-Number(today().slice(8,10))+1;
  function companyTarget(targets){
    const c=targets.find(x=>!x.salesman_id);if(c&&num(c.target_amount))return num(c.target_amount);
    return sum(targets.filter(x=>x.salesman_id),x=>x.target_amount);
  }
  async function verifyQueue(){return safe(C.rpc("lwb_my_verify_queue"))}
  // Pending Work "Make Tally bill" counted only status 'loaded' of the last 45 days (124 while Bills to make showed
  // another number). Count it with the Bills to make rule (LWBPartyPay.needsBill + approved, not loaded yet) and let
  // dashboard.html redraw the row as "Bills to make" (Mohit, 16 Nov 2026).
  const makeBillsData=()=>Promise.all([rpcM("lwb_admin_order_marks",{p_ids:null}),rpcM("lwb_bills_before_loading")]);
  function setMakeBills(PI,md){
    if(!PI||!PI.raw||!md||!window.LWBPartyPay||!LWBPartyPay.needsBill)return;
    const marks=new Map((md[0]||[]).map(m=>[m.order_id,1]));
    const L=(PI.raw.orders||[]).filter(o=>LWBPartyPay.needsBill(o,marks)).concat(md[1]||[]);
    window.LWBMakeBills={cnt:L.length,amount:sum(L,o=>o.erp_amount)};
    if(window.LWBVerifyRedraw)LWBVerifyRedraw();
  }
  // POs that are delivered: a driver report Delivered / Partial (any day) or an Admin / Sales Head "Mark delivered".
  // Same two sources as PO List > Delivered and Admin's Total pending delivery (lwb_pending_delivery_marks_fix.sql).
  async function deliveredSet(ids){
    const done=new Set();
    for(let i=0;i<ids.length;i+=150){const part=ids.slice(i,i+150);
      const [r,m]=await Promise.all([safe(C.from("lwb_delivery_reports").select("order_id").in("order_id",part).in("delivery_status",["DELIVERED","PARTIAL"])),
        safe(C.rpc("lwb_admin_order_marks",{p_ids:part}))]);
      for(const x of r||[])done.add(x.order_id);
      for(const x of m||[])if(x.kind==="DELIVERED")done.add(x.order_id)}
    return done;
  }
  const queueItem=(q,item)=>(q||[]).find(r=>r.item===item)||null;
  // Same number as Ledger & Outstanding "To collect" (Mohit, 24 Nov 2026): per party bills due + opening − advance
  // − return credit, only parties still to pay. c = brand id (that brand's bills / advance / opening only).
  function outstanding(PI,c){
    if(!PI)return null;
    const t=PI.today||today(),age={a:0,b:0,c:0,d:0},parties=[];
    for(const p0 of PI.parties.values()){
      const p=c&&window.LWBPartyPay?LWBPartyPay.slice(p0,c):p0;
      const open=num(p.opening),net=Math.round((p.net!=null?num(p.net):p.due+open-p.advance-num(p.ret))*100)/100;if(net<=0.5)continue;
      let left=num(p.advance)+num(p.ret);
      if(open<0)left-=open;  // opening in the party's favour works like advance
      else if(open>0){const use=Math.min(left,open);left-=use;if(open-use>=0.5)age.d+=open-use}  // opening = old money, 60+ days
      for(const b of p.bills||[]){let due=num(b.due);const use=Math.min(Math.max(left,0),due);left-=use;due-=use;if(due<0.5)continue;
        const d=b.invoice_date?days(String(b.invoice_date).slice(0,10),t):0;age[d<=15?"a":d<=30?"b":d<=60?"c":"d"]+=due}
      parties.push({party:p0.party,due:net,oldest:p.oldest?days(String(p.oldest).slice(0,10),t):null});
    }
    parties.sort((a,b)=>b.due-a.due);
    return {total:sum(parties,p=>p.due),over30:age.c+age.d,age,parties};
  }
  // Brand-wise outstanding from the same party ledger, put in place of lwb_company_overview's bill-only split
  // (that one did not take off advance / opening / party payments, so Dashboard ≠ Ledger & Outstanding).
  function sameOut(ov,PI){
    if(!ov||!PI||!window.LWBPartyPay||!LWBPartyPay.byBrand)return ov;
    const cd=id=>{const c=(ov.companies||[]).find(x=>x.id===id);return c?num(c.market_credit_days):30};
    const o=LWBPartyPay.byBrand(PI,cd);if(o)ov.outstanding=o;return ov;
  }
  function accTotals(D){
    const t={cashIn:0,cashOut:0,dep:0,upi:0,bank:0,cheque:0};
    for(const l of (D&&D.lines)||[]){const a=num(l.amount);if(/^contra\b/i.test(String(l.category||"")))continue;  // own bank to own bank: not money in / out
      if(l.kind==="IN"){if(l.mode==="CASH")t.cashIn+=a;else if(l.mode==="UPI")t.upi+=a;else if(l.mode==="CHEQUE")t.cheque+=a;else t.bank+=a}
      else if(l.kind==="OUT"&&l.mode==="CASH")t.cashOut+=a;else if(l.kind==="DEPOSIT")t.dep+=a}
    return t;
  }
  const chequesSoon=list=>(list||[]).filter(c=>c.status==="IN_HAND"&&c.cheque_date&&String(c.cheque_date)<=shift(today(),7)).sort((a,b)=>String(a.cheque_date).localeCompare(String(b.cheque_date)));
  function sevenDays(orders){
    const t=today(),out=[];
    for(let i=6;i>=0;i--){const d=shift(t,-i);out.push({d,v:sum(orders.filter(o=>live(o)&&o.day===d),o=>o.total_amount)})}
    const max=Math.max(1,...out.map(x=>x.v));
    return '<div class="rd-chart">'+out.map((x,i)=>'<div class="'+(i===6?"t":"")+'" title="'+dmy(x.d)+": "+rs(x.v)+'"><em>'+(x.v?lakh(x.v).replace("₹",""):"")+'</em><i style="height:'+Math.max(2,Math.round(x.v/max*100))+'%"></i>'+dm(x.d)+"</div>").join("")+"</div>";
  }
  function orderRow(o,extra){return '<tr><td><b class="rd-po">'+esc(o.order_no||"—")+"</b></td><td>"+esc(o.customer_name||"—")+"</td>"+extra+"</tr>"}

  /* ---------- order profit (Admin / Sales Head) ----------
     Profit of a line = (PO rate − landing per case) × cases (approved, else ordered).
     Landing = Rate & Scheme pack of the SKU, without ROI: same formula as order-entry.html calcLanding,
     with the MEPD scheme of the SKU category on the order date. Rate packs are readable only by
     Admin / Manager (RLS), so for anyone else this returns null and the card is left out. */
  let LAND=null,TEAM=[];
  const skuK=v=>String(v==null?"":v).toUpperCase().replace(/\s+/g," ").trim();
  const nowK=v=>window.LWBBrand&&LWBBrand.nowKey?LWBBrand.nowKey(v):skuK(v);
  // One read at a time: the dashboard and Business Overview ask together, so both wait for the same read.
  let LANDP=null;
  function landingData(){
    if(LAND&&Date.now()-LAND.at<3e5)return Promise.resolve(LAND);
    if(!LANDP)LANDP=landingData0().finally(()=>{LANDP=null});
    return LANDP;
  }
  async function landingData0(){
    if(window.LWBBrand&&LWBBrand.aliases)await LWBBrand.aliases(C);
    const [s,p,l,m,k]=await Promise.all([safe(C.from("lwb_rate_settings").select("mepd_pct,roi_main,roi_landing").eq("id",1).maybeSingle()),
      safe(C.from("lwb_rate_packs").select("*")),safe(C.from("lwb_rate_pack_skus").select("sku_key,pack_id")),
      safe(C.from("lwb_mepd_schemes").select("categories,mepd_pct,valid_from,valid_to,created_at")),safe(C.from("sku_master").select("sku_name,category"))]);
    if(!s||!p||!p.length||!l)return null;
    const packs=new Map(p.filter(x=>x.active!==false).map(x=>[x.id,x])),bySku=new Map(),cat=new Map();
    // Keys = the SKU's current name, so a link / line saved under an old name (SKU renamed) still finds it.
    for(const x of l){const q=packs.get(x.pack_id);if(q){const kk=nowK(x.sku_key);if(!bySku.has(kk)||skuK(x.sku_key)===kk)bySku.set(kk,q)}}
    for(const x of k||[])cat.set(nowK(x.sku_name),x.category);
    LAND={at:Date.now(),S:{mepd_pct:num(s.mepd_pct)},bySku,cat,schemes:m||[]};
    return LAND;
  }
  // Landing before ROI (Mohit 4 and 23 Dec 2026); company ROI is shown as its own line.
  function landingOf(R,sku,day){
    const u=nowK(sku),r=R.bySku.get(u);if(!r)return null;
    const c=R.cat.get(u);let sc=null;
    if(c)for(const x of R.schemes)if(x.valid_from<=day&&day<=x.valid_to&&(x.categories||[]).some(y=>String(y||"").replace(/\s+/g," ").trim().toUpperCase()===String(c).replace(/\s+/g," ").trim().toUpperCase())&&(!sc||String(x.created_at)>String(sc.created_at)))sc=x;
    const S=R.S,C2=num(r.case_config),D=num(r.gr),F=num(r.free_bottle),H=num(r.qps)+num(r.wpl);
    const E=D*(sc?num(sc.mepd_pct):r.mepd_pct===""||r.mepd_pct==null?S.mepd_pct:num(r.mepd_pct))/100;
    if(F>0&&C2){const Q=(D/C2-1)*F,base=D-E-H-Q,O=Math.round(((num(r.slab3_rate)-base)/(1+F/C2))*100)/100;return D-E-(Q-((O/C2)*F))-H}
    return D-E-num(r.oms)-H;
  }
  async function profitOf(list){
    const R=await landingData();if(!R)return null;
    const items=list.length?await itemsOf(list.map(o=>o.id),"order_id,sku_name,ordered_qty,approved_qty,rate"):[];
    if(!items)return null;
    const by=new Map(list.map(o=>[o.id,{o,sale:0,cost:0,profit:0,cases:0,missing:0,lines:[]}]));
    for(const it of items){const x=by.get(it.order_id);if(!x||!inBrand(it.sku_name))continue;
      const q=qtyOf(it),rate=num(it.rate),land=landingOf(R,it.sku_name,x.o.day),line={sku:String(it.sku_name||"").trim(),q,rate,land,p:land==null?null:(rate-land)*q};
      x.lines.push(line);x.cases+=q;x.sale+=rate*q;
      if(land==null)x.missing++;else{x.cost+=land*q;x.profit+=line.p}}
    const rows=[...by.values()].filter(x=>x.lines.length);
    const known=rows.reduce((a,x)=>a+x.sale-x.lines.filter(l=>l.land==null).reduce((b,l)=>b+l.rate*l.q,0),0);
    return {rows,profit:sum(rows,x=>x.profit),sale:sum(rows,x=>x.sale),known,missing:sum(rows,x=>x.missing)};
  }
  // Manage Users > Pages > "See profit": unticked = "dashboard.html#profit" in the user's hidden list.
  const profitOk=()=>!hidden().includes("dashboard.html#profit");
  const margin=(p,s)=>s>0?(Math.round(p/s*1000)/10)+"%":"—";
  function profitKpi(P,n,tone){
    if(!P)return "";
    return '<button type="button" class="rd-kpi rd-'+tone+' rd-tap" data-profit="1"><small>Today\'s Profit</small><b>'+rs(P.profit)+"</b><span>"+
      (P.rows.length?margin(P.profit,P.known)+" margin · "+fmt(n)+" order"+(n==1?"":"s")+" · tap to see order-wise":"No order yet today")+"</span></button>";
  }
  async function ordersOn(day){
    const r=await C.from("orders").select(ORDER_COLS).gte("order_date",day+"T00:00:00+05:30").lt("order_date",shift(day,1)+"T00:00:00+05:30").order("order_date").limit(2000);
    if(r.error)throw r.error;
    return (r.data||[]).map(o=>({...o,day:istDay(o.order_date||o.created_at)})).filter(live);
  }
  let PDAY="",pseq=0,open=new Set();
  function pop(){
    let el=document.getElementById("rdProfit");
    if(el)return el;
    el=document.createElement("div");el.id="rdProfit";el.className="rd-pop";el.hidden=true;
    el.innerHTML='<div class="rd-pop-box rd-card" role="dialog" aria-modal="true" aria-labelledby="rdProfitT"><h2 id="rdProfitT">💰 Order-wise profit<span class="rd-day"><button type="button" data-pd="-1" aria-label="Previous day">‹</button><b></b><button type="button" data-pd="1" aria-label="Next day">›</button></span><button type="button" class="rd-x" aria-label="Close">×</button></h2><div class="rd-pop-in"></div></div>';
    el.addEventListener("click",e=>{
      if(e.target===el||e.target.closest(".rd-x")){el.hidden=true;document.body.classList.remove("rd-lock");return}
      const d=e.target.closest("[data-pd]");if(d&&!d.disabled){showProfit(shift(PDAY,Number(d.dataset.pd)));return}
      const tr=e.target.closest("tr[data-oid]");if(tr){const id=tr.dataset.oid;open.has(id)?open.delete(id):open.add(id);tr.classList.toggle("on");const nx=tr.nextElementSibling;if(nx&&nx.classList.contains("rd-lines"))nx.hidden=!open.has(id)}
    });
    document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!el.hidden){el.hidden=true;document.body.classList.remove("rd-lock")}});
    document.body.appendChild(el);
    return el;
  }
  async function showProfit(day){
    if(!profitOk())return;
    const el=pop(),my=++pseq,inn=el.querySelector(".rd-pop-in");
    PDAY=day;open=new Set();el.hidden=false;document.body.classList.add("rd-lock");
    el.querySelector(".rd-day b").textContent=dmy(day)+(day===today()?" · Today":"");
    el.querySelector('[data-pd="1"]').disabled=day>=today();
    inn.innerHTML='<div class="rd-empty">Loading…</div>';
    let P=null;try{P=await profitOf(await ordersOn(day))}catch(e){console.error(e)}
    if(my!==pseq)return;
    if(!P){inn.innerHTML='<div class="rd-empty">Profit could not load. Landing (All Listings) is seen only by Admin and Sales Head.</div>';return}
    const rows=P.rows.slice().sort((a,b)=>b.profit-a.profit),tone=v=>v<0?"rd-neg":v>0?"rd-pos":"";
    const lines=x=>'<tr class="rd-lines" hidden><td colspan="7"><table><thead><tr><th>SKU</th><th class="n">Cases</th><th class="n">Rate ₹</th><th class="n">Landing ₹</th><th class="n hide-sm">Per case ₹</th><th class="n">Profit ₹</th></tr></thead><tbody>'+
      x.lines.map(l=>"<tr><td>"+esc(l.sku)+'</td><td class="n">'+fmt(l.q)+'</td><td class="n">'+l.rate.toFixed(2)+'</td><td class="n">'+(l.land==null?badge("a","Not set"):l.land.toFixed(2))+'</td><td class="n hide-sm '+(l.land==null?"":tone(l.rate-l.land))+'">'+(l.land==null?"—":(l.rate-l.land).toFixed(2))+'</td><td class="n '+tone(l.p)+'">'+(l.p==null?"—":rs(l.p))+"</td></tr>").join("")+"</tbody></table></td></tr>";
    inn.innerHTML='<div class="rd-psum"><div><small>Orders</small><b>'+fmt(rows.length)+'</b></div><div><small>Sale</small><b>'+rs(P.sale)+'</b></div><div><small>Profit</small><b class="'+tone(P.profit)+'">'+rs(P.profit)+'</b></div><div><small>Margin</small><b>'+margin(P.profit,P.known)+"</b></div></div>"+
      (rows.length?'<div class="rd-scroll"><table class="rd-ptab"><thead><tr><th>PO No.</th><th>Party</th><th class="hide-sm">Salesman</th><th class="n hide-sm">Cases</th><th class="n">Sale ₹</th><th class="n">Profit ₹</th><th class="n hide-sm">%</th></tr></thead><tbody>'+
        rows.map(x=>'<tr data-oid="'+esc(x.o.id)+'"><td><b class="rd-po">'+esc(x.o.order_no||"—")+"</b>"+(x.missing?" "+badge("a",x.missing+" SKU no landing"):"")+"</td><td>"+esc(x.o.customer_name||"—")+'</td><td class="hide-sm">'+esc(takerOf(x.o,TEAM))+'</td><td class="n hide-sm">'+fmt(x.cases)+'</td><td class="n">'+fmt(x.sale)+'</td><td class="n '+tone(x.profit)+'"><b>'+fmt(x.profit)+'</b></td><td class="n hide-sm">'+margin(x.profit,x.sale-x.lines.filter(l=>l.land==null).reduce((b,l)=>b+l.rate*l.q,0))+"</td></tr>"+lines(x)).join("")+"</tbody></table></div>"
        :'<div class="rd-empty">No order on this day.</div>')+
      '<div class="rd-note">'+'<button type="button" class="erp-i" aria-label="Info" title="Info" data-tip="Profit = (PO rate − landing per case) × cases. Landing is from All Listings, without ROI. Tap an order to see SKU-wise. Cancelled / rejected orders are not counted.">i</button>'+(P.missing?" <b>"+fmt(P.missing)+" SKU line"+(P.missing==1?"":"s")+"</b> have no landing (link the SKU in Rate & Scheme), so they are left out of profit.":"")+"</div>";
  }

  /* ---------- layout ---------- */
  // Pending Work (dashboard.html's lwb_my_verify_queue card) sits on top of the side column;
  // it is lifted out first so a repaint never deletes it.
  // Calm refresh (Mohit, 18 Dec 2026): an auto / manual refresh no longer wipes and rebuilds the whole page.
  // Same numbers -> nothing on screen is touched. Changed -> the cards are swapped in one go, and the Business
  // Overview block (#bzDash) is kept as it is and only its numbers are updated (no "Loading…" flash, no jump).
  let lastHtml="";
  function paint(html){
    if(html===lastHtml&&box.querySelector(".rd-card,.rd-grid")){brandPick(false);return}
    lastHtml=html;
    const v=document.getElementById("verifyCard"),home=document.querySelector(".side-col");
    if(v&&home&&box.contains(v))home.prepend(v);
    const oldBz=box.querySelector("#bzDash");if(oldBz)oldBz.remove();
    box.innerHTML=html;
    const nbz=box.querySelector("#bzDash");if(oldBz&&nbz&&oldBz.querySelector(".bz-kpis"))nbz.replaceWith(oldBz);
    if(window.ERPList)box.querySelectorAll("[data-list]").forEach(el=>ERPList.card(el,()=>{const m=LISTS.get(el.dataset.list);return m&&m()},el.classList.contains("rd-step")?false:undefined));
    const gd=box.querySelector("#gateDash");if(gd&&window.LWBGateDash)LWBGateDash.mount(gd,C);
    document.body.classList.toggle("gd-on",!!gd); // holder: no quick icons, no name row (Mohit, 23 Dec 2026)
    // Brand: only the picker in the top bar now (Mohit, 19 Nov 2026); the dashboard follows it.
    brandPick(false);
    const s=document.getElementById("rdSide");if(v&&s)s.prepend(v);
  }
  // Brand pick: a dropdown right next to the "Admin view" dropdown in the page head (Mohit, 2 Nov 2026; was chips).
  function brandPick(show){
    let sel=document.getElementById("rdBrand");
    if(!show){if(sel)sel.hidden=true;return}
    if(!sel){
      sel=document.createElement("select");sel.id="rdBrand";sel.className="rd-view rd-brand";sel.setAttribute("aria-label","Brand");
      sel.onchange=()=>{LWBBrand.set(sel.value);render()};
      const head=document.querySelector("#dashboard .erp-pagehead"),view=head&&head.querySelector(".rd-view:not(#rdBrand)"),grow=head&&head.querySelector(".grow");
      if(view)view.after(sel);else if(grow)grow.after(sel);else box.prepend(sel);
    }
    const want=[["","All brands"]].concat(BR.list.map(c=>[c.id,c.name]));
    if(sel.options.length!==want.length||want.some((w,i)=>sel.options[i].value!==String(w[0])))sel.replaceChildren(...want.map(w=>new Option(w[1],w[0])));
    sel.value=BR.id||"";sel.hidden=false;
  }
  // Today strip (Mohit, 7 Dec 2026): every role's Dashboard opens on its key numbers in one compact row.
  // A first item "rd-cnt" = counts only: three tiles a row on a phone.
  const strip=k=>{const cnt=k[0]==="rd-cnt";k=k.filter(x=>x&&x!=="rd-cnt");return k.length?'<div class="rd-kpis rd-tl'+(k.length>5?" rd-k6":"")+(cnt?" rd-cnt":"")+'">'+k.join("")+"</div>":""};
  function shell(kpis,main,side){
    return (strip(kpis)+'<div class="rd-grid"><div class="rd-col">'+main.filter(Boolean).join("")+'</div><div class="rd-col" id="rdSide">'+side.filter(Boolean).join("")+"</div></div>");
  }
  const ROLES={
    /* ===== Admin: whole business ===== */
    async admin(){
      const t=today(),y=shift(t,-1);
      const [dvp,orders,sumy,acc,PI,cq,team,ov]=await Promise.all([safe(C.rpc("lwb_direct_summary")),loadOrdersB(),rpcM("lwb_po_approval_summary",{p_from:t,p_to:t}),
        rpcM("lwb_acc_dashboard",{p_from:t,p_to:t}),window.LWBPartyPay?memo("partypay",()=>LWBPartyPay.load(C).catch(()=>null)):null,rpcM("lwb_acc_cheque_list"),salesTeam(),overview()]);
      makeBillsData().then(md=>setMakeBills(PI,md));
      const O=orders||[],L=O.filter(live),td=L.filter(o=>o.day===t),yd=L.filter(o=>o.day===y),mo=L.filter(o=>o.day>=t.slice(0,8)+"01");
      TEAM=team.team;
      const [stock,PR]=await Promise.all([stockCheck(orders),orders&&profitOk()?profitOf(td).catch(()=>null):null]);
      const tv=sum(td,o=>o.total_amount),yv=sum(yd,o=>o.total_amount),mv=sum(mo,o=>o.total_amount),tgt=BR.id?num(ov&&ov.targets&&ov.targets[BR.id]&&ov.targets[BR.id].amount):companyTarget(team.targets);
      const ch=yv?Math.round((tv-yv)/yv*100):null,A=acc?accTotals(acc):null,short=stock?stock.filter(x=>x.short>0):null;
      sameOut(ov,PI);
      const bo=BR.id&&PI&&ov&&ov.outstanding?ov.outstanding[BR.id]||{due:0,overdue:0}:null,out=bo?{...outstanding(PI,BR.id),total:num(bo.due),over:num(bo.overdue),brand:1}:outstanding(PI);
      const k=[
        kpi("green","Today's Sales",rs(tv),(ch==null?"":'<span class="'+(ch>=0?"up":"dn")+'">'+(ch>=0?"▲ ":"▼ ")+Math.abs(ch)+"%</span> ")+"vs yesterday "+rs(yv),"sales-tracking.html",orders&&lst("Today's Sales","Orders taken today (cancelled not counted)",td,null,"sales-tracking.html")),
        profitKpi(PR,td.length,"violet"),
        kpi("blue",new Date().toLocaleDateString("en-IN",{month:"long"})+" Sales",rs(mv),tgt?pct(mv,tgt)+"% of "+lakh(tgt)+" target":fmt(mo.length)+" orders","sales-tracking.html",orders&&lst(new Date().toLocaleDateString("en-IN",{month:"long"})+" Sales","Orders this month (cancelled not counted)",mo,null,"sales-tracking.html")),
        !PH()&&kpi("red","Total Outstanding",out?rs(out.total):"—",out?(out.brand?'<span class="dn">'+rs(out.over)+"</span> past credit days":'<span class="dn">'+rs(out.over30)+"</span> over 30 days"):"Billing & Outstanding","party-billing.html",out&&out.parties&&lst("Total Outstanding","Party-wise due after advance",out.parties,PCOLS,"party-billing.html")),
        !PH()&&kpi("teal","Cash in Hand",acc&&acc.closing_set?rs(acc.closing):"—",A?"Bank deposit today "+rs(A.dep):"Accounts Dashboard","accounts-dashboard.html",acc&&lst("Today's cash book","All money entries today",acc.lines||[],ACOLS,"accounts-dashboard.html")),
        kpi("amber","Short Stock SKUs",short?fmt(short.length):"—",short?(short.length?"Less than open orders":"All open orders covered"):"Stock not available","inventory.html",short&&lst("Short Stock SKUs","Godown stock less than approved, not yet loaded orders",short,SCOLS,"inventory.html"))];
      const c=s=>O.filter(o=>st(o)===s).length,wait=O.filter(o=>WAIT.includes(st(o))&&live(o));
      const late=wait.filter(o=>Date.now()-Date.parse(o.created_at||o.order_date)>APPROVAL_HOURS*36e5).length;
      const flow=orders&&card("🚚 Order Flow",go("warehouse-orders.html","Open PO Approval →"),'<div class="rd-bd"><div class="rd-flow">'+
        step(wait.length,"Waiting approval",late?late+" late":"",late,"warehouse-orders.html",lst("Waiting approval","Orders waiting for Sales Head approval",wait,null,"warehouse-orders.html"))+
        step(c("approved"),"Approved","",0,"warehouse-orders.html",lst("Approved","Approved, driver not assigned yet",O.filter(o=>st(o)==="approved"),null,"warehouse-orders.html"))+
        step(c("transport_allocated"),"Driver assigned","",0,"loading-dispatch.html",lst("Driver assigned","Waiting for loading",O.filter(o=>st(o)==="transport_allocated"),null,"loading-dispatch.html"))+
        step(c("loading"),"Loading now","",c("loading")>0,"loading-dispatch.html",lst("Loading now","On the vehicle now",O.filter(o=>st(o)==="loading"),null,"loading-dispatch.html"))+
        step(c("loaded"),"Loaded, to bill","",0,"accounts-invoice.html",lst("Loaded, to bill","Loaded orders waiting for the Tally bill",O.filter(o=>st(o)==="loaded"),null,"accounts-invoice.html"))+
        step(sumy?num(sumy.delivered&&sumy.delivered.count):"—","Delivered today","",0,"",sumy&&lst("Delivered today","Delivery reported today",delivered(t,t)))+"</div></div>",
        "Approval is late after "+APPROVAL_HOURS+" hours.");
      const chart=orders?card("📈 Sales — last 7 days","",'<div class="rd-bd">'+sevenDays(O)+"</div>"):"";
      // Salesman today: share of his daily target (month target ÷ days in month), else of the best seller.
      const g=new Map();for(const o of td){if(isDirect(o))continue;const n=takerOf(o,team.team);g.set(n,(g.get(n)||0)+num(o.total_amount))}
      const top=Math.max(1,...g.values()),rows=[...g.entries()].sort((a,b)=>b[1]-a[1]).slice(0,8);
      const daily=n=>{const m=team.team.find(x=>x.full_name===n),tr=m&&team.targets.find(x=>x.salesman_id===m.user_id);return tr?num(tr.target_amount)/monthDays():0};
      const anyTarget=rows.some(r=>daily(r[0])>0);
      const board=orders?card("🏆 Salesman — today",go("sales-tracking.html","Sales Tracking →"),'<div class="rd-bd">'+(rows.length?rows.map(([n,v])=>{const d=daily(n),p=d?pct(v,d):Math.round(v/top*100);
        return '<div class="rd-rowp"><span>'+esc(n)+"</span>"+bar(p,p<50?"amb":"")+"<b>"+rs(v)+"</b></div>"}).join(""):'<div class="rd-empty">No order yet today.</div>')+"</div>",
        rows.length?(anyTarget?"Bar = today's sale vs daily target (month target ÷ "+monthDays()+" days)":"Bar = compared with today's best salesman (no target set)"):""):"";
      const al=[];
      if(sumy&&sumy.late_approval&&num(sumy.late_approval.count))al.push(dot("red",'<b>'+fmt(sumy.late_approval.count)+"</b> order"+(sumy.late_approval.count==1?"":"s")+" waiting approval over "+APPROVAL_HOURS+" h (oldest "+fmt(sumy.late_approval.max_hours)+" h)"));
      if(sumy&&sumy.late_delivery&&num(sumy.late_delivery.count))al.push(dot("red",'<b>'+fmt(sumy.late_delivery.count)+"</b> order"+(sumy.late_delivery.count==1?"":"s")+" not delivered in 36 h · "+rs(sumy.late_delivery.amount)));
      (short||[]).slice(0,3).forEach(x=>al.push(dot("amb",esc(x.sku)+": only <b>"+fmt(x.have)+" "+uOf(x.sku)+"</b> in godown, "+fmt(x.need)+" "+uOf(x.sku)+" ordered")));
      const cs=PH()?[]:chequesSoon(cq).filter(x=>String(x.cheque_date)<=shift(t,1));
      if(cs.length)al.push(dot("amb",fmt(cs.length)+" cheque"+(cs.length==1?"":"s")+" to deposit by "+dmy(shift(t,1))+" · "+rs(sum(cs,x=>x.amount))));
      if(!PH()&&acc&&acc.last_close&&String(acc.last_close)<y)al.push(dot("blu","Night cash handover not closed since "+dmy(shift(String(acc.last_close),1))));
      // Business Overview (admin-business.js, Mohit's design A): sales, purchase, P&L, brand-wise, expenses,
      // top SKUs; the alerts show in its "Needs attention" card. The old Today KPI row and 7-day chart are inside it.
      if(window.LWBBizDash){
        if(!BR.map&&window.LWBBrand)BR.map=await LWBBrand.skuMap(C).catch(()=>null);
        BIZ={C,can,landingData:()=>landingData(),landingOf,brandOf,inBrand,uOf,companies:BR.list.length?BR.list:BR.all,allow:BR.allow,allBrands:!BR.allow,brandKey:BR.id,
          colorOf:s=>{const c=BR.all.find(x=>x.id===brandOf(s));return (c&&c.color)||"#8e9fb4"},out:PH()?null:out?{total:out.total,over:out.brand?out.over:out.over30,brand:out.brand,parties:out.parties||null}:ov&&ov.outstanding?{total:Object.values(ov.outstanding).reduce((a,x)=>a+num(x&&x.due),0),over:Object.values(ov.outstanding).reduce((a,x)=>a+num(x&&x.overdue),0),brand:1}:null,
          short:short?short.length:null,ov,alerts:al.join(""),profitOk:profitOk(),fresh:BIZFRESH,
          // Total pending delivery (all dates, all brands): every PO not cancelled and not delivered yet (Mohit, 16 Nov 2026).
          pending:sumy&&sumy.pending?{count:num(sumy.pending.count),amount:num(sumy.pending.amount),oldest:sumy.pending.oldest||null,direct:dvp&&num(dvp.count)?{count:num(dvp.count),amount:num(dvp.amount)}:null,
            list:()=>({title:"Total Pending Delivery",sub:"All POs not delivered yet (cancelled not counted)",cols:OCOLS,
              load:async ui=>{const r=await C.rpc("lwb_po_summary_orders",{p_bucket:"pending",p_from:null,p_to:null});if(r.error)throw r.error;
                const rows=(r.data||[]).slice().sort((a,b)=>String(a.order_date||a.created_at||"").localeCompare(String(b.order_date||b.created_at||"")));
                if(ui&&ui.sub)ui.sub(pendSplit(rows));return rows},
              page:can("warehouse-orders.html")?"warehouse-orders.html":undefined,pageText:"Open PO / Sales →",
              onRow:o=>{if(o&&o.id&&can("warehouse-orders.html"))location.href="warehouse-orders.html?order="+encodeURIComponent(o.id)}})}:null};
        BIZFRESH=false;
        return '<section class="bz" id="bzDash"></section><div class="rd-grid"><div class="rd-col">'+[flow,board].filter(Boolean).join("")+'</div><div class="rd-col" id="rdSide">'+brandCard(ov)+"</div></div>";
      }
      const alerts=card("⚠️ Alerts","",al.length?al.join(""):'<div class="rd-empty">✓ No alerts right now.</div>');
      return shell(k.filter(Boolean),[flow,chart,board],[brandCard(ov),alerts]);
    },

    /* ===== Sales Head: approvals, team target, delivery ===== */
    async manager(){
      const t=today();
      const [orders,team0,acts,dl,ov,cm,mk]=await Promise.all([loadOrdersB(),salesTeam(),safe(C.rpc("lwb_party_activity")),
        safe(C.from("lwb_delivery_reports").select("order_id,delivery_status,reported_at,delivery_note").gte("reported_at",t+"T00:00:00+05:30")),overview(),
        BR.allow?safe(C.rpc("lwb_company_month",{p_month:t.slice(0,8)+"01"})):null,safe(C.rpc("lwb_admin_order_marks",{p_ids:null}))]);
      // With a brand chosen (or a brand-wise Sales Head) the targets are those companies' targets.
      const team=BR.allow&&cm?{team:team0.team,targets:brandTargets(cm.targets)}:team0;
      const O=orders||[],L=O.filter(live),td=L.filter(o=>o.day===t),mo=L.filter(o=>o.day>=t.slice(0,8)+"01");
      TEAM=team.team;
      const PR=orders&&profitOk()?await profitOf(td).catch(()=>null):null;
      const wait=O.filter(o=>WAIT.includes(st(o))&&live(o)),age=o=>Date.now()-Date.parse(o.created_at||o.order_date);
      const late=wait.filter(o=>age(o)>APPROVAL_HOURS*36e5),oldest=wait.reduce((a,o)=>!a||age(o)>age(a)?o:a,null);
      const tgt=companyTarget(team.targets),mv=sum(mo,o=>o.total_amount);
      const noOrder=acts?acts.filter(p=>!p.last_order_date||days(String(p.last_order_date).slice(0,10),t)>=5).length:null;
      const k=[
        kpi("amber","Waiting for my approval",fmt(wait.length),wait.length?(late.length?'<span class="dn">'+late.length+" late</span> · ":"")+"oldest "+ago(oldest.created_at||oldest.order_date):"Nothing waiting","warehouse-orders.html",orders&&lst("Waiting for my approval","Orders waiting for approval",wait,null,"warehouse-orders.html")),
        kpi("green","Team sales today",rs(sum(td,o=>o.total_amount)),fmt(sum(td,o=>o.total_qty))+" "+qWord()+" · "+fmt(td.length)+" orders","sales-tracking.html",orders&&lst("Team sales today","Orders taken today",td,null,"sales-tracking.html")),
        profitKpi(PR,td.length,"teal"),
        kpi("blue",new Date().toLocaleDateString("en-IN",{month:"long"})+" target",tgt?pct(mv,tgt)+"%":"Not set",lakh(mv)+(tgt?" of "+lakh(tgt):" sold"),"sales-tracking.html",orders&&lst(new Date().toLocaleDateString("en-IN",{month:"long"})+" sales","Orders this month",mo,null,"sales-tracking.html")),
        kpi("violet","Driver to assign",fmt(O.filter(o=>st(o)==="approved").length),"Approved, no vehicle yet","warehouse-orders.html",orders&&lst("Driver to assign","Approved, no vehicle yet",O.filter(o=>st(o)==="approved"),null,"warehouse-orders.html")),
        kpi("red","No order 5+ days",noOrder==null?"—":fmt(noOrder),"parties · Call list","party-calls.html",acts&&lst("No order 5+ days","Parties with no order for 5 days or more",acts.filter(p=>!p.last_order_date||days(String(p.last_order_date).slice(0,10),t)>=5),
          [{t:"Party",v:"customer_name"},{t:"City",v:"city"},{t:"Salesman",v:"salesman_name"},{t:"Last order",v:"last_order_date",date:true},{t:"Last PO",v:"last_order_no"},{t:"Orders 30 d",v:"orders_30d",num:true,dec:0}],"party-calls.html"))];
      const P={URGENT:0,HIGH:1};
      const q=wait.slice().sort((a,b)=>(P[a.priority]??2)-(P[b.priority]??2)||age(b)-age(a)).slice(0,8);
      const queue=orders&&card("✔️ PO Approval queue",go("warehouse-orders.html","Open all →"),q.length?'<div class="rd-scroll"><table><thead><tr><th>PO No.</th><th>Party</th><th class="hide-sm">Salesman</th><th class="n">Cases</th><th class="n">Amount ₹</th><th>Waiting</th></tr></thead><tbody>'+
        q.map(o=>{const h=age(o)/36e5;return orderRow(o,'<td class="hide-sm">'+esc(takerOf(o,team.team))+'</td><td class="n">'+fmt(o.total_qty)+'</td><td class="n">'+fmt(o.total_amount)+"</td><td>"+
          (o.priority&&o.priority!=="NORMAL"?badge("r",esc(o.priority))+" ":"")+badge(h>APPROVAL_HOURS?"r":h>APPROVAL_HOURS/2?"a":"g",ago(o.created_at||o.order_date))+"</td>")}).join("")+"</tbody></table></div>"
        :'<div class="rd-empty">✓ No PO waiting for approval.</div>',wait.length>q.length?"Showing "+q.length+" of "+wait.length+" · urgent first, then oldest":"");
      // Target per salesman this month (orders credited to the login that took them).
      const g=new Map();for(const o of mo){if(isDirect(o))continue;const n=takerOf(o,team.team);g.set(n,(g.get(n)||0)+num(o.total_amount))}
      const people=team.team.filter(x=>x.active!==false&&x.kind).map(x=>({n:x.full_name,v:g.get(x.full_name)||0,t:num((team.targets.find(y=>y.salesman_id===x.user_id)||{}).target_amount)}));
      for(const [n,v] of g)if(!people.some(p=>p.n===n))people.push({n,v,t:0});
      people.sort((a,b)=>(pct(b.v,b.t)??-1)-(pct(a.v,a.t)??-1)||b.v-a.v);
      const left=daysLeft(),need=tgt>mv&&left?(tgt-mv)/left:0;
      const target=orders?card("🎯 Team target — "+new Date().toLocaleDateString("en-IN",{month:"long"}),go("sales-tracking.html","Sales Tracking →"),'<div class="rd-bd">'+
        (people.length?people.slice(0,10).map(p=>{const v=pct(p.v,p.t);return '<div class="rd-rowp"><span>'+esc(p.n)+"</span>"+bar(v==null?0:v,v==null?"":v<50?"red":v<75?"amb":"")+'<b class="sm">'+lakh(p.v)+(p.t?" / "+lakh(p.t):"")+"</b></div>"}).join(""):'<div class="rd-empty">No sale this month yet.</div>')+"</div>",
        left+" day"+(left==1?"":"s")+" left"+(need?" · need "+lakh(need)+" per day to reach "+lakh(tgt):tgt&&mv>=tgt?" · target reached 🎉":"")):"";
      let delivery="";
      // Today's delivery = driver reports today + Admin / Sales Head "Mark delivered" with today's date (17 Nov 2026, Mohit:
      // deliveries are marked by hand for now, so driver reports alone showed 0). Same rule as the Accounts home.
      if(dl||mk){const R=dl||[],byId=new Map(O.map(o=>[o.id,o])),rep=new Set(R.filter(r=>r.delivery_status==="DELIVERED"||r.delivery_status==="PARTIAL").map(r=>r.order_id));
        const mt=(mk||[]).filter(m=>m.kind==="DELIVERED"&&String(m.mark_date)===t&&!rep.has(m.order_id)),mset=new Set(mt.map(m=>m.order_id));
        const miss=[...mset].filter(id=>!byId.has(id));
        for(let i=0;i<miss.length;i+=150){for(const o of (await safe(C.from("orders").select(ORDER_COLS).in("id",miss.slice(i,i+150))))||[])byId.set(o.id,o)}
        const who=m=>m.marked_by_name||(m.marked_by_role==="MANAGER"?"Sales Head":m.marked_by_role==="GATE"?"Gate": m.marked_by_role === "AUTO" ? "Auto" :"Admin");
        const rows=R.filter(r=>!(r.delivery_status==="NOT_DELIVERED"&&mset.has(r.order_id))).map(r=>({...(byId.get(r.order_id)||{order_no:"PO"}),delivery_status:r.delivery_status,delivery_note:r.delivery_note,reported_at:r.reported_at}))
          .concat(mt.map(m=>({...(byId.get(m.order_id)||{order_no:"PO"}),delivery_status:"DELIVERED",delivery_note:"Marked delivered by "+who(m)+(m.note?" · "+m.note:""),reported_at:m.marked_at})));
        const n=s=>rows.filter(r=>r.delivery_status===s).length,bad=rows.filter(r=>r.delivery_status==="NOT_DELIVERED").slice(0,4);
        const dOf=s=>lst("Today's delivery · "+s.replace("_"," ").toLowerCase(),s==="DELIVERED"?"Driver reports and Mark delivered today":"Driver reports today",rows.filter(r=>r.delivery_status===s),
          [{t:"PO No.",v:"order_no"},{t:"Party",v:"customer_name"},{t:"Cases",v:"total_qty",num:true,sum:true,dec:0},{t:"Amount",v:"total_amount",money:true,sum:true},{t:"Reported",v:r=>r.reported_at?new Date(r.reported_at).toLocaleTimeString("en-IN",{hour:"2-digit",minute:"2-digit"}):""},{t:"Note",v:"delivery_note"}]);
        delivery=card("📦 Today's delivery","",'<div class="rd-bd"><div class="rd-flow rd-flow3">'+step('<span class="g">'+n("DELIVERED")+"</span>","Delivered","",0,"",dOf("DELIVERED"))+step('<span class="a">'+n("PARTIAL")+"</span>","Part delivered","",0,"",dOf("PARTIAL"))+step('<span class="r">'+n("NOT_DELIVERED")+"</span>","Not delivered","",0,"",dOf("NOT_DELIVERED"))+"</div></div>"+
          bad.map(r=>dot("red","<b>"+esc(r.order_no||"PO")+"</b> "+esc(r.customer_name||"")+(r.delivery_note?" — "+esc(r.delivery_note):""))).join(""))}
      let skus="";
      const it=td.length?await itemsOf(td.map(o=>o.id)):[];
      if(it&&it.length){const m=new Map();for(const x of it){if(!inBrand(x.sku_name))continue;const k=key(x.sku_name);const v=m.get(k)||{n:x.sku_name,q:0};v.q+=qtyOf(x);m.set(k,v)}
        skus=card("🔥 Top SKUs today","","<table><tbody>"+[...m.values()].sort((a,b)=>b.q-a.q).slice(0,6).map(x=>"<tr><td>"+esc(x.n)+'</td><td class="n">'+fmt(x.q)+" "+uOf(x.n)+"</td></tr>").join("")+"</tbody></table>")}
      return shell(k.filter(Boolean),[queue,target],[brandCard(ov),delivery,skus]);
    },

    /* ===== Accounts: cash in / out, bank match, where each order is, returns (Mohit, 4 Nov 2026) =====
       Quick row (5 Nov 2026): Bills to make, PO List, Cash In, Cash Out. Bank and Returns stay in the menu; the full outstanding list stays on Billing & Outstanding. */
    async accounts(){
      // Dates = the ONE top bar date (erp-period.js, Mohit 20 Nov 2026): money cards, delivered, returns approved and
      // the night handover follow it; pending work (on vehicle, returns to approve, bills to make, cheques) shows every date.
      const t=today(),R=window.LWBPeriod?LWBPeriod.get():{key:"today",from:t,to:t,label:"Today"},F=R.from,T2=R.to;
      const one=F===T2,pl=R.key==="today"?"today":R.key==="yday"?"yesterday":one?dm(T2):R.key==="custom"?dm(F)+"–"+dm(T2):R.label;
      const [acc,PI,cq,vq,ov,bk,orders,dl,rp,ra,billed,md]=await Promise.all([safe(C.rpc("lwb_acc_dashboard",{p_from:F,p_to:T2})),window.LWBPartyPay?LWBPartyPay.load(C).catch(()=>null):null,
        safe(C.rpc("lwb_acc_cheque_list")),verifyQueue(),overview(),safe(C.rpc("lwb_bank_stmt_open_count")),loadOrdersB(),
        safe(C.from("lwb_delivery_reports").select("order_id,delivery_status,reported_at,delivery_note").gte("reported_at",F+"T00:00:00+05:30").lt("reported_at",shift(T2,1)+"T00:00:00+05:30")),
        safe(C.rpc("lwb_office_list_driver_returns",{p_status:"PENDING_OFFICE"})),safe(C.rpc("lwb_office_list_driver_returns",{p_status:"APPROVED"})),
        // billed / dispatched POs of any month (loadOrders has this month + open ones only)
        safe(C.from("orders").select(ORDER_COLS).in("status",["invoiced","dispatched"]).limit(3000)).then(brandOrders),makeBillsData()]);
      setMakeBills(PI,md);
      sameOut(ov,PI);
      const A=acc?accTotals(acc):null,out=outstanding(PI,BR.id||null),drv=queueItem(vq,"DRIVER_PAYMENT"),cn=queueItem(vq,"CREDIT_NOTE");
      const qa='<div class="rd-qa rd-qa-row">'+[["party-billing.html","🧾","Bills to make"],["warehouse-orders.html","📋","PO List"],["accounts-dashboard.html?new=IN","+","Cash In"],["accounts-dashboard.html?new=OUT","−","Cash Out"]]
        .filter(x=>can(x[0])).map(x=>'<a href="'+x[0]+'"><span>'+x[1]+"</span>"+x[2]+"</a>").join("")+"</div>";
      const k=[
        // Cash in hand at the end of the chosen dates; no opening cash yet = the card says so and opens the box to set it
        kpi("teal",T2===t?"Cash in Hand now":"Cash in hand "+dm(T2),acc&&acc.closing_set?rs(acc.closing):"—",acc?(acc.opening_set?"Opening "+rs(acc.opening)+" · "+(one?dm(F):dm(F)+"–"+dm(T2)):'<strong class="rd-warn">Opening cash not set</strong> · tap to set'):"Accounts Dashboard",acc&&!acc.opening_set?"accounts-dashboard.html?tab=book":"accounts-dashboard.html",acc&&acc.opening_set&&lst("Cash book · "+pl,"All money entries",acc.lines||[],ACOLS,"accounts-dashboard.html")),
        // Money In = every mode (the list behind it was every mode too; the big figure was cash only)
        kpi("green","Money In · "+pl,A?rs(A.cashIn+A.upi+A.bank+A.cheque):"—",A?"Cash "+rs(A.cashIn)+" · UPI "+rs(A.upi)+" · Bank "+rs(A.bank)+(A.cheque?" · Chq "+rs(A.cheque):""):"","accounts-dashboard.html",acc&&lst("Money In · "+pl,"Cash, UPI, bank and cheque received",(acc.lines||[]).filter(l=>l.kind==="IN"),ACOLS,"accounts-dashboard.html")),
        kpi("red","Cash Out · "+pl,A?rs(A.cashOut):"—",A?"Bank deposit "+rs(A.dep):"","accounts-dashboard.html",acc&&lst("Money Out · "+pl,"Expenses and bank deposits",(acc.lines||[]).filter(l=>l.kind!=="IN"),ACOLS,"accounts-dashboard.html")),
        kpi("blue","With drivers",drv?rs(drv.amount):"₹0",drv?fmt(drv.cnt)+" to receive":"Nothing to receive",drv?drv.page:"driver-collections.html"),
        kpi("amber","Bank to match",bk?fmt(bk.cnt):"—",bk?(num(bk.cnt)?"In "+rs(bk.credit)+" · Out "+rs(bk.debit)+(bk.oldest?" · from "+dmy(bk.oldest):""):"✓ All matched"):"Bank Statement","bank-statement.html")];
      // Where each order is: on the vehicle (not delivered yet) and today's driver reports.
      let where="";
      // On vehicle (16 Nov 2026, Mohit: it showed 231): loading / loaded / billed POs leave out the ones already
      // delivered by a driver report or an Admin "Mark delivered" (those kept the status 'loaded'), and older billed POs
      // are counted too. Delivered today also counts today's "Mark delivered" (it showed 0 when only Admin marked).
      if(orders){const all=new Map();for(const o of orders.concat(billed||[]))all.set(o.id,o.day?o:{...o,day:istDay(o.order_date||o.created_at)});
        const AO=[...all.values()],O=AO.filter(live),byId=new Map(AO.map(o=>[o.id,o])),R=dl||[];
        const onIt=O.filter(o=>["loading","loaded","invoiced","dispatched"].includes(st(o))),done=await deliveredSet(onIt.map(o=>o.id));
        const way=onIt.filter(o=>!done.has(o.id));
        const rep=new Set(R.filter(r=>r.delivery_status==="DELIVERED"||r.delivery_status==="PARTIAL").map(r=>r.order_id));
        const mt=((md&&md[0])||[]).filter(m=>m.kind==="DELIVERED"&&String(m.mark_date)>=F&&String(m.mark_date)<=T2&&!rep.has(m.order_id));
        const miss=[...new Set(mt.map(m=>m.order_id).filter(id=>!byId.has(id)))];
        for(let i=0;i<miss.length;i+=150){for(const o of (await safe(C.from("orders").select(ORDER_COLS).in("id",miss.slice(i,i+150))))||[])byId.set(o.id,o)}
        const who=m=>m.marked_by_name||(m.marked_by_role==="MANAGER"?"Sales Head":m.marked_by_role==="GATE"?"Gate": m.marked_by_role === "AUTO" ? "Auto" :"Admin");
        const rOf=s=>R.filter(r=>r.delivery_status===s).map(r=>({...(byId.get(r.order_id)||{order_no:"PO"}),delivery_note:r.delivery_note,reported_at:r.reported_at}))
          .concat(s==="DELIVERED"?mt.map(m=>({...(byId.get(m.order_id)||{order_no:"PO"}),delivery_note:"Marked delivered by "+who(m)+(m.note?" · "+m.note:""),reported_at:m.marked_at})):[]);
        const DC=[{t:"PO No.",v:"order_no"},{t:"Party",v:"customer_name"},{t:"Cases",v:"total_qty",num:true,sum:true,dec:0},{t:"Amount",v:"total_amount",money:true,sum:true},{t:"Reported",v:r=>r.reported_at?new Date(r.reported_at).toLocaleTimeString("en-IN",{hour:"2-digit",minute:"2-digit"}):""},{t:"Note",v:"delivery_note"}];
        const bad=R.filter(r=>r.delivery_status==="NOT_DELIVERED"||r.delivery_status==="PARTIAL").slice(0,4);
        where=card("🚚 Orders — where are they",go("driver-delivery.html","Delivery / POD →"),'<div class="rd-bd"><div class="rd-flow rd-flow4">'+
          step(way.length,"On vehicle","",0,"",lst("On vehicle","Loaded / billed, not delivered yet (no driver report, no Mark delivered)",way,null,"warehouse-orders.html"))+
          step('<span class="g">'+rOf("DELIVERED").length+"</span>","Delivered "+pl,"",0,"",lst("Delivered · "+pl,"Driver reports and Mark delivered",rOf("DELIVERED"),DC))+
          step('<span class="a">'+rOf("PARTIAL").length+"</span>","Part delivered","",rOf("PARTIAL").length>0,"",lst("Part delivered · "+pl,"Driver reports",rOf("PARTIAL"),DC))+
          step('<span class="r">'+rOf("NOT_DELIVERED").length+"</span>","Not delivered","",rOf("NOT_DELIVERED").length>0,"",lst("Not delivered · "+pl,"Driver reports",rOf("NOT_DELIVERED"),DC))+"</div></div>"+
          bad.map(r=>{const o=byId.get(r.order_id)||{};return dot(r.delivery_status==="PARTIAL"?"amb":"red","<b>"+esc(o.order_no||"PO")+"</b> "+esc(o.customer_name||"")+" · "+(r.delivery_status==="PARTIAL"?"part delivered":"not delivered")+(r.delivery_note?" — "+esc(r.delivery_note):""))}).join(""))}
      // Returns: waiting for office approval, approved today, credit notes to make.
      let rets="";
      if(rp||ra||cn){const P=rp||[],T=(ra||[]).filter(r=>{const d=istDay(r.reviewed_at||r.created_at);return d>=F&&d<=T2});
        const RC=[{t:"PO No.",v:"order_no"},{t:"Party",v:"party_name"},{t:"Driver",v:"driver_name"},{t:"Return ₹",v:"total_return_amount",money:true,sum:true},{t:"Note",v:"note"}];
        rets=card("📦 Returns",go("driver-returns.html","Returns →"),'<div class="rd-bd"><div class="rd-flow rd-flow3">'+
          step(P.length,"To approve",P.length?rs(sum(P,r=>r.total_return_amount)):"",P.length>0,"driver-returns.html",lst("Returns to approve","Driver returns waiting for the office",P,RC,"driver-returns.html"))+
          step(T.length,"Approved "+pl,T.length?rs(sum(T,r=>r.total_return_amount)):"",0,"",lst("Returns approved · "+pl,"Approved by the office",T,RC,"driver-returns.html"))+
          step(cn?fmt(cn.cnt):0,"Credit note to make",cn&&num(cn.amount)?rs(cn.amount):"",!!(cn&&num(cn.cnt)),cn?cn.page:"credit-note.html")+"</div></div>")}
      // Outstanding: age split + top 5 only; the full list is on Billing & Outstanding.
      const ageBox=out?'<div class="rd-bd"><div class="rd-age"><div class="g">0–15 days<b>'+rs(out.age.a)+'</b></div><div class="b">16–30 days<b>'+rs(out.age.b)+'</b></div><div class="a">31–60 days<b>'+rs(out.age.c)+'</b></div><div class="r">60+ days<b>'+rs(out.age.d)+"</b></div></div></div>":"";
      const ost=out?card("💳 Outstanding to collect · "+rs(out.total),go("party-billing.html","All parties →"),ageBox+(out.parties.length?'<div class="rd-scroll"><table><tbody>'+
        out.parties.slice(0,5).map(p=>"<tr><td>"+esc(p.party)+'</td><td class="n">'+fmt(p.due)+'</td><td class="n">'+(p.oldest==null?"—":badge(p.oldest>60?"r":p.oldest>30?"a":"g",p.oldest+" days"))+"</td></tr>").join("")+"</tbody></table></div>":'<div class="rd-empty">✓ Nothing due.</div>'),
        out.parties.length>5?"Top 5 of "+out.parties.length+" parties":""):"";
      const cs=chequesSoon(cq);
      const cheques=cq&&cs.length?card("📅 Cheques to deposit",go("accounts-dashboard.html#cheques","Cheques →"),"<table><tbody>"+cs.slice(0,6).map(c=>"<tr><td>"+(String(c.cheque_date)<=t?badge("a",dmy(c.cheque_date)):dmy(c.cheque_date))+"</td><td>"+esc(c.party||"—")+'</td><td class="n">'+rs(c.amount)+"</td></tr>").join("")+"</tbody></table>"):"";
      let night="";
      if(acc){const c=(acc.closes||[]).find(x=>x.date===T2&&!x.is_start),past=T2<t;
        night=card("🌙 Night cash handover"+(T2===t?"":" · "+dm(T2)),"",'<div class="rd-bd rd-line">'+(c?badge("g","Closed")+"<span>Counted "+rs(c.counted)+(c.handed_to_name?" · with "+esc(c.handed_to_name):"")+"</span>":
          past?badge("r","Not closed")+"<span>Day "+dm(T2)+" was not closed</span>":badge("a","Not closed")+"<span>Close today after counting the notes</span>"+go("accounts-dashboard.html?new=CLOSE",'<span class="rd-btn">Close day</span>'))+"</div>")}
      if(PH())return qa+shell([],[where,rets],[brandCard(ov)]);
      return strip(k)+qa+shell([],[where,rets,ost],[night,cheques,brandCard(ov)]);
    },

    /* ===== Godown Manager: today's work as tasks (Mohit, 7 Dec 2026) =====
       Each vehicle is one task card with its steps in order and one button that opens that exact work:
       Sales vehicle  : Vehicle came → Load qty + photo → Mark loaded → Tally bill → Gate out
       Purchase       : Vehicle came → Check goods → Photo → Done
       Market return  : Came back → Office OK → Check goods
       Only work given to this login (Sales Head / Admin assigned) + every gate job while he holds today's Gate Pass duty. */
    async warehouse(){
      const t=today();
      // Independent warehouse reads can run while the orders arrive.
      const purchaseRead=(async()=>{
        const from30=shift(t,-30);
        const gb=(await safe(C.from("lwb_goods_inward").select("id,invoice_no,supplier_name,vehicle_no,received_date,created_at,time_in,time_out").eq("godown_user_id",UID).gte("received_date",from30).order("received_date",{ascending:false}).limit(200)))||[];
        const chk=new Set();
        if(gb.length){const gi=gb.map(x=>x.id);for(let i=0;i<gi.length;i+=100){const c=await safe(C.from("lwb_purchase_checks").select("inward_id").in("inward_id",gi.slice(i,i+100)));(c||[]).forEach(x=>chk.add(x.inward_id))}}
        return {gb,chk};
      })();
      const tasksRead=safe(C.from("lwb_tasks").select("id,title,due_date,priority,status,assigned_by_name").eq("assigned_to",UID).in("status",["OPEN","IN_PROGRESS"]).order("due_date").limit(300)).then(rows=>rows||[]);
      const selfRead=safe(C.rpc("lwb_self_load_orders"));
      const completedRead=safe(C.from("dispatch_assignments").select("order_id")
        .gte("loading_completed_at",t+"T00:00:00+05:30").lt("loading_completed_at",shift(t,1)+"T00:00:00+05:30").limit(1000));
      const [orders,vq,gb0,completed]=await Promise.all([loadOrders(),verifyQueue(),safe(C.rpc("lwb_gate_board")),completedRead]);
      const G=gb0&&typeof gb0==="object"&&!Array.isArray(gb0)?gb0:null,HOLD=!!(G&&G.is_holder);
      const O=orders||[],all=O.filter(o=>["transport_allocated","loading","loaded"].includes(st(o)));
      const gone=["loaded","invoiced","dispatched","out_for_delivery","delivered"];
      const waitL=O.filter(o=>["pending_approval","approved","transport_allocated"].includes(st(o))),inLoad=O.filter(o=>st(o)==="loading");
      const onWay=O.filter(o=>gone.includes(st(o))&&o.day>=shift(t,-6));
      const deliveries=onWay.length? deliveredSet(onWay.map(o=>o.id)):new Set();
      // Old loaded orders need driver details only at the gate or in today's completed count.
      // Keep the original full lookup if today's completion query failed or hit its row limit.
      const gateIds=new Set([...(G?.out_wait||[]),...(G?.out_today||[]),...(completed||[])].map(x=>x.order_id));
      const ids=all.filter(o=>st(o)!=="loaded"||!completed||completed.length>=1000||gateIds.has(o.id)).map(o=>o.id),asg=[],pick=[];
      for(let i=0;i<ids.length;i+=100){const part=ids.slice(i,i+100);
        const [r,p]=await Promise.all([safe(C.from("dispatch_assignments").select("id,order_id,loading_manager_id,vehicle_no,driver_name,driver_mobile,assigned_at,loading_completed_at").in("order_id",part)),
          safe(C.from("lwb_order_pickup").select("order_id,godown_user_id,vehicle_no,driver_name").in("order_id",part))]);
        if(r)asg.push(...r);if(p)pick.push(...p)}
      // Rajnigandha: any Godown Manager may load these (lwb_self_load_setup.sql)
      const mine=new Set((await selfRead||[]).concat(asg.filter(a=>a.loading_manager_id===UID).map(a=>a.order_id),pick.filter(p=>p.godown_user_id===UID).map(p=>p.order_id)));
      const aOf=new Map();for(const a of asg.sort((x,y)=>String(x.id).localeCompare(String(y.id))))aOf.set(a.order_id,a);
      const pOf=new Map(pick.map(p=>[p.order_id,p]));
      const plate=v=>String(v||"").toUpperCase().replace(/[^A-Z0-9]/g,"");
      const veh=o=>{const a=aOf.get(o.id)||{},p=pOf.get(o.id)||{};return plate(a.vehicle_no||p.vehicle_no)||"—"};
      const drv=o=>{const a=aOf.get(o.id)||{},p=pOf.get(o.id)||{};return {name:a.driver_name||p.driver_name||"",mob:a.driver_mobile||""}};
      const pend=all.filter(o=>mine.has(o.id)&&st(o)!=="loaded");
      // Approved cases still to load, order-wise and SKU-wise.
      const extraRead=HOLD&&!window.LWBGateDash?safe(C.rpc("lwb_gate_extra",{p_days:1})):null;
      const it=pend.length?await itemsOf(pend.map(o=>o.id),"order_id,sku_name,ordered_qty,approved_qty"):[];
      const cs=x=>num(x.approved_qty??x.ordered_qty),byO=new Map(),byS=new Map();
      for(const x of it||[]){byO.set(x.order_id,(byO.get(x.order_id)||0)+cs(x));const k=key(x.sku_name),y=byS.get(k)||{sku:x.sku_name,cases:0,orders:new Set()};y.cases+=cs(x);y.orders.add(x.order_id);byS.set(k,y)}
      const qOf=o=>it?byO.get(o.id)||0:num(o.total_qty),pendQ=pend.reduce((n,o)=>n+qOf(o),0);
      const tm=v=>v?new Date(v).toLocaleTimeString("en-GB",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit"}):"";
      const groupBy=(rows,f)=>{const m=new Map();for(const r of rows){const k=f(r);if(!m.has(k))m.set(k,[]);m.get(k).push(r)}return m};
      const parties=rows=>{const n=[...new Set(rows.map(o=>o.customer_name||o.party).filter(Boolean))];return esc(n.slice(0,2).join(", "))+(n.length>2?" +"+(n.length-2):"")};
      // Steps: done ✓ / now (amber) / later (grey). k = index of the current step.
      const steps=(names,k,warn)=>'<ol class="rd-st">'+names.map((n,i)=>'<li class="'+(i<k?"ok":i===k?(warn?"wt":"now"):"")+'">'+(i<k?"✓ ":"")+esc(n)+"</li>").join("")+"</ol>";
      const tel=m=>m?' <a class="rd-tel" href="tel:'+esc(m)+'" aria-label="Call driver">📞</a>':"";
      const task=(cls,plateTxt,head,meta,stp,btn)=>'<div class="rd-task '+cls+'"><div class="rd-tk-h"><span class="rd-plate">'+esc(plateTxt)+"</span>"+head+'</div><div class="rd-tk-m"><span>'+meta+"</span>"+(btn||"")+"</div>"+stp+"</div>";
      const btn=(href,txt,ghost)=>href&&can(href.split("?")[0])?'<a class="rd-go'+(ghost?" gh":"")+'" href="'+esc(href)+'">'+txt+"</a>":"";

      /* 1. Load: my vehicles not loaded yet (grouped by vehicle) */
      const L=[...groupBy(pend,veh)].map(([v,rows])=>{const a=aOf.get(rows[0].id)||{},d=drv(rows[0]),on=rows.some(o=>st(o)==="loading");
        return {v,rows,on,d,q:rows.reduce((n,o)=>n+qOf(o),0),since:a.assigned_at||rows[0].created_at}}).sort((x,y)=>(y.on-x.on)||String(x.since).localeCompare(String(y.since)));
      const SL=["Came","Loading","Loaded","Tally bill","Gate out"];
      const loadC=card("🚛 1 · Load vehicle",go("loading-dispatch.html","All loading →"),L.length?'<div class="rd-tasks">'+L.map(x=>{const first=x.rows.find(o=>st(o)==="loading")||x.rows[0];
        return task(x.on?"now":"",x.v==="—"?"No vehicle no.":x.v,(x.d.name?'<span class="rd-tk-w">'+esc(x.d.name)+tel(x.d.mob)+"</span>":"")+badge(x.on?"a":"r",x.on?"Loading":"To load"),
          "<b>"+x.rows.length+" PO · "+fmt(x.q)+" "+qWord()+"</b> <small>"+parties(x.rows)+(x.since?" · "+ago(x.since)+" ago":"")+"</small>",
          steps(SL,x.on?1:0),btn("loading-dispatch.html?order="+encodeURIComponent(first.id),x.on?"Continue →":"▶ Start loading"))}).join("")+"</div>":'<div class="rd-empty">✓ No vehicle to load right now.</div>',
        L.length?"Open the vehicle, enter loaded qty, add the vehicle photo (number plate), press Mark loaded.":"","rdLoad");

      /* 2. Gate out (Gate Pass holder): loaded vehicles at the gate. Others see their loaded vehicles waiting for the gate. */
      const okBill=o=>!!o.bill_no;
      const gw=G?(G.out_wait||[]).filter(o=>HOLD||mine.has(o.order_id)):[];
      const GV=[...groupBy(gw,o=>o.vehicle_no||"—")].map(([v,rows])=>({v,rows,ok:rows.filter(okBill).length,q:rows.reduce((n,o)=>n+num(o.cases),0),d:rows.find(o=>o.driver)||{},at:rows.map(o=>o.loaded_at).filter(Boolean).sort()[0]}))
        .sort((x,y)=>(y.ok===y.rows.length)-(x.ok===x.rows.length)||String(x.at).localeCompare(String(y.at)));
      const gateReady=GV.filter(x=>x.ok);
      const gateC=G&&(HOLD||GV.length)?card("🚧 2 · Gate out"+(HOLD?"":" (waiting)"),go("gate-pass.html","Gate Pass →"),GV.length?'<div class="rd-tasks">'+GV.map(x=>{const all1=x.ok===x.rows.length;
        return task(all1?"go":"wt",x.v==="—"?"No vehicle no.":x.v,(x.d.driver?'<span class="rd-tk-w">'+esc(x.d.driver)+tel(x.d.driver_mobile)+"</span>":"")+(all1?badge("g","Ready to go"):badge("a",(x.rows.length-x.ok)+" bill pending")),
          "<b>"+x.rows.length+" PO · "+fmt(x.q)+" "+qWord()+"</b> <small>"+parties(x.rows)+(x.at?" · loaded "+tm(x.at):"")+"</small>",
          steps(SL,x.ok?4:3,!x.ok),HOLD&&x.ok?btn("gate-pass.html?tab=out","🚚 Out for delivery"):!HOLD?'<small class="rd-tk-x">Gate: '+esc((G.holder&&G.holder.name)||"nobody yet")+"</small>":'<small class="rd-tk-x">Wait for Tally bill</small>')}).join("")+"</div>":'<div class="rd-empty">✓ No loaded vehicle at the gate.</div>',
        HOLD?"Enter the bill number and amount of each party (must match Accounts), then Out for delivery.":"Today's Gate Pass holder sends these out.","rdGate"):"";

      /* 3. Unload purchase: given to me (or every vehicle while I hold the gate) */
      const {gb,chk}=await purchaseRead;
      const gbIds=new Set(gb.map(x=>x.id)),GP=new Map(((G&&G.purchases)||[]).map(p=>[p.id,p]));
      /* 9 Dec 2026 (Mohit): Time In and Out are not typed together. Steps: In (tap when the vehicle comes) → Check → Photo →
         Empty (tap when unloading is over = Time Out). A vehicle checked today stays here till "Vehicle empty" is pressed. */
      const purOf=(p,ck)=>({id:p.id,inv:p.invoice_no,sup:p.supplier||p.supplier_name,v:p.vehicle_no,cases:p.cases,tin:p.time_in||null,tout:p.time_out||null,
        at:p.time_in||p.created_at||p.received_date,photo:!!(ck&&p.photo_due),chk:!!ck});
      const waitOut=p=>p.checked_at&&p.time_in&&!p.time_out&&!p.photo_due;
      const P=(HOLD?[...GP.values()].filter(p=>!p.checked_at||p.photo_due||waitOut(p)).map(p=>purOf(p,!!p.checked_at))
        :gb.filter(x=>!chk.has(x.id)).map(x=>{const g=GP.get(x.id)||{};return purOf({...x,cases:g.cases},false)})
          .concat([...GP.values()].filter(p=>(p.photo_due||waitOut(p))&&gbIds.has(p.id)).map(p=>purOf(p,true))))
        .sort((x,y)=>(x.chk-y.chk)||(x.photo-y.photo)||String(x.at).localeCompare(String(y.at)));
      const SP=["In","Check","Photo","Empty"];
      const kOf=p=>!p.chk?(p.tin?1:0):p.photo?2:3;
      const hm=v=>v?tm(v):"";
      const purBtn=p=>{const k=kOf(p);
        return k===0?'<div class="rd-btns"><button type="button" class="rd-go" data-pmark="IN" data-id="'+esc(p.id)+'" data-v="'+esc(plate(p.v))+'">▶ Vehicle in</button><button type="button" class="rd-go gh" data-pcheck="'+esc(p.id)+'">Check</button></div>'
          :k===1?'<button type="button" class="rd-go" data-pcheck="'+esc(p.id)+'">✓ Check & photo</button>'
          :k===2?'<button type="button" class="rd-go" data-pcheck="'+esc(p.id)+'">📷 Add photo</button>'
          :'<button type="button" class="rd-go ok" data-pmark="OUT" data-id="'+esc(p.id)+'" data-v="'+esc(plate(p.v))+'">🏁 Vehicle empty</button>'};
      const purBadge=p=>{const k=kOf(p);return k===0?badge("r","Not in yet"):k===1?badge("a","To check"):k===2?badge("r","📷 Photo pending"):badge("g","Checked · unloading")};
      const purC=card("📦 3 · Unload purchase",go(HOLD?"gate-pass.html?tab=pur":"loading-dispatch.html?tab=purchase","All purchase →"),P.length?'<div class="rd-tasks">'+P.map(p=>{const k=kOf(p);
        return task(k===2?"wt":k===3?"go":"now",plate(p.v)||"No vehicle no.",'<span class="rd-tk-w">'+esc(p.sup||"Supplier")+"</span>"+purBadge(p),
          "<b>Inv "+esc(p.inv||"-")+(p.cases?" · "+fmt(p.cases)+" cs":"")+"</b> <small>"+(p.tin?"In "+hm(p.tin)+" · "+ago(p.tin)+" in godown":p.at?"bill "+ago(p.at)+" ago":"")+"</small>",
          steps(SP,k,k===2),purBtn(p))}).join("")+"</div>":'<div class="rd-empty">✓ No purchase vehicle to unload.</div>',
        P.length?"Vehicle comes: ▶ Vehicle in. Count every SKU (All OK or damage) + photo. Unloading over: 🏁 Vehicle empty (Time Out).":"","rdPur");

      /* 4. Market returns to check */
      const R=HOLD?((G.returns)||[]).filter(r=>r.status==="APPROVED"&&!r.received_at&&r.count_status!=="WAITING"):[];
      const retQ=queueItem(vq,"RETURN_RECEIVE"),retN=HOLD?R.length:retQ?num(retQ.cnt):0;
      const SR=["Came back","Office OK","Count goods","Sales verify"];
      const retC=retN?card("↩️ 4 · Returns to check",go("driver-returns.html","All returns →"),R.length?'<div class="rd-tasks">'+R.slice(0,8).map(r=>
        task("now",r.order_no||"Return",'<span class="rd-tk-w">'+esc(r.party||"")+"</span>"+(r.count_status==="SENT_BACK"?badge("r","Sent back"):badge("a","To check")),"<b>"+fmt(r.cases)+" "+qWord()+"</b> <small>"+esc(r.driver||"")+(r.created_at?" · "+ago(r.created_at)+" ago":"")+"</small>",
          steps(SR,2),btn("driver-returns.html?order="+encodeURIComponent(r.order_id),"Check return →"))).join("")+"</div>"
        :'<div class="rd-tasks">'+task("now","Returns",'<span class="rd-tk-w">Goods back from my vehicles</span>'+badge("a",retN+" to check"),"<b>"+retN+" return"+(retN==1?"":"s")+"</b>",steps(SR,2),btn("driver-returns.html","Check returns →"))+"</div>",
        "Count Good / Damage / Gasless / Leakage-Breakage / Expiry for each SKU and send for verify.","rdRet"):"";

      /* Tasks given to me */
      const tk=await tasksRead;
      const lateD=x=>days(String(x.due_date||t).slice(0,10),t),tkLate=tk.filter(x=>lateD(x)>0).length;
      const tkC=card("📝 My tasks",go("tasks.html","All tasks →"),tk.length?"<table><tbody>"+tk.slice(0,6).map(x=>{const d=lateD(x);
        return '<tr class="rd-click" onclick="location.href=\'tasks.html?id='+encodeURIComponent(x.id)+'\'"><td><b>'+esc(x.title||"Task")+"</b><br><small>TSK-"+esc(x.id)+(x.assigned_by_name?" · from "+esc(x.assigned_by_name):"")+'</small></td><td class="n">'+(x.priority==="URGENT"?badge("r","Urgent")+" ":"")+(d>0?badge("r","Overdue "+d+"d"):d===0?badge("a","Today"):badge("b",esc(dmy(x.due_date))))+"</td></tr>"}).join("")+"</tbody></table>":'<div class="rd-empty">✓ No pending task for you.</div>',"","rdTask");

      /* Done today */
      const loadedT=asg.filter(a=>mine.has(a.order_id)&&a.loading_completed_at&&istDay(a.loading_completed_at)===t);
      const outT=G?(G.out_today||[]).filter(o=>HOLD?/\(Gate\)$/.test(o.out_by||""):mine.has(o.order_id)):[];
      const purT=[...GP.values()].filter(p=>p.checked_at&&(HOLD||gbIds.has(p.id)));
      const retT=HOLD?((G.returns)||[]).filter(r=>r.received_at):[];
      const doneN=new Set(loadedT.map(a=>plate(a.vehicle_no)||a.order_id)).size+new Set(outT.map(o=>o.vehicle_no||o.order_id)).size+purT.length+retT.length;
      const dl=(n,txt)=>n?"<li><b>"+n+"</b> "+txt+"</li>":"";
      const doneC=card("✔️ Done today",go("gate-pass.html?tab=log","Register →"),doneN?'<ul class="rd-done">'+dl(new Set(loadedT.map(a=>plate(a.vehicle_no)||a.order_id)).size,"vehicle loaded ("+loadedT.length+" PO)")+dl(new Set(outT.map(o=>o.vehicle_no||o.order_id)).size,"vehicle out for delivery ("+outT.length+" PO)")+dl(purT.length,"purchase vehicle checked")+dl(retT.length,"return checked")+"</ul>":'<div class="rd-empty">Nothing finished yet today.</div>');

      const sk=[...byS.values()].sort((a,b)=>b.cases-a.cases);
      const skc=pend.length&&it?card("📦 Pending loading qty — SKU wise",go("loading-dispatch.html","Load →"),'<div class="rd-scroll"><table><thead><tr><th>SKU</th><th class="n">Orders</th><th class="n">Approved qty</th></tr></thead><tbody>'+
        sk.map(x=>"<tr><td>"+esc(x.sku)+'</td><td class="n">'+x.orders.size+'</td><td class="n"><b>'+fmt(x.cases)+" "+uOf(x.sku)+"</b></td></tr>").join("")+'</tbody><tfoot><tr><td>Total</td><td></td><td class="n"><b>'+fmt(pendQ)+"</b></td></tr></tfoot></table></div>"):"";

      /* Top (Mohit, 7 Dec 2026: "the page went on highlighting other things"): one row of work numbers, tap = jump to
         that work; Gate Pass duty is one slim line under it. The task cards follow straight away. */
      let duty="";
      if(G){const h=G.holder,p=G.pending,meP=p&&p.to_id===UID;
        const act=meP?'<button type="button" class="rd-go" data-gate="accept" data-id="'+esc(p.id)+'">✓ Take duty</button>':!h&&G.role==="warehouse"?'<button type="button" class="rd-go" data-gate="start">▶ Start my duty</button>':HOLD?btn("gate-pass.html","Gate Pass →",true):"";
        duty='<div class="rd-duty slim '+(HOLD?"me":meP?"wt":h?"":"none")+'"><span class="ic">🚧</span><span class="tx">'+(HOLD?"<b>Gate Pass duty: you</b>":
          meP?"<b>"+esc(p.from||"Gate holder")+" is handing you Gate Pass duty</b>":h?"Gate Pass today: <b>"+esc(h.name)+"</b>"+(h.mobile?' <a href="tel:'+esc(h.mobile)+'">📞</a>':""):
          "<b>Nobody has Gate Pass duty today</b>")+"</span>"+act+"</div>"}
      /* Mohit 18 Dec 2026: "dashboard pe batao ki aaj Gate Pass aapko assign hai, us hisaab se flow dikhe". The holder gets
         the whole gate flow under the duty line: each step with its count, tap = that tab of the Gate Pass page. */
      if(HOLD){
        // 23 Dec 2026 (Mohit, sketch): boxes only, details on tap (gate-dash.js). The old flow strip stays as the fallback.
        if(window.LWBGateDash)duty='<div id="gateDash"></div>';
        else{
        const X=await extraRead||{};
        const outN=(G.out_wait||[]).filter(o=>o.bill_no).length,retG=(G.returns||[]).filter(r=>r.status==="APPROVED"&&!r.received_at&&r.count_status!=="WAITING").length,
          purG=(G.purchases||[]).filter(p=>!p.checked_at).length,cashW=(X.cash||[]).filter(c=>c.status==="WAITING").length,cashA=(X.cash||[]).filter(c=>c.status==="APPROVED").length,
          inG=(X.visitors||[]).filter(v=>!v.out_at).length;
        const F=[["out","🚚","Vehicle out + OTP",outN,outN?"Ready to go":"None waiting"],["ret","↩️","Returns",retG,retG?"To count":"Nothing"],["pal","▦","Pallets back",0,"Count & approve"],
          ["pur","🚛","Purchase",purG,purG?"To check":"Nothing"],["cash","💵","Cash sale",cashA||cashW,cashA?cashA+" give goods":cashW?cashW+" with Sales Head":"＋ New"],
          ["gst","👤","Guests",inG,inG?"Inside now":"＋ Guest in"],["log","📒","Register",0,"Today"]];
        duty+='<div class="rd-gflow">'+F.map((f,i)=>'<a href="gate-pass.html?tab='+f[0]+'" class="'+(f[3]?"on":"")+'"><span class="st">'+(i+1)+'</span><span class="ic">'+f[1]+'</span><b>'+esc(f[2])+(f[3]?' <i>'+fmt(f[3])+"</i>":"")+"</b><small>"+esc(f[4])+"</small></a>").join("")+"</div>";
        }
      }
      const todo=L.length+gateReady.length*(HOLD?1:0)+P.length+retN+tk.length;
      const jump=(id,tone,label,n,foot)=>kpi(n?tone:"green",label,n?fmt(n):"✓ 0",foot,"#"+id);
      const top=strip([
        "rd-cnt",jump("rdLoad","amber","🚛 Load vehicle",L.length,L.length?fmt(L.reduce((n,x)=>n+x.q,0))+" "+qWord()+" to load":"Nothing to load"),
        HOLD||GV.length?jump("rdGate","blue","🚧 Gate out",HOLD?gateReady.length:GV.length,HOLD?(GV.length-gateReady.length?(GV.length-gateReady.length)+" waiting for bill":"Ready to send"):"Waiting at gate"):"",
        jump("rdPur","red","📦 Unload purchase",P.length,P.length?[P.filter(x=>!x.chk).length+" to check",P.filter(x=>kOf(x)===3).length+" unloading"].filter(t=>t[0]!=="0").join(" · ")||P.filter(x=>x.photo).length+" photo pending":"No purchase vehicle"),
        jump("rdRet","amber","↩️ Returns to check",retN,retN?"Goods back from market":"Nothing to check"),
        jump("rdTask","violet","📝 My tasks",tk.length,tkLate?'<span class="dn">'+tkLate+" late</span>":tk.length?"Due soon":"No task"),
        kpi(doneN?"green":"teal","✔️ Done today",fmt(doneN),todo?todo+" jobs left":"All done ✓")]);
      /* Mohit 16 Dec 2026: "why the whole list on the dashboard?" Top = plain totals only (pending, loading, delivered,
         remaining, returns), one Damage button. Tap a total = its list in a popup. Work cards stay folded below. */
      const dset=await deliveries;
      const delT=onWay.filter(o=>dset.has(o.id)),remain=onWay.filter(o=>!dset.has(o.id)&&st(o)!=="delivered");
      const qs=l=>fmt(l.reduce((n,o)=>n+num(o.total_qty),0))+" "+qWord();
      const tot=strip([
        kpi(waitL.length?"amber":"green","Pending orders",fmt(waitL.length),waitL.length?qs(waitL)+" not loaded":"Nothing pending","",orders&&lst("Pending orders","Not loaded yet",waitL)),
        kpi(inLoad.length?"blue":"teal","In loading",fmt(inLoad.length),inLoad.length?qs(inLoad):"No vehicle loading","",orders&&lst("In loading","Vehicles loading now",inLoad)),
        kpi("green","Delivered",fmt(delT.length),"Last 7 days loaded","",orders&&lst("Delivered","Loaded in the last 7 days and delivered",delT)),
        kpi(remain.length?"red":"green","Delivery left",fmt(remain.length),remain.length?qs(remain)+" on vehicle":"All delivered","",orders&&lst("Delivery left","Loaded, not delivered yet",remain)),
        kpi(retN?"amber":"green","Returns",fmt(retN),retN?"To check":"Nothing to check","driver-returns.html")]);
      const act='<div class="rd-qa rd-qa-row">'+[["damage-register.html?new=damage","⚠️","Damage / Leakage / Gasless"],["gate-pass.html","🚧","Gate Pass"],["stock-audit.html","🌙","Night Audit"],["damage-register.html","🧾","Damage Register"]]
        .filter(x=>can(x[0].split("?")[0])).map(x=>'<a href="'+x[0]+'"><span>'+x[1]+"</span>"+x[2]+"</a>").join("")+"</div>";
      /* Mohit 18 Dec 2026: the Godown Manager Dashboard IS the tile menu (screen 6), with a small number on each work tile
         (vehicles to load / loading, purchase vehicles, returns, gate, tasks). Totals and work cards fold below. */
      const vLoad=L.length,vOn=L.filter(x=>x.on).length;
      const CNT={
        "loading-dispatch.html":{n:vLoad,tone:vOn?"a":"r",s:vLoad?(vOn?vOn+" loading · ":"")+fmt(L.reduce((n,x)=>n+x.q,0))+" "+qWord():"No vehicle"},
        "purchase-register.html":{n:P.length,tone:"r",s:P.length?P.filter(x=>!x.chk).length+" to check":"Nothing to unload"},
        "gate-pass.html":{n:HOLD?gateReady.length:GV.length,tone:"b",s:HOLD?(gateReady.length?"Ready to go out":"Gate duty: you"):GV.length?"Waiting at gate":"No vehicle"},
        "driver-returns.html":{n:retN,tone:"a",s:retN?"To check":"Nothing to check"},
        "tasks.html":{n:tk.length,tone:tkLate?"r":"v",s:tkLate?tkLate+" late":tk.length?"Open":"No task"}};
      window.__lwbGmCnt=CNT;
      const tiles=window.ERPGmTilesHtml?'<div class="rd-gm">'+window.ERPGmTilesHtml("warehouse","dashboard.html",CNT,["dashboard.html"])+"</div>":tot+act;
      return duty+(HOLD&&window.LWBGateDash?'<details class="rd-more"><summary>All pages ▾</summary>'+tiles+"</details>":tiles)+'<details class="rd-more"><summary>My work details ('+todo+' jobs) ▾</summary>'+(window.ERPGmTilesHtml?tot:"")+top+'<div class="rd-grid"><div class="rd-col">'+[loadC,gateC,purC,retC].filter(Boolean).join("")+'</div><div class="rd-col" id="rdSide">'+[tkC,doneC,skc].filter(Boolean).join("")+"</div></div></details>";
    },

    /* ===== Salesman: today's orders, today's / month target, delivery, date-wise (Mohit, 7 Dec 2026) ===== */
    async sales(){
      const t=today(),m0=t.slice(0,8)+"01";
      const [mine,tg0,bills,pl,cm]=await Promise.all([safe(C.rpc("lwb_my_orders",{p_days:45})),safe(C.from("lwb_sales_targets").select("target_amount").eq("month",m0).eq("salesman_id",UID).maybeSingle()),
        PH()?null:safe(C.rpc("lwb_party_bills")),PLAN?PLAN:safe(C.rpc("lwb_my_sales_plan")),safe(C.rpc("lwb_company_month",{p_month:m0}))]);
      // Brand targets (Company / Brand page): used when no overall target is set, and shown brand-wise.
      const myT=cm&&cm.targets?cm.targets.filter(x=>x.salesman_id===UID&&num(x.target_amount)>0):[];
      const tg=tg0&&num(tg0.target_amount)?tg0:myT.length?{target_amount:sum(myT,x=>x.target_amount)}:tg0;
      const plan=pl&&typeof pl==="object"?pl:null;
      const M=Array.isArray(mine)?mine:[],L=M.filter(live).map(o=>({...o,day:istDay(o.order_date)}));
      const mo=L.filter(o=>o.day>=m0),td=L.filter(o=>o.day===t),mv=sum(mo,o=>o.total_amount),tv=sum(td,o=>o.total_amount),tgt=tg?num(tg.target_amount):0,p=pct(mv,tgt);
      const mName=new Date().toLocaleDateString("en-IN",{month:"long"});
      // Today's target = what is still needed this month ÷ days left (today included), counted from this morning.
      const left=daysLeft(),need0=tgt?Math.max(0,(tgt-(mv-tv))/left):0,tp=need0?pct(tv,need0):null;
      const done=o=>o.delivery_status==="DELIVERED"||o.delivery_status==="PARTIAL",s2=st,dDay=o=>o.delivered_at?istDay(o.delivered_at):"";
      const delT=L.filter(o=>done(o)&&dDay(o)===t),pend=L.filter(o=>!done(o)&&!["delivered"].includes(s2(o)));
      const waiting=L.filter(o=>WAIT.includes(s2(o))),appr=L.filter(o=>s2(o)==="approved"||s2(o)==="transport_allocated"),way=L.filter(o=>["loading","loaded","invoiced","dispatched"].includes(s2(o))&&!done(o));
      const k=[
        kpi("blue","Today's orders",rs(tv),fmt(td.length)+" order"+(td.length==1?"":"s")+" · "+fmt(sum(td,o=>o.total_qty))+" "+qWord(),"my-sales.html#orders",mine&&lst("Today's orders","My orders taken today",td)),
        kpi(tp==null?"teal":tp>=100?"green":"amber","Today's target",need0?rs(need0):tgt?"✓ Done":"Not set",
          need0?(tv>=need0?'<span class="up">✓ Reached</span> · sold '+rs(tv):'<span class="dn">'+rs(need0-tv)+" more</span> to reach"):tgt?"Month target reached 🎉":"Ask Sales Head"),
        kpi(p==null?"teal":p>=75?"green":p>=50?"amber":"red",mName+" target",p==null?lakh(mv):p+"%",tgt?lakh(mv)+" of "+lakh(tgt)+" · "+left+" day"+(left==1?"":"s")+" left":"Sold "+lakh(mv)+" · target not set","sales-targets.html",mine&&lst(mName+" orders","My orders this month",mo)),
        kpi("green","Delivered today",fmt(delT.length),delT.length?rs(sum(delT,o=>o.total_amount))+" · "+fmt(sum(delT,o=>o.total_qty))+" "+qWord():"No delivery yet today","",mine&&lst("Delivered today","My orders delivered today",delT)),
        kpi(pend.length?"amber":"green","Pending delivery",fmt(pend.length),waiting.length?'<span class="dn">'+waiting.length+" waiting approval</span>":"All approved","my-sales.html#orders",mine&&lst("Pending delivery","My orders not delivered yet (45 days)",pend))];
      const QA=[["order-entry.html","🛒","New PO"],["party-calls.html","📞","Call list"],["market-report.html","📊","Market"],["party-ledger.html","📒","Ledger"]].filter(x=>can(x[0]));
      const qa=QA.length?'<div class="rd-qa rd-qa-row">'+QA.map(x=>'<a href="'+x[0]+'"><span>'+x[1]+"</span>"+x[2]+"</a>").join("")+"</div>":"";
      // Date-wise: last 7 days, orders taken and delivered each day; month total below.
      const dw=[];for(let i=0;i<7;i++){const d=shift(t,-i),od=L.filter(o=>o.day===d),dd=L.filter(o=>done(o)&&dDay(o)===d);dw.push({d,n:od.length,v:sum(od,o=>o.total_amount),q:sum(od,o=>o.total_qty),dl:dd.length,dv:sum(dd,o=>o.total_amount)})}
      const moD=L.filter(o=>done(o)&&dDay(o)>=m0);
      const dateWise=mine?card("📅 Date-wise — my orders & delivery",go("my-sales.html","My Sales →"),'<div class="rd-scroll"><table><thead><tr><th>Date</th><th class="n">Orders</th><th class="n">Amount ₹</th><th class="n hide-sm">'+esc(qWord())+'</th><th class="n">Delivered</th></tr></thead><tbody>'+
        dw.map(r=>'<tr'+(r.d===t?' class="rd-hl"':"")+"><td>"+(r.d===t?"<b>Today</b>":dm(r.d))+'</td><td class="n">'+(r.n?"<b>"+r.n+"</b>":'<span class="rd-mut">0</span>')+'</td><td class="n">'+(r.v?fmt(r.v):'<span class="rd-mut">—</span>')+'</td><td class="n hide-sm">'+(r.q?fmt(r.q):'<span class="rd-mut">—</span>')+'</td><td class="n">'+(r.dl?badge("g",r.dl+" · "+lakh(r.dv)):'<span class="rd-mut">0</span>')+"</td></tr>").join("")+
        '</tbody><tfoot><tr><td>'+esc(mName)+'</td><td class="n"><b>'+mo.length+'</b></td><td class="n"><b>'+fmt(mv)+'</b></td><td class="n hide-sm"><b>'+fmt(sum(mo,o=>o.total_qty))+'</b></td><td class="n"><b>'+moD.length+"</b></td></tr></tfoot></table></div>"):"";
      const pp=(plan&&plan.parties)||[],notes=(plan&&plan.notes)||[];
      const planCard=plan?card("📍 Today's plan",go("my-sales.html","My Sales →"),(notes.length?'<div class="rd-alert rd-headnote"><span>📢</span><span><b>Sales Head:</b> '+notes.map(esc).join(" · ")+"</span></div>":"")+
        (pp.length?pp.slice(0,6).map(x=>'<div class="rd-alert">'+badge(x.days==null||x.days>=10?"r":x.days>=5?"a":"b",x.days==null?"New":x.days+" days")+"<span><b>"+esc(x.name)+"</b><br><small>"+(x.city?esc(x.city)+" · ":"")+(x.days==null?"No order yet":"Last order "+dmy(x.last_order_date))+"</small></span>"+
          go("order-entry.html?party="+encodeURIComponent(x.name),'<span class="rd-btn">+ PO</span>')+"</div>").join(""):'<div class="rd-empty">'+(plan.setup===false?"Sales Head has not set up your parties yet.":"✓ Every party has ordered recently. Good work!")+"</div>"),
        pp.length>6?"Showing 6 of "+pp.length+" parties due":pp.length?"Parties with no order for "+(plan.due_after_days||3)+"+ days":""):"";
      const stage=o=>o.delivery_status==="DELIVERED"?badge("g","Delivered"):o.delivery_status==="PARTIAL"?badge("a","Part delivered"):o.delivery_status==="NOT_DELIVERED"?badge("r","Not delivered"):
        WAIT.includes(s2(o))?badge("a","Waiting"):s2(o)==="approved"?badge("b","Approved"):s2(o)==="transport_allocated"?badge("b","Driver assigned"):s2(o)==="loading"?badge("b","Loading"):badge("b","On the way");
      const orders=mine?card("🧾 My orders — where are they",go("my-sales.html#orders","All →"),'<div class="rd-bd"><div class="rd-flow rd-flow3">'+step(waiting.length,"Waiting approval","",waiting.length>0,"my-sales.html#orders",lst("Waiting approval","My orders waiting for Sales Head",waiting))+step(appr.length,"Approved","",0,"",lst("Approved","My approved orders",appr))+step(way.length,"On the way","",0,"",lst("On the way","Loaded / dispatched, not delivered yet",way))+"</div></div>"+
        (L.length?"<table><tbody>"+L.slice(0,5).map(o=>'<tr><td><b class="rd-po">'+esc(o.order_no||"—")+"</b> "+esc(o.customer_name||"")+'</td><td class="n">'+stage(o)+"</td></tr>").join("")+"</tbody></table>":'<div class="rd-empty">No order in the last 45 days.</div>')):"";
      // To collect: outstanding of parties this salesman ordered for (45 days) or has in his plan.
      let coll="";
      if(Array.isArray(bills)){const mineP=new Set(M.map(o=>key(o.customer_name)).concat(pp.map(x=>key(x.name)))),g=new Map();
        for(const b of bills){const k2=key(b.customer_name);if(!mineP.has(k2))continue;g.set(k2,{n:b.customer_name,v:(g.get(k2)||{v:0}).v+num(b.outstanding_amount)})}
        const list=[...g.values()].filter(x=>x.v>=1).sort((a,b)=>b.v-a.v);
        if(list.length)coll=card("💰 My parties — to collect",go("party-ledger.html","Ledger →"),"<table><tbody>"+list.slice(0,5).map(x=>"<tr><td>"+esc(x.n)+'</td><td class="n"><b>'+rs(x.v)+"</b></td></tr>").join("")+"</tbody></table>","Total "+rs(sum(list,x=>x.v))+" · "+list.length+" part"+(list.length==1?"y":"ies"))}
      let brands="";
      if(myT.length&&window.LWBBrand){const bl=(await LWBBrand.load(C).catch(()=>({companies:[]}))).companies||[];
        brands=card("🏷️ My brand targets — "+mName,"","<div class=\"rd-bd\">"+myT.map(x=>{const c=bl.find(y=>y.id===x.company_id)||{name:"Brand",color:"#235695"},v=sum((cm.sales||[]).filter(s=>s.company_id===x.company_id),s=>s.amount),q=pct(v,num(x.target_amount));
          return '<div class="rd-rowp"><span><span class="rd-dot" style="background:'+esc(c.color)+'"></span>'+esc(c.name)+"</span>"+bar(q,q<50?"red":q<75?"amb":"")+'<b class="sm">'+lakh(v)+" / "+lakh(x.target_amount)+"</b></div>"}).join("")+"</div>")}
      return strip(k)+qa+'<div class="rd-grid"><div class="rd-col">'+dateWise+orders+planCard+'</div><div class="rd-col" id="rdSide">'+brands+coll+"</div></div>";
    },

    /* ===== Driver: my trips, POs to deliver, cash collected (Mohit, 7 Dec 2026) ===== */
    async driver(){
      // Mohit (16 Dec 2026): a driver's home is My Trip (today's work + trip map); this card view stays for Admin's preview.
      if(ROLE==="driver"){location.replace("driver-trip.html");return ""}
      const t=today();
      const [dl,asg,dw]=await Promise.all([safe(C.rpc("lwb_driver_my_delivery_orders")),safe(C.rpc("lwb_driver_list_assigned_orders")),safe(C.rpc("lwb_driver_my_days",{p_days:30}))]);
      const D=Array.isArray(dl)?dl:[],A=Array.isArray(asg)?asg:[],ids=new Set(D.map(x=>x.order_id));
      const rep=x=>x&&x.report&&typeof x.report==="object"?x.report:null,rs2=x=>(rep(x)||{}).delivery_status||"";
      const wait=A.filter(x=>!ids.has(x.order_id)).concat(D.filter(x=>!rep(x)&&(x.loading_pending===true||["transport_allocated","loading"].includes(String(x.order_status||"").toLowerCase()))));
      const go2=D.filter(x=>!rep(x)&&!wait.includes(x));
      const repT=D.filter(x=>rep(x)&&istDay(rep(x).reported_at)===t),okT=repT.filter(x=>["DELIVERED","PARTIAL"].includes(rs2(x))),badT=repT.filter(x=>rs2(x)==="NOT_DELIVERED");
      const val=x=>num(x.loaded_goods_value),cs=x=>num(x.loaded_cases??x.planned_cases),cash=sum(repT,x=>rep(x).cash_reported);
      const day0=(Array.isArray(dw)?dw:[]).find(x=>String(x.day)===t)||null,trips=day0?num(day0.trips):new Set(D.concat(A).filter(x=>!rep(x)||istDay(rep(x).reported_at)===t).map(x=>String(x.vehicle_no||"").toUpperCase().replace(/[^A-Z0-9]/g,""))).size;
      const mo=(Array.isArray(dw)?dw:[]).filter(x=>String(x.day)>=t.slice(0,8)+"01");
      const DCOLS=[{t:"PO No.",v:"order_no"},{t:"Party",v:"party_name"},{t:"City",v:"party_city"},{t:"Vehicle",v:"vehicle_no"},{t:"Cases",v:x=>cs(x),num:true,sum:true,dec:0},{t:"Goods ₹",v:x=>val(x),money:true,sum:true}];
      const k=[
        kpi(go2.length?"amber":"green","🚚 To deliver now",fmt(go2.length),go2.length?fmt(sum(go2,cs))+" cases · "+rs(sum(go2,val)):"Nothing on the vehicle","#rdDel",lst("To deliver now","Loaded on my vehicle, not delivered yet",go2,DCOLS,"driver-delivery.html")),
        kpi("green","Delivered today",fmt(okT.length),okT.length?rs(sum(okT,val))+(badT.length?' · <span class="dn">'+badT.length+" not delivered</span>":""):badT.length?'<span class="dn">'+badT.length+" not delivered</span>":"No delivery yet","",lst("Delivered today","My delivery reports today",okT,DCOLS,"driver-delivery.html")),
        kpi("teal","Cash collected today",rs(cash),"Give it to the office","",lst("Money collected today","From my delivery reports",repT.filter(x=>num(rep(x).cash_reported)),[{t:"PO No.",v:"order_no"},{t:"Party",v:"party_name"},{t:"Mode",v:x=>rep(x).payment_mode||""},{t:"Amount",v:x=>num(rep(x).cash_reported),money:true,sum:true}],"driver-delivery.html")),
        kpi(wait.length?"blue":"teal","Waiting for loading",fmt(wait.length),wait.length?"At the godown":"No vehicle at godown","#rdWait"),
        kpi("violet","My trips today",fmt(trips),mo.length?fmt(sum(mo,x=>x.trips))+" trips · "+fmt(sum(mo,x=>x.delivered))+" PO this month":"This month","#rdDays")];
      const veh=x=>String(x.vehicle_no||"").toUpperCase().replace(/[^A-Z0-9]/g,"")||"No vehicle no.";
      const btn=(href,txt)=>can(href.split("?")[0])?'<a class="rd-go" href="'+esc(href)+'">'+txt+"</a>":"";
      const task=(cls,pl,head,meta,b)=>'<div class="rd-task '+cls+'"><div class="rd-tk-h"><span class="rd-plate">'+esc(pl)+"</span>"+head+'</div><div class="rd-tk-m"><span>'+meta+"</span>"+(b||"")+"</div></div>";
      const delC=card("🚚 Deliver now",go("driver-delivery.html","All deliveries →"),go2.length?'<div class="rd-tasks">'+go2.map(x=>task("now",veh(x),'<span class="rd-tk-w">'+esc(x.party_city||"")+"</span>"+badge("a","To deliver"),
          "<b>"+esc(x.party_name||"Party")+"</b><br><small>"+esc(x.order_no||"")+" · "+fmt(cs(x))+" cases"+(val(x)?" · "+rs(val(x)):"")+"</small>",btn("driver-delivery.html?order="+encodeURIComponent(x.order_id),"Deliver →"))).join("")+"</div>"
        :'<div class="rd-empty">✓ Nothing to deliver right now.</div>',go2.length?"Open the PO, give the goods, take the photo / sign, enter money received, Submit.":"","rdDel");
      const waitC=wait.length?card("📦 Waiting for loading","",'<div class="rd-tasks">'+wait.map(x=>task("wt",veh(x),badge("b","At godown"),"<b>"+esc(x.party_name||"Party")+"</b><br><small>"+esc(x.order_no||"")+" · "+fmt(cs(x))+" cases"+(x.loading_person?" · loading by "+esc(x.loading_person):"")+"</small>","")).join("")+"</div>","Godown Manager loads these on your vehicle.","rdWait"):"";
      const doneC=card("✔️ Done today",go("driver-delivery.html","Delivery / POD →"),repT.length?"<table><tbody>"+repT.map(x=>"<tr><td><b class=\"rd-po\">"+esc(x.order_no||"")+"</b> "+esc(x.party_name||"")+'</td><td class="n">'+(rs2(x)==="DELIVERED"?badge("g","Delivered"):rs2(x)==="PARTIAL"?badge("a","Part"):badge("r","Not delivered"))+(num(rep(x).cash_reported)?" <b>"+rs(rep(x).cash_reported)+"</b>":"")+"</td></tr>").join("")+"</tbody></table>":'<div class="rd-empty">Nothing delivered yet today.</div>');
      const DW=(Array.isArray(dw)?dw:[]).slice(0,10);
      const daysC=card("📅 My trips — date-wise","",DW.length?'<div class="rd-scroll"><table><thead><tr><th>Date</th><th class="n">Trips</th><th class="n">PO delivered</th><th class="n hide-sm">Cases</th><th class="n">Cash ₹</th></tr></thead><tbody>'+
        DW.map(x=>'<tr'+(String(x.day)===t?' class="rd-hl"':"")+"><td>"+(String(x.day)===t?"<b>Today</b>":dm(String(x.day)))+'</td><td class="n"><b>'+fmt(x.trips)+'</b></td><td class="n">'+fmt(x.delivered)+(num(x.not_delivered)?' <span class="rd-b rd-b-r">'+fmt(x.not_delivered)+" not</span>":"")+'</td><td class="n hide-sm">'+fmt(x.cases)+'</td><td class="n">'+(num(x.cash)?fmt(x.cash):'<span class="rd-mut">—</span>')+"</td></tr>").join("")+
        "</tbody>"+(mo.length?'<tfoot><tr><td>This month</td><td class="n"><b>'+fmt(sum(mo,x=>x.trips))+'</b></td><td class="n"><b>'+fmt(sum(mo,x=>x.delivered))+'</b></td><td class="n hide-sm"><b>'+fmt(sum(mo,x=>x.cases))+'</b></td><td class="n"><b>'+fmt(sum(mo,x=>x.cash))+"</b></td></tr></tfoot>":"")+"</table></div>"
        :'<div class="rd-empty">'+(ROLE==="driver"&&dw?"No trip in the last 30 days.":"Shows when a Driver logs in.")+"</div>","","rdDays");
      return strip(k)+'<div class="rd-grid"><div class="rd-col">'+delC+waitC+'</div><div class="rd-col" id="rdSide">'+doneC+daysC+"</div></div>";
    },

    /* ===== Transport: POs to give a vehicle, vehicles out today, free vehicles (Mohit, 7 Dec 2026) ===== */
    async transport(){
      const t=today();
      const [orders,vd]=await Promise.all([loadOrders(),safe(C.rpc("lwb_vehicle_day",{p_from:t,p_to:t}))]);
      const O=(orders||[]).filter(live),toA=O.filter(o=>st(o)==="approved"),atG=O.filter(o=>["transport_allocated","loading"].includes(st(o)));
      const V=vd&&Array.isArray(vd.vehicles)?vd.vehicles:[],R=vd&&Array.isArray(vd.rows)?vd.rows:[];
      const vk=v=>String(v||"").toUpperCase().replace(/[^A-Z0-9]/g,"");
      const byV=new Map();for(const r of R){if(r.kind&&r.kind!=="GODOWN")continue;const k2=r.vehicle_key||vk(r.vehicle_no);if(!k2)continue;const x=byV.get(k2)||{v:r.vehicle_no,d:r.driver_name,m:r.driver_mobile,rows:[]};x.rows.push(r);byV.set(k2,x)}
      const used=[...byV.values()],free=V.filter(v=>!byV.has(vk(v.vehicle_no)));
      const isDel=r=>r.report==="DELIVERED"||r.report==="PARTIAL"||!!r.mark_delivered;
      const delR=R.filter(isDel),age=o=>Date.now()-Date.parse(o.created_at||o.order_date);
      const TC=[{t:"Vehicle",v:"vehicle_no"},{t:"Driver",v:"driver_name"},{t:"PO No.",v:"order_no"},{t:"Party",v:"party"},{t:"Cases",v:"cases",num:true,sum:true,dec:0},{t:"Kg",v:"kg",num:true,sum:true,dec:0}];
      const k=[
        kpi(toA.length?"amber":"green","🚚 PO to give vehicle",fmt(toA.length),toA.length?fmt(sum(toA,o=>o.total_qty))+" "+qWord()+" · "+fmt(sum(toA,o=>o.total_weight))+" kg":"All POs have a vehicle","transport-allocation.html",orders&&lst("PO to give vehicle","Approved, no vehicle yet",toA,null,"transport-allocation.html")),
        kpi("blue","Vehicles out today",fmt(used.length),V.length?"of "+V.length+" vehicles":"Today","#rdVeh",vd&&lst("Vehicles today","Every PO on a vehicle today",R.filter(r=>!r.kind||r.kind==="GODOWN"),TC,"vehicle-report.html")),
        kpi(free.length?"teal":"green","Free vehicles",fmt(free.length),free.length?"No trip yet today":"All vehicles working","#rdFree"),
        kpi(atG.length?"violet":"green","At godown loading",fmt(atG.length),"Vehicle given, not loaded","loading-dispatch.html",orders&&lst("At godown loading","Vehicle given, loading not finished",atG,null,"loading-dispatch.html")),
        kpi("green","Delivered today",fmt(delR.length),delR.length?fmt(sum(delR,r=>r.cases))+" "+qWord():"No delivery yet","",vd&&lst("Delivered today","Driver report or Mark delivered today",delR,TC,"vehicle-report.html"))];
      const q=toA.slice().sort((a,b)=>({URGENT:0}[a.priority]??1)-({URGENT:0}[b.priority]??1)||age(b)-age(a)).slice(0,10);
      const toC=orders?card("🚚 PO to give a vehicle",go("transport-allocation.html","Transport Assignment →"),q.length?'<div class="rd-scroll"><table><thead><tr><th>PO No.</th><th>Party</th><th class="n">'+esc(qWord())+'</th><th class="n hide-sm">Kg</th><th>Waiting</th></tr></thead><tbody>'+
        q.map(o=>{const h=age(o)/36e5;return orderRow(o,'<td class="n"><b>'+fmt(o.total_qty)+'</b></td><td class="n hide-sm">'+fmt(o.total_weight)+"</td><td>"+(o.priority==="URGENT"?badge("r","Urgent")+" ":"")+badge(h>24?"r":h>8?"a":"g",ago(o.created_at||o.order_date))+"</td>")}).join("")+"</tbody></table></div>"
        :'<div class="rd-empty">✓ Every approved PO has a vehicle.</div>',toA.length>q.length?"Showing "+q.length+" of "+toA.length+" · urgent first, then oldest":"","rdTo"):"";
      const vehC=vd?card("🚛 Vehicles today",go("vehicle-report.html","Vehicle Report →"),used.length?'<div class="rd-scroll"><table><thead><tr><th>Vehicle</th><th class="hide-sm">Driver</th><th class="n">PO</th><th class="n">'+esc(qWord())+"</th><th>Status</th></tr></thead><tbody>"+
        used.sort((a,b)=>b.rows.length-a.rows.length).map(x=>{const dd=x.rows.filter(isDel).length,ld=x.rows.filter(r=>r.loaded_at).length;
          return '<tr><td><span class="rd-plate">'+esc(vk(x.v))+'</span></td><td class="hide-sm">'+esc(x.d||"—")+(x.m?' <a class="rd-tel" href="tel:'+esc(x.m)+'">📞</a>':"")+'</td><td class="n"><b>'+x.rows.length+'</b></td><td class="n">'+fmt(sum(x.rows,r=>r.cases))+"</td><td>"+(dd===x.rows.length?badge("g","Delivered"):dd?badge("a",dd+"/"+x.rows.length+" delivered"):ld?badge("b","On road"):badge("a","Loading"))+"</td></tr>"}).join("")+"</tbody></table></div>"
        :'<div class="rd-empty">No vehicle has a trip yet today.</div>',"","rdVeh"):"";
      const freeC=vd?card("🅿️ Free vehicles",go("fleet-master.html#vehicles","Vehicles →"),free.length?'<div class="rd-bd rd-frees">'+free.map(v=>'<span class="rd-free"><span class="rd-plate">'+esc(vk(v.vehicle_no))+"</span><small>"+esc([v.vehicle_type,(v.drivers&&v.drivers[0]&&v.drivers[0].name)||""].filter(Boolean).join(" · "))+"</small></span>").join("")+"</div>":'<div class="rd-empty">✓ Every vehicle is working today.</div>',"","rdFree"):"";
      return strip(k)+'<div class="rd-grid"><div class="rd-col">'+toC+vehC+'</div><div class="rd-col" id="rdSide">'+freeC+"</div></div>";
    },

    /* ===== Cashier: cash in hand, today's in / out, money with drivers, night handover (Mohit, 7 Dec 2026) ===== */
    async cashier(){
      const t=today();
      if(PH())return '<div class="rd-empty">Nothing to show right now.</div>';
      const [acc,cq,vq]=await Promise.all([safe(C.rpc("lwb_acc_dashboard",{p_from:t,p_to:t})),safe(C.rpc("lwb_acc_cheque_list")),verifyQueue()]);
      const A=acc?accTotals(acc):null,drv=queueItem(vq,"DRIVER_PAYMENT"),c=acc&&(acc.closes||[]).find(x=>x.date===t&&!x.is_start);
      const k=[
        kpi("teal","Cash in Hand now",acc&&acc.closing_set?rs(acc.closing):"—",acc?(acc.opening_set?"Opening "+rs(acc.opening):'<strong class="rd-warn">Opening cash not set</strong>'):"Cashier page","accounts-dashboard.html#cash",acc&&lst("Today's cash book","All money entries today",acc.lines||[],ACOLS,"accounts-dashboard.html#cash")),
        kpi("green","Money In today",A?rs(A.cashIn+A.upi+A.bank+A.cheque):"—",A?"Cash "+rs(A.cashIn)+" · UPI "+rs(A.upi)+" · Bank "+rs(A.bank):"","accounts-dashboard.html#cash",acc&&lst("Money In today","Cash, UPI, bank and cheque received",(acc.lines||[]).filter(l=>l.kind==="IN"),ACOLS,"accounts-dashboard.html#cash")),
        kpi("red","Cash Out today",A?rs(A.cashOut):"—",A?"Bank deposit "+rs(A.dep):"","accounts-dashboard.html#cash",acc&&lst("Money Out today","Expenses and bank deposits",(acc.lines||[]).filter(l=>l.kind!=="IN"),ACOLS,"accounts-dashboard.html#cash")),
        kpi(drv&&num(drv.cnt)?"amber":"green","To receive from drivers",drv?rs(drv.amount):"₹0",drv?fmt(drv.cnt)+" to receive":"Nothing to receive",drv?drv.page:"accounts-dashboard.html#cash"),
        kpi(c?"green":"amber","Night handover",c?"✓ Closed":"Not closed",c?"Counted "+rs(c.counted):"Close after counting the notes","accounts-dashboard.html?new=CLOSE")];
      const qa='<div class="rd-qa rd-qa-row">'+[["party-billing.html#cash","🧾","Bills to make"],["accounts-dashboard.html?new=IN","+","Cash In"],["accounts-dashboard.html?new=OUT","−","Cash Out"],["accounts-dashboard.html?new=CLOSE","🌙","Close day"],["accounts-dashboard.html#cash","📒","Day book"]]
        .filter(x=>can(x[0])).map(x=>'<a href="'+x[0]+'"><span>'+x[1]+"</span>"+x[2]+"</a>").join("")+"</div>";
      const ln=((acc&&acc.lines)||[]).slice().reverse().slice(0,8);
      const linesC=acc?card("📒 Today's entries",go("accounts-dashboard.html#cash","Day book →"),ln.length?"<table><tbody>"+ln.map(l=>"<tr><td>"+esc(l.category||"—")+"<br><small class=\"rd-mut\">"+esc([l.party,l.mode].filter(Boolean).join(" · "))+'</small></td><td class="n"><b class="'+(l.kind==="IN"?"rd-pos":"rd-neg")+'">'+(l.kind==="IN"?"+":"−")+rs(Math.abs(num(l.amount)))+"</b></td></tr>").join("")+"</tbody></table>":'<div class="rd-empty">No entry yet today.</div>',(acc.lines||[]).length>8?"Last 8 of "+acc.lines.length+" entries":""):"";
      const cs=chequesSoon(cq);
      const cheques=cq?card("📅 Cheques to deposit",go("accounts-dashboard.html#cheques","Cheques →"),cs.length?"<table><tbody>"+cs.slice(0,6).map(x=>"<tr><td>"+(String(x.cheque_date)<=t?badge("a",dmy(x.cheque_date)):dmy(x.cheque_date))+"</td><td>"+esc(x.party||"—")+'</td><td class="n"><b>'+rs(x.amount)+"</b></td></tr>").join("")+"</tbody></table>":'<div class="rd-empty">✓ No cheque due this week.</div>'):"";
      return strip(k)+qa+'<div class="rd-grid"><div class="rd-col">'+linesC+'</div><div class="rd-col" id="rdSide">'+cheques+"</div></div>";
    }
  };

  async function brands(){
    BR.list=[];BR.id="";BR.map=null;BR.allow=null;BR.all=[];
    if(!window.LWBBrand)return;
    const b=await LWBBrand.load(C).catch(()=>null);BR.all=(b&&b.all)||[];
    if(BR.all.some(c=>c.pack_unit==="BOX"))BR.map=await LWBBrand.skuMap(C);
    if(!["admin","manager","accounts"].includes(ROLE))return;
    BR.list=((b&&b.companies)||[]).filter(c=>!(b&&b.mine)||b.mine.includes(c.id));
    // A Sales Head tied to one company always sees only it; chips choose between several.
    if(BRAND_ROLES.includes(ROLE)&&BR.list.length>1)BR.id=LWBBrand.get(BR.list);
    if(BR.id)BR.allow=new Set([BR.id]);else if(b&&b.mine&&b.mine.length)BR.allow=new Set(b.mine);
    if(BR.allow)BR.map=await LWBBrand.skuMap(C);
  }
  document.addEventListener("lwb:brand",()=>{if(ROLE&&box)render()});
  // Accounts home follows the top bar date (Admin's Business Overview has its own listener)
  document.addEventListener("lwb:period",()=>{if(ROLE==="accounts"&&box)render()});
  async function render(){
    const my=++seq;
    LISTS=new Map();LN=0;
    BIZ=null;
    try{await brands();const html=await ROLES[ROLE]();if(my===seq){paint(html);if(BIZ&&window.LWBBizDash)LWBBizDash.mount(box.querySelector("#bzDash"),BIZ)}}catch(e){console.error(e);if(my===seq&&!box.querySelector(".rd-card"))paint('<div class="rd-empty">Dashboard could not load. Tap refresh.</div>')}
  }
  // Godown Manager task buttons: purchase check opens the same popup as the Purchase List / Gate Pass (purchase-damage.js);
  // gate duty Start / Take duty call the Gate Pass RPCs. Then the dashboard redraws.
  const addJs=src=>new Promise((ok,bad)=>{const s=document.createElement("script");s.src=src;s.onload=ok;s.onerror=bad;document.head.append(s)});
  async function gmAct(e){
    const pc=e.target.closest("[data-pcheck]"),g=e.target.closest("[data-gate]"),pm=e.target.closest("[data-pmark]");if(!pc&&!g&&!pm)return;
    e.preventDefault();
    try{
      if(pm){if(!window.LWBPurchaseDamage)await addJs("purchase-damage.js?v=20261229y");
        return LWBPurchaseDamage.mark({client:C,id:pm.dataset.id,kind:pm.dataset.pmark,vehicle:pm.dataset.v,onDone:()=>window.LWBRoleDash.refresh()})}
      if(pc){if(!window.LWBPurchaseDamage)await addJs("purchase-damage.js?v=20261229y");
        return LWBPurchaseDamage.form({client:C,id:pc.dataset.pcheck,role:ROLE,onDone:()=>window.LWBRoleDash.refresh()})}
      if(g.dataset.gate==="start"){if(!await confirm("Start today's Gate Pass duty? You will send loaded vehicles out, check returns and purchase vehicles."))return;
        const r=await C.rpc("lwb_gate_start",{p_note:null});if(r.error)throw r.error}
      else{const r=await C.rpc("lwb_gate_accept",{p_id:Number(g.dataset.id)});if(r.error)throw r.error}
      if(window.ERPShell&&ERPShell.toast)ERPShell.toast("You have Gate Pass duty today");
      window.LWBRoleDash.refresh();
    }catch(x){alert(String((x&&x.message)||x).replace(/^.*?ERROR:\s*/,""))}
  }
  window.LWBRoleDash={
    roles:Object.keys(ROLES),
    has:role=>Object.prototype.hasOwnProperty.call(ROLES,role),
    start(o){C=o.client;ROLE=o.role;UID=o.uid||"";PLAN=o.plan||null;box=o.box;
      if(!box.dataset.rdTap){box.dataset.rdTap="1";document.addEventListener("erp:access",()=>{if(ROLE)render()});box.addEventListener("click",e=>{if(e.target.closest("[data-profit]"))showProfit(today());gmAct(e)})}if(!box.querySelector(".rd-card"))paint('<div class="rd-empty">Loading your dashboard…</div>');return render()},
    refresh(){if(ROLE){BIZFRESH=true;MEMO.clear();ITEMS={at:0,by:new Map()};return render()}}
  };
})();
