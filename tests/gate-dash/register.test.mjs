import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_gate_vehicle_register_setup.sql; lwb_inv_key is the live function's own text.
const db = new PGlite(), U = n => '00000000-0000-4000-8000-00000000000' + n, admin = U(1), head = U(2), gm = U(3), gm2 = U(4);
const read = f => readFile(new URL('../../' + f, import.meta.url), 'utf8');
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE FUNCTION public.lwb_gate_today() RETURNS date LANGUAGE sql AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
CREATE TABLE public.user_profiles(id uuid, role text, full_name text);
CREATE FUNCTION public.lwb_gate_role(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT role FROM public.user_profiles WHERE id = p $$;
CREATE FUNCTION public.lwb_gate_name(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT full_name FROM public.user_profiles WHERE id = p $$;
CREATE FUNCTION public.lwb_gate_is_holder(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT p = '${gm}'::uuid $$;
CREATE TABLE public.lwb_goods_inward(id uuid default gen_random_uuid(), invoice_no text, vehicle_no text, driver_name text, driver_mobile text, received_date date);
INSERT INTO user_profiles VALUES ('${admin}','admin','MOHIT'),('${head}','manager','HEAD'),('${gm}','warehouse','MAHESH'),('${gm2}','warehouse','SURESH');
INSERT INTO lwb_goods_inward VALUES (default,'26-1','gj-06 ax 1190','BHARAT','+91 9800000001',lwb_gate_today()),(default,'26-2','GJ06AX1190',null,null,lwb_gate_today()),
 (default,'26-3','GJ27TT4028',null,null,lwb_gate_today()),(default,'26-4',null,'X','9800000004',lwb_gate_today()),(default,'~26-9','GJ1ZZ9999',null,null,lwb_gate_today()),
 (default,'26-0','GJ06OLD01','OLD','9800000009',lwb_gate_today()-1);`);
await db.exec((await read('lwb_purchase_register_setup.sql')).match(/CREATE OR REPLACE FUNCTION public\.lwb_inv_key[\s\S]*?\$(\w*)\$[\s\S]*?\$\1\$[^;]*;/)[0]);
const sql = await read('lwb_gate_vehicle_register_setup.sql'); await db.exec(sql); await db.exec(sql);
const as = u => db.query("select set_config('request.jwt.claim.sub',$1,false)", [u]);
const save = async p => (await db.query('select lwb_gate_reg_save($1) d', [JSON.stringify(p)])).rows[0].d;
const get = async r => (await db.query('select lwb_gate_reg($1) d', [r])).rows[0].d;
const V = (d, v) => d.vehicles.find(x => x.veh === v);
const car = (vehicle_no, invoice_no, x) => ({kind: 'VEHICLE', vehicle_no, invoice_no, driver_name: 'raju  thakor', driver_mobile: '98000 00005', ...x});

test('bills of the Sales Head count by themselves; missing details are filled at the gate', async () => {
  await as(gm);
  let d = await get('TODAY');
  assert.deepEqual(d.vehicles.map(v => [v.veh, v.inv, v.full, v.head]), [['', '26-4', false, true], ['GJ06AX1190', '26-1, 26-2', true, true], ['GJ27TT4028', '26-3', false, true]]);
  assert.equal((await save({kind: 'EXPECT', n: '4'})).plan[0].expected, 4);
  d = await save(car('gj 27 tt 4028', '26-3')); assert.deepEqual([V(d, 'GJ27TT4028').driver, V(d, 'GJ27TT4028').full], ['RAJU THAKOR', true]);
  d = await save(car('GJ06BB0004', '26-4')); assert.equal(d.vehicles.length, 3, 'the bill without a vehicle no. joins the entry with its invoice no.'); assert.ok(V(d, 'GJ06BB0004').full);
  d = await save(car('GJ06NEW01', '26-7')); assert.deepEqual([d.vehicles.length, V(d, 'GJ06NEW01').head, V(d, 'GJ06NEW01').by], [4, false, 'MAHESH']);
  await assert.rejects(save(car('GJ06NEW01', '26-8')), /already entered today/); await assert.rejects(save(car('GJ06NEW02', '26-7')), /already entered with vehicle GJ06NEW01/);
  d = await save(car('GJ06NEW05', '26-7', {id: V(d, 'GJ06NEW01').id})); assert.ok(V(d, 'GJ06NEW05')); assert.equal(d.vehicles.length, 4);
  for (const [x, re] of [[{vehicle_no: 'G1'}, /vehicle number/], [{invoice_no: ' '}, /invoice number/], [{driver_name: ''}, /driver name/], [{driver_mobile: '12345'}, /10 digit/]]) await assert.rejects(save({...car('GJ06NEW09', '26-10'), ...x}), re);
});
test('pallets per vehicle, 0 is a count; manpower once a day', async () => {
  await as(gm);
  let d = await get('TODAY'); assert.equal(V(d, 'GJ06AX1190').p, null);
  d = await save({kind: 'PALLET', vehicle_no: 'GJ06AX1190', pallets: '22', sheets: '0'}); assert.deepEqual([V(d, 'GJ06AX1190').p, V(d, 'GJ06AX1190').s, V(d, 'GJ06AX1190').driver, V(d, 'GJ06AX1190').full], [22, 0, 'BHARAT', true]);
  await assert.rejects(save({kind: 'PALLET', vehicle_no: 'GJ9XX0000', pallets: 1, sheets: 1}), /vehicle first/); await assert.rejects(save({kind: 'PALLET', vehicle_no: 'GJ06AX1190', pallets: '-1', sheets: 1}), /whole number/);
  d = await save({kind: 'MAN', vehicles: 6, drivers: 6, labour: 15}); assert.deepEqual([d.plan[0].labour, d.plan[0].expected], [15, 4], 'the vehicle number stays');
  await assert.rejects(save({kind: 'MAN', vehicles: 6, drivers: '', labour: 15}), /whole number for drivers/);
  assert.deepEqual((await get('YDAY')).vehicles.map(v => v.veh), ['GJ06OLD01']); assert.equal((await get('WEEK')).vehicles.length, 5);
});
test('who may write', async () => {
  await as(head); assert.equal((await save({kind: 'EXPECT', n: 5})).plan[0].expected, 5); await assert.rejects(save({kind: 'PALLET', vehicle_no: 'GJ06AX1190', pallets: 1, sheets: 1}), /Only today/);
  await as(gm2); await assert.rejects(get('TODAY'), /Only today/); await assert.rejects(save({kind: 'EXPECT', n: 5}), /Only today/);
  const may = (r, f) => db.query(`select has_function_privilege('${r}','${f}','execute') v`).then(x => x.rows[0].v);
  assert.deepEqual([await may('authenticated', 'public.lwb_gate_reg_rows(date,date)'), await may('anon', 'public.lwb_gate_reg_save(jsonb)'), await may('authenticated', 'public.lwb_gate_reg_save(jsonb)')], [false, false, true]);
});
