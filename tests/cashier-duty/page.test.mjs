import {describe, test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {serve, open, REPO} from '../driver-office-ui/harness.mjs';

// Today's cashier popup (gate-duty-nag.js) + menu of the assigned person, on a real page with a stand-in database.
// SHOTS=folder also saves screenshots.
const P = {vishal: {id: 'v', name: 'VISHAL PATEL', role: 'manager'}, vinas: {id: 'n', name: 'VINAS ZALAVADIYA', role: 'manager'},
  harsh: {id: 'h', name: 'HARSH GOLAKIYA', role: 'manager'}, yogesh: {id: 'y', name: 'YOGESH PATEL', role: 'accounts'}, mohit: {id: 'm', name: 'MOHIT VAGHELA', role: 'admin'}};
const board = (x = {}) => ({day: '2026-12-19', assigned: null, done: false, by: null, cashiers: [P.vishal], holders: [P.mohit], pending: null,
  people: [P.vishal, P.vinas, P.harsh, P.yogesh], ...x});
const fx = (who, {b = board(), duty = {on_duty: false, rest: false}, extra = [], gate = {holder: 'HARSH GAJERA'}} = {}) => ({user: {id: who.id},
  profile: {id: who.id, role: who.role, active: true, full_name: who.name, hidden: [], extra},
  tables: {lwb_user_page_access: [{hidden: [], extra}]},
  rpc: {lwb_whats_new_last: {data: 99999}, lwb_gate_nag: {data: gate}, lwb_acc_cduty_board: {data: b}, lwb_acc_cduty_assign: {data: {}}, lwb_acc_on_duty: {data: duty},
    lwb_acc_today_cashier: {data: {me: who.id, cashiers: b.cashiers, holders: b.holders, pending: b.pending}}, lwb_vret_staff: {data: 'admin'}, lwb_vret_list: {data: []}}});
let srv, b;
before(async () => { srv = await serve(REPO); b = await chromium.launch(); if (process.env.SHOTS) await mkdir(process.env.SHOTS, {recursive: true}); });
after(async () => { await b.close(); srv.close(); });
const calls = (p, n) => p.evaluate(n => window.__CALLS.filter(c => c.name === n).map(c => c.params), n);
const shot = (p, n) => process.env.SHOTS ? p.screenshot({path: `${process.env.SHOTS}/${n}.png`}) : null;
const PAGE = process.env.PAGE || 'vehicle-return.html';
const go = async (f, width = 1366, height = 760) => { const o = await open(b, srv.base, PAGE, f, {width, height, scale: process.env.SHOTS ? 2 : 1}); o.p.setDefaultTimeout(6000); return o; };
const menu = p => p.evaluate(() => ERPShell.menuForMe('manager').flatMap(g => g.items.map(i => i.h)));

describe('today\'s cashier', {concurrency: 3}, () => {
for (const [name, w, h] of [['web', 1366, 760], ['phone', 390, 800]]) test(`Admin gets the popup and assigns (${name})`, async () => {
  const {p, ctx, errors} = await go(fx(P.mohit), w, h);
  await p.waitForSelector('.gdn', {timeout: 9000});
  assert.match(await p.locator('.gdn').innerText(), /No cashier today/);
  assert.equal(await p.locator('.gdn .pk button').count(), 4);
  assert.ok(await p.locator('.gdn [data-a=go]').isDisabled());
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
  await p.click('.gdn [data-id=n]'); await shot(p, `1-assign-${name}`);
  await p.click('.gdn [data-a=go]'); await p.waitForSelector('.gdn', {state: 'detached'});
  assert.deepEqual(await calls(p, 'lwb_acc_cduty_assign'), [{p_user: 'n', p_note: null}]);
  assert.deepEqual(errors, []); await ctx.close();
});

test('already assigned: no popup by itself; a tap on the chip shows and changes it', async () => {
  for (const [name, w, h] of [['web', 1366, 760], ['phone', 390, 800]]) {
    const {p, ctx} = await go(fx(P.mohit, {b: board({assigned: 'n', done: true, by: P.mohit.name, cashiers: [P.vinas]})}), w, h);
    await p.waitForTimeout(5000);
    assert.equal(await p.locator('.gdn').count(), 0);
    await p.click('.erp-top .erp-avatar'); await p.click('.erp-cashier'); await p.waitForSelector('.gdn');
    assert.match(await p.locator('.gdn').innerText(), /Cashier now: VINAS ZALAVADIYA/);
    assert.equal(await p.locator('.gdn [data-id=n]').count(), 0);
    await shot(p, `2-change-${name}`); await ctx.close();
  }
});

test('gate popup and cashier popup come one after the other', async () => {
  const {p, ctx} = await go(fx(P.mohit, {gate: {holder: null, gms: [{id: 'g', name: 'HARSH GAJERA'}]}}));
  await p.waitForSelector('.gdn', {timeout: 9000});
  assert.equal(await p.locator('.gdn').count(), 1); assert.match(await p.locator('.gdn').innerText(), /Gate Pass duty/);
  await p.click('.gdn [data-a=later]'); await p.waitForFunction(() => /No cashier/.test(document.querySelector('.gdn')?.textContent || ''));
  assert.equal(await p.locator('.gdn').count(), 1); await ctx.close();
});

test('menu: assigned Sales Head has the Cashier pages; the permanent tick of another one rests', async () => {
  const cash = 'accounts-dashboard.html#cash', set = board({assigned: 'n', done: true, cashiers: [P.vinas]});
  const a = await go(fx(P.vinas, {b: set, duty: {on_duty: true, assigned: true, rest: false}}));
  await a.p.waitForTimeout(600); let m = await menu(a.p);
  for (const h of [cash, 'party-billing.html#cash', 'vehicle-return.html', 'sales-return.html']) assert.ok(m.includes(h), h);
  await a.ctx.close();
  const v = await go(fx(P.vishal, {b: set, extra: [cash], duty: {on_duty: false, rest: true}}));
  await v.p.waitForTimeout(600); m = await menu(v.p);
  assert.ok(!m.includes(cash) && !m.includes('vehicle-return.html')); await v.ctx.close();
  const o = await go(fx(P.vishal, {extra: [cash]}));
  await o.p.waitForTimeout(600); assert.ok((await menu(o.p)).includes(cash), 'nobody assigned: the tick works'); await o.ctx.close();
});
});
