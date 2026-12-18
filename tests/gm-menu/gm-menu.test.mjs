// Godown Manager tile menu (Mohit, 18 Dec 2026, "screen 6"): on a phone, More / ☰ opens big tiles in groups;
// Salesman got the same tiles (18 Dec 2026); other roles keep the old side menu. Run: npm install && node --test (from this folder).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url);
let chromium;try{({chromium}=require('playwright'))}catch(e){}
const url='file://'+fileURLToPath(new URL('./fixture.html',import.meta.url));
const launch=()=>chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{});

test('godown manager + salesman tiles',{skip:!chromium&&'playwright not installed'},async()=>{
  const b=await launch();
  try{
    const p=await b.newPage({viewport:{width:390,height:844}});
    await p.route(/supabase\.co/,r=>r.abort());
    await p.goto(url+'?role=warehouse');await p.waitForTimeout(400);
    const nav=await p.$$eval('.erp-bnav a span:last-child',a=>a.map(x=>x.textContent));
    assert.deepEqual(nav,['Today','Loading','Inward','Stock','More']);
    await p.click('.erp-bnav a.menu');
    assert.ok(await p.isVisible('.gm-sheet'),'More opens tiles');
    const groups=await p.$$eval('.gm-g',a=>a.map(x=>x.textContent));
    assert.deepEqual(groups.slice(0,4),['Daily work','Stock','People & vehicles','Me']);
    const tiles=await p.$$eval('.gm-tile b',a=>a.map(x=>x.textContent));
    for(const t of ['Loading','Purchase inward','Gate Pass','Returns','Stock now','Night audit','Daily labour','My tasks'])assert.ok(tiles.includes(t),t);
    assert.ok(tiles.includes('Add return'),'Add return (no bill) tile');
    assert.ok(await p.evaluate(()=>{const h=ERPGmTilesHtml('warehouse','dashboard.html',{'loading-dispatch.html':{n:3,s:'1 loading'}},['dashboard.html']);return h.includes('gm-n')&&h.includes('>3<')&&!h.includes('>Today<')}),'dashboard tiles: number badge, no Today tile');
    for(const t of ['PO / Sales','New PO / Sales Order','Party Ledger'])assert.ok(!tiles.includes(t),'no '+t);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no side scroll');
    await p.click('.gm-x');assert.equal(await p.$('.gm-sheet'),null,'closes');
    await p.click('.erp-burger');assert.ok(await p.isVisible('.gm-sheet'),'☰ opens tiles too');
    await p.click('.gm-full');assert.ok(await p.evaluate(()=>document.body.classList.contains('side-open')),'Full list = old side menu');
    const s=await b.newPage({viewport:{width:390,height:844}});await s.route(/supabase\.co/,r=>r.abort());
    await s.goto(url+'?role=sales');await s.waitForTimeout(400);
    const sn=await s.$$eval('.erp-bnav a span:last-child',a=>a.map(x=>x.textContent));
    assert.equal(sn[sn.length-1],'More','salesman: More');
    await s.click('.erp-bnav a.menu');
    assert.ok(await s.isVisible('.gm-sheet'),'salesman: More opens tiles');
    assert.deepEqual(await s.$$eval('.gm-g',a=>a.map(x=>x.textContent)).then(g=>g.slice(0,3)),['Daily work','My parties','Me']);
    const st=await s.$$eval('.gm-tile b',a=>a.map(x=>x.textContent));
    for(const t of ['New order','My orders','Market stock','My parties','Call list','My target','My tasks'])assert.ok(st.includes(t),'salesman '+t);
    for(const t of ['Loading','Stock now','PO / Sales','Ledger & Outstanding'])assert.ok(!st.includes(t),'salesman no '+t);
    assert.equal(await s.textContent('.gm-head small'),'Salesman');
    assert.ok(await s.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'salesman no side scroll');
    const m=await b.newPage({viewport:{width:390,height:844}});await m.route(/supabase\.co/,r=>r.abort());
    await m.goto(url+'?role=manager');await m.waitForTimeout(400);
    await m.click('.erp-bnav a.menu');
    assert.equal(await m.$('.gm-sheet'),null,'Sales Head keeps the side menu');
  }finally{await b.close()}
});
