import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {step, fresh, wake, billMsgs, apiBody, orderGroups} from '../../supabase/functions/lwb-wa-order/logic.js';
import {billSvg, billDate, latin} from '../../supabase/functions/lwb-wa-order/bill-image.js';
import {pageCart, pageState, pageCartOf, pageSkus, pageLink, pageDetails} from '../../supabase/functions/lwb-wa-order/page.js';

// Order page (26 Dec 2026): all products on one page, bill and Confirm order in the chat.
const catalog={brands:[{id:'cc',name:'COCA-COLA'},{id:'rg',name:'RAJNIGANDHA'}],skus:[
 {name:'250ML COKE MRP 20',brand:'cc',category:'250ML CSD',pcs:28,kg:7.6},{name:'2.25L COKE MRP 90',brand:'cc',category:'2.25L CSD',pcs:9,kg:21.5},
 {name:'RG 2.2GM',brand:'rg',category:'PAN MASALA',pcs:48,unit:'BOX'}]};
const newc={catalog,party:null,profileName:'A',catalogOn:true,pageOn:true},known={...newc,party:{name:'ANAND TRADERS'}};
const T=t=>({kind:'text',text:t}),P=id=>({kind:'pick',id});
const paged=(st,ctx)=>pageState(st,catalog,pageCart(catalog,[{sku:'250ML COKE MRP 20',qty:10}]));

test('Hi: language buttons, then the page button, for new and known numbers; Rajnigandha stays in the chat',()=>{
 for(const c of [newc,known]){
  const r=step(null,T('Hi'),c);
  assert.deepEqual(r.replies.map(x=>x.type),['buttons','page']);assert.deepEqual(r.replies[0].buttons.map(b=>b.id),['l:en','l:hi','l:gu']);
  assert.match(r.replies[1].body,/type "RAJNIGANDHA"/);
 }
 assert.equal(step({...fresh()},T('rajnigandha'),newc).replies[0].type,'list');
 assert.equal(step({...fresh()},T('coca cola'),newc).replies[0].type,'page');
 assert.equal(step(null,T('Hi'),{...newc,pageOn:false,catalogOn:false}).replies[0].type,'buttons');
});
test('typing a language name changes the language',()=>{
 const r=step({...fresh()},T('ગુજરાતી'),newc);assert.equal(r.state.lang,'gu');assert.equal(r.replies[0].type,'page');assert.match(r.replies[0].body,/ગુજરાતી/);
});
test('button message is a Meta cta_url within the limits',()=>{
 for(const lang of ['en','hi','gu']){
  const m=step({...fresh(),lang},T('Hi'),newc).replies.at(-1),b=apiBody('919',{...m,type:'cta',url:pageLink('a'.repeat(64))}).interactive;
  assert.equal(b.type,'cta_url');assert.equal(b.action.name,'cta_url');assert.equal(b.action.parameters.display_text,m.button);
  assert.ok([...m.button].length<=20&&m.footer.length<=60);assert.match(b.action.parameters.url,/^https:\/\/luxurywristbrand\.com\/wa-order#a{64}$/);
 }
});
test('page cart: only products of the page, whole cases, once each',()=>{
 assert.deepEqual(pageCart(catalog,[{sku:'250ML COKE MRP 20',qty:5},{sku:'250ML COKE MRP 20',qty:7},{sku:'RG 2.2GM',qty:3},{sku:'NOPE',qty:3},{sku:'2.25L COKE MRP 90',qty:1.5},{sku:'2.25L COKE MRP 90',qty:-1},null]),
  [{sku:'250ML COKE MRP 20',qty:7,brand:'cc'}]);
 assert.deepEqual(pageCart(catalog,'x'),[]);assert.equal(pageSkus(catalog).length,2);
});
test('new number: bill, Confirm asks the shop once, then the order goes',()=>{
 let r=step(paged(fresh()),P('a:ok'),newc);
 assert.ok(!r.submit);assert.equal(r.state.stage,'shop');
 r=step(r.state,T('Jay Ambe Store, Varachha'),newc);
 assert.deepEqual(r.submit,{shop:'Jay Ambe Store',city:'Varachha'});assert.equal(r.state.quoted,true);
 assert.ok(step(paged({...fresh(),shop:'Jay Ambe'}),P('a:ok'),newc).submit);
 const m=billMsgs(newc,paged(fresh()),[{brand:'cc',items:[{sku:'250ML COKE MRP 20',qty:10}],q:{lines:[{sku:'250ML COKE MRP 20',qty:10,rate:455,amount:4550}],amount:4550,kg:76}}]);
 assert.match(m[0].body,/10 cases × ₹455 = ₹4,550/);assert.doesNotMatch(m[0].body,/your account|grade/i);
});
test('known party: Confirm sends it; Change opens the page with the same cases',()=>{
 assert.ok(step(paged(fresh()),P('a:ok'),known).submit);
 const r=step(paged(fresh()),P('a:more'),known);
 assert.equal(r.replies[0].type,'page');assert.deepEqual(pageCartOf(r.state,catalog),[{sku:'250ML COKE MRP 20',qty:10}]);
 assert.equal(step(r.state,P('a:send'),newc).quote,true);
});
test('a Rajnigandha cart from the chat is kept beside the page cart',()=>{
 const st=paged({...fresh(),brand:'rg',cart:[{sku:'RG 2.2GM',qty:2}]});
 assert.deepEqual(orderGroups(st).map(g=>g.brand),['rg','cc']);
});

test('Hi starts fresh at any step, also when a number or the shop name was asked',()=>{
 const qty={...fresh(),lang:'en',brand:'cc',stage:'qty',sku:'250ML COKE MRP 20'};
 for(const t of ['Hi','hi 🙏','Hello!','नमस्ते','કેમ છો','order'])for(const st of [qty,{...qty,stage:'shop'}])
  assert.equal(step(st,T(t),newc).replies.at(-1).type,'page',t);
 assert.equal(step(qty,T('10'),newc).state.cart[0].qty,10);
 const shop=step({...paged(fresh()),stage:'shop'},T('Hi-Tech Store, Adajan'),newc);assert.equal(shop.submit.shop,'Hi-Tech Store');
 const r=step(paged(fresh()),T('Hi'),newc);assert.equal(r.replies.at(-1).type,'page');assert.equal(pageCartOf(r.state,catalog)[0].qty,10);
 assert.equal(step({...fresh(),brand:'cc'},P('c:0'),newc).replies.at(-1).type,'page');
 assert.equal(step({...fresh(),brand:'rg',stage:'product'},P('p:RG 2.2GM'),newc).state.stage,'qty');
});
test('5 minutes without a message: next message is a new chat; a bill waiting for Confirm is not lost',()=>{
 const MIN=60e3,half={...fresh(),lang:'hi',shop:'Jay Ambe',brand:'rg',stage:'qty',sku:'RG 2.2GM',cart:[{sku:'RG 2.2GM',qty:2,brand:'rg'}]};
 assert.equal(wake(half,T('5'),4*MIN).state,half);
 let w=wake(half,T('5'),6*MIN);assert.deepEqual([w.state.cart,w.state.stage,w.state.lang,w.state.shop],[[],'idle','hi','Jay Ambe']);
 assert.equal(step(w.state,w.input,newc).replies.at(-1).type,'page');
 w=wake(half,P('p:RG 2.2GM'),6*MIN);assert.equal(step(w.state,w.input,newc).replies.at(-1).type,'page');
 const bill=paged(fresh());
 for(const i of [P('a:ok'),P('a:more'),T('ok')])assert.equal(wake(bill,i,60*MIN).state,bill);
 w=wake(bill,P('a:ok'),60*MIN);assert.ok(step(w.state,w.input,known).submit);
 assert.equal(wake({...bill,stage:'shop'},T('Jay Ambe, Surat'),20*MIN).state.cart.length,1);
 assert.equal(wake(bill,T('Hi'),6*MIN).state.cart.length,0);
 w=wake(bill,P('a:ok'),7*60*MIN);assert.equal(step(w.state,w.input,known).replies.at(-1).type,'page');
 assert.equal(wake(null,T('Hi'),0).state.stage,'idle');
});

test('details of a new number: firm, name and location or address; Confirm without them opens the page, not a question',()=>{
 const d={firm:' Jay  Ambe ',name:'Ramesh',area:'Varachha',address:'12, Main Road'};
 assert.deepEqual(pageDetails({...d,mobile:'9'}),{firm:'Jay Ambe',name:'Ramesh',area:'Varachha',address:'12, Main Road',geo_lat:null,geo_lng:null,geo_acc:null});
 const g={lat:21.2,lng:72.85,acc:19.6},n={firm:'Jay Ambe',name:'Ramesh'};
 assert.deepEqual(pageDetails({...n,geo:g}),{...n,area:null,address:null,geo_lat:21.2,geo_lng:72.85,geo_acc:20});
 for(const x of [{acc:101},{acc:null},{lat:51},{lng:'72.85'},{lat:NaN},{lat:0,lng:0}]){assert.equal(pageDetails({...n,geo:{...g,...x}}),null,JSON.stringify(x));assert.equal(pageDetails({...d,geo:{...g,...x}}).geo_lat,null);}
 assert.equal(pageDetails({firm:'Jay Ambe',geo:g}),null);
 assert.ok(pageDetails({...d,firm:'જય અંબે',name:'रमेश'}));
 for(const k of Object.keys(d))for(const v of ['',' ','1234567','www.x.com spam',null])assert.equal(pageDetails({...d,[k]:v}),null,k+v);
 assert.equal(pageDetails(null),null);assert.equal(pageDetails('x'),null);
 const need={...newc,needDetails:true};
 for(const [st,i] of [[paged(fresh()),P('a:ok')],[paged(fresh()),T('ok')],[{...paged(fresh()),stage:'shop'},T('Jay Ambe, Surat')]]){
  const r=step(st,i,need);assert.equal(r.submit,undefined);assert.equal(r.replies[0].type,'page');assert.match(r.replies[0].body,/firm name/);assert.equal(pageCartOf(r.state,catalog)[0].qty,10);
 }
 assert.ok(step({...paged(fresh()),shop:'JAY AMBE',city:'VARACHHA'},P('a:ok'),newc).submit);
 assert.equal(step(paged(fresh()),P('a:cancel'),need).state.cart.length,0);
 assert.equal(step({...fresh(),brand:'rg',stage:'shop',cart:[{sku:'RG 2.2GM',qty:2,brand:'rg'}]},T('Jay Ambe, Surat'),need).submit.shop,'Jay Ambe');
});

test('bill photo: same lines and totals as the bill, then a short message with the buttons; no photo = text bill',async()=>{
 const q={lines:[{sku:'250ML COKE MRP 20',qty:10,rate:455,amount:4550},{sku:'A & B <X>',qty:2,rate:null,amount:null}],amount:4550,kg:1954.75,pallets:2.09};
 const s=billSvg({date:billDate(Date.UTC(2026,11,26,8,0)),customer:'Jay Ambe',brand:'Coca-Cola',unit:'case',q,items:[],pcs:{'250ML COKE MRP 20':28}});
 assert.ok(s.includes((await readFile(new URL('../../assets/lwb-mark.svg',import.meta.url),'utf8')).match(/<path.*(?=<\/svg>)/s)[0]),'our logo');
 for(const x of ['26/12/2026, 01:30 PM','Jay Ambe','Coca-Cola','>250ML COKE<','MRP ₹20','28 pcs in a case','>₹455<','>₹4,550<','A &amp; B &lt;X&gt;','On call','12 cases  ·  1,955 kg'])assert.ok(s.includes(x),x);
 assert.ok(billSvg({date:'x',customer:'',unit:'box',q:null,items:[{sku:'4GM 20/- ( BOX MRP 1040 )',qty:3}]}).includes('4GM 20/- ( BOX MRP 1040 )'));
 assert.equal(billDate(Date.UTC(2026,11,25,18,30)),'26/12/2026, 12:00 AM');
 assert.ok(billSvg({date:'x',customer:'',q:null,items:[{sku:'RG 2.2GM',qty:3}]}).includes('3 cases'));
 assert.ok(latin('JAY AMBE & CO. (SURAT)')&&!latin('જય અંબે')&&!latin('जय अंबे'));
 const st=paged(fresh()),qs=[{brand:'cc',items:[{sku:'250ML COKE MRP 20',qty:10}],q}];
 for(const lang of ['en','hi','gu']){
  const m=billMsgs(newc,{...st,lang},qs,['77']);
  assert.deepEqual(m.map(x=>x.type),['image','buttons']);assert.equal(apiBody('91',m[0]).image.id,'77');
  assert.match(m[1].body,/4,550/);assert.equal(m[1].buttons.length,3);assert.ok(m[1].body.length<1024);
 }
 for(const p of [null,[]])assert.match(billMsgs(newc,st,qs,p)[0].body,/250ML COKE MRP 20/);
});

test('language picked: page in it; a waiting bill comes again; the page has every word in Hindi and Gujarati',async()=>{
 let r=step(step(null,T('Hi'),newc).state,P('l:hi'),newc);assert.equal(r.state.lang,'hi');assert.deepEqual(r.replies.map(x=>x.type),['page']);
 assert.equal(step(r.state,T('Hi'),newc).replies[1].button,'ऑर्डर पेज खोलें');
 r=step(paged(fresh()),P('l:gu'),newc);assert.equal(r.quote,true);assert.equal(r.state.stage,'confirm');assert.equal(r.state.cart.length,1);
 r=step({...paged(fresh()),stage:'brand'},P('l:gu'),newc);assert.equal(r.replies[0].type,'page');assert.equal(r.state.cart.length,1);
 const h=await readFile(new URL('../../wa-order.html',import.meta.url),'utf8');
 const W=new Function(h.slice(h.indexOf('const WORDS='),h.indexOf('let lang="en"'))+'return WORDS')();
 for(const [k,v] of Object.entries(W)){assert.equal(v.length,2,k);assert.ok(v.every(Boolean),k);}
 for(const m of h.matchAll(/\bT\("([^"]+)"\)/g))assert.ok(W[m[1]],m[1]);
});
