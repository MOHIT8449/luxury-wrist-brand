# LUXURY WRIST BRAND ERP — rules for every change

Live site: https://luxurywristbrand.com (the only domain; never share *.pages.dev links).
Running notes of every feature: `PROJECT_HANDOFF.md` (add a section on top for each change).

## What's new entry — REQUIRED in every PR (Mohit, 2 Dec 2026)

Admin sees a "What's new" side panel (`whats-new.js`) after each update. Its list is
`whats-new.json`. **Admin only** (Mohit, 16 Dec 2026): no other role ever gets the panel, button
or popup, and `functions/_middleware.js` serves `whats-new.json` only to an Admin login. **Every PR that changes anything staff can see adds ONE entry at the
top of `items`** — do it without being asked:

```json
{"id": <top id + 1>, "date": "YYYY-MM-DD (merge day, IST)", "roles": ["accounts", "cashier"], "page": "accounts-dashboard.html",
 "en": {"t": "Short title", "d": "One or two simple lines: what changed and where."},
 "hi": {"t": "छोटा टाइटल", "d": "आसान हिंदी में एक-दो लाइन: क्या बदला और कहाँ।"}}
```

- `roles`: who the change is for (shown to Admin as tags) — `admin`, `manager` (Sales Head), `accounts`, `cashier`,
  `sales` (Salesman), `warehouse` (Godown Manager), `transport`, `driver`, or `"*"` for
  everyone. Only Admin sees the list.
- `page`: page to open (optional, `name.html`). Title ≤ 90 letters, text ≤ 320 letters.
- Write for staff, not developers: no table / function names. Hindi in Devanagari, simple words.
- Newest first; ids only go up; never edit an old entry's id.
- Only for a PR with no visible change (tests, docs, CI): write `whats-new: skip` in the PR
  description. The `What's new entry` check fails a PR that changes pages / scripts / SQL
  without an entry.
- Check: `cd tests/whats-new && npm install && node --test`.

## Other standing rules

- Pages: compact layout, no sideways scroll on phone, action buttons in one row, key
  numbers (amount, rate, difference, status) bold / coloured, secondary info muted.
- Show screenshots (web + phone) before merging.
- SQL: root `*.sql` files are applied to Supabase by the `Supabase apply` workflow on
  merge; confirm they ran (`lwb_sql_apply_log`). Never ask the owner to run SQL.
