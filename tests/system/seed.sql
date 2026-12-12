-- System test seed (TEST PROJECT ONLY: lwb-erp-test). Never applied to live.
-- One login per role (Transport is a page permission, not a login role) + a small master set (1 godown, 1 company, 3 SKUs, 2 parties).
-- __TEST_PASSWORD__ is replaced by a fresh random password on every run (not stored anywhere).
SET search_path = public, extensions;

-- single-row settings tables get their default row
DO $$ DECLARE t text; BEGIN
  FOR t IN SELECT c.conrelid::regclass::text FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace
           WHERE n.nspname='public' AND c.contype='c' AND pg_get_constraintdef(c.oid)='CHECK ((id = 1))' LOOP
    BEGIN EXECUTE format('INSERT INTO %s (id) VALUES (1) ON CONFLICT DO NOTHING', t);
    EXCEPTION WHEN others THEN RAISE NOTICE 'settings row % skipped: %', t, SQLERRM; END;
  END LOOP;
END $$;

-- test logins: robot.<role>@test.lwb (fixed ids, so results compare night to night)
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('00000000-0000-4000-a000-000000000001'::uuid,'admin','Robot Admin','9000000001'),
    ('00000000-0000-4000-a000-000000000002'::uuid,'manager','Robot Sales Head','9000000002'),
    ('00000000-0000-4000-a000-000000000003'::uuid,'accounts','Robot Accounts','9000000003'),
    ('00000000-0000-4000-a000-000000000004'::uuid,'cashier','Robot Cashier','9000000004'),
    ('00000000-0000-4000-a000-000000000005'::uuid,'sales','Robot Salesman','9000000005'),
    ('00000000-0000-4000-a000-000000000006'::uuid,'warehouse','Robot Godown','9000000006'),
    ('00000000-0000-4000-a000-000000000008'::uuid,'driver','Robot Driver','9000000008')) v(id,role,name,mobile)
  LOOP
    INSERT INTO auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,
                           created_at,updated_at,confirmation_token,recovery_token,email_change_token_new,email_change)
    VALUES ('00000000-0000-0000-0000-000000000000',r.id,'authenticated','authenticated','robot.'||r.role||'@test.lwb',
            crypt('__TEST_PASSWORD__',gen_salt('bf')),now(),'{"provider":"email","providers":["email"]}','{}',now(),now(),'','','','')
    ON CONFLICT (id) DO UPDATE SET encrypted_password=excluded.encrypted_password, updated_at=now();
    INSERT INTO auth.identities(id,user_id,provider_id,identity_data,provider,last_sign_in_at,created_at,updated_at)
    VALUES (r.id,r.id,r.id::text,jsonb_build_object('sub',r.id::text,'email','robot.'||r.role||'@test.lwb','email_verified',true),'email',now(),now(),now())
    ON CONFLICT DO NOTHING;
    INSERT INTO public.user_profiles(id,full_name,role,mobile,active) VALUES (r.id,r.name,r.role,r.mobile,true)
    ON CONFLICT (id) DO UPDATE SET role=excluded.role, active=true;
  END LOOP;
END $$;

-- masters
INSERT INTO lwb_warehouses(id,warehouse_code,warehouse_name,is_active)
VALUES ('00000000-0000-4000-b000-000000000001','MAIN','Test Godown',true) ON CONFLICT DO NOTHING;
INSERT INTO lwb_companies(id,name,active,sort_no)
VALUES ('00000000-0000-4000-b000-000000000101','Test Brand',true,1) ON CONFLICT DO NOTHING;
INSERT INTO sku_master(id,sku_name,pcs_per_case,is_active,gst_rate,unit_weight_kg,company_id,mrp_per_case,hsn_code)
VALUES ('00000000-0000-4000-b000-000000000201','TEST SKU A 100g',24,true,18,2.4,'00000000-0000-4000-b000-000000000101',1200,'2106'),
       ('00000000-0000-4000-b000-000000000202','TEST SKU B 50g',48,true,18,2.4,'00000000-0000-4000-b000-000000000101',900,'2106'),
       ('00000000-0000-4000-b000-000000000203','TEST SKU C 10pc',10,true,5,1.0,'00000000-0000-4000-b000-000000000101',500,'2106')
ON CONFLICT DO NOTHING;
INSERT INTO lwb_customer_master(id,customer_name,city,state,mobile,credit_days,is_active,credit_limit,brand_ids)
VALUES ('00000000-0000-4000-b000-000000000301','TEST PARTY ONE','Ahmedabad','Gujarat','9100000001',15,true,100000,ARRAY['00000000-0000-4000-b000-000000000101'::uuid]),
       ('00000000-0000-4000-b000-000000000302','TEST PARTY CASH','Ahmedabad','Gujarat','9100000002',0,true,0,ARRAY['00000000-0000-4000-b000-000000000101'::uuid])
ON CONFLICT DO NOTHING;
INSERT INTO lwb_user_companies(user_id,company_id)
SELECT id,'00000000-0000-4000-b000-000000000101' FROM user_profiles WHERE id::text LIKE '00000000-0000-4000-a000-%' ON CONFLICT DO NOTHING;
INSERT INTO lwb_supplier_master(id,supplier_name,gstin,state,is_active,company_id)
VALUES ('00000000-0000-4000-b000-000000000401','TEST SUPPLIER','24AAAAA0000A1Z5','Gujarat',true,'00000000-0000-4000-b000-000000000101')
ON CONFLICT DO NOTHING;
-- Cash In / Cash Out heads (same names as live)
INSERT INTO lwb_acc_categories(kind,name,sort)
SELECT k,n,s FROM (VALUES ('IN','PARTY PAYMENT',10),('IN','OTHER INCOME',990),('OUT','CANTEEN',20),('OUT','SALARY',40),
  ('OUT','SUPPLIER PAYMENT',160),('OUT','OTHER EXPENSE',990)) v(k,n,s)
WHERE NOT EXISTS (SELECT 1 FROM lwb_acc_categories c WHERE c.kind=v.k AND c.name=v.n);
