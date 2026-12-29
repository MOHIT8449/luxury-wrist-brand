/* LUXURY WRIST BRAND ERP — Owner Control (Mohit, 29 Dec 2026). Admin only, see owner-control.html.
   Every module is a list of rows {doc, k:{view: name}, ic, cs, amt, item, rate}. A view groups them (left), the group's
   documents are in the middle, one document is on the right. doc = {id, no, day, who, sub, lines, open:[[button, page]]}.
   Reads only. Changes are made in the ERP's own page, opened in a frame over this one; closing it loads the data again. */
(function(){
  "use strict";
  const S=LWBSales,{client,el,esc,num,fmt,key,istDay}=S;
  const dmy=d=>d?String(d).slice(8,10)+"/"+String(d).slice(5,7)+"/"+String(d).slice(0,4):"",dm=d=>dmy(d).slice(0,5);
  const rs=v=>{const n=Math.round(num(v));return (n<0?"− ":"")+"₹"+Math.abs(n).toLocaleString("en-IN")};
  const q1=v=>(Math.round(num(v)*10)/10).toLocaleString("en-IN");
  const qtxt=x=>{const a=[];if(Math.round(x.ic*10))a.push(q1(x.ic)+" IC");if(Math.round(x.cs*10)||!a.length)a.push(q1(x.cs)+" CS");return a.join(" · ")};
  const pl=(n,w)=>fmt(n)+" "+(n===1?w:w.endsWith("y")?w.slice(0,-1)+"ies":w+"s");
  const pkey=v=>String(v==null?"":v).toUpperCase().replace(/[^A-Z0-9]+/g," ").trim();   // same key as party-pay.js
  const enc=encodeURIComponent;
  const NOT_EXPENSE=/^(supplier payment|contra\b.*|asset purchase|gst \/ tax paid|friend swap|cash difference|damaged cash|party refund)$/i;   // same rule as Reports and Finance Home
  const MODE={CASH:"Cash",UPI:"UPI",BANK:"Bank",CHEQUE:"Cheque"},KIND={IN:"In",OUT:"Out",DEPOSIT:"To bank",WITHDRAW:"From bank"};
  const LED={OPENING:"Opening balance",ERP_BILL:"Bill",TALLY_BILL:"Bill",OLD_INVOICE:"Old bill",DEBIT_NOTE:"Debit note",PAYMENT:"Payment",OFFICE_PAYMENT:"Payment",DRIVER_PAYMENT:"Payment to driver",PARTY_PAYMENT:"Payment",BANK_WAIT:"Payment, to be checked",PARTY_REFUND:"Refund to party",DRIVER_RETURN:"Return",SALES_RETURN:"Return",PARTY_RETURN:"Return",CREDIT_NOTE:"Credit note"};
  let BB={get:()=>"",name:()=>""},unitOf=()=>"CASE",skuMap=null,brandNames=new Map(),smOf=new Map();
  // R = raw data (null = still loading, {err} = failed); M[m].rows() turns it into rows.
  const R={sales:null,pur:null,money:null,info:null,led:null};
  let m="sales",view="",grp="",doc="",query="",shown=200,run=0;
  const period=()=>window.LWBPeriod?LWBPeriod.get():{from:S.isoDay(new Date()),to:S.isoDay(new Date())};
  const brandOf=sku=>skuMap&&skuMap.get(S.skuKey(sku))||"",bname=id=>brandNames.get(id)||"No brand";
  const add=(x,q,u)=>{if(u==="BOX")x.ic+=q;else x.cs+=q;return x};
  const row=(d,k,o)=>Object.assign({doc:d,k,ic:0,cs:0,amt:0},o);

  /* ---------- reading ---------- */
  async function loadSales(P){
    const orders=await S.orders(P.from,P.to),items=await S.inChunks("order_items","order_id",orders.map(o=>o.id),"order_id,sku_name,ordered_qty,approved_qty,loaded_qty,rate");
    const by=new Map(orders.map(o=>[o.id,Object.assign(o,{lines:[],day:istDay(o.order_date||o.created_at)})]));
    for(const it of items){const o=by.get(it.order_id);if(o)o.lines.push(it)}
    return orders;
  }
  async function loadPurchase(P){
    const out=[];for(let p=0;p<20;p++){const r=await client.from("lwb_goods_inward").select("*").gte("received_date",P.from).lte("received_date",P.to).order("received_date").range(p*1000,p*1000+999);
      if(r.error)throw r.error;out.push(...(r.data||[]));if((r.data||[]).length<1000)break}
    const bills=out.filter(b=>!/~old/i.test(String(b.invoice_no||"")));
    const [items,sk]=await Promise.all([S.inChunks("lwb_goods_inward_items","inward_id",bills.map(b=>b.id),"*"),client.from("sku_master").select("id,sku_name,company_id,pack_unit,pcs_per_case")]);
    if(sk.error)throw sk.error;
    const skus=new Map((sk.data||[]).map(s=>[String(s.id),s])),by=new Map(bills.map(b=>[b.id,Object.assign(b,{lines:[]})]));
    for(const it of items){const b=by.get(it.inward_id);if(b)b.lines.push(it)}
    return {bills,skus};
  }
  async function loadMoney(P){
    const [d,drv]=await Promise.all([client.rpc("lwb_acc_dashboard",{p_from:P.from,p_to:P.to}),client.rpc("lwb_accounts_money",{p_days:120}).then(r=>r,()=>({error:1}))]);
    if(d.error)throw d.error;
    // Cash a driver took from a party and has not yet given to the office (same as Money Overview).
    const road=(drv.error?[]:drv.data||[]).filter(r=>r.payment_status==="PENDING"&&num(r.collected)-num(r.verified)>0.5);
    return Object.assign(d.data||{},{road,roadOk:!drv.error});
  }
  async function loadLedger(){const r=await LWBLedgerRows(client);if(r.error)throw r.error;return r.data||[]}
  function get(k,f){const my=run;return f().then(v=>{if(my===run){R[k]=v;draw()}},e=>{if(my===run){R[k]={err:"Could not load: "+(e.message||e)};draw()}})}
  // Dates changed: the dated modules. all: also party balances (after a change made in a frame, or Refresh).
  function load(all){
    run++;const P=period();const soft=all==="soft";
    if(!soft){R.sales=R.pur=R.money=null;if(all)R.info=R.led=null;draw()}
    const jobs=[get("sales",()=>loadSales(P)),get("pur",()=>loadPurchase(P)),get("money",()=>loadMoney(P))];
    if(all||!R.info)jobs.push(get("info",()=>LWBPartyPay.load(client)));
    if(all||!R.led)jobs.push(get("led",loadLedger));
    return Promise.all(jobs);
  }

  /* ---------- modules ---------- */
  const party=n=>{const i=R.info&&!R.info.err?R.info:null;return i?i.parentOf(n):n};
  const sman=n=>smOf.get(key(n))||"";
  const ledgerPage=p=>"accounts-books.html?v=led&party="+enc(p);
  const inP=(d,P)=>d>=P.from&&d<=P.to;
  function salesRows(){
    const b=BB.get(),out=[];
    for(const o of R.sales){
      const who=String(o.customer_name||"").trim(),sm=sman(who)||String(o.sales_person||"").trim()||"Office",st=String(o.status||"pending").replace(/_/g," ");
      const d={id:o.id,no:o.order_no,day:o.day,who,sub:sm+" · "+st.charAt(0).toUpperCase()+st.slice(1),led:who,lines:[],
        open:[["+ / − / Edit PO","warehouse-orders.html?order="+o.id],["Bill","party-billing.html?order="+o.id]]};
      const K=(br,it)=>({Party:who,Salesman:sm,Brand:br,Item:it,Day:o.day});
      for(const it of o.lines){const br=brandOf(it.sku_name);if(b&&br!==b)continue;const q=S.lineQty(it,o,"booked");if(!q)continue;
        const u=unitOf(it.sku_name),sku=S.skuKey(it.sku_name)||"—";out.push(add(row(d,K(bname(br),sku),{amt:q*num(it.rate),item:sku,rate:num(it.rate),u}),q,u))}
      if(!o.lines.length&&!b)out.push(row(d,K("No brand","—"),{cs:num(o.total_qty),amt:num(o.total_amount),item:"—"}));
    }
    return out;
  }
  function purRows(){
    const b=BB.get(),out=[],{bills,skus}=R.pur;
    for(const x of bills){const day=String(x.received_date).slice(0,10),who=String(x.supplier_name||"—").trim();
      const d={id:x.id,no:x.invoice_no,day,who,sub:[x.vehicle_no,x.driver_name].filter(Boolean).join(" · "),open:[["+ / − / Edit bill","goods-inward.html?edit="+x.id],["View bill","purchase-register.html?bill="+x.id]]};
      for(const it of x.lines){const s=skus.get(String(it.sku_id))||{};if(b&&s.company_id!==b)continue;
        const u=unitOf(s),q=num(it.quantity_pcs)/Math.max(1,num(s.pcs_per_case)||1),amt=num(it.total_amount)||num(it.net_amount)||num(it.taxable_amount),item=String(s.sku_name||"—").trim();
        out.push(add(row(d,{Supplier:who,Vehicle:x.vehicle_no||"No vehicle",Brand:bname(s.company_id),Item:item,Day:day},{amt,item,rate:q?amt/q:0,u}),q,u))}}
    return out;
  }
  function retRows(){
    const b=BB.get(),P=period(),out=[];
    for(const r of R.info.returns){const day=String(r.return_date||"").slice(0,10);if(r.cancelled||!inP(day,P)||(b&&r.company_id!==b))continue;
      const who=String(r.party||r.parent||"").trim(),sm=sman(who)||sman(r.parent)||"Office";
      const d={id:r.id,no:r.return_no,day,who,sub:[sm,r.order_no&&"PO "+r.order_no,r.invoice_no&&"Bill "+r.invoice_no].filter(Boolean).join(" · "),led:who,note:r.note,open:[["Edit return",ledgerPage(r.parent||who)]].concat(r.order_id?[["Open PO","warehouse-orders.html?order="+r.order_id]]:[])};
      const its=r.items&&r.items.length?r.items:[{sku:"—",qty:0,amount:r.amount}],sum=its.reduce((a,i)=>a+num(i.amount),0),n=out.length;
      for(const i of its){const u=i.sku?unitOf(i.sku):"CASE",item=String(i.sku||"—").trim();
        out.push(add(row(d,{Party:who,Salesman:sm,Brand:bname(r.company_id),Item:item,Day:day},{amt:num(i.amount),item,rate:num(i.rate),u}),num(i.qty!=null?i.qty:i.cases),u))}
      out[n].amt+=num(r.amount)-sum;   // the return's own total is what the ledger has
    }
    return out;
  }
  const entryPage=l=>l.src==="ENTRY"?[["Open / cancel entry","accounts-dashboard.html?tab=book&line="+l.id]]:l.party?[["Edit payment",ledgerPage(l.party)]]:[["Open cash book","accounts-dashboard.html?tab=book&line="+l.id]];
  const moneyDoc=(l,plus)=>({id:l.id,no:l.category||KIND[l.kind],day:String(l.date||"").slice(0,10),who:l.party||"",sub:[MODE[l.mode]||l.mode,l.ref,l.order_no,l.remark].filter(Boolean).join(" · "),by:l.by,led:l.src!=="ENTRY"&&l.party||"",open:entryPage(l),plus});
  const lines=()=>(R.money.lines||[]).filter(l=>KIND[l.kind]&&String(l.status||"").toUpperCase()!=="CANCELLED");
  function expRows(){
    return lines().filter(l=>l.kind==="OUT"&&!NOT_EXPENSE.test(String(l.category||"").trim())).map(l=>{const head=String(l.category||"Other expense").trim();
      return row(moneyDoc(l,false),{Head:head,"Paid to":String(l.party||"").trim()||"Not written",Mode:MODE[l.mode]||l.mode,Day:String(l.date||"").slice(0,10)},{amt:num(l.amount),n:1})});
  }
  const CASH="Cash in office",ROAD="With drivers",WAIT="Online, to be checked";
  function handRows(){
    const banks=new Map((R.money.banks||[]).map(b=>[String(b.id),b.name])),out=[];
    for(const l of lines()){const a=num(l.amount),day=String(l.date||"").slice(0,10),bank=l.bank_id!=null?banks.get(String(l.bank_id))||"Bank":"",put=(where,plus)=>out.push(row(moneyDoc(l,plus),{"Where it is":where,Type:KIND[l.kind],Day:day},{amt:plus?a:-a,n:1}));
      const wait=String(l.status||"").toUpperCase()==="PENDING";
      if(l.kind==="DEPOSIT"||l.kind==="WITHDRAW"){const d=l.kind==="DEPOSIT";put(CASH,!d);put(wait?WAIT:bank||"Bank",d)}
      else put(l.mode==="CASH"?CASH:wait||!bank?WAIT:bank,l.kind==="IN")}
    for(const r of R.money.road)out.push(row({id:"d"+r.order_id,no:r.order_no,day:istDay(r.collected_at),who:r.party,sub:[r.driver,r.vehicle].filter(Boolean).join(" · "),led:r.party,open:[["Receive from driver","driver-collections.html?order="+r.order_id]],plus:true},{"Where it is":ROAD},{amt:num(r.collected)-num(r.verified),n:1}));
    return out;
  }
  // Balances now, not the sum of the entries on screen.
  function places(){
    const D=R.money,l=[[CASH,D.closing_set===false?0:num(D.closing)]];
    for(const b of D.banks||[])if(b.active!==false)l.push([b.name,num(b.balance)]);
    if(D.roadOk)l.push([ROAD,D.road.reduce((a,r)=>a+num(r.collected)-num(r.verified),0)]);
    return l;
  }
  const waiting=()=>(R.money.pending||[]).reduce((a,p)=>a+num(p.amount),0);
  const parts=()=>{const b=BB.get(),out=[];for(const x of R.info.parties.values()){const p=b?LWBPartyPay.slice(x,b):x;out.push([x.party,p])}return out};
  const netOf=p=>num(p.net!=null?p.net:p.due+(p.opening||0)-p.advance-(p.ret||0));
  const dueNow=()=>LWBPartyPay.outstanding(R.info,BB.get()||null,30);
  function outGroups(){
    const O=dueNow(),by=new Map(parts());
    return O.parties.map(x=>({k:x.party,q:x.oldest==null?"":x.oldest+" days",old:x.oldest,amt:x.due,rows:()=>{
      const p=by.get(x.party),l=(p.bills||[]).filter(b=>num(b.due)>0.5).map(b=>row({id:b.order_id||b.invoice_no,no:b.invoice_no,day:String(b.invoice_date||"").slice(0,10),who:b.party||x.party,sub:[b.order_no&&"PO "+b.order_no,"Bill "+rs(b.bill_amount)].filter(Boolean).join(" · "),led:x.party,
          open:[["Receive payment","accounts-books.html?v=out&pay=1&party="+enc(x.party)]].concat(b.order_id?[["Open PO","warehouse-orders.html?order="+b.order_id]]:[])},{},{amt:num(b.due),n:1}));
      const rest=x.due-l.reduce((a,r)=>a+r.amt,0);
      if(Math.abs(rest)>0.5)l.push(row({id:"rest",no:rest<0?"Advance and returns":"Opening balance",day:"",who:x.party,sub:rest<0?"Money not set against a bill yet":"Old balance and other entries",led:x.party,open:[["Receive payment","accounts-books.html?v=out&pay=1&party="+enc(x.party)]]},{},{amt:rest,n:1}));
      return l}}));
  }
  // Ledger of the dates on top. Balance at the end = the party's balance; the opening row is worked back from it.
  function ledGroups(){
    const P=period(),b=BB.get(),I=R.info,by=new Map(),after=new Map();
    const rows=R.led.concat((I.returns||[]).filter(r=>!r.cancelled&&!r.order_id).map(r=>({entry_date:r.return_date,entry_kind:"PARTY_RETURN",customer_name:r.parent||r.party,ref_no:r.return_no,debit:0,credit:r.amount,note:r.note,created_at:r.created_at,company_id:r.company_id})));
    for(const x of rows){if(b&&x.company_id!==b)continue;const k=pkey(I.parentOf(x.customer_name)),day=String(x.entry_date||"").slice(0,10);if(day<P.from)continue;
      const v=num(x.debit)-num(x.credit);
      if(day>P.to)after.set(k,(after.get(k)||0)+v);else{if(!by.has(k))by.set(k,[]);by.get(k).push({x,day,v})}}
    return parts().map(([name,p])=>{const k=pkey(name),l=by.get(k)||[],end=netOf(p)-(after.get(k)||0);
      return {k:name,q:l.length?pl(l.length,"entry"):"",n:l.length,amt:end,rows:()=>{
        let bal=end-l.reduce((a,z)=>a+z.v,0);const page=[["Edit in ledger",ledgerPage(name)]];
        const out=[row({id:"open",no:"Opening balance",day:P.from,who:name,sub:"Before "+dmy(P.from),open:page},{},{amt:bal,bal})];
        l.sort((a,c)=>a.day.localeCompare(c.day)||String(a.x.created_at||"").localeCompare(String(c.x.created_at||"")));
        l.forEach((z,i)=>{bal+=z.v;out.push(row({id:"l"+i,no:LED[z.x.entry_kind]||String(z.x.entry_kind||"").replace(/_/g," "),day:z.day,who:name,sub:[z.x.ref_no,z.x.order_no&&"PO "+z.x.order_no,String(z.x.note||"").slice(0,90)].filter(Boolean).join(" · "),open:page},{},{amt:z.v,bal}))});
        return out}}}).filter(g=>g.n||Math.abs(g.amt)>0.5);
  }
  const ready=(...k)=>k.every(x=>R[x]&&!R[x].err),err=(...k)=>k.map(x=>R[x]&&R[x].err).find(Boolean);
  const cntQ=l=>qtxt(l.reduce((a,r)=>(a.ic+=r.ic,a.cs+=r.cs,a),{ic:0,cs:0})),sumA=l=>l.reduce((a,r)=>a+r.amt,0);
  const M={
    hand:{t:"Money in hand",need:["money"],views:["Where it is","Type","Day"],rows:handRows,add:[["+ Cash in","accounts-dashboard.html?new=IN"],["− Cash out","accounts-dashboard.html?new=OUT"]],
      tile:()=>{const w=waiting();return [places().reduce((a,p)=>a+p[1],0),w>0.5?rs(w)+" to check":"Cash, bank, drivers"]},note:"Cash is the balance on the last day chosen, banks are the balance now. Online money joins the bank after it is checked."},
    sales:{t:"Sales",need:["sales"],qty:1,views:["Party","Salesman","Brand","Item","Day"],rows:salesRows,add:[["+ New PO","order-entry.html"]],tile:l=>[sumA(l),cntQ(l)],note:"Booked quantity and rate of every PO, cancelled ones left out. Same as Reports."},
    pur:{t:"Purchase",need:["pur"],qty:1,views:["Supplier","Vehicle","Brand","Item","Day"],rows:purRows,add:[["+ New bill","goods-inward.html"]],tile:l=>[sumA(l),cntQ(l)],note:"By the day the goods came, with GST. Rate is the average with GST."},
    ret:{t:"Returns",need:["info"],qty:1,views:["Party","Salesman","Brand","Item","Day"],rows:retRows,add:[["+ Add return","driver-returns.html?add=1"]],tile:l=>[sumA(l),cntQ(l)],note:"Goods returned by parties, cancelled ones left out."},
    exp:{t:"Expenses",need:["money"],views:["Head","Paid to","Mode","Day"],rows:expRows,add:[["+ Add expense","accounts-dashboard.html?new=OUT"]],tile:l=>[sumA(l),pl(l.length,"entry")],note:"Supplier payment, bank transfer, asset purchase, GST and party refund are not expenses. Same as Finance Home."},
    out:{t:"Outstanding",need:["info"],views:["Party"],groups:outGroups,add:[["+ Receive payment","accounts-dashboard.html?new=PAY"]],tile:()=>{const o=dueNow();return [o.total,pl(o.parties.length,"party")]},gq:"Oldest bill",note:"What parties owe today, whatever dates are chosen. Same as Ledger & Outstanding."},
    led:{t:"Ledger",need:["info","led"],views:["Party"],groups:ledGroups,run:1,add:[["+ Receive payment","accounts-dashboard.html?new=PAY"]],tile:()=>["Open","Party accounts"],gq:"Entries",note:"Minus balance = the party's advance with us."}
  };
  const ORDER=["hand","sales","pur","ret","exp","out","led"];

  /* ---------- groups of the open view ---------- */
  let cache={};
  const rowsOf=k=>cache[k]||(cache[k]=M[k].rows());
  const text=r=>[r.doc.no,r.doc.who,r.doc.sub,r.doc.by,r.item,dmy(r.doc.day),...Object.values(r.k)].join(" ").toUpperCase();
  const label=k=>/^\d{4}-\d\d-\d\d$/.test(k)?dmy(k):k;
  function groups(){
    const X=M[m],q=query.trim().toUpperCase();
    if(X.groups){const g=cache["g"+m]||(cache["g"+m]=X.groups());return g.filter(x=>!q||x.k.toUpperCase().includes(q)||(q.length>2&&x.rows().some(r=>text(r).includes(q))))}
    const by=new Map();
    for(const r of rowsOf(m)){const k=r.k[view];if(k===undefined||(q&&!text(r).includes(q)))continue;if(!by.has(k))by.set(k,[]);by.get(k).push(r)}
    let g=[...by].map(([k,l])=>({k,rows:()=>l,ic:l.reduce((a,r)=>a+r.ic,0),cs:l.reduce((a,r)=>a+r.cs,0),amt:sumA(l),n:new Set(l.map(r=>r.doc)).size}));
    g.forEach(x=>x.q=X.qty?qtxt(x):pl(x.n,"entry"));
    if(m==="hand"&&view==="Where it is"){   // balances, also of a place with no entry in these dates
      const have=new Map(g.map(x=>[x.k,x])),P=places(),w=waiting();if(w>0.5||have.has(WAIT))P.push([WAIT,w]);
      g=P.map(([k,v])=>({...(have.get(k)||{k,rows:()=>[],n:0,q:""}),amt:v,out:k===WAIT})).filter(x=>!q||have.has(x.k)||x.k.toUpperCase().includes(q));
      for(const [k,x] of have)if(!P.some(p=>p[0]===k))g.push({...x,amt:0,out:true});
      return g;
    }
    return view==="Day"?g.sort((a,b)=>b.k.localeCompare(a.k)):g.sort((a,b)=>b.amt-a.amt);
  }
  // Rows of one document inside the group, joined to one line.
  function docs(g){
    if(!g)return [];const by=new Map();
    for(const r of g.rows()){let d=by.get(r.doc);if(!d)by.set(r.doc,d={doc:r.doc,rows:[],ic:0,cs:0,amt:0,bal:r.bal});d.rows.push(r);d.ic+=r.ic;d.cs+=r.cs;d.amt+=r.amt}
    const l=[...by.values()];return M[m].run?l:l.sort((a,b)=>String(b.doc.day).localeCompare(String(a.doc.day))||String(b.doc.no).localeCompare(String(a.doc.no)));
  }
  const allRows=d=>M[m].groups?d.rows:rowsOf(m).filter(r=>r.doc===d.doc);

  /* ---------- drawing ---------- */
  function drawTiles(){
    el("ocTiles").innerHTML=ORDER.map(k=>{const X=M[k],bad=err(...X.need);let v="…",s="Loading";
      if(bad){v="—";s="Not loaded"}else if(ready(...X.need)){const t=X.tile(X.rows&&k!=="hand"?rowsOf(k):null);v=typeof t[0]==="number"?rs(t[0]):t[0];s=t[1]}
      return '<button type="button" class="oc-t" data-m="'+k+'" aria-pressed="'+(k===m)+'"><span>'+X.t+"</span><b>"+esc(v)+"</b><small>"+esc(s)+"</small></button>"}).join("");
  }
  const amt=(v,sign)=>'<b class="'+(v<-0.5?"neg":sign&&v>0.5?"pos":"")+'">'+(sign&&v>0.5?"+ ":"")+rs(v)+"</b>";
  let G=[],D=[];
  function draw(){
    cache={};paint();
  }
  function paint(){
    drawTiles();const X=M[m];if(!X.views.includes(view))view=X.views[0];
    const P=period();el("ocWhen").textContent=dmy(P.from)+(P.from!==P.to?" to "+dmy(P.to):"")+" · "+(BB.get()?BB.name(BB.get()):"All brands");
    el("ocName").textContent=X.t;el("ocNote").textContent=X.note;
    el("ocViews").innerHTML=X.views.map(v=>'<button type="button" class="oc-b'+(v===view?" on":"")+'" data-v="'+v+'" aria-pressed="'+(v===view)+'">'+(v==="Where it is"||v==="Paid to"?v:v+"-wise")+"</button>").join("");
    el("ocAdd").innerHTML=X.add.map(a=>'<button type="button" class="oc-b p" data-open="'+esc(a[1])+'" data-t="'+esc(a[0].replace(/^[+−] /,""))+'">'+esc(a[0])+"</button>").join("");
    const bad=err(...X.need),wait=!ready(...X.need);
    for(const b of ["ocXl","ocPdf","ocWa"])el(b).disabled=!!bad||wait;
    if(bad||wait){G=D=[];el("ocLeft").innerHTML='<div class="oc-none'+(bad?" neg":"")+'">'+esc(bad||"Loading…")+"</div>";el("ocMid").innerHTML=el("ocWork").innerHTML="";return}
    G=groups();const g=G.find(x=>x.k===grp)||G[0];
    const tot=G.filter(x=>!x.out).reduce((a,x)=>a+x.amt,0),many=G.length>shown;
    let h='<table class="oc-x" data-cf-off><thead><tr><th>'+esc(view)+'</th><th class="n">'+(X.gq||(X.qty?"Quantity":"Entries"))+'</th><th class="n">'+(X.run?"Balance":"Amount")+"</th></tr></thead><tbody>"+
      G.slice(0,shown).map((x,i)=>'<tr data-g="'+i+'" class="'+(x===g?"on":"")+'"><td><button type="button" class="oc-lk">'+esc(label(x.k))+"</button>"+(x.k===WAIT?"<small>Not in the total</small>":"")+'</td><td class="n'+(X.gq==="Oldest bill"&&x.old>30?" neg":"")+'">'+esc(x.q)+'</td><td class="n">'+(x.out&&x.k!==WAIT?"—":amt(x.amt))+"</td></tr>").join("")+
      '</tbody><tfoot><tr><td>Total · '+fmt(G.length)+'</td><td class="n">'+(X.qty?qtxt(G.reduce((a,x)=>(a.ic+=x.ic,a.cs+=x.cs,a),{ic:0,cs:0})):"")+'</td><td class="n">'+rs(tot)+"</td></tr></tfoot></table>";
    if(!G.length)h='<div class="oc-none">Nothing in these dates'+(query?" for “"+esc(query)+"”":"")+".</div>";
    el("ocLeft").innerHTML=h+(many?'<div class="oc-more"><button type="button" class="oc-b" data-more>Show all '+fmt(G.length)+"</button></div>":"");
    grp=g?g.k:"";drawMid(g);
  }
  const back=t=>'<button type="button" class="oc-b oc-back" data-back>← '+t+"</button>";
  function drawMid(g){
    const X=M[m];D=docs(g);const d=D.find(x=>x.doc.id===doc)||D[X.run?D.length-1:0],sign=m==="hand";
    if(!g){el("ocMid").innerHTML=el("ocWork").innerHTML="";return}
    const name=x=>view==="Party"||view==="Supplier"?"":x.doc.who;
    el("ocMid").innerHTML="<h3>"+back("Back")+"<span>"+esc(label(g.k))+": every entry</span></h3>"+(!D.length?'<div class="oc-none">No entry in these dates.</div>':
      '<table class="oc-x" data-cf-off><thead><tr><th>Date</th><th>Details</th><th class="n">'+(X.qty?"Quantity":X.run?"Amount":"")+'</th><th class="n">'+(X.run?"Balance":"Amount")+"</th></tr></thead><tbody>"+
      D.slice(0,400).map((x,i)=>{const one=x.rows.length===1?x.rows[0]:null;
        return '<tr data-d="'+i+'" class="'+(x===d?"on":"")+'"><td>'+esc(dm(x.doc.day))+'</td><td><button type="button" class="oc-lk">'+esc(x.doc.no||"—")+"</button><small>"+esc([name(x),X.qty?(one?one.item:pl(x.rows.length,"item")):"",x.doc.sub].filter(Boolean).join(" · "))+'</small></td><td class="n">'+
          (X.qty?(one&&one.rate?qtxt(x)+"<small>× "+rs(one.rate)+"</small>":qtxt(x)):X.run&&x.doc.id!=="open"?amt(x.amt,1):"")+'</td><td class="n">'+(X.run?amt(x.bal):amt(x.amt,sign))+"</td></tr>"}).join("")+"</tbody></table>"+
      (D.length>400?'<p class="oc-none">First 400 of '+fmt(D.length)+". Excel has all.</p>":""));
    doc=d?d.doc.id:"";drawWork(d);
  }
  function drawWork(d){
    if(!d){el("ocWork").innerHTML="";return}
    const X=M[m],x=d.doc,all=allRows(d),btn=(t,h,c)=>'<button type="button" class="oc-b '+(c||"")+'" data-open="'+esc(h)+'" data-t="'+esc((x.no||"")+" · "+(x.who||""))+'">'+esc(t)+"</button>";
    const tot=X.qty?sumA(all):d.amt;
    el("ocWork").innerHTML='<div class="oc-e"><div>'+back("Entries")+'</div><div class="k">Work on this entry</div><div><div class="no">'+esc(x.no||"—")+"</div>"+(x.who?"<b>"+esc(x.who)+"</b>":"")+'<div class="s">'+esc([dmy(x.day),x.sub,x.by&&"By "+x.by].filter(Boolean).join(" · "))+"</div>"+(x.note?'<div class="s">'+esc(x.note)+"</div>":"")+"</div>"+
      (X.qty?all.map(r=>'<div class="oc-ln"><b>'+esc(r.item)+"</b><b>"+rs(r.amt)+"</b><small>"+qtxt(r)+(r.rate?" × ₹"+(Math.round(r.rate*100)/100).toLocaleString("en-IN"):"")+"</small></div>").join(""):"")+
      '<div class="tot"><span>'+(X.run&&x.id!=="open"?(d.amt<0?"Less":"Add"):"Amount")+"</span>"+amt(tot,m==="hand")+"</div>"+
      '<div class="do">'+x.open.map((o,i)=>btn(o[0],o[1],i?"":"p"+(x.open.length>1?" w":""))).join("")+(x.led&&m!=="led"?'<button type="button" class="oc-b" data-led="'+esc(x.led)+'">Ledger</button>':"")+"</div></div>";
  }
  const step=n=>{el("ocMain").dataset.step=el("ocCols").dataset.step=n;if(innerWidth<=760&&n>1)window.scrollTo(0,0)};
  function go(k,o){m=k;view=(o&&o.view)||"";grp=(o&&o.grp)||"";doc=(o&&o.doc)||"";query="";el("ocQ").value="";shown=200;step(o&&o.grp?2:1);url();paint()}
  const url=()=>history.replaceState(null,"","owner-control.html?m="+m);

  /* ---------- the ERP's own page over this one ---------- */
  const HIDE=".erp-top,.erp-side,.erp-util,.erp-ptabs,.erp-bnav,.erp-shade,.lnp{display:none!important}body{--erp-top:0px!important;--erp-side:0px!important;padding-bottom:0!important}body .erp-main{margin-left:0!important;padding-top:10px!important}";
  function openPage(h,t){
    const box=document.createElement("div");box.className="oc-dlg";box.setAttribute("role","dialog");box.setAttribute("aria-modal","true");box.setAttribute("aria-label",t);
    box.innerHTML="<div><header><b></b><a target=\"_blank\" rel=\"noopener\">Open full page</a><button type=\"button\" class=\"oc-b\">Done</button></header><iframe></iframe></div>";
    box.querySelector("b").textContent=t;box.querySelector("a").href=h;
    const f=box.querySelector("iframe");f.title=t;
    // Same website: the menu and top bar of the page inside are not needed twice.
    const slim=()=>{try{const x=f.contentDocument;if(x&&x.head&&!x.getElementById("oc-slim")){const s=x.createElement("style");s.id="oc-slim";s.textContent=HIDE;x.head.append(s)}}catch(e){}};
    const tm=setInterval(slim,120);f.addEventListener("load",slim);f.src=h;
    const from=document.activeElement,close=()=>{clearInterval(tm);box.remove();document.body.style.overflow="";document.removeEventListener("keydown",esc2);if(from&&from.isConnected)from.focus();load("soft")};
    const esc2=e=>{if(e.key==="Escape")close()};document.addEventListener("keydown",esc2);
    box.querySelector("button").onclick=close;document.body.append(box);document.body.style.overflow="hidden";box.querySelector("button").focus();
  }

  /* ---------- Excel, PDF, WhatsApp: what is on the screen ---------- */
  // Ledger: the open party's entries. Every other module: the list of names, and in Excel also every entry.
  function sheet(){
    const X=M[m],P=period(),g=G.find(x=>x.k===grp),dates=m==="out"?"As on "+dmy(S.isoDay(new Date())):dmy(P.from)+" to "+dmy(P.to);
    const brand=BB.get()?BB.name(BB.get()):"All brands",tot=G.filter(x=>!x.out).reduce((a,x)=>a+x.amt,0);
    if(X.run)return {title:"Ledger · "+grp,dates,brand,head:["Date","Entry","Details","Debit","Credit","Balance"],rows:D.map(x=>[dmy(x.doc.day),x.doc.no,x.doc.sub,x.doc.id!=="open"&&x.amt>0?Math.round(x.amt*100)/100:"",x.doc.id!=="open"&&x.amt<0?Math.round(-x.amt*100)/100:"",Math.round(x.bal*100)/100]),num:[3,4,5],tot:g?g.amt:0,name:grp};
    return {title:X.t+" · "+(view==="Where it is"||view==="Paid to"?view:view+"-wise"),dates,brand,head:[view,X.gq||(X.qty?"Quantity":"Entries"),"Amount"],rows:G.map(x=>[label(x.k)+(x.k===WAIT?" (not in total)":""),x.q,Math.round(x.amt)]),num:[1,2],tot,name:X.t};
  }
  const file=s=>("Owner "+s.title).replace(/[^\w]+/g,"-")+"-"+period().to;
  async function excel(){
    const s=sheet(),X=M[m],out=[{name:X.t.slice(0,28),title:s.title+" · "+s.dates+" · "+s.brand,head:s.head,rows:[...s.rows,["Total",...Array(s.head.length-2).fill(""),Math.round(s.tot)]]}];
    if(!X.run)out.push({name:"Every entry",title:X.t+" · every entry · "+s.dates,head:[view,"Date","No.","Name","Item","Details","IC","CS","Rate","Amount"],
      rows:G.flatMap(g=>g.rows().map(r=>[label(g.k),dmy(r.doc.day),r.doc.no,r.doc.who,r.item||"",r.doc.sub,X.qty?Math.round(r.ic*100)/100:"",X.qty?Math.round(r.cs*100)/100:"",r.rate?Math.round(r.rate*100)/100:"",Math.round(r.amt*100)/100]))});
    await S.excel(file(s),out);
  }
  const pdf=()=>{const s=sheet(),f=v=>typeof v==="number"?rs(v):v;
    return LWBReportPdf.download({title:s.title,sub:s.dates+"  ·  "+s.brand,info:query?"Search: "+query:"",kpis:[[M[m].run?"Balance":"Total",rs(s.tot),""]],cols:s.head.map((t,i)=>({t,n:s.num.includes(i)?1:0})),
      rows:s.rows.map(r=>({c:r.map((v,i)=>({t:String(f(v)),b:i===0||i===r.length-1}))})),foot:[s.head.map((t,i)=>i===0?{t:"Total",b:true}:i===s.head.length-1?{t:rs(s.tot),b:true}:null)],note:M[m].note,made:"Made on "+dmy(S.isoDay(new Date()))},file(s))};
  function whatsapp(){
    const s=sheet(),L=M[m].run?s.rows.slice(-25).map(r=>r[0]+"  "+r[1]+(r[3]!==""?"  "+rs(r[3]):r[4]!==""?"  − "+rs(r[4]):"")+"  = "+rs(r[5])):s.rows.slice(0,30).map((r,i)=>(i+1)+". "+r[0]+": *"+rs(r[2])+"*"+(r[1]?" ("+r[1]+")":""));
    const more=s.rows.length-L.length;
    LWBShare.open({title:s.title,client,text:"*"+s.title+"*\n"+s.dates+" · "+s.brand+"\n\n"+L.join("\n")+(more>0?"\n"+(M[m].run?"(last 25 entries)":"+ "+more+" more"):"")+"\n\n*"+(M[m].run?"Balance":"Total")+": "+rs(s.tot)+"*"});
  }
  async function busy(b,f){if(b.disabled)return;b.disabled=true;try{await f()}catch(e){await ERPShell.alert(e.message||String(e))}b.disabled=false}

  /* ---------- My notifications ---------- */
  let kinds=null,bells=[],pick="";
  async function drawPop(first){
    const box=el("ocPop");if(first){box.innerHTML='<div class="oc-card oc-none">Loading…</div>';
      const since=new Date(Date.now()-7*864e5).toISOString();
      const [k,b]=await Promise.all([client.rpc("lwb_owner_popup_get"),client.from("erp_notifications").select("id,title,message,notification_type,created_at,is_read").eq("user_id",me.user.id).gte("created_at",since).order("created_at",{ascending:false}).limit(1000)]);
      if(k.error||!Array.isArray(k.data)){box.innerHTML='<div class="oc-card oc-none neg">Could not load: '+esc(k.error?k.error.message:"no answer")+"</div>";return}
      kinds=k.data;const rx=kinds.map(g=>[new RegExp(g.rx),g.key]);
      bells=(b.data||[]).filter(n=>!/^(CC_|CHAT_MSG)/.test(n.notification_type)).map(n=>({...n,key:(rx.find(r=>r[0].test(String(n.notification_type).toUpperCase()))||[0,"rest"])[1]}));
    }
    const on=new Set(kinds.filter(g=>g.on).map(g=>g.key)),list=bells.filter(n=>pick?n.key===pick:on.has(n.key)).slice(0,80),pk=kinds.find(g=>g.key===pick);
    box.innerHTML='<div class="oc-card"><table class="oc-x" data-cf-off><thead><tr><th>What may pop up</th><th class="n">Last 7 days</th><th class="n">Press to change</th></tr></thead><tbody>'+
      kinds.map(g=>'<tr data-k="'+g.key+'" class="'+(g.key===pick?"on":"")+'"><td><button type="button" class="oc-lk">'+esc(g.title)+"</button><small>"+esc(g.note)+'</small></td><td class="n"><b>'+fmt(g.week)+'</b></td><td class="n"><button type="button" class="oc-b oc-sw" data-sw="'+g.key+'" aria-pressed="'+g.on+'" aria-label="'+esc(g.title)+': '+(g.on?"popup":"list only")+'">'+(g.on?"Popup":"List only")+"</button></td></tr>").join("")+
      '</tbody></table><p class="oc-note" style="margin:8px 12px 10px">Popup = popup with sound on the screen and an alert on your phone. List only = it waits quietly in the bell. Only your own login changes.</p></div>'+
      '<div class="oc-card oc-pane"><h3><span>'+esc(pk?pk.title:"All popups")+", last 7 days</span></h3>"+(list.length?'<table class="oc-x" data-cf-off><tbody>'+list.map(n=>'<tr class="flat"><td>'+esc(LWBDate.dt(n.created_at))+"</td><td><b>"+esc(n.title)+"</b><small>"+esc(n.message)+"</small></td></tr>").join("")+"</tbody></table>":'<div class="oc-none">None yet.</div>')+"</div>";
  }
  function showPop(on){
    el("ocMain").hidden=on;el("ocPop").hidden=!on;el("ocTitle").textContent=on?"My notifications":"Owner Control";el("ocWhen").hidden=el("ocRefresh").hidden=on;el("ocPopBtn").textContent=on?"← Owner Control":"My notifications";
    history.replaceState(null,"",on?"owner-control.html?v=popups":"owner-control.html?m="+m);if(on){pick="";drawPop(true)}
  }

  let me=null;
  (async()=>{
    me=await S.start(["admin"]);if(!me)return;
    if(me.realRole!=="admin"){location.replace("dashboard.html");return}   // no other login, even with the page ticked
    el("loading").hidden=true;el("page").hidden=false;
    const U=new URLSearchParams(location.search);if(M[U.get("m")])m=U.get("m");doc=U.get("e")||"";
    if(U.get("v")==="popups")showPop(true);
    if(window.LWBBrand)try{BB=await LWBBrand.mount(client,{onChange:draw})}catch(e){}
    const first=load(true);
    // Brand, unit and salesman of every name; the numbers are drawn again when they are here.
    const [info,map,u,pa]=await Promise.all([LWBBrand.load(client).catch(()=>null),LWBBrand.skuMap(client).catch(()=>null),LWBBrand.units(client).catch(()=>null),client.rpc("lwb_party_activity").then(r=>r.data||[],()=>[])]);
    for(const c of (info&&(info.all||info.companies))||[])brandNames.set(c.id,c.name);
    skuMap=map;if(u)unitOf=u;for(const p of pa)if(p.salesman_name)smOf.set(key(p.customer_name),p.salesman_name);
    draw();
    if(window.LWBPeriod)LWBPeriod.on(()=>load());
    window.ERPLiveRefresh=()=>document.querySelector(".oc-dlg")||!el("ocPop").hidden?null:load("soft");
    first.then(()=>{   // opened from a cash popup: show that entry
      if(!doc||!M[m].rows||!ready(...M[m].need))return;const id=U.get("e"),r=rowsOf(m).find(x=>x.doc.id===id);if(r){grp=r.k[view];doc=id;paint();step(3)}
    });
  })();

  el("ocTiles").addEventListener("click",e=>{const b=e.target.closest("[data-m]");if(b)go(b.dataset.m)});
  el("ocViews").addEventListener("click",e=>{const b=e.target.closest("[data-v]");if(!b)return;view=b.dataset.v;grp=doc="";shown=200;step(1);paint()});
  let qt=0;el("ocQ").addEventListener("input",()=>{clearTimeout(qt);qt=setTimeout(()=>{query=el("ocQ").value;step(1);paint()},200)});
  el("ocCols").addEventListener("click",e=>{
    const t=e.target;if(t.closest("[data-back]")){step(+el("ocCols").dataset.step-1);return}
    if(t.closest("[data-more]")){shown=1e6;paint();return}
    const led=t.closest("[data-led]");if(led){const p=party(led.dataset.led);go("led",{grp:p});return}
    const g=t.closest("tr[data-g]");if(g){grp=G[+g.dataset.g].k;doc="";el("ocLeft").querySelectorAll("tr.on").forEach(x=>x.classList.remove("on"));g.classList.add("on");drawMid(G[+g.dataset.g]);el("ocMid").scrollTop=0;step(2);return}
    const d=t.closest("tr[data-d]");if(d){const x=D[+d.dataset.d];doc=x.doc.id;el("ocMid").querySelectorAll("tr.on").forEach(z=>z.classList.remove("on"));d.classList.add("on");drawWork(x);step(3)}
  });
  el("ocMain").addEventListener("click",e=>{const b=e.target.closest("[data-open]");if(b)openPage(b.dataset.open,b.dataset.t)});
  el("ocXl").onclick=()=>busy(el("ocXl"),excel);el("ocPdf").onclick=()=>busy(el("ocPdf"),pdf);el("ocWa").onclick=whatsapp;
  el("ocRefresh").onclick=()=>load(true);el("ocPopBtn").onclick=()=>showPop(el("ocPop").hidden);
  el("ocPop").addEventListener("click",async e=>{
    const s=e.target.closest("[data-sw]");
    if(s){const g=kinds.find(x=>x.key===s.dataset.sw);s.disabled=true;const r=await client.rpc("lwb_owner_popup_set",{p_key:g.key,p_on:!g.on});s.disabled=false;
      if(r.error){await ERPShell.alert("Not saved: "+r.error.message);return}g.on=!g.on;document.dispatchEvent(new Event("lwb:popups"));drawPop();return}
    const k=e.target.closest("tr[data-k]");if(k){pick=pick===k.dataset.k?"":k.dataset.k;drawPop()}
  });
})();
