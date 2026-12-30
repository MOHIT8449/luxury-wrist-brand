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
    await close();assert.equal(r.names,1);assert.ok(r.inBar);assert.equal(r.newPo,rows===1);assert.equal(r.old,false);assert.deepEqual(r.gone,[]);assert.ok(r.h<=rows*48+(rows-1)*8,"height "+r.h);assert.equal(r.wide,false);assert.deepEqual(errs,[])}});
test("search still filters; the title menu opens the Dashboard and the switch goes back to the list",opt,async()=>{
  const {p,close}=await open(b,s.url);await p.fill("#searchBox","marketing");
  assert.equal(await p.locator("#ordersArea .po-row").count(),1);await p.fill("#searchBox","");
  await p.click(".pofk-mbtn");await p.click('.pofk-fly a:has-text("PO Dashboard")');
  assert.ok(await p.isVisible("#poSummary"));await p.click('.po-top .po-view [data-view="list"]');assert.ok(await p.isVisible("#poListView"));await close()});
test("One Transport tab for every brand: no separate Rajnigandha button; All brands counts both together",opt,async()=>{
  const row=p=>p.evaluate(()=>({tabs:document.getElementById("poTabs").textContent,n:+[...document.querySelectorAll("#poTabs .po-tab")].find(x=>x.getAttribute("onclick").includes("'approved'")).querySelector("b").textContent}));
  const cc=await open(b,s.url),rj=await open(b,s.url,{brand:"rj"}),all=await open(b,s.url,{brand:""});
  const [c,r,a]=[await row(cc.p),await row(rj.p),await row(all.p)];
  for(const x of [c,r,a])assert.doesNotMatch(x.tabs,/Rajnigandha/i);
  assert.equal(r.n,4);assert.equal(a.n,c.n+r.n);
  await all.p.evaluate(()=>pickStatusFilter("approved"));await all.p.waitForTimeout(300);
  assert.equal(await all.p.locator('#ordersArea .po-row button:has-text("Transport")').count(),a.n);
  await cc.close();await rj.close();await all.close()});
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
