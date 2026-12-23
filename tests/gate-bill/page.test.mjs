import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {serve, open, REPO} from '../driver-office-ui/harness.mjs';

// The real gate-pass.html with a stand-in database. SHOTS=folder also saves screenshots (phone + web).
const T = '2026-12-19T05:40:00Z', ok = {ok: true, lines: [{no: true, amount: true}]};
const po = (id, no, party, x = {}) => ({order_id: id, order_no: no, party, vehicle_no: 'GJ05AB1234', driver: 'RAMESH', driver_mobile: '9800000001',
  cases: 120, loaded_at: T, loaded_by: 'MAHESH', bill_no: 'LWB/26-27/3701', skus: [], ...x});
const fx = (check, holder = true) => ({user: {id: 'u1'}, profile: {id: 'u1', role: 'warehouse', active: true, full_name: 'MAHESH'}, rpc: {
  lwb_gate_board: {data: {role: 'warehouse', is_holder: holder, can_out: holder, holder: {user_id: 'u1', name: 'MAHESH', since: T}, gms: [], heads: [], returns: [], purchases: [], out_today: [], log: [],
    out_wait: [po('a', 'LXY-101', 'SHREE STORE'), po('b', 'LXY-102', 'PATEL TRADERS', {cases: 80, bill_no: 'LWB/26-27/3702, R/88'}),
      po('c', 'LXY-103', 'KRISHNA AGENCY', {vehicle_no: 'GJ05CD5678', driver: 'SURESH', bill_no: null})]}},
  lwb_loading_qty_list: {data: []}, lwb_driver_pending_list: {data: []}, lwb_dtrip_live: {data: {trips: []}},
  lwb_gate_bill_info: {data: {a: 1, b: 2}}, lwb_gate_bill_tell: {data: true}, lwb_gate_out_bills: {data: 2},
  lwb_gate_bill_check: {by: 'p_order', map: check}}});
const okB = {ok: true, lines: [{no: true, amount: true}, {no: true, amount: true}]};
let srv, b;
before(async () => { srv = await serve(REPO); b = await chromium.launch(process.env.CHROMIUM ? {executablePath: process.env.CHROMIUM} : {}); if (process.env.SHOTS) await mkdir(process.env.SHOTS, {recursive: true}); });
after(async () => { await b.close(); srv.close(); });
const calls = (p, n) => p.evaluate(n => window.__CALLS.filter(c => c.name === n).map(c => c.params), n);
const fill = async (p, id, rows) => { for (const [i, r] of rows.entries()) for (const k of ['no', 'amount']) await p.fill(`tr[data-bo="${id}"] input[data-bk=${k}][data-bi="${i}"]`, r[k === 'no' ? 0 : 1]); };
const shot = (p, n) => process.env.SHOTS ? p.screenshot({path: `${process.env.SHOTS}/${n}.png`}) : null;

for (const [name, width, height] of [['phone', 390, 1240], ['web', 1366, 800]]) test(`bills typed, matched, sent (${name})`, async () => {
  const {p, ctx, errors} = await open(b, srv.base, 'gate-pass.html', fx({a: {data: ok}, b: {data: okB}}), {width, height, query: '?tab=out', scale: process.env.SHOTS ? 2 : 1});
  const go = p.locator('[data-veh="GJ05AB1234"] [data-a=out]'), text = () => p.locator('#view').innerText();
  assert.doesNotMatch(await text(), /3701|3702/, 'the person who types does not see the number of Accounts');
  assert.equal(await p.locator('tr.gp-bl').count(), 2, 'no entry for a PO without a bill');
  await p.check('[data-veh="GJ05AB1234"] .ckCount'); assert.ok(await go.isDisabled());
  await fill(p, 'a', [['3701', '45,200']]); await p.waitForSelector('tr[data-bo=a] .gp-bs.gb-y'); assert.ok(await go.isDisabled(), 'second party still open');
  await shot(p, `1-half-${name}`);
  await fill(p, 'b', [['3702', '31000'], ['88', '4500']]); await p.waitForSelector('tr[data-bo=b] .gp-bs.gb-y'); assert.ok(await go.isEnabled());
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
  await shot(p, `2-matched-${name}`);
  await go.click(); await p.waitForSelector('dialog[open]'); assert.match(await p.locator('dialog[open]').innerText(), /3701 ₹45,200/);
  await p.click('dialog[open] [type=submit]'); await p.waitForTimeout(300);
  const [c] = await calls(p, 'lwb_gate_out_bills');
  assert.deepEqual(c.p_ids, ['a', 'b']); assert.deepEqual(c.p_bills, {a: [{no: '3701', amount: '45,200'}], b: [{no: '3702', amount: '31000'}, {no: '88', amount: '4500'}]});
  assert.deepEqual(errors, []); await ctx.close();
});

for (const [name, width, height] of [['phone', 390, 1240], ['web', 1366, 800]]) test(`mismatch stops the vehicle, Accounts is told (${name})`, async () => {
  const bad = {ok: false, lines: [{no: true, amount: false}]};
  const {p, ctx, errors} = await open(b, srv.base, 'gate-pass.html', fx({a: {data: bad}, b: {data: okB}}), {width, height, query: '?tab=out', scale: process.env.SHOTS ? 2 : 1});
  await p.check('[data-veh="GJ05AB1234"] .ckCount');
  await fill(p, 'b', [['3702', '31000'], ['88', '4500']]); await fill(p, 'a', [['3701', '45900']]); await p.waitForSelector('tr[data-bo=a] .gp-bs.gb-n');
  assert.match(await p.locator('tr[data-bo=a] .gp-bs').innerText(), /Amount does not match Accounts/);
  assert.ok(await p.locator('[data-veh="GJ05AB1234"] [data-a=out]').isDisabled());
  await shot(p, `3-mismatch-${name}`);
  await p.click('[data-a=btell]'); await p.waitForTimeout(200);
  assert.deepEqual(await calls(p, 'lwb_gate_bill_tell'), [{p_order: 'a', p_lines: [{no: '3701', amount: '45900'}], p_vehicle: 'GJ05AB1234'}]);
  assert.match(await p.locator('tr[data-bo=a] .gp-bs').innerText(), /Accounts told/);
  assert.deepEqual(errors, []); await ctx.close();
});

test('another Godown Manager only looks: no entry boxes', async () => {
  const {p, ctx} = await open(b, srv.base, 'gate-pass.html', fx({}, false), {width: 390, height: 844, query: '?tab=out'});
  assert.equal(await p.locator('tr.gp-bl').count(), 0); assert.match(await p.locator('#view').innerText(), /3701/);
  assert.equal((await calls(p, 'lwb_gate_bill_info')).length, 0); await ctx.close();
});
