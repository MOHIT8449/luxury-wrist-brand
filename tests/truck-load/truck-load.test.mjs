// Truck view: Transport Assignment > Assign (tick, vehicle fills, driver, one button) and Loading > In the vehicle. Fake database.
// SHOTS=<folder> also saves screenshots.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {serve, REPO} from '../driver-app/harness.mjs';
const {chromium} = createRequire(import.meta.url)('playwright');
const FAKE = await readFile(new URL('../driver-office-ui/fake-supabase.js', import.meta.url), 'utf8');
const id = n => '30000000-0000-4000-8000-' + String(n).padStart(12, '0'), GM = id(90), now = new Date().toISOString();
const P = [['BANKIYARANI SUPER STORE', 'Chalthan', 1117, 70], ['ANKIT ENTERPRISE', 'Chalthan', 1274, 105], ['CHAMUNDA TRADERS', 'Chalthan', 525, 30], ['KIRTI SALES', 'Navagam', 2128.5, 138],
  ['S B TRADING COMPANY', 'Godadra', 1250.5, 95], ['BHUMI COLDRINKS', 'Olpad', 10229.25, 650], ['LIMBU TOBACCO', '', 0, 60], ['MAHAVIR STORES', 'Udhna', 400, 40]];
const po = (x, i, status) => ({id: id(i + 1), order_no: 'LXY-0156' + i, customer_name: x[0], sales_person: 'TEST', order_date: '2026-12-27', status, total_qty: x[3], total_amount: 12000, total_weight: x[2], transportation: ''});
const orders = P.map((x, i) => po(x, i, i < 7 ? 'approved' : 'transport_allocated'));
const SKU = [['THUMS UP 250 ML', 9], ['KINLEY WATER 1 L', 12], ['SPRITE 250 ML', 9], ['MAAZA 600 ML', 15]];
const items = os => os.flatMap((o, i) => [0, 1].map(k => { const [n, w] = SKU[(i + k) % 4]; return {order_id: o.id, sku_name: n, approved_qty: 20 + k * 10, ordered_qty: 30, unit_weight: o.total_weight ? w : 0, total_weight: 0}; }));
const V = [['GJ05CY1702', 'ASHOK LEYLAND DOST +', 3500], ['GJ05CY8576', 'MAHINDRA BOLERO MAX', 4200], ['GJ05CT5991', 'BAJAJ MAXIMA CNG', 1500], ['GJ05CY3870', 'TATA INTRA V30', 3500], ['GJ38TA1757', 'ASHOK LEYLAND BADA DOST', 4200],
  ['GJ07TU7996', 'Eicher', 11000, 'TRANSPORTER'], ['GJ21Z1190', 'Tempo', 3500, 'TRANSPORTER'], ['GJ09AU7664', 'Ashok Layland Dost', 3000, 'TRANSPORTER'], ['GJ05SP2981', 'FORK LIFT', 5000]];
const vehicles = V.map(([vehicle_no, vehicle_type, capacity_kg, own], i) => ({id: 'v' + i, vehicle_no, vehicle_type, capacity_kg, ownership: own || 'OWN'}));
const board = {moves: [], fleet: V.map(v => ({plate: v[0], kg: v[2], own: v[3] !== 'TRANSPORTER', type: 'PICKUP', model: v[1]}))};
const drivers = ['MEHUL VALVI', 'DIVYESH RATHOD', 'UMESH PAWAR', 'DIKEN SOLIYA', 'MAHESH VASAVA'].map((name, i) => ({name, mobile: '980000000' + i, default_vehicle_id: null}));
const row = (o, x) => ({id: o.id, order_id: o.id, vehicle_no: 'GJ05CY3870', driver_name: 'UMESH PAWAR', driver_mobile: '9800000002', loading_person: 'DHRUV', loading_manager_id: GM, trip_id: 5, drop_no: null, assigned_at: now, ...x});
const FX = {user: {id: id(99)}, profile: {role: 'admin', active: true, full_name: 'TEST USER'},
  tables: {orders, order_items: items(orders), dispatch_assignments: [row(orders[7])]},
  rpc: {lwb_vehicle_pick: {data: vehicles}, lwb_staff_pick: {data: drivers}, lwb_fleet_board: {data: board}, lwb_godown_managers: {data: [{user_id: GM, full_name: 'DHRUV TRIVEDI'}, {user_id: id(91), full_name: 'GOVIND CHAVAN'}]},
    lwb_load_busy_list: {data: [{vkey: 'GJ38TA1757', mkey: '9800000004', state: 'OUT', orders: ['LXY-01537']}]}, lwb_load_rule_check: {data: {on: true, open: [], allowed: []}},
    lwb_trip_open: {data: {id: 9, trip_no: 'T-2712-02', kind: 'OWN'}}, lwb_trip_drops_set: {data: 3}, lwb_trip_of_orders: {data: [{order_id: orders[7].id, trip_id: 5, trip_no: 'T-2712-01', kind: 'OWN', pos: 1}]},
    lwb_trip_suggest_data: {data: orders.map((o, i) => ({order_id: o.id, area: P[i][1] || null}))}}};
const srv = await serve(REPO), br = await chromium.launch();
test.after(async () => { await br.close(); await srv.close(); });
async function open(page, k, fx, before) {
  const ctx = await br.newContext({viewport: k === 'phone' ? {width: 390, height: 844} : {width: 1440, height: 900}, deviceScaleFactor: process.env.SHOTS ? 2 : 1, isMobile: k === 'phone'}), errors = [];
  await ctx.route('**/*', async r => { const q = new URL(r.request().url()); if (q.hostname !== '127.0.0.1') return r.abort();
    if (q.pathname.startsWith('/vendor/supabase-js')) return r.fulfill({contentType: 'text/javascript', body: `window.__FX=${JSON.stringify(fx)};\n${FAKE}`}); return r.continue(); });
  const p = await ctx.newPage(); p.on('pageerror', e => /reading 'total'/.test(e.message) || errors.push(e.message)); // 'total': the fake database only, same as trip-print/harness.mjs
  p.setDefaultTimeout(8000);
  await p.goto(srv.base + page); if (!(before && await before(p))) await p.waitForSelector('.tlTruck'); await p.waitForTimeout(1200);
  const ok = p.locator('.lwb-wn-ok'); if (await ok.count()) await ok.click({timeout: 3000}).catch(() => {});
  return {p, errors, ctx, shot: (n, o = {}) => process.env.SHOTS ? p.waitForTimeout(500).then(() => p.screenshot({path: `${process.env.SHOTS}/${n}-${k}.png`, ...o})) : 0,
    fits: () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), calls: n => p.evaluate(n => __CALLS.filter(c => c.name === n).map(c => c.params), n)};
}
for (const k of ['web', 'phone']) test('assign on ' + k, async () => {
  const {p, errors, ctx, shot, fits, calls} = await open('transport-allocation.html', k, FX), go = p.locator('.tlSide [data-save]');
  assert.match(await p.innerText('.tlPend h2'), /Pending orders\s*7/); assert.equal(await go.innerText(), 'Tick orders first'); assert.ok(await go.isDisabled());
  assert.equal(await p.locator('[data-veh="GJ05SP2981"]').count(), 0, 'forklift is not offered');
  await p.click('[data-veh="GJ05CY1702"]'); await p.click('[data-all]');
  assert.match(await p.innerText('.tlPct'), /83%\s*2,916 kg/); assert.match(await p.innerText('.tlFree'), /584 kg free/); assert.equal(await go.innerText(), 'Pick a driver');
  assert.ok(await p.locator('.tlTruck svg polygon').count() > 150, 'boxes are drawn');
  assert.ok(await p.locator('[data-drv="9800000004"]').isDisabled(), 'busy driver');
  await p.click('[data-drv="9800000000"]'); await p.click(`[data-gm="${GM}"]`); assert.equal(await go.innerText(), 'Assign 3 orders to MEHUL');
  await p.evaluate(() => scrollTo(0, 0)); await shot('1-assign'); await shot('1-assign-full', {fullPage: true}); assert.ok(await fits(), 'no sideways scroll');
  // too heavy, busy, weight missing
  await p.click(`[data-po="${id(6)}"]`); assert.match(await p.innerText('.tlWarn.bad'), /9,645 kg too much/); assert.ok(await go.isDisabled()); await shot('2-too-heavy'); await p.click(`[data-po="${id(6)}"]`);
  await p.click('[data-veh="GJ38TA1757"]'); assert.match(await p.innerText('.tlWarn.bad'), /Out for delivery: LXY-01537/); assert.ok(await go.isDisabled());
  await p.click(`[data-po="${id(7)}"]`); assert.match(await p.innerText('.tlWarn:not(.bad)'), /Weight is not set for 1 order/); await p.click(`[data-po="${id(7)}"]`);
  // today's trip not loaded yet: its order is already inside
  await p.click('[data-veh="GJ05CY3870"]'); assert.match(await p.innerText('.tlSide'), /MAHAVIR STORES[\s\S]*already given/); assert.match(await p.innerText('.tlPct'), /3,316 kg/);
  // own delivery order, then one button
  await p.click('[data-veh="GJ05CY1702"]'); await p.click('[data-mv="-1"][data-i="2"]'); assert.match(await p.innerText('.tlSide'), /1 is delivered first[\s\S]*1\s*BANKI[\s\S]*2\s*CHAMUNDA[\s\S]*3\s*ANKIT/);
  await go.click(); await p.waitForFunction(() => __CALLS.some(c => c.name === 'lwb_trip_open')); await p.waitForTimeout(600);
  const t = (await calls('lwb_trip_open'))[0]; assert.match(JSON.stringify(t), /GJ05CY1702/); assert.match(JSON.stringify(t), /9800000000/);
  assert.equal(await p.evaluate(() => __CALLS.filter(c => c.table === 'dispatch_assignments' && (c.chain.includes('insert') || c.chain.includes('update'))).length), 3);
  assert.match(await p.innerText('#message'), /SAVED for LXY-01560, LXY-01562, LXY-01561/); assert.ok(await p.locator('#overlay').isHidden());
  await p.click('[data-taview="list"]'); assert.ok(await p.locator('#rows').isVisible()); assert.ok(await fits());
  assert.deepEqual(errors, []); await ctx.close();
});
test('the busy rule still stops the save and shows why; More options opens the full form', async () => {
  const fx = structuredClone(FX); fx.rpc.lwb_load_rule_check.data = {on: true, admin: true, allowed: [], open: [{order_no: 'LXY-01500', party: 'OLD PARTY', vehicle_no: 'GJ05CY1702', need: 'DELIVERY', need_text: 'delivery not entered'}]};
  const {p, errors, ctx, calls} = await open('transport-allocation.html', 'web', fx);
  await p.click('[data-veh="GJ05CY1702"]'); await p.click(`[data-po="${id(1)}"]`); await p.click('[data-later]'); await p.click(`[data-gm="${GM}"]`); await p.click('.tlSide [data-save]');
  await p.waitForSelector('#loadBlock:not([hidden])'); assert.match(await p.innerText('#loadBlock'), /LXY-01500/); assert.ok(await p.locator('#overlay').isVisible()); assert.deepEqual(await calls('lwb_trip_open'), []);
  await p.click('#closeTop'); await p.click('[data-form]'); assert.ok(await p.locator('#overlay').isVisible());
  assert.deepEqual(await p.evaluate(() => [vehicleNo.value, driverLater.checked, loadingManager.value]), ['GJ05CY1702', true, GM]); assert.deepEqual(errors, []); await ctx.close();
});
for (const k of ['web', 'phone']) test('loading page on ' + k, async () => {
  const os = [0, 1, 2, 3].map(i => po(P[i], i, ['loading', 'transport_allocated', 'transport_allocated', 'transport_allocated'][i]));
  const fx = {...FX, profile: {role: 'admin', active: true, full_name: 'TEST'}, tables: {orders: os, order_items: items(os), dispatch_assignments: os.map((o, i) => row(o, i < 3 ? {vehicle_no: 'GJ05CY1702', drop_no: i + 1} : {trip_id: 6, vehicle_no: 'GJ05CY8576', driver_name: null}))}};
  const {p, errors, ctx, shot, fits} = await open('loading-dispatch.html', k, fx);
  assert.match(await p.innerText('#truckInside'), /2 vehicles[\s\S]*GJ05CY1702[\s\S]*83%[\s\S]*Load the last delivery first[\s\S]*UMESH PAWAR/);
  assert.equal(await p.locator('#truckInside [data-po],#truckInside [data-save]').count(), 0, 'view only');
  await p.click(`[data-see="${id(2)}"]`); assert.match(await p.innerText('.tlItems'), /KINLEY WATER 1 L\s*20/); await p.locator('#truckInside').scrollIntoViewIfNeeded(); await shot('3-loading', {fullPage: k === 'phone'}); assert.ok(await fits());
  await p.click('[data-trip="T6"]'); assert.match(await p.innerText('#truckInside'), /51%[\s\S]*Driver not picked yet/);
  await p.click('[data-load]'); assert.ok(await p.locator('#overlay').isVisible()); assert.deepEqual(errors, []); await ctx.close();
});
for (const k of ['web', 'phone']) test('PO / Sales, Transport Pending on ' + k, async () => {
  const fx = structuredClone(FX); fx.rpc.lwb_trip_find = {data: null}; fx.profile = {id: id(99), role: 'manager', active: true, full_name: 'TEST HEAD'};
  const {p, errors, ctx, shot, fits, calls} = await open('warehouse-orders.html', k, fx, async p => { await p.waitForFunction(() => typeof orders !== 'undefined' && orders.length > 5); await p.evaluate(() => pickStatusFilter('approved')); });
  const go = p.locator('.tlSide [data-save]');
  assert.match(await p.innerText('.tlPend h2'), /Pending orders\s*7/); assert.ok(await p.locator('#ordersArea').isHidden());
  await p.fill('#searchBox', 'kirti'); await p.waitForFunction(() => document.querySelectorAll('.tlPo').length === 1); await p.fill('#searchBox', ''); await p.waitForFunction(() => document.querySelectorAll('.tlPo').length === 7);
  await p.click('[data-veh="GJ05CY3870"]'); assert.match(await p.innerText('.tlSide'), /MAHAVIR STORES[\s\S]*already given/);
  await p.click('[data-veh="GJ05CY1702"]'); await p.click('[data-all]'); assert.match(await p.innerText('.tlPct'), /83%/);
  await p.click('[data-drv="9800000000"]'); await p.click(`[data-gm="${GM}"]`); assert.equal(await go.innerText(), 'Assign 3 orders to MEHUL');
  await p.click('[data-mv="-1"][data-i="2"]');
  await p.evaluate(() => scrollTo(0, 0)); await shot('4-po-sales'); await shot('4-po-sales-full', {fullPage: true}); assert.ok(await fits(), 'no sideways scroll');
  // More options: the page's own popup with the same picks
  await p.click('[data-form]'); await p.waitForFunction(() => poVehicleNo.value === 'GJ05CY1702'); await p.waitForTimeout(300);
  assert.deepEqual(await p.evaluate(() => [poDriverName.value, poDriverMobile.value, poLoadingManager.value, poDType, document.querySelectorAll('#poSugHint input:checked').length]), ['MEHUL VALVI', '9800000000', GM, 'OWN', 2]);
  await p.evaluate(() => { closeModal(); }).catch(() => {}); await p.waitForTimeout(300);
  await go.click({force: k === 'phone'}); await p.waitForSelector('.tlOk'); assert.match(await p.innerText('.tlOk'), /LXY-01560, LXY-01562, LXY-01561 given to GJ05CY1702 \(trip T-2712-02\)\. Driver MEHUL VALVI\. Godown Manager DHRUV TRIVEDI/); await shot('5-po-sales-done');
  assert.deepEqual((await calls('lwb_trip_open')).map(x => [x.p.vehicle_no, x.p.kind, x.p.driver_mobile]), [['GJ05CY1702', 'OWN', '9800000000']]);
  assert.deepEqual((await calls('lwb_trip_drops_set')).map(x => x.p_orders.slice(-3)), [[id(1), id(3), id(2)]]);
  await p.click('[data-fill="list"]'); assert.ok(await p.locator('#ordersArea').isVisible()); assert.ok(await p.locator('#poFill').isHidden());
  await p.evaluate(() => pickStatusFilter('pending')); assert.ok(await p.locator('#poFillBar').isHidden()); assert.deepEqual(errors, []); await ctx.close();
});
test('PO / Sales: an open earlier delivery stops the save; Accounts gets no Fill vehicle', async () => {
  const fx = structuredClone(FX); fx.rpc.lwb_load_rule_check.data = {on: true, admin: true, allowed: [], open: [{order_no: 'LXY-01500', party: 'OLD PARTY', need_text: 'delivery not entered'}]};
  const to = async p => { await p.waitForFunction(() => typeof orders !== 'undefined' && orders.length > 5); await p.evaluate(() => pickStatusFilter('approved')); };
  let c = await open('warehouse-orders.html', 'web', fx, to); await c.p.click('[data-veh="GJ05CY1702"]'); await c.p.click(`[data-po="${id(1)}"]`); await c.p.click('[data-later]'); await c.p.click(`[data-gm="${GM}"]`); await c.p.click('.tlSide [data-save]');
  await c.p.waitForSelector('.tlOk.bad'); assert.match(await c.p.innerText('.tlOk'), /Not assigned[\s\S]*LXY-01500 OLD PARTY[\s\S]*More options/); assert.deepEqual(await c.calls('lwb_trip_open'), []); assert.deepEqual(c.errors, []); await c.ctx.close();
  fx.profile.role = 'accounts'; c = await open('warehouse-orders.html', 'web', fx, async p => { await to(p); return 1; }); assert.ok(await c.p.locator('#poFillBar').isHidden()); assert.ok(await c.p.locator('#ordersArea').isVisible()); await c.ctx.close();
});
