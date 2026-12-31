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
  const out=k=>p.textContent('[data-lsc-out="'+k+'"]');
  assert.equal(await out('landing'),'₹90.00');assert.equal(await out('listRate'),'₹85.00');
  assert.match(await p.textContent('.lsc-panel .lsc-error'),/below the landing/);
  await p.fill('[data-lsc-field="wpl"]','4');await p.fill('[data-lsc-field="margin"]','6');
  assert.equal(await out('landing'),'₹86.00');assert.equal(await out('listRate'),'₹92.00');await p.waitForTimeout(200);await shot('1-calculator');
  await p.click('.lsc-panel .lsc-apply');await p.waitForSelector('.lsc-sheet .gst');
  await p.click('.lsc-sheet [data-c="1"]');await p.fill('.lsc-sheet [data-g="P1|s7"]','0');await p.click('.lsc-sheet .lsc-apply');
  assert.match(await p.textContent('.lsc-sheet .lsc-error'),/above 0/);
  await p.fill('.lsc-sheet [data-g="P1|s7"]','90');assert.equal(await p.textContent('.lsc-sheet .lsc-error'),'');await shot('2-grade-rates');
  const over=await p.evaluate(()=>{const r=document.querySelector('.lsc-sheet').getBoundingClientRect(),q=document.querySelector('.lsc-sheet-body');return [document.documentElement.scrollWidth-innerWidth,r.left<0||r.right>innerWidth||r.bottom>innerHeight+1,q.scrollWidth-q.clientWidth]});
  assert.deepEqual(over,[0,false,0]);
  await p.click('.lsc-sheet .lsc-apply');await p.waitForSelector('.lsc-panel',{state:'detached'});
  const c=(await x.calls()).filter(z=>z.table||z.rpc);assert.deepEqual(x.errs,[]);
  const a=await p.evaluate(()=>window.__applied);assert.equal(a.p_expected_rate,92);assert.deepEqual(a.p_rates,[{code:'s7',rate:90}]);assert.equal(a.p_values.wpl,4);
  await x.close()});
