// Inventory > Damage & Leakage > Party-wise returns with made-up data: node screens.mjs [folder for screenshots]
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {serve, open, REPO} from '../driver-office-ui/harness.mjs';
const {chromium} = createRequire(import.meta.url)('playwright'), dir = process.argv[2], srv = await serve(REPO), b = await chromium.launch();
const S = [['s1', 'MAAZA 600 ML', 24], ['s2', 'THUMS UP 250 ML', 28], ['s3', 'SODA 750 ML', 24]], X = (id, no, party, day, i, o, status = 'VERIFIED') => ({id, no, party, day, status, sku_id: S[i][0], sku_name: S[i][1], per: S[i][2], damage: 0, leak: 0, gasless: 0, expiry: 0, good: 0, ...o});
const rows = [X('1', 'GR-0012', 'SAMPLE TRADERS (OLD CITY)', '2026-12-19', 0, {expiry: 528, dates: [{k: 'expiry', pcs: 240, on: '2026-12-15'}]}), X('1', 'GR-0012', 'SAMPLE TRADERS (OLD CITY)', '2026-12-19', 1, {leak: 14}), X('2', 'GR-0011', 'SAMPLE TRADERS (OLD CITY)', '2026-12-18', 2, {gasless: 24, damage: 12}),
  X('2', 'GR-0011', 'SAMPLE TRADERS (OLD CITY)', '2026-12-18', 0, {expiry: 24}), X('3', 'GR-0010', 'DEMO COLD DRINKS (ADAJAN)', '2026-12-17', 1, {damage: 56}), X('4', 'GR-0009', 'TEST AGENCY', '2026-12-16', 0, {good: 240}), X('5', 'GR-0013', 'TEST AGENCY', '2026-12-19', 0, {leak: 24}, 'WAITING')];
const fx = (o = {}) => ({user: {id: 'u1'}, profile: {role: 'manager', active: true, full_name: 'TEST HEAD'}, tables: {sku_master: S.map(([id, sku_name, pcs_per_case]) => ({id, sku_name, pcs_per_case})), lwb_live_stock: []},
  rpc: {lwb_inventory_ledger: {data: {rows: [], out_lines: [], held_rows: [{sku_id: 's1', bucket: 'DAMAGE', pcs: 48, pending_pcs: 0}]}}, lwb_party_goods_returns: {data: rows}, ...o}});
try {
  for (const [k, width, height] of [['phone', 390, 844], ['small', 360, 740], ['tablet', 768, 1024], ['laptop', 1024, 768], ['web', 1440, 900]]) {
    const {p, errors} = await open(b, srv.base, 'inventory.html', fx(), {width, height, query: '?tab=dmg', scale: dir ? 2 : 1});
    p.setDefaultTimeout(6000);
    const shot = async n => { await p.waitForTimeout(350); if (dir && /phone|web/.test(k)) await p.screenshot({path: `${dir}/${n}-${k}.png`}); }, calls = () => p.evaluate(() => __CALLS.filter(c => c.name === 'lwb_party_goods_returns').length);
    const top = async () => { if (k === 'phone') await p.evaluate(() => scrollTo(0, document.getElementById('tabTitle').getBoundingClientRect().top + scrollY - 70)); };
    const fit = async () => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && document.getElementById('tableBox').scrollWidth <= document.getElementById('tableBox').clientWidth + 1), k + ': no sideways scroll');
    await p.waitForSelector('#sel .pr'); assert.equal(await calls(), 0, 'not asked before it is opened'); await shot('1-tab');
    await p.click('#sel .pr'); await p.waitForSelector('.pr-l tbody tr.row'); assert.equal(await calls(), 1);
    assert.deepEqual(await p.locator('.pr-l thead tr:first-child th').evaluateAll(x => x.map(y => y.textContent)), ['Date', 'Party Name', 'Item Name', 'Quantity', 'Reason for Return', 'Expiry Date']);
    const L = await p.locator('.pr-l tbody tr.row').evaluateAll(x => x.map(r => [...r.cells].map(c => c.textContent)));
    assert.equal(L.length, 8); assert.deepEqual(L.slice(0, 2), [['19/12/2026', 'SAMPLE TRADERS (OLD CITY)', 'MAAZA 600 ML', '10 CS', 'Expiry', '15/12/2026'], ['19/12/2026', 'SAMPLE TRADERS (OLD CITY)', 'MAAZA 600 ML', '12 CS', 'Expiry', 'Not entered']]);
    await fit(); await top(); await shot('2-list');
    if (k === 'web') { const [d] = await Promise.all([p.waitForEvent('download'), p.evaluate(() => exportExcel())]), X = createRequire(import.meta.url)('../../vendor/xlsx-0.20.3.full.min.js'), w = X.read(await readFile(await d.path())), a = X.utils.sheet_to_json(w.Sheets.Returns, {header: 1}); assert.deepEqual(a[3], ['Date', 'Party Name', 'Item Name', 'Quantity', 'Reason for Return', 'Expiry Date']); assert.equal(a.length, 13); }
    await p.click('[data-retby=party]'); await p.waitForSelector('.pr-t tr.sku');
    const names = () => p.locator('.pr-t tr.sku .desc b').allInnerTexts();
    assert.deepEqual(await names(), ['SAMPLE TRADERS (OLD CITY)', 'DEMO COLD DRINKS (ADAJAN)', 'TEST AGENCY']);
    const foot = (await p.innerText('.pr-t tfoot')).replace(/\s+/g, ' ');
    for (const n of ['3 parties', '2.50', '0.50', '1.00', '23.00', '27.00', '10.00']) assert.ok(foot.includes(n), n + ' in ' + foot);
    assert.match(await p.innerText('#tabNote'), /1 return is waiting/); await fit();
    assert.ok(!/Search anything/.test(await p.innerHTML('#page')), 'one search box only');
    await p.locator('.pr-t tr.sku').first().click(); assert.match(await p.innerText('.pr-in'), /MAAZA 600 ML[\s\S]*GR-0012[\s\S]*Expiry 23\.00/); await top(); await shot('3-party'); await fit();
    await p.fill('[data-f=desc]', 'demo'); assert.deepEqual(await names(), ['DEMO COLD DRINKS (ADAJAN)']);
    await p.fill('[data-f=desc]', '');
    await p.click('[data-retby=item]');
    assert.deepEqual(await names(), ['MAAZA 600 ML', 'THUMS UP 250 ML', 'SODA 750 ML']); assert.match(await p.innerText('.pr-t tfoot'), /3 items/);
    await p.locator('.pr-t tr.sku').nth(1).click(); assert.match(await p.innerText('.pr-in'), /DEMO COLD DRINKS[\s\S]*Damage 2\.00[\s\S]*SAMPLE TRADERS[\s\S]*Leakage 0\.50/); await shot('4-item'); await fit();
    await p.click('[data-retby=party]');
    if (k === 'web') {
      const [d] = await Promise.all([p.waitForEvent('download'), p.evaluate(() => exportExcel())]);
      const XLSX = createRequire(import.meta.url)('../../vendor/xlsx-0.20.3.full.min.js'), w = XLSX.read(await readFile(await d.path())), A = n => XLSX.utils.sheet_to_json(w.Sheets[n], {header: 1});
      assert.deepEqual(w.SheetNames, ['Party-wise', 'Party and items', 'Every return']); assert.deepEqual(A('Party-wise').at(-1).slice(0, 8), ['Total', 4, 2.5, 0.5, 1, 23, 27, 10]); assert.equal(A('Party and items').length, 6); assert.equal(A('Every return').length, 7);
    }
    await p.click('#sel [data-act=dmg]'); await p.waitForSelector('#locType'); assert.match(await p.innerText('#tableBox'), /Damage Location/);
    assert.deepEqual(errors, []); await p.context().close();
  }
  const {p} = await open(b, srv.base, 'inventory.html', fx({lwb_party_goods_returns: {data: null, error: 'no answer'}}), {query: '?tab=ret'});
  assert.match(await p.innerText('#tableBox'), /Could not load this report: no answer/);
  console.log('party returns screens ok');
} finally { await b.close(); await srv.close(); }
