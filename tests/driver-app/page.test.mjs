// driver-trip.html as the driver uses it (phone, fake database, fake road service).
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {serve, open, REPO, fx, slide, A, B, NEXT, LOAD, RET} from './harness.mjs';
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
      assert.match(await p.innerText('.da-hd'), /Today/);
      assert.match(await p.innerText('.da-now'), /SHREE GANESH TRADERS[\s\S]*BHATAR, SURAT[\s\S]*₹12,000[\s\S]*COCA-COLA 250 ML\s+30 cases[\s\S]*KINLEY 1 L\s+10 cases/);
      assert.equal(await p.getAttribute('.da-now a[href^=tel]', 'href'), 'tel:9800000001');
      assert.deepEqual(await p.locator('.da-list .da-n').allInnerTexts(), ['1', '2', '3']);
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
      assert.match(await p.innerText('.da-today'), /Total delivery\s+3[\s\S]*Pending delivery\s+0[\s\S]*Back at godown/);
      await p.click('[data-box=done]'); assert.equal(await p.locator('.da-page .da-list svg').count(), 3);
      assert.deepEqual(errors, []); await ctx.close();
    });
  it('driver takes another order first; "Not there yet"; a failed save slides back', async () => {
    const {p, move, ctx, errors} = await run({...fx(), failDeliver: true});
    await p.click('[data-box=pend]'); await p.click(`[data-id="${B}"]`); await p.waitForTimeout(300);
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
    assert.ok(!await p.isVisible('#mapbox'));
    assert.deepEqual(errors, []); await ctx.close();
  });
  it('4 boxes: each opens only its own list; next trip shows party and area only', async () => {
    const {p, ctx, errors} = await run(fx({extra: NEXT, returns: RET}));
    const txt = k => p.innerText(`[data-box=${k}]`);
    assert.match(await txt('done'), /0/); assert.match(await txt('pend'), /3\s+135 cases/); assert.match(await txt('ret'), /1\s+3 cases 6 pcs/); assert.match(await txt('next'), /2\s+3 parties/);
    assert.equal(await p.locator('.da-box').count(), 4); assert.doesNotMatch(await p.innerText('.da-today'), /VARUN/);
    await p.click('[data-box=next]'); const n = await p.innerText('.da-page');
    assert.match(n, /Trip 1: 2 parties\s+1\s+VARUN AGENCY\s+ADAJAN, SURAT/); assert.doesNotMatch(n, /₹|cases|PO-|98000/); assert.equal(await p.locator('.da-page a, .da-page [data-ord]').count(), 0);
    await p.goBack(); await p.waitForTimeout(200); assert.equal(await p.locator('.da-page').count(), 0, 'phone Back closes the list');
    await p.click('[data-box=pend]'); await p.evaluate(() => load()); await p.waitForTimeout(200);
    assert.equal(await p.locator('.da-page .da-card').count(), 3); assert.match(await p.innerText('.da-page'), /MAHAVIR STORES[\s\S]*COCA-COLA[\s\S]*₹19,500[\s\S]*Main Road/);
    await p.click('[data-da=today]'); await p.click('[data-box=ret]'); assert.match(await p.innerText('.da-page'), /COCA-COLA 250 ML Leakage\s+1 case 6 pcs/); assert.doesNotMatch(await p.innerText('.da-page'), /₹/);
    assert.deepEqual(errors, []); await ctx.close();
  });
  it('loading at the godown: only the SKU total', async () => {
    const first = NEXT.map(x => ({...x, stage: 'LOAD'}));
    for (const status of ['NONE', 'READY']) {
      const {p, ctx, errors} = await run(fx({status, extra: status === 'NONE' ? first : [], load: LOAD}));
      const x = await p.innerText('#left'); assert.match(x, /Load in this vehicle\s+159 cases\s+COCA-COLA 250 ML\s+105 cases/); assert.doesNotMatch(x, /VARUN|GANESH|₹|98000/);
      assert.equal(await p.locator('#left a[href^=tel]').count(), 0); assert.deepEqual(errors, []); await ctx.close();
    }
  });
  it('map: speed, Re-centre after zoom or drag, no way out to Google Maps', async () => {
    const {p, move, ctx, errors} = await run(fx());
    await p.click('[data-da=drive]'); await p.waitForTimeout(500);
    const f = () => p.evaluate(() => [follow, map.getZoom()]);
    assert.ok(!await p.isVisible('.da-rec')); assert.deepEqual(await f(), [true, 17]);
    await p.evaluate(() => map.zoomOut(3)); await p.waitForTimeout(600);
    assert.ok(await p.isVisible('.da-rec')); await move(21.2095, 72.8985); assert.equal((await f())[0], false, 'a new location does not pull the map back');
    await p.click('.da-rec'); await p.waitForTimeout(300); assert.ok(!await p.isVisible('.da-rec')); assert.deepEqual(await f(), [true, 17]);
    await p.evaluate(() => { pos.spd = 42.4; pos.at = Date.now(); LWBDriverApp.speed(); }); assert.match(await p.innerText('.da-spd'), /42\s*km\/h/);
    await p.evaluate(() => { pos.at = Date.now() - 15000; LWBDriverApp.speed(); }); assert.match(await p.innerText('.da-spd'), /–/);
    assert.equal(await p.locator('a[href*="google.com/maps"]').count(), 0);
    await p.click('[data-da=close]'); await p.waitForTimeout(300); await p.click('.da-row[data-ord] >> nth=1'); await p.waitForTimeout(300);
    assert.match(await p.innerText('.tp-sheet'), /COCA-COLA 250 ML\s+55 cs\s+₹16,500[\s\S]*Call[\s\S]*Go here next/); assert.equal(await p.locator('.tp-sheet input').count(), 0); assert.equal(await p.getByText('Navigate').count(), 0);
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
  it('goods returned by the party: optional entry after delivery, change it, remove it', async () => {
    const {p, ctx, errors} = await run(fx()), saved = () => p.evaluate(() => __RPC.filter(c => c.n === 'lwb_driver_return_save').map(c => c.a));
    await p.click('[data-box=ret]'); assert.equal(await p.locator('[data-da=retadd]').count(), 0, 'nothing delivered yet'); await p.click('[data-da=today]');
    await p.evaluate(id => client.rpc('lwb_driver_submit_delivery', {p_order_id: id}).then(load), A); await p.waitForTimeout(400);
    await p.click('[data-box=ret]'); await p.click('[data-da=retadd]'); await p.waitForSelector('#rtFind');
    assert.deepEqual(await p.locator('[data-da=retpick]').allInnerTexts(), ['COCA-COLA 250 ML', 'KINLEY 1 L'], 'his own goods first');
    await p.fill('#rtFind', 'thums 750'); assert.equal(await p.locator('[data-da=retpick]').count(), 1); await p.click('[data-da=retpick]');
    await p.fill('#rtCs', '2'); await p.click('[data-da=retline]'); assert.equal(await p.locator('#rtCs').count(), 1, 'reason is asked');
    await p.click('[data-id=EXPIRY]'); assert.equal(await p.inputValue('#rtCs'), '2'); await p.fill('#rtPcs', '30'); await p.click('[data-da=retline]');
    assert.match(await p.innerText('.da-page .da-list'), /THUMS UP 750 ML\s+Expiry\s+3 cases 6 pcs/);
    await p.click('[data-da=retpick] >> nth=1'); await p.click('[data-id=DAMAGE]'); await p.fill('#rtPcs', '4'); await p.click('[data-da=retsave]'); await p.waitForTimeout(500);
    assert.deepEqual(await saved(), [{p_order: A, p_lines: [{sku_name: 'THUMS UP 750 ML', kind: 'EXPIRY', cs: 3, pcs: 6}, {sku_name: 'KINLEY 1 L', kind: 'DAMAGE', cs: 0, pcs: 4}], p_note: null}]);
    assert.match(await p.innerText('.da-page'), /SHREE GANESH TRADERS[\s\S]*THUMS UP 750 ML[\s\S]*Change/); assert.equal(await p.getByText('Add return').count(), 0);
    await p.click('[data-da=retadd]'); await p.waitForSelector('[data-da=retnone]'); assert.equal(await p.locator('[data-da=retdel]').count(), 2);
    await p.click('[data-da=retback]'); await p.goBack(); await p.waitForTimeout(300); assert.equal(await p.locator('.da-page').count(), 0); assert.match(await p.innerText('[data-box=ret]'), /1/);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); assert.deepEqual(errors, []); await ctx.close();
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
