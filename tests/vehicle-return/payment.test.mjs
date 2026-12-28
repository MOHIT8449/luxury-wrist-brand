import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {serve, open, REPO} from '../driver-office-ui/harness.mjs';

// Party payment popup (party-pay.js) on the real Accounts page with a stand-in database: payment = Delivered.
// SHOTS=folder also saves screenshots (phone + web). The clock is 19 Dec 2026, 12:00 PM.
const T = '2026-12-19T03:40:00Z', CO = {id: 'co', name: 'COCA-COLA', color: '#c8102e'}, RJ = {id: 'rj', name: 'RAJNIGANDHA', color: '#1a4a8a'};
const out = (id, no, party, x = {}) => ({order_id: id, order_no: no, party, pay_party: party, company_id: 'co', vehicle_no: 'GJ05CT5991', driver_name: 'RAMESH', driver_mobile: '9000000001',
  has_app: false, out_at: T, bill_no: 'B-' + id, bill_amount: 18575, paid: 0, returned: false, ...x});
const bill = (id, no, party, due, date) => ({order_id: id, order_no: no, party, parent: party, company_id: 'co', invoice_no: 'B-' + id, invoice_date: date, bill_amount: due, due, status: 'loaded', entered_at: date, bills: []});
const SHOP = 'DEMO COLD DRINK (ALTHAN)', TWO = 'SAMPLE TRADERS (ADAJAN)';
const billing = {today: '2026-12-19', companies: [CO, RJ], groups: [], parties: [SHOP, TWO, 'VIHA ENTERPRISE', 'VIHA SHOP'], advance_b: [], openings_b: [], receipts: [],
  orders: [bill('old', 'LXY-01401', SHOP, 5000, '2026-12-10'), bill('a', 'LXY-01476', SHOP, 18575, '2026-12-19'), bill('b', 'LXY-01480', TWO, 10800, '2026-12-19')]};
const ROWS = [out('a', 'LXY-01476', SHOP), out('b', 'LXY-01480', TWO, {bill_amount: 10800}), out('c', 'LXY-01483', TWO, {company_id: 'rj', bill_amount: 7000}),
  out('v', 'LXY-01490', 'VIHA SHOP', {pay_party: 'VIHA ENTERPRISE', vehicle_no: 'GJ38TA1757', driver_name: 'MAHESH', has_app: true, bill_amount: 4000})];
const viha = {live: true, party: 'VIHA ENTERPRISE', names: ['VIHA SHOP'], brands: [], to_bill: [], parties: [{party: 'VIHA SHOP', due: 4000, bill_due: 4000, margin_due: 0,
  rows: [{order_id: 'v', order_no: 'LXY-01490', invoice_no: 'B-v', due: 4000, date: '2026-12-19'}]}]};
const fx = ({role = 'cashier', plain = true, deliver = {data: {delivered: 1, orders: ['LXY-01476']}}} = {}) => ({user: {id: 'u1'}, profile: {id: 'u1', role, active: true, full_name: 'KIRAN'}, rpc: {
  lwb_whats_new_last: {data: 99999}, lwb_party_billing: {data: billing}, lwb_viha_split: {data: viha}, lwb_pay_out_list: {data: {plain, rows: ROWS}}, lwb_pay_delivered: deliver,
  lwb_party_receive: {data: {receipt_id: 'r1', party: SHOP, amount: 18575, split: 18575, advance: 0}}, lwb_viha_receive: {data: {receipt_id: 'r2', split: 4000, margin: 0, advance: 0}}}});
let srv, b;
before(async () => { srv = await serve(REPO); b = await chromium.launch(); if (process.env.SHOTS) await mkdir(process.env.SHOTS, {recursive: true}); });
after(async () => { await b.close(); srv.close(); });
const calls = (p, n) => p.evaluate(n => window.__CALLS.filter(c => c.name === n).map(c => c.params), n);
const shot = (p, n) => process.env.SHOTS ? p.screenshot({path: `${process.env.SHOTS}/${n}.png`}) : null;
// The popup opened on a small real page (the ERP bar and dialogs are the real ones).
async function pop(f, opt = {}, size = {width: 1366, height: 860}) {
  const o = await open(b, srv.base, 'vehicle-return.html', {...f, rpc: {...f.rpc, lwb_vret_staff: {data: 'cashier'}, lwb_vret_list: {data: ROWS}}}, {...size, scale: process.env.SHOTS ? 2 : 1});
  const {p} = o; p.setDefaultTimeout(6000);
  await p.addScriptTag({url: srv.base + 'party-pay.js'}); await p.addScriptTag({url: srv.base + 'viha-lux.js'});
  await p.evaluate(async opt => { window.SAVED = []; const c = supabase.createClient(), info = await LWBPartyPay.load(c); LWBPartyPay.open({client: c, info, onSaved: r => SAVED.push(r), ...opt}); }, opt);
  await p.waitForTimeout(200); return o;
}
const ok = p => p.locator('[data-ok]').last();
const box = (p, id) => p.locator(`[data-od=${id}]`);

for (const [name, width, height] of [['phone', 390, 844], ['web', 1366, 860]]) test(`vehicle back: tap its PO, enter the cash, saved = Delivered (${name})`, async () => {
  const {p, ctx, errors} = await pop(fx(), {}, {width, height});
  assert.equal(await p.locator('[data-po]').count(), 4);
  assert.ok(await p.evaluate(() => document.querySelector('[data-outl]').getBoundingClientRect().bottom <= document.querySelector('.clist').parentElement.getBoundingClientRect().top), 'the party list opens below the vehicles');
  await shot(p, `1-vehicles-${name}`);
  await p.click('[data-po=a]');
  assert.ok(await box(p, 'a').isChecked(), 'Delivered first');
  assert.equal(await ok(p).innerText(), 'Mark Delivered');
  await shot(p, `2-delivered-${name}`);
  await p.fill('.amt[data-m=CASH]', '18575');
  assert.equal(await ok(p).innerText(), 'Save COCA-COLA + Delivered');
  assert.match(await p.locator('tr[data-row]').first().innerText(), /LXY-01476[\s\S]*18,575/);
  assert.ok(await p.evaluate(() => { const d = document.querySelector('.lpp .bd'); return document.documentElement.scrollWidth <= innerWidth && d.scrollWidth <= d.clientWidth; }), 'no sideways scroll');
  await shot(p, `3-payment-${name}`);
  await ok(p).click(); await p.waitForSelector('.lpp', {state: 'detached'}); await p.waitForTimeout(100);
  const [r] = await calls(p, 'lwb_party_receive');
  assert.deepEqual(r.p_allocs, [{order_id: 'a', amount: 18575}], 'money goes to this PO, not the older bill');
  assert.deepEqual(await calls(p, 'lwb_pay_delivered'), [{p_ids: ['a'], p_receipt: 'r1'}]);
  assert.equal((await p.evaluate(() => SAVED)).length, 1);
  assert.deepEqual(errors, []); await ctx.close();
});

test('party typed as before: cash ticks its PO by itself; can be unticked; only the chosen brand', async () => {
  const {p, ctx} = await pop(fx(), {party: TWO, brand: 'co'});
  assert.equal(await p.locator('[data-od]').count(), 1);
  assert.ok(!await box(p, 'b').isChecked());
  await p.fill('.amt[data-m=CASH]', '3000');                     // part payment
  assert.ok(await box(p, 'b').isChecked());
  await box(p, 'b').uncheck();
  assert.equal(await ok(p).innerText(), 'Save COCA-COLA payment');
  await ok(p).click(); await p.waitForSelector('.lpp', {state: 'detached'});
  assert.equal((await calls(p, 'lwb_party_receive'))[0].p_allocs, null);
  assert.equal((await calls(p, 'lwb_pay_delivered')).length, 0); await ctx.close();
});

test('UPI that only reaches an older bill, or a payment dated before the PO went out, does not tick', async () => {
  const {p, ctx} = await pop(fx(), {party: SHOP, brand: 'co'});
  await p.fill('.amt[data-m=UPI]', '5000');
  assert.ok(!await box(p, 'a').isChecked());
  await p.fill('.amt[data-m=UPI]', '9000');
  assert.ok(await box(p, 'a').isChecked());
  await p.fill('.dt', '18/12/2026');
  assert.ok(!await box(p, 'a').isChecked()); await ctx.close();
});

test('credit: Delivered without money; Accounts needs a payment', async () => {
  let o = await pop(fx(), {po: 'b'});
  assert.ok(await box(o.p, 'b').isChecked());
  await ok(o.p).click(); await o.p.waitForSelector('.lpp', {state: 'detached'}); await o.p.waitForTimeout(100);
  assert.deepEqual(await calls(o.p, 'lwb_pay_delivered'), [{p_ids: ['b'], p_receipt: null}]);
  assert.equal((await calls(o.p, 'lwb_party_receive')).length, 0); await o.ctx.close();
  o = await pop(fx({plain: false}), {po: 'b'});
  assert.equal(await ok(o.p).innerText(), 'Save COCA-COLA payment');
  await ok(o.p).click(); assert.match(await o.p.locator('.lpp [data-err]').innerText(), /Enter the money/);
  assert.equal((await calls(o.p, 'lwb_pay_delivered')).length, 0); await o.ctx.close();
});

test('Delivered fails after the payment is saved: said clearly, payment kept', async () => {
  const {p, ctx} = await pop(fx({deliver: {error: 'PO LXY-01476 is not loaded'}}), {po: 'a'});
  await p.fill('.amt[data-m=CASH]', '100'); await ok(p).click();
  await p.waitForFunction(() => /Payment saved\. NOT marked Delivered: PO LXY-01476 is not loaded/.test(document.body.innerText));
  assert.equal((await p.evaluate(() => SAVED)).length, 1); await ctx.close();
});

test('Viha party: same tick in its own popup', async () => {
  const {p, ctx, errors} = await pop(fx());
  await p.click('[data-po=v]'); await p.waitForSelector('.vh-back [data-od=v]');
  assert.ok(await box(p, 'v').isChecked());
  await p.fill('.vh-back [data-a]', '4000'); await shot(p, '4-viha');
  assert.equal(await ok(p).innerText(), 'Save payment + Delivered');
  await ok(p).click(); await p.waitForSelector('.vh-back', {state: 'detached'}); await p.waitForTimeout(100);
  assert.deepEqual(await calls(p, 'lwb_pay_delivered'), [{p_ids: ['v'], p_receipt: 'r2'}]);
  assert.deepEqual(errors, []); await ctx.close();
});

for (const [name, width, height] of [['phone', 390, 844], ['web', 1366, 860]]) test(`Vehicle Return > Payment opens the popup on the Accounts page (${name})`, async () => {
  const f = fx(), {p, ctx} = await open(b, srv.base, 'accounts-dashboard.html', {...f, rpc: {...f.rpc, lwb_acc_dashboard: {data: {}}}}, {query: '?new=PAY&po=a#cash', width, height, scale: process.env.SHOTS ? 2 : 1});
  await p.waitForSelector('[data-od=a]', {timeout: 9000}); assert.ok(await box(p, 'a').isChecked());
  await shot(p, `5-accounts-delivered-${name}`);
  await p.fill('.amt[data-m=CASH]', '18575'); await shot(p, `6-accounts-payment-${name}`);
  await ctx.close();
});
