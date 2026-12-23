// driver-trip.html with a fake database that behaves like a trip (deliver, another place). Nothing leaves this computer.
import {readFile} from 'node:fs/promises';
import {serve, REPO} from '../driver-office-ui/harness.mjs';
export {serve, REPO};
const FAKE = readFile(new URL('../driver-office-ui/fake-supabase.js', import.meta.url), 'utf8');
const u = n => '10000000-0000-4000-8000-00000000000' + n;
export const A = u(1), B = u(2), C = u(3), GODOWN = {lat: 21.21, lng: 72.899, radius_m: 300};
const stop = (n, id, party, city, cases, lat, lng) => ({n, order_id: id, order_no: 'PO-104' + n, party, city, address: 'Main Road', lat, lng, mobile: '9800000001', cases, value: cases * 300, done: false, reached_at: null});
export const NEXT = [['VARUN AGENCY (ADAJAN)', '6'], ['SHIV TRADERS (PAL)', '6'], ['JAY AMBE STORES (VARACHHA)', '7']].map(([party, trip], i) => ({order_id: u(5) .slice(0, -1) + (5 + i), party, city: 'Surat', state: 'LOADING', stage: 'NEXT', trip}));
export const LOAD = [{sku: 'COCA-COLA 250 ML', cases: 105}, {sku: 'KINLEY 1 L', cases: 30}, {sku: 'THUMS UP 750 ML', cases: 24}];
export const RET = [{order_id: A, party: 'SHREE GANESH TRADERS (BHATAR)', city: 'Surat', at: '2026-12-23T06:00:00Z', items: [{sku: 'COCA-COLA 250 ML', cases: 1, pcs: 6, reason: 'Leakage'}, {sku: 'SPRITE 750 ML', cases: 2, pcs: 0, reason: 'Expiry'}]}];
// status NONE = no trip, the vehicle is being loaded; extra = orders of later trips.
export function fx({role = 'driver', status = 'STARTED', sideOff = false, pending = [], extra = [], load = [], returns = []} = {}) {
  const stops = [stop(1, A, 'SHREE GANESH TRADERS (BHATAR)', 'Surat', 40, 21.2, 72.86), stop(2, B, 'MAHAVIR STORES (UDHNA)', 'Surat', 65, 21.19, 72.81), stop(3, C, 'KRISHNA AGENCY', 'Surat', 30, null, null)];
  return {user: {id: u(9)}, profile: {role, active: true, full_name: 'TEST USER'}, sideOff, pending, extra, load, returns, none: status === 'NONE',
    trip: {id: 77, trip_no: 'T-77', status, vehicle_no: 'GJ05AB1234', driver_id: u(9), driver_name: 'TEST DRIVER', started_at: '2026-12-23T05:00:00Z', load_ok_at: status === 'READY' ? null : '2026-12-23T04:50:00Z', load_photo: null, driver_loc: {lat: 21.21, lng: 72.9, at: '2026-12-23T06:29:00Z'}, stops}, godown: GODOWN};
}
// Runs in the page: the few database functions the page calls, on window.__FX.
function server() {
  const F = window.__FX, calls = window.__RPC = [], T = F.trip; let sides = [], sid = 0, closed = false;
  const NOW = () => new Date().toISOString(), ok = d => ({data: d === undefined ? null : JSON.parse(JSON.stringify(d)), error: null}), bad = m => ({data: null, error: {message: m}});
  const find = id => T.stops.find(s => s.order_id === id);
  const H = {
    lwb_dtrip_my: () => { if (T.status === 'STARTED' && T.stops.every(s => s.done)) T.status = 'RETURNING'; return ok({trip: closed || F.none ? null : T, last: closed ? {...T, closed_at: NOW()} : null, godown: F.godown}); },
    lwb_dtrip_live: () => ok({day: '2026-12-23', godown: F.godown, can_admin: true, trips: [T]}),
    lwb_dtrip_today: () => ok({load: F.load, returns: F.returns, orders: (F.none ? [] : T.stops.map(s => ({order_id: s.order_id, order_no: s.order_no, party: s.party, city: s.city, cases: s.cases, state: s.done ? s.report.status : 'PENDING', at: s.done ? s.report.at : null}))).concat(F.extra)}),
    lwb_dtrip_order: a => { const s = find(a.p_order); return ok({order_id: s.order_id, order_no: s.order_no, party: s.party, status: 'loaded', address: s.address, city: s.city, mobile: s.mobile, lat: s.lat, lng: s.lng, vehicle_no: T.vehicle_no, items: [{sku: 'COCA-COLA 250 ML', ordered: s.cases, approved: s.cases - 10, loaded: s.cases - 10, value: (s.cases - 10) * 300}, {sku: 'KINLEY 1 L', ordered: 10, approved: 10, loaded: 10, value: 3000}]}); },
    lwb_driver_return_form: a => ok({mine: F.mine && F.mine.id === a.p_order ? F.mine : null, counted: F.counted || null, skus: [['COCA-COLA 250 ML', 24], ['KINLEY 1 L', 12], ['SPRITE 750 ML', 24], ['THUMS UP 750 ML', 24], ['THUMS UP 250 ML', 28]].map(([sku, per]) => ({sku, per}))}),
    lwb_driver_return_save: a => { F.returns = F.returns.filter(r => r.order_id !== a.p_order); F.mine = null; if (!a.p_lines.length) return ok({status: 'CANCELLED'}); const s = find(a.p_order), per = 24;
      F.mine = {id: a.p_order, note: a.p_note, lines: a.p_lines.map(l => ({sku_name: l.sku_name, kind: l.kind, per, pcs: l.cs * per + l.pcs}))};
      F.returns.push({order_id: a.p_order, party: s.party, city: s.city, at: NOW(), mine: true, items: a.p_lines.map(l => ({sku: l.sku_name, cases: l.cs, pcs: l.pcs, reason: l.kind}))}); return ok({return_no: 'GR-0001', status: 'DRIVER'}); },
    lwb_dtrip_goods: () => ok({stops: T.stops.map(s => ({order_id: s.order_id, items: [{sku: 'COCA-COLA 250 ML', cases: s.cases - 10}, {sku: 'KINLEY 1 L', cases: 10}]}))}),
    lwb_dtrip_loc_todo: () => ok(F.pending),
    lwb_driver_reached: a => { const s = find(a.p_order_id); s.reached_at = NOW(); if (s.lat == null) { s.lat = a.p_lat; s.lng = a.p_lng; } return ok({}); },
    lwb_driver_submit_delivery: a => { if (F.failDeliver) return bad('Internet problem'); const s = find(a.p_order_id); s.done = true; s.report = {status: 'DELIVERED', at: NOW()}; return ok({}); },
    lwb_dtrip_back: () => { closed = true; return ok({ok: true}); },
    lwb_dtrip_side_find: a => ok([{id: '20000000-0000-4000-8000-000000000001', name: 'OM SAI AGENCY', city: 'Surat', pin: true}].filter(x => x.name.toLowerCase().includes(a.p_q.toLowerCase()))),
    lwb_dtrip_side_go: a => { if (a.p_side) { sides.find(s => s.id === a.p_side).status = 'GOING'; } else sides.push({id: ++sid, name: 'OM SAI AGENCY', address: 'Vesu', lat: 21.15, lng: 72.77, how: 'DRIVER', status: 'GOING', at: NOW(), going_at: NOW()}); return ok(sides); },
    lwb_dtrip_side_done: a => { const s = sides.find(x => x.id === a.p_side); s.status = a.p_done ? 'DONE' : s.how === 'OFFICE' ? 'SENT' : 'CANCELLED'; s.done_at = NOW(); return ok(sides.filter(x => x.status !== 'CANCELLED')); },
    lwb_dtrip_side_my: () => F.sideOff ? bad('Could not find the function public.lwb_dtrip_side_my') : ok(sides),
    lwb_dtrip_side_live: () => F.sideOff ? bad('Could not find the function') : ok({[T.id]: sides}),
    lwb_dtrip_side_send: a => { sides.push({id: ++sid, name: a.p_name, note: a.p_note, lat: a.p_lat, lng: a.p_lng, how: 'OFFICE', status: 'SENT', at: NOW()}); return ok(sides); },
    lwb_dtrip_side_cancel: a => { sides = sides.filter(s => s.id !== a.p_side); return ok(); },
  };
  window.__office = (name, note, lat, lng) => H.lwb_dtrip_side_send({p_name: name, p_note: note, p_lat: lat, p_lng: lng});
  const mk = window.supabase.createClient;
  window.supabase.createClient = (...x) => { const c = mk(...x), old = c.rpc; c.rpc = (n, a) => { if (!H[n]) return old(n, a); calls.push({n, a}); return Promise.resolve(H[n](a || {})); }; return c; };
}
export async function open(browser, base, f, {width = 390, height = 844, scale = 1, at = GODOWN, geo = true, google = null} = {}) {
  const ctx = await browser.newContext({viewport: {width, height}, deviceScaleFactor: scale, hasTouch: width < 700, isMobile: width < 700, permissions: geo ? ['geolocation'] : [], ...(geo ? {geolocation: {latitude: at.lat, longitude: at.lng, accuracy: 10}} : {})});
  const out = [];
  await ctx.route('**/*', async r => {
    const q = new URL(r.request().url());
    if (q.hostname === 'router.project-osrm.org') {   // an L-shaped road: along the latitude, then a turn
      out.push('osrm');
      const [a, b] = q.pathname.split('/driving/')[1].split(';').map(x => x.split(',').map(Number)), m = [b[0], a[1]], seg = (p, z) => Array.from({length: 21}, (_, i) => [p[0] + (z[0] - p[0]) * i / 20, p[1] + (z[1] - p[1]) * i / 20]);
      return r.fulfill({contentType: 'application/json', headers: {'access-control-allow-origin': '*'}, body: JSON.stringify({code: 'Ok', routes: [{duration: 960, legs: [{steps: [
        {maneuver: {type: 'depart'}, name: 'Ring Road', geometry: {coordinates: seg(a, m)}}, {maneuver: {type: 'turn', modifier: 'left'}, name: 'Main Road', geometry: {coordinates: seg(m, b)}}, {maneuver: {type: 'arrive'}, name: '', geometry: {coordinates: [b, b]}}]}]}]})});
    }
    if (q.hostname !== '127.0.0.1') { out.push(q.hostname); return r.abort(); }
    if (q.pathname === '/vendor/supabase-js-2.119.0.js') return r.fulfill({contentType: 'text/javascript', body: `window.__FX=${JSON.stringify(f)};\n${await FAKE};\n(${server})();` + (google ? `\n(${google})();` : '')});
    return r.continue();
  });
  const p = await ctx.newPage(), errors = [];
  p.on('pageerror', e => errors.push(String(e.message)));
  await p.goto(base + 'driver-trip.html');
  await p.waitForSelector('#page:not([hidden])'); await p.waitForTimeout(700);
  return {p, ctx, errors, out, move: async (lat, lng) => { await ctx.setGeolocation({latitude: lat, longitude: lng, accuracy: 10}); await p.waitForTimeout(500); }};
}
export async function slide(p, part = 1) {
  const b = await p.locator('#daSlide').boundingBox();
  await p.mouse.move(b.x + 30, b.y + 30); await p.mouse.down(); await p.mouse.move(b.x + 30 + (b.width - 62) * part, b.y + 30, {steps: 6}); await p.mouse.up(); await p.waitForTimeout(500);
}
