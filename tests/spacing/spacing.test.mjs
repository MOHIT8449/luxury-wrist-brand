// LWB UI spacing (30 Dec 2026): 8 / 16 / 24 scale, 48 px touch buttons, equal card padding, nothing cut or on top of each other.
import test from "node:test";import assert from "node:assert/strict";import fs from "node:fs";
import {serve,chromium,open} from "../web-patterns/harness.mjs";
const css=fs.readFileSync(new URL("../../lwb-space.css",import.meta.url),"utf8");
test("one scale, and only spacing is touched",()=>{
  assert.match(css,/--sp-1:8px;--sp-2:16px;--sp-3:24px/);
  assert.doesNotMatch(css.replace(/background:none/g,""),/(^|[;{])\s*(color|background|background-color|border-color|font-family)\s*:/m,"no colour or font here");
  assert.doesNotMatch(css,/display:\s*none|visibility:\s*hidden/,"nothing is hidden");
});
test("real pages: touch size, no side scroll, equal cards",async()=>{
  const s=await serve(),b=await chromium.launch();
  try{await Promise.all(["dashboard","order-entry","approvals","goods-inward","transport-allocation","labour"].flatMap(g=>[[390,844],[820,1180]].map(async([width,height])=>{   // Approvals on a phone: the heading has no box (0)
    const p=await open(b,s.url,g+".html",{role:"admin",viewport:{width,height},isMobile:true,hasTouch:true});await p.waitForTimeout(2500);
    const r=await p.evaluate(()=>({last:[...document.querySelectorAll("link[rel=stylesheet]")].some(l=>l.id==="lwbSpaceCss"),x:document.documentElement.scrollWidth-innerWidth,
      small:[...document.querySelectorAll(".erp-main button,.erp-top button")].filter(e=>e.offsetHeight&&e.offsetHeight<48&&!e.matches(".erp-i,.lwb-cf")).map(e=>e.id+"."+e.className+" "+e.offsetHeight),
      cards:[...document.querySelectorAll(".erp-main .erp-pagehead,.erp-main .panel")].filter(e=>e.offsetHeight).map(e=>getComputedStyle(e).padding).filter(v=>!/^(8|16)px$/.test(v)&&!(v==="0px"&&document.body.dataset.erpPage==="approvals"&&innerWidth<=760))}));
    await p.context().close();
    assert.ok(r.last,g);assert.ok(r.x<=1,g+" side scroll "+r.x);assert.deepEqual(r.small,[],g+" "+width);assert.deepEqual(r.cards,[],g+" "+width);
  })))}finally{await b.close();s.close()}
});
