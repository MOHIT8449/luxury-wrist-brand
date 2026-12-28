import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {serve, open, REPO} from '../driver-office-ui/harness.mjs';

// The real gate-pass.html with a stand-in database. SHOTS=folder also saves screenshots (phone + web).
const T = '2026-12-19T05:40:00Z';
const po = (id, no, party, x = {}) => ({order_id: id, order_no: no, party, vehicle_no: 'GJ05AB1234', driver: 'RAMESH', driver_mobile: '9800000001',
  cases: 120, loaded_at: T, loaded_by: 'MAHESH', bill_no: 'LWB/26-27/3701', skus: [], ...x});
const fx = (holder = true) => ({user: {id: 'u1'}, profile: {id: 'u1', role: 'warehouse', active: true, full_name: 'MAHESH'}, rpc: {
  lwb_gate_board: {data: {role: 'warehouse', is_holder: holder, can_out: holder, holder: {user_id: 'u1', name: 'MAHESH', since: T}, gms: [], heads: [], returns: [], purchases: [], out_today: [], log: [],
    out_wait: [po('a', 'LXY-101', 'SHREE STORE'), po('b', 'LXY-102', 'PATEL TRADERS', {cases: 80, bill_no: 'LWB/26-27/3702, R/88'}),
      po('k', 'LXY-104', 'CASH SALE', {cases: 2, bill_no: null}),
      po('c', 'LXY-103', 'KRISHNA AGENCY', {vehicle_no: 'GJ05CD5678', driver: 'SURESH', bill_no: null})]}},
  lwb_loading_qty_list: {data: []}, lwb_driver_pending_list: {data: []}, lwb_dtrip_live: {data: {trips: []}},
  lwb_gate_bill_need: {data: {a: 'made', b: 'made', k: 'cash'}}, lwb_gate_out_bills: {data: 3}}});
let srv, b;
before(async () => { srv = await serve(REPO); b = await chromium.launch(process.env.CHROMIUM ? {executablePath: process.env.CHROMIUM} : {}); if (process.env.SHOTS) await mkdir(process.env.SHOTS, {recursive: true}); });
after(async () => { await b.close(); srv.close(); });
const calls = (p, n) => p.evaluate(n => window.__CALLS.filter(c => c.name === n).map(c => c.params), n);
const fill = async (p, id, rows) => { for (const [i, r] of rows.entries()) for (const k of ['no', 'amount']) await p.fill(`tr[data-bo="${id}"] input[data-bk=${k}][data-bi="${i}"]`, r[k === 'no' ? 0 : 1]); };
const shot = (p, n) => process.env.SHOTS ? p.screenshot({path: `${process.env.SHOTS}/${n}.png`}) : null;

for (const [name, width, height] of [['phone', 390, 1240], ['web', 1366, 800]]) test(`made bills are not typed again; Cash Sale bill typed at the gate (${name})`, async () => {
  const {p, ctx, errors} = await open(b, srv.base, 'gate-pass.html', fx(), {width, height, query: '?tab=out', scale: process.env.SHOTS ? 2 : 1});
  const go = p.locator('[data-veh="GJ05AB1234"] [data-a=out]'), text = () => p.locator('#view').innerText();
  assert.match(await text(), /3701[\s\S]*3702/, 'the made bill number is shown, nothing to type (Mohit, 28 Dec 2026)');
  assert.match((await p.locator('#hero').innerText()).replace(/\s+/g, ' '), /Pending out for delivery 1 vehicle ready · 3 PO · 1 PO waiting 2/);
  assert.match(await text(), /GJ05AB1234[\s\S]*waiting, cannot go yet[\s\S]*GJ05CD5678/i, 'vehicles that can go come first');
  assert.equal(await p.locator('tr.gp-bl').count(), 1, 'boxes only for the Cash Sale PO without a bill');
  assert.match(await text(), /Cash Sale · enter bill/); assert.match(await text(), /Bill pending/);
  assert.ok(await go.isDisabled(), 'Cash Sale bill not typed yet');
  await shot(p, `1-cash-empty-${name}`);
  await fill(p, 'k', [['C/88', '0']]); assert.match(await p.locator('tr[data-bo=k] .gp-bs').innerText(), /valid amount/); assert.ok(await go.isDisabled());
  await fill(p, 'k', [['C/88', '1,170']]); await p.waitForSelector('tr[data-bo=k] .gp-bs.gb-y'); assert.ok(await go.isEnabled());
  assert.match(await p.locator('tr[data-bo=k] .gp-bs').innerText(), /Accounts will verify/);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
  await shot(p, `2-cash-typed-${name}`);
  await go.click(); await p.waitForTimeout(300); assert.equal(await p.locator('dialog[open]').count(), 0);
  const all = await calls(p, 'lwb_gate_out_bills'), c = all[0]; assert.equal(all.length, 1);
  assert.deepEqual(c.p_ids, ['a', 'b', 'k']); assert.deepEqual(c.p_bills, {k: [{no: 'C/88', amount: '1,170'}]});
  assert.deepEqual(errors, []); await ctx.close();
});

test('only made bills on the vehicle: Out for delivery at once', async () => {
  const f = fx(); f.rpc.lwb_gate_board.data.out_wait = f.rpc.lwb_gate_board.data.out_wait.filter(o => o.order_id !== 'k');
  const {p, ctx, errors} = await open(b, srv.base, 'gate-pass.html', f, {width: 390, height: 844, query: '?tab=out'});
  const go = p.locator('[data-veh="GJ05AB1234"] [data-a=out]');
  assert.equal(await p.locator('tr.gp-bl').count(), 0); assert.ok(await go.isEnabled());
  await go.click(); await p.waitForTimeout(300);
  assert.deepEqual((await calls(p, 'lwb_gate_out_bills'))[0].p_bills, {});
  assert.deepEqual(errors, []); await ctx.close();
});

test('the big button opens the pending list from any other tab', async () => {
  const {p, ctx, errors} = await open(b, srv.base, 'gate-pass.html', fx(), {width: 390, height: 844, query: '?tab=gst'});
  assert.equal(await p.locator('[data-a=out]').count(), 0); await p.click('#hero');
  assert.equal(await p.locator('[data-a=out]').count(), 1); assert.ok(await p.locator('#entry, #refresh').last().isVisible(), 'title buttons stay on the page');
  assert.deepEqual(errors, []); await ctx.close();
});

test('another Godown Manager only looks: no entry boxes', async () => {
  const {p, ctx} = await open(b, srv.base, 'gate-pass.html', fx(false), {width: 390, height: 844, query: '?tab=out'});
  assert.equal(await p.locator('tr.gp-bl').count(), 0); assert.match(await p.locator('#view').innerText(), /3701/);
  assert.equal((await calls(p, 'lwb_gate_bill_need')).length, 0); await ctx.close();
});
