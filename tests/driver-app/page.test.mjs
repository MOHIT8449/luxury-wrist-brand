// driver-trip.html as the driver uses it (phone, fake database, fake road service).
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {serve, open, REPO, fx, slide, A, B} from './harness.mjs';
const {chromium} = createRequire(import.meta.url)('playwright');
let srv, br;
before(async () => { srv = await serve(REPO); br = await chromium.launch(); });
after(async () => { await br.close(); await srv.close(); });
const rpc = (p, n) => p.evaluate(n => __RPC.filter(x => x.n === n).map(x => x.a), n);
const run = (f, o) => open(br, srv.base, f, o);
test('app screens', {concurrency: 4}, async t => {
  const T = [];
  const it = (n, f) => T.push(t.test(n, f));
  for (const [name, size] of [['phone', {}], ['web', {width: 1366, height: 800}]])
    it('full trip on ' + name, async () => {
      const {p, move, errors, ctx} = await run(fx(), size);
      assert.match(await p.innerText('.da-hd'), /0 of 3 delivered/);
      assert.match(await p.innerText('.da-now'), /SHREE GANESH TRADERS/);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
      await p.click('[data-da=drive]'); await p.waitForTimeout(600);
      assert.match(await p.innerText('#navbar'), /turn left/i); assert.match(await p.innerText('#daEta'), /min.*km.*without traffic/s);
      await move(21.2, 72.86);
      assert.match(await p.innerText('#navbar'), /You have reached/); assert.match(await p.innerText('.da-goods'), /COCA-COLA 250 ML\s+30 cases/);
      await p.click('#daSlide', {force: true}); await slide(p, 0.5);
      assert.equal((await rpc(p, 'lwb_driver_submit_delivery')).length, 0, 'a tap or a short slide never delivers');
      await slide(p);
      assert.deepEqual((await rpc(p, 'lwb_driver_submit_delivery')).map(x => x.p_order_id), [A]);
      assert.match(await p.innerText('.da-page'), /Delivered[\s\S]*Next order\s+MAHAVIR STORES/);
      await p.click('.da-page [data-da=drive]'); await move(21.19, 72.81); await slide(p);
      await p.click('.da-page [data-da=drive]'); await p.waitForTimeout(400);
      assert.match(await p.innerText('#fsbar'), /Location not saved yet/);
      await p.click('[data-da=noloc]'); await slide(p);
      assert.match(await p.innerText('.da-page'), /Return to godown/);
      await p.click('.da-page [data-da=drive]'); await move(21.21, 72.899); await p.waitForTimeout(600);
      assert.equal((await rpc(p, 'lwb_dtrip_back')).length, 1);
      assert.match(await p.innerText('.da-today'), /3 of 3 delivered[\s\S]*Back at godown/);
      assert.equal(await p.locator('.da-list svg').count(), 3);
      assert.deepEqual(errors, []); await ctx.close();
    });
  it('driver takes another order first; "Not there yet"; a failed save slides back', async () => {
    const {p, move, ctx, errors} = await run({...fx(), failDeliver: true});
    await p.click(`[data-pick="${B}"]`); await p.waitForTimeout(300);
    assert.match(await p.innerText('.da-now'), /MAHAVIR STORES/);
    await p.click('.da-now [data-da=drive]'); await move(21.19, 72.81);
    await p.click('[data-da=notyet]'); assert.equal(await p.locator('#daSlide').count(), 0);
    await p.click('[data-da=here]'); await slide(p); await p.waitForTimeout(300);
    assert.equal(await p.locator('.da-page').count(), 0); assert.equal(await p.locator('#daSlide.busy').count(), 0);
    assert.deepEqual(errors, []); await ctx.close();
  });
  it('another place: sent by office, chosen shop, closing the godown trip waits for it', async () => {
    const {p, move, ctx, errors} = await run(fx({status: 'RETURNING'}), {at: {lat: 21.15, lng: 72.8}});
    await p.evaluate(() => { __office('Sachin godown', 'Pick up 20 cases', 21.21, 72.899); return load(); }); await p.waitForTimeout(200);
    await p.click('.da-list [data-da=sidego]'); await p.waitForTimeout(500);
    assert.match(await p.innerText('#fsbar'), /Sachin godown/);
    await move(21.21, 72.899);   // this place is at the godown: the trip must stay open till the work is done
    assert.equal((await rpc(p, 'lwb_dtrip_back')).length, 0);
    await move(21.15, 72.8); await p.click('[data-da=here]').catch(() => {}); await slide(p);
    assert.match(await p.innerText('.da-page'), /Work done/);
    await p.click('.da-page [data-da=place]'); await p.fill('#daFind', 'om'); await p.click('[data-da=shopgo]'); await p.waitForTimeout(500);
    assert.match(await p.innerText('#fsbar'), /OM SAI AGENCY/);
    await p.reload(); await p.waitForTimeout(1000);
    assert.ok(await p.evaluate(() => typeof LWBDriverApp === 'object')); assert.deepEqual(errors, []); await ctx.close();
  });
  it('phone back button closes the map; reload on the way opens it again', async () => {
    const {p, ctx, errors} = await run(fx());
    await p.click('[data-da=drive]'); await p.waitForTimeout(300); await p.reload(); await p.waitForTimeout(1200);
    assert.ok(await p.evaluate(() => document.body.classList.contains('tp-fs')), 'map is back after reload');
    await p.goBack(); await p.waitForTimeout(400);
    assert.ok(!await p.evaluate(() => document.body.classList.contains('tp-fs')));
    assert.ok(await p.isVisible('.da-today')); assert.deepEqual(errors, []); await ctx.close();
  });
  it('no location, and the database part not there yet: orders can still be delivered', async () => {
    const {p, ctx, errors} = await run(fx({sideOff: true}), {geo: false});
    await p.click('[data-da=drive]'); await p.waitForTimeout(300);
    assert.match(await p.innerText('#navbar'), /Finding your location/);
    await p.click('[data-da=here]'); await slide(p);
    assert.match(await p.innerText('.da-page'), /Delivered/); assert.equal(await p.locator('.da-page [data-da=place]').count(), 0);
    assert.deepEqual(errors, []); await ctx.close();
  });
  it('load check and gate OTP stay as before', async () => {
    const {p, ctx, errors} = await run(fx({status: 'READY'}));
    assert.ok(await p.isVisible('#otp') && await p.isVisible('#start') && await p.locator('#ldpic').count() === 1);
    assert.equal(await p.locator('.da-today').count(), 0); assert.ok(await p.isVisible('#mapbox'));
    assert.deepEqual(errors, []); await ctx.close();
  });
  it('new Google route service: traffic is used; refused = free service, no error', async () => {
    const g = ok => `function(){window.__n=0;window.google={maps:{importLibrary:async()=>({Route:{computeRoutes:async o=>{window.__n++;window.__o=o;if(!${ok})throw Error("REQUEST_DENIED");
      return {routes:[{durationMillis:900000,staticDurationMillis:600000,path:[],legs:[{steps:[{maneuver:"STRAIGHT",instructions:"Head west",path:[{lat:21.21,lng:72.899},{lat:21.21,lng:72.86}]},{maneuver:"TURN_LEFT",instructions:"Turn left onto Main Road",path:[{lat:21.21,lng:72.86},{lat:21.2,lng:72.86}]}]}]}]}}}})}}}`;
    const a = await run(fx(), {google: g(true)});
    await a.p.click('[data-da=drive]'); await a.p.waitForTimeout(500);
    assert.match(await a.p.innerText('#daEta'), /15 min[\s\S]*Traffic, \+5 min/); assert.match(await a.p.innerText('#navbar'), /turn left[\s\S]*Main Road/i);
    assert.equal(await a.p.evaluate(() => __o.routingPreference), 'TRAFFIC_AWARE'); assert.ok(!a.out.includes('osrm'));
    const b = await run(fx(), {google: g(false)});
    await b.p.click('[data-da=drive]'); await b.p.waitForTimeout(500);
    assert.match(await b.p.innerText('#daEta'), /without traffic/); assert.equal(await b.p.evaluate(() => __n), 1, 'asked once, not again and again');
    assert.deepEqual([...a.errors, ...b.errors], []); await a.ctx.close(); await b.ctx.close();
  });
  it('office: send a driver to another place and take it back', async () => {
    const {p, ctx, errors} = await run(fx({role: 'admin'}), {width: 1366, height: 800});
    await p.waitForTimeout(1500); const ok = p.locator('.lwb-wn-ok'); if (await ok.count()) await ok.click({timeout: 4000}).catch(() => {});
    await p.click('[data-sidesend]'); await p.fill('#sdName', 'Sachin godown'); await p.fill('#sdNote', 'Pick up 20 cases'); await p.click('#sdGo');
    await p.waitForSelector('.da-side'); assert.match(await p.innerText('.da-side'), /sachin godown[\s\S]*not started/i);
    await p.click('[data-sidex]'); await p.waitForTimeout(400); assert.equal(await p.locator('.da-side').count(), 0);
    assert.deepEqual(errors, []); await ctx.close();
  });
  await Promise.all(T);
});
