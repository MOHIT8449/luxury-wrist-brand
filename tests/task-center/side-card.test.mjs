// Dashboard task card (task-side.js): small card at the side for every role, own tasks first, "My team" only with a team,
// everybody only for Admin (Mohit, 28 Dec 2026). The real dashboard.html with a stand-in database; made-up people.
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from '../sku-price-scheme/harness.mjs';
import {serve,open,REPO,NOW} from '../driver-office-ui/harness.mjs';
const o={skip:!chromium&&'playwright not installed'},day=n=>new Date(NOW.getTime()+n*864e5).toISOString().slice(0,10);
const P=(id,name,role,pending,overdue)=>({id,name,role,role_label:role,up_id:null,pending,overdue,auto_open:0,done_today:0,done_period:1,oldest:1,done_pct:50});
const ME=P('u1','ME','x',3,1),TEAM=[ME,P('s1','RAVI TEST','sales',2,1),P('s2','AMIT TEST','sales',4,0)];
const tasks=['Collect payment','Fill mobile number','Bank payments'].map((title,i)=>({id:i+1,title,due_date:day(i-1),priority:'NORMAL',status:'OPEN',assigned_to:'u1',assigned_by:'a',assigned_by_name:'BOSS',checklist:[]}));
const fx=(role,people)=>({user:{id:'u1'},profile:{id:'u1',role,active:true,full_name:'ME TEST'},tables:{lwb_user_page_access:[{hidden:[],extra:[]}],lwb_tasks:tasks},
  rpc:{lwb_whats_new_last:{data:99999},lwb_task_my_role:{data:role},lwb_task_center:{data:{me:'u1',role,people}}}});
let s,b;before(async()=>{if(chromium){s=await serve(REPO);b=await chromium.launch()}});after(async()=>{await b?.close();s?.close()});
const go=async(role,people,width=1280)=>{const x=await open(b,s.base,'dashboard.html',fx(role,people),{width,height:800});await x.p.waitForSelector('#taskSide .tks-mini');await x.p.waitForTimeout(300);return x};
const box=p=>p.locator('#taskSide').boundingBox(),fits=p=>p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);

for(const role of ['manager','warehouse','accounts','sales'])test(role+': small card at the side with only his own tasks',o,async()=>{
  const {p,ctx,errors}=await go(role,[ME]),r=await box(p);
  assert.ok(r.x>900&&r.width<300,JSON.stringify(r));assert.ok(await fits(p));
  assert.match(await p.locator('#taskSide h4').innerText(),/My tasks/);assert.equal(await p.locator('[data-tks=team]').count(),0);
  assert.match(await p.locator('.tks-l').innerText(),/Collect payment/);assert.deepEqual(errors,[]);await ctx.close();
});
test('Sales Head with a team: own first, then My team (not himself in it)',o,async()=>{
  const {p,ctx}=await go('manager',TEAM);
  assert.equal(await p.locator('[data-tks].on').getAttribute('data-tks'),'mine');
  await p.click('[data-tks=team]');const t=await p.locator('.tks-l').innerText();
  assert.match(t,/RAVI TEST[\s\S]*AMIT TEST/);assert.ok(!/ME ·/.test(t));assert.match(await p.locator('[data-tks=team]').innerText(),/My team 6/);await ctx.close();
});
test('Admin: team of everybody opens first, as before',o,async()=>{
  const {p,ctx}=await go('admin',TEAM);assert.equal(await p.locator('[data-tks].on').getAttribute('data-tks'),'team');assert.ok((await box(p)).x>800);await ctx.close();
});
for(const w of [900,390])test('width '+w+': one strip, a tap opens and closes the list',o,async()=>{
  const {p,ctx}=await go('manager',TEAM,w);
  assert.ok((await box(p)).height<120);assert.equal(await p.locator('.tks-l').isVisible(),false);
  await p.click('.tks-mini');assert.equal(await p.locator('.tks-l').isVisible(),true);assert.ok(await fits(p));
  await p.click('.tks-mini');assert.equal(await p.locator('.tks-l').isVisible(),false);await ctx.close();
});
