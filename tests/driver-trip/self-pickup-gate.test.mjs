// lwb_self_pickup_gate_delivered_setup.sql on PGlite: a Self Pickup PO marked Out for delivery becomes Delivered.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const GATE = "00000000-0000-4000-8000-000000000003";
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.orders(id uuid primary key, order_no text, status text CHECK (status IN ('approved','loaded','invoiced','dispatched','delivered','cancelled')), transportation text);
CREATE TABLE public.dispatch_assignments(order_id uuid, transporter_name text, updated_at timestamptz default now());
CREATE TABLE public.lwb_po_out_delivery(order_id uuid primary key, out_at timestamptz default now(), out_by uuid, out_by_name text);
CREATE TABLE public.lwb_admin_order_marks(id uuid primary key default gen_random_uuid(), order_id uuid not null, kind text not null, mark_date date not null,
  old_status text, note text, marked_by uuid not null, marked_by_name text, marked_at timestamptz not null default now(), marked_by_role text);
CREATE UNIQUE INDEX ON public.lwb_admin_order_marks(order_id, kind);
INSERT INTO public.orders VALUES ('10000000-0000-4000-8000-000000000001','PO-S','loaded','SELF PICKUP | MUKESH'),
 ('10000000-0000-4000-8000-000000000002','PO-G','loaded','GODOWN DELIVERY');
`);
// the live guard on orders.status: only the driver / Admin may set delivered (28 Dec 2026: it stopped the Cashier)
await db.exec("CREATE FUNCTION public.lwb_active_role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'warehouse'::text $$");
{const g=await readFile(new URL('../../lwb_po_step_roles_setup.sql',import.meta.url),'utf8'),i=g.indexOf('CREATE OR REPLACE FUNCTION public.lwb_orders_step_role_guard()'),e='EXECUTE FUNCTION public.lwb_orders_step_role_guard();';
  await db.exec(g.slice(i,g.indexOf(e)+e.length))}
for (const f of ["lwb_self_pickup_gate_delivered_setup.sql", "lwb_self_pickup_gate_delivered_setup.sql"])
  await db.exec(await readFile(new URL("../../" + f, import.meta.url), "utf8"));   // twice: safe to run again

test("Self Pickup out at the gate = Delivered; Godown Delivery stays out for delivery", async () => {
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [GATE]);
  await db.exec(`insert into lwb_po_out_delivery(order_id, out_by, out_by_name) values
    ('10000000-0000-4000-8000-000000000001','${GATE}','HARSH (Gate)'),('10000000-0000-4000-8000-000000000002','${GATE}','HARSH (Gate)')`);
  const st = (await db.query("select order_no, status from orders order by order_no")).rows;
  assert.deepEqual(st, [{ order_no: "PO-G", status: "loaded" }, { order_no: "PO-S", status: "loaded" }]);
  const m = (await db.query("select kind, marked_by_role, marked_by_name, old_status from lwb_admin_order_marks")).rows;
  await db.exec(`insert into orders values ('10000000-0000-4000-8000-000000000003','PO-T','loaded','DELIVERY'); insert into dispatch_assignments(order_id,transporter_name) values ('10000000-0000-4000-8000-000000000003','SELF PICKUP');
    insert into lwb_po_out_delivery(order_id, out_by) values ('10000000-0000-4000-8000-000000000003','${GATE}')`);
  assert.equal((await db.query("select count(*)::int n from lwb_admin_order_marks where order_id='10000000-0000-4000-8000-000000000003'")).rows[0].n, 1);
  assert.deepEqual(m, [{ kind: "DELIVERED", marked_by_role: "GATE", marked_by_name: "HARSH (Gate)", old_status: "loaded" }]);
});
