import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {staffStep} from '../../supabase/functions/lwb-wa-order/staff.js';
import {apiBody} from '../../supabase/functions/lwb-wa-order/logic.js';
import {demoName,demoPick,demoBill,demoPress,postMsg,POST,teamName,teamPost,teamTemplate,teamTemplateSend,TEAM_DEMO} from '../../supabase/functions/lwb-wa-order/demo.js';

// Demo of a party's WhatsApp order for staff (2 Jan 2027).
const T=t=>({kind:'text',text:t}),P=id=>({kind:'pick',id});
const ctx=(role,verified=true)=>({who:{name:'MOHIT',role,verified},today:'2027-01-02',now:1e12});
const catalog={brands:[{id:'cc',name:'COCA-COLA'}],skus:[{name:'250ML COKE MRP 20',brand:'cc',unit:'case'}]};
const cart=[{sku:'250ML COKE MRP 20',qty:10,brand:'cc'}];

test('only verified Admin, Sales Head and Salesman start a demo; the demo stays in the session',()=>{
 assert.deepEqual(staffStep({},T('Demo Jagdish'),ctx('admin')).action,{type:'demo',name:'Jagdish'});
 assert.deepEqual(staffStep({},P('demo:a:ok'),ctx('admin')).action,{type:'demo_press',id:'demo:a:ok'});
 for(const c of [ctx('accounts'),ctx('cashier'),ctx('warehouse'),ctx('driver'),ctx('sales',false),ctx('admin',false)])for(const i of [T('demo jagdish'),P('demo:a:ok')])assert.ok(!/demo/.test(staffStep({},i,c).action?.type||''));
 for(const r of ['manager','sales','salesman'])assert.equal(staffStep({},T('demo jagdish'),ctx(r)).action.type,'demo');
 assert.equal(staffStep({mode:'staff',demo:{name:'X'}},T('Hi'),ctx('admin')).state.demo.name,'X');
 assert.equal(demoName('demo'),'');assert.equal(demoName('demonstration'),null);assert.equal(demoName("Demo  A%B, (c)"),'A B c');
});
test('party by name: none, no mobile, many, exact',()=>{
 const r=(n,m='9825011111')=>({customer_name:n,mobile:m});
 assert.match(demoPick('',[]).say,/Demo Jagdish/);assert.match(demoPick('abc',[]).say,/No active party/);
 assert.match(demoPick('abc',[r('ABC','')]).say,/no mobile/);assert.match(demoPick('abc',[r('ABC 1'),r('ABC 2')]).say,/ABC 1\n• ABC 2/);
 assert.deepEqual(demoPick('abc',[r('ABC','+91 98250 11111'),r('ABC 2')]).party,{name:'ABC',mobile:'9825011111'});
});
test('post: photo on top, Order Now below, inside the WhatsApp limits; the photo is in the repo',async()=>{
 const b=apiBody('91',postMsg('https://luxurywristbrand.com/wa-order#x')).interactive;
 assert.equal(b.type,'cta_url');assert.equal(b.header.image.link,POST.image);assert.ok(b.action.parameters.display_text.length<=20);assert.match(b.action.parameters.display_text,/Order Now/);
 const f=await readFile(new URL('../../'+new URL(POST.image).pathname.slice(1),import.meta.url));assert.ok(f.length<5e6);assert.equal(f[0],0xff);
});
test('demo bill: same bill, its buttons never place an order',()=>{
 const q=[{brand:'cc',items:cart,q:{lines:[{sku:cart[0].sku,qty:10,rate:440,amount:4400}],amount:4400}}],c={catalog,party:{name:'X'}};
 for(const ph of [['1'],null]){const m=demoBill(c,{lang:'',cart,brand:'cc'},q,ph).find(x=>x.buttons);assert.match(m.body,/DEMO/);assert.match(m.body,/4,400/);assert.ok(m.buttons.every(b=>b.id.startsWith('demo:')));}
 assert.match(demoPress('demo:a:ok',c,{name:'X',cart}).replies[0].body,/DEMO[\s\S]*COCA-COLA · 10 cases/);
 assert.equal(demoPress('demo:a:more',c,{}).page,true);assert.match(demoPress('demo:a:ok',c,null).replies[0].body,/closed/);
});
test('team post: own name, demo line, no number check needed; only Admin, Sales Head, Salesman',()=>{
 for(const r of ['admin','manager','sales','salesman'])for(const v of [true,false]){
  assert.equal(staffStep({},T('Demo'),ctx(r,v)).action.type,'demo_team');assert.equal(staffStep({},P('demo:start'),ctx(r,v)).action.tapped,true);
  assert.equal(staffStep({mode:'staff',demo:TEAM_DEMO},P('demo:a:ok'),ctx(r,v)).action.type,'demo_press');}
 for(const r of ['accounts','cashier','warehouse','driver'])assert.ok(!/demo/.test(staffStep({},P('demo:start'),ctx(r)).action?.type||''));
 assert.equal(teamName(' HARSH  GOLAKIYA '),'Mr. Harsh Golakiya');
 const b=teamPost('HARSH GOLAKIYA','https://x').body;assert.match(b,/^\*Mr\. Harsh Golakiya\*, please \*Order Now\*/);assert.match(b,/Limca[\s\S]*demo message for you to see/);
 const t=teamTemplate('H'),body=t.components[1].text;assert.ok(!/^\{\{|\}\}$/.test(body));assert.match(body,/^Hello \*\{\{1\}\}\*, please/);assert.equal(body.match(/\{\{/g).length,1);
 const s=teamTemplateSend('91','A B').template;assert.equal(s.name,t.name);assert.equal(s.components[2].parameters[0].payload,'demo:start');
});
