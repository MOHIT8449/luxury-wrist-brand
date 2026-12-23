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
const car = (veh, inv, x = {}) => ({day: '2026-12-19', veh, inv, driver: 'BHARAT', mobile: '9800000001', p: 22, s: 20, id: null, head: true, by: null, full: true, ...x});
const reg = {can_count: true, plan: [{day: '2026-12-19', expected: 4, vehicles: null, drivers: null, labour: null, by: 'MAHESH', at: T(3)}], vehicles: [car('GJ06AX1190', '26-4410'), car('GJ27TT4028', '26-4412', {driver: null, mobile: null, p: null, s: null, full: false}), car('GJ06BB0004', '26-4413', {id: 9, head: false, by: 'MAHESH', p: null, s: null})]};
const board = {role: 'warehouse', is_holder: true, can_out: true, can_act: true, holder: {user_id: 'u1', name: 'MAHESH', since: T(3)}, gms: [], returns: [], purchases: [], out_today: [], out_wait: [], log: []};
const fx = (role = 'warehouse', holder = true) => ({user: {id: 'u1'}, profile: {id: 'u1', role, active: true, full_name: 'MAHESH'}, rpc: {
  lwb_gate_board: {data: {...board, role, is_holder: holder}}, lwb_loading_qty_list: {data: []}, lwb_driver_pending_list: {data: []}, lwb_dtrip_live: {data: {trips: []}}, lwb_gate_bill_info: {data: {}},
  lwb_gate_reg: {data: reg}, lwb_gate_reg_save: {data: {...reg, plan: [{...reg.plan[0], vehicles: 6, drivers: 6, labour: 15}], vehicles: reg.vehicles.map(v => ({...v, full: true, p: v.p ?? 5, s: v.s ?? 0}))}},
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
  assert.equal(await p.locator('.gd-b').count(), 15); assert.equal(await p.locator('.rd-gflow').count(), 0);
  assert.match(flat(await box(p, 'Today sales')), /6 1 delivered · 4 pending/); assert.match(flat(await box(p, 'Out for delivery')), /1 1 at the gate/);
  assert.match(flat(await box(p, 'Coca-Cola stock')), /3,946 cases/); assert.ok(await noScroll(p)); await shot(p, '1-boxes-' + n);
  await p.click('[data-gdo=sales]'); const d = p.locator('.gd-d');
  assert.match(await d.innerText(), /OM <b>COLD<\/b> DRINKS/); await shot(p, '2-sales-order-' + n);
  await p.click('[data-gdt=item]'); assert.match(flat(await d.innerText()), /COCA-COLA 250 ML 3 orders 170 cs/); await shot(p, '3-sales-item-' + n);
  await p.click('[data-gdt=sum]'); assert.match(flat(await d.innerText()), /Quantity 360 cs \+ 6 IC/);
  assert.ok(await d.evaluate(x => x.querySelector('.gd-db').scrollWidth <= x.clientWidth)); assert.doesNotMatch(await d.innerText(), /₹/);
  await p.click('[data-gdx]');
  await p.click('[data-gdo=loading]'); assert.match(flat(await d.innerText()), /Shutter B · GJ05CD5678/); await shot(p, '4-loading-' + n); await p.click('[data-gdx]');
  await p.click('[data-gdo=purchase]'); assert.match(flat(await d.innerText()), /2\/4 vehicles 2 need details/);
  assert.match(flat(await d.innerText()), /Vehicle 4 of 4/); await shot(p, '7-register-' + n); await p.click('[data-gdt=goods]'); assert.match(flat(await d.innerText()), /Bill 26-4410 .* 1,250 cs/); await p.click('[data-gds=item]'); assert.match(flat(await d.innerText()), /KINLEY 1 L 1 bill 350 cs/); await p.click('[data-gds=order]'); await shot(p, '5-purchase-' + n); await p.click('[data-gdx]');
  for (const id of ['out', 'stock', 'people']) { await p.click(`[data-gdo=${id}]`); assert.ok((await d.innerText()).length > 60); await p.click('[data-gdx]'); }
  await p.click('[data-gdr=YDAY]'); await p.waitForTimeout(200); assert.match(flat(await box(p, 'Sales')), /1 1 delivered/);
  await p.click('[data-gdr=WEEK]'); await p.waitForTimeout(200); assert.match(flat(await box(p, 'Night audit')), /0\/1/);
  assert.deepEqual(await p.evaluate(() => window.__CALLS.filter(c => c.name === 'lwb_gate_dash').map(c => c.params.p_range)), ['TODAY', 'YDAY', 'WEEK']);
  assert.deepEqual(errors, []); await ctx.close();
});
test('Gate Pass > Day view for the Sales Head; another Godown Manager does not get it', async () => {
  const {p, ctx, errors} = await go('gate-pass.html', fx('manager', false), 390, 1180, '?tab=day'); assert.ok(await noScroll(p)); await shot(p, '6-gate-pass-day-phone'); assert.deepEqual(errors, []); await ctx.close();
  const y = await open(b, srv.base, 'gate-pass.html', fx('warehouse', false), {query: '?tab=day'}); assert.equal(await y.p.locator('.gd-b').count(), 0);
  assert.match(await y.p.locator('#gateDash').innerText(), /Only today's gate duty holder/); await y.ctx.close();
  const z = await open(b, srv.base, 'dashboard.html', fx('warehouse', false)); await z.p.waitForTimeout(800); assert.equal(await z.p.locator('#gateDash').count(), 0); await z.ctx.close();
});
test('register: fill the details, pallets and manpower; an error keeps what was typed', async () => {
  const {p, ctx, errors} = await go('dashboard.html', fx(), 390, 1180), d = p.locator('.gd-d'), sent = () => p.evaluate(() => window.__CALLS.filter(c => c.name === 'lwb_gate_reg_save').map(c => c.params.p));
  assert.match(flat(await p.locator('.gd-w').innerText()), /Out for delivery: 1 vehicle at the gate/); assert.match(flat(await box(p, 'Today purchase')), /2\/4 2 need details/); assert.match(flat(await box(p, 'Pallets and sheets')), /2 to count/);
  await p.click('[data-gdo=purchase]'); await p.click('[data-gde^="GJ27TT4028"]'); await p.fill('[name=driver_name]', 'RAJU'); await p.fill('[name=driver_mobile]', '9800000005'); await shot(p, '8-fill-phone');
  await p.evaluate(() => { window.__FX.rpc.lwb_gate_reg_save.error = 'Enter the driver name.'; }); await p.click('[data-gf=VEHICLE] button'); await p.waitForSelector('.gd-m'); assert.equal(await p.inputValue('[name=driver_mobile]'), '9800000005');
  await p.evaluate(() => { delete window.__FX.rpc.lwb_gate_reg_save.error; }); await p.click('[data-gf=VEHICLE] button'); await p.waitForTimeout(200);
  assert.deepEqual((await sent())[1], {kind: 'VEHICLE', invoice_no: '26-4412', vehicle_no: 'GJ27TT4028', driver_name: 'RAJU', driver_mobile: '9800000005'}); await p.click('[data-gdx]');
  await ctx.close();
  const y = await go('dashboard.html', fx(), 390, 1180), q = y.p; await q.click('[data-gdo=pallet]'); await shot(q, '9-pallets-phone'); await q.locator('[data-gf=PALLET] [name=pallets]').first().fill('21'); await q.locator('[data-gf=PALLET] [name=sheets]').first().fill('0');
  assert.ok(await q.locator('.gd-d').evaluate(x => x.querySelector('.gd-db').scrollWidth <= x.clientWidth)); await q.locator('[data-gf=PALLET] button').first().click(); await q.waitForTimeout(200); await q.click('[data-gdx]');
  await q.click('[data-gdo=people]'); await shot(q, '10-people-phone'); await q.fill('[data-gf=MAN] [name=labour]', '15'); await q.click('[data-gf=MAN] button'); await q.waitForTimeout(200);
  assert.deepEqual(await q.evaluate(() => window.__CALLS.filter(c => c.name === 'lwb_gate_reg_save').map(c => c.params.p)), [{kind: 'PALLET', vehicle_no: 'GJ27TT4028', pallets: '21', sheets: '0'}, {kind: 'MAN', vehicles: '6', drivers: '6', labour: '15'}]);
  assert.deepEqual([...errors, ...y.errors], []); await y.ctx.close();
});
