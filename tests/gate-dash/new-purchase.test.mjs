import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {serve, open, REPO} from '../driver-office-ui/harness.mjs';

// New Purchase and Purchase List: vehicles written at the gate whose purchase bill is not made yet (gate-purchase.js).
const T = h => `2026-12-19T0${h}:10:00Z`;
const PEND = [{id: 7, at: T(3), day: '2026-12-18', inv: '7012793225', veh: 'GJ05BU4859', driver: 'BHARAT', mobile: '9800000002', by: 'MAHESH'},
  {id: 8, at: T(4), day: '2026-12-19', inv: '7012793229', veh: 'GJ05BV8697', driver: 'KISHOR', mobile: '9800000004', by: 'MAHESH'}, {id: 9, at: T(5), day: '2026-12-19', inv: '26-<b>1', veh: 'DD01E9706', driver: null, mobile: null, by: 'MAHESH'}];
const fx = (role, rows = PEND) => ({user: {id: 'u1'}, profile: {id: 'u1', role, active: true, full_name: 'VISHAL'}, rpc: {
  lwb_gate_purchase_pending: {data: rows}, lwb_gate_purchase_in_done: {data: null}, lwb_purchase_invoice_find: {data: []},
  lwb_godown_managers: {data: [{user_id: 'g1', full_name: 'MAHESH'}]}, lwb_gate_me: {data: {holder_id: 'g1', holder: 'MAHESH'}}, lwb_goods_inward_post: {data: {id: 'b1'}}},
  tables: {lwb_companies: [{id: 'c1', name: 'Coca-Cola'}], lwb_supplier_master: [{id: 's1', supplier_code: 'CC', supplier_name: 'COCA-COLA COMPANY', is_active: true, company_id: 'c1'}],
    sku_master: [{id: 'k1', sku_name: 'COCA-COLA 250 ML', pcs_per_case: 24, gst_rate: 40, cess_rate: 0, is_active: true, company_id: 'c1'}]}});
let srv, b;
before(async () => { srv = await serve(REPO); b = await chromium.launch(process.env.CHROMIUM ? {executablePath: process.env.CHROMIUM} : {}); if (process.env.SHOTS) await mkdir(process.env.SHOTS, {recursive: true}); });
after(async () => { await b?.close(); srv?.close(); });
const go = (page, f, w, h, query = '') => open(b, srv.base, page, f, {width: w, height: h, query, scale: process.env.SHOTS ? 2 : 1});
const shot = (p, n) => process.env.SHOTS ? p.screenshot({path: `${process.env.SHOTS}/${n}.png`}) : null;
const noScroll = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), v = (p, id) => p.inputValue('#' + id);
const calls = (p, n) => p.evaluate(n => window.__CALLS.filter(c => c.name === n).map(c => c.params), n);

for (const [n, w, h] of [['phone', 390, 844], ['web', 1366, 800]]) test('New Purchase: popup, pick, everything filled (' + n + ')', async () => {
  const {p, ctx, errors} = await go('goods-inward.html', fx('manager'), w, h); await p.waitForSelector('.gpd[open]');
  assert.equal(await p.locator('.gpr').count(), 3); assert.match(await p.locator('.gpd').innerText(), /3 vehicles · purchase bill to make[\s\S]*GJ05 BU 4859[\s\S]*26-<b>1[\s\S]*No driver details/); await shot(p, '1-popup-' + n);
  assert.ok(await p.locator('.gpd').evaluate(x => x.scrollWidth <= x.clientWidth)); await p.click('[data-gpm="7"]'); assert.equal(await p.locator('.gpd[open]').count(), 0);
  assert.deepEqual([await v(p, 'invoice'), await v(p, 'vehicle'), await v(p, 'driverName'), await v(p, 'driverMobile'), await v(p, 'receivedDate')], ['7012793225', 'GJ05 BU 4859', 'BHARAT', '9800000002', '2026-12-18']);
  assert.match(await p.locator('.gpb').innerText(), /3[\s\S]*Now entering: 7012793225/); assert.ok(await noScroll(p)); await p.keyboard.press('Escape'); await p.evaluate(() => scrollTo(0, 0)); await shot(p, '2-filled-' + n);
  await p.click('.gpb button'); await p.click('[data-gpd="9"]'); assert.deepEqual(await calls(p, 'lwb_gate_purchase_in_done'), []); await p.click('[data-gpd="9"]'); assert.deepEqual(await calls(p, 'lwb_gate_purchase_in_done'), [{p_id: 9}]);
  assert.deepEqual(errors, []); await ctx.close();
});
test('the bell opens New Purchase already filled; a bill already made says so', async () => {
  const x = await go('goods-inward.html', fx('admin'), 1366, 800, '?gate=8'); await x.p.waitForSelector('.gpb'); assert.equal(await v(x.p, 'invoice'), '7012793229'); assert.equal(await x.p.locator('.gpd[open]').count(), 0); await x.ctx.close();
  const z = await go('goods-inward.html', fx('admin'), 1366, 800, '?gate=99'); await z.p.waitForSelector('#notice:has-text("already made")'); assert.equal(await v(z.p, 'invoice'), ''); await z.ctx.close();
});
test('after Save the gate entry is done: by invoice number, else the picked one with the same vehicle', async () => {
  const {p, ctx} = await go('goods-inward.html', fx('manager'), 1366, 800, '?gate=7'); await p.waitForSelector('.gpb');
  await p.evaluate(async () => { document.getElementById('invoice').value = '7012793226'; await gateSaved('7012793226'); await gateSaved('7012793229'); await gateSaved('55'); });
  assert.deepEqual(await calls(p, 'lwb_gate_purchase_in_done'), [{p_id: 7}, {p_id: 8}]);
  await p.evaluate(async () => { gateFill(gatePur.rows()[0]); document.getElementById('vehicle').value = 'GJ01AA0001'; await gateSaved('77'); });
  assert.equal((await calls(p, 'lwb_gate_purchase_in_done')).length, 2); await ctx.close();
});
test('nothing waiting, an old bill being edited, or no right: no bar, no popup', async () => {
  for (const [f, q] of [[fx('manager', []), ''], [fx('manager'), '?edit=x'], [fx('sales'), '']]) { const {p, ctx} = await go('goods-inward.html', f, 390, 844, q); await p.waitForTimeout(500); assert.equal(await p.locator('.gpb, .gpd').count(), 0); await ctx.close(); }
});
test('Purchase List: Accounts sees the list from the bell without Make bill; the Sales Head gets New Purchase', async () => {
  const x = await go('purchase-register.html', fx('accounts'), 390, 844, '?gatepur=1'); await x.p.waitForSelector('.gpd[open]'); assert.equal(await x.p.locator('.gpr').count(), 3); assert.equal(await x.p.locator('.gpr button').count(), 0); await shot(x.p, '3-accounts-phone');
  await x.p.click('.gpd .x'); assert.ok(await noScroll(x.p)); await x.ctx.close();
  const z = await go('purchase-register.html', fx('manager'), 1366, 800); await z.p.click('.gpb button'); await z.p.click('[data-gpm="8"]'); await z.p.waitForURL(/goods-inward/); await z.p.waitForSelector('.gpb'); assert.equal(await v(z.p, 'vehicle'), 'GJ05 BV 8697'); await z.ctx.close();
});
test('the bell knows the new kind', async () => {
  const {p, ctx} = await go('dashboard.html', {...fx('manager'), tables: {erp_notifications: [{id: 1, user_id: 'u1', title: 'Purchase vehicle at the godown: GJ05BV8697', message: 'Invoice 7012793229', notification_type: 'GATE_PURCHASE_IN', ref_id: '8', is_read: false, created_at: T(5)}]}}, 1366, 800);
  await p.waitForSelector('.lwb-op-bell'); await p.waitForTimeout(500); await p.locator('.lwb-op-bell').click(); await p.waitForTimeout(400);
  assert.match(await p.locator('body').innerText(), /bill to make/i); await shot(p, '4-bell-web'); await ctx.close();
});
