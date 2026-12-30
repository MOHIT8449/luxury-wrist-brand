// Goods Inward, Inventory, Sales Return, stock and purchase pages (30 Dec 2026): phone filter button, one counters card, icons, no cut buttons.
import {test,before,after} from "node:test";import assert from "node:assert/strict";
import {serve,chromium,open} from "../web-patterns/harness.mjs";import {data,rpc} from "./fixtures.mjs";
let s,b;before(async()=>{s=await serve();b=await chromium.launch()});after(async()=>{await b.close();s.close()});
const base={role:"admin",data,rpc},phone={...base,viewport:{width:390,height:844},isMobile:true,hasTouch:true},web={...base,viewport:{width:1366,height:800}};
const go=async(g,o)=>{const p=await open(b,s.url,g+".html",o);await p.waitForTimeout(1200);return p};
const menu=async p=>{await p.locator(".lp-fb").tap();const t=await p.locator(".lp-menu button").allTextContents();return t.map(x=>x.replace(/\s+/g," ").trim())};
test("Inventory, phone: the filter button presses the page's own tab, Add stays",async()=>{const p=await go("inventory",phone);
  assert.equal(await p.locator("#tabs .hc-tab[data-tab]:visible").count(),0);assert.ok(await p.locator("#addBtn").isVisible());
  const m=await menu(p);assert.ok(m.some(x=>/^Gasless ?2$/.test(x)),m.join("|"));
  await p.locator(".lp-menu button",{hasText:"Gasless"}).tap();await p.waitForFunction(()=>/Gasless/.test(document.querySelector(".lp-fb").textContent));
  assert.ok(await p.evaluate(()=>document.querySelector('.hc-tab[data-tab=gas]').classList.contains("active")));
  await p.locator("#addBtn").tap();const r=await p.locator("#addDrop").boundingBox();assert.ok(r&&r.x>=0&&r.x+r.width<=390,JSON.stringify(r))});
test("Stock Transfer, phone: every view is in the menu, + New Entry stays on the page",async()=>{const p=await go("stock-transfer",phone);
  assert.ok(await p.locator("#tabNewBtn").isVisible());assert.match(await p.locator(".lp-fb").textContent(),/^Approvals · 2$/);const m=await menu(p);
  assert.deepEqual(m.map(x=>x.replace(/ ?\d+$/,"")),["Stock Status","New Entry","Approvals","History","Category Ledger","Daily Report"]);
  await p.locator(".lp-menu button",{hasText:"Stock Status"}).tap();await p.waitForFunction(()=>!document.getElementById("tabStatus").hidden);
  assert.equal(await p.evaluate(()=>getComputedStyle(document.querySelector("#kpis b span")).fontSize),"22px");
  await p.locator("#tabNewBtn").tap();assert.ok(await p.locator("#tabNew").isVisible())});
test("Purchase Claims, phone: filter works, action buttons are inside the screen",async()=>{const p=await go("purchase-claims",phone);
  const cut=()=>p.evaluate(()=>[...document.querySelectorAll(".pc-table tbody button")].filter(x=>x.offsetWidth&&x.getBoundingClientRect().right>innerWidth-8).map(x=>x.textContent));
  assert.deepEqual(await cut(),[]);assert.equal((await menu(p)).length,9);
  await p.locator(".lp-menu button",{hasText:"Amount due"}).tap();await p.waitForFunction(()=>/Amount due/.test(document.querySelector(".lp-fb").textContent));
  assert.equal(await p.locator(".pc-table tr[data-row]").count(),1);await p.waitForSelector(".erp-tcards .pc-table"); // the shell makes the redrawn table into cards a frame later
  assert.deepEqual(await cut(),[])});
test("Purchase List, phone: all 5 counters, stage names without their step number",async()=>{const p=await go("purchase-register",phone);
  assert.equal(await p.evaluate(()=>[...document.querySelectorAll("#kpis>*")].filter(x=>x.offsetWidth).length),5);
  const m=await menu(p);assert.ok(m.some(x=>/^ECRS Ordered ?1$/.test(x)),m.join("|"));
  await p.locator(".lp-menu button",{hasText:"On the way"}).tap();await p.waitForFunction(()=>/On the way/.test(document.querySelector(".lp-fb").textContent));
  assert.equal(await p.locator("#box tr.bill").count(),1)});
test("computer: tabs stay, no filter button",async()=>{for(const [g,n] of [["inventory",".hc-tab[data-tab]"],["stock-transfer",".erp-pill"],["purchase-claims",".erp-pill"],["purchase-register",".pr-tab"]]){
  const p=await go(g,web);assert.equal(await p.locator(".lp-fb:visible").count(),0,g);assert.ok(await p.locator("#tabs "+n+":visible").count()>=5,g);await p.context().close()}});
for(const g of ["goods-inward","inventory","sales-return","stock-transfer","stock-transit","opening-stock","stock-audit","godown-report","purchase-claims","purchase-register","damage-register"])
test("no sideways scroll, no page error, no emoji left without an icon: "+g,async()=>{for(const o of [phone,web]){const p=await go(g,o);
  const r=await p.evaluate(()=>{const w=document.createTreeWalker(document.querySelector(".erp-main")||document.body,NodeFilter.SHOW_TEXT),bad=[];while(w.nextNode()){const n=w.currentNode,e=n.parentElement;
    if(/[\u{1F300}-\u{1FAFF}]/u.test(n.data)&&!e.closest(".lx,script,style,option,select,[hidden]"))bad.push(n.data.trim().slice(0,30))}return{side:document.documentElement.scrollWidth-innerWidth,bad}});
  assert.deepEqual({...r,errs:p.errs},{side:0,bad:[],errs:[]});await p.context().close()}});
