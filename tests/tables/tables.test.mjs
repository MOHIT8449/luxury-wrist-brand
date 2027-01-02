// One look for every table (Mohit, 30 Dec 2026): numbers right, status dot, row actions in the ⋯ menu; the words and numbers stay as the page wrote them.
import {test,before,after} from "node:test";import assert from "node:assert/strict";
import {serve,chromium,open} from "../web-patterns/harness.mjs";
let s,b;before(async()=>{s=await serve();b=await chromium.launch()});after(async()=>{await b.close();s.close()});
const T=`<table id="t1"><thead><tr><th>Date</th><th>Mobile</th><th>Invoice No.</th><th>Party</th><th>Amount</th><th>Status</th><th></th></tr></thead><tbody>
<tr><td>30/12/2026</td><td>9876500001</td><td>1201</td><td>TEST A</td><td>₹1,23,456.00</td><td><span style="background:#e3f4ea;color:#1a7a3c">Paid</span></td><td><button id="rc">Receive</button><button id="pr">🖨 Print</button><button id="ed">Edit</button><button id="de">Delete</button></td></tr>
<tr><td>29/12/2026</td><td>9876500002</td><td>1202</td><td>TEST B</td><td>—</td><td><span style="background:#fbe9e9;color:#b71c1c">Failed</span></td><td><button>Edit</button><button>Delete</button></td></tr></tbody>
<tfoot><tr><td>Total</td><td></td><td></td><td></td><td>₹1,23,456.00</td><td></td><td></td></tr></tfoot></table>`;
async function page(o){const p=await open(b,s.url,"users.html",{role:"admin",...o});await p.waitForFunction(()=>window.LWBTables&&document.querySelector(".erp-main table.lt"));
  await p.evaluate(h=>{const d=document.createElement("div");d.innerHTML=h;document.querySelector(".erp-main").prepend(d);window.hit=[];document.documentElement.style.scrollBehavior="auto";/* else the test tool's own scroll is still moving when it clicks, and a moving page closes the menu */d.addEventListener("click",e=>e.target.id&&hit.push(e.target.id));scrollTo(0,0)},T);await p.waitForSelector("#t1 .lt-more");return p}
test("numbers right, codes and dates left, status dot, text unchanged",async()=>{const p=await page({viewport:{width:1440,height:900}});
  const r=await p.evaluate(()=>{const a=i=>[...document.querySelectorAll("#t1 tr>:nth-child("+i+")")].map(c=>getComputedStyle(c).textAlign);return{amt:a(5),mob:a(2),inv:a(3),date:a(1),dots:document.querySelectorAll("#t1 .lt-dot").length,head:getComputedStyle(document.querySelector("#t1 th")).backgroundColor,txt:document.querySelector("#t1 tbody tr").cells[4].textContent}});
  assert.deepEqual(r.amt,["right","right","right","right"]);for(const k of ["mob","inv","date"])assert.ok(r[k].every(x=>!/right/.test(x)),k+r[k]);
  assert.equal(r.dots,2);assert.equal(r.head,"rgb(245, 247, 250)");assert.equal(r.txt,"₹1,23,456.00");assert.deepEqual(p.errs,[])});
for(const [n,o] of [["computer",{viewport:{width:1440,height:900}}],["phone",{viewport:{width:390,height:844},isMobile:true,hasTouch:true}]])
test("⋯ menu presses the page's own button: "+n,async()=>{const p=await page(o);
  assert.equal(await p.locator("#t1 .lt-more").count(),1,"two buttons stay as they are");
  assert.ok(await p.locator("#rc").isVisible());assert.ok(!await p.locator("#de").isVisible());
  await p.locator("#t1 .lt-more").click();assert.deepEqual(await p.locator(".lt-menu button").allTextContents(),["Print","Edit","Delete"]);
  const [m,k]=await Promise.all([p.locator(".lt-menu").boundingBox(),p.locator("#t1 .lt-more").boundingBox()]);
  assert.ok(m.x>=0&&m.x+m.width<=o.viewport.width&&m.x<=k.x+k.width&&m.x+m.width>=k.x,"menu is at its button");
  await p.keyboard.press("Escape");assert.equal(await p.locator(".lt-menu").count(),0);assert.deepEqual(await p.evaluate(()=>hit),[]);
  await p.locator("#t1 .lt-more").click();await p.locator(".lt-menu .lt-del").click();assert.deepEqual(await p.evaluate(()=>hit),["de"]);assert.equal(await p.locator(".lt-menu").count(),0)});
test("PO List: Track and Copy image in the menu on a computer",async()=>{const p=await open(b,s.url,"warehouse-orders.html",{role:"admin",viewport:{width:1440,height:800}});
  await p.waitForSelector("#ordersArea");await p.waitForTimeout(1200);await p.evaluate(()=>[...document.querySelectorAll("button")].find(x=>/^\s*\d*\s*All\s*\d*$/.test(x.textContent)&&x.offsetHeight).click());
  await p.waitForSelector(".lt-more");await p.locator(".lt-more").first().click();assert.deepEqual(await p.locator(".lt-menu button").allTextContents(),["Track","Copy image"]);
  const [m,k]=await Promise.all([p.locator(".lt-menu").boundingBox(),p.locator(".lt-more").first().boundingBox()]);assert.ok(Math.abs(m.x+m.width-k.x-k.width)<4,"right edges in line")});
