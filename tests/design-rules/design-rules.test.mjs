// The 10 design rules (Mohit, 29 Dec 2026): the main button stays above the phone keyboard, a press shows that work is
// going on, and phone lists keep one edge. Real pages, stand-in database and keyboard. SHOTS=folder saves pictures.
import {test,before,after} from "node:test";import assert from "node:assert/strict";import fs from "node:fs";
import {serve,chromium,open} from "../web-patterns/harness.mjs";
const SHOTS=process.env.SHOTS,opt={skip:chromium?false:"playwright not installed",concurrency:3},KB=336;let s,b;
if(SHOTS)fs.mkdirSync(SHOTS,{recursive:true});
before(async()=>{if(chromium){s=await serve();b=await chromium.launch()}});after(async()=>{if(b){await b.close();s.close()}});
const PHONE={viewport:{width:390,height:844},isMobile:true,hasTouch:true,...(SHOTS?{deviceScaleFactor:2}:{})};
// A keyboard that covers the bottom of the page, the way Chrome on Android and Safari on iPhone do it.
const keyboard=KB=>{const vv=visualViewport,g=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(vv),"height").get;let h=null;
  Object.defineProperty(vv,"height",{get:()=>h??g.call(vv)});
  window.__kb=on=>{h=on?innerHeight-KB:null;let k=document.getElementById("simkb");
    if(!k){k=document.createElement("div");k.id="simkb";k.popover="manual";k.style.cssText="position:fixed;inset:auto 0 0 0;width:100%;height:"+KB+"px;margin:0;border:0;padding:10px 4px;box-sizing:border-box;background:#d1d5db;pointer-events:none;font:19px system-ui";
      k.innerHTML=["QWERTYUIOP","ASDFGHJKL","ZXCVBNM"].map(r=>'<div style="display:flex;gap:5px;justify-content:center;margin-bottom:11px">'+[...r].map(c=>'<span style="background:#fff;border-radius:6px;width:33px;height:44px;display:grid;place-items:center">'+c+"</span>").join("")+"</div>").join("")+'<div style="background:#fff;border-radius:6px;width:52%;height:44px;margin:auto"></div>';document.body.append(k)}
    on?k.showPopover():k.hidePopover();vv.dispatchEvent(new Event("resize"))}};
const phone=async pg=>{const p=await open(b,s.url,pg,{role:"admin",...PHONE});p.setDefaultTimeout(6000);await p.evaluate(keyboard,KB);await p.waitForFunction(()=>window.LWBKb&&window.LWBMotion);await p.waitForTimeout(1500);return p};
const styles=p=>p.evaluate(()=>[...document.querySelectorAll("dialog,.td-modal,.mp-modal,.actions,.td-foot,.mp-card,.party-dlg *")].map(e=>e.getAttribute("style")||""));
const CASES=[["new-po","order-entry.html",null,"#itemsBody input[type=number]","#saveBtn"],["new-party","order-entry.html","#newPartyBtn","#pdName","#partyDlg .btn-green,#partyDlg button:has-text('Save')"],
  ["vehicle","goods-inward.html","#tdOpen","#vehicle","#tdDone"],["task","tasks.html","button:has-text('Give a Task')","#f_title","button:has-text('Give Task')"]];
for(const [n,pg,openBtn,box,btn] of CASES)test("keyboard open: the main button is in sight ("+n+")",opt,async()=>{
  const p=await phone(pg);if(openBtn)await p.locator(openBtn).first().click();await p.waitForTimeout(400);const was=await styles(p);
  await p.locator(box).locator("visible=true").first().focus();await p.evaluate(()=>__kb(true));await p.waitForTimeout(500);
  const save=p.locator(btn).locator("visible=true").last(),r=await save.boundingBox(),i=await p.evaluate(()=>{const q=document.activeElement.getBoundingClientRect();return [q.top,q.bottom]});
  assert.ok(r&&r.y>0&&r.y+r.height<=844-KB,"button above the keyboard: "+JSON.stringify(r));assert.ok(i[0]>=0&&i[1]<=r.y+1,"the box being typed in is not behind the button: "+i);
  assert.ok(await save.evaluate(e=>{const q=e.getBoundingClientRect();return e.contains(document.elementFromPoint(q.left+q.width/2,q.top+q.height/2))}),"nothing lies over it");
  if(SHOTS)await p.screenshot({path:SHOTS+"/keyboard-"+n+".png"});
  await p.evaluate(()=>{__kb(false);document.activeElement.blur()});await p.waitForTimeout(400);
  assert.deepEqual(await styles(p),was,"everything is put back");assert.deepEqual(p.errs,[]);await p.context().close()});
test("New PO: the bar steps aside while the party list is open",opt,async()=>{
  const p=await phone("order-entry.html");await p.locator("[aria-controls=partyOptions],#customer,#customerName").locator("visible=true").first().click();await p.evaluate(()=>{document.getElementById("partyOptions").hidden=false;__kb(true)});await p.waitForTimeout(300);
  assert.equal(await p.locator("#saveBtn").isVisible(),false);await p.evaluate(()=>{document.getElementById("partyOptions").hidden=true});assert.equal(await p.locator("#saveBtn").isVisible(),true);await p.context().close()});
test("computer: nothing changes while typing",opt,async()=>{
  const p=await open(b,s.url,"order-entry.html",{role:"admin"});await p.waitForFunction(()=>window.LWBKb);await p.locator("#itemsBody input[type=number]").locator("visible=true").first().focus();await p.waitForTimeout(300);
  assert.equal(await p.evaluate(()=>LWBKb.open()),false);await p.context().close()});
test("a press is answered: the light runs until the database call ends; reading and background calls give none",opt,async()=>{
  const p=await phone("tasks.html");
  await p.route("https://demo.supabase.co/**",async r=>{await new Promise(k=>setTimeout(k,900));await r.fulfill({status:200,headers:{"access-control-allow-origin":"*","access-control-allow-headers":"*"},body:"[]"})});
  await p.evaluate(()=>{const m=document.querySelector(".erp-main");m.insertAdjacentHTML("afterbegin",'<button id="w" class="erp-btn">Approve</button><button id="r" class="erp-btn">Look</button>');
    const go=(id,method)=>document.getElementById(id).onclick=()=>{window.n=(window.n||0)+1;return fetch("https://demo.supabase.co/rest/v1/rpc/x",{method}).then(()=>window.done=(window.done||0)+1)};go("w","POST");go("r","GET")});
  const lit=q=>p.locator(q).evaluate(e=>e.classList.contains("lm-busy"));
  await p.click("#r");await p.waitForTimeout(500);assert.equal(await lit("#r"),false);
  await p.click("#w");await p.waitForTimeout(500);assert.equal(await lit("#w"),true);if(SHOTS)await p.locator("#w").screenshot({path:SHOTS+"/press.png"});
  await p.waitForFunction(()=>window.done===2);await p.waitForTimeout(300);assert.equal(await lit("#w"),false);assert.equal(await p.evaluate(()=>window.n),2,"one press, one call");await p.context().close()});
test("phone lists: one left edge, no box inside a box",opt,async()=>{
  const p=await phone("loading-dispatch.html");await p.waitForSelector("#rows .dl-nm");
  const r=await p.evaluate(()=>{const td=document.querySelector("#rows .dl-nm").closest("td"),tr=td.parentElement;return {off:document.querySelector("#rows .dl-nm").getBoundingClientRect().left-td.getBoundingClientRect().left,side:getComputedStyle(tr).borderLeftWidth,wide:document.documentElement.scrollWidth-innerWidth}});
  assert.ok(r.off<2,"name starts at the edge: "+r.off);assert.equal(r.side,"0px");assert.ok(r.wide<=0);await p.context().close()});
