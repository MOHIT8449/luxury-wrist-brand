// Print of Ledger & Outstanding (books-print.js, Mohit 25 Dec 2026): column names, S.No., one line per party, no buttons.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {open, print} from './fixture.mjs';
let b;before(async () => {b = await chromium.launch()});after(() => b.close());
const read = w => w.evaluate(() => ({head: [...document.querySelectorAll('th')].map(x => x.textContent),
  rows: [...document.querySelectorAll('tbody tr:not(.tot)')].map(r => [...r.cells].map(c => c.textContent)),
  tot: [...document.querySelectorAll('.tot td')].map(c => c.textContent), sub: (document.querySelector('header p') || {}).textContent || '',
  controls: document.querySelectorAll('button,input,.dl-cb').length}));
const n = s => {const v = Number(s.replace(/[^\d]/g, ''));return /−|Cr$/.test(s) ? -v : v};

test('Outstanding party-wise: headings, S.No., every party once, each line adds up', async () => {
  const {ctx, p, errors} = await open(b, 340), w = await print(ctx, p), r = await read(w);
  assert.deepEqual(r.head, ['S.No.', 'Party', 'Bills', 'Days', 'Bills due', 'Opening / Advance', 'Balance']);
  assert.equal(r.controls, 0);
  assert.equal(r.rows.length, 344, 'also the rows behind "Show more" (screen shows 300)');
  assert.deepEqual(r.rows.map(x => x[0]), r.rows.map((_, i) => String(i + 1)));
  assert.equal(new Set(r.rows.map(x => x[1])).size, 344);
  for (const x of r.rows) assert.equal(n(x[4]) + n(x[5]), n(x[6]), x.join(' | '));
  assert.deepEqual(r.rows[0], ['1', 'SHREE JAGDISH TRADER (BARDOLI)', '1', '10', '₹7,78,675', '−₹2,85,912', '₹4,92,763Dr']);
  assert.ok(r.rows.some(x => x[1] === 'VIHA ENTERPRISE' && x[6] === '₹2,12,400Dr'));
  assert.ok(r.rows.some(x => x[1] === 'RAMESH PATEL (9876543210)₹3,200 bill pending'));
  assert.equal(r.tot[1], 'Total');
  assert.equal(n(r.tot[6]), r.rows.reduce((a, x) => a + n(x[6]), 0));
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('search on the page: print has only those parties and says so', async () => {
  const {ctx, p} = await open(b, 20);
  await p.fill('#q', 'viha');
  const r = await read(await print(ctx, p));
  assert.equal(r.rows.length, 1);assert.match(r.sub, /Party-wise · To collect · 1 party · Search: viha/);
  await ctx.close();
});

test('every other list also prints with its column names and no buttons', async () => {
  const {ctx, p, errors} = await open(b, 5);
  const go = async (click, head) => {await p.evaluate(click);const r = await read(await print(ctx, p));assert.deepEqual(r.head, head);assert.equal(r.controls, 0);assert.ok(r.rows.length);return r};
  await go(() => document.querySelector('#oMode [data-v=bill]').click(), ['S.No.', 'Bill date', 'Bill no.', 'Party', 'PO', 'Days', 'Bill', 'Received', 'CN / Return', 'Due']);
  await go(() => {document.querySelector('#oMode [data-v=party]').click();document.querySelector('#box tr[data-r="0"]').click()}, ['S.No.', 'Bill date', 'Bill no.', 'PO', 'Days', 'Bill', 'Received', 'CN / Return', 'Due']);
  await go(() => document.querySelector('[data-led]').click(), ['Date', 'Particulars', 'Debit', 'Credit', 'Balance']);
  await go(() => {document.querySelector('#crumb [data-cr]').click()}, ['S.No.', 'Party', 'Opening', 'Debit', 'Credit', 'Closing']);
  for (const [s, h] of [['rec', ['S.No.', 'Date', 'Party', 'Type', 'Mode', 'Ref / Against', 'Amount']], ['sum', ['S.No.', 'Party', 'Opening', 'Billed', 'Received', 'Return / CN', 'Balance now']], ['day', ['S.No.', 'Date', 'Vch type', 'Party', 'Vch no.', 'Debit', 'Credit']]]) {
    await p.click('#tabs [data-sec=' + s + ']');
    assert.deepEqual((await read(await print(ctx, p))).head, h);
  }
  assert.deepEqual(errors, []);
  await ctx.close();
});
