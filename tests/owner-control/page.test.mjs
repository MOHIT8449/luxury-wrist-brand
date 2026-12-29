// owner-control.html and the Admin popup filter: the real pages with a stand-in database. SHOTS=<folder> saves pictures.
import test from "node:test";import assert from "node:assert/strict";
import {serve,page,chromium} from "../sku-price-scheme/harness.mjs";import {tables,today,plus} from "../sku-price-scheme/data.mjs";
const skip=!chromium&&"playwright not installed",SHOTS=process.env.SHOTS;
let s,b;test.before(async()=>{if(skip)return;s=await serve();b=await chromium.launch()});test.after(async()=>{if(skip)return;await b.close();s.close()});
const Y=plus(-1),at=d=>d+"T06:00:00Z";
const O=(id,no,who,by,day,total,status="loaded")=>({id,order_no:no,customer_name:who,sales_person:by,status,order_date:at(day),created_at:at(day),total_qty:0,total_amount:total});
const L=(order_id,sku_name,q,rate)=>({order_id,sku_name,ordered_qty:q,approved_qty:q,loaded_qty:q,rate});
const money=(id,src,kind,mode,amount,category,party,x={})=>({id,src,kind,mode,amount,category,party,date:today,at:at(today),by:"CASHIER",status:"NA",bank_id:null,remark:"",...x});
function data(){
  const T=tables();T.lwb_companies=[...T.lwb_companies,{id:"c2",name:"RAJNIGANDHA",pack_unit:"BOX",active:true,sort_no:2}];
  T.sku_master.push({...T.sku_master[0],id:"r1",sku_name:"RAJNIGANDHA 4G",company_id:"c2",pcs_per_case:40});
  T.orders=[O("o1","LXY-1","PARTY A","RAMESH",today,3000),O("o2","LXY-2","PARTY B","SURESH",Y,1000),O("o3","LXY-3","PARTY A","RAMESH",Y,2000),O("o4","LXY-4","PARTY C","RAMESH",Y,999,"cancelled")];
  T.order_items=[L("o1","1L WATER",10,100),L("o1","250ML ORANGE",10,200),L("o2","1L WATER",10,100),L("o3","RAJNIGANDHA 4G",2,1000)];
  T.lwb_goods_inward=[{id:"g1",invoice_no:"INV-9",supplier_name:"HCCB",vehicle_no:"GJ05AA1111",received_date:today},{id:"g2",invoice_no:"INV-8 ~old",supplier_name:"HCCB",received_date:Y}];
  T.lwb_goods_inward_items=[{inward_id:"g1",sku_id:"w1",quantity_pcs:1000,total_amount:8000}];
  T.erp_notifications=[{id:"n1",user_id:"u1",title:"Expense",message:"₹500 · Diesel · RAMU · Cash. By CASHIER",notification_type:"ACC_EXPENSE",ref_type:"lwb_money",ref_id:"e1",is_read:false,created_at:new Date().toISOString()}];
  return T;
}
const RPC={
  lwb_party_activity:[{customer_name:"PARTY A",salesman_name:"RAMESH"},{customer_name:"PARTY B",salesman_name:"SURESH"}],
  lwb_acc_dashboard:{closing:50000,closing_set:true,banks:[{id:1,name:"HDFC",balance:20000,active:true}],pending:[{amount:700}],lines:[
    money("p1","PAYMENT","IN","CASH",1500,"Party payment","PARTY A"),money("p2","PAYMENT","IN","UPI",700,"Party payment","PARTY B",{status:"PENDING"}),money("p3","PAYMENT","IN","UPI",400,"Party payment","PARTY B",{status:"VERIFIED",bank_id:1}),
    money("e1","ENTRY","OUT","CASH",500,"DIESEL","RAMU"),money("e2","ENTRY","OUT","CASH",9000,"SUPPLIER PAYMENT","HCCB"),money("e3","ENTRY","DEPOSIT","CASH",300,null,null,{bank_id:1,status:"VERIFIED"}),money("e4","ENTRY","OUT","CASH",77,"FOOD","X",{status:"CANCELLED"})]},
  lwb_accounts_money:[{order_id:"o2",order_no:"LXY-2",party:"PARTY B",driver:"UMESH",vehicle:"GJ05",payment_status:"PENDING",collected:800,verified:0,collected_at:at(today)},{order_id:"o1",payment_status:"PENDING",collected:5,verified:5}],
  lwb_party_billing:{today,companies:[{id:"c1",name:"COCA-COLA"},{id:"c2",name:"RAJNIGANDHA"}],groups:[],receipts:[],advance_b:[{parent:"PARTY B",company_id:"c1",amount:250}],openings_b:[],
    orders:[{order_id:"o1",order_no:"LXY-1",party:"PARTY A",invoice_no:"101",invoice_date:today,bill_amount:3000,due:1400,company_id:"c1"},{order_id:"o3",order_no:"LXY-3",party:"PARTY A",invoice_no:"99",invoice_date:plus(-60),bill_amount:2000,due:2000,company_id:"c2"}]},
  lwb_party_ledger_bal:{rows:[{parent:"PARTY A",company_id:"c1",bal:1500},{parent:"PARTY A",company_id:"c2",bal:2000},{parent:"PARTY B",company_id:"c1",bal:-250}],over:[]},
  lwb_party_ledger_bj:[{entry_date:plus(-60),entry_kind:"TALLY_BILL",customer_name:"PARTY A",ref_no:"99",debit:2000,credit:0,company_id:"c2"},{entry_date:today,entry_kind:"TALLY_BILL",customer_name:"PARTY A",ref_no:"101",debit:3000,credit:0,company_id:"c1",created_at:at(today)},{entry_date:today,entry_kind:"PARTY_PAYMENT",customer_name:"PARTY A",ref_no:"R1",debit:0,credit:1500,company_id:"c1",created_at:at(today)+"1"}],
  lwb_party_return_list:[{id:"r1",return_no:"RET-1",party:"PARTY A",parent:"PARTY A",return_date:today,company_id:"c1",amount:100,items:[{sku:"1L WATER",qty:1,rate:100,amount:100}]},{id:"r2",return_no:"RET-2",party:"PARTY B",return_date:today,cancelled:true,amount:5,items:[]}]
};
const POP=[["purchase","Purchase vehicle at the godown","^(GATE_PURCHASE_IN)$",true,12],["order","New order","^(ORDER_NEW|WEB_ORDER)$",true,209],["expense","Expense","^ACC_EXPENSE$",true,81],["bills","Bills to make, bills made","^TALLY_",false,278],["rest","Everything else",".",false,300]].map(([key,title,rx,on,week])=>({key,title,note:"About this type",rx,on,week}));
async function open(url,{role="admin",phone,pop=POP}={}){
  const T=data();T.user_profiles[0].role=role;
  const h=await page(b,s.url,T,phone?{viewport:{width:390,height:800},deviceScaleFactor:SHOTS?2:1,isMobile:true,hasTouch:true}:{viewport:{width:1440,height:860},deviceScaleFactor:SHOTS?2:1});
  await h.p.addInitScript(({R,pop})=>{try{if(!localStorage.lwbPeriod)localStorage.lwbPeriod=JSON.stringify({k:"30"})}catch(e){}
    let c;Object.defineProperty(window,"supabase",{configurable:true,get:()=>c,set:v=>{const mk=v.createClient;
    v.createClient=(...a)=>{const d=mk(...a),rpc=d.rpc;d.rpc=(fn,x)=>{const ok=data=>Promise.resolve({data,error:null}),top=window.top;top.__pop=top.__pop||pop;
      if(fn==="lwb_owner_popup_get")return pop?ok(top.__pop):Promise.resolve({data:null,error:{message:"no function"}});
      if(fn==="lwb_owner_popup_set"){top.__calls.push({rpc:fn,a:x});top.__pop=top.__pop.map(g=>g.key===x.p_key?{...g,on:x.p_on}:g);return ok(x.p_on)}
      return fn in R?ok(R[fn]):rpc(fn,x)};return d};c=v}})},{R:RPC,pop});
  await h.p.goto(s.url+url);
  h.shot=async n=>{if(SHOTS){await h.p.waitForTimeout(400);await h.p.screenshot({path:SHOTS+"/"+n+".png"})}};
  h.ready=()=>h.p.waitForFunction(()=>document.querySelectorAll(".oc-t").length===7&&![...document.querySelectorAll(".oc-t")].some(x=>/…/.test(x.innerText))&&document.querySelector("#ocLeft table")&&/RAMESH|Cash/.test(document.getElementById("ocCols").textContent));
  h.tile=k=>h.p.locator('.oc-t[data-m="'+k+'"]').innerText();
  h.left=()=>h.p.$$eval("#ocLeft tbody tr",r=>r.map(x=>[...x.children].map(c=>c.innerText.replace(/\s+/g," ").trim())));
  h.mid=()=>h.p.$$eval("#ocMid tbody tr",r=>r.map(x=>[...x.children].map(c=>c.innerText.replace(/\s+/g," ").trim())));
  h.go=k=>h.p.click('.oc-t[data-m="'+k+'"]');h.view=v=>h.p.click('[data-v="'+v+'"]');return h;
}
const side=h=>h.p.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);

test("every module shows the ERP's own numbers and each view adds up to the same total",{skip},async()=>{
  const h=await open("/owner-control.html");await h.ready();
  for(const [k,v] of [["hand","₹70,800"],["sales","₹6,000"],["pur","₹8,000"],["ret","₹100"],["exp","₹500"],["out","₹3,400"]])assert.match(await h.tile(k),new RegExp(v.replace(/[₹,]/g,x=>x)+"\\n"),k);
  assert.deepEqual(await h.left(),[["PARTY A","2 IC · 20 CS","₹5,000"],["PARTY B","10 CS","₹1,000"]]);
  assert.match(await h.p.innerText("#ocWork"),/LXY-1[\s\S]*1L WATER[\s\S]*10 CS × ₹100[\s\S]*Amount\s*₹3,000/);
  for(const [k,vs] of [["sales",["Salesman","Brand","Item","Day"]],["pur",["Vehicle","Brand","Item","Day"]],["ret",["Salesman","Brand","Item","Day"]],["exp",["Paid to","Mode","Day"]]]){
    await h.go(k);const t=await h.p.innerText("#ocLeft tfoot td:last-child");for(const v of vs){await h.view(v);assert.equal(await h.p.innerText("#ocLeft tfoot td:last-child"),t,k+" "+v)}}
  await h.go("sales");await h.view("Brand");assert.deepEqual((await h.left()).map(x=>[x[0],x[2]]),[["COCA-COLA","₹4,000"],["RAJNIGANDHA","₹2,000"]]);
  await h.shot("web-brand");
  await h.p.fill("#ocQ","suresh");await h.p.waitForFunction(()=>document.querySelectorAll("#ocLeft tbody tr").length===1);assert.equal(await h.p.innerText("#ocLeft tfoot td:last-child"),"₹1,000");
  assert.deepEqual(h.errs,[]);await h.close();
});
test("money in hand: balances per place, online money waiting is not in the total",{skip},async()=>{
  const h=await open("/owner-control.html?m=hand");await h.ready();
  assert.deepEqual((await h.left()).map(x=>[x[0],x[2]]),[["Cash in office","₹50,000"],["HDFC","₹20,000"],["With drivers","₹800"],["Online, to be checked Not in the total","₹700"]]);
  assert.deepEqual((await h.mid()).map(x=>x[3]).sort(),["+ ₹1,500","− ₹300","− ₹500","− ₹9,000"].sort());
  await h.shot("web-money");await h.close();
});
test("outstanding and ledger agree; ledger opens from a sale and its last balance is the outstanding",{skip},async()=>{
  const h=await open("/owner-control.html");await h.ready();
  await h.p.click("[data-led]");
  // before the 30 days: 2,000; return without bill 100; bill 3,000; payment 1,500
  assert.deepEqual((await h.mid()).map(x=>x[3]),["₹2,000","₹1,900","₹4,900","₹3,400"]);
  assert.deepEqual((await h.left()).map(x=>[x[0],x[2]]),[["PARTY A","₹3,400"],["PARTY B","− ₹250"]]);await h.shot("web-ledger");
  await h.go("out");assert.deepEqual((await h.left()).map(x=>[x[0],x[1],x[2]]),[["PARTY A","60 days","₹3,400"]]);
  assert.equal((await h.mid()).reduce((a,x)=>a+Number(x[3].replace(/[^\d−]/g,"").replace("−","-")),0),3400);
  assert.deepEqual(h.errs,[]);await h.close();
});
test("Edit opens the ERP's own form over the page; closing it loads the data again",{skip},async()=>{
  const h=await open("/owner-control.html");await h.ready();
  await h.p.click("#ocWork .oc-b.p");await h.p.waitForSelector(".oc-dlg iframe");
  assert.match(await h.p.getAttribute(".oc-dlg iframe","src"),/^warehouse-orders\.html\?order=o1$/);
  await h.p.waitForFunction(()=>{const d=document.querySelector(".oc-dlg iframe").contentDocument;return d&&d.getElementById("oc-slim")});
  await h.p.evaluate(()=>{const o=window.__T.order_items.find(x=>x.order_id==="o1");o.approved_qty=20});
  await h.p.click(".oc-dlg header button");
  await h.p.waitForFunction(()=>/₹7,000/.test(document.querySelector('.oc-t[data-m="sales"]').innerText));
  assert.equal(await h.p.locator("#ocLeft tr.on .oc-lk").innerText(),"PARTY A");await h.close();
});
test("Excel, PDF and WhatsApp give what is on the screen",{skip},async()=>{
  const h=await open("/owner-control.html");await h.ready();
  await h.p.evaluate(()=>{LWBSales.excel=async(f,s)=>{window.__xl=s};LWBReportPdf.download=async(x)=>{window.__pdf=x};LWBShare.open=o=>{window.__wa=o.text}});
  for(const i of ["ocXl","ocPdf","ocWa"])await h.p.click("#"+i);
  const r=await h.p.evaluate(()=>({xl:window.__xl,pdf:window.__pdf,wa:window.__wa}));
  assert.deepEqual(r.xl[0].rows.at(-1),["Total","",6000]);assert.equal(r.xl[1].rows.length,4);assert.equal(r.pdf.rows.length,2);assert.match(r.wa,/1\. PARTY A: \*₹5,000\*[\s\S]*Total: ₹6,000/);
  await h.go("led");await h.p.click("#ocXl");assert.equal((await h.p.evaluate(()=>window.__xl))[0].rows.at(-1).at(-1),3400);await h.close();
});
test("phone: names, entries, one entry, Back; no sideways scroll",{skip},async()=>{
  const h=await open("/owner-control.html",{phone:true});await h.ready();const vis=()=>h.p.evaluate(()=>["ocLeft","ocMid","ocWork"].filter(i=>document.getElementById(i).offsetParent));
  assert.ok(await side(h)<=0);assert.deepEqual(await vis(),["ocLeft"]);await h.shot("phone-1");
  await h.p.click("#ocLeft tbody tr");assert.deepEqual(await vis(),["ocMid"]);assert.ok(await side(h)<=0);await h.shot("phone-2");
  await h.p.click("#ocMid tbody tr");assert.deepEqual(await vis(),["ocWork"]);assert.ok(await side(h)<=0);await h.shot("phone-3");
  await h.p.click("#ocWork [data-back]");await h.p.click("#ocMid [data-back]");assert.deepEqual(await vis(),["ocLeft"]);
  for(const k of ["hand","pur","ret","exp","out","led"]){await h.go(k);assert.ok(await side(h)<=0,k)}
  await h.p.click("#ocPopBtn");await h.p.waitForSelector("[data-sw]");assert.ok(await side(h)<=0);await h.shot("phone-4");await h.close();
});
test("My notifications: switch a type on, saved at once; other roles are sent away and have no menu row",{skip},async()=>{
  const h=await open("/owner-control.html?v=popups");await h.p.waitForSelector("[data-sw]");await h.shot("web-popups");
  await h.p.click('[data-sw="bills"]');await h.p.waitForFunction(()=>document.querySelector('[data-sw="bills"]').textContent==="Popup");
  assert.deepEqual((await h.calls()).filter(c=>/popup/.test(c.rpc)).map(c=>c.a),[{p_key:"bills",p_on:true}]);
  assert.ok(await h.p.evaluate(()=>ERPShell.menuForMe("admin").some(g=>g.items.some(i=>i.h==="owner-control.html"))));
  for(const r of ["manager","accounts","cashier","sales"])assert.ok(!await h.p.evaluate(r=>ERPShell.menuForMe(r).some(g=>g.items.some(i=>i.h==="owner-control.html")),r),r);
  await h.close();
  const a=await open("/owner-control.html",{role:"accounts"});await a.p.waitForURL(/dashboard|accounts/);await a.close();
});
test("Admin: only chosen kinds pop up, the rest is in the bell; no answer from the database or another role = as before",{skip},async()=>{
  const seen=async o=>{const h=await open("/reports.html",o);await h.p.waitForFunction(()=>document.querySelector(".lwb-op-count")?.textContent==="1"&&window.LWBNotifyPopup);
    await h.p.evaluate(()=>{const n=(id,t,title,message)=>window.__T.erp_notifications.unshift({id,user_id:"u1",notification_type:t,title,message,is_read:false,ref_id:"e1",created_at:new Date().toISOString()});
      n("a1","TALLY_BILL_DONE","Bill made","LXY-1 · PARTY A");n("a2","ORDER_NEW","New order","LXY-2 · PARTY B");n("a3","ACC_EXPENSE","Expense","₹3,500 · Diesel · RAMESH · Cash. By CASHIER");
      document.getElementById("lwbOpsBell").click()});
    await h.p.waitForFunction(()=>document.querySelector(".lwb-op-count").textContent==="4");await h.p.evaluate(()=>document.querySelector('[aria-label="Close"].lwb-op-ib').click());
    await h.p.evaluate(()=>{const n=id=>({id,user_id:"u1",is_read:false,created_at:new Date().toISOString()}),T=window.__T.erp_notifications;
      T.unshift({...n("b1"),notification_type:"TALLY_BILL_DONE",title:"Bill made",message:"LXY-3 · PARTY C"},{...n("b2"),notification_type:"ACC_EXPENSE",title:"Expense",message:"₹3,500 · Diesel · RAMESH · Cash. By CASHIER",ref_id:"e1"});
      document.querySelector('[aria-label="Refresh"].lwb-op-ib').click()});
    await h.p.waitForSelector(".lnp-t");await h.p.waitForTimeout(300);if(!o)await h.shot("web-popup-corner");
    const r=await h.p.$$eval(".lnp-t",x=>x.map(t=>t.innerText.replace(/\s+/g," ")));await h.close();return r};
  const a=await seen();assert.equal(a.length,1);assert.match(a[0],/Expense.*Diesel · RAMESH.*− ₹3,500.*By CASHIER/);
  assert.equal((await seen({pop:null})).length,2);
});
test("a cash popup opens its entry here",{skip},async()=>{
  const h=await open("/owner-control.html?m=exp&e=e1");await h.ready();await h.p.waitForFunction(()=>/DIESEL/.test(document.getElementById("ocWork").innerText));
  assert.equal(await h.p.getAttribute("#ocWork .oc-b.p","data-open"),"accounts-dashboard.html?tab=book&line=e1");await h.close();
});
