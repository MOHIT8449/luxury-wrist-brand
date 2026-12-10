# Daily backup and restore (Mohit, 10 Dec 2026)

## What is backed up, where

| Part | How | Kept |
|---|---|---|
| Database: all ERP data (`public`), logins (`auth`), Storage file list (`storage`) | `pg_dump` every night 3:00 AM IST, `.github/workflows/daily-backup.yml` | 90 days (run artifacts `lwb-db-YYYY-MM-DD`) + the 1st of every month for ever (release `db-monthly-backups`) |
| Scheduled jobs (pg_cron) | `pg_dump -n cron` in the same artifact (`lwb-cron-…`) | same |
| Photos / bills / PDFs (Supabase Storage) | new + changed files of the last 2 days every night (`lwb-files-new-…`), ALL files every Sunday (`lwb-files-full-…`) | 90 days |
| Second copy on the owner's Google Drive, folder "LWB ERP Backup" (when the `GDRIVE_RCLONE_TOKEN` secret is set; rclone, scope `drive.file`) | database daily + 1st of month, Storage weekly full copy | database 31 days + monthly for ever, files last 3 weeks |
| Website code, SQL files, Edge Functions | GitHub repo (every change is a commit) | for ever |
| Website hosting | Cloudflare Pages (`luxurywristbrand.com`), builds again from GitHub | — |

Supabase itself (first run, 10 Dec 2026): the live project keeps **7–8 daily database copies** of its own
(paid plan, no PITR). Those live inside Supabase, are kept only about a week, and never include the Storage
files (photos / PDFs). So the nightly copy above is the only copy outside the live database. The backup page shows what Supabase reports.

Every copy is **locked** (gpg: AES-256, with the RSA-4096 public key `.github/backup-public-key.asc`,
fingerprint `EC2E D533 4414 65CB 5775 6EDD 9652 5A5B C6B3 D891`) because this repo is public. The nightly job
has only the public key: it can lock, never open. To open you need both:
- the private key `BACKUP-PRIVATE-KEY.asc` and
- its password `BACKUP-KEY.txt`
(both with Mohit, project files `backups/`). **Keep a second copy of both offline** (pen drive / password
manager). Without them the copies cannot be opened.

Every night the database copy is also **test-restored** into an empty Postgres 17 inside the job and every
table is counted against the live database. Result: Settings > **Daily Backup** (`backups.html`, Admin), and
`public.lwb_backup_log`. GitHub e-mails the owner when a nightly run fails.

## Restore

Needs: a computer with PostgreSQL 17 client tools (`pg_restore`, `psql`) and `gpg`.

1. **Download**: GitHub > Actions > *Daily backup* > the last green run > Artifacts > `lwb-db-YYYY-MM-DD`
   (and for photos: the last `lwb-files-full-…` plus every `lwb-files-new-…` after it). Unzip.
2. **Unlock**:
   ```sh
   gpg --batch --import BACKUP-PRIVATE-KEY.asc        # once per computer (asks nothing)
   gpg --batch --pinentry-mode loopback --passphrase-file BACKUP-KEY.txt -o lwb-db.dump -d lwb-db-YYYY-MM-DD.dump.gpg
   mkdir -p files && gpg --batch --pinentry-mode loopback --passphrase-file BACKUP-KEY.txt -d lwb-files-full-YYYY-MM-DD.tar.gpg | tar -xf - -C files/
   ```
3. **New Supabase project** (if the old one is gone): create it (same region, Mumbai `ap-south-1`), copy its
   *Session pooler* connection string as `NEW_DB`.
4. **Database**:
   ```sh
   # all ERP tables, functions, policies and data
   pg_restore --no-owner -d "$NEW_DB" -n public lwb-db.dump
   # logins (users keep their e-mail / password / MPIN)
   pg_restore --no-owner --data-only -d "$NEW_DB" -n auth -t users -t identities lwb-db.dump
   # storage buckets (files come in step 5)
   pg_restore --no-owner --data-only -d "$NEW_DB" -n storage -t buckets lwb-db.dump
   ```
   Errors about Supabase's own extensions / roles that already exist are normal.
5. **Files**: upload each `files/<bucket>/` folder back to the same bucket with the same paths
   (Supabase CLI: `supabase storage cp -r files/<bucket> ss:///<bucket> --experimental`).
6. **Point the ERP to the new project**: replace the old project URL `qstgwhbgbznxemajtave` and the
   publishable key in the pages (one search-and-replace PR), set `SUPABASE_PROJECT_REF` in
   `.github/workflows/*.yml`, update the GitHub secrets (DB password, access token), deploy the Edge
   Functions again (`Supabase apply` > Run workflow `fn:<name>`) and re-enter their secrets. Cloudflare
   stays as it is.
7. **Scheduled jobs**: `pg_restore --no-owner --data-only -d "$NEW_DB" -n cron -t job lwb-cron.dump`
   (or run the `lwb_*_setup.sql` files that call `cron.schedule` again).

**Only some rows lost** (database still fine): restore the copy into a local / scratch Postgres
(`pg_restore --no-owner -d scratch lwb-db.dump`), find the rows, and copy just those back.

Monthly copies older than 90 days: GitHub > Releases > `db-monthly-backups` > `lwb-db-YYYY-MM.dump.gpg`.

## Google Drive setup (once)

On a computer with rclone: `rclone authorize "drive" "eyJzY29wZSI6ImRyaXZlLmZpbGUifQ"` (= scope `drive.file`, base64 without "=" padding), sign in
with the owner's Google account, Allow. Copy the token JSON it prints into the GitHub secret
`GDRIVE_RCLONE_TOKEN` (Settings > Secrets and variables > Actions). The next nightly run also copies to Drive.
