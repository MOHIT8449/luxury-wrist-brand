// erp-net.js in a real browser: red strip when the database cannot be reached, amber on 503,
// green "back online" after "Check again", typed text kept (no reload). Run: node --test (from this folder).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url);
let chromium;try{({chromium}=require('playwright'))}catch(e){}
const url='file://'+fileURLToPath(new URL('./fixture.html',import.meta.url));
const SB='https://qstgwhbgbznxemajtave.supabase.co';

test('no internet strip, server busy, back online',{skip:!chromium&&'playwright not installed'},async()=>{
  const b=await chromium.launch();const p=await b.newPage();
  let mode='down';
  await p.route(SB+'/**',r=>mode==='down'?r.abort('internetdisconnected'):mode==='busy'?r.fulfill({status:503,body:'busy'}):r.fulfill({status:200,body:'{}',headers:{'access-control-allow-origin':'*'}}));
  try{
    await p.goto(url);
    assert.equal(await p.locator('.lwb-net').count(),0,'no strip while nothing failed');
    await p.fill('#party','SHREE TRADERS');
    // a database call that cannot get through
    await p.evaluate(u=>fetch(u+'/rest/v1/x').catch(()=>{}),SB);
    await p.waitForSelector('.lwb-net.net:not([hidden])');
    assert.match(await p.textContent('.lwb-net'),/इंटरनेट नहीं है/);
    assert.equal(await p.evaluate(()=>LWBNet.state()),'net');
    assert.ok(await p.locator('.lwb-net').evaluate(e=>e.classList.contains('under')),'sits under the top bar');
    // other sites' failures are not ours
    // Check again while still down: stays red
    await p.click('.lwb-net button');await p.waitForTimeout(200);
    assert.equal(await p.evaluate(()=>LWBNet.state()),'net');
    // server busy
    mode='busy';await p.evaluate(()=>LWBNet.check());
    // a check that reaches the server but gets 503 shows "server busy"
    assert.equal(await p.evaluate(()=>LWBNet.state()),'server');
    assert.ok(await p.locator('.lwb-net').evaluate(e=>e.classList.contains('server')));
    // back online
    mode='up';await p.click('.lwb-net button');
    await p.waitForSelector('.lwb-net.ok');
    assert.match(await p.textContent('.lwb-net'),/नेट वापस आ गया/);
    assert.equal(await p.inputValue('#party'),'SHREE TRADERS','typed text kept, page not reloaded');
    // an aborted call (page cancels its own search) never shows the strip
    await p.evaluate(()=>{document.querySelector('.lwb-net').hidden=true});
    mode='down';
    await p.evaluate(u=>{const c=new AbortController();const x=fetch(u+'/rest/v1/y',{signal:c.signal}).catch(()=>{});c.abort();return x},SB);
    await p.waitForTimeout(150);
    assert.equal(await p.evaluate(()=>LWBNet.state()),'ok','abort is not a net error');
    // browser goes offline
    await p.context().setOffline(true);await p.waitForSelector('.lwb-net.net:not([hidden])');
    await p.context().setOffline(false);
  }finally{await b.close()}
});
