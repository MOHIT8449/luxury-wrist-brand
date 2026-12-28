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
CREATE TABLE public.lwb_po_out_delivery(order_id uuid primary key, out_at timestamptz default now(), out_by uuid, out_by_name text);
CREATE TABLE public.lwb_admin_order_marks(id uuid primary key default gen_random_uuid(), order_id uuid not null, kind text not null, mark_date date not null,
  old_status text, note text, marked_by uuid not null, marked_by_name text, marked_at timestamptz not null default now(), marked_by_role text);
CREATE UNIQUE INDEX ON public.lwb_admin_order_marks(order_id, kind);
INSERT INTO public.orders VALUES ('10000000-0000-4000-8000-000000000001','PO-S','loaded','SELF PICKUP | MUKESH'),
 ('10000000-0000-4000-8000-000000000002','PO-G','loaded','GODOWN DELIVERY');
`);
for (const f of ["lwb_self_pickup_gate_delivered_setup.sql", "lwb_self_pickup_gate_delivered_setup.sql"])
  await db.exec(await readFile(new URL("../../" + f, import.meta.url), "utf8"));   // twice: safe to run again

test("Self Pickup out at the gate = Delivered; Godown Delivery stays out for delivery", async () => {
  await db.exec(`insert into lwb_po_out_delivery(order_id, out_by, out_by_name) values
    ('10000000-0000-4000-8000-000000000001','${GATE}','HARSH (Gate)'),('10000000-0000-4000-8000-000000000002','${GATE}','HARSH (Gate)')`);
  const st = (await db.query("select order_no, status from orders order by order_no")).rows;
  assert.deepEqual(st, [{ order_no: "PO-G", status: "loaded" }, { order_no: "PO-S", status: "delivered" }]);
  const m = (await db.query("select kind, marked_by_role, marked_by_name, old_status from lwb_admin_order_marks")).rows;
  assert.deepEqual(m, [{ kind: "DELIVERED", marked_by_role: "GATE", marked_by_name: "HARSH (Gate)", old_status: "loaded" }]);
});
