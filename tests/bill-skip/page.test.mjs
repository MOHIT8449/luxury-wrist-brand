import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {serve, open, REPO} from '../driver-office-ui/harness.mjs';

// Bills to make with old POs taken off the list (made-up names). SHOTS=folder saves screenshots.
const o = (id, no, party, amt, d) => ({order_id: id, order_no: no, party, parent: party, status: 'loaded', company_id: null, order_date: d, dispatch_date: d, invoice_no: null, bill_amount: null, erp_amount: amt, due: amt, delivery: null, bills: []});
const fx = role => ({user: {id: 'u'}, profile: {id: 'u', role, active: true, full_name: 'TEST USER', hidden: [], extra: []}, tables: {},
  rpc: {lwb_whats_new_last: {data: 99999}, lwb_bill_skip_set: {data: 1}, lwb_acc_cashier: {data: false},
    lwb_party_billing: {data: {today: '2026-12-19', orders: [o('1', 'PO-0101', 'DEMO TRADERS', 108415, '2026-11-07'), o('2', 'PO-0102', 'DEMO TRADERS', 92680, '2026-11-06'), o('3', 'PO-0103', 'SAMPLE STORE', 32975, '2026-11-05')],
      groups: [], receipts: [], companies: [], parties: ['DEMO TRADERS', 'SAMPLE STORE']}},
    lwb_bill_skip_list: {data: [{order_id: '1', reason: 'Old PO', by: 'ADMIN', at: '2026-12-19T05:00:00Z'}, {order_id: '2', reason: 'Old PO', by: 'ADMIN', at: '2026-12-19T05:00:00Z'}]}}});
let srv, b;
before(async () => { srv = await serve(REPO); b = await chromium.launch(); });
after(async () => { await b.close(); srv.close(); });
const go = async (role, w, h) => { const x = await open(b, srv.base, 'party-billing.html', fx(role), {width: w, height: h, query: '?tab=make', scale: process.env.SHOTS ? 2 : 1}); x.p.setDefaultTimeout(6000); await x.p.waitForSelector('[data-skv]'); return x; };
const shot = (p, n) => process.env.SHOTS ? p.screenshot({path: `${process.env.SHOTS}/${n}.png`}) : null;
const sets = p => p.evaluate(() => window.__CALLS.filter(c => c.name === 'lwb_bill_skip_set').map(c => c.params));

for (const [name, w, h] of [['web', 1366, 760], ['phone', 390, 800]]) test(`Admin: removed POs are off the list, put back and remove (${name})`, async () => {
  const {p, ctx, errors} = await go('admin', w, h);
  assert.equal(await p.locator('tr.pr').count(), 1); assert.match(await p.locator('.mk-sum').innerText(), /1 bill .*32,975/);
  await p.click('[data-skv]'); assert.equal(await p.locator('[data-skb]').count(), 2);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
  await shot(p, `1-removed-${name}`);
  await p.click('[data-skb="1"]'); await p.waitForFunction(() => window.__CALLS.some(c => c.name === 'lwb_bill_skip_set'));
  assert.deepEqual(await sets(p), [{p_ids: ['1'], p_off: false, p_reason: null}]);
  await p.waitForTimeout(500); await p.click('tr.pr [data-go]'); await p.click('[data-skr]'); await p.fill('#lbtR', 'Old PO'); await shot(p, `2-remove-${name}`);
  await p.click('.lbt-d [data-ok]'); await p.waitForFunction(() => window.__CALLS.filter(c => c.name === 'lwb_bill_skip_set').length === 2);
  assert.deepEqual((await sets(p))[1], {p_ids: ['3'], p_off: true, p_reason: 'OLD PO'});
  assert.deepEqual(errors, []); await ctx.close();
});
test('Accounts sees the removed list but cannot change it', async () => {
  const {p, ctx} = await go('accounts', 1366, 760);
  await p.click('[data-skv]'); assert.equal(await p.locator('[data-skb]').count(), 0);
  await p.click('tr.pr [data-go]'); assert.equal(await p.locator('[data-skr]').count(), 0); await ctx.close();
});
