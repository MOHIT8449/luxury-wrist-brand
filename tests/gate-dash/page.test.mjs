import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {serve, open, REPO} from '../driver-office-ui/harness.mjs';

// Real dashboard.html and gate-pass.html with a stand-in database. SHOTS=folder also saves screenshots.
const T = h => `2026-12-19T0${h}:10:00Z`, it = (s, q, u = 'CASE') => ({s, q, u});
const po = (n, party, state, veh, driver, items, x = {}) => ({id: 'o' + n, no: 'LXY-10' + n, party, state, veh, driver, mobile: '9800000001', bay: 'Shutter B', load_at: T(5), loaded_at: T(4), out_at: ['ROAD', 'DELIVERED'].includes(state) ? T(5) : null, items, ...x});
const sales = [po(1, 'SHREE STORE', 'GATE', 'GJ05AB1234', 'RAMESH', [it('COCA-COLA 250 ML', 80), it('KINLEY 1 L', 40)]), po(2, 'PATEL TRADERS', 'GATE', 'GJ05AB1234', 'RAMESH', [it('THUMS UP 250 ML', 80)]),
  po(3, 'KRISHNA AGENCY', 'LOADING', 'GJ05CD5678', 'SURESH', [it('COCA-COLA 250 ML', 60)]), po(4, 'VARUN AGENCY', 'ROAD', 'GJ05EF9012', 'IMRAN', [it('SPRITE 750 ML', 45), it('RAJNIGANDHA 4G', 6, 'BOX')]),
  po(5, 'SHIV TRADERS', 'DELIVERED', 'GJ05EF9012', 'IMRAN', [it('COCA-COLA 250 ML', 30)]), po(6, 'OM <b>COLD</b> DRINKS', 'PENDING', 'GJ05GH3456', 'KIRAN', [it('FANTA 250 ML', 25)])];
const purchase = [{id: 'p1', inv: '26-4410', sup: 'COCA-COLA COMPANY', day: '2026-12-19', veh: 'GJ06AX1190', driver: 'BHARAT', mobile: '98', in_at: T(4), checked_at: null, items: [it('COCA-COLA 250 ML', 900), it('KINLEY 1 L', 350)]},
  {id: 'p2', inv: '26-4411', sup: 'COCA-COLA COMPANY', day: '2026-12-19', veh: 'GJ06AZ7734', driver: 'SALIM', mobile: '98', in_at: T(3), checked_at: T(4), items: [it('THUMS UP 250 ML', 1100)]}];
const day = x => ({day: '2026-12-19', from: '2026-12-19', to: '2026-12-19', holder: true, sales, purchase, returns: {todo: 2, done: 1}, pallet: {out_p: 18, out_s: 10, back_p: 10, back_s: 4}, cash: {wait: 1, ok: 1, done: 2},
  guest: {inside: 2, n: 5}, audit: {done: 0, draft: 0, nights: 1}, task: {open: 3, late: 1, urgent: 1}, labour: 15, stock: [{s: 'COCA-COLA 250 ML', c: 1840, p: 6}, {s: 'KINLEY 1 L', c: 2106, p: 0}], ...x});
const board = {role: 'warehouse', is_holder: true, can_out: true, can_act: true, holder: {user_id: 'u1', name: 'MAHESH', since: T(3)}, gms: [], returns: [], purchases: [], out_today: [], out_wait: [], log: []};
const fx = (role = 'warehouse', holder = true) => ({user: {id: 'u1'}, profile: {id: 'u1', role, active: true, full_name: 'MAHESH'}, rpc: {
  lwb_gate_board: {data: {...board, role, is_holder: holder}}, lwb_loading_qty_list: {data: []}, lwb_driver_pending_list: {data: []}, lwb_dtrip_live: {data: {trips: []}}, lwb_gate_bill_info: {data: {}},
  lwb_gate_dash: {by: 'p_range', map: {TODAY: {data: day()}, YDAY: {data: day({from: '2026-12-18', to: '2026-12-18', sales: sales.slice(4, 5), purchase: purchase.slice(1)})},
    WEEK: {data: day({from: '2026-12-13', to: '2026-12-19'})}}}}});
let srv, b;
before(async () => { srv = await serve(REPO); b = await chromium.launch(process.env.CHROMIUM ? {executablePath: process.env.CHROMIUM} : {}); if (process.env.SHOTS) await mkdir(process.env.SHOTS, {recursive: true}); });
after(async () => { await b?.close(); srv?.close(); });
const go = async (page, f, w, h, query = '') => { const x = await open(b, srv.base, page, f, {width: w, height: h, query, scale: process.env.SHOTS ? 2 : 1}); await x.p.waitForSelector('#gateDash .gd-b', {timeout: 8000}); return x; };
const shot = (p, n) => process.env.SHOTS ? p.screenshot({path: `${process.env.SHOTS}/${n}.png`}) : null;
const box = (p, t) => p.locator('.gd-b', {hasText: t}).innerText(), flat = s => s.replace(/\s+/g, ' ');
const noScroll = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

for (const [n, w, h] of [['phone', 390, 1180], ['web', 1366, 800]]) test('Dashboard of the holder: boxes, days, details (' + n + ')', async () => {
  const {p, ctx, errors} = await go('dashboard.html', fx(), w, h);
  assert.equal(await p.locator('.gd-b').count(), 15); assert.match(flat(await p.locator('.gd-out').innerText()), /Pending out for delivery 1 vehicle · 2 PO at the gate 1/); assert.equal(await p.locator('.gd-out').getAttribute('href'), 'gate-pass.html?tab=out'); assert.equal(await p.locator('.rd-gflow').count(), 0);
  assert.match(flat(await box(p, 'Today sales')), /6 1 delivered · 4 pending/); assert.match(flat(await box(p, 'Out for delivery')), /1 1 at the gate/);
  assert.equal(await p.locator('.lh-tiles:visible, .lh-chips:visible, .la-grid:visible').count(), 0);
  assert.match(flat(await box(p, 'Coca-Cola stock')), /3,946 cases/); assert.ok(await noScroll(p)); await shot(p, '1-boxes-' + n);
  await p.click('[data-gdo=sales]'); const d = p.locator('.gd-d');
  assert.match(await d.innerText(), /OM <b>COLD<\/b> DRINKS/); await shot(p, '2-sales-order-' + n);
  await p.click('[data-gdt=item]'); assert.match(flat(await d.innerText()), /COCA-COLA 250 ML 3 orders 170 cs/); await shot(p, '3-sales-item-' + n);
  await p.click('[data-gdt=sum]'); assert.match(flat(await d.innerText()), /Quantity 360 cs \+ 6 IC/);
  assert.ok(await d.evaluate(x => x.querySelector('.gd-db').scrollWidth <= x.clientWidth)); assert.doesNotMatch(await d.innerText(), /₹/);
  await p.click('[data-gdx]');
  await p.click('[data-gdo=loading]'); assert.match(flat(await d.innerText()), /Shutter B · GJ05CD5678/); await shot(p, '4-loading-' + n); await p.click('[data-gdx]');
  await p.click('[data-gdo=purchase]'); assert.match(flat(await d.innerText()), /Bill 26-4410 .* 1,250 cs/); await shot(p, '5-purchase-' + n); await p.click('[data-gdx]');
  for (const id of ['out', 'stock', 'people']) { await p.click(`[data-gdo=${id}]`); assert.ok((await d.innerText()).length > 60); await p.click('[data-gdx]'); }
  await p.click('[data-gdr=YDAY]'); await p.waitForTimeout(200); assert.match(flat(await box(p, 'Sales')), /1 1 delivered/);
  await p.click('[data-gdr=WEEK]'); await p.waitForTimeout(200); assert.match(flat(await box(p, 'Night audit')), /0\/1/);
  assert.deepEqual(await p.evaluate(() => window.__CALLS.filter(c => c.name === 'lwb_gate_dash').map(c => c.params.p_range)), ['TODAY', 'YDAY', 'WEEK']);
  assert.deepEqual(errors, []); await ctx.close();
});
test('only the holder gets the boxes; his icon rows, name row and duty line are gone; bottom bar', async () => {
  const x = await go('dashboard.html', fx(), 390, 1180);
  for (const c of ['.la-grid', '.lh-tiles', '.lh-chips', '#dashboard .erp-pagehead', '.rd-duty']) assert.equal(await x.p.locator(c + ':visible').count(), 0, c);
  assert.deepEqual(await x.p.locator('.erp-bnav a').allInnerTexts().then(a => a.map(t => t.trim())), ['Today', 'Sales', 'Purchase', 'Stock', 'More']); await x.ctx.close();
  const z = await open(b, srv.base, 'dashboard.html', fx('warehouse', false), {width: 390, height: 1180}); await z.p.waitForTimeout(800); assert.equal(await z.p.locator('#gateDash').count(), 0);
  assert.ok(await z.p.locator('.la-grid').isVisible()); assert.ok(await z.p.locator('.rd-duty').isVisible()); await z.ctx.close();
});
