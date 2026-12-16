import {test} from 'node:test';
import assert from 'node:assert/strict';
import {staffStep, periodRange, parseDates, reportText, reportReplies, servicesFor, rs, menu} from '../../supabase/functions/lwb-wa-order/staff.js';
import {apiBody} from '../../supabase/functions/lwb-wa-order/logic.js';

const T=t=>({kind:'text',text:t}),P=id=>({kind:'pick',id});
const today='2026-12-16';
const ctx=(role,verified=true,extra={})=>({who:{name:'MOHIT',role,verified},today,now:1e12,...extra});
const rowsOf=m=>m.sections.flatMap(s=>s.rows);

test('first time: hi sends a code, 6 digits are checked, nothing else is shown',()=>{
 const r=staffStep({},T('Hi'),ctx('admin',false));
 assert.equal(r.action.type,'send_code');assert.match(r.replies[0].body,/6-digit code/);
 // asking a report before verifying does not run it
 const r2=staffStep(r.state,P('s:outstanding'),ctx('admin',false));
 assert.equal(r2.action,undefined);assert.match(r2.replies[0].body,/code/);
 const r3=staffStep(r.state,T('123 456'),ctx('admin',false));
 assert.deepEqual(r3.action,{type:'check_code',code:'123456'});
 // after 10 minutes a new code is sent
 assert.equal(staffStep(r.state,T('hi'),ctx('admin',false,{now:1e12+11*60e3})).action.type,'send_code');
 assert.equal(staffStep(r.state,P('v:resend'),ctx('admin',false)).action.type,'send_code');
});

test('verified admin: hi shows 3 quick buttons + services list like SBI',()=>{
 const r=staffStep({},T('hi'),ctx('admin'));
 assert.equal(r.replies.length,2);
 assert.deepEqual(r.replies[0].buttons.map(b=>b.id),['q:today','s:orders','s:outstanding']);
 assert.deepEqual(rowsOf(r.replies[1]).map(x=>x.id),['s:summary','s:orders','s:pending','s:delivered','s:outstanding','s:payments','s:cash','s:landing','x:logout']);
 for(const m of r.replies) apiBody('919999999999',m);   // fits WhatsApp limits
});

test('salesman: no payments / cash; cashier: no outstanding',()=>{
 const ids=servicesFor('sales').map(s=>s.id);
 assert.ok(ids.includes('outstanding'));assert.ok(!ids.includes('payments'));assert.ok(!ids.includes('cash'));
 assert.ok(!servicesFor('cashier').map(s=>s.id).includes('outstanding'));
 const r=staffStep({},P('s:cash'),ctx('sales'));
 assert.equal(r.action,undefined);assert.match(r.replies[0].body,/not available for you/);
 assert.equal(staffStep({},T('hi'),ctx('warehouse')).replies[0].buttons[2].id,'s:pending');
});

test('driver gets no menu',()=>{
 const r=staffStep({},T('hi'),ctx('driver',false));
 assert.equal(r.action,undefined);assert.match(r.replies[0].body,/luxurywristbrand\.com/);
});

test('dated service asks the date, then runs the report',()=>{
 let r=staffStep({},P('s:orders'),ctx('admin'));
 assert.equal(r.replies[0].type,'list');assert.equal(rowsOf(r.replies[0]).length,9);
 r=staffStep(r.state,P('d:orders:yday'),ctx('admin'));
 assert.deepEqual(r.action,{type:'report',kind:'orders',from:'2026-12-15',to:'2026-12-15'});
 r=staffStep({},P('d:orders:custom'),ctx('admin'));
 r=staffStep(r.state,T('01/12 - 10/12'),ctx('admin'));
 assert.deepEqual(r.action,{type:'report',kind:'orders',from:'2026-12-01',to:'2026-12-10'});
 // outstanding / pending run at once
 assert.equal(staffStep({},P('s:outstanding'),ctx('admin')).action.kind,'outstanding');
 assert.deepEqual(staffStep({},P('q:today'),ctx('admin')).action,{type:'report',kind:'summary',from:today,to:today});
 // typed words
 assert.deepEqual(staffStep({},T('kal ke order'),ctx('admin')).action,{type:'report',kind:'orders',from:'2026-12-15',to:'2026-12-15'});
 assert.equal(staffStep({},T('outstanding'),ctx('sales')).action.kind,'outstanding');
});

test('periods',()=>{
 assert.deepEqual(periodRange('month',today),{from:'2026-12-01',to:today});
 assert.deepEqual(periodRange('pmonth',today),{from:'2026-11-01',to:'2026-11-30'});
 assert.deepEqual(periodRange('3m',today),{from:'2026-09-01',to:'2026-11-30'});
 assert.deepEqual(periodRange('fy',today),{from:'2026-04-01',to:today});
 assert.deepEqual(periodRange('pfy','2027-02-10'),{from:'2025-04-01',to:'2026-03-31'});
 assert.deepEqual(periodRange('pmonth','2027-01-05'),{from:'2026-12-01',to:'2026-12-31'});
 assert.equal(parseDates('31/02',today),null);
 assert.equal(parseDates('20/12/2026',today),null);   // future
 assert.deepEqual(parseDates('१५/१२',today),{from:'2026-12-15',to:'2026-12-15'});
});

test('report text: rupees Indian style, key numbers bold, buttons',()=>{
 assert.equal(rs(5223481.26),'₹52,23,481');assert.equal(rs(950),'₹950');
 const d={kind:'summary',from:today,to:today,today,role:'admin',
  orders:{count:31,amount:3227768,cases:7022,cancelled:1,by_sales:[],list:[]},
  delivered:{count:2,amount:50000,list:[]},
  pending:{count:35,amount:2413130,by_status:{loaded:11},list:[]},
  payments:{count:3,amount:90000,verified:60000,pending:30000,by_mode:{CASH:60000,UPI:30000}},
  cash:{opening:10000,cash_in:60000,cash_out:5000,closing:65000,last_close:'2026-12-15'},
  outstanding:{total:5223481,parties:66,bills:90,list:[{party:'MAK ENTERPRISE',amount:1428576,days:2},{party:'OLD ONE',amount:5000,days:41}]}};
 const t=reportText(d);
 assert.match(t,/Today 16\/12\/2026/);assert.match(t,/\*31\*/);assert.match(t,/\*₹32,27,768\*/);assert.match(t,/₹52,23,481/);
 assert.match(t,/MAK ENTERPRISE — \*₹14,28,576\* · 2 days/);assert.match(t,/🔴 OLD ONE/);assert.match(t,/luxurywristbrand\.com/);assert.doesNotMatch(t,/pages\.dev/);
 const r=reportReplies({...d,kind:'orders'});
 assert.equal(r[0].type,'text');assert.deepEqual(r[1].buttons.map(b=>b.id),['m:menu','s:orders','s:more']);
 assert.equal(reportReplies({...d,kind:'outstanding'})[1].buttons.length,2);
 assert.match(reportText({...d,role:'sales'}),/Only your orders/);
});

test('godown manager sees counts, no rupees',()=>{
 const t=reportText({kind:'orders',from:today,to:today,today,role:'warehouse',
  orders:{count:5,amount:120000,cases:300,cancelled:0,by_sales:[{name:'A',count:5,amount:120000}],list:[{party:'X',amount:5000,status:'loaded'}]}});
 assert.doesNotMatch(t,/₹/);assert.match(t,/\*5\*/);assert.match(t,/300 cases/);assert.match(t,/X \(Loaded\)/);
});
