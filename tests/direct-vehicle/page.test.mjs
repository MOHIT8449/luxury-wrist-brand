import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {serve,open,REPO} from '../driver-office-ui/harness.mjs';
import {tables} from '../trip-print/harness.mjs';

// Direct Vehicle on New Sales Order, PO / Sales, Sales Targets and WhatsApp Reports. Made-up parties. SHOTS=folder saves pictures.
let chromium;try{({chromium}=createRequire(import.meta.url)('playwright'))}catch(e){}
const o={skip:!chromium&&'playwright not installed'};let s,b;
before(async()=>{if(chromium){s=await serve(REPO);b=await chromium.launch()}});after(async()=>{await b?.close();await s?.close()});
const SIZES=[['web',1366,900],['phone',390,844]],DAY='2026-12-19';
const fx=(role,x={})=>({user:{id:'u1'},profile:{id:'u1',role,active:true,full_name:'TEST '+role.toUpperCase(),mobile:'9000000001'},tables:{...(x.tables||{})},rpc:{lwb_whats_new_last:{data:99999},...(x.rpc||{})}});
const go=async(page,f,w,h)=>{const r=await open(b,s.base,page,f,{width:w,height:h,scale:process.env.SHOTS?2:1});r.p.setDefaultTimeout(8000);return r};
const shot=(p,n)=>process.env.SHOTS&&p.addStyleTag({content:'.lwbk-tip,.erp-toasts{display:none!important}'}).then(()=>p.screenshot({path:process.env.SHOTS+'/'+n+'.png'}));
const fits=async p=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no sideways scroll');

const T=role=>{const t=tables({role});t.orders.forEach(x=>{x.transportation='DELIVERY';x.order_date=x.created_at=DAY+'T05:00:00Z'});
  const d=(n,party,status,q)=>{t.orders.push({...t.orders[0],id:'d'+n,order_no:'LXY-09'+n,customer_name:party,status,transportation:'DIRECT VEHICLE',total_qty:q,total_amount:q*521,total_weight:q*9,created_at:'2026-12-16T05:00:00Z',order_date:'2026-12-16T05:00:00Z'});
    t.order_items.push({id:'di'+n,order_id:'d'+n,sku_name:'250 ML ORANGE',ordered_qty:q,approved_qty:q,loaded_qty:null,rate:521,unit_weight:9})};
  d(1,'SAMPLE TRADING COMPANY (STATION ROAD)','approved',1572);d(2,'SAMPLE WHOLESALE (RING ROAD)','pending_approval',900);return t};
for(const [name,w,h] of SIZES)test('New Sales Order: Direct vehicle is the third choice for Admin and Sales Head ('+name+')',o,async()=>{
  for(const role of ['admin','manager','sales']){
    const {p,ctx}=await go('order-entry.html',fx(role,{tables:T(role)}),w,h);
    await p.waitForFunction(()=>typeof transportChoices==='function'&&document.querySelectorAll('#transportation option').length>3);await p.waitForTimeout(700);
    const list=await p.$$eval('#transportation option',x=>x.filter(e=>e.value&&!e.hidden&&!e.disabled).map(e=>e.textContent));
    assert.deepEqual(list,role==='sales'?['DELIVERY']:['SELF PICKUP','DELIVERY','DIRECT VEHICLE']);
    if(role==='admin'){await p.evaluate(()=>{const e=document.getElementById('transportation');e.value='DIRECT VEHICLE';e.dispatchEvent(new Event('change'))});await p.evaluate(()=>{document.activeElement.blur();document.body.click();document.getElementById('transportation').scrollIntoView({block:'center'})});await p.waitForTimeout(400);
      if(w<641){await p.evaluate(()=>{selectedParty={customer_name:'SAMPLE TRADING COMPANY (STATION ROAD)'};openOrderSetup()});assert.ok(await p.locator('#setupDlg #tpChips button',{hasText:'Direct vehicle'}).isVisible());await p.waitForTimeout(300)}
      await shot(p,'1-order-'+name)}
    await fits(p);await ctx.close()}
});
for(const [name,w,h] of SIZES)test('PO / Sales: own tab, not in Transport Pending or late, no Transport button; pending line apart ('+name+')',o,async()=>{
  const n=(count,amount)=>({count,amount}),sum={total:n(9,900000),approved:n(8,800000),allocated:n(6,600000),loading:n(6,600000),delivered:n(1,50000),pending:{count:7,cases:380,weight:3800,amount:112000,oldest:'2026-12-18'},late_approval:n(0,0),late_delivery:n(0,0),urgent:n(0,0)};
  const {p,ctx,errors}=await go('warehouse-orders.html',fx('admin',{tables:T('admin'),rpc:{lwb_po_approval_summary:{data:sum},lwb_direct_summary:{data:{count:2,amount:1287912,cases:2472,waiting:1}}}}),w,h);
  await p.waitForFunction(()=>typeof orders!=='undefined'&&orders.length>7);await p.waitForTimeout(500);
  const got=await p.evaluate(()=>{const f=k=>orders.filter(x=>matchesTab(x,k)).map(x=>x.id);return {direct:f('direct'),approved:f('approved'),late:f('late_delivery'),pending:f('pending')}});
  assert.deepEqual(got.direct,['d1']);assert.ok(!got.approved.includes('d1'));assert.deepEqual(got.late,[]);assert.deepEqual(got.pending,['d2']);
  await p.evaluate(()=>pickStatusFilter('direct'));await p.waitForTimeout(400);
  const row=await p.locator('#ordersArea .po-row').first();assert.match(await row.textContent(),/SAMPLE TRADING/);assert.equal(await p.locator('#ordersArea button[title^="Driver / Vehicle"]').count(),0);
  await fits(p);await shot(p,'2-po-list-'+name);
  await p.evaluate(()=>setPoView('dash'));await p.waitForTimeout(500);
  assert.match(await p.locator('#sumDirect').textContent(),/Direct Vehicle pending: 2 PO · ₹12,87,912/);assert.equal(await p.locator('#sumPendCount').textContent(),'7');
  await fits(p);await shot(p,'3-pending-'+name);
  await p.click('#sumDirect');assert.equal(await p.evaluate(()=>document.body.classList.contains('po-view-dash')),false);
  assert.deepEqual(errors,[]);await ctx.close();
});
const CC='cc',M='2026-12-01',J={me:'u1',role:'admin',today:DAY,from:M,to:'2026-12-31',team_set:true,brands:[{id:CC,name:'COCA-COLA',color:'#c8102e',unit:'cs'}],cal:[],
  people:[{id:'h',name:'TEST HEAD',role:'manager',active:true,kind:'OFFICE',head_id:null,brands:[CC]},{id:'a',name:'SALESMAN ONE',role:'sales',active:true,kind:'FIELD',head_id:'h',brands:[CC]}],
  bt:[{month:M,c:CC,id:null,amount:10000000,cases:20000},{month:M,c:CC,id:'a',amount:6000000,cases:12000},{month:M,c:CC,id:'h',amount:4000000,cases:8000}],old:[],days:[],skus_t:[],takers:{},parties:[],focus:[],sku_info:{'SAMPLE 250ML':['COCA-COLA','cs',CC]},
  o:[['a',DAY,'SHOP A',200000,2,CC,'a'],['a','2026-12-10','SHOP A',2800000,9,CC,'a'],['h','2026-12-11','SHOP B',1000000,4,CC,'h']],l:[['a',DAY,'SAMPLE 250ML',400,200000],['a','2026-12-10','SAMPLE 250ML',5600,2800000],['h','2026-12-11','SAMPLE 250ML',2000,1000000]],
  direct:[[CC,DAY,800000,1],[CC,'2026-12-08',1200000,1]],direct_l:[[DAY,'SAMPLE 250ML',1572,800000],['2026-12-08','SAMPLE 250ML',2400,1200000]]};
for(const [name,w,h] of SIZES)test('Sales Targets: company total has Direct Vehicle, no person has it ('+name+')',o,async()=>{
  const run=async j=>{const r=await go('sales-targets.html',fx(j.role,{rpc:{lwb_target_data:{data:j}}}),w,h);await r.p.waitForTimeout(600);
    const t=r.p.locator('button,a').filter({hasText:/^\s*Report\s*$/}).first();if(await t.count())await t.click();await r.p.click('[data-per=month]');await r.p.waitForTimeout(400);return r};
  const {p,ctx,errors}=await run(J),box=(await p.locator('#box').textContent()).replace(/\s+/g,' ');
  assert.match(box,/Achieved\s*₹?60(\.0+)? ?L/);assert.match(box,/Direct Vehicle ₹?20(\.0+)? ?L/);
  assert.equal(await p.locator('tr[data-direct]').count(),1);assert.match(await p.locator('tr',{hasText:'SALESMAN ONE'}).last().textContent(),/30(\.0+)? ?L/);
  await fits(p);await shot(p,'4-targets-'+name);assert.deepEqual(errors,[]);await ctx.close();
  if(name==='web'){const {direct,direct_l,...m}=J,r=await run({...m,role:'manager',me:'h'});assert.equal(await r.p.locator('tr[data-direct]').count(),0);await r.ctx.close()}
});
