// All Listings > Party rate on the real page: pick a party, type rates, save, and the two images. Rates and names are made up. SHOTS=folder for screenshots.
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {serve,page,chromium} from '../sku-price-scheme/harness.mjs';
import {tables,today,plus} from '../sku-price-scheme/data.mjs';
const skip=!chromium,s=await serve(),b=skip?null:await chromium.launch();after(async()=>{if(b)await b.close();s.close()});
const offer=x=>({id:5,offer_no:'RO-OLD-01',offer_type:'CONTINUOUS',valid_from:plus(-9),valid_to:null,offer_date:plus(-9),state:'RUNNING',by:'TEST HEAD',mine:false,lines:[{item:'CSD 250ML',rate:180,roi:null}],...x});
const T=()=>{const t=tables();
  Object.assign(t.lwb_rate_packs[0],{wpl:2,qps:1,roi:4});t.lwb_rate_packs.forEach(p=>{p.wpl=p.wpl||0});   // WATER: 100 - 10 - 1 - 2 = 87, ROI 4
  t.lwb_customer_master=[{customer_name:'ALPHA TEST STORE',customer_code:'T1',rate_slab_code:'s8',is_active:true},{customer_name:'BETA TEST MART',customer_code:null,rate_slab_code:null,is_active:true},{customer_name:'ALPHA CLOSED',is_active:false}];
  t.rpc={lwb_party_offer_rates:{can_change:true,rates:[{sku_key:'250ML ORANGE',item:'CSD 250ML',rate:180,offer_no:'RO-OLD-01',offer_type:'CONTINUOUS'}]},lwb_party_focus_today:false,lwb_party_rate_offer_list:[offer()]};return t};
const open=async(t,o)=>{const x=await page(b,s.url,t,o),p=x.p;await p.goto(s.url+'/listings.html');await p.waitForSelector('[data-lsc],[data-lsg]');await p.waitForTimeout(300);return x};
const pick=async(p,q)=>{await p.click('#partyRate');await p.waitForTimeout(100);await p.fill('#ptyP',q);await p.waitForSelector('#ptySug [data-c]');await p.click('#ptySug [data-c]');await p.waitForSelector('.pty-t')};
const R=(p,id)=>p.locator('tr[data-id="'+id+'"]');
const D=(p,id)=>p.locator('tr[data-d="'+id+'"]');
const fits=p=>p.evaluate(()=>{const l=document.getElementById('ptyList'),q=document.querySelector('.pty-box').getBoundingClientRect();return [document.documentElement.scrollWidth>innerWidth,l.scrollWidth>l.clientWidth,q.left<0||q.right>innerWidth||q.bottom>innerHeight+1]});

for(const [n,w,h] of [['web',1440,900],['phone',390,844],['small',360,640]])test('party rate: '+n,{skip},async()=>{
  const x=await open(T(),{viewport:{width:w,height:h},deviceScaleFactor:process.env.SHOTS?2:1}),p=x.p,shot=k=>process.env.SHOTS?p.screenshot({path:process.env.SHOTS+'/pr-'+n+'-'+k+'.png'}):null;
  await shot('0-page');
  await p.click('#partyRate');await p.waitForTimeout(100);await p.fill('#ptyP','alpha');await p.waitForSelector('#ptySug [data-c]');assert.equal(await p.locator('#ptySug [data-c]').count(),1,'a closed party is not listed');
  await p.keyboard.press('Enter');await p.waitForSelector('.pty-t');
  const W=R(p,'P1'),C=R(p,'P2');
  assert.equal(await W.locator('[data-r]').inputValue(),'94');assert.match(await W.innerText(),/Now ₹94 · Grade A/);assert.match(await C.innerText(),/Now ₹180 · Party rate RO-OLD-01/);
  assert.match(await W.innerText(),w>760?/100\s+83\.00/:/GR ₹100\s+Landing ₹83\.00/);assert.equal(await W.locator('[data-m]').inputValue(),'11');
  await D(p,'P1').locator('[data-roi]').click();assert.match(await D(p,'P1').innerText(),/ROI not counted/);assert.match(await W.innerText(),/87\.00/);assert.equal(await W.locator('[data-m]').inputValue(),'7','ROI taken off');
  assert.equal(await D(p,'P2').count(),0);assert.doesNotMatch(await p.innerText('#pty'),/MEPD|Free bottle|QPS|WPL/);
  await W.locator('[data-m]').fill('2');assert.equal(await W.locator('[data-r]').inputValue(),'90','87 + 2 goes up to 90');await W.locator('[data-r]').focus();assert.equal(await W.locator('[data-m]').inputValue(),'3');assert.ok(await W.locator('[data-t]').isChecked());
  await W.locator('[data-r]').fill('95');assert.match(await W.innerText(),/Grade A ₹94 is lower: orders use it/);await W.locator('[data-r]').fill('90');assert.doesNotMatch(await W.innerText(),/is lower/);
  await C.locator('[data-r]').fill('185');assert.deepEqual(await fits(p),[false,false,false]);assert.ok(await p.isHidden('#ptySug'));await p.evaluate(()=>{document.getElementById('ptyList').scrollTop=0});await shot('1-rates');
  // images before saving say so; the party's one has no landing, margin or ROI
  await p.evaluate(()=>{const d=LWBRateImage.label;window.__o=[];LWBRateImage.label=o=>{__o.push(o);return d(o)}});
  await p.click('#ptyImg');await p.waitForSelector('.pty-im img');assert.match(await p.textContent('#ptyMsg'),/Not saved yet/);assert.deepEqual(await fits(p),[false,false,false]);
  assert.deepEqual(await p.evaluate(()=>__o.map(o=>!!o.own)),[false,true]);
  await p.click('#ptySave');await p.waitForFunction(()=>/Saved RO-TEST-01/.test(document.getElementById('ptyMsg').textContent));assert.ok(await p.isHidden('#ptySave'));
  const c=(await x.calls()).filter(z=>z.rpc==='lwb_party_rate_offer_save');assert.equal(c.length,1);
  assert.equal(c[0].a.p.party_name,'ALPHA TEST STORE');assert.equal(c[0].a.p.offer_type,'CONTINUOUS');assert.equal(c[0].a.p.valid_to,null);
  assert.deepEqual(c[0].a.p.lines.map(l=>[l.item,l.rate,l.landing,l.roi,l.grade,l.diff]),[['WATER 1L',90,87,0,'s8',-4],['CSD 250ML',185,c[0].a.p.lines[1].landing,0,null,null]]);
  const im=await p.evaluate(()=>__o.at(-1));assert.equal(im.lines[0].margin,3);assert.ok(im.lines.every(l=>!l.category),'no category lines');assert.deepEqual([im.lines[0].gr,im.lines[0].land,im.lines[0].note],[100,87,'OMS ₹10']);assert.equal(im.lines[1].note,'MEPD 1% · OMS ₹18');
  await shot('2-images');if(w<760){await p.evaluate(()=>{document.querySelector('.pty-im .own').scrollIntoView()});await shot('3-own')}
  if(process.env.SHOTS&&n==='web')for(const k of [0,1])fs.writeFileSync(process.env.SHOTS+'/img-'+k+'.png',Buffer.from((await p.evaluate(k=>document.querySelectorAll('.pty-im img')[k].src,k)).split(',')[1],'base64'));
  const dl=p.waitForEvent('download');await p.click('[data-im="own"][data-a="dl"]');assert.match((await dl).suggestedFilename(),/^Landing ALPHA/);
  assert.equal((await x.calls()).filter(z=>z.rpc==='lwb_rate_quote_save').length,0,'the margin image is not kept as sent');
  const d2=p.waitForEvent('download');await p.click('[data-im="pt"][data-a="dl"]');assert.match((await d2).suggestedFilename(),/^Rate ALPHA/);
  const q=(await x.calls()).filter(z=>z.rpc==='lwb_rate_quote_save');assert.equal(q.length,1);assert.deepEqual(Object.keys(q[0].a.p.lines[0]).sort(),['pack','rate']);
  await p.click('#ptyBack');await p.keyboard.press('Escape');await p.waitForSelector('#pty',{state:'detached'});assert.deepEqual(x.errs,[]);await x.close()});

test('dates, one order, godown only and a failed save',{skip},async()=>{
  const x=await open(T()),p=x.p;await pick(p,'beta');
  assert.match(await R(p,'P1').innerText(),/No rate yet/);await p.click('#ptySave').catch(()=>{});
  await p.selectOption('#ptyG','s7');assert.equal(await R(p,'P1').locator('[data-r]').inputValue(),'92');await R(p,'P1').locator('[data-t]').check();
  await p.selectOption('#ptyTy','DATED');await p.click('#ptySave');assert.match(await p.textContent('#ptyMsg'),/Pick the till date/);
  await p.fill('#ptyTo',plus(5));await p.selectOption('#ptyCh','GODOWN');await p.evaluate(()=>{window.__fail='No access'});await p.click('#ptySave');await p.waitForFunction(()=>/Not saved: No access/.test(document.getElementById('ptyMsg').textContent));
  await p.evaluate(()=>{window.__fail=''});await p.click('#ptySave');await p.waitForSelector('.pty-im img');
  const c=await x.calls(),v=c.filter(z=>z.rpc==='lwb_party_rate_offer_save').at(-1).a.p;assert.deepEqual([v.offer_type,v.valid_from,v.valid_to,v.lines[0].grade,v.lines[0].diff,v.lines[0].roi],['DATED',today,plus(5),'s7',0,4]);
  assert.deepEqual(c.filter(z=>z.rpc==='lwb_party_rate_offer_channel_set').map(z=>z.a),[{p_offer:77,p_channel:'GODOWN'}]);assert.deepEqual(x.errs,[]);await x.close()});

test('rates given before: use again, cancel with a reason; typed rates are not lost by mistake',{skip},async()=>{
  const x=await open(T()),p=x.p;await pick(p,'alpha');await p.click('#ptyOld');await p.waitForSelector('.pty-of article');assert.match(await p.innerText('.pty-of'),/RO-OLD-01[\s\S]*CSD 250ML ₹180/);
  if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/pr-web-4-given.png'});
  await p.click('[data-a="cx"]');await p.fill('.erp-dlg-input','wrong rate');await p.click('.erp-dlg-ok');await p.waitForFunction(()=>/RO-OLD-01 cancelled/.test(document.getElementById('ptyMsg').textContent));
  assert.deepEqual((await x.calls()).filter(z=>z.rpc==='lwb_party_rate_offer_cancel').map(z=>z.a),[{p_id:5,p_note:'WRONG RATE'}]);
  await p.click('[data-a="use"]');assert.ok(await R(p,'P2').locator('[data-t]').isChecked());
  await p.click('#pty [data-x]');await p.waitForSelector('.erp-dlg.show, .erp-dlg-back.show');await p.click('.erp-dlg-no');assert.equal(await p.locator('#pty').count(),1);
  assert.deepEqual(x.errs,[]);await x.close()});

test('Sales Head: no ROI and no cancel of another person\'s rate; Salesman has no button',{skip},async()=>{
  const t=T();t.user_profiles[0].role='manager';let x=await open(t),p=x.p;await pick(p,'alpha');assert.doesNotMatch(await p.innerText('#pty'),/ROI/);assert.equal(await R(p,'P1').locator('[data-m]').inputValue(),'7');
  await p.click('#ptyOld');await p.waitForSelector('.pty-of article');assert.equal(await p.locator('[data-a="cx"]').count(),0);await x.close();
  assert.match(fs.readFileSync(new URL('../../listings.html',import.meta.url),'utf8'),/function openPartyRate\(\)\{\s*if\(!canRates\(\)\)return;/)});

test('the party\'s WhatsApp text has rates only; New PO loads the shared drawing before the Rate card',{skip},async()=>{
  const p=await b.newPage();await p.addScriptTag({path:new URL('../../rate-image.js',import.meta.url).pathname});
  const o={party:'ALPHA',brand:'',date:'31/12/2026',valid:'From 31/12/2026',lines:[{pack:'Water 1L',category:'WATER',rate:90.5,gr:101,land:87.25,margin:3.25,note:''}]};
  assert.equal(await p.evaluate(o=>LWBRateImage.text(o),o),'*ALPHA*\nRate per case · From 31/12/2026\n\n*WATER*\nWATER 1L - ₹90.5\n\n- Luxury Wrist Brand');
  const seen=own=>p.evaluate(([o,own])=>{const f=CanvasRenderingContext2D.prototype.fillText,out=[];CanvasRenderingContext2D.prototype.fillText=function(t){out.push(t)};LWBRateImage.label({...o,own});CanvasRenderingContext2D.prototype.fillText=f;return out.join('|')},[o,own]);
  assert.doesNotMatch(await seen(false),/101|87\.25|3\.25|GR|LANDING|MARGIN/i);assert.doesNotMatch(await seen(true),/internal/i);assert.match(await seen(true),/101\|87\.25\|90\.5\|\+3\.25/);
  // 3 x 5 and 4 x 6 inch at 300 dots, with 1 pack or 40; nothing is drawn below the label
  const size=(own,k)=>p.evaluate(([o,own,k])=>{const f=CanvasRenderingContext2D.prototype.fillText;let low=0;CanvasRenderingContext2D.prototype.fillText=function(t,x,y){low=Math.max(low,y)};const c=LWBRateImage.label({...o,own,lines:Array(k).fill(o.lines[0])});CanvasRenderingContext2D.prototype.fillText=f;return [c.width,c.height,low<c.height/2.5]},[o,own,k]);
  for(const k of [1,40]){assert.deepEqual(await size(false,k),[900,1500,true]);assert.deepEqual(await size(true,k),[1200,1800,true])}await p.close();
  const read=f=>fs.readFileSync(new URL('../../'+f,import.meta.url),'utf8');
  assert.match(read('order-entry.html'),/rate-image\.js[^>]*><\/script><script src="rate-card\.js/);assert.match(read('rate-card.js'),/LWBRateImage\.draw\(o\)[\s\S]*LWBRateImage\.text\(o\)/)});
