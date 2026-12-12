#!/usr/bin/env python3
"""Apply the root *.sql files a pull request adds or changes to the TEST project only (Mohit, 12 Dec 2026).

Run by .github/workflows/test-db-schema.yml after the live structure is loaded, so the robot
(tests/system/run.mjs) checks the PR's database change on the test copy BEFORE it reaches live.
Refuses the live project. Usage: test-db-pr-sql.py file.sql [file.sql ...]
"""
import json, os, sys, urllib.request, urllib.error

LIVE_REF = "qstgwhbgbznxemajtave"
REF = os.environ["TEST_REF"].strip()
TOKEN = os.environ["SUPABASE_ACCESS_TOKEN"].strip()
if not REF or REF == LIVE_REF:
    sys.exit("refusing: TEST_REF must be the test project, never live")

summary = []
bad = 0
for f in sys.argv[1:]:
    sql = open(f, encoding="utf-8").read()
    req = urllib.request.Request(f"https://api.supabase.com/v1/projects/{REF}/database/query",
        data=json.dumps({"query": sql}).encode(), method="POST",
        headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json", "User-Agent": "lwb-test-db"})
    try:
        with urllib.request.urlopen(req, timeout=600) as r:
            r.read()
        summary.append(f"- ✅ `{f}` applied on the test project")
        print(f"OK {f}")
    except urllib.error.HTTPError as e:
        bad += 1
        msg = e.read().decode(errors="replace")[:800]
        summary.append(f"- ❌ `{f}`: {msg}")
        print(f"::error file={f}::{msg}")

if os.environ.get("GITHUB_STEP_SUMMARY"):
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as s:
        s.write("### This PR's SQL on the test project\n" + ("\n".join(summary) or "- none") + "\n")
sys.exit(1 if bad else 0)
