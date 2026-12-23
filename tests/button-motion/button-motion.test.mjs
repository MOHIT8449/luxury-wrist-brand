// Button motion (Mohit, 23 Dec 2026): the 12 button animations only draw on top. A press still does its work, the
// tick comes only after a success, tabs keep their own styles afterwards, and "reduce motion" switches it all off.
import test from "node:test";import assert from "node:assert/strict";import fs from "node:fs";import {createRequire} from "node:module";
const R=new URL("../../",import.meta.url),read=f=>fs.readFileSync(new URL(f,R),"utf8");
let chromium;try{({chromium}=createRequire(import.meta.url)("playwright"))}catch(e){}
const css=["erp-shell.css","lwb-corporate.css","lwb-neon.css","lwb-motion.css"].map(read).join("\n");
const HTML=`<!doctype html><html><head><style>${css}</style></head><body class="erp erp-corp"><main class="erp-main" style="padding:40px">
<div class="erp-pills" id="tabs"></div><button class="erp-btn" id="save">Save</button><button class="erp-btn" id="calls">Count</button>
<a class="btn" id="link" href="#x">Open</a><button class="erp-btn" id="pdf" style="width:180px">PDF</button></main></body></html>`;
async function page(b,opt={}){
  const p=await b.newPage({viewport:{width:390,height:700},...opt});p.errs=[];p.on("pageerror",e=>p.errs.push(e.message));
  await p.setContent(HTML);
  await p.evaluate(()=>{window.n=0;let on=0;const box=document.getElementById("tabs");
    const draw=()=>{box.innerHTML=["One","Two","Three"].map((t,i)=>'<button class="erp-pill'+(i===on?" active":"")+'">'+t+"</button>").join("");
      [...box.children].forEach((x,i)=>x.onclick=()=>{on=i;draw()})};draw();
    document.getElementById("calls").onclick=()=>window.n++;
    const s=document.getElementById("save");s.onclick=()=>{s.disabled=true;s.textContent="Saving...";setTimeout(()=>{s.disabled=false;s.textContent="Save";window.LWBMotion.done()},400)}});
  await p.addScriptTag({content:read("lwb-motion.js")});return p;
}
test("press works once, ripple and tick clean up after themselves",{skip:!chromium&&"playwright not installed"},async()=>{
  const b=await chromium.launch();try{const p=await page(b);
    await p.click("#calls");assert.equal(await p.evaluate(()=>window.n),1);assert.equal(await p.locator(".lm-ripple").count(),1);
    await p.click("#save");await p.waitForTimeout(150);
    assert.ok(await p.evaluate(()=>document.getElementById("save").classList.contains("lm-busy")),"busy light while Saving...");
    assert.equal(await p.locator(".lm-burst").count(),0,"no tick before it is saved");
    await p.waitForSelector(".lm-burst",{state:"attached",timeout:2000});
    assert.ok(!await p.evaluate(()=>document.getElementById("save").classList.contains("lm-busy")));
    await p.waitForTimeout(1500);assert.equal(await p.locator(".lm-layer").count(),0);
    assert.equal(await p.textContent("#save"),"Save");assert.deepEqual(p.errs,[]);
  }finally{await b.close()}});
test("a button that is a link does not freeze the page",{skip:!chromium&&"playwright not installed"},async()=>{
  const b=await chromium.launch();try{const p=await page(b);
    await p.click("#link");await p.evaluate(()=>document.getElementById("link").classList.add("x"));
    const r=await Promise.race([p.evaluate(()=>new Promise(r=>setTimeout(()=>r("alive"),900))),new Promise(r=>setTimeout(()=>r("frozen"),4000))]);
    assert.equal(r,"alive");assert.equal(await p.getAttribute("#link","class"),"btn x");
  }finally{await b.close()}});
test("the tick sits exactly on the button when the ERP is zoomed",{skip:!chromium&&"playwright not installed"},async()=>{
  const b=await chromium.launch();try{const p=await page(b);
    const d=await p.evaluate(()=>{document.documentElement.style.zoom=".83";document.querySelector(".erp-main").style.zoom="1.1";const e=document.getElementById("pdf");LWBMotion.done(e);
      const x=e.getBoundingClientRect(),y=document.querySelector(".lm-burst").getBoundingClientRect();return Math.max(Math.abs(x.left-y.left),Math.abs(x.top-y.top),Math.abs(x.width-y.width))});
    assert.ok(d<1.5,"off by "+d+"px");
  }finally{await b.close()}});
test("tabs drawn again after a press still slide, and keep no leftover style",{skip:!chromium&&"playwright not installed"},async()=>{
  const b=await chromium.launch();try{const p=await page(b);
    await p.click("#tabs button:nth-child(3)");await p.waitForSelector(".lm-slide",{state:"attached",timeout:1000});await p.waitForTimeout(600);
    assert.deepEqual(await p.evaluate(()=>[document.querySelectorAll("#tabs [style],.lm-slide,.lm-sliding").length,document.querySelector("#tabs .active").textContent,document.getElementById("tabs").children.length]),[0,"Three",3]);
  }finally{await b.close()}});
test("progress shows the real count; a failure gives no tick",{skip:!chromium&&"playwright not installed"},async()=>{
  const b=await chromium.launch();try{const p=await page(b);
    assert.equal(await p.evaluate(()=>{window.bar=LWBMotion.progress(document.getElementById("pdf"),"PDF");bar.set(1,4);return document.querySelector(".lm-progress b").textContent}),"25%");
    await p.evaluate(()=>bar.end(false));await p.waitForTimeout(400);assert.equal(await p.locator(".lm-layer").count(),0);
  }finally{await b.close()}});
test("reduce motion: nothing is drawn, the button still works",{skip:!chromium&&"playwright not installed"},async()=>{
  const b=await chromium.launch();try{const p=await page(b,{reducedMotion:"reduce"});
    await p.click("#calls");await p.click("#tabs button:nth-child(2)");await p.waitForTimeout(80);
    assert.deepEqual(await p.evaluate(()=>[window.n,document.querySelectorAll(".lm-layer,.lm-slide").length,LWBMotion.done(document.getElementById("save"))]),[1,0,false]);
  }finally{await b.close()}});
test("every page gets it, after the colours; the script never calls the database",()=>{
  const sh=read("erp-shell.js");assert.ok(sh.indexOf("lwb-neon.css?v=")<sh.indexOf("lwb-motion.css?v="));assert.match(sh,/lwb-motion\.js\?v=/);
  for(const f of ["index","login","careers","order","share","404"]){const s=read(f+".html");assert.ok(s.indexOf("lwb-neon.css")<s.indexOf("lwb-motion.css"),f);assert.match(s,/lwb-motion\.js\?v=/,f)}
  assert.doesNotMatch(read("lwb-motion.js"),/fetch\(|supabase|\.rpc\(|preventDefault|stopPropagation/)});
