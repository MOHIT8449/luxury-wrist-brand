// Shop Location + Photo for one person of another role (Manage Users > Pages tick, 24 Dec 2026): every party, no Head buttons.
// SHOTS=<folder> also saves the phone and web screenshots (sample data).
import test from "node:test";import assert from "node:assert/strict";
import {chromium,serve} from "../sku-price-scheme/harness.mjs";
function fake({role,extra}){
  const S=[["s1","SALESMAN ONE"],["s2","SALESMAN TWO"],["h1","SALES HEAD"]];
  const rows=Array.from({length:6},(_,i)=>({customer_id:"c"+i,customer_code:"C00"+i,customer_name:"SAMPLE STORE "+(i+1),area:["VARACHHA","KATARGAM","ADAJAN"][i%3],address:"Sample road "+(i+1),mobile:"",need_loc:i!==1,need_photo:true,owner_id:S[i>>1][0],owner_name:S[i>>1][1]}));
  const saved=[["WAITING","SAMPLE MART"],["CONFIRMED","SAMPLE TRADERS"]].map(([status,party],i)=>({id:"s"+i,party,code:"D"+i,area:"ADAJAN",status,done:true,today:!i,by:"SALESMAN ONE",at:"2026-12-23T05:00:00Z",lat:21.1,lng:72.8,owner_id:"s1"}));
  const prog=S.map(([person_id,person_name])=>({person_id,person_name,total:10,pending:2,no_loc:2,no_photo:2,to_confirm:0,done_today:0}));
  const chain=v=>{const o={then:(a,b)=>Promise.resolve(v).then(a,b)};for(const k of ["select","eq","in","order","limit","is","or","gte","lte","gt","lt","neq","not","range","maybeSingle","single","insert","update","upsert","abortSignal"])o[k]=()=>o;return o};
  const me={id:"u1",full_name:"GODOWN MANAGER",role,active:true},ch={on:()=>ch,subscribe:()=>ch,unsubscribe(){}};
  window.supabase={createClient:()=>({from:t=>chain({data:t==="user_profiles"?me:t==="lwb_user_page_access"?{hidden:[],extra}:[]}),
    rpc:f=>chain({data:{lwb_party_shop_saved:saved,lwb_party_shop_progress:prog,lwb_party_shop_pending:rows,lwb_party_shop_pickup:[]}[f]||null}),
    channel:()=>ch,removeChannel(){},storage:{from:()=>({createSignedUrl:async()=>({data:null}),createSignedUrls:async()=>({data:[]})})},
    auth:{getSession:async()=>({data:{session:{user:{id:"u1"},access_token:"x",expires_at:4e9}}}),getUser:async()=>({data:{user:{id:"u1"}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signOut:async()=>({})}})};
}
async function open(b,s,who,viewport,scale=1){
  const c=await b.newContext({viewport,deviceScaleFactor:scale,geolocation:{latitude:21.2,longitude:72.85,accuracy:12},permissions:["geolocation"]}),p=await c.newPage();
  await c.route("**/*",r=>{const u=r.request().url();
    if(u.includes("/vendor/supabase-js"))return r.fulfill({contentType:"text/javascript",body:"("+fake+")("+JSON.stringify(who)+")"});
    return u.startsWith(s.url)?r.continue():r.abort()});
  await p.goto(s.url+"/party-shops.html");return p;
}
const GM={role:"warehouse",extra:["party-shops.html"]},opt={skip:!chromium&&"playwright not installed",timeout:60000};
test("ticked Godown Manager: every party, no Give task / Check / Send back; not ticked: page does not open",opt,async()=>{
  const s=await serve(),b=await chromium.launch(),out=process.env.SHOTS;
  try{
    for(const [name,vp] of [["phone",{width:390,height:844}],["web",{width:1280,height:800}]]){
      const p=await open(b,s,GM,vp,out?2:1);await p.waitForSelector(".ps-row");
      assert.equal(await p.locator(".ps-row").count(),6);assert.equal(await p.locator(".ps-group").count(),3,"grouped by salesman");
      assert.ok(await p.locator("#sm").isVisible());assert.ok(!await p.locator("#progCard").isVisible());
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"no sideways scroll");
      if(out)await p.screenshot({path:out+"/1-list-"+name+".png"});
      await p.locator('[data-tab="saved"]').click();assert.equal(await p.locator(".ps-shop").count(),2);
      assert.equal(await p.locator("[data-check],[data-sback]").count(),0);
      await p.locator('[data-tab="pending"]').click();await p.locator("[data-open]").first().click();
      await p.waitForSelector("#pin:not([disabled])");assert.ok(await p.locator("#shoot").isVisible());
      if(out&&name==="phone")await p.screenshot({path:out+"/2-at-shop-phone.png"});
      await p.context().close();
    }
    const d=await open(b,s,{role:"driver",extra:["party-shops.html"]},{width:390,height:844},out?2:1);await d.waitForSelector(".ps-row");
    assert.equal(await d.locator(".ps-row").count(),6,"a ticked driver");assert.equal(await d.locator("[data-pick],[data-unpick]").count(),0);assert.ok(!await d.locator("#progCard").isVisible());
    if(out)await d.screenshot({path:out+"/driver-list-phone.png"});
    await d.locator(".erp-burger").click();await d.locator(".erp-side").getByText("Sales",{exact:true}).click();
    await d.locator('.erp-side a[href="party-shops.html"]').waitFor({state:"visible",timeout:3000});   // in the driver's menu
    const dn=await open(b,s,{role:"driver",extra:[]},{width:390,height:844});await dn.waitForURL(/dashboard|driver-trip/);
    const h=await open(b,s,{role:"manager",extra:[]},{width:1280,height:800});await h.waitForSelector("[data-check]");
    assert.ok(await h.locator("#give").isVisible());assert.equal(await h.locator("[data-sback]").count(),1);
    const n=await open(b,s,{role:"warehouse",extra:[]},{width:1280,height:800});await n.waitForURL(/dashboard/);
  }finally{await b.close();s.close()}
});
