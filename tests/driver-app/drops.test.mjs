// Transport Allocation: 1st, 2nd, 3rd delivery of one trip (fake database). SHOTS=<folder> also saves screenshots.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {serve, REPO} from './harness.mjs';
const {chromium} = createRequire(import.meta.url)('playwright');
const FAKE = await readFile(new URL('../driver-office-ui/fake-supabase.js', import.meta.url), 'utf8');
const id = n => '30000000-0000-4000-8000-00000000000' + n, P = ['SHREE GANESH TRADERS (BHATAR)', 'MAHAVIR STORES (UDHNA)', 'KRISHNA AGENCY (PAL)', 'OM TRADERS (ADAJAN)', 'JAY STORES (ADAJAN)'];
const orders = P.map((c, i) => ({id: id(i + 1), order_no: 'LXY-0080' + (i + 1), customer_name: c, sales_person: 'TEST', order_date: '2026-12-23', status: i < 3 ? 'transport_allocated' : 'approved', total_qty: 40, total_amount: 12000, total_weight: 400}));
const FX = {user: {id: id(9)}, profile: {role: 'admin', active: true, full_name: 'TEST USER'}, tables: {orders,
  dispatch_assignments: orders.slice(0, 3).map(o => ({id: o.id, order_id: o.id, vehicle_no: 'GJ05AB1234', driver_name: 'TEST DRIVER', driver_mobile: '9800000001', loading_person: 'G', trip_id: 5, drop_no: null}))},
  rpc: {lwb_trip_of_orders: {data: orders.slice(0, 3).map(o => ({order_id: o.id, trip_id: 5, trip_no: 'T-2312-01', kind: 'OWN', pos: 3}))}, lwb_trip_drops_set: {data: 3}}};
test('delivery order of a trip', async t => {
  const srv = await serve(REPO), br = await chromium.launch();
  try { await Promise.all([['phone', {width: 390, height: 844}], ['web', {width: 1366, height: 800}]].map(([k, viewport]) => t.test(k, async () => {
    const ctx = await br.newContext({viewport, deviceScaleFactor: 2, isMobile: k === 'phone'}), errors = [];
    await ctx.addInitScript(() => { localStorage.setItem('lwbTaTab', 'assigned'); localStorage.setItem('lwbTaView', 'list'); });
    await ctx.route('**/*', async r => { const q = new URL(r.request().url()); if (q.hostname !== '127.0.0.1') return r.abort();
      if (q.pathname.startsWith('/vendor/supabase-js')) return r.fulfill({contentType: 'text/javascript', body: `window.__FX=${JSON.stringify(FX)};\n${FAKE}`}); return r.continue(); });
    const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message)); p.setDefaultTimeout(8000);
    await p.goto(srv.base + 'transport-allocation.html'); await p.waitForSelector('[data-dropopen]'); await p.waitForTimeout(1500);
    const ok = p.locator('.lwb-wn-ok'); if (await ok.count()) await ok.click({timeout: 3000}).catch(() => {});
    const shot = n => process.env.SHOTS ? p.screenshot({path: `${process.env.SHOTS}/${n}-${k}.png`}) : 0;
    await p.click('[data-dropopen]'); assert.match(await p.innerText('.dro'), /nearest party first/);
    await p.click('.dro [data-i="2"][data-drop="-1"]'); assert.match(await p.innerText('.dro'), /1 is delivered first[\s\S]*1[\s\S]*GANESH[\s\S]*2[\s\S]*KRISHNA[\s\S]*3[\s\S]*MAHAVIR/); await shot('8-delivery-order');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
    await p.click('[data-s]'); await p.waitForTimeout(400);
    assert.deepEqual(await p.evaluate(() => __CALLS.filter(c => c.name === 'lwb_trip_drops_set').map(c => c.params.p_orders)), [[id(1), id(3), id(2)]]);
    await p.evaluate(a => openOrders(a), [id(4), id(5)]);
    assert.match(await p.innerText('#poList'), /nearest party first/); await p.click('#poList [data-i="1"][data-drop="-1"]');
    assert.match(await p.innerText('#poList'), /1[\s\S]*JAY[\s\S]*2[\s\S]*OM/); assert.deepEqual(await p.evaluate(() => targets.map(x => x.customer_name[0])), ['J', 'O']); await shot('9-one-trip');
    assert.deepEqual(errors, []); await ctx.close();
  }))); } finally { await br.close(); await srv.close(); }
});
