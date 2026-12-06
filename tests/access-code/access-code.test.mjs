import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';

// lwb_access_code_setup.sql on a tiny copy of the tables (no live database).
// The hash must be the same one the lwb-forgot-password-wa Edge Function checks: sha256("reset:" + user + ":" + code).
const ids={admin:'00000000-0000-4000-8000-000000000001',sales:'00000000-0000-4000-8000-000000000002',
  nomob:'00000000-0000-4000-8000-000000000003',off:'00000000-0000-4000-8000-000000000004'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid primary key);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text,mobile text);
CREATE FUNCTION public.lwb_is_admin() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id=auth.uid() AND p.active AND p.role='admin') $$;
`);
const rows=[[ids.admin,'admin',true,'Owner','9512297456'],[ids.sales,'sales',true,'Ravi','9876543210'],[ids.nomob,'sales',true,'No Mobile',null],[ids.off,'sales',false,'Left','9000000001']];
for(const r of rows){await db.query('insert into auth.users values($1)',[r[0]]);await db.query('insert into user_profiles values($1,$2,$3,$4,$5)',r)}
await db.exec(await readFile(new URL('../../lwb_access_code_setup.sql',import.meta.url),'utf8'));
await db.exec(await readFile(new URL('../../lwb_access_code_setup.sql',import.meta.url),'utf8')); // safe to run again

const as=async(who,q,p=[])=>{await db.exec(`SET request.jwt.claim.sub='${ids[who]}'`);return db.query(q,p)};
const fails=async(who,q,p,re)=>{try{await as(who,q,p);assert.fail('should fail')}catch(e){assert.match(e.message,re)}};

test('Admin makes a 6-digit code; only its hash is kept, same hash as the Edge Function', async()=>{
  const r=(await as('admin','select lwb_admin_access_code($1) r',[ids.sales])).rows[0].r;
  assert.match(r.code,/^\d{6}$/);assert.equal(r.mobile,'9876543210');assert.equal(r.name,'Ravi');
  const row=(await db.query('select * from lwb_pw_reset_codes where user_id=$1',[ids.sales])).rows[0];
  assert.equal(row.code_hash,createHash('sha256').update('reset:'+ids.sales+':'+r.code).digest('hex'));
  assert.equal(row.tries,0);assert.equal(row.issued_by,ids.admin);
  assert.ok(new Date(row.expires_at)-Date.now()>2.9*864e5);
  const list=(await as('admin','select * from lwb_admin_access_codes()')).rows;
  assert.deepEqual(list.map(x=>x.user_id),[ids.sales]);
  // a new code replaces the old one and resets the tries
  await db.query('update lwb_pw_reset_codes set tries=4');
  const r2=(await as('admin','select lwb_admin_access_code($1) r',[ids.sales])).rows[0].r;
  const row2=(await db.query('select * from lwb_pw_reset_codes where user_id=$1',[ids.sales])).rows[0];
  assert.equal(row2.tries,0);assert.equal(row2.code_hash,createHash('sha256').update('reset:'+ids.sales+':'+r2.code).digest('hex'));
  // used by the Edge Function (hash cleared) -> not waiting any more
  await db.query('update lwb_pw_reset_codes set code_hash=null,expires_at=null');
  assert.equal((await as('admin','select * from lwb_admin_access_codes()')).rows.length,0);
});

test('only Admin; login needs a mobile and must be active', async()=>{
  await fails('sales','select lwb_admin_access_code($1)',[ids.sales],/Only an active Admin/);
  await fails('sales','select * from lwb_admin_access_codes()',[],/Admin permission/);
  await fails('admin','select lwb_admin_access_code($1)',[ids.nomob],/Login Mobile/);
  await fails('admin','select lwb_admin_access_code($1)',[ids.off],/INACTIVE/);
});
