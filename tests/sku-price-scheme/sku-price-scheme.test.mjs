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
  assert.match(await h.text("#spSell"),/List ₹95\s+A\+ ₹92\s+A ₹94/);
  assert.deepEqual(await h.writes(),[]);assert.deepEqual(h.errs,[]);await h.close();
});

test("only the changed field is saved, after a question; the list behind shows it; grade rates stay",{skip},async()=>{
  const h=await open("w1");
  await h.set("#sp_oms","12");await h.set("#sp_gr","101");await h.set("#sp_gr","100"); // typed back = not a change
  assert.match(await h.text("#spSave"),/Save 1 change/);
  await h.click("#spSave");const t=await h.text(dlg);
  assert.match(t,/OMS: ₹10 → ₹12 from/);assert.match(t,/Landing today: ₹90\.00 → ₹88\.00/);assert.match(t,/Changes 1 SKU: 1L WATER/);assert.match(t,/grade rates stay the same/);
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

test("selling rates open the Update rate popup on top",{skip},async()=>{
  const h=await open("w1");await h.click("#spRates");
  let r;for(let i=0;i<100&&!(r=h.p.frames().find(x=>/rates/.test(x.url())));i++)await h.p.waitForTimeout(50);
  await r.waitForSelector(".rt-back");assert.match(await r.locator(".rt-back h3").innerText(),/WATER 1L/);
  await r.locator(".rt-back header [data-x]").evaluate(e=>e.click());await h.f.waitForFunction(()=>!document.querySelector(".spi-fr"));
  assert.deepEqual(await h.writes(),[]);assert.ok(await h.f.locator("#spForm").isVisible());await h.close();
});

test("no rate pack = a note; a new SKU has no such tab; no sideways scroll on a phone",{skip},async()=>{
  const n=await open("n1");assert.match(await n.text("#spSkuPrice"),/not in a rate pack yet/);await n.close();
  const w=await open(null);assert.doesNotMatch(await w.text(".fkf-tabs"),/Price & Scheme/);await w.close();
  const p=await open("a1",{ctx:{viewport:{width:375,height:760}}});await p.click("#spHb");
  assert.deepEqual(await p.f.evaluate(()=>["#spSkuPrice","#spForm","#spHist"].filter(q=>{const e=document.querySelector(q);return e.scrollWidth>e.clientWidth+1})),[]);await p.close();
});

test("With ROI switch: both landings and what ROI saves; Sales Head sees no With ROI",{skip},async()=>{
  const h=await open("w1",{edit:T=>{T.lwb_rate_packs[0].roi=5}});
  assert.match(await h.text(".lroi"),/Without ROI\s+₹90[\s\S]*With ROI\s+₹85[\s\S]*ROI saves\s+₹5/);
  assert.equal(await h.f.locator("#spRoi").isChecked(),false);await h.click("#spRoi");assert.equal(await h.f.locator("#spRoi").isChecked(),true);
  assert.match(await h.text(".lroi .on"),/With ROI\s+₹85/);assert.deepEqual(await h.writes(),[]);assert.deepEqual(h.errs,[]);await h.close();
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

// Rate & Scheme page, on its own
async function ratesPage(o={}){const T=tables();if(o.edit)o.edit(T);const h=await page(b,s.url,T,o.ctx);await h.p.goto(s.url+"/rates.html");await h.p.waitForSelector(o.wait||"#landRoi",{state:"attached"});
  h.w=async()=>(await h.calls()).filter(c=>/lwb_save_rate|lwb_grade_rates_change/.test(c.rpc||"")||/scheme/.test(c.table||""));return h}
test("Rate & Scheme > Landing: without ROI, With ROI columns on a switch; Save asks for the grade rates",{skip},async()=>{
  let h=await ratesPage({edit:T=>{T.lwb_rate_packs[0].roi=5}});const row=()=>h.p.locator("#box tbody tr",{has:h.p.locator('input[value="WATER 1L"]')}).innerText();
  assert.match(await h.p.locator("#box thead").innerText(),/WITH ROI/);assert.match(await row(),/90\.00[\s\S]*5\.00[\s\S]*85\.00/);
  await h.p.locator("#landRoi").evaluate(e=>e.click());assert.doesNotMatch(await h.p.locator("#box thead").innerText(),/ROI/);
  assert.equal(await h.p.locator("#roi").count(),0);
  const gr=()=>h.p.locator("#box tbody tr",{has:h.p.locator('input[value="WATER 1L"]')}).locator('input[data-f="gr"]');
  await gr().evaluate(e=>{e.value="104";e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}))});
  await h.p.locator("#save").evaluate(e=>e.click());await h.p.waitForSelector(".gst");assert.match(await h.p.locator(".gst").innerText(),/WATER 1L[\s\S]*₹90 → ₹94/);
  await h.p.locator(".gs-sheet header [data-x]").evaluate(e=>e.click());await h.p.waitForTimeout(200);assert.deepEqual(await h.w(),[]); // closed = nothing saved
  await h.p.locator("#save").evaluate(e=>e.click());await h.p.locator("#gsSave").evaluate(e=>e.click());await h.p.waitForFunction(()=>(window.__calls||[]).some(c=>/lwb_save_rate/.test(c.rpc||"")));
  assert.deepEqual(h.errs,[]);await h.close();
  h=await ratesPage({edit:T=>{T.user_profiles[0].role="manager"},wait:"#box tbody tr"});assert.doesNotMatch(await h.p.locator("#box").innerText(),/With ROI/i);await h.close();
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
