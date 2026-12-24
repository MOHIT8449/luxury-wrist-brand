// Shop Location + Photo > Godown pickup (24 Dec 2026): Sales Head ticks parties, marks them, sees them in the tab and undoes one.
// SHOTS=<folder> also saves the phone and web screenshots (sample data).
import test from "node:test";import assert from "node:assert/strict";
import {chromium,serve} from "../sku-price-scheme/harness.mjs";
function fake(role){
  const S=[["s1","SALESMAN ONE"],["s2","SALESMAN TWO"]],P=(i,o)=>({customer_id:"c"+i,customer_code:"CUS-00"+i,customer_name:"SAMPLE STORE "+i,area:["VARACHHA","KATARGAM"][i%2],address:"Sample road "+i,mobile:i%2?"9800000000":"",need_loc:true,need_photo:true,owner_id:S[i%2][0],owner_name:S[i%2][1],...o});
  let rows=[1,2,3,4,5,6].map(i=>P(i)).sort((a,b)=>a.owner_name<b.owner_name?-1:1),pick=[P(8,{marked:false})];
  const saved=Array.from({length:320},(_,i)=>({id:"s"+i,party:"SAMPLE MART "+i,code:"D"+i,status:i<12?"WAITING":"CONFIRMED",done:true,by:"SALESMAN ONE",at:"2026-12-23T05:00:00Z",lat:21.1,lng:72.8,owner_id:"s1"}));
  window.__calls=[];
  const chain=v=>{const o={then:(a,b)=>Promise.resolve(v).then(a,b)};for(const k of ["select","eq","in","order","limit","is","or","gte","lte","gt","lt","neq","not","range","maybeSingle","single","insert","update","upsert","abortSignal"])o[k]=()=>o;return o};
  const me={id:"u1",full_name:"TEST LOGIN",role,active:true},ch={on:()=>ch,subscribe:()=>ch,unsubscribe(){}};
  const rpc=(f,a)=>{
    if(f==="lwb_party_shop_pickup_mark"){window.__calls.push(a);const from=a.p_on?rows:pick,L=from.filter(x=>a.p_ids.includes(x.customer_id));
      if(a.p_on){rows=rows.filter(x=>!L.includes(x));pick=pick.concat(L.map(x=>({...x,marked:true,marked_by:"SALES HEAD",marked_at:"2026-12-24T06:30:00Z"})))}else{pick=pick.filter(x=>!L.includes(x));rows=rows.concat(L)}
      return {data:L.length}}
    return {data:{lwb_party_shop_saved:saved,lwb_party_shop_pending:rows,lwb_party_shop_pickup:pick,lwb_party_shop_progress:S.map(([person_id,person_name])=>{const n=rows.filter(x=>x.owner_id===person_id).length;return {person_id,person_name,total:n+1,pending:n,no_loc:n,no_photo:n,to_confirm:0,done_today:0}})}[f]||null}};
  window.supabase={createClient:()=>({from:t=>chain({data:t==="user_profiles"?me:t==="lwb_user_page_access"?{hidden:[],extra:[]}:[]}),rpc:(f,a)=>chain(rpc(f,a)),
    channel:()=>ch,removeChannel(){},storage:{from:()=>({createSignedUrl:async()=>({data:null}),createSignedUrls:async()=>({data:[]})})},
    auth:{getSession:async()=>({data:{session:{user:{id:"u1"},access_token:"x",expires_at:4e9}}}),getUser:async()=>({data:{user:{id:"u1"}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signOut:async()=>({})}})};
}
async function open(b,s,role,viewport,scale=1){
  const c=await b.newContext({viewport,deviceScaleFactor:scale}),p=await c.newPage();p.errs=[];p.on("pageerror",e=>p.errs.push(e.message));
  await c.route("**/*",r=>{const u=r.request().url();
    if(u.includes("/vendor/supabase-js"))return r.fulfill({contentType:"text/javascript",body:"("+fake+")("+JSON.stringify(role)+")"});
    return u.startsWith(s.url)?r.continue():r.abort()});
  await p.goto(s.url+"/party-shops.html");await p.waitForSelector(".ps-tabs .on");await p.locator('[data-tab="pending"]').click();await p.waitForSelector(".ps-row");return p;
}
test("Sales Head ticks two parties, marks them Godown pickup and undoes one; a salesman only sees the tab",{skip:!chromium&&"playwright not installed",timeout:60000},async()=>{
  const s=await serve(),b=await chromium.launch(),out=process.env.SHOTS;
  try{
    for(const [name,vp] of [["phone",{width:390,height:844}],["web",{width:1280,height:800}]]){
      const p=await open(b,s,"manager",vp,out?2:1),shot=async n=>{if(out)await p.screenshot({path:out+"/"+n+"-"+name+".png"})};
      const tab=()=>p.locator('[data-tab="pickup"]').textContent(),fits=()=>p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
      assert.ok(!await p.locator("#selBar").isVisible());
      await p.locator('[data-pick="c1"]').check();await p.locator("#q").fill("STORE 2");await p.locator('[data-pick="c2"]').check();await p.locator("#q").fill("");
      assert.equal(await p.locator("[data-pick]:checked").count(),2,"ticks stay after a search");
      assert.match(await p.locator("#selN").textContent(),/^2 parties selected/);assert.ok(await fits(),"no sideways scroll");
      assert.ok(await p.locator("#selGo").evaluate(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}),"the button is not behind the phone menu bar");
      await p.locator("#tabs").evaluate(e=>window.scrollTo(0,e.getBoundingClientRect().top+scrollY-140));await shot("1-select");
      await p.locator("#selGo").click();await p.waitForFunction(()=>document.querySelectorAll("[data-pick]").length===4);
      assert.deepEqual(await p.evaluate(()=>window.__calls),[{p_ids:["c1","c2"],p_on:true}]);
      assert.ok(!await p.locator("#selBar").isVisible());assert.match(await tab(),/· 3$/);assert.match(await p.locator("#kpis b").first().textContent(),/^4$/);
      await p.locator('[data-tab="pickup"]').click();if(out)await p.waitForTimeout(900);assert.equal(await p.locator(".ps-row").count(),3);assert.equal(await p.locator("[data-unpick]").count(),2,"automatic party has no Undo");
      assert.ok(await fits());await shot("2-godown-pickup");
      await p.locator('[data-unpick="c1"]').click();await p.waitForFunction(()=>document.querySelectorAll(".ps-row").length===2);assert.match(await tab(),/· 2$/);
      assert.deepEqual(p.errs,[]);await p.context().close();
    }
    const m=await open(b,s,"sales",{width:390,height:844});assert.equal(await m.locator("[data-pick]").count(),0);
    await m.locator('[data-tab="pickup"]').click();assert.equal(await m.locator("[data-unpick]").count(),0);assert.equal(await m.locator(".ps-row").count(),1);
  }finally{await b.close();s.close()}
});
