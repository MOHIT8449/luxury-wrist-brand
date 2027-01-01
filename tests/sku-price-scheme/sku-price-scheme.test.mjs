// Edit SKU > Price & Scheme (Mohit, 23 Dec 2026): GR, OMS, MEPD, ROI, QPS changed from the listing, saved with history.
import test from "node:test";import assert from "node:assert/strict";
import {serve,page,chromium} from "./harness.mjs";import {tables,today,plus} from "./data.mjs";
const skip=!chromium&&"playwright not installed";
let s,b;test.before(async()=>{if(skip)return;s=await serve();b=await chromium.launch()});test.after(async()=>{if(skip)return;await b.close();s.close()});
// open = the way All Listings opens it (popup in a frame over the list)
async function open(id,o={}){
  const T=tables();if(o.edit)o.edit(T);
  const h=await page(b,s.url,T,o.ctx);await h.p.goto(s.url+"/listings.html");await h.p.waitForFunction(()=>typeof rows!=="undefined"&&rows.length);
  await h.p.evaluate(id=>openEmbed(id?skuUrl(rows.find(r=>r.id===id)):"sku-master.html?new=1"),id);
  let f;for(let i=0;i<100&&!(f=h.p.frames().find(x=>/sku-master/.test(x.url())));i++)await h.p.waitForTimeout(50);
  await f.waitForSelector(".fkf-tab");await f.waitForFunction(()=>!document.querySelector(".mp-modal").hidden);
  if(id)await f.waitForSelector("#spSell #spRates",{state:"attached"}).catch(()=>{});
  // The app zooms small windows (erp-fit.js), so clicks go to the element itself.
  h.f=f;h.click=q=>f.locator(q).first().evaluate(e=>e.click());h.text=q=>f.locator(q).first().innerText();
  h.set=(q,v)=>f.locator(q).evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}))},v);
  h.writes=async()=>(await h.calls()).filter(c=>c.table==="sku_master"||c.table==="lwb_rate_packs"||/lwb_pack_terms_save|lwb_save_rate|lwb_grade_rates_change|slab/.test(c.rpc||""));
  return h;
}
const dlg=".erp-dlg";

test("own section and tab; opening, looking and an untouched Save write nothing",{skip},async()=>{
  const h=await open("w1");
  assert.match(await h.text(".fkf-tabs"),/Price Details[\s\S]*Price & Scheme[\s\S]*Packing & Weight/);
  await h.click('[data-fkf="scheme"]');await h.click("#spHb");
  assert.match(await h.text("#spHist"),/Price history/);
  assert.match(await h.text("#spSum"),/₹90\.00/); // 100 - 10, never minus ROI
  assert.match(await h.text('[data-f="roi"]'),/no ROI/);assert.match(await h.text('[data-f="qps"]'),/no QPS/);
  assert.equal(await h.f.locator("#sp_roi").inputValue(),"");
  assert.ok(await h.f.locator("#spSave").isDisabled());
  assert.match(await h.text("#spSell"),/A\+ ₹92\s+A ₹94/);
  assert.deepEqual(await h.writes(),[]);assert.deepEqual(h.errs,[]);await h.close();
});

test("only the changed field is saved, after a question; the list behind shows it; grade rates stay",{skip},async()=>{
  const h=await open("w1");
  await h.set("#sp_oms","12");await h.set("#sp_gr","101");await h.set("#sp_gr","100"); // typed back = not a change
  assert.match(await h.text("#spSave"),/Save 1 change/);
  await h.click("#spSave");const t=await h.text(dlg);
  assert.match(t,/OMS: ₹10 → ₹12 from/);assert.match(t,/Landing today: ₹90\.00 → ₹88\.00/);assert.match(t,/Changes 1 SKU: 1L WATER/);assert.match(t,/Grade rates stay the same/);
  await h.click(".erp-dlg-no");await h.p.waitForTimeout(250);assert.deepEqual(await h.writes(),[]);
  await h.click("#spSave");await h.click(".erp-dlg-ok");await h.f.waitForFunction(()=>/₹12/.test(document.querySelector('[data-f="oms"] .spw').textContent));
  assert.deepEqual(await h.writes(),[{rpc:"lwb_pack_terms_save",a:{p_pack:"P1",p_terms:[{field:"oms",mode:"cash",value:12,from:today,to:null,note:""}]}}]);
  assert.deepEqual(await h.p.evaluate(()=>__T.lwb_rate_slab_rates.map(x=>x.rate)),[92,94]);assert.equal(await h.p.evaluate(()=>__T.lwb_rate_packs[0].slab3_rate),95);
  await h.click(".mp-cancel");await h.p.waitForFunction(()=>document.getElementById("emb").hidden&&/Landing[^₹]*₹88/.test(document.getElementById("tbl").innerText));
  assert.deepEqual(h.errs,[]);await h.close();
});

test("free bottles: the count is changed, every SKU of the pack is named",{skip},async()=>{
  const h=await open("a1");
  assert.match(await h.text(".spi-h"),/2 SKUs[\s\S]*250ML ORANGE · 250ML LEMON/);assert.match(await h.text("#spOmsLab"),/Free bottles/);
  await h.set("#sp_oms","2");await h.click("#spSave");
  const t=await h.text(dlg);assert.match(t,/OMS: 1 free bottle → 2 free bottles/);assert.match(t,/Changes 2 SKUs: 250ML ORANGE, 250ML LEMON/);
  await h.click(".erp-dlg-ok");await h.f.waitForFunction(()=>/2 free/.test(document.querySelector('[data-f="oms"] .spw').textContent));
  assert.deepEqual((await h.writes())[0].a.p_terms.map(x=>[x.field,x.mode,x.value]),[["oms","bottles",2]]);
  await h.p.waitForTimeout(300); // the question fades out
  // other OMS type: the number has to be typed again
  await h.click('[data-m="cash"]');assert.equal(await h.f.locator("#sp_oms").inputValue(),"");
  await h.click("#spSave");assert.match(await h.text(dlg),/Enter a number for OMS/);await h.close();
});

test("ROI and QPS only where used: 0 switches ROI off for this pack; a future date changes nothing today",{skip},async()=>{
  const h=await open("w1");
  await h.set("#sp_roi","0");await h.set("#sp_qps","3");await h.set("#sp_qps_from",plus(2));await h.set("#sp_qps_to",plus(5));
  await h.click("#spSave");const t=await h.text(dlg);
  assert.match(t,/QPS: ₹0 → ₹3 from .* to /);assert.match(t,/ROI: none → ₹0/);assert.doesNotMatch(t,/Landing today: ₹90\.00 → /);assert.match(t,/when every change is on: ₹87\.00/);
  await h.click(".erp-dlg-ok");await h.f.waitForFunction(()=>/no ROI/.test(document.querySelector('[data-f="roi"] .spw b').textContent));
  assert.match(await h.text("#spSum"),/₹90\.00/);
  assert.deepEqual(await h.p.evaluate(()=>[__T.lwb_rate_packs[1].roi,__T.lwb_rate_packs[0].qps]),[null,0]);await h.close();
});

test("Update SKU saves typed price changes too, and stops when the question is refused",{skip},async()=>{
  const h=await open("w1");await h.set("#sp_mepd","2");
  await h.click("#saveBtn");assert.match(await h.text(dlg),/MEPD: 0% → 2%/);await h.click(".erp-dlg-no");await h.p.waitForTimeout(300);assert.deepEqual(await h.writes(),[]);
  await h.click("#saveBtn");await h.f.waitForSelector(dlg);await h.click(".erp-dlg-ok");await h.p.waitForFunction(()=>document.getElementById("emb").hidden);
  assert.deepEqual((await h.writes()).map(c=>c.rpc||c.table+" "+c.op),["lwb_pack_terms_save","sku_master update"]);await h.close();
});

test("a running category MEPD scheme is used in the landing and said on the row",{skip},async()=>{
  const h=await open("w1",{edit:T=>T.lwb_mepd_schemes.push({id:"m",categories:["WATER"],mepd_pct:3,valid_from:plus(-1),valid_to:plus(3),created_at:"2026-12-01"})});
  assert.match(await h.text("#spSum"),/₹87\.00/);assert.match(await h.text('[data-f="mepd"]'),/category scheme 3% till .* wins/);await h.close();
});

test("selling rates open the rates popup on top and save from there",{skip},async()=>{
  const h=await open("w1");await h.click("#spRates");await h.f.waitForSelector(".lsc-panel .lsg-row");assert.match(await h.text(".lsc-panel header"),/1L WATER/);
  assert.ok(await h.f.locator(".lsc-panel").isVisible());await h.click(".lsc-panel .lsc-close");assert.equal(await h.f.locator(".lsc-panel").count(),0);assert.deepEqual(await h.writes(),[]);assert.ok(await h.f.locator("#spForm").isVisible());
  await h.click("#spRates");await h.f.waitForSelector(".lsc-panel .lsg-row");await h.set('[data-lsg-r="1"]',"97");await h.click(".lsc-panel .lsc-apply");await h.f.waitForSelector(".lsc-sheet");assert.ok(await h.f.locator(".lsc-sheet").isVisible());
  await h.click(".lsc-sheet .lsc-apply");await h.f.waitForFunction(()=>!document.querySelector(".lsc-panel"));
  assert.deepEqual((await h.calls()).filter(c=>c.rpc==="lwb_listing_rates_save").map(c=>c.a),[{p_pack:"P1",p_rates:[{code:"s8",old:94,rate:97}],p_roi:null}]);
  await h.f.waitForFunction(()=>/A ₹97/.test(document.querySelector("#spSell").innerText));assert.deepEqual(h.errs,[]);await h.close();
});

test("no rate pack = a note; a new SKU has no such tab; no sideways scroll on a phone",{skip},async()=>{
  const n=await open("n1");assert.match(await n.text("#spSkuPrice"),/not in a rate pack yet/);await n.close();
  const w=await open(null);assert.doesNotMatch(await w.text(".fkf-tabs"),/Price & Scheme/);await w.close();
  const p=await open("a1",{ctx:{viewport:{width:375,height:760}}});await p.click("#spHb");
  assert.deepEqual(await p.f.evaluate(()=>["#spSkuPrice","#spForm","#spHist"].filter(q=>{const e=document.querySelector(q);return e.scrollWidth>e.clientWidth+1})),[]);await p.close();
});

test("pack with ROI: landing after ROI, no switch; Sales Head sees no ROI box",{skip},async()=>{
  const h=await open("w1",{edit:T=>{T.lwb_rate_packs[0].roi=5}});
  assert.match(await h.text(".lroi"),/ROI\s+− ₹5\.00\s+Landing after ROI\s+₹85\.00\s*$/);
  assert.equal(await h.f.locator("#spRoi").count(),0);
  assert.deepEqual(await h.writes(),[]);assert.deepEqual(h.errs,[]);await h.close();
  const m=await open("w1",{edit:T=>{T.user_profiles[0].role="manager"}});
  assert.match(await m.text("#spSum"),/₹90\.00/);assert.equal(await m.f.locator(".lroi,#spRoi").count(),0);assert.doesNotMatch(await m.p.locator("#tbl").innerText(),/With ROI/);await m.close();
});

test("a rate change asks for the grade rates right below; Keep changes none, Change saves only the typed ones",{skip},async()=>{
  const edit=T=>{T.party_rates=[{pack_id:"P1",party:"RAJ TRADERS",rate:93,roi:5,grade:null,diff:0}]};
  let h=await open("w1",{edit});assert.equal(await h.f.locator(".gst").count(),0);
  await h.set("#sp_oms","5");await h.f.waitForSelector(".gst");
  assert.match(await h.text(".gst"),/Change the grade rates too\?[\s\S]*₹90 → ₹95[\s\S]*A\+[\s\S]*₹92/);assert.match(await h.text(".gst"),/1 party has its own rate/);
  assert.equal(await h.f.locator('.gst [data-c="0"]').getAttribute("aria-pressed"),"true");
  await h.click("#spSave");await h.click(".erp-dlg-ok");await h.f.waitForFunction(()=>!document.querySelector(".gst"));
  assert.deepEqual((await h.writes()).map(c=>c.rpc),["lwb_pack_terms_save"]);assert.deepEqual(await h.p.evaluate(()=>__T.lwb_rate_slab_rates.map(x=>x.rate)),[92,94]);assert.deepEqual(h.errs,[]);await h.close();
  h=await open("w1",{edit});await h.set("#sp_oms","5");await h.f.waitForSelector(".gst");await h.click('.gst [data-c="1"]');
  await h.set('.gst [data-g="P1|s7"]',"98");await h.click("#spSave");assert.match(await h.text(dlg),/A\+ ₹92 → ₹98/);await h.click(".erp-dlg-ok");await h.f.waitForFunction(()=>!document.querySelector(".gst"));
  const w=await h.writes();assert.deepEqual(w.map(c=>c.rpc),["lwb_pack_terms_save_grades"]);assert.deepEqual(w[0].a.p_rates,[{pack_id:"P1",code:"s7",rate:98}]);
  assert.deepEqual(await h.p.evaluate(()=>__T.lwb_rate_slab_rates.map(x=>x.rate)),[98,94]);assert.deepEqual(h.errs,[]);await h.close();
});

test("Rate card: a party's old ROI counts only on a pack that has ROI, and its line keeps the table layout",{skip},async()=>{
  const t=tables();t.lwb_rate_packs[1].roi=5;const L=(item,rate,o)=>({item,item_key:item,rate,roi:5,offer_no:o});
  t.rpc={lwb_rate_card_packs:[{pack:"WATER 1L",skus:["1L WATER"]},{pack:"CSD 250ML",skus:["250ML ORANGE","250ML LEMON"]}],lwb_party_rate_last:[L("WATER 1L",93,"O1"),L("CSD 250ML",185,"O2")]};
  const h=await page(b,s.url,t),p=h.p;await p.goto(s.url+"/order-entry.html");await p.waitForFunction(()=>window.openRateCard&&landingBySku);await p.waitForTimeout(1500);
  const r=await p.evaluate(async()=>{const T=window.top.__T;selectedParty={customer_name:"TEST PARTY"};rateSettings=T.lwb_rate_settings[0];
    landingBySku=new Map(T.lwb_rate_pack_skus.map(k=>[k.sku_key,T.lwb_rate_packs.find(z=>z.id===k.pack_id)]));
    offerRates=new Map([["1L WATER",{rate:93,offer_no:"O1",item:"WATER 1L"}],["250ML ORANGE",{rate:185,offer_no:"O2",item:"CSD 250ML"}]]);
    await openRateCard();return [...document.querySelectorAll(".rc-t tbody tr[data-i]")].map(e=>({roi:/ROI/.test(e.innerText),row:getComputedStyle(e).display,full:e.offsetWidth===e.closest("table").offsetWidth}))});
  assert.deepEqual(r,[{roi:false,row:"table-row",full:true},{roi:true,row:"table-row",full:true}]);
  assert.deepEqual(await p.evaluate(()=>[rateCardRoiFor("1L WATER"),rateCardRoiFor("250ML ORANGE")]),[0,5]);await h.close()});

// The pencil (Mohit, 1 Jan 2027): something is always on the screen between the tap and the popup, and it never gets stuck.
for(const [n,w,ht] of [["web",1440,900],["phone",390,844]])test("pencil: Opening stays until the popup shows; Close, slow net and no access: "+n,{skip},async()=>{
  const x=await page(b,s.url,tables(),{serviceWorkers:"block",viewport:{width:w,height:ht},deviceScaleFactor:process.env.SHOTS?2:1}),p=x.p;
  const shot=k=>process.env.SHOTS?p.screenshot({path:process.env.SHOTS+"/"+n+"-"+k+".png"}):null;
  let hold=1500,hit=0;await p.route(/\/sku-master\.html/,async r=>{const q=await r.fetch();let t=await q.text();assert.ok(t.includes("async function loadSkus(){"));hit++;
    t=t.replace("async function loadSkus(){","async function loadSkus(){await new Promise(r=>setTimeout(r,"+hold+"));");await r.fulfill({response:q,body:t})});
  await p.goto(s.url+"/listings.html");await p.waitForFunction(()=>typeof rows!=="undefined"&&rows.length&&document.querySelector("a.fk-ic[data-emb],a[data-emb]:not(#newBtn)"));
  const tap=()=>p.evaluate(()=>{const a=document.querySelector("a.fk-ic[data-emb]");a?a.click():openEmbed(skuUrl(rows[0]))});
  const st=()=>p.evaluate(()=>{const d=document.getElementById("emb").contentDocument,m=d&&d.querySelector(".mp-modal");return {wait:!document.getElementById("wait").hidden,frame:!document.getElementById("emb").hidden,pop:!!m&&!m.hidden}});
  await tap();let gap=0,i=0,z;for(;i<200;i++){z=await st();if(!z.wait&&!z.pop)gap++;if(z.pop&&!z.wait)break;if(i===10)await shot("1-opening");await p.waitForTimeout(40)}
  assert.ok(hit&&i>20,"the popup was held back");assert.equal(gap,0,"never an empty screen");assert.ok(z.pop);await p.waitForTimeout(300);await shot("2-edit");
  await p.evaluate(()=>document.getElementById("emb").contentDocument.querySelector(".mp-cancel").click());await p.waitForFunction(()=>document.getElementById("emb").hidden);
  hold=60000;await tap();await p.waitForTimeout(300);await p.evaluate(()=>embWait(true));await shot("3-slow");
  assert.equal(await p.isVisible("[data-emb-again]"),true);await p.click("[data-emb-close]");assert.deepEqual([(await st()).wait,(await st()).frame],[false,false]);
  await tap();await p.keyboard.press("Escape");assert.equal((await st()).frame,false);
  hold=0;await p.evaluate(()=>{window.__T.user_profiles.forEach(u=>u.active=false)});await tap();
  await p.waitForFunction(()=>document.getElementById("emb").hidden);assert.match(await p.textContent(".erp-toasts"),/login is not active/);
  assert.deepEqual(x.errs,[]);await x.close();
});
