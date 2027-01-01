import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {serve, REPO, NOW} from '../driver-office-ui/harness.mjs';

// Real gate-tablet.html, gate-pass.html and login.html with a small stand-in for the database that remembers what the
// tablet did (sessionStorage), so a whole day can be played. No live Supabase, no WhatsApp. SHOTS=folder saves screenshots.
const jwt = s => 'x.' + Buffer.from(JSON.stringify({session_id: s})).toString('base64url') + '.x';
const U = [['u1', 'DHRUV TRIVEDI', '1234'], ['u2', 'HARSH GAJERA', '5678'], ['u3', 'GOVIND CHAVAN', '2468'], ['u4', 'VISHAL CHOSLA', '1357'], ['u5', 'PRAKASH BHATT', null]].map(([id, name, end]) => ({id, name, end}));
const po = (n, party, veh, cases) => ({order_id: 'o' + n, order_no: 'LXY-10' + n, party, vehicle_no: veh, cases, driver: 'RAMESH', driver_mobile: '9800000001', loaded_at: '2026-12-19T05:40:00Z', bill_no: 'G-' + n, status: 'loaded'});
const wait = [po(1, 'SHREE STORE', 'GJ05AB1234', 120), po(2, 'PATEL TRADERS', 'GJ05AB1234', 80), po(3, 'KRISHNA AGENCY', 'GJ05CD5678', 60)];
const dash = {day: '2026-12-19', from: '2026-12-19', to: '2026-12-19', holder: true, purchase: [{id: 'p1', veh: 'GJ06AX1190', checked_at: null, items: []}], returns: {todo: 2, done: 1}, pallet: {out_p: 18}, cash: {ok: 1}, guest: {inside: 2},
  sales: wait.map(o => ({id: o.order_id, no: o.order_no, party: o.party, state: 'GATE', veh: o.vehicle_no, items: []}))};
const fake = (U, D, wait, start) => `(()=>{
  const U=${JSON.stringify(U)},DASH=${JSON.stringify(D)},WAIT=${JSON.stringify(wait)},LS='db',calls=window.__CALLS=[];
  const db=JSON.parse(sessionStorage.getItem(LS)||'null')||Object.assign({duty:null,pend:null,otp:null,auto:null,ask:null,open:null,pins:{},sess:null,n:0,removed:false,log:[]},${JSON.stringify(start)});
  const save=()=>sessionStorage.setItem(LS,JSON.stringify(db)),nm=id=>(U.find(u=>u.id===id)||{}).name,T0='2026-12-19T06:30:00Z',ok=d=>({data:d===undefined?null:d,error:null}),no=m=>({data:null,error:{message:m}});
  const target=()=>{const p=db.pend,h=db.duty,x=p||h;return x?{id:x.id,name:nm(x.id),end:U.find(u=>u.id===x.id).end,duty:x.n,pending:!!p,from:p?nm(h.id):null,kind:x.kind,at:'2026-12-19T04:16:00Z',by:'MOHIT',auto:db.auto===x.n}:null};
  const R={
    lwb_gate_tablet_pair:a=>a.p_code==='12345678'?{key:'k'.repeat(64)}:{error:"Wrong code. Check it on Admin's screen."},
    lwb_gate_tablet_state:()=>{if(db.removed)return {gone:true};const t=target();if(db.open&&(!db.duty||db.open.user!==db.duty.id))db.open=null;return {now:T0,target:t,people:t?null:U,otp:db.otp?{user:db.otp,until:'2026-12-19T06:35:00Z',wait:45}:null,ask:db.ask,open:db.open?{session:db.open.s,user:db.open.user,name:nm(db.open.user),locked:db.open.locked,pin:!!db.pins[db.open.user]}:null}},
    lwb_gate_tablet_lock:()=>{if(db.open)db.open.locked=true;return true},
    lwb_gate_tablet_pin:a=>{const u=db.open.user;if(!db.pins[u]){if(a.p_pin==='1234')return {error:'This PIN is too easy (like 1111 or 1234). Choose another.'};db.pins[u]=a.p_pin;return {ok:true}}if(db.pins[u]!==a.p_pin)return {error:'Wrong PIN. 4 tries left.'};db.open.locked=false;return {ok:true}},
    lwb_gate_tablet_cancel:()=>{db.pend=null;return {ok:true}},
    lwb_gate_tablet_ask:a=>{db.ask={user:a.p_user,ok:false};return {ok:true}},
    lwb_gate_tablet_admin:a=>{db.adm=db.adm||{added:false};if(a.p_do==='ADD')return {admin:true,added:false,code:'12345678',log:[]};if(a.p_do==='OPEN')db.adm.allowed=true;return {admin:true,added:true,last_seen:T0,open:db.adm.allowed?null:'DHRUV TRIVEDI',locked:false,waits:'DHRUV TRIVEDI',asked:!db.adm.allowed,allowed:!!db.adm.allowed,log:[{at:'2026-12-19T04:18:00Z',who:'DHRUV TRIVEDI',what:'OTP on WhatsApp'},{at:'2026-12-19T03:50:00Z',who:'HARSH GAJERA',what:'Opened by MOHIT, without OTP'}]}},
    lwb_gate_handover:a=>{db.pend={id:a.p_user,n:++db.n+10,kind:'HANDOVER'};if(db.open)db.open.locked=true;return 1},
    lwb_gate_board:()=>({role:db.role||'warehouse',is_holder:!db.role,can_out:!db.role,can_act:true,can_assign:!!db.role,me:'u1',holder:db.duty?{user_id:db.duty.id,name:nm(db.duty.id),since:T0,kind:'ASSIGN',by:'MOHIT'}:null,gms:U,returns:[],purchases:[],out_today:[],out_wait:WAIT,log:[]}),
    lwb_gate_dash:()=>DASH,lwb_gate_purchase_in_list:()=>({rows:[{id:1,veh:'GJ06AX1190',inv:'26-4410',at:T0,bill:false}],known:[]}),lwb_loading_qty_list:()=>[],lwb_driver_pending_list:()=>[],lwb_dtrip_live:()=>({trips:[]}),lwb_gate_bill_need:()=>({o1:'made',o2:'made',o3:'made'}),lwb_login_otp_ok:()=>true,
    lwb_gate_pallet_board:()=>({can_add:true,can_check:true,can_verify:false,trips:[],vehicles:[],wait:[],ins:db.ins||[],names:['PATEL TRADERS','SHREE STORE'],parties:[{party:'SHREE STORE',p:12,s:20,given:20,back:8,last:'2026-12-10'}]}),
    lwb_gate_pallet_in_add:a=>{db.ins=[{id:1,party:a.p.party,p:+a.p.pallets,s:+a.p.sheets,photos:a.p.photos,status:'PENDING',by:'DHRUV TRIVEDI',at:T0,vehicle_no:a.p.vehicle}];return 1},
    lwb_return_verify_list:()=>[],lwb_office_list_driver_returns:()=>[],lwb_gate_me:()=>({is_holder:true}),lwb_gate_return_driver:()=>[],
    lwb_gate_return_list:()=>db.nb||[],lwb_gate_return_add:a=>{db.nb=[{id:'r1',return_no:'GR-0044',party:a.p.party,status:'WAITING',count_by:'DHRUV TRIVEDI',count_at:T0,can_verify:false,can_edit:true,can_cancel:true,lines:[{sku_name:'SPRITE 2.25L',per:9,good:0,damage:27,gasless:0,leak:0,expiry:0,short:0,driver:27,in_master:true}]}];return {id:'r1',return_no:'GR-0044',salesman:true}},lwb_gate_photo_add:()=>1,lwb_gate_photo_list:()=>[]};
  const E=b=>{calls.push({type:'edge',...b});
    if(b.action==='send'){if(b.auto&&target()&&db.auto===target().duty)return {skip:true};if(target())db.auto=target().duty;db.otp=b.user;return {sent:true}}
    if(!b.allow&&b.code!=='246810')return {error:'Wrong OTP. Check WhatsApp and try again.'};
    if(b.allow&&!(db.ask&&db.ask.ok))return {error:'Not opened by Admin or Sales Head yet.'};
    if(b.forgot)delete db.pins[b.user];if(db.pend){db.duty=db.pend;db.pend=null}else if(!db.duty)db.duty={id:b.user,n:++db.n+10,kind:'START'};
    db.otp=db.ask=null;const s='s'+(++db.n);db.open={s,user:b.user,locked:false};return {ok:true,access_token:'x.'+btoa(JSON.stringify({session_id:s,user:b.user})).replace(/=+$/,'')+'.x',refresh_token:'r'}};
  const mk=()=>{const user=()=>db.sess?{id:db.sess.user}:null,q=t=>{let one=false;const p=new Proxy({},{get(_,k){if(k==='then')return (a,b)=>Promise.resolve(ok(t==='user_profiles'?(one?{id:db.sess&&db.sess.user,full_name:db.role?'MOHIT':nm(db.sess&&db.sess.user),role:db.role||'warehouse',active:true}:[]):t==='sku_master'?[{sku_name:'SPRITE 2.25L',pcs_per_case:9},{sku_name:'THUMS UP 750ML',pcs_per_case:24}]:one?null:[])).then(a,b);return ()=>{if(/single/i.test(k))one=true;return p}}});return p};
    return {auth:{getSession:async()=>({data:{session:db.sess?{access_token:db.sess.t,user:user()}:null},error:null}),getUser:async()=>({data:{user:user()},error:null}),setSession:async x=>{const j=JSON.parse(atob(x.access_token.split('.')[1]));db.sess={t:x.access_token,user:j.user};save();return {error:null}},signOut:async()=>{db.sess=null;save();return {error:null}},
        onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:'aal1'},error:null})}},
      from:q,rpc:(n,a)=>{calls.push({type:'rpc',name:n,params:a});const f=R[n];const p=Promise.resolve(window.__OFF?no('Failed to fetch'):ok(f?f(a||{}):null));save();return Object.assign(p,{single:()=>p})},
      functions:{invoke:async(n,o)=>{const d=E(o.body);save();return {data:d,error:null}}},
      storage:{from:()=>({upload:async()=>({error:window.__UPFAIL?{message:'no internet'}:null}),createSignedUrls:async l=>({data:l.map(x=>({path:x,signedUrl:'app-icon-192.png'}))}),createSignedUrl:async()=>({data:null})})},channel:()=>{const c={on:()=>c,subscribe:()=>c,unsubscribe(){}};return c},removeChannel(){},removeAllChannels(){}}};
  window.supabase={createClient:mk};window.__DB=f=>{f(db);save()};
})();`;
let srv, b, cam;
before(async () => { srv = await serve(REPO); const exe = process.env.CHROMIUM ? {executablePath: process.env.CHROMIUM} : {}; b = await chromium.launch(exe); cam = await chromium.launch({...exe, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']}); if (process.env.SHOTS) await mkdir(process.env.SHOTS, {recursive: true}); });
after(async () => { await b?.close(); await cam?.close(); srv?.close(); });
async function open(page, start = {}, {w = 1280, h = 800, tablet = true, cam: live = false} = {}) {
  const ctx = await (live ? cam : b).newContext({viewport: {width: w, height: h}, deviceScaleFactor: process.env.SHOTS ? 2 : 1});
  if (tablet) await ctx.addInitScript(() => { if (!sessionStorage.getItem('seen')) { sessionStorage.setItem('seen', '1'); localStorage.setItem('lwbk-tip', '1'); localStorage.setItem('lwbTablet', JSON.stringify({key: 'k'.repeat(64)})); } });
  await ctx.route('**/*', async r => {
    const u = new URL(r.request().url());
    if (u.hostname !== '127.0.0.1') return r.abort();
    if (u.pathname.startsWith('/vendor/supabase-js')) return r.fulfill({contentType: 'text/javascript', body: fake(U, dash, wait, start)});
    return r.continue();
  });
  const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message));
  await p.clock.install({time: NOW});
  await p.goto(srv.base + page); await p.waitForTimeout(500);
  return {p, ctx, errors};
}
const shot = (p, n) => process.env.SHOTS ? p.screenshot({path: `${process.env.SHOTS}/${n}.png`}) : null;
const type = async (p, s) => { for (const c of s) await p.click(`.pad [data-k="${c}"]`); await p.waitForTimeout(250); };
const txt = (p, s = '#box') => p.locator(s).innerText().then(t => t.replace(/\s+/g, ' '));
const edge = p => p.evaluate(() => window.__CALLS.filter(c => c.type === 'edge').map(({type, key, ...c}) => c));
const fits = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const D1 = {duty: {id: 'u1', n: 5, kind: 'ASSIGN'}};

test('a day on the tablet: OTP by itself, PIN, Home, lock, handover to the next person', async () => {
  const {p, ctx, errors} = await open('gate-tablet.html', D1);
  assert.match(await txt(p), /Gate Pass today DHRUV TRIVEDI Given by MOHIT at 9:46 AM. OTP sent to WhatsApp ••••1234/);
  assert.deepEqual(await edge(p), [{action: 'send', user: 'u1', auto: true}]);
  assert.equal(await p.locator('#send').isDisabled(), true); await shot(p, '1-otp');
  await p.clock.runFor(12000); assert.equal((await edge(p)).length, 1, 'not sent again by itself');
  await type(p, '111111'); assert.match(await txt(p), /Wrong OTP/);
  await type(p, '246810'); assert.match(await txt(p), /Choose a 4-digit PIN/); await shot(p, '2-choose-pin');
  await type(p, '1234'); await type(p, '1234'); assert.match(await txt(p), /too easy/);
  await type(p, '2580'); assert.match(await txt(p), /Enter the PIN again/); await type(p, '2580');
  await p.waitForSelector('#home .gd-b'); await p.waitForTimeout(200);
  const t = await txt(p, '#home'); assert.match(t, /DHRUV TRIVEDI Gate Pass today · since 9:46 AM Hand over Lock/); assert.match(t, /Pending out for delivery 2 vehicles · 3 PO at the gate 2/); assert.match(t, /Add purchase/);
  assert.deepEqual(await p.locator('#home a').evaluateAll(l => [...new Set(l.map(a => a.getAttribute('href').split('?')[0]))]), ['gate-pass.html'], 'only gate work'); assert.ok(await fits(p)); await shot(p, '3-home');
  await p.click('.gt-bar .k'); await p.waitForTimeout(200); assert.match(await txt(p), /Tablet locked DHRUV TRIVEDI/); await shot(p, '4-locked');
  await type(p, '9999'); assert.match(await txt(p), /Wrong PIN/); await type(p, '2580'); await p.waitForSelector('#home .gd-b');
  await p.click('.gt-bar .h'); await p.waitForSelector('.gt-dlg [data-u]'); assert.equal(await p.locator('.gt-dlg [data-u]').count(), 4); await shot(p, '5-handover');
  await p.click('.gt-dlg [data-u=u2]'); await p.waitForTimeout(300);
  assert.match(await txt(p), /Taking Gate Pass now HARSH GAJERA From DHRUV TRIVEDI, who stays on duty until this OTP is entered. OTP sent to WhatsApp ••••5678/); await shot(p, '6-next-otp');
  await p.click('[data-a=cancel]'); await p.waitForTimeout(300); assert.match(await txt(p), /Tablet locked DHRUV/);
  await type(p, '2580'); await p.click('.gt-bar .h'); await p.click('.gt-dlg [data-u=u2]'); await p.waitForTimeout(300); await type(p, '246810'); assert.match(await txt(p), /HARSH GAJERA Choose a 4-digit PIN/);
  assert.deepEqual(errors, []); await ctx.close();
});
test('nobody assigned: he taps his name; no OTP: Admin opens it', async () => {
  const {p, ctx, errors} = await open('gate-tablet.html');
  assert.match(await txt(p), /Who has Gate Pass today\?.*PRAKASH BHATT No mobile saved/); assert.deepEqual(await edge(p), []); await shot(p, '7-pick');
  await p.click('[data-who=u3]'); await p.waitForTimeout(200); assert.deepEqual(await edge(p), [{action: 'send', user: 'u3', auto: false}]);
  await p.click('[data-a=help]'); await p.click('[data-a=ask]'); await p.waitForTimeout(200); assert.match(await txt(p), /Asked. Waiting/); await shot(p, '8-no-otp');
  await p.evaluate(() => __DB(d => { d.ask.ok = true; })); await p.clock.runFor(6000); await p.waitForTimeout(200);
  assert.match(await txt(p), /GOVIND CHAVAN Choose a 4-digit PIN/); assert.equal((await edge(p)).at(-1).allow, true); assert.deepEqual(errors, []); await ctx.close();
});
test('15 minutes without a touch locks; duty given to another closes it; no internet says so', async () => {
  const {p, ctx} = await open('gate-tablet.html', {...D1, pins: {u1: '2580'}});
  await type(p, '246810'); await p.waitForSelector('#home .gd-b');
  await p.clock.runFor(14 * 60e3); assert.ok(await p.locator('#home').isVisible()); await p.clock.runFor(2 * 60e3); await p.waitForTimeout(200); assert.match(await txt(p), /Tablet locked/);
  await type(p, '2580'); await p.waitForSelector('#home .gd-b'); await p.evaluate(() => __DB(d => { d.duty = {id: 'u4', n: 77, kind: 'ASSIGN'}; })); await p.clock.runFor(21000); await p.waitForTimeout(200);
  assert.match(await txt(p), /VISHAL CHOSLA/); assert.deepEqual((await edge(p)).at(-1), {action: 'send', user: 'u4', auto: true});
  await ctx.close();
  const x = await open('gate-tablet.html', D1); await x.p.evaluate(() => { window.__OFF = 1; }); await x.p.clock.runFor(6000); await x.p.click('[data-a=help]'); assert.match(await txt(x.p), /No internet/); await x.ctx.close();
});
test('Gate Pass page on the tablet: small bar, no ERP menu, no links to other work', async () => {
  const s = {...D1, pins: {u1: '2580'}, open: {s: 's1', user: 'u1', locked: false}, sess: {t: jwt('s1'), user: 'u1'}};
  const {p, ctx, errors} = await open('gate-pass.html?tab=out', s); await p.waitForSelector('.gt-bar');
  assert.match(await txt(p, '.gt-bar'), /Home DHRUV TRIVEDI Gate Pass today Hand over Lock/); assert.equal(await p.locator('.erp-top:visible, .erp-side:visible, .erp-bnav:visible, #tablet:visible').count(), 0);
  assert.equal(await p.locator('a[href^="damage-register"]:visible').count(), 0); assert.ok(await p.locator('[data-a=out]').first().isVisible()); assert.ok(await fits(p)); await shot(p, '9-out');
  const m = await p.locator('#page').boundingBox(); assert.ok(m.x < 1 && m.width > 1270, 'full width, no room left for the menu');
  await p.evaluate(() => __DB(d => { d.open.locked = true; })); await p.clock.runFor(21000); await p.waitForURL(/gate-tablet/); await p.waitForTimeout(300); assert.match(await txt(p), /Tablet locked/); assert.deepEqual(errors, []); await ctx.close();
});
test('returns page on the tablet: same bar; upright and phone sizes fit', async () => {
  const s = {...D1, pins: {u1: '2580'}, open: {s: 's1', user: 'u1', locked: false}, sess: {t: jwt('s1'), user: 'u1'}};
  for (const [f, n, w, h] of [['driver-returns.html', 'returns', 1280, 800], ['gate-pass.html', 'upright-out', 800, 1280], ['gate-pass.html', 'phone-out', 390, 844]]) {
    const {p, ctx, errors} = await open(f, s, {w, h}); await p.waitForSelector('.gt-bar'); assert.ok(await fits(p), n); assert.equal(await p.locator('.erp-side:visible, .erp-bnav:visible').count(), 0); await shot(p, '13-' + n); assert.deepEqual(errors, []); await ctx.close();
  }
});
test('any other page and the login page go to the tablet screen; other devices are not touched', async () => {
  for (const f of ['login.html', 'dashboard.html', 'party-ledger.html']) { const {p, ctx} = await open(f, D1); await p.waitForURL(/gate-tablet/, {timeout: 5000}); await ctx.close(); }
  const {p, ctx} = await open('login.html', {}, {tablet: false}); assert.match(p.url(), /login/); await ctx.close();
});
test('add the tablet with the code; removed by Admin goes back to that screen', async () => {
  const {p, ctx} = await open('gate-tablet.html', D1, {tablet: false}); assert.match(await txt(p), /Add this tablet/); await shot(p, '10-add');
  await type(p, '00000000'); assert.match(await txt(p), /Wrong code/); await type(p, '12345678'); await p.waitForTimeout(200); assert.match(await txt(p), /DHRUV TRIVEDI/);
  await p.evaluate(() => __DB(d => { d.removed = true; })); await p.clock.runFor(6000); await p.waitForTimeout(200); assert.match(await txt(p), /removed by Admin/); assert.equal(await p.evaluate(() => localStorage.getItem('lwbTablet')), null); await ctx.close();
});
for (const [n, w, h] of [['web', 1366, 850], ['phone', 390, 844]]) test('Admin: Tablet button on Gate Pass (' + n + ')', async () => {
  const {p, ctx, errors} = await open('gate-pass.html?tablet=1', {...D1, role: 'admin', sess: {t: jwt('a'), user: 'u9'}}, {w, h, tablet: false});
  await p.waitForSelector('.tb-r'); assert.match(await txt(p, '#dlg'), /DHRUV TRIVEDI is asking now/); assert.ok(await fits(p)); await shot(p, '11-admin-' + n);
  await p.click('[data-tb=OPEN]'); await p.waitForTimeout(200); assert.match(await txt(p, '#dlg'), /Allowed for DHRUV TRIVEDI/);
  await p.click('[data-tb=REMOVE]'); assert.match(await txt(p, '#dlg'), /Tap again to remove/); assert.equal(await p.evaluate(() => __CALLS.some(c => c.params && c.params.p_do === 'REMOVE')), false); assert.deepEqual(errors, []); await ctx.close();
});
test('fits a small tablet, an upright tablet and a phone', async () => {
  for (const [n, w, h] of [['small', 1024, 600], ['upright', 800, 1280], ['phone', 390, 844]]) {
    const {p, ctx} = await open('gate-tablet.html', {...D1, pins: {u1: '2580'}}, {w, h}); assert.ok(await fits(p), n); await shot(p, '12-' + n + '-otp');
    const k = await p.locator('.pad [data-k="0"]').boundingBox(); assert.ok(k.y + k.height <= h + 1, n + ' key pad is on the screen');
    const c = await p.locator('.pad').boundingBox(), r = await p.locator('.row .b').last().boundingBox(); assert.ok(r.x + r.width <= c.x || r.y + r.height <= c.y, n + ' buttons are not under the key pad');
    await type(p, '246810'); await p.waitForSelector('#home .gd-b'); assert.ok(await fits(p), n); await shot(p, '12-' + n + '-home'); await ctx.close();
  }
});

// One form for goods, sheets and pallets (gate-return.js); photos come from the live camera (shot.js), a stand-in picture here.
const snap = async (p, name) => { await p.locator('.sh .go:not([disabled])').waitFor(); assert.equal(await p.locator('.sh video:visible').count(), 1); await p.waitForTimeout(300); await p.click('.sh .go'); await p.locator('.sh-t img').waitFor(); if (name) await shot(p, name); await p.click('.sh .ok'); await p.locator('.sh').waitFor({state: 'detached'}); };
const params = (p, n) => p.evaluate(n => window.__CALLS.filter(c => c.name === n).map(c => c.params), n);
const DAY = {...D1, pins: {u1: '2580'}, open: {s: 's1', user: 'u1', locked: false}, sess: {t: jwt('s1'), user: 'u1'}};
for (const [n, w, h] of [['tablet', 1280, 800], ['phone', 390, 844]]) test('Add return: goods, sheets and pallets in one form, photos with the camera, entry only (' + n + ')', async () => {
  const {p, ctx, errors} = await open('gate-tablet.html', DAY, {w, h, cam: true}); await p.waitForSelector('.gd-out.ret'); assert.ok(await fits(p)); await shot(p, '20-home-' + n);
  await p.click('.gd-out.ret'); const d = p.locator('.gr'), f = k => d.locator(`[data-f=${k}]`), r = k => d.locator(`[data-r="0"][data-k=${k}]`), send = d.locator('[data-g=send]'), e = () => d.locator('.gr-e').innerText(); await f('party').waitFor(); await shot(p, '21-form-' + n);
  await send.click(); assert.match(await e(), /Choose the party/); await f('party').fill('NOBODY'); await send.click(); assert.match(await e(), /from the list/);
  await f('party').fill('SHREE STORE'); await f('party').blur(); await d.locator('.gr-bal').waitFor(); assert.match(await d.locator('.gr-bal').innerText(), /12 pallets · 20 sheets/); await send.click(); assert.match(await e(), /goods, sheets or pallets/);
  await r('sku').fill('SPRITE 2.25L'); await r('why').selectOption('dmg'); await r('cs').fill('3'); await r('on').fill('2026-12-31'); await f('p').fill('5'); await p.keyboard.press('Tab'); await p.keyboard.type('10'); await d.locator('[data-g=more]').click(); assert.equal(await d.locator('.sk').count(), 2, 'a tap right after typing is not lost'); await d.locator('[data-x="1"]').click(); assert.equal(await d.locator('input[type=file]').count(), 0, 'nothing to upload');
  await d.locator('[data-g=gph]').click(); await snap(p, '22-camera-' + n); assert.equal(await d.locator('.sh-s img').count(), 1); assert.ok(await d.locator('.gr-b').evaluate(x => x.scrollWidth <= x.clientWidth)); await shot(p, '23-filled-' + n);
  await send.click(); await snap(p); await d.locator('.gr-ok').waitFor(); assert.match(await txt(p, '.gr-ok'), /Sent for verify SHREE STORE Goods return GR-0044.*5 pallets · 10 sheets: Sales Head verifies/); await shot(p, '24-sent-' + n);
  const [g] = await params(p, 'lwb_gate_return_add'), [q] = await params(p, 'lwb_gate_pallet_in_add'), [x] = await params(p, 'lwb_gate_photo_add');
  assert.deepEqual([g.p.party, g.p.lines.length, g.p.lines[0].sku_name, g.p.lines[0].dmg_cs, g.p.lines[0].good_cs], ['SHREE STORE', 1, 'SPRITE 2.25L', 3, 0]); assert.deepEqual(g.p.lines[0].dates, [{k: 'dmg', cs: 3, pcs: 0, on: '2026-12-31'}]); assert.deepEqual([q.p.pallets, q.p.sheets, q.p.photos.length], ['5', '10', 1]); assert.equal(x.p_kind, 'GATE_RETURN'); assert.match(x.p_path, /^GATE_RETURN\/r1\/DAMAGE\/u1-/);
  assert.equal((await p.evaluate(() => window.__CALLS.filter(c => /verify$/.test(c.name || '')).length)), 0); await d.locator('[data-g=x]').last().click(); assert.deepEqual(errors, []); await ctx.close();
});
test('Add return: photo failed, Send again makes no second return; good stock needs no photo; Returns page opens the same form', async () => {
  const {p, ctx, errors} = await open('driver-returns.html?add=1', DAY, {cam: true}), d = p.locator('.gr'), r = k => d.locator(`[data-r="0"][data-k=${k}]`); await d.locator('[data-f=party]').waitFor(); await d.locator('[data-f=party]').fill('PATEL TRADERS'); await r('sku').fill('thums up 750ml'); await r('why').selectOption('good'); await r('pc').fill('6');
  await d.locator('[data-g=send]').click(); await d.locator('.gr-ok').waitFor(); assert.equal((await params(p, 'lwb_gate_photo_add')).length, 0);
  await d.locator('[data-g=again]').click(); await d.locator('[data-f=party]').fill('PATEL TRADERS'); await r('sku').fill('SPRITE 2.25L'); await r('why').selectOption('leak'); await r('cs').fill('1'); await p.evaluate(() => { window.__UPFAIL = 1; }); await d.locator('[data-g=send]').click(); await snap(p); await p.waitForFunction(() => /photo did not go/.test(document.querySelector('.gr-e').textContent));
  await p.evaluate(() => { window.__UPFAIL = 0; }); await d.locator('[data-g=send]').click(); await d.locator('.gr-ok').waitFor(); assert.equal((await params(p, 'lwb_gate_return_add')).length, 2); await d.locator('[data-g=x]').last().click(); await p.waitForSelector('text=GR-0044'); assert.equal(await p.locator('button:visible', {hasText: 'Verify & add to stock'}).count(), 0); assert.deepEqual(errors, []); await ctx.close();
});
