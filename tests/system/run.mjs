// LWB System Test robot (Mohit, 12 Dec 2026).
// Runs on the separate TEST project (lwb-erp-test: live structure, no real data) and only READS live.
// Each check returns one result row: area, role, Hindi title, expected, actual, status (PASS / FAIL / WARN), reason.
// Function tests run inside a transaction that is rolled back, so every run starts from the same seed.
// Usage (GitHub Actions): TEST_REF, LIVE_REF, SUPABASE_ACCESS_TOKEN, [SITE_URL]  ->  writes results.json
import {writeFileSync, readFileSync, readdirSync} from 'node:fs';

const TEST_REF = process.env.TEST_REF, LIVE_REF = process.env.LIVE_REF || 'qstgwhbgbznxemajtave';
const TOKEN = process.env.SUPABASE_ACCESS_TOKEN, SITE = process.env.SITE_URL || 'https://luxurywristbrand.com';
if (!TEST_REF || TEST_REF === LIVE_REF) throw new Error('TEST_REF must be the test project, never live');

async function api(ref, query) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: 'POST', headers: {Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', 'User-Agent': 'lwb-system-test'},
    body: JSON.stringify({query})});
  const t = await r.text();
  if (!r.ok) { let m = t; try { m = JSON.parse(t).message || t } catch {} throw new Error(String(m).replace(/^Failed to run sql query: /, '').slice(0, 400)); }
  return t ? JSON.parse(t) : [];
}
const test = q => api(TEST_REF, q);
// LIVE: read-only. Every live query runs in a READ ONLY transaction.
const live = q => api(LIVE_REF, `begin transaction read only; ${q}; commit;`);

export const ID = {admin: '00000000-0000-4000-a000-000000000001', manager: '00000000-0000-4000-a000-000000000002',
  accounts: '00000000-0000-4000-a000-000000000003', cashier: '00000000-0000-4000-a000-000000000004',
  sales: '00000000-0000-4000-a000-000000000005', warehouse: '00000000-0000-4000-a000-000000000006',
  driver: '00000000-0000-4000-a000-000000000008'};
const SKU_A = '00000000-0000-4000-b000-000000000201', SUPPLIER = '00000000-0000-4000-b000-000000000401';
const as = role => `select set_config('request.jwt.claims','{"sub":"${ID[role]}","role":"authenticated"}',true);`;
// one rolled-back transaction as `role`; `body` ends with a SELECT that returns one row
const CATS = `select set_config('lwb.cat_in',(select id::text from public.lwb_acc_categories where kind='IN' and name='OTHER INCOME' limit 1),true),
  set_config('lwb.cat_out',(select id::text from public.lwb_acc_categories where kind='OUT' and name='CANTEEN' limit 1),true);`;
const scenario = (body) => test(`begin; ${CATS} set local role authenticated; ${body}; rollback;`).then(r => r[0] || {});

const results = [];
const add = (r) => { results.push({area: 'func', role: '', expected: '', actual: '', reason: '', where: '', ...r}); };
async function check(meta, fn) {
  try { add({...meta, ...(await fn())}); }
  catch (e) { add({...meta, status: 'FAIL', actual: 'Error', reason: String(e.message || e).slice(0, 300)}); }
}
const inr = n => '₹' + Number(n).toLocaleString('en-IN');

// ---------- ⚙ Function tests ----------
const cashIn = (amt, kind, cat) => `select public.lwb_acc_add_entry5(jsonb_build_object('date',public.lwb_acc_today(),'kind','${kind}',
  'category_id',nullif(current_setting('lwb.cat_${kind.toLowerCase()}',true),''),'mode','CASH','amount',${amt},'remark','robot'))`;
const closing = `(public.lwb_acc_dashboard(public.lwb_acc_today(),public.lwb_acc_today())->>'closing')::numeric`;
const inward = (cases) => `select public.lwb_post_goods_inward('TEST SUPPLIER','ROBOT-'||floor(random()*1e9)::text,current_date,current_date,'','','','robot',
  '[{"sku_id":"${SKU_A}","cases":${cases},"pcs":0,"rate_per_case":null,"taxable_amount":"10000.00","total_amount":"11800.00"}]'::jsonb,'','','${SUPPLIER}')`;
const saleable = `coalesce((select saleable_pcs from public.lwb_live_stock where sku_id='${SKU_A}'),0)`;
const damaged = `coalesce((select damaged_pcs from public.lwb_live_stock where sku_id='${SKU_A}'),0)`;

async function functionTests() {
  // ids of the cash heads are read outside the role (accounts can not read the head table directly)
  await check({area: 'func', role: 'accounts', title: 'Cash In ₹100 → Cash बढ़े', where: 'Accounts Dashboard › Cash In'}, async () => {
    const r = await scenario(`${as('accounts')} select public.lwb_acc_set_opening(public.lwb_acc_today(),5000,'robot');
      create temp table _b as select ${closing} b; ${cashIn(100, 'IN', 'OTHER INCOME')}; select (select b from _b) b, ${closing} a`);
    const ok = Number(r.a) - Number(r.b) === 100;
    return {expected: `${inr(r.b)} → ${inr(Number(r.b) + 100)}`, actual: `${inr(r.b)} → ${inr(r.a)}`, status: ok ? 'PASS' : 'FAIL',
      reason: ok ? 'ठीक' : 'Cash In की entry बनी, पर Dashboard का Cash total उतना नहीं बदला'};
  });
  await check({area: 'func', role: 'accounts', title: 'Cash Out ₹30 → Cash घटे', where: 'Accounts Dashboard › Cash Out'}, async () => {
    const r = await scenario(`${as('accounts')} select public.lwb_acc_set_opening(public.lwb_acc_today(),5000,'robot');
      create temp table _b as select ${closing} b; ${cashIn(30, 'OUT', 'CANTEEN')}; select (select b from _b) b, ${closing} a`);
    const ok = Number(r.b) - Number(r.a) === 30;
    return {expected: `${inr(r.b)} → ${inr(Number(r.b) - 30)}`, actual: `${inr(r.b)} → ${inr(r.a)}`, status: ok ? 'PASS' : 'FAIL',
      reason: ok ? 'ठीक' : 'Cash Out के बाद Cash total सही नहीं घटा'};
  });
  await check({area: 'func', role: 'accounts', title: 'Cash Out रद्द (cancel) → Cash वापस', where: 'Accounts Dashboard › Cancel'}, async () => {
    const r = await scenario(`${as('accounts')} select public.lwb_acc_set_opening(public.lwb_acc_today(),5000,'robot');
      create temp table _b as select ${closing} b; create temp table _e as ${cashIn(30, 'OUT', 'CANTEEN')} id;
      select public.lwb_acc_cancel_entry((select id from _e),'robot cancel'); select (select b from _b) b, ${closing} a`);
    const ok = Number(r.a) === Number(r.b);
    return {expected: `${inr(r.b)} (वापस)`, actual: inr(r.a), status: ok ? 'PASS' : 'FAIL', reason: ok ? 'ठीक' : 'Cancel के बाद भी Cash वापस नहीं आया'};
  });
  await check({area: 'func', role: 'admin', title: 'Goods Inward 10 पेटी → Stock बढ़े', where: 'Goods Inward › Inventory'}, async () => {
    const r = await scenario(`${as('admin')} create temp table _b as select ${saleable} b; ${inward(10)}; select (select b from _b) b, ${saleable} a`);
    const ok = Number(r.a) - Number(r.b) === 240;
    return {expected: `${r.b} → ${Number(r.b) + 240} pcs`, actual: `${r.b} → ${r.a} pcs`, status: ok ? 'PASS' : 'FAIL',
      reason: ok ? 'ठीक' : 'Goods Inward save हुआ, पर Inventory में उतना stock नहीं बढ़ा'};
  });
  await check({area: 'func', role: 'warehouse', title: 'Damage entry → approve से पहले stock न घटे', where: 'Stock Transfer / Damage'}, async () => {
    const r = await scenario(`${as('admin')} ${inward(10)}; create temp table _b as select ${saleable} b; ${as('warehouse')}
      select public.lwb_stx_request('{"from_bucket":"SALEABLE","to_bucket":"DAMAGE","reason":"robot","lines":[{"sku_id":"${SKU_A}","cases":1,"pcs":0}]}'::jsonb);
      select (select b from _b) b, ${saleable} a`);
    const ok = Number(r.a) === Number(r.b);
    return {expected: `${r.b} pcs (बिना बदलाव)`, actual: `${r.a} pcs`, status: ok ? 'PASS' : 'FAIL', reason: ok ? 'ठीक' : 'Approval से पहले ही stock बदल गया'};
  });
  await check({area: 'func', role: 'manager', title: 'Damage approve → Saleable घटे, Damage बढ़े', where: 'Approvals › Stock move'}, async () => {
    const r = await scenario(`${as('admin')} ${inward(10)}; create temp table _b as select ${saleable} s, ${damaged} d; ${as('warehouse')}
      create temp table _q as select public.lwb_stx_request('{"from_bucket":"SALEABLE","to_bucket":"DAMAGE","reason":"robot","lines":[{"sku_id":"${SKU_A}","cases":1,"pcs":0}]}'::jsonb) j;
      ${as('manager')} select public.lwb_stx_decide(array(select jsonb_array_elements_text(j->'ids')::bigint from _q),'APPROVE','robot');
      select (select s from _b) s, (select d from _b) d, ${saleable} s2, ${damaged} d2`);
    const ok = Number(r.s) - Number(r.s2) === 24 && Number(r.d2) - Number(r.d) === 24;
    return {expected: `Saleable −24, Damage +24`, actual: `Saleable ${r.s}→${r.s2}, Damage ${r.d}→${r.d2}`, status: ok ? 'PASS' : 'FAIL',
      reason: ok ? 'ठीक' : 'Approve के बाद stock सही bucket में नहीं गया'};
  });
}

// ---------- 🔑 Role access (database level: the page buttons call these) ----------
const DENY = [
  {fn: 'Cash entry', allowed: ['admin', 'accounts', 'cashier'], sql: cashIn(100, 'IN', 'OTHER INCOME')},
  {fn: 'Goods Inward', allowed: ['admin', 'manager', 'warehouse'], sql: inward(1)},
  {fn: 'Stock move request', allowed: ['admin', 'manager', 'warehouse'],
    sql: `select public.lwb_stx_request('{"from_bucket":"SALEABLE","to_bucket":"DAMAGE","reason":"robot","lines":[{"sku_id":"${SKU_A}","cases":0,"pcs":1}]}'::jsonb)`},
  {fn: 'User का role बदलना', allowed: ['admin'], sql: `select public.lwb_admin_set_user_role('${ID.driver}'::uuid,'admin',null,true)`},
];
async function roleTests() {
  for (const d of DENY) {
    for (const role of Object.keys(ID).filter(r => !d.allowed.includes(r))) {
      await check({area: 'access', role, title: `${role} → "${d.fn}" न कर पाए`, where: 'Database rule'}, async () => {
        const pre = d.fn === 'Stock move request' ? `${as('admin')} ${inward(1)};` : '';
        try {
          await scenario(`${pre} ${as(role)} ${d.sql}; select 1 x`);
          return {expected: 'रोका जाए', actual: 'हो गया', status: 'FAIL', reason: `${role} login से ये काम हो गया, जो सिर्फ़ ${d.allowed.join(', ')} कर सकते हैं`};
        } catch (e) {
          const m = String(e.message).split('\n')[0].replace(/^ERROR:\s*(P0001:)?\s*/, '').slice(0, 120);
          const perm = /(only|required|not allowed|permission|denied|admin|login|active)/i.test(m);
          return perm ? {expected: 'रोका जाए', actual: 'रोका गया', status: 'PASS', reason: m}
            : {expected: 'रोका जाए', actual: 'रुका, पर दूसरे कारण से', status: 'WARN', reason: 'Role की रोक नहीं दिखी, काम इस कारण रुका: ' + m};
        }
      });
    }
  }
}

// ---------- 🛡 Cyber security ----------
// Functions that are meant to work before login (login page, website order form).
const OPEN_OK = /^(lwb_login_email|lwb_mpin_(status|verify|weak|is_admin)|lwb_maintenance_(status|gate|on)|lwb_web_catalog|lwb_web_order_submit|current_user_role|lwb_reset_own_password|lwb_is_admin|lwb_active_role|lwb_role_in|lwb_pay_hidden|lwb_pay_hide_blocks|lwb_view_as_mode|lwb_data_open|lwb_gps_save|lwb_gps_collect_ok)$/;
// (pay_hidden / pay_hide_blocks / view_as_mode / data_open: on/off flags used inside security rules; gps_*: GPS device with its secret key)
async function securityTests() {
  await check({area: 'security', title: 'हर table पर security rule (RLS) चालू', where: 'Live database'}, async () => {
    const r = (await live(`select count(*) filter (where not rowsecurity) n, count(*) t, string_agg(tablename, ', ') filter (where not rowsecurity) l from pg_tables where schemaname='public'`))[0];
    return {expected: '0 बिना rule', actual: `${r.n} / ${r.t}`, status: Number(r.n) === 0 ? 'PASS' : 'FAIL', reason: Number(r.n) === 0 ? 'ठीक' : 'बिना rule: ' + r.l};
  });
  await check({area: 'security', title: 'बिना login खतरनाक function न चलें', where: 'Live database (anon key)'}, async () => {
    // open to anon: FAIL when the body writes (insert / update / delete / dynamic SQL) and has no login / role / secret check;
    // WARN when it is SECURITY DEFINER (reads past RLS) without a check; plain helpers (no table access) are fine.
    const rows = await live(`select p.proname n, p.prosecdef sd,
        p.prosrc ~* '(auth\\.uid|lwb_is_admin|lwb_active_role|current_user_role|user_profiles|raise exception|secret)' guard,
        p.prosrc ~* '\\m(insert|update|delete|truncate|execute)\\M' writes,
        p.prosrc ~* '\\mfrom\\s+public\\.' reads
      from pg_proc p where p.pronamespace='public'::regnamespace and p.prorettype<>'trigger'::regtype
      and has_function_privilege('anon',p.oid,'EXECUTE') order by 1`);
    const open = rows.filter(r => !OPEN_OK.test(r.n));
    const bad = [...new Set(open.filter(r => r.writes && !r.guard).map(r => r.n))];
    // any other owner-rights (SECURITY DEFINER) function open without login = look at it (12 Dec 2026: none left)
    const look = [...new Set(open.filter(r => r.sd).map(r => r.n))].filter(n => !bad.includes(n));
    const total = new Set(open.map(r => r.n)).size;
    return {expected: '0 खतरनाक', actual: `${bad.length} खतरनाक, ${look.length} जाँचें (${total} खुले)`,
      status: bad.length ? 'FAIL' : look.length ? 'WARN' : 'PASS',
      reason: bad.length ? 'बिना login data बदल सकते हैं: ' + bad.slice(0, 10).join(', ')
        : look.length ? 'बिना login खुले owner-rights function (जाँचें): ' + look.slice(0, 10).join(', ') : `ठीक (${total} खुले function में login / role की जाँच है या वो data नहीं छूते)`};
  });
  await check({area: 'security', title: 'बिना login कोई View (report) न खुले', where: 'Live database (anon key)'}, async () => {
    const rows = await live(`select c.relname n from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in ('v','m')
      and has_table_privilege('anon',c.oid,'SELECT') and not coalesce(c.reloptions::text[] && array['security_invoker=true','security_invoker=on'],false) order by 1`);
    return {expected: '0 view', actual: `${rows.length} view`, status: rows.length ? 'FAIL' : 'PASS',
      reason: rows.length ? 'बिना login खुले (owner के हक़ से चलते हैं): ' + rows.map(r => r.n).join(', ') : 'ठीक'};
  });
  await check({area: 'security', title: 'बिना login कोई data न दिखे', where: 'Test database (anon key)'}, async () => {
    // as anon, try to read every table; any row = leak (test DB has seed rows in parties, SKUs, users)
    const r = (await test(`begin; set local role anon; create temp table _leak(t text, n bigint);
      do $$ declare t text; n bigint; begin for t in select tablename from pg_tables where schemaname='public' loop
        begin execute format('select count(*) from public.%I', t) into n; if n > 0 then insert into _leak values (t, n); end if;
        exception when others then null; end; end loop; end $$;
      select count(*) c, string_agg(t||':'||n, ', ') l from _leak; rollback;`))[0];
    return {expected: '0 table', actual: `${r.c} table`, status: Number(r.c) === 0 ? 'PASS' : 'FAIL', reason: Number(r.c) === 0 ? 'ठीक' : 'बिना login दिखा: ' + r.l};
  });
  await check({area: 'security', title: 'Salesman, Admin का काम न कर पाए', where: 'Test database'}, async () => {
    const r = (await test(`begin; set local role authenticated; ${as('sales')} create temp table _ok(f text);
      do $$ begin
        begin perform public.lwb_admin_set_user_role('${ID.sales}'::uuid,'admin',null,true); insert into _ok values ('role बदलना'); exception when others then null; end;
        begin perform public.lwb_set_maintenance(true, 'robot'); insert into _ok values ('maintenance'); exception when others then null; end;
        begin perform public.lwb_acc_reset_run(current_date,'RESET',0,'[]'::jsonb); insert into _ok values ('accounts reset'); exception when others then null; end;
      end $$; select count(*) c, string_agg(f, ', ') l from _ok; rollback;`))[0];
    return {expected: 'सब रोके जाएँ', actual: Number(r.c) ? `${r.c} हो गए` : 'सब रोके गए', status: Number(r.c) ? 'FAIL' : 'PASS', reason: Number(r.c) ? 'Salesman से हो गया: ' + r.l : 'ठीक'};
  });
  // Every function a page button calls (client.rpc("lwb_...")) must stay callable after a security change,
  // else that page breaks. Checked on the TEST project, where a PR's own SQL is applied first.
  await check({area: 'access', title: 'हर page के button का function login वाले user के लिए खुला', where: 'Test database (PR की SQL के साथ)'}, async () => {
    const root = new URL('../../', import.meta.url).pathname, names = new Set();
    for (const f of readdirSync(root).filter(f => /\.(html|js)$/.test(f))) {
      const t = readFileSync(root + f, 'utf8');
      for (const m of t.matchAll(/rpc\([^)]{0,60}?["'`](lwb_\w+)["'`]/g)) names.add(m[1]);
    }
    const list = [...names].map(n => `'${n}'`).join(',');
    const rows = await test(`select n, bool_or(has_function_privilege('authenticated',p.oid,'EXECUTE') or has_function_privilege('anon',p.oid,'EXECUTE')) ok
      from unnest(array[${list}]::text[]) n left join pg_proc p on p.proname=n and p.pronamespace='public'::regnamespace group by n`);
    // old fallback call kept in users.html for a database without the newer setup (never runs on live)
    const OLD_FALLBACK = new Set(['lwb_admin_set_page_access']);
    const missing = rows.filter(r => r.ok === null && !OLD_FALLBACK.has(r.n)).map(r => r.n), closed = rows.filter(r => r.ok === false).map(r => r.n);
    return {expected: '0 बंद', actual: `${closed.length} बंद, ${names.size} function`, status: closed.length ? 'FAIL' : missing.length ? 'WARN' : 'PASS',
      reason: closed.length ? 'Page इन्हें call करता है पर ये बंद हैं: ' + closed.slice(0, 10).join(', ')
        : missing.length ? 'Page में नाम है पर database में function नहीं: ' + missing.slice(0, 10).join(', ') : 'ठीक'};
  });
  await check({area: 'security', title: 'Website code में कोई secret key न हो', where: 'Website files'}, async () => {
    const root = new URL('../../', import.meta.url).pathname, bad = [];
    for (const f of readdirSync(root).filter(f => /\.(html|js)$/.test(f))) {
      const t = readFileSync(root + f, 'utf8');
      if (/sb_secret_[A-Za-z0-9]/.test(t)) bad.push(f);
      for (const m of t.match(/eyJhbGciOi[\w-]+\.([\w-]+)\.[\w-]+/g) || []) {
        try { if (/service_role/.test(Buffer.from(m.split('.')[1], 'base64').toString())) bad.push(f); } catch {}
      }
    }
    return {expected: '0 file', actual: `${bad.length} file`, status: bad.length ? 'FAIL' : 'PASS', reason: bad.length ? 'Secret key मिली: ' + bad.join(', ') : 'ठीक (सिर्फ़ public key)'};
  });
  await check({area: 'security', title: 'Website security headers', where: SITE.replace('https://', '')}, async () => {
    const r = await fetch(SITE + '/login.html', {redirect: 'manual'});
    const need = {'strict-transport-security': 'HTTPS ज़बरदस्ती', 'x-content-type-options': 'nosniff', 'x-frame-options|content-security-policy': 'Frame block', 'referrer-policy': 'Referrer'};
    const miss = Object.entries(need).filter(([h]) => !h.split('|').some(x => r.headers.get(x))).map(([, v]) => v);
    const csp = !!r.headers.get('content-security-policy');
    return {expected: 'सब headers', actual: miss.length ? `${miss.length} कम` : 'सब हैं', status: miss.length ? 'FAIL' : csp ? 'PASS' : 'WARN',
      reason: miss.length ? 'नहीं लगे: ' + miss.join(', ') : csp ? 'ठीक' : 'Content-Security-Policy नहीं लगा'};
  });
  await check({area: 'security', title: 'Supabase security advisor', where: 'Live project'}, async () => {
    const r = await fetch(`https://api.supabase.com/v1/projects/${LIVE_REF}/advisors/security`, {headers: {Authorization: `Bearer ${TOKEN}`}});
    if (!r.ok) return {expected: '0 ERROR', actual: 'पढ़ नहीं पाया', status: 'WARN', reason: `HTTP ${r.status}`};
    const lints = (await r.json()).lints || [];
    const err = lints.filter(l => l.level === 'ERROR'), warn = lints.filter(l => l.level === 'WARN');
    const top = [...new Set(err.map(l => l.title))].slice(0, 4).join(', ');
    return {expected: '0 ERROR', actual: `${err.length} ERROR, ${warn.length} WARN`, status: err.length ? 'FAIL' : warn.length ? 'WARN' : 'PASS', reason: err.length ? top : warn.length ? [...new Set(warn.map(l => l.title))].slice(0, 4).join(', ') : 'ठीक'};
  });
}

// ---------- ⚖ हिसाब मिलान (LIVE, read only) ----------
const liveAdmin = `select set_config('request.jwt.claims', json_build_object('sub',(select id from public.user_profiles where lower(role)='admin' and active order by created_at limit 1),'role','authenticated')::text, true); set local role authenticated;`;
async function reconTests() {
  await check({area: 'recon', title: 'कल का Closing Cash = आज का Opening Cash', where: 'Live › Accounts Dashboard'}, async () => {
    const r = (await live(`${liveAdmin} select (public.lwb_acc_dashboard(public.lwb_acc_today()-1,public.lwb_acc_today()-1)->>'closing')::numeric y,
      (public.lwb_acc_dashboard(public.lwb_acc_today(),public.lwb_acc_today())->>'opening')::numeric t`))[0];
    const d = Number(r.t) - Number(r.y);
    return {expected: 'फ़र्क ₹0', actual: d ? `फ़र्क ${inr(d)}` : `${inr(r.t)} = ${inr(r.y)}`, status: d ? 'FAIL' : 'PASS',
      reason: d ? `कल Closing ${inr(r.y)}, आज Opening ${inr(r.t)}` : 'ठीक'};
  });
  await check({area: 'recon', title: 'कोई SKU का stock minus में न हो', where: 'Live › Inventory'}, async () => {
    const rows = await live(`select sku_name, pcs_per_case, saleable_pcs, damaged_pcs from public.lwb_live_stock where saleable_pcs<0 or damaged_pcs<0 order by sku_name`);
    const fmt = x => { const c = Math.trunc(x.saleable_pcs / x.pcs_per_case), p = x.saleable_pcs % x.pcs_per_case; return `${x.sku_name}: ${c} पेटी${p ? ' ' + p + ' pcs' : ''}`; };
    return {expected: '0 SKU', actual: `${rows.length} SKU`, status: rows.length ? 'FAIL' : 'PASS',
      reason: rows.length ? 'Minus stock: ' + rows.slice(0, 6).map(fmt).join(', ') : 'ठीक'};
  });
}

const t0 = Date.now();
await functionTests();
await roleTests();
await securityTests();
await reconTests();
const count = s => results.filter(r => r.status === s).length;
const out = {run_at: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000),
  total: results.length, pass: count('PASS'), fail: count('FAIL'), warn: count('WARN'), results};
writeFileSync(process.env.OUT || 'results.json', JSON.stringify(out, null, 1));
console.log(`PASS ${out.pass}  FAIL ${out.fail}  WARN ${out.warn}  (${out.seconds}s)`);
for (const r of results.filter(r => r.status !== 'PASS')) console.log(`${r.status}  [${r.area}] ${r.title} — ${r.reason}`);

// Save the run on LIVE for the admin report page (System Test Report). Only this one insert writes to live;
// it keeps the newest 60 runs. Before lwb_system_test_setup.sql is applied the table is missing: just warn.
if (process.env.SAVE_LIVE_LOG === '1') {
  const lit = s => s == null ? 'null' : `'${String(s).replace(/'/g, "''")}'`;
  try {
    await api(LIVE_REF, `insert into public.lwb_system_test_log(run_at,seconds,total,pass,fail,warn,trigger,results,run_url)
      values (${lit(out.run_at)}::timestamptz,${out.seconds},${out.total},${out.pass},${out.fail},${out.warn},${lit(process.env.RUN_TRIGGER || 'manual')},
      ${lit(JSON.stringify(results))}::jsonb,${lit(process.env.RUN_URL)});
      delete from public.lwb_system_test_log where id not in (select id from public.lwb_system_test_log order by run_at desc limit 60)`);
    console.log('Saved to live System Test Report');
  } catch (e) { console.log('::warning::Could not save to live report: ' + e.message); }
}
