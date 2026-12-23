// Party return entry: the driver's screens and the godown's count. Checks the godown page, and takes screenshots: node return-shots.mjs <folder>
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {serve, open, REPO, fx, A} from './harness.mjs';
import {open as office} from '../driver-office-ui/harness.mjs';
import {returnsFx} from '../driver-office-ui/fixtures.mjs';
const {chromium} = createRequire(import.meta.url)('playwright'), dir = process.argv[2], srv = await serve(REPO), b = await chromium.launch();
const line = (sku, per, o) => ({sku_name: sku, per, good: 0, damage: 0, gasless: 0, leak: 0, expiry: 0, ...o}), at = '2026-12-19T05:40:00Z';
const DL = [{sku_name: 'THUMS UP 750 ML', per: 24, kind: 'EXPIRY', key: 'expiry', pcs: 54}, {sku_name: 'KINLEY 1 L', per: 12, kind: 'DAMAGE', key: 'damage', pcs: 4}];
const LIST = [{id: 'g5', return_no: 'GR-0026', party: 'SHREE GANESH TRADERS (BHATAR)', po_no: 'PO-1041', status: 'DRIVER', driver: 'TEST DRIVER', salesman: 'TEST SALESMAN', can_count: true, can_cancel: true, can_verify: false, count_by: 'TEST DRIVER', count_at: at, driver_lines: DL,
    lines: [line('THUMS UP 750 ML', 24, {expiry: 54}), line('KINLEY 1 L', 12, {damage: 4})]},
  {id: 'g4', return_no: 'GR-0025', party: 'MAHAVIR STORES (UDHNA)', po_no: 'PO-1042', status: 'WAITING', driver: 'TEST DRIVER', salesman: 'TEST SALESMAN', count_by: 'TEST GODOWN', count_at: at, driver_lines: DL, lines: [line('THUMS UP 750 ML', 24, {expiry: 48}), line('KINLEY 1 L', 12, {damage: 4})]}];
const phone = open(b, srv.base, fx(), {scale: 2}).then(async ({p, errors}) => {
  const shot = async n => { await p.waitForTimeout(350); if (dir) await p.screenshot({path: `${dir}/${n}-phone.png`}); };
  await p.waitForTimeout(1200); const tip = p.getByRole('button', {name: 'OK', exact: true}); if (await tip.count()) await tip.first().click({timeout: 3000}).catch(() => {});
  await p.evaluate(id => client.rpc('lwb_driver_submit_delivery', {p_order_id: id}).then(async () => { LWBDriverApp.delivered(data.trip.stops.find(s => s.order_id === id)); await load(); }), A); await shot('r1-delivered');
  await p.click('[data-da=today]'); await p.click('[data-box=ret]'); await shot('r2-box'); await p.click('[data-da=retadd]'); await p.waitForSelector('#rtFind');
  await p.fill('#rtFind', 'thums'); await p.click('[data-da=retpick]'); await p.click('[data-id=EXPIRY]'); await p.fill('#rtCs', '2'); await p.fill('#rtPcs', '6'); await shot('r3-item'); await p.click('[data-da=retline]');
  await p.click('[data-da=retpick] >> nth=1'); await p.click('[data-id=DAMAGE]'); await p.fill('#rtPcs', '4'); await p.click('[data-da=retline]'); await shot('r4-list'); await p.click('[data-da=retsave]'); await p.waitForTimeout(3800); await shot('r5-saved'); assert.deepEqual(errors, []);
});
const godown = [['web', 1366, 800], ['phone', 390, 844]].map(async ([k, width, height]) => {
  const f = returnsFx({role: 'warehouse', rpc: {lwb_return_verify_list: {data: []}, lwb_gate_return_list: {data: LIST}, lwb_gate_return_add: {data: {return_no: 'GR-0026', expiry_pcs: 48}}, lwb_gate_return_driver: {data: [{order_id: 'o9', order_no: 'PO-1043', driver: 'TEST DRIVER', vehicle_no: 'GJ05AB1234', entry: null}]}}});
  f.tables.sku_master = [{sku_name: 'THUMS UP 750 ML', pcs_per_case: 24}, {sku_name: 'KINLEY 1 L', pcs_per_case: 12}];
  const {p, errors} = await office(b, srv.base, 'driver-returns.html', f, {width, height, query: '?verify=1'}), shot = async n => { await p.waitForTimeout(300); if (dir) await p.screenshot({path: `${dir}/${n}-${k}.png`}); };
  const calls = () => p.evaluate(() => __CALLS.filter(c => c.name === 'lwb_gate_return_add').map(c => (c.args || c.a || c.params || c.payload).p)), fit = async () => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll');
  assert.equal(await p.innerText('#countVERIFY'), '2'); const t = await p.innerText('#list'); assert.match(t, /From driver[\s\S]*Entered by driver TEST DRIVER/); assert.match(t, /Driver wrote: THUMS UP 750 ML Expiry/); await shot('g1-list'); await fit();
  await p.getByRole('button', {name: '✓ Count'}).click(); assert.match(await p.innerText('#rcvTitle'), /Count driver's return/); await shot('g2-count'); await fit();
  assert.deepEqual(await p.locator('.nb-why').evaluateAll(x => x.map(y => y.value)), ['expiry', 'damage']); await p.click('#rcvOk'); await p.waitForTimeout(300); let c = await calls(); assert.deepEqual([c[0].id, c[0].order_id, c[0].lines[0].exp_cs, c[0].lines[0].exp_pcs], ['g5', null, 2, 6]);
  await p.click('#addNb'); await p.fill('#nbParty', 'KRISHNA AGENCY'); await p.locator('#nbParty').dispatchEvent('change'); await p.waitForSelector('#nbCame'); await shot('g3-add');
  await p.fill('.nb-sku', 'KINLEY 1 L'); await p.getByLabel('Cases').fill('1'); await p.click('#rcvOk'); assert.match(await p.innerText('#message'), /Choose the reason of KINLEY/); await p.locator('.nb-why').selectOption('damage'); await p.click('#rcvOk'); await p.waitForTimeout(300); c = await calls(); assert.deepEqual([c[1].id, c[1].order_id], [null, 'o9']); assert.deepEqual(errors, []);
});
try { await Promise.all([phone, ...godown]); console.log('return screens ok'); } finally { await b.close(); await srv.close(); }
