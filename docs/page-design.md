# Page design rules (Mohit, 30 Dec 2026)

Every new or changed ERP page follows these. Look only: ids, events, rights and numbers stay as they are.

**Colours** blue `#1A4170`, navy `#102947`, orange `#FF6A13` (main button, selected), white, light `#F5F7FA`, grey `#64748B`. Official logo. Black + neon only on the Transport Board.
**Space** 8 inside a group, 16 card padding and phone edges, 24 between sections (`--sp-1/2/3`, `lwb-space.css`). Buttons 48 px on phone / tablet, 40 px with a mouse, 8 px apart.
**Icons** one line family: `ERPShell.icon(name)`, 24 px, one grey. No emoji in new screens. Older pages: add the page to `PAGES` in `lwb-icons.js`; each emoji then shows as a line icon and the text stays the same.
**Motion** 150–300 ms, off with reduced motion.

## Phone (760 px and less): `lwb-phone.js` + `lwb-phone.css`, loaded on every page by `erp-shell.js`

| Rule | Use |
| --- | --- |
| One stats card, swipe | `LWBPhone.deck(box, cards)` |
| One filter button with a menu | `LWBPhone.pill(host, groups, label)` |
| Tab / chip rows of an older page as one filter button | a line in `FILTERS` (`lwb-phone.js`) |
| One-line row, details on tap, swipe for actions | `LWBPhone.dress(rows, data)` |
| Check boxes only after **Select** | button with `data-lpsel` |
| New entry from **+** as a sheet, typed data kept | see `sheet()` for New PO |

A swipe action must also be in the tapped details. A phone button presses the page's own button or function, so rights and checks stay the same.

## Tables and reports

1 px line between rows, no column lines. Text left; numbers, amounts and their headings right with `font-variant-numeric:tabular-nums`; `₹1,23,456.00`. Status = small pill with a dot and one word (green done, orange pending, blue in process, red cancelled / failed, grey inactive). Second-line actions (View, Edit, Print, Download) in one ⋯ menu; daily actions stay visible. Headings small, grey, uppercase. Same totals on screen, PDF, Excel and print.

`lwb-tables.css` + `lwb-tables.js` do this on every page by themselves: write a plain `<table>` with a `<thead>`. `data-lt2="Name"` on a button = in the ⋯ menu on a computer; `data-lt-off` on a table = leave it alone.

## Settings

Titled groups of rows: icon, name + short line, value on the right. Chevron = page, ↗ = other site, switch = real ON / OFF only. Dangerous actions last, in their own red group.

## Check before a PR

360, 390, 768, 1024 and 1440 px: no side scroll, nothing cut or overlapping. Each role sees only what it may. `tests/spacing`, `tests/phone-design`, `tests/web-patterns`, `tests/design-rules`.
