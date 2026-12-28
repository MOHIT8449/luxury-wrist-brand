// Shop Location + Party Map > Party map (28 Dec 2026): parties by taluka from the saved location.
// SHOTS=<folder> saves screenshots; DATA=<json file> uses that file instead of the sample parties (never commit real data).
import test from "node:test";import assert from "node:assert/strict";import fs from "node:fs";
import {chromium,serve} from "../sku-price-scheme/harness.mjs";
const P=(id,party,lat,lng,o)=>({id,party,code:"C-"+id,lat,lng,status:"CONFIRMED",done:true,godown_m:9000,owner_id:"s1",owner_name:"SALESMAN ONE",...o});
const N=(id,name,o)=>({customer_id:id,customer_code:"C-"+id,customer_name:name,address:"Sample road",need_loc:true,need_photo:true,owner_id:"s1",owner_name:"SALESMAN ONE",...o});
const SAMPLE={
  saved:[P("a","BARDOLI STORE",21.1168,73.1138),P("b","OLPAD STORE",21.3355,72.7506,{status:"WAITING"}),P("c","CITY ONE (PANDESARA)",21.1539,72.8268,{owner_id:"s2",owner_name:"SALESMAN TWO"}),
    P("d","AT GODOWN",21.2104,72.8996,{godown_m:60}),P("e","MUMBAI STORE",19.07,72.87),P("f","OLD REJECTED",21.1168,73.1138,{status:"REJECTED"})],
  rows:[N("f","OLD REJECTED"),N("g","NO LOCATION STORE"),N("a","BARDOLI STORE",{need_loc:false})],pick:[N("h","PICKUP STORE",{marked:true})]};
const DATA=process.env.DATA?JSON.parse(fs.readFileSync(process.env.DATA,"utf8")):SAMPLE;
function fake([role,d]){
  const chain=v=>{const o={then:(a,b)=>Promise.resolve(v).then(a,b)};for(const k of ["select","eq","in","order","limit","is","or","gte","lte","gt","lt","neq","not","range","maybeSingle","single","insert","update","upsert","abortSignal"])o[k]=()=>o;return o};
  const me={id:"u1",full_name:"TEST LOGIN",role,active:true},ch={on:()=>ch,subscribe:()=>ch,unsubscribe(){}};
  const R={lwb_party_shop_saved:d.saved,lwb_party_shop_pending:d.rows,lwb_party_shop_pickup:d.pick,lwb_party_shop_progress:[{person_id:"s1",person_name:"SALESMAN ONE",total:5,pending:2,done_today:0},{person_id:"s2",person_name:"SALESMAN TWO",total:1,pending:0,done_today:0}]};
  window.supabase={createClient:()=>({from:t=>chain({data:t==="user_profiles"?me:t==="lwb_user_page_access"?{hidden:[],extra:[]}:[]}),rpc:f=>chain({data:R[f]??null}),
    channel:()=>ch,removeChannel(){},storage:{from:()=>({createSignedUrl:async()=>({data:null}),createSignedUrls:async()=>({data:[]})})},
    auth:{getSession:async()=>({data:{session:{user:{id:"u1"},access_token:"x",expires_at:4e9}}}),getUser:async()=>({data:{user:{id:"u1"}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signOut:async()=>({})}})};
}
async function open(b,s,role,viewport,scale=1){
  const c=await b.newContext({viewport,deviceScaleFactor:scale}),p=await c.newPage();p.errs=[];p.asked=[];p.on("pageerror",e=>p.errs.push(e.message));
  await c.route("**/*",r=>{const u=r.request().url();
    if(u.includes("/vendor/supabase-js"))return r.fulfill({contentType:"text/javascript",body:"("+fake+")("+JSON.stringify([role,DATA])+")"});
    if(u.includes("/whats-new.json"))return r.fulfill({contentType:"application/json",body:'{"items":[]}'});
    if(u.startsWith(s.url))return r.continue();p.asked.push(u);return r.abort()});
  await p.goto(s.url+"/party-shops.html#map");await p.waitForSelector(".pm-area");return p;
}
const opt={skip:!chromium&&"playwright not installed",timeout:90000};
const VP=[["phone",{width:390,height:844}],["web",{width:1366,height:850}]];
test("Every party is in its taluka, outside the district or not on the map",{...opt,skip:opt.skip||!!process.env.DATA},async()=>{
  const s=await serve(),b=await chromium.launch();
  try{
    for(const [,vp] of VP){
      const p=await open(b,s,"manager",vp),n=async a=>Number(await p.locator('.pm-area[data-area="'+a+'"] .n').textContent()),fits=()=>p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
      assert.equal(await p.locator(".pm-area").count(),12,"ten talukas + outside + not on the map");
      assert.deepEqual([await n("Bardoli"),await n("Olpad"),await n("Surat City"),await n("Mangrol"),await n("Outside Surat district"),await n("Not on the map")],[1,1,2,0,1,3]);
      assert.match(await p.locator(".pm-head").textContent(),/5 of 8 parties/);assert.ok(await fits(),"no sideways scroll");
      assert.ok(!await p.locator("#kpis").isVisible());
      assert.deepEqual(p.asked.filter(u=>/tile/.test(u)),[],"no street pictures for the whole district");
      await p.locator('.pm-area[data-area="Surat City"]').click();assert.equal(await p.locator(".pm-row").count(),2);
      assert.match(await p.locator(".pm-side").textContent(),/PANDESARA · 1/);assert.equal(await p.locator(".pm-tag.r").count(),1,"location at our godown is marked");
      await p.locator(".pm-row .who").first().click();await p.waitForSelector(".pm-pop");
      await p.locator('.pm-head [data-area=""]').click();await p.locator('.pm-area[data-area="Not on the map"]').click();
      assert.equal(await p.locator(".pm-side .ps-row").count(),3);assert.equal(await p.locator("[data-pick]").count(),0);assert.ok(await fits());
      await p.locator('.pm-head [data-area=""]').click();await p.locator("#sm").selectOption("s2");await p.waitForFunction(()=>/1 of 1 parties/.test(document.querySelector(".pm-head").textContent),null,{timeout:5000});
      await p.locator('[data-tab="saved"]').click();await p.waitForSelector(".ps-shop");assert.ok(!await p.locator("#mapBox").isVisible());assert.ok(await p.locator("#kpis").isVisible());
      await p.locator('[data-tab="map"]').click();await p.waitForSelector(".pm-area");
      assert.deepEqual(p.errs,[]);await p.context().close();
    }
  }finally{await b.close();s.close()}
});
test("Screenshots",{...opt,skip:opt.skip||!process.env.SHOTS},async()=>{
  const s=await serve(),b=await chromium.launch(),out=process.env.SHOTS;
  try{
    for(const [name,vp] of VP){
      const p=await open(b,s,"manager",vp,2),shot=async n=>{await p.waitForTimeout(700);await p.screenshot({path:out+"/"+n+"-"+name+".png"})};
      await shot("1-all");console.log(name,await p.locator(".pm-area").allTextContents());
      await p.locator('.pm-area[data-area="Surat City"]').click();await shot("2-surat-city");
      await p.locator('.pm-head [data-area=""]').click();await p.locator('.pm-area[data-area="Bardoli"]').click();await shot("3-bardoli");
      await p.locator('.pm-head [data-area=""]').click();await p.locator('.pm-area[data-area="Not on the map"]').click();await shot("4-not-on-map");
      assert.deepEqual(p.errs,[]);await p.context().close();
    }
  }finally{await b.close();s.close()}
});
