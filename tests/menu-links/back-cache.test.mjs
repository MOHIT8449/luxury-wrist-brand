// Phone Back uses the phone's stored copy of a call (Mohit, 2 Jan 2027: Back from New PO logged the salesman out and asked OTP).
// harness.mjs answers calls inside the browser, which skips that store, so this test has its own small pretend database server.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const ROOT=new URL('../../',import.meta.url),HOST='qstgwhbgbznxemajtave.supabase.co',UID='11111111-1111-4111-8111-111111111111';
const TYPE={html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',svg:'image/svg+xml'};
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const listen=s=>new Promise(ok=>s.listen(0,'127.0.0.1',()=>ok(s.address().port)));

test('New PO, then Back or the X: still logged in, no OTP',{timeout:60000},async()=>{
  const calls=[],user={id:UID,email:'test@example.com',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}};
  const api=http.createServer((q,r)=>{
    const u=new URL(q.url,'http://x'),p=u.pathname.replace(/^\/(rest|auth)\/v1\//,''),one=/pgrst\.object/.test(q.headers.accept||'');
    const h={'access-control-allow-origin':'*','access-control-allow-headers':'*, authorization, apikey, content-type, x-client-info, accept-profile, content-profile, prefer, range, x-supabase-api-version','access-control-allow-methods':'*'};
    if(q.method==='OPTIONS'){r.writeHead(200,h);return r.end()}
    calls.push(p);
    let b=p==='user'?user:p==='rpc/lwb_login_otp_ok'?true:p==='rpc/lwb_punch_status'?{ok:true}:p.startsWith('rpc/')?null:[];
    if(p==='user_profiles')b={id:UID,full_name:'TEST USER',role:'sales',active:true};
    if(p==='lwb_user_page_access')b={hidden:[],extra:[]};
    if(['user_profiles','lwb_user_page_access'].includes(p)&&!one)b=[b];
    r.writeHead(p==='logout'?204:200,{...h,'content-type':'application/json'});r.end(p==='logout'?'':JSON.stringify(b));
  });
  const apiPort=await listen(api);
  const web=http.createServer(async(q,r)=>{
    const p=decodeURIComponent(new URL(q.url,'http://x').pathname).slice(1),t=p.split('.').pop();
    try{let b=await readFile(new URL(p,ROOT));if(t==='html'||t==='js')b=b.toString().replaceAll('https://'+HOST,'http://'+HOST+':'+apiPort);
      r.writeHead(200,{'content-type':TYPE[t]||'application/octet-stream','cache-control':'no-cache'});r.end(b)}
    catch(e){r.writeHead(404);r.end()}
  });
  const base='http://127.0.0.1:'+await listen(web)+'/';
  const browser=await chromium.launch({args:['--host-resolver-rules=MAP '+HOST+' 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  try{
    const exp=Math.floor(Date.now()/1000)+3600;
    const token=JSON.stringify({access_token:b64({alg:'HS256'})+'.'+b64({sub:UID,exp,aal:'aal1',session_id:UID,role:'authenticated'})+'.c2ln',refresh_token:'r',token_type:'bearer',expires_in:3600,expires_at:exp,user});
    for(const how of ['back','x']){
      const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
      await ctx.addInitScript(t=>{if(!localStorage.getItem('__seed')){localStorage.setItem('__seed','1');localStorage.setItem('sb-qstgwhbgbznxemajtave-auth-token',t)}},token);
      const page=await ctx.newPage(),ready=()=>page.waitForFunction(()=>getComputedStyle(document.getElementById('dashboard')).display==='block',null,{timeout:10000});
      await page.goto(base+'dashboard.html');await ready();
      await page.evaluate(()=>{location.href='order-entry.html'});await page.waitForSelector('#lpSheet .lp-x',{timeout:10000});await page.waitForTimeout(1000);
      calls.length=0;
      if(how==='back')await page.goBack();else await page.click('#lpSheet .lp-x');
      await page.waitForURL(/dashboard|login/,{timeout:10000});await page.waitForTimeout(2000);
      assert.ok(!calls.includes('logout'),how+': the ERP logged the user out');
      assert.match(page.url(),/dashboard\.html$/);await ready();
      assert.ok(calls.includes('user_profiles'),how+': the profile is read fresh');
      await ctx.close();
    }
  }finally{await browser.close();web.close();api.close();web.closeAllConnections();api.closeAllConnections()}
});

test('every page that talks to the database loads fresh-read.js before its client',async()=>{
  const {readdir}=await import('node:fs/promises');
  for(const f of (await readdir(ROOT)).filter(f=>f.endsWith('.html'))){
    const s=await readFile(new URL(f,ROOT),'utf8'),lib=s.indexOf('vendor/supabase-js');if(lib<0)continue;
    const i=s.indexOf('fresh-read.js'),c=s.indexOf('createClient(');
    assert.ok(i>lib&&(c<0||i<c),f+': add fresh-read.js right after vendor/supabase-js');
  }
});
