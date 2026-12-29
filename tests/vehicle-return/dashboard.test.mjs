import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {serve, open, REPO} from '../driver-office-ui/harness.mjs';

// Cashier's Dashboard: Out for delivery button (cash-out.js) on the real dashboard.html with a stand-in database.
// SHOTS=folder also saves screenshots. The clock is 19 Dec 2026, 12:00 PM.
const CO = {id: 'co', name: 'COCA-COLA', color: '#c8102e'}, SHOP = 'DEMO COLD DRINK (ALTHAN)', TWO = 'SAMPLE TRADERS (ADAJAN)', CASH = 'accounts-dashboard.html#cash';
const NAME = process.env.SHOTS ? 'OM TRADERS (VARACHHA)' : 'TEST <b>AGENCY</b>';
const out = (id, no, party, x = {}) => ({order_id: id, order_no: no, party, pay_party: party, company_id: 'co', vehicle_no: 'GJ05CT5991', driver_name: 'RAMESH', driver_mobile: '9000000001',
  has_app: false, out_at: '2026-12-19T03:40:00Z', bill_no: 'B-' + id, bill_amount: 18575, paid: 0, returned: false, ...x});
const bill = (id, no, party, due, date) => ({order_id: id, order_no: no, party, parent: party, company_id: 'co', invoice_no: 'B-' + id, invoice_date: date, bill_amount: due, due, status: 'loaded', entered_at: date, bills: []});
const billing = {today: '2026-12-19', companies: [CO], groups: [], parties: [SHOP, TWO], advance_b: [], openings_b: [], receipts: [],
  orders: [bill('old', 'LXY-01401', SHOP, 5000, '2026-12-10'), bill('a', 'LXY-01476', SHOP, 18575, '2026-12-19'), bill('b', 'LXY-01480', TWO, 10800, '2026-12-19')]};
const row = (id, no, party, x = {}) => ({...out(id, no, party), kind: 'VEH', open: true, todo: true, out_day: '2026-12-19', not_delivered: false, answer: null, last: null, note: null, by: null, at: null, ...x});
const own = {open: false, vehicle_no: '-', driver_name: null, driver_mobile: null};
const ROWS = [row('c', 'LXY-01470', NAME, {vehicle_no: 'GJ38TA1757', driver_name: 'MAHESH', driver_mobile: '9000000002', out_at: '2026-12-18T09:10:00Z', out_day: '2026-12-18', bill_amount: 7000, paid: 7000, last: 'MARKET', by: 'KIRAN', at: '2026-12-18T15:10:00Z'}),
  row('a', 'LXY-01476', SHOP), row('b', 'LXY-01480', TWO, {bill_amount: 10800}),
  row('e', 'LXY-01482', 'DEMO TRADERS (VESU)', {open: false, vehicle_no: 'GJ05BX4420', driver_name: 'SURESH', driver_mobile: null, bill_amount: 9200}),
  row('s', 'LXY-01484', TWO, {...own, kind: 'SELF', bill_amount: 4300}), row('q', 'LXY-01485', 'CASH SALE', {...own, kind: 'CASH', pay_party: 'RAVI PATEL (9000000009)', bill_amount: 650}), row('v', 'LXY-01486', SHOP, {...own, kind: 'DIRECT', bill_amount: 250000}),
  row('p', 'LXY-01471', TWO, {open: false, todo: false, vehicle_no: 'GJ05KK1200', driver_name: 'IMRAN', bill_amount: 50000, paid: 20000}),
  row('m', 'LXY-01472', SHOP, {todo: false, vehicle_no: 'GJ05LL7788', driver_name: 'KAMLESH', answer: 'BREAKDOWN', note: 'TYRE WORK, BACK TOMORROW', by: 'KIRAN PATEL', at: '2026-12-19T06:00:00Z'}),
  row('n', 'LXY-01473', TWO, {...own, kind: 'SELF', todo: false, answer: 'CREDIT', bill_amount: 5000, by: 'KIRAN PATEL', at: '2026-12-19T06:00:00Z'})];
const day = (role = 'cashier', rows = ROWS) => ({data: {day: '2026-12-19', role, rows}});
const acc = {opening_set: true, opening: 12000, closing_set: true, closing: 48250, closes: [], lines: [{kind: 'IN', mode: 'CASH', amount: 36250, category: 'Party payment', party: TWO, date: '2026-12-19'}]};
const fx = ({role = 'cashier', extra = [], duty = {on_duty: false, rest: false}, list = day()} = {}) => ({user: {id: 'u1'}, profile: {id: 'u1', role, active: true, full_name: 'KIRAN'},
  tables: {lwb_user_page_access: [{hidden: [], extra}]}, rpc: {
    lwb_whats_new_last: {data: 99999}, lwb_acc_dashboard: {data: acc}, lwb_acc_on_duty: {data: duty}, lwb_party_billing: {data: billing}, lwb_out_day: list, lwb_out_answer: {data: {saved: 1}}, lwb_out_back: {data: {delivered: 1}}, lwb_pay_out_list: {data: {plain: true, rows: ROWS.filter(r => r.open)}},
    lwb_pay_delivered: {data: {delivered: 1, orders: ['LXY-01476']}}, lwb_party_receive: {data: {receipt_id: 'r1', party: SHOP, amount: 18575, split: 18575, advance: 0}}}});
let srv, b;
before(async () => { srv = await serve(REPO); b = await chromium.launch(); if (process.env.SHOTS) await mkdir(process.env.SHOTS, {recursive: true}); });
after(async () => { await b.close(); srv.close(); });
const calls = (p, n) => p.evaluate(n => window.__CALLS.filter(c => c.name === n).map(c => c.params), n);
const shot = async (p, n) => process.env.SHOTS ? (await p.addStyleTag({content: '[class*=toast]{visibility:hidden!important}'}), await p.waitForTimeout(300), await p.screenshot({path: `${process.env.SHOTS}/${n}.png`})) : null;
const go = async (f, width = 1366, height = 860) => { const o = await open(b, srv.base, 'dashboard.html', f, {width, height, scale: process.env.SHOTS ? 2 : 1}); o.p.setDefaultTimeout(8000); return o; };
const flat = s => s.replace(/\s+/g, ' ').trim();

const NIGHT = new Date('2026-12-19T14:10:00Z');   // 7:40 PM IST

for (const [name, w, h] of [['phone', 390, 844], ['web', 1366, 860]]) test(`Cashier: to update / updated, payment from the list, credit, not back (${name})`, async () => {
  const {p, ctx, errors} = await go(fx(), w, h);
  await p.waitForSelector('[data-co]'); await p.waitForSelector('#roleDash .rd-kpi');
  assert.match(flat(await p.locator('[data-co]').innerText()), /Out for delivery 3 vehicles to update · 3 to collect · 4 out today 6$/);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
  await shot(p, `1-dashboard-${name}`);
  await p.click('[data-co]'); const L = p.locator('.co-l');
  assert.deepEqual(await p.locator('.co-vh b').allInnerTexts(), ['GJ38TA1757', 'GJ05CT5991', 'GJ05BX4420'], 'out first = on top');
  assert.ok((await L.innerText()).includes(NAME)); assert.match(flat(await p.locator('.co-t').innerText()), /To update 6 Updated 3/);
  assert.ok(await p.evaluate(() => { const l = document.querySelector('.co-l'); return l.scrollWidth <= l.clientWidth; }), 'list fits');
  // Direct vehicle, Cash sale, Self pickup and a PO the driver delivered: the same two buttons
  for (const id of ['s', 'q', 'v', 'e']) { const r = p.locator('.co-r', {has: p.locator(`[data-copay=${id}]`)}); assert.deepEqual(await r.locator('button').allInnerTexts(), ['Payment', 'Credit'], id); }
  for (const id of ['a', 'b']) assert.deepEqual(await p.locator('.co-r', {has: p.locator(`[data-copay=${id}]`)}).locator('button').allInnerTexts(), ['Payment', 'Credit'], id);
  assert.match(await L.innerText(), /RAVI PATEL/); assert.equal(await p.locator('[data-conb]').count(), 2);
  assert.match(flat(await p.locator('.co-r', {has: p.locator('[data-copay=a]')}).innerText()), /LXY-01476 · Bill B-a · due/);
  await shot(p, `2-to-update-${name}`);
  await p.click('[data-cot=done]'); assert.match(flat(await L.innerText()), /Vehicle breakdown.*TYRE WORK.*Outstanding ₹5,000/); assert.match(flat(await L.innerText()), /Paid ₹20,000, ₹30,000 due/); await shot(p, `3-updated-${name}`); await p.click('[data-cot=todo]');
  await p.fill('.co-f input', '5991'); assert.equal(await p.locator('.co-v').count(), 1); await p.fill('.co-f input', '');
  await p.click('[data-cocr=s]'); await p.waitForFunction(() => window.__CALLS.some(c => c.name === 'lwb_out_answer')); await p.waitForTimeout(150);
  assert.ok(await p.evaluate(() => [...document.querySelectorAll('.co-r')].every(q => q.scrollWidth <= q.clientWidth && q.offsetHeight < 110)), 'one row');
  // Credit on a PO still out: asked once, then Delivered on credit; paid in full: one tap
  await p.click('[data-cocr=b]'); await p.waitForSelector('.erp-dlg-back'); assert.match(await p.locator('.erp-dlg-back').innerText(), /no payment received\. ₹10,800 goes to Outstanding/); await shot(p, `4a-credit-${name}`);
  await p.locator('.erp-dlg-back button', {hasText: 'Yes, credit'}).click(); await p.waitForFunction(() => window.__CALLS.some(c => c.name === 'lwb_pay_delivered')); await p.waitForTimeout(150);
  assert.deepEqual(await calls(p, 'lwb_pay_delivered'), [{p_ids: ['b'], p_receipt: null}]);
  await p.click('[data-codl=c]'); await p.waitForFunction(() => window.__CALLS.some(c => c.name === 'lwb_out_back')); await p.waitForTimeout(150); assert.deepEqual(await calls(p, 'lwb_out_back'), [{p_ids: ['c']}]);
  await p.click('[data-conb="a,b"]'); assert.ok(await p.locator('[data-yes]').isDisabled()); await p.click('[data-why=MARKET]'); await p.locator('.co-a input[value=b]').uncheck(); await p.fill('.co-a .nt', 'Comes tomorrow');
  await shot(p, `4-not-back-${name}`); await p.click('[data-yes]'); await p.waitForSelector('.co-a', {state: 'detached'});
  assert.deepEqual(await calls(p, 'lwb_out_answer'), [{p_ids: ['s'], p_answer: 'CREDIT', p_note: null}, {p_ids: ['a'], p_answer: 'MARKET', p_note: 'COMES TOMORROW'}]);
  await p.click('[data-copay=a]'); await p.waitForSelector('[data-od=a]');
  assert.ok(await p.locator('[data-od=a]').isChecked(), 'Delivered first');
  await p.fill('.amt[data-m=CASH]', '18575'); await shot(p, `5-payment-${name}`);
  const n = (await calls(p, 'lwb_out_day')).length;
  await p.locator('[data-ok]').last().click(); await p.waitForSelector('.lpp', {state: 'detached'}); await p.waitForTimeout(200);
  assert.deepEqual((await calls(p, 'lwb_party_receive'))[0].p_allocs, [{order_id: 'a', amount: 18575}]);
  assert.deepEqual((await calls(p, 'lwb_pay_delivered')).slice(1), [{p_ids: ['a'], p_receipt: 'r1'}]);
  assert.ok((await calls(p, 'lwb_out_day')).length > n, 'the list is read again');
  assert.ok(await p.locator('.co-p').isVisible(), 'list stays open for the next vehicle');
  await p.keyboard.press('Escape'); assert.equal(await p.locator('.co-p').count(), 0);
  assert.deepEqual(errors, []); await ctx.close();
});

test('Collect (direct vehicle): its bill first, no Delivered for it', async () => {
  const x = JSON.parse(JSON.stringify(billing)); x.orders.push(bill('v', 'LXY-01486', SHOP, 250000, '2026-12-19'));
  const f = fx(); f.rpc.lwb_party_billing = {data: x}; const {p, ctx} = await go(f);
  await p.click('[data-co]'); await p.click('[data-copay=v]'); await p.waitForSelector('.lpp tr[data-row]');
  assert.equal(await p.locator('[data-od=v]').count(), 0); assert.match(await p.locator('tr[data-row]').first().innerText(), /LXY-01486/);
  for (const i of await p.locator('[data-od]').all()) assert.equal(await i.isChecked(), false);
  await p.fill('.amt[data-m=UPI]', '200000'); await p.fill('.ref[data-r=UPI]', 'UTR1'); await p.locator('[data-ok]').last().click(); await p.waitForSelector('.lpp', {state: 'detached'});
  assert.deepEqual((await calls(p, 'lwb_party_receive'))[0].p_allocs, [{order_id: 'v', amount: 200000}]); assert.equal((await calls(p, 'lwb_pay_delivered')).length, 0); await ctx.close();
});

test('Credit: Mark Delivered without money from the Dashboard; Esc closes the popup before the list', async () => {
  const {p, ctx} = await go(fx());
  await p.click('[data-co]'); await p.click('[data-copay=a]'); await p.waitForSelector('[data-od=a]');
  await p.keyboard.press('Escape'); await p.waitForTimeout(100); assert.equal(await p.locator('.co-p').count(), 1);
  if (await p.locator('.lpp').count()) await p.locator('.lpp [data-x]').click();
  await p.click('[data-copay=a]'); await p.waitForSelector('[data-od=a]');
  assert.equal(await p.locator('[data-ok]').last().innerText(), 'Mark Delivered'); await p.locator('[data-ok]').last().click();
  await p.waitForSelector('.lpp', {state: 'detached'}); await p.waitForTimeout(200);
  assert.deepEqual(await calls(p, 'lwb_pay_delivered'), [{p_ids: ['a'], p_receipt: null}]); assert.equal((await calls(p, 'lwb_party_receive')).length, 0); await ctx.close();
});

test('who gets the button; Accounts can take payment but not answer', async () => {
  const has = async f => { const o = await go(f); await o.p.waitForTimeout(1200); const r = [await o.p.locator('[data-co]:visible').count(), (await calls(o.p, 'lwb_out_day')).length > 0]; await o.ctx.close(); return r; };
  const [tick, duty, plain, wh, old, none] = await Promise.all([has(fx({role: 'manager', extra: [CASH]})), has(fx({role: 'manager', duty: {on_duty: true, assigned: true, rest: false}})), has(fx({role: 'manager'})),
    has(fx({role: 'warehouse'})), has(fx({list: {error: {message: 'not installed'}}})), has(fx({list: day('cashier', [])}))]);
  assert.deepEqual(tick, [1, true], 'Sales Head with the Cashier page'); assert.deepEqual(duty, [1, true], "today's cashier");
  assert.deepEqual(plain, [0, false]); assert.deepEqual(wh, [0, false]); assert.deepEqual(old, [0, true]); assert.deepEqual(none, [1, true], 'nothing out: the button shows 0');
  const {p, ctx} = await go(fx({role: 'accounts', list: day('accounts')})); await p.click('[data-co]');
  assert.ok(await p.locator('[data-copay=a]').isVisible()); assert.equal(await p.locator('[data-cocr],[data-conb]').count(), 0); await ctx.close();
});

for (const [name, w, h] of [['phone', 390, 844], ['web', 1366, 860]]) test(`Night: the list opens by itself; Hand over cash waits for 0, Admin is not stopped (${name})`, async () => {
  const at = async (page, f, q = '') => { const o = await open(b, srv.base, page, f, {width: w, height: h, query: q, scale: process.env.SHOTS ? 2 : 1, now: NIGHT}); o.p.setDefaultTimeout(8000); return o; };
  const a = await at('dashboard.html', fx()); await a.p.waitForSelector('.co-p'); await a.p.keyboard.press('Escape'); assert.ok(await a.p.locator('.co-b.late').isVisible()); await shot(a.p, `6-night-dashboard-${name}`); await a.ctx.close();
  const ok = (role, rows) => { const f = fx({role, list: day(role, rows)}); f.rpc.lwb_acc_cash_people_get = {data: {list: [], is_admin: false}}; return f; };
  const gate = async f => { const o = await at('accounts-dashboard.html', f, '#cash'); await o.p.waitForFunction(() => window.LWBCashOut && window.ERPShell);
    const r = o.p.evaluate(async () => LWBCashOut.nightOk(supabase.createClient(), null)); return {o, r}; };
  const c = await gate(ok('cashier')); await c.o.p.waitForSelector('.erp-dlg-back'); assert.match(await c.o.p.locator('.erp-dlg-back').last().innerText(), /Update these first: 3 vehicles and 3 collect-only POs/); await shot(c.o.p, `7-handover-stopped-${name}`);
  await c.o.p.locator('.erp-dlg-back button').last().click(); assert.equal(await c.r, false); assert.ok(await c.o.p.locator('.co-p').isVisible()); await c.o.ctx.close();
  for (const f of [ok('cashier', ROWS.filter(r => !r.todo)), ok('admin')]) { const x = await gate(f); assert.equal(await x.r, true); await x.o.ctx.close(); }
});

for (const [name, w, h] of [['phone', 390, 844], ['web', 1366, 860]]) test(`Accounts pages: a button next to Party payment, payment without leaving the page (${name})`, async () => {
  for (const [page, q] of [['accounts-dashboard.html', '#cash'], ['party-billing.html', '?tab=make']]) {
    const {p, ctx, errors} = await open(b, srv.base, page, fx(), {width: w, height: h, query: q, scale: process.env.SHOTS ? 2 : 1, now: new Date('2026-12-19T09:10:00Z')}); p.setDefaultTimeout(8000);
    await p.waitForSelector('#hubActs .co-i'); assert.match(flat(await p.locator('.co-i').innerText()), /^🚚 (Out for delivery|Delivery) 6$/); assert.ok(await p.evaluate(() => document.querySelector('#hubActs').children[1].classList.contains('co-i')), 'right after Party payment');
    await p.waitForTimeout(500); assert.equal(await p.locator('.co-p').count(), 0, 'does not open by itself');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('#hubActs button')].every(x => x.scrollWidth <= x.clientWidth + 1 && x.offsetHeight < 50)), 'text fits');
    await shot(p, `8-${page.split('.')[0]}-${name}`);
    await p.click('.co-i'); await p.click('[data-copay=a]'); await p.waitForSelector('[data-od=a]'); await p.fill('.amt[data-m=CASH]', '5000'); await p.locator('[data-ok]').last().click(); await p.waitForSelector('.lpp', {state: 'detached'});
    await p.waitForTimeout(200); assert.deepEqual(await calls(p, 'lwb_pay_delivered'), [{p_ids: ['a'], p_receipt: 'r1'}]); assert.ok(await p.locator('.co-p').isVisible()); assert.equal(await p.locator('.co-i').count(), 1);
    assert.deepEqual(errors, []); await ctx.close();
  }
});

test('Accounts login, phone: the buttons fit, at most two rows', async () => {
  const {p, ctx} = await open(b, srv.base, 'party-billing.html', fx({role: 'accounts', list: day('accounts')}), {width: 390, height: 844, query: '?tab=make', scale: process.env.SHOTS ? 2 : 1}); p.setDefaultTimeout(8000);
  await p.waitForSelector('#hubActs .co-i');
  const tops = await p.evaluate(() => [...document.querySelectorAll('#hubActs button')].filter(x => x.offsetParent).map(x => x.offsetTop)); assert.ok(tops.length > 1 && tops[0] === tops[1] && new Set(tops).size <= 2, 'rows: ' + tops);
  await shot(p, '9-accounts-login-phone'); await ctx.close();
});
