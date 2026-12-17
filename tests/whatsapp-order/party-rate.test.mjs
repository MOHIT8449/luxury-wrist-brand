import {test} from 'node:test';
import assert from 'node:assert/strict';
import {step, fresh, billMsgs, cartText, inr, apiBody} from '../../supabase/functions/lwb-wa-order/logic.js';

// Known party's bill with its own grade rate and the weight (lwb_wa_order_quote), 17 Dec 2026.
const catalog={brands:[{id:'cc',name:'COCA-COLA'}],skus:[
 {name:'250ML THUMS UP MRP 20',brand:'cc',category:'250ML CSD',pcs:28,unit:'CASE',kg:7.6},
 {name:'1.25L COKE MRP 70',brand:'cc',category:'1.25L CSD',pcs:12,unit:'CASE',kg:16.25},
 {name:'NO WEIGHT MRP 5',brand:'cc',category:'X',pcs:12,unit:'CASE'}]};
const known={catalog,party:{name:'ANAND TRADERS'},profileName:'A',catalogOn:false};
const newc={...known,party:null};
const T=t=>({kind:'text',text:t}),P=id=>({kind:'pick',id});
const items=[{sku:'250ML THUMS UP MRP 20',qty:50},{sku:'1.25L COKE MRP 70',qty:20}];
const q={kg:705,cases:70,pallets:0.75,amount:35300,rated:2,grade:'CASE SALE',more:{kg:795},lines:[
 {sku:'250ML THUMS UP MRP 20',qty:50,kg:380,rate:460,amount:23000,from:'grade'},
 {sku:'1.25L COKE MRP 70',qty:20,kg:325,rate:615,amount:12300,from:'grade'}]};

test('inr: Indian grouping',()=>{
 assert.equal(inr(35300),'35,300');assert.equal(inr(173100),'1,73,100');assert.equal(inr(12345678.5),'1,23,45,678.50');assert.equal(inr(460),'460');
});

test('bill: rate per line, amount, weight in kg and ton, better-rate hint, 3 buttons; grade name not shown',()=>{
 const m=billMsgs(known,{...fresh(),lang:'en',cart:items,brand:'cc'},[{brand:'cc',items,q}]);
 assert.equal(m.length,1);assert.equal(m[0].type,'buttons');
 const b=m[0].body;
 assert.match(b,/Your order with your rate \(COCA-COLA\)/);
 assert.match(b,/250ML THUMS UP MRP 20\n   50 cases × ₹460 = ₹23,000/);
 assert.match(b,/20 cases × ₹615 = ₹12,300/);
 assert.match(b,/Total: 70 cases\n💰 Amount: ₹35,300\n⚖️ Weight: 705 kg \(0\.7 ton\)\n💡 Order 795 kg more to get a better rate\./);
 assert.doesNotMatch(b,/CASE SALE|grade/i);
 assert.deepEqual(m[0].buttons.map(x=>x.id),['a:ok','a:more','a:cancel']);
 assert.ok(m[0].buttons.every(x=>x.title.length<=20));
 assert.ok(apiBody('1',m[0]).interactive.body.text.length<=1024);
});

test('bill in Hindi and Gujarati; product with no rate says rate on the bill',()=>{
 const q2={...q,more:null,amount:23000,rated:1,lines:[q.lines[0],{...q.lines[1],rate:null,amount:null,from:null}]};
 let b=billMsgs(known,{...fresh(),lang:'hi'},[{brand:'cc',items,q:q2}])[0].body;
 assert.match(b,/वज़न: 705 kg \(0\.7 टन\)/);assert.match(b,/20 केस \(रेट बिल में\)/);assert.match(b,/ये ऑर्डर भेज दें\?/);
 b=billMsgs(known,{...fresh(),lang:'gu'},[{brand:'cc',items,q:q2}])[0].body;
 assert.match(b,/વજન: 705 kg/);assert.doesNotMatch(b,/💡/);
});

test('long bill: text first, then the buttons',()=>{
 const many=Array.from({length:30},(_,i)=>({sku:'250ML THUMS UP MRP 20',qty:i+1,kg:1,rate:460,amount:460*(i+1)}));
 const m=billMsgs(known,{...fresh(),lang:'en'},[{brand:'cc',items,q:{...q,lines:many}}]);
 assert.equal(m.length,2);assert.equal(m[0].type,'text');assert.equal(m[1].type,'buttons');
});

test('cart shows the weight for everyone; none when a product has no weight',()=>{
 let r=step({...fresh(),lang:'en'},P('b:cc'),newc);
 r=step(r.state,P('p:250ML THUMS UP MRP 20'),newc);r=step(r.state,T('50'),newc);
 assert.match(r.replies[0].body,/Total: 50 cases\n⚖️ Weight: 380 kg \(0\.4 ton\)/);
 assert.doesNotMatch(cartText(newc,{...fresh(),cart:[{sku:'NO WEIGHT MRP 5',qty:2,brand:'cc'}]}),/Weight/);
});

test('known party: Send -> bill (quote), Change -> products, yes typed -> order; new customer: no bill',()=>{
 let r=step({...fresh(),lang:'en'},P('b:cc'),known);
 r=step(r.state,P('p:250ML THUMS UP MRP 20'),known);r=step(r.state,T('50'),known);
 r=step(r.state,P('a:send'),known);assert.equal(r.quote,true);assert.ok(!r.submit);
 r=step(r.state,P('a:more'),known);assert.equal(r.replies[0].type,'list');assert.equal(r.state.stage,'product');
 r=step(r.state,P('a:send'),known);assert.equal(r.quote,true);
 r=step(r.state,T('ok'),known);assert.deepEqual(r.submit,{shop:'',city:''});
 let n=step({...fresh(),lang:'en',cart:items.map(c=>({...c,brand:'cc'})),brand:'cc'},P('a:send'),newc);
 assert.ok(!n.quote);assert.equal(n.state.stage,'shop');
});
