// Transport, Live Tracking, Driver pages (30 Dec 2026): line icons with the text unchanged, one stats card, one filter button.
import {test,before,after} from "node:test";import assert from "node:assert/strict";
import {serve,chromium,open} from "../web-patterns/harness.mjs";
let s,b;before(async()=>{s=await serve();b=await chromium.launch()});after(async()=>{await b.close();s.close()});
const phone={role:"admin",viewport:{width:390,height:844},isMobile:true,hasTouch:true};
test("icons: the emoji stays in the text, new text gets its icon, a map is left alone",async()=>{const p=await open(b,s.url,"direct-vehicle.html",phone);await p.waitForSelector("h1 .lx-truck");
  assert.equal(await p.locator(".dv-head h1").textContent(),"🚛 Direct Dispatch");
  const r=await p.evaluate(async()=>{const m=document.querySelector(".erp-main");m.insertAdjacentHTML("beforeend",'<button id="x">⚙ Settings</button><div class="leaflet-container"><i id="y">🚚</i></div>');await new Promise(r=>setTimeout(r,50));const x=document.getElementById("x"),t=x.textContent,n=x.querySelectorAll(".lx-gear").length;x.textContent="⏳ Wait";await new Promise(r=>setTimeout(r,50));
    return{t,n,t2:x.textContent,n2:x.querySelectorAll(".lx-clock").length,w:x.querySelector(".lx").offsetWidth,map:document.getElementById("y").innerHTML}});
  assert.deepEqual(r,{t:"⚙ Settings",n:1,t2:"⏳ Wait",n2:1,w:16,map:"🚚"})});
test("Vehicle Report on a phone: one filter button presses the page's own tab",async()=>{const p=await open(b,s.url,"vehicle-report.html",phone);await p.waitForSelector(".lp-fb");
  assert.equal(await p.locator(".vr-bar>.vr-tab:visible").count(),0);assert.match(await p.locator(".lp-fb").textContent(),/Godown Delivery/);
  await p.locator(".lp-fb").tap();const t=await p.locator(".lp-menu button span").allTextContents();assert.deepEqual(t,["Godown Delivery","Self Pickup","Direct Dispatch","Vehicle-wise","Driver-wise"]);
  await p.locator(".lp-menu button",{hasText:"Self Pickup"}).tap();await p.waitForFunction(()=>/Self Pickup/.test(document.querySelector(".lp-fb").textContent));assert.ok(await p.evaluate(()=>document.querySelector('.vr-tab[data-zone=SELF]').classList.contains("on")));assert.deepEqual(p.errs,[])});
for(const [g,box] of [["vehicle-report","#kpis"],["direct-vehicle","#kpis"],["loading-dispatch",".stats"],["driver-delivery",".stats"]])
test("one stats card, the page itself does not move sideways: "+g,async()=>{const p=await open(b,s.url,g+".html",phone);await p.waitForTimeout(1200);
  const r=await p.evaluate(q=>{const e=document.querySelector(q),y=[...e.children].map(c=>Math.round(c.getBoundingClientRect().top));return{same:new Set(y).size,more:e.scrollWidth>e.clientWidth,side:document.documentElement.scrollWidth-innerWidth}},box);assert.deepEqual(r,{same:1,more:true,side:0})});
test("computer: tabs stay, no filter button",async()=>{const p=await open(b,s.url,"vehicle-report.html",{role:"admin",viewport:{width:1366,height:800}});await p.waitForTimeout(1200);assert.equal(await p.locator(".vr-bar>.vr-tab:visible").count(),3);assert.equal(await p.locator(".lp-fb:visible").count(),0)});
