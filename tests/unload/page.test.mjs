import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {serve, open, REPO} from '../driver-office-ui/harness.mjs';

// Start unloading on the real pages with a stand-in database (Mohit, 29 Dec 2026). The sticker is the real photo of
// 29 Dec, read by the real reader; the camera test shows that photo to the browser as a camera. SHOTS=folder saves pictures.
const NOW = '2026-12-19T06:30:00Z', T = h => `2026-12-19T0${h}:10:00Z`, HERE = new URL('.', import.meta.url).pathname, PIC = HERE + 'sticker.jpg';
const S = {sprite: 'aaaaaaaa-0000-4000-8000-000000000001', thums: 'aaaaaaaa-0000-4000-8000-000000000002', maaza: 'aaaaaaaa-0000-4000-8000-000000000003'};
const skus = [{id: S.sprite, n: '2.25L SPRITE MRP 90', p: 9, k: 48, u: 'CASE'}, {id: S.thums, n: '2.25L THUMS UP MRP 90', p: 9, k: 48, u: 'CASE'}, {id: S.maaza, n: '600ML MAAZA MRP 35', p: 24, k: 70, u: 'CASE'}];
const board = {role: 'warehouse', is_holder: true, can_out: true, can_act: true, holder: {user_id: 'u1', name: 'MAHESH', since: T(3)}, gms: [], returns: [], out_today: [], out_wait: [], log: [],
  purchases: [{id: 'b1', vehicle_no: 'GJ05BX0033', invoice_no: '7012793127', supplier: 'HCCB', cases: 1150, received_date: '2026-12-19', created_at: T(4)}]};
const V = [{veh: 'GJ05BX0033', at: T(4), driver: 'BHARAT', invs: ['7012793127', '7012793128'], bills: [{id: 'b1', inv: '7012793127', sup: 'HCCB', checked: false, skus: [S.sprite]}], unload: null},
  {veh: 'DD01E9706', at: T(5), driver: 'KISHOR', invs: ['7012793140'], bills: [], unload: null}];
const tables = {lwb_goods_inward: [{id: 'b1', vehicle_no: 'GJ05BX0033', invoice_no: '7012793127', supplier_name: 'HCCB', received_date: '2026-12-19'}],
  lwb_goods_inward_items: [{inward_id: 'b1', sku_id: S.sprite, sku_name: '2.25L SPRITE MRP 90', cases: 480, pcs: 0, quantity_pcs: 4320}], lwb_purchase_checks: [], sku_master: [{id: S.sprite, sku_name: '2.25L SPRITE MRP 90', pcs_per_case: 9}]};
const fx = {user: {id: 'u1'}, profile: {role: 'warehouse', active: true, full_name: 'MAHESH'}, tables, rpc: {lwb_gate_board: {data: board}, lwb_gate_extra: {data: {cash: [], visitors: []}}, lwb_gate_me: {data: {holder: true}}, lwb_dtrip_live: {data: {trips: []}}, lwb_gate_pallet_board: {data: {trips: [], parties: [], ins: []}}}};
let srv, plain, cams = {}, dir = process.env.SHOTS; const tmp = n => join(tmpdir(), `lwb-sticker-${n}.mjpeg`);
before(async () => {
  srv = await serve(REPO); if (dir) await mkdir(dir, {recursive: true});
  // the photo as a camera picture: phone upright 1080x1920 and held 4-5 degrees off, computer 1280x720
  const exe = process.env.CHROMIUM ? {executablePath: process.env.CHROMIUM} : {}; plain = await chromium.launch(exe); const p = await plain.newPage(); await p.goto(srv.base + 'app-icon-192.png');
  for (const [n, W, H, s, x, y] of [['phone', 1080, 1920, .6, 89, 473], ['web', 1280, 720, .8, 0, -177]]) {
  const b64 = await p.evaluate(async ([W, H, s, x, y]) => { const i = new Image(); i.src = '/tests/unload/sticker.jpg'; await i.decode(); const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.fillStyle = '#7d8a86'; g.fillRect(0, 0, W, H); if (H > W) { g.translate(W / 2, H / 2); g.rotate(.08); g.translate(-W / 2, -H / 2); } g.drawImage(i, x, y, i.naturalWidth * s, i.naturalHeight * s); return c.toDataURL('image/jpeg', .9).split(',')[1]; }, [W, H, s, x, y]);
  const f = Buffer.from(b64, 'base64'); await writeFile(tmp(n), Buffer.concat(Array(8).fill(f)));
  cams[n] = await chromium.launch({...exe, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + tmp(n)]});
  }
  await p.close();
});
after(async () => { for (const c of Object.values(cams)) await c.close(); await plain?.close(); srv?.close(); for (const n of ['phone', 'web']) await rm(tmp(n), {force: true}); });
// A small working copy of the unloading functions, so that the screens go through real steps.
const fake = (p, vehicles, extra = {}) => p.evaluate(({vehicles, skus, extra, NOW}) => {
  const c = supabase.createClient(), old = c.rpc, st = window.__ST = {vehicles, n: 10, up: []}, ok = data => Promise.resolve({data, error: null});
  c.storage = {from: () => ({upload: async (path, b) => { if (st.fail) return {error: {message: 'no internet'}}; st.up.push([path, b.type, b.size > 1000]); return {error: null}; }, createSignedUrls: async l => ({data: l.map(x => ({path: x, signedUrl: ''})), error: null})})};
  c.rpc = (f, a) => {
    const u = id => st.vehicles.map(v => v.unload).find(x => x && x.id === id); if (!/^lwb_unload|damage_report|check_batches|vehicle_time/.test(f)) return old(f, a); window.__CALLS.push({type: 'rpc', name: f, params: JSON.parse(JSON.stringify(a || {}))});
    if (f in extra) return ok(extra[f]);
    if (f === 'lwb_unload_board') return ok(JSON.parse(JSON.stringify({skus, codes: {}, vehicles: st.vehicles})));
    if (f === 'lwb_unload_start') { const v = st.vehicles.find(v => v.veh === a.p_vehicle); v.unload = {id: ++st.n, at: NOW, by: 'MAHESH', damage: null, end: null, plates: []}; return ok(v.unload.id); }
    if (f === 'lwb_unload_do') { const x = u(a.p_id); if (a.p_do === 'FINISH') x.end = NOW; else x.damage = a.p_do === 'DAMAGE'; return ok(null); }
    if (f === 'lwb_unload_plate') { const p = a.p, x = u(p.unload), id = p.id || ++st.n; const old = x.plates.find(q => q.id === id) || {photos: []}; x.plates = x.plates.filter(q => q.id !== id).concat({id, sku: p.sku, name: skus.find(s => s.id === p.sku).n, issue: p.issue, cs: +p.cs || 0, pc: +p.pc || 0, batch: p.batch, nosticker: p.nosticker, plate: p.plate, code: p.code, bb: p.bb, pcases: +p.pcases || null, photos: old.photos}); return ok(id); }
    if (f === 'lwb_unload_photo') { for (const v of st.vehicles) for (const q of v.unload ? v.unload.plates : []) if (q.id === a.p_plate) q.photos.push(a.p_path); return ok(1); }
    if (f === 'lwb_unload_submit') { const v = st.vehicles.find(v => v.unload && v.unload.id === a.p_id), x = v.unload, left = []; x.end = NOW; for (const q of x.plates) if (v.bills.some(b => b.skus.includes(q.sku))) q.used = true; else left.push(q.name); if (!left.length) v.bills.forEach(b => { b.checked = true; }); return ok({sent: v.bills.filter(b => b.checked).map(b => b.inv), left, bills: v.bills.length}); }
    if (f === 'lwb_unload_for_bill') { const v = st.vehicles.find(v => v.bills.some(b => b.id === a.p_inward)), x = v && v.unload; return ok(x ? {id: x.id, at: x.at, gate_at: v.at, end: x.end, damage: x.damage, plates: x.plates.filter(p => p.sku === skus[0].id), other: x.plates.filter(p => p.sku !== skus[0].id)} : null); }
    return ok(f === 'lwb_purchase_damage_report' ? {damage: true, photos: 1} : 1);
  };
}, {vehicles, skus, extra, NOW});
const calls = (p, n) => p.evaluate(n => window.__CALLS.filter(c => c.name === n).map(c => c.params), n);
const shot = (p, n) => dir ? p.screenshot({path: `${dir}/${n}.png`}) : null, flat = s => s.replace(/\s+/g, ' ');
const fits = async p => { assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'page'); const d = p.locator('.ul-b'); if (await d.count()) assert.ok(await d.evaluate(x => x.scrollWidth <= x.clientWidth), 'popup'); };
const go = async (b, w, h) => { const x = await open(b, srv.base, 'gate-pass.html', fx, {width: w, height: h, query: '?tab=pur', scale: dir ? 2 : 1}); x.p.setDefaultTimeout(9000); await fake(x.p, structuredClone(V)); return x; };

// The camera of shot.js: a press on the round button, then Done.
const snap = async (p, name) => { await p.locator('.sh .go:not([disabled])').waitFor(); assert.equal(await p.locator('.sh video:visible').count(), 1, 'live camera, no file chooser'); await p.waitForTimeout(300); await p.click('.sh .go'); await p.locator('.sh-t img').waitFor(); if (name) await shot(p, name); await p.click('.sh .ok'); await p.locator('.sh').waitFor({state: 'detached'}); };
for (const [n, w, h] of [['phone', 390, 844], ['web', 1366, 800]]) test('Start unloading, damage, scan with the camera, plates of one batch together, photo once, Submit report (' + n + ')', {timeout: 90000}, async () => {
  const {p, ctx, errors} = await go(cams[n], w, h), d = p.locator('.ul-d'); await fits(p); await shot(p, '1-gate-pass-' + n);
  await p.click('.gp-ul [data-a=unl]'); await p.waitForSelector('.ul-r'); assert.match(flat(await d.innerText()), /TO UNLOAD · 2 GJ05 BX 0033 Not started Came 9:40 AM · BHARAT ▶ Start unloading 7012793127 · HCCB Inv 7012793128 · Bill pending/i); await fits(p); await shot(p, '2-vehicles-' + n);
  await d.locator('[data-u=start]').first().click(); await p.waitForSelector('[data-u=yes]'); assert.deepEqual(await calls(p, 'lwb_unload_start'), [{p_vehicle: 'GJ05BX0033'}]); assert.match(await d.innerText(), /Is there any damage\?/); await shot(p, '3-damage-or-not-' + n);
  assert.equal(await d.locator('[data-u=scan]').count(), 0); await d.locator('[data-u=yes]').click(); await d.locator('[data-u=scan]').click();
  await p.waitForSelector('.ps video:not([hidden])'); assert.doesNotMatch(await p.locator('.ps').innerText(), /photo/i, 'it is a scan, not a photo'); await p.waitForTimeout(600); await shot(p, '4-scan-' + n);
  await p.waitForSelector('.ps .ok:not([hidden])[data-p=ok]', {timeout: 25000}); assert.match(flat(await p.locator('.ps-r').innerText()), /6L03MA1C1B Best before 01\/06\/2027 Cases 48/); await shot(p, '5-scanned-' + n);
  await p.click('.ps [data-p=ok]'); const f = k => d.locator(`[data-f=${k}]`); await f('sku').waitFor();
  assert.deepEqual([await f('sku').inputValue(), await f('batch').inputValue(), await f('pcases').inputValue()], [S.sprite, '6L03MA1C1B', '48']);
  await d.locator('[data-u=save]').click(); assert.match(await d.locator('.ul-e').innerText(), /damaged cases or PCS/);
  await f('cs').fill('10'); assert.equal(await d.locator('[data-u=photo]').count(), 0, 'no photo per plate'); await fits(p); await shot(p, '6-plate-' + n);
  await d.locator('[data-u=save]').click(); await d.getByText('Damaged goods · 1 plate').waitFor();
  const [{p: sent}] = await calls(p, 'lwb_unload_plate'); assert.deepEqual([sent.sku, sent.issue, sent.cs, sent.batch, sent.plate, sent.code, sent.bb, sent.nosticker], [S.sprite, 'DAMAGE', '10', '6L03MA1C1B', '000000000061284494', '106590', '2027-06-01', false]);
  assert.equal((await p.evaluate(() => window.__ST.up)).length, 1, 'the sticker'); assert.match(flat(await d.innerText()), /2\.25L SPRITE MRP 90 Batch 6L03MA1C1B 10 cs Damage/);
  // more plates: same batch joins the line, another batch and another item stay apart
  const add = async (sku, batch, cs, ty) => { await d.locator('[data-u=none]').click(); await f('sku').selectOption(sku); await f('batch').fill(batch); if (ty) await d.locator(`[data-ty=${ty}]`).click(); await f('cs').fill(cs); await d.locator('[data-u=save]').click(); await d.locator('[data-u=submit]').waitFor(); };
  await add(S.sprite, '6L03MA1C1B', '5'); await add(S.sprite, '6L04MA1C2B', '4'); await add(S.maaza, '6K21MA2A1B', '2', 'GASLESS'); const t = flat(await d.innerText());
  assert.match(t, /Damaged goods · 4 plates/i); assert.match(t, /6L03MA1C1B · 2 plates 15 cs Damage 10 cs ✎ 5 cs ✎/); assert.match(t, /6L04MA1C2B 4 cs Damage/); assert.match(t, /600ML MAAZA MRP 35 Batch 6K21MA2A1B ⚠ This item is not in the bill 2 cs Gasless/); assert.equal(await d.locator('.sh-s').count(), 0);
  await d.locator('[data-u=edit]', {hasText: '5 cs'}).click(); await f('cs').fill('6'); await shot(p, '6b-change-' + n); await d.locator('[data-u=save]').click(); await d.getByText('16 cs').waitFor(); await fits(p); await shot(p, '7-damaged-plates-' + n);
  // the last item was wrong: corrected to one of the bill
  await d.locator('.ul-c', {hasText: 'not in the bill'}).locator('[data-u=edit]').click(); await f('sku').selectOption(S.sprite); await d.locator('[data-u=save]').click(); await d.getByText('not in the bill').waitFor({state: 'detached'});
  // Submit without a photo opens the camera; then it is over, no other page
  await d.locator('[data-u=submit]').click(); await snap(p, '8-camera-' + n); await d.getByText('✓ Report sent').waitFor(); const up = await p.evaluate(() => window.__ST.up.map(x => x[0])); assert.equal(up.length, 2); assert.match(up[1], /^PLATE\/\d+\/DAMAGE\/u1-\d+-end/);
  assert.equal((await calls(p, 'lwb_unload_submit')).length, 1); assert.equal(await p.locator('.pd-pop').count(), 0, 'no vehicle check page'); assert.equal(await d.locator('[data-u=submit],[data-u=photo],[data-u=edit],[data-u=scan]').count(), 0); await p.waitForTimeout(300); await fits(p); await shot(p, '9-sent-' + n);
  assert.deepEqual(errors, []); await ctx.close();
});

test('Submit report: photo taken before, a photo that fails is sent again, an item in no bill is told', async () => {
  const {p, ctx, errors} = await go(cams.phone, 390, 844), d = p.locator('.ul-d'), f = k => d.locator(`[data-f=${k}]`); await p.locator('tr [data-a=unl]:visible').click(); await d.locator('[data-u=start]').click(); await d.locator('[data-u=yes]').click(); assert.equal(await d.locator('[data-u=submit]').count(), 0);
  await d.locator('[data-u=none]').click(); await f('sku').selectOption(S.maaza); await f('cs').fill('1'); await d.locator('[data-u=save]').click(); await d.locator('[data-u=photo]').click(); await snap(p); await d.locator('.sh-s img').waitFor(); await fits(p); await shot(p, '7b-with-photo-phone');
  await p.evaluate(() => { window.__ST.fail = 1; }); await d.locator('[data-u=submit]').click(); await p.waitForFunction(() => /A photo did not go: no internet/.test(document.querySelector('.ul-e').textContent)); assert.equal((await calls(p, 'lwb_unload_submit')).length, 0); assert.equal(await d.locator('.sh-s img').count(), 1);
  await p.evaluate(() => { window.__ST.fail = 0; }); await d.locator('[data-u=submit]').click(); await p.waitForFunction(() => /Not sent: 600ML MAAZA MRP 35/.test(document.querySelector('.ul-e').textContent)); await shot(p, '9b-not-in-bill-phone'); assert.equal(await d.locator('[data-u=submit]').count(), 1);
  await d.locator('[data-u=edit]').click(); await f('sku').selectOption(S.sprite); await d.locator('[data-u=save]').click(); await d.locator('[data-u=submit]').click(); await d.getByText('✓ Report sent').waitFor(); assert.equal((await p.evaluate(() => window.__ST.up)).length, 1, 'the photo went once'); assert.deepEqual(errors, []); await ctx.close();
});

test('no damage: one press, then Submit report, no photo and no other page', async () => {
  const {p, ctx, errors} = await go(plain, 390, 844), d = p.locator('.ul-d'); await p.locator('tr [data-a=unl]:visible').click(); await d.locator('[data-u=start]').click(); await d.locator('[data-u=no]').click(); await d.getByText('✓ No damage').first().waitFor(); await shot(p, '10-no-damage-phone');
  await d.locator('[data-u=submit]').click(); await d.getByText('✓ Report sent').waitFor(); assert.equal(await p.locator('.pd-pop,.sh').count(), 0); assert.equal((await calls(p, 'lwb_unload_submit')).length, 1); assert.deepEqual(errors, []); await ctx.close();
});

test('no live camera: Scan sticker opens the phone camera, the picture is read; an unreadable one asks to type the batch', {timeout: 25000}, async () => {
  const {p, ctx, errors} = await go(plain, 390, 844), d = p.locator('.ul-d'); await p.locator('tr [data-a=unl]:visible').click(); await d.locator('[data-u=start]').click(); await d.locator('[data-u=yes]').click(); await d.locator('[data-u=scan]').click();
  await p.waitForSelector('.ps [data-p=cam]:not([hidden])'); await p.locator('.ps input[type=file]').setInputFiles(PIC); await p.waitForSelector('.ps [data-p=ok]:not([hidden])', {timeout: 40000}); assert.match(await p.locator('.ps-r').innerText(), /6L03MA1C1B/);
  await p.click('.ps [data-p=again]'); await p.waitForSelector('.ps [data-p=cam]:not([hidden])'); await p.locator('.ps input[type=file]').setInputFiles(join(REPO, 'app-icon-512.png')); await p.getByText('Batch not read').waitFor({timeout: 40000}); await p.click('.ps [data-p=ok]');
  assert.equal(await d.locator('[data-f=batch]').inputValue(), ''); await d.locator('[data-f=sku]').selectOption(S.thums); await d.locator('[data-f=cs]').fill('1'); await d.locator('[data-u=save]').click(); assert.match(await d.locator('.ul-e').innerText(), /batch number/); assert.deepEqual(errors, []); await ctx.close();
});

test('vehicle check without a batch asks once, then Submit again sends it', async () => {
  const {p, ctx} = await go(plain, 390, 844); await p.locator('tr [data-a=pcheck]:visible').click(); const c = p.locator('.pd-pop'); await c.locator('[data-m=dmg]').click(); await c.locator('.cs').fill('2'); await c.locator('[data-a=save]').click(); assert.match(await c.locator('.pd-err').innerText(), /Batch no\. is empty: 2\.25L SPRITE/);
  await c.locator('[data-a=save]').click(); await p.locator('.sh .go:not([disabled])').waitFor(); assert.match(await p.locator('.sh').innerText(), /Photo of the damaged goods[\s\S]*round button/);
  await p.locator('.sh input[type=file]').setInputFiles(PIC); await p.click('.sh .ok:not([disabled])'); await p.waitForSelector('.erp-dlg-ok'); const [a] = await calls(p, 'lwb_gate_photo_add'); assert.deepEqual([a.p_kind, a.p_id], ['PURCHASE_BILL', 'b1']); assert.match(a.p_path, /^PURCHASE_BILL\/b1\/DAMAGE\/u1-/); await ctx.close();
});

for (const [n, w, h] of [['phone', 390, 844], ['web', 1366, 800]]) test('Purchase Claims, By batch (' + n + ')', async () => {
  const R = (batch, sku, issue, cs, pc, inv, veh, status, plates) => ({batch, sku, pack: 9, issue, cs, pc, day: '2026-12-18', inv, veh, status, bill: inv && 'b1', plates});
  const f = {...fx, profile: {role: 'manager', active: true, full_name: 'VISHAL'}, rpc: {lwb_unload_batches: {data: [R('6L03MA1C1B', '2.25L SPRITE MRP 90', 'DAMAGE', 10, 0, '7012793127', 'GJ05BX0033', 'PENDING', 1), R('6L03MA1C1B', '2.25L SPRITE MRP 90', 'GASLESS', 1, 4, '7012793222', 'DD01E9706', 'SENT', 1), R('6K21MA2A1B', '600ML MAAZA MRP 35', 'DAMAGE', 3, 0, null, 'GJ05BX0040', 'WAITING', 1), R(null, '250ML SPRITE MRP 20', 'SHORTAGE', 2, 0, '7012793127', 'GJ05BX0033', 'PENDING', 0)]}}};
  const {p, ctx, errors} = await open(plain, srv.base, 'purchase-claims.html', f, {width: w, height: h, scale: dir ? 2 : 1}); await p.click('a[href="#batch"]'); await p.waitForSelector('.pc-table.bat td b'); const t = flat(await p.locator('.pc-table.bat').innerText());
  assert.match(t, /6L03MA1C1B made 03\/12\/2026 2\.25L SPRITE MRP 90 · 2 plates scanned Damage 10 CS Gasless 1 CS \+ 4 pcs 7012793127 · GJ05BX0033 18\/12\/2026 · Mail not sent/); assert.match(t, /Vehicle check pending/); assert.match(t, /No batch/);
  assert.ok(await p.locator('#box').evaluate(x => x.scrollWidth <= x.clientWidth + 1)); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); assert.equal(await p.locator('#tabs .active').innerText(), 'By batch'); await p.locator('#bulk').evaluate(x => scrollTo(0, x.getBoundingClientRect().top + scrollY - 110)); await p.waitForTimeout(400); await shot(p, '11-by-batch-' + n); assert.deepEqual(errors, []); await ctx.close();
});

// Mohit, 29 Dec 2026, first day: 6L26MA1E1A came as 6L26MATETA; every value must be right.
// Before that: "the data does not come by itself". A sticker held a little off was not read and nothing was shown.
for (const [file, batch, code, bb, cases, plate] of [['sticker.jpg', '6L03MA1C1B', '106590', '2027-06-01', '48', '000000000061284494'], ['sticker-kinley.jpg', '6L26MA1E1A', '104593', '2027-12-26', '60', '000000000061590182'], ['sticker-creased.jpg', '6L03MA1C1B', '106590', '2027-06-01', '48', '000000000061270039']]) test('sticker held off, upside down, on its side, dark, far or partly outside: read right or not called sure: ' + file, {timeout: 90000}, async () => {
  const c = await plain.newContext(), p = await c.newPage(); await p.goto(srv.base + 'app-icon-192.png'); await p.addScriptTag({url: srv.base + 'plate-scan.js'});
  const out = await p.evaluate(async file => {
    await LWBPlateScan.reader(); const i = new Image(); i.src = '/tests/unload/' + file; await i.decode(); const r = {};
    for (const [n, deg, size, light, dx] of [['tilt', 6, .95, 1, 0], ['tilt other way', -9, .9, 1, 0], ['upside down', 180, 1, 1, 0], ['side', 90, .62, 1, 0], ['dark', 3, .9, .35, 0], ['far', 4, .65, .8, 0], ['cut right', 3, 1, 1, .4], ['cut left', 3, 1, 1, -.4]]) {
      const k = document.createElement('canvas'); k.width = 1080; k.height = 720; const g = k.getContext('2d'); g.fillStyle = '#667'; g.fillRect(0, 0, 1080, 720); g.filter = `brightness(${light})`; g.translate(540 + dx * 1080, 360); g.rotate(deg / 57.3); const w = 1080 * size, h = w * i.naturalHeight / i.naturalWidth; g.drawImage(i, -w / 2, -h / 2, w, h);
      const v = LWBPlateScan.voter(); let s = null; for (let a = 0; a < 6 && !s; a++) { await LWBPlateScan.look(k, 1080, 720, a, v); s = v.sure(); } r[n] = s ? [s.batch, s.code, s.bb, s.cases, s.plate] : null; }
    return r; }, file);
  for (const n of ['tilt', 'tilt other way', 'upside down', 'side', 'dark', 'far']) assert.deepEqual(out[n], [batch, code, bb, cases, plate], file + ' ' + n);
  for (const n of ['cut right', 'cut left']) assert.ok(!out[n] || out[n][0] === batch, n + ' ' + out[n]);
  await c.close();
});
test('sticker held off: the picture the gate tablet read wrong (29 Dec 2026)', {timeout: 60000}, async () => {
  const c = await plain.newContext(), p = await c.newPage(); await p.goto(srv.base + 'app-icon-192.png'); await p.addScriptTag({url: srv.base + 'plate-scan.js'});
  // the tablet's own picture on which 6L03VA1C1B and MRP 20 were read at the gate
  const t = await p.evaluate(async () => { await LWBPlateScan.reader(); const i = new Image(); i.src = '/tests/unload/sticker-on-tablet.jpg'; await i.decode(); const v = LWBPlateScan.voter(); for (let a = 0; a < 3 && !v.sure(); a++) await LWBPlateScan.look(i, i.width, i.height, a, v); const r = v.sure() || {}; return [r.batch, r.code, r.mrp, r.cases]; });
  assert.deepEqual(t, ['6L03MA1C1B', '106590', '90', '48']); await c.close();
});

// One list on both pages, and the Sales Head's popup (Mohit, 30 Dec 2026).
const at = h => new Date(Date.parse(NOW) - h * 36e5).toISOString(), bl = (id, inv, checked = true, cs = 480) => ({id, inv, sup: 'HCCB', checked, cs, skus: [S.sprite]}), un = (id, end, damage) => ({id, at: at(3), by: 'HARSH GAJERA', damage, end, plates: []});
const Q = [{inv: '7012793231', what: 'Gasless', item: '250ML THUMS UP MRP 20', qty: '500 cs', cs: 500, pc: 0, batch: 'GTHC26L05', note: null}, {inv: '7012793231', what: 'Damage', item: '150ML MAAZA MRP 10', qty: '16 pcs', cs: 0, pc: 16, batch: '6L03MA1C1B', note: null}];
const L = [{veh: 'NL01K8249', at: at(3.2), driver: 'RAJESH', invs: ['7012793490'], bills: [bl('b9', '7012793490', false, 1150)], query: [], task: null, unload: un(9, null, null)},
  {veh: 'GJ05BX0033', at: at(4), driver: 'BHARAT', invs: [], bills: [bl('b1', '7012793434', false), bl('b2', '7012793435', false, 620)], query: [], task: null, unload: null},
  {veh: 'DD01E9706', at: at(5), driver: 'KISHOR', invs: ['7012793140'], bills: [], query: [], task: null, unload: null},
  {veh: 'GJ05CW4697', at: at(30), driver: 'SURESH', invs: [], bills: [bl('b3', '7012793231')], query: Q, task: {id: 71, status: 'OPEN', to: 'HARSH GOLAKIYA', mine: true, note: null}, unload: un(7, at(26), true)},
  {veh: 'DD01L9729', at: at(28), driver: 'MUKESH', invs: [], bills: [bl('b4', '7012793391')], query: [{inv: '7012793391', what: 'Damage', item: '1L KINLEY MRP 20', qty: '60 pcs', cs: 0, pc: 60, batch: null, note: null}], task: {id: 70, status: 'IN_PROGRESS', to: 'HARSH GOLAKIYA', mine: true, note: {t: 'Mail sent to the company, credit note asked', by: 'HARSH GOLAKIYA', at: at(2)}}, unload: un(6, at(24), true)},
  {veh: 'GJ14Z5849', at: at(27), driver: 'IMRAN', invs: [], bills: [bl('b5', '7012793388')], query: [], task: null, unload: un(5, at(23), false)},
  {veh: 'GJ27T5821', at: at(26), driver: '', invs: [], bills: [bl('b6', '7012793485')], query: [], task: null, unload: null, chk: {at: at(22), by: 'HARSH GAJERA'}}];
const oldB = [1, 2, 3].map(n => ({id: 'o' + n, vehicle_no: 'GJ05OLD' + n, invoice_no: '70127900' + n, supplier: 'HCCB', cases: 500, received_date: '2026-12-1' + n, created_at: at(150)})), T7 = [{id: 71, title: 'x', status: 'OPEN', assigned_to: 'u1', auto_key: 'VEHICLE_QUERY:U7', link_id: 'purchase-register.html?report=b3', auto_data: {veh: 'GJ05CW4697', inv: '7012793231', by: 'HARSH GAJERA', at: at(26), q: Q}}];
const gx = role => ({...fx, profile: {role, active: true, full_name: role === 'manager' ? 'HARSH GOLAKIYA' : 'HARSH GAJERA'}, tables: {...tables, lwb_tasks: role === 'manager' ? T7 : []}, rpc: {...fx.rpc, lwb_gate_board: {data: {...board, role, purchases: [...oldB, ...board.purchases]}}, lwb_unload_board: {data: {skus, codes: {}, vehicles: L.map(v => v.task ? {...v, task: {...v.task, mine: role === 'manager'}} : v)}}, lwb_task_update: {data: 'IN_PROGRESS'}}});
for (const [n, w, h] of [['phone', 390, 844], ['tablet', 900, 1200], ['web', 1366, 900]]) test('Gate Pass > Purchase shows the same vehicles as Unloading, with the query and the Sales Head (' + n + ')', {timeout: 60000}, async () => {
  const {p, ctx, errors} = await open(plain, srv.base, 'gate-pass.html', gx('warehouse'), {width: w, height: h, query: '?tab=pur', scale: dir ? 2 : 1}); await p.waitForSelector('.ul-i'); await fits(p); const v = p.locator('#view'), t = flat(await v.innerText());
  assert.match(t, /UNLOADING NOW · 1 NL01 K 8249 Unloading since 9:00 AM/i); assert.match(t, /TO UNLOAD · 2 GJ05 BX 0033 Not started/i); assert.match(t, /DD01 E 9706 Not started .*?Inv 7012793140 · Bill pending/); assert.match(t, /UNLOADED WITH A QUERY · 2 GJ05 CW 4697 ⚠ Gasless, Damage/i);
  assert.match(t, /250ML THUMS UP MRP 20 Gasless · Batch GTHC26L05 500 cs/); assert.match(t, /Waiting for update HARSH GOLAKIYA/); assert.match(t, /Update given HARSH GOLAKIYA Mail sent to the company, credit note asked/); assert.match(t, /UNLOADED, NO DAMAGE · 2 GJ14 Z 5849 ✓ No damage/i); assert.match(t, /GJ27 T 5821 ✓ No damage Checked/); assert.equal(await v.locator('.ul-i [data-a=pcheck]').count(), 1);
  assert.equal(await v.locator('[data-u=upd]').count(), 0, 'only the Sales Head / Admin'); assert.match(t, /Older bills, not checked · 3/); assert.doesNotMatch(t, /GJ05OLD1/); assert.match(flat(await p.locator('#kpis').innerText()), /Vehicles to unload 3 1 unloading now · 2 with open query/i);
  if (dir) await p.screenshot({path: `${dir}/list-${n}.png`, fullPage: true}); await p.click('.gp-old summary'); assert.match(await v.innerText(), /GJ05 ?OLD/); await fits(p);
  await p.locator('.ul-i [data-u=see]').first().click(); await p.locator('.ul-d[open]').getByText('Is there any damage?').waitFor(); await p.locator('.ul-d [data-u=back]').click(); const pop = flat(await p.locator('.ul-d .ul-b').innerText()); for (const x of ['UNLOADING NOW · 1', 'TO UNLOAD · 2', 'UNLOADED WITH A QUERY · 2', 'UNLOADED, NO DAMAGE · 2']) assert.ok(pop.toUpperCase().includes(x), x); await fits(p); await shot(p, 'popup-' + n);
  assert.deepEqual(errors, []); await ctx.close();
});
for (const [n, w, h] of [['phone', 390, 844], ['web', 1366, 800]]) test('Sales Head: popup asks for the update, the task stays open until settled, Later waits (' + n + ')', {timeout: 60000}, async () => {
  const {p, ctx, errors} = await open(plain, srv.base, 'gate-pass.html', gx('manager'), {width: w, height: h, query: '?tab=pur', scale: dir ? 2 : 1}), d = p.locator('.vq'); await d.waitFor(); const t = flat(await d.innerText());
  assert.match(t, /GJ05 CW 4697 has a query Inv 7012793231 · Unloaded .*by HARSH GAJERA/); assert.match(t, /250ML THUMS UP MRP 20 Gasless Batch GTHC26L05 500 cs/); assert.ok(await d.evaluate(x => x.scrollWidth <= x.clientWidth)); await shot(p, 'sales-head-popup-' + n);
  await d.locator('[data-q=save]').click(); assert.match(await d.locator('.vq-e').innerText(), /Write your update/); await d.locator('textarea').fill('Mail sent to the company'); await d.locator('[data-q=save]').click(); await d.waitFor({state: 'detached'});
  assert.deepEqual(await calls(p, 'lwb_task_update'), [{p_id: 71, p_status: 'IN_PROGRESS', p_note: 'MAIL SENT TO THE COMPANY'}]);
  await p.locator('.ul-i [data-u=upd]').first().click(); await d.waitFor(); await d.locator('[data-q=done]').click(); assert.match(await d.locator('.vq-e').innerText(), /how it was settled/); await d.locator('textarea').fill('Credit note received'); await d.locator('[data-q=done]').click(); await d.waitFor({state: 'detached'}); assert.equal((await calls(p, 'lwb_task_update'))[1].p_status, 'DONE');
  await p.reload(); await d.waitFor(); await d.locator('[data-q=later]').click(); await d.waitFor({state: 'detached'}); await p.reload(); await p.waitForSelector('.ul-i'); await p.waitForTimeout(1500); assert.equal(await d.count(), 0, 'not again within 30 minutes');
  assert.deepEqual(errors, []); await ctx.close();
});
