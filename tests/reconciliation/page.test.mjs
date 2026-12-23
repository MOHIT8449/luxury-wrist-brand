import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {serve, REPO} from '../driver-office-ui/harness.mjs';
import {FX, open} from './fixture.mjs';
// reconciliation.html with made-up figures: list, tabs, search, Checked, Verify, Undo, phone layout.
const require = createRequire(import.meta.url);
const {chromium} = require('playwright');
let srv, br;
before(async () => { srv = await serve(REPO); br = await chromium.launch(); });
after(async () => { await br?.close(); await srv?.close(); });
const go = (o = {}, fx = FX()) => open(br, srv.base, 'reconciliation.html', fx, o);
const calls = (p, n) => p.evaluate(n => window.__CALLS.filter(c => c.name === n).map(c => c.params), n);
const over = p => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);

test('all 16 sections in one list, first one with a problem is open', async () => {
  const {p, ctx, errors} = await go();
  assert.equal(await p.locator('#list .rc-s').count(), 16);
  assert.match(await p.textContent('#det h2'), /Bank statement/); assert.equal(await p.locator('#tb tbody tr').count(), 3);
  assert.match(await p.textContent('#det'), /No statement: VARACHHA/); assert.ok(await over(p) <= 0); assert.deepEqual(errors, []); await ctx.close();
});
test('checked needs a reason, goes with its fingerprint', async () => {
  const {p, ctx} = await go({hash: '#sale'});
  await p.locator('[data-m]').first().click(); await p.click('#mG'); assert.match(await p.textContent('#popE'), /Write what/);
  await p.fill('#mN', 'round off'); await p.click('#mG'); await p.waitForFunction(() => !document.querySelector('.rc-m'));
  const [c] = await calls(p, 'lwb_acc_recon_mark'); assert.equal(c.p_note, 'ROUND OFF'); assert.equal(c.p_items.length, 1); assert.ok(c.p_items[0].sig);
  await p.click('#allc'); assert.match(await p.textContent('#bar'), /3 selected/); await p.click('[data-ms]'); await p.fill('#mN', 'all fine'); await p.click('#mG');
  await p.waitForFunction(() => !document.querySelector('.rc-m')); assert.equal((await calls(p, 'lwb_acc_recon_mark'))[1].p_items.length, 3); await ctx.close();
});
test('select all leaves out rows hidden by a column filter', async () => {
  const {p, ctx} = await go({hash: '#sale'});
  await p.evaluate(() => { document.querySelector('#tb tbody tr').style.display = 'none'; }); await p.click('#allc');
  assert.match(await p.textContent('#bar'), /2 selected/); await ctx.close();
});
test('verify: money in bank, not in bank with a reason, cashier bill', async () => {
  const {p, ctx} = await go({hash: '#upi'});
  await p.locator('[data-v]').first().click(); await p.click('#bG'); assert.match(await p.textContent('#popE'), /Choose the bank/);
  await p.selectOption('#bB', '1'); await p.click('#bG'); await p.waitForFunction(() => !document.querySelector('.rc-m'));
  assert.deepEqual((await calls(p, 'lwb_acc_verify_line'))[0], {p_src: 'ENTRY', p_id: 'e1', p_ok: true, p_bank_id: 1, p_note: null});
  await p.locator('[data-v]').first().click(); await p.click('#bX'); assert.match(await p.textContent('#popE'), /reason/);
  await p.fill('#bN', 'wrong slip'); await p.click('#bX'); await p.waitForFunction(() => !document.querySelector('.rc-m')); assert.equal((await calls(p, 'lwb_acc_verify_line'))[1].p_ok, false);
  await p.click('[data-s=sale]'); await p.click('[data-t=WAIT]'); await p.locator('[data-bv]').first().click(); await p.click('.erp-dlg-ok'); await p.waitForFunction(() => window.__CALLS.some(c => c.name === 'lwb_tally_bill_verify'));
  assert.deepEqual((await calls(p, 'lwb_tally_bill_verify'))[0], {p_order_ids: ['o9']}); await ctx.close();
});
test('checked tab shows the reason, undo; search and problem chips', async () => {
  const {p, ctx} = await go({hash: '#sale'});
  await p.click('[data-t=CHECKED]'); assert.match(await p.textContent('#tb'), /Rate cut agreed/); await p.click('[data-u]');
  await p.waitForFunction(() => window.__CALLS.some(c => c.name === 'lwb_acc_recon_unmark'));
  await p.click('[data-t=OPEN]'); await p.fill('#fq', 'shree'); assert.equal(await p.locator('#tb tbody tr').count(), 1); await p.fill('#fq', '');
  await p.locator('[data-w="No Tally bill"]').click(); assert.equal(await p.locator('#tb tbody tr').count(), 1); await ctx.close();
});
test('pallets use the same match as Sheet & Pallet; phone: list, detail, back', async () => {
  const {p, ctx, errors} = await go({width: 390, height: 844});
  assert.equal(await p.locator('#det').isVisible(), false); assert.ok(await over(p) <= 0);
  await p.click('[data-s=pallet]'); assert.equal(await p.locator('#list').isVisible(), false); assert.match(await p.textContent('#det'), /Company statement up to/); assert.ok(await p.locator('#tb tbody tr').count() >= 1); assert.ok(await over(p) <= 0);
  await p.click('[data-back]'); await p.click('[data-s=sale]'); assert.ok(await over(p) <= 0); await p.goBack(); assert.equal(await p.locator('#list').isVisible(), true); assert.deepEqual(errors, []); await ctx.close();
});
test('Sheet & Pallet still opens its Company Match', async () => {
  const {p, ctx, errors} = await open(br, srv.base, 'sheet-pallet.html', FX(), {hash: '#match'});
  assert.deepEqual(errors, []); assert.match(await p.textContent('body'), /26V014[\s\S]*difference -2 P/); await ctx.close();
});
