// whats-new.json rules + lwb_whats_new_setup.sql (PGlite, no live database).
// Run: npm install && node --test (from this folder).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const ROLES=new Set(['*','admin','manager','accounts','cashier','sales','warehouse','transport','driver']);
const j=JSON.parse(await readFile(new URL('../../whats-new.json',import.meta.url),'utf8'));

test('whats-new.json: every entry has id, date, roles, EN + HI text',()=>{
  assert.ok(Array.isArray(j.items)&&j.items.length>0);
  const ids=new Set();
  for(const i of j.items){
    assert.ok(Number.isInteger(i.id)&&i.id>0,'id '+i.id);
    assert.ok(!ids.has(i.id),'duplicate id '+i.id);ids.add(i.id);
    assert.match(i.date,/^\d{4}-\d{2}-\d{2}$/,'date of '+i.id);
    assert.ok(Array.isArray(i.roles)&&i.roles.length&&i.roles.every(r=>ROLES.has(r)),'roles of '+i.id+': '+i.roles);
    if(i.page)assert.match(i.page,/^[a-z0-9-]+\.html(#[\w-]*)?$/,'page of '+i.id);
    for(const L of ['en','hi']){
      assert.ok(i[L]&&i[L].t&&i[L].t.trim()&&i[L].d&&i[L].d.trim(),L+' text of '+i.id);
      assert.ok(i[L].t.length<=90&&i[L].d.length<=320,L+' text of '+i.id+' too long');
    }
    assert.match(i.hi.t+i.hi.d,/[ऀ-ॿ]/,'hi text of '+i.id+' is in Hindi');
  }
});
test('whats-new.json: newest on top, ids go down by date',()=>{
  for(let k=1;k<j.items.length;k++){
    assert.ok(j.items[k-1].id>j.items[k].id,'entry '+j.items[k-1].id+' must be above '+j.items[k].id);
    assert.ok(j.items[k-1].date>=j.items[k].date,'date order at '+j.items[k-1].id);
  }
});

let PGlite;try{({PGlite}=await import('@electric-sql/pglite'))}catch(e){}
test('seen number per login: own row only, never goes back',{skip:!PGlite&&'pglite not installed'},async()=>{
  const db=new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    GRANT USAGE ON SCHEMA public, auth TO authenticated;`);
  const sql=await readFile(new URL('../../lwb_whats_new_setup.sql',import.meta.url),'utf8');
  await db.exec(sql);await db.exec(sql); // safe to run again
  const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002';
  const as=async(u,q,a=[])=>{await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);await db.exec('SET ROLE authenticated');try{return (await db.query(q,a)).rows}finally{await db.exec('RESET ROLE')}};
  assert.equal((await as(A,'select lwb_whats_new_last() v'))[0].v,0);
  assert.equal((await as(A,'select lwb_whats_new_mark(12) v'))[0].v,12);
  assert.equal((await as(A,'select lwb_whats_new_mark(5) v'))[0].v,12,'old tab cannot move it back');
  assert.equal((await as(A,'select lwb_whats_new_last() v'))[0].v,12);
  assert.equal((await as(B,'select lwb_whats_new_last() v'))[0].v,0,'other login has its own number');
  assert.equal((await as(B,'select count(*)::int n from lwb_whats_new_seen'))[0].n,0,'cannot read another login row');
  await assert.rejects(as(B,"insert into lwb_whats_new_seen(user_id,last_id) values($1,99)",[B]),'no direct write');
  await assert.rejects(as('', 'select lwb_whats_new_mark(1)'),/Login needed/);
});

// Panel in a real browser (playwright), served over http so fetch works.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {extname,join} from 'node:path';
const require=createRequire(import.meta.url);
let chromium;try{({chromium}=require('playwright'))}catch(e){}
const root=fileURLToPath(new URL('../../',import.meta.url));
const shots=process.env.WN_SHOTS||'';
test('panel: role filter, numbered, EN / HI, OK saves the top id',{skip:!chromium&&'playwright not installed'},async()=>{
  const srv=createServer(async(q,s)=>{try{const p=decodeURIComponent(new URL(q.url,'http://x').pathname);const b=await readFile(join(root,p));
    s.writeHead(200,{'content-type':{'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json'}[extname(p)]||'application/octet-stream'});s.end(b)}catch(e){s.writeHead(404);s.end()}});
  await new Promise(r=>srv.listen(0,r));const base='http://127.0.0.1:'+srv.address().port+'/tests/whats-new/fixture.html';
  const b=await chromium.launch();
  const shot=async(p,n)=>{if(shots)await p.screenshot({path:join(shots,n)})};
  const page=async(qs,vp={width:1366,height:768})=>{const ph=vp.width<500;const p=await b.newPage({viewport:vp,deviceScaleFactor:ph?2:1,isMobile:ph,hasTouch:ph});
    await p.route(/supabase\.co/,r=>r.abort());await p.goto(base+'?'+qs);await p.waitForSelector('.lwb-wn',{timeout:5000});return p};
  try{
    const rows=j.items;
    // The panel shows the newest 40 entries for the role (whats-new.js MAX_ROWS).
    const cap=n=>Math.min(n,40);
    // Accounts: only entries for accounts or everyone, numbered 1, 2, 3 …
    let p=await page('role=accounts&name=VISHAL&lang=hi');
    const want=cap(rows.filter(i=>i.roles.includes('*')||i.roles.includes('accounts')).length);
    assert.equal(await p.locator('.lwb-wn-it').count(),want);
    assert.equal(await p.locator('.lwb-wn-no').first().textContent(),'1');
    assert.match(await p.locator('.lwb-wn-hd').textContent(),/क्या नया है/);
    assert.equal((await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)),true,'no sideways scroll');
    await shot(p,'1-accounts-hindi-web.png');
    await p.click('.lwb-wn-lang button[data-l=en]');
    assert.match(await p.locator('.lwb-wn-hd').textContent(),/What's new/);
    await shot(p,'2-accounts-english-web.png');
    await p.click('.lwb-wn-ok');
    assert.equal(await p.$('.lwb-wn'),null,'closed after OK');
    assert.deepEqual(await p.evaluate(()=>marked),[Math.max(...rows.filter(i=>i.roles.includes('*')||i.roles.includes('accounts')).map(i=>i.id))]);
    assert.equal(await p.$('.lwb-wn-dot'),null,'red count gone');
    await p.close();
    // Admin sees every entry with role tags.
    p=await page('role=admin&name=MOHIT&lang=hi');
    assert.equal(await p.locator('.lwb-wn-it').count(),cap(rows.length));
    assert.ok(await p.locator('.lwb-wn-tag:not(.nwb)').count()>0,'role tags for admin');
    await shot(p,'3-admin-all-roles-web.png');await p.close();
    // Godown Manager on phone: bottom sheet, own entries only, no sideways scroll.
    p=await page('role=warehouse&name=SURESH&lang=hi',{width:390,height:844});
    assert.equal(await p.locator('.lwb-wn-it').count(),cap(rows.filter(i=>i.roles.includes('*')||i.roles.includes('warehouse')).length));
    assert.equal((await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)),true,'phone: no sideways scroll');
    await shot(p,'4-godown-hindi-phone.png');await p.close();
    p=await page('role=sales&name=RAMESH&lang=en',{width:390,height:844});await shot(p,'5-salesman-english-phone.png');await p.close();
    // Already seen everything: does not open by itself; ✨ button opens it with no NEW.
    const top=Math.max(...rows.map(i=>i.id));
    const q=await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
    await q.goto(base+'?role=accounts&lang=hi&seen='+top);await q.waitForTimeout(2000);
    assert.equal(await q.$('.lwb-wn'),null,'seen: no popup');
    await shot(q,'6-seen-topbar-button-phone.png');
    await q.click('.lwb-wn-btn');await q.waitForSelector('.lwb-wn');
    assert.equal(await q.locator('.lwb-wn-it.nw').count(),0);
    await shot(q,'7-open-from-button-old-updates-phone.png');
  }finally{await b.close();srv.close()}
});
