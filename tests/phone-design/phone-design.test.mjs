// Phone design (30 Dec 2026): stats card, filter button, tap / swipe rows, Select, New PO sheet; nothing of it on a computer.
import {test,before,after} from "node:test";import assert from "node:assert/strict";
import {serve,chromium,open} from "../web-patterns/harness.mjs";import {open as openPo} from "../po-top-row/harness.mjs";
let s,b;const phone={viewport:{width:390,height:844},isMobile:true,hasTouch:true};
before(async()=>{s=await serve();b=await chromium.launch()});after(async()=>{await b?.close();s?.close()});
const swipe=async(p,l,dx)=>{const r=await l.boundingBox(),y=r.y+r.height/2,x=r.x+r.width*.7;await p.mouse.move(x,y);await p.mouse.down();for(let i=1;i<=6;i++)await p.mouse.move(x+dx*i/6,y);await p.mouse.up();await p.waitForTimeout(350)};
const fits=p=>p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);

for(const width of [360,390])test("PO / Sales on a phone "+width,async()=>{
  const {p,errs,close}=await openPo(b,s.url,{role:"admin",brand:"",opts:{...phone,viewport:{width,height:844}}});
  await p.evaluate(()=>{window.__c=[];for(const f of ["reviewOrder","printPoFromList","openRow","openTransportAllocation"])window[f]=(a,i)=>{__c.push([f,i||a]);return Promise.resolve()}});
  // one filter button; its menu presses the page's own stage tabs
  assert.equal(await p.isVisible("#poTabs"),false);await p.locator(".lp-fb").tap();
  await p.locator('.lp-menu button:has-text("All")').first().tap();await p.waitForTimeout(300);assert.equal(await p.locator("#statusFilter").inputValue(),"all");
  const n=await p.locator("tr.po-row").count();assert.ok(n>5);assert.equal(await p.locator("tr.po-row .lp-sum").count(),n);assert.match(await p.locator(".lp-fb").textContent(),/All/);
  // sort
  await p.locator(".lp-fb").tap();await p.locator('.lp-menu button:has-text("Highest amount")').tap();await p.waitForTimeout(200);
  const amt=await p.locator(".lp-rr b").allTextContents(),v=amt.map(x=>+x.replace(/[^\d.]/g,""));assert.deepEqual(v,[...v].sort((a,c)=>c-a));
  // tap = details, tap again = closed; the page's own row click does not run
  const row=p.locator("tr.po-row").first(),line=row.locator(".lp-fr");assert.equal(await row.locator(".c-act").isVisible(),false);
  await line.tap();await p.waitForTimeout(250);assert.ok(await row.locator(".c-act").isVisible());assert.ok(await row.locator(".c-no").isVisible());assert.ok(await row.locator(".lp-sk li").count());assert.equal(await line.getAttribute("aria-expanded"),"true");
  assert.deepEqual(await p.evaluate(()=>__c),[]);
  await line.tap();assert.equal(await row.locator(".c-act").isVisible(),false);
  // swipe left = Edit / Print
  const id=await row.locator(".c-no .po-sel").getAttribute("data-id");
  await swipe(p,line,-170);assert.ok(await row.evaluate(e=>e.classList.contains("lp-sw")));await row.locator('.lp-swb button:has-text("Edit")').click();assert.deepEqual(await p.evaluate(()=>__c),[["reviewOrder",id]]);
  // check boxes only after Select
  assert.equal(await row.locator(".lp-tick").evaluate(e=>getComputedStyle(e).opacity),"0");
  await p.locator("[data-lpsel]").tap();await line.tap();assert.equal(await p.evaluate(()=>pickedIds.size),1);assert.ok(await p.isVisible("#poSelBar"));
  await p.locator("[data-lpsel]").tap();assert.equal(await p.evaluate(()=>pickedIds.size),0);
  assert.ok(await fits(p)<=1);assert.deepEqual(errs,[]);await close();
});
test("Approvals: one filter, details on tap, Select all, Done clears",async()=>{
  const p=await open(b,s.url,"approvals.html",{role:"admin",...phone});await p.waitForSelector(".lp-fr");
  assert.equal(await p.isVisible("#cards"),false);const row=p.locator(".ap-row").first();assert.equal(await row.locator(".ap-acts").isVisible(),false);
  await row.locator(".lp-fr").tap();assert.ok(await row.locator(".ap-acts").isVisible());assert.equal(await p.locator(".cv-back").count(),0);
  assert.equal(await p.isVisible(".ap-mrow"),false);await p.locator("[data-lpsel]").tap();assert.ok(await p.isVisible(".ap-mrow"));
  await p.locator("#allLab").tap();assert.equal(await p.locator(".ap-row.picked").count(),await p.locator(".ap-row").count());
  await p.locator("[data-lpsel]").tap();assert.equal(await p.locator(".ap-row.picked").count(),0);
  await p.locator(".lp-fb").tap();await p.locator('.lp-menu button:has-text("Rate request")').tap();await p.waitForTimeout(200);assert.match(await p.locator(".lp-fb").textContent(),/Rate request/);assert.equal(await p.locator("[data-lpsel]").count(),0);
  assert.ok(await fits(p)<=1);assert.deepEqual(p.errs,[]);await p.context().close();
});
test("Dashboard: one stats card, dots and swipe; bottom bar with + apart",async()=>{
  const p=await open(b,s.url,"dashboard.html",{role:"admin",...phone});await p.waitForSelector(".lp-dk");const top=()=>p.locator('.lp-dk[data-d="0"] small').first().textContent();
  assert.match(await top(),/^Sales/);await p.locator("[data-dot]").nth(2).tap();assert.match(await top(),/To collect/);
  await swipe(p,p.locator('.lp-dk[data-d="0"]'),-150);assert.match(await top(),/Cash/);assert.match(p.url(),/dashboard/);
  assert.ok(await p.isVisible(".la-need .la-nr"));assert.ok(await p.isVisible(".lp-find"));
  assert.deepEqual(await p.locator(".erp-bnav a").evaluateAll(a=>a.map(x=>x.textContent.replace(/\d/g,""))),["Home","PO List","New PO","Approvals","Menu"]);
  assert.ok(await fits(p)<=1);assert.deepEqual(p.errs,[]);await p.context().close();
});
test("New PO opens as a sheet; Close keeps typed data as a draft",async()=>{
  const p=await open(b,s.url,"dashboard.html",{role:"admin",...phone});await p.waitForSelector(".erp-bnav a.new");await p.locator(".erp-bnav a.new").tap();await p.waitForURL(/order-entry/);await p.waitForSelector("#lpSheet");await p.waitForSelector("body.oe-ready");
  assert.equal(await p.isVisible(".erp-bnav"),false);assert.ok(await p.isVisible("#saveBtn"));assert.ok(await p.locator("#saveBtn").evaluate(e=>e.getBoundingClientRect().bottom<=innerHeight));
  await p.evaluate(()=>{window.saveDraft=async()=>{sessionStorage.kept="1";currentDraft={id:"d1",updated_at:"x"}};document.getElementById("customerName").value="SHREE TRADERS"});
  await p.waitForTimeout(400);await p.locator(".lp-x").tap();await p.waitForURL(/dashboard/);assert.equal(await p.evaluate(()=>sessionStorage.kept),"1");await p.context().close();
});
test("a computer and a tablet show none of it",async()=>{
  for(const width of [768,1440])for(const g of ["dashboard","approvals","warehouse-orders","order-entry"]){const p=await open(b,s.url,g+".html",{role:"admin",viewport:{width,height:900}});await p.waitForTimeout(1500);
    assert.deepEqual(await p.evaluate(()=>[...document.querySelectorAll(".lp-sum,.lp-fb,.lp-lh,.lp-dk,#lpSheet,.lp-find,.lp-link,.la-need")].filter(e=>e.offsetHeight).map(e=>e.className)),[],g+width);assert.deepEqual(p.errs.filter(e=>!/reading 'total'/.test(e)),[]);await p.context().close()}   // 'total': the sample data has no PO summary
});
