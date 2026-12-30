import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {serve,open,chromium,day} from './harness.mjs';
let s,b;before(async()=>{s=await serve();b=await chromium.launch()});after(async()=>{await b.close();s.close()});
const txt=(p,q)=>p.locator(q).innerText();

test('Google map: people with location on it, vehicle GPS for a driver without login, no OpenStreetMap',async()=>{
  const {p,errors,hits}=await open(b,s.base);
  assert.ok(await p.locator('.gtile').count()>0);assert.equal(await p.locator('#mapNote').isVisible(),false);
  assert.ok(!hits.some(u=>/openstreetmap/.test(u)));
  const tips=(await p.locator('.leaflet-tooltip').allInnerTexts()).join('|');
  assert.match(tips,/RAMESH DRIVER · live/);assert.match(tips,/DINESH \(NO LOGIN\) · vehicle GPS/);assert.doesNotMatch(tips,/SALES PERSON|SURESH DRIVER · vehicle/);
  const box=await p.locator('#map').boundingBox();
  for(const m of await p.locator('.lt-mk:not(.stale)').all()){const r=await m.boundingBox();assert.ok(r.x>=box.x&&r.y>=box.y&&r.x+r.width<=box.x+box.width&&r.y+r.height<=box.y+box.height,'a live person is outside the map')}
  assert.equal(await p.evaluate(()=>map.getSize().x),Math.round(await p.evaluate(()=>document.getElementById('map').clientWidth)),'the map fills its box');
  assert.equal(await p.locator('.lt-card a[href^="https://www.google.com/maps?q=21.196000,72.842000"]').count(),1);
  assert.match(await txt(p,'#side'),/No driver login: phone location is not possible/);
  await p.click('[data-m=traffic]');assert.equal(await p.evaluate(()=>window.__traffic),'TrafficLayer');
  await p.click('[data-m=sat]');assert.equal(await p.evaluate(()=>window.__type),'hybrid');
  await p.locator('.lt-card',{hasText:'DINESH'}).click();
  assert.deepEqual(errors,[]);await p.context().close();
});
test('no Google key: the old map opens and the page says so',async()=>{
  const {p,hits}=await open(b,s.base,{key:false});
  assert.match(await txt(p,'#mapNote'),/Google Maps did not open/);assert.ok(hits.some(u=>/openstreetmap/.test(u)));
  assert.equal(await p.locator('[data-m=traffic]').isVisible(),false);await p.context().close();
});
test('All staff: November rows are Not started, a salesman on the new app is live, and Location off counts him too',async()=>{
  const {p}=await open(b,s.base);await p.click('[data-tab=staff]');
  const card=()=>p.locator('.lt-card',{hasText:'SALES PERSON'}).innerText();
  assert.match(await card(),/Not started[\s\S]*install the new Android app/);assert.doesNotMatch(await card(),/Google Maps/);
  assert.match(await p.locator('.lt-card',{hasText:'MAHESH DRIVER'}).innerText(),/Location off/);
  assert.match(await p.locator('[data-f=off]').innerText(),/1$/);
  // The clock of the row, not of the machine: the page counts staff rows from 24 Dec 2026.
  const set=st=>p.evaluate(st=>{Object.assign(data.people.find(x=>x.name==='SALES PERSON'),{status:st,updated_at:new Date(Math.max(Date.now(),STAFF_SINCE)).toISOString()});render()},st);
  await set('ON');assert.match(await card(),/Live[\s\S]*Google Maps/);
  assert.match((await p.locator('.leaflet-tooltip').allInnerTexts()).join('|'),/SALES PERSON/);
  await set('OFF');assert.match(await card(),/Location off/);assert.match(await p.locator('[data-f=off]').innerText(),/2$/);
  await p.context().close();
});
test('Location record: a day, 7 days, filter, open a day, route of that day; phone has no sideways scroll',async()=>{
  for(const o of [{},{width:390,height:844,mobile:true}]){
    const {p,errors}=await open(b,s.base,o);
    // On a phone the tabs and chips are lines of the one filter button.
    const go=async(sel,name)=>{if(!o.mobile)return p.click(sel);await p.click('.lp-fb');await p.locator('.lp-menu button').filter({has:p.getByText(name,{exact:true})}).click()};
    await go('[data-tab=record]','Location record');await p.waitForSelector('.lt-rr');
    assert.equal(await p.locator('#map').isVisible(),false);
    assert.match(await p.locator('.lt-rr').first().innerText(),/MAHESH DRIVER[\s\S]*Not turned on[\s\S]*No location so far today · turned off on the phone/);
    assert.match(await p.locator('.lt-rr.PART').innerText(),/till 8:40|till 08:40/i);
    assert.equal(await p.locator('.lt-bks .off').count(),1);
    await go('[data-k=d7]','Last 7 days');await p.waitForSelector('.lt-days');
    assert.match(await p.locator('.lt-rr').first().innerText(),/Not turned on 4 days/);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'sideways scroll');
    await p.locator('[data-open="'+day(5)+'"]').first().click();await p.waitForSelector('.lt-rr .erp-badge');
    assert.equal(await p.inputValue('#recDay'),day(5));
    await go('#recFilt [data-k=ON]','On all day');assert.equal(await p.locator('.lt-rr').count(),1);
    await p.click('[data-rt=d1]');await p.waitForTimeout(300);
    assert.equal(await p.locator('#map').isVisible(),true);
    assert.deepEqual(await p.evaluate(()=>window.__rpc.filter(x=>x[0]==='lwb_location_trail').at(-1)[1]),{p_user_id:'d1',p_day:day(5)});
    assert.deepEqual(errors,[]);await p.context().close();
  }
});
