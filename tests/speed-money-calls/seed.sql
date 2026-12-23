-- Made-up data (no real party, bill or amount). Size: app.n orders. Same data every run.
CREATE FUNCTION public.u(t text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT md5(t)::uuid $$;
CREATE FUNCTION public.h(t text, m int) RETURNS int LANGUAGE sql IMMUTABLE AS $$ SELECT (('x'||substr(md5(t),1,7))::bit(28)::int) % m $$;
CREATE FUNCTION public.n() RETURNS int LANGUAGE sql STABLE AS $$ SELECT current_setting('app.n')::int $$;
CREATE FUNCTION public.d0() RETURNS date LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
INSERT INTO user_profiles(id,full_name,role,active) SELECT u('user'||i), 'USER '||i, (ARRAY['admin','accounts','cashier','manager','sales','driver'])[i], true FROM generate_series(1,6) i;
INSERT INTO lwb_admin_po_settings(id,maker_roles,viewer_roles) VALUES (true,'{manager}','{admin}');
INSERT INTO lwb_companies(id,name,active,sort_no) VALUES (u('c1'),'BRAND A',true,1),(u('c2'),'BRAND B',true,2);
INSERT INTO sku_master(id,sku_name,company_id,is_active) SELECT u('sku'||i),'DRINK '||i||' ML PET',u('c'||(1+i%2)),true FROM generate_series(1,70) i;
INSERT INTO lwb_sku_alias(alias_key,sku_id) SELECT 'OLD DRINK '||i,u('sku'||i) FROM generate_series(1,10) i;
INSERT INTO lwb_customer_master(id,customer_name,is_active) SELECT u('p'||i),'PARTY '||i,true FROM generate_series(1,greatest(12,n()/6)) i;
-- names under a main party, one of them two steps deep
INSERT INTO lwb_tally_party_map(tally_key,tally_name,customer_name) VALUES ('PARTY 2','PARTY 2','PARTY 1'),('PARTY 3','PARTY 3','PARTY 2'),('PARTY 4','PARTY 4','PARTY 4'),('PARTY 5','PARTY 5',' ');
-- every 40th PO shares its number with another party's PO; every 9th is made by a manager (hidden from non admin)
INSERT INTO orders(id,order_no,order_date,customer_name,status,created_by,created_at)
SELECT u('o'||i),'LXY-'||CASE WHEN i%40=0 THEN i-1 ELSE i END, now()-((n()-i)*interval '100 day'/n()),
  CASE WHEN i%17=0 THEN ' party. '||(1+h('o'||i,8)) ELSE 'PARTY '||(1+h('o'||i,greatest(12,n()/6))) END,
  (ARRAY['invoiced','delivered','loaded','approved','dispatched','cancelled'])[1+h('s'||i,6)], u('user'||CASE WHEN i%9=0 THEN 4 ELSE 5 END), now()-((n()-i)*interval '100 day'/n())
FROM generate_series(1,n()) i;
INSERT INTO order_items(id,order_id,sku_name,ordered_qty,approved_qty,loaded_qty,rate)
SELECT u('i'||i||'-'||k),u('o'||i),CASE WHEN h('x'||i||k,15)=0 THEN 'old drink '||(1+h('a'||i||k,10)) WHEN h('x'||i||k,15)=1 THEN 'ML PET  DRINK '||(1+2*h('a'||i,30)) ELSE 'DRINK '||(1+2*h('a'||i||k,30)+(i%2))||' ML PET' END,
  10,10,h('q'||i||k,12),100+h('r'||i||k,400) FROM generate_series(1,n()) i, generate_series(1,4) k;
INSERT INTO lwb_tally_invoices(order_id,invoice_no,invoice_date,amount,entered_at,bills)
SELECT u('o'||i),(3000+i)::text,d0()-((n()-i)*100/n()),CASE WHEN i%50=0 THEN NULL ELSE 5000+h('b'||i,40000) END,now()-((n()-i)*interval '100 day'/n()),
  CASE i%7 WHEN 0 THEN jsonb_build_array(jsonb_build_object('no',i||'A','amount',2000,'firm','FIRM X'),jsonb_build_object('no',i||'B','amount',3000)) WHEN 1 THEN '[]'::jsonb ELSE jsonb_build_array(jsonb_build_object('no',(3000+i)::text,'amount',5000)) END
FROM generate_series(1,n()) i WHERE i%12<>0;
-- payments: party receipts (some split in 2 modes, some with no company, some cancelled, two that look the same) and old ones on a PO
INSERT INTO lwb_tally_payments(id,receipt_id,order_id,pay_date,mode,amount,ref_no,remark,created_by,created_at,cancelled_at,party,company_id)
SELECT u('t'||i),u('rc'||(i/2*2)),CASE WHEN i%16 IN (0,1) THEN u('o'||(1+i%n())) END,d0()-((n()-i)*100/n()),(ARRAY['CASH','UPI','BANK','CHEQUE'])[1+i%4],100*(1+h('m'||i,900)),
  CASE WHEN i%4<>0 THEN 'UTR'||i END,CASE WHEN i%5=0 THEN 'note '||i END,u('user'||(2+i/2%2)),date_trunc('minute',now())-((n()-i/2*2)*interval '100 day'/n()),
  CASE WHEN i%60 IN (4,5) THEN now() END,CASE WHEN i%16 IN (0,1) THEN NULL ELSE 'PARTY '||(1+h('o'||(i/2*2),greatest(12,n()/6))) END,CASE WHEN i%30 NOT IN (6,7) THEN u('c'||(1+i/2%2)) END
FROM generate_series(2,n()) i;
INSERT INTO lwb_tally_payments SELECT u('dup'||id),receipt_id,order_id,pay_date,mode,amount,ref_no,cash_notes,remark,created_by,created_at,cancelled_by,cancelled_at,party,u('c1') FROM lwb_tally_payments WHERE id IN (u('t10'),u('t22'),u('t30'));
INSERT INTO lwb_party_allocs(id,receipt_id,order_id,amount,created_at,cancelled_at)
SELECT u('al'||i),u('rc'||(i/2*2)),u('o'||(1+h('al'||i,n()))),50*(1+h('am'||i,60)),now()-i*interval '1 minute',CASE WHEN i%25=0 THEN now() END FROM generate_series(2,n()) i;
INSERT INTO lwb_party_opening_balances(id,customer_name,as_of_date,amount,remarks,updated_at,company_id) SELECT u('op'||i),'PARTY '||i,d0()-101,(i-3)*1000,'Opening',now()-interval '101 day',u('c'||(1+i%2)) FROM generate_series(1,8) i;
INSERT INTO lwb_party_refunds(id,party,company_id,refund_date,amount,mode,created_at) SELECT u('rf'||i),'PARTY '||i,u('c1'),d0()-i,500*i,'CASH',now()-i*interval '1 day' FROM generate_series(1,5) i;
INSERT INTO lwb_tally_notes(id,order_id,kind,note_no,note_date,amount,reason,created_at,cancelled_at) SELECT u('nt'||i),u('o'||i),CASE WHEN i%2=0 THEN 'CREDIT' ELSE 'DEBIT' END,'N'||i,d0()-3,250,'Rate',now()-i*interval '1 minute',CASE WHEN i%30=0 THEN now() END FROM generate_series(10,n(),10) i;
INSERT INTO lwb_delivery_reports(id,order_id,driver_user_id,delivery_status,cash_reported,payment_mode,payment_status,payment_reviewed_at,payment_reviewed_by,reported_at,cash_amount,online_amount,online_mode)
SELECT u('dr'||i),u('o'||i),u('user6'),'DELIVERED',900,CASE WHEN i%2=0 THEN 'CASH+UPI' ELSE 'CASH' END,CASE WHEN i%3=0 THEN 'PENDING' ELSE 'VERIFIED' END,now()-i*interval '1 hour',u('user2'),now()-i*interval '1 hour',
  CASE WHEN i%2=0 THEN 400 END,CASE WHEN i%2=0 THEN 500 END,CASE WHEN i%2=0 THEN 'UPI' END FROM generate_series(5,n(),25) i;
INSERT INTO lwb_driver_delivery_returns(id,order_id,status,total_return_amount,created_at) SELECT u('rt'||i),u('o'||i),CASE WHEN i%2=0 THEN 'APPROVED' ELSE 'PENDING_OFFICE' END,150,now()-interval '2 day' FROM generate_series(12,n(),33) i;
INSERT INTO sales_returns(id,return_no,return_date,total_amount,approval_status,order_id) SELECT u('sr'||i),'SR'||i,d0()-4,300,'approved',u('o'||i) FROM generate_series(12,n(),48) i;
INSERT INTO lwb_acc_categories(id,kind,name,active,sort) SELECT i,'OUT','HEAD '||i,true,i FROM generate_series(1,40) i;
INSERT INTO lwb_acc_banks(id,name,opening_balance,opening_date,active) SELECT i,'BANK '||i,1000*i,d0()-90,i<>5 FROM generate_series(1,5) i;
INSERT INTO lwb_acc_day_close(id,close_date,is_start,counted,closed_at) VALUES (1,d0()-60,true,25000,now()-interval '60 day');
-- cash book: money out, bank deposits (each 3rd with a machine that took less), and the open remainders
INSERT INTO lwb_acc_entries(id,entry_date,kind,category_id,mode,bank_id,amount,party,ref_no,created_by,created_at)
SELECT u('e'||i),d0()-((n()-i)*100/n()),k,CASE WHEN k='OUT' THEN 1+i%40 END,CASE WHEN k='DEPOSIT' THEN 'CASH' ELSE (ARRAY['CASH','UPI'])[1+i%2] END,CASE WHEN k='DEPOSIT' THEN 1+i/14%2 WHEN k='WITHDRAW' OR i%2=1 THEN 1+i%2 END,
  1000*(1+h('ea'||i,150)),NULL,CASE WHEN k='DEPOSIT' AND i%14=6 THEN 'CDM-SHORT' END,u('user3'),now()-((n()-i)*interval '100 day'/n())
FROM (SELECT i,CASE WHEN i%7=6 THEN 'DEPOSIT' WHEN i%41=0 THEN 'WITHDRAW' WHEN i%6=0 THEN 'IN' ELSE 'OUT' END k FROM generate_series(1,n()/2) i) z;
INSERT INTO lwb_acc_verify(src,src_id,status,bank_id,verified_by,verified_at) SELECT l.src,l.id,'VERIFIED',coalesce(l.bank_id,1+h(l.id::text,2)),u('user2'),now() FROM lwb_acc_lines() l WHERE l.needs_verify AND l.ref IS DISTINCT FROM 'CDM-SHORT' AND h('v'||l.id,10)<7;
-- bank statement: open lines for part of what waits
INSERT INTO lwb_bank_stmt_lines(id,bank_id,seq,txn_date,narration,credit,debit,status)
SELECT u('bl'||l.id),coalesce(l.bank_id,1+h(l.id::text,2)),(row_number() OVER (ORDER BY l.at,l.id))::int,l.book_date+h('bd'||l.id,2),
  CASE WHEN l.kind='DEPOSIT' THEN 'CASH DEPOSIT CDM' WHEN l.mode='UPI' THEN 'UPI/CR/1234/PAYER'||h(l.id::text,30)||'@YBL/PAYER' ELSE 'NEFT-PAYER' END,
  CASE WHEN l.kind='DEPOSIT' AND h('sh'||l.id,3)=0 THEN l.amount-1000 WHEN l.kind='DEPOSIT' AND h('sh'||l.id,3)=1 THEN l.amount+(SELECT s.amount FROM lwb_acc_entries s WHERE s.ref_no='CDM-SHORT' AND s.bank_id=l.bank_id AND s.entry_date<=l.book_date ORDER BY s.entry_date DESC LIMIT 1) ELSE l.amount END,0,'OPEN'
FROM lwb_acc_lines() l LEFT JOIN lwb_acc_verify v ON v.src=l.src AND v.src_id=l.id
WHERE l.needs_verify AND v.src IS NULL AND l.kind IN ('IN','DEPOSIT') AND l.ref IS DISTINCT FROM 'CDM-SHORT' AND h('w'||l.id,5)<4;
