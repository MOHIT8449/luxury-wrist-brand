import {test,before,after} from "node:test";import assert from "node:assert/strict";
import {serve,chromium,open,data} from "./harness.mjs";
const opt={skip:chromium?false:"playwright not installed"};let s,b;
before(async()=>{if(chromium){s=await serve();b=await chromium.launch()}});after(async()=>{await b?.close();s?.close()});
const phone={viewport:{width:390,height:844}};
test("one line on top: name once, search, dates, brand, New PO; Pending delivery, Outstanding, Salesman picker gone",opt,async()=>{
  for(const [opts,rows] of [[{},1],[phone,2]]){const {p,errs,close}=await open(b,s.url,{opts});
    const r=await p.evaluate(()=>{const bc=document.querySelector(".erp-bc"),vis=e=>!!e&&e.offsetParent!==null,box=[...bc.children].filter(vis).map(e=>e.getBoundingClientRect());
      return {names:[...document.querySelectorAll(".erp-main *")].filter(e=>vis(e)&&!e.children.length&&/^PO \/ Sales$/.test(e.textContent.trim())).length,inBar:["#searchBox",".erp-datepick",".erp-brandpick","#pofkMenu"].every(q=>vis(bc.querySelector(q))),newPo:vis(bc.querySelector("#poNewBtn")),
        old:vis(document.querySelector(".page-title")),gone:["poPendPill","poDuePill","pofkSp","rjWait"].filter(i=>document.getElementById(i)),h:bc.offsetHeight,wide:document.documentElement.scrollWidth>innerWidth}});
    await close();assert.equal(r.names,1);assert.ok(r.inBar);assert.equal(r.newPo,rows===1);assert.equal(r.old,false);assert.deepEqual(r.gone,[]);assert.ok(r.h<=rows*48,"height "+r.h);assert.equal(r.wide,false);assert.deepEqual(errs,[])}});
test("search still filters; the title menu opens the Dashboard and the switch goes back to the list",opt,async()=>{
  const {p,close}=await open(b,s.url);await p.fill("#searchBox","marketing");
  assert.equal(await p.locator("#ordersArea .po-row").count(),1);await p.fill("#searchBox","");
  await p.click(".pofk-mbtn");await p.click('.pofk-fly a:has-text("PO Dashboard")');
  assert.ok(await p.isVisible("#poSummary"));await p.click('.po-top .po-view [data-view="list"]');assert.ok(await p.isVisible("#poListView"));await close()});
test("Coca-Cola picked: Rajnigandha waiting for transport is counted; a tap picks the brand and opens those POs",opt,async()=>{
  const {p,close}=await open(b,s.url);assert.match(await p.textContent(".po-tab.other"),/Rajnigandha Transport\s*4/);
  await p.click(".po-tab.other");await p.waitForFunction(()=>brandPick()==="rj"&&document.querySelectorAll("#ordersArea .po-row").length===4);
  assert.equal(await p.locator(".po-tab.other").count(),0);assert.equal(await p.inputValue("#statusFilter"),"approved");
  assert.equal(await p.locator('#ordersArea .po-row button:has-text("Transport")').count(),4);await close();
  const all=await open(b,s.url,{brand:""});assert.equal(await all.p.locator(".po-tab.other").count(),0);await all.close();
  const acc=await open(b,s.url,{role:"accounts"});assert.equal(await acc.p.locator(".po-tab.other").count(),0);await acc.close()});
test("Track shows the driver and vehicle of an old Rajnigandha slip, nothing for Coca-Cola",opt,async()=>{
  const {p,close}=await open(b,s.url,{brand:"",T:data()});
  const r=await p.evaluate(async()=>{const old=db.rpc;db.rpc=(f,a)=>f==="lwb_quick_slip_get"?Promise.resolve({data:{slip_at:"2026-12-10T06:00:00Z",driver_name:"TEST <DRIVER>",vehicle_no:"GJ05AB1234"},error:null}):old(f,a);
    const out=[];for(const id of ["o6","o1"]){trackOrder(id);await new Promise(r=>setTimeout(r,300));const x=document.getElementById("trackSlip");out.push(x.hidden?"":x.textContent)}return out});
  await close();assert.match(r[0],/Driver TEST <DRIVER> · Vehicle GJ05AB1234/);assert.equal(r[1],"")});
test("old Rajnigandha Slips links open the same PO on PO / Sales",opt,async()=>{
  const c=await b.newContext(),p=await c.newPage();await p.route("**/warehouse-orders.html*",r=>r.fulfill({contentType:"text/html",body:"ok"}));
  for(const [q,to] of [["",""],["?order=a1","?order=a1"],["?order=a1&print=1","?order=a1&action=print"],["?review=a1","?rate=a1"]]){
    await p.goto(s.url+"/quick-slip.html"+q);await p.waitForURL(/warehouse-orders/);assert.equal(p.url(),s.url+"/warehouse-orders.html"+to)}
  await c.close()});
