# Driver office pages: shared display helpers (20 Dec 2026)

`driver-office-ui.js` holds the four display helpers that `driver-collections.html` and `driver-returns.html`
had copied in full: `fmt`, `when`, `node`, `message`. Both pages now take them from `window.LWBDriverUI`.
Nothing else moved. Each page keeps its own role checks, RPC calls, money math and buttons.

## What each page loads, in order

| # | File | Why | Notes |
|---|------|-----|-------|
| 1 | `erp-fit.js` | screen fit | head, first |
| 2 | `erp-date.js` | `LWBDate.dt` (India time) | `when()` needs it at call time |
| 3 | `erp-period.js`, `erp-recent.js` | top bar date, newest-first sort | |
| 4 | `vendor/supabase-js-2.119.0.js` | `window.supabase` | existing client, unchanged |
| 5 | `brand-filter.js`, `page-role.js` | brand filter, `lwbPageRole()` | |
| 6 | **`driver-office-ui.js?v=20261220a`** | `LWBDriverUI` | plain script, not `defer`; must come before the page script |
| 7 | `party-list.js`, `tally-note.js` (defer) | party suggestions, Tally note | |
| 8 | `erp-shell.js?v=…` (defer) | top bar, ERP confirm / prompt boxes | `lwbPageRole` waits for it |
| 9 | `dial-book.js` (collections only, defer) | call buttons | |
| 10 | inline page script | the page itself | first lines check `LWBDriverUI` |

## Helpers (display only)

- `fmt(n)`: `₹` + en-IN with exactly two decimals. `null`, `""`, text → `₹0.00`. Negative shows `₹-12.50` (as before).
  Never use it for saving or comparing money.
- `when(v)`: `LWBDate.dt(v, "—")`. Empty → `—`; text that is not a date is shown as it is.
- `node(tag, text, cls)`: new element; text is set with `textContent`, so names with `<`, `>` never run as HTML.
- `message(text, type)`: the `#message` line; type `error` / `success` / empty; empty text hides the line.

## If the file does not load

The page shows "This page did not load fully. Check the internet and reload the page." in red, turns off every
button / box in the page, and stops before the database client starts. Nothing can be loaded or saved.

## Cache version (sw.js)

`sw.js` keeps every own `.js` with `?v=` on the phone and refreshes it in the background. When you change
`driver-office-ui.js`, change its `?v=` in **both** pages in the same PR.

## Tests (fake Supabase, no live data)

```
cd tests/driver-office-ui && npm install && node --test
BASE_REF=<commit before a change> node --test      # also checks the change reverses cleanly
```

`golden.json` is what both pages showed and sent before this change (41 scenarios: roles, tabs, search,
`?order=` links, empty, errors, Approve / Reject / Receive money / Verify, markup in names, null / 0 /
negative / large amounts, bad dates). Refresh it only when a change to these pages is meant to change the
screen: `node capture.mjs ../.. golden.json`, then read the diff.

## Rollback

Revert the commit, or: put back the four helper lines in both pages, remove the `driver-office-ui.js` script
tag and the load check, delete `driver-office-ui.js`. No SQL, no data, no cache clear needed.
