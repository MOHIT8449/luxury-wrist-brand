#!/usr/bin/env python3
"""Load the live database STRUCTURE (no data) into the separate test project.

Used by .github/workflows/test-db-schema.yml. Talks to the Supabase Management API
(SUPABASE_ACCESS_TOKEN) and only ever to TEST_REF; it refuses the live project.
Every run starts the test project's public schema from empty, so it can be run again.
Web calls (WhatsApp, push, Gmail) are switched off in the test project: net.http_post is
a stub there that sends nothing.
"""
import json, os, re, sys, time, urllib.request, urllib.error

LIVE_REF = "qstgwhbgbznxemajtave"
REF = os.environ["TEST_REF"].strip()
TOKEN = os.environ["SUPABASE_ACCESS_TOKEN"].strip()
if not REF or REF == LIVE_REF:
    sys.exit("refusing: TEST_REF must be the test project, never live")
OUT = sys.argv[1]

def q(sql, tries=3):
    req = urllib.request.Request(f"https://api.supabase.com/v1/projects/{REF}/database/query",
        data=json.dumps({"query": sql}).encode(), method="POST",
        headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json", "User-Agent": "lwb-test-db"})
    for i in range(tries):
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                return json.loads(r.read() or b"null")
        except urllib.error.HTTPError as e:
            msg = e.read().decode(errors="replace")[:1500]
            if e.code in (429, 502, 503, 504) and i < tries - 1:
                time.sleep(5 * (i + 1)); continue
            raise SystemExit(f"HTTP {e.code}: {msg}")

PRE = "SET check_function_bodies = false; SELECT pg_catalog.set_config('search_path', '', false); SET client_min_messages = warning;\n"

# 1. empty public schema + safe stubs
# In small parts first: one DROP SCHEMA of everything needs more locks than the test project has
# ("out of shared memory", 30 Dec 2026: 1,770 functions, 1,217 tables / indexes, 1,343 triggers).
# The list is made before the first drop: CASCADE may take a later one with it, and IF EXISTS then skips it.
DROP_PART = """
DO $do$
DECLARE cmds text[]; c text;
BEGIN
  SELECT array_agg(format('DROP %s IF EXISTS public.%I CASCADE', x.kind, x.relname)) INTO cmds FROM (
    SELECT CASE k.relkind WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' ELSE 'TABLE' END AS kind, k.relname
    FROM pg_catalog.pg_class k WHERE k.relnamespace = to_regnamespace('public') AND k.relkind IN ('r','p','v','m')
    ORDER BY k.oid LIMIT 40) x;
  IF cmds IS NULL THEN
    SELECT array_agg(format('DROP ROUTINE IF EXISTS %s CASCADE', x.oid::regprocedure)) INTO cmds FROM (
      SELECT p.oid FROM pg_catalog.pg_proc p WHERE p.pronamespace = to_regnamespace('public')
        AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
      ORDER BY p.oid LIMIT 300) x;
  END IF;
  FOREACH c IN ARRAY coalesce(cmds, '{}') LOOP EXECUTE c; END LOOP;
END $do$;
"""
LEFT = """SELECT (SELECT count(*) FROM pg_catalog.pg_class WHERE relnamespace = to_regnamespace('public') AND relkind IN ('r','p','v','m'))
 + (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.pronamespace = to_regnamespace('public')
    AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')) AS n"""
for _ in range(100):
    if not int(q(LEFT)[0]["n"]): break
    q(DROP_PART)
q("""
DROP SCHEMA IF EXISTS public CASCADE;
CREATE SCHEMA public;
COMMENT ON SCHEMA public IS 'standard public schema';
CREATE SCHEMA IF NOT EXISTS net;
CREATE OR REPLACE FUNCTION net.http_post(url text, body jsonb DEFAULT '{}'::jsonb, params jsonb DEFAULT '{}'::jsonb,
  headers jsonb DEFAULT '{}'::jsonb, timeout_milliseconds integer DEFAULT 5000) RETURNS bigint
  LANGUAGE sql AS $$ SELECT 0::bigint $$;
COMMENT ON FUNCTION net.http_post(text,jsonb,jsonb,jsonb,integer) IS 'TEST PROJECT: sends nothing';
GRANT USAGE ON SCHEMA net TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION net.http_post(text,jsonb,jsonb,jsonb,integer) TO anon, authenticated, service_role;
""")

# 2. schema, split at pg_dump object headers
src = open(os.path.join(OUT, "public-schema.sql"), encoding="utf8").read()
src = re.sub(r"^\\(un)?restrict .*$", "", src, flags=re.M)
src = src.replace("CREATE SCHEMA public;", "").replace("COMMENT ON SCHEMA public IS 'standard public schema';", "")
blocks = re.split(r"\n(?=--\n-- Name: )", src)
chunks, cur = [], ""
for b in blocks:
    if cur and len(cur) + len(b) > 350_000:
        chunks.append(cur); cur = ""
    cur += "\n" + b
if cur.strip(): chunks.append(cur)
for i, c in enumerate(chunks, 1):
    q(PRE + c)
    print(f"schema part {i}/{len(chunks)} ok", flush=True)

# 3. grants, same as live
g = open(os.path.join(OUT, "public-grants.sql"), encoding="utf8").read().splitlines()
for i in range(0, len(g), 1500):
    q("\n".join(g[i:i + 1500]))
print(f"grants ok ({len(g)} lines)")

# 4. storage bucket settings (no files)
b = open(os.path.join(OUT, "storage-buckets.sql"), encoding="utf8").read()
ins = [l.replace("INSERT INTO storage.buckets", "INSERT INTO storage.buckets", 1) + "" for l in b.splitlines() if l.startswith("INSERT INTO storage.buckets")]
if ins:
    q("\n".join(l.rstrip(";") + " ON CONFLICT (id) DO NOTHING;" for l in ins))
print(f"buckets ok ({len(ins)})")

sp = os.path.join(OUT, "storage-policies.sql")
if os.path.exists(sp):
    t = open(sp, encoding="utf8").read()
    if t.strip(): q("SET search_path = public, extensions;\n" + t)
    print(f"storage policies ok ({t.count('CREATE POLICY')})")

# 5. test logins (one per role) + small master data, fresh random password each run
seed = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "tests", "system", "seed.sql")
if os.path.exists(seed):
    import secrets
    pw = secrets.token_urlsafe(18)
    q(open(seed, encoding="utf8").read().replace("__TEST_PASSWORD__", pw))
    gh_env = os.environ.get("GITHUB_ENV")
    if gh_env:
        print(f"::add-mask::{pw}")
        with open(gh_env, "a") as f: f.write(f"LWB_TEST_PASSWORD={pw}\n")
    print("seed ok")

r = q("""select (select count(*) from pg_tables where schemaname='public') tables,
 (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public') functions,
 (select count(*) from pg_policies where schemaname='public') policies,
 (select count(*) from pg_tables where schemaname='public' and not rowsecurity) no_rls,
 (select count(*) from storage.buckets) buckets,
 (select count(*) from pg_policies where schemaname='storage') storage_policies""")
print("TEST DB:", json.dumps(r))
with open(os.environ.get("GITHUB_STEP_SUMMARY", "/dev/null"), "a") as f:
    f.write(f"### Test DB loaded\n`{json.dumps(r)}`\n")
