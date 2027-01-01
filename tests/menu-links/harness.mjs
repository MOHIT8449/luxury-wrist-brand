// The real pages on a phone-size screen, with a pretend database. Nothing leaves this computer.
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const ROOT=new URL('../../',import.meta.url);
const TYPE={html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',svg:'image/svg+xml',webmanifest:'application/json'};
export const UID='11111111-1111-4111-8111-111111111111';
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
export async function start(){
  const srv=http.createServer(async(q,r)=>{
    let p=decodeURIComponent(new URL(q.url,'http://x').pathname).slice(1)||'index.html';
    try{const b=await readFile(new URL(p,ROOT));r.writeHead(200,{'content-type':TYPE[p.split('.').pop()]||'application/octet-stream'});r.end(b)}
    catch(e){r.writeHead(404);r.end('not found')}
  });
  await new Promise(ok=>srv.listen(0,'127.0.0.1',ok));
  const browser=await chromium.launch();
  return {base:'http://127.0.0.1:'+srv.address().port+'/',browser,stop:async()=>{await browser.close();srv.close()}};
}
// db(path, url) may answer a call itself: {status, body, abort, wait}
export async function open(S,role,db){
  const ctx=await S.browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:+process.env.DSF||1,serviceWorkers:'block'});
  const exp=Math.floor(Date.now()/1000)+3600,user={id:UID,email:'test@example.com',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}};
  const token={access_token:b64({alg:'HS256'})+'.'+b64({sub:UID,exp,aal:'aal1',session_id:UID,role:'authenticated'})+'.c2ln',refresh_token:'r',token_type:'bearer',expires_in:3600,expires_at:exp,user};
  const log=[];
  await ctx.route('**/*',async route=>{
    const q=route.request(),u=new URL(q.url());
    if(u.href.startsWith(S.base))return route.continue();
    if(!u.hostname.endsWith('.supabase.co'))return route.abort();
    const h={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*','content-type':'application/json'};
    if(q.method()==='OPTIONS')return route.fulfill({status:200,headers:h});
    const p=u.pathname.replace(/^\/(rest|auth|functions)\/v1\//,'');log.push(p);
    const x=db&&await db(p,u);
    if(x&&x.wait)await new Promise(r=>setTimeout(r,x.wait));
    if(x&&x.abort)return route.abort().catch(()=>{});
    let body=x&&'body' in x?x.body:p==='user'?user:p==='user_profiles'?{id:UID,full_name:'TEST USER',role,active:true}:p==='rpc/lwb_login_otp_ok'?true:p==='rpc/lwb_punch_status'?{ok:true}:p.startsWith('rpc/')?null:[];
    if(p==='lwb_user_page_access'&&!(x&&'body' in x))body=/object/.test(q.headers().accept||'')?{hidden:[],extra:[]}:[{hidden:[],extra:[]}];
    if(p==='user_profiles'&&body&&!Array.isArray(body)&&!/object/.test(q.headers().accept||''))body=[body];
    return route.fulfill({status:x&&x.status||200,headers:h,body:JSON.stringify(body)}).catch(()=>{});
  });
  await ctx.addInitScript(t=>{
    if(!localStorage.getItem('__seed')){localStorage.setItem('__seed','1');localStorage.setItem('sb-qstgwhbgbznxemajtave-auth-token',t)}
    // iPhone (WebKit): the moment a page starts to leave, its running calls fail with "Load failed".
    const f=window.fetch.bind(window),run=new Set();
    window.fetch=(...a)=>new Promise((ok,bad)=>{run.add(bad);f(...a).then(ok,bad).finally(()=>run.delete(bad))});
    navigation.addEventListener('navigate',e=>{if(e.hashChange||e.destination.sameDocument)return;const l=[...run];run.clear();setTimeout(()=>l.forEach(b=>b(new TypeError('Load failed'))),0)});
  },JSON.stringify(token));
  const page=await ctx.newPage(),trail=[];
  page.on('framenavigated',f=>{if(f===page.mainFrame())trail.push(f.url().replace(S.base,''))});
  return {ctx,page,trail,log,signedIn:()=>page.evaluate(()=>!!localStorage.getItem('sb-qstgwhbgbznxemajtave-auth-token'))};
}
