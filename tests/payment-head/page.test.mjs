import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {serve, open, REPO} from '../driver-office-ui/harness.mjs';

// sales-head.html as the head, Admin and another Sales Head + the Dashboard strip. Made-up parties. SHOTS=folder saves pictures.
const P = {h: {id: 'h', name: 'HARSH GOLAKIYA', role: 'manager'}, v: {id: 'v', name: 'VISHAL PATEL', role: 'manager'}, m: {id: 'm', name: 'MOHIT VAGHELA', role: 'admin'}};
const row = (party, due, age, seller, seller_id, state, x = {}) => ({party, due, age, got: 0, seller, seller_id, seller_role: seller_id === 'h' || seller_id === 'n' ? 'manager' : 'sales', mobile: '9800000001',
  answer: null, next_on: null, note: null, promises: 0, state, ...x});
const rows = [row('SAMPLE TRADERS (VARACHHA)', 253500, 34, 'HARSH GOLAKIYA', 'h', 'BROKEN', {answer: 'PROMISE', next_on: '2026-12-17', note: 'Said NEFT by Thursday', promises: 2}),
  row('SAMPLE COLDRINKS (OLPAD)', 309200, 28, 'NADIM TINWALA', 's1', 'TODAY', {answer: 'PROMISE', next_on: '2026-12-19', promises: 1}),
  row('SAMPLE STORES (KATARGAM)', 172600, 22, 'VINAS ZALAVADIYA', 'n', 'ASK', {mobile: ''}), row('SAMPLE ENTERPRISE (BHESTAN)', 24500, 18, 'BIMAL BHAVNAGARI', 's2', 'ASK', {answer: 'NO_ANSWER', next_on: '2026-12-19'}),
  row('SAMPLE AGENCY (SACHIN)', 161500, 20, 'BIMAL BHAVNAGARI', 's2', 'WAIT', {answer: 'BILL', next_on: '2026-12-21', note: 'Rate of 12 cases is wrong'}), row('SAMPLE MART (BARDOLI)', 621200, 6, 'MAYUR DESAI', 's3', 'LATER')];
const answers = [{party: 'SAMPLE AGENCY (SACHIN)', answer: 'BILL', next_on: '2026-12-21', note: 'Rate of 12 cases is wrong', due: 161500, at: '2026-12-19T05:30:00Z'}];
const sum = {due: 1542500, parties: 6, got: 143800, paid_by: 5, over30: 253500, over30_n: 1, todo: 4, broken: 1};
const board = (me, x = {}) => ({me, today: '2026-12-19', head: {id: 'h', name: P.h.name}, report: null, days: ['2026-12-18'], sum, rows, answers, ...x});
const past = {day: '2026-12-18', head_name: P.h.name, note: null, by_itself: true, at: '2026-12-18T14:30:00Z', data: {sum, answers, missed: rows.slice(0, 2)}};
const fx = (who, b, me) => ({user: {id: who.id}, profile: {id: who.id, role: who.role, active: true, full_name: who.name, hidden: [], extra: []}, tables: {lwb_user_page_access: [{hidden: [], extra: []}]},
  rpc: {lwb_whats_new_last: {data: 99999}, lwb_payment_head_me: {data: me}, lwb_payment_head_board: b.error ? b : {data: b}, lwb_payment_head_answer: {data: {next_on: '2026-12-20'}}, lwb_payment_head_past: {data: past},
    lwb_payment_head_send: {data: {answers: 1, not_answered: 4}}, lwb_payment_head_ask: {data: {asked: 4}}, lwb_task_add: {data: [1]}}});
let srv, b;
before(async () => { srv = await serve(REPO); b = await chromium.launch(); if (process.env.SHOTS) await mkdir(process.env.SHOTS, {recursive: true}); });
after(async () => { await b.close(); srv.close(); });
const calls = (p, n) => p.evaluate(n => window.__CALLS.filter(c => c.name === n).map(c => c.params), n);
const shot = (p, n) => process.env.SHOTS ? p.addStyleTag({content: '.lwbk-tip,.erp-toasts{display:none!important}'}).then(() => p.screenshot({path: `${process.env.SHOTS}/${n}.png`})) : null;
const go = async (f, w = 1366, h = 760, page = 'sales-head.html') => { const o = await open(b, srv.base, page, f, {width: w, height: h, scale: process.env.SHOTS ? 2 : 1}); o.p.setDefaultTimeout(6000); return o; };
const fits = async p => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
const inside = async p => assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('main *')].filter(e => { const x = e.closest('.box'); return x && e.getBoundingClientRect().right > x.getBoundingClientRect().right + 1; }).map(e => e.outerHTML.slice(0, 80))), [], 'nothing sticks out of its box');
const SIZES = [['web', 1366, 960], ['phone', 390, 844]];

for (const [name, w, h] of SIZES) test(`head: answers, gives to seller, sends the report (${name})`, async () => {
  const {p, ctx, errors} = await go(fx(P.h, board('HEAD'), 'HEAD'), w, h);
  await p.waitForSelector('[data-p]'); await fits(p); await shot(p, `1-head-${name}`);
  assert.equal(await p.locator('.box').first().locator('[data-p]').count(), 4);
  assert.match(await p.locator('#sum').innerText(), /₹15\.43 L[\s\S]*Not answered\s*4/);
  const first = p.locator('[data-p]').first();
  assert.equal(await first.locator('[data-give]').count(), 0, 'own party: no Give to seller');
  assert.equal(await first.locator('a[href^="tel:"]').getAttribute('href'), 'tel:+919800000001');
  assert.equal(await p.locator('[data-p]').nth(2).locator('a[href^="tel:"]').count(), 0);
  await first.locator('[data-open]').click(); await first.locator('[data-pick=BILL]').click(); await first.locator('[data-save]').click();
  assert.match(await p.locator('#message').innerText(), /what is wrong/); assert.equal((await calls(p, 'lwb_payment_head_answer')).length, 0);
  await first.locator('[data-pick=PROMISE]').click(); assert.equal(await p.inputValue('#fd'), '2026-12-20');
  await p.fill('#fn', 'BY NEFT'); await fits(p); await inside(p); await p.locator('[data-save]').evaluate(e => e.scrollIntoView({block: 'center'})); await shot(p, `2-answer-${name}`);
  await first.locator('[data-save]').click(); await p.waitForFunction(() => /^Saved/.test(document.getElementById('message').textContent));
  assert.deepEqual(await calls(p, 'lwb_payment_head_answer'), [{p_party: rows[0].party, p_answer: 'PROMISE', p_date: '2026-12-20', p_note: 'BY NEFT'}]);
  await p.locator('[data-p]').nth(1).locator('[data-give]').click(); await p.locator('.erp-dlg button').last().click();
  await p.waitForFunction(() => /^Task given/.test(document.getElementById('message').textContent));
  const t = (await calls(p, 'lwb_task_add'))[0].p; assert.deepEqual(t.assignees, ['s1']); assert.match(t.title, /SAMPLE COLDRINKS.*3,09,200/);
  await p.fill('#note', 'TWO PARTIES OUT OF TOWN'); await p.click('#send'); await p.waitForFunction(() => /^Report sent/.test(document.getElementById('message').textContent));
  assert.deepEqual(await calls(p, 'lwb_payment_head_send'), [{p_note: 'TWO PARTIES OUT OF TOWN'}]);
  await p.evaluate(() => localStorage.setItem('sb-qstgwhbgbznxemajtave-auth-token', '{"user":{"id":"h"}}'));
  assert.ok(await p.evaluate(() => ERPShell.menuForMe('manager').flatMap(g => g.items.map(i => i.h)).includes('sales-head.html')), 'in the menu');
  assert.deepEqual(errors, []); await ctx.close();
});

for (const [name, w, h] of SIZES) test(`Admin: report view, reminder, older day (${name})`, async () => {
  const {p, ctx, errors} = await go(fx(P.m, board('ADMIN', {report: {at: '2026-12-19T06:00:00Z', note: 'Two parties out of town', by_itself: false}}), 'ADMIN'), w, h);
  await p.waitForSelector('[data-p]'); await fits(p); await inside(p); await shot(p, `3-admin-${name}`);
  assert.equal(await p.locator('[data-open],[data-give],#send').count(), 0);
  assert.match(await p.locator('#title').innerText(), /Report from HARSH/);
  await p.click('#ask'); await p.waitForFunction(() => /^Reminder sent/.test(document.getElementById('message').textContent));
  await p.selectOption('#day', '2026-12-18'); await p.waitForFunction(() => /Not sent by/.test(document.getElementById('cols').textContent));
  assert.equal(await p.locator('#cols button').count(), 0); await fits(p); await shot(p, `4-old-report-${name}`);
  assert.deepEqual(errors, []); await ctx.close();
});

test('another Sales Head: refused, not in the menu; no head set: told where to set it', async () => {
  const a = await go(fx(P.v, {error: 'Only Admin and the head of all sales can open this page.'}, ''));
  await a.p.waitForFunction(() => /Only Admin/.test(document.body.textContent) || !/sales-head/.test(location.pathname));
  assert.equal(await a.p.locator('[data-p]').count(), 0);
  assert.ok(!await a.p.evaluate(() => ERPShell.menuForMe('manager').flatMap(g => g.items.map(i => i.h)).includes('sales-head.html'))); await a.ctx.close();
  const n = await go(fx(P.m, board('ADMIN', {head: null}), 'ADMIN'));
  await n.p.waitForFunction(() => /Team tree/.test(document.getElementById('message').textContent)); await n.ctx.close();
});

for (const [name, w, h] of SIZES) test(`Dashboard strip: only for the head (${name})`, async () => {
  const a = await go(fx(P.h, board('HEAD'), 'HEAD'), w, h, 'dashboard.html');
  await a.p.waitForSelector('#headSales a'); assert.match(await a.p.locator('#headSales').innerText(), /4 to answer/); await fits(a.p);
  if (process.env.SHOTS) await a.p.locator('#headSales').screenshot({path: `${process.env.SHOTS}/5-dashboard-${name}.png`}); await a.ctx.close();
  const v = await go(fx(P.v, board('HEAD'), ''), w, h, 'dashboard.html'); await v.p.waitForTimeout(800);
  assert.ok(await v.p.locator('#headSales').isHidden()); assert.equal((await calls(v.p, 'lwb_payment_head_board')).length, 0); await v.ctx.close();
});
