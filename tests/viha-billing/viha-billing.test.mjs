import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {db,as,one,rows,po,loadPo,tally,receive,split,due,vbill,net,seller,src,old,h,tasks,tasksAtStart} from './setup.mjs';

// lwb_viha_billing_setup.sql: one PO, two books (Mohit, 24 Dec 2026). Database in setup.mjs.
let a;

test('safe to run again; off until started: nothing changes',async()=>{
  assert.equal(await src(),h);
  await as('adm');await db.query("SELECT lwb_viha_party_set(u('p1'),true)");await db.query("SELECT lwb_viha_party_set(u('p2'),true)");
  await as('acc');const x=await po('SHOP ONE',[['COLA',1,410]]);
  assert.equal((await one('SELECT billed_by b FROM orders WHERE id=$1',[x])).b,null);await loadPo(x);assert.equal(await vbill(x),undefined);
  await assert.rejects(receive('SHOP ONE',5),/not started/);
});
test('Admin gets two tasks once: choose the parties, make the login; each closes by itself',async()=>{
  assert.deepEqual(tasksAtStart,[{k:'VIHA_LOGIN',s:'OPEN',l:'users.html?new=viha',adm:true},{k:'VIHA_PARTIES',s:'OPEN',l:'customer-master.html?viha=parties',adm:true}]);
  assert.deepEqual((await tasks()).map(x=>x.s),['DONE','DONE']);   // login made in setup.mjs, parties chosen in the test above
});
test('parties saved as one list, Admin only',async()=>{
  const on=async()=>(await rows("SELECT customer_name n FROM lwb_customer_master WHERE billed_by='VIHA' ORDER BY 1")).map(x=>x.n);
  await as('acc');await assert.rejects(db.query("SELECT lwb_viha_parties_save(ARRAY[u('p1')])"),/Only Admin/);
  await as('adm');await assert.rejects(db.query("SELECT lwb_viha_parties_save(ARRAY[u('p1'),u('p0')])"),/cannot be billed/);
  assert.equal((await one("SELECT lwb_viha_parties_save(ARRAY[u('p2'),u('p3')]) n")).n,2);assert.deepEqual(await on(),['SHOP THREE','SHOP TWO']);
  await db.query("SELECT lwb_viha_parties_save(ARRAY[u('p1'),u('p2')])");assert.deepEqual(await on(),['SHOP ONE','SHOP TWO']);
});
test('start: only the Viha login, details and last number needed',async()=>{
  await as('adm');await assert.rejects(db.query('SELECT lwb_viha_setup($1,$2,100,true)',[seller,'V-']),/Only the Viha login/);
  await as('viha');await assert.rejects(db.query("SELECT lwb_viha_setup('{}','V-',100,true)"),/Fill name/);
  await assert.rejects(db.query('SELECT lwb_viha_setup($1,$2,NULL,true)',[seller,'V-']),/last Viha bill/);
  await db.query('SELECT lwb_viha_setup($1,$2,100,true)',[seller,'V-']);
});
test('PO before loading uses no number; loading makes the bill at party rate, Luxury bills 5 less per case',async()=>{
  await as('acc');a=await po('SHOP ONE',[['COLA',100,410],['WATER',120,170]]);
  assert.equal((await one('SELECT billed_by b FROM orders WHERE id=$1',[a])).b,'VIHA');
  const c=await po('SHOP TWO',[['COLA',1,410]]);await db.query("UPDATE orders SET status='cancelled' WHERE id=$1",[c]);
  assert.equal((await one('SELECT count(*)::int n FROM lwb_viha_bills')).n,0);
  await loadPo(a);const b=await vbill(a);assert.equal(b.bill_no,'V-101');assert.equal(+b.amount,61400);assert.equal(b.lines[0].hsn,'2202');
  assert.equal(await net(a),60300);
  assert.equal((await one('SELECT customer_name c FROM orders WHERE id=$1',[a])).c,'SHOP ONE');
});
test('qty different: waits for the Sales Head, then the loaded qty is billed',async()=>{
  const x=await po('SHOP TWO',[['COLA',10,410]]);
  await db.transaction(async t=>{await t.query('UPDATE order_items SET loaded_qty=8 WHERE order_id=$1',[x]);await t.query("INSERT INTO lwb_loading_qty_checks(order_id,status) VALUES ($1,'PENDING')",[x]);await t.query("UPDATE orders SET status='loaded' WHERE id=$1",[x])});
  assert.equal(await vbill(x),undefined);
  await db.query("UPDATE lwb_loading_qty_checks SET status='APPROVED' WHERE order_id=$1",[x]);
  const b=await vbill(x);assert.equal(b.bill_no,'V-102');assert.equal(+b.amount,3280);
  // changed before leaving: number kept as cancelled, next number for the new bill
  await db.query('UPDATE order_items SET loaded_qty=9 WHERE order_id=$1',[x]);
  assert.equal((await vbill(x)).bill_no,'V-103');assert.match((await one("SELECT cancel_reason r FROM lwb_viha_bills WHERE bill_no='V-102'")).r,/changed/);
});
test('outstanding = what the party owes = Luxury bill + margin; the full money is one entry',async()=>{
  assert.equal(await due('SHOP ONE'),null);
  await tally(a,'T-2',60300);
  assert.deepEqual(await due('SHOP ONE'),{due:61400,bill:60300,margin:1100});
  await receive('SHOP ONE',40000);
  assert.deepEqual(await due('SHOP ONE'),{due:21400,bill:20300,margin:1100});assert.equal(+(await split()).claim,0);
  const r=await receive('SHOP ONE',21400);assert.equal(+r.margin,1100);assert.equal(r.for_party,'SHOP ONE');
  assert.deepEqual(await due('SHOP ONE'),{due:0,bill:0,margin:0});
  const s=await split();assert.equal(+s.claim,1100);assert.deepEqual(s.advance,[]);
  assert.equal(+(await one("SELECT sum(amount) s FROM lwb_tally_payments WHERE for_party='SHOP ONE'")).s,61400);
});
test('margin never closes another bill by itself',async()=>{
  const x=(await one("SELECT order_id id FROM lwb_viha_bills WHERE bill_no='V-103'")).id;await tally(x,'T-3',3645);
  assert.deepEqual(await due('SHOP TWO'),{due:3690,bill:3645,margin:45});assert.equal(+(await split()).claim,1100);
});
test("money of one party stays with that party, extra is that party's advance",async()=>{
  await receive('SHOP ONE',500);const s=await split();assert.deepEqual(s.advance,[{for:'SHOP ONE',amount:500}]);assert.equal(+(await due('SHOP TWO')).due,3690);
});
test('return after payment: both sides corrected once, claim goes down',async()=>{
  await db.query('INSERT INTO lwb_po_out_delivery(order_id) VALUES ($1)',[a]);
  await db.transaction(async t=>{await t.query("INSERT INTO lwb_tally_notes(order_id,kind,note_no,note_date,amount,created_at) VALUES ($1,'CREDIT','R1',current_date,4050,now())",[a]);
    await t.query("INSERT INTO lwb_party_returns(id,party,order_id,amount) VALUES (u('r1'),'VIHA ENTERPRISE (TEST)',$1,4050)",[a]);await t.query("INSERT INTO lwb_party_return_items VALUES (u('r1'),'x','COLA',10,405,4050)")});
  const nt=await rows('SELECT kind,amount FROM lwb_viha_notes WHERE cancelled_at IS NULL');assert.deepEqual(nt.map(x=>[x.kind,+x.amount]),[['CREDIT',4100]]);
  const s=await split();assert.equal(+s.claim,1050);assert.equal(+s.advance[0].amount,4600);assert.equal((await vbill(a)).bill_no,'V-101');
  // the driver reports the same 10 cases: no second note
  await db.query("INSERT INTO lwb_driver_delivery_return_items VALUES (u('d1'),NULL,'COLA',10,410,4100)");
  await db.query("INSERT INTO lwb_driver_delivery_returns(id,order_id,status,total_return_amount) VALUES (u('d1'),$1,'APPROVED',4100)",[a]);
  assert.equal((await rows('SELECT 1 FROM lwb_viha_notes')).length,1);assert.equal(await net(a),56250);
});
test('driver collects the full amount: margin becomes a claim, not an advance',async()=>{
  const x=await po('SHOP TWO',[['COLA',20,410]]);await loadPo(x);await tally(x,'T-4',8100);
  await db.query("INSERT INTO lwb_delivery_reports(order_id,cash_reported,payment_mode,payment_status,reported_at) VALUES ($1,8200,'CASH','VERIFIED',now())",[x]);
  const s=await split();assert.equal(+s.claim,1150);assert.equal(+(await due('SHOP TWO')).due,3690);
  await db.query("UPDATE lwb_delivery_reports SET payment_status='REJECTED' WHERE order_id=$1",[x]);assert.equal(+(await split()).claim,1050);assert.equal(+(await due('SHOP TWO')).due,11890);
  await db.query("UPDATE lwb_delivery_reports SET payment_status='VERIFIED' WHERE order_id=$1",[x]);
});
test('pay the margin to Viha: only up to the claim; cancelling opens it again',async()=>{
  const pay=v=>one("SELECT lwb_viha_margin_pay(jsonb_build_object('amount',$1::numeric,'mode','BANK','company_id',u('c1'))) id",[v]);
  await assert.rejects(pay(2000),/Only Rs 1150/);const e=await pay(1100);assert.equal(+(await split()).claim,50);assert.equal(+(await split()).advance[0].amount,4600);
  await assert.rejects(db.query('UPDATE lwb_acc_entries SET amount=900 WHERE id=$1',[e.id]),/Cancel the entry/);
  await db.query('UPDATE lwb_acc_entries SET cancelled_at=now(),cancelled_by=auth.uid() WHERE id=$1',[e.id]);
  const s=await split();assert.equal(+s.claim,1150);assert.equal(+s.advance[0].amount,4600);
});
test("party pays into Viha's bank, Viha pays Luxury 405: no claim",async()=>{
  const x=await po('SHOP TWO',[['COLA',10,410]]);await loadPo(x);await tally(x,'T-5',4050);const c=+(await split()).claim;
  await one(`SELECT lwb_party_receive('VIHA ENTERPRISE (TEST)',current_date,'[{"mode":"CASH","amount":7695}]',NULL,NULL,u('c1'))`); // oldest first: T-3 and T-5
  assert.deepEqual(await due('SHOP TWO'),{due:0,bill:0,margin:0});assert.equal(+(await split()).claim,c);
  await as('viha');await db.query("SELECT lwb_viha_pay_save('SHOP TWO',current_date,'UPI',4100,'UTR1','')");
  await assert.rejects(db.query("SELECT lwb_viha_pay_save('SHOP TWO',current_date,'UPI',4100,'utr1','')"),/already entered/);await as('acc');
});
test('chosen PO is closed first; cancelled receipt opens it and takes its claim back',async()=>{
  const x=await po('SHOP TWO',[['COLA',10,410]]),y=await po('SHOP TWO',[['COLA',10,410]]);for(const i of [x,y])await loadPo(i);await tally(x,'T-6',4050);await tally(y,'T-7',4050);
  const c=+(await split()).claim,r=await receive('SHOP TWO',4100,[y]);
  const d=(await split()).parties.find(p=>p.party==='SHOP TWO').rows;assert.equal(+d.find(q=>q.order_id===y).due,0);assert.equal(+d.find(q=>q.order_id===x).due,4100);assert.equal(+(await split()).claim,c+50);
  await db.query('UPDATE lwb_tally_payments SET cancelled_at=now() WHERE receipt_id=$1',[r.receipt_id]);await db.query('UPDATE lwb_party_allocs SET cancelled_at=now() WHERE receipt_id=$1',[r.receipt_id]);
  assert.equal(+(await split()).claim,c);assert.equal(+(await due('SHOP TWO')).due,8200);
});
test('receipt entered without a party can be named later',async()=>{
  const r=(await one(`SELECT lwb_party_receive('VIHA ENTERPRISE (TEST)',current_date,'[{"mode":"CASH","amount":4100}]',NULL,NULL,u('c1')) j`)).j,c=+(await split()).claim;
  assert.ok((await split()).unnamed.some(x=>x.receipt_id===r.receipt_id));
  await db.query("SELECT lwb_viha_receipt_for($1,'SHOP TWO')",[r.receipt_id]);
  assert.equal(+(await due('SHOP TWO')).due,4100);assert.equal(+(await split()).claim,c+50);
});
test('Viha login: own calls only; Luxury logins cannot open its books',async()=>{
  const gate=p=>db.query('SELECT lwb_viha_gate($1)',[p]);
  await as('viha');for(const p of ['/rest/v1/orders','/orders','/rpc/lwb_viha_split','/rpc/lwb_party_ledger','/graphql/v1','/rpc/lwb_viha_book/../orders','',null])await assert.rejects(gate(p),/only Viha/,String(p));
  await gate('/rpc/lwb_viha_book');const j=(await one('SELECT lwb_viha_book() j')).j,t=JSON.stringify(j);
  assert.ok(!t.includes('SHOP THREE')&&!t.includes('billed_gap')&&!t.includes('"gap"'));assert.equal(+j.purchases.find(p=>p.bill_no==='T-2').lines[0].rate,405);
  assert.ok(j.payments.some(p=>p.in==='LUXURY')&&j.payments.some(p=>p.in==='VIHA'));
  for(const u of ['adm','acc','head','dr']){await as(u);await gate('/orders');await assert.rejects(db.query('SELECT lwb_viha_book()'),/Only the Viha login/);
    await db.exec('SET ROLE authenticated');await assert.rejects(db.query('SELECT * FROM lwb_viha_bills'),/permission denied/);await db.exec('RESET ROLE')}
  await as('dr');await assert.rejects(split());await as('acc');
});
test('wrong bill: cancelled with a reason, next number; not after the goods left',async()=>{
  await as('viha');const b=await one("SELECT * FROM lwb_viha_bills WHERE cancelled_at IS NULL ORDER BY seq DESC LIMIT 1");
  await assert.rejects(db.query("SELECT lwb_viha_cancel($1,'')",[b.id]),/reason/);await db.query("SELECT lwb_viha_cancel($1,'Wrong name')",[b.id]);
  assert.equal(+(await vbill(b.order_id)).seq,+b.seq+1);await assert.rejects(db.query("SELECT lwb_viha_cancel($1,'Wrong name')",[(await vbill(a)).id]),/goods have left/);await as('acc');
});
test('bill change moves the Luxury bill by the Viha rate',async()=>{
  const r=await one(`INSERT INTO lwb_bill_changes(order_id,qty_col,lines,old_value,new_value,diff) VALUES ($1,'loaded_qty','[{"qty_old":120,"qty":130}]',61400,63100,1700) RETURNING *`,[a]);
  assert.deepEqual([+r.old_value,+r.new_value,+r.diff],[60300,61950,1650]);
});
test('other parties: no gap, no Viha bill',async()=>{
  const x=await po('SHOP THREE',[['COLA',10,410]]);await loadPo(x);assert.equal(await net(x),4100);assert.equal(await vbill(x),undefined);
  await assert.rejects(db.query("UPDATE orders SET billed_by='VIHA' WHERE id=$1",[x]),/not a Viha party/);
});
test('Luxury popups send the UTR in the field the money calls read',async()=>{
  const js=await readFile(new URL('../../viha-lux.js',import.meta.url),'utf8');
  assert.doesNotMatch(js,/ref_no:/);assert.equal(js.match(/[,{]ref:/g).length,2);
});
test('old Luxury bill moved to Viha: due on both sides, no Viha bill, no margin, paid once',async()=>{
  const sql=await readFile(new URL('../../lwb_viha_old_bill_setup.sql',import.meta.url),'utf8');
  await db.exec('CREATE UNIQUE INDEX ON orders(id)');await db.exec(sql);const m=await src();await db.exec(sql);assert.equal(await src(),m,'safe to run again');
  const bills=async()=>+(await one('SELECT count(*) c FROM lwb_viha_bills')).c,book=async()=>{await as('viha');const j=(await one('SELECT lwb_viha_book() j')).j;await as('acc');return j};
  const n0=await bills(),d0=(await due('SHOP TWO')||{due:0,margin:0}),c0=+(await split()).claim;
  await as('adm');await db.query("UPDATE lwb_customer_master SET billed_by='VIHA' WHERE customer_name='SHOP TWO'");await as('acc');
  const x=await po('SHOP TWO',[['COLA',10,410]]);await db.query("UPDATE orders SET billed_by='LUXURY' WHERE id=$1",[x]);await loadPo(x);await tally(x,'T-OLD',4100);
  await assert.rejects(db.query("UPDATE orders SET billed_by='VIHA' WHERE id=$1",[x]),/already made/);
  await db.query('INSERT INTO lwb_viha_old_bills(order_id) VALUES ($1)',[x]);await db.query("UPDATE orders SET billed_by='VIHA' WHERE id=$1",[x]);
  assert.equal(+(await one('SELECT billed_gap g FROM orders WHERE id=$1',[x])).g,0);
  let d=await due('SHOP TWO');assert.equal(d.due-d0.due,4100);assert.equal(d.margin,d0.margin);
  let b=await book();assert.deepEqual(b.old.map(o=>[o.party,o.bill_no,+o.amount]),[['SHOP TWO','T-OLD',4100]]);assert.ok(!b.missing.some(o=>o.order_id===x));
  await db.query("UPDATE orders SET status='delivered' WHERE id=$1",[x]);assert.equal(await bills(),n0);
  assert.equal((await one('SELECT lwb_po_bill_ready($1) r',[x])).r,true);
  await receive('SHOP TWO',4100,[x]);assert.equal(+(await one('SELECT lwb_order_tally_due($1) d',[x])).d,0);assert.equal(+(await split()).claim,c0);
  b=await book();assert.ok(b.payments.some(p=>p.party==='SHOP TWO'&&+p.amount===4100&&p.in==='LUXURY'));assert.equal(+b.old[0].amount,4100);
});
test('money received before loading: the margin becomes a claim when the PO is loaded',async()=>{
  await db.exec("INSERT INTO lwb_customer_master(id,customer_name,is_active,is_cash_sale,party_type,billed_by) VALUES (u('p4'),'SHOP FOUR',true,false,'WS','VIHA')");
  const run=async()=>{const c0=+(await split()).claim,x=await po('SHOP FOUR',[['COLA',10,410]]);await tally(x,'T-EARLY'+c0,4050);
    const r=await receive('SHOP FOUR',4100,[x]);assert.equal(+r.margin,0);await loadPo(x);return [+(await split()).claim-c0,x]};
  const sql=await readFile(new URL('../../lwb_viha_late_margin_fix.sql',import.meta.url),'utf8');
  assert.equal((await run())[0],0,'before the fix');
  await db.exec(sql);const m=await src();await db.exec(sql);assert.equal(await src(),m,'safe to run again');
  const [c,x]=await run();assert.equal(c,100,'this PO and the one stuck before the fix');assert.equal(+(await one('SELECT lwb_viha_margin_left($1) l',[x])).l,0);
  assert.equal(+(await one('SELECT lwb_order_tally_due($1) d',[x])).d,0);
});
// last: the live order is billing setup, old bill setup, then this file
test('gate: a Viha PO goes by the Tally bill, printed Viha bill or not (lwb_viha_gate_tally_setup.sql)',async()=>{
  const sql=await readFile(new URL('../../lwb_viha_gate_tally_setup.sql',import.meta.url),'utf8');
  const x=await po('SHOP TWO',[['COLA',10,410]]);await loadPo(x);
  const ready=async()=>(await one('SELECT lwb_po_bill_ready($1) r',[x])).r,no=async()=>(await one('SELECT lwb_viha_gate_no($1,(SELECT invoice_no FROM lwb_tally_invoices WHERE order_id=$1)) n',[x])).n;
  await tally(x,'T-8',4050);assert.equal(await ready(),false,'old rule: waits for the print');
  await db.exec(sql);const m=await src();await db.exec(sql);assert.equal(await src(),m,'safe to run again');
  const b=await vbill(x);assert.equal(b.printed_at,null);assert.equal(await ready(),true);assert.equal(await no(),'T-8');
  assert.deepEqual((await one('SELECT lwb_gate_bill_lines($1) l',[x])).l,[{no:'T-8',amount:4050}]);
  await as('viha');await db.query('SELECT lwb_viha_print($1)',[b.id]);await as('acc');
  assert.deepEqual((await one('SELECT lwb_gate_bill_lines($1) l',[x])).l,[{no:'T-8',amount:4050}],'printing changes nothing at the gate');
  assert.equal((await one('SELECT lwb_viha_label($1,$2) l',[x,'SHOP TWO'])).l,'VIHA ENTERPRISE, for SHOP TWO');
  const y=await po('SHOP TWO',[['COLA',10,410]]);await loadPo(y);const c=await vbill(y);await as('viha');await db.query('SELECT lwb_viha_print($1)',[c.id]);await as('acc');
  assert.equal((await one('SELECT lwb_po_bill_ready($1) r',[y])).r,false,'no Tally bill: still waits');
  assert.deepEqual((await one('SELECT lwb_gate_bill_lines($1) l',[old])).l,[{no:'T-1',amount:4100}]);
});
