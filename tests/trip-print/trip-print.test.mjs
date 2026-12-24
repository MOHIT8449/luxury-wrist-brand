// Print PO of a trip with many parties: SKU summary + each party's PO (Mohit, 23 Dec 2026).
import test,{before,after} from "node:test";import assert from "node:assert/strict";
import {serve,chromium,open,tables} from "./harness.mjs";
let s,b;const opt={skip:!chromium&&"playwright not installed",concurrency:false};
before(async()=>{if(chromium){s=await serve();b=await chromium.launch()}});after(async()=>{await b?.close();s?.close()});
const txt=h=>h.replace(/<[^>]+>/g," ").replace(/\s+/g," ").trim();
const dlg="#tripPrintDlg[open]";
async function run(T,call,pick,view){
  const x=await open(b,s.url,T,view);const go=x.p.evaluate(c=>(0,eval)(c),call);
  if(pick){await x.p.waitForSelector(dlg);x.list=txt(await x.p.innerText("#tripPrintDlg ol"));x.wide=await x.p.evaluate(()=>[...document.querySelectorAll("#tripPrintDlg,#tripPrintDlg .btn,#tripPrintDlg ol")].some(e=>e.scrollWidth>e.clientWidth+1));await x.p.click(`#tripPrintDlg [data-p="${pick==="close"?"":pick}"]`)}
  await go;x.out=await x.prints();x.mk=await x.marks();x.dialog=await x.p.locator(dlg).count();x.left=await x.p.evaluate(()=>orders.length);await x.close();assert.deepEqual(x.errs,[]);return x}
const SKUS="1 2.25 L COLA 30 30 2 250 ML ORANGE 100 40 140 3 600 ML LEMON 60 60 4 1 L WATER 20 50 70 TOTAL 80 150 70 300";
test("whole trip: page 1 adds up every SKU, then each PO in the delivery order of the office",opt,async()=>{
  const x=await run(tables(),'printPoFromList("o1")',"all"),[pr]=x.out,t=pr.pages.map(txt);
  assert.equal(x.out.length,1);assert.equal(pr.cls,"po-a5");assert.equal(t.length,4);
  assert.match(t[0],/TRIP SUMMARY.*T-2312-07.*GJ05AB1234.*Delivery order.*1 NEW BHAVANI AGENCY LXY-03 80 2 SHREE TRADERS LXY-01 150 3 OM COLD DRINKS LXY-02 70/);
  assert.ok(t[0].includes(SKUS),t[0]);assert.doesNotMatch(t[0],/₹|Rate|Amount/);
  assert.deepEqual(t.slice(1).map(z=>z.match(/LXY-0\d/)[0]),["LXY-03","LXY-01","LXY-02"]);assert.deepEqual(x.mk,["o3","o1","o2"])});
test("each PO page of the trip is the same as that PO printed alone",opt,async()=>{
  const T=tables(),[a,c]=await Promise.all([run(T,'printPoFromList("o1")',"all"),run(T,'printPoFromList("o1")',"other")]);
  assert.equal(c.out[0].pages.length,0);assert.equal(c.out[0].html,a.out[0].pages[2]);assert.deepEqual(c.mk,["o1"])});
test("no delivery order saved (or no such column): PO number order, not called a delivery order",opt,async()=>{
  for(const drops of [null,[2,null,1]]){const x=await run(tables({drops}),'printPoFromList("o2")',"summary"),t=x.out[0].pages.map(txt);
    assert.equal(t.length,1);assert.doesNotMatch(t[0],/Delivery order/);assert.match(t[0],drops?/1 NEW BHAVANI.*2 SHREE.*3 OM COLD/:/1 SHREE.*2 OM COLD.*3 NEW BHAVANI/);assert.deepEqual(x.mk,[])}});
test("PO alone on its trip, or without transport, prints at once; closing the choice prints nothing",opt,async()=>{
  for(const id of ["o4","o5"]){const x=await run(tables(),`printPoFromList("${id}")`);assert.equal(x.dialog,0);assert.equal(x.out.length,1);assert.deepEqual(x.mk,[id])}
  const x=await run(tables(),'printPoFromList("o1")',"close");assert.equal(x.out.length,0);assert.deepEqual(x.mk,[])});
test("ticked POs: same choice, also with a PO that has no transport yet",opt,async()=>{
  const x=await run(tables(),'["o5","o4"].forEach(i=>pickedIds.add(i));bulkPrint()',"all"),t=x.out[0].pages.map(txt);
  assert.match(t[0],/PO SUMMARY.*Parties.*1 SINGLE PARTY LXY-04 10 2 NO TRANSPORT YET LXY-05 5/);assert.equal(t.length,3);
  const y=await run(tables(),'["o1","o2"].forEach(i=>pickedIds.add(i));bulkPrint()',"other");assert.equal(y.out[0].pages.length,2);assert.match(txt(y.out[0].pages[0]),/^PROFORMA/)});
test("a trip PO outside the chosen dates is printed and does not stay in the list",opt,async()=>{
  const x=await run(tables(),'orders.splice(orders.findIndex(o=>o.id==="o3"),1);printPoFromList("o1")',"all");assert.equal(x.out[0].pages.length,4);assert.equal(x.left,6)});
test("Rajnigandha trip: summary is a slip too",opt,async()=>{
  const x=await run(tables(),'printPoFromList("o6")',"all"),[pr]=x.out;assert.equal(pr.cls,"po-slip");assert.equal(pr.pages.length,3);
  assert.match(txt(pr.pages[0]),/PAN MASALA 20 TOBACCO 3 TOTAL 23 cases/);assert.match(txt(pr.pages[1]),/Receiver sign/)});
test("Accounts login, phone: the choice fits, no sideways scroll",opt,async()=>{
  const x=await run(tables({role:"accounts"}),'printPoFromList("o1")',"all",{viewport:{width:360,height:740}});assert.equal(x.wide,false);assert.equal(x.out[0].pages.length,4)});
// 24 Dec 2026, Admin (may still change Transport after loading): after a Transport popup, every print said "Transport has unsaved changes" and stopped at 0 POs.
test("prints right after the Transport popup or a PO was open on the page",opt,async()=>{
  for(const [first,call,n] of [['openTransportAllocation("o6")','["o6","o7"].forEach(i=>pickedIds.add(i));bulkPrint()',3],['openTransportAllocation("o1")','printPoFromList("o2")',4],['reviewOrder("o1")','printPoFromList("o1")',4]]){
    const x=await run(tables({role:"admin"}),`(async()=>{await ${first};closeModal();${call.replace(/(\w+\([^()]*\))$/,"return $1")}})()`,"all");
    assert.equal(x.out.length,1,call);assert.equal(x.out[0].pages.length,n)}
  const y=await run(tables({role:"admin"}),'(async()=>{await openTransportAllocation("o1");closeModal();return printPoFromList("o4")})()');assert.equal(y.out.length,1)});
test("typed but unsaved Transport still stops Print PO in the open popup",opt,async()=>{
  const x=await run(tables({role:"admin"}),'(async()=>{await reviewOrder("o1");document.getElementById("poDriverName").value="OTHER DRIVER";window.alert=t=>{window.__marks.push(t)};await printPoFromModal();closeModal()})()');assert.equal(x.out.length,0);assert.equal(x.dialog,0);assert.match(x.mk[0],/unsaved changes/)});
