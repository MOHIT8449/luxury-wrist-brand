// Calm Dashboard (Mohit, 18 Dec 2026): other people's saves no longer reload the Dashboard every few seconds.
// The Live chip turns into "New · Update"; tapping it updates once. Run: npm install && node --test (from this folder).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url);
let chromium;try{({chromium}=require('playwright'))}catch(e){}
const url='file://'+fileURLToPath(new URL('./dashboard.html',import.meta.url));
const launch=()=>chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{});
const shot=process.env.SHOT_DIR;

test('dashboard waits instead of reloading on other saves',{skip:!chromium&&'playwright not installed'},async()=>{
  const b=await launch();
  try{
    const ctx=await b.newContext({viewport:{width:1280,height:300}});
    await ctx.route(/supabase\.co/,r=>r.abort());
    const p=await ctx.newPage();
    await p.goto(url);await p.waitForSelector('.erp-live',{timeout:5000});
    assert.equal(await p.textContent('.erp-live span'),'Live');
    if(shot)await p.screenshot({path:shot+'/1-live-web.png'});
    // Another user saves orders 5 times (BroadcastChannel = what Realtime delivers).
    for(let i=0;i<5;i++){await p.evaluate(i=>{const c=new BroadcastChannel('lwb-live');c.postMessage({id:'o'+i,from:'other',page:'po.html',t:['orders'],at:Date.now()});c.close()},i);await p.waitForTimeout(300)}
    await p.waitForTimeout(6000);
    assert.equal(await p.evaluate(()=>window.refreshes),0,'no reload while others save');
    assert.equal(await p.textContent('.erp-live span'),'New · Update');
    if(shot)await p.screenshot({path:shot+'/2-new-update-web.png'});
    await p.click('.erp-live');await p.waitForTimeout(400);
    assert.equal(await p.evaluate(()=>window.refreshes),1,'tap = one update');
    if(shot)await p.screenshot({path:shot+'/3-updated-web.png'});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no side scroll');
    // Phone: the chip keeps its words so it can be tapped.
    const m=await (await b.newContext({viewport:{width:390,height:300}})).newPage();
    await m.goto(url);await m.waitForSelector('.erp-live',{timeout:5000});
    await m.evaluate(()=>{const c=new BroadcastChannel('lwb-live');c.postMessage({id:'m1',from:'other',page:'po.html',t:['orders'],at:Date.now()});c.close()});
    await m.waitForTimeout(6000);
    assert.equal(await m.textContent('.erp-live span'),'New · Update');
    assert.equal(await m.evaluate(()=>window.refreshes),0);
    assert.ok(await m.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no side scroll on phone');
    if(shot)await m.screenshot({path:shot+'/4-new-update-phone.png'});
  }finally{await b.close()}
});
