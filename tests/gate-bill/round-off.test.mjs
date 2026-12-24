import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {serve, open, REPO} from '../driver-office-ui/harness.mjs';

// The real party-billing.html with a stand-in database: a bill up to Rs 1 off the value shows its round off.
// Made-up names only. SHOTS=folder also saves screenshots.
const o = (n, party, value, bill, x = {}) => ({order_id: 'o' + n, order_no: 'LXY-' + n, party, parent: party, company_id: null, erp_amount: value,
  order_date: '2026-12-19', dispatch_date: '2026-12-19', invoice_no: bill == null ? null : String(700 + n), invoice_date: bill == null ? null : '2026-12-19',
  bill_amount: bill, due: bill, bills: bill == null ? [] : [{firm: party, no: String(700 + n), amount: bill}], entered_at: '2026-12-19T05:00:00Z', ...x});
const FX = () => ({user: {id: 'u1'}, profile: {id: 'u1', role: 'accounts', active: true, full_name: 'Accounts One'}, tables: {order_items: []}, rpc: {
  lwb_party_billing: {data: {today: '2026-12-19', orders: [o(1, 'DEMO STORE', 74745, 74744), o(2, 'SAMPLE AGENCY', 330000, 330001), o(3, 'TEST TRADERS', 21000, 21000),
    o(4, 'FAR OFF STORE', 50000, 49500), o(5, 'NEXT STORE', 12400, null)], groups: [], advance: {}, openings: {}, companies: []}},
  lwb_party_return_list: {data: []}, lwb_receipt_date_log_list: {data: []}, lwb_bills_before_loading: {data: []}, lwb_bill_change_list: {data: []}, lwb_admin_order_marks: {data: []},
  lwb_tax_bill_access: {data: {can: false}}, lwb_tally_no_problems: {data: {merged: [], dupes: []}}, lwb_bill_mismatch_list: {data: []}, lwb_loading_qty_list: {data: []}, lwb_tally_no_check: {data: []}}});
let srv, b;
before(async () => { srv = await serve(REPO); b = await chromium.launch(process.env.CHROMIUM ? {executablePath: process.env.CHROMIUM} : {}); if (process.env.SHOTS) await mkdir(process.env.SHOTS, {recursive: true}); });
after(async () => { await b.close(); srv.close(); });
const shot = async (p, n, sel) => { if (!process.env.SHOTS) return; await p.locator(sel).evaluate(e => e.scrollIntoView({block: "center"})); await p.waitForTimeout(200); await p.screenshot({path: `${process.env.SHOTS}/${n}.png`}); };

for (const [name, width, height] of [['phone', 390, 844], ['web', 1366, 760]]) test(`round off is written on the bill (${name})`, async () => {
  const at = tab => open(b, srv.base, 'party-billing.html', FX(), {width, height, query: `?tab=${tab}&m=bills`, scale: process.env.SHOTS ? 2 : 1});
  let {p, ctx, errors} = await at('made');
  const cell = n => p.locator(`tr[data-o="o${n}"] .c4`).innerText();
  await p.waitForSelector('tr[data-o="o1"]', {timeout: 8000});
  assert.match(await cell(1), /74,744\s+Round off −₹1/); assert.match(await cell(2), /3,30,001\s+Round off \+₹1/);
  assert.doesNotMatch(await cell(3), /Round off/); assert.doesNotMatch(await cell(4), /Round off/, 'a real difference is not called round off');
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
  await shot(p, `1-bills-made-${name}`, "tr[data-o=o1] .c4"); assert.deepEqual(errors, []); await ctx.close();

  ({p, ctx, errors} = await at('make'));
  await p.locator('tr[data-o="o5"]').first().click(); await p.waitForSelector('.pb-bill .am', {timeout: 8000});
  const tot = () => p.locator('.pb-bill .tot').innerText(), am = v => p.fill('.pb-bill .am', v);
  await am('12399'); assert.match(await tot(), /✓ matches · round off −₹1/); await shot(p, `2-make-bill-${name}`, ".pb-bill .tot");
  await am('12400'); assert.match(await tot(), /✓ matches/); assert.doesNotMatch(await tot(), /round off/);
  await am('12398'); assert.match(await tot(), /₹2 short/);
  assert.deepEqual(errors, []); await ctx.close();
});
