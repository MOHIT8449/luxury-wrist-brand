// Bill pending / Bill made: Admin, Accounts and Sales Head on PO / Sales; a Salesman for his own orders on My Orders.
import {test,before,after} from "node:test";import assert from "node:assert/strict";
import {serve,chromium,open} from "./harness.mjs";
import {openMine,flags} from "./bill-tabs.mjs";
const opt={skip:chromium?false:"playwright not installed"};let s,b;
before(async()=>{if(chromium){s=await serve();b=await chromium.launch()}});after(async()=>{await b?.close();s?.close()});
const names=p=>p.$$eval("#ordersArea .po-row",r=>r.map(x=>(x.textContent.match(/LXY-0\d+/)||[])[0]).sort());
test("PO / Sales: both tabs for Admin, Accounts and Sales Head; Sales Head cannot make the bill",opt,async()=>{
  for(const role of ["admin","accounts","manager"]){const {p,errs,close}=await open(b,s.url,{role,brand:""});await flags(p);
    const tabs=await p.$$eval(".po-tab.bp,.po-tab.bm",x=>x.map(e=>e.textContent.replace(/\s+/g," ").trim()));
    assert.match(tabs[0],/Bill pending 4$/);assert.match(tabs[1],/Bill made 2$/);
    await p.click(".po-tab.bp");assert.deepEqual(await names(p),["LXY-03","LXY-04","LXY-06","LXY-07"]);
    await p.click(".po-tab.bm");assert.deepEqual(await names(p),["LXY-01","LXY-02"]);
    if(role==="manager"){await p.click(".po-tab.bp");assert.equal(await p.locator('#ordersArea button:has-text("Make Bill")').count(),0);
      await p.evaluate(()=>openBill("o3"));assert.equal(await p.evaluate(()=>document.getElementById("billModal").classList.contains("show")),false)}
    await close();assert.deepEqual(errs,[])}});
test("My Orders: a Salesman's own bills only; an office PO is in neither tab and says nothing about its bill",opt,async()=>{
  for(const opts of [{},{viewport:{width:390,height:844}}]){const {p,errs,close}=await openMine(b,s.url,opts);
    const pick=async k=>{await p.click(`[data-mof="${k}"]`);return p.$$eval(".mo-card",x=>x.map(e=>e.dataset.drillNo||"office"))};
    assert.deepEqual(await pick("billpending"),["LXY-0702","LXY-0705"]);assert.deepEqual(await pick("billmade"),["LXY-0701","LXY-0703"]);
    await pick("pending");assert.doesNotMatch(await p.locator('.mo-card:has(.mo-off)').textContent(),/bill/i);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await close();assert.deepEqual(errs,[])}});
