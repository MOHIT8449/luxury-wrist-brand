import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {serve, open, REPO} from '../driver-office-ui/harness.mjs';

// sales-head.html (4 icons, 4 pages) as the head, Admin and another Sales Head + the Dashboard icons. Made-up parties. SHOTS=folder saves pictures.
const P = {h: {id: 'h', name: 'HARSH GOLAKIYA', role: 'manager'}, v: {id: 'v', name: 'VISHAL PATEL', role: 'manager'}, m: {id: 'm', name: 'MOHIT VAGHELA', role: 'admin'}};
const row = (party, due, age, seller, seller_id, state, x = {}) => ({party, due, age, got: 0, seller, seller_id, seller_role: seller_id === 'h' || seller_id === 'n' ? 'manager' : 'sales', mobile: '9800000001',
  answer: null, next_on: null, note: null, promises: 0, state, brands: {cc: due}, ...x});
const rows = [row('SAMPLE TRADERS (VARACHHA)', 253500, 34, 'HARSH GOLAKIYA', 'h', 'BROKEN', {answer: 'PROMISE', next_on: '2026-12-17', note: 'Said NEFT by Thursday', promises: 2}),
  row('SAMPLE COLDRINKS (OLPAD)', 309200, 28, 'NADIM TINWALA', 's1', 'TODAY', {answer: 'PROMISE', next_on: '2026-12-19', promises: 1}),
  row('SAMPLE STORES (KATARGAM)', 172600, 22, 'VINAS ZALAVADIYA', 'n', 'ASK', {mobile: '', brands: {cc: 120000, rg: 52600}}), row('SAMPLE ENTERPRISE (BHESTAN)', 24500, 18, 'BIMAL BHAVNAGARI', 's2', 'ASK', {answer: 'NO_ANSWER', next_on: '2026-12-19'}),
  row('SAMPLE AGENCY (SACHIN)', 161500, 20, 'BIMAL BHAVNAGARI', 's2', 'WAIT', {answer: 'BILL', next_on: '2026-12-21', note: 'Rate of 12 cases is wrong'}), row('SAMPLE MART (BARDOLI)', 621200, 6, 'MAYUR DESAI', 's3', 'LATER')];
const answers = [{party: 'SAMPLE AGENCY (SACHIN)', answer: 'BILL', next_on: '2026-12-21', note: 'Rate of 12 cases is wrong', due: 161500, at: '2026-12-19T05:30:00Z'}];
const sum = {due: 1542500, parties: 6, got: 143800, paid_by: 5, over30: 253500, over30_n: 1, todo: 4, broken: 1};
const board = (me, x = {}) => ({me, today: '2026-12-19', head: {id: 'h', name: P.h.name}, report: null, days: ['2026-12-18'], sum, rows, answers, brands, ...x});
const brands = [{id: 'cc', name: 'COCA-COLA', unit: 'cs'}, {id: 'rg', name: 'RAJNIGANDHA', unit: 'IC'}];
const O = (no, party, person, cc, rg, wait = false) => ({no, party, person, amount: cc + rg, wait, status: 'approved', brands: {...(cc ? {cc: {qty: Math.round(cc / 400), amount: cc}} : {}), ...(rg ? {rg: {qty: Math.round(rg / 5000), amount: rg}} : {})}});
const orders = [O('LXY-01', 'SAMPLE TRADERS (VARACHHA)', 'HARSH GOLAKIYA', 286000, 0), O('LXY-02', 'SAMPLE COLDRINKS (OLPAD)', 'NADIM TINWALA', 146600, 0), O('LXY-03', 'SAMPLE STORES (KATARGAM)', 'VINAS ZALAVADIYA', 0, 215000), O('LXY-04', 'SAMPLE PAN (ADAJAN)', 'VINAS ZALAVADIYA', 0, 95000, true), O('LXY-05', 'SAMPLE MART (BARDOLI)', 'MAYUR DESAI', 79450, 0)];
const ssum = {orders: 5, amount: 822050, wait: 1, wait_amount: 95000, sellers: 4, parties: 5};
const people = [['HARSH GOLAKIYA', 'manager'], ['VINAS ZALAVADIYA', 'manager'], ['NADIM TINWALA', 'sales'], ['MAYUR DESAI', 'sales'], ['BIMAL BHAVNAGARI', 'sales'], ['WILLIAM MAKWANA', 'sales'], ['VISHAL PATEL', 'manager']]
  .map(([name, role]) => ({name, role, orders: orders.filter(o => o.person === name).length, amount: orders.filter(o => o.person === name).reduce((a, o) => a + o.amount, 0)}));
const mv = (k, name, own, load, done, x = {}) => ({k, no: name, name, own, cap: 3500, body: 'PICKUP', fixed: null, drove: null, load_n: load ? 2 : 0, load_kg: load, done_n: done ? 2 : 0, done_kg: done, done_cs: 0, out_n: 0, given_n: 0, nokg: 0, att: null, why: null, ...x});
const vehicles = [mv('A', 'GJ05CY0001', true, 11216, 9400, {drove: 'DRIVER ONE', out_n: 1}), mv('B', 'GJ05CY0002', true, 7990, 7990, {drove: 'DRIVER TWO'}), mv('C', 'GJ05CY0003', true, 0, 0, {fixed: 'DRIVER THREE'}), mv('D', 'GJ05CY0004', true, 0, 0, {fixed: 'DRIVER FOUR', body: 'THREE_WHEELER', cap: 1500, why: 'In repair'}), mv('E', 'GJ07TU0005', false, 10229, 21043, {drove: 'OUTSIDE DRIVER', cap: 11000, body: 'EICHER'})];
const drivers = [mv('1', 'DRIVER ONE', true, 11216, 9400, {drove: 'GJ05CY0001', out_n: 1, att: {status: 'Present', in: '08:54', late: false}}), mv('2', 'DRIVER TWO', true, 7990, 7990, {drove: 'GJ05CY0002', att: {status: 'Present', in: '09:15', late: true}}), mv('3', 'DRIVER THREE', true, 0, 0, {fixed: 'GJ05CY0003', att: {status: 'Absent', in: null}}), mv('4', 'DRIVER FOUR', true, 0, 0, {fixed: 'GJ05CY0004', att: {status: 'Present', in: '08:58'}, why: 'No vehicle'}), mv('x', 'OUTSIDE DRIVER', false, 10229, 21043, {drove: 'GJ07TU0005'})];
const msum = {load_kg: 29435, load_n: 6, done_kg: 38433, done_n: 6, out_n: 1, out_kg: 1800, own: 4, own_worked: 2, outside: 1, drivers: 4, drivers_worked: 2, absent: 1, v_no_why: 1, d_no_why: 1, self_n: 3, self_kg: 2771, direct_n: 0, direct_kg: 0};
const mrows = [{no: 'LXY-01', party: 'SAMPLE TRADERS (VARACHHA)', vk: 'A', dk: '1', cs: 210, kg: 9400, load: true, done: true, out: false, given: false}, {no: 'LXY-02', party: 'SAMPLE COLDRINKS (OLPAD)', vk: 'A', dk: '1', cs: 40, kg: 1816, load: true, done: false, out: true, given: false}];
const home = (me, x = {}) => { const {rows: _, answers: __, brands: ___, ...h} = board(me, x); return {...h, sales: ssum, move: h.head ? msum : null}; };
const past = {day: '2026-12-18', head_name: P.h.name, note: null, by_itself: true, at: '2026-12-18T14:30:00Z', data: {sum, answers, missed: rows.slice(0, 2), sales: {sum: ssum, people}, move: msum, idle: [{kind: 'Vehicle', name: 'GJ05CY0003', why: null, absent: false}, {kind: 'Vehicle', name: 'GJ05CY0004', why: 'In repair', absent: false}, {kind: 'Driver', name: 'DRIVER THREE', why: null, absent: true}]}};
const fx = (who, b, me) => ({user: {id: who.id}, profile: {id: who.id, role: who.role, active: true, full_name: who.name, hidden: [], extra: []}, tables: {lwb_user_page_access: [{hidden: [], extra: []}]},
  rpc: {lwb_whats_new_last: {data: 99999}, lwb_payment_head_me: {data: me}, lwb_payment_head_board: b.error ? b : {data: b}, lwb_payment_head_home: b.error ? b : {data: home(b.me, {head: b.head, report: b.report})}, lwb_payment_head_sales: b.error ? b : {data: {day: '2026-12-19', brands, sum: ssum, people, orders}},
    lwb_payment_head_move: b.error ? b : {data: {day: '2026-12-19', sum: msum, vehicles, drivers, rows: mrows}}, lwb_payment_head_why_save: {data: {}}, lwb_payment_head_answer: {data: {next_on: '2026-12-20'}}, lwb_payment_head_past: {data: past},
    lwb_payment_head_send: {data: {answers: 1, not_answered: 4}}, lwb_payment_head_ask: {data: {asked: 4}}, lwb_task_add: {data: [1]}}});
let srv, b;
before(async () => { srv = await serve(REPO); b = await chromium.launch(); if (process.env.SHOTS) await mkdir(process.env.SHOTS, {recursive: true}); });
after(async () => { await b.close(); srv.close(); });
const calls = (p, n) => p.evaluate(n => window.__CALLS.filter(c => c.name === n).map(c => c.params), n);
const shot = (p, n) => process.env.SHOTS ? p.addStyleTag({content: '.lwbk-tip,.erp-toasts{display:none!important}'}).then(() => p.screenshot({path: `${process.env.SHOTS}/${n}.png`})) : null;
const go = async (f, w = 1366, h = 760, page = 'sales-head.html', query = '') => { const o = await open(b, srv.base, page, f, {query, width: w, height: h, scale: process.env.SHOTS ? 2 : 1}); o.p.setDefaultTimeout(6000); return o; };
const fits = async p => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
const inside = async p => assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('main *')].filter(e => { const x = e.closest('.box'); return x && e.getBoundingClientRect().right > x.getBoundingClientRect().right + 1; }).map(e => e.outerHTML.slice(0, 80))), [], 'nothing sticks out of its box');
const SIZES = [['web', 1366, 960], ['phone', 390, 844]];

const said = (p, re) => p.waitForFunction(x => new RegExp(x).test(document.getElementById('message').textContent), re);

for (const [name, w, h] of SIZES) test(`head: 4 icons and the report (${name})`, async () => {
  const {p, ctx, errors} = await go(fx(P.h, board('HEAD'), 'HEAD'), w, h);
  await p.waitForSelector('#icons a'); await fits(p); await inside(p); await shot(p, `1-task-${name}`);
  assert.equal(await p.locator('#title').innerText(), "Today's Task"); assert.doesNotMatch(await p.locator('main').innerText(), /responsib/i);
  assert.deepEqual(await p.locator('#icons a').evaluateAll(a => a.map(x => x.getAttribute('href').split('=')[1])), ['outstanding', 'sales', 'vehicle', 'driver']);
  assert.match(await p.locator('#icons').innerText(), /₹15\.43 L\s*4 to answer[\s\S]*₹8\.22 L[\s\S]*29\.4 T loaded\s*2 of 4 not used[\s\S]*2 of 4 worked\s*1 absent/);
  assert.match(await p.locator('#cols').innerText(), /4 parties, 1 vehicle, 1 driver/);
  await p.fill('#note', 'TWO PARTIES OUT OF TOWN'); await p.click('#send'); await said(p, '^Report sent');
  assert.deepEqual(await calls(p, 'lwb_payment_head_send'), [{p_note: 'TWO PARTIES OUT OF TOWN'}]);
  await p.evaluate(() => localStorage.setItem('sb-qstgwhbgbznxemajtave-auth-token', '{"user":{"id":"h"}}'));
  assert.ok(await p.evaluate(() => ERPShell.menuForMe('manager').flatMap(g => g.items.map(i => i.h)).includes('sales-head.html')), 'in the menu');
  assert.deepEqual(errors, []); await ctx.close();
});

for (const [name, w, h] of SIZES) test(`Outstanding: brand-wise, answer, give to seller (${name})`, async () => {
  const {p, ctx, errors} = await go(fx(P.h, board('HEAD'), 'HEAD'), w, h, 'sales-head.html', '?p=outstanding');
  await p.waitForSelector('[data-p]'); await fits(p); await inside(p); await shot(p, `2-outstanding-${name}`);
  assert.equal(await p.locator('.box').first().locator('[data-p]').count(), 4); assert.match(await p.locator('#sum').innerText(), /₹15\.43 L[\s\S]*Not answered\s*4/);
  await p.click('[data-brand=rg]'); assert.equal(await p.locator('[data-p]').count(), 1);
  assert.match(await p.locator('[data-p]').innerText(), /₹52,600/); assert.match(await p.locator('[data-p]').innerText(), /other brand ₹1,20,000 due/); await fits(p);
  await p.click('[data-brand=""]');
  const first = p.locator('[data-p]').first();
  assert.equal(await first.locator('[data-give]').count(), 0, 'own party: no Give to seller');
  assert.equal(await first.locator('a[href^="tel:"]').getAttribute('href'), 'tel:+919800000001');
  assert.equal(await p.locator('[data-p]').nth(2).locator('a[href^="tel:"]').count(), 0);
  await first.locator('[data-open]').click(); await first.locator('[data-pick=BILL]').click(); await first.locator('[data-save]').click();
  assert.match(await p.locator('#message').innerText(), /what is wrong/); assert.equal((await calls(p, 'lwb_payment_head_answer')).length, 0);
  await first.locator('[data-pick=PROMISE]').click(); assert.equal(await p.inputValue('#fd'), '2026-12-20');
  await p.fill('#fn', 'BY NEFT'); await fits(p); await inside(p); await first.locator('[data-save]').click(); await said(p, '^Saved');
  assert.deepEqual(await calls(p, 'lwb_payment_head_answer'), [{p_party: rows[0].party, p_answer: 'PROMISE', p_date: '2026-12-20', p_note: 'BY NEFT'}]);
  await p.locator('[data-p]').nth(1).locator('[data-give]').click(); await p.locator('.erp-dlg button').last().click(); await said(p, '^Task given');
  const t = (await calls(p, 'lwb_task_add'))[0].p; assert.deepEqual(t.assignees, ['s1']); assert.match(t.title, /SAMPLE COLDRINKS.*3,09,200/);
  assert.deepEqual(errors, []); await ctx.close();
});

for (const [name, w, h] of SIZES) test(`Sales, Vehicle, Driver pages (${name})`, async () => {
  const s = await go(fx(P.h, board('HEAD'), 'HEAD'), w, h, 'sales-head.html', '?p=sales'); let p = s.p;
  await p.waitForSelector('#cols [data-k]'); await p.locator('#cols [data-k="VINAS ZALAVADIYA"]').click(); await fits(p); await inside(p); await shot(p, `3-sales-${name}`);
  assert.match(await p.locator('#cols [data-k="VINAS ZALAVADIYA"]').innerText(), /2 orders · 62 IC[\s\S]*₹3,10,000[\s\S]*SAMPLE PAN/); assert.match(await p.locator('#cols [data-k="VISHAL PATEL"]').innerText(), /No sale/);
  await p.click('[data-brand=cc]'); assert.match(await p.locator('#sum').innerText(), /₹5\.12 L/); assert.match(await p.locator('#cols [data-k="VINAS ZALAVADIYA"]').innerText(), /No sale/);
  await p.fill('#date', '2026-12-18'); await p.waitForFunction(() => window.__CALLS.filter(c => c.name === 'lwb_payment_head_sales').length === 2);
  assert.equal((await calls(p, 'lwb_payment_head_sales'))[1].p_day, '2026-12-18'); assert.deepEqual(s.errors, []); await s.ctx.close();
  const v = await go(fx(P.h, board('HEAD'), 'HEAD'), w, h, 'sales-head.html', '?p=vehicle'); p = v.p;
  await p.waitForSelector('#cols [data-k]'); await fits(p); await inside(p); await shot(p, `4-vehicle-${name}`);
  assert.match(await p.locator('#cols [data-k=A]').innerText(), /GJ05CY0001[\s\S]*11\.2 T[\s\S]*9\.4 T[\s\S]*1 not delivered yet/); await p.locator('#cols [data-k=A]').click(); assert.equal(await p.locator('#cols [data-k=A] .sub div').count(), 2);
  await p.locator('#cols [data-k=C] select').selectOption('In repair'); await said(p, '^Reason saved'); assert.deepEqual(await calls(p, 'lwb_payment_head_why_save'), [{p_kind: 'VEHICLE', p_ref: 'C', p_why: 'In repair'}]);
  assert.equal(await p.locator('#cols [data-k=E] select').count(), 0); assert.deepEqual(v.errors, []); await v.ctx.close();
  const d = await go(fx(P.h, board('HEAD'), 'HEAD'), w, h, 'sales-head.html', '?p=driver'); p = d.p;
  await p.waitForSelector('#cols [data-k]'); await fits(p); await inside(p); await shot(p, `5-driver-${name}`);
  assert.match(await p.locator('#cols [data-k="3"]').innerText(), /Absent/); assert.match(await p.locator('#cols [data-k="2"]').innerText(), /In 09:15 \(late\)/); assert.deepEqual(d.errors, []); await d.ctx.close();
});

for (const [name, w, h] of SIZES) test(`Admin: same icons, reminder, older report, no answers from Admin (${name})`, async () => {
  const f = fx(P.m, board('ADMIN', {report: {at: '2026-12-19T06:00:00Z', note: 'Two parties out of town', by_itself: false}}), 'ADMIN'), {p, ctx, errors} = await go(f, w, h);
  await p.waitForSelector('#icons a'); await fits(p); assert.match(await p.locator('#title').innerText(), /Sales Head Task: HARSH/); assert.equal(await p.locator('#send').count(), 0);
  await p.click('#ask'); await said(p, '^Reminder sent');
  await p.selectOption('#day', '2026-12-18'); await p.waitForFunction(() => /Not sent by/.test(document.getElementById('cols').textContent));
  assert.equal(await p.locator('#cols button').count(), 0); await fits(p); await inside(p); await shot(p, `6-old-report-${name}`); assert.deepEqual(errors, []); await ctx.close();
  for (const q of ['outstanding', 'vehicle']) { const a = await go(f, w, h, 'sales-head.html', '?p=' + q); await a.p.waitForSelector('#cols .p'); assert.equal(await a.p.locator('[data-open],[data-give],[data-why]').count(), 0); await a.ctx.close(); }
});

test('another Sales Head: refused on every page, not in the menu; no head set: told where to set it', async () => {
  for (const q of ['', '?p=outstanding', '?p=sales', '?p=vehicle', '?p=driver']) {
    const a = await go(fx(P.v, {error: 'Only Admin and the head of all sales can open this page.'}, ''), 1366, 760, 'sales-head.html', q);
    await said(a.p, 'Only Admin'); assert.equal(await a.p.locator('#cols .p, #icons a').count(), 0);
    if (!q) assert.ok(!await a.p.evaluate(() => ERPShell.menuForMe('manager').flatMap(g => g.items.map(i => i.h)).includes('sales-head.html'))); await a.ctx.close();
  }
  const n = await go(fx(P.m, board('ADMIN', {head: null}), 'ADMIN')); await said(n.p, 'Team tree'); await n.ctx.close();
});

for (const [name, w, h] of SIZES) test(`Dashboard icons: only for the head (${name})`, async () => {
  const a = await go(fx(P.h, board('HEAD'), 'HEAD'), w, h, 'dashboard.html');
  await a.p.waitForSelector('#headSales a'); assert.equal(await a.p.locator('#headSales a').count(), 4); assert.match(await a.p.locator('#headSales').innerText(), /4 to answer/); await fits(a.p);
  if (process.env.SHOTS) await a.p.locator('#headSales').screenshot({path: `${process.env.SHOTS}/7-dashboard-${name}.png`}); await a.ctx.close();
  const v = await go(fx(P.v, board('HEAD'), ''), w, h, 'dashboard.html'); await v.p.waitForTimeout(800);
  assert.ok(await v.p.locator('#headSales').isHidden()); assert.equal((await calls(v.p, 'lwb_payment_head_home')).length, 0); await v.ctx.close();
});
