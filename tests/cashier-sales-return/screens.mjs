// The Sales Return page of the Cashier and of Accounts. Checks the page and takes screenshots: node screens.mjs <folder>
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {serve, open, REPO} from '../driver-office-ui/harness.mjs';
const {chromium} = createRequire(import.meta.url)('playwright'), dir = process.argv[2], part = process.argv[3] || '', srv = await serve(REPO), b = await chromium.launch();
const at = '2026-12-19T05:40:00Z', L = (sku, cases, pcs, amount) => ({sku, cases, pcs, amount});
const rows = who => [
  {id: 'a', req_no: 'SR-0002', party: 'SAMPLE TRADERS (OLD CITY)', order_no: 'LXY-01476', invoice_no: 'T-3701', return_date: '2026-12-19', amount: 1200, lines: [L('MAAZA 250 ML', 2, 12, 1200)], note: 'Wrong flavour', status: 'WAITING', others: oth, by: 'TEST CASHIER', at, can_verify: who === 'accounts', can_cancel: who !== 'accounts'},
  {id: 'b', req_no: 'SR-0001', party: 'SAMPLE COLD DRINKS', order_no: null, return_date: '2026-12-18', amount: 960, lines: [L('SODA 750 ML', 3, 0, 960)], status: 'VERIFIED', by: 'TEST CASHIER', at, decided_by: 'TEST ACCOUNTS', decided_at: at, return_no: 'RET-0112'}];
const oth = [{kind: 'RET', no: 'RET-0111', date: '2026-12-18', amount: 960, money: true, order_no: 'LXY-01476', same_bill: true, what: 'MAAZA 250 ML 2 CS'}, {kind: 'GODOWN', no: 'GR-0021', date: '2026-12-18', amount: null, money: false, order_no: null, what: 'MAAZA 250 ML 2 case + 12 pcs'}];
const form = {order_id: 'o1', order_no: 'LXY-01476', party: 'SAMPLE TRADERS (OLD CITY)', bill: {invoice_no: 'T-3701', amount: 18575}, items: [{item_id: '1', sku_name: 'MAAZA 250 ML', cases: 10, rate: 480, ppc: 24, returned: 0}, {item_id: '2', sku_name: 'SODA 750 ML', cases: 6, rate: 320, ppc: 12, returned: 0}], skus: [{sku: 'MAAZA 250 ML', ppc: 24, rate: 480}]};
try {
  if (part !== 'button') for (const [k, width, height] of [['phone', 390, 844], ['web', 1366, 800]]) for (const who of ['cashier', 'accounts', null]) {
    const fx = {user: {id: 'u1'}, profile: {id: 'u1', role: who === 'accounts' ? 'accounts' : 'manager', active: true, full_name: 'TEST'}, tables: {lwb_customer_master: [{customer_name: 'SAMPLE TRADERS (OLD CITY)'}]}, rpc: {
      lwb_acc_ret_role: {data: who}, lwb_acc_ret_list: {data: rows(who)}, lwb_party_return_form: {by: 'p_order_id', map: {o1: {data: form}, null: {data: {items: [], skus: form.skus}}}}, lwb_acc_ret_others: {data: oth}, lwb_acc_ret_add: {data: {req_no: 'SR-0003', party: form.party, amount: 480}}, lwb_acc_ret_decide: {data: {return_no: 'RET-0113'}},
      lwb_acc_ret_bills: {data: [{order_id: 'o1', order_no: 'LXY-01476', party: form.party, parent: form.party, invoice_no: 'T-3701', invoice_date: '2026-12-18', bill_amount: 18575}]}}};
    const {p, errors} = await open(b, srv.base, 'sales-return.html', fx, {width, height, scale: 2});
    const shot = async n => { await p.waitForTimeout(300); if (dir) await p.screenshot({path: `${dir}/${n}-${k}.png`}); };
    const fit = async () => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll'), calls = n => p.evaluate(n => __CALLS.filter(c => c.name === n).map(c => c.params), n);
    if (!who) { assert.equal(await p.locator('#sr').count(), 0); assert.equal(await p.locator('#invoiceNo').count(), 1); }
    else { await p.waitForSelector('#sr .cd'); await fit(); assert.equal(await p.locator('#sr .cd').count(), 2); }
    if (who === 'cashier') {
      assert.equal(await p.locator('[data-act=VERIFY]').count(), 0); await shot('1-cashier'); await p.click('[data-new]');
      await p.fill('[data-party]', form.party); await p.waitForSelector('[data-bo]'); await shot('2-pick-bill'); await p.click('[data-bo]');
      await p.waitForSelector('.bc-sku'); assert.equal(await p.locator('[data-cn]').count(), 0, 'no credit note box'); await p.locator('[data-p]').first().click(); await shot('3-new'); await fit();
      assert.equal(await p.innerText('[data-save]'), 'Send to Accounts'); assert.match(await p.innerText('[data-oth]'), /RET-0111.*already off the balance/); await p.click('[data-save]'); await p.click('.erp-dlg-ok'); await p.waitForTimeout(300);
      const [c] = await calls('lwb_acc_ret_add'); assert.equal(c.p.order_id, 'o1'); assert.equal(c.p.items[0].cases, 1); assert.equal((await calls('lwb_party_return_save')).length, 0);
    }
    if (who === 'accounts') { await shot('4-accounts'); await p.click('[data-act=VERIFY]'); await p.waitForSelector('.erp-dlg-ok'); const q = await p.evaluate(() => document.querySelector('.erp-dlg-ok').closest('div[class*=dlg]').parentElement.innerText); assert.match(q, /RET-0111/); assert.doesNotMatch(q, /GR-0021/, 'a stock count is no money'); await p.click('.erp-dlg-ok'); await p.waitForTimeout(300); const [c] = await calls('lwb_acc_ret_decide'); assert.deepEqual([c.p_id, c.p_act], ['a', 'VERIFY']); }
    assert.deepEqual(errors, []);
  }
  // the Return button of the Cashier's Accounts page, phone and web, opens the new return here
  if (part !== 'page') for (const [k, width] of [['phone', 390], ['web', 1366]]) {
    const {p, errors} = await open(b, srv.base, 'accounts-dashboard.html', {user: {id: 'u1'}, profile: {id: 'u1', role: 'cashier', active: true, full_name: 'TEST'}, rpc: {lwb_acc_ret_role: {data: 'cashier'}, lwb_acc_ret_list: {data: []}, lwb_acc_ret_bills: {data: []}, lwb_party_return_form: {data: {items: [], skus: []}}}}, {width, query: '?tab=book#cash'});
    if (dir) await p.locator('#hubActs').screenshot({path: `/tmp/hub-${k}.png`});
    assert.ok(await p.evaluate(() => [...document.querySelectorAll('#hubActs button')].every(x => x.scrollWidth <= x.clientWidth + 1)), 'button text fits');
    await p.locator('#hubActs [data-hub-a=ret]').click(); await p.waitForSelector('.bc-box', {timeout: 8000}); assert.match(p.url(), /sales-return\.html/); assert.deepEqual(errors, []);
  }
  console.log('sales return screens ok');
} finally { await b.close(); await srv.close(); }
