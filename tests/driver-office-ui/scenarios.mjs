// The same steps run on the old copy (golden.json) and on the new code; the results must be identical.
import {open, snap, settle, answer} from './harness.mjs';
import {collectionsFx, returnsFx} from './fixtures.mjs';

const C = 'driver-collections.html', R = 'driver-returns.html';
const empty = {PENDING: [], OUTSTANDING: [], VERIFIED: [], REJECTED: []};
const emptyR = {PENDING_OFFICE: [], APPROVED: [], REJECTED: []};
// The shell wraps tables on its next frame and Dial Book batches lookups after 150 ms.
// Sample the settled UI on both builds, including the resulting lookup calls.
const tabs = async (p, list) => { const out = {}; for (const s of list) { await p.click(`.tab[data-status=${s}]`); await settle(p); out[s] = await snap(p); } return out; };
const search = async (p, q) => { await p.fill('#search', q); await p.waitForTimeout(150); return snap(p); };
const clickIn = (p, card, text) => p.locator('#list .card, #list .vcard').nth(card).locator('button', {hasText: text}).click();

// Godown Manager with one approved return to count, and two SKUs in SKU Master.
export const countFx = (data, photo = {data: 1}) => { const fx = returnsFx({role: 'warehouse', rpc: {lwb_return_verify_list: {data: []}, lwb_return_count: {data}, lwb_gate_return_add: {data}, lwb_gate_photo_add: photo,
  lwb_return_receive_lines: {data: [{item_id: 'i4', sku_name: 'COKE 750', reason: 'DAMAGE', qty_pcs: 240, pcs_per_case: 24, default_bucket: 'DAMAGE', sku_id: 's1'}]}}});
  fx.tables.sku_master = [{sku_name: 'COKE 750', pcs_per_case: 24}, {sku_name: 'RAJNIGANDHA 4G', pcs_per_case: 12}]; return fx; };
const box = (p, l, i) => p.locator(`#rcvBody td[data-l="${l}"] input`).nth(i);
export const fillCount = async p => { await p.click('.tab[data-status=APPROVED]'); await settle(p);
  await p.locator('#list button', {hasText: /count|receive|check/i}).first().click({timeout: 4000}); await p.waitForSelector('#rcvBody td[data-l="Expiry"]'); await p.waitForSelector('#rcvBody .erp-data-scroll'); // the shell wraps the table a frame later
  await box(p, '✓ Good', 0).fill('8'); await box(p, 'Expiry', 0).fill('1'); await box(p, 'Expiry', 1).fill('3'); };
// 29 Dec 2026: one form for returns (gate-return.js); expired goods need a photo, here through the phone camera's own input.
const PIC = new URL('../../app-icon-192.png', import.meta.url).pathname;
const line = async (p, i, sku, why, cs, pcs) => { const f = k => p.locator(`.gr [data-r="${i}"][data-k=${k}]`); await f('sku').fill(sku); await f('why').selectOption(why); await f('cs').fill(cs); await f('pc').fill(pcs); };
export const fillNoBill = async p => { await p.click('#addNb'); await p.fill('.gr [data-f=party]', 'OLD PARTY & CO');
  await line(p, 0, 'COKE 750', 'good', '2', ''); await p.click('.gr [data-g=more]'); await line(p, 1, 'coke 750', 'exp', '1', '5'); };
const sendNoBill = async p => { await p.click('.gr [data-g=send]'); await p.locator('.sh input[type=file]').setInputFiles(PIC); await p.click('.sh .ok:not([disabled])'); await p.waitForFunction(() => document.querySelector('.gr-ok') || document.querySelector('.gr-e')?.textContent);
  await settle(p); const r = JSON.parse(JSON.stringify(await snap(p)).replace(/(DAMAGE\/)[^"]+/g, '$1PHOTO')); return {...r, form: await p.evaluate(() => (document.querySelector('.gr-ok') || document.querySelector('.gr-e')).textContent)}; };

export const SCENARIOS = [
  // ---------- Driver Collections ----------
  {name: 'col-accounts-1366', page: C, fx: collectionsFx()},
  {name: 'col-accounts-390', page: C, fx: collectionsFx(), opts: {width: 390, height: 844}},
  {name: 'col-tabs', page: C, fx: collectionsFx(), run: p => tabs(p, ['OUTSTANDING', 'VERIFIED', 'REJECTED', 'PENDING'])},
  {name: 'col-search', page: C, fx: collectionsFx(), run: async p => ({ganesh: await search(p, 'ganesh'), driver: await search(p, 'suresh'), none: await search(p, 'zzz')})},
  {name: 'col-order-link', page: C, fx: collectionsFx(), opts: {query: '?order=o5'}, run: async p => ({open: await snap(p), all: (await p.click('#onlyAll'), await settle(p), await snap(p))})},
  {name: 'col-order-link-gone', page: C, fx: collectionsFx(), opts: {query: '?order=nope'}},
  {name: 'col-manager-view-only', page: C, fx: collectionsFx({role: 'manager'})},
  {name: 'col-admin', page: C, fx: collectionsFx({role: 'admin'})},
  {name: 'col-sales-refused', page: C, fx: collectionsFx({role: 'sales'})},
  {name: 'col-warehouse-refused', page: C, fx: collectionsFx({role: 'warehouse'})},
  {name: 'col-inactive-refused', page: C, fx: collectionsFx({active: false})},
  {name: 'col-empty', page: C, fx: collectionsFx({lists: empty}), run: p => tabs(p, ['PENDING', 'OUTSTANDING', 'VERIFIED'])},
  {name: 'col-load-error', page: C, fx: collectionsFx({listError: 'permission denied for function'})},
  {name: 'col-reject', page: C, fx: collectionsFx(), run: async p => { await clickIn(p, 0, 'Reject'); await answer(p, '  wrong cash count  '); return snap(p); }},
  {name: 'col-reject-short-reason', page: C, fx: collectionsFx(), run: async p => { await clickIn(p, 0, 'Reject'); await answer(p, 'ab'); return snap(p); }},
  {name: 'col-reject-cancel', page: C, fx: collectionsFx(), run: async p => { await clickIn(p, 0, 'Reject'); await p.click('.erp-dlg-no'); await p.waitForTimeout(200); return snap(p); }},
  {name: 'col-reject-fails', page: C, fx: collectionsFx({rpc: {lwb_review_driver_collection: {data: null, error: 'already verified'}}}),
    run: async p => { await clickIn(p, 0, 'Reject'); await answer(p, 'wrong cash'); return snap(p); }},
  {name: 'col-receive-cash', page: C, fx: collectionsFx(), run: async p => {
    await clickIn(p, 0, 'Receive money');
    const form = await p.evaluate(() => ({who: recvWho.textContent, bill: recvBill.textContent, cash: recvCash.textContent, total: recvTotal.textContent, out: recvOut.textContent}));
    await p.click('#recvSave'); await answer(p, null); return {form, after: await snap(p)}; }},
  {name: 'col-receive-upi-checks', page: C, fx: collectionsFx(), run: async p => {
    await clickIn(p, 2, 'Receive money');
    const errs = [];
    await p.fill('#recvRef', ''); await p.click('#recvSave'); errs.push(await p.textContent('#recvErr'));
    await p.fill('#recvRef', 'UTR12345'); await p.click('#recvSave'); errs.push(await p.textContent('#recvErr'));
    await p.check('#recvChecked'); await p.fill('#recvNote', '<b>note</b>'); await p.click('#recvSave'); await answer(p, null);
    return {errs, after: await snap(p)}; }},
  {name: 'col-receive-nothing', page: C, fx: collectionsFx(), run: async p => {
    await clickIn(p, 1, 'Receive money'); await p.click('#recvSave'); return {err: await p.textContent('#recvErr'), s: await snap(p)}; }},
  {name: 'col-receive-fails', page: C, fx: collectionsFx({rpc: {lwb_office_receive_driver_payment: {data: null, error: 'function lwb_office_receive_driver_payment does not exist'}}}),
    run: async p => { await clickIn(p, 0, 'Receive money'); await p.click('#recvSave'); await answer(p, null);
      return {err: await p.textContent('#recvErr'), open: !(await p.evaluate(() => recv.hidden)), saveEnabled: await p.isEnabled('#recvSave'), s: await snap(p)}; }},
  // ---------- Driver Return Approval ----------
  {name: 'ret-manager-1366', page: R, fx: returnsFx()},
  {name: 'ret-manager-390', page: R, fx: returnsFx(), opts: {width: 390, height: 844}},
  {name: 'ret-tabs', page: R, fx: returnsFx(), run: p => tabs(p, ['APPROVED', 'REJECTED', 'VERIFY', 'PENDING_OFFICE'])},
  {name: 'ret-search', page: R, fx: returnsFx(), run: async p => ({big: await search(p, 'big bazar'), none: await search(p, 'zzz'),
    verify: (await p.click('.tab[data-status=VERIFY]'), await search(p, 'vijay'))})},
  {name: 'ret-order-link-verify', page: R, fx: returnsFx(), opts: {query: '?order=o4'}},
  {name: 'ret-order-link-gone', page: R, fx: returnsFx(), opts: {query: '?order=nope'}},
  {name: 'ret-accounts-view-only', page: R, fx: returnsFx({role: 'accounts'}), run: p => tabs(p, ['PENDING_OFFICE', 'APPROVED', 'VERIFY'])},
  {name: 'ret-warehouse', page: R, fx: returnsFx({role: 'warehouse'}), run: p => tabs(p, ['PENDING_OFFICE', 'APPROVED', 'VERIFY'])},
  {name: 'ret-admin', page: R, fx: returnsFx({role: 'admin'})},
  {name: 'ret-sales-verify-only', page: R, fx: returnsFx({role: 'sales'})},
  {name: 'ret-driver-refused', page: R, fx: returnsFx({role: 'driver'})},
  {name: 'ret-cashier-refused', page: R, fx: returnsFx({role: 'cashier'})},
  {name: 'ret-empty', page: R, fx: returnsFx({lists: emptyR}), run: p => tabs(p, ['PENDING_OFFICE', 'APPROVED'])},
  {name: 'ret-load-error', page: R, fx: returnsFx({listError: 'permission denied'})},
  {name: 'ret-no-verify-sql', page: R, fx: returnsFx({verify: false})},
  {name: 'ret-approve', page: R, fx: returnsFx(), run: async p => { await clickIn(p, 0, 'Approve'); await answer(p, null); return snap(p); }},
  {name: 'ret-reject', page: R, fx: returnsFx(), run: async p => { await clickIn(p, 2, 'Reject'); await answer(p, 'not damaged'); return snap(p); }},
  {name: 'ret-approve-fails', page: R, fx: returnsFx({rpc: {lwb_review_driver_return: {data: null, error: 'return already reviewed'}}}),
    run: async p => { await clickIn(p, 0, 'Approve'); await answer(p, null); return snap(p); }},
  {name: 'ret-verify-count', page: R, fx: returnsFx(), run: async p => { await p.click('.tab[data-status=VERIFY]'); await clickIn(p, 0, 'Verify & add'); await answer(p, null); return snap(p); }},
  {name: 'ret-send-back-no-note', page: R, fx: returnsFx(), run: async p => { await p.click('.tab[data-status=VERIFY]'); await clickIn(p, 0, 'Send back'); await p.waitForTimeout(150); return snap(p); }},
  // Expiry on both count forms (22 Dec 2026, lwb_return_expiry_setup.sql): what is sent, and the warning when the SQL has not run.
  {name: 'ret-count-expiry', page: R, fx: countFx({expiry_pcs: 27}), run: async p => { await fillCount(p); await p.click('#rcvOk'); await answer(p, null); return snap(p); }},
  {name: 'ret-no-bill-expiry', page: R, fx: countFx({id: 'r2', return_no: 'GR-0002', salesman: true, expiry_pcs: 29}), run: async p => { await fillNoBill(p); return sendNoBill(p); }},
  {name: 'ret-no-bill-photo-fails', page: R, fx: countFx({id: 'r2', return_no: 'GR-0002', salesman: true}, {data: null, error: 'File not found.'}), run: async p => { await fillNoBill(p); return sendNoBill(p); }},
];

export async function runScenario(browser, base, s) {
  const {p, ctx, blocked, errors} = await open(browser, base, s.page, s.fx, s.opts || {});
  try {
    const result = s.run ? await s.run(p) : await snap(p);
    return {url: new URL(p.url()).pathname + new URL(p.url()).search, result, blocked: [...new Set(blocked)].sort(), errors};
  } finally { await ctx.close(); }
}
