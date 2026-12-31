// Landing Rate card on the staff WhatsApp menu (Mohit, 16 Dec 2026).
import test from "node:test";
import assert from "node:assert/strict";
import { landingRows, landingSvg, landingText, landingCaption } from "../../supabase/functions/lwb-wa-order/landing.js";
import { staffStep, servicesFor } from "../../supabase/functions/lwb-wa-order/staff.js";
import { apiBody } from "../../supabase/functions/lwb-wa-order/logic.js";

const data = {
  today: "2026-12-16", settings: { mepd_pct: 1, roi_main: 0 },
  packs: [
    { pack_name: "250ML CSD MRP.20", case_config: 28, gr: 496, mepd_pct: 1, free_bottle: 2.8, oms: null, qps: 0, slab3_rate: 455, cats: ["250ML CSD"] },
    { pack_name: "1.25L CSD MRP.70", case_config: 12, gr: 762, mepd_pct: null, free_bottle: 0, oms: 160, qps: 0, slab3_rate: 615, cats: ["1.25L CSD"] },
    { pack_name: "330ML CSD CAN MRP:70", case_config: 24, gr: 953, mepd_pct: 0, free_bottle: 0, oms: 0, qps: 0, slab3_rate: 0, cats: ["CAN CSD"] },
  ],
  schemes: [],
};

test("landing: same formula as the Rate List page", () => {
  const [a, b, c] = landingRows(data);
  // free bottles: bottle rate less ₹1: base = 496 - 4.96 - (496/28-1)*2.8 = 444.24 ; margin = (455-444.24)/(1+0.1) = 9.78
  assert.equal(a.margin, 9.78);
  assert.equal(a.landing, Math.round((496 - 4.96 - ((496 / 28 - 1) * 2.8 - (9.78 / 28) * 2.8)) * 100) / 100);
  // no free bottles: landing = 762 - 7.62 (default MEPD 1%) - 160 = 594.38 ; margin = 615 - 594.38
  assert.equal(b.landing, 594.38);
  assert.equal(b.margin, 20.62);
  // no Base rate: no margin
  assert.equal(c.base, null);
  assert.equal(c.margin, null);
});

test("landing: today's MEPD scheme of the pack's category wins (latest entered)", () => {
  const d = { ...data, schemes: [
    { categories: ["1.25l csd"], mepd_pct: 2, created_at: "2026-12-01T00:00:00Z" },
    { categories: ["1.25L  CSD"], mepd_pct: 3, created_at: "2026-12-10T00:00:00Z" },
  ] };
  const b = landingRows(d)[1];
  assert.equal(b.scheme, true);
  assert.equal(b.landing, Math.round((762 - 762 * 0.03 - 160) * 100) / 100);
  assert.equal(landingRows(d)[0].scheme, false);
  assert.match(landingText(landingRows(d), d.today), /\* MEPD scheme of today applied/);
});

test("landing card: SVG with every pack, date and luxurywristbrand.com only", () => {
  const rows = landingRows(data);
  const svg = landingSvg(rows, data.today);
  assert.match(svg, /^<svg /);
  assert.match(svg, /16\/12\/2026/);
  for (const r of rows) assert.ok(svg.includes(r.pack.slice(0, 12)));
  const cap = landingCaption(rows, data.today);
  assert.match(cap, /luxurywristbrand\.com/);
  assert.doesNotMatch(cap + landingText(rows, data.today), /pages\.dev/);
});

test("landing: only Admin and Sales Head get it", () => {
  assert.ok(servicesFor("admin").some((s) => s.id === "landing"));
  assert.ok(servicesFor("manager").some((s) => s.id === "landing"));
  for (const r of ["accounts", "cashier", "sales", "salesman", "warehouse"]) assert.ok(!servicesFor(r).some((s) => s.id === "landing"), r);
  const ctx = (role) => ({ who: { name: "A", role, verified: true }, today: "2026-12-16", now: 1 });
  assert.deepEqual(staffStep({}, { kind: "pick", id: "s:landing" }, ctx("admin")).action, { type: "report", kind: "landing", from: "2026-12-16", to: "2026-12-16" });
  assert.equal(staffStep({}, { kind: "text", text: "landing rate" }, ctx("manager")).action.kind, "landing");
  assert.equal(staffStep({}, { kind: "pick", id: "s:landing" }, ctx("sales")).action, undefined);
  assert.equal(staffStep({}, { kind: "text", text: "landing" }, ctx("sales")).action, undefined);
});

test("image message body for WhatsApp", () => {
  assert.deepEqual(apiBody("919999999999", { type: "image", media_id: "123", caption: "x" }),
    { messaging_product: "whatsapp", recipient_type: "individual", to: "919999999999", type: "image", image: { id: "123", caption: "x" } });
});
