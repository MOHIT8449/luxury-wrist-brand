import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';

// CAPTCHA on Sign In (Mohit, 1 Jan 2027). Cloudflare and Supabase are faked; no live login. SHOTS=<folder> saves pictures.
const {chromium}=createRequire(import.meta.url)('playwright');
const SITE='https://luxurywristbrand.com',UID='00000000-0000-4000-8000-000000000001';
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const user={id:UID,aud:'authenticated',role:'authenticated',email:'a@example.com',factors:[]};
const exp=Math.floor(Date.now()/1000)+36000;
const session={access_token:b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:UID,exp,aal:'aal1',amr:[],role:'authenticated'})+'.c2ln',refresh_token:'r',token_type:'bearer',expires_in:36000,expires_at:exp,user};
const TYPE={html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml',png:'image/png',webp:'image/webp',jpg:'image/jpeg',woff2:'font/woff2'};
// mode: ok = solved by itself, tick = a click is needed, error = Cloudflare fails, blocked = script does not load
const fake=mode=>`(()=>{let n=0;const all={};const go=id=>{const o=all[id];
  o.box.innerHTML='<div style="height:65px;border:1px solid #ccc;background:#fafafa;box-sizing:border-box;padding:20px">'+(${JSON.stringify(mode)}==='tick'?'<label><input type="checkbox" id="tick" style="width:auto"> Verify you are human</label>':'Success!')+'</div>';
  if(${JSON.stringify(mode)}==='ok')setTimeout(()=>o.opt.callback('tok'+(++n)),50);
  if(${JSON.stringify(mode)}==='error')setTimeout(()=>o.opt['error-callback']('600010'),50);
  if(${JSON.stringify(mode)}==='tick'){o.opt['before-interactive-callback']();o.box.querySelector('#tick').onclick=()=>{o.opt['after-interactive-callback']();o.opt.callback('tok'+(++n))}}};
  window.turnstile={render(box,opt){const id='w'+Object.keys(all).length;all[id]={box,opt};window.capOpt=opt;go(id);return id},reset(id){window.resets=(window.resets||0)+1;go(id)},remove(){}}})()`;
let browser;
before(async()=>{browser=await chromium.launch()});
after(async()=>{await browser.close()});
async function open(mode,{right=true,signedIn=false,size={width:390,height:844}}={}){
  const ctx=await browser.newContext({viewport:size,deviceScaleFactor:2,serviceWorkers:'block'});
  const page=await ctx.newPage(),logins=[],cf=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
  await ctx.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),H={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
    const json=(o,status=200)=>r.fulfill({status,contentType:'application/json',headers:H,body:JSON.stringify(o)});
    if(u.hostname==='challenges.cloudflare.com'){cf.push(u.href);return mode==='blocked'?r.abort():r.fulfill({contentType:'text/javascript',body:fake(mode)})}
    if(u.hostname.endsWith('supabase.co')){
      if(q.method()==='OPTIONS')return json({});
      if(u.pathname.endsWith('/token')){logins.push(q.postDataJSON());return right?json(session):json({error_code:'invalid_credentials',msg:'Invalid login credentials'},400)}
      if(u.pathname.endsWith('/user'))return json(user);
      if(u.pathname.endsWith('/user_profiles'))return json({id:UID,role:'sales',active:true,full_name:'Test',mobile:'9000000001'});
      if(u.pathname.endsWith('/lwb_login_otp_ok'))return json(true);
      if(u.pathname.endsWith('/lwb_login_email'))return json('a@example.com');
      return json(null);
    }
    if(u.origin!==SITE)return r.abort();
    if(u.pathname==='/dashboard.html')return r.fulfill({contentType:'text/html',body:'<h1>ERP</h1>'});
    try{const f=u.pathname.slice(1);await r.fulfill({contentType:TYPE[f.split('.').pop()]||'text/plain',body:await readFile(new URL('../../'+f,import.meta.url))})}
    catch(e){await r.fulfill({status:404,body:''})}
  });
  if(signedIn)await ctx.addInitScript(s=>localStorage.setItem('sb-qstgwhbgbznxemajtave-auth-token',JSON.stringify(s)),session);
  await page.goto(SITE+'/login.html');
  const enter=async(who='a@example.com')=>{await page.fill('#login',who);await page.fill('#password','secret1');await page.click('#loginButton')};
  return {page,ctx,logins,cf,errors,enter};
}
const meta=b=>b.gotrue_meta_security?.captcha_token;
const shot=async(page,name)=>{if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/'+name+'.png'})};

for(const [name,size] of [['phone',{width:390,height:844}],['small',{width:320,height:640}],['web',{width:1366,height:800}]])
test('box is above Sign In, no sideways scroll: '+name,async()=>{
  const {page,ctx,errors}=await open('ok',{size});
  await page.waitForFunction(()=>window.capOpt);
  const a=await page.locator('#loginCapBox').boundingBox(),b=await page.locator('#loginButton').boundingBox();
  assert.ok(a.y+a.height<=b.y);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.equal(await page.evaluate(()=>capOpt.language),'en');
  await page.waitForTimeout(300);await shot(page,name);assert.deepEqual(errors,[]);await ctx.close();
});
for(const who of ['a@example.com','9000000001'])test('token goes with the login, ERP opens: '+who,async()=>{
  const {page,ctx,logins,enter}=await open('ok');
  await enter(who);await page.waitForURL('**/dashboard.html',{timeout:8000});
  assert.equal(logins.length,1);assert.equal(meta(logins[0]),'tok1');await ctx.close();
});
test('wrong password: a fresh token for the next try',async()=>{
  const {page,ctx,logins,enter}=await open('ok',{right:false});
  await enter();await page.getByText('Invalid Email or Password.').waitFor();
  await page.waitForFunction(()=>window.resets===1);await enter();
  await page.waitForFunction(()=>window.resets===2);
  assert.deepEqual(logins.map(meta),['tok1','tok2']);await ctx.close();
});
test('a tick is needed: no login call before it, login after it',async()=>{
  const {page,ctx,logins,enter}=await open('tick');
  await enter();await page.getByText('Please tick the "Verify you are human" box').waitFor();
  assert.equal(logins.length,0);
  assert.equal(await page.inputValue('#password'),'secret1');
  await page.click('#tick');await page.click('#loginButton');
  await page.waitForURL('**/dashboard.html',{timeout:8000});
  assert.equal(meta(logins[0]),'tok1');await ctx.close();
});
for(const mode of ['error','blocked'])test('Cloudflare '+mode+': staff can still log in',async()=>{
  const {page,ctx,logins,enter}=await open(mode);
  await enter();await page.waitForURL('**/dashboard.html',{timeout:9000});
  assert.equal(logins.length,1);assert.equal(meta(logins[0]),undefined);await ctx.close();
});
test('already signed in: ERP opens and Cloudflare is not loaded',async()=>{
  const {page,ctx,cf}=await open('ok',{signedIn:true});
  await page.waitForURL('**/dashboard.html',{timeout:8000});assert.equal(cf.length,0);await ctx.close();
});
