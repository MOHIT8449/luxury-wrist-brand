import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_old_dummy_po_delete.sql with the real linked-row delete, on a tiny copy of the tables (no live database).
const read = f => readFile(new URL('../../' + f, import.meta.url), 'utf8');
const sql = await read('lwb_old_dummy_po_delete.sql'), del = await read('lwb_order_delete_cancel_setup.sql');
const fn = n => del.match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${n}\\([\\s\\S]*?\\$fn\\$;`))[0];
const nos = [...sql.split('v_ids uuid[]')[0].matchAll(/'(LXY-\d{5})'/g)].map(m => m[1]);

async function make() {
  const db = new PGlite();
  await db.exec(`
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key, order_no text, status text, created_at timestamptz);
CREATE TABLE public.order_items(id serial primary key, order_id uuid references orders(id) on delete cascade, sku text);
CREATE TABLE public.lwb_order_audit(id bigserial primary key, order_id uuid not null, order_no text, action text, reason text, details jsonb, done_by uuid, done_by_name text);
CREATE TABLE public.lwb_tally_invoices(order_id uuid primary key references orders(id) on delete cascade);
CREATE TABLE public.lwb_tally_payments(id serial primary key, order_id uuid references orders(id) on delete cascade);
CREATE TABLE public.lwb_party_allocs(id serial primary key, order_id uuid references orders(id) on delete cascade, cancelled_at timestamptz);
CREATE TABLE public.lwb_party_returns(id serial primary key, order_id uuid references orders(id) on delete cascade);
CREATE TABLE public.lwb_sp_entries(id serial primary key, order_id uuid references orders(id) on delete set null, source text);
CREATE TABLE public.lwb_stock_moves(id serial primary key, order_id uuid, sku_id int, pcs int);
CREATE TABLE public.erp_notifications(id serial primary key, order_id uuid references orders(id));
CREATE VIEW public.lwb_live_stock AS SELECT s.n AS sku_id, 100 + coalesce((SELECT sum(m.pcs) FROM lwb_stock_moves m WHERE m.sku_id = s.n), 0) AS saleable_pcs, 0 AS damaged_pcs FROM generate_series(1, 2) s(n);
${fn('lwb_order_purge')} ${fn('lwb_order_ids_where')}
INSERT INTO orders(order_no,status,created_at) SELECT x,'loaded','2026-11-06' FROM unnest(ARRAY['${nos.join("','")}']) x;
INSERT INTO orders(order_no,status,created_at) VALUES ('LXY-01147','cancelled','2026-12-10'),('LXY-01593','loaded','2026-12-28');
INSERT INTO order_items(order_id,sku) SELECT id,'A' FROM orders;
INSERT INTO erp_notifications(order_id) SELECT id FROM orders;
INSERT INTO lwb_party_allocs(order_id,cancelled_at) SELECT id,now() FROM orders WHERE order_no='LXY-00113';
INSERT INTO lwb_stock_moves(order_id,sku_id,pcs) SELECT id,1,40 FROM orders WHERE order_no='LXY-00113';`);
  return db;
}
const one = async (db, q) => (await db.query(q)).rows[0].v;
const left = db => one(db, 'select count(*)::int v from orders');

test('the 20 POs go with their rows, stock stays, a full copy is kept, a second run does nothing', async () => {
  const db = await make(); assert.equal(nos.length, 20);
  await db.exec(sql); await db.exec(sql);
  assert.equal(await one(db, "select string_agg(order_no, ',' order by order_no) v from orders"), 'LXY-01147,LXY-01593');
  assert.equal(await one(db, 'select count(*)::int v from order_items'), 2); assert.equal(await one(db, 'select count(*)::int v from erp_notifications'), 2);
  assert.equal(await one(db, 'select saleable_pcs::int v from lwb_live_stock where sku_id=1'), 140);
  assert.equal(await one(db, 'select count(*)::int v from lwb_order_audit'), 20);
  const d = await one(db, "select details v from lwb_order_audit where order_no='LXY-00113'");
  assert.equal(d.items.length, 1); assert.equal(d.linked_rows.lwb_party_allocs.length, 1); assert.equal(d.linked_rows.lwb_stock_moves[0].pcs, 40);
});
test('stops with nothing deleted: bill, payment, active settlement, other status, one PO missing', async () => {
  for (const [q, why] of [
    ["INSERT INTO lwb_tally_invoices SELECT id FROM orders WHERE order_no='LXY-00109'", /LXY-00109/],
    ["INSERT INTO lwb_tally_payments(order_id) SELECT id FROM orders WHERE order_no='LXY-00109'", /LXY-00109/],
    ['UPDATE lwb_party_allocs SET cancelled_at=NULL', /LXY-00113/],
    ["UPDATE orders SET status='delivered' WHERE order_no='LXY-00270'", /LXY-00270/],
    ["DELETE FROM erp_notifications; DELETE FROM orders WHERE order_no='LXY-00109'", /Expected 20/]]) {
    const db = await make(); await db.exec(q); const n = await left(db);
    await assert.rejects(db.exec(sql), why); await db.exec('ROLLBACK');
    assert.equal(await left(db), n); assert.equal(await one(db, 'select count(*)::int v from lwb_order_audit'), 0);
  }
});
test('stops when stock would change', async () => {
  const db = await make();
  await db.exec(`CREATE OR REPLACE VIEW public.lwb_live_stock AS SELECT s.n AS sku_id, 100 + coalesce((SELECT sum(m.pcs) FROM lwb_stock_moves m WHERE m.sku_id = s.n AND m.order_id IS NOT NULL), 0) AS saleable_pcs, 0 AS damaged_pcs FROM generate_series(1, 2) s(n)`);
  await assert.rejects(db.exec(sql), /Stock would change/); await db.exec('ROLLBACK'); assert.equal(await left(db), 22);
});
