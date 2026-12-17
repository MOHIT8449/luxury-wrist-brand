import {test} from 'node:test';
import assert from 'node:assert/strict';
import {step, fresh, inputOf, apiBody, doneText, orderGroups, mainMenu} from '../../supabase/functions/lwb-wa-order/logic.js';
import {feedRows, feedCsv, retailerId, mrpOf, cleanTitle, catalogBrandIds} from '../../supabase/functions/lwb-wa-order/feed.js';

// Shaped like lwb_web_catalog(): Coca-Cola 12 categories, Rajnigandha (tobacco) in boxes.
const img='https://example.test/p.jpg';
const cc=['1.25L CSD','2.25L CSD','250ML CSD','600ML CSD','740ML CSD','AFFORDABLE','CAN CSD','ENERGY','JUICE','MIXER','TONIC','WATER']
 .map((c,i)=>({name:c.replace(' CSD','')+' COKE MRP '+(10+i),brand:'cc',category:c,pcs:24,unit:'CASE',img}));
cc.push({name:'250ML THUMS UP MRP 20',brand:'cc',category:'250ML CSD',pcs:28,unit:'CASE',img});
cc.push({name:'NO PHOTO COKE MRP 20',brand:'cc',category:'WATER',pcs:24,unit:'CASE',img:null});
const rj=[{name:'RAJNIGANDHA SILVER PEARL',brand:'rj',category:'MOUTH FRESHENER',pcs:20,unit:'BOX',img},
 {name:'RAJNIGANDHA 4G MRP 10',brand:'rj',category:'PAN MASALA',pcs:20,unit:'BOX',img}];
const catalog={brands:[{id:'rj',name:'RAJNIGANDHA'},{id:'cc',name:'COCA-COLA'}],skus:[...cc,...rj]};
const known={catalog,party:{name:'SHREE GANESH STORES'},profileName:'Ganesh',catalogOn:true};
const newc={catalog,party:null,profileName:'Rakesh',catalogOn:true};
const T=t=>({kind:'text',text:t}),P=id=>({kind:'pick',id});
const rowsOf=m=>m.sections.flatMap(s=>s.rows);
const thumsId=retailerId('250ML THUMS UP MRP 20');

test('feed: English, Coca-Cola only, MRP x pcs, photo needed',()=>{
 assert.deepEqual(catalogBrandIds(catalog),['cc']);
 const rows=feedRows(catalog);
 assert.equal(rows.length,13);
 assert.ok(rows.every(r=>r.brand==='cc'));
 const t=rows.find(r=>r.sku==='250ML THUMS UP MRP 20');
 assert.equal(t.title,'250ML Thums Up (Case of 28)');assert.equal(t.price,'560.00 INR');assert.equal(t.id,thumsId);
 assert.match(t.description,/^Case of 28 pcs\. MRP Rs 20 per piece/);
 assert.equal(mrpOf('600ML COKE 1 X 24 MRP : 30'),30);assert.equal(mrpOf('CAN 200ML COKE MRP30'),30);
 assert.equal(mrpOf('250ML SALTY LEMON SODA  MRP 10/-'),10);assert.equal(cleanTitle('250ML SALTY LEMON SODA  MRP 10/-'),'250ML Salty Lemon Soda');
 assert.equal(retailerId('250ml  thums up mrp 20'),thumsId);   // same id for the same name
 const csv=feedCsv(catalog).trim().split('\n');
 assert.equal(csv[0],'id,title,description,availability,condition,price,link,image_link,brand,product_type,custom_label_0');
 assert.equal(csv.length,14);assert.ok(!/RAJNIGANDHA/i.test(csv.join('\n')));
});

test('first Hi: English, language buttons, then the catalog and the Rajnigandha line',()=>{
 const r=step(fresh(),T('Hi'),known);
 assert.equal(r.replies[0].type,'buttons');
 assert.match(r.replies[0].body,/^Hello SHREE GANESH STORES 🙏 Welcome to Luxury Wrist Brand\./);
 assert.deepEqual(r.replies[0].buttons.map(b=>[b.id,b.title]),[['l:en','English'],['l:hi','हिंदी'],['l:gu','ગુજરાતી']]);
 assert.equal(r.replies[1].type,'catalog');assert.match(r.replies[1].body,/Add cases with \+/);
 assert.equal(r.replies[2].body,'To order RAJNIGANDHA, type "RAJNIGANDHA".');
 const b=apiBody('91',r.replies[1]);
 assert.equal(b.interactive.type,'catalog_message');assert.equal(b.interactive.action.name,'catalog_message');
 assert.ok(b.interactive.footer.text.length<=60);
});

test('pick Gujarati: kept, later Hi has no language buttons; Language reopens them',()=>{
 let r=step(fresh(),T('Hi'),known);
 r=step(r.state,P('l:gu'),known);
 assert.equal(r.state.lang,'gu');assert.match(r.replies[0].body,/^બરાબર, હવે ગુજરાતીમાં લખીશું\./);assert.match(r.replies[0].body,/\+ થી કેસ ઉમેરો/);
 assert.equal(r.replies[1].body,'RAJNIGANDHA નો ઓર્ડર આપવો હોય તો "RAJNIGANDHA" લખો.');
 r=step(r.state,T('hello'),known);
 assert.equal(r.replies[0].type,'catalog');assert.match(r.replies[0].body,/^નમસ્તે SHREE GANESH STORES 🙏/);
 r=step(r.state,T('Language'),known);assert.deepEqual(r.replies[0].buttons.map(b=>b.id),['l:en','l:hi','l:gu']);
 r=step(r.state,P('l:hi'),known);assert.equal(r.state.lang,'hi');assert.match(r.replies[0].body,/हिंदी में/);
});

test('catalog cart from a known party: bill first, then the order; unknown products left out',()=>{
 const msg={type:'order',order:{catalog_id:'1',text:'jaldi',product_items:[{product_retailer_id:thumsId,quantity:5,item_price:560,currency:'INR'},
  {product_retailer_id:'lwb-gone',quantity:2},{product_retailer_id:retailerId(cc[0].name),quantity:3}]}};
 const inp=inputOf(msg);
 assert.equal(inp.kind,'order');assert.equal(inp.note,'jaldi');
 let r=step({...fresh(),lang:'en'},inp,known);
 assert.ok(!r.submit);assert.equal(r.quote,true);
 r={...step(r.state,P('a:ok'),known),replies:r.replies};
 assert.deepEqual(r.submit,{shop:'',city:''});
 assert.match(r.replies[0].body,/1 product\(s\) in your cart are not available/);
 assert.deepEqual(orderGroups(r.state),[{brand:'cc',items:[{sku:'250ML THUMS UP MRP 20',qty:5},{sku:cc[0].name,qty:3}]}]);
 assert.equal(r.state.note,'jaldi');
 assert.equal(doneText(known,r.state,[{brand:'cc',items:orderGroups(r.state)[0].items,ref:'W-40'}]),
  '✅ Order received: W-40\nCOCA-COLA · 8 cases · 2 products\nRate as shown above. Our team will confirm the delivery. Thank you 🙏');
});

test('catalog cart from a new customer: shop name first, then the order',()=>{
 let r=step({...fresh(),lang:'hi'},{kind:'order',items:[{id:thumsId,qty:2}],note:''},newc);
 assert.ok(!r.submit);assert.equal(r.state.stage,'shop');
 assert.match(r.replies[0].body,/250ML THUMS UP MRP 20 — 2 केस[\s\S]*दुकान का नाम/);
 r=step(r.state,T('Jay Ambe Store, Varachha Surat'),newc);
 assert.deepEqual(r.submit,{shop:'Jay Ambe Store',city:'Varachha Surat'});
 assert.equal(r.state.cart.length,1);
});

test('nothing usable in the cart',()=>{
 const r=step(fresh(),{kind:'order',items:[{id:'lwb-x',qty:1}]},known);
 assert.ok(!r.submit);assert.match(r.replies[0].body,/None of the products/);
});

test('Rajnigandha typed: list chat in boxes',()=>{
 let r=step({...fresh(),lang:'en'},T('rajnigandha'),known);
 assert.equal(r.replies[0].type,'list');assert.deepEqual(rowsOf(r.replies[0]).map(x=>x.title),['RAJNIGANDHA SILVER PEARL','RAJNIGANDHA 4G MRP 10']);
 r=step(r.state,P('p:RAJNIGANDHA 4G MRP 10'),known);assert.match(r.replies[0].body,/how many boxes\?/);
 r=step(r.state,T('1'),known);assert.match(r.replies[0].body,/RAJNIGANDHA 4G MRP 10 — 1 box\nTotal: 1 box/);
});

test('catalog off: brand list; 12 categories go over two pages',()=>{
 const ctx={...known,catalogOn:false};
 let r=step({...fresh(),lang:'en'},T('hi'),ctx);
 assert.equal(r.replies[0].type,'list');assert.match(r.replies[0].body,/Which brand/);
 r=step(r.state,P('b:cc'),ctx);
 let rows=rowsOf(r.replies[0]);
 assert.equal(rows.length,10);assert.equal(rows.at(-1).id,'cp:1');assert.equal(rows[0].title,'1.25L CSD');
 r=step(r.state,P('cp:1'),ctx);rows=rowsOf(r.replies[0]);
 assert.deepEqual(rows.map(x=>x.title),['MIXER','TONIC','WATER']);
 r=step(r.state,P(rows[2].id),ctx);
 assert.deepEqual(rowsOf(r.replies[0]).map(x=>x.title),['WATER COKE MRP 21','NO PHOTO COKE MRP 20']);
});

test('catalog message failed: list chat fallback menu',()=>{
 const st={...fresh(),lang:'en'};
 const fb=mainMenu({...known,catalogOn:false},st);
 assert.equal(fb[0].type,'list');assert.equal(st.stage,'brand');
});
