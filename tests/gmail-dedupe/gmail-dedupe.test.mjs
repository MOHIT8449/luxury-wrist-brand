import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makePlan,actions,movePlan,upperPlan,restorePlan,mob,mask} from '../../supabase/functions/lwb-google-contacts/plan.js';

// acc 0 = main Gmail (has the LWB ERP label), 1 / 2 = Mohit's other Gmail
const C=[
 {acc:0,rn:'people/e1',name:'RAJESH PATEL CC GSM SURAT',phones:['+919876500001'],erp:true},
 {acc:1,rn:'people/a1',name:'Rajesh coke',phones:['98765 00001'],erp:false},
 {acc:2,rn:'people/b1',name:'Rajesh',phones:['09876500001','0261 2345678'],erp:false},  // also a landline: keep contact
 {acc:1,rn:'people/a2',name:'Kalu bhai',phones:['9811100002'],erp:false},
 {acc:2,rn:'people/b2',name:'Kalu Tempo Wala',phones:['+91 98111 00002'],erp:false},
 {acc:2,rn:'people/b3',name:'Only once',phones:['9000000003'],erp:false},
 {acc:1,rn:'people/a4',name:'Two nums',phones:['9811100002','9000000004'],erp:false},   // dup number + own number
];
const erp=new Map([['9876500001','RAJESH PATEL CC GSM SURAT']]);

test('mobile: any spacing / +91 / 0; landline not', ()=>{
  assert.equal(mob('+91 98765 00001'),'9876500001');assert.equal(mob('09876500001'),'9876500001');
  assert.equal(mob('0261 2345678'),null);assert.equal(mob('12345'),null);assert.equal(mask('9876500001'),'98•••••001');
});

test('Plan: ERP number keeps the ERP name (fixed); others: longest name, Admin can pick', ()=>{
  const g=makePlan(C,erp);
  assert.deepEqual(g.map(x=>[x.m,x.fixed,x.keep,x.ids.join()]),[['9876500001',true,0,'0,1,2'],['9811100002',false,4,'3,4,6']]);
  assert.equal(g[0].erp_name,'RAJESH PATEL CC GSM SURAT');
});

test('Actions: delete copies; contact with another number only loses the duplicate; ERP never touched', ()=>{
  const g=makePlan(C,erp);
  let a=actions(C,g,{});
  assert.deepEqual(a.del.map(x=>x.rn).sort(),['people/a1','people/a2']);
  assert.deepEqual(a.upd.map(x=>[x.rn,x.drop.join()]).sort(),[['people/a4','9811100002'],['people/b1','9876500001']]);
  a=actions(C,g,{'9811100002':3,'9876500001':1}); // fixed group ignores the pick
  assert.deepEqual(a.del.map(x=>x.rn).sort(),['people/a1','people/b2']);
  assert.ok(!a.del.concat(a.upd).some(x=>x.rn==='people/e1'));
  assert.throws(()=>actions(C,g,{'9811100002':5}),/Wrong choice/);
});

test('ERP number whose ERP contact is not in Gmail yet: Admin picks (not fixed)', ()=>{
  const g=makePlan(C.filter(x=>!x.erp),erp);
  const r=g.find(x=>x.m==='9876500001');assert.equal(r.fixed,false);assert.equal(r.erp_name,'RAJESH PATEL CC GSM SURAT');
});

test('Move: other Gmail contacts copied into main once; known numbers / emails not again; nothing deleted', ()=>{
  const P=(name,ph,em,extra)=>({names:[{displayName:name,givenName:name,metadata:{primary:true}}],phoneNumbers:ph.map(v=>({value:v,type:'mobile',formattedType:'Mobile',canonicalForm:'x'})),
    emailAddresses:(em||[]).map(v=>({value:v,formattedType:'Home'})),...(extra||{})});
  const C=[
    {acc:0,rn:'m1',name:'RAJESH PATEL CC GSM SURAT',phones:['+919876500001'],emails:['raj@x.in']},
    {acc:1,rn:'a1',name:'Rajesh',phones:['9876500001'],emails:[],person:P('Rajesh',['9876500001'])},                 // already in main
    {acc:1,rn:'a2',name:'Kalu',phones:['9811100002','9876500001'],emails:[],person:P('Kalu',['9811100002','9876500001'],[],{organizations:[{name:'Tempo',metadata:{}}]})},
    {acc:2,rn:'b2',name:'Kalu Tempo Wala',phones:['+91 98111 00002'],emails:[],person:P('Kalu Tempo Wala',['+91 98111 00002'])}, // same number, longer name wins
    {acc:2,rn:'b3',name:'CA Shah',phones:[],emails:['ca@x.in'],person:P('CA Shah',[],['ca@x.in'])},
    {acc:2,rn:'b4',name:'Raj mail',phones:[],emails:['RAJ@x.in'],person:P('Raj mail',[],['RAJ@x.in'])},              // email already in main
    {acc:2,rn:'b5',name:'Empty',phones:[],emails:[],person:P('Empty',[])},
  ];
  const {copy,skip}=movePlan(C);
  assert.deepEqual(copy.map(x=>x.name),['Kalu Tempo Wala','CA Shah']);
  assert.deepEqual(skip.sort(),[1,2,5,6]);
  const k=copy[0].body;
  assert.deepEqual(k.names,[{unstructuredName:'Kalu Tempo Wala',givenName:'Kalu Tempo Wala'}]);
  assert.deepEqual(k.phoneNumbers,[{value:'+91 98111 00002',type:'mobile'}]);
  assert.ok(!JSON.stringify(copy).includes('metadata')&&!JSON.stringify(copy).includes('formattedType'));
});

test('Move: contact with one known and one new number copies only the new number', ()=>{
  const C=[{acc:0,rn:'m1',name:'A',phones:['9876500001'],emails:[]},
    {acc:1,rn:'a1',name:'Two',phones:['9876500001','9000000004'],emails:[],person:{names:[{displayName:'Two'}],phoneNumbers:[{value:'9876500001'},{value:'9000000004'}]}}];
  const {copy}=movePlan(C);
  assert.deepEqual(copy[0].body.phoneNumbers,[{value:'9000000004'}]);
});

test('Upper: only names that are not CAPITAL yet; phonetic names kept, no displayName sent', ()=>{
  const L=upperPlan([
    {resourceName:'p1',etag:'e1',names:[{displayName:'Dhaval Makeover',givenName:'Dhaval',familyName:'Makeover',unstructuredName:'Dhaval Makeover',phoneticGivenName:'dha'}]},
    {resourceName:'p2',etag:'e2',names:[{displayName:'SHREE JAGDISH TRADER',givenName:'SHREE JAGDISH TRADER'}]},
    {resourceName:'p3',etag:'e3'},
    {resourceName:'p4',names:[{displayName:'no etag'}]},
    {resourceName:'p5',etag:'e5',names:[{displayName:'Dr. Namu ✅'}]},
  ]);
  assert.deepEqual(L.map(x=>x.rn),['p1','p5']);
  assert.equal(L[0].to,'DHAVAL MAKEOVER');
  assert.deepEqual(L[0].names,[{unstructuredName:'DHAVAL MAKEOVER',givenName:'DHAVAL',familyName:'MAKEOVER',phoneticGivenName:'dha'}]);
  assert.equal(L[1].to,'DR. NAMU ✅');
});

test('Team Gmail restore: numbers the cleaner took out come back; ERP numbers and numbers it has now do not', ()=>{
  const runs=[{accounts:['main@x','team@x'],contacts:[
    {acc:1,rn:'people/t1',name:'Kalu Tempo',phones:['98111 00002','9000000009']},  // 9000000009 still there
    {acc:1,rn:'people/t2',name:'Rajesh coke',phones:['9876500001']},               // ERP number: comes with LWB ERP
    {acc:1,rn:'people/t3',name:'Gone one',phones:['9000000005']},                  // contact deleted: made again
    {acc:1,rn:'people/t4',name:'Twice',phones:['9000000006']},{acc:1,rn:'people/t5',name:'Twice 2',phones:['9000000006']},
    {acc:0,rn:'people/m1',name:'Main only',phones:['9000000007']}]},               // main Gmail: not touched
   {kind:'move',accounts:['main@x','team@x'],copy:[]}];
  const cur=[{rn:'people/t1',etag:'e1',name:'Kalu Tempo',phones:['9000000009']},{rn:'people/t2',etag:'e2',phones:[]},
    {rn:'people/t4',etag:'e4',phones:[]},{rn:'people/t5',etag:'e5',phones:[]}];
  const {upd,create}=restorePlan(runs.filter(r=>!r.kind),'team@x',cur,new Set(['9876500001']));
  assert.deepEqual(upd,[{rn:'people/t1',etag:'e1',keep:['9000000009'],add:['98111 00002']},{rn:'people/t4',etag:'e4',keep:[],add:['9000000006']}]);
  assert.deepEqual(create,[{name:'Gone one',add:['9000000005']}]);
  // run again after it is done: nothing
  const cur2=[{rn:'people/t1',etag:'e1',phones:['9000000009','98111 00002']},{rn:'people/t4',etag:'e4',phones:['9000000006']},{rn:'people/t9',phones:['9000000005']}];
  const r2=restorePlan(runs.filter(r=>!r.kind),'team@x',cur2,new Set(['9876500001']));
  assert.deepEqual(r2,{upd:[],create:[]});
  assert.deepEqual(restorePlan(runs,'other@x',cur,new Set()),{upd:[],create:[]});
});
