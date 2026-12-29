// Party ledger (Mohit, 29 Dec 2026): total debit - total credit = closing with the opening in it, and every bill by its
// Tally bill number, on the screen, on paper, in Excel, in the image / PDF pages and in the copied text.
// SHOTS=<folder> saves pictures.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {open, print} from './fixture.mjs';
const {chromium} = createRequire(import.meta.url)('playwright');
const SHOTS = process.env.SHOTS, P = 'SHREE JAGDISH TRADER (BARDOLI)', CC = 'c1';
// date, Tally bill no., PO, amount: one PO (01273) has two Tally bills
const BILLS = '1130 10965 00794 114367,1130 10968 00785 149500,1130 10959 00784 89150,1201 10986 00838 93600,1201 10995 00839 83800,1202 11009 00876 136806,1202 11020 00877 73776,1203 11035 00904 119325,1204 11060 00931 143150,1204 11071 00945 122315,1205 11083 00952 95329,1205 11092 00972 157777,1205 11097 00980 99975,1205 11101 00983 97835,1207 11110 00994 169130,1207 11109 00986 119760,1207 11121 00999 107010,1208 11140 01048 163540,1208 11143 01045 121600,1208 11132 01023 84360,1208 11149 01046 99975,1209 11159 01073 57680,1210 11182 01125 162275,1211 11211 01154 118760,1212 11229 01176 142350,1212 11235 01177 107880,1214 11250 01207 121600,1214 11257 01220 132260,1214 11260 01208 37000,1215 11280 01242 151990,1215 11276 01244 95040,1215 11283 01243 164300,1216 11299 01273 116480,1216 11309 01273 104832,1217 11325 01324 165060,1219 11355 01368 126720,1219 11353 01366 88180,1219 11358 01367 148195,1219 11364 01369 124040,1221 11375 01402 95040,1221 11387 01430 77440,1222 11398 01438 132680,1222 11410 01437 172378,1223 11422 01459 133660,1225 11451 01504 82920,1225 11471 01533 146600,1226 11482 01549 93920,1228 11508 01592 122550,1228 11521 01593 167960'.split(',').map(x => x.split(' '));
const PAYS = '1205 500000,1205 510000,1208 300000,1208 90000,1209 70000,1210 80000,1214 40000,1215 60000,1217 490000,1217 130000,1218 26000,1218 100000,1219 499500,1219 13470,1225 61500,1225 21770,1225 5700,1226 25000,1226 25000,1227 100000,1227 41680,1227 10000,1227 25090,1228 47250'.split(',').map(x => x.split(' '));
const iso = d => '2026-' + d.slice(0, 2) + '-' + d.slice(2);
const real = (opening, extra = []) => D => {
  D.lwb_party_billing.today = '2026-12-29';D.lwb_party_billing.orders = [];D.lwb_payment_claim_pending = [];
  D.lwb_party_ledger_bj = [{entry_date: '2026-11-29', entry_kind: 'OPENING', ref_no: 'Opening Balance', debit: Math.max(opening, 0), credit: Math.max(-opening, 0)},
    ...BILLS.map(([d, no, po, a]) => ({entry_date: iso(d), entry_kind: 'TALLY_BILL', ref_no: no, order_no: 'LXY-' + po, debit: +a, credit: 0, note: 'Tally bill'})),
    ...PAYS.map(([d, a]) => ({entry_date: iso(d), entry_kind: 'PARTY_PAYMENT', ref_no: 'UPI', order_no: null, debit: 0, credit: +a})), ...extra]
    .map((x, i) => ({customer_name: P, company_id: CC, created_at: x.entry_date + 'T10:00:' + String(i % 60).padStart(2, '0'), note: '', ...x}));
  return D;
};
// from = first day of the ledger; 30 Nov puts the opening before the period
const go = async (change, view, from = '2026-11-29') => {
  const o = await open(b, 0, '?v=led&party=' + encodeURIComponent(P), view, change);
  await o.p.evaluate(f => {const s = (id, v) => {const e = document.getElementById(id);e.value = v;e.dispatchEvent(new Event('change'))};s('lF', f);s('lT', '2026-12-29')}, from);
  await o.p.evaluate(() => {window.__share = null;const S = LWBLedgerShare.show;LWBLedgerShare.show = d => {window.__share = d;return S(d)}});
  return o;
};
const share = async p => {await p.click('[data-limg]');await p.waitForSelector('.lls-box');return p.evaluate(() => LWBLedgerShare.pages(__share).map((_, i) => LWBLedgerShare.text(__share, i)))};
const foot = p => p.$$eval('#box tfoot td', T => T.map(x => x.textContent));
let b;
before(async () => {b = await chromium.launch()});
after(() => b.close());

test('opening before the period (as in the PDF of the party): total and closing agree everywhere', async () => {
  const {ctx, p, errors} = await go(real(-2085657), undefined, '2026-11-30');
  assert.deepEqual((await foot(p)).slice(1), ['Total with opening · 73 entries', '₹58,31,870.00', '₹53,57,617.00', '₹4,74,253Dr']);
  if (SHOTS) {await p.screenshot({path: SHOTS + '/web-top.png'});await p.locator('#box tfoot').scrollIntoViewIfNeeded();await p.screenshot({path: SHOTS + '/web-total.png'})}
  // Excel
  const x = await p.evaluate(async () => {let g;LWBSales.excel = (_, s) => {g = s[0]};document.getElementById('xlBtn').click();await 0;return g});
  assert.deepEqual(x.rows[0].slice(5), ['', 2085657, -2085657]);
  assert.deepEqual(x.rows.at(-1).slice(5), [5831870, 5357617, 474253]);
  const col = i => x.rows.slice(0, -1).reduce((a, r) => a + (Number(r[i]) || 0), 0);
  assert.deepEqual([col(5), col(6)], [5831870, 5357617]);
  // paper: Tally numbers, no PO of a bill
  const w = await print(ctx, p), t = await w.textContent('body');
  assert.match(t, /11299/);assert.doesNotMatch(t, /LXY-/);assert.match(t, /Total with opening/);
  await w.close();
  // image, PDF, text
  const T = await share(p), all = T.join('\n');
  assert.equal(T.length, 3);
  for (const [, no] of BILLS) assert.ok(all.includes('| ' + no + ' |'), no);
  assert.doesNotMatch(all, /LXY-/);
  assert.match(T[0], /30\/11\/2026 \| Opening \| - \| 20,85,657/);
  assert.match(T[2], /Opening 30\/11\/2026 \| \| - \| 20,85,657\nEntries .* \| \| 58,31,870 \| 32,71,960\n\*Total\* \| \| 58,31,870 \| 53,57,617\n\*Closing balance: ₹4,74,253 Dr\*$/);
  if (SHOTS) for (const i of [0, 1, 2]) (await import('node:fs')).writeFileSync(SHOTS + '/page-' + (i + 1) + '.png', Buffer.from((await p.evaluate(i => LWBLedgerShare.draw(__share, i).toDataURL(), i)).split(',')[1], 'base64'));
  assert.deepEqual(errors, []);await ctx.close();
});

test('opening inside the period is one entry and is not counted twice', async () => {
  const {ctx, p, errors} = await go(real(-2085657));
  assert.deepEqual((await foot(p)).slice(1), ['Total · 74 entries', '₹58,31,870.00', '₹53,57,617.00', '₹4,74,253Dr']);
  assert.match((await share(p)).at(-1), /\n\*Total\* \| \| 58,31,870 \| 53,57,617\n\*Closing balance: ₹4,74,253 Dr\*$/);
  assert.deepEqual(errors, []);await ctx.close();
});

test('party that owes from before: opening is in the debit total; a bill with no Tally bill is named, not hidden', async () => {
  const {ctx, p, errors} = await go(real(100000, [{entry_date: '2026-12-28', entry_kind: 'ERP_BILL', ref_no: 'LWB-9', order_no: 'LXY-01600', debit: 5000, credit: 0}]), {width: 390, height: 844}, '2026-11-30');
  assert.deepEqual((await foot(p)).slice(2), ['₹59,36,870.00', '₹32,71,960.00', '₹26,64,910Dr']);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll on phone');
  const t = (await share(p)).join('\n');
  assert.match(t, /Tally bill pending \(LXY-01600\) \| 5,000/);
  assert.match(t, /\*Total\* \| \| 59,36,870 \| 32,71,960\n\*Closing balance: ₹26,64,910 Dr\*/);
  assert.deepEqual(errors, []);await ctx.close();
});

test('pictures on phone', {skip: !SHOTS}, async () => {
  const {ctx, p} = await go(real(-2085657), {width: 390, height: 844}, '2026-11-30');
  await p.screenshot({path: SHOTS + '/phone-top.png'});await p.locator('#box tfoot').scrollIntoViewIfNeeded();await p.screenshot({path: SHOTS + '/phone-total.png'});await ctx.close();
});
