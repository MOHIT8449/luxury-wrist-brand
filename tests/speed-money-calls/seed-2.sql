-- On top of seed.sql: cash sale buyers, Viha POs and margin, Sales Head payments waiting (all made up)
INSERT INTO lwb_customer_master(id,customer_name,is_active,is_cash_sale) VALUES (u('cash'),'CASH SALE',true,true),(u('viha'),'VIHA TEST',true,false);
UPDATE orders SET customer_name='CASH SALE',cash_buyer_name='BUYER '||h(id::text,9),cash_buyer_mobile='98765432'||(10+h(id::text,9)) WHERE h('cs'||id,14)=0;
UPDATE orders SET cash_buyer_name='NOT CASH',cash_buyer_mobile='9876500000' WHERE h('nc'||id,50)=0 AND customer_name<>'CASH SALE';
INSERT INTO lwb_viha_settings(id,live,live_at,luxury_party,gap) VALUES (1,true,now()-interval '40 day','VIHA TEST',5) ON CONFLICT DO NOTHING;
UPDATE orders SET billed_by='VIHA' WHERE h('vh'||id,11)=0 AND customer_name<>'CASH SALE';
UPDATE lwb_tally_payments SET party='VIHA TEST' WHERE party IS NOT NULL AND h('vp'||receipt_id,15)=0;
UPDATE orders SET customer_name='VIHA TEST' WHERE h('vo'||id,60)=0 AND billed_by IS NULL;
INSERT INTO lwb_viha_margin(kind,receipt_id,order_id,company_id,amount,made_at)
SELECT 'HELD',x.receipt_id,o.id,u('c1'),50+h(o.id::text,90),now() FROM (SELECT id,row_number() OVER (ORDER BY id) n FROM orders WHERE billed_by='VIHA') o JOIN (SELECT receipt_id,row_number() OVER (ORDER BY receipt_id) n FROM (SELECT DISTINCT receipt_id FROM lwb_tally_payments WHERE party='VIHA TEST') z) x ON x.n=o.n;
INSERT INTO lwb_payment_claims(id,party,company_id,mode,amount,pay_date,utr,status,created_by,created_at)
SELECT u('cl'||i),'PARTY '||(1+h('cl'||i,30)),u('c'||(1+i%2)),(ARRAY['UPI','BANK'])[1+i%2],100*(1+h('ca'||i,900)),d0()-i%9,CASE WHEN i%2=0 THEN 'UTR'||i END,CASE WHEN i%3=0 THEN 'APPROVED' ELSE 'PENDING' END,u('user4'),now()-i*interval '1 hour' FROM generate_series(1,40) i;
