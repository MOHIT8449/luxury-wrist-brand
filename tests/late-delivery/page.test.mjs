import {describe, test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {serve, open, REPO} from '../driver-office-ui/harness.mjs';

// Late delivery popup (late-delivery.js) on a real page with a stand-in database. SHOTS=folder saves pictures, CHROME=path uses that browser.
const row = (n, party, x = {}) => ({order_id: 'o' + n, order_no: 'LXY-0' + n, party, vehicle_no: 'GJ05AB1234', driver_name: 'DRIVER A', driver_mobile: '9876543210', order_day: '2026-12-16',
  stage: 'OUT', since: '2026-12-18T04:30:00Z', state: 'ASK', upd_id: null, answer: null, on_date: null, note: null, by_name: null, back_note: null, ...x});
const ASK = [row(1601, 'SAMPLE TRADERS'), row(1602, 'DEMO STORES', {stage: 'LOADED', since: '2026-12-17T09:02:00Z', vehicle_no: 'GJ05CD5678', driver_name: 'DRIVER B'}),
  row(1603, 'EXAMPLE AGENCY', {back_note: 'Party says not received'})];
const CONF = [row(1604, 'SAMPLE MART', {state: 'CONFIRM', upd_id: 7, answer: 'DELIVERED', on_date: '2026-12-18', by_name: 'SALES HEAD 1', note: 'Party confirmed on phone'}),
  row(1605, 'DEMO KIRANA', {state: 'CONFIRM', upd_id: 8, answer: 'DELIVERED', on_date: '2026-12-18', by_name: 'SALES HEAD 2'})];
const TOLD = [row(1606, 'EXAMPLE STORES', {state: 'WAIT', upd_id: 9, answer: 'SHOP_CLOSED', on_date: '2026-12-20', by_name: 'SALES HEAD 1'})];
const fx = (role, b, x = {}) => ({user: {id: 'u'}, profile: {id: 'u', role, active: true, full_name: 'TEST USER', hidden: [], extra: []}, tables: {},
  rpc: {lwb_whats_new_last: {data: 99999}, lwb_gate_nag: {data: {holder: 'X'}}, lwb_acc_cduty_board: {data: {done: true}}, lwb_acc_on_duty: {data: {}},
    lwb_late_dlv_board: {data: {limit: '20:00', ask: [], confirm: [], told: [], ...b}}, lwb_late_dlv_answer: {data: {saved: 1}}, lwb_late_dlv_confirm: {data: {done: 1, errors: []}}, ...x}});
let srv, b;
before(async () => { srv = await serve(REPO); b = await chromium.launch(process.env.CHROME ? {executablePath: process.env.CHROME} : {}); if (process.env.SHOTS) await mkdir(process.env.SHOTS, {recursive: true}); });
after(async () => { await b.close(); srv.close(); });
const calls = (p, n) => p.evaluate(n => window.__CALLS.filter(c => c.name === n).map(c => c.params), n);
const shot = (p, n) => process.env.SHOTS ? p.screenshot({path: `${process.env.SHOTS}/${n}.png`}) : null;
const go = async (f, w = 1366, h = 760, query = '') => { const o = await open(b, srv.base, 'dashboard.html', f, {width: w, height: h, query, scale: process.env.SHOTS ? 2 : 1}); o.p.setDefaultTimeout(12000); return o; };

describe('late delivery popup', {concurrency: 2}, () => {
for (const [name, w, h] of [['web', 1366, 760], ['phone', 390, 800]]) test(`Sales Head answers (${name})`, async () => {
  const {p, ctx} = await go(fx('manager', {ask: ASK, told: TOLD}), w, h);
  await p.waitForSelector('.ldl');
  assert.equal(await p.locator('.ldl-c').count(), 3);
  assert.ok(await p.locator('.ldl .go').isDisabled());
  assert.equal(await p.locator('[data-i="0"] [data-v=NOT_SENT]').count(), 0); assert.equal(await p.locator('[data-i="1"] [data-v=NOT_SENT]').count(), 1);
  assert.match(await p.locator('[data-i="2"]').innerText(), /Admin sent it back: Party says not received/);
  await p.click('[data-i="0"] [data-v=DELIVERED]'); await p.click('[data-i="1"] [data-v=SHOP_CLOSED]'); await p.fill('[data-i="1"] .nt', 'Opens Monday');
  await p.click('[data-i="2"] [data-v=ON_WAY]'); await p.click('[data-i="2"] [data-v=ON_WAY]'); // tap again = no answer
  assert.ok(await p.evaluate(() => { const l = document.querySelector('.ldl-l'); return document.documentElement.scrollWidth <= innerWidth && l.scrollWidth <= l.clientWidth; }), 'no sideways scroll');
  await p.evaluate(() => document.activeElement.blur()); await shot(p, `1-sales-head-${name}`);
  await p.click('.ldl .go'); await p.waitForSelector('.ldl', {state: 'detached'});
  assert.deepEqual(await calls(p, 'lwb_late_dlv_answer'), [{p_items: [{order_id: 'o1601', answer: 'DELIVERED', date: '2026-12-19', note: null}, {order_id: 'o1602', answer: 'SHOP_CLOSED', date: '2026-12-19', note: 'OPENS MONDAY'}]}]);
  await ctx.close();
});

for (const [name, w, h] of [['web', 1366, 760], ['phone', 390, 800]]) test(`Admin confirms one and sends one back (${name})`, async () => {
  const {p, ctx} = await go(fx('admin', {confirm: CONF, told: TOLD}), w, h);
  await p.waitForSelector('.ldl'); assert.match(await p.locator('.ldl h3').innerText(), /Confirm delivered/);
  await p.click('[data-u="7"] [data-ok="1"]'); await p.click('[data-u="8"] [data-ok="0"]');
  await p.evaluate(() => document.activeElement.blur()); await shot(p, `2-admin-${name}`);
  await p.click('.ldl .go'); await p.waitForSelector('.ldl', {state: 'detached'});
  assert.deepEqual(await calls(p, 'lwb_late_dlv_confirm'), [{p_ids: [7], p_ok: true}, {p_ids: [8], p_ok: false}]);
  await ctx.close();
});

test('nothing late: no popup; the gate popup is not covered; an error keeps the popup open', async () => {
  const a = await go(fx('manager', {told: TOLD})); await a.p.waitForFunction(() => window.__CALLS.some(c => c.name === 'lwb_late_dlv_board')); await a.p.waitForTimeout(300);
  assert.equal(await a.p.locator('.ldl').count(), 0); await a.ctx.close();
  const g = await go(fx('manager', {ask: ASK}, {lwb_gate_nag: {data: {holder: null, gms: [{id: 'g', name: 'GM'}]}}}));
  await g.p.waitForSelector('.gdn'); await g.p.waitForFunction(() => window.LWBLateDelivery); await g.p.waitForTimeout(400);
  assert.equal(await g.p.locator('.ldl').count(), 0); await g.ctx.close();
  const e = await go(fx('manager', {ask: ASK}, {lwb_late_dlv_answer: {error: 'PO LXY-01601: choose a coming day'}}), 1366, 760, '?late=1');
  await e.p.waitForSelector('.ldl'); await e.p.click('[data-i="0"] [data-v=ON_WAY]'); await e.p.click('.ldl .go');
  await e.p.waitForFunction(() => /choose a coming day/.test(document.querySelector('.ldl-e').textContent));
  assert.ok(await e.p.locator('.ldl .go').isEnabled()); await e.ctx.close();
});

test('other roles never load it', async () => {
  const {p, ctx} = await go(fx('accounts', {ask: ASK})); await p.waitForTimeout(8000);
  assert.equal(await p.evaluate(() => !!window.LWBLateDelivery), false); await ctx.close();
});
});
