import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {PGlite} from '@electric-sql/pglite';

// Akhand Anand Bank RTGS form: lwb_rtgs_form_setup.sql on an empty PGlite database + rtgs-form.js (amount in words, sheet).
const ids={admin:'00000000-0000-4000-8000-000000000001',acc:'00000000-0000-4000-8000-000000000002',
  sales:'00000000-0000-4000-8000-000000000003',ticked:'00000000-0000-4000-8000-000000000004',driver:'00000000-0000-4000-8000-000000000005',
  head:'00000000-0000-4000-8000-000000000006',godown:'00000000-0000-4000-8000-000000000007'};
const roles={admin:'admin',acc:'accounts',sales:'sales',ticked:'sales',driver:'driver',head:'manager',godown:'warehouse'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.lwb_user_page_access(user_id uuid,extra text[]);
CREATE FUNCTION public.lwb_has_page(p text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS(SELECT 1 FROM public.lwb_user_page_access a WHERE a.user_id=auth.uid() AND p=ANY(a.extra)) $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated;
`);
for(const [k,id] of Object.entries(ids))await db.query('insert into user_profiles values($1,$2,true,$3)',[id,roles[k],k]);
await db.query("insert into lwb_user_page_access values($1,ARRAY['rtgs-form.html'])",[ids.ticked]);
const sql=await readFile(new URL('../../lwb_rtgs_form_setup.sql',import.meta.url),'utf8');
// The live table of 21 Dec (amount, day and 6 cheque digits required), so the change to it is tested too.
await db.exec(`CREATE TABLE public.lwb_rtgs_party(id bigserial primary key,data jsonb not null,created_by uuid default auth.uid(),created_at timestamptz not null default now(),updated_by uuid,updated_at timestamptz not null default now(),removed_at timestamptz,removed_by uuid);
CREATE TABLE public.lwb_rtgs_print(id bigserial primary key,party_id bigint references public.lwb_rtgs_party(id),snap jsonb not null,mode text not null CHECK (mode IN ('RTGS','NEFT')),
  amount numeric(14,2) not null CHECK (amount > 0),charges numeric(12,2),cheque text not null CHECK (cheque ~ '^[0-9]{6}$'),pay_date date not null,printed_by uuid default auth.uid(),printed_at timestamptz not null default now())`);
await db.exec(sql);await db.exec(sql); // safe to run again
const as=async(who,q,p=[])=>{
  await db.exec("RESET ROLE");await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]]);
  await db.exec("SET ROLE authenticated");try{return (await db.query(q,p)).rows}finally{await db.exec("RESET ROLE")}};
const fails=async(who,q,p,re)=>{await assert.rejects(as(who,q,p),re)};

test('only Admin, Accounts, Sales Head and ticked logins use the form', async()=>{
  for(const w of ['admin','acc','head','ticked'])assert.ok((await as(w,'select lwb_rtgs_list() j'))[0].j);
  for(const w of ['sales','driver','godown'])await fails(w,'select lwb_rtgs_list()',[],/Admin, Accounts and Sales Head only/);
  await fails('admin','select * from lwb_rtgs_party',[],/permission denied/);
});

test('our account and a party are saved once, cleaned and checked', async()=>{
  await fails('acc',"select lwb_rtgs_save($1)",[{kind:'FROM',data:{acc_name:'LWB',acc_no:'12'}}],/6 to 14 digits/);
  await as('acc',"select lwb_rtgs_save($1)",[{kind:'FROM',data:{branch:'Katargam',acc_name:' LUXURY  WRIST ',acc_no:'0021 0110 012345',phone:'+91 98765 43210'}}]);
  await fails('acc',"select lwb_rtgs_save($1)",[{kind:'TO',data:{ben_name:'HCCB',ben_acc:'50200012345678',ben_ifsc:'HDFC123',ben_bank:'HDFC'}}],/IFSC/);
  const [{id}]=await as('acc',"select lwb_rtgs_save($1) id",[{kind:'TO',data:{ben_name:'HCCB',ben_acc:'5020 0012345678',ben_ifsc:'hdfc0000123',ben_bank:'HDFC Bank',ben_branch:'Surat',ben_addr:'Ring Road'}}]);
  const [{j}]=await as('admin','select lwb_rtgs_list() j');
  assert.deepEqual(j.from,{branch:'Katargam',acc_name:'LUXURY WRIST',acc_no:'00210110012345',phone:'9876543210'});
  assert.equal(j.to[0].id,Number(id));assert.equal(j.to[0].ben_ifsc,'HDFC0000123');assert.equal(j.to[0].ben_acc,'50200012345678');
});

test('each print keeps amount, cheque and a copy of the details', async()=>{
  const [{j:{to}}]=await as('acc','select lwb_rtgs_list() j');const id=to[0].id;
  await fails('acc','select lwb_rtgs_print($1)',[{to_id:id,mode:'RTGS',amount:'500',cheque:'12'}],/first 4 digits/);
  await fails('acc','select lwb_rtgs_print($1)',[{to_id:id,mode:'RTGS',amount:'0',cheque:'004512'}],/amount/i);
  await as('acc','select lwb_rtgs_print($1)',[{to_id:id,mode:'RTGS',amount:'1234567.5',charges:'25',cheque:'004512',pay_date:'2026-12-22'}]);
  await as('acc','select lwb_rtgs_remove($1)',[id]);
  const [{j}]=await as('admin','select lwb_rtgs_list() j');
  assert.equal(j.to.length,0);
  assert.equal(j.log.length,1);const l=j.log[0];
  assert.equal(Number(l.total),1234592.5);assert.equal(l.cheque,'004512');assert.equal(l.party,'HCCB');assert.equal(l.snap.acc_no,'00210110012345');
  await fails('acc','select lwb_rtgs_print($1)',[{to_id:id,mode:'RTGS',amount:'5',cheque:'004513'}],/party/);
});

test('amount, day and last 2 cheque digits can be blank; the rest is required', async()=>{
  const [{id}]=await as('acc',"select lwb_rtgs_save($1) id",[{kind:'TO',data:{ben_name:'BLANK CO',ben_acc:'123456789012',ben_ifsc:'ICIC0000456',ben_bank:'ICICI Bank',ben_branch:'Surat',ben_addr:'Ring Road'}}]);
  const pr=o=>as('acc','select lwb_rtgs_print($1)',[{to_id:id,mode:'RTGS',amount:null,cheque:'0045',pay_date:'2026-12',...o}]);
  await pr({});
  let l=(await as('acc','select lwb_rtgs_list() j'))[0].j.log[0];
  assert.deepEqual([l.amount,l.total,l.cheque,l.pay_date],[null,null,'0045','2026-12']);
  await pr({amount:'250000',cheque:'004512',pay_date:'2026-12-24'});
  l=(await as('acc','select lwb_rtgs_list() j'))[0].j.log[0];
  assert.deepEqual([Number(l.total),l.cheque,l.pay_date],[250000,'004512','2026-12-24']);
  for(const c of ['','004','00451'])await assert.rejects(pr({cheque:c}),/first 4 digits/);
  for(const d of ['','2026','2026-1'])await assert.rejects(pr({pay_date:d}),/month and year/);
  await assert.rejects(pr({amount:'-5'}),/not right/);await assert.rejects(pr({pay_date:'2026-13'}));
  await fails('acc',"select lwb_rtgs_save($1)",[{kind:'TO',data:{ben_name:'X Y',ben_acc:'123456789012',ben_ifsc:'ICIC0000456',ben_bank:'ICICI',ben_branch:'Surat'}}],/address is required/);
  await fails('acc',"select lwb_rtgs_save($1)",[{kind:'FROM',data:{branch:'Katargam',acc_name:'LWB',acc_no:'123456'}}],/10 digits/);
  await as('acc','select lwb_rtgs_remove($1)',[id]);
});

test('Sales Head can add a party, print and remove it', async()=>{
  const [{id}]=await as('head',"select lwb_rtgs_save($1) id",[{kind:'TO',data:{ben_name:'DS GROUP',ben_acc:'123456789012',ben_ifsc:'ICIC0000456',ben_bank:'ICICI Bank',ben_branch:'Surat',ben_addr:'Ring Road'}}]);
  await as('head','select lwb_rtgs_print($1)',[{to_id:id,mode:'NEFT',amount:'150000',cheque:'004514',pay_date:'2026-12-24'}]);
  const [{j}]=await as('head','select lwb_rtgs_list() j');
  assert.equal(j.log[0].party,'DS GROUP');assert.equal(j.log[0].by_name,'head');
  await as('head','select lwb_rtgs_remove($1)',[id]);
  assert.equal((await as('head','select lwb_rtgs_list() j'))[0].j.to.length,0);
});

const ctx={window:{}};vm.createContext(ctx);
vm.runInContext(await readFile(new URL('../../rtgs-form.js',import.meta.url),'utf8'),ctx);
const R=ctx.window.LWBRtgs;

test('amount in words, Indian system', ()=>{
  assert.equal(R.words(1234567.5),'Rupees Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven and Fifty Paise Only');
  assert.equal(R.words(200000),'Rupees Two Lakh Only');
  assert.equal(R.words(105000000),'Rupees Ten Crore Fifty Lakh Only');
  assert.equal(R.words(1001),'Rupees One Thousand One Only');
  assert.equal(R.words(0.75),'Rupees Zero and Seventy Five Paise Only');
  assert.equal(R.words(0),'');
  assert.equal(R.inr(845000),'8,45,000.00');
});

test('printed sheet: one character per box, words, both RTGS ticks', ()=>{
  const h=R.sheet({acc_no:'00210110012345',ben_ifsc:'HDFC0000123',ben_name:'A & B <Co>'},{mode:'RTGS',amount:250000,cheque:'004512',date:'2026-12-22'});
  assert.match(h,/<i>H<\/i><i>D<\/i><i>F<\/i><i>C<\/i>/);
  assert.match(h,/<i>2<\/i><i>2<\/i><i>1<\/i><i>2<\/i><i>2<\/i><i>0<\/i><i>2<\/i><i>6<\/i>/);
  assert.match(h,/Rupees Two Lakh Fifty Thousand Only/);
  assert.match(h,/A &amp; B &lt;Co&gt;/);
  assert.equal((h.match(/rf-tick">✓/g)||[]).length,2);
  assert.doesNotMatch(h,/[\u0900-\u097F]/);
});

test('blank parts stay as empty boxes on the paper', ()=>{
  const h=R.sheet({acc_no:'00210110012345'},{mode:'RTGS',amount:'',charges:'',cheque:'0045',date:'2026-12'});
  assert.equal((h.match(/<i><\/i><i><\/i><i>1<\/i><i>2<\/i><i>2<\/i><i>0<\/i><i>2<\/i><i>6<\/i>/g)||[]).length,2);
  assert.match(h,/<i>0<\/i><i>0<\/i><i>4<\/i><i>5<\/i><i><\/i><i><\/i>/);
  assert.doesNotMatch(h,/Rupees|NaN|0\.00|_/);
  assert.equal(R.dshow('2026-12'),'--/12/2026');
});

test('menu and page let in the same roles as the database', async()=>{
  const read=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
  const menu=(await read('erp-shell.js')).split('\n').find(l=>l.includes('h:"rtgs-form.html"'));
  assert.deepEqual(/\br:"([^"]*)"/.exec(menu)[1].split(' ').sort(),['accounts','admin','manager']);
  const gate=/!(\[[^\]]*\])\.includes\(role\)/.exec(await read('rtgs-form.html'))[1];
  assert.deepEqual(JSON.parse(gate).sort(),['accounts','admin','manager']);
});
