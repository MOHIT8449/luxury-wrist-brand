// Ctrl K search (erp-cmdk.js, Mohit 17 Dec 2026): Ctrl K opens it, a party shows New order / Payment / Ledger
// only when that login may open those pages, pages are found too, Esc closes. Run: node --test (from this folder).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url);
let chromium;try{({chromium}=require('playwright'))}catch(e){}
const url='file://'+fileURLToPath(new URL('./fixture.html',import.meta.url));
const PARTIES=[{customer_name:'SHREE GANESH TRADERS',area:'Adajan'},{customer_name:'PATEL GENERAL STORE',area:'Vesu'}];

async function page(b,role){
  const p=await b.newPage({viewport:{width:1300,height:800}});
  await p.addInitScript(()=>{localStorage.setItem('sb-qstgwhbgbznxemajtave-auth-token',JSON.stringify({user:{id:'u1'}}))});
  await p.addInitScript(rows=>{window.supabase={createClient:()=>({from:t=>{const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>Promise.resolve({data:t==='lwb_customer_master'?rows:[]})};return q},auth:{getSession:async()=>({data:{session:null}})},rpc:async()=>({data:null})})}},PARTIES);
  await p.route(/supabase\.co/,r=>r.abort());
  await p.goto(url+'?role='+role);await p.waitForFunction(()=>window.LWBCmdK);
  return p;
}
const texts=p=>p.$$eval('.lwb-ck a.it .t',a=>a.map(x=>x.textContent));

test('ctrl k: party actions by role, pages, esc',{skip:!chromium&&'playwright not installed'},async()=>{
  const b=await chromium.launch();
  try{
    const p=await page(b,'admin');
    await p.keyboard.press('Control+k');
    assert.ok(await p.isVisible('.lwb-ck .bx'),'opens on Ctrl K');
    await p.keyboard.type('shree');await p.waitForTimeout(300);
    let t=await texts(p);
    assert.ok(t.includes('SHREE GANESH TRADERS'),'party found');
    assert.ok(t.some(x=>/New order for SHREE GANESH TRADERS/.test(x)),'new order');
    assert.ok(t.some(x=>/Receive payment from SHREE/.test(x)),'payment for admin');
    assert.ok(t.some(x=>/Ledger · SHREE/.test(x)),'ledger');
    const href=await p.$eval('.lwb-ck a.it.ac',a=>a.getAttribute('href'));
    assert.equal(href,'order-entry.html?party=SHREE%20GANESH%20TRADERS');
    await p.fill('.lwb-ck input','ledger');await p.waitForTimeout(200);
    t=await texts(p);assert.ok(t.includes('Ledger & Outstanding'),'pages found: '+t.join('|'));
    await p.keyboard.press('Escape');
    assert.ok(!(await p.isVisible('.lwb-ck .bx')),'Esc closes');
    await p.close();

    const s=await page(b,'sales');
    await s.keyboard.press('Control+k');await s.fill('.lwb-ck input','shree');await s.waitForTimeout(300);
    t=await texts(s);
    assert.ok(t.some(x=>/New order for SHREE/.test(x)),'salesman: new order '+t.join('|'));
    assert.ok(!t.some(x=>/Receive payment/.test(x)),'salesman: no payment');
    await s.close();
    // database not reachable: no endless loading, pages still found
    const n=await b.newPage();await n.route(/supabase\.co/,r=>r.abort());
    await n.goto(url+'?role=admin');await n.waitForFunction(()=>window.LWBCmdK);
    await n.keyboard.press('Control+k');await n.keyboard.type('khata');await n.waitForTimeout(400);
    assert.ok((await texts(n)).includes('Ledger & Outstanding'),'offline: pages still found');
    await n.close();
  }finally{await b.close()}
});

// ICICI-style category tiles (Mohit, 18 Dec 2026): empty box = category chips + round tiles, only pages this
// login may open; a chip shows one category; typing finds tiles; party search stays as before.
const tiles=p=>p.$$eval('.lwb-ck a.it.tl .t',a=>a.map(x=>x.textContent));
test('ctrl k: category tiles by role, chips, typing',{skip:!chromium&&'playwright not installed'},async()=>{
  const b=await chromium.launch();
  try{
    const p=await page(b,'admin');
    await p.keyboard.press('Control+k');await p.waitForTimeout(200);
    const chips=await p.$$eval('.lwb-ck .cats button',a=>a.map(x=>x.textContent));
    for(const c of ['All','Sales','Payments','Accounts','Stock','Purchase','Masters','Admin'])assert.ok(chips.includes(c),'chip '+c+': '+chips.join('|'));
    let t=await tiles(p);
    for(const x of ['New PO','Receive payment','Party ledger','Outstanding','Cash in','Bills to make','Stock now'])assert.ok(t.includes(x),'admin tile '+x);
    await p.click('.lwb-ck .cats button[data-c="pay"]');await p.waitForTimeout(100);
    t=await tiles(p);
    assert.ok(t.includes('Cash in')&&t.includes('Cheques'),'payments: '+t.join('|'));
    assert.ok(!t.includes('New PO')&&!t.includes('Stock now'),'only payments');
    assert.equal(await p.$eval('.lwb-ck a.it.tl[title^="Cheques"]',a=>a.getAttribute('href')),'accounts-dashboard.html?tab=cheques');
    await p.fill('.lwb-ck input','ledger');await p.waitForTimeout(200);
    await p.click('.lwb-ck .cats button[data-c="all"]');await p.waitForTimeout(100);
    t=await tiles(p);
    for(const x of ['Party ledger','Staff ledger','Vehicle ledger','Pallet ledger'])assert.ok(t.includes(x),'ledger tile '+x+': '+t.join('|'));
    await p.fill('.lwb-ck input','shree');await p.waitForTimeout(300);
    assert.ok((await texts(p)).some(x=>/Ledger · SHREE/.test(x)),'party search still works');
    await p.close();

    const c=await page(b,'cashier');
    await c.keyboard.press('Control+k');await c.waitForTimeout(200);
    t=await tiles(c);
    assert.ok(t.includes('Cash in')&&t.includes('Cash day book'),'cashier: cash tiles '+t.join('|'));
    assert.ok(!t.includes('New PO')&&!t.includes('Manage users')&&!t.includes('New purchase'),'cashier: no PO / admin / purchase');
    await c.close();

    const s=await page(b,'sales');
    await s.keyboard.press('Control+k');await s.waitForTimeout(200);
    t=await tiles(s);
    assert.ok(t.includes('New PO')&&t.includes('My orders'),'salesman: '+t.join('|'));
    assert.ok(!t.includes('Cash in')&&!t.includes('Bills to make')&&!t.includes('Manage users'),'salesman: no cash / bills / admin');
    await s.close();
  }finally{await b.close()}
});
