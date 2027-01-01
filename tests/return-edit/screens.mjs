// The Returns page: Edit on a return that is not verified yet. Checks the page and takes screenshots: node screens.mjs <folder>
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {serve, REPO} from '../driver-app/harness.mjs';
import {open} from '../driver-office-ui/harness.mjs';
import {returnsFx} from '../driver-office-ui/fixtures.mjs';
const {chromium} = createRequire(import.meta.url)('playwright'), dir = process.argv[2], srv = await serve(REPO), b = await chromium.launch();
const line = (sku, per, o) => ({sku_name: sku, per, good: 0, damage: 0, gasless: 0, leak: 0, expiry: 0, ...o}), at = '2026-12-19T05:40:00Z', later = '2026-12-19T06:05:00.123456+00:00';
const base = {return_no: 'GR-0037', party: 'SAMPLE TRADERS (OLD CITY)', po_no: 'PO-1041', status: 'WAITING', salesman: 'TEST SALESMAN', count_by: 'TEST GODOWN', count_at: at};
const L1 = [line('MAAZA 600 ML', 24, {expiry: 528, dates: [{k: 'expiry', pcs: 240, on: '2026-12-15'}]}), line('THUMS UP 250 ML', 24, {leak: 11}), line('SODA 750 ML', 12, {leak: 2})];
const list = who => [{...base, id: 'g1', lines: L1, seen: at, can_edit: who !== 'manager', can_cancel: true, can_verify: who !== 'warehouse'},
  {...base, id: 'g2', return_no: 'GR-0036', party: 'SAMPLE COLD DRINKS', lines: [line('MAAZA 600 ML', 24, {good: 240})], seen: later, edit_at: later, edit_by: 'TEST GODOWN', edit_prev: [line('MAAZA 600 ML', 24, {good: 288})], can_edit: who !== 'manager', can_cancel: true, can_verify: who !== 'warehouse'},
  {...base, id: 'g3', return_no: 'GR-0035', status: 'VERIFIED', lines: [line('SODA 750 ML', 12, {good: 12})], verify_by: 'TEST HEAD', verify_at: later, can_edit: false, can_cancel: false, can_verify: false}];
try {
  for (const [k, width, height] of [['phone', 390, 844], ['web', 1366, 800]]) for (const who of ['warehouse', 'manager', 'admin']) {
    const f = returnsFx({role: who, rpc: {lwb_return_verify_list: {data: []}, lwb_gate_return_list: {data: list(who)}, lwb_gate_return_add: {data: {return_no: 'GR-0037', expiry_pcs: 480}}, lwb_return_verify_seen: {data: {status: 'VERIFIED', lines: 3}}}});
    f.tables.sku_master = [['MAAZA 600 ML', 24], ['THUMS UP 250 ML', 24], ['SODA 750 ML', 12]].map(([sku_name, pcs_per_case]) => ({sku_name, pcs_per_case}));
    const {p, errors} = await open(b, srv.base, 'driver-returns.html', f, {width, height, query: '?verify=1'});
    const shot = async n => { await p.waitForTimeout(300); if (dir) await p.screenshot({path: `${dir}/${n}-${k}.png`}); }, fit = async () => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll');
    const calls = n => p.evaluate(n => __CALLS.filter(c => c.name === n).map(c => c.args || c.a || c.params || c.payload), n), edits = p.getByRole('button', {name: '✎ Edit', exact: true});
    assert.equal(await edits.count(), who === 'manager' ? 0 : 2, who + ': Edit only before verify'); await fit();
    assert.match(await p.innerText('#list'), /Changed by TEST GODOWN[\s\S]*Before: MAAZA 600 ML Good 12 CS/);
    if (who === 'warehouse') {
      await shot('1-list'); await edits.first().click(); assert.match(await p.innerText('#rcvTitle'), /Edit return · GR-0037/); assert.equal(await p.innerText('#rcvOk'), '✓ Save changes');
      assert.deepEqual(await p.locator('.nb-why').evaluateAll(x => x.map(y => y.value)), ['expiry', 'expiry', 'leak', 'leak']); assert.deepEqual(await p.locator('.nb-on input').evaluateAll(x => x.map(y => y.value)), ['2026-12-15', '', '', '']); await p.locator('.nb-on input').nth(1).fill('2026-12-20'); await p.getByLabel('Cases').first().fill('20'); await shot('2-edit'); await fit();
      await p.click('#rcvOk'); await p.waitForTimeout(400); const [c] = await calls('lwb_gate_return_add'); assert.deepEqual([c.p.id, c.p.seen, c.p.lines[0].exp_cs], ['g1', at, 32]); assert.deepEqual(c.p.lines[0].dates, [{k: 'exp', cs: 20, pcs: 0, on: '2026-12-15'}, {k: 'exp', cs: 12, pcs: 0, on: '2026-12-20'}]); assert.match(await p.innerText('#message'), /GR-0037 changed/);
    } else { if (who === 'manager') await shot('3-sales-head'); else await shot('4-admin'); }
    if (who === 'manager') {
      await p.getByRole('button', {name: /Verify & add to stock/}).nth(1).click(); await p.waitForTimeout(400);
      await p.locator('.erp-dlg-ok').click(); await p.waitForTimeout(400);
      const [c] = await calls('lwb_return_verify_seen'); assert.deepEqual([c.p_kind, c.p_id, c.p_ok, c.p_seen], ['NB', 'g2', true, later]);
    }
    assert.deepEqual(errors, []);
  }
  console.log('return edit screens ok');
} finally { await b.close(); await srv.close(); }
