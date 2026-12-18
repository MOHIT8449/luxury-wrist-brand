// Magic UI Dashboard look (Mohit, 19 Dec 2026): numbers count up but always end on the page's own text,
// a refresh with a new value is kept, and "reduce motion" turns counting off. Run: npm install && node --test
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url);
let chromium;try{({chromium}=require('playwright'))}catch(e){}
const url='file://'+fileURLToPath(new URL('./fixture.html',import.meta.url));
const launch=()=>chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{});
const skip=!chromium&&'playwright not installed';

test('Indian number format kept while counting',{skip},async()=>{
  const b=await launch();try{const p=await b.newPage();await p.goto(url);
    const r=await p.evaluate(()=>{const {parse,fmt}=LWBMagicUI;return [fmt(221786,parse('₹2,21,786')),fmt(1234567.5,parse('1,00.50')),fmt(2.2,parse('₹2.22 L')),fmt(27,parse('27'))]});
    assert.deepEqual(r,['2,21,786','12,34,567.50','2.20','27']);
  }finally{await b.close()}
});

test('numbers count up and end on the exact text',{skip},async()=>{
  const b=await launch();try{const p=await b.newPage({viewport:{width:390,height:700}});await p.goto(url);
    await p.waitForSelector('.lh-t h2');const seen=new Set();
    for(let i=0;i<8;i++){seen.add(await p.textContent('.lh-t h2'));await p.waitForTimeout(60)}
    assert.ok(seen.size>1,'counted up: '+[...seen].join(' | '));
    await p.waitForTimeout(1200);
    assert.equal(await p.textContent('.lh-t h2'),'₹2,21,786 sales');
    assert.equal(await p.textContent('.lh-k b'),'27');
    assert.equal(await p.textContent('.la-hero .big'),'₹2.22 L');
    // Refresh writes a new value mid-count: the page's value wins.
    await p.evaluate(()=>{document.querySelector('.lh-k b').textContent='40'});await p.waitForTimeout(50);
    await p.evaluate(()=>{document.querySelector('.lh-k b').textContent='41'});await p.waitForTimeout(1300);
    assert.equal(await p.textContent('.lh-k b'),'41');
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no side scroll on phone');
  }finally{await b.close()}
});

test('reduce motion: no counting',{skip},async()=>{
  const b=await launch();try{const p=await b.newPage({reducedMotion:'reduce'});await p.goto(url);
    await p.waitForSelector('.lh-t h2');
    for(let i=0;i<5;i++){assert.equal(await p.textContent('.lh-t h2'),'₹2,21,786 sales');await p.waitForTimeout(60)}
    assert.equal(await p.evaluate(()=>document.querySelectorAll('.mu-in').length),0);
  }finally{await b.close()}
});
