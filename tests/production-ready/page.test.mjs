// erp-care.js and the reads that now start together, on the real pages with made-up data. Run: node --test
import test,{before,after} from "node:test";import assert from "node:assert/strict";import {serve,chromium,open} from "../web-patterns/harness.mjs";
let b,s;const o={skip:!chromium&&"playwright not installed"};
before(async()=>{if(chromium){b=await chromium.launch();s=await serve()}});after(async()=>{await b?.close();s?.close()});
// Slow answers (ms), n more parties, and a log of every read: [name, start, end].
const slow=(wait,n)=>({newContext:async x=>{const c=await b.newContext(x);await c.addInitScript(([wait,n])=>{let v;window.__log=[];Object.defineProperty(window,"supabase",{configurable:true,get:()=>v,set(l){const make=l.createClient;v=l;
  l.createClient=(...a)=>{const c=make(...a),hold=(name,q)=>{const then=q.then;q.then=(ok,no)=>{const e=[name,performance.now()];window.__log.push(e);
    return new Promise(r=>setTimeout(r,wait)).then(()=>then.call(q,r=>{e.push(performance.now());if(name==="lwb_customer_master"&&Array.isArray(r.data))for(let i=0;i<n;i++)r.data.push({...r.data[0],id:"x"+i,customer_name:"PARTY "+i});return r})).then(ok,no)};return q},from=c.from,rpc=c.rpc;
    c.from=t=>hold(t,from(t));c.rpc=(f,p)=>{if(f==="lwb_page_trouble")window.__trouble=(window.__trouble||[]).concat([p]);return hold(f,rpc(f,p))};return c}}})},[wait,n]);return c}});

for(const [name,x] of [["computer",{}],["phone",{viewport:{width:390,height:800},hasTouch:true,isMobile:true}]])
test("Back returns to the same place in the party list: "+name,o,async()=>{
  const p=await open(slow(150,60),s.url,"customer-master.html",x),rows=()=>p.waitForFunction(()=>document.querySelectorAll("#party-list tbody tr").length>40);
  await rows();await p.waitForTimeout(300);await p.evaluate(()=>scrollTo(0,900));await p.waitForTimeout(100);const y=await p.evaluate(()=>scrollY);assert.ok(y>800);
  await p.goto(s.url+"/tasks.html");await p.goBack();await rows();
  await p.waitForFunction(y=>Math.abs(scrollY-y)<4,y,{timeout:5000});
  // A normal opening starts at the top.
  await p.goto(s.url+"/customer-master.html");await rows();await p.waitForTimeout(500);assert.equal(await p.evaluate(()=>scrollY),0);
  assert.deepEqual(p.errs,[]);await p.context().close();
});
test("Back: the user's own scroll wins",o,async()=>{
  const p=await open(slow(150,60),s.url,"customer-master.html"),rows=()=>p.waitForFunction(()=>document.querySelectorAll("#party-list tbody tr").length>40);
  await rows();await p.evaluate(()=>scrollTo(0,900));await p.waitForTimeout(100);await p.goto(s.url+"/tasks.html");await p.goBack();
  await p.waitForFunction(()=>window.LWBCare);await p.keyboard.press("Shift");await rows();await p.evaluate(()=>scrollTo(0,200));await p.waitForTimeout(700);
  assert.equal(await p.evaluate(()=>scrollY),200);await p.context().close();
});
test("script errors: sent once without typed text, bar only while the page opens, quiet for no internet",o,async()=>{
  const p=await open(slow(0,0),s.url,"tasks.html");await p.waitForFunction(()=>window.LWBCare);
  assert.equal(await p.locator("#lwbOops").count(),0);
  await p.evaluate(()=>{for(let i=0;i<3;i++)setTimeout(()=>{throw Error("cannot read 'SHREE TRADERS SURAT MAIN ROAD SHOP' 9876543210")});
    Promise.reject(new TypeError("Failed to fetch"));Promise.reject(new DOMException("x","AbortError"))});
  await p.waitForSelector("#lwbOops");await p.waitForFunction(()=>window.__trouble);await p.waitForTimeout(300);
  const t=await p.evaluate(()=>window.__trouble);assert.equal(t.length,1);assert.equal(t[0].p_page,"tasks");assert.doesNotMatch(t[0].p_message,/SHREE|98765/);
  assert.equal(await p.evaluate(()=>ERPLive._classify("https://x/rest/v1/rpc/lwb_page_trouble","POST").read),true,"not taken for a save");
  await p.click("#lwbOops [data-x]");assert.equal(await p.locator("#lwbOops").count(),0);await p.context().close();
});
test("Party Master reads start together and every field is still filled",o,async()=>{
  const p=await open(slow(200,0),s.url,"customer-master.html");await p.waitForFunction(()=>document.querySelectorAll("#party-list tbody tr").length===3);
  const l=(await p.evaluate(()=>window.__log)).filter(x=>x[0]==="lwb_customer_master").map(x=>x[1]);
  assert.ok(l.length>=6);assert.ok(l.filter(t=>t-l[0]<100).length>=6,"together, not one after another");assert.deepEqual(p.errs,[]);await p.context().close();
});
test("New PO and PO / Sales: rate and brand reads start together, no errors",o,async()=>{
  const p=await open(slow(200,0),s.url,"order-entry.html"),at=async(p,n)=>(await p.evaluate(n=>window.__log.find(x=>x[0]===n)?.[1],n));
  await p.waitForFunction(()=>window.__log.some(x=>x[0]==="lwb_po_stock"));
  const r=[];for(const n of ["lwb_order_rates","lwb_sale_rates","lwb_order_slab_rates","lwb_rate_settings","lwb_mepd_schemes"])r.push(await at(p,n));
  assert.ok(Math.max(...r)-Math.min(...r)<100,String(r));assert.deepEqual(p.errs,[]);await p.context().close();
  const q=await open(slow(200,0),s.url,"warehouse-orders.html");await q.waitForFunction(()=>window.__log.some(x=>x[0]==="orders"));
  assert.ok(Math.abs(await at(q,"lwb_tax_bill_access")-await at(q,"lwb_sku_aliases"))<100);assert.deepEqual(q.errs,[]);await q.context().close();
  const sales=await open(slow(0,0),s.url,"order-entry.html",{role:"sales"});await sales.waitForFunction(()=>window.__log.some(x=>x[0]==="lwb_po_stock"));
  assert.equal(await at(sales,"lwb_rate_settings"),undefined,"landing is not read for a salesman");await sales.context().close();
});
