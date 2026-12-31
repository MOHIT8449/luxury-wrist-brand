// The real listings.html with made-up rates (harness of sku-price-scheme): calculator, review step, grade rates, screenshots with SHOTS=folder.
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {serve,page,chromium} from '../sku-price-scheme/harness.mjs';
import {tables} from '../sku-price-scheme/data.mjs';
const skip=!chromium,s=await serve(),b=skip?null:await chromium.launch();after(async()=>{if(b)await b.close();s.close()});
const T=()=>{const t=tables();t.lwb_rate_packs.forEach(p=>{p.wpl=0;p.updated_at='2026-12-01T00:00:00Z'});const w=t.lwb_rate_packs[0];w.slab3_rate=85;return t};   // landing 90, list 85: margin -5
for(const [n,w,h] of [['web',1440,900],['phone',390,844],['small',360,640]])test('calculator and grade step: '+n,{skip},async()=>{
  const x=await page(b,s.url,T(),{viewport:{width:w,height:h},deviceScaleFactor:process.env.SHOTS?2:1}),p=x.p;
  const shot=k=>process.env.SHOTS?p.screenshot({path:process.env.SHOTS+'/'+n+'-'+k+'.png'}):null;
  await p.goto(s.url+'/listings.html');await p.waitForSelector('[data-lsc="w1"]');await p.waitForTimeout(400);await p.evaluate(()=>document.querySelector('[data-lsc="w1"]').scrollIntoView({block:'center'}));await p.waitForTimeout(200);
  const bx=await p.locator('[data-lsc="w1"]').boundingBox();await p.mouse.click(bx.x+bx.width/2,bx.y+bx.height/2);
  if(w>760){const q=await p.locator('.lsc-panel').boundingBox();assert.ok(q.x>=bx.x+bx.width,'the popup does not cover its own row\'s rate')}
  const land=()=>p.textContent('[data-lsc-out="withRoi"]');
  assert.equal(await land(),'₹90.00');assert.equal(await p.isDisabled('.lsc-panel .lsc-apply'),true);assert.equal(await p.inputValue('[data-lsc-field="roi"]'),'');
  await p.fill('[data-lsc-field="wpl"]','4');assert.equal(await land(),'₹86.00');assert.equal(await p.textContent('.lsc-panel .lsc-error'),'');assert.doesNotMatch(await p.evaluate(()=>document.body.innerText),/list rate/i);
  await p.fill('[data-lsc-field="roi"]','5');assert.equal(await land(),'₹81.00');assert.match(await p.textContent('[data-lsc-roi]'),/ROI ₹5.00 counted/);await p.fill('[data-lsc-field="roi"]','');assert.equal(await land(),'₹86.00');await p.fill('[data-lsc-field="roi"]','5');
  assert.equal(await p.isVisible('[data-lsc-margin]'),false);await p.click('[data-lsc-trial]');await p.fill('[data-lsc-margin]','6');assert.equal(await p.textContent('[data-lsc-trate]'),'₹87.00');await p.waitForTimeout(200);await shot('1-calculator');
  await p.click('.lsc-panel .lsc-apply');await p.waitForSelector('.lsc-sheet .gst');
  await p.click('.lsc-sheet [data-c="1"]');await p.fill('.lsc-sheet [data-g="P1|s7"]','0');await p.click('.lsc-sheet .lsc-apply');
  assert.match(await p.textContent('.lsc-sheet .lsc-error'),/above 0/);
  await p.fill('.lsc-sheet [data-g="P1|s7"]','90');assert.equal(await p.textContent('.lsc-sheet .lsc-error'),'');await shot('2-grade-rates');
  const over=await p.evaluate(()=>{const r=document.querySelector('.lsc-sheet').getBoundingClientRect(),q=document.querySelector('.lsc-sheet-body');return [document.documentElement.scrollWidth-innerWidth,r.left<0||r.right>innerWidth||r.bottom>innerHeight+1,q.scrollWidth-q.clientWidth]});
  assert.deepEqual(over,[0,false,0]);
  await p.click('.lsc-sheet .lsc-apply');await p.waitForSelector('.lsc-panel',{state:'detached'});
  const c=(await x.calls()).filter(z=>z.table||z.rpc);assert.deepEqual(x.errs,[]);
  const a=await p.evaluate(()=>window.__applied);assert.equal(a.p_expected_rate,85);assert.equal(a.p_values.keep_rate,true);assert.equal(a.p_values.landing,86);assert.equal(a.p_values.margin,-1);assert.deepEqual(a.p_rates,[{code:'s7',rate:90}]);assert.equal(a.p_values.wpl,4);assert.deepEqual([a.p_values.roi,a.p_values.old_roi],[5,0]);   // typed ROI is saved on the pack
  await x.close()});

// Grade rates button beside the calculator: margin or rate of each grade, and the date-wise history.
const G=()=>{const t=T(),row=x=>({name:'WATER 1L',gr:100,oms:10,qps:0,mepd:0,fb:0,land:90,s3:85,s7:92,s8:94,...x});
  t.lwb_rate_slab_roi=[{pack_id:'P1',code:'s7'}];t.lwb_rate_packs[0].roi=5;
  t.lwb_rate_slab_rates.push({pack_id:'P2',code:'s7',rate:180});
  t.lwb_rate_history=[{id:3,created_at:'2026-12-20T06:30:00Z',valid_from:'2026-12-20',created_by:'u1',rows:[row({wpl:0})]},   // newest first, as the page asks for it
    {id:2,created_at:'2026-12-10T06:30:00Z',valid_from:'2026-12-12',created_by:'u1',rows:[row({s7:90,oms:12,land:88})]},{id:1,created_at:'2026-12-01T06:30:00Z',valid_from:null,created_by:'u1',rows:[row({s7:90,oms:12,land:88,s8:null})]}];return t};
for(const [n,w,h] of [['web',1440,900],['laptop',1100,800],['phone',390,844],['small',360,640]])test('grade rates and history: '+n,{skip},async()=>{
  const x=await page(b,s.url,G(),{viewport:{width:w,height:h},deviceScaleFactor:process.env.SHOTS?2:1}),p=x.p;
  const shot=k=>process.env.SHOTS?p.screenshot({path:process.env.SHOTS+'/'+n+'-'+k+'.png'}):null;
  const tap=async sel=>{await p.evaluate(q=>document.querySelector(q).scrollIntoView({block:'center',behavior:'instant'}),sel);await p.waitForTimeout(150);const r=await p.locator(sel).boundingBox();await p.mouse.click(r.x+r.width/2,r.y+r.height/2);return r};
  await p.goto(s.url+'/listings.html');await p.waitForSelector('[data-lsg="w1"]');await p.waitForTimeout(400);await shot('3-buttons');
  // both buttons stay inside the box, apart from each other and off the text
  const fit=await p.evaluate(()=>[...document.querySelectorAll('.lsc-price')].flatMap(d=>{const r=q=>d.querySelector(q).getBoundingClientRect(),a=r('[data-lsc]'),g=r('[data-lsg]'),o=r('.fk-box'),out=[];
    for(const z of [a,g])if(z.left<o.left||z.right>o.right+1||z.top<o.top-1||z.bottom>o.bottom+1)out.push('outside');
    if(a.left<g.right-1&&g.left<a.right-1&&a.top<g.bottom-1&&g.top<a.bottom-1)out.push('overlap');
    for(const t of d.querySelectorAll('.fk-box b,.fk-box small')){const q=document.createRange();q.selectNodeContents(t);for(const k of q.getClientRects())if([a,g].some(z=>k.right>z.left+1&&k.left<z.right&&k.top<z.bottom&&k.bottom>z.top))out.push('text under button: '+t.textContent)}
    return out}));
  assert.deepEqual(fit,[]);
  await tap('[data-lsg="w1"]');await p.waitForSelector('.lsg-row');
  const val=q=>p.inputValue(q),row=i=>p.textContent('[data-lsg-row="'+i+'"] small');
  assert.equal(await val('[data-lsg-r="0"]'),'92');assert.equal(await val('[data-lsg-m="0"]'),'7');   // 92 - 90 + ROI 5
  assert.equal(await val('[data-lsg-m="1"]'),'9');assert.equal(await p.isDisabled('.lsc-panel .lsc-apply'),true);
  await p.fill('[data-lsg-m="0"]','10');assert.equal(await val('[data-lsg-r="0"]'),'95');assert.equal(await row(0),'was ₹92');
  await p.fill('[data-lsg-r="1"]','83');assert.equal(await val('[data-lsg-m="1"]'),'-2');assert.match(await p.textContent('.lsc-panel .lsc-error'),/Below the landing: A\./);
  await p.fill('[data-lsg-r="1"]','0');assert.equal(await p.isDisabled('.lsc-panel .lsc-apply'),true);
  await p.fill('[data-lsg-r="1"]','96');await p.waitForTimeout(200);await shot('4-grades');
  const over=()=>p.evaluate(()=>{const q=document.querySelector('.lsc-panel'),r=q.getBoundingClientRect();return [document.documentElement.scrollWidth-innerWidth>0,r.left<0||r.right>innerWidth+1||r.bottom>innerHeight+1||r.top<0,[...q.querySelectorAll('.lsc-body:not([hidden])')].some(z=>z.scrollWidth>z.clientWidth)]});
  assert.deepEqual(await over(),[false,false,false]);
  await p.click('.lsc-hist');await p.waitForSelector('.lsc-log article');await p.waitForTimeout(150);await shot('5-history');
  const log=await p.$$eval('.lsc-log article',L=>L.map(a=>a.textContent));assert.equal(log.length,3);
  assert.match(log[0],/20 Dec 2026, 12:00 PM.*MOHIT.*Landing₹88→₹90.*A\+₹90→₹92.*OMS₹12→₹10/s);assert.doesNotMatch(log[0],/WPL/);
  assert.match(log[1],/10 Dec 2026.*from 12 Dec 2026.*A—→₹94/s);assert.match(log[2],/First saved rates/);
  assert.deepEqual(await over(),[false,false,false]);
  await p.click('.lsc-hist');assert.equal(await val('[data-lsg-r="0"]'),'95');
  assert.equal(await p.textContent('.lsc-panel .lsc-apply'),'Save 2 rates');await p.click('.lsc-panel .lsc-apply');await p.waitForSelector('.lsc-sheet');await shot('6-confirm');
  assert.match(await p.textContent('.lsc-sheet dl'),/A\+₹92\.?0* → ₹95/);
  await p.click('.lsc-sheet .lsc-cancel');assert.equal(await p.isEnabled('.lsc-panel .lsc-apply'),true);
  if(n==='web'){   // changed by someone else in between: nothing is saved
    await p.evaluate(()=>{window.__T.lwb_rate_slab_rates.find(z=>z.pack_id==='P1'&&z.code==='s7').rate=91});
    await p.click('.lsc-panel .lsc-apply');await p.click('.lsc-sheet .lsc-apply');await p.waitForFunction(()=>/someone else/.test(document.querySelector('.lsc-panel .lsc-error').textContent));
    await p.evaluate(()=>{window.__T.lwb_rate_slab_rates.find(z=>z.pack_id==='P1'&&z.code==='s7').rate=92})}
  await p.click('.lsc-panel .lsc-apply');await p.click('.lsc-sheet .lsc-apply');await p.waitForSelector('.lsc-panel',{state:'detached'});
  const c=(await x.calls()).filter(z=>z.rpc==='lwb_listing_rates_save');assert.equal(c.length,n==='web'?2:1);if(n==='web')c.shift();
  assert.deepEqual(c[0].a,{p_pack:'P1',p_rates:[{code:'s7',old:92,rate:95},{code:'s8',old:94,rate:96}],p_roi:null});
  // free bottle pack: margin -> rate -> the same margin; a grade without a rate stays "Not set"
  await tap('[data-lsg="a1"]');await p.waitForSelector('.lsg-row');assert.equal(await row(1),'Not set');
  const m=await val('[data-lsg-m="0"]');await p.fill('[data-lsg-m="0"]','1');await p.fill('[data-lsg-m="0"]',m);assert.equal(await val('[data-lsg-r="0"]'),'180');assert.equal(await p.isDisabled('.lsc-panel .lsc-apply'),true);
  await tap('[data-lsc="w1"]').catch(()=>{});assert.deepEqual(x.errs,[]);await x.close()});

// Grades only, no list rate (Mohit, 31 Dec 2026); ROI of the pack; free bottles counted at the rate of C; a new pack.
for(const [n,w,h] of [['web',1440,900],['phone',390,844],['small',360,640]])test('grades only, ROI, free bottles at C: '+n,{skip},async()=>{
  const t=G();t.lwb_rate_slabs.push({code:'s1',name:'BELOW 3 TON',kind:'rule',is_base:false,active:true,sort_no:9},{code:'s5',name:'OFF SLAB',kind:'rule',is_base:false,active:false,sort_no:10});t.lwb_rate_slabs.push({code:'s12',name:'C',kind:'grade',is_base:false,active:true,sort_no:4});t.lwb_rate_slab_rates.push({pack_id:'P1',code:'s1',rate:99},{pack_id:'P1',code:'s12',rate:85},{pack_id:'P2',code:'s12',rate:190});
  const x=await page(b,s.url,t,{viewport:{width:w,height:h},deviceScaleFactor:process.env.SHOTS?2:1}),p=x.p;
  const shot=k=>process.env.SHOTS?p.screenshot({path:process.env.SHOTS+'/'+n+'-'+k+'.png'}):null;
  const tap=async sel=>{await p.evaluate(q=>document.querySelector(q).scrollIntoView({block:'center',behavior:'instant'}),sel);await p.waitForTimeout(150);const r=await p.locator(sel).boundingBox();await p.mouse.click(r.x+r.width/2,r.y+r.height/2)};
  await p.goto(s.url+'/listings.html');await p.waitForSelector('[data-lsg="w1"]');await p.waitForTimeout(400);
  assert.equal((await x.calls()).filter(z=>z.rpc==='lwb_pack_limits_sync').length,1);   // landing kept for PO profit, once
  await tap('[data-lsg="w1"]');await p.waitForSelector('.lsg-row');
  assert.deepEqual(await p.$$eval('.lsg-row b',L=>L.map(e=>e.textContent)),['A+','A','C']);assert.equal(await p.inputValue('[data-lsg-m="2"]'),'0');assert.doesNotMatch(await p.evaluate(()=>document.body.innerText),/order size|BELOW 3 TON|list rate/i);
  await p.fill('[data-lsg-m="2"]','13');assert.equal(await p.inputValue('[data-lsg-r="2"]'),'98');   // landing 90, ROI 5
  assert.equal(await p.locator('.lsg-roi').count(),0);assert.deepEqual(await p.$$eval('[data-lsg-m]',L=>L.map(e=>e.value)),['7','9','13']);   // ROI of the pack in every grade, no button
  await p.waitForTimeout(150);await shot('7-grades');
  assert.deepEqual(await p.evaluate(()=>{const q=document.querySelector('.lsc-panel'),r=q.getBoundingClientRect(),z=q.querySelector('.lsc-body:not([hidden])');return [r.left<0||r.right>innerWidth+1||r.bottom>innerHeight+1||r.top<0,z.scrollWidth>z.clientWidth]}),[false,false]);
  await p.click('.lsc-panel .lsc-apply');await p.waitForSelector('.lsc-sheet');assert.match(await p.textContent('.lsc-sheet dl'),/^C₹85\.00 → ₹98\.00$/);
  await p.click('.lsc-sheet .lsc-apply');await p.waitForSelector('.lsc-panel',{state:'detached'});
  assert.deepEqual((await x.calls()).filter(z=>z.rpc==='lwb_listing_rates_save').map(z=>z.a),[{p_pack:'P1',p_rates:[{code:'s12',old:85,rate:98},{code:'s3',old:85,rate:98}],p_roi:null}]);
  // side panel of a SKU: the grades only
  await p.waitForTimeout(300);await p.locator('[data-open="w1"]').first().evaluate(e=>e.click());await p.waitForSelector('#drBox .ls-sl');const side=await p.textContent('#drBox .ls-sl');assert.match(side,/^A\+₹92.*A₹94.*C₹98/);assert.doesNotMatch(await p.textContent('#drBox'),/order size|BELOW 3 TON|LIST RATE|BASE/i);
  assert.match(await p.textContent('#drBox .lroi'),/ROI− ₹5\.00Landing after ROI₹85\.00$/);assert.equal(await p.locator('#drBox input').count(),0);
  await p.locator('[data-open="a1"]').first().evaluate(e=>e.click());await p.waitForFunction(()=>/ORANGE/.test(document.querySelector('#drBox').textContent));assert.doesNotMatch(await p.textContent('#drBox'),/ROI/);   // no ROI typed: the word is not there
  await p.locator('[data-open="w1"]').first().evaluate(e=>e.click());await p.waitForFunction(()=>/1L WATER/.test(document.querySelector('#drBox').textContent));
  await p.locator('#drBox .ls-sl').scrollIntoViewIfNeeded();await p.waitForTimeout(300);await shot('7b-side-panel');await p.keyboard.press('Escape');await p.waitForTimeout(300);
  // free bottle pack: the landing follows the rate of C, not of another grade
  await p.waitForTimeout(300);await tap('[data-lsg="a1"]');await p.waitForSelector('.lsg-row');const l0=await p.textContent('[data-lsg-land]');
  await p.fill('[data-lsg-r="0"]','195');assert.equal(await p.textContent('[data-lsg-land]'),l0);await p.fill('[data-lsg-r="2"]','195');assert.notEqual(await p.textContent('[data-lsg-land]'),l0);assert.ok((await p.textContent('[data-lsg-lwas]')).includes(l0));await p.click('.lsc-panel .lsc-close');
  // new pack for a SKU without one
  assert.equal(await p.locator('#npList').count(),0);
  await p.locator('[data-link="n1"]').first().evaluate(e=>e.click());await p.click('#lkNew');assert.equal(await p.inputValue('#npName'),'NO PACK SKU');
  await p.fill('#npName','Water 1l');await p.fill('#npGr','300');await p.click('#npSave');assert.match(await p.textContent('.lk-err'),/already there/);
  await p.fill('#npName','NEW 500ML');await p.fill('#npGr','');await p.click('#npSave');assert.match(await p.textContent('.lk-err'),/GR/);await p.fill('#npGr','300');await p.fill('#npMrp','20');await p.waitForTimeout(150);await shot('8-new-pack');
  assert.deepEqual(await p.evaluate(()=>{const r=document.querySelector('#lkBox').getBoundingClientRect();return [document.documentElement.scrollWidth>innerWidth,r.left<0||r.right>innerWidth+1||r.bottom>innerHeight+1]}),[false,false]);
  await p.click('#npSave');await p.waitForFunction(()=>document.querySelector('#lk').hidden);
  assert.deepEqual((await x.calls()).filter(z=>z.rpc==='lwb_rate_pack_new').map(z=>z.a),[{p_name:'NEW 500ML',p_case:10,p_gr:300,p_mrp:20,p_list:null,p_sku:'NO PACK SKU'}]);
  await p.waitForSelector('[data-lsg="n1"]');assert.deepEqual(x.errs,[]);await x.close()});
test('Sales Head: rates popup without ROI, no landing calculator',{skip},async()=>{
  const t=G();t.user_profiles[0].role='manager';const x=await page(b,s.url,t),p=x.p;await p.goto(s.url+'/listings.html');await p.waitForSelector('[data-lsg="w1"]');
  assert.equal(await p.locator('[data-lsc]').count(),0);await p.locator('[data-lsg="w1"]').evaluate(e=>e.click());await p.waitForSelector('.lsg-row');
  assert.equal(await p.locator('.lsg-roi,[data-lsg-lroi]').count(),0);assert.deepEqual(x.errs,[]);await x.close()});

// Free bottles: one count, bottle rate less ₹1 (Mohit, 31 Dec 2026).
for(const [n,w,h] of [['web',1440,900],['phone',390,844]])test('free bottle pack: '+n,{skip},async()=>{
  const t=T();Object.assign(t.lwb_rate_packs[1],{gr:496,case_config:28,free_bottle:3,mepd_pct:1,slab3_rate:455});
  const x=await page(b,s.url,t,{viewport:{width:w,height:h},deviceScaleFactor:process.env.SHOTS?2:1}),p=x.p;
  await p.goto(s.url+'/listings.html');await p.waitForSelector('[data-lsc="a1"]');await p.waitForTimeout(400);
  assert.match(await p.textContent('[data-rate="a1"]'),/3 free bottles on 28$/);
  await p.evaluate(()=>document.querySelector('[data-lsc="a1"]').scrollIntoView({block:'center',behavior:'instant'}));await p.waitForTimeout(150);
  const r=await p.locator('[data-lsc="a1"]').boundingBox();await p.mouse.click(r.x+r.width/2,r.y+r.height/2);
  assert.equal(await p.inputValue('[data-lsc-field="oms"]'),'3');assert.equal(await p.textContent('[data-lsc-out="withRoi"]'),'₹442.26');assert.equal(await p.isVisible('[data-lsc-detail]'),false);
  if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/'+n+'-6-short.png'});
  await p.click('[data-lsc-field="oms"]');assert.equal(await p.isVisible('[data-lsc-detail]'),true);await p.fill('[data-lsc-field="oms"]','3.2');
  assert.match(await p.textContent('[data-lsc-detail]'),/496 ÷ 28 − ₹1₹16.71× 3.2 free bottles₹53.49− Our margin on them: [\d.]+ ÷ 28 × 3.2/);
  await p.click('[data-lsc-trial]');await p.fill('[data-lsc-margin]','10');assert.equal(await p.textContent('[data-lsc-trate]'),'₹448.70');assert.equal(await p.textContent('[data-lsc-tland]'),'landing ₹438.70 + margin');
  const over=await p.evaluate(()=>{const q=document.querySelector('.lsc-panel'),r=q.getBoundingClientRect(),z=q.querySelector('.lsc-body:not([hidden])');return [r.left<0||r.right>innerWidth+1||r.top<0||r.bottom>innerHeight+1,z.scrollWidth>z.clientWidth]});assert.deepEqual(over,[false,false]);
  await p.waitForTimeout(150);{const g=await p.locator('[data-lsg="a1"]').boundingBox(),q=await p.locator('.lsc-panel').boundingBox();if(w>760)assert.ok(q.x>=g.x+g.width,'the grade rates button stays visible')}
  if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/'+n+'-7-free-bottles.png'});
  await p.click('.lsc-panel .lsc-apply');await p.waitForSelector('.lsc-sheet');await p.click('.lsc-sheet .lsc-apply');await p.waitForSelector('.lsc-panel',{state:'detached'});
  const a=await p.evaluate(()=>window.__applied);assert.equal(a.p_values.oms,3.2);assert.equal(a.p_values.company,undefined);assert.deepEqual(x.errs,[]);await x.close()});
