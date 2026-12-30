// Brand in Edit payment (Mohit, 29 Dec 2026) on the real accounts-books.html with a fake database. SHOTS=<folder> saves pictures.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {open} from '../books-print/fixture.mjs';
const {chromium} = createRequire(import.meta.url)('playwright');
const SHOTS = process.env.SHOTS, P = 'TEST TRADERS (SURAT)', Q = 'AMBER STORES (SURAT)', C = 'c1', R = 'c2', RID = 'r1';
let b;before(async () => {b = await chromium.launch()});after(() => b.close());
const PLAN = {same: false, party: P, to_party: P, moved: false, total: 10800, from_id: C, from: 'COCA-COLA', to_id: R, to: 'RAJNIGANDHA', advance: 0, auto: false, needs_admin: true, why: 'Entered on an old day (22/12)',
  released: [{order_no: 'LXY-01351', invoice_no: '11339', amount: 20}, {order_no: 'LXY-01452', invoice_no: '11415', amount: 10780}], sets: [{order_no: 'LXY-01559', invoice_no: '4034', amount: 10800}]};
const real = (role, plan = PLAN) => D => {
  const L = (d, kind, no, po, debit, credit, company_id, who = P) => ({entry_date: d, entry_kind: kind, customer_name: who, ref_no: no, order_no: po, debit, credit, note: '', created_at: d + 'T10:00:00', company_id});
  D.__role = role;D.lwb_party_billing.today = '2026-12-29';D.lwb_party_billing.orders = [];D.lwb_payment_claim_pending = [];
  D.lwb_party_billing.companies[1].color = '#9a5b00';
  D.lwb_party_billing.receipts = [{receipt_id: RID, party: P, pay_date: '2026-12-22', total: 10800, company_id: C, by: 'ACCOUNTS', at: '2026-12-22T10:00:00', remark: null, modes: [{mode: 'CASH', amount: 10800, ref: null}],
    allocs: [{id: 'a1', order_id: 'x1', order_no: 'LXY-01351', invoice_no: '11339', amount: 20}, {id: 'a2', order_id: 'x2', order_no: 'LXY-01452', invoice_no: '11415', amount: 10780}]}];
  D.lwb_party_ledger_bj = [L('2026-12-19', 'TALLY_BILL', '11339', 'LXY-01351', 20, 0, C), L('2026-12-22', 'TALLY_BILL', '11415', 'LXY-01452', 97175, 0, C), L('2026-12-22', 'PARTY_PAYMENT', 'CASH', null, 0, 10800, C), L('2026-12-23', 'PARTY_PAYMENT', 'CASH', null, 0, 97085, C), L('2026-12-29', 'TALLY_BILL', '11540', 'LXY-01644', 48465, 0, C), L('2026-12-26', 'TALLY_BILL', '4034', 'LXY-01559', 52100, 0, R), L('2026-12-26', 'PARTY_PAYMENT', 'BANK', null, 0, 41300, R), L('2026-12-28', 'TALLY_BILL', '4090', 'LXY-02001', 10800, 0, C, Q)];
  D.lwb_receipt_lines = [{id: 'l1', mode: 'CASH', amount: 10800, ref: null}];
  D.lwb_receipt_edit_check = {locked: true, needs_admin: false, why: 'Cash box was handed over after this entry (22/12 07:57 pm)', cash: 10800, cash_new: 10800};
  D.lwb_receipt_move_check = plan;D.lwb_receipt_edit_move = {};D.lwb_receipt_move_ask = {};
  D.lwb_ledger_edit_log_for = [{ref_id: RID, action: 'BRAND', before: {brand: 'RAJNIGANDHA'}, after: {brand: 'COCA-COLA'}, by: 'Vishal Patel', at: '2026-12-23T10:00:00', reason: 'wrong brand'}];
  return D;
};
const go = async (role, view, plan) => {
  const o = await open(b, 0, '?v=led&party=' + encodeURIComponent(P), view, real(role, plan));
  await o.p.evaluate(() => {ERPShell.confirm = async m => {window.__ask = m;return true};window.confirm = () => true});
  await o.p.evaluate(() => {const r = [...document.querySelectorAll('#box tr[data-r]')].find(x => /10,800/.test(x.textContent) && /22\/12/.test(x.textContent));r.click()});
  await o.p.click('[data-redit]');await o.p.waitForSelector('.ab-rd .bsel');return o;
};
const sent = (p, n) => p.evaluate(n => (window.__calls.filter(c => c[0] === n).at(-1) || [])[1], n);

for (const [name, view] of [['web', {width: 1280, height: 860}], ['phone', {width: 390, height: 844}]]) test(name + ': Admin sees what moves before saving, then saves the brand', async () => {
  const {ctx, p, errors} = await go('admin', view);
  assert.match(await p.textContent('.ab-hist'), /Brand RAJNIGANDHA → COCA-COLA by Vishal Patel/);
  assert.equal(await p.isVisible('.ab-rd-plan'), false);
  if (SHOTS) await p.screenshot({path: `${SHOTS}/${name}-1-edit.png`});
  await p.selectOption('.bsel', R);await p.waitForSelector('.ab-rd-plan table');
  const t = await p.textContent('.ab-rd-plan');
  assert.match(t, /Due again: 11339 ₹20\.00.*11415 ₹10,780\.00/);assert.match(t, /Goes to: 4034 ₹10,800\.00/);
  assert.deepEqual(await p.$$eval('.ab-rd-plan tbody tr', T => T.map(x => [...x.cells].map(c => c.textContent))),
    [['COCA-COLA', '₹37,775Dr', '₹48,575Dr'], ['RAJNIGANDHA', '₹10,800Dr', '₹0'], ['Both together', '₹48,575Dr', '₹48,575Dr']]);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.ab-rd,.ab-rd-plan')].every(x => x.scrollWidth <= x.clientWidth + 1)), 'no sideways scroll');
  if (SHOTS) await p.screenshot({path: `${SHOTS}/${name}-2-brand.png`});
  await p.click('.ab-rd [data-dsave]');await p.waitForFunction(() => window.__calls.some(c => c[0] === 'lwb_receipt_edit_move'));
  const a = await sent(p, 'lwb_receipt_edit_move');assert.equal(a.p_company_id, R);assert.equal(a.p_receipt_id, RID);assert.equal(a.p_lines[0].amount, 10800);
  assert.match(await p.evaluate(() => __ask), /COCA-COLA → RAJNIGANDHA[\s\S]*Party total stays the same/);
  assert.deepEqual(errors, []);await ctx.close();
});

test('Accounts: old payment goes to Admin with a reason; brand put back = plain Save', async () => {
  const {ctx, p, errors} = await go('accounts');
  await p.selectOption('.bsel', R);await p.waitForSelector('.ab-rd-plan table');
  assert.equal(await p.textContent('.ab-rd [data-dsave]'), 'Send to Admin');
  await p.click('.ab-rd [data-dsave]');await p.waitForSelector('.ab-rd-err:not([hidden])');assert.match(await p.textContent('.ab-rd-err'), /write the reason/);
  if (SHOTS) await p.screenshot({path: SHOTS + '/web-3-accounts.png'});
  await p.fill('.ab-rd-r', 'wrong brand');await p.click('.ab-rd [data-dsave]');await p.waitForFunction(() => window.__calls.some(c => c[0] === 'lwb_receipt_move_ask'));
  assert.equal((await sent(p, 'lwb_receipt_move_ask')).p_reason, 'wrong brand');assert.equal(await sent(p, 'lwb_receipt_edit_move'), undefined);
  assert.deepEqual(errors, []);await ctx.close();
});

test('same day, brand not touched: the old save is used; amount change asks the bills again', async () => {
  const {ctx, p} = await go('accounts', undefined, {...PLAN, needs_admin: false, why: null, sets: [], advance: 10800});
  await p.selectOption('.bsel', R);await p.waitForSelector('.ab-rd-plan table');assert.match(await p.textContent('.ab-rd-plan'), /no RAJNIGANDHA bill is due · ₹10,800\.00 advance/);
  await p.fill('.ab-rd .am', '9000');await p.waitForFunction(() => window.__calls.filter(c => c[0] === 'lwb_receipt_move_check').at(-1)[1].p_total === 9000);
  await p.selectOption('.bsel', C);assert.equal(await p.isVisible('.ab-rd-plan'), false);
  await p.evaluate(() => {__D.lwb_receipt_edit = {}});await p.click('.ab-rd [data-dsave]');await p.waitForFunction(() => window.__calls.some(c => c[0] === 'lwb_receipt_edit'));
  assert.equal(await sent(p, 'lwb_receipt_edit_move'), undefined);await ctx.close();
});

const MOVE = {...PLAN, moved: true, to_party: Q, to_id: C, to: 'COCA-COLA', sets: [{order_no: 'LXY-02001', invoice_no: '4090', amount: 10800}]};
const pick = async (p, name) => {await p.click('.ab-rd .pty');await p.fill('.ab-rd .pty', name);await p.dispatchEvent('.ab-rd .ab-list [data-i="0"]', 'mousedown')};
for (const [name, view] of [['web', {width: 1280, height: 860}], ['phone', {width: 390, height: 844}]]) test(name + ': party changed: both balances before saving, then saved', async () => {
  const {ctx, p, errors} = await go('admin', view, MOVE);
  assert.equal(await p.inputValue('.ab-rd .pty'), P);
  await p.click('.ab-rd .pty');await p.fill('.ab-rd .pty', 'amb');
  if (SHOTS) await p.screenshot({path: `${SHOTS}/${name}-1-pick.png`});
  await p.dispatchEvent('.ab-rd .ab-list [data-i="0"]', 'mousedown');await p.waitForSelector('.ab-rd-plan table');
  assert.equal(await p.inputValue('.ab-rd .pty'), Q);
  const T = await p.$$eval('.ab-rd-plan tbody tr', T => T.map(x => [...x.cells].map(c => c.textContent)));
  assert.match(T[0][0], /TEST TRADERS/);assert.deepEqual(T[0].slice(1), ['₹37,775Dr', '₹48,575Dr']);assert.match(T[1][0], /AMBER STORES/);assert.deepEqual(T[1].slice(1), ['₹10,800Dr', '₹0']);
  assert.deepEqual(T[2], ['Both together', '₹48,575Dr', '₹48,575Dr']);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.ab-rd,.ab-rd-plan')].every(x => x.scrollWidth <= x.clientWidth + 1)), 'no sideways scroll');
  if (SHOTS) await p.screenshot({path: `${SHOTS}/${name}-2-party.png`});
  await p.click('.ab-rd [data-dsave]');await p.waitForFunction(() => window.__calls.some(c => c[0] === 'lwb_receipt_edit_move'));
  const a = await sent(p, 'lwb_receipt_edit_move');assert.equal(a.p_party, Q);assert.equal(a.p_company_id, C);
  assert.match(await p.evaluate(() => __ask), /Party TEST TRADERS \(SURAT\) → AMBER STORES \(SURAT\)/);
  assert.deepEqual(errors, []);await ctx.close();
});
test('Accounts: party of an old payment goes to Admin; half typed name keeps the party', async () => {
  const {ctx, p} = await go('accounts', undefined, MOVE);
  await p.click('.ab-rd .pty');await p.fill('.ab-rd .pty', 'xyz');await p.click('.ab-rd-r');assert.equal(await p.inputValue('.ab-rd .pty'), P);assert.equal(await p.isVisible('.ab-rd-plan'), false);
  await pick(p, 'amb');await p.waitForSelector('.ab-rd-plan table');await p.fill('.ab-rd-r', 'wrong party');await p.click('.ab-rd [data-dsave]');
  await p.waitForFunction(() => window.__calls.some(c => c[0] === 'lwb_receipt_move_ask'));assert.equal((await sent(p, 'lwb_receipt_move_ask')).p_party, Q);
  assert.equal(await sent(p, 'lwb_receipt_edit_move'), undefined);await ctx.close();
});
