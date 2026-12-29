import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {serve, open, REPO} from '../driver-office-ui/harness.mjs';

// Make bill on a Rajnigandha PO shows its full bill (made-up names). SHOTS=folder saves screenshots.
const RG = 'rg', CC = 'cc';
const early = (id, no, party, amt, qty, c) => ({order_id: id, order_no: no, party, status: 'transport_allocated', order_date: '2026-12-19', approved_at: '2026-12-19T05:00:00Z', company_id: c, qty, erp_amount: amt, vehicle_no: 'GJ00AA0000'});
const it = (order_id, sku_name, approved_qty, loaded_qty, rate) => ({order_id, sku_name, ordered_qty: approved_qty, approved_qty, loaded_qty, rate});
const fx = role => ({user: {id: 'u'}, profile: {id: 'u', role, active: true, full_name: 'TEST USER', hidden: [], extra: []},
  tables: {}, ITEMS: [it('1', '00 0.25GM RS.4.5/- (BOX MRP-216/-)', 480, 0, 200), it('1', '17G RS 70/- (BOX MRP 840/-)', 216, 0, 693), it('2', '250ML DEMO', 10, 0, 100), it('3', 'RG 2.2GM 10/- (BOX MRP 540)', 100, 90, 446)],
  rpc: {lwb_whats_new_last: {data: 99999}, lwb_acc_cashier: {data: false},
    lwb_bills_before_loading: {data: [early('1', 'PO-0201', 'DEMO TRADERS', 245688, 696, RG), early('2', 'PO-0202', 'SAMPLE STORE', 1000, 10, CC)]},
    lwb_party_billing: {data: {today: '2026-12-19', groups: [], receipts: [], advance_b: [], openings_b: [], parties: ['DEMO TRADERS', 'SAMPLE STORE'],
      companies: [{id: CC, name: 'COCA-COLA', color: '#c00'}, {id: RG, name: 'RAJNIGANDHA', color: '#0a0'}],
      orders: [{order_id: '3', order_no: 'PO-0203', party: 'SAMPLE STORE', parent: 'SAMPLE STORE', status: 'loaded', company_id: RG, order_date: '2026-12-18', dispatch_date: '2026-12-18', invoice_no: null, erp_amount: 40000, due: 40000, bills: []}]}}}});
let srv, b;
before(async () => { srv = await serve(REPO); b = await chromium.launch(); });
after(async () => { await b.close(); srv.close(); });

for (const [name, w, h] of [['web', 1366, 760], ['phone', 390, 844]]) test(`full bill of a Rajnigandha PO (${name})`, async () => {
  const {p, ctx, errors} = await open(b, srv.base, 'party-billing.html', fx('accounts'), {width: w, height: h, query: '?tab=make', scale: process.env.SHOTS ? 2 : 1});
  p.setDefaultTimeout(6000);
  // the fake client does not filter, so give it the rows of the PO being opened
  const openPo = async id => { await p.evaluate(i => { __FX.tables.order_items = __FX.ITEMS.filter(x => x.order_id === i); }, id); await p.click(`tr.pr[data-o="${id}"] [data-go]`); };
  await openPo('1');
  const box = p.locator('.pb-bill[data-o="1"] [data-fb]'); await box.locator('.fb').waitFor();
  const rows = (await box.locator('tr').allInnerTexts()).map(t => t.replace(/\s+/g, ' ').trim());
  assert.equal(rows.length, 4);
  assert.match(rows[1], /0\.25GM.* 480 ₹96,000$/); assert.match(rows[2], /17G.* 216 ₹1,49,688$/); assert.match(rows[3], /^Total with GST 696 ₹2,45,688$/);
  assert.equal(await box.locator('.fb-w').count(), 0);
  // one line only, invoice no. and amount left for staff to type
  assert.equal(await p.locator('.pb-bill[data-o="1"] .pb-line').count(), 1);
  assert.equal(await p.locator('.pb-bill[data-o="1"] .am').inputValue(), '');
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
  if (process.env.SHOTS) await p.evaluate(() => { document.querySelector('.pb-bill[data-o="1"]').scrollIntoView({block: 'center'}); [...document.querySelectorAll('button')].filter(x => x.textContent.trim() === 'OK').forEach(x => x.click()); }).then(() => p.waitForTimeout(900));
  if (process.env.SHOTS) await p.screenshot({path: `${process.env.SHOTS}/${name}.png`});
  // loaded PO uses the loaded qty, and says when the bill value differs
  await openPo('3');
  const l = p.locator('.pb-bill[data-o="3"] [data-fb]'); await l.locator('.fb').waitFor();
  assert.match((await l.innerText()).replace(/\s+/g, ' '), / 90 ₹40,140 .*Bill value is ₹40,000/);
  // other brands: as before
  await openPo('2');
  assert.equal(await p.locator('.pb-bill[data-o="2"] [data-fb]').count(), 0);
  assert.ok(await p.evaluate(() => __CALLS.filter(c => c.table === 'order_items').some(c => c.chain.join() === 'select,eq,order')));
  assert.deepEqual(errors, []); await ctx.close();
});
