// Accounts adds a SKU; Admin / Sales Head get the OK popup (real pages, stand-in database). SHOTS=<folder> saves pictures.
import test from "node:test";import assert from "node:assert/strict";
import {serve,page,chromium} from "../sku-price-scheme/harness.mjs";import {tables} from "../sku-price-scheme/data.mjs";
const skip=!chromium&&"playwright not installed",SHOTS=process.env.SHOTS;
let s,b;test.before(async()=>{if(skip)return;s=await serve();b=await chromium.launch()});test.after(async()=>{if(skip)return;await b.close();s.close()});
const NEW=[{id:"n1",sku:"250ML THUMS UP CAN MRP 40",brand:"COCA-COLA",category:"250ML CAN",pcs:24,unit:"CASE",mrp:960,active:true,pack:"CAN 250ML",by:"ACCOUNTS",at:"2026-12-29T06:00:00Z"},
  {id:"n2",sku:"RAJNIGANDHA 4G NEW",brand:"RAJNIGANDHA",category:null,pcs:40,unit:"BOX",mrp:null,active:true,pack:null,by:"ACCOUNTS",at:"2026-12-29T06:05:00Z"}];
const HIST=[{id:"n1",sku:NEW[0].sku,brand:"COCA-COLA",category:"250ML CAN",by:"ACCOUNTS",at:NEW[0].at,oks:[{name:"MOHIT",role:"admin",ok_at:"2026-12-29T06:10:00Z",me:false},{name:"SALES HEAD ONE",role:"manager",ok_at:null,me:false}]}];
async function open(url,role,{list=[],phone}={}){
  const T=tables();T.user_profiles[0].role=role;T.user_profiles[0].full_name="TEST "+role.toUpperCase();
  T.erp_notifications=list.length?[{id:"b1",user_id:"u1",title:"New SKUs added",message:"2 new SKUs · last: RAJNIGANDHA 4G NEW. Added by ACCOUNTS. Press OK: you have seen them.",notification_type:"SKU_NEW",is_read:false,created_at:new Date().toISOString(),ref_id:"n2"}]:[];
  if(role==="accounts")T.lwb_rate_packs=T.lwb_rate_pack_skus=[];   // closed for Accounts in the database
  const h=await page(b,s.url,T,phone?{viewport:{width:390,height:800},deviceScaleFactor:SHOTS?2:1,isMobile:true,hasTouch:true}:{deviceScaleFactor:SHOTS?2:1});
  await h.p.addInitScript(({list,hist})=>{let c;Object.defineProperty(window,"supabase",{configurable:true,get:()=>c,set:v=>{const mk=v.createClient;
    v.createClient=(...a)=>{const d=mk(...a),rpc=d.rpc;d.rpc=(fn,x)=>{const R=data=>Promise.resolve({data,error:null}),top=window.top;top.__list=top.__list||list;
      if(fn==="lwb_sku_new_pending")return R(top.__list);
      if(fn==="lwb_sku_new_mark_ok"){top.__calls.push({rpc:fn,a:x});top.__list=top.__list.filter(z=>!x.p_ids.includes(z.id));return R(x.p_ids.length)}
      if(fn==="lwb_sku_new_list")return R(hist);
      if(fn==="lwb_sku_pack_names")return R([{id:"P2",pack_name:"250ML CSD",case_config:24,active:true}]);
      return rpc(fn,x)};return d};c=v}})},{list,hist:HIST});
  await h.p.goto(s.url+url);h.shot=async n=>{if(SHOTS){await h.p.waitForTimeout(500);await h.p.screenshot({path:SHOTS+"/"+n+".png"})}};return h;
}
const ready=h=>h.p.waitForFunction(()=>typeof skus!=="undefined"&&skus.length&&document.querySelectorAll("#rows tr").length>1);

test("Accounts: menu has SKU Master, adds a SKU with its rate pack, no edit / bulk / sequence",{skip},async()=>{
  for(const phone of [false,true]){
    const h=await open("/sku-master.html","accounts",{phone});await ready(h);
    assert.ok(await h.p.evaluate(()=>ERPShell.menuForMe("accounts").some(g=>g.items.some(i=>i.h==="sku-master.html"))));
    assert.ok(!await h.p.evaluate(()=>ERPShell.menuForMe("admin").some(g=>g.items.some(i=>i.h==="sku-master.html"))));
    assert.deepEqual(await h.p.evaluate(()=>[...document.querySelectorAll("#rows button")].filter(x=>!x.disabled).map(x=>x.textContent)),[]);
    for(const q of ["#bulkBtn","#seqBtn"])assert.ok(await h.p.locator(q).isHidden());
    await h.shot("accounts-list-"+(phone?"phone":"web"));
    await h.p.waitForFunction(()=>!document.querySelector(".mp-new").hidden);
    await h.p.evaluate(()=>{document.querySelector(".mp-new").click();const S=(i,v)=>{const e=document.getElementById(i);e.disabled||(e.value=v);e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}))};S("skuName","250ML THUMS UP NEW");S("company","c1");S("category","250ML CSD");S("pcs","24")});
    await h.shot("accounts-add-"+(phone?"phone":"web"));
    await h.p.evaluate(()=>document.getElementById("saveBtn").click());
    await h.p.waitForFunction(()=>/SKU saved/.test(document.getElementById("message").textContent));
    const c=(await h.calls()).filter(x=>x.table==="sku_master"||/link/.test(x.rpc||""));
    assert.equal(c[0].op,"insert");assert.equal(c[0].v.sku_name,"250ML THUMS UP NEW");assert.equal(c[0].v.company_id,"c1");
    assert.deepEqual(c[1].a.p_links,[{sku_name:"250ML THUMS UP NEW",pack_id:"P2"}]);
    assert.ok(await h.p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert.deepEqual(h.errs,[]);await h.close();
  }
});
test("Admin and Sales Head: popup says it is only 'seen', OK is saved, then it stays away",{skip},async()=>{
  for(const [role,phone] of [["admin",false],["manager",true]]){
    const h=await open("/listings.html",role,{list:NEW,phone});
    await h.p.waitForSelector(".skn",{timeout:15000});await h.shot("ok-popup-"+(phone?"phone":"web"));
    assert.match(await h.p.locator(".skn").innerText(),/Already in use\. OK only records that you have seen it/);
    assert.equal(await h.p.locator(".lnp-t").count(),0);
    await h.p.evaluate(()=>document.querySelector('.skn [data-ok="n2"]').click());
    await h.p.waitForFunction(()=>document.querySelectorAll(".skn-i").length===1);
    await h.p.evaluate(()=>document.querySelector(".skn [data-all]").click());
    await h.p.waitForFunction(()=>!document.querySelector(".skn"));
    assert.deepEqual((await h.calls()).filter(x=>x.rpc==="lwb_sku_new_mark_ok").map(x=>x.a.p_ids),[["n2"],["n1"]]);
    await h.p.evaluate(()=>document.getElementById("newSkus").click());await h.p.waitForSelector(".skn-o");
    assert.match(await h.p.locator(".skn-o").innerText(),/✓ MOHIT[\s\S]*SALES HEAD ONE · waiting/);await h.shot("who-pressed-ok-"+(phone?"phone":"web"));
    assert.deepEqual(h.errs,[]);await h.close();
  }
});
test("Later hides it for 15 minutes; the bell opens it again; Accounts never gets it",{skip},async()=>{
  const h=await open("/listings.html","admin",{list:NEW});
  await h.p.waitForSelector(".skn");await h.p.evaluate(()=>document.querySelector("[data-later]").click());
  await h.p.reload();await h.p.waitForFunction(()=>document.querySelector(".lwb-op-count")?.textContent==="1");await h.p.waitForTimeout(500);
  assert.equal(await h.p.locator(".skn").count(),0);
  await h.p.evaluate(()=>document.getElementById("lwbOpsBell").click());await h.p.waitForSelector(".lwb-op-go");
  await h.shot("bell-web");
  assert.match(await h.p.locator(".lwb-op-msg").first().innerText(),/New SKUs added[\s\S]*2 new SKUs · last: RAJNIGANDHA 4G NEW[\s\S]*By ACCOUNTS/);
  await h.p.evaluate(()=>document.querySelector(".lwb-op-go").click());await h.p.waitForSelector(".skn");
  assert.deepEqual(h.errs,[]);await h.close();
  const a=await open("/sku-master.html","accounts",{list:NEW});await ready(a);await a.p.waitForTimeout(1200);
  assert.equal(await a.p.locator(".skn").count(),0);await a.close();
});
