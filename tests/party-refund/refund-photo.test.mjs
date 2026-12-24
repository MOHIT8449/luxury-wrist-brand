import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';

// Add entry > Cash Out > Party refund: a proof photo / screenshot can be attached (no bill no., no GST). Made-up names, no live database.
const require = createRequire(import.meta.url), {chromium} = require('playwright');
const root = new URL('../../', import.meta.url), CO = '00000000-0000-4000-9000-00000000000b';
const TYPES = {html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2'};
const FX = {user: {id: 'u1'}, profile: {id: 'u1', role: 'admin', active: true, full_name: 'Admin One'}, tables: {lwb_companies: [{id: CO, name: 'COCA-COLA', active: true}]}, rpc: {
  lwb_acc_dashboard: {data: {today: '2026-12-24', is_admin: true, can_check: true, opening: 500000, closing: 500000, closing_set: true, lines: [], pending: [], closes: [], holders: [], banks: [],
    categories: [{id: 43, kind: 'OUT', name: 'PARTY REFUND', active: true, sort: 1}, {id: 7, kind: 'OUT', name: 'OFFICE EXPENSE', active: true, sort: 2}]}},
  lwb_acc_extras: {data: {entries: {}, staff_heads: [], payees: [], parties: ['SAMPLE TRADERS']}},
  lwb_party_billing: {data: {orders: [], groups: [], receipts: [], advance: {}, advance_b: [], openings: {}, companies: [{id: CO, name: 'COCA-COLA', active: true}], parties: ['SAMPLE TRADERS']}},
  lwb_party_ledger_bal: {data: [{party: 'SAMPLE TRADERS', company_id: CO, bal: -50000}]},
  lwb_acc_party_refund: {data: 'e1'}}};
let srv, base, browser;
before(async () => {
  srv = createServer(async (q, s) => {try {const f = decodeURIComponent(new URL(q.url, 'http://x').pathname).slice(1);
    const b = await readFile(new URL(f, root)); s.writeHead(200, {'content-type': TYPES[f.split('.').pop()] || 'application/octet-stream'}); s.end(b)} catch {s.writeHead(404); s.end()}}).listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r)); base = `http://127.0.0.1:${srv.address().port}/`; browser = await chromium.launch();
});
after(async () => {await browser?.close(); srv?.close()});

async function open(width, height, scale = 1) {
  const ctx = await browser.newContext({viewport: {width, height}, deviceScaleFactor: scale, isMobile: width < 600, hasTouch: width < 600}), errors = [];
  const fake = await readFile(new URL('tests/driver-office-ui/fake-supabase.js', root), 'utf8');
  await ctx.route('**/*', r => {const u = new URL(r.request().url());
    if (u.hostname !== '127.0.0.1') return r.abort();
    if (u.pathname.startsWith('/vendor/supabase-js')) return r.fulfill({contentType: 'text/javascript', body: `window.__FX=${JSON.stringify(FX)};\n${fake}\n;(()=>{const c=supabase.createClient(),f=c.storage.from;c.storage.from=b=>({...f(b),upload:async p=>{__CALLS.push({type:'upload',bucket:b,path:p});return {data:{path:p},error:null}}})})();`});
    return r.continue()});
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.clock.setFixedTime(new Date('2026-12-24T06:30:00Z')); await p.goto(base + 'accounts-dashboard.html?new=OUT');
  await p.waitForSelector('#eCat', {timeout: 8000}).catch(() => {});
  assert.ok(await p.locator('#eCat').count(), 'Add entry is open. ' + errors.join(' | ') + (await p.textContent('#msg').catch(() => '')));
  return {p, ctx, errors};
}
for (const [name, w, h] of [['web', 1366, 900], ['phone', 390, 844]]) test('Party refund: proof photo is attached and saved · ' + name, async () => {
  const {p, ctx, errors} = await open(w, h, process.env.SHOT ? 2 : 1);
  const see = id => p.locator(id).isVisible();
  await p.selectOption('#eCat', {label: 'OFFICE EXPENSE'}); await p.evaluate(() => {document.querySelector('#eMore').open = true});
  assert.equal(await see('#eBillBox'), true); assert.equal(await see('#eGstWrap'), true);
  await p.fill('#eBill', 'B-9'); await p.check('#eGst');
  await p.selectOption('#eCat', {label: 'PARTY REFUND'});
  assert.equal(await see('#eMore'), true); assert.equal(await see('#eBillBox'), false); assert.equal(await see('#eGstWrap'), false);
  assert.match(await p.textContent('#eMore summary'), /Proof photo \/ screenshot/);
  await p.fill('#eParty', 'SAMPLE TRADERS'); await p.keyboard.press('Tab'); await p.fill('#eAmt', '5000'); await p.fill('#eRemark', 'Old account settled');
  await p.setInputFiles('#eGal', new URL('app-icon-192.png', root).pathname);
  assert.equal(await p.locator('#ePhs img').count(), 1);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll');
  if (process.env.SHOT) {await p.locator('#ePhs').scrollIntoViewIfNeeded(); await p.waitForTimeout(300); await p.screenshot({path: `${process.env.SHOT}/refund-photo-${name}.png`})}
  await p.locator('[data-ok]').last().click(); await p.getByRole('button', {name: 'Save refund'}).click(); await p.waitForTimeout(500);
  const calls = await p.evaluate(() => window.__CALLS), up = calls.filter(c => c.type === 'upload'), s = calls.find(c => c.name === 'lwb_acc_party_refund');
  assert.equal(up.length, 1); assert.equal(up[0].bucket, 'lwb-acc-bills'); assert.ok(s, 'refund saved');
  assert.deepEqual(s.params.p.photos, [up[0].path]); assert.equal(s.params.p.amount, 5000); assert.equal(s.params.p.gst_bill, false); assert.equal(s.params.p.ref, '');
  assert.deepEqual(errors, []); await ctx.close();
});
