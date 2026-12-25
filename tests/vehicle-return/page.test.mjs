import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {serve, open, REPO} from '../driver-office-ui/harness.mjs';

// The real vehicle-return.html with a stand-in database. SHOTS=folder also saves screenshots (phone + web).
const T = '2026-12-19T05:40:00Z';
const row = (id, no, party, x = {}) => ({order_id: id, order_no: no, party, vehicle_no: 'GJ05CT5991', driver_name: 'AMBABHAI', driver_mobile: '9537235319',
  has_app: false, out_at: T, bill_no: 'LWB/26-27/3701', bill_amount: 18575, paid: 0, returned: false, ...x});
const fx = (role, staff = ['admin', 'cashier'].includes(role) ? role : null) => ({user: {id: 'u1'}, profile: {id: 'u1', role, active: true, full_name: 'KIRAN'}, rpc: {
  lwb_vret_staff: {data: staff},
  lwb_vret_list: {data: [row('a', 'LXY-01476', 'SHREE DEV NARAYAN (BHAIYA NAGAR)', {paid: 18575}),
    row('b', 'LXY-01480', 'RAJAN (ALTHAN)', {bill_amount: 10800}),
    row('c', 'LXY-01481', 'PATEL TRADERS', {bill_no: null, bill_amount: null, returned: true}),
    row('d', 'LXY-01458', 'GAYATRI COLDDRINK (RAMNAGAR)', {vehicle_no: 'GJ38TA1757', driver_name: 'MAHESH VASAVA', driver_mobile: '8238794124', has_app: true})]},
  lwb_vret_deliver: {data: {delivered: 3, orders: ['LXY-01476', 'LXY-01480', 'LXY-01481']}}}});
let srv, b;
before(async () => { srv = await serve(REPO); b = await chromium.launch(process.env.CHROMIUM ? {executablePath: process.env.CHROMIUM} : {}); if (process.env.SHOTS) await mkdir(process.env.SHOTS, {recursive: true}); });
after(async () => { await b.close(); srv.close(); });
const calls = (p, n) => p.evaluate(n => window.__CALLS.filter(c => c.name === n).map(c => c.params), n);
const shot = (p, n) => process.env.SHOTS ? p.screenshot({path: `${process.env.SHOTS}/${n}.png`, fullPage: true}) : null;

for (const [name, width, height] of [['phone', 390, 900], ['web', 1366, 760]]) test(`cashier marks a vehicle Delivered (${name})`, async () => {
  const {p, ctx, errors} = await open(b, srv.base, 'vehicle-return.html', fx('cashier'), {width, height, scale: process.env.SHOTS ? 2 : 1});
  p.on('dialog', d => d.accept());
  assert.equal(await p.locator('.veh').count(), 1, 'app drivers hidden for the Cashier');
  assert.ok(await p.locator('#allBox').isHidden());
  assert.equal(await p.locator('.po [data-done]').count(), 3);
  assert.match(await p.locator('#list').innerText(), /Return entered at Gate/);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
  await shot(p, `1-list-${name}`);
  await p.click('.po [data-done=b]', {force: true});
  assert.match(await p.locator('.erp-dlg-lead').innerText(), /Mark LXY-01480 \(RAJAN \(ALTHAN\)\) Delivered\?/);
  await shot(p, `2-confirm-${name}`);
  await p.click('.erp-dlg-ok'); await p.waitForFunction(() => /marked Delivered/.test(document.getElementById('message').textContent));
  await p.waitForSelector('.erp-dlg-back', {state: 'detached'});
  await p.click('.vf [data-done]', {force: true});
  assert.match(await p.locator('.erp-dlg-lead').innerText(), /Mark 3 POs of GJ05CT5991 Delivered/);
  await p.click('.erp-dlg-ok'); await p.waitForTimeout(300);
  assert.deepEqual(await calls(p, 'lwb_vret_deliver'), [{p_ids: ['b'], p_note: null}, {p_ids: ['a', 'b', 'c'], p_note: null}]);
  assert.match(await p.locator('#message').innerText(), /3 POs marked Delivered/);
  await shot(p, `3-done-${name}`);
  assert.deepEqual(errors, []); await ctx.close();
});

test('Admin can show app drivers too and mark them', async () => {
  const {p, ctx} = await open(b, srv.base, 'vehicle-return.html', fx('admin'), {width: 1366, height: 760});
  await p.check('#showAll');
  assert.equal(await p.locator('.veh').count(), 2);
  assert.match(await p.locator('#list').innerText(), /Has app/);
  assert.equal(await p.locator('.po [data-done=d]').count(), 1);
  await ctx.close();
});

for (const r of ['manager', 'accounts']) test(`${r} cannot open it`, async () => {
  const {p, ctx} = await open(b, srv.base, 'vehicle-return.html', fx(r), {width: 390, height: 800});
  assert.match(await p.locator('#message').innerText(), /Only Admin or the Cashier/);
  assert.equal((await calls(p, 'lwb_vret_list')).length, 0); await ctx.close();
});

test('a Sales Head the database counts as the Cashier opens it, whatever the browser saved', async () => {
  const {p, ctx} = await open(b, srv.base, 'vehicle-return.html', fx('manager', 'cashier'), {width: 390, height: 800});
  await p.waitForSelector('.veh');
  assert.equal(await p.locator('.veh').count(), 1);
  assert.equal((await calls(p, 'lwb_vret_list')).length, 1); await ctx.close();
});
