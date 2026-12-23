// PO / Sales > Out: vehicle cards only, no map (Mohit, 23 Dec 2026).
import test from "node:test";import assert from "node:assert/strict";import fs from "node:fs";import {createRequire} from "node:module";
const R=new URL("../../",import.meta.url),read=f=>fs.readFileSync(new URL(f,R),"utf8");
let chromium;try{({chromium}=createRequire(import.meta.url)("playwright"))}catch(e){}
test("the Out panel loads no map",()=>{assert.doesNotMatch(read("out-fleet.js"),/leaflet|L\.map|tileLayer|openstreetmap/i)});
test("cards, tap for POs, refresh keeps the choice, hidden for other roles",{skip:!chromium&&"playwright not installed"},async()=>{
  const b=await chromium.launch();try{
    const p=await b.newPage({viewport:{width:390,height:700}}),errs=[];p.on("pageerror",e=>errs.push(e.message));
    await p.setContent(`<style>${read("fleet-board.css")}</style><section id="outFleet" hidden></section>`);
    await p.addScriptTag({content:read("out-fleet.js")});
    await p.evaluate(async()=>{
      const at=new Date().toISOString();
      window.fetch=async()=>({ok:true,json:async()=>({vehicles:[{name:"GJ05AA0001",lat:21.2,lng:72.8,speed:32,at}]})});
      window.db={auth:{getSession:async()=>({data:{session:{access_token:"t"}}})},rpc:async f=>({data:
        f==="lwb_gps_vehicles"?[{vehicle_no:"GJ05AA0001"},{vehicle_no:"GJ05AA0002"},{vehicle_no:"GJ05AA0003"}]:
        f==="lwb_po_journey"?[{order_id:1,vehicle_no:"GJ05AA0001"},{order_id:2,vehicle_no:"GJ05AA0001"},{order_id:3,vehicle_no:"GJ05AA0002"},{order_id:4,vehicle_no:"GJ05ZZ9999"}]:null})};
      window.orders=[1,2,3,4].map(i=>({id:i,order_no:"PO-"+i,customer_name:"Party <"+i+">"}));
      await LWBOutFleet.show(db,orders,"admin");
    });
    const text=()=>p.locator("#outFleet").innerText();
    assert.match(await text(),/2 \/ 3 vehicles/);assert.match(await text(),/4 PO · 1 with live GPS · 1 without fresh GPS · Outside active fleet: GJ05ZZ9999/);
    assert.equal(await p.locator(".fbPins button").count(),2);
    assert.equal(await p.locator(".fbMap,.leaflet-container").count(),0);
    await p.locator(".fbPins button").first().click();
    assert.match(await p.locator(".fbDetail").innerText(),/32 km\/h\s+PO-1 · Party <1> \/ PO-2 · Party <2>/);
    await p.evaluate(()=>LWBOutFleet.show(db,orders,"admin",true));
    assert.ok(await p.locator(".fbDetail").isVisible());
    await p.locator(".fbPins button").first().click();
    assert.ok(await p.locator(".fbDetail").isHidden());
    await p.locator(".fbPins button").nth(1).click();
    assert.match(await p.locator(".fbDetail").innerText(),/PO-3/);
    await p.evaluate(()=>LWBOutFleet.show(db,orders,"sales"));
    assert.ok(await p.locator("#outFleet").isHidden());
    assert.deepEqual(errs,[]);
  }finally{await b.close()}
});
