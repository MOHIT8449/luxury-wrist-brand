// Monthly account: sums (stts-account.js), lwb_stts_account_setup.sql on PGlite, and the real page with made-up numbers (SHOTS=folder).
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import '../../stts-account.js';
import {serve,page,chromium} from '../sku-price-scheme/harness.mjs';
const {build,termsOn,matcher}=globalThis.LWBSttsAcc,D='2027-01-';
const pack=(id,name,cc,rate,now,sku,cat,terms=[])=>({id,name,case_config:cc,rate,now:{mepd:0,qps:0,wpl:0,...now},skus:sku.map(s=>({sku:s,cat})),terms,rates:[]});
const oms=(v,from,mode='cash')=>({f:'oms',mode,v,from,to:null});
const data=()=>({start:'2027-01-01',mepd:[],mepd_pct:0,links:{},sales_to:D+'20',stts_to:D+'20',
  packs:[pack('w','KW 1L MRP.20',15,180,{gr:200,mode:'cash',oms:40},['1L KINLEY MRP 20'],'WATER',[oms(35,'2026-12-01'),oms(40,D+'11')]),
    pack('c','250ML CSD MRP.20',28,455,{gr:496,mode:'bottles',oms:3,mepd:1},['250ML SPRITE MRP 20','250ML COKE MRP 20'],'250ML CSD')],
  sold:[{sku:'1L KINLEY MRP 20',day:D+'05',q:10000,amt:1750000,roi:0},{sku:'1L KINLEY MRP 20',day:D+'15',q:5000,amt:900000,roi:0},{sku:'250ML SPRITE MRP 20',day:D+'06',q:1000,amt:450000,roi:0}],
  punched:[{item:'1LPLBTN1X15 Kinley NEWF 20.00',brand:'Kinley Water',day:D+'06',paid:6000,free:0},{item:'1LPLBTN1X15 Kinley NEWF 20.00',brand:'Kinley Water',day:D+'16',paid:4000,free:0},
    {item:'250MLPLBTN1X28 Sprite MRCG 20.00',brand:'Sprite',day:D+'07',paid:700,free:75}],
  stts:[{item:'1LPLBTN1X15 Kinley NEWF 20.00',type:'Amount off line item',day:D+'16',amt:340000},{item:'250MLPLBTN1X28 Sprite MRCG 20.00',type:'Free goods (Exclusive)',day:D+'07',amt:35091}]});

test('Mohit\'s sums: free bottle claim 50.13, cash off in full, margin = bill rate - landing',()=>{
  const d=data(),[w,c]=d.packs;
  assert.equal(termsOn(c,D+'05',d).claim,50.13);assert.equal(termsOn(c,D+'05',d).land,442.26);
  assert.deepEqual([termsOn(w,D+'10',d).claim,termsOn(w,D+'11',d).claim,termsOn(w,D+'11',d).land],[35,40,160]);
  const f=pack('x','X',28,0,{gr:496,mode:'bottles',oms:3.2},[],''),t=termsOn(f,D+'05',d);assert.equal(Math.round(100*(1+t.ratio)*100)/100,111.43)});   // 100 + free = company stock out

test('a month: sold, billed, not billed, to take, left, real margin',()=>{
  const A=build(data(),'2027-01'),[w,c]=A.rows;
  assert.deepEqual([w.sold,w.punched,w.open,w.held],[15000,10000,5000,200000]);
  assert.deepEqual([w.due,w.got,w.left],[6000*35+4000*40,340000,30000]);assert.deepEqual([w.gave,w.gotPer,w.diff],[37,34,-3]);
  assert.equal(w.rate,176.67);assert.equal(w.land,163.33);assert.equal(w.margin,13.33);assert.equal(w.real,10.33);
  assert.deepEqual(w.periods.map(p=>[p.txt,p.sold,p.paid]),[['₹35',10000,6000],['₹40',5000,4000]]);
  assert.deepEqual([c.open,c.due,c.left,c.stockOut,c.openFree],[300,35091,0,775,32.14]);assert.equal(c.margin,7.74);assert.equal(c.real,7.74);
  assert.equal(A.total.left,30000);assert.deepEqual(A.unmatched,[])});

test('what is open goes to the next month; bills after the last STTS date do not lower the margin',()=>{
  const d=data();d.punched.push({item:'1LPLBTN1X15 Kinley NEWF 20.00',day:'2027-02-03',paid:5000,free:0});
  const w=build(d,'2027-02').rows.find(r=>r.id==='w');
  assert.deepEqual([w.bfCases,w.punched,w.open,w.bfMoney,w.due,w.wait,w.diff],[5000,5000,0,30000,200000,200000,null]);
  assert.equal(build(d,'2027-01').rows[0].open,5000)});

test('company items find our SKU; an unknown item is shown, not lost',()=>{
  const p=[['A',['250ML MAAZA MRP 20']],['B',['250ML PULPY ORANGE MRP 25']],['C',['250ML SODA MRP 10']],['D',['750ML SODA MRP 20']],['E',['250ML COKE MRP 20']],['F',['ZERO 250ML COKE MRP 10']],['G',['CAN 300ML COKE MRP 40']]].map(([id,s])=>({id,name:id,skus:s.map(sku=>({sku}))}));
  const f=matcher(p,{'999MLX':'G'}),g=(i,b)=>f(i,b)?.pack.id;
  assert.deepEqual(['250MLPLBTN1X30 Maaza Mang (NC) MBMP 20.0','250MLPLBTN1X30 MM PULPY ORG (NC) MAHA 25','750MLPLBTN1X24 Kinley Club Soda NORM 20.','250MLPLBTN1X28 Coke RCG 20.00','999MLX New'].map(i=>g(i)),['A','B','D','E','G']);
  const d=data();d.punched.push({item:'2LPLBTN1X9 Sprite 95.00',day:D+'08',paid:10,free:0});assert.deepEqual(build(d,'2027-01').unmatched,[{item:'2LPLBTN1X9 Sprite 95.00',cases:10,amt:0}])});

test('SQL: loaded cases by the day they left, Sales Register, STTS; office roles only',async()=>{
  const db=new PGlite(),id=n=>'00000000-0000-4000-8000-00000000000'+n;
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('t.u',true),'')::uuid $$;
    CREATE TABLE user_profiles(id uuid,role text,active boolean,full_name text);
    INSERT INTO user_profiles VALUES('${id(1)}','accounts',true,'A'),('${id(2)}','sales',true,'S');
    CREATE TABLE lwb_rate_settings(id int,mepd_pct numeric);INSERT INTO lwb_rate_settings VALUES(1,0);
    CREATE TABLE lwb_rate_slabs(code text,is_base boolean,active boolean);INSERT INTO lwb_rate_slabs VALUES('s3',true,true),('s7',false,true);
    CREATE TABLE lwb_rate_packs(id uuid,sort_no int,pack_name text,case_config numeric,gr numeric,mepd_pct numeric,free_bottle numeric,oms numeric,qps numeric,wpl numeric,slab3_rate numeric,active boolean);
    INSERT INTO lwb_rate_packs VALUES('${id(5)}',1,'KW 1L MRP.20',15,200,0,0,40,0,0,180,true);
    CREATE TABLE lwb_rate_pack_skus(sku_key text,pack_id uuid);INSERT INTO lwb_rate_pack_skus VALUES('1L KINLEY MRP 20','${id(5)}');
    CREATE TABLE sku_master(sku_name text,category text);INSERT INTO sku_master VALUES('1L Kinley MRP 20','WATER');
    CREATE TABLE lwb_pack_terms(id bigserial,pack_id uuid,field text,mode text,value numeric,valid_from date,valid_to date,created_at timestamptz default now());
    INSERT INTO lwb_pack_terms(pack_id,field,mode,value,valid_from) VALUES('${id(5)}','oms','cash',35,'2026-12-01'),('${id(5)}','oms','cash',40,'2027-01-11');
    CREATE TABLE lwb_rate_history(id bigserial,created_at timestamptz,valid_from date,rows jsonb);
    INSERT INTO lwb_rate_history(created_at,valid_from,rows) VALUES('2026-12-01','2026-12-01','[{"name":"KW 1L MRP.20","s3":178}]');
    CREATE TABLE lwb_mepd_schemes(categories text[],mepd_pct numeric,valid_from date,valid_to date,created_at timestamptz);
    CREATE TABLE orders(id int,status text,created_at timestamptz);CREATE TABLE order_items(order_id int,sku_name text,loaded_qty numeric,rate numeric,roi_used numeric);
    CREATE TABLE dispatch_assignments(order_id int,loading_completed_at timestamptz);CREATE TABLE lwb_admin_order_marks(order_id int,kind text,mark_date date,marked_at timestamptz);
    INSERT INTO orders VALUES(1,'loaded','2026-12-31 10:00+05:30'),(2,'loaded','2027-01-04 10:00+05:30'),(3,'cancelled','2027-01-04 10:00+05:30'),(4,'approved','2027-01-04 10:00+05:30'),(5,'loaded','2026-12-30 10:00+05:30');
    INSERT INTO order_items VALUES(1,'1L Kinley MRP 20',100,175,0),(2,'1L KINLEY MRP 20',50,180,5),(3,'1L KINLEY MRP 20',9,180,0),(4,'1L KINLEY MRP 20',0,180,0),(5,'1L KINLEY MRP 20',7,180,0);
    INSERT INTO dispatch_assignments VALUES(1,'2027-01-01 00:30+05:30');`);   // order 1: made in December, left on 1 January IST
  await db.exec((await readFile(new URL('../../lwb_stts_ledger_setup.sql',import.meta.url),'utf8')));
  const sql=await readFile(new URL('../../lwb_stts_account_setup.sql',import.meta.url),'utf8');await db.exec(sql);await db.exec(sql);
  await db.exec(`INSERT INTO lwb_stts_sales(doc,line_no,day,item,brand,pc,free) VALUES('B1',1,'2027-01-02','1LPLBTN1X15 Kinley NEWF 20.00','Kinley Water',60,false),('B0',1,'2026-12-30','1LPLBTN1X15 Kinley NEWF 20.00','Kinley Water',99,false);
    INSERT INTO lwb_stts_claims(doc_type,doc,day,sale_type,item,pc,amt) VALUES('SI','B1','2027-01-02','Amount off line item','1LPLBTN1X15 Kinley NEWF 20.00',60,2100),('PI','P1','2027-01-02','Margin','1LPLBTN1X15 Kinley NEWF 20.00',60,9999);`);
  const as=async u=>{await db.query("select set_config('t.u',$1,false)",[id(u)]);await db.exec('SET ROLE authenticated');try{return (await db.query("select public.lwb_stts_account('2027-01-31') r")).rows[0].r}finally{await db.exec('RESET ROLE')}};
  await assert.rejects(as(2),/Only Admin/);
  const r=build(await as(1),'2027-01').rows;assert.equal(r.length,1);
  assert.deepEqual([r[0].sold,r[0].punched,r[0].open,r[0].due,r[0].got,r[0].left],[150,60,90,2100,2100,0]);
  assert.equal(r[0].margin,13.33);await db.close()});   // (100 x 175 + 50 x 180 + 50 x ROI 5) / 150 - 165

const skip=!chromium,s=await serve(),b=skip?null:await chromium.launch();after(async()=>{if(b)await b.close();s.close()});
for(const [n,w,h] of [['web',1440,900],['tablet',820,1100],['phone',390,844],['small',360,640]])test('page: '+n,{skip},async()=>{
  const x=await page(b,s.url,{user_profiles:[{id:'u1',full_name:'TEST',role:'admin',active:true}],rpc:{lwb_stts_account:data(),lwb_stts_data:{sales:[],claims:[],uploads:[],links:{},packs:[],rates:[]}}},{viewport:{width:w,height:h},deviceScaleFactor:process.env.SHOTS?2:1}),p=x.p;
  await p.goto(s.url+'/stts-ledger.html');await p.waitForSelector('[data-acc="w"]');
  assert.equal(await p.isVisible('#kpis'),false);assert.match(await p.textContent('.sa-k'),/15,000|16,000 cases/);
  const shot=k=>process.env.SHOTS?p.screenshot({path:process.env.SHOTS+'/'+n+'-'+k+'.png',fullPage:w<1000}):null;await p.waitForTimeout(200);await shot('acc-1');
  await p.click('[data-acc="w"]');assert.match(await p.textContent('.sa-d'),/15,000 sold − 10,000 billed = 5,000 cases/);await shot('acc-2');
  const over=await p.evaluate(()=>[document.documentElement.scrollWidth-innerWidth,[...document.querySelectorAll('.sa-r>span,.sa-k div')].filter(e=>e.scrollWidth>e.clientWidth+1).length]);assert.deepEqual(over,[0,0]);
  await p.click('[data-t="PROB"]');assert.equal(await p.isVisible('.sa-k'),false);assert.deepEqual(x.errs,[]);await x.close()});
