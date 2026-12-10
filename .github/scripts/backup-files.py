#!/usr/bin/env python3
"""Download Supabase Storage files for the daily backup (.github/workflows/daily-backup.yml).

usage: backup-files.py LIST.tsv OUT_DIR
  LIST.tsv  one file per line: bucket <TAB> object name  (from storage.objects)
  env SUPABASE_URL, SERVICE_KEY

Files go to OUT_DIR/<bucket>/<object name>. Only counts are printed (the repo is public,
so file names never go to the log). Writes OUT_DIR/../files-result.json.
"""
import concurrent.futures as cf
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

lst, out = sys.argv[1], sys.argv[2]
base = os.environ["SUPABASE_URL"].rstrip("/")
key = os.environ["SERVICE_KEY"]
hdr = {"apikey": key}
if key.startswith("eyJ"):  # legacy service_role JWT; new sb_secret_ keys go in apikey only
    hdr["Authorization"] = "Bearer " + key

rows = []
with open(lst, encoding="utf-8") as f:
    for line in f:
        line = line.rstrip("\n")
        if "\t" in line:
            b, n = line.split("\t", 1)
            if b and n and not n.endswith("/.emptyFolderPlaceholder"):
                rows.append((b, n))


def safe_path(b, n):
    p = os.path.normpath(os.path.join(out, b, n))
    if not p.startswith(os.path.normpath(out) + os.sep):
        raise ValueError("bad path")
    return p


def get(item):
    b, n = item
    url = f"{base}/storage/v1/object/authenticated/{urllib.parse.quote(b, safe='')}/{urllib.parse.quote(n, safe='/')}"
    try:
        dest = safe_path(b, n)
    except ValueError:
        return -1
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=hdr), timeout=120) as r, open(dest, "wb") as w:
                size = 0
                while True:
                    chunk = r.read(1 << 20)
                    if not chunk:
                        break
                    w.write(chunk)
                    size += len(chunk)
            return size
        except urllib.error.HTTPError as e:
            if e.code in (400, 404):
                return -404  # deleted between list and download
            time.sleep(2 * (attempt + 1))
        except Exception:
            time.sleep(2 * (attempt + 1))
    return -1


ok = gone = failed = 0
total = 0
with cf.ThreadPoolExecutor(max_workers=8) as ex:
    for res in ex.map(get, rows):
        if res >= 0:
            ok += 1
            total += res
        elif res == -404:
            gone += 1
        else:
            failed += 1

result = {"listed": len(rows), "copied": ok, "bytes": total, "gone": gone, "failed": failed}
print(json.dumps(result))
with open(os.path.join(os.path.dirname(os.path.normpath(out)), "files-result.json"), "w") as f:
    json.dump(result, f)
# A few files that cannot be read must not stop the database backup, but many failures should show red.
sys.exit(1 if failed > max(5, len(rows) // 50) else 0)
