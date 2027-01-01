// PO / Sales > Out: no vehicle / GPS box above the list (Mohit, 30 Dec 2026). Live Tracking keeps its own GPS call.
import test from "node:test";import assert from "node:assert/strict";import fs from "node:fs";
const R=new URL("../../",import.meta.url),read=f=>fs.readFileSync(new URL(f,R),"utf8");
test("the PO list has no vehicle box and no GPS polling",()=>{
  assert.doesNotMatch(read("warehouse-orders.html"),/outFleet|out-fleet|Refresh GPS|\/api\/gps/i);
  assert.ok(!fs.existsSync(new URL("out-fleet.js",R)));
});
test("each PO keeps its Out time, and Live Tracking and the PO map keep GPS",()=>{
  assert.match(read("warehouse-orders.html"),/class="ofd-b"/);
  for(const f of ["live-tracking.html","po-live-map.js"])assert.match(read(f),/\/api\/gps/);
});
