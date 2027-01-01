import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {start,open} from './harness.mjs';

// Accounts tap went to Login and back to the Dashboard (Mohit, 1 Jan 2027). Every menu link, every role:
// the page opens by itself, never through the login page, and the login stays.
let S;before(async()=>{S=await start()});after(()=>S.stop());
const slow=p=>p==='rpc/lwb_login_otp_ok'?{wait:400}:null;
const file=u=>u.split(/[?#]/)[0];
// Pages that open another page on purpose
// Cashier: menu shows these three but the pages do not take the role (access is the owner's choice, asked 1 Jan 2027)
const ASKED={cashier:['tasks.html','complaint-box.html','keyboard-shortcuts.html']};
const MOVES={'dashboard.html':['driver-trip.html'],'party-billing.html':['accounts-dashboard.html']};

test('Admin and Accounts: tap Accounts while the last page is still loading', async()=>{
  for(const role of ['admin','accounts']){
    const {page,trail,signedIn,ctx}=await open(S,role,slow);
    await page.goto(S.base+'dashboard.html');
    await page.waitForFunction(()=>window.ERPShell&&document.querySelector('.erp-side a[href="party-billing.html"]'));
    await page.evaluate(()=>document.querySelector('.erp-side a[href="party-billing.html"]').click());
    await page.waitForURL(/accounts-dashboard/,{timeout:8000}).catch(()=>{});
    await page.waitForTimeout(1500);
    assert.equal(file(trail.at(-1)),'accounts-dashboard.html',role+': '+trail.join(' > '));
    assert.ok(!trail.some(t=>t.startsWith('login')),role+': '+trail.join(' > '));
    assert.ok(await signedIn());await ctx.close();
  }
});

for(const role of ['admin','manager','accounts','cashier','sales','warehouse','transport','driver'])
test('every menu link of '+role, async()=>{
  const {page,trail,signedIn,ctx}=await open(S,role,slow);
  await page.goto(S.base+'dashboard.html');await page.waitForFunction(()=>window.ERPShell);
  const links=await page.evaluate(r=>[...new Set(ERPShell.menuForMe(r).flatMap(g=>g.items.map(i=>i.h)).concat([...document.querySelectorAll('.erp-bnav a:not(.menu)')].map(a=>a.getAttribute('href'))))],role);
  const bad=[];
  for(const h of links){
    trail.length=0;
    await page.goto(S.base+h).catch(()=>{});          // a page that moves on at once interrupts goto
    await page.waitForTimeout(700);
    const end=file(trail.at(-1)||''),want=file(h);
    if(trail.some(t=>t.startsWith('login'))||(end!==want&&!(MOVES[want]||[]).includes(end)))bad.push(h+': '+trail.join(' > '));
    if(!await signedIn().catch(()=>true)){bad.push(h+': logged out');break}
  }
  await ctx.close();
  console.log(role,links.length,'links');
  assert.deepEqual(bad.filter(b=>!(ASKED[role]||[]).includes(b.split(':')[0])),[]);
});

test('tap another page while Transport / Dashboard / Returns is still opening: the tapped page opens', async()=>{
  for(const from of ['driver-returns.html','dashboard.html','listings.html','transport-allocation.html']){
    const {page,trail,signedIn,ctx}=await open(S,'admin',p=>p==='user'||p==='user_profiles'?{wait:1200}:null);
    await page.goto(S.base+from,{waitUntil:'domcontentloaded'});await page.waitForTimeout(250);
    // tap while the page is still asking who is logged in
    await page.evaluate(()=>{const a=document.createElement('a');a.href='approvals.html';document.body.appendChild(a);a.click()});
    await page.waitForTimeout(3000);
    assert.equal(file(trail.at(-1)),'approvals.html',trail.join(' > '));
    assert.ok(!trail.some(t=>t.startsWith('login')),trail.join(' > '));
    assert.ok(await signedIn());await ctx.close();
  }
});
test('weak net: the login page never logs out, tries again and opens the page asked for', async()=>{
  let n=0;
  const {page,trail,signedIn,ctx}=await open(S,'admin',p=>p==='user'&&++n<3?{abort:true}:null);
  await page.goto(S.base+'approvals.html');await page.evaluate(()=>{setTimeout(()=>location.replace('login.html'),50)});await page.waitForURL(/login/);
  await page.waitForURL(/approvals/,{timeout:15000});
  assert.ok(await signedIn());assert.ok(n>=3);await ctx.close();
});
test('a real "OTP not done" still goes to Login and stays there', async()=>{
  const {page,trail,ctx}=await open(S,'admin',p=>p==='rpc/lwb_login_otp_ok'||p==='rpc/lwb_login_otp_today'?{body:false}:p==='login-whatsapp-otp'?{body:{sent:true,to:'x',wait:30}}:null);
  await page.goto(S.base+'approvals.html');await page.waitForURL(/login/,{timeout:8000});
  await page.waitForSelector('#waForm:not([hidden])');
  await page.waitForTimeout(1500);assert.match(trail.at(-1),/^login/);await ctx.close();
});
test('a page that always sends to Login does not go round and round', async()=>{
  const {page,trail,ctx}=await open(S,'admin');
  await page.route('**/approvals.html',r=>r.fulfill({contentType:'text/html',body:'<script>location.replace("login.html")</script>'}));
  await page.goto(S.base+'approvals.html').catch(()=>{});await page.waitForURL(/dashboard/,{timeout:10000});
  assert.ok(trail.filter(t=>t.startsWith('approvals')).length<=2,trail.join(' > '));await ctx.close();
});

test('Accounts: every module and tab opens its own view', async()=>{
  const {page,trail,ctx}=await open(S,'admin');
  const want={bill:['make','made','due','pay','ret','chg','grp','gst','bt'],cash:['home','book','stages','deps','cheques','verify','sum','close','staff','veh','setup','cdiff','dmg','dup']};
  const bad=[];
  for(const [half,f] of [['bill','party-billing.html'],['cash','accounts-dashboard.html']])for(const t of want[half]){
    await page.goto(S.base+f+'?tab='+t);await page.waitForTimeout(400);
    const end=trail.at(-1)||'';if(file(end)!==f)bad.push(t+' > '+end);
  }
  // the tiles and tab buttons of both halves, tapped
  for(const t of ['bill?tab=make','bill?tab=due','cash?tab=book','cash?tab=verify']){
    const at=S.base+(t.startsWith('bill')?'party-billing.html':'accounts-dashboard.html')+t.slice(4);
    await page.goto(at);await page.waitForSelector('#hubTabs button[data-t],#hubTabs [data-hub-t]',{state:'attached',timeout:8000});
    const sel=await page.evaluate(()=>document.querySelector('#hubTabs button[data-t]')?'data-t':'data-hub-t');
    const tabs=await page.evaluate(s=>[...document.querySelectorAll('#hubTabs ['+s+']')].map(b=>b.getAttribute(s)),sel);
    for(const x of tabs){
      if(x==='books'||x==='led')continue;
      await page.goto(at);await page.waitForSelector('#hubTabs ['+sel+'="'+x+'"]',{state:'attached'});
      await page.evaluate(([s,x])=>document.querySelector('#hubTabs ['+s+'="'+x+'"]').click(),[sel,x]);await page.waitForTimeout(600);
      const end=file(trail.at(-1)||''),f=want.bill.includes(x)?'party-billing.html':'accounts-dashboard.html';
      if(end!==f)bad.push(t+' tap '+x+' > '+trail.at(-1));
    }
  }
  await ctx.close();assert.deepEqual(bad,[]);
});
test('every link written in the pages has a page', async()=>{
  const fs=await import('node:fs'),root=new URL('../../',import.meta.url);
  const all=fs.readdirSync(root).filter(f=>/\.(html|js)$/.test(f)),miss=new Set();
  for(const f of all){const s=fs.readFileSync(new URL(f,root),'utf8');
    for(const m of s.matchAll(/(?:href=\\?["']|location\.(?:href\s*=|replace\(|assign\()\s*["'`]|\b(?:h|page|href):["'])\/?([a-z0-9-]+\.html)\b/g))if(!fs.existsSync(new URL(m[1],root)))miss.add(f+' > '+m[1])}
  assert.deepEqual([...miss],[]);
});
