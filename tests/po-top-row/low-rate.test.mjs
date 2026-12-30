// A rate below the minimum is only highlighted: the Sales Head approves the PO, no Admin OK (28 Dec 2026).
import {test,before,after} from "node:test";import assert from "node:assert/strict";
import {serve,chromium,open} from "./harness.mjs";
const opt={skip:chromium?false:"playwright not installed"},SHOTS=process.env.SHOTS;let s,b;
before(async()=>{if(chromium){s=await serve();b=await chromium.launch()}});after(async()=>{await b?.close();s?.close()});
async function list(role,opts={}){
  const c=await open(b,s.url,{role,brand:"",opts:{...(SHOTS?{deviceScaleFactor:2}:{}),...opts}});
  await c.p.evaluate(async()=>{const old=db.rpc;db.rpc=(f,a)=>f==="lwb_sale_rates"?Promise.resolve({data:[{sku_key:"250 ML ORANGE",min_rate:431}],error:null})
      :f==="lwb_rate_low"?Promise.resolve({data:a.p_ids.includes("p501")?[{id:"p501",less:125,lines:[{sku:"250 ML ORANGE",rate:430,min:431}]}]:[],error:null}):old(f,a);
    saleMin=null;await loadOrders();pickStatusFilter("pending")});
  await c.p.waitForSelector("#ordersArea .low-po",{state:"attached"});return c}   // phone: the mark is a word on the line, the badge is in the details

for(const [name,opts] of [["web",{}],["phone",{viewport:{width:390,height:844}}]])
  test("PO list "+name+": Low rate mark on that PO only, no rate OK button or tag",opt,async()=>{
    const {p,errs,close}=await list("manager",opts);
    const r=await p.evaluate(()=>({low:[...document.querySelectorAll("#ordersArea .low-po")].map(e=>e.textContent),row:document.querySelector("#ordersArea .low-po").closest("tr").textContent,
      all:document.getElementById("ordersArea").textContent,wide:document.documentElement.scrollWidth>innerWidth}));
    if(SHOTS)await p.screenshot({path:SHOTS+"/1-list-"+name+".png"});
    assert.deepEqual(r.low,["Low rate −₹125"]);if(name==="phone")assert.equal(await p.locator(".lp-nm .warn").count(),1);assert.match(r.row,/LXY-01501/);assert.doesNotMatch(r.all,/Rate OK|Wait Admin/);assert.equal(r.wide,false);
    await p.evaluate(()=>reviewOrder("p501"));await p.waitForSelector("#itemsBody tr.rate-low");await p.waitForTimeout(400);
    if(SHOTS)await p.screenshot({path:SHOTS+"/2-review-"+name+".png"});
    await close();assert.deepEqual(errs,[])});
test("Sales Head approves a low rate PO: one question that names the low rate, then saved as approved",opt,async()=>{
  const {p,errs,close}=await list("manager");
  await p.evaluate(()=>{window.__asked=[];window.__saved=[];window.confirm=async m=>{window.__asked.push(m);return true};
    window.LWBPush=undefined;const from=db.from;db.from=t=>{const o=from(t);const u=o.update;o.update=v=>{if(t==="orders")window.__saved.push(v);return u(v)};return o}});
  await p.evaluate(()=>reviewOrder("p501"));await p.waitForSelector("#itemsBody tr.rate-low");
  await p.evaluate(()=>{selectedOrder.bill_type=null;window.__done=false;approveOrder().then(()=>{window.__done=true})});
  await p.waitForSelector(".lbt-ov .lbt-big.g",{timeout:5000});assert.match(await p.textContent(".lbt-ov"),/Low rate: 250 ML ORANGE ₹430 \(min ₹431\)/);
  if(SHOTS)await p.screenshot({path:SHOTS+"/3-approve-web.png"});
  await p.click(".lbt-ov .lbt-big.g");await p.waitForFunction(()=>window.__done,null,{timeout:8000});
  const r=await p.evaluate(()=>({asked:window.__asked,saved:window.__saved}));await close();
  assert.ok(r.saved.some(v=>v.status==="approved"),JSON.stringify(r));
  assert.ok(!r.asked.some(m=>/Admin/.test(m)));assert.deepEqual(errs,[])});
