import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';

// Approvals > Order change: a change that is already on the PO says so, and the menu arrows stay arrows.
// Made-up names, no live database.
const require = createRequire(import.meta.url), {chromium} = require('playwright');
const root = new URL('../../', import.meta.url);
const TYPES = {html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2'};
const line = {item_id: 'i1', kind: ['QTY'], sku: '300ML COLA', sku_old: '300ML COLA', qty: 330, qty_old: 390, rate: 450, rate_old: 450, diff: -27000};
const chg = (id, no) => ({id, order_id: 'o-' + id, order_no: no, party: 'SAMPLE TRADERS', status: 'WAITING', qty_col: 'approved_qty', lines: [line],
  old_value: 175500, new_value: 148500, diff: -27000, reason: 'Qty change before loading', by: 'ACCOUNTS ONE', requested_at: '2026-11-26T10:40:00Z'});
const po = (qty, amount) => ({data: {qty_col: 'loaded_qty', items: [{item_id: 'i1', sku_name: '300ML COLA', qty, rate: 450}], bill: {invoice_no: '1', amount}}});
const FX = {user: {id: 'u1'}, profile: {id: 'u1', role: 'admin', active: true, full_name: 'Admin One'}, tables: {}, rpc: {
  lwb_bill_change_list: {data: [chg('a', 'PO-1'), chg('b', 'PO-2'), chg('c', 'PO-3')]},
  lwb_bill_change_items: {by: 'p_order_id', map: {'o-a': po(330, 148501), 'o-b': po(390, 175500), 'o-c': po(330, 175500)}},
  lwb_bill_change_decide: {data: {status: 'APPROVED'}}}};
let srv, base, browser;
before(async () => {
  srv = createServer(async (q, s) => {try {const f = decodeURIComponent(new URL(q.url, 'http://x').pathname).slice(1);
    const b = await readFile(new URL(f, root)); s.writeHead(200, {'content-type': TYPES[f.split('.').pop()] || 'application/octet-stream'}); s.end(b)} catch {s.writeHead(404); s.end()}}).listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r)); base = `http://127.0.0.1:${srv.address().port}/`; browser = await chromium.launch();
});
after(async () => {await browser?.close(); srv?.close()});

for (const [name, width, height] of [['web', 1366, 800], ['phone', 390, 844]]) test('Order change already on the PO · ' + name, async () => {
  const ctx = await browser.newContext({viewport: {width, height}, deviceScaleFactor: process.env.SHOT ? 2 : 1, isMobile: width < 600, hasTouch: width < 600}), errors = [];
  const fake = await readFile(new URL('tests/driver-office-ui/fake-supabase.js', root), 'utf8');
  await ctx.route('**/*', r => {const u = new URL(r.request().url());
    if (u.hostname !== '127.0.0.1' || u.pathname === '/whats-new.json') return r.abort();
    if (u.pathname.startsWith('/vendor/supabase-js')) return r.fulfill({contentType: 'text/javascript', body: `window.__FX=${JSON.stringify(FX)};\n${fake}`});
    return r.continue()});
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto(base + 'approvals.html#change'); await p.waitForSelector('.ap-row[data-id="a"]', {timeout: 10000});
  if (name === 'web') {
    const cv = await p.locator('.erp-hn svg.cv').first().evaluate(e => {const s = getComputedStyle(e); return [s.backgroundColor, s.boxShadow, Math.round(parseFloat(s.width))]});
    assert.deepEqual(cv, ['rgba(0, 0, 0, 0)', 'none', 13]);
  }
  const shot = n => process.env.SHOT && p.waitForTimeout(400).then(() => p.screenshot({path: `${process.env.SHOT}/${n}-${name}.png`}));
  await shot('list');
  const open = async id => {await p.locator(`.ap-row[data-id="${id}"] button`, {hasText: 'Approve'}).click(); await p.waitForSelector('.cv-tot')};
  const box = p.locator('.cv-back .cv');
  await open('b'); assert.equal(await p.locator('.cv-same').count(), 0); assert.match(await box.textContent(), /Back to godown/); await p.locator('.cv-x').click();
  await open('c'); assert.match(await p.locator('.cv-same').textContent(), /changes from ₹1,75,500 to ₹1,48,500/); await p.locator('.cv-x').click();
  await open('a'); assert.match(await p.locator('.cv-same').textContent(), /Already on the PO.*Tally bill stays ₹1,48,501/); assert.doesNotMatch(await box.textContent(), /Back to godown/);
  assert.ok((await box.boundingBox()).width <= 680); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll');
  await shot('popup');
  await p.locator('.cv-ft button', {hasText: 'Approve'}).click(); await p.waitForTimeout(400);
  const d = (await p.evaluate(() => window.__CALLS)).filter(c => c.name === 'lwb_bill_change_decide');
  assert.equal(d.length, 1); assert.deepEqual(d[0].params, {p_id: 'a', p_approve: true, p_reply: null});
  assert.deepEqual(errors, []); await ctx.close();
});
