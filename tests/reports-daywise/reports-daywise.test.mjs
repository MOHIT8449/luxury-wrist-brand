// Reports > Sales Report > day-wise and rate-wise (reports.html): who took the PO, Office together, party's assigned salesman / Vacant.
// Runs the page's own functions with made-up POs. node --test
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
const html=readFileSync(new URL("../../reports.html",import.meta.url),"utf8");
const cut=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i);assert.ok(i>0&&j>i,a);return html.slice(i,j)};
const code=cut("const stGroup=","const stTag=")+cut("const qtxt=","const REP=")+cut("const on=","let R=null")+cut("async function loadSales","async function loadPurchase")+cut("const DAYP=","const NOT_EXPENSE=")+cut("function buildSales","function buildPurchase");

const TEAM=[["h","HEAD ONE","manager"],["a","ANIL SHAH","sales"],["b","BHAVESH SHAH","sales"]].map(([user_id,full_name,role])=>({user_id,full_name,role,active:true}));
const PARTIES=[["P1","ANIL SHAH"],["P2","BHAVESH SHAH"],["P3",null],["P4","HEAD ONE"]].map(([customer_name,salesman_name])=>({customer_name,salesman_name}));
const PO=(id,day,party,by,total,lines)=>({o:{id,order_date:day+"T06:00:00Z",customer_name:party,sales_person:by,status:"approved",total_amount:total,created_by:"x"},lines});
const POS=[
  PO(1,"2026-12-04","P1","Anil Shah",1000,[["CC",10,100]]),
  PO(2,"2026-12-04","p2 ","HEAD ONE",900,[["CC",5,100],["RG",5,100]]),   // total 900 on lines of 1000: shared 450 / 450
  PO(3,"2026-12-05","P3","THE ADMIN",700,[["CC",7,100]]),
  PO(4,"2026-12-07","P4","HEAD ONE",300,[["CC",3,90]])];
const num=v=>Number(v)||0,key=v=>String(v||"").toUpperCase().trim();
const isoDay=d=>new Date(d.getTime()+198e5).toISOString().slice(0,10);
async function run(view,{F={},brand="CC",team=TEAM}={}){
  const S={orders:async()=>POS.map(x=>({...x.o})),inChunks:async()=>POS.flatMap(x=>x.lines.map(([sku_name,q,rate])=>({order_id:x.o.id,sku_name,ordered_qty:q+1,approved_qty:q,rate}))),
    skuKey:key,isoDay,daysBetween:(a,b)=>(Date.parse(b)-Date.parse(a))/864e5,lineQty:i=>num(i.approved_qty)};
  const client={rpc:async n=>n==="lwb_sales_team"?(team?{data:team}:{error:{message:"no"}}):{data:PARTIES}};
  const env={S,client,key,num,istDay:d=>isoDay(new Date(d)),esc:String,fmt:String,short:String,rs:v=>"₹"+Math.round(v),dmy:d=>d,unitOf:s=>s==="RG"?"BOX":"CASE",match:()=>true,
    BB:{get:()=>brand},D:{skuMap:new Map([["CC","CC"],["RG","RG"]])},F,view,period:()=>({from:"2026-12-04",to:"2026-12-07"})};
  return new Function("env","with(env){"+code+";return loadSales(period()).then(d=>{D.sales=d;return buildSales()})}")(env);
}
const totals=r=>Object.fromEntries(r.cols.map((c,i)=>[c.t,c.g&&r.rows.reduce((a,x)=>a+num((c.g(x)||{}).amt),0)]).filter(x=>x[1]!==undefined));

test("by who took the PO; only the brand's share of a mixed PO",async()=>{
  assert.deepEqual(totals(await run("dp")),{Head:750,Anil:1000,The:700,Total:2450});
});
test("Office = everyone who is not a field salesman",async()=>{
  assert.deepEqual(totals(await run("do")),{Office:1450,Anil:1000,Total:2450});
});
test("party's salesman; no salesman, or a Sales Head, = Vacant",async()=>{
  assert.deepEqual(totals(await run("da")),{Anil:1000,Bhavesh:450,Vacant:1000,Total:2450});
});
test("every day shows; Sunday is not a no-sale day",async()=>{
  const r=await run("dp");
  assert.deepEqual(r.rows.map(x=>x.day+x.wd),["2026-12-04Fri","2026-12-05Sat","2026-12-06Sun","2026-12-07Mon"]);
  assert.equal(r.kpis[3][1],"0");
  const no=r.xfoot[2];assert.equal(no[0],"No sale (Sundays not counted)");
  assert.equal(no[2],1);   // Head One: no sale on Saturday only
});
test("one person; brands never added together",async()=>{
  const r=await run("dp",{F:{pp:["HEAD ONE"]},brand:""});
  assert.equal(r.kpis[1][1],"5 IC · 8 CS");
  assert.deepEqual(r.rows.map(x=>x.names),["p2","","","P4"]);
});
test("rate-wise: one row per SKU and rate, with its parties",async()=>{
  const r=await run("rate"),pick=x=>[x.sku,x.rate,x.q,x.amt,x.np];
  assert.deepEqual(r.rows.map(pick),[["CC",100,22,2200,3],["CC",90,3,270,1]]);
  assert.equal(r.kpis[3][1],"1");
});
test("SKU filter: only that SKU's share, in the day-wise and the rate-wise report",async()=>{
  assert.equal(totals(await run("dp",{brand:"",F:{sku:["RG"]}})).Total,450);
  assert.deepEqual((await run("rate",{brand:"",F:{sku:["RG"]}})).rows.map(x=>x.sku),["RG"]);
});
test("many choices together: two people, two parties",async()=>{
  assert.deepEqual(totals(await run("dp",{F:{pp:["HEAD ONE","ANIL SHAH"]}})),{Head:750,Anil:1000,Total:1750});
  assert.deepEqual(totals(await run("da",{F:{party:["P1","P3"]}})),{Anil:1000,Vacant:700,Total:1700});
});
test("A4 PDF: portrait when it fits, landscape when wide, many rows on more pages",async()=>{
  const req=createRequire(import.meta.url),f=n=>new URL("../../"+n,import.meta.url).pathname;
  const PDFLib=req(f("vendor/pdf-lib-1.17.1.min.js")),fontkit=req(f("vendor/fontkit-1.1.1.umd.min.js"));req(f("report-pdf.js"));
  const libs={PDFLib,fontkit,fonts:[400,700].map(w=>readFileSync(f("assets/fonts/roboto-"+w+".ttf")))};
  const make=async(n,rows)=>{const cols=[{t:"Date"},...Array.from({length:n},(_,i)=>({t:"Person "+i,n:1}))],c=cols.map((x,i)=>i?{t:"₹12,34,567",s:"1,234 CS"}:{t:"01/12/2026 Tue"});
    const doc=await PDFLib.PDFDocument.load(await globalThis.LWBReportPdf.bytes({title:"T",sub:"S",kpis:[],cols,rows:Array.from({length:rows},()=>({c})),foot:[c],note:""},libs));
    return doc.getPages().map(p=>[Math.round(p.getWidth()),Math.round(p.getHeight())])};
  assert.deepEqual(await make(4,20),[[595,842]]);
  assert.equal((await make(5,26)).length,1);   // a month on one sheet
  assert.deepEqual((await make(14,5))[0],[842,595]);
  const many=await make(4,120);assert.ok(many.length>2);assert.ok(many.every(p=>p[0]===595));
});
test("no salesman list: an error, not everything in Vacant",async()=>{
  assert.ok((await run("da",{team:null})).fail);
});
