import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';

// The app opens login.html?forgot= / ?first= in the browser. A browser still signed in must show that form,
// not jump to the ERP (Mohit, 28 Dec 2026). SHOTS=<folder> saves pictures. No live database: Supabase is faked.
const {chromium}=createRequire(import.meta.url)('playwright');
const SITE='https://luxurywristbrand.com',UID='00000000-0000-4000-8000-000000000001';
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const user={id:UID,aud:'authenticated',role:'authenticated',email:'a@example.com',factors:[]};
const exp=Math.floor(Date.now()/1000)+36000;
const session={access_token:b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:UID,exp,aal:'aal1',amr:[],role:'authenticated'})+'.c2ln',refresh_token:'r',token_type:'bearer',expires_in:36000,expires_at:exp,user};
const TYPE={html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',svg:'image/svg+xml',png:'image/png',webp:'image/webp',jpg:'image/jpeg',woff2:'font/woff2'};
let browser;
before(async()=>{browser=await chromium.launch()});
after(async()=>{await browser.close()});

async function open(query,signedIn=true,size={width:390,height:844}){
  const ctx=await browser.newContext({viewport:size,deviceScaleFactor:2,serviceWorkers:'block'});
  const page=await ctx.newPage(),logouts=[];
  await ctx.route('**/*',async r=>{
    const u=new URL(r.request().url()),json=o=>r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'},body:JSON.stringify(o)});
    if(u.hostname.endsWith('supabase.co')){
      if(u.pathname.endsWith('/logout'))logouts.push(u.href);
      if(u.pathname.endsWith('/user'))return json(user);
      if(u.pathname.endsWith('/user_profiles'))return json({id:UID,role:'sales',active:true,full_name:'Test',mobile:'9000000001'});
      if(u.pathname.endsWith('/lwb_login_otp_ok'))return json(true);
      return json(null);
    }
    if(u.origin!==SITE)return r.abort();
    if(u.pathname==='/dashboard.html')return r.fulfill({contentType:'text/html',body:'<h1>ERP</h1>'});
    try{const f=u.pathname.slice(1);await r.fulfill({contentType:TYPE[f.split('.').pop()]||'text/plain',body:await readFile(new URL('../../'+f,import.meta.url))});}
    catch(e){await r.fulfill({status:404,body:''})}
  });
  await ctx.addInitScript(([s,on])=>{if(on&&!localStorage.getItem('seeded')){localStorage.setItem('seeded','1');localStorage.setItem('sb-qstgwhbgbznxemajtave-auth-token',JSON.stringify(s));}},[session,signedIn]);
  await page.goto(SITE+'/login.html'+query);
  return {page,logouts,ctx};
}
const shot=async(page,name)=>{if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/'+name+'.png'})};

for(const [query,form] of [['?forgot=','#fpForm'],['?first=','#acForm']])test('signed-in browser: '+query+' shows its form, Back keeps the login',async()=>{
  const {page,logouts,ctx}=await open(query);
  await page.waitForTimeout(1500);
  assert.match(page.url(),/login\.html/);
  assert.ok(await page.locator(form).isVisible());
  await shot(page,'phone-'+form.slice(1));
  await page.locator(form+' button.secondary').click();
  await page.waitForURL('**/dashboard.html',{timeout:8000});
  assert.equal(logouts.length,0);
  await ctx.close();
});
for(const query of ['','?first=9000000001'])test('signed-in browser: login.html'+query+' still opens the ERP',async()=>{
  const {page,ctx}=await open(query);
  await page.waitForURL('**/dashboard.html',{timeout:8000});
  await ctx.close();
});
test('not signed in: ?forgot= shows the form on web too, plain page shows the login form',async()=>{
  const a=await open('?forgot=',false,{width:1280,height:800});
  assert.ok(await a.page.locator('#fpForm').isVisible());
  await shot(a.page,'web-fpForm');await a.ctx.close();
  const b=await open('',false);
  await b.page.locator('#loginForm').waitFor();await b.ctx.close();
});
test('the app sends ?forgot= and ?first=, and an empty password has its own message',async()=>{
  const j=await readFile(new URL('../../android/app/src/main/java/com/luxurywristbrand/erp/DriverTrackingActivity.java',import.meta.url),'utf8');
  assert.match(j,/R\.id\.forgot\)\.setOnClickListener\(v->web\("login\.html\?forgot="\)\)/);
  assert.match(j,/R\.id\.first_time\)\.setOnClickListener\(v->web\("login\.html\?first="\)\)/);
  assert.match(j,/if\(p\.isEmpty\(\)\)\{loginError\("Password is empty/);
});
