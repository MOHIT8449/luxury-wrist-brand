import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {parse, match, fixBatch, madeOn} = createRequire(import.meta.url)('./load.cjs');
const now = new Date('2026-12-29');
// what the reader gave for the real sticker photo (29 Dec 2026), at 4 sizes and 2 page modes
const READS = ['2. 25LPLBTN1X9 pT MPOF 90.00\nProduct code Best Before End\n106590 270601\nBatch\n6LO3MA1C1B\nCase Quantity\n48\nShelf Life MRP\n180 90\n___000000000061284494\nMG Ng',
  '2.25LPLBTN1X9 Sprite MPOF 90.00\nProduct code Best Before End\n106590. 270601\nBatch\n6LO3MA1C1B\nCase Quantity\n48\nShelf Life MRP\n180 90\n000000000061284494',
  '= w Z J7= BE\n275 2 B= rE\nf= 2.25LPLBTN1X9 Sprite MPOF 90.00 =\noe 7 Product code Best Before End =\nTBE 106590 270601 3 =\n: 6L03MA1C1B 48 IE =\nBe 00000000006 1284494 =\n000000000061284494',
  '2.25LPLBTN1X9 Sprite MPOF 90.00 =\nfa 106590 270601 =\niid Batch Case Quantity ==\nhoz 6LO3MA1C1B 48\ni lit Shelf Life MRP ===\nEG 000000000061284494 ='];
test('the real sticker, as read at different sizes', () => {
  for (const t of READS) { const r = parse(t, now); assert.deepEqual([r.code, r.batch, r.bb, r.plate, r.made, r.ok], ['106590', '6L03MA1C1B', '2027-06-01', '000000000061284494', '2026-12-03', true], t); }
  assert.equal(parse(READS[1], now).cases, '48'); assert.equal(parse(READS[3], now).cases, '48'); assert.equal(parse(READS[1], now).mrp, '90');
});
test('a gap in the batch is closed; a line of zeros is no plate', () => { const r = parse('106590 270601\n6LO3MA1 C1B 48\n000000000000000000', now); assert.deepEqual([r.batch, r.cases, r.plate], ['6L03MA1C1B', '48', '']); });
test('no sticker in the picture = nothing made up', () => { for (const t of ['', 'EXIT GATE 2\nGJ05BX0033', 'THUMS UP 250ML 20.00\nBEST BEFORE SIX MONTHS']) { const r = parse(t, now); assert.equal(r.ok, false); assert.equal(r.batch, ''); assert.equal(r.plate, ''); } });
test('batch letters', () => { assert.equal(fixBatch('6L26MATETA'), '6L26MA1E1A'); assert.equal(fixBatch('6LO3MA1C1B'), '6L03MA1C1B'); assert.equal(fixBatch('6A31X1'), '6A31X1'); assert.equal(fixBatch('6M03MA1'), null); assert.equal(fixBatch('6L45MA1'), null); assert.equal(madeOn('5L28AB', now), '2025-12-28'); assert.equal(madeOn('7A02AB', now), '2027-01-02'); });
const S = ['1.25L SPRITE MRP 70', '1.25L THUMS UP MRP 70', '1.25L FANTA MRP 70', '150ML MAAZA MRP 10', '1L KINLEY MRP 20', '2.25L FANTA MRP 90', '2.25L SPRITE MRP 90', '2.25L THUMS UP MRP 90', '250ML FANTA MRP 20', '250ML SPRITE MRP 20', 'ZERO 250ML SPRITE MRP 10', '250ML THUMS UP MRP 20', '300ML THUMS UP MRP 20', 'CAN 300ML THUMS UP MRP 40',
  '250ML MAAZA MRP 20', '250ML PULPY ORANGE MRP 25', '600ML MAAZA MRP 35', '740ML COKE MRP 35', '740ML SPRITE MRP 35', '750ML SODA MRP 20', '850ML MAAZA MRP 50', '500ML KINLEY MRP 10', '600ML COKE 1 X 24 MRP : 30', 'CAN 330ML COKE MRP70'].map(n => ({id: n, n}));
test('company item names find our SKU; not sure = none', () => {
  // names as the company writes them (its sales sheet uses the same names)
  const T = [['2.25LPLBTN1X9 Sprite MPOF 90.00', '2.25L SPRITE MRP 90'], ['1.25LPLBTN1X12 Thums Up RPOF 70.00', '1.25L THUMS UP MRP 70'], ['150MLFXBPN1X40 MAAZA REFRESH (NC) UMRN 1', '150ML MAAZA MRP 10'], ['1LPLBTN1X15 Kinley DIWA 20.00', '1L KINLEY MRP 20'],
    ['250MLPLBTN1X28 Sprite MRCG 20.00', '250ML SPRITE MRP 20'], ['250MLPLBTN1X30 MM PULPY ORG (NC) MAHA 25', '250ML PULPY ORANGE MRP 25'], ['300MLPLBTN1X28 Thums Up APLH 20.00', '300ML THUMS UP MRP 20'], ['750MLPLBTN1X24 Kinley Club Soda NORM 20.', '750ML SODA MRP 20'], ['850MLPLBTN1X15 Maaza Mang (NC) MBMP 50.0', '850ML MAAZA MRP 50'], ['740MLPLBTN1X24 Coke POF 35.00', '740ML COKE MRP 35'],
    ['2.25LPLBTN1X9 Sprite MPOF 99.00', null], ['2.25LPLBTN1X9 pT MPOF 90.00', null], ['', null]];
  for (const [i, w] of T) assert.equal(match({item: i}, S)?.id ?? null, w, i);
});
