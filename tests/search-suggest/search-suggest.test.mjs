// Suggestions under every search box (erp-suggest.js, Mohit 16 Dec 2026). Run: node --test (from this folder).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url);
let chromium;try{({chromium}=require('playwright'))}catch(e){}
const url='file://'+fileURLToPath(new URL('./fixture.html',import.meta.url));
const exe=process.env.CHROME_PATH||undefined;
const items=p=>p.$$eval('.lwb-sug li .t',l=>l.map(x=>x.textContent));

test('search box suggestions',{skip:!chromium&&'playwright not installed'},async()=>{
  const b=await chromium.launch({executablePath:exe});
  try{
    const p=await b.newPage();
    await p.goto(url);
    // which boxes get suggestions
    const want=await p.evaluate(()=>["q","dl","name","mod"].map(id=>LWBSearchSuggest.want(document.getElementById(id))));
    assert.deepEqual(want,[true,false,false,false],'search box yes; datalist, plain field, Module Search no');
    // "shree" / "shri" / "श्री" all list every Shree / Shri party, names starting with it first
    for(const q of ["shree","shri","श्री"]){
      await p.fill('#q','');await p.focus('#q');await p.keyboard.type(q);await p.waitForTimeout(150);
      const l=await items(p);
      assert.deepEqual(l.slice().sort(),["Shree Jagdish Stores","Shree Mamta Traders","Shri Krishna Agency"].sort(),q);
    }
    // a word in the middle, any case
    await p.fill('#q','');await p.keyboard.type('JAG');await p.waitForTimeout(150);
    assert.deepEqual(await items(p),["Jagdish Kirana","Shree Jagdish Stores"],'starts-with first');
    // amounts are not suggested
    assert.ok(!(await p.evaluate(()=>[...LWBSearchSuggest._vals.values()].some(v=>/₹/.test(v)))),'no money values');
    // ↓ Enter picks: box filled, page list filtered, list closed, focus stays
    await p.keyboard.press('ArrowDown');await p.keyboard.press('ArrowDown');await p.keyboard.press('Enter');await p.waitForTimeout(100);
    assert.equal(await p.inputValue('#q'),'Shree Jagdish Stores');
    assert.equal(await p.$$eval('#rows tr',r=>r.length),1,'page filtered by the pick');
    assert.equal(await p.$eval('.lwb-sug',e=>e.style.display),'none','closed after pick');
    assert.equal(await p.evaluate(()=>document.activeElement.id),'q');
    // the page's own filter hid rows, but names seen before stay suggested
    await p.fill('#q','');await p.keyboard.type('patel');await p.waitForTimeout(150);
    assert.deepEqual(await items(p),["Patel Traders"]);
    // Esc closes the list only
    await p.keyboard.press('Escape');assert.equal(await p.$eval('.lwb-sug',e=>e.style.display),'none');
    // empty box: recent searches
    await p.fill('#q','');await p.keyboard.type('x');await p.keyboard.press('Backspace');await p.waitForTimeout(150);
    assert.equal((await items(p))[0],'Shree Jagdish Stores','recent pick listed');
    // tap picks too
    await p.keyboard.type('mamta');await p.waitForTimeout(150);
    await p.click('.lwb-sug li');
    assert.equal(await p.inputValue('#q'),'Shree Mamta Traders');
    await p.close();
  }finally{await b.close()}
});
