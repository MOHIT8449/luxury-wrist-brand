// The real warehouse-orders.html: Undo Delivered with "Cancel order" for Admin. Parties and rates are made up.
// SHOTS=<folder> also saves screenshots.
import {test,before,after} from "node:test";
import assert from "node:assert/strict";
import {serve,chromium,open,tables} from "../trip-print/harness.mjs";
let srv,b;const S=process.env.SHOTS;
before(async()=>{srv=await serve();b=await chromium.launch()});after(async()=>{await b?.close();await srv?.close?.()});
const base=()=>srv.base||srv.url||srv;
async function page(role,opts={}){
  const c=await open(b,base(),tables({role}),opts);
  await c.p.evaluate(async()=>{window.__calls=[];const old=db.rpc,wrap=(data,error=null)=>({then:(a,b)=>Promise.resolve({data,error}).then(a,b)});
    db.rpc=(f,a)=>{
      if(f==="lwb_po_delivered_orders")return wrap(["o1","o2","o3"].filter(x=>!window.__calls.some(c=>c.a.p_order_id===x&&c.ok)).map(order_id=>({order_id,delivered_at:new Date().toISOString()})));
      if(f==="lwb_po_flow_flags")return wrap([{order_id:"o2",bill_no:"99",invoice_no:"99"}]);
      if(f==="lwb_order_delete_preview")return wrap({orders:orders.filter(o=>a.p_ids.includes(o.id)),linked:{order_items:2,lwb_tally_invoices:1,lwb_party_allocs:1}});
      if(/^lwb_admin_undo_/.test(f)){const bad=a.p_order_id==="o2"&&f==="lwb_admin_undo_cancel";window.__calls.push({f,a,ok:!bad});return wrap(null,bad?{message:"Tally bill 99 (Rs 24990) is made for PO LXY-02."}:null)}
      return old(f,a)};
    await loadOrders()});
  await c.p.waitForTimeout(500);return c}
const pick=(p,ids)=>p.evaluate(ids=>{ids.forEach(i=>pickedIds.add(i));renderOrders();renderSelBar()},ids);

for(const [name,opts] of [["web",{viewport:{width:1366,height:800},deviceScaleFactor:2}],["phone",{viewport:{width:360,height:740},deviceScaleFactor:2,isMobile:true,hasTouch:true}]])test("Admin, many POs: cancel in one step, billed one is named ("+name+")",async()=>{
  const {p,errs,close}=await page("admin",opts);
  await pick(p,["o1","o2","o5"]);
  await p.evaluate(()=>document.getElementById("bulkUndoBtn").click());
  assert.match(await p.textContent("#undoTitle"),/2 PO/); // o5 is not delivered
  await p.click('#undoTo [data-to="CANCEL"]');
  assert.match(await p.textContent("#undoSave"),/^Cancel 2 POs$/);
  assert.match(await p.textContent("#undoWarn"),/Tally bill made: LXY-02/);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"no sideways scroll");
  await p.fill("#undoReason","Marked delivered by mistake");
  if(S)await p.waitForTimeout(700),await p.screenshot({path:S+"/undo-cancel-"+name+".png"});
  await p.click("#undoSave");await p.waitForTimeout(400);
  if(S)await p.screenshot({path:S+"/undo-confirm-"+name+".png"});
  await p.getByRole("button",{name:"Yes, cancel"}).click();await p.waitForTimeout(700);
  const calls=await p.evaluate(()=>window.__calls);
  assert.deepEqual(calls.map(c=>[c.f,c.a.p_order_id]),[["lwb_admin_undo_cancel","o1"],["lwb_admin_undo_cancel","o2"]]);
  assert.match(await p.textContent("body"),/1 PO cancelled: LXY-01[\s\S]*Not done: LXY-02/);
  assert.deepEqual(errs,[]);await close()});

test("one PO: the order popup has Undo Delivered & Cancel; Loaded still works",async()=>{
  const {p,close}=await page("admin");
  await p.evaluate(()=>reviewOrder("o1"));await p.waitForTimeout(500);
  assert.equal((await p.textContent("#cancelOrderBtn")).trim(),"Undo Delivered & Cancel");
  await p.evaluate(()=>cancelOrder());
  assert.ok(await p.evaluate(()=>document.querySelector('#undoTo [data-to="CANCEL"]').classList.contains("on")));
  await p.click('#undoTo [data-to="LOADED"]');assert.match(await p.textContent("#undoSave"),/^↩ Undo$/);
  await p.fill("#undoReason","Only loaded");await p.click("#undoSave");await p.waitForTimeout(500);
  assert.equal(await p.evaluate(()=>window.__calls[0].f),"lwb_admin_undo_delivered");await close()});

test("Sales Head gets no undo or cancel on a delivered PO",async()=>{
  const {p,close}=await page("manager");
  await pick(p,["o1"]);assert.ok(await p.evaluate(()=>document.getElementById("bulkUndoBtn").hidden));
  await p.evaluate(()=>reviewOrder("o1"));await p.waitForTimeout(400);
  assert.equal(await p.evaluate(()=>document.getElementById("cancelOrderBtn").style.display),"none");await close()});

test("Delete popup shows the amount and warns about a bill and payment",async()=>{
  const {p,close}=await page("admin",{deviceScaleFactor:2});
  await p.evaluate(()=>{deleteOrders(["o1"])});await p.waitForTimeout(500);
  const t=await p.textContent("body");
  assert.match(t,/LXY-01 · SHREE TRADERS · ₹/);assert.match(t,/a Tally bill and a payment/);
  if(S)await p.screenshot({path:S+"/delete-warning-web.png"});await close()});
