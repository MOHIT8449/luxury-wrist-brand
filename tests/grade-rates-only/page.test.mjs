// New PO and the task for a party without a grade (Mohit, 31 Dec 2026). Real pages, made-up parties and rates.
import test,{before,after} from "node:test";import assert from "node:assert/strict";import {serve,chromium,page} from "../sku-price-scheme/harness.mjs";
let b,s;const o={skip:!chromium&&"playwright not installed"},SHOTS=process.env.SHOTS;
before(async()=>{if(chromium){b=await chromium.launch();s=await serve()}});after(async()=>{await b?.close();s?.close()});
const G=[["s7","A+",7],["s8","A",8],["s10","B",10],["s12","C",12]].map(([code,name,sort_no])=>({code,name,sort_no,kind:"grade",active:true,color:"#1A4170"}));
const SK=(id,n)=>({id,sku_name:n,product_name:n,category:"CSD",company_id:"co1",mrp:20,unit_weight_kg:7.6,is_active:true,image_url:null,pcs_per_case:24});
const NG={grades:G.map(g=>({code:g.code,name:g.name})),parties:[{id:"c2",name:"TEST NO GRADE STORE",city:"SURAT",last_order:"2026-12-28"},{id:"c3",name:"TEST NEW STORE",city:null,last_order:null}]};
const T=(role,x={})=>({user_profiles:[{id:"u1",full_name:"TEST USER",role,active:true}],lwb_companies:[{id:"co1",name:"COCA-COLA",active:true,sort_no:1}],
  sku_master:[SK("k1","T250 COLA"),SK("k2","T1L WATER"),SK("k3","OTHER SNACK")],lwb_rate_packs:[{id:"p1",pack_name:"T250",slab3_rate:450,active:true,sort_no:1},{id:"p2",pack_name:"T1L",slab3_rate:180,active:true,sort_no:2}],
  lwb_rate_pack_skus:[{sku_key:"T250 COLA",pack_id:"p1"},{sku_key:"T1L WATER",pack_id:"p2"}],lwb_rate_slabs:[{code:"s3",name:"LIST RATE",kind:"rule",is_base:true,active:true,sort_no:3},...G],
  lwb_rate_slab_rates:G.flatMap((g,i)=>[{pack_id:"p1",code:g.code,rate:440+i*2},{pack_id:"p2",code:g.code,rate:174+i}]),
  lwb_customer_master:[{id:"c1",customer_name:"TEST B STORE",is_active:true,rate_slab_code:"s10",city:"SURAT"},{id:"c2",customer_name:"TEST NO GRADE STORE",is_active:true,rate_slab_code:null,city:"SURAT"}],
  rpc:{lwb_party_grade_need:NG,lwb_party_grade_ask:true,lwb_party_grade_give:0},...x});
const V=[["web",{viewport:{width:1366,height:850}}],["phone",{viewport:{width:390,height:844},isMobile:true,hasTouch:true}]];
const wide=p=>p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
const RATES=[["T250 COLA",440],["T1L WATER",174]].flatMap(([sku,r],n)=>G.map((g,i)=>({sku,code:g.code,rate:r+i*(n?1:2)}))),LIST=[{sku:"T250 COLA",slab3_rate:450,config:"24"},{sku:"T1L WATER",slab3_rate:180,config:"12"}];
const po=async(role,opts)=>{const t=T(role);t.rpc.lwb_order_slab_rates=RATES;t.rpc.lwb_order_rates=LIST;const x=await page(b,s.url,t,{...(SHOTS?{deviceScaleFactor:2}:{}),...opts}),p=x.p;await p.goto(s.url+"/order-entry.html");
  await p.waitForFunction(()=>typeof db!=="undefined"&&skuMasterByName.size>2&&slab3BySku.size>1&&rateSlabs.length>3,null,{timeout:15000});
  await p.evaluate(()=>{window.__rpc=[];const f=db.rpc.bind(db);db.rpc=(n,a)=>{if(/party_grade/.test(n))window.__rpc.push([n,a]);if(n==="lwb_party_grade_give")window.top.__T.lwb_customer_master.find(c=>c.id===a.p_customer).rate_slab_code=a.p_grade;return f(n,a)};window.alert=async m=>{window.__alert=String(m)};
    window.__put=(id,items)=>{const c=window.top.__T.lwb_customer_master.find(c=>c.id===id);pickParty(c);document.getElementById("customerName").value=c.customer_name;
      items.forEach(([n,q],i)=>{while(document.querySelectorAll("#itemsBody tr").length<=i)addItem();const r=document.querySelectorAll("#itemsBody tr")[i];r.querySelector(".sku-name").value=n;r.querySelector(".qty").value=q});calculateTotals()};
    window.__rates=()=>[...document.querySelectorAll("#itemsBody tr")].filter(r=>r.querySelector(".sku-name").value).map(r=>r.querySelector(".rate").value)});return x};
for(const [name,opts] of V){
  test("New PO "+name+": a small order of a B party gets the B rate; no old rule in the list",o,async()=>{
    const {p,errs,close}=await po("admin",opts);await p.evaluate(()=>__put("c1",[["T250 COLA",5]]));await p.waitForFunction(()=>__rates()[0]==="444");
    assert.doesNotMatch(await p.evaluate(()=>[...document.querySelectorAll('select option')].map(x=>x.textContent).join('|')+document.body.innerText),/Jagdish|Below 3|3 & 4 TON/i);await close();assert.deepEqual(errs,[])});
  test("New PO "+name+": party without a grade has no Coca-Cola rate; Admin sets the grade there",o,async()=>{
    const {p,errs,close}=await po("admin",opts);await p.evaluate(()=>__put("c2",[["T250 COLA",10],["T1L WATER",5]]));await p.waitForSelector(".gt-none select");
    assert.deepEqual(await p.evaluate(()=>__rates()),["",""]);assert.equal(await p.locator("#itemsBody .rate").first().evaluate(e=>e.readOnly),true);assert.match(await p.textContent("#itemsBody .rate-hint"),/No grade: set the grade/);
    assert.deepEqual(await p.evaluate(()=>__rpc),[["lwb_party_grade_ask",{p_customer:"c2"}]]);assert.ok(await wide(p)<=0);
    if(SHOTS){await p.evaluate(()=>{for(const d of document.querySelectorAll('dialog[open]'))d.close()});await p.waitForTimeout(500);await p.locator(".gt-none").scrollIntoViewIfNeeded();await p.screenshot({path:SHOTS+"/new-po-no-grade-"+name+".png"})}
    await p.selectOption(".gt-none select","s12");await p.waitForFunction(()=>__rates().join()==="446,177");assert.equal(await p.locator(".gt-none").count(),0);assert.equal(await p.locator("#itemsBody .rate").first().evaluate(e=>e.readOnly),false);
    await close();assert.deepEqual(errs,[])});
  test("New PO "+name+": Salesman cannot set it and the PO is not saved without a rate",o,async()=>{
    const {p,errs,close}=await po("sales",opts);await p.evaluate(()=>__put("c2",[["T250 COLA",10]]));await p.waitForSelector(".gt-none");assert.equal(await p.locator(".gt-none select").count(),0);
    await p.evaluate(()=>{document.getElementById("transportation").value="DELIVERY";document.getElementById("salesPerson").value="TEST USER";window.__po=0;createPoRecord=async()=>{window.__po++;throw Error("stop")};return saveOrder().catch(()=>{})});
    assert.equal(await p.evaluate(()=>window.__po),0);assert.match(await p.evaluate(()=>window.__alert||document.body.innerText),/TEST NO GRADE STORE has no grade, so T250 COLA has no rate/);await close();assert.deepEqual(errs,[])});
  test("Task "+name+": pick the grade of each party inside the task",o,async()=>{
    const day=new Date().toISOString().slice(0,10),t=T("admin",{lwb_tasks:["u1","u2"].map((u,i)=>({id:9+i,title:"Set the grade of 2 parties",details:"A party without a grade gets no Coca-Cola rate in New PO. Pick the grade below.",assigned_to:u,assigned_to_name:["TEST USER","TEST HEAD"][i],assigned_to_role:["admin","manager"][i],assigned_by:"sys",assigned_by_name:"SYSTEM",status:"OPEN",priority:"NORMAL",auto_key:"PARTY_GRADE_NEED",due_date:day,created_at:day,last_activity_at:day,link_url:"tasks.html",checklist:[],update_count:0}))});
    const {p,errs,close,calls}=await page(b,s.url,t,{...(SHOTS?{deviceScaleFactor:2}:{}),...opts});await p.goto(s.url+"/tasks.html");await p.click("text=Set the grade of 2 parties");await p.waitForSelector("[data-ngs]",{timeout:4000}).catch(async e=>{if(SHOTS)await p.screenshot({path:SHOTS+"/dbg.png"});throw e});
    assert.equal(await p.locator("[data-ngs]").count(),2);assert.ok(await wide(p)<=0);if(SHOTS)await p.waitForTimeout(600);if(SHOTS)await p.screenshot({path:SHOTS+"/task-grade-"+name+".png"});
    await p.selectOption('[data-ngg="c3"]',"s8");await p.evaluate(()=>{window.__rpc=[];const f=client.rpc.bind(client);client.rpc=(n,a)=>{window.__rpc.push([n,a]);return f(n,a)}});
    await p.selectOption('[data-ngg="c2"]',"s10");await p.click('[data-ngs="c2"]');await p.waitForFunction(()=>document.querySelectorAll("[data-ngs]").length===1);
    assert.deepEqual((await p.evaluate(()=>__rpc))[0],["lwb_party_grade_give",{p_customer:"c2",p_grade:"s10"}]);assert.equal(await p.inputValue('[data-ngg="c3"]'),"s8");await close();assert.deepEqual(errs,[])});
}
