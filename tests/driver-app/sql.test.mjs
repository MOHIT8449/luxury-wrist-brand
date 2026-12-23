// lwb_driver_side_stop_setup.sql on PGlite: another place for a driver who is out (office sends, driver goes, done, take back), roles.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const ids = {drv: '00000000-0000-4000-8000-000000000009', drv2: '00000000-0000-4000-8000-000000000008', admin: '00000000-0000-4000-8000-000000000001', gm: '00000000-0000-4000-8000-000000000002', sales: '00000000-0000-4000-8000-000000000003'};
const C1 = '20000000-0000-4000-8000-000000000001', C2 = '20000000-0000-4000-8000-000000000002', OLD = '20000000-0000-4000-8000-000000000003';
const root = f => readFile(new URL('../../' + f, import.meta.url), 'utf8');
// Same start as the trip tests: tables, helper functions and the real trip SQL.
const src = await readFile(new URL('../driver-trip/driver-trip-v2.test.mjs', import.meta.url), 'utf8');
const base = src.slice(src.indexOf('await db.exec(`') + 15, src.indexOf('`);\nfor (const f of')).replace(/INSERT INTO[\s\S]*$/, '').replace(/\$\{ids\.(\w+)\}/g, (_, k) => ids[k]).replace(/\\\\/g, '\\');
const db = new PGlite();
await db.exec(base);
await db.exec(`INSERT INTO public.lwb_tracking_settings VALUES (1, 21.0, 72.0, 50, 'Godown');
INSERT INTO public.user_profiles VALUES ('${ids.drv}','driver',true,'TEST DRIVER','9876500001'),('${ids.drv2}','driver',true,'SECOND','9876500002'),('${ids.admin}','Admin',true,'A',null),('${ids.gm}','warehouse',true,'G',null),('${ids.sales}','sales',true,'S',null);
INSERT INTO public.lwb_customer_master(id, customer_name, city, billing_address, mobile, geo_lat, geo_lng) VALUES ('${C1}','OM SAI AGENCY','Surat','Vesu Road','+91 98000 00001',21.15,72.77),('${C2}','SAI STORES','Surat',null,'12',null,null);
INSERT INTO public.lwb_customer_master(id, customer_name, city, merged_into) VALUES ('${OLD}','SAI OLD NAME','Surat','${C1}');`);
for (const f of ['lwb_driver_trip_setup.sql', 'lwb_driver_trip_phone_only.sql', 'lwb_driver_trip_fixes_setup.sql', 'lwb_driver_trip_v2_setup.sql', 'lwb_driver_side_stop_setup.sql', 'lwb_driver_side_stop_setup.sql']) await db.exec(await root(f));
const T = (await db.query(`INSERT INTO lwb_dtrip(day, driver_id, driver_name, vehicle_no, status, stops, started_at) VALUES (current_date, '${ids.drv}', 'TEST DRIVER', 'GJ05AB1234', 'STARTED', '{}', now()) RETURNING id`)).rows[0].id;
async function call(who, q, args = []) {
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [ids[who] || '']);
  await db.exec(who === 'anon' ? 'SET ROLE anon' : 'SET ROLE authenticated');
  try { return (await db.query(q, args)).rows[0]?.j; } finally { await db.exec('RESET ROLE'); }
}
const send = (who, name, note, cust, lat, lng) => call(who, 'select lwb_dtrip_side_send($1,$2,$3,$4,$5,$6) j', [T, name, note ?? null, cust ?? null, lat ?? null, lng ?? null]);
const go = (who, side, cust) => call(who, 'select lwb_dtrip_side_go($1,$2) j', [side ?? null, cust ?? null]);
const done = (who, side, ok = true) => call(who, 'select lwb_dtrip_side_done($1,$2,21.1,72.7) j', [side, ok]);
const bells = async k => (await db.query('select distinct title, message from erp_notifications where notification_type=$1 order by title', [k])).rows;

test('office sends a place, the driver goes there and finishes; both get a notification', async () => {
  await send('gm', 'Sachin godown', 'Pick up 20 cases', null, 21.08, 72.88);
  assert.deepEqual((await db.query("select user_id, title, message from erp_notifications where notification_type='TRIP_SIDE_SENT'")).rows, [{user_id: ids.drv, title: '📍 Office: go to Sachin godown', message: 'Pick up 20 cases'}]);
  const [s] = await call('drv', 'select lwb_dtrip_side_my() j');
  assert.equal(s.status, 'SENT'); assert.equal(s.how, 'OFFICE'); assert.equal(s.lat, 21.08);
  assert.equal((await go('drv', s.id))[0].status, 'GOING');
  assert.equal((await go('drv', s.id)).length, 1, 'pressed twice: no error, no second place');
  await assert.rejects(go('drv', null, C1), /already going to Sachin godown/);
  assert.equal((await call('admin', 'select lwb_dtrip_side_live() j'))[T][0].status, 'GOING');
  assert.equal((await done('drv', s.id))[0].status, 'DONE');
  assert.match((await bells('TRIP_SIDE_GO'))[0].message, /sent by the office/);
  assert.match((await bells('TRIP_SIDE_DONE'))[0].title, /finished at Sachin godown/);
  assert.equal((await db.query('select status from lwb_dtrip where id=$1', [T])).rows[0].status, 'STARTED', 'trip itself is untouched');
});
test('driver finds a shop and goes; "not going" closes his own place but gives an office place back', async () => {
  assert.deepEqual((await call('drv', "select lwb_dtrip_side_find('sai') j")).map(x => [x.name, x.pin]), [['SAI STORES', false], ['OM SAI AGENCY', true]]);   // names that start with it first, merged ones never
  assert.deepEqual(await call('drv', "select lwb_dtrip_side_find('%%') j"), []);
  const own = (await go('drv', null, C1)).at(-1);
  assert.deepEqual([own.name, own.address, own.mobile, own.how, own.lat], ['OM SAI AGENCY', 'Vesu Road, Surat', '9800000001', 'DRIVER', 21.15]);
  assert.ok(!(await done('drv', own.id, false)).some(x => x.id === own.id));
  const o = (await send('admin', '', null, C2)).at(-1);
  assert.deepEqual([o.name, o.mobile, o.lat], ['SAI STORES', null, null]);
  await go('drv', o.id);
  assert.equal((await done('drv', o.id, false)).find(x => x.id === o.id).status, 'SENT');
  await call('admin', 'select lwb_dtrip_side_cancel($1) j', [o.id]);
  await assert.rejects(go('drv', o.id), /took this place back/);
});
test('who may do what', async () => {
  for (const w of ['sales', 'drv']) { await assert.rejects(send(w, 'Some place'), /only/); await assert.rejects(call(w, 'select lwb_dtrip_side_live() j'), /only/); }
  await assert.rejects(call('sales', "select lwb_dtrip_side_find('sai') j"), /Not allowed/);
  await assert.rejects(call('drv2', "select lwb_dtrip_side_find('sai') j"), /No trip on the road/);
  assert.deepEqual(await call('drv2', 'select lwb_dtrip_side_my() j'), []);
  await assert.rejects(call('anon', 'select lwb_dtrip_side_my() j'), /permission denied/);
  await assert.rejects(call('admin', 'select count(*) j from lwb_dtrip_side'), /permission denied/);
  await assert.rejects(call('admin', 'select lwb_dtrip_side_json(1) j'), /permission denied/);
  await assert.rejects(send('admin', 'Bad point', null, null, 200, 72), /map point/);
  await db.exec(`update lwb_dtrip set status='CLOSED' where id=${T}`);
  await assert.rejects(send('admin', 'Late place'), /not on the road/);
});
