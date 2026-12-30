// "9 web app patterns" (25 Dec 2026) on the real pages: card dragging on the Tasks board, edit in the list on Party Master,
// names on icon buttons, clear delete question, Track PO side drawer, bulk bar. Run: node --test (from this folder).
import test,{before,after} from "node:test";import assert from "node:assert/strict";import {serve,chromium,open} from "./harness.mjs";
let b,s;const o={skip:!chromium&&"playwright not installed"};
before(async()=>{if(chromium){b=await chromium.launch();s=await serve()}});after(async()=>{await b?.close();s?.close()});
const PHONE={viewport:{width:390,height:800},hasTouch:true,isMobile:true};
const tasks=async x=>{const p=await open(b,s.url,"tasks.html",x);await p.waitForSelector(".tb-card");return p};
const card=(p,t)=>p.locator(".tb-card",{hasText:t}),col=(p,k)=>p.locator('[data-tbcol="'+k+'"]');
const upd=p=>p.calls().then(c=>c.filter(x=>x[0]==="lwb_task_update").map(x=>[x[1].p_id,x[1].p_status]));
const parties=async x=>{const p=await open(b,s.url,"customer-master.html",x);await p.waitForSelector("#party-list tbody tr:nth-child(3)");return p};

test("board: own card to In progress, then Done after the question",o,async()=>{
  const p=await tasks({role:"admin"});
  await card(p,"Clean the godown").dragTo(col(p,"PROG"));
  await col(p,"PROG").locator(".tb-card",{hasText:"Clean the godown"}).waitFor();assert.deepEqual(await upd(p),[[1,"IN_PROGRESS"]]);
  await card(p,"Clean the godown").dragTo(col(p,"DONE"));await p.click(".erp-dlg-no");await p.waitForTimeout(250);assert.equal((await upd(p)).length,1,"No = nothing saved");
  await card(p,"Clean the godown").dragTo(col(p,"DONE"));await p.click(".erp-dlg-ok");
  await col(p,"DONE").locator(".tb-card",{hasText:"Clean the godown"}).waitFor();assert.deepEqual((await upd(p))[1],[1,"DONE"]);assert.deepEqual(p.errs,[]);
});
test("board: one card of two people closes both; a refused save is shown and nothing moves",o,async()=>{
  const p=await tasks({role:"admin"});
  await card(p,"Call all pending").dragTo(col(p,"DONE"));assert.match(await p.textContent(".erp-dlg"),/2 tasks[\s\S]*RAVI TEST, AMIT TEST/);
  await p.click(".erp-dlg-ok");await col(p,"DONE").locator(".tb-card",{hasText:"Call all pending"}).waitFor();assert.deepEqual(await upd(p),[[3,"DONE"],[4,"DONE"]]);
  await p.evaluate(()=>{window.__fail.lwb_task_update="Photo needed to close this task"});
  await p.waitForTimeout(300);await card(p,"Collect cheque").dragTo(col(p,"DONE"));await p.click(".erp-dlg-ok");await p.waitForSelector(".erp-dlg:has-text('Photo needed')");
  assert.equal(await col(p,"TODO").locator(".tb-card",{hasText:"Collect cheque"}).count(),1);
});
test("board: system tasks, other people's tasks and phones cannot drag",o,async()=>{
  const p=await tasks({role:"admin"});
  assert.equal(await card(p,"Upload bank statement").getAttribute("draggable"),null);
  await card(p,"Collect cheque").dragTo(col(p,"PROG"));await p.waitForTimeout(300);assert.deepEqual(await upd(p),[],"only the person starts his own task");
  await p.context().close();
  const m=await tasks({role:"manager"});await m.selectOption("#tbWho","");
  assert.equal(await card(m,"Not my task").getAttribute("draggable"),null);assert.equal(await card(m,"Clean the godown").getAttribute("draggable"),"true");await m.context().close();
  const f=await tasks({role:"admin",...PHONE});assert.equal(await f.locator("[draggable=true]").count(),0);
});
test("bulk bar: ticked tasks, count, Clear; stays on screen",o,async()=>{
  const p=await tasks({role:"admin"});await p.click('[data-view="list"]');await p.click('[data-tab="ALL"]');
  await p.locator("input[data-sel]").first().check();await p.locator("input[data-sel]").nth(1).check();
  assert.match(await p.textContent(".erp-bulkbar"),/2 selected/);const r=await p.locator(".erp-bulkbar").boundingBox();assert.ok(r.y+r.height<=800&&r.y>600);
  await p.click('.erp-bulkbar [data-bulk="done"]');await p.click(".erp-dlg-ok");await p.waitForFunction(()=>window.__calls.length===2);
  assert.equal(await p.locator(".erp-bulkbar").count(),0);
});
test("Party Master: one value is changed in the list and only that value is sent",o,async()=>{
  const p=await parties({role:"admin"}),row=p.locator("#party-list tbody tr",{hasText:"OM COLD DRINKS"});
  await row.getByLabel("Edit mobile of").click();const i=row.locator(".lwb-ie input");
  await i.fill("12345");await i.press("Enter");assert.match(await row.textContent(),/10-digit/);
  await i.fill("9876500001");await i.press("Enter");assert.match(await row.textContent(),/Already on SHREE TRADERS/);assert.deepEqual(await p.calls(),[]);
  await i.fill("+91 98765 11111");await i.press("Enter");await row.locator(".sv").waitFor();
  assert.deepEqual(await p.calls(),[["lwb_party_master_save",{p_id:"c2",p_row:{mobile:"9876511111"}}]]);assert.doesNotMatch(await row.textContent(),/Missing/);
  await row.getByLabel("Edit credit days of").click();await i.fill("400");await i.press("Enter");assert.match(await row.textContent(),/0–365/);
  await i.press("Escape");assert.equal(await i.count(),0);assert.equal((await p.calls()).length,1);
  await p.evaluate(()=>{window.__fail.lwb_party_master_save="Only Admin can save the Party Master"});
  await row.getByLabel("Edit city of").click();await i.fill("Bardoli");await i.press("Enter");await row.locator(".er:has-text('Only Admin')").waitFor();assert.match(await i.inputValue(),/bardoli/i,"typed value is kept");
  assert.deepEqual(p.errs,[]);
});
test("Party Master: Sales Head sees the values, no pencil",o,async()=>{
  const p=await parties({role:"manager"});assert.equal(await p.locator(".lwb-ie").count(),0);assert.match(await p.textContent("#party-list tbody"),/9876500001[\s\S]*SURAT, GUJARAT/);
});
test("delete question: the button says what it does, Enter alone does not delete",o,async()=>{
  const p=await parties({role:"admin"}),ask=t=>p.evaluate(t=>{window.r="wait";confirm(t).then(v=>window.r=v)},t);
  await ask("Delete this draft?");await p.waitForSelector(".erp-dlg.danger");assert.equal(await p.textContent(".erp-dlg-ok"),"Yes, delete");
  assert.equal(await p.textContent(".erp-dlg-no"),"No, keep it");await p.keyboard.press("Enter");await p.waitForFunction(()=>window.r===false);await p.waitForTimeout(250);
  await ask("Cancel order LXY-1?");await p.waitForSelector(".erp-dlg.danger");await p.keyboard.press("Tab");await p.keyboard.press("Enter");await p.waitForFunction(()=>window.r===true);await p.waitForTimeout(250);
  await ask("Save this order?");await p.waitForSelector(".erp-dlg.confirm");assert.equal(await p.textContent(".erp-dlg-ok"),"Yes, continue");await p.keyboard.press("Enter");await p.waitForFunction(()=>window.r===true);
});
test("names on icons: mouse over on a computer; press and hold on a phone does not press the button",o,async()=>{
  const add=p=>p.evaluate(()=>{window.n=0;document.querySelector(".erp-main,main").insertAdjacentHTML("afterbegin",'<button id="ic" title="Track PO" style="width:44px;height:44px">📍</button>');document.getElementById("ic").onclick=()=>window.n++});
  const p=await parties({role:"admin"});await add(p);await p.hover("#ic");await p.waitForSelector(".lwb-tip");assert.equal(await p.textContent(".lwb-tip"),"Track PO");assert.equal(await p.getAttribute("#ic","title"),null);
  await p.click("#ic");assert.equal(await p.evaluate(()=>window.n),1);await p.mouse.move(5,700);await p.waitForTimeout(100);assert.equal(await p.getAttribute("#ic","title"),"Track PO");await p.context().close();
  const f=await parties({role:"admin",...PHONE});await add(f);await f.locator("#ic").scrollIntoViewIfNeeded();await f.tap("#ic");assert.equal(await f.evaluate(()=>window.n),1,"short tap works");
  await f.evaluate(()=>scrollTo({top:0,behavior:"instant"})); // tap may have moved the button under the top bar while the page was still opening
  await f.waitForFunction(()=>{const y=scrollY,same=y===window.y0;window.y0=y;return same},null,{polling:200}); // the page glides after a tap; a hold only counts on a still page
  const r=await f.locator("#ic").boundingBox(),c=await f.context().newCDPSession(f),pt=[{x:r.x+20,y:r.y+20}];
  await c.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:pt});await f.waitForTimeout(700);assert.equal(await f.textContent(".lwb-tip"),"Track PO");
  await c.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});await f.waitForTimeout(200);assert.equal(await f.evaluate(()=>window.n),1,"hold only shows the name");
  await f.waitForTimeout(500);await f.tap("#ic");assert.equal(await f.evaluate(()=>window.n),2);
});
test("Track PO opens on the right, the list stays in view; Esc closes",o,async()=>{
  const p=await open(b,s.url,"warehouse-orders.html",{role:"admin"});await p.waitForFunction(()=>typeof orders!=="undefined"&&orders.length>5);await p.evaluate(()=>pickStatusFilter("all"));await p.waitForSelector(".po-row");
  await p.locator(".lt-more").first().click();await p.locator(".lt-menu button",{hasText:"Track"}).click();await p.waitForTimeout(400);
  const r=await p.locator("#trackModal .track-card").boundingBox();assert.ok(Math.abs(r.x+r.width-1366)<2&&r.x>700&&Math.abs(r.height-800)<3,JSON.stringify(r));
  await p.keyboard.press("Escape");await p.waitForTimeout(200);assert.equal(await p.isVisible("#trackModal"),false);
});
