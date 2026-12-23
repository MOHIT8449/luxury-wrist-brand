// Saved shops: only the photos near the screen are asked for and downloaded, the rest when the person scrolls (23 Dec 2026).
import test from "node:test";import assert from "node:assert/strict";
import {chromium,serve} from "../sku-price-scheme/harness.mjs";
const N=60,PNG=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==","base64");
function fake(n){
  const saved=Array.from({length:n},(_,i)=>({id:"s"+i,party:"SHOP "+i,code:"C"+i,status:"CONFIRMED",done:true,today:false,by:"TEST",at:"2026-12-20T05:00:00Z",shop_photo:"p/"+i+".jpg",lat:21.1,lng:72.8}));
  window.__sign=[];
  const chain=v=>{const o={then:(a,b)=>Promise.resolve(v).then(a,b)};for(const k of ["select","eq","in","order","limit","is","or","gte","lte","gt","lt","neq","not","range","maybeSingle","single","insert","update","upsert","abortSignal"])o[k]=()=>o;return o};
  const me={id:"u1",full_name:"TEST ADMIN",role:"admin",active:true},ch={on:()=>ch,subscribe:()=>ch,unsubscribe(){}};
  const url=p=>location.origin+"/pod/"+p;
  const st={createSignedUrl:async p=>{window.__sign.push(1);return {data:{signedUrl:url(p)}}},createSignedUrls:async L=>{window.__sign.push(L.length);return {data:L.map(p=>({path:p,signedUrl:url(p)}))}}};
  window.supabase={createClient:()=>({from:t=>t==="user_profiles"?{...chain({data:[me]}),select:()=>{const o=chain({data:me});return o}}:chain({data:[]}),
    rpc:f=>chain({data:f==="lwb_party_shop_saved"?saved:f==="lwb_party_shop_progress"?[{person_id:"u1",person_name:"A",total:n,pending:0,done_today:0}]:f==="lwb_party_shop_pending"||f==="lwb_party_shop_pickup"?[]:null}),
    channel:()=>ch,removeChannel(){},storage:{from:()=>st},auth:{getSession:async()=>({data:{session:{user:{id:"u1"},access_token:"x",expires_at:4e9}}}),getUser:async()=>({data:{user:{id:"u1"}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signOut:async()=>({})}})};
}
test("photos load as the list is scrolled, links in one call",{skip:!chromium&&"playwright not installed",timeout:60000},async()=>{
  const s=await serve(),b=await chromium.launch();
  try{
    const c=await b.newContext({viewport:{width:390,height:780}}),p=await c.newPage(),errs=[],got=new Set();p.on("pageerror",e=>errs.push(e.message));
    await c.route("**/*",r=>{const u=r.request().url();
      if(u.includes("/vendor/supabase-js"))return r.fulfill({contentType:"text/javascript",body:"("+fake+")("+N+")"});
      if(u.includes("/pod/")){got.add(u);return r.fulfill({contentType:"image/png",body:PNG})}
      return u.startsWith(s.url)?r.continue():r.abort()});
    await p.goto(s.url+"/party-shops.html#saved");
    await p.waitForSelector(".ps-shop");await p.waitForTimeout(1200);
    assert.equal(await p.locator(".ps-shop").count(),N);
    const first=got.size,sign=await p.evaluate(()=>window.__sign.slice());
    assert.ok(first>=2&&first<=20,"first screen photos: "+first);
    assert.ok(sign.length<=2&&sign.reduce((a,x)=>a+x,0)===first,"links asked: "+sign);
    for(let i=0;i<40;i++){await p.mouse.wheel(0,700);await p.waitForTimeout(80)}
    await p.waitForTimeout(400);assert.equal(got.size,N,"every photo comes after scrolling");
    assert.equal(await p.locator('.ps-pic[style*="background-image"]').count(),N);assert.deepEqual(errs,[]);
    console.log("photos on opening:",first,"of",N,"| link calls:",sign.length);
  }finally{await b.close();s.close()}
});
