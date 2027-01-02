# LUXURY WRIST BRAND ERP — Project Handover

## 21 December 2026 — Self Pickup: Out for delivery at the gate = Delivered (Mohit, voice)
Self Pickup POs were already on Gate Pass > Out (`lwb_gate_board` lists every loaded PO); like every PO they go out only after the Tally bill (LXY-01430 on 21 Dec was waiting for its bill, so its Out tick was off). New `lwb_self_pickup_gate_delivered_setup.sql`: AFTER INSERT trigger on `lwb_po_out_delivery`; for a Self Pickup PO (`lwb_is_self_pickup`) it sets `orders.status = 'delivered'` and adds a `lwb_admin_order_marks` DELIVERED row (`marked_by_role = 'GATE'`, note "Self Pickup: delivered when it left the gate"). PO / Sales, Billing and dashboard mark labels show "Gate". Old Self Pickup POs already out are not changed. Test: `tests/driver-trip/self-pickup-gate.test.mjs`.

## 21 December 2026 — Out for delivery without Trip OTP (TEMPORARY) + no-app drivers (Mohit, voice)
A driver with no app login (third-party vehicle, e.g. GOPAL PAWAR · GJ19Y9416) never gets an `lwb_dtrip` row, so there was never an OTP for him: `lwb_gate_out` has no OTP check (LXY-01405 went out 21 Dec 10:46 IST). Then Mohit asked: "अभी टेम्पररी ... विदाउट OTP सभी का आउट ऑफ डिलीवरी". New `lwb_trip_start_at_gate_setup.sql`: an AFTER INSERT trigger on `lwb_po_out_delivery` runs `lwb_dtrip_ensure` for the driver logins on that PO's mobile and touches READY trips that have the PO as a stop; a BEFORE INSERT/UPDATE trigger on `lwb_dtrip` turns a READY trip with any stop already out into STARTED (`start_how = 'GATE'`, bell "Out for delivery at the gate (no OTP)"). Switch: `lwb_trip_gate_settings.auto_start` (true now; set false to bring the OTP back), read by `lwb_trip_gate_auto()`. `gate-pass.html`: each waiting vehicle shows **🚚 Trip starts on Out** / **📵 No app · no OTP** (or 🔑 OTP after Out when the switch is off); no Trip OTP buttons while auto start is on; the Out toast says the trip started. Busy-vehicle rule (PR 902) unchanged. Test: `tests/driver-trip/trip-start-at-gate.test.mjs` (3 tests).

## Coca-Cola sales on WhatsApp at 1 PM (2 Jan 2027)

- Mohit (voice): every day at 1 PM the day's Coca-Cola sales like the night report images; Rajnigandha never in it.
- `lwb_sales_noon_whatsapp_setup.sql`: `lwb_sales_noon_docs` takes the Coca-Cola images of `lwb_sales_day_docs` and makes four: with office, without office (salesmen only), office only (Sales Heads and Admin), SKU-wise; each has the time. `_claim / _call / _tick / _page / _save / _test` as in the night report; cron `lwb_sales_noon_whatsapp`. Log kind `SALES_NOON`, so the night report's "After last report" is not touched.
- Same day (Mohit): twice a day, 1 PM and 6:30 PM (`noon_time2`, empty = once), and only two images: only salesmen; office and salesmen. The second send has `@2` at the end of `report_key`.
- Edge Function `lwb-daily-whatsapp` body `{noon: date}`. Switch, time (`lwb_daily_wa_config.noon_on / noon_time`) and Test to me: WhatsApp Reports.
- Test: `tests/daily-whatsapp/sales-noon.test.mjs`.

## WhatsApp: demo of a party's order for Admin, Sales Head, Salesman (2 Jan 2027)

- Mohit: first send me the demo of how a party orders on WhatsApp: a post of the day (250 ml Thums Up, Sprite, Fanta, Coke, Limca) with Order Now below it. For now it is for Admin, Sales Head and Salesmen, no parties. They type "Demo <party name>" to 99926 99905 (`supabase/functions/lwb-wa-order/demo.js`).
- A salesman can pick only his own parties (`lwb_party_salesman`).
- He gets the post (`assets/wa-posts/`, 1.91:1 so a Meta template can use it too), the order page at that party's rate, the bill and the last message. The demo is `state.demo` in his own staff session; `pageCall` checks again that the number is verified staff of those roles. Nothing goes to the party, and the `demo:` buttons never reach `lwb_web_order_intake`.
- Team post (Mohit, same day): "Mr. <name>, please Order Now", a demo line below, to Admin, Sales Heads and Salesmen. "Demo" alone gives it. To send it first, `lwb-wa-order?team=1` with the daily-report secret, from SQL (`net.http_post`): `{"a":"template"}` makes the Meta template `lwb_team_order_post_demo` or gives its status; `{"a":"send","users":[ids]}` sends it. The server refuses everyone except those roles. Order Now opens a demo page (DEMO PARTY, grade C), also before the number is verified, because it has no party data. Delivery results: function log lines `wa status`.
- Sending the post to parties is NOT built. Outside 24 hours after a party's own message, WhatsApp takes only an approved Meta template.

## Back from New PO logged the salesman out (Mohit, 2 Jan 2027)

- Complaint (Bimal): Back asks OTP. On Android Chrome, Back answers a page's calls from the browser's stored copy. New PO (`maybeSingle`, a list) and the Dashboard (`single`, one object) read `user_profiles` at the same address, so the Dashboard got the list, took the account as not active and called `signOut()`. A salesman needs OTP at every login, so it asked again.
- `fresh-read.js`, right after `vendor/supabase-js` on every page: database and login reads use `cache: "no-store"`, so they always ask the server. **New pages must load it too** (the test checks).
- OTP rules are not changed. Test: `tests/menu-links/back-cache.test.mjs` (own small server, because Playwright routes skip the browser's store).

## Out for delivery: vehicle box removed (Mohit, 30 Dec 2026)
PO / Sales > Out: the whole "Out for delivery · n / n vehicles" box is gone (heading, Refresh GPS, vehicle cards, one-minute GPS refresh). `out-fleet.js` and
`tests/out-fleet` are deleted, so the page makes no GPS calls for the list. Each PO row still shows its vehicle, driver and Out time. Unchanged: the small map inside a
single PO (`po-live-map.js`), Live Tracking, Vehicle GPS and GPS recording from driver phones. Test: `tests/out-no-vehicle-box`.

## Inventory: Party-wise returns (1 Jan 2027)

- Mohit: wants returns party-wise on the Damage & Leakage tab. Button there (also in Actions, `inventory.html?tab=ret`): one line per party with Damage / Leakage / Gasless / Expiry / Total bad / Good in cases; tap = its items. **Item-wise** switch: one line per item, tap = its parties (Mohit, same day). Dates and brand = top bar. Excel: the list, the two levels together, and every return.
- **All entries** (first view; Mohit named the columns): Date, Party Name, Item Name, Quantity, Reason for Return, Expiry Date. One line per reason and expiry date; Excel has the same six columns.
- Expiry date was never stored. `lwb_return_exp_date_setup.sql` patches `lwb_gate_return_add` (run it after `lwb_return_edit_setup.sql`): optional `dates` per item line, kept as `lines[].dates`. Entered in Add return (`gate-return.js`) and Edit / Count (`driver-returns.html`). Optional; the driver app does not ask it. Older returns show Not entered.
- SQL `lwb_party_goods_returns_setup.sql`: read-only `lwb_party_goods_returns(from, to)` for Admin, Sales Head, Godown Manager, Accounts. Verified godown counts only (`lwb_gate_returns`, counted driver returns), day = when the return was entered; waiting ones are only counted in the note.
- Not the same as Owner Control > Returns: that is the money Accounts took off the party's balance and has no damage type. Also not the whole Damage & Leakage stock: purchase damage has no party.
- Tests: `tests/party-returns-report` (`node --test`, `node screens.mjs`).

## No siren for anyone: popup + two vibrations (1 Jan 2027)

- Mohit: stop the siren; show a popup in its place (same actions, Later as before) and vibrate twice on the phone. Names in code (`siren`, `TASK_SIREN`, `LWBSiren`) stay.
- `lwb_task_popup_setup.sql`: `lwb_task_my_sirens()` (asked by the installed Android app) is always empty, so old apps go silent without an update. `lwb_task_my_sirens(p_popup boolean)` gives the list to the website and the new app; same name, so `lwb_maintenance_gate` needs no change. Do not run the older siren SQL files again after it.
- `task-siren.js`: white popup, no sound, no flashing, `navigator.vibrate([250,150,250])` once per reminder. iPhone browsers cannot vibrate; Android Chrome only after the page was touched once. An open popup is checked every minute and closes by itself when the task was handled on another screen. `erp-notify-popup.js` skips TASK_SIREN (no second popup or sound).
- `sw.js`: urgent alert vibrates `[250,150,250]` (phone's normal notification tone stays); ERP open on screen = only the popup.
- Android (**new app version needed**): channel `task-popup` without sound, old channel `task-siren-alarm` deleted, `task_siren.ogg` removed. `SirenActivity` opens over the lock screen; a rate request shows Approve / Reject (opens the ERP), because the server refuses Done on it. Until a phone has the new version it gets nothing from the app itself: the popup shows when the ERP is open, or as a phone alert if alerts are on.
- Same timing: every 20 minutes, 9 AM - 8 PM, till done. Admin gets none.
- Tests: `tests/admin-no-siren`, `tests/rate-ask-keep`, `tests/push`, `android/tests/screens.py`.

## CAPTCHA on the website login, step 1 (1 Jan 2027)

- Mohit: put a CAPTCHA on the website login. `LWBCaptcha.mount(box)` in `lwb-captcha.js` (same Turnstile widget as order.html) shows the check above Sign In on `login.html`. It starts when the form is seen, so a browser already signed in does not load it.
- The token goes to Supabase as `captchaToken`. Supabase checks it only when its own CAPTCHA setting is on. **That setting is OFF and must stay OFF for now:** the Android app signs in with the password itself (`TrackingApi.login`) and sends no token, so every installed app would be refused.
- So today this is a check on the page only; a script that calls the login API directly is not stopped by it. That is still held by the wrong-try limits of the mobile login, Supabase's own limits and the OTP.
- Cloudflare asks for a tick = no login call before the tick. Cloudflare not reachable or in error = login works without a token, so staff are never locked out.
- Step 2 (not done): the app sends a token too, "Send Code" by email sends one (`resetPasswordForEmail`), all phones have that app version, then the Supabase setting goes on.
- Tests: `tests/login-captcha`.

## All Listings: pencil looked dead (1 Jan 2027)

- Mohit: the pencil does not open. Log of that minute: the popup's data took about 4 s; the screenshot at 12:25:23 is inside that wait and shows nothing.
- Why: "Opening..." was hidden 0.4 s after the frame loaded, but Edit SKU shows only after its own login check and data. In between a see-through frame covered the page. If `sku-master.html` could not load its data, that frame stayed for ever.
- `erp-embed.js`: tells the parent `open` when the popup shows; `LWBEmbed.fail(text)` when it can not. `listings.html`: "Opening..." stays until `open`; Close / Esc; Try again after 12 s; the reason as a toast.
- `sku-master.html`: rate packs and price data load together (one wait less).
- Tests: `tests/sku-price-scheme` (slow, failed and refused popup).

## Accounts tap opened Login, then the Dashboard (1 Jan 2027)

- Mohit (iPhone, Admin): tap Accounts, the Login page comes, then the page that was open before. Seen in the live log, 5:41 AM.
- Why: `party-billing.html` moves on to `accounts-dashboard.html` at once. On an iPhone every call still running on a page fails when the page leaves. `otpGuard` read the failed `lwb_login_otp_ok` as "OTP not done" and opened Login over the move; Login found the login valid and opened the Dashboard.
- `erp-shell.js`: `otpGuard` opens Login only on a clear `false`. A call cut off while the page is leaving is not answered for 8 s (`__lwbLeaveFetch`), so no page can send the user elsewhere over the tap. The database still refuses a login without the OTP (`lwb_maintenance_gate`).
- Pages that ask `auth.getUser()` and the Dashboard: no answer = try again after 4 s, not Login / logout.
- `login.html`: no answer from the server never logs out (3 tries, then a message). Already logged in and sent here by an ERP page = back to that page (`cameFrom`), once in 20 s per page.
- Access of every role is unchanged. Open question to Mohit: Cashier's menu shows Tasks, Complaint Box and Keyboard Shortcuts, but those pages do not take the Cashier role and open the Dashboard (no Cashier login is active today).
- Tests: `tests/menu-links` (every menu link of 8 roles, Accounts tabs, taps while a page is loading, weak net).

## Rates by party grade only (31 Dec 2026)

- Mohit: rates go by grade only, from 1 Jan 2027. The old rules (Shree Jagdish Traders, Self pickup, Below 3 ton) are off in `lwb_rate_slabs` and gone from the rates popup, its history, the side panel and New PO. The base row is without a weight. Nothing is deleted; `lwb_grade_rates_only_setup.sql` says how to undo it.
- **Own grade on every order:** the weight / transport / pallet conditions of the grades are cleared, so New PO, `lwb_rate_grade_pick` (website / WhatsApp orders) and Party rate all give the party's own grade.
- **A grade rate changes:** `lwb_party_offer_follow_grade` ends the running own rates (`lwb_party_rate_offer_lines.ended_at`) of the parties of that grade for that pack, fixed ones too. An offer with no line left is cancelled with "Ended: new grade rate". An own rate given after the change is used as before. "Given rates" shows "(ended)". The file itself ends no rate.
- **Party without a grade:** no Coca-Cola rate in New PO (box empty and locked, PO not saved) and none on the website / WhatsApp order page. Admin and each Sales Head get one task `PARTY_GRADE_NEED` listing the parties (Coca-Cola brand, a Coca-Cola order in 60 days, or asked from New PO) and pick the grade inside it (`lwb_party_grade_need`, `lwb_party_grade_give`) or next to the party name in New PO. It closes by itself; cron every 10 minutes. An old PO being changed, cash sale and focus parties are not stopped.
- **No list rate on any page** (Mohit): gone from All Listings, Edit SKU, history, new pack and New PO (no party picked = no rate filled). `lwb_rate_packs.slab3_rate` stays in the database as the rate the free bottles are counted at in the landing; the rates popup keeps it equal to grade C when C is changed. No landing changes by this update.
- **Monthly task:** `lwb_rate_month_task`, 8:00 AM on the 1st (2nd / 3rd if missed), to Admin: "New grade-wise rate list", opens All Listings.
- **ROI:** no ROI button on grades. ROI typed in the calculator of a pack is counted in every margin of that pack and in no other pack. `lwb_rate_slab_roi` is not read by these pages any more.
- **Order when run again:** `lwb_direct_dispatch_setup.sql`, `lwb_party_rate_offer_setup.sql`, `lwb_party_offer_grade_setup.sql`, `lwb_party_offer_reset_setup.sql`, `lwb_rate_ask_party_rate_setup.sql`, `lwb_roi_when_used_setup.sql`, `lwb_web_order_grade_rate_setup.sql`, `lwb_wa_order_page_setup.sql`, then this file: it patches functions of those.
- Tests: `tests/grade-rates-only`, `tests/listing-calculator`, `tests/web-order`.

## Direct Vehicle: third Transportation choice, counted apart (31 Dec 2026)

- Mohit: the company's truck goes straight to the party. A third choice beside Self pickup and Delivery; not in the salesman-wise report, not in delivery pending, own report for Admin; not in a salesman's target but in the company target.
- New PO: Admin and Sales Head can pick it (salesman: Delivery only, as before). The word on every page is "Direct Vehicle" now (was "Direct dispatch").
- `lwb_direct_vehicle_apart_setup.sql`: `lwb_direct_pending`, `lwb_direct_summary` (Admin / Sales Head), `lwb_direct_sales`, and in-place patches (marks `/*dv_...*/`, safe to run again) of the live reports, delay alerts, My orders, Sales Head report, order flow tasks and `lwb_target_data`. **When a file that replaces one of those functions runs again, run this file after it.**
- When the company truck is confirmed on the Direct Vehicle page, the approved PO gets the loaded cases and the Delivered mark by itself (`lwb_direct_done`), and Accounts is asked for the bill then, not at approval. Never touches unapproved, cancelled or godown POs.
- Night WhatsApp report (`lwb_sales_day_whatsapp_setup.sql`): salesmen and SKU images leave it out (one line shows it, "not in total"); new Admin image "Direct Vehicle" with today's orders and all pending ones, only when there is one.
- PO / Sales: own "Direct" tab, not in Transport pending or late; line "Direct Vehicle pending" under Total Pending Delivery. Sales Targets: own row, added to the company total only.
- No old order was changed. Tests: `tests/direct-vehicle` (`apart`, `page`), `tests/daily-whatsapp`.

## Gate Pass of a Viha PO goes by the Tally bill (31 Dec 2026)

- Mohit: LXY-01713 and LXY-01589 had their Tally bill but the gate said Bill pending, because a Viha PO waited for its Viha bill to be printed. Printing has nothing to do with the gate: bill number entered = Out for delivery.
- `lwb_viha_gate_tally_setup.sql` replaces `lwb_po_bill_ready`, `lwb_viha_gate_no` and `lwb_gate_bill_lines`: one rule for every PO. The gate shows the Tally bill number. Viha bill, print mark and Viha books are unchanged. No page change.
- **Order when run again: `lwb_viha_billing_setup.sql`, `lwb_viha_old_bill_setup.sql`, then this file.** The first two hold the old rule; the second alone stops with "not as expected" after this file.
- Test: `tests/viha-billing`.

## Party rate in All Listings, with two images (31 Dec 2026)

- Mohit: give a party its rate from All Listings the way the old Party Rate Offer page did, with one image for the party (rates only) and one for the owner (GR, landing, rate, margin), with ROI removable. The parts of the landing (MEPD, free bottles) were shown first and taken out the same day; the owner's image keeps only a small grey "MEPD 1% · OMS ₹48.68" under each pack (OMS = the amount taken in the landing, free bottles in ₹).
- `party-rate.js` (`LWBPartyRate.open`), button "Party rate" beside "Rate list", Admin and Sales Head. Pick a party: its present rate per pack (own rate, or the grade / Focus rate when that is lower, same rule as New PO), or fill from another grade. Margin typed = rate up to the next ₹5, as before.
- A pack with its own ROI has it counted, with a Remove button (Admin); the choice is saved as the line's ROI. Margin = rate − landing of All Listings, as on the Rate card.
- Saved by the existing `lwb_party_rate_offer_save` (until changed / till a date / one order; godown or direct only), so order lines, Rate card and approvals need no change. A line on a grade keeps following it (± difference). "Given rates": last year's rates of the party, images, use again, cancel.
- Image sizes (Mohit): the party's image is a 3 × 5 inch label, the owner's 4 × 6 inch, 300 dots to the inch; all packs stay on one label.
- `rate-image.js` draws the party image, the owner's image (headed "Landing") and the WhatsApp text; the Rate card of New PO uses it too. Sharing the party image keeps it in "Sent" of the Rate card (`lwb_rate_quote_save`); the owner's image is never kept as sent and has no Share or WhatsApp button.
- No category lines (CSD, Juice, Water) on the screen or in these images; the Rate card image of New PO keeps them. No SQL. Tests: `tests/party-rate`. One offer for many parties at once is still not on any page.

## Old rate pages removed, everything in All Listings (31 Dec 2026)

- Mohit: remove Rate & Scheme, Slab Rate list and the old rate list. `rates.html` and `party-rates.html` are small redirect pages now (old links and bookmarks open All Listings; `#asks` opens Approvals > rate asks). No table, rate, party rate or bill was removed; order lines, Rate card and approvals still use `lwb_party_rate_offers`.
- `listing-rates.js` (A / B button in All Listings, "Change rates" in Edit SKU): list rate, grade rates, order size rates (parties without a grade), ROI of a grade (Admin, only on a pack with ROI) and the price history. Saved by `lwb_listing_rates_save`: all or none, refused when someone changed a rate in between, one Rate Ledger entry. Sales Head can use it too (without ROI).
- Changing the list rate moves no other rate. On a free bottle pack it moves the landing, shown in the popup.
- New pack: All Listings > Link rate pack > New pack (`lwb_rate_pack_new`): name, pieces, GR, optional MRP and list rate; linked to the SKU in the same step. Rest is typed in the calculator.
- MEPD: only what is typed on the pack (calculator or Edit SKU). The category MEPD scheme has no page any more; `lwb_mepd_schemes` (both old rows ended in Nov 2026) is still read, so old orders keep their figures.
- All Listings writes the landing kept for PO profit once per visit (`lwb_pack_limits_sync`), as every Rate & Scheme save did.
- Not on any page now: grade names and the 3 ton / self pickup rules (`lwb_rate_slabs`), default MEPD % (1), Company ROI of the old offers, Rate Ledger corrections, slab rate image, circular upload, one offer for many parties at once.
- SQL: `lwb_listing_rates_setup.sql`. Tests: `tests/listing-calculator` (`rates-sql`, `page`), `tests/sku-price-scheme`, `tests/landing-list`.

## Old ROI marks of party rates (31 Dec 2026)

- Party rates saved with ROI ₹5 in the days of ROI on every category count it only while the pack has its own ROI: Rate card and order lines (`rate-card.js` `line()`), grade step (`lwb_pack_party_rates`), PO List mark for orders from 31 Dec 2026 (`lwb_party_roi_orders`). SQL: `lwb_roi_party_lines_setup.sql`. Saved lines and old orders are not changed.
- The Rate card line with ROI used the class of the With ROI button (`rc-roi`, inline-flex) and broke out of the table; it is `rc-ru` now.

## ROI only on the listings that have it, Rate list without the ROI switch (31 Dec 2026)

- Mohit: the company used to give ROI on every case of every category; now only on some packs. ROI counts only on a listing where it is typed.
- `LWBLandingList.roiOf(pack)` = the pack's own `lwb_rate_packs.roi` (blank or 0 = none). All Listings, Rate & Scheme, Edit SKU and Rate card follow it. A grade marked ROI on a pack without its own ROI gets none.
- All Listings > calculator: a typed ROI is now saved on the pack (before it was only counted on the screen); clearing it saves 0. `lwb_listing_calc_apply` in `lwb_roi_per_listing_setup.sql`.
- All Listings > Rate list: Pack, GR, Landing with paise (same number as the listing). A pack with ROI has a green "With ROI" line (Admin only), also in the image and Excel. The With / Without ROI switch is gone.
- The Company ROI setting (Rate & Scheme > Company ROI) stays only for the old Party Rate Offer page and its ROI report.

## STTS Ledger > Monthly account (31 Dec 2026)

- Mohit: every calendar month from 1 Jan 2027 (older months left out), what we gave in the market against what the company paid. Two books stay apart: the godown (ERP, orders keep using the physical stock) and the company system (DMS). The company pays only for what is billed in the DMS.
- `stts-ledger.html` first tab, sums in `stts-account.js` (`LWBSttsAcc.build(data, month)`), data from `lwb_stts_account(to)` (`lwb_stts_account_setup.sql`, reads only; Admin / Sales Head / Accounts).
- Rules from Mohit: margin = bill rate − landing of that day. To take = paid cases × ₹ off in full, or × free bottles × (GR per bottle − ₹1), e.g. 496 ÷ 28 − 1 = 16.71 × 3 = ₹50.13; our margin is not taken off. Free cases come on top in the DMS: 100 cases at 3.2 on 28 = 111.43 out of the company stock. Not billed = godown sale − paid cases, carried to the next month.
- Real margin = margin + (STTS per case − to take per case), only for bills up to the last STTS date. MEPD, QPS, WPL and ROI are taken as in the calculator. Party returns are not taken off the godown sale.
- Company item -> our SKU by size, brand, can / zero / diet and MRP; an item with no match is listed on top (Pack link is the fallback).
- Still open: company stock against godown stock; needs a sample of the DMS stock report. Test: `tests/stts-ledger/account.test.mjs`.

## Free bottle OMS: ₹1 less per bottle (31 Dec 2026)

- Mohit: OMS = free bottles × (GR / case − ₹1) − free bottles × (margin / case). GR 496, 28 a case, 3.2 free, margin 10 = 52.34. One count only (`free_bottle`): a separate company count was tried and dropped the same day. The ₹1 was taken off once before and removed on 13 Nov 2026 (#354); it is back.
- Calculator (Mohit, same day): the result is one **Landing rate**. ROI is blank and counts only when typed (screen only, the landing is saved without ROI). Margin is a "Try a margin" example, never saved: `Save` sends `keep_rate`, so the list rate stays and rates are set by grade. Tapping Free bottles opens the sum.
- The sum is copied in rates.html, listings.html, listing-calculator.js, order-entry.html, sales-common.js, role-dashboard.js, profit-view.js, party-rates.html, sku-price.js and the WhatsApp order function; `tests/listing-calculator` checks that all of them agree. The sku-price history and fixing a ledger entry keep the old sum before 31 Dec 2026.
- SQL `lwb_free_bottle_oms_setup.sql`: replaces `lwb_calc_pack_parts` and `lwb_listing_calc_apply` (run it again after `lwb_listing_calculator_setup.sql`), updates the stored landings of free bottle SKUs and adds one ledger entry, without ending the special rates of parties: the formula changed, not the company scheme.

## All Listings: grade rates button + price history (31 Dec 2026)

- Mohit: the margin is not the same for every party, so grade rates must be changeable beside the calculator at any time, and the price changes must be visible date-wise. Admin only.
- `data-lsg` button in `listings.html` opens `LWBListingCalculator.openGrades`: landing, list rate, then margin and rate of each active grade (and FOCUS PARTY); typing one gives the other (`calcLanding().rt` is the inverse of `mg`; +ROI grades include the ROI). Order size / transport slabs are not here, they follow the list rate.
- Save: review step, the rates are read again (stops when someone else changed one), then the existing `lwb_grade_rates_change`. No new SQL.
- History button in both popups: `packHistory` compares the `lwb_rate_history` entries of the pack (same as Rate & Scheme, Rate Ledger, Pack history), found by pack name.
- Phone: the landing box takes the whole row so that both buttons keep 48px.
- Tests: `tests/listing-calculator` (page test "grade rates and history", web / laptop / phone / small).

## All Listings: landing and margin calculator + WPL (31 Dec 2026)

- Admin only. The calculator button beside the rate in `listings.html` (`listing-calculator.js` / `.css`): popup on a computer, sheet on a phone. GR is locked; MEPD, cash OMS or free bottles, QPS, WPL, ROI and our margin give the landing and the list rate. A running MEPD category scheme wins. Built on draft PR #1067.
- WPL is a new pack term (`lwb_rate_packs.wpl`, 0 for every pack at first). It comes off the landing like QPS on every page that works out a landing.
- Apply opens a review step. When the landing changes, the grade rates (`grade-step.js`) are asked there, same as Edit SKU: keep, or change now.
- Save = `lwb_listing_calc_apply(..., p_rates)` (`lwb_listing_calculator_setup.sql`): terms, list rate, picked grade rates, price limits and one ledger entry, all or nothing. It works the figures out again and stops when they do not match the page.
- The margin may be below 0 (pack sold under its landing). A free bottle pack keeps its whole-rupee list rate (675, not 675.01): same rule in the page and in the database.
- Tests: `cd tests/listing-calculator && npm install && node --test` (sums, SQL on PGlite, the real page with made-up rates; needs Playwright for the page).

## Opening credit is set against bills first, then kasar (31 Dec 2026)

- Mohit: without kasar the party shows due, with it the party shows advance. Cause: the ledger counted the opening Cr, but `lwb_order_tally_due` (bill due) did not, and the kasar box only accepts the full bill due, so kasar also covered the opening Cr.
- SQL `lwb_opening_credit_adjust_setup.sql`: an opening Cr is one more receipt in `lwb_party_receipt_free_b` (`lwb_party_allocs.receipt_id` = id of the opening row), so new bills, payments and refunds use it, oldest first. `lwb_opening_left(id)` = opening not used yet (also less refunds that no payment covered). Trigger `trg_lwb_opening_sync`: opening changed / deleted = splits taken back and set again. Patched in place: `lwb_party_billing`, `lwb_sales_outstanding`, `lwb_party_credit` (opening left), `lwb_order_payments` (row `OPENING`), `lwb_paid_deliver_sweep` (opening is not proof of delivery), `lwb_kasar_cancel` (refit after undo). Ledger functions unchanged.
- **Re-running** `lwb_brand_money_setup.sql`, `lwb_party_refund_setup.sql`, `lwb_viha_billing_setup.sql`, `lwb_kasar_setup.sql`, `lwb_speed_money_calls_2_setup.sql` or `lwb_paid_delivered_auto_setup.sql` later undoes part of this: run this file after them.
- Once: 4 kasar entries corrected (old ones cancelled, kept) and the opening Cr of all parties set against bills due. Test: `tests/opening-credit`.

## Transport, Live Tracking and Driver pages in the phone design (30 Dec 2026)

- `lwb-icons.js`: on the pages in its `PAGES` list each emoji is wrapped in `<span class="lx">` that shows a line icon. The text stays in the page, so WhatsApp, print, Excel, tests and code that reads a button are not changed. Add a page name to `PAGES` for the next module. Maps and the Transport Board are left out.
- Phone (`lwb-phone.css`, last block): counters are one card that swipes; red counters come first. `FILTERS` in `lwb-phone.js`: tab / chip rows as one filter button in Live Tracking and Vehicle Report (it presses the page's own tabs).
- Driver app (`driver-app.js`): no change in flow, buttons or places, only icons.
- Fixed on the way (phone): Driver Collections cut the last digits of long amounts; Live Tracking map covered the bottom bar; Transport Assignment title sat on the search icon.
- No SQL, no change in rights or numbers. Test: `tests/move-pages`.

## Settings in groups, one table look (30 Dec 2026, Mohit: two reference videos)

- `settings.html`: titled groups of rows (Account and security, Business masters, Operations, System and maintenance, Danger zone last in red). Same links, same rights.
- `lwb-tables.css` + `lwb-tables.js` (every ERP page, from `erp-shell.js`): small grey headings (the navy band in `lwb-neon.css` is gone), thin row lines, no column lines, number columns and their headings right (found from the values; codes, dates, mobile and invoice numbers stay left), dot in the pill of a Status column.
- ⋯ menu: a cell with three or more buttons keeps the daily one and moves View / Edit / Print / Download / Delete in the menu; an item presses the page's own button. `data-lt2="Name"` puts a button there by choice (PO List on a computer: Track, Copy image, Pallet). `data-lt-off` on a table leaves it alone.
- PO List row buttons use line icons (`rowIc`). Print, PDF and Excel are not touched. No SQL. Test: `tests/tables`.

## Phone design in the real ERP (30 Dec 2026, Mohit: approved preview)

- `lwb-phone.js` + `lwb-phone.css` (760 px and less, loaded on every page by `erp-shell.js`; a computer never applies them). Rules for all pages: `docs/page-design.md`, named in `CLAUDE.md`.
- Dashboard: stats card (`LWBPhone.deck`, from the Dashboard's own tiles), date filter beside the greeting, "Needs your approval" (`window.__lwbApSecs`).
- PO / Sales: filter button instead of the stage chips (it presses the same tabs; sort through `PO_CF.sort`), one-line rows, details on tap (SKU lines are read then, once), swipe left = Edit / Print, check boxes after Select.
- Approvals: same parts; the cards, rows and buttons of the page are still there and do the work.
- New PO: sheet with Close. Closing saves what was typed in Drafts (`saveDraft`); an edit asks first.
- Bottom bar: floating, + apart; Admin has Approvals (with the count) in place of Accounts, which stays in the Menu and on Home.
- No SQL, no change in rights or numbers. Tests: `tests/phone-design`.

## LWB UI spacing: 8 / 16 / 24 and 48 px touch buttons (30 Dec 2026)

- Mohit: one spacing scale in every module. 8 = related items, 16 = card padding (8 on phone), 24 = separate sections. Same colours, content and logic.
- `lwb-space.css`, always the last sheet (`erp-shell.js`). Top half is written by hand; variables `--sp-1/2/3`, `--card`, `--edge`, `--hit`. The lower half is made by `node tests/spacing/build.mjs` from the pages' own styles (gaps and card padding that were off the scale): run it again after a new page or a changed page style.
- Buttons and fields are at least 48 px on phone and tablet (up to 1000 px wide), main buttons 40 px with a mouse. Small round icons keep their look and get a 48 px touch area. Known exceptions: − / + of the order line on tablet is 32 px wide, 48 high; the month strip in Documents; the small i / x in Party Rate Offer.
- Not touched: public site, Cashbook, login, gate tablet, driver app, print, maps.
- 92 pages measured, before to after: off-scale gaps on phone 303 to 34, uneven cards 195 to 6, buttons / fields under 48 px 2,080 to about 50. No side scroll.
- Test: `tests/spacing`.

## Rate below Min: Save PO opens the request (30 Dec 2026)

- Vinas could not save a PO: ₹897 (Min ₹898) stood in the line without a request (the − button and an opened draft do not fire the "typed" check), and Save PO only said "Type the rate again and send the request".
- `order-entry.html` `saveOrder`: such a line opens the Rate request popup; "Send & save PO" adds the request and runs the save again. `rateStep` asks at once below Min. The line keeps the Min rate (`data-hand`), so a last / grade rate cannot fill the low rate again and drop the request. Drafts keep `ask` / `askNote` per line. No SQL change.
- Test: `tests/rate-ask-keep`.

## Unloading: one list, and a vehicle with a query becomes a task (30 Dec 2026)

- Mohit: one page showed the unloading, the other did not. Reason: Unloading listed vehicles of two days, Gate Pass > Purchase listed unchecked bills of 15 days. Both now read `lwb_unload_board()` and draw with `LWBUnload.html` (`unload.js`). Unloaded vehicles stay 7 days; older unchecked bills are in a closed fold on Gate Pass.
- `lwb_vehicle_query_setup.sql`: query = damage / gasless / short of the vehicle check, Gate Pass mismatch, a plate that fits no bill. One task per vehicle visit (`auto_key` `VEHICLE_QUERY:U<unload>` or `B<bill>`), to the Sales Head who made the bill, else the one with the most purchase bills, else Admin. Deferred triggers on `lwb_purchase_checks`, `lwb_gate_log`, `lwb_unload`; an error there only warns. The same goods never make a second task; reports older than 3 days make none.
- `vehicle-query.js`: popup for the Sales Head on every page until an update is written; Later = 30 minutes. "Save update" = in progress, "Settled" = done. A note is needed.
- NOTE: `lwb_unload_board` is now defined in this file. If `lwb_unload_setup.sql` is applied again, apply this file after it.
- Tests: `tests/unload`.

## Approvals: Rate request box (30 Dec 2026)

- Mohit: a lower rate asked by Vinas (Rajnigandha) did not reach him. That PO was never saved, so there was no request; and Admin had only a quiet bell, no place in Approvals.
- `approvals.js` section `rateask` (Admin, Sales Head): waiting lines of `lwb_rate_ask_list`, decided with `lwb_rate_ask_decide`. "Party rate" (default: next orders too) or "Only this PO". Left out: POs that moved ahead (loaded / delivered) and my own request that waits for my head. No SQL change; siren and task still go only to the asker's Sales Head.
- Counts in the Dashboard "Waiting approval" pill too. Bells `RATE_ASK` / `RATE_ASK_INFO` open `approvals.html#rateask`. Dashboard card: an act without `ask` but with `confirm` now asks to confirm, not for a reason.
- `order-entry.html`: button "Add request", and the line says "goes when you save the PO" until it is saved (`askState`, `data-ask-saved`); "sent" only for a saved request.
- Tests: `tests/approvals-change`, `tests/rate-ask-keep`.

## Owner Control and Admin popups (29 Dec 2026)

- Mohit: one page to see and work everything (sales, purchase, returns, ledger, outstanding, money in hand, expenses), and popups only for a new purchase vehicle, a new order, cash in / out and expense. Design approved by him in web view.
- `owner-control.html` + `owner-control.js`, Admin only, top menu. Reads only. Same sources as Reports (orders, goods inward, `lwb_acc_dashboard`), Ledger & Outstanding (`LWBPartyPay`, `LWBLedgerRows`) and Money Overview (money with drivers). The ledger's opening row is worked back from the party balance, so its last balance always equals the outstanding.
- Changes are made in the ERP's own page inside a frame over it (PO, purchase bill, ledger, cash book), so approvals, locks and bells stay. Closing it loads the numbers again. New link: `accounts-dashboard.html?tab=book&line=<id>` opens one cash entry.
- `lwb_owner_popup_setup.sql`: kinds of notifications (`lwb_owner_popup_groups`, the only list), Admin's own switches (`lwb_owner_popup_get` / `_set`), new bells ACC_MONEY_IN / OUT / BANK / CANCEL and ACC_EXPENSE from `lwb_acc_entries` and cash receipts of `lwb_tally_payments`. A failed bell never stops the entry. The Admin who made the entry gets none.
- Popup, sound and phone alert follow the switches for Admin only; every bell is still saved. If the function gives no answer, everything pops up as before.
- NOTE: `lwb_push_enqueue` is now defined in this file. If `lwb_speed_push_skip_setup.sql`, `lwb_pay_hide_setup.sql` or `lwb_web_push_setup.sql` is applied again, apply this file after it.
- Tests: `tests/owner-control`.

## Edit payment: change the party of a saved payment (29 Dec 2026)

- Mohit: a cash payment was entered on a party with a similar name; Edit payment had no way to change the party.
- `lwb_receipt_party_change_setup.sql` turns the brand change into one "move" (party and / or brand): `lwb_receipt_move_check` (preview, writes nothing), `lwb_receipt_edit_move` (save), `lwb_receipt_move_ask` (Accounts to Admin; `party_new` on `lwb_receipt_edit_ask`). The `lwb_receipt_brand_*` names stay as thin wrappers for pages opened earlier.
- Another party: all bills of the payment are due again on the old party; the money pays the new party's oldest due bills of that brand, the rest is advance. Amount, cash book, cash difference and bank match do not move. The Sales Head's claim, duplicate / torn notes of the payment and the learned bank payer name follow.
- Rights and Admin OK: same as the brand change. Record: `lwb_ledger_edit_log` action PARTY, shown on the receipt.
- Refused: refunded money, Viha margin paid, payment of one PO, CASH SALE itself, a party not in the Party Master, a payment that replaced a duplicate note.
- `lwb_receipt_party_move_29dec.sql` moves the one wrong entry (Mohit's OK, 29 Dec 2026); it runs once.
- NOTE: if `lwb_receipt_brand_change_setup.sql` or `lwb_receipt_past_edit_setup.sql` is applied again, apply `lwb_receipt_party_change_setup.sql` after it.
- Tests: `tests/receipt-brand`.

## Scan sticker: stronger reader on the phone (29 Dec 2026)

- The gate tablet read 6L03MA1C1B as 6L03VA1C1B and MRP 90 as 20 (third sticker, creased). Its barcode also holds only the plate number.
- Tesseract is gone. `vendor/sticker-reader-1/`: PP-OCRv6 small text recognition (last layer cut to Latin letters) on onnxruntime-web, about 16 MB once, kept in the browser cache `lwb-sticker-reader-1`. Free, no key, no picture leaves the phone. New model file = new folder and cache name.
- `plate-scan.js`: `printed()` reads each line at its place, `values()` (letter shapes) is the second opinion and the only one when the reader could not load; then it always asks to compare. `open({name})` shows our own item name.
- Checked in the browser on 48 pictures made from 3 stickers (straight, turned, dark, far, blurred, creased, and the photo of the tablet screen): 46 fully right, 1 heavily blurred with the cases left empty, 1 very slanted not called sure (asks to check the batch). Not yet tried on the gate tablet itself. Google Cloud Vision was not tested (no key); it is the other choice (needs a key and sends the picture out; 1,000 a month free, then $1.50 per 1,000).
- Test: `tests/unload` (`sticker-creased.jpg`, `sticker-on-tablet.jpg`).

## Edit payment: change the brand of a saved payment (29 Dec 2026)

- Mohit: a payment was saved as Coca-Cola instead of Rajnigandha (or the reverse) and Edit payment had no brand to pick. The wrong entry itself is not changed by this PR.
- `lwb_receipt_brand_change_setup.sql`: `lwb_receipt_brand_plan` decides what moves and is used by both the preview (`lwb_receipt_brand_check`, writes nothing) and the save (`lwb_receipt_edit_brand`). Money on bills of another brand is released, then goes to the new brand's oldest due bills; the rest is that brand's advance. Amount, cash book, cash difference and bank match do not move; the Sales Head's claim row gets the new brand too. Viha keeps its own order of bills (`lwb_party_apply_b`).
- Who: Admin and Accounts, as Edit payment. Entered on an earlier day or confirmed in the bank = Admin (rule of `lwb_money_lock_payment`): Accounts send `lwb_receipt_brand_ask` (`company_old` / `company_new` on `lwb_receipt_edit_ask`), Admin decides in Approvals > Old cash payment change.
- Record: `lwb_ledger_edit_log` action BRAND (before / after with brand and bills), shown on the receipt.
- Refused: part of the money was refunded to the party, Viha margin paid, payment of one PO.
- NOTE: `lwb_receipt_edit_decide` / `_asks` are replaced here; if `lwb_receipt_past_edit_setup.sql` is applied again, apply this file after it.
- Tests: `tests/receipt-brand` (SQL and page; `SHOTS=<folder>` saves pictures).

## Gate Pass: camera for damaged goods, one + Add return form, also on the tablet (29 Dec 2026)

- Mohit: the Gate Pass person must be able to enter a return on the tablet (goods, sheets / pallets), entry only. Photos: only of the damaged goods, taken right there with the camera, no upload and no vehicle photo; same in returns; everything from one place.
- `shot.js` (`LWBShot`): full-screen live camera (round button, Done). `open()` gives the photos, `save()` / `list()` store and show them, `strip()` draws them. No live camera: the phone's own camera opens (`capture`, one photo at a time).
- Unloading ends with Submit report (Mohit: no third page). `unload.js`: plate after plate, same item + type + batch = one line (each plate still editable), one photo step at the end (not for Short only; Submit without one opens the camera), then `lwb_unload_submit`. The vehicle check form no longer opens after unloading; it stays for bills checked without unloading and for changes.
- `lwb_unload_submit_setup.sql`: `lwb_unload_submit(id)` finishes the unloading and writes the vehicle check of each bill (damage lines, or All OK without damage) through `lwb_purchase_damage_report`. A plate whose item is in no bill, or is more than the bill, stays open and is told; that bill is not called All OK. Bill made later: deferred trigger `trg_lwb_unload_report` checks it by itself and never stops the bill. If `lwb_gate_tablet_setup.sql` is applied again, apply this after it.
- `purchase-damage.js`: the VEHICLE photo slot and the "from unloading" notes are gone; damage photo by camera. Old vehicle photos still show in the read-only view.
- `gate-return.js` (`LWBGateReturn.open`): one form for goods, sheets and pallets of a party, opened from the + Add return button (`gate-dash.js`), Gate Pass (+ Add return, + Party pallets in) and `driver-returns.html` (+ Add return, `?add=1`). Damage / leakage / gasless / expired goods need a photo; good stock does not. A second Send after a failed photo never makes a second return. Edit / Count again still use the old dialog.
- `lwb_gate_photo_setup.sql`: `lwb_gate_photo_add` / `lwb_gate_photo_list` (returns until verified, purchase bills), document record GATE_RETURN, and both functions allowed on the tablet. Before this, photos of the vehicle check could not be saved on the tablet. If `lwb_gate_tablet_setup.sql` is ever applied again, apply this file after it.
- `party-list.js`: on the tablet the party names come from `lwb_gate_pallet_board` (names only).
- A goods entry is `lwb_gate_returns` WAITING, a pallet entry `lwb_gate_pallet_ins` PENDING: no stock, no balance until verified. The tablet gate refuses the verify functions.
- Tests: `tests/gate-tablet` (page, photo, sql), `tests/unload`.

## Scan sticker: right batch, own letter reader (29 Dec 2026)

- Mohit's second sticker (1L Kinley): batch 6L26MA1E1A came as 6L26MATETA. Google Lens shows the printed words too; the barcode itself (Code 128) holds only the plate number 000000000061590182.
- `plate-scan.js` `values()`: after the sticker is cut out by its barcode, each value is read at its fixed place, letter by letter, against letter shapes taken from the two real stickers (`LOOK`, `SEEN`). Batch form: digit, month letter, 2 digits, 2 letters, digit, letter, digit, letter. `barcode()` reads the plate number with its check digit. Tesseract is left for the item name and for stickers of another form.
- sure = two clear readings, no rival, and batch day + shelf life = best before (`LIFE`). A letter not seen on a real sticker yet (D, F, G ...) or another batch form always asks to compare.
- Test: `tests/unload` with both stickers (`sticker.jpg`, `sticker-kinley.jpg`).

## A lower rate can be asked again after an approval (29 Dec 2026)

- Mohit: the salesman got 440 -> 438 approved and could not ask 436 (party rate locked since 22 Nov; approved rate = party rate since today). His pick: let him ask again; the rate stays fixed until it is decided.
- `order-entry.html`: `lockedRate()`; a locked line shows "Ask lower rate" (any fixed party rate, new PO and Modify Order). Modify Order shows a waiting request, may change it or take it back (`askWas`), and keeps a rate approved for that PO only.
- `lwb_sales_modify_order`: saves `asked_rate` / `ask_note` (they were dropped, so a request sent from Modify Order never arrived). `ask_new` = typed now. A request decided while the page was open stays decided.
- `lwb_rate_ask_again_setup.sql`: `lwb_rate_ask_log` keeps the earlier decision when a line is asked again; `lwb_rate_ask_list` shows both.
- Test: `tests/rate-ask-keep`.

## Scan sticker reads tilted stickers (29 Dec 2026)

- Mohit: "the data does not come by itself". Cause: the words were read from the camera picture as it was; 3-4 degrees of tilt was enough to misread the batch, and the screen showed nothing while it kept trying.
- `plate-scan.js`: `find()` locates the barcode (turn and size), `look()` cuts the sticker out straight at one size, reads it, and reads the batch line once more alone. `voter()`: sure = 3 equal batch readings, twice any other, plus item, code and best before or plate number. After 8 seconds the best reading is shown with "Check the batch".
- What is read shows live. Reader starts loading when Damage is pressed. Older devices without SIMD use `tesseract-core-lstm.wasm.js`.
- Test: `tests/unload` ("sticker held off ..."). Still only one real sticker; heavy blur is not read.

## Party ledger: total agrees with closing, Tally bill numbers (29 Dec 2026)

- Mohit (voice, with the ledger PDF of one party): total in, total out and the difference must agree, and bills must show the Tally bill number, not our PO.
- Cause: Total added only the entries of the period and left out the opening; the closing had it. `ledOf()` in `accounts-books.html` now also gives `tdr` / `tcr` (opening included), used by the table total and Excel. `dr` / `cr` stay the period figures (boxes on top: Opening + Debit - Credit = Closing).
- `ledger-share.js`: Total has the opening; on a last page after page 1 the opening and the period entries are written above it.
- Invoice no. = Tally bill no. for every bill, also Cash (this replaces "Cash = PO no." of 28 Nov 2026), also in the one-bill image. One PO with two Tally bills = two lines. A bill with no Tally bill is shown as "Tally bill pending (PO)"; there were none on 29 Dec 2026.
- The PO stays small on the screen and in its own Excel column; it is not on paper, image, PDF or copied text. No bill, payment or opening is changed.
- Test: `tests/books-print/ledger-total.test.mjs` (`SHOTS=<folder>` saves pictures).

## 10 design rules: keyboard, press answer, tidy phone lists (29 Dec 2026)

- Mohit sent a video with 10 design rules for an app. The busy screens were checked against them, on phone and web.
- Rule 9, `erp-kb.js` (loaded by `erp-shell.js`; Cashbook has its own tag): while a box is typed in and the keyboard covers the page (`visualViewport` shorter than the window), the popup is fitted into the visible part and the row of its main button (words in `GO`) becomes sticky just above the keyboard. Inline styles only, put back when the keyboard closes. Leave out: `data-nokb`. `--lwb-kb` = keyboard height, `html.lwb-kb` = open.
- Order Entry: the bar with total / Draft / Save was hidden while typing; now it sits above the keyboard and steps aside while the party list is open.
- Rule 10, `lwb-motion.js` + `erp-net.js`: a press that starts a database write / RPC gets the running light after 0.25 s until the call ends, also on pages that never say "Saving...". `erp-net.js` announces each call (`lwb-net-call`); the call itself is untouched. It does not disable the button.
- Rules 1, 4, 5 (`lwb-app.css`, phone only): names without a phone number start at the left edge, 10px between boxes, table cards inside a white box are rows with a line.
- Rule 3: shorter headings on Loading & Dispatch, New Purchase, Sales Return.
- Rule 6 (emoji in button names) is Mohit's choice and not changed here.
- Test: `tests/design-rules` (`SHOTS=<folder>` saves pictures; the keyboard is a stand-in).

## Start unloading, damaged plates by sticker, batch-wise damage (29 Dec 2026)

- Mohit (voice): every Coca-Cola plate (pallet) has a company sticker with item, quantity and batch. When a vehicle starts to unload: Start unloading, then damage or no damage; for damage / gasless / leakage / breakage / short scan the sticker there and enter the quantity, so that the claim mail and a report are batch-wise. Decision card: **only plates with damage** are scanned. The step is called "Scan sticker" and OK, never "Take photo"; the photo of the damaged goods is separate.
- `unload.js` (`LWBUnload.open`): gate Home (`gate-dash.js`, also the tablet) and Gate Pass › Purchase. Vehicles come from + Add purchase (all invoices of one vehicle together) and from purchase bills, so it works before the bill is made. Start fills Time In of its bills, Unloading finished fills Time Out (the In and Empty buttons of the Purchase tab are replaced by it).
- `plate-scan.js`: the sticker barcode holds only the plate number, so the printed words are read on the phone (Tesseract 7.0.0, `vendor/tesseract-7.0.0`, Apache 2.0, about 7 MB, loaded only when a sticker is scanned; nothing is sent to another company). It accepts a batch by itself only when the whole sticker is read and two sizes agree; else staff compares or types it. Tried on one real sticker (`tests/unload/sticker.jpg`); other plants may print it differently. Batch 6L03… = year 6, month L (December), day 03 (seen on one sticker, matches best before minus shelf life).
- `lwb_unload_setup.sql`: tables `lwb_unload`, `lwb_unload_plates`, `lwb_unload_codes` (product code to SKU, learned from the item chosen), RPCs `lwb_unload_*`. No stock moves here. The vehicle check (`purchase-damage.js`) fills its lines from the plates of that vehicle whose item is in the bill; `lwb_unload_use` marks them and moves their photos to the bill (document entity `PLATE` becomes `PURCHASE_BILL`), so the claim ZIP has them. If the check is deleted, the plates wait again.
- It patches `lwb_doc_types`, `lwb_doc_access` and `lwb_gate_tablet_gate` in place: after re-running `lwb_documents_setup.sql` or `lwb_gate_tablet_setup.sql`, run it again.
- Vehicle check: a Coca-Cola damage / gasless line without a batch asks once; Submit again sends it.
- Purchase Claims › By batch (`lwb_unload_batches`, 120 days): batch, made on, item, damage / gasless / short, invoices, claim status; also plates whose vehicle check is pending. The letter PDF shows the batch too.
- Tests: `tests/unload` (PGlite, reader, Playwright with the real sticker as the camera; `SHOTS=<folder>` saves pictures).

## Rajnigandha: a rate below Min goes from Vinas to Harsh, the PO waits (29 Dec 2026)

- Mohit (voice + his pick on the question "should the PO wait?": yes). Exception to "Allow low-rate POs" of 28 Dec (only highlighted), which stays for everybody else.
- `lwb_rate_ask_team_head_setup.sql`: who asks whom = Team tree "Reports to" (`lwb_task_boss`) when both are Sales Heads (`lwb_rate_ask_boss`); SKUs = Min rate in the Rajnigandha rate list and on no rate pack (`lwb_rate_ask_min`). Triggers: `lwb_rate_ask_z_boss` (no new rate below Min, no deciding of an own request), `lwb_rate_ask_po_wait` (the asker cannot approve the PO while it waits), `lwb_rate_ask_min_end` (new landing / Min ends approved rates of that SKU). Rates already on a PO, and POs already approved, are not touched.
- Order Entry: `minAsk()`; Order Review: `ASK_RULE`, `needsAsk()`, `sendLowAsk()`; both read `lwb_rate_ask_rule()` (null = not under the rule). The asker sees "Waiting for ...".
- To stop the rule: remove "Reports to" of that Sales Head in Team tree.
- Test: `tests/rate-ask-keep`.

## Accounts adds a new SKU; Admin and Sales Head press OK (29 Dec 2026)

- Mohit (voice): Accounts must be able to add a new SKU listing; whenever a new SKU comes, Admin and Sales Head get a notification and press OK, so that they know. It is not an approval: the SKU works at once.
- Accounts: Masters › SKU Master, + New SKU. Add only: no edit, bulk add, sequence or photo. All Listings stays closed to Accounts because it shows landing and margins.
- `lwb_sku_new_ok_setup.sql`: insert rule of `sku_master` now has `accounts` (do not re-run `lwb_core_table_write_rules.sql` after it), trigger `trg_lwb_sku_new`, tables `lwb_sku_new` / `lwb_sku_new_ok` (one row per person who must press OK), RPCs `lwb_sku_new_pending`, `lwb_sku_new_mark_ok`, `lwb_sku_new_list`, `lwb_sku_pack_names`. `lwb_link_rate_skus`: Accounts may link only a SKU it added in the last day that has no pack yet, so its rates work like any other new SKU.
- Who is asked: every active Admin and Sales Head except the person who added it; a Sales Head with own brands only for those. Several SKUs in 10 minutes are one bell (`SKU_NEW`). SKUs from before this change are not asked.
- `sku-new.js`: popup (OK, seen / Later = 15 minutes) and "New SKUs" list (who added, who pressed OK, when) on All Listings and SKU Master. The bell loads it on every page; "Mark all read" is not an OK. No siren, no task.
- Test: `tests/sku-new` (`SHOTS=<folder>` saves pictures).

## Approve / Reject a rate request inside Order Review and the siren (29 Dec 2026)

- `warehouse-orders.html`: an amber line with a waiting request has Approve, Reject and "Only this PO" (`decideAsk()`, Admin / Sales Head, `lwb_rate_ask_decide`, same as the Rate Requests popup). Other edits in the open PO stay.
- Siren (`task-siren.js`): a "Lower rate asked" task shows "Approve / Reject" (popup with only that PO) in place of Done. Done had closed 51 such tasks with the rate undecided. `lwb_rate_ask_siren_setup.sql`: trigger `trg_lwb_rate_ask_task_guard` refuses DONE (siren, Tasks page) while the PO is pending / approved and a line waits; `lwb_rate_ask_decide` closes the task after the last line.
- Test: `tests/rate-ask-keep`.

## Approved rate request = the party's rate, history, highlight (29 Dec 2026)

- Mohit (voice): a rate asked by a salesman and approved must become that party's rate in the rate card and come by itself in the next order; a list of what was asked and approved; the product with a changed rate lightly highlighted when the PO is approved.
- Why it did not: `lwb_rate_ask_decide(item, ok, keep)` makes the party rate only with keep, and "Keep for this party" was never ticked. `rate-recheck.js` and `party-rates.html` now send keep = true, unless the new "Only this PO" is ticked. The rate is kept for the pack (the rate card is pack-wise), so it covers every flavour of that pack.
- `rate-recheck.js`: tabs Waiting / History (`lwb_rate_ask_list(90)`; Sales Head sees his own team, Admin all; "PO has ₹x now" when the PO line was changed later). Opened from Rate card ⋮ and PO / Sales title menu › Rate Requests.
- `warehouse-orders.html`: an open Order Review did not pick up a rate approved in the popup and Approve PO wrote the old rate back. `syncAskRates()` runs on `lwb-rate-ask-decided` and before every save; a rate changed elsewhere stops the save once and is shown. Lines with a request are light amber (`rate-ask`) while the PO waits for approval.
- `order-entry.html`: when a salesman edited a PO, an approved lower rate went back to the grade rate (5 lines, 21 to 25 Dec). It stays now (`data-ok-rate`).
- Newest event wins (`lwb_rate_ask_party_rate_setup.sql`): a rate made by an approved request (`lwb_party_rate_offers.ask_item`) ends when the pack's landing fields or the party's own grade rate change (triggers `lwb_rate_ask_rate_end_*`; cancelled with a note), so the party takes the new grade rate; an approval after that counts again. Rates typed on the Rate card / Party Rate Offer page do not end by this (unchanged).
- Rate card (Order Entry): From / Till date for changed rates (`lwb_rate_card_save` valid_from / valid_to, type DATED). After Till: grade rate again.
- Requests approved before this change (Mohit's yes, 29 Dec): `lwb_rate_ask_past_approvals_setup.sql`, one time, newest per party + pack, offers `RO-OLD-…`; skipped when the scheme or grade rate moved after the approval.
- Offer number: the 100th offer of a day no longer loops for ever (`lpad`).
- Test: `tests/rate-ask-keep`.

## Old dummy POs of the system setup deleted (29 Dec 2026)

- Mohit (voice): the old POs in Bills to make were test entries of the setup, remove them from the whole system for every role. 20 POs of 5 to 13 Nov: the 16 taken off the list on 28 Dec and LXY-00114, 00136, 00189, 00270.
- `lwb_old_dummy_po_delete.sql` (one time, all or nothing): stops when a PO has a bill, payment, return or hand-made pallet entry, or when any SKU's stock would differ. The 3 approved PO changes of these POs stay in `lwb_stock_moves` without the PO link, because today's stock includes them.
- Full copy (PO, lines, linked rows, not bells) in `lwb_order_audit` (action DELETE), `details.linked_rows`. No login can read it. LXY-01147 (went out and came back) and current POs are not touched.
- Test: `tests/old-dummy-po/sql.test.mjs` (PGlite).

## Shared Gate Pass tablet: OTP by itself to the person on duty (28 Dec 2026)

- Mohit (voice): one tablet at the gate with its own e-mail and mobile; when Gate Pass is assigned or handed over, the OTP must go by itself to that person's own WhatsApp, then the tablet shows that person's login and role. Decision card (28 Dec): the tablet opens **only Gate Pass work**.
- The tablet has no ERP login of its own. Admin: Gate Pass › Tablet › Add tablet gives an 8-digit code (10 minutes, once); the tablet opens `gate-tablet.html`, enters it and keeps a secret key (`localStorage.lwbTablet`; the database keeps only its hash). One tablet at a time.
- Day: duty given (or he taps his own name when nobody has it) → OTP by itself once per duty → right code opens his login and accepts / starts the duty → he chooses a 4-digit PIN. 15 minutes without a touch, or Lock → PIN. Hand over → locks at once, OTP to the next person; the old holder stays on duty until it is entered. Duty moved, new day, 5 wrong PINs, Lock / Remove by Admin → the login itself is deleted.
- OTP limits: 45 s between, 12 an hour, valid 5 minutes, 5 tries. No OTP / no mobile: "Ask Admin or Sales Head to open" (`GATE_TABLET` notification), they press Open tablet; their name is in the log.
- `lwb_gate_tablet_setup.sql`: tables `lwb_gate_tablet*`, RPCs `lwb_gate_tablet_*`, and one line in `lwb_maintenance_gate()` → `lwb_gate_tablet_gate(path)`: a tablet login may call only the listed gate functions / tables (HTTP 403, hint `lwb_gate_tablet`). A new RPC used by gate-pass.html, gate-dash.js or driver-returns.html must be added to that list, or it is refused on the tablet. Storage and Realtime do not pass this hook. Any later full rewrite of `lwb_maintenance_gate` must keep the line.
- Edge Function `lwb-gate-tablet` (send, open). `gate-tablet.js` (bar, lock, checks), `erp-shell.js` / `login.html` send every other page to `gate-tablet.html`. "Add return" works on the tablet since 29 Dec 2026.
- Tests: `tests/gate-tablet/sql.test.mjs` (PGlite), `page.test.mjs` (Playwright).
- 29 Dec: `lwb_gate_tablet_admin` failed without a tablet (`record "s" is not assigned yet`), so Add / Remove could not be used. plpgsql needs every record filled before the first run of a connection; the SQL test now runs every call as on a new connection.

## Order photo: each salesman's own colour again (26 Dec 2026)

- Mohit: the salesman's WhatsApp DP and his order photo must have the same colour, one colour per salesman. Since #945 (logo colours) Nadim and Bimal were both navy; Mayur and William always shared brown.
- `po-share.js`: `SALES` has its seven different colours back; `OWN` fixes Nadim purple, Mayur brown, Bimal pink, William teal. Any other salesman still gets a colour from his name. Admin, Sales Head and the red low rate are unchanged.
- DP files: project files `whatsapp-profile/sales-team-dp/final-white-red/`. Tests: `tests/po-share-colours`.

## Money calls slow again after the Viha change (25 Dec 2026)

- Mohit: "why does loading take so long now, it did not before". Request logs: small calls unchanged; from 24 Dec evening (PR 979, Viha) PO credit 0.40 -> 0.72 s, Billing 0.68 -> 1.28 s, party balance 0.43 -> 0.83 s, Outstanding 0.78 -> 1.08 s. Bank match 0.35 -> about 0.9 s on 25 Dec (PR 981 put an old piece back).
- Why: for every PO, Viha or not, the bill amount asked `lwb_bill_gap` and the money party went through two nested functions. Postgres prepares a function called inside a function again on every call.
- `lwb_speed_money_calls_2_setup.sql`: gap only for a Viha PO; `lwb_order_party(4 args)` is plain SQL that goes into the query (not SECURITY DEFINER, closed to the app); `lwb_tally_bill_rows(days, parties[])` so PO credit reads one party's POs (the one-argument name calls it: change rows there); `lwb_order_companies()` = brand of all POs in one read (same rule as `lwb_order_company`, change both); Viha list compares each name once; machine remainders read once.
- Changing these functions later: start from the live definition and keep the `lwb_speed` / `lwb_speed2` pieces. In a function that runs per PO, do not call another function for the normal case.
- Not the cause: PR 964 page check (about 7 ms on a PC, 35 to 55 ms on a slow phone, after the page is open), the 10 minute bank job (about 1.4 s).
- Jio lines that enter Cloudflare at Ahmedabad add about 80 ms to every call (same on 23 Dec); the office line enters at Mumbai.
- Test: `tests/speed-money-calls/speed-again.test.mjs` (same rows, amounts and rights for six roles).

## Google Search Console ownership file (27 Dec 2026)

## Rajnigandha: the Godown Manager picks POs and marks them Loaded (28 Dec 2026)

- Mohit: 38 Rajnigandha POs stood in Assigned. Since "runs exactly like Coca-Cola" they need Loading, but Transport was given with the Sales Head's own name as Godown Manager, so no Godown Manager saw them and the Sales Head may not load. Mohit: the Godown Manager can pick them and mark Loaded; set it for Rajnigandha.
- `lwb_self_load_setup.sql`: `lwb_companies.self_load` (ON for RAJNIGANDHA), `lwb_self_load_orders()`, `lwb_self_load_take(ids)`, `lwb_self_load(ids, from)` (approved quantity, all or none, name of who pressed; the busy-vehicle rule stays). `lwb_my_verify_queue` counts them. Other brands unchanged.
- `loading-dispatch.html`: tick boxes + bar (shutter, Loaded) for a Godown Manager. One PO opened with Verify Loading works too (less quantity, photo). Loaded together asks for no vehicle photo. `role-dashboard.js`: they are in the Load tile.
- Same day, data: 23 of the 38 marked Delivered on the live database after Mohit's yes (payment of the same amount had come; note on each mark). 15 left: 14 to ask, and LXY-01625 (live self pickup).
- Rajnigandha SKUs never had a godown count, so live stock does not go down when they are loaded (`lwb_count_load_out` starts at a count).
- Tests: `tests/self-load` (`SHOTS=<folder>` saves pictures). Screenshots: `screenshots/self-load/`.

## Bank payments: another mode, all-found groups, same payment counted once (28 Dec 2026)

- Mohit: (1) entered UPI but the bank has NEFT = popup to whoever entered it to change the mode; (2) three parties pay ₹25,000 the same day and three lines came = confirm all three, two lines for three entries = all wait; (3) the same payment entered by two people counts once, and entering an amount already entered that day asks first.
- `lwb_bank_reco_setup.sql`:
  - `lwb_bank_claim_auto_do` now works on groups: waiting bank payments (`lwb_payment_claims`) that fit exactly the same open lines, as many payments as lines, no other waiting payment or ERP entry (`lwb_bank_line_entry_waits`) fits them, none is a possible double entry (`lwb_payment_claim_twice` = `lwb_payment_claim_same` + another person's waiting entry of the same party + amount within a day), none is the runner's own. All of a group or none (one subtransaction). Old one-line rule = group of one.
  - Another mode: `lwb_bank_claim_mode_hints` (one payment, no line of its own mode, exactly one line of the other kind in that kind's window, nothing else wants it). The creator gets bell `PAYMENT_CLAIM_MODE` once (`lwb_payment_claim_mode_told`). `lwb_payment_claim_hints()` for the page, `lwb_payment_claim_set_mode(id, mode)` (creator or checker; note keeps "Mode X changed to Y by …"; then runs the claim auto as Admin, so it is confirmed at once).
  - Staff entries (`lwb_bank_reco_scan` part B): `clear` also for a full group of different parties (same lines, as many entries as lines), and never while a waiting bank payment (`lwb_bank_claim_windows`) fits the line.
  - `lwb_pay_same_day(party, amount, date)`: payments of that party + amount on that paid day (a receipt split over modes counts as its total) and waiting bank payments.
- Pages: `bank-payments.html` (🔁 hint + Change to NEFT / UPI button, ⚠ Double entry? line, "Already entered" popup before sending), `party-pay.js` (`LWBPartyPay.sameDay`, before saving a Party payment; `noSame` skips), `tally-payment.js` (bill payment), `erp-operations-notifications.js` (bell type).
- Tests: `tests/payment-claim` test 14, `tests/bank-statement/bank-reco.test.mjs` test 8. Screenshots: `screenshots/bank-mode-group-twice/`.

## Viha margin when the party pays before loading (28 Dec 2026)

- A Viha PO paid before loading: the bill was closed, but the margin (loaded cases x gap) was 0 at that time and stayed in the party's advance, shown as due and advance together.
- `lwb_viha_late_margin_fix.sql` changes `lwb_viha_sync_trg()`: when margin is left on the PO, `lwb_viha_apply` runs after loading. Run again after `lwb_viha_billing_setup.sql`.
- Test: last one in `tests/viha-billing`.

## Low rate: only a highlight, no Admin OK (28 Dec 2026)

- Mohit (voice): a PO below the min rate must be made and approved as any other PO, only marked as sold at a low rate. LXY-01625 (Rajnigandha, 1 rupee below min) was stopped after "Rajnigandha runs exactly like Coca-Cola" went live the same day; from 21 Dec until then the Sales Head could approve such POs. This ends the 2 Nov Admin rate OK for every brand (Coca-Cola had no min rate set).
- `lwb_rate_highlight_only_setup.sql`: `lwb_rate_po_route` / `lwb_rate_po_punch` do nothing, `lwb_rate_waiting` is always empty (40 old requests stop waiting, rows kept), a rate below min can be typed on an approved PO; once loading starts only Admin can lower a line below min, as before. If `lwb_cc_rate_limit_setup.sql` or `lwb_rajni_same_flow_setup.sql` runs again, run this after it.
- `lwb_rate_low(ids)`: red **Low rate −₹** badge next to the party in PO / Sales (Admin, Sales Head), measured against the min rate of the day the PO was made. The ₹ Rate OK button and popup, the "Wait Admin ₹ OK" tag and Approvals > Low rate approval are removed. The red line in PO Entry and Order Review stays.
- Tests: `tests/cc-rate-limit`, `tests/po-top-row/low-rate.test.mjs` (`SHOTS=<folder>` saves pictures).

## Out for delivery button on the Accounts pages (28 Dec 2026)

- Mohit (voice): the Cashier must see the Out for delivery button inside Accounts too, not go back to the Dashboard each time.
- `accounts-dashboard.html` and `party-billing.html`: one more button inside `#hubActs`, right after Party payment, with the number still to update (`LWBCashOut.mount(#hubActs, client, role, {slim: true, onChange: load})`; `drawActs` in `acc-hub.js` calls `LWBCashOut.icon()` after each redraw). First built as a full width strip; Mohit wanted a button like Party payment, not a strip. Phone: 7 buttons = two rows of 4. Same people and list as on the Dashboard. Each PO line in the list shows its Tally bill number (`bill_no`), and the search finds it. A PO already delivered says "✓ Delivered" (was "delivered, money due"). It never opens by itself at 7 PM here; Hand over cash already stops until 0.
- Old POs (Mohit, same day): goods already delivered when this went live are not asked, they are Delivered and the money is in Outstanding. `lwb_out_rule.closed_until` (set once on the first run), used in `lwb_out_day`. A PO delivered after that is asked Payment / Credit once. Fix, same day: a PO that only the driver marked Delivered is always asked, also before that time (LXY-01592, LXY-01610 had left the list without a payment); company vehicles use `marked_at` only.
- `erp-shell.js`: `vaOn` was used in the live refresh block but defined in another one, so after each save `announce()` stopped with an error (since #1005): "Part of this page did not open", and other people's open pages did not refresh. Defined there too.

## Party map: parties by taluka (28 Dec 2026)

- Mohit: all shop locations are saved, so show which party is in which area.
- `party-shops.html` > **Party map** tab (`#map`), code in `party-map.js`. No SQL: it uses the lists the page already loads, so a salesman sees his own parties only. Search and salesman filter work on it.
- The area comes only from the saved location (point in boundary; up to 300 m outside a boundary = nearest area). It is never guessed from name, address or pin code. Everything else is under **Not on the map**; a location outside the ten talukas is under **Outside Surat district**. A location within 150 m of our godown gets a red tag. A driver's unconfirmed location counts as not saved, as in the rest of the page. Cash Sale is not a shop and is left out.
- `assets/surat-talukas.json`: geoBoundaries.org IND ADM3 (2018), licence ODbL 1.0, keep the credit on the map. The source splits Surat City into 5 zones whose names do not match the real localities (Amroli shops fell in "Adajan"), so they are joined into one Surat City. Inside an area the list is grouped by the place in brackets in the party name. Street pictures (OpenStreetMap) load only when zoomed in; no party data is sent anywhere.
- Menu name is now "Shop Location + Party Map" (same page, same access).
- Test: `tests/party-shop-task/map-page.test.mjs`.

## Sales Head Task: Outstanding, Sales, Vehicle, Driver + 8 PM report (28 Dec 2026)

- Mohit (voice): Admin > Harsh Golakiya > the other Sales Heads and all salesmen; Harsh answers for every sale and reports to Admin. Then: four icons on one dashboard, a separate page for each; not called "My responsibility", it is the Task.
- `sales-head.html` = the 4 icons + report; `?p=outstanding|sales|vehicle|driver` = the pages. `head-sales.js` = the same icons on the Dashboard (head only) and the menu flag `lwbHeadSales`. Admin opens it from Sales > Sales Head Task.
- The head = the Sales Head with other Sales Heads under them in Team tree (`lwb_task_boss`, `lwb_payment_head()`); no name in code. Rows for Harsh: `lwb_task_tree_head_sales_setup.sql`. Without them the page says no head is set and nothing else runs.
- `lwb_payment_head_setup.sql`. Outstanding: answers in `lwb_payment_follow` (PROMISE with date, PAID, BILL, NO_ANSWER; asked again on the date given, +1, +3, +1 days). To answer = due over Rs 1,000 and 15 days or more, or the date has come. A payment of what was due at the answer (Rs 500 / 2% short allowed) finishes it. Brand due = ledger company; a party in advance in one brand and due in the other shows under the brand.
- Sales: `lwb_payment_head_sales(day)`, same rules as the evening WhatsApp report (person who took the order, not cancelled). Vehicle / Driver: `lwb_payment_head_move(day)` reads `lwb_vehicle_day`; own goods vehicles (not forklift, two wheeler) and own drivers are always listed; attendance from PagarGuru without salary. Reasons for no work: `lwb_payment_head_why`.
- Rajnigandha SKUs have no weight in SKU Master, so those POs show 0 T with "Weight not set".
- Report `lwb_payment_head_report`: Send to Admin, or by itself at 8 PM marked "Not sent by"; 10 AM reminder; neither on Sunday. Bells `PAYMENT_HEAD_*`.
- `lwb_task_os_sync`: parties without a salesman go to the head's Collect payment task (19 parties, Rs 27.96 L were with Admin as "Set Sales Head").
- RPC names start `lwb_payment_` so Payment hide covers them. Tests: `tests/payment-head` (`SHOTS=<folder>` saves pictures).

## Bills to make: take an old PO off the list (28 Dec 2026)

- Mohit: old November POs of Shree Jagdish Trader must leave Bills to make with no stock or outstanding change. Checked on live: loaded before the 10 Dec count, no bill / payment / return on them now; 10 had a Tally bill that Accounts deleted on 23 Nov. Do not delete such POs: `lwb_admin_delete_orders` also removes their PO change rows in `lwb_stock_moves`, which moves today's stock.
- `lwb_bill_skip_setup.sql`: `lwb_bill_skips` (active = off the list), `lwb_bill_skip_list()`, `lwb_bill_skip_set(ids, off, reason)` (Admin; loaded and unbilled only). Adds one line to `lwb_task_acc_late_sync` and `lwb_my_verify_queue`: run it again if either is created again. Puts the 16 chosen POs off once.
- `party-pay.js` load() sets `o.bill_skip`; `needsBill` leaves it out, so Bills to make, Finance Home, Dashboard and tab counts agree. `party-billing.html`: "Remove from this list" under an open row, "Removed (n)" with Put back (Admin).
- Left on the list for Accounts to check: LXY-00114, 00136, 00189, 00270, 01147. Test: `tests/bill-skip`.

## Tasks: own + own team only; small side card for everyone (28 Dec 2026)

- Mohit (voice): a Sales Head saw everybody's tasks on the Dashboard. Each person sees only their own tasks and those of the team below; the Dashboard shows a small card at the side for everyone, as Admin has.
- `lwb_task_team_scope_setup.sql` (run after `lwb_task_tree_setup.sql` and `lwb_task_work_setup.sql`; if one of them runs again, run this again). Team = Team tree "Reports to" (`lwb_task_boss`), else the salesman's Sales Head (`lwb_salesmen.head_id`), all levels down: `lwb_task_under`. Row access (`lwb_task_visible`), Task Center and the party lists on a task follow it. Only Admin sees all. A task you gave stays visible to you.
- `lwb_task_tree_head_sales_setup.sql`: Mohit, same day: Admin > Harsh Golakiya > the other two Sales Heads (Vishal, Vinas) and all salesmen. Saved in the same Team tree, so this is the one place for "who is under whom" (`lwb_task_under(user, boss)`).
- A person with no team set sees only their own. Accounts, Godown Managers and drivers are under nobody until Admin sets "Reports to" in Team tree. Parties with no salesman still show to every Sales Head.
- `task-side.js`: opens on own tasks, tab "My team" only when there is a team; right column from 1000 px, one strip below that. Admin unchanged.
- Tests: `tests/task-center/task-team-scope.test.mjs`, `side-card.test.mjs`.

## Out for delivery: two buttons per PO, Payment or Credit (28 Dec 2026)

- Mohit (voice): payment (half or full) or the party did not pay; keep two options. Replaces the "Vehicle back? Yes, back" step below.
- `cash-out.js`, no SQL change: **Payment** opens the popup (any amount = Delivered). **Credit** on a PO still out asks once, then `lwb_pay_delivered(ids, null)` = Delivered + CREDIT; on a delivered / self pickup PO `lwb_out_answer(CREDIT)` as before. Already paid in full: one **Delivered** button (`lwb_out_back`). **Not back** is a small button in the vehicle header, reasons as before. Accounts sees only Payment.

## Out for delivery: "Vehicle back?" on every vehicle (28 Dec 2026)

- Mohit (voice): the cashier must confirm for each vehicle that went out whether it is back, with a clear Mark Delivered button.
- `cash-out.js`: each open vehicle shows **Vehicle back?** with **Yes, back** (POs ticked, Mark Delivered) and **Not back** (reason, as before). After Yes the PO stays in To update as "delivered, money due" until Collect or Credit. Payment on a PO still marks it Delivered by itself.
- Fix, same day: Cashier got "Only the driver (or Admin) can mark ... delivered". `lwb_vret_deliver_core` and the Self Pickup gate trigger no longer update `orders.status` (`lwb_orders_step_role_guard` refuses it for other roles, and the live status list has no `delivered`); the mark alone counts. The tests now run with that guard.
- Self Pickup also when only the transporter name on the vehicle entry says SELF PICKUP (LXY-01622 had "DELIVERY" on the PO; 12 such POs in 40 days): collect only, Delivered at the gate.
- **Any money = Delivered, no more questions (Mohit, same day, voice).** Bill 50,000, party gave 20,000: the PO leaves the list, 30,000 stays in Outstanding. `lwb_out_new_money(order, since)` (`lwb_out_new_money_setup.sql`, must run before the two files that use it): the receipt must be entered after the PO was made, so a leftover of an old advance does not count (unless it pays the bill up to Rs 500 and 2%). `lwb_paid_deliver_sweep` closes POs of earlier days with any money received after loading.
- **9 PM bell to the sales side**: `lwb_out_sales_night_setup.sql` (`lwb_out_sales_night()`, cron `30 15 * * *` UTC, type `PAYMENT_LEFT_NIGHT`): today's delivered POs with money left. Salesman = own POs, Sales Heads + Admin = all, Admin's own POs = Admin only. Each PO once (`lwb_out_sales_told`). ERP bell + phone alert, not WhatsApp.
- `lwb_payment_delivered_setup.sql`: `lwb_out_back(ids)` (Admin / Cashier); `lwb_vret_deliver_core` got `p_credit` (false here: the money is still asked).

## Rajnigandha runs exactly like Coca-Cola (28 Dec 2026)

- Mohit: nothing separate for Rajnigandha; approval, transport, loading, loaded, delivery as Coca-Cola. This ends the 21 Dec "Transport = Out for delivery" flow.
- `lwb_rajni_same_flow_setup.sql` switches `quick_slip` and `direct_out` off for RAJNIGANDHA (all special rules read these two), so Loading is a step again and a rate below min goes to Admin (13 such POs had been approved by the Sales Head since 21 Dec). Switch both back together or not at all. `lwb_rate_waiting.slip` now means "goods already gone".
- PO / Sales: the "Rajnigandha Transport" tab (`otherBrandTab`) is removed; All brands shows both in one Transport tab. The PO print stays on the 3 inch slip (`slipLines`, by brand name). The 9 PM "Rajnigandha bills to make" task stops; Bills to make covers every brand.

## Purchase vehicle at the gate fills New Purchase (28 Dec 2026)

- Mohit (voice): when the gate person does Add purchase, Sales Head, Admin and Accounts must know, and New Purchase must show how many vehicles wait for their bill, with nothing typed twice.
- `lwb_gate_purchase_in_setup.sql` (extended, safe to run again): columns `done_at / done_by`; trigger `lwb_gate_purchase_bell` sends bell `GATE_PURCHASE_IN` to active admin / manager / accounts and marks it read when the entry is removed or its bill is made; `lwb_gate_purchase_pending()` (last 15 days, no bill with that invoice number); `lwb_gate_purchase_in_done(id)` (Admin, Sales Head).
- `gate-purchase.js`: yellow bar with the count + list. New Purchase (`goods-inward.html`): the list opens by itself; **Make bill** fills invoice no., vehicle, driver name, mobile and received date; `?gate=<id>` from the bell does the same. On Save the entry is done, by invoice number, or the picked one if the vehicle is still the same (gate typed a wrong number). **Already made** (two taps) takes one off the list.
- Accounts cannot make a new purchase, so the bell opens the Purchase List (`?gatepur=1`) with the same list, read only.
- Not filled: supplier, invoice date, SKU lines (the gate does not enter them).
- Tests: `tests/gate-dash/new-purchase.test.mjs`, `purchase-in.test.mjs`.

## Old POs with the payment collected = Delivered (28 Dec 2026)

- Mohit: POs of earlier days whose payment is already collected must show Delivered by themselves, no button.
- `lwb_paid_delivered_auto_setup.sql`: `lwb_paid_deliver_sweep()`, once on install and every 10 minutes (cron `lwb_paid_deliver_sweep`). Loaded before today, sent out, bill paid (difference up to Rs 500 and 2% counts, stays in Outstanding), last money after loading. Self Pickup: sent out + paid. Mark = `lwb_admin_order_marks` DELIVERED, `marked_by_role` AUTO, name "Payment received". Today's vehicles are left to the Cashier. After Admin's Undo Delivered a PO is never marked by itself again (`lwb_paid_deliver_skip`).
- `lwb_out_day`: a PO delivered before the gate pressed Out counts on its real day. On 28 Dec the gate pressed Out for 48 POs delivered 21 to 26 Dec, and the Dashboard list asked for them again.
- Tests: `tests/vehicle-return/paid-auto.test.mjs`, `vehicle-return.test.mjs`.

## Payment entered = Delivered (28 Dec 2026)

- Mohit: when the driver is back and the cashier enters the party's payment against the bill, the PO is delivered. No separate step, with or without the app; Delivered first, then settle, in one place.
- `party-pay.js` (Party payment popup): with no party chosen, **Vehicle back?** lists every PO out for delivery by vehicle; a tap opens its party and brand, ticks Delivered and puts the money on that PO's bill before older ones ("This PO first"). With a party chosen, **Out for delivery** shows its POs (chosen brand) with a tick. `outBox` is the shared part; `viha-lux.js` uses it too. `LWBPartyPay.open({po})` / `accounts-dashboard.html?new=PAY&po=<order id>#cash` opens on a PO.
- Ticks by itself once money is typed: money that reaches that PO's bill, or any cash when the party's POs are all on one vehicle and no single PO was picked. Not when the payment date is before the PO went out. The person can always change the tick. Part payment = Delivered, the rest stays due. No money (credit) = **Mark Delivered**, Cashier / Admin only.
- Never by itself: a PO still in the godown, a bank payment confirmed in Bank Payments, a new split of an old advance, a bill made later, the single-bill Payment Collection popup (`tally-payment.js`).
- `lwb_payment_delivered_setup.sql` (after `lwb_vehicle_return_setup.sql`; if that one runs again, run this again): `lwb_pay_out_list()`, `lwb_pay_delivered(ids, receipt)`, `lwb_vret_rows()`, `lwb_vret_deliver_core()`; replaces `lwb_vret_list` / `lwb_vret_deliver`. Same `lwb_admin_order_marks` row as before, note "With payment · paid Rs x of Rs y" or "Cashier · ...". Accounts can mark only with a payment they just entered for that party. If marking fails the payment stays saved and the popup says so. Wrong tick: Admin takes Delivered back as before.
- Vehicle Return: now every driver (the "no app only" rule is gone), **Delivered** and **Payment** on each PO. It asks the database who may open it, which is the fix of PR 992.
- Goods returned: still entered at the Gate, before or after Delivered.
- **Day report, must come to 0 (Mohit, same day, voice).** `cash-out.js`, `#cashOut` in `dashboard.html`: big button **Out for delivery** with the number still to update, on the Dashboard of the Cashier, today's cashier (or a Sales Head with the Cashier page), Accounts and Admin. Tabs **To update** / **Updated**. Per PO: Payment (popup opens there, list stays open), Collect, Credit; per vehicle **Not back** (still in the market, breakdown, shop closed, goods coming back; the vehicle's POs can be chosen, note optional).
- Rules (`lwb_out_day(day)`, `lwb_out_answer(ids, answer, note)`, table `lwb_out_reports`): fully paid = done; Credit = done for good; Not back = done for that day, asked again the next day; marked Delivered by the Cashier with money left = Credit by itself; delivered by the driver or Admin with money due = the Cashier still answers. Day changes at 4 AM. POs delivered before `lwb_out_rule.from_day` (day this went live) are not asked; open ones are. An unanswered closed PO stays 30 days. Accounts who is not today's cashier: sees it and takes payments, no Credit / Not back.
- Self Pickup, Cash Sale, Direct vehicle, a PO without a vehicle: **Collect** or **Credit** only, no Delivered. Self Pickup (all Cash Sale POs are Self Pickup) becomes Delivered by itself when the gate sends it out: `lwb_self_pickup_gate_delivered_setup.sql`, taken unchanged from PR 904 (its other half, trip start without OTP, stays in that PR).
- Compulsory: `LWBCashOut.nightOk` in `accounts-dashboard.html` stops the Cashier's **Hand over cash** from 6 PM and **Close day** until 0. Close day was last used on 21 Nov 2026, the night handover is Hand over cash, so that one matters. Admin is never stopped; if the list cannot load, nothing is stopped. This is a screen rule, the database does not refuse the handover. From 7 PM the list opens by itself for the Cashier, every 30 minutes until 0.
- Tests: `tests/vehicle-return` (`payment.test.mjs` = popup, `dashboard.test.mjs` = Dashboard button).

## Gate Pass Dashboard: Add purchase (28 Dec 2026)

- Mohit (voice): the gate person has two main jobs, Pending out for delivery and the purchase vehicles that come in. Second big button below the first: "+ Add purchase" with four boxes (invoice number, vehicle number, driver name, driver mobile) and today's count.
- `lwb_gate_purchase_in_setup.sql`: table `lwb_gate_purchase_in`, `lwb_gate_purchase_in_list / _add / _remove` (today's holder or Admin adds; Sales Head may read). Driver name and mobile are optional, so a vehicle is never stopped by them; a vehicle that came before fills its last driver. Same invoice + vehicle twice is refused. One line in the gate register.
- It is not a purchase bill: no stock, no amount, Goods Inward is unchanged. "Bill made" = the same invoice number exists in Goods Inward.
- `gate-dash.js` (`purin` screen). Tests: `tests/gate-dash/purchase-in.test.mjs`, `page.test.mjs`.

## Gate Pass: Pending out for delivery first, one press per vehicle (28 Dec 2026)

- Mohit (voice): Out for delivery is what the gate person does most all day, so it must stand out: a "Pending out for delivery" option that lists every waiting vehicle, each sent with a single click. Preview approved the same day. Goes live together with "bill entered only once" below (was PR 989).
- `gate-dash.js`: big orange button on top of the holder's Dashboard (vehicles in state GATE), opens `gate-pass.html?tab=out`. Always today's count, also when Yesterday / Last 7 days is picked.
- `gate-pass.html`: no big button here (Mohit, same day: only on the Dashboard of the person who has Gate Pass today). On the Out list the number boxes are hidden, on phone the page title row (Damage, Gate entry, Refresh) is below the list. Vehicles that can go come first, latest loaded on top; then "Waiting, cannot go yet".
- The bill number is now shown to the gate person (nothing is matched any more, so nothing to hide). Server rules unchanged: loaded, bill made, quantity OK, driver picked, not out already; Trip OTP as before; ↩ takes it back.

## Gate Pass: bill entered only once; Cash Sale bill at the gate (Mohit, 24 Dec 2026)

- Mohit: the Cashier enters bill number + amount and the gate person was asked to type them again. Decision card (24 Dec): only for Cash Sale may the gate enter a missing bill.
- `lwb_gate_bill_once_setup.sql`: `lwb_gate_bill_need(ids)` → `{id: "made"|"cash"}`; `lwb_gate_out_bills` no longer matches a made bill (nothing typed); a CASH SALE PO (`lwb_is_cash_sale_party`) without a bill saves the gate's lines through `lwb_gate_cash_bill` into `lwb_tally_invoices` (made_by_role `gate`, verify_needed, bell TALLY_BILL_VERIFY to Accounts / Admin). Any other PO without a bill still waits.
- Lost on purpose: the paper bill is no longer compared with Accounts at the gate for made bills (`lwb_gate_bill_check` / `_tell` stay for old pages).
- `gate-pass.html`: boxes only for a Cash Sale PO without a bill ("Cash Sale · enter bill"); Out for delivery is enabled at once when every bill is made.
- Tests: `tests/gate-bill/bill-once.test.mjs` (PGlite), `page.test.mjs` updated (Playwright).

## App login: Forgot password / First time open their form (28 Dec 2026)

- A Salesman could not log in to the app: the password box was empty (no attempt reached the server). The way out was also blocked: the app opens the website for "Forgot password?" and "First time / Access code", and a browser still signed in went straight to the ERP instead of showing the form.
- `login.html?forgot=` and `login.html?first=` (empty value, sent by the app) now show the form and skip the saved-login check. Back opens the plain login page without logging the browser out. A WhatsApp link with a mobile in it (`?first=98...`) is unchanged: staff use it as their ERP link.
- App: "Forgot password?" sends `?forgot=`; an empty password has its own message. Both need the next app update.
- Tests: `tests/login-form-link/login-form-link.test.mjs`.

## Two public brand pages for Google: Coca-Cola, Rajnigandha (27 Dec 2026)

- Mohit: more people should find us on Google. `coca-cola-distributor-surat.html` and `rajnigandha-wholesaler-surat.html`, each with its own text, packs, reasons and FAQ (not copies: Google drops copied area pages). Look = the careers page (`data-neon="careers"`), rules in `assets/brand-page.css`.
- Packs come from the online order catalogue (`lwb_web_catalog`, Dec 2026), written by hand, no prices. When a pack starts or stops, change the page. Facts are the home page's own.
- One number online (Mohit, 27 Dec 2026): anyone who finds us online gets the Instagram number **92741 28015**, on home, careers, order and both new pages (call and WhatsApp). Staff names and numbers are off the home page's Contact us. Printed papers (letterhead, pallet sheet) and the WhatsApp order bot still show 92743 82694.
- Rajnigandha page: health warning stays, trade supply only, and no tobacco item may be added (ask Mohit what the "00" packs in the catalogue are first).
- Links: footer of home, careers and both pages; `_headers` public list; `sitemap.xml`. Order buttons open `/order?brand=...`.
- Tests: `tests/brand-pages/brand-pages.test.mjs`.

## Order page shows in Google (27 Dec 2026)

- Mohit said yes: `order.html` is a public page and was in `sitemap.xml`, but `_headers` still kept it out of Google. `/order` is now on the public list there; canonical and sitemap use `/order` (the address without `.html`, where Pages sends visitors). Staff pages, `order-entry` included, stay out of Google.

## Google Search Console ownership (27 Dec 2026)

- `https://luxurywristbrand.com/` (URL prefix) is in Search Console. Mohit first verified it with a second Gmail by mistake: that is the `google-site-verification` meta tag in the head of `index.html`. His main Gmail is meant to own it, with the HTML file answered by `functions/_middleware.js` (`GOOGLE_FILE`; believed to be the main Gmail's code, its Verify press will tell). Do not remove the main one, or Google drops the ownership. The meta tag can go once the main Gmail is verified and Mohit agrees.

## Late delivery: the Sales Head gives an update (27 Dec 2026)

- Mohit: a delivery that leaves the godown is done the same day; the rare one that stays open must come to the Sales Head as a task + popup, and he says what happened.
- `lwb_late_delivery_ask_setup.sql`: open POs come from the busy-vehicle rule (`lwb_load_open_all` need DELIVERY = OUT, `lwb_load_busy_all` = LOADED, not marked Out). Limit in `lwb_late_dlv_rule`: OUT = 8 AM the next day (the Cashier answers the same evening first, see Payment entered = Delivered; for 8 PM the same day set out_days 0, out_time 20:00), LOADED = 8 PM the next day; a start after 8 PM counts as the next day. Mohit said go live (28 Dec) without choosing the time; these are Claude's defaults. POs with no vehicle are not asked.
- Owner: Sales Head who made the PO, else the salesman's head (`lwb_rate_ask_head`), else Admin.
- Answers in `lwb_late_dlv_updates`: Delivered (date), On the way, Shop closed, Coming back, Not sent yet (LOADED only); all but Delivered carry the day to ask again (max 7 days).
- Delivered does not close the PO (rule of 30 Nov: driver / Admin, Cashier on Vehicle Return). Admin gets the same popup: Confirm = `lwb_admin_mark_order` with the date given; Not delivered = the Sales Head is asked again.
- Tasks `LATE_DELIVERY` / `LATE_DELIVERY_OK` through `lwb_task_auto_put`, own cron `lwb_late_delivery_tasks` every 10 minutes, and after each save. Open button = `dashboard.html?late=1`.
- `late-delivery.js` (loaded by `erp-shell.js`): 8 AM - 10 PM IST, Later = 15 minutes, waits while another popup is open.
- Tests: `tests/late-delivery` (`SHOTS=<folder>` saves pictures).

## PO / Sales and Transport Assignment: fill the vehicle and assign (27 Dec 2026)

- Mohit: wants a vehicle loading picture (from a reel) and to assign pending orders, driver and transport from it. Agreed: assigning goes in Transport Assignment; the Loading page shows the same picture, view only. Loading / counting, Gate Out and Delivered stay on their own pages.
- Same day (Mohit): everything in one place, so the same view is in **PO / Sales > Transport Pending** (Admin, Sales Head) as **Fill vehicle**, with **List** for the old list (`lwbPoFill`). `po-fill.js` gives it the page's orders, drivers and vehicles and saves: busy rule, trip, each PO, delivery order. It needs a driver with a valid mobile, or Pick driver later. More options = the page's own 🚚 Transport popup. The Transport Assignment page stays for the Transport login.
- `truck-load.js` + `truck-load.css`, pictures in `assets/trucks/` (navy, cut from `fleet-models.webp`; `small.webp` = the ten thumbs side by side). `LWBTruck.assign` = Transport, `LWBTruck.inside` = Loading. No SQL.
- `transport-allocation.html`: new first view **Assign**; everything that was there is under **All orders & vehicles** (choice kept in `lwbTaView`). On this page Assign fills the page's own popup form and calls the same `saveAllocation`, so trip, busy rule, rent, delivery order and messages have one code path. If the busy rule stops it, the popup opens with the reason (Admin: Allow once).
- Assign refuses a load over the vehicle's capacity. **More options** (popup) does not, same as before: use it for a special case, a vehicle not in Fleet Master, rent or remarks.
- Today's trip not loaded yet: its orders are already in the picture and new ones join that trip. Orders waiting from an earlier day only give a warning.
- Letters A, B, C = driver goes to the nearest party first. After ↑ ↓ they turn into 1, 2, 3 and that order is saved (`lwb_trip_drops_set`).
- One box = 1/72 of the capacity in kg, coloured by brand. It is not a real case and its place is not recorded anywhere. A PO with 0 kg (Rajnigandha without weight in SKU Master) is not in the %, and the page says so.
- Tests: `tests/truck-load/truck-load.test.mjs` (`SHOTS=<folder>` saves pictures).

## Android app: LWB logo on the app icon and opening screen (27 Dec 2026)

- Mohit: our logo does not show in the app. The app icon and the opening (splash) picture were still the first red "LWB" placeholder; home and login already had the logo.
- Android 8+: `mipmap-anydpi-v26/ic_launcher.xml` = white + `drawable/ic_launcher_front.xml` (the same `lwb_mark.xml`, 60 of 108 wide so no phone shape cuts it), also used for Android 13 themed icons. Android 7: the `mipmap-*/ic_launcher.png` files. Opening picture: `drawable-xxxhdpi/splash.png`.
- Needs a new app version on Google Play. The icon on the Play Store page is separate: a 512x512 PNG uploaded in Play Console > Store listing (project files `app-icon/LWB-play-store-icon-512.png`).
- The status bar bell (`ic_notification.xml`) stays: Android shows only a one-colour shape there.
- Check: `android/tests/screens.py` saves `0-app-icon.png` from the emulator.

## Godown location as a WhatsApp photo card (26 Dec 2026)

- Mohit: send the godown location with a photo; a tap on the photo opens Google Maps. A normal WhatsApp photo cannot carry a link, so the photo is the link card of `https://luxurywristbrand.com/godown`.
- `godown.html` (public, not in Google): Open Graph tags + `og-godown-2.jpg` (1200x630, under 300 KB), then JavaScript opens Google Maps once per tab. Never turn it into a 301 / 302 or a meta refresh: WhatsApp would show Google's card. No address on the photo, so an address change needs only the page text.
- Second photo, same day (Mohit): large LWB logo, LUXURY WRIST BRAND and SINCE 2018 on the left, godown on the right. He first said 2019, then chose 2018, the year on the home and careers pages.
- WhatsApp keeps a card per link. After changing the photo, use a new file name for it and share the link with the next number (`/godown?v=3` now).
- Its Maps link is the home page one (`mf5Y8...`). `wa-share.js` and the truck driver messages use another one (`ymaoB...`); both open the same Google place (checked 26 Dec 2026).
- Tests: `tests/godown-link/godown-link.test.mjs`.

## Bill pending / Bill made for the sales side (26 Dec 2026)

- Mohit: the two bill tabs of PO / Sales must also show on the sales side. They were built for Admin and Accounts only (`CAN_BILL`), so a Sales Head never had them; not a fault of the new top line (#996).
- `warehouse-orders.html`: new `SEE_BILL` (Admin, Accounts, Sales Head) opens the tabs and the red Bill pending mark. `CAN_BILL` still decides who makes a bill. A Sales Head who is the cashier makes bills in Accounts > Bills to make.
- `my-sales.html#orders` (Salesman): same two tabs from `billed_at` of `lwb_my_orders`, own POs only. An office PO of his party comes without bill facts (`lwb_salesman_office_order_hide_setup.sql`), so it is in neither tab, and its card no longer says "bill pending". No bill number for a Salesman. No SQL.
- Bill pending here = loaded or delivered without a bill. Accounts > Bills to make also counts approved POs not loaded yet, so its number can be higher.
- Tests: `tests/po-top-row/bill-tabs.test.mjs`.

## Today's cashier is assigned in the morning, like Gate Pass duty (26 Dec 2026)

- Mohit: assign one person as the cashier by 10 AM, as with Gate Pass duty; that person then sees the Cashier role.
- `gate-duty-nag.js`: second popup "No cashier today" for Admin / Sales Head, 8 AM - 9 PM IST, "Later" = 5 minutes, never together with the gate popup. It stops when somebody is assigned or a non-Admin presses Received on the cash box that day. Top bar round button > Today's cashier (`erp-shell.js` `cashierChip`) opens it any time to change (`LWBGateNag.cashier()`). Not shown while payments are hidden or in View as.
- `lwb_acc_cashier_duty_setup.sql` (run after `lwb_acc_cashier_morning_setup.sql`, `lwb_cashier_sales_return_setup.sql`, `lwb_vehicle_return_setup.sql`): table `lwb_acc_cashier_duty` (one ACTIVE per IST day, never carries over), `lwb_acc_cduty_now / _board / _assign`. `lwb_acc_duty_cashier`: nobody assigned = old cash box rule; assigned = that person (Sales Head or Accounts) at once, plus a Sales Head who still holds the box until it is handed over. When the assigned person hands the box on (or Admin uses Substitute), the work goes with the box.
- The permanent Cashier page tick (VISHAL) rests while somebody else is assigned: menu (`rest` in `lwb_acc_on_duty`), `lwb_acc_ret_role`, `lwb_vret_staff` (`lwb_acc_cash_tick`). Admin, Accounts and Cashier logins never lose anything.
- 10 AM bell (`lwb_cashier_reminder`) now also comes when the cash is not in the safe. Cashier days counts assigned days.
- `lwb_vret_staff` here already includes the change of PR 992 (`lwb_vehicle_return_access_setup.sql`). If that file is applied after this one, run this file again.
- Tests: `tests/cashier-role` (last test), `tests/cashier-duty` (page).

## WhatsApp order: a new customer sends its location instead of the address (26 Dec 2026)

- Mohit: no typing of area and address for a new party, take its current location. `wa-order.html`: "Send my location" (best GPS point in 15 seconds, 100 m or better, in India; checked again by `pageDetails`). Not allowed / not found, or by choice: area + address as before.
- `lwb_wa_customer_location_setup.sql`: `geo_lat / geo_lng / geo_acc` on `lwb_wa_customers` and `lwb_web_orders`; replaces `lwb_web_order_keep_quote`. Never re-run `lwb_wa_customer_details_setup.sql` after it.
- Website Orders shows a Map link. Make PO > + New Party opens with the location filled (`LWBPartyPlace.mount(..., {at})`); staff check it is the shop, write the billing address and Save. The location goes on a party only with that Save.

## WhatsApp order: language buttons with every "Hi", order page in that language (26 Dec 2026)

- Mohit: give a language choice in WhatsApp. "Hi" now sends the language buttons (English, Hindi, Gujarati) and then the order page button; the choice is kept per number. A waiting bill comes again in the new language.
- `wa-order.html` gets `lang` with `open` and translates its own words (`WORDS`). Product names and the bill photo stay English (the photo font has Latin letters only). This is the customer order bot's language option, the ERP itself stays English only.

## WhatsApp order: the bill goes as a photo (26 Dec 2026)

- Mohit: the bill must go as a photo, not typed, with a professional look made for the customer (not the staff PO image of `po-share.js`). `supabase/functions/lwb-wa-order/bill-image.js` draws it, one photo per brand; then a short message with the total and the three buttons.
- Same engine as the Landing Rate card (resvg + Roboto, Latin letters only: a Hindi / Gujarati shop name shows the mobile). If the photo can not be made or uploaded, the text bill goes as before. Secret `WA_BILL_PHOTO=off` turns it off.

## New party from a website / WhatsApp order gets grade C (26 Dec 2026)

- Mohit chose it on a card. `lwb_web_order_new_party_grade_setup.sql` replaces `lwb_web_order_done`: a party added after the order, same mobile, no grade = grade C (logged in `lwb_party_slab_log`). Old parties and set grades are not touched.
- As a party it follows the usual grade C rule: under 1.5 ton it gets CASE SALE. Only a number on no party gets C at any weight.
- Never re-run `lwb_web_order_setup.sql` or `lwb_wa_customer_details_setup.sql` after this file.

## WhatsApp order page: details of a new number at the top, asked once (26 Dec 2026)

- Mohit: a first-time customer must give mobile, firm, name, area and address on the page itself; once served, the number is known. `lwb_wa_customer_details_setup.sql`: table `lwb_wa_customers` (service role only), `lwb_web_orders.address`.
- `wa-order.html`: five boxes on top for a number on no active party; Send order does not go without them (checked again in `pageDetails`, page.js). The mobile is the WhatsApp number, shown and locked, never taken from the page. Next time: one line with Edit.
- An old bill confirmed without details (`ctx.needDetails`) gets the page button instead of the shop question. The question stays for brands outside the page (Rajnigandha) and when the page is off.
- Make PO > + New Party is filled from the order. `lwb_web_order_done` puts contact name and area on the party with the same mobile (empty boxes only). From then on the number is a known party.
- Never re-run `lwb_web_order_setup.sql` or `lwb_wa_order_page_setup.sql` after this file.

## WhatsApp order: "Hi" always starts fresh, chat closes after 5 minutes (26 Dec 2026)

- Mohit's test phone sent "Hi" while the old chat waited for a number of cases and got "Type only the number of cases". A greeting (`GREET`) now starts again at every step, and a product list sent before the order page opens the page.
- `wake()` in `logic.js`: 5 minutes without a message (`IDLE_MS`) drops the half-made cart; language and shop name stay. No message is sent when it closes. A bill waiting for Confirm order, or for the shop name after it, keeps 6 hours (`BILL_MS`) unless the customer sends "Hi". The order page link still works 3 hours, so a slow customer loses nothing there.
- "Hi" within 5 minutes with cases already on a bill opens the page with those cases. Cases typed on a page but not sent belong to that link only. The staff menu keeps its 6 hours.
- Tests: `tests/whatsapp-order/order-page.test.mjs`.

## WhatsApp order: all products on one page; new number = grade C (26 Dec 2026)

- Mohit: ordering in the chat one product at a time is too slow; show every SKU with its rate on one page like New PO. The number decides the rate: on one active party = that party's grade, on no party = grade C.
- Flow: "Hi" to 99926 99905 sends one button (`cta_url`) to `wa-order.html#<key>`. Cases go to `POST /api/whatsapp?page=1` (`{a: open | rates | send}`, Edge Function `lwb-wa-order`, `page.js`). "send" puts the bill in the chat of the number that asked for the link; only Confirm order there makes the order. A new number is asked for shop name and area once, after Confirm.
- `lwb_wa_order_page_setup.sql`: `lwb_wa_order_links` (hash of the key only, first phone that opens it, 3 hours, 10 bills), `lwb_wa_page_sheet` (all rates at the grade the cart gets), `lwb_new_customer_quote`, and `lwb_wa_order_quote` / `lwb_web_order_quote_web` now give a new number grade C. Do not run `lwb_web_order_grade_rate_setup.sql` again after it.
- Grade C for a new number is the same at any weight. A party follows its own ladder (below 1.5 ton a C party gets CASE SALE). A party with no grade gets its last PO rate. A number on 2+ parties gets no rate.
- `lwb_web_orders.quote` keeps the rates a new customer was shown; Website Orders shows the amount and Make PO fills them.
- Tobacco brands (Rajnigandha) are not on the page; they keep the list chat. If the link or the button message fails, the list chat runs. Secret `WA_ORDER_PAGE=off` turns the page off. The page comes before the Meta catalog (`WA_CATALOG`), which shows one price to everyone and was refused on 26 Dec ("Products not found in FB catalog").
- Tests: `tests/whatsapp-order/order-page.test.mjs`, `tests/web-order/order-page.test.mjs`.

## PO / Sales: one line on top; Rajnigandha Slips page removed (26 Dec 2026)

- Mohit (voice): no separate Rajnigandha page, everything from PO / Sales; Pending delivery, Outstanding, the Salesman picker and the second "PO / Sales" name leave the header; search and + New PO stand next to the dates.
- `warehouse-orders.html` `poTopRow()` moves the title menu, last update, search and + New PO into the breadcrumb row that `erp-shell.js` draws (`.erp-bc.po-top`, style in `po-fk-orders.css`). Phone: two lines, New PO stays in the bottom bar. Pending delivery is still on the PO Dashboard, Outstanding in Ledger & Outstanding, sales person in the column filter and in search.
- The yellow strip counted approved Rajnigandha POs without transport, and its page could no longer give a driver (`lwb_quick_slips` refuses new slips since 21 Dec). Now: tab "Rajnigandha Transport N" next to Transport while another brand is picked (`otherBrandTab`, any `direct_out` brand, Admin / Sales Head); a tap picks the brand and opens those POs.
- `quick-slip.html` only forwards old links (bells, bookmarks) to the same PO. `RATE_APPROVAL` bells and pushes open `warehouse-orders.html?rate=`. Older Rajnigandha POs still waiting for a rate OK show ₹ Rate OK to Admin on their row.
- Old slips (273, last 21 Dec): tables and functions unchanged. Track shows the slip's driver and vehicle; Print PO gives the same 3 inch slip (the 2 inch choice and the "Reprint N" line are gone).
- Tests: `tests/po-top-row`; `tests/trip-print/first-slip.js` keeps the first slip's lines.

## Production checks from a reel of 30 prompts (26 Dec 2026)

- Mohit sent a reel ("make your vibe-coded app production ready"). Each point was checked against the code, the live database and logs; only what was missing and useful was built.
- `lwb_production_ready_setup.sql`:
  - The API runs with `safeupdate`: a DELETE without WHERE inside any function called from a page is refused. It broke `lwb_rent_km_save` (Fleet Master > Save rent chart) and `lwb_order_delay_notify` (94 refusals on 25 Dec; the 30-minute job still sent the bells). Both changed in place to `WHERE true`. Run again after `lwb_rent_km_chart_setup.sql` or `lwb_order_delay_alert_setup.sql`. In new SQL always write a WHERE. PGlite and psql do not refuse it, so tests do not catch it.
  - `lwb_page_errors`, `lwb_page_trouble()` (any active login), `lwb_page_trouble_list()` (Admin). The name has no save / add word on purpose: ERPLive would take it for a save and refresh the page.
- `erp-care.js` (loaded by `erp-shell.js`): Back / Forward returns to the same place once the rows are there; script errors go to System Test Report > Errors on staff screens (page, text, file:line, role; long quoted text and numbers of 4+ digits masked; at most 5 per page open). A page that breaks while opening shows a Refresh bar.
- Fewer round trips one after another: Party Master 10 reads together, New PO rate reads together, PO / Sales brand and tax bill check together, `LWBBrand.skuMap` reads names and SKUs together.
- `_headers`: a short CSP is now enforced (base-uri, frame-ancestors, form-action, upgrade-insecure-requests). The full list stays report-only. `object-src` is left out: PDF previews in frames.
- `.github/workflows/uptime.yml`: about every 10 minutes; 4 failed checks open an issue for the owner, closed when it answers again.
- Not needed now: CSRF tokens (login is a bearer token, no cookies), read replicas, autoscaling, partitions (database 404 MB, 31 of 160 connections), React error boundaries, virtual scrolling (lists open in pages).
- Tests: `tests/production-ready`.

## Viha billing: old bills and old account (25 Dec 2026)

- Mohit: the old account of three Viha parties is settled through Viha; what is still unpaid of one party must show under Viha Enterprise.
- Settled part = credit note no. `VIHA` ("Received through Viha Enterprise") on each old bill, entered as data. It is in no cash, bank or opening balance. `accounts-books.html` and `party-ledger.html` show it as "Received through Viha". Cancel the note to undo.
- Unpaid old bill under Viha: `lwb_viha_old_bill_setup.sql`, table `lwb_viha_old_bills`. Insert the PO there, then set `orders.billed_by = 'VIHA'`. Gap 0, no Viha bill (the goods are already billed), no margin; the gate still goes by the Tally bill. `lwb_viha_book()` returns them as `old`, the Viha login shows "Old bill <no.>" in the party's ledger. Money is received as for any Viha party.
- The file changes live functions in place: run it again after `lwb_viha_billing_setup.sql`.
- Tests: `tests/viha-billing` (last test).

## Sales Return for the Cashier, Accounts verify (25 Dec 2026)

- Mohit: give the Cashier a Sales Return option. Before: a Cashier login had no Return button, the database refused the return form, and the old `sales-return.html` form looks for ERP tax invoices (there are none; bills are made in Tally).
- `lwb_cashier_sales_return_setup.sql`: table `lwb_acc_ret_requests` (SR-xxxx). `lwb_acc_ret_role()` = admin / accounts / cashier (Cashier login, cash box holder, or a login with the Cashier page ticked). `lwb_acc_ret_add` checks the lines with `lwb_party_return_save` in check mode (`lwb.ret_check`) and saves only the request; `lwb_acc_ret_decide` VERIFY (Accounts / Admin) saves the real return RET-xxxx + credit note on a bill, REJECT needs a reason, CANCEL = the sender. Run again after `lwb_party_return_setup.sql`.
- Same goods twice: a Godown count (GR-xxxx, or the count of a bill return) moves only stock and a driver return on a PO with a Tally bill does not lower Due, so those are never a second credit. A return entered by Accounts (RET-xxxx), a typed credit note, or a driver return of a PO without a Tally bill can be. `lwb_acc_ret_others(order, party, date, skip)` lists all of them (same bill, or same party within 15 days); shown as a warning, not a block, in the return popup (Cashier and Accounts), on the waiting card and in the Verify question.
- Not changed: only Accounts / Admin make credit notes; Godown count and Verify of goods stay in Returns; stock does not change here.
- UI: `sales-return.html` + `sales-return-cash.js` for these roles (everyone else sees the old form), `LWBBillChange.ret({request:true})`, Return button for the Cashier in `acc-hub.js`, bar in Accounts > Returns when some wait, menu item, bells `SALES_RETURN_REQ` / `SALES_RETURN_DONE`.
- Also fixed in the return popup: the first tap on a bill after typing the party was lost.
- Tests: `tests/cashier-sales-return` (PGlite, `screens.mjs`).

## Returns: Edit until verified (25 Dec 2026)

- Mohit: a return entered with a mistake had only Cancel. The Godown Manager may change or cancel it until it is verified, never after.
- SQL `lwb_return_edit_setup.sql` changes five live functions in place. Run it again after any of the return setup files.
  - `lwb_gate_return_add` (with id) and `lwb_return_count` accept a WAITING return: Godown Manager, Admin or the one who entered it. A bill return keeps the vehicle's own Godown Manager / gate holder rule. Another Sales Head uses Send back.
  - `count_by` / `count_at` stay. New: `edit_by`, `edit_at`, `edit_prev` (figures before the last change); all changes are in `lwb_change_log`.
  - The old RETURN_VERIFY bell is closed, a new "Return changed, verify again" goes out.
  - `lwb_gate_return_cancel`: any Godown Manager, reason needed.
  - `lwb_return_verify_seen(kind, id, ok, note, seen)`: Verify is refused when the return was changed after the page was opened.
- UI `driver-returns.html`: Edit on the cards of Count to verify and on Approved returns waiting for verify; "Changed by ... Before: ...".
- Tests: `tests/return-edit` (PGlite, `screens.mjs` for the page).

## Vehicle Return: Cashier marks Delivered for drivers without the app (25 Dec 2026)

- Mohit: two drivers have no phone, so nobody presses Delivered after Out for delivery; the PO stays open and the vehicle stays busy (no new Transport). Then: "only the Cashier, just a Mark Delivered option".
- New page `vehicle-return.html` (Accounts menu). Open to Admin and the Cashier only: role `cashier`, or a login Admin gave the Cashier page (`accounts-dashboard.html#cash`, e.g. VISHAL PATEL, a Sales Head login); that tick brings this page with it (`extraPages` in erp-shell.js). Plain Accounts (Tally) cannot open it.
- Lists POs that left the godown (Gate Pass Out or trip started), with no driver delivery entry and no Delivered mark, grouped by vehicle, with bill / paid / due and "Return entered at Gate". One Mark Delivered per PO and Mark all Delivered per vehicle. The Cashier sees only drivers without an active driver login; Admin can tick "Show app drivers too".
- `lwb_vehicle_return_setup.sql`: `lwb_vret_staff()`, `lwb_vret_list()`, `lwb_vret_deliver(uuid[], note)`. Writes the same `lwb_admin_order_marks` DELIVERED row as Admin's mark (role CASHIER / ADMIN, note "Vehicle Return · paid Rs x of Rs y" or "bill not made"), so the busy-vehicle rule (`lwb_load_open_all`) frees the vehicle and the Delivered bell goes out. Make-bill bell to Accounts when no Tally bill yet. Money and returns are not entered here: Payment Collection / party payment and Gate return as before.
- Tests: `tests/vehicle-return` (PGlite + page).


## Nine web app patterns (25 Dec 2026)

- Mohit sent a reel ("9 Web App Patterns") as a reference: use each pattern where it fits in the ERP. Our logo colours stay. No SQL.
- Already there, not built twice: Sidebar (menu bar on a computer, side menu on a phone, his choice of 17 Dec), Command Palette (Ctrl K, `erp-cmdk.js`), Data Table (sort / filter on every list, `erp-autofilter.js`).
- Modal (`erp-shell.js` `open()`): a question starting with Delete / Remove / Cancel / Reject / Clear gets a red "Yes, delete" and "No, keep it". The safe button has the focus, so Enter alone does not delete. `opts.ok` / `opts.cancel` still win. Other questions unchanged.
- Side Drawer (`warehouse-orders.html`): Track PO and History open on the right from 761px; phone keeps the sheet from below.
- Kanban (`task-board.js` + `moveIds` / `moveCard` in `tasks.html`): drag a card to In progress (own task), Done (own or given by me / Admin, asks first) or Done back to To do (giver / Admin, one task). Only tasks a person gave; system tasks (`auto_key` / `ref_type`) close by themselves. Mouse only. Saves through `lwb_task_update`, which checks the rights again.
- Bulk Actions: `.erp-bulkbar` (`erp-shell.css`), dark bar at the bottom like PO / Sales, on Tasks (All rows) and Purchase List (Stages).
- Tooltip (`erp-tip.js`, every ERP page): shows a button's own `title`. Phone: press and hold an icon-only button; that press does not click. Opt out: `data-notip`.
- Inline Edit (`erp-inline.js`, `LWBInline.cell`): Party Master mobile, city, credit days. Admin only; sends just that value to `lwb_party_master_save`. A mobile that another party has is refused.
- Not done on purpose: dragging POs between stages. Each stage needs its own details (driver, vehicle, loaded qty, bill).
- Test: `tests/web-patterns`.

## Text size A+: popups fit the screen, Submit not cut off (25 Dec 2026)

- Mohit's photo: the Transport panel of a PO had no button to assign the driver. The PC had text size A+ on: `.erp-main` is zoomed 1.1 (`--erp-zoom`), so a 100vh panel was 10% taller than the screen and its footer (Submit) was below the edge. Not a rights issue.
- `erp-fit.js`: inside `.erp-main`, `--lwb-vz` is divided by `--erp-zoom` as well, so every vh / vw size is right at A- / A / A+. On phones the vh / vw rewrite runs only when the text size is not A.
- `erp-shell.js` `fsSet` calls `LWBFit.sync()` after a change.
- Test: `tests/text-size`.

## Sales Head bank payments: confirmed by the bank statement (25 Dec 2026)

- Mohit: when a Sales Head enters a party payment, only the bank check is left. When the statement has it, confirm it.
- `lwb_bank_reco_setup.sql`: `lwb_bank_claim_auto_do(bank|NULL)` confirms a PENDING `lwb_payment_claims` row through `lwb_payment_claim_decide`. That makes the receipt, sends the bell and syncs the task. It then matches the statement line to the new payment (`lwb_bank_reco_apply_do`).
- A claim is confirmed only when all of these hold:
  - same amount, and the line is on the paid day (UPI that day, NEFT / RTGS / IMPS up to the next day, cheque up to 10 days);
  - the mode fits;
  - exactly one such open line, of the claim's bank if it has one;
  - no other waiting claim and no unverified ERP entry fits that line;
  - the decide function's own checks pass (same-party payment, UTR, never one's own entry).
- Runs after every upload (`lwb_bank_reco_auto`, Accounts / Admin, before the staff entries) and in the cron `lwb_task_bank_reco_sync` (as Admin). The note on the claim says "Found in bank statement DD/MM".
- Live on 25 Dec: 11 of the 13 waiting claims qualify (₹5,90,429). The other two wait for Accounts: ₹2,000 (two lines that day) and ₹13,470 (not in the statement).
- Test: `tests/payment-claim` (last test).

## Ledger: Sales Head bank payments as "Verify pending from bank" (25 Dec 2026)

- Mohit: SHIV RATAN (BAMROLI) had bank entries that did not show in the ledger. They were Sales Head entries (`lwb_payment_claims`, PENDING). They must show at once with a small "Verify pending from bank" and be taken off the ledger balance.
- `accounts-books.html`: waiting entries are ledger rows (`BANK_WAIT`, kept in `waitL`, merged in `ledOf`): party ledger, List of ledgers, Copy / Image, Excel, Print. A line under the totals gives the pending amount and the verified balance.
- NOT counted before Confirm: Outstanding, KPIs, Receipts, Party payments, Day book, Dashboard, WhatsApp reports (all from the money tables, unchanged). Reject / cancel = the row goes away.
- SQL `lwb_payment_claim_ledger_setup.sql`: `lwb_payment_claim_pending()` for ledger viewers (Sales Head: his brands).
- Tests: `tests/books-print`, `tests/payment-claim`.

## Old copy of a page after an update (23 Dec 2026)

- Mohit's photo: Gate Pass Out for delivery said "permission denied for function lwb_gate_out". The phone had the page from before PR 959 with the new bottom bar: Back / app opened again takes the page kept by the browser without asking the server (repeated in `tests/old-page`).
- `sw.js`: a page open always asks the server (`cache: "no-cache"`). `erp-shell.js` (end, "Old page guard"): compares the scripts of the open page with the server after opening, when the app comes back to the front and every 10 minutes. Untouched page: one automatic refresh. Page in use: bar "This page is an old copy" with Refresh, nothing typed is lost.

## Bank statement: check only, never guess (25 Dec 2026)

- Mohit: the statement only checks entries staff made by hand. Same amount + same date found = done on that same entry and party. Anything else: nothing.
- `lwb_bank_reco_setup.sql` (scan): auto (`lwb_bank_reco_auto_do`) now needs `clear` = no other entry of that amount fits the line as near, and no other line fits the entry as near (two ₹10,000 UPI of two parties on one day wait for a person). A remembered sender is clear too.
- A Bank deposit entry (mode CASH) also fits an RTGS / IMPS from our own account (narration LUXURY WRIST BRAND / Self). A Friend swap fits any line.
- Cash machine: every deposit tries an exact match first. A short deposit is tried only after that, and never for a Friend swap. Before, ₹1,10,000 took the ₹95,500 line that belonged to another ₹95,500 deposit.
- New `lwb_bank_line_twins(line)` (Accounts / Admin): ERP entries of the same amount from 7 days before to 3 days after the line, any bank. ✍ Book (single and bulk) asks before booking money that is already entered.
- `bank-statement.html`:
  - Removed: the party guess from the narration or sender with ✓ Confirm, which made a new party payment, and "Confirm all sure".
  - An open line is now 🔎 Check (an ERP entry of the same amount near the date, 🔗 Match after a confirm) or "Not in ERP · nothing to do".
  - New tiles and filter: To check / Not in ERP.
- `approvals.html` Match popup: tag "two of this amount that day".
- Live on 25 Dec, ICICI 0013 had 244 open money-in lines:
  - 167 have no ERP entry: own transfers, cash machine, UPI not entered.
  - 34 have an entry of that amount already matched to another line.
  - 14 were entered as cash.
  - 9 are own transfers whose deposit was entered on another bank.
  - 20 have an entry near but the date or mode differs.
  - All 124 money-out lines (Coca-Cola, own transfers) have no ERP entry.
- Test: `tests/bank-statement` (bank-reco "never guess").

## Ledger & Outstanding: proper print format (25 Dec 2026)

- Mohit: the Outstanding print had an empty heading row and a call button on every party. The headings are filter buttons on screen, and the print hid those buttons with the names inside.
- `books-print.js` (`LWBBooksPrint`) draws the paper for every list of `accounts-books.html`: S.No., column names again on each A4 page, total once at the end, page numbers, no screen controls. All rows print, also those behind Show more.
- Outstanding party-wise has its own paper columns (`OUT_PRINT`): one line per party, Days = oldest bill due, Bills due + Opening / Advance = Balance. Other bill names of the party are not printed.
- Search, tabs and column filters in use are written under the title.
- Test: `tests/books-print`.

## Viha login with a user name (24 Dec 2026)

- Mohit: the Viha login is a firm, not a staff member, so it gets a user name and password of its own.
- `users.html`: role Viha Enterprise shows User name and hides Employee Master, Email and staff documents. No database change: the user name is saved as the login email `<user name>@login.luxurywristbrand.com` (our own domain, no inbox). `login.html` adds the same ending when the typed text is neither a mobile nor an email.
- Side panel of any user: Login Email or User name. Password is reset there; Forgot password needs a Login Mobile.
- The second step after the password is unchanged: WhatsApp code when a mobile is saved, else the Authenticator app.
- Test: `tests/user-login`.

## Viha Enterprise: parties billed by a second firm (24 Dec 2026)

- Mohit: a few parties take goods from Luxury but their bill comes from Viha Enterprise. Luxury bills Viha at the party rate less the gap (₹5 a case, GST inclusive, `lwb_viha_settings.gap`), in Tally as before. Viha bills the party at the party rate, in the ERP.
- `lwb_viha_billing_setup.sql`. Off until the Viha login (Users > role VIHA ENTERPRISE) fills its Profile and presses Start. **New POs only**: old bills and payments are never touched.
- PO: `orders.customer_name` stays the real party (rate list, grade, address, salesman, credit limit, reports). `orders.billed_by = 'VIHA'` and `billed_gap` are fixed on the PO. Money party of such a PO is Viha, from the 4-argument `lwb_order_party`. Choice popups: `viha-lux.js`. Which parties: Customer Master > Billed by (Admin).
- Viha bill: made by itself when loading is complete (after the Sales Head OK when the quantity differs), from loaded quantity, next number. A wrong bill is cancelled with a reason; its number is kept. Gate Pass goes by the Tally bill, not the Viha bill (since 31 Dec 2026, see "Gate Pass of a Viha PO").
- Stock moves once, in Luxury, from loading. Viha has no stock.
- Outstanding: Viha due in Luxury = what the parties owe at the party rate = Luxury bill + margin. Full money received goes to Luxury cash / bank. Payment closes the Luxury bill first; the last ₹5 part becomes a **claim** in the Margin Ledger (`lwb_viha_margin`), paid to Viha at any time as Cash Out > Party refund. Money paid into Viha's own bank makes no claim.
- Login role `viha` opens only `viha.html` (sales, purchase, payments, ledger, Tax Invoice print, GST Excel). `lwb_viha_gate` allows it only its own functions; policies `lwb_viha_blocked` close every Luxury table. No other role, Admin included, can read the Viha books.
- Start: two Admin tasks, `VIHA_PARTIES` (`customer-master.html?viha=parties`, tick list, `lwb_viha_parties_save`) and `VIHA_LOGIN` (`users.html?new=viha`), written by `lwb_viha_start_tasks()`. Each closes by itself when a party is chosen / an active Viha login exists.
- Tax Invoice drawing moved from `tax-invoice.html` to `tax-sheet.js` / `tax-sheet.css`, shared by both.
- Live money functions are patched in place. **A later setup file that re-creates one of them must keep its `lwb_viha_*`, `lwb_bill_gap` and 4-argument `lwb_order_party` calls.**
- Limits: sales reports use the party rate, so Luxury sale of these POs shows ₹5 a case more than the Tally bill, and so does the low margin warning. Kasar is not for Viha parties: use a Viha credit note. Credit limit screens outside Ledger & Outstanding use the Luxury bill.
- Waiting for the CA: e-invoice, e-way bill, credit note rules, receiving money for Viha, and how the margin claim is booked.
- Test: `tests/viha-billing`.

## Cash Sale: each buyer is a Retail party in Outstanding (24 Dec 2026)

- Mohit: a Cash Sale buyer who has not paid must show in Outstanding by name and mobile, both compulsory; treat the buyer as Retail until a proper party is made. Before, all buyers shared one CASH SALE balance, so one buyer's payment closed another buyer's bill.
- `lwb_cash_sale_dues_setup.sql`: money party of a Cash Sale PO = `BUYER NAME (mobile)`, from `lwb_order_party(customer_name, buyer, mobile)`. `orders.customer_name` stays CASH SALE. The live money functions are patched in place; **a later setup file that re-creates one of them must keep `lwb_order_party(...)`** (list in the file).
- Key is name + mobile, not mobile alone: staff numbers are used for several buyers.
- Payment on plain CASH SALE is refused. A Cash Sale PO can not be loaded without buyer name + 10-digit mobile, and the buyer is fixed once money has come (trigger `trg_lwb_orders_cash_buyer`). "Collect payment" task goes to the Sales Head of the buyer's last PO.
- Old CASH SALE receipts, the goods return and refund of LXY-01371 were moved to the buyer they belong to (list at the end of the file), wrong splits cancelled. A refund on plain CASH SALE is refused too. Total outstanding is unchanged.
- Goods given but not billed show as "bill pending" beside the name and on the PO list chip; they are not in the ledger total. `LWBPartyPay.isBuyer / buyerOf / retailTag` in `party-pay.js`.
- Tally bill name of these POs stays CASH SALE. A proper party made later: Party groups, put `BUYER NAME (mobile)` under it.
- Test: `tests/cash-sale-dues`.

## Order change approval: change already on the PO (24 Dec 2026)

- Mohit: LXY-00836 and LXY-00704 were stuck in Order change approval. Accounts asked, the Sales Head made the same change with Edit PO, so Approve stopped with STALE.
- `lwb_bill_change_already_on_po_fix.sql`: `lwb_bill_change_on_po(change)`; `lwb_bill_change_apply` then only closes the request (no second stock move, bill moves only when still at the old value). A Tally bill within Rs 5 of the new value counts as already changed (round off). Any other PO difference is still STALE.
- `approvals.js` popup shows "Already on the PO". `approvals.html`: popup style `.cv` also hit the menu arrows (white dots), now `.cv-back .cv`.
- Tests: `tests/bill-change` (SQL), `tests/approvals-change` (browser).

## Round off of ₹1: gate match and Billing (24 Dec 2026)

- Mohit (voice): a ₹1 round off difference stops a bill. Seen live on 23 Dec, LXY-01468: paper bill 74,744, Accounts had 74,745, the gate said "does not match".
- `lwb_gate_bill_match` (`lwb_gate_bill_check_setup.sql`): the amount may differ by up to ₹1, exactly ₹1 included (was: less than ₹1). Same limit as Billing and Reconciliation.
- `party-billing.html`: the bill form says "✓ matches · round off −₹1"; Bills made shows "Round off −₹1" under the amount.
- The ERP does not round a bill down. PO value = qty x rate with tax. Tally takes the tax out of the rate and rounds that rate to paise first, so its total can be ₹1 to ₹3 away. Tally's Normal Rounding: .50 and above goes up; `tax-invoice.html` does the same.
- No saved amount is changed. Tests: `tests/gate-bill`.

## Party refund: proof photo / screenshot (24 Dec 2026)

- Mohit: attach a screenshot to a party refund, so an old settlement can be checked later.
- `accounts-dashboard.html` Add entry > Cash Out > Party refund: the photo box (hidden for refunds before) shows as "Proof photo / screenshot", without Bill no. and GST. Up to 5 photos, saved on the Cash Out entry (`photo_paths`, bucket `lwb-acc-bills`), opened from the entry in the Day book. No SQL.
- Test: `tests/party-refund/refund-photo.test.mjs` (browser, web + phone).

## Reports: A4 PDF, A4 print, tick many, rate-wise (24 Dec 2026)

- Mohit: sales by salesman, party, SKU and rate, any way he wants. `reports.html?r=sales&v=rate`: one row per SKU and PO rate with qty, amount, POs and party names; "SKUs with 2+ rates" on top. No SQL.
- Filters with an "All …" label are tick lists (many choices, search, Tick all, Clear) on every built-in report; `F[k]` is an array, `pick(k,value)` checks it. One person ticked in a day-wise report also shows party names.
- `report-pdf.js` (`LWBReportPdf`): PDF button = real A4 PDF with pdf-lib and Roboto (`assets/fonts/roboto-*.ttf`, Apache 2.0): portrait, landscape when the columns do not fit, a month stays on one sheet. Print = the same table as A4 HTML. `sheet()` in `reports.html` builds the model from the report on screen, with the chosen filters written on top.
- Every Sales view has an SKU filter; party and SKU stay chosen when switching reports. Test: `tests/reports-daywise`.

## Reports: day-wise sales by salesman (24 Dec 2026)

- Mohit: pull the day-wise salesman sales any time, plus Office together, plus sale by the party's salesman. `reports.html`, group "Sales Report" (top 3 lines), no SQL. One row per day, one column per person, no-sale days red 0 (Sundays grey, not counted).
- `v=dp` who took the PO (same rule as the daily WhatsApp sales report). `v=do` same, but everyone who is not a field salesman (Sales Heads, Admin) is one Office column. `v=da` the field salesman assigned to the party now, whoever took the PO; no salesman = Vacant.
- Differs from the older Salesman-wise view, which credits the party's salesman and falls back to who took the PO.
- Amount = PO total shared over its lines, qty = approved else ordered. A person can be picked alone (then party names show per day). Excel has the total rows.
- Test: `tests/reports-daywise`.

## 24 December 2026 - Shop Location + Photo for one chosen driver (Mohit)
Mohit: driver Diken Soliya gets the same access as Dhruv Trivedi. `lwb_party_shop_role()` now returns `helper` for a driver too, only when the page is ticked for that login.
A ticked driver's locations (page and own trips) wait for the Sales Head and clear the party from Pending; other drivers' pins work as before. `lwb_party_shop_saver()` keeps shops saved by a driver as saved after the tick is removed.
Tests: `tests/party-shop-task`, `tests/party-loc-confirm`.

## RTGS form: optional amount, day and last 2 cheque digits (24 Dec 2026)

- Mohit (voice): amount, the first 2 digits of the date (day) and the last 2 digits of the cheque number are optional; everything else is required.
- Blank parts print as empty boxes / lines to write by hand. The date is now DD / MM / YYYY boxes: month and year are filled, the day starts blank. Cheque number takes 4 or 6 digits.
- Now also required: our branch and phone, beneficiary branch and address. Bank charges stay optional (the bank fills them).
- `lwb_rtgs_form_setup.sql`: `lwb_rtgs_print.amount` may be null, `no_day` = day left blank (`pay_date` then holds the 1st). Print sends `YYYY-MM` for a blank day.
- Test: `tests/rtgs-form`.

## App link with a picture for WhatsApp (24 Dec 2026)

- Mohit: the app link must show a picture and "LWB ERP" on WhatsApp, nothing else. A Google Play testing link has no picture of ours.
- `lwb-erp.html` (`https://luxurywristbrand.com/lwb-erp`): public, not in Google. Its card is `og-lwb-erp.png`. One button, "Install from Google Play" (Mohit); it opens the Google testing page, where a new person joins once and then installs. Only Gmail IDs on the Play testers list can use them.
- When the app is open to everyone on Google Play, point the button to the store page.

## Location is a must for every staff role in the Android app (24 Dec 2026)

- Mohit (voice): Salesman, Sales Head and Godown Manager also go to the market, so every role gives location. Admin is never tracked.
- `lwb_staff_location_on_setup.sql`: `lwb_track_wanted()` = driver, or any other staff login whose app sends the header `x-lwb-app` (new app only). Older apps (their notice speaks of drivers) and the website ask nothing from them. Drivers as before.
- In the app the ERP does not open until location, "Allow all the time" and GPS are on. Checked on every open from the app icon and from a shared ERP link (links used to skip the check). If location is switched off while the ERP is already open, a loud notification asks to turn it on; the open page is not closed. Same work hours as drivers (Live Tracking > Settings).
- Live Tracking counts all staff; rows of other staff from before 24 Dec show as "Not started". Location record has them from `lwb_tracking_settings.staff_from` (the day after the SQL runs).
- Notice, small print and `privacy.html` name all staff roles. The Play Console location form must say staff and vehicles, not only drivers.
- `TaskSirenService` and the "special use" foreground permission are removed: only Admin was left on it, and Admin has no siren since 9 Dec. Staff sirens run in `DriverLocationService`. Google Play then asks only for the location and full-screen forms.
- Not covered: a salesman who uses the ERP in the phone browser is not asked. Tests: `tests/live-tracking/staff-on.test.mjs`, `page.test.mjs`.

## Android app: home, login and Allow location screens (23 Dec 2026)

- Mohit (voice, previews approved the same day): a home screen first, then a login like the website, policies in small print with a tick, then location and the other permissions together.
- `res/layout/gate.xml` + `DriverTrackingActivity`: home (nobody signed in) > login (tick needed) > Allow location (every role except Admin, see above) > Android's questions. A signed-in person goes straight to the ERP.
- Google Play: location must have its own notice right before the permission, not only in a policy. So `notice_text` stays at reading size above the scroll box; the long small print (`notice_policy`) must match what the app does and `privacy.html`.
- Location and notifications are asked in one go; Android 11+ gives "Allow all the time" only on its settings screen, so that is a second step.
- The login of the app and the login of the website inside it are still separate (as before).
- Pull requests put the signed app on the `android-app-test` pre-release to try before going live, and `android/tests/screens.py` opens every screen on an emulator.
- **New APK / AAB needed**; it replaces 1.0.44 for the Play upload.

## 24 December 2026 - Godown pickup parties on Shop Location + Photo (Mohit)
Mohit: a party that collects from the godown needs no location; select such parties on this page and mark them "Godown pickup".
Admin / Sales Head tick parties in Pending and press **Godown pickup** (`lwb_party_shop_pickup_mark`); the new **Godown pickup** tab lists marked and automatic (every PO Self Pickup) parties, with Undo for marked ones. Salesmen and a helper only see the tab.
Same field as the "Only picks up from our godown" tick on New Party / Party Master (`pickup_only`), now with `pickup_at` / `pickup_by` (set by trigger `trg_lwb_party_pickup_stamp`).
Old delivery POs do not matter after the mark. A delivery decided after it (new PO, or an older PO changed to a delivery) puts the party back in Pending and gives its owner the first-delivery task; a PO with no transport yet does not.
The driver app does not read the mark: at a real delivery the driver still gets "Register shop" when there is no location.
Tests: `tests/party-shop-task` (`pickup-page.test.mjs` opens the page).

## 24 December 2026 - Shop Location + Photo for one chosen person (Mohit)
Mohit: one Godown Manager must be able to save the location and photo of every salesman's and Sales Head's parties. Not the whole role.
Tick **Shop Location + Photo** for the person in Manage Users > Pages. `lwb_party_shop_role()` (`lwb_party_loc_confirm_setup.sql`) then returns `helper`: list, saved shops, photo upload and save work for every party.
A helper's location is PENDING like a salesman's (Sales Head / Admin confirm it) and a driver does not replace it. Give task, Check and Send back stay with Admin / Sales Head, on the page and in the database. A driver is never a helper.
Tests: `tests/party-shop-task` (`helper-page.test.mjs` opens the page).

## 24 December 2026 - Trip summary on two pages (Mohit)
The summary is now page 1 = every SKU with its total, page 2 = every party with its number of SKUs and total quantity (A5 and Rajnigandha slip, `tripSummaryPages`). Then the POs as before.
Compact rows; each party / SKU name on one line: `fitSlipPage` shrinks a long name (`.one`) down to 7px, only names over about 42 letters wrap. The party name on the PO slip follows the same rule.
The PO in a Rajnigandha trip is the first thermal slip again (Mohit, 24 Dec): same lines in the same order as `quick-slip.html` (no GSTIN line, SKUs by name), page 3x4 inch, taller only when a slip does not fit. Pallet text and manager note still print when a PO has them. A test compares it with `slipHtml` in `quick-slip.html`.
Summary pages have a highlight (`.tband`, `.tcount`): black title band on the slip, and SKUs / Parties / Cases counts on both looks, with the page's own count in black. Two POs of one party count as one party.
A long slip broke onto a second page because `fitSlipPage` measured the slip at the screen zoom (`erp-fit.js`, 80-90%) while it prints at 100%; the height is now measured against the real 3 inch width.

## 24 December 2026 - Print stopped after a Transport popup: fixed (Mohit)
"Print stopped: 0 of 4 PO ready" with "Transport has unsaved changes": the trip print (23 Dec) loads each PO without its popup, so the Transport fields kept the values of the last popup and
`poTransportDirty()` read them as unsaved changes of the PO being printed. `reviewOrder` now marks the Transport fields "not loaded" (`poSaveBtn.disabled`) until `revealApprovalActions` fills them. The single
Print PO from the list had the same fault. Typed but unsaved Transport in an open popup still stops the print. Test: `tests/trip-print`.

## RTGS form for Sales Head (24 Dec 2026)

- Mohit: Sales Head must be able to use the bank RTGS form too. Role `manager` added in the menu (`erp-shell.js`), the page check (`rtgs-form.html`) and `lwb_rtgs_can()` (`lwb_rtgs_form_setup.sql`, edited, re-runs on merge).
- Same rights as Accounts: saved parties, "Our account", print, printed forms of the last 60 days. No other Accounts page was opened.
- Test: `tests/rtgs-form`.

## Android app: location notice before the permission (23 Dec 2026)

- Google Play wants a clear notice in the app before background location ("Allow all the time") is asked; the app had none since 21 Nov.
- A tracked login (drivers) sees it once after Login, and once after updating: **I agree** saves the time (`lwb_gps_agree`) and goes on, **Not now** closes the app.
- **New APK / AAB needed.** Mohit uploads the `.aab` to the existing Closed testing track and fills the location form there. No SQL change.

## Live Tracking: Google map + location record (23 Dec 2026)

- Mohit (voice): Google Maps here; a record of who did not turn location on; whoever has it on must show on the map.
- `live-tracking.html`: Google roadmap (GoogleMutant, key from `/api/maps-key`, as on the driver's trip map), Traffic / Satellite / Show all. OpenStreetMap opens only if Google fails, with a note.
- The map opens on people, not on far shops or months-old spots. Each person has "Open in Google Maps". A driver whose phone is not live is shown by the vehicle's GPS device (`/api/gps`, orange truck); a vehicle without a device is not on the map.
- Only driver logins are asked for location (since 16 Dec). Other roles now read "Not tracked" and are not counted as Location off / Not seen (their rows were from November).
- Tab **Location record** (`?show=record`): Today / Yesterday / 7 / 30 days / any date. On all day, On with breaks (over 15 min without location in work hours, with times), Not turned on, No driver login (kept apart). Red break = the phone reported off or blocked;
  orange = no location came (app closed, no network, phone off), the reason is not known.
- `lwb_location_record_setup.sql`: `lwb_location_day_history` (one row per driver per day, kept for good; filled back to 16 Dec, then nightly 00:20 IST by cron `lwb_location_day_save`), `lwb_location_status_log` (each on / off change, from now), `lwb_location_record(from, to)` Admin only.
- Tests: `tests/live-tracking` (`record`, `page`, `shots.mjs`).

## Daily sales report on WhatsApp to Admin (23 Dec 2026)

- Mohit (voice): every evening the day's sales, Coca-Cola and Rajnigandha separately: by person (orders, cases, amount, total) and by SKU. Preview approved the same day.
- `lwb_sales_day_whatsapp_setup.sql`: `lwb_sales_day_docs(date)` (the images), `_claim` (log kind `SALES_DAY`, once a day per image and Admin), `_tick` (cron `lwb_sales_day_whatsapp`,
  every 5 minutes, sends from the set time for one hour, tries failed ones again), `_page / _save / _test` for `whatsapp-reports.html`. Edge Function `lwb-daily-whatsapp` body `{sales: date}`.
- Own switch and time (`lwb_daily_wa_config.sales_on / sales_time`, 7 PM to start), not tied to Close Day.
- The name is who took the order. Sales Targets credits the party's salesman, so the two can differ. Not approved orders are in the total and shown below it.
- Orders entered after the last report show the next day as "After last report", not in that day's total.
- Tests: `tests/daily-whatsapp/sales-day.test.mjs`.

## Reconciliation: every kind of entry on one page (23 Dec 2026)

- Mohit (voice): one place for all reconciliation, and Verify becomes a part of it. Accounts > Reconciliation (`reconciliation.html` / `.js`), Accounts and Admin only.
- 16 sections. Money: bank statement, UPI, RTGS / NEFT, cheques, cash deposited, paid from bank, cash in hand, driver collection. Bills & goods: sales, purchase,
  returns, damage & claims, loading, delivery, pallets & sheets, stock count. Each row: side A, side B, difference, the problem, a link to its page.
- States: Not matching / Waiting (other side not due yet, or the bank statement for that date is not uploaded) / Matched. Pallets are matched in the browser by
  `sp-match.js`, moved out of `sheet-pallet.html` so both pages use one rule.
- Verify uses the existing calls: `lwb_acc_verify_line` (money in bank or not), `lwb_tally_bill_verify` (bill made by the Cashier). The older verify screens still work.
- "Checked" = `lwb_acc_recon_marks`: a reason, never an amount change. It keeps the row's fingerprint (`sig`): when an amount or problem changes, the row comes back. Undo is kept in the table.
- `lwb_acc_recon_setup.sql`: `lwb_acc_recon_rows` (internal), `lwb_acc_recon_board / _mark / _unmark`. Admin's private POs stay hidden from Accounts. Newest 500 rows per section are listed; the counts are complete.
- Not included: bill type (kachcha / pakka) against payment; it keeps its own tab.
- Tests: `tests/reconciliation/` (`sql.test.mjs`, `page.test.mjs`, `shots.mjs`).

## Gate Pass: bill number + amount typed and matched before Out for delivery (23 Dec 2026)

- Mohit (voice): the Gate Pass holder takes every bill, enters number and amount, only then the driver leaves. His choice: it must match the bill Accounts entered.
- `gate-pass.html` > Out: one line per bill under each PO (a PO with bills of two firms has two lines). Accounts' number is hidden from the person who types, and the check says only which part is wrong. The "Tally bill given" tick and the Cases counted / Pallet ticks are gone (Mohit: only bill number and amount), and Out for delivery is one press without a popup; ↩ takes it back.
- `lwb_gate_bill_check_setup.sql`: `lwb_gate_bill_info / _check / _tell`, `lwb_gate_out_bills` (checks again, then the old `lwb_gate_out`), table `lwb_gate_bill_entries` (what was typed). Last digits of the number are enough, amount within ₹1; an old bill saved without amount is matched by number.
- `lwb_gate_out` is closed to logins, so the entry cannot be skipped. If `lwb_gate_pass_setup.sql` is run again, run this file after it. Admin's Out for delivery in the PO list (backup) has no bill entry.
- Mismatch: Tell Accounts -> bell `GATE_BILL` (Accounts + Admin). Accounts corrects the bill; the gate page checks again by itself every 20 seconds.
- Dashboard of the holder: boxes only (`gate-dash.js`, `lwb_gate_dash(range)`, read only, quantities, no rupees), Today / Yesterday / Last 7 days, details on tap. His quick icons, name row and duty line are hidden (`body.gd-on`).
- Phone bottom bar of every Godown Manager: Today, Sales (was Loading), Purchase (was Inward), Stock. Same pages.
- A purchase vehicle register with pallet and labour forms was built and taken out before going live (Mohit: nothing else to enter).
- Tests: `tests/gate-bill`, `tests/gate-dash` (SQL + real page).

## Driver enters goods returned by the party, optional (23 Dec 2026)

- Mohit (voice): the driver may enter it himself; if he does not, the Godown Manager does. Optional now, compulsory later.
- Same table as "Add return (no bill)" (`lwb_gate_returns`), new status `DRIVER`: no stock, no money. Godown presses Count (figures filled in) -> WAITING ->
  Sales Head / salesman verifies -> stock, as before. `lwb_driver_party_return_setup.sql`: `lwb_driver_return_form / _save`, `lwb_gate_return_driver` (links the
  godown's own entry to the driver's PO), changed `lwb_gate_return_add / _cancel / _list`, `lwb_dtrip_today` (box shows it once per PO).
- One entry per party: an open driver entry stops a second one by the godown; after the godown's entry the driver cannot add.
- Pages: `driver-app.js` (Delivered screen + Today total return box), `driver-returns.html` (Count to verify tab). Bell `DRIVER_RETURN_ENTRY` to the Godown Manager.
- Godown form (Mohit): one line = SKU + one Reason dropdown + CS + pcs, instead of five boxes per SKU; the card lists only what came back. Same SKU with two reasons = two lines.
- To make it compulsory later: ask "Goods returned? Yes / No" after each delivery and keep the No answer; nothing asks for it today.
- Tests: `tests/driver-app/return.test.mjs`, `page.test.mjs`, `return-shots.mjs`.

## 23 December 2026 - Landing without ROI, ROI only where used; grade rates asked at the rate change (Mohit, voice)
The company gives ROI (₹5) only when it is used on a party. So the landing is **always without ROI**, on every page, and ROI comes off once, only on a grade / party / PO line marked ROI. Replaces the main ROI notes below.
- ROI of a pack (`LWBLandingList.roiOf`): own ROI (0 = none), else Company ROI (Rate & Scheme, `lwb_party_roi_settings`) unless a "No ROI" category. `lwb_rate_settings.roi_main` is kept but not used anywhere.
- Admin sees both landings and what ROI saves, with a With ROI switch (a view only): Edit SKU > Price & Scheme, All Listings (list + side panel), Rate & Scheme > Landing, Landing image. Sales Head sees without ROI only.
- `grade-step.js`: when a rate / scheme changes a landing, the same screen asks **Keep as it is** (default, writes no grade rate) or **Change grade rates**. In Edit SKU it is right below the form; in Rate & Scheme it is the Save window
  (Landing tab, default MEPD, add / remove MEPD scheme). Parties with their own rate are listed with their new margin; they do not change here.
- `lwb_roi_when_used_setup.sql`: `lwb_profit_landing` without main ROI, the landing kept per SKU worked out again once (KW 1L 160, 250ML CSD 439.55), `lwb_grade_rates_change`, `lwb_pack_terms_save_grades` (price + grades, both or none),
  `lwb_pack_party_rates`. The "Verify rates: landing changed" task (popup days later) is gone, open ones closed; fixed party rates get no new "Recheck" mark (old marks stay). No grade, List or party rate is changed.
Tests: `tests/roi-when-used` (SQL), `tests/landing-list`, `tests/sku-price-scheme` (real pages, stand-in database).

## 23 December 2026 - Driver sees only what the stage needs; delivery order of a trip; speed + Re-centre (Mohit, voice + sketch)
- **4 boxes** on My Trip, today only, each opens the driver's own list: Total delivery (delivered today), Pending delivery (stops of the trip that is out), Today total return, Next trip.
- **Trip out**: SKUs, payment (loaded value), phone, address, map. **Loading / at the gate**: one SKU total for the vehicle. **Next trip**: party + area (text in the brackets of the name, then city).
  `lwb_driver_stage_view_setup.sql` holds the rest back in the database: `lwb_dtrip_held(driver)` gives LOAD / NEXT orders, used by `lwb_dtrip_my / _today / _order` and the Driver Delivery page lists. LOAD needs
  "loading started" (or loaded) and no trip on the road.
- **Return** = goods of `lwb_party_returns` dated today on this driver's POs + the driver's own return entries of today (not rejected; a PO with an office entry counts once). Goods brought back to the godown are not in it.
- **Delivery order** (`dispatch_assignments.drop_no`, 1 = first, empty = nearest party first): Transport Allocation, One trip popup and Assigned tab > "1·2·3 Delivery order" (`lwb_trip_drops_set`: Admin, Sales Head,
  Godown Manager, Transport). `lwb_dtrip_sort` follows it. A trip on the road keeps its list. The driver may still choose "Go here first".
- **Map**: no link to Google Maps any more, also not in the order sheet. Speed = phone GPS (from two points if the phone gives none; "–" when the location is over 10 s old). Re-centre shows after a drag or zoom.
  A way found before Google was ready is now asked again, so traffic comes; a refusal of the Routes API is written in the browser console.
- **Drivers have no Tasks and no Complaint Box** (`no:"driver"` in the shell menu; those pages and notifications open My Trip; no task siren). Driver Delivery / POD is off the driver's menu but still opens.
  The rule "close the earlier delivery before the next loading" is unchanged.
Test: `tests/driver-app` (`stage`, `drops`, `page`); screenshots: `node stage-shots.mjs <folder>`.

## 23 December 2026 - Print the whole trip: SKU summary + each party's PO (Mohit, voice)
`warehouse-orders.html` only, no SQL. One vehicle often delivers to many parties; the sales side wanted one print with every SKU and its total quantity, and the separate POs as today.
- Print PO (list and PO popup) on a PO whose trip (`dispatch_assignments.trip_id`) has 2+ POs opens a small choice: **Summary + POs**, **Summary**, **This PO only**. A PO alone on its trip prints at once, as before.
  Several ticked POs + Print gives the same choice (**POs only** = the old bulk print), also before Transport is saved. "Print PO" from New Sales Order still prints that PO only.
- Page 1 = vehicle, driver, Godown Manager, parties with quantity, every SKU with total quantity (and quantity per party up to 4 POs), Loaded tick. No amounts. It is added up from the same lines the PO pages print
  (approved qty; loaded qty after loading). The PO pages are made by `printApprovedPO` unchanged. Rajnigandha trips print the summary as a 3 inch slip too; slips and A5 POs cannot be in one print (as before).
- Party order: `dispatch_assignments.drop_no` (set in Transport Allocation, separate change) once that column exists; the title "Delivery order" shows only when every PO of the trip has one, else PO number order.
- Summary alone is not counted in the PO print log. If the trip cannot be read, the PO prints as before.
Test: `tests/trip-print` (real page, stand-in database).

## 23 December 2026 - Why the ERP was slow: heavy money calls and shop photos (Mohit)
Mohit: "my application is very slow, I do not know why". Request logs of 22-23 Dec: one Admin Dashboard open = 73 calls (137 with browser pre-checks) in 5.5 s, and the last 3 s waited only for
`lwb_bank_reco_preview` (median 2.6 s, 10% over 4.9 s), `lwb_party_ledger_bal` (1.6 s), `lwb_party_billing` (1.6 s) and `lwb_acc_dashboard` (0.9 s, called 3 times). They run together on 2 database processors.
Disk, memory and indexes are fine (all data is in memory). The colour / button motion changes of 22-23 Dec are not the cause (Lighthouse, slow 4G, 3 runs each: main content 5.7-5.9 s before and after).
- `lwb_speed_money_calls_setup.sql`: same rows, amounts and rights; only repeated work is removed. The accounts lines were read 5 times per call, the start date looked up once per row, the main party once per
  payment, the "machine took less" remainders once per deposit. Long functions are patched from the live definition (stops if a piece is not found, safe to run again).
  A later file that replaces `lwb_acc_lines_all`, `lwb_acc_dashboard`, `lwb_bank_reco_scan`, `lwb_party_ledger`, `lwb_party_ledger_b` or `lwb_party_billing` must keep the parts marked `lwb_speed`.
- `party-shops.html` > Saved shops: photo links in one call, and a photo (about 330 KB) downloads only near the screen. Before: up to 60 full photos (about 20 MB) on every opening.
- Next if needed: `lwb_party_billing` sends 2 MB (all receipts and POs of 400 days); `lwb_order_company` runs once per PO; Dashboard asks `lwb_acc_dashboard` three times.
Tests: `tests/speed-money-calls` (live functions of 23 Dec against the new ones, six roles), `tests/party-shop-task` (photos).

## 23 December 2026 - Driver app screens + "Go to another place" (Mohit, voice + reference recording, preview approved)
`driver-trip.html` for a driver whose trip has started (or who has no trip) is drawn by `driver-app.js` / `driver-app.css`. READY (load check, photo, gate OTP) and the office view stay in the page.
- **Today**: deliver now (first pending stop, or the one chosen with "Go first"), next orders, next trip, delivered today only. No older data.
- **Map**: "Start driving" opens it full screen: turn card, road left in blue, time / km, late minutes only with Google traffic. A reload on the way opens the same map again; phone Back closes it.
- **Reached**: by itself within 120 m of a saved pin, or "I have reached". Shops without a confirmed pin still go through the shop location sheet. Goods to unload, then **slide to confirm** (85% needed, a tap does nothing).
- **Delivered**: next order / Return to godown / Go to another place. The trip still closes by itself at the godown, but not while the driver is going to another place.
- **Another place** (`lwb_driver_side_stop_setup.sql`, table `lwb_dtrip_side`): office sends it from Live Trips (shop, or name + Google Maps link), or the driver chooses a shop. Bells TRIP_SIDE_GO / TRIP_SIDE_DONE,
  driver notification TRIP_SIDE_SENT. Never touches PO, stock, payment or trip stops. Until the SQL has run the buttons are only hidden.
- **Route**: Google's new Route service (`importLibrary("routes")`, TRAFFIC_AWARE) first, then the legacy DirectionsService, then the free road service ("without traffic" on the sheet). It needs "Routes API" on the Google key;
  a refusal is remembered for 30 minutes. Routes refresh only while the map is open, to stay in the free monthly quota. Traffic signals are not shown.
Test: `tests/driver-app` (SQL on PGlite, full trip on phone and web); screenshots: `node shots.mjs <folder>`.

## 23 December 2026 - Edit SKU: Price & Scheme section (Mohit, voice)
Edit SKU (All Listings and SKU Master) has its own **Price & Scheme** tab and section in place of the read-only strip: GR, MRP, OMS (cash-off or free bottles), MEPD, ROI, QPS with
dates, live landing, price history, and the selling rates (list + grades). `LWBSkuPrice.section(box, skuRow)` in `sku-price.js`; the side panel of the SKU Master "₹" button is the same form.
- Reason: the old "Edit price & history" button closed Edit SKU first, and inside All Listings that also closed the frame, so no price form ever opened there.
- Values are saved per rate pack (`lwb_pack_terms_save`, unchanged, history in `lwb_pack_terms`). All SKUs of the pack are named in the section and in the question before saving.
  Only fields whose value, OMS type or dates differ are sent. Update SKU also saves typed price changes (it asks first; Cancel stops both).
- ROI blank = main ROI of Rate & Scheme (as before), 0 = no ROI on this pack. QPS 0 = none. A category MEPD scheme running today is used in the landing here too.
- List and grade rates do not move with a scheme change. "Change rates" opens the Update rate popup of `rates.html` on top.
- `LWBEmbed.touched()`: something was saved while the popup stays open, so All Listings reloads on close. Esc in a question no longer closes the form behind it (`master-popup.js`).
No SQL, no saved value changed. Test: `tests/sku-price-scheme` (real pages with a stand-in database).

## 23 December 2026 - Free bottle scheme shown in the Rate list and All Listings (Mohit, voice)
`lwb_rate_packs.free_bottle` (edited in Rate & Scheme > Landing) was only visible there and in the All Listings side panel. `LWBLandingList.freeTxt` ("3 free bottles on 28")
now shows it in the Rate list (popup, image column, two Excel columns), in the Landing & Rate box of All Listings, and `rates.html` Update rate names the number. Display only:
the landing already takes the free bottles off. Checked with the 1-11 Nov 2026 STTS file: the company paid 16.89 per free 250 ml bottle, landing uses 17.16. Test: `tests/landing-list`.
- `rates.html` > Landing > **Landing image** (`LWBLandingList.openBreakup`): tick categories, picture with Category, SKU pack, GR, MEPD, OMS, ROI, Landing (QPS column only when a pack has it).
  Figures are the Landing table's own (main ROI included, with paise); needs a saved page. Main ROI became 5 on 23 Dec: Rate list takes ROI off once in either position of the switch, and
  `gradeMg` (rates.html, listings.html) counts one ROI on a grade with the ROI button on (250ML CSD A+ 440 = +6.90).
  `party-rates.html` (`noRoi`): landing there is always before ROI, so an ROI line takes the Party ROI off once.

## 23 December 2026 — Shop Location search finds self pickup parties (Mohit)
A party whose every PO is SELF PICKUP is not in Pending, so a salesman searching its name only saw "No party matches". `lwb_party_shop_pickup()`
(`lwb_party_shop_pickup_setup.sql`, read-only) returns these parties (salesman: own only). `party-shops.html` shows them only for a search, in their own
group with the reason and "At shop" (`lwb_party_shop_save` allowed it already), plus a button when the match is in Saved shops. No change to the
pending list, counts or tasks. Test: `tests/party-shop-task`.

## 23 December 2026 - All Listings: category-wise landing rate list (Mohit, voice)
`listings.html` > **Rate list** opens `landing-list.js` (`LWBLandingList`): active packs in SKU category order, no category lines (Pack, GR, Landing), tick boxes per category,
Image (share sheet on a phone, else download) and Excel. Same page roles (Admin, Sales Head); no new table or RPC.
- Landing without ROI = `calcLanding(p,0)` (GR - MEPD - OMS / free bottle - QPS). With ROI = that minus the pack's ROI, same rule as the Rate card: own ROI, else
  Party ROI per case (Rate & Scheme) unless a "No ROI" category, else main ROI. The Landing on the page itself is without company ROI, unchanged.
- Landing in this list is in whole rupees, always rounded up after ROI is taken off (439.55 -> 440); the page, Rate card and margins keep the paise.
- The With ROI switch is Admin only (Sales Head sees landing without ROI, as in the Rate card). No landing is shown when GR, or a free bottle pack's list rate, is missing.
Test: `tests/landing-list`.

## 23 December 2026 - Out for delivery: map removed (Mohit)
PO / Sales > Out: `out-fleet.js` no longer loads Leaflet or draws a map / GPS trail. Kept: vehicle count, one card per vehicle (POs, last GPS time), Refresh GPS,
one-minute refresh, same roles (Admin, Sales Head, Godown Manager). Tapping a card lists its POs and speed. Unchanged: the small map inside a single PO
(`po-live-map.js`), Live Tracking, Vehicle GPS and GPS recording from driver phones. Test: `tests/out-fleet`.

## 23 December 2026 - Button motion: 12 animations in our colours (Mohit, reference video)
`lwb-motion.css` + `lwb-motion.js` (`LWBMotion`), loaded after `lwb-neon.css` by `erp-shell.js` and by the public pages (not Cashbook). Look only: no click is
delayed or blocked. Effects are layers drawn over the control, so page code that rewrites a button is safe. "Reduce motion" on the device turns all off.
- Website and login: liquid fill (all buttons), Order Now = split arrow (`.lm-split`), Become a Partner = text roll (`data-roll`), Contact Us leans to the mouse (`.lm-mag`).
- ERP: orange buttons are raised pills (shadow = `--lm-3d`, read by the main-button rule in `lwb-neon.css`), ripple from the touched point, sliding tab pill
  (groups in `SEG`; a new tab group: add its class there), glow on dashboard tiles (`GLOW` or `data-glow`), springing icons in the phone bottom bar and top bar.
- Working / done: a light runs round a button that is `aria-busy` or switched off and says "Saving..."; `LWBMotion.progress(btn,label)` = real count (Documents PDF,
  Excel import, share page Download all); green tick burst on `lwb-confirmed`, `alert()` / `toast` of a success, or `LWBMotion.done(btn)`. Never on a failure.
Test: `tests/button-motion`.

## 23 December 2026 - Logo colours on the whole website and ERP (Mohit)
Black / lime (and the older teal / gold left in pages) is now navy `#102947` (from the logo), neon orange `#ff6a13` and white. `lwb-neon.css` is still the
last sheet on every page and holds the tokens (`--nl-navy`, `--nl-orange`, `--nl-deep`, ...). Hard-coded colours in all pages, scripts, charts, print layouts
and the daily WhatsApp image were changed too. Orange surfaces carry navy text; orange words on white use `#b84300` (the neon shade is too light to read).
The home page and Cashbook joined (Cashbook is white unless Dark is picked); Fleet tracking opens with the light map. Table heads navy, breadcrumb slate on white.
Kept on purpose: red / green / amber status colours, the logo itself, partner brand colours, photos and truck art, WhatsApp green, the ECRS order image
(same green card as the Excel). Test: `tests/theme-colours` fails when an old theme colour comes back.

## 22 December 2026 — User Activity: who works when, outcomes and a log (Mohit)
New page `user-activity.html` (Admin menu, Reports, Module Search; Admin only, also in the database). Heatmap user x hour or day, Outcomes card
(approved / added / edited / deleted-cancelled / rejected, % against the previous period) and a log with who decided. Press a square, name or outcome
to filter the log, a line to see what changed. Dates = the top bar picker. `lwb_user_activity_setup.sql` (read-only): `lwb_user_activity_summary()` and
`lwb_user_activity_log()` read `lwb_change_log`, nothing new is recorded, so history starts on 5 Nov 2026 and is kept 400 days.
One action = all saves of one login for one PO in the same minute with the same outcome (`lwb_user_activity_base`). Left out: rows without a login, prints,
screens opened, sync, task reminders. A new table that only holds automatic data: add it to the skip list there; a friendly name: `NAME` in the page.
Not the same as Staff App Use (login / online), Team Work Report (tons, trips) or Change History (every field). Test: `tests/user-activity`.

## 22 December 2026 — PAN is a must, or a reason (Mohit, voice)
`lwb_party_pan_reason_setup.sql` (test `tests/party-pan-reason`): `party-owner.html` has a third choice **No PAN** with a reason. The
`PARTY_OWNER_PAN` task now needs owner name AND GST / PAN, or a reason (before: owner name only). `lwb_party_pan_reasons` keeps who / when; an open
row (`ended_at` NULL) = in force. Trigger `trg_lwb_party_pan_given` ends it when a PAN / GSTIN is saved anywhere. Other bill names: `lwb_tally_party_map.pan_reason`.
RPCs `lwb_party_pan_reason_set`, `_reasons_list`, `lwb_party_pan_ask_again` (Admin / Sales Head, bell `PARTY_PAN_ASK`). Run it again after a re-run of
`lwb_party_owner_pan_task_setup.sql`. PO entry was never blocked by a missing PAN; unchanged.

## 22 December 2026 — Shop location and photo when a party is made (Mohit)
`party-place.js` (`LWBPartyPlace.mount`) is one box used by the New Party dialog of `order-entry.html` and the new / edit popup of
`customer-master.html`: GPS, point on the map, Google Maps link (`/api/map-link` opens short links), shop photo, landmark, "Only picks up from our
godown" (`lwb_customer_master.pickup_only`). It is optional: `lwb_party_place_save` saves what is given and `lwb_party_shop_new_task` gives the party's
owner (salesman, else Sales Head) a one-shop task for the rest, due in 2 days. Bulk add and Excel call `lwb_party_shop_new_tasks`. Later changes from
Party Master are Admin only. A pickup-only party gets the task at its first delivery PO. A map point has no accuracy, so the salesman's one still
needs the office confirm. Files: `lwb_party_place_setup.sql`, `lwb_party_shop_task_setup.sql`. Test: `tests/party-shop-task`.

## 22 December 2026 — Tasks: board + every task opens with full details (Mohit)
On a phone Tasks opened on the people overview, where the only "Tasks" button was hidden: nothing could be opened. Now `tasks.html` opens on **Tasks**
(`task-board.js`, `LWBTaskBoard`): Board / List / Timeline, one card per piece of work however many people got it (grouped by the start of `auto_key`,
`ref_type` or `batch_id`). Every task, from any view, bell or `tasks.html?id=`, opens in one detail panel: pending number, People (under their Sales Head, team
total), Parties / Items (Pending / Done, what is missing, who saved it and when) and Task + notes (steps, photo, buttons as before).
Party numbers: `lwb_task_work(kind)` (`lwb_task_work_setup.sql`, read-only). It takes "pending" only from `lwb_party_shop_base / owner_base / mobile_base /
dup_base`, so a changed rule there is followed by itself. A new party task: add it there and to `PARTY` / `NAME` in `task-board.js`. Salesman: own parties
only. Overview is now "People" (whole row opens that person's tasks), Task list is "All rows". Test: `tests/task-work`.

## 22 December 2026 — Expiry on the return count (Mohit)
`driver-returns.html`: Count return and Return without a bill have a fifth count, Expiry (`KINDS` / `KEYS`), also on the verify cards.
`lwb_return_expiry_setup.sql` patches `lwb_return_count`, `lwb_gate_return_add` (exp_cs / exp_pcs -> line `expiry`, returns `expiry_pcs`) and both
verify functions (-> stock place EXPIRY; Damage Register lists it under Destroy, like market damage). Run it again after a re-run of
`lwb_return_verify_setup.sql` or `lwb_return_no_bill_setup.sql`. Party money unchanged. The driver's own return entry (reasons) has no Expiry.

## 22 December 2026 — Website and ERP action feedback
Shared screen styles in lwb-detail.css add press and ripple feedback, an indeterminate busy line and a brief confirmation highlight.
Draft, PO and document actions use their existing request lifecycle. PO confirmation requires the refreshed approved status.
Reduced motion and print skip the effects. No changes to submission, permissions or navigation.

## 22 December 2026 — Shop location task: Sales Head owns parties with no salesman; self pickup left out (Mohit)
`lwb_party_shop_base()`: owner = active salesman, else the Sales Head with most POs of that party, else the Sales Head of most salesmen. A party
whose every PO is SELF PICKUP (and has no pin) is left out; blank transport = Rajnigandha POs, delivered, so they stay. Trigger
`trg_lwb_party_shop_first_delivery` on orders: first non-pickup PO of such a party gives its owner a one-shop task (`lwb_party_shop_one_task`,
same `PARTY_SHOP_REDO:<party id>` key, closes by itself). A Sales Head's own save is confirmed at once, as before.

## 22 December 2026 — Send back: a wrong shop returns to the salesman as a task (Mohit)
Saved shops: **Send back** (in place of Undo) on a confirmed shop, one popup with the reason: `lwb_party_loc_send_back()` = undo + reject. Reject and
Send back both call `lwb_party_shop_redo_task()`: one task for that shop to the party's salesman (`auto_key PARTY_SHOP_REDO:<party id>`, due in
2 days) + bell with the reason. It closes by itself when the shop is saved and moves along if the party gets another salesman. The Photo button
is gone on confirmed cards for the office: press the picture. `ALTER TABLE lwb_tasks` runs only when the column is missing (it timed out behind a database copy).

## 22 December 2026 — Shop location check: only salesmen's locations (Mohit)
A driver's pin (`lwb_party_pin_by_driver(geo_by, geo_status)`: driver login, or PENDING with no name) rings no bell and is not in
`lwb_party_loc_list()` or Saved shops. The party stays in the salesman's Pending list and the salesman's location + photo replace it. Nothing is
deleted: the driver keeps using the pin until then. An office pin clears `geo_by`; Undo of an office pin keeps a name, so it stays in the check list.

## 22 December 2026 — Shop location check: one popup (Mohit)
The "are you sure" / reason dialog opened under the check popup (z-index 9998) and could not be seen. `party-loc-confirm.js`: Confirm saves at
once (Undo exists), Reject asks the reason inside the same popup, errors show in it. Undo no longer asks first. Undo button no longer cut on cards.

## 22 December 2026 — Saved shops: Undo + Done today list (Mohit)
`party-shops.html`: Pending / Done / Done today boxes and "+n today" open the matching list. **Undo** on a confirmed shop (Admin / Sales Head):
`lwb_party_loc_undo()` puts it back to PENDING (nothing deleted) and opens the check popup; Reject there removes it as before.
`lwb_party_shop_saved()` also returns `done` / `today` (same rules as the numbers).

## 22 December 2026 — Saved shops list: photo, map, who, confirmation (Mohit)
Mohit could not see where a salesman's saved shop went. It was confirmed by a Sales Head within minutes, so it had left the popup and Approvals.
`party-shops.html`: tabs **Saved shops** (Admin / Sales Head open here) and **Pending**. A card per shop: photo, saved by / at, To confirm /
Confirmed by / Rejected + reason; Check = the same popup as before, Photo + map = read-only (`LWBPartyLoc.view`). Includes shops saved by drivers.
`lwb_party_shop_saved_setup.sql` (new): `lwb_party_shop_saved()` and photo read for a salesman's own parties (`lwb_party_shop_can_see`).

## 22 December 2026 — Shop location: still blocked after the app update (Mohit)
No Allow popup came for Admin: the new app asked only salesmen, and Android drops the popup when Chrome asks through the app's background
service. Now every untracked login is asked on opening the app, and the page has an "Allow location" button (`lwb-driver-gps://location`
opens the app's visible permission screen; an old app gets the new APK instead). Salesmen had no login in the Android app at all: they use
the home screen icon, which is Chrome, so Chrome's permission counts. `ERPShell.apkBuild()` (`?apk=<build>`) tells the two apart, the page
shows the right steps and "Opened from: ..." for screenshots. New APK needed.

## 22 December 2026 — "Location is blocked" in the Android app (Mohit: solve the problem)
A salesman could not pin a shop. Cause: the app (Trusted Web Activity) declares location permission but had no location handler, and Chrome
then answers "blocked" to every page in the app, whatever the phone settings say. Fix: `ErpDelegationService` + `locationdelegation` in
`android/`; a salesman is asked for location once when the app opens. **Phones need the new APK** (luxurywristbrand.com/app.apk).
`party-shops.html`: on an error the Pin button becomes "Try again", the exact steps show (app / Chrome), and it starts again by itself when
the person comes back with location allowed. Without the update: open luxurywristbrand.com in Chrome.

## 22 December 2026 — Bank payments page: party-wise outstanding (Mohit, voice)
`bank-payments.html`: "Outstanding" card before Waiting (Sales Head and Admin; the Sales Head's page opens on it). Party list, biggest first, with
search, brand split, oldest bill days and the amount already waiting; "+ Payment" on the row, or a photo / PDF dropped on the row, opens the form
for that party. Numbers: `lwb_sales_outstanding` + `lwb_party_ledger_bal`, so they are the ledger closing as on Ledger & Outstanding (the form's
"Due" for a Sales Head was the bill list only before). No SQL change.

## 22 December 2026 — Bank payment form: no UTR, drag and drop / paste, PDF (Mohit, voice)
The UTR is often not on the screenshot and gets typed wrongly, so `bank-payments.html` does not ask for it (`lwb_payment_claims.utr` may be NULL; an
old open page that still sends one is checked as before). Double entry without a UTR: the same party + amount within a day raises `SAME_ENTRY`
at save (the page asks "second payment?" and sends `force`) and `SAME_PAYMENT` at Confirm. The check popup shows unmatched statement lines of the
same amount near the date (`stmt.by = AMOUNT`, `n` lines); the daily match then works by amount + date. Photo or PDF: drop anywhere on the popup,
Ctrl + V, or choose. A PDF's first 3 pages become one JPEG in the browser (pdf.js), so the bucket still holds JPEG only and phones show it.
A WhatsApp Web photo that the browser gives only as an address can't be read: the page says to use Copy image + Ctrl + V.

## 22 December 2026 — Shop location + photo task for salesmen; no Reached at a saved shop (Mohit, voice)
Mohit: give the sales team a task for every party with no pinned location / shop photo, so the driver need not save it (Reached) and goes
straight there. Live on 22 Dec: 294 active parties, 283 without location, 293 without photo; 71 have no active salesman.
`lwb_party_shop_task_setup.sql` (new): pending = active, not merged, not cash sale, no location or no photo. `lwb_party_shop_pending()`,
`_pending_count()`, `_save(customer, lat, lng, accuracy, photo, landmark)` (only what is missing; GPS 100 m or better, not at the godown),
`_progress()`, `_tasks_give(due)` (Admin / Sales Head button, one task per salesman, due in 7 days, `auto_key = 'PARTY_SHOP'`, closes by itself).
The file gives NO task on merge. Log `lwb_party_shop_fills`. Photo: `lwb-delivery-pod/<user>/party-<party id>/front-*.jpg` = `shop_photo2`.
Drivers may now open the shop photos of parties on their open trip (before: only their own photos).
`lwb_party_loc_confirm_setup.sql` (edited, re-runs on merge): a salesman's pin is PENDING and uses the same Sales Head / Admin popup; a driver
is not asked to save it again and never replaces it (`lwb_party_pin_by_sales`); one unread bell per person for salesmen's pins; Reject
sends the salesman `PARTY_SHOP_REDO` with the reason and the party is back in his list. Admin / Sales Head saves are confirmed at once.
Pages: `party-shops.html` (new, menu Sales, salesman phone tile, Dashboard strip, task button). `driver-trip.html`: Reached / the slide show
only when the shop still has to be saved; otherwise Deliver directly (Deliver still sends the phone location, vehicle GPS notes the arrival).
Tests: `tests/party-shop-task` (9). Screenshots (sample data): `screenshots/party-shops/` (project files).

## 22 December 2026 — Bank payment entered by the Sales Head, confirmed by Accounts / cashier (Mohit, voice)
A party pays by bank and sends the Sales Head a screenshot. He enters it on `bank-payments.html` (new; UPI or NEFT / RTGS only, never cash or
cheque; UTR + screenshot required; button "Bank payment" on Ledger & Outstanding, menu Accounts > "Bank Payments to Confirm"). It waits in
`lwb_payment_claims` (`lwb_payment_claim_setup.sql`, new): party ledger, outstanding and day book do not change until it is confirmed.
Accounts, a Cashier login, today's cashier (Sales Head with the cash box) and Admin check it: Confirm (choose the bank) runs the normal
`lwb_party_receive`, so the oldest bills are paid first and the daily statement match finds it by UTR; the usual bank check stays. Reject needs a
reason, shown to the Sales Head. Nobody checks his own entry. One UTR once (also against payments Accounts typed); same party + amount within a
day already in the ERP gives a double-entry warning. Task `PAY_CLAIM` (own cron `lwb_payment_claim_tasks`, every 10 min, so it follows the cash
box; Admin only when nobody else can check), bells `PAYMENT_CLAIM_NEW / OK / NO`. Screenshots: private bucket `lwb-pay-shots`, own folder.
Unchanged: today's cashier can still enter a bank payment directly in Party payment. Test: `tests/payment-claim` (10).

## 22 December 2026 — Mobile navigation, supplier contacts and forms
Phone layouts skip desktop zoom processing until the window reaches 1100px. ERP menus reset on resize
and the keyboard tip stays clear of mobile navigation. Supplier Master links phone and email in the existing
contact column. Users, Punch Login, Documents and Target Report controls fit narrow screens. Careers and Order use the local fonts. Home and Careers
menus dismiss on Escape or outside click. Login flags invalid identifiers inline. Order can retry the catalog
and retains the original OTP and order endpoints. Web order tests load the verification migrations in PGlite.
No production database, pricing or role changes.

## 21 December 2026 — Load the vehicle now, pick the driver later (Mohit, voice)
More vehicles than drivers (~5): the Godown Manager loads an empty vehicle while drivers are out; a returning driver takes it. Driver and
vehicle are not a pair: any free driver, any vehicle, every trip. `lwb_driver_later_setup.sql` (new): `lwb_load_set_driver(ids, name, mobile)`
(Admin / Sales Head / Transport / Godown Manager; POs of one vehicle, before Out for delivery; driver must be FREE = `lwb_load_open` by mobile
is empty, ignoring his own in-loading POs on this vehicle; Admin Allow once counts; non-Admin only fills a blank driver once loading is confirmed;
also writes the trip's driver), `lwb_load_driver_choices()` (Employee Master Driver + Driver logins, FREE / LOADING / OUT + reason),
`lwb_driver_pending_list(ids)` (Gate Pass: the gate board shows the transporter when there is no driver), and trigger
`trg_lwb_driver_later_out_guard` on `lwb_po_out_delivery` (no Out for delivery while the PO's vehicle has no driver; Self Pickup /
Direct / quick slip exempt; covers Gate, Admin Out for delivery and Rajnigandha direct out). `lwb_loading_close_rule_setup.sql` and
`lwb_transport_change_lock_setup.sql` (edited, re-run on merge): both guards let the session flag `lwb.driver_later` = order id through
(only set by `lwb_load_set_driver`; the lock still refuses vehicle / Godown Manager changes in that write). Pages: `driver-later.js` (new:
badge + Pick driver popup), Transport Allocation "Driver: assign later" tick (driver fields off; Rajnigandha save says it needs the driver now),
Driver pending badge + Pick driver on the Assigned tab, Loading rows and the Gate Pass vehicle card (Out for delivery hidden until picked),
Trips cards / shutter details via `ctx.driverPending`. The busy rule is unchanged: with no driver only the vehicle is checked; a driver out
blocks only that driver. Live check before the PR: 0 POs in 60 days had a vehicle with a blank driver. Test: `tests/driver-later` (6).
Cache key `?v=2112dl`.
## 22 December 2026 — Akhand Anand Bank RTGS / NEFT form: saved details, amount + cheque no., Print (Mohit)
Mohit sent the bank's paper RTGS form: make it a document in the ERP; fixed details typed once, then only amount and
cheque number, and a Print option. `rtgs-form.html` (new, Admin + Accounts, menu Accounts > "RTGS Form (Akhand Anand)",
also a 🏦 button on `documents.html`). `rtgs-form.js` (`LWBRtgs`: Indian amount in words, the A4 sheet HTML) +
`rtgs-form.css` redraw the bank form (header, boxes 14 / 6 / 10 / 17 / 11 / date 8, note box, signatures, receipt slip)
and fill it; `assets/akhand-anand-bank-logo.png` is cut from the scan. Print hides everything but `#printArea`
(A4, no margins). RTGS / NEFT picked from the amount (NEFT below ₹2,00,000) unless changed by hand; bank charges optional.
"Our account" (branch, name, account no., phone) and "Pay to" parties are saved in Supabase; every print is logged
with a copy of the details so 🖨 in "Printed forms" prints the same form again. "Blank form" prints an empty copy.
`lwb_rtgs_form_setup.sql` (new): `lwb_rtgs_account` (one row), `lwb_rtgs_party`, `lwb_rtgs_print`; RPCs
`lwb_rtgs_list()`, `lwb_rtgs_save(p)`, `lwb_rtgs_remove(id)`, `lwb_rtgs_print(p)`; Admin / Accounts / logins given
rtgs-form.html. Nothing moves money or touches ledgers / Tally. Test: `tests/rtgs-form` (5). Screenshots:
`screenshots/rtgs-form/` (project files).

## 21 December 2026 — Fleet tracking on Google Maps
GPS Vehicles (vehicle-gps.html) and the Fleet map link in Transport Allocation use the existing real-role gate.
Native Google Maps only on this page, including day routes. The browser key still comes from the authenticated GPS response.
fleet-google.js handles markers, history, traffic and manual Directions estimates for pinned parties. Estimates expire after
five minutes. Fleet Master and lwb_fleet_board supply ownership, truck art and loading state. Missing GPS never creates a
position. No role, database, driver app or credential changes.

## 21 December 2026 — Delivered POs no longer block the driver's next loading; Allow once in the Transport popup (Mohit)
Mohit (screenshot): Transport for LXY-01417 with DIVYESH RATHOD failed: "LXY-01398 S R TRADERS (payment not entered)". Live: LXY-01398 is
DELIVERED, no payment; 2 POs in all were held only by payment. Cause: since the driver trip went to Reached + Deliver only (payment / returns
on hold, `COLLECT_ON=false`), drivers cannot enter a payment, so every delivered PO stayed "not closed". `lwb_loading_close_rule_setup.sql`
(edited, re-runs on merge): new `lwb_load_rule.need_payment` (default false). `lwb_load_open_all` counts a missing / sent-back payment only
when it is true; so a PO is closed once the delivery is entered. Block text and driver task now say "press Deliver on the Driver Trip page"
(task opens `driver-trip.html`); with need_payment = true the old wording / page come back. The block names the earlier PO's own vehicle
(here GJ05CY3712): the rule matches the same driver mobile OR the same vehicle, unchanged. `warehouse-orders.html` Transport popup: on a
block, Admin gets a reason box + "Allow once & submit" (`lwb_load_rule_allow`, then Submit again); others see "Ask Admin to press Allow
once…". Hints in `loading-dispatch.html` / `transport-allocation.html` updated. Test: `tests/loading-close-rule` (+1). Screenshots:
`screenshots/load-block-allow/`.

## 21 December 2026 — Shop location saved by a driver: Sales Head / Admin confirm it (Mohit, voice)
Mohit: when a driver presses 📍 Reached at a party with no location, Sales Head and Admin must get a popup like the new-party check
("location captured by the driver, please confirm") with map pin, photo, landmark, driver and time, Confirm or Reject. Until confirmed
the location is not correct: drivers are asked again at every visit and each capture replaces the waiting one. Old driver pins too.
`lwb_party_loc_confirm_setup.sql` (new): `lwb_customer_master.geo_status` PENDING / CONFIRMED (+ geo_by, geo_acc, geo_order_id,
geo_ok_by, geo_ok_at). Trigger `trg_lwb_party_geo_status`: a pin set by a driver or the system = PENDING, by the office = CONFIRMED,
removed = NULL. Trigger `trg_lwb_party_geo_bell`: a new / replaced PENDING pin rings Admin + every Sales Head (`PARTY_LOC_CHECK`,
ref_id = party id; the older unread one is marked read). `lwb_driver_reached` (live body + this): a PENDING pin is replaced by every
new fix ≤ 150 m; far-from-pin check only for confirmed pins. `lwb_dtrip_shop_save`: while PENDING the new photo / landmark replaces
the old. `lwb_dtrip_loc_todo()` (driver: open-trip orders whose party has no pin or a PENDING one). `lwb_party_loc_list()` /
`lwb_party_loc_decide(id, ok, note)` (Admin / Sales Head): Confirm = CONFIRMED (permanent); Reject = pin, both shop photos and the
landmark cleared, so the next driver captures again. `lwb_party_pins()` also returns geo_status. Backfill (once, rows with no status):
last pin log DRIVER / SYSTEM, or (no log) a pinning Reached or a delivery report within 2 min of the pin = PENDING; else CONFIRMED.
Live on 21 Dec: 6 PENDING (Hanuman Traders, Shree Jagdish Trader, Dev Narayan, R J Traders, Rudra Traders, Devnarayan Colddrinks), 4
CONFIRMED; no bells for these, they show in the popup / Approvals.
`party-loc-confirm.js` (new, loaded by `erp-shell.js` for Admin / Sales Head, `LWBPartyLoc`): popup "📍 Shop location to confirm"
one party at a time (‹ › to move), Leaflet map with the pin and GPS circle, shop board / front photos (signed URLs), landmark, saved
by + PO, time, accuracy, distance from godown; buttons Maps · Later · ✗ Reject (reason optional) · ✓ Confirm. Opens once per login
while any waits ("Later" hides those until next login), checks every 2 min for new ones. `approvals.js`: section 📍 "Shop location
check" (Map & photo · Confirm (bulk) · Reject). Bell label + route (`approvals.html#partyloc`) in `erp-operations-notifications.js`.
`driver-trip.html`: "Register shop" sheet opens on every visit while the pin waits ("Shop location not confirmed yet"); Party
locations sheet shows an "Unconfirmed" tag. Test: `tests/party-loc-confirm` (10 tests).

## 21 December 2026 — Driver trip: driver picks the next party; only Reached + Deliver (Mohit, voice)
Mohit: stops showed KANAIYA first but RUDRA had to go first; "give a selection, then Reached, then Deliver; put payment / return on hold".
`driver-trip.html` only. After the gate OTP, when 2+ parties are left and none is chosen, the page shows **Which party next?** with a
Select button per party. The chosen party becomes the big card (Navigate · Call · Reached · Deliver); the others are listed with
**Go here** to switch. The choice is kept on the phone per trip (`localStorage lwb_dtrip_pick_<trip id>`), cleared when that party is
delivered, so the driver picks again. Map line, drive mode bar, voice and in-app route follow the chosen party (`nextIx()`); the office
Live Trips view keeps the stop-number order. **✓ Deliver** is now one tap + confirm on this page: `lwb_driver_submit_delivery`
DELIVERED with no photo / payment (POD optional since `lwb_driver_pod_optional.sql`); if Reached was not pressed, the phone location is
sent to `lwb_driver_reached` first so a new shop still gets its pin. **On hold** (`COLLECT_ON=false` at the top of the script):
cash in vehicle card, Payment / Return button on delivered orders, payment / return words in hints. Nothing deleted: driver-delivery,
driver-collections and driver-returns pages, SQL and data are unchanged; set `COLLECT_ON=true` to bring them back. No SQL.

## 21 December 2026 — Mark Delivered not stopped by the busy-vehicle rule (Mohit)
Bulk Mark Delivered on 9 Assigned Rajnigandha POs (DIKEN SOLIYA / GJ05DT4014) failed: "Close the earlier delivery first … LXY-01416 not closed". `lwb_admin_mark_order` wrote the loading time on Transport before setting status `loaded`, so `lwb_load_close_guard` saw a new loading on a busy vehicle. `lwb_admin_mark_load_deliver_setup.sql` (edited, re-runs on merge; the apply workflow re-patches the admin PO filter after): status first, then loading times, so the guard sees "not a new loading". `warehouse-orders.html` `saveBulkMark`: oldest PO first; errors grouped by reason, one short line each ("LXY-01393, LXY-01383: Close the earlier delivery first. DIKEN SOLIYA / GJ05DT4014 has 1 PO not closed: …"). Test: `tests/admin-mark-order` (+1, fails on the old order).

## 21 December 2026 — Rajnigandha: PO → Admin approval → Transport → Out for delivery (Mohit, voice)
Cause of "transport entered twice": a Rajnigandha PO was a quick slip; driver + vehicle typed on the PO form were saved only in `lwb_quick_slips`, while PO / Sales Transport column, Vehicle Report and Mark Delivered read `dispatch_assignments`, so staff gave the same driver / vehicle again in 🚚 Transport (live: 206 slips in 30 days, 10 re-entered by hand). New flow per Mohit: `lwb_rajni_direct_out_setup.sql` adds `lwb_companies.direct_out` (ON for RAJNIGANDHA). `order-entry.html`: a direct_out brand makes no slip (normal PO, Transport compulsory, goes to Approval Pending); a PO mixing it with another brand is refused ("one order per brand"). Trigger `lwb_direct_out_go` (orders, AFTER UPDATE OF status): when a direct_out PO (every SKU that brand) reaches `transport_allocated` with a vehicle on Transport, loaded qty = approved qty, status `loaded`, loading start / end = now (stock out) and a `lwb_po_out_delivery` row (by "<name> · with Transport (Rajnigandha)"). `lwb_orders_step_role_guard` redefined here with one extra rule (session flag `lwb.direct_out` = that PO) so the Sales Head's Transport save can do it; the rest of the guard is as in `lwb_po_step_roles_setup.sql` (not re-run: its `lwb_po_delivered` differs from live). Godown Manager gets no `LOADING_ASSIGNMENT_DISPATCH` bell for these POs; `lwb_quick_slips` refuses a new slip for a direct_out brand. Bill can come after delivery: `lwb_task_rg_bill_sync()` (cron every 10 min) opens / refreshes the Accounts task "🧾 Rajnigandha bills to make" from 21:00 IST (one step per PO, oldest first, 60 max); a PO leaves when its Tally bill is saved; done by itself at 0. One vehicle, 5–10 parties: tick the POs → Transport together (one trip; same trip never blocks itself on the busy-vehicle rule). Old slips and POs already in Assigned / Loading stay on the old steps. `warehouse-orders.html`: Transport save message says it went straight to Out for delivery. Test: `tests/rajni-direct-out` (8 tests).

## 21 December 2026 — PO / Sales list compact: 7–8 POs per screen (Mohit)
Mohit: "only 2–3 orders show on one page, make it 6–7, a bit compact". `po-list-cards.css` (new block at the end, CSS only):
from 1181px wide each PO card is a two-line grid row (~60–68px instead of ~120–160px): line 1 = ☐ PO no + tags · party · salesman ·
Qty · amount · transport / driver box · buttons; line 2 = date · where-now chip + age + Out / Bill tags + step bar · KG · party due.
Captions over values are gone (Qty keeps a small one); party / salesman are one line with ellipsis (full name in the Dial Book
tooltip / on hover); Qty keeps its filled-% chip under it and KG moves under the salesman; buttons are icon-only except Transport, in one row
in the middle. The "-" over a driver box is hidden (all sizes). Phone (≤760px): same card, less padding, 34px icon buttons with
Transport pushed right (no more cut-off Transport button). 761–1180px is unchanged. Cache: `po-list-cards.css?v=20261221cl`.

## 21 December 2026 — English only: no Hindi in the app (Mohit)
Mohit: "no Hindi word anywhere in the project, professional English". Every visible Hindi / Hinglish text is now English:
Transport Allocation (trip suggestions), Driver Trip (turn banner + spoken directions, now `en-IN` voice), Dial Book (whole page +
`dial-book.js` popups, call results, PC call help, vehicle + driver popup), System Test page and its robot (`tests/system/run.mjs`
titles / reasons), location-blocked help (`live-location.js`), Gate duty and Payment Hide hints, Live Tracking, Accounts
("Tijori" -> "Safe", "Godown pe rakha" -> "Kept at the godown"), Direct Vehicle ("Account closed"), Gmail sync error.
The driver WhatsApp location message is English. What's new panel: English only, the EN / हिंदी toggle and every `hi` block are
gone; `tests/whats-new` now fails an entry with Hindi (CLAUDE.md updated).
`lwb_english_only_setup.sql` (new): godown address back to English, Hindi part dropped from 5 old auto tasks, "Safe" in the night
cash WhatsApp / bells / notes, English "Location off" and "Approval request" bells (latest function bodies, text only).
Kept on purpose: Hindi words the app *reads* (search aliases like "लेजर", WhatsApp bot commands like "ऑर्डर") and the customer
WhatsApp order bot's English / हिंदी / ગુજરાતી choice (English is the default). Old SQL files are not edited (they would re-run).

## Fleet artwork · 21 December 2026
Transport and Loading share one WebP sheet. Model and body type pick the vehicle. Ownership sets the LUXURY or TRANSPORT decal. Only Eicher uses an open pallet deck. Trip status and weight are separate from the illustration. Forklifts have no planning controls.

## 21 December 2026 — Trips tab: Own vs Third-party (rent), each vehicle by Body Type (Mohit, voice)
`lwb_fleet_board.sql` (edited, re-runs on merge): new `lwb_vehicles.body_type` (FORKLIFT / TWO_WHEELER / THREE_WHEELER / PICKUP / EICHER / TRUCK), blank ones guessed once from the model name (Vehicle Type); `lwb_fleet_board()` fleet rows now also return `own` (ownership <> TRANSPORTER), `type` and `model`. On 21 Dec only GJ05MX0278 ("Other") could not be guessed. `fleet-master.html`: Body Type field (form, list tag, Excel column); Ownership "Transporter" shown as "Third-party (rent)" (value still TRANSPORTER). `fleet-board.js/css` (Trips tab): top tiles Own vehicle use % (own score), Third-party share % (rent tonnes ÷ all tonnes today), Fleet score, trips, completed, load; sections Own vehicles / Third-party (rent) / Forklifts (godown use, not counted); each card drawn in its body shape (unknown = pickup + "Body type missing"). Orange warning when third-party trips exist today while an own vehicle (capacity set, not forklift, no trip in hand, < 3 trips) is free. `transport-allocation.html` popup: same warning (not blocking) when a third-party / porter vehicle is typed while an own vehicle is free (`LWBFleet.ownFree()`). Cache key `?v=2112e`.
## 21 December 2026 — Transport Allocation: order list side panel + compact top (Mohit, voice)
`transport-allocation.html`: from 1280px wide the page is two columns (`.taSplit`): Trips / Shutters board on the left, the order list (search, tabs, table) on the right in a sticky column that scrolls on its own; 1280–1699px hides Date, Sales person and Qty columns there so the table fits without turning into cards. Phones and smaller screens stay stacked. Compact top: breadcrumb row hidden on this page, page name injected next to the LWB logo (`.taTopName`), the real `<h1>` kept for screen readers only, the three counts become chips in one row with the shell's brand picker (moved from the breadcrumb) and Refresh Orders. `fleet-board.js` / `.css` (also Loading): tabs, "x/5 front free", older-PO (now a ⚠ chip with a drop-down list) and the refresh time share one header row (`.fbHead`). No data / RPC change.

## 21 December 2026 — Fit to page: full screen width everywhere (Mohit, voice)
Pages sat in a centred box with empty sides on laptops / big monitors. Removed the width caps: `lwb-corporate.css` (`.erp-main>main` 1440px → none, also `.container/.wrap/.page`), `erp-shell.css` (`erp-compact` main 1440px → none), `fleet-board.css` (Transport > Trips fleet board 940/1180px centred → full width), and `erp-fit.js` now applies `max-width:none` to page bodies at every screen width (was only ≥1100px). Pages with their own `main{max-width:1200-1450px}` (credit-note, customer-master, driver-collections/delivery/returns, goods-inward, loading-dispatch, opening-stock, order-entry, payment-collection, sales-return, sku-master, supplier-master, transport-allocation, warehouse-orders, party-ledger, accounts-invoice) are covered by that rule. Left as is on purpose: popups, small settings cards (pay-hide, order-history-days, fleet-master km tables), dashboard search bar, login box and the public home / careers pages.
## 21 December 2026 — Shutters tab drawn as the godown (Mohit, voice)
`fleet-board.js` / `fleet-board.css` (Transport Allocation and Loading > Shutters): the flat A–E boxes are replaced by an SVG godown seen from inside, styled from Mohit's site photos (dark ribbed steel wall, grey roller box with a red GATE letter, paver floor). Each shutter is a roller door: closed when Free (green lamp) or Check (red lamp, crossed tape for an older open PO); rolled up with the truck's rear backed in when busy, plate's last 4 digits on the truck, full plate under it (hidden on phone). Loading = rear doors open with cartons and a blinking gold lamp (animation only for real Loading, off for reduced motion); Ready = doors shut with a teal tick; two plates at one shutter = Conflict (red). Rajnigandha shed on the right of the godown, loading yard below with every waiting vehicle as a tappable truck (selects it in the existing Waiting dropdown) and the Main Gate beside it. Under each shutter: status pill, a Yard → Loading → Ready bar, plate, PO count and kg ("kg ?" if a PO has no weight). Tapping a shutter fills the dark detail bar with shutter, status, plate, PO, kg and trip. Shutter tap, details and Start loading via `ctx.open` unchanged. Same `lwb_fleet_board` data; no SQL change. Cache key `?v=2112c`.

## 21 December 2026 — All vehicles on the Trips tab (Mohit, voice)
`fleet-board.js` / `fleet-board.css` (Transport Allocation > Trips): above the existing single-vehicle truck, every active Fleet Master vehicle now gets a card with a mini truck split in 3 trip bays (each filled to that trip's kg / capacity, coloured by state), trips used / 3, trips done, tonnes assigned of 3 × capacity and a day score %. Score = sum of each of today's trips' kg (capped at capacity) ÷ (3 × capacity). Top row: Fleet score, vehicles, trips / target, completed, vehicles with no trip, load / day target. Weight missing (a PO with no kg) is flagged and the trip bay shows "?"; missing capacity shows no %. Tapping a card selects it for the existing detail and Assign vehicle. Data is the same read-only `lwb_fleet_board` snapshot; no SQL change. Target 3 trips is a constant (`TARGET`) as there is no per-vehicle trips field yet.

## 21 December 2026 — Link rate pack from All Listings (Mohit)
`listings.html`: a SKU with no rate pack shows an orange "Link rate pack" box in Landing & Rate. Tapping it (or the "No rate pack" tag, the link icon in Additional Info, the side panel button or ⋮ → Link / Change rate pack) opens a small box listing active packs with list rate and landing. The single clear match from `pack-match.js` (same rule as Rate & Scheme auto-link) is ticked and shown first, then packs of the same size. Save calls `lwb_link_rate_skus` (same RPC and Admin / Sales Head check as Rate & Scheme → SKU Link), then the list reloads. A linked SKU can change or remove its pack from ⋮. "+ New pack" opens Rate & Scheme. No SQL change.

## 21 December 2026 — Busy vehicle: no new loading until delivery (Mohit, voice)
`lwb_loading_close_rule_setup.sql` (edited, re-runs on merge): besides POs out of the godown without delivery / payment, a PO **in loading** (status loading / loaded / invoiced, not out at the gate, trip not started, no delivery entry) now makes its vehicle and driver busy too (`lwb_load_busy_all`, need `LOADING`). Same trigger refuses another trip's PO on Transport Assignment and Start / Confirm loading. Same trip, Self Pickup, Direct Vehicle, quick slips and POs before `count_from` never count. Driver tasks unchanged (they still read `lwb_load_open_all`). New `lwb_load_busy_list()` feeds the pages: Transport Allocation marks busy vehicles in the vehicle list, checks as soon as the vehicle / mobile is filled and keeps Save off (Admin keeps Allow once); Loading shows a "Vehicle busy" badge and the reason. Live on 21 Dec: GJ07TU7996 had trips 539 and 543 both loaded, neither out. Test: `tests/loading-close-rule` (5 tests).

## 21 December 2026 — Delivery map tiles
The Out for delivery fleet view uses the same OpenStreetMap layer as Live Tracking. The previous provider returned a key-required image with HTTP 200.

## 21 December 2026 — Dispatch overview
Transport and Loading share fleet-board.js and a read-only lwb_fleet_board snapshot. Three rounds are a planning target. Legacy rows without trip IDs suppress the balance. Shutters A–E and right-side Rajnigandha are separate from the gate. Existing forms still save assignments and loads.
PO / Sales → Out for delivery uses out-fleet.js, the filtered list before pagination, active fleet and /api/gps. Only Admin, Sales Head and Godown Manager see this map. Unmatched vehicles are listed separately. The existing individual PO map remains available.

**Checkpoint:** 21 October 2026 (Asia/Kolkata)
**Purpose:** Continue the same ERP project from a new ChatGPT conversation without restarting or losing the agreed requirements.
**Status:** Active development / verification. Do not assume all modules are completed or fully tested.



## "No internet" strip with Check again (21 Dec 2026, Mohit) — UX pattern 20, first slice
- New `erp-net.js`, loaded by `erp-shell.js` on every ERP page (`cashbook.html` loads it directly). It wraps `window.fetch` for
  `*.supabase.co` only: a network failure (not an AbortError) or the browser going offline shows a red strip under the top bar
  ("No internet" + "Check again"); a 502/503/504 answer shows an amber "server busy" strip.
- While shown it checks `/auth/v1/health` every 10 s, on `online` and on the button. When the connection works it turns green
  ("Back online — press Save again") for 6 s. Page content moves down by the strip's real height.
- Never reloads the page and never retries a save by itself, so typed forms stay and nothing is saved twice. No SQL, RPC,
  permission or business-logic change. `LWBNet.state()` / `LWBNet.check()` for page code.
- Test: `cd tests/erp-net && npm install && node --test` (Playwright, file:// fixture). Screenshots: project files
  `screenshots/net-strip/`.

## Website and ERP speed pass (20 Dec 2026) · based on bbe2c74
- Home uses the actual banner slot for image selection. The gallery plays only in view, with a still image for reduced motion. Login prepares slides one at a time after load. The first photo stays in the page.
- Both pages use the Latin variable WOFF2 files from @fontsource-variable/montserrat and @fontsource-variable/cormorant-garamond 5.3.1, with OFL notices in assets/fonts. Deploy the binary files with the HTML. Other scripts on login, including authentication, keep their original order.
- Warehouse PO filters read controls once per pass. Money and date formatters are reused. erp-date.js keeps Asia/Kolkata. Only display configuration is shared. No transaction data is cached.
- Driver Collections and Returns, including Count to verify, render 24 cards per batch. Show more appends the next batch. In-page search covers every loaded row. Native Find and print see only the cards already shown. A filter or refresh starts at the first batch. No change to RPC pagination or signing, permissions, SQL or the APK.
- Verification from tests/driver-office-ui with Playwright and its Chromium installed: BASE_REF=bbe2c74 node --test driver-office-ui.test.mjs. The tab test now waits for the 150 ms Dial Book scan and the Show all check waits for table layout. Two expected snapshots were recorded against the unchanged bbe2c74 checkout. The long-list test covers 49 cards and tab switching during search.
- For a repeat comparison use a fresh Chromium profile, 390 × 844, DPR 2, CPU slowdown 4, 150 ms latency and 1.6 Mbps download. Compare median of three runs. Check home, login, reduced motion, photo viewer, slides and no offscreen video request. Recheck actual staff devices after release. No monitoring service or automatic schedule added.

## Driver office pages: shared display helpers (20 Dec 2026, Mohit) — first refactor slice
- New `driver-office-ui.js` (`LWBDriverUI.fmt / when / node / message`), loaded before the page script of `driver-collections.html`
  and `driver-returns.html`; their identical inline copies removed. No change to roles, RPCs, money math, labels or layout.
- If the file fails to load, the page shows a reload message, turns its controls off and does not start the database client.
- Tests: `tests/driver-office-ui` (fake Supabase; 41 before/after scenarios at 390 and 1366 px, helper edge values, missing file,
  rollback). Notes: `README_DRIVER_OFFICE_UI.md`.

## App and website detailing (19 Dec 2026)

- Screen-only teal and gold card, input, focus, and navigation styling in lwb-detail.css. ERP pages import it through erp-shell.css. Standalone pages link it directly and the offline page keeps a local shadow rule.
- No changes to business logic, user roles, database, or print styles. Review with sample data at 390 and 1366 px.

## Security checklist part 2: per-IP limits, CAPTCHA, attendance sync key, sign-up off (19 Dec 2026, Mohit)
- Mohit sent a "19 security holes" checklist; results in project files `security-audit/CHECKLIST-19-2026-12-19.md` (private). Same PR as the 18 Dec fixes below.
- `lwb_security_ip_limits.sql`: `lwb_ip_hits` + `lwb_ip_hit_ok(bucket, ip, max, seconds)` (server key only) used by `lwb-web-order-otp` (10/h per IP), `lwb-forgot-password-wa` (send 10/h, reset 20/h), `lwb-mpin-login` (20 per 15 min). `lwb_login_email` also blocks 30 wrong tries per IP in 15 min (`lwb_login_ip_attempts`; IP from `request.headers` cf-connecting-ip / x-forwarded-for; no IP = old per-mobile rule only). Test: `tests/ip-limits` (PGlite, 7 tests).
- CAPTCHA = Cloudflare Turnstile widget "LWB public forms" (site key in `lwb-captcha.js`; domains luxurywristbrand.com + luxury-wrist-brand.pages.dev). order.html Verify and login.html Forgot password > Send Code send `captcha`; the Edge Functions check it with the secret in `lwb_security_config.turnstile_secret` (empty = not checked; filled by Claude after merge, never in GitHub). CSP report-only allows challenges.cloudflare.com.
- `lwb-pagarguru-sync`: employees / attendance / punch only from the pg_cron jobs (header `x-lwb-cron` = `lwb_security_config.cron_secret`, read at run time; the SQL adds it to the 4 jobs) or an active Admin / Accounts login. Internal error text no longer sent to the browser here and in `lwb-mpin-login`, `lwb-view-as`, `lwb-forgot-password-wa`.
- Every Edge Function now pins `supabase-js@2.118.0`. `auth-hardening.yml` also sets `disable_signup: true` (staff logins come from users.html SQL, not sign-up).

## Security audit fixes: switched-off login, own-site libraries, CSP report-only (18 Dec 2026, Mohit)
- Mohit shared a "Pre-Launch Security Audit" PDF checklist; full findings are in project files `security-audit/AUDIT-2026-12-18.md` (kept out of this public repo). He chose: High + code-side Medium.
- `lwb_security_active_staff_only.sql`: RESTRICTIVE policy `lwb_active_staff_only` (only `lwb_active_role()` not null) on orders, order_items, tax_invoices, dispatch_assignments, order_audit_log, sku_master, lwb_rate_slab_roi, lwb_sales_settings, lwb_sku_alias (they still had `USING (true)` for every signed-in user and no active check). Trigger `zz_lwb_user_active_login_sync` on user_profiles: switch off = `auth.users.banned_until = infinity` + delete `auth.sessions`; switch on = ban lifted. Test: `tests/active-staff-only` (PGlite, 5 tests).
- PDF / QR libraries now come from our own `/vendor/` (same versions, from npm): pdf-lib 1.17.1, fontkit 1.1.1, qrcode-generator 1.4.4, pdf.js 3.11.174 (+ `isEvalSupported:false`, CVE-2024-4367). No cdnjs script left.
- SheetJS: every page now loads `/vendor/xlsx-0.20.3.full.min.js` (from cdn.sheetjs.com, the only official source; 0.18.5 had CVE-2023-30533 / CVE-2024-22363). `vendor/xlsx-0.18.5.cashbook.js` removed; no jsdelivr script left.
- `_headers`: `Content-Security-Policy-Report-Only` (nothing blocked; console warnings only). Switch to enforcing after watching the console.
- Still open (owner): repo is public and the whole repo is served by Pages; Supabase "Allow new users to sign up" to be confirmed OFF.

## Accounts: bill amount mismatch popup + daily ledger tie-out for returns (19 Dec 2026, Mohit)

- `lwb_acc_mismatch_tieout_setup.sql`:
  - **Popup:** a trigger on `lwb_bill_mismatches` (Accounts saved a Tally bill short / extra vs the PO) adds a `BILL_AMOUNT_MISMATCH` bell row for Admin + Sales Heads, the same people as `BILL_TYPE_MISMATCH`. The bell row gives the popup and sound. There were 56 such bills in the last 30 days, with no popup before.
  - **Tally CN on a new return:** `lwb_party_returns.tally_cn` holds the Tally credit note no. or `REFUND`. `lwb_party_return_tally_cn(id,no)` saves it and `lwb_party_return_cn_marks()` lists it. In Accounts › Returns, a "New return" row shows "⚠ Tally CN?", or "✓ Tally CN …" once written.
  - **LEDGER_TIEOUT task** (10-minute job): a new return older than 2 days with no Tally CN or refund written. There were 25 on 19 Dec (₹62,819). The task goes to Accounts (Admin when there is none) and closes by itself.
  - `lwb_task_auto_sync` is redefined with 6 parts. This file must be the last one to define it.
  - Not done: the "party in advance after a return" check. `lwb_party_ledger_b()` returns rows only for a login, not for the job.
- `erp-operations-notifications.js`: label and route for `BILL_AMOUNT_MISMATCH`.
- Test: `tests/bank-statement/acc-tieout.test.mjs`.

## Accounts: module steps + late Task (19 Dec 2026, Mohit: "every module like PO steps, a Task when late")

- `acc-hub.js` `steps()`: module pages show a step strip with counts. Each step opens its tab.
  - Bills: ① to make (with the late count) → ② made, to verify → ③ verified.
  - Cheques: ① in hand → ② deposited → ③ cleared / bounced.
  - Counts come from `party-billing.html` (`makeLate` = loaded before yesterday) and `accounts-dashboard.html` (`chqHand / chqDep / chqLateH / chqLateD`).
- `lwb_acc_late_task_setup.sql`: `lwb_task_acc_late_sync()` runs in the 10-minute task job. `lwb_task_auto_sync` is redefined with all 5 parts, so run this file after the purchase-check and ECRS files.
  - BILL_LATE: a PO loaded more than 24 hours ago with no Tally bill.
  - CHQ_LATE: a cheque in hand 2+ days after its date, or deposited 3+ days ago and not cleared.
  - One task per active Accounts user (Admin when there is none). Each PO or cheque is a step. The task closes by itself when nothing is left.
  - The bank tasks (upload, suspense, not found, bank check) already existed.
  - Live on 19 Dec: 19 POs fit BILL_LATE.
- Test: `tests/bank-statement/acc-late-task.test.mjs`.
- Next: mismatch popups for Admin and Sales Head, and the daily ledger tie-out (a return with no credit note or refund).
## Document scan, upload progress sheet, smaller photos (19 Dec 2026, Mohit)
Mohit worried uploads would fill storage and asked about an office PC file server. Checked live: ~153 MB in Storage, Pro plan
has 100 GB, full use of every upload type estimated at ~25 GB / year (about 4 years; then ~$0.021 / GB / month). Advice: stay
on Supabase, no PC server. The daily backup (`daily-backup.yml`) already copies all files to Google Drive every Sunday.
- `erp-docs.js`: photo slots (`img`: loading, vehicle, damage) are resized to 1280px at JPEG 75 % (was 1600px / 82 %, ~40 % less
  space). Bills / `doc` slots stay 2200px, ID cards 1600px.
- Upload progress sheet (like Mohit's sample video): uploads go through XMLHttpRequest to the Storage REST API (progress
  events; falls back to supabase-js). One card for the page: files · MB, cloud that fills blue, a row per file (thumbnail,
  "32 KB of 55 KB", %, ✕ cancel, green ✓), pill bar "Uploading 1 of 3 · 33%", then green cloud + Done.
- `erp-scan.js` (new, loaded only when 📑 Scan is tapped; `?v=` in `SCAN_JS`): photo -> page edges found (Otsu + biggest bright
  blob) -> drag 4 corners / turn -> straightened (perspective warp) -> look Document (grey, paper white) / Colour / Original ->
  + Page -> Save: 1 page = JPG, 2+ pages = one PDF (own small PDF writer). 📑 Scan replaces the plain camera button in every
  non-photo box (bills, LR, ID cards; also the compact Goods Inward row and the simple purchase-bill boxes).
- Tests: `tests/scan` (edges, warp, clean page, PDF offsets). Screenshots: project files `screenshots/doc-scan-upload/`.

## Accounts Home + one page per module (19 Dec 2026, Mohit: "like a banking app", English, no bank balance)

- `accounts-dashboard.html` with no `?tab=` (and a bare `party-billing.html`, the menu "Accounts") opens the **Home** (tab `home`, `renderHome()`):
  - Hero: money that came in / went out of all banks for the top-bar days, cash in hand and who holds it (handover / tijori).
  - Bank cards: in / out per bank, with no balance. The figures come from the uploaded statement (`lwb_acc_pipeline` banks `p_in/p_out/p_nin/p_nout`); a bank with no statement for those days shows its ERP entries instead. There is also a Cheques card and a "No bank chosen" card.
  - Module tiles (`MODS` in `acc-hub.js`): Bills, Party, Bank & CDM, Cheques, Day book, Cash handover, Staff & Vehicles, GST & Settings. A role sees only the tiles it has tabs for.
  - To do: statements to upload or that are old, bank lines with no ERP entry, bills to make, PO changes, day close, late GST.
- Module page = `?m=<module>` or any `?tab=` of it. The tab row shows only that module's tabs and starts with "‹ Accounts" (back to Home). Old `?tab=` links still work.
- `lwb_acc_pipeline_setup.sql` gains the per-day statement sums. Tests: `tests/bank-statement/acc-pipeline.test.mjs` (4).
- Next steps: per-module steps with a Task when late and mismatch popups, then the daily ledger tie-out.

## ONE Accounts: no Tally / Cashier / Party views (19 Dec 2026, Mohit)
Mohit: "account एक ही रहना चाहिए", only some functions for the Cashier; no Tally / Cashier / Party modes. Nothing deleted.
- `acc-hub.js` `merge(vs)`: `mount()` merges the views of `viewsFor(role, canParty)` into one view `acc` (hash `#acc`;
  old `#tally` / `#cash` / `#party` links open it): tab row in groups Bills (make, made, chg, ret, bt) · Party (due, pay,
  books ↗) · Bank & GST (stages, verify, deps, cheques, gst) · Cash (book, close, sum); More: grp, acrs, cdiff, dmg, dup,
  staff, veh, setup — each only when one of the login's old views had it. Buttons = union. Cards: Admin make / due / verify /
  chq / coll / hand; Accounts the old Tally cards; Cashier the old cash cards. No view chips. `LWBAccHub.view` still
  reads "cash" for a cashier-only login (pages use it). `loadGst` also loads when the GST tab is there.
- Tab `bt` renamed "⚠ Bill vs payment" (+ clearer note on party-billing.html, bell label in erp-operations-notifications.js).
- Menu (`erp-shell.js`): "Accounts · Tally" -> "Accounts"; Cashier item -> title "Accounts", `r:"cashier"` (Admin no longer
  gets a second item); "Party & Collections" -> "Party · To collect", `r:""` (only Accounts logins Admin ticked get it, so the
  tick keeps working). Cashier bottom bar "Accounts". finance.html Work pages: one "Accounts" link.
- SQL `lwb_acc_one_accounts_setup.sql`: Cash In head "Party payment" switched off (active = false); party money only via
  💰 Party payment (the Cash In form already redirected it since 11 Dec). Old entries unchanged.
- Cache: `acc-hub.js?v=20261219oa`, `erp-shell.js?v=20261219oa` on all pages.
- Screenshots (mocked): project files `screenshots/accounts-pipeline/9-11-*.png`.

## Accounts > 📊 Stages tab: every money entry in 3 steps (19 Dec 2026, Mohit)
Mohit (voice): Accounts entries were confusing; wanted one view for cash in / out, party payments, bank payments, CDM, contra
(ICICI 0154 / 0013, Varachha 0509 / 0011) with PO-like stages and totals. Design preview shown first (project files
`screenshots/accounts-pipeline/1-web.png`, `2-phone.png`); Mohit picked **3 steps, no Admin approve**.
- New tab `stages` ("📊 Stages", first in Bank & GST of the Tally view, `acc-hub.js`), `accounts-dashboard.html` `renderStages()`.
  Uses the period's `D.lines` plus new read-only RPC `lwb_acc_pipeline(from,to)` (`lwb_acc_pipeline_setup.sql`, Accounts / Admin):
  `links` = entries a MATCHED / ASSIGNED statement line points to (dates ±45 days), `banks` = per active bank statement from / to and
  OPEN lines (count, credit, debit) = suspense.
- Step of an entry (`stOf`): bank-checked (needs_verify) PENDING = ② Waiting, VERIFIED = ③ Done, REJECTED = ✗ Not in bank;
  otherwise a statement link = Done; cash in / out = Done once the day is closed (`D.last_close`), else "Waiting for day close";
  bank payment / cash from bank / contra without a link = Waiting (nothing changes in their bank balance, only the label).
- Types (`stType`): Cash in, Cash out, UPI, NEFT / RTGS (+ BANK), Cheque, Cash deposit (CDM), Bank payment, Cash from bank,
  Friend swap, Contra (head `Contra…`). Contra card pairs out / in legs by amount and ±1 day.
- Boxes: ① Entered · ② Waiting · ③ Done · ✗ Not in bank · ⚠ Suspense (all dates). Type + bank pills, type table (phone: cards),
  list of the chosen step (oldest first for Waiting, max 150; tap = entry sheet), contra card, suspense per bank (red "no statement").
- Test: `tests/bank-statement/acc-pipeline.test.mjs` (3). Cache: `acc-hub.js?v=20261219st`.
- Screenshots (mocked data): project files `screenshots/accounts-pipeline/3-…6-*.png`.

## Notifications bell: side drawer + type rail (19 Dec 2026, Mohit)
Mohit (screenshot of the old bell dropdown): wanted an advanced look. 3 ideas shown (project files
`screenshots/notifications-v2/`), Mohit picked "Side Drawer + Category Rail".
- `erp-operations-notifications.js`: the panel is now a full-height drawer on the right (`.lwb-op-panel`, 520 px; phone = full
  screen with the type rail as a bottom bar), appended to `<body>` with a backdrop (`.lwb-op-scrim`). Closes on ✕, backdrop, Esc.
- Rail: To do (default when something waits) · All · one button per type with unread count. Header: tab name + "N waiting",
  search (party / PO / text), date filter. Teal summary strip: to-do count, their ₹ value, oldest.
- Cards: coloured left edge by type, tag, time, red dot if unread, ₹ value bold, action button. The ✓ button on every card is
  gone: opening a card marks it read; a card without a page shows its full text and is marked read. "Mark all read" +
  "Open Approvals" sit at the bottom.
- Credit / debit notes under ₹100 (`TALLY_NOTE_*`) fold into one row per day ("3 small notes · ₹50 total · Show").
- While the drawer is open, `erp-notify-popup.js` plays the sound only (no corner popup over it); the drawer shows "↑ N new".
- `erp-shell.css`: old dropdown rules for `.lwb-op-panel` removed. Cache: `erp-shell.js` / `erp-shell.css ?v=20261219nd`.

## PO / Sales list: slim filter pills (19 Dec 2026, Mohit)
Mohit found the "Filter columns" block (10 big dropdowns in a grid) awkward. On computer (≥761 px) it is now one slim row
of pills inside the Select all card: `LWBCol.bar(key, head)` in `erp-colfilter.js` (new, generic). A pill opens the same
Excel-style popup; a pill in use turns dark teal and shows the value (`Customer: AMBALAL…`), plus `✕ Clear`.
Phone keeps the old "Filter columns" grid. Cache: `erp-colfilter.js?v=20261219fb`, `po-list-cards.css?v=20261219fb`.
Screenshots: `screenshots/po-filter-pills/`.

## Whole ERP: premium theme from Figma (19 Dec 2026, Mohit)
- Mohit: "use Figma, change the whole application and web design". Figma file "LWB ERP – Premium UI" now also has "Design System — whole ERP" (colours = variables LWB Colors, type, buttons, tags, table, field).
- New `lwb-figma.css`, loaded LAST by `erp-shell.js` `corp()` on every ERP page (computer + phone). Look only (colours, borders, corners, shadows, fonts), no sizes: header + menu teal (#002f37 / #00434d) with a 2px gold line, active menu gold; phone top bar dark teal; canvas #f4f2ec; cards white + #e8e2d2 hairline + soft teal shadow; table heads #fbf8f0 muted; `.btn-blue/.btn-primary` dark teal, `.btn-light` white hairline; fields gold focus ring; page `h1` (and PO title) DM Serif Display. It also re-points `--p-em*` (lwb-premium), `--v2-*` (lwb-v2) and `--la-*` (lwb-app) tokens to the Figma palette.
- To turn it off for one page: add class `no-fx` to that page's `h1` (title font) or remove the link id `lwbFigmaCss`.
- Cache: `erp-shell.js?v=20261219fx` on all pages.
- Screenshots: project files `screenshots/premium-all-pages/`.

## PO / Sales list: premium look from Figma (19 Dec 2026, Mohit)
- Mohit: use Figma and make the design a bit more premium. Figma file "LWB ERP – Premium UI" (Mohit's drafts): colour variables (LWB Colors), components Chip / Button / Checkbox / OrderCard (Web, Phone), screens "PO / Sales — Web 1440" and "— Phone 390".
- Code (`po-list-cards.css`, bottom section): stage tabs on computer = one row of pills (active dark teal, gold count; short labels up to 1500 px), cards with warm hairline + soft shadow, selected card gold-soft with gold border, Transport button dark teal, bulk bar `#poSelBar` = dark floating bar at the bottom (gold main buttons; `body.po-has-sel` adds bottom space). `renderSelBar` writes "N selected" chip + totals.
- Screenshots: project files `screenshots/po-premium-figma/`.

## PO / Sales list: clean order cards + Select all + Transport together (19 Dec 2026, Mohit)
- Mohit (screenshot of `warehouse-orders` at ~1280 px): each PO looked scattered (labels everywhere, Status / Action on a second line, transport box crowded, big gaps). Cause: the table did not fit, so `erp-shell.js` fitTable turned it into its generic `erp-tcards` grid.
- `#ordersArea` now has `data-noreflow`; new `po-list-cards.css` (computer ≥761 px) draws every PO as one aligned card: row 1-2 = [☐ PO no + tags / date] [Party] [Salesman] [Qty / KG] [Amount / Party due] [Transport + driver box]; footer = [where the PO is now · age · Out / Bill tags · step bar] + action buttons in one row on the right. 761-1180 px: salesman under party, buttons under the status line. Phone keeps the `lwb-app.css` card (Out / Bill tags now in one line).
- Thead is hidden on computer too; the column filters show as the "⚙ Filter columns" box (same as phone).
- New Select all bar above the list (all on this page, indeterminate when some are ticked) + "☑ All N of this tab" when the tab has more than one page (`pickAllFiltered`). Old per-row ticks / `#poSelBar` bulk bar (Approve, Print, Out, Loaded, Delivered, Undo, Delete) unchanged; its buttons are in `.sel-btns` (phone: one row, slides sideways).
- New bulk "🚚 Transport together (N)" (2+ ticked POs that can take transport, not Self Pickup, not loading-confirmed unless Admin): opens the first PO's Transport popup with the others listed and ticked (`poSugPlan.bulk`, shown by `sugHintFor`); on Save `sugApplyRest` puts the same driver / vehicle / Godown Manager / trip on them. The DB trigger of `lwb_loading_close_rule_setup.sql` (PR 881) still checks each PO; a PO it refuses is named "Not saved on ...".
- Screenshots (mocked data): project files `screenshots/po-list-cards/`.

## Bank statement: found = done by itself (19 Dec 2026, Mohit)
- Mohit: a payment staff entered that is in the uploaded statement is done; no verify. Same amount must be on the same day as paid (among many ₹10,000 lines the one of the paid day). UPI entry should not pair with a NEFT line.
- `lwb_bank_reco_setup.sql` changed (runs again on merge, safe): `lwb_bank_line_kind(narration)` (UPI / BANK / CHEQUE), `lwb_bank_mode_fits(mode, narration)`. SAME scan uses pd = `lwb_tally_payments.pay_date` ("paid on") for party payments, orders by sender memory, same day, mode fits, date gap; output adds `mode_ok`, `same_day`, `paid`. `lwb_bank_reco_auto_do(bank|null)` applies every proposal with mode_ok + same_day (UPI same day, NEFT/RTGS/IMPS +1 day, cheque +10) and exact cash machine sums; short / also / not same day / mode differs stay in 🔗 Match (nothing pre-ticked). `lwb_bank_reco_apply` split into admin check + `lwb_bank_reco_apply_do`. Public `lwb_bank_reco_auto(bank)` (Accounts / Admin) is called after upload by `approvals.html` and `bank-statement.html`; cron `lwb_task_bank_reco_sync` runs it first (as Admin), result in `auto`. Old unique-amount pass (`lwb_bank_automatch`, ±5 days) unchanged.
- Live estimate before merge: about 164 pending ICICI 0013 entries (₹75.7 L) have a same-amount line of the paid day with a fitting mode.
- Test: `tests/bank-statement/bank-reco.test.mjs` 6 tests (18 in folder). Screenshots: project files `screenshots/bank-auto-done/`.

## Bank statement check on Approvals (19 Dec 2026, Mohit)
- Mohit: on Approvals > Bank payment check (605 entries, ₹7 Cr) upload the bank statement there; entries in the bank leave the list, only the rest stays pending, queries go to tasks. Found: Bank Statement page already matched sure ones, but only ICICI 0013 (5–23 Nov) was ever uploaded, UPI / NEFT entries have no UTR, round amounts repeat (79 of 108 covered entries had 2+ same-amount lines) and the cash machine splits one deposit into many ~₹1 L lines.
- SQL `lwb_bank_reco_setup.sql` (test `tests/bank-statement/bank-reco.test.mjs`, PGlite, 4 tests): link index `lwb_bank_stmt_lines_link_uidx` re-made without `how='PART'`; trigger `lwb_bank_part_follow` (undo of one piece of a split deposit reopens all pieces and removes the bank check). `lwb_bank_reco_scan(bank)` / `lwb_bank_reco_data(bank|null)`: proposals CASH (all open cash lines of one day or one CAM machine within 2 days = the ERP deposit) and SAME (same amount, near date, nearest first, sure sender of another party excluded), plus `missing` (entries whose date the statements cover: own bank from..to+3, cheque +10; no-bank entries only when every active bank covers it). `lwb_bank_reco_preview(bank)` Accounts/Admin, `lwb_bank_reco_apply(items)` Admin only, per item (lines OPEN, entry still a candidate, sums equal) -> VERIFIED + lines MATCHED how SAME / SPLIT + PART. Payer memory patched in place to skip SAME/SPLIT/PART (re-running `lwb_bank_daily_match_setup.sql` drops it; run this file again). Tasks `lwb_task_bank_reco_sync()` cron `lwb_bank_reco_sync` (7-59/10): BANK_NOT_FOUND (Accounts + Admin, oldest 25 steps; Admin link approvals.html#bank, Accounts accounts-dashboard.html#verify), BANK_MATCH_OK (Admin). Both close by themselves.
- UI: `bank-read.js` (statement file reader moved out of `bank-statement.html`, used by both pages). `approvals.html` bank tab: statement "up to" line per bank (red when older than yesterday / never), ⬆ Upload statement popup (bank + file, summary, Upload -> import + rematch -> Match popup), 🔗 Match with statement popup (ticks: cash pieces / only one / sure sender / ≤1 day; "same amount, check" otherwise; Confirm asks once), row tags 🔗 In statement / ❓ Not in bank statement and two chips to filter them. `approvals.js` bank loader reads `lwb_bank_reco_preview`. `bank-statement.html` labels SAME / SPLIT / PART. PDF statements still not read (message asks for Excel / CSV).
- Cash machine took less (Mohit chose 19 Dec 2026: ₹1,95,000 of ₹2,00,000 goes in, ₹5,000 stays with the person): scan offers CASH with `short` (up to 20 %, max ₹1 L, not pre-ticked); apply with `short:true` lowers the deposit to the bank sum and inserts a new DEPOSIT entry ref `CDM-SHORT` "Remainder of deposit DD/MM (machine took less) · with <who entered it>" (pending bank check). Next time: remainder alone matches like any deposit, or deposit + remainder = machine lines (`also`): remainder cancelled, deposit raised by it. `lwb_bank_short_back(id)` (Admin; Approvals "↩ Cash back" on remainder rows) cancels it = cash in hand again. Undo of the match does not merge the split back (totals stay right).
- Screenshots (mocked data): project files `screenshots/bank-statement-match/`.

## Old pages removed: sales, po-maker, sales-outstanding, sales-invoice-test (19 Dec 2026)
- Mohit: worried there were several versions (v1 / v2 / v3) of the same page and did not know which one gets changed. Audit: no page has a second copy; every page exists once. But 4 old pages were not reachable from any menu / button and still got edited by every bulk change. Deleted:
  - `sales.html` (first Sales Management page, Oct 2026; replaced by `warehouse-orders.html` PO / Sales).
  - `po-maker.html` (CC PO Maker, off the menu since 25 Oct 2026).
  - `sales-outstanding.html` (only redirected to `accounts-books.html?v=out` since 27 Nov 2026).
  - `sales-invoice-test.html` (GST invoice test mode; only link was "← Test Invoice" on Party Master, removed).
- `functions/_middleware.js` `GONE`: old URLs (with or without `.html`) 301 to the replacement: sales-outstanding -> `accounts-books.html?v=out` (keeps `party` / `q`), sales -> `warehouse-orders.html`, po-maker and sales-invoice-test -> `dashboard.html`. Saved Outstanding tasks (`lwb_task_auto_links_setup.sql` still writes `sales-outstanding.html` as link) keep working through it; `tasks.html` button now links `accounts-books.html?v=out` directly.
- Kept on purpose (hidden from menu but in use): money-overview, tally-check, party-mapping, accounts-invoice (?order=), cashbook, sku-master, rates. Look-alike pages doing different jobs kept: party-billing vs accounts-dashboard, accounts-books vs party-ledger (salesman / collector), order vs order-entry.

## No new loading until the last delivery is closed (19 Dec 2026, Mohit)

- Mohit (voice): drivers / vehicles were given a new loading while the earlier loading's deliveries had no delivery or payment entry.
- SQL `lwb_loading_close_rule_setup.sql` (test `tests/loading-close-rule`, PGlite, 4 tests; dry run on live data rolled back: 37 open POs in 7 days, 4 driver tasks + 1 Admin task):
  - Open PO = left the godown (`lwb_po_out_delivery` Gate Pass "Out for delivery", or a stop of a STARTED / RETURNING / CLOSED `lwb_dtrip`, or a driver delivery entry) and not closed. Closed = driver entry NOT_DELIVERED, or DELIVERED / PARTIAL with `payment_saved_at` (Rs 0 allowed) and not `payment_status = REJECTED`, or Admin DELIVERED mark. Self Pickup / Direct Vehicle / quick slip POs never count.
  - `lwb_load_rule` (one row): `is_on`, `count_from` = 19 Dec 2026 00:00 IST (Mohit picked "count only from today"; old backlog gets tasks only), `task_days` = 7.
  - BEFORE trigger `trg_lwb_load_close_guard` on `dispatch_assignments` (insert, driver mobile / vehicle change, loading_started_at or loading_completed_at first set; PO not loaded yet): same driver mobile (last 10 digits) or same vehicle (letters + digits) with an open PO of another trip = error "Close the earlier delivery first ..." with the PO list. Same `trip_id` is fine. System jobs (no login) skip. Admin is checked too.
  - `lwb_load_rule_check(mobile, vehicle, order ids, trip)` (Admin / Sales Head / Transport / GM) for the pages; `lwb_load_rule_allow(order ids, mobile, vehicle, reason)` Admin only, kept in `lwb_load_rule_allow`, good for 2 days.
  - Tasks: `lwb_load_close_task_sync()` (pg_cron `lwb_load_close_tasks`, every 10 min) via `lwb_task_auto_put`: `LOAD_CLOSE` per driver login ("🚚 Close N deliveries before your next loading", one step per PO, link driver-delivery.html); drivers without a login -> one `LOAD_CLOSE_OFFICE` task to Admin (link PO list). Closes by itself.
- `transport-allocation.html`: on Save, red box with the open POs; Admin gets a reason box + "Allow once & save". `loading-dispatch.html`: red "Do not load" box in the loading popup and Start / Confirm buttons hidden.
- Screenshots (mocked data): project files `screenshots/loading-close-rule/`.

## Tasks panel only on the Dashboard + search "task" opens Tasks (19 Dec 2026, Mohit)

- Mohit: the Team pending / My tasks panel came on top of other pages too (Accounts / Cashier `accounts-dashboard.html#cash`), pushing the page down; keep it only on the Dashboard. Also: searching "task" should open the Tasks page.
- `task-side.js` was loaded on only two pages: `dashboard.html` (kept) and `accounts-dashboard.html` (removed). No other page loads it.
- Search: Tasks menu item in `erp-shell.js` got `a`/`k` words (task, task center, todo, kaam, टास्क, काम, ટાસ્ક, કામ); Ctrl K tile in `erp-cmdk.js` got the same words. Works in top-bar Module Search, Dashboard search box and Ctrl K.
- Cache: `erp-shell.js?v=20261219tk` on all pages, `erp-cmdk.js?v=20261219tk` in `erp-shell.js`.
- Test: `tests/module-search` (task cases added).

## Dashboard quick buttons opened the wrong page (19 Dec 2026, Mohit)

- Mohit: on the Dashboard, "Cash Out" opens Ledger & Outstanding; check which page every button opens.
- Cause: `accounts-books.html` reads `?v=` as a tab (`out` = Outstanding, `led`, `rec`, `sum`, `day`); anything else or nothing opens Outstanding. Computer home (`lwb-home.js`): Cash Out `?v=out`, Receipt `?v=in`, Ledger (bare) and the banner's Collection `?v=in` all landed on Outstanding. Phone home (`lwb-app.js`): Ledger (bare) the same; Payment `?v=out` only showed Outstanding.
- Now: Cash Out → `accounts-dashboard.html?new=OUT` (opens the Cash Out entry, same as the Accounts / Cashier home), Receipt + Collection → `?v=rec`, Ledger → `?v=led`, phone Payment → `?v=out&pay=1` (Receive popup). Other buttons were already right; none point to the 4 removed pages (PR 876).
- Cache: `lwb-home.js` / `lwb-app.js` `?v=20261219qa` in `erp-shell.js`, `erp-shell.js?v=20261219qa` on all pages.
- Test: `tests/dashboard-shortcuts` (no packages).

## Old blurry logos still showing after the HD change (19 Dec 2026, Mohit)

- Mohit's browser kept the old `assets/brands/*.webp` from its cache (same file names). Logo links on `index.html` now end in `?v=2`, so every browser fetches the new files. Next time a logo file is replaced, bump this number.

## No blurry images on the website (19 Dec 2026, Mohit)

- Mohit: "blur image नहीं चाहिए किसी भी पेज पे"; use official logos / photos from the brands' own websites.
- `assets/brands/*.webp` re-made at 600 x 500 (white tile, logo centred) from official files: coca-cola.com/in (Coca-Cola, Thums Up, Sprite, Fanta, Limca, Maaza, Minute Maid, Kinley, Smartwater, Schweppes, Charged, RimZim), coca-cola.com/us (Costa, Vitaminwater), dsgroup.com product photos (Rajnigandha, Pulse), richfeelnaturals.com (Richfeel, recoloured dark), denverformen.com (Denver). Old files were 213 x 177 and blurry on Retina / phone screens.
- Georgia and Honest Tea tiles removed (no sharp official logo found). Brand grid: 6 columns on desktop, 3 on phone.
- Big photos (home hero, wide gallery photo, about, press, careers hero and departments) now have `srcset` with the 1800 px original; small gallery tiles keep the 720 px thumbs. New `assets/home/times-of-india-md.jpg` (1396 px crop of the full page).
- Still soft on Retina: `assets/home/flipkart-story.jpg` (only 800 px exists). Needs a bigger file from Mohit.
- Check: `tests/login-once` test 6; script used: every visible image's real pixels ≥ 2 x its shown size at 1440 and 390 px.

## Careers page (19 Dec 2026, Mohit)

- Mohit sent https://www.vtcgroup.in/careers as the reference. New public page `careers.html` in the same corporate teal + gold as the home page (head/CSS/header/footer copied from `index.html`): hero with "Send your resume" (WhatsApp 92743 82694 with a prefilled "I want to apply for a job" text), 6 department cards with our own gallery photos (Sales, Accounts & Billing, Cash & Collections, Godown, Transport & Delivery, Office & Admin), "Why work with us" (only facts already on the home page), 4 apply steps, join-our-team band.
- No PF / ESIC / bonus claims were added: VTC lists those, but we have not confirmed ours. Add a perks card only when Mohit confirms.
- Linked from the home page menu, mobile menu and footer; `/careers` added to `_headers` (indexable) and `sitemap.xml`.
- Test: `tests/login-once` (5th test). Screenshots: `/mnt/project-files/screenshots/careers/`.

## Login page came twice + premium home page (19 Dec 2026, Mohit)
- Mohit (voice): the login page seems to come twice in the app; make the home page (before login) premium with UI/UX Pro Max.
- Cause: `login.html` `goToErp()` opened the ERP with `location.assign`, so the login page stayed in the back history.
  Back from the Dashboard (Android app back button too) opened the login page again, often restored from the browser's
  back memory with the old form, so staff logged in a second time. Now `location.replace`; a page restored by Back
  (`pageshow` persisted) reloads and checks the login afresh.
- Saved session on the device: `html.lwb-checking` (set before paint when the Supabase token is in localStorage) hides the
  login form and shows "Opening your ERP..." until the check ends (OTP / lock / MPIN forms still show; 15 s safety).
- `index.html` rebuilt twice the same day. v3 (dark, floating bottles, Magic UI effects): Mohit did not like it ("local").
  v4 (kept): corporate layout like the Flipkart Seller home page (https://seller.flipkart.com/, Mohit's example), in LWB teal + gold
  with a yellow main button: white top bar (Login + "Become a Partner"), teal hero banner (fleet photo + 4 bottle cut-outs, 2 chips),
  5 benefit tiles, 6 "Why partner" cards, brand logo grid + categories, 4 steps to start, story (Flipkart / Times of India / awards),
  gallery (light), 5-question FAQ (details/summary), closing CTA, contact, 4-column footer. "Proudly Indian" strip dropped (footer keeps
  "Proudly Made in India").
- Same day, Mohit did not like the bottle cut-outs and sent https://www.coca-cola.com/in/en as the reference. Hero is now a banner
  carousel like that site (one big rounded banner, dots, 6 s auto, stops on hover / touch / reduced motion): 1 our partner banner
  (fleet photo), 2 Coca-Cola red half with a white frame and brand logos + white half text, 3 Rajnigandha & Pulse, 4 beauty brands.
  Brands section = "Explore our brands" square white tiles on grey, as on that site. `assets/home/bev` removed.
- Test: `tests/login-once` (node --test). Screenshots: project files `screenshots/login-home-v2/`.

## Admin + Common: new look (lwb-v2) + Team Work Report chart (19 Dec 2026)
- Opted in (17): settings, users, staff-app, team-report, change-history, brand-reset, order-history-days, accounts-reset, backups, system-test, dashboard, approvals, tasks, dial-book, complaint-box, keyboard-shortcuts, reports. `mobile-demo` left out (demo page, loads the shell only outside demo mode).
- `team-report.html` `v2Hero()`: tons loaded per day (last 31 days in range) and top 5 drivers by tons, from `pos`. Called in `render()` after `renderKpis()`; no data reads.
- `lwb-v2.css`: `.tr-kpi` and `.ta-kpi` join the KPI card style. Dashboard looks almost the same (its own design from 18 Dec already matches).
- With this, every page in the 99-page list is on the new look except Inventory (Mohit's HCCB layout), print pages, login pages, mobile-demo and the sales-outstanding redirect.

## Masters: new look (lwb-v2) + Party / SKU master charts (19 Dec 2026)
- Opted in: customer-master, listings, sku-master, rates, companies, supplier-master, fleet-master, fixed-assets (`class="lwb-v2"` + `lwb-v2.css`).
- `customer-master.html` `v2Hero()`: ring of active parties with full details (same rule as `missing()`), top 5 salesmen by party count (`smOf`). Called at the start of `render()`; no data reads.
- `sku-master.html` `v2Hero()`: active SKU ring and top 5 brands (or categories when brands are off). Called at the start of `render()`.
- `lwb-v2.css`: `.fa-kpi` (Fixed Assets) joins the KPI card style; the 2-card hero is one column on phone (it was two narrow columns).
- Data and SQL unchanged. `fleet-master` page error with sample data happens before this change too.

## Accounts: new look (19 Dec 2026, Mohit)
- `lwb-v2.css` opt-in on 18 Accounts pages. Left out (print / bill pages): tax-invoice, accounts-invoice, sales-invoice-test, cashbook (no shell). `lwb-v2.css` now has an `@media print` block: white page, no shadows, no gold KPI lines, charts hidden.

## Stock & Dispatch: new look + Daily Labour chart (19 Dec 2026, Mohit)
- `lwb-v2.css` opt-in on 15 Stock & Dispatch pages (all but `inventory.html`, which keeps Mohit's HCCB-portal layout of 18 Dec).
- `labour.html` Day-wise tab: "Labour charge per day" bars (last 30 days, today gold) above the table, from `DAYS` only (`v2Days`).

## Party Call Report rebuilt like the design demo (19 Dec 2026, Mohit)
- `party-calls.html` Call Report tab: `#v2hero` under the KPI cards: Call results donut (order taken % in the middle) and Calls per person (top 6). From `drawReport()` rows only. New `LWBV2.donut` in `lwb-v2-charts.js`.
- Mohit (19 Dec, typed): "merge karte rehna" — PRs of this redesign are merged once tests and checks pass; a failing one is not merged and is reported.

## Direct dispatch + Sales Tracking rebuilt like the design demo (19 Dec 2026, Mohit)
- `direct-vehicle.html`: `#v2hero` under the KPI cards: Money collected ring (received / goods value of open vehicles) and Biggest balances (top 5 POs to collect). From `kpis()` numbers only.
- `sales-tracking.html`: `#v2hero`: Company target ring (+ month-end projection), Sales by day (chosen dates, max 31 bars), Top salesmen. From `renderKpis()` numbers / `orders` only.
- PO list (warehouse-orders) and New PO (order-entry) are left as they are: they already have Mohit's gold theme (6 Dec) and the flow / trend charts (17 Dec).

## My Sales rebuilt like the design demo (19 Dec 2026, Mohit)
- Mohit picked "Rebuild pages like the demo" (most-used pages first). `my-sales.html`: new `#v2hero` row under the KPI cards: target ring (achieved / target / need per day), Sales by day (last 14 days of this month, today gold) and My top SKUs (top 5 by amount). Hidden in PO / Sales List mode (#orders).
- Drawn by `lwb-v2-charts.js` (new: `LWBV2.ring / bars / top`, SVG + divs, no data reads) from the same `orders` / `lines` the page already loads; no new query, no SQL. Today's Plan rows are cards with a gold Take order link (CSS only).
- Test: `tests/lwb-v2` (charts + page wiring). Screenshots: project files `screenshots/my-sales-v2/`.

## Purchase module: new design look v2 (19 Dec 2026, Mohit)
- Same `lwb-v2.css` opt-in (body class + link) on goods-inward, purchase-register, ecrs, purchase-claims. Purchase claims keeps its own coloured KPI tops (not in the gold-line list). Look only, no JS / SQL.
- Screenshots: project files `screenshots/purchase-v2/`.

## Punch login: ERP only while punched in on PagarGuru (18 Dec 2026, Mohit)
- Mohit (voice): Sales Head, Accounts, Drivers and Godown Managers may use the ERP only between their PagarGuru punch-in and punch-out of today (security: no outsider use). No grace after punch-out. Admin (any time, anywhere) and Salesman (market, no punch) are free. No night-trip drivers.
- Speed found before building: the ERP pulled PagarGuru only 11 AM / 3 PM / 9 PM IST (~2 h late). PagarGuru itself stores a punch ~4-5 min after it is made (raw `fmysql_add` vs out time, 16 of 21 punches 4.2-5.4 min). Webhooks are paid plans only. So now: ~5-8 min.
- `lwb_punch_login_setup.sql`: `lwb_punch_cfg` (switch, OFF after the file runs), `lwb_punch_link` (hand link login -> PagarGuru code, "no punch needed"), `lwb_punch_open` (Admin opens for one login / everybody for today with a reason, closable), `lwb_punch_log`. `lwb_punch_code(user)` = hand link, else staff row (`lwb_acc_staff.user_id` -> `lwb_pg_code_of`), else same 10-digit login mobile, else same name. `lwb_punch_state(user)` why = not_checked / no_punch_needed / off / in / admin_open / no_link / no_punch / out. `lwb_maintenance_gate` (PostgREST pre-request) now also refuses checked logins that are not open (403, hint `lwb_punch`); only login-page calls + `lwb_punch_status` stay open. Re-run this file after any other file that defines the gate. pg_cron `lwb-pg-punch` `*/3 2-16 * * *` UTC made from the `lwb-pg-attendance` command (body `{"action":"punch"}`).
- Edge Function `lwb-pagarguru-sync`: action `punch` (today, only `lwb_punch_codes()`, nothing while OFF, 2.5 min limiter) and `me` (caller's own punch, once per 45 s per code, answers the state).
- `lwb-punch.js`: full-screen "Punch in first" (Check my punch / Log out); `login.html` waits on it after OTP; `erp-shell.js` `punchGuard` on every page (open, every 2 min, and on a refused call via a fetch hook made at load). `punch-login.html` (Admin, menu Accounts > Punch Login): switch, tiles, staff list with PagarGuru link / today in-out / state, open today, Link dialog, today's opens, log.
- On 18 Dec 2026 live: 1 Sales Head login and the Accounts login were not linkable automatically (no staff row, mobile / name not in PagarGuru): link them on the page before switching ON. Test `tests/pagarguru/punch-login.test.mjs` (6).

## Sales module: new design look v2 (19 Dec 2026, Mohit)
- Mohit approved the design demo (claude.ai artifact 7uvpWi4hSB3oLAD97EJur7, all 99 pages in teal + gold) and asked to bring it to the real site one module per PR, Sales first.
- `lwb-v2.css` (new): look only, scoped to `body.lwb-v2` (cards 16 px radius + soft shadow, KPI cards with gold top line and 24 px bold numbers coloured green / red / blue, rounder buttons, teal `.sl-btn`, table headers small caps on #f7f9f8, gold row hover, dotted page background). No JS, no data or SQL change.
- Opted in (body class + link): order-entry, warehouse-orders, my-sales, direct-vehicle, web-orders, quick-slip, rajni-rates, party-calls, party-mobile, party-owner, market-report, sales-targets, sales-tracking, party-buying, sales-team, driver-returns, sales-return, credit-note, sales, payment-collection, party-rates, po-maker (sales-outstanding only redirects).
- Bug fix (all pages): the shared `.green` button colour also hit KPI cards with class `green` (Direct dispatch "Received", Sales Tracking "Month-end Projection"), drawing an empty green block. `erp-shell.css` and `lwb-corporate.css` now skip `[class*=kpi]`.
- The Dashboard Magic UI try (PR 866 first commit) was taken back: Mohit did not like it; the dashboard comes with the Common module.
- Test: `tests/lwb-v2` (node --test). Screenshots: project files `screenshots/sales-v2/`.
- Next modules, one PR each: Purchase, Stock & Dispatch, Accounts, Masters, Admin + Common.

## Coca-Cola Direct dispatch + ECRS truck confirm + signed pallet page (18 Dec 2026, Mohit)
- Coca-Cola only (Rajnigandha untouched). SQL: `lwb_direct_dispatch_setup.sql`; test: `tests/direct-dispatch` (PGlite, 8 tests). Design doc: claude.ai artifact NedbmApQJ5Akdx11cpAopN.
- Rule from Mohit: every screen, task, notification and message text is English only (he talks in Hindi, the software stays English).
- "Direct vehicle" is shown as **Direct dispatch** everywhere; the stored transport value stays `DIRECT VEHICLE` (`lwb_is_direct`). Direct dispatch POs are left out of Pending orders / Pending delivery, Booked, load-out and inventory (copied functions: `lwb_count_load_out`, `lwb_inventory_ledger`, `lwb_po_approval_summary`, `lwb_po_summary_orders`, `lwb_stx_daily`).
- ECRS list = suggestion: the final cs can go up or down; going down needs a reason (`REASON_NEEDED` trigger, `ecrs.html` asks). Each truck is Godown or one party PO (`lwb_ecrs_truck_dest`, one truck per PO).
- Next day 10 AM task per truck (`lwb_task_ecrs_confirm_sync` in `lwb_task_auto_sync`): to the Sales Head (picked on ECRS, else the ECRS maker); to Admin when he has no PagarGuru punch, when PagarGuru has no punch of anyone (down), or when Admin marks him absent (`lwb_ecrs_confirm_set`). Not done by 12 PM: Admin gets a copy. HARSH GOLAKIYA has no PagarGuru link, so he counts as present.
- Confirm (`lwb_ecrs_confirm`, ECRS dispatch popup): only confirmed cases go to transit. Direct truck: party PO cut to what came (never filled from godown), purchase bill in and sale out together, godown stock untouched (`DDS:` offset rows), pallets / sheets go to the party's to-return balance (sp entries COMPANY_IN + PARTY_OUT), then a one-tap WhatsApp message for the party (he sends it himself).
- Rates: party offers have "Rate for" Any / Godown only / Direct dispatch only (`lwb_party_rate_offers.channel`); order entry asks for the channel of the PO's transport. Party special rate first, then grade rate.
- Return Letter (COMPANY_OUT) saved/printed: task to upload the page signed by the driver (photo needed to close); the photo shows on Sheet & Pallet > Return Letter > Signed Page.
- Screenshots: project files `screenshots/direct-dispatch/`.

## Inventory: SKU photos next to item names (18 Dec 2026, Mohit)
- Mohit: product photos of our SKUs did not show on the live Inventory page. `inventory.html` now loads `sku-image.js` and `sku_master.image_url` (fallback select without it); every Saleable and held-tab row shows the photo (42 px, tap = big) before the name; no photo = initials box. 64 of 74 active SKUs have a photo (18 Dec 2026).

## Inventory v2: layout like the HCCB (Coca-Cola) distributor portal (18 Dec 2026, Mohit)
- Mohit did not like v1 (cards + tabs) and asked for the Coca-Cola system as in his 3 portal screenshots; then by voice: drop RC Product and Item Code, cases only. Stock maths and the count load-out fix are unchanged; only `inventory.html` changed (loader untouched).
- Header: Inventory + clock + refresh; right: As On date (sets the ledger "to" date), Actions (Excel, Stock in, Stock out, All entries, Refresh), red filter button (status chips), red gear (show / hide Avl and Loaded columns).
- Tabs (white pills, red active, red count badges): Saleable / Gasless (bucket GASLESS) / Damage & Leakage (DAMAGE, LEAKAGE, BREAKAGE, EXPIRY, LOSS, with Storage Location Type select) / Loose (bucket LOOSE from the Damage Register, On Hand in pieces) / Expiring Soon / Add + (Goods Inward, Stock Transfer, Stock Audit, Opening Stock). Old saved tab `rc` opens Gasless.
- Saleable columns: expander, checkbox, Item Name, BUOM, OnHand(CS), Bkd(CS), Avl(CS) (= OnHand - Bkd), Loaded(CS); no pieces, no item code; name search box under the header; Show Total; 200 per page. Tap a row = the sum step by step.
- Held tabs: Item Name, MRP (mrp_per_case / pack), P. Price (latest Goods Inward rate per case), BUOM, On Hand (green box, amber = waiting approval), Booked, Location. Data = `held_rows` of `lwb_inventory_ledger` (all non-saleable buckets).
- Expiring Soon: columns ready (Mfg, Expiry, Available) but empty until Goods Inward takes Mfg / Expiry dates.
- Phone: one card per row, no side scroll. Screenshots: project files `screenshots/inventory-coca-cola/`.

## Salesman phone tile menu, "screen 6" (18 Dec 2026, Mohit)
- Mohit liked screen 6 (tile menu) of the Salesman app preview (`/mnt/project-files/salesman-app/`) and asked for only that, same as the Godown Manager.
- `erp-shell.js`: `SM_TILES` (Daily work: New order, My orders, Sales return, Driver returns, Market stock, Rajnigandha slip · My parties: My parties, Call list, Mobile pending, Owner + PAN, Dial book · Me: Today, My target, My tasks, Complaint box). `TILES` / `TILE_ROLES` / `TILE_NAME` pick the tile list per role (warehouse, sales); phone ☰ and bottom-bar "More" open the tiles for both roles. Only pages the login may open are drawn; other permitted pages go under "Other". Full list = old side menu. Desktop menu unchanged. No SQL.
- Bottom bar for Salesman stays Home · PO List · New PO · My Sales · More.
- Test: `tests/gm-menu` (Godown Manager + Salesman tiles; Sales Head keeps the side menu).

## Inventory: new look like the company portal, Booked / Free to sell, count load-out fix (18 Dec 2026, Mohit)
- Mohit: the Inventory page looked "local"; make it close to the HCCB distributor portal, built on our own system.
- Bug fixed in `lwb_inventory_ledger_setup.sql`: the ledger only noticed views that read `orders`, so for an SKU with a godown count (`COUNT-%` movement) it took today's loading out again on top of `lwb_count_load_out()` (1L KINLEY showed Opening 930 instead of 1,190). Now it copies the view's rule: loaded PO lines after the SKU's last count (orders of the last 120 days) are counted once. Rows carry `count_at`, the result carries `held_rows` (Damage / Leakage / Gasless / Loss from `lwb_stock_moves`, approved + pending), link has `count_load_out`; `out_for_delivery` counts as loaded. Test `tests/inventory-ledger` (8 tests; also adds a stand-in `lwb_sku_id_of`, the old tests failed without it).
- `inventory.html` rewritten (loader untouched): 6 cards (On hand, Booked, Free to sell, Stock in, Loaded on vehicles, Needs a check), tabs Saleable / Damage · Leakage · Gasless / Stock in / Stock out / All entries, chips All, Short, Low / Out, No sale 15+/30+/60+ days; columns Opening, + In, ± Other, − Loaded, = On hand, Booked, Free to sell (negative = "Short X"), Status; tap a SKU = the sum step by step, count time, loaded POs and bills. Phone: one card per SKU. Cards and totals count only stock that is there; shortages show per row and as "Short" under the total. Excel kept.
- Not built: Expiring soon (Goods Inward has no Mfg / Expiry date yet), "On vehicle" (POs stay `loaded`, nothing moves them to out for delivery / delivered).

## Loading sign: thin turning ring round the LWB logo (18 Dec 2026, Mohit)
- Mohit: the logo-with-spinning-ring loader looked "local"; picked design 1: logo stays exactly as it is, still, in the middle; one thin ring turns round it. No LWB text added.
- `lwb-loader.js` (?v=20261218r in erp-shell.js, order.html, cashbook.html): `.lwb-ring` is now an inline SVG: faint grey track (rgba(31,42,55,.10)) + gold #c9a227 arc 28% of the circle, round ends, about 2 px (big) / 1.5 px (small); stroke widths are in SVG units per size, since non-scaling-stroke breaks the dash length, linear 1.3 s turn. Logo (`assets/lwb-loader.webp`) sits on the page background (dark navy disc and pulse removed). The ring fades in after 0.45 s, so fast loads show no sign. prefers-reduced-motion: 3 s turn, skeleton shimmer off.
- `erp-shell.css` boot screen (data-auto pages before the shell mounts): same design, ring is an SVG data URI on `::before` (96 px), logo 60 px, "Loading…" below, both fade in after 0.45 s.

## Gate Pass: cash sale at the gate, guests, OTP on out, holder flow on dashboard (18 Dec 2026, Mohit)
- Mohit: the gate holder must give an OTP to every vehicle going out; write a cash sale at the gate (same CASH SALE party as PO Entry) that goes to the Sales Head for approval; returns, pallets / sheets, guest entry; the dashboard must say "Gate Pass is assigned to you today" with its flow; build the rest of the gate pass system.
- SQL `lwb_gate_cash_guest_setup.sql` (test `tests/gate-cash-guest`, PGlite, 3 tests): `lwb_gate_cash_sales` (GC-0001: buyer, mobile, vehicle, CASH / UPI, amount, lines [{sku, cs, pcs}], WAITING -> APPROVED / REJECTED -> OUT, CANCELLED, order link). `lwb_gate_cash_add(p)` (gate holder / Admin / Sales Head; bell GATE_CASH to Admin + Sales Heads), `lwb_gate_cash_decide(id, ok, note)` (Sales Head / Admin; not OK needs a note; bell GATE_CASH_DONE to writer + holder), `lwb_gate_cash_out(id)` (only after APPROVED), `lwb_gate_cash_cancel(id, note)`, `lwb_gate_cash_get(id)`, `lwb_gate_cash_po(id, order)` (CASH SALE PO only). `lwb_gate_visitors` + `lwb_gate_visit_in(p)` (kind GUEST / COMPANY / SERVICE / INTERVIEW / DELIVERY / OTHER, meets a staff login (bell GATE_GUEST) or a typed name) / `lwb_gate_visit_out(id)`. `lwb_gate_extra(days)` = cash sales (open + last days), visitors (today + still inside), staff list, rights. No stock / money change: the PO made from it does that.
- `gate-pass.html`: tabs 💵 Cash sale (today total, status badges, ₹/case, Approve / ✕ for Sales Head, 🚚 Goods out, 🧾 Make PO, 🗑) and 👤 Guests (Inside now with ⬆ Out, Left today); Register lists both; phone tabs 4 per row. Out for delivery: the READY trip of the same vehicle gets its OTP at once (toast + OTP strip). `order-entry.html?gcash=<id>` fills CASH SALE party, buyer, SKU cases; Submit links the PO. `role-dashboard.js`: the holder sees a 7-step gate flow (Vehicle out + OTP, Returns, Pallets, Purchase, Cash sale, Guests, Register) with counts under the duty line. Bells in erp-operations-notifications.js. erp-shell ?v=20261218gc.
- Screenshots (mocked data): project files `gate-pass-full/`.

## Purchase vehicle check: popup 72 hours, then Sales Head task (18 Dec 2026, Mohit)

Mohit: a purchase vehicle leaves the godown within 24-72 hours, so the Godown Manager popup must not keep asking for old ones;
if he has not checked it in 72 hours, give the task to the Sales Head.
`purchase-damage.js` arrivals(): a bill older than 72 h (earlier of bell time / received date) is dropped from the popup and its
bell marked read; `erp-operations-notifications.js` looks at bells of the last 3 days (was 4).
`lwb_purchase_check_late_task_setup.sql`: `lwb_task_pcheck_sync()` = one task PCHECK_LATE per Sales Head (purchase entry maker, else
Admin), a step per bill sent > 72 h ago (last 30 days) with no `lwb_purchase_checks` row; ticks by itself, done when none left.
Called from `lwb_task_auto_sync()` (10-minute cron), redefined here: if lwb_task_auto_links_setup.sql runs again, run this after it.

## 📱 Mobile Demo: any role's phone app on the PC, dummy entries (18 Dec 2026, Mohit)

Mohit: on the PC, open the phone view of e.g. the Godown Manager module to see what opens where and where entries are made;
Admin only; every entry made there must be dummy and go to no module.
`mobile-demo.html` (Admin > Mobile Demo, Settings card, Module Search): pick role chip / login -> `LWBViewAs.start(id,client,true,{demo:true})`
(same View as user session: real menu, pages, row rules, database READ ONLY). The page then shows a 390 px phone frame
(iframe, scaled to the screen) + "Pages of this role" (read from the phone's side menu) + "Dummy entries" list.
`view-as.js` demo mode: table insert / update / delete answered in the browser (never sent; edit/delete read the real rows
first), Edge Function and Storage uploads answered "ok", RPCs that hit the read-only database answered `{ok:true,demo:true}`;
each one logged in localStorage `lwbDemoLog`. Logout inside the phone = end demo (Admin stays logged in). No strip inside
the frame; `erp-shell.js` live-refresh broadcast is off while viewing. No SQL.


## Dashboard layout with no blank space (18 Dec 2026, Mohit)

Mohit: "itna blank jagah ... automatic adjust, kaun sa module kahan". Admin Dashboard on a computer (lwb-home.js / lwb-premium.css):
- One top row: greeting · party / PO search (#heroSearch moved out of the bottom tools card) · brand picker + refresh
  (the .erp-pagehead itself, found even inside task-side's .tks-body) · date chips. Both go back on a phone (off()).
- Row under the KPIs: Recent orders (8, no Brand column, brand in the muted sub line, fixed table, no side scroll) |
  Needs your approval + Shop by brand (auto-fit tiles) | Team pending (#taskSide docked into .lh-tk; body.lh-tks makes
  .tks-wrap one column). Equal-height columns; < 1280 px orders full width, the other two side by side.
- Business Overview (admin-business.js): Brand-wise + Top SKUs in the left .bz-col, P&L + Needs attention in the right.
- erp-autofilter.js: no "Search anything on this page" box on the Dashboard. Bottom tools heading "Tasks · Cash box". No SQL.

## Dashboard review fixes (18 Dec 2026, Mohit)

- Admin Dashboard: when the side column (#rdSide) has nothing visible, Order Flow and Salesman sit side by side at full width
  (role-dashboard.css, :has()). Top SKUs table on phone stays a table (data-noreflow, no margin bar). P&L net loss row forced red.
  Note: Recent orders on the home already shows only the latest orders (lwb-home.js .limit). No SQL.
## Godown Manager Dashboard = tile menu with numbers (18 Dec 2026, Mohit)

Mohit: the tile menu (screen 6) should BE the Godown Manager Dashboard, with a small number like how many vehicles are in loading.
`role-dashboard.js` warehouse(): Gate duty line + `ERPGmTilesHtml(role,page,counts,skip)` (new in `erp-shell.js`, shared with
the ☰/More sheet) with number badges: Loading (vehicles to load, "x loading · cases"), Purchase inward, Gate Pass, Returns,
My tasks. Totals strip + work cards fold under "My work details". New "Add return" tile (`driver-returns.html?add=1`).
Gate Pass › Returns: "+ Add return (no bill)" was shown only to today's Gate Pass holder (canOut); now every Godown Manager. No SQL.

## Search with ICICI-style category tiles (18 Dec 2026, Mohit)

- Mohit sent the ICICI business app search (category tabs + round icons) and asked for the same; party search must stay.
- `erp-cmdk.js` (Ctrl K / top-bar search / M menu search): chip row under the box (All, Sales, Payments, Accounts, Stock,
  Purchase, Masters, Admin; "More" for non-Admin). Empty box = Recent parties (3) + Most used (8) + every category as round
  tiles (8 a row computer, 4 a row phone). A chip shows one category; ← → change chip when the box is empty.
- Tiles (`CATS`): [title, icon, href, keywords, need]. Shown only when `cfg.can()` allows the page (need = any one page,
  "!page" = must not have it). Tiles open the right tab: accounts-dashboard.html?tab=cheques / ?new=IN, party-billing.html?tab=make,
  accounts-books.html?v=led / v=out / v=day / v=rec. Cashier "Receive payment" = accounts-dashboard.html?new=PAY.
- Most used = tile opens + page visits counted in localStorage `lwbCkUse`, padded with `MOST_DEF`.
- Typing: parties, party actions, order no. as before; then matching tiles ("Pages" grid) and "More pages" from Module Search.
- Badge: Approvals count (LWBApprovals.load, approvals.js loaded on demand), cached 3 min in sessionStorage. No SQL.
- Tests: tests/cmdk (tiles by role, chips, typing, party search). Cache key erp-cmdk.js?v=20261218ic.
## Clean top bar, one date on the Dashboard, profit with ROI (18 Dec 2026, Mohit)

- Mohit: after the header only notifications, Call, M and Logout. `erp-shell.js` `slimTop()` (every page, computer + phone):
  every other top-bar button (search, New PO, WhatsApp share, team chat, What's new, View as, Live, Cashier, Profit switch,
  shortcuts) moves into a menu that opens on M, each with a label; buttons added later by other files are moved too
  (MutationObserver). Phone: Logout is also at the bottom of that menu. Login & Security (app MPIN) is an item there.
- Brand + date pickers leave the top bar: Dashboard = its top row (#dashboard .erp-pagehead), other pages = right side of the
  breadcrumb row. Range shown once next to the picker. On the Dashboard the home's Today / 7 / 30 chips
  ([data-lwb-period-chips], same LWBPeriod) replace the date picker.
- Dashboard: no Waiting approval pill (kept hidden for the approvals card), no Admin view drop-down, no today-date badge.
- Business Overview (`admin-business.js`): ROI ON / OFF button gone. Gross profit = before ROI; Net profit = Gross + company
  ROI − expenses, red / green with a % badge, "ROI +₹x" below. Range not repeated on Overview / Expenses / P&L. Outstanding,
  Stock value, Pending delivery, Cash + Bank carry a TODAY tag (they do not follow the dates). Profit switch OFF = Gross / Net
  show "₹ ••••", a tap shows profit until the switch changes. No SQL.
## Fix: Dashboard premium home did not show on the live site (18 Dec 2026, Mohit)
- Live serves the page as `/dashboard` (no .html), so erp-shell.js corp() `page==="dashboard.html"` was false: lwb-home.js
  never loaded and the Dashboard also got a "Home › Dashboard" breadcrumb. Now matched with `/^dashboard(\.html)?$/`
  (or `#dashboard` on the page). Rule: never compare `page` with "x.html" only. Cache keys v=20261218h3. No SQL.

## Dashboard premium home = the approved mockup (18 Dec 2026, Mohit)
- Mohit: the first design (mockup) is the right one; build the Dashboard like that photo. Computer only, phone unchanged.
- `lwb-home.js` rewritten. Greeting + Today / 7 days / 30 days / Custom chips (`[data-lwb-period-chips]`, they call
  `LWBPeriod.set`, repaint on `LWBPeriod.on`). Admin: Sales banner (period sales, orders / parties / salesmen from
  `#bzDash._M.L`, Collection = Accounts IN lines of `_M.acc`, Outstanding tile), approvals card, quick buttons, 4 cards
  (Orders, Cash in hand, Overdue, Pending dispatch), Shop by brand (`_M.brand` + `lwb_companies` name / colour, tap = Brand-wise
  row popup), Recent orders (last 6 `orders`, brand from `_M.CL`), Needs your approval (`window.__lwbApSecs`, set by
  dashboard.html `drawApPill`; ✓ / ✗ run the same `acts` as approvals.html, only for acts without a field / question).
  Tiles shown on the home (Sales, Outstanding, Cash + Bank, Pending Delivery) are hidden in Business Overview below.
- Styles: `lwb-premium.css` section 3. No SQL. Cache keys: erp-shell.js / lwb-home.js / lwb-premium.css v=20261218h2.

## Driver delivery: prototype screens 5 Unload, 6 Payment, 7 Return (18 Dec 2026, Mohit)

`driver-delivery.html` popup restyled as the approved prototype: green header "Unload / Payment / Return · Party" with a
muted bill line; the Delivery tab is merged into Unload (Item / Sent / Given table, Given = sent less this bill's
not-rejected returns with a red −n badge, Bill / return / Net rows, Full / Partial / Not delivered chips, "Next: Payment →").
Payment: "How did party pay?" chips (Cash, Cheque, UPI, Bank deposit, Credit; one online way per bill, as the RPC stores one),
cheque / UPI / bank photo, Bill amount / Collected / Short badge, "No payment" goes on to Return; after saving the
payment the Return step opens. Return: in-vehicle chip, item table with reason badges, Return value / Godown will check /
Net rows, "No return" + "Done · Next stop" (back to My Trip). No SQL; RPCs unchanged. Not built: party WhatsApp OTP
(needs a Meta-approved template), old-stock returns (no such return type yet).

## Driver trip: prototype screens 1, 2, 4, 8 + office (18 Dec 2026, Mohit)

Mohit wants every prototype screen as drawn. `driver-trip.html`: My trip header + Stops / Pending / To collect + one card per
party (📍 Saved / Not saved / Check), Gate pass box (vehicle, cases, load photo, big OTP boxes, Start trip), Register shop
with GPS accuracy + shop board / shop front photos, Trip done screen (cash, cheques, UPI/bank, credit/short, returns),
traffic delay badge in drive mode. Live Trips: header with alerts (no GPS 20+ min, returning with cash), 6 KPIs, vehicle
cards with cash, "Today's returns & money by party" table, map legend.
SQL (`lwb_driver_trip_v2_setup.sql`): `shop_photo2`, `far_m` per stop, `lwb_dtrip_shop_save(..., p_photo2)`, money hidden
while the payment-hide switch is ON. Not done: party Old due (ledger is not readable for a driver), party WhatsApp OTP,
cashier OTP, unload / payment / return screens restyle (driver-delivery.html, next).

## Calm Dashboard refresh (18 Dec 2026, Mohit)

- Mohit: the Dashboard reloaded the whole page every few seconds (other people's saves triggered ERPLive), which felt bad.
- Now (like Gmail / bank apps): on `dashboard.html` (ERPLive `CALM`, erp-shell.js) other people's saves never reload the page
  at once. The top "Live" chip turns blue "New · Update" (tap = update now); otherwise a quiet update runs at most once in
  5 minutes, only when the page has not been touched for 15 s. Your own save still refreshes at once. The page's ↻ clears the chip.
- No flash: role-dashboard.js `paint()` skips when the HTML is the same and keeps the Business Overview block (#bzDash) instead of
  showing "Loading business overview…"; admin-business.js skips the repaint/chart redraw when numbers are the same and does not grey
  out during an auto update. List / popup ids (LN, DN) restart each paint so the same data gives the same HTML.
- Test: `tests/dashboard-calm` (playwright). Other pages keep the old live refresh; can be made calm by `window.ERPLiveCalm=true`.

## Godown Manager tile menu on phone (18 Dec 2026, Mohit)

Mohit picked "screen 6" from the Godown Manager app design (thread: Design Godown Manager role app). For role `warehouse`
on phone / tablet (≤980px): bottom bar = Today · Loading · Inward (Purchase list) · Stock · More. More or ☰ opens
`gmTiles()` in `erp-shell.js`: big tiles in 4 groups (Daily work, Stock, People & vehicles, Me), only pages this login
may open (`menuForMe`); any other ticked page shows under "Other". "Full list" opens the old side menu. Desktop unchanged.
Test: `tests/gm-menu` (playwright). No SQL.

## Driver trip: prototype look (18 Dec 2026, Mohit)

Mohit: the merged v3 kept the old page look; he wanted the approved prototype look. `driver-trip.html` now has: dark green
turn card, bottom sheet in drive mode (minutes, km, arrival, Stop x of y, call + Google Maps buttons, **Slide when REACHED**
knob; a first-time shop opens Register shop), Saved / Not saved badges on stops, header Stops / Pending / To collect,
office Live Trips with map left and vehicles right on computer. No SQL.

## Driver trip v3: register new shop, cash in vehicle, cash with drivers (18 Dec 2026, Mohit)

Mohit asked for a Rapido-style driver flow (prototype approved in the project thread). Gate OTP, in-app map with Hindi voice,
Reached and party pins already existed; this adds:
- **Register shop**: at a party with no saved location, 📍 Reached opens a sheet: phone location becomes the pin, plus an
  optional shop-board photo (`<driver>/trip-<id>/shop-*.jpg` in `lwb-delivery-pod`) and landmark. Saved by
  `lwb_dtrip_shop_save` into `lwb_customer_master.shop_photo / landmark` (fills empty fields only). Stop card shows them.
- **Cash in vehicle** (driver): card on the trip (small while delivering, big on the way back / after close) with cash,
  cheques, UPI/bank and return cases, from the money not yet received in Driver Collections.
- **Live Trips** (office): KPIs Cash with drivers / Cheques / UPI-Bank / Returns coming, and a money line per trip.
- SQL: `lwb_driver_trip_v2_setup.sql` (trip JSON gets `landmark`, `shop_photo`, `money`, `ret` per stop; upload rule allows `shop-*`).
- Not done yet: party OTP at delivery (needs a Meta-approved WhatsApp template), cashier OTP (Accounts already receives
  driver money in Driver Collections).

## Driver trip v2: load check, goods per stop, party locations, Hindi voice, day-end close (18 Dec 2026, Mohit)
- Mohit: gate OTP when the vehicle leaves, tracking, first 📍 Reached saves the party location, next time turn by turn
  ("300 मीटर आगे लेफ्ट"), show the driver what goods were given per party, a photo to verify, show the next trip.
  Gate OTP, map, in-app route and 📍 Reached already existed (16 Dec); this adds what was missing.
- lwb_driver_trip_v2_setup.sql (redefines lwb_dtrip_ensure + lwb_dtrip_json: run it again after lwb_driver_trip_setup.sql /
  lwb_driver_trip_fixes_setup.sql):
  - Day-end close: a STARTED / RETURNING trip from an earlier day (started 6+ h ago) closes as `DAY_END` with a
    TRIP_AUTO_CLOSE bell (stops with no delivery entry counted). On 18 Dec three 16 Dec trips were still open, which blocked
    those drivers' new trips. A PO still undelivered goes on the driver's next trip (3-day pending rule).
  - Load check: lwb_dtrip.load_photo / load_ok_at; lwb_dtrip_load_check(photo) (driver, own READY trip, file must exist in
    bucket lwb-delivery-pod at `<uid>/trip-<id>/load-*.jpg`); upload rule lwb_dtrip_load_photo_upload via
    lwb_dtrip_can_upload(folder). New stops on the vehicle clear load_ok_at (check again).
  - lwb_dtrip_goods(): driver's open trip, loaded SKUs + cases per stop.
  - POD upload fix: policy lwb_delivery_pod_upload now uses lwb_driver_can_upload_pod(order) (SECURITY DEFINER). The old
    inline check read orders / dispatch_assignments as the driver, which the driver guard (lwb_driver_disallow_other_modules)
    hides, so every POD upload failed since 27 Oct (0 POD photos saved).
  - Party pins: lwb_party_pin_log + trigger trg_lwb_party_pin_log on lwb_customer_master (DRIVER / OFFICE / RESET / SYSTEM);
    lwb_party_pins() (Admin, Sales Head, Godown Manager), lwb_party_pin_reset(id) / lwb_party_pin_move(id, lat, lng)
    (Admin, Sales Head; never inside the godown circle).
- driver-trip.html: READY = 📦 Check the load (goods per party, tick, 📷 photo) before the OTP (page rule; if the upload fails
  the driver may start with the OTP and the gate sees "not checked"); next stop "Give here" list; "First time at this party"
  note when no pin; 🔜 Next trip card (today's Loading / loaded POs not on this trip); 🔊 Hindi voice turns (phone voice,
  speechSynthesis hi-IN, ~300 m + just before + arrival; toggle on the map, localStorage lwbTripVoice). Office: load check ✓ +
  photo on READY trips, 📍 Party locations sheet (Not saved busiest first / Check far Reached / Saved; Reset, Use driver point).
  Bug: page called toast() without defining it (every message threw); now defined.
- driver-delivery.html: Shop photo needed for Delivered / Part delivered (upload failure still allows submit without it),
  photo shrunk to 1600 px JPEG, Deliver without 📍 Reached tries the phone location once (pins a first-time party).
- gate-pass.html Trip OTP strip: driver load check ✓ + photo link / "not checked yet".
- Tests: tests/driver-trip/driver-trip-v2.test.mjs (PGlite, 6 tests).

## Premium look on computer + Dashboard premium home (18 Dec 2026, Mohit)
- Mohit approved a Flipkart / Amazon style design (emerald + gold, big search with gold button, menu bar, Sales banner,
  colour quick buttons) and asked to merge it with the old Dashboard's graphs and numbers. Computer only; phone unchanged.
- `lwb-premium.css` (link media="(min-width:761px)", loaded by erp-shell.js corp() after lwb-corporate.css): emerald top bar,
  white search with gold button block, gold New PO, light icon buttons, emerald menu bar with a gold line, open tab = pill.
- `lwb-home.js` (Dashboard only, 761 px and up): greeting + date, Admin Sales banner copying the Business Overview tiles
  Sales / Outstanding / Cash + Bank / Net profit (a tap opens the same list; Sales, Outstanding, Cash + Bank tiles below get
  `.lh-dup` and hide), Approvals card from `#apPill`, up to 10 colour quick buttons from the login's menu. Old Business
  Overview (charts, brand-wise, P&L, top SKUs, order flow, salesmen) stays below as it was. No SQL, no new data call.
- Cache key: erp-shell.js v=20261218pr on all pages.

## Rate card: Category picker with tick boxes (18 Dec 2026, Mohit)
- Mohit: the Category drop-down did not open, and wanted tick boxes on categories so the party photo has only those.
- Why it did not open: `erp-select.js` turns every <select> with 6+ options into a search pop-up added to <body>, which sits
  behind the Rate card <dialog> (top layer). Fix in `rate-card.js`: no <select>; own button + pop-up inside the dialog
  (`#rcCatW`) with a tick box per category, "All categories" and Done. Ticked categories (`catSel`) = only their packs on
  screen; 📷 Image with no pack ticked uses the packs on screen, so it sends only those categories. No SQL.
- Mohit: no "Grade A+ · Offer ₹x is higher" line under each pack (grade is in the header). That text now shows only in the ⓘ panel as "Rate from …".

## Phone: PO Save bar sat mid-page, order saved after one SKU (18 Dec 2026, Mohit)
- Salesman: in New PO / Modify, after one SKU the order "saved by itself". Cause: #836/#837 phone look gave every
  `.erp-main>*` a page-in animation with `animation-fill-mode: both`; the kept transform makes the element a containing
  block for `position:fixed`, so Order Entry's fixed Save bar (`body.compact-entry .actions`) was drawn near the bottom of
  the form, over the SKU line and "+ Add SKU". Tapping there hit Save Changes / Submit.
- Fix (`lwb-app.css`): fill mode `backwards` for the page-in and the bottom-sheet popup animation (no transform after
  the animation ends). Bar now sits at bottom:84px (above the raised gold New PO button). Cache keys: lwb-app.css v=20261218c, erp-shell.js v=20261218sb. Rule: never leave a transform /
  filter on a page wrapper that holds fixed bars.

## Order Entry Rate card: professional look, category wise (18 Dec 2026, Mohit)
- Mohit: rate card looked "cheap and local"; wanted the Flipkart Seller Hub feel. Requests / All / Never / 30+ / Who can change
  meant nothing on the main view: buying status only in the ⓘ (with change history). Category wise. Built on top of #838
  (tick packs, 📤 Send, 🕘 Sent kept as is).
- `rate-card.js` only (no SQL): new CSS (white, thin lines, blue accent, LWB teal + gold), header = party name + Grade chip,
  toolbar = search + Category picker + ROI switch (Admin). ⋮ menu (Admin / Sales Head) = Rate requests (count), Who can change,
  Party Rate Offer page. Packs grouped by SKU Master category with the size cut off (`250ML CSD` -> `CSD`, `catOf`); group
  header has a tick-all box. Never bought / last bought moved from the row into the ⓘ panel (`statusHtml`), for every role;
  rate history still Admin / Sales Head / allowed logins. Margin as a green / red badge. Phone: no Landing column, landing
  small under the margin. 📷 Image / 📤 Send and 🕘 Sent moved to the footer. Party image redrawn: teal header + gold line,
  category bands, luxurywristbrand.com footer. Screenshots: project files `rate-card-pro/`.

## Rate card: tick packs, send only those, keep every sent list (18 Dec 2026, Mohit)
- Mohit: in the Order Entry Rate card he sends the party a list of only some packs (pack, category, rate) and wants each sent
  list kept ("on this day we gave this party this rate").
- rate-card.js: ☐ per row + ☐ in the header (all rows on screen; packs with no rate cannot be ticked). Ticked -> the 📷 Image
  button reads "📤 Send N" and the image / text has only those packs, grouped by SKU Master category (catOf). No tick = the old
  image of the list on screen. Send view: 📤 Share (phone), 💬 WhatsApp text (wa-share.js popup, To = party from the Dial Book,
  moved inside the Rate card dialog so it is clickable; Esc closes only it), 📋 Copy, ⬇ Download. The first of these in a view
  saves the list once (lwb_rate_quote_save, via IMAGE / WHATSAPP / COPY / DOWNLOAD). Rates sent = saved party rates (unsaved
  edits are not in it), never landing / margin / ROI.
- 🕘 Sent (every role that opens the Rate card): lists of this party newest first (Admin / Sales Head all, others their own);
  tap = packs + rate then + "now ₹" when today's rate differs; "Tick these packs again" re-ticks them for a new send.
- lwb_rate_quote_setup.sql: table lwb_party_rate_quotes (RLS on, no direct access), lwb_rate_quote_save(p) (any active login,
  1-300 packs, repeated packs dropped), lwb_rate_quote_list(party) (last 50). Test: tests/rate-card/quote.test.mjs.

## Phone app look on every page + Tasks as a small strip (18 Dec 2026, Mohit)
- Mohit liked the phone look and asked it on every page, and the Dashboard task card small "like an icon" (banking-app style).
- lwb-app.css section 4 (all pages, phone only): page background, 20px titles, round cards (`.erp-card,.panel,.card,.stat`),
  44px fields with 16px text (no zoom on tap; not inside tables), 42px buttons, pill badges, `.erp-tcards` rows as cards,
  `.overlay/.modal-overlay` popups as bottom sheets (`laUp`), `.erp-ptabs` as swipe chips, bottom-bar links never boxed.
- Section 5: `.tks` (task-side.js) is one strip on a phone on every page: "Tasks" + Pending / Overdue / Done today; a tap on it
  toggles `.la-open` (list, tabs, Task Center link). On the Dashboard lwb-app.js moves it under the quick buttons (and back to
  `.tks-wrap` above 760 px). `#taskAlert` reminder lines become small chips in one swipe row (`body.la-on`).
- Checked: all 98 pages at 390 px have no sideways scroll; 1440 px unchanged (CSS media not applied). No SQL.
## Phone app look: Dashboard + PO list, phone only (18 Dec 2026, Mohit)
- Mohit: keep the running system, give the PHONE a professional app look (Flipkart / banking app feel); NO design change on
  the computer. Approved from phone screenshots (Admin, Salesman, Godown dashboards, PO list). Look only, no SQL, same data.
- New `lwb-app.css` (every rule inside `@media (max-width:760px)`, link tag also has `media="(max-width:760px)"`) and
  `lwb-app.js` (does nothing unless that media query matches; removes itself above 760 px). Loaded by erp-shell.js `corp()`,
  which also sets `body[data-la-role]` (the real role; `#dashboard.rd-admin` is on for every role, so do not read the role from it).
- Dashboard: `section.la-home` on top = greeting + date + role chip, search button (opens LWBCmdK), Admin-only money card that
  copies the `#bzDash` tiles Sales / Outstanding / Cash + Bank (originals get `.la-dup`, a tap opens the original tile), quick
  buttons = QUICK list filtered by `ERPShell.menuForMe(role)` (max 8), Approvals badge from `#apPill`.
- PO list (`warehouse-orders`): `tr.po-row` as a card (PO no + status badge, party, meta line, big amount, 6-step progress
  bars, actions in one row), `#poTabs` sticky pill chips. Shell: gold centre button in the bottom nav, press feedback, page fade.
- Next pages get the same look by adding rules to lwb-app.css only. Stage 1 data model SQL (batches / beats / approvals) is NOT
  merged; it waits for Mohit's OK.
## No left-right scroll at any width / browser zoom (17 Dec 2026, Mohit)
- Mohit: Party Master showed a sideways scroll bar after the redesign; asked for Flipkart Seller Hub behaviour (50%-200% zoom
  reflows, no side scroll) on every page.
- erp-shell.js `fitTop(top)`: `.erp-top[data-fit=0..6]` steps until the bar fits (1 name, 2 button labels + keys, 3 quick icons +
  narrower search, 4 Logout/Live off and Logout shown in the side menu via `body.erp-top-tight`, 5 smaller buttons, 6 avatar/logo off).
  Re-run by ResizeObserver + MutationObserver on the bar.
- erp-shell.js `fitTable(wrap)` for every `.erp-data-scroll` (compactTables): table wider than its box -> `.erp-tfit` (tight padding,
  selects max 130px, words wrap); still wider -> `.erp-tcards` (each row a grid card, `td[data-erp-l]` label from the header row;
  header row = last thead row or a first all-<th> row, marked `.erp-thr`). `#itemsTable` (New PO grid) only goes tight.
  Opt out: `data-noreflow`. `ERPFit.tables()` re-checks. Print shows the normal table.
- erp-shell.css: `.erp-main{overflow-x:clip}`, td words break only when a single word is wider than the cell (no "SURA T").
- customer-master.html phone card order fixed for the Grade column. Known: New PO item grid still scrolls inside its box at
  641-1099 px (admin profit columns); it has its own phone layout below 641 px. No SQL.
## PO / Sales list in the Flipkart Seller Hub "Orders" look (17 Dec 2026, Mohit)
- Mohit sent Flipkart Seller Hub Orders screenshots (hover menu Active Orders / Returns / Cancellations / Insights, "Forward Orders" +
  Warehouse picker, count tiles To Accept ... Upcoming, search icon, drawing on an empty tab) and asked the PO pages in that style
  with every function kept. Look only, same data, no SQL. Own LWB drawing and colours, no Flipkart logo / art.
- `warehouse-orders.html`: title "PO / Sales ▾" = Orders menu (hover on web, tap on phone; `pofkMenu`, `pofkGo`): Active POs,
  Drafts, Cancellations (tabs), Returns (driver-returns.html), Website Orders, Direct Vehicle, Insights: PO Dashboard, Late POs
  (late_delivery / late_approval tab). Links to pages hidden for the user (ERPShell.hiddenPages) are hidden. Salesman picker
  `#pofkSp` mirrors the hidden `spFilter` (`pofkPickSp` -> syncFilter). PO List / Dashboard / Direct Vehicle switch shows only on the
  Dashboard view (menu does it on the list). Tiles get a thin line between groups (`grp` in PO_TABS: before Out for delivery, before
  All). Empty tab = `pofkEmpty(tab)`: drawing + title + one line per tab (+ New PO on Draft / Approval Pending / All, Clear column
  filters when set). New `po-fk-orders.css` (after po-gold-theme.css). Phone: Updated / + New PO row hidden (bottom bar has New PO).
  Screenshots (mocked data): project files `po-fk-orders/`.

## Menu: old rate / SKU pages hidden, All Listings in their place (17 Dec 2026, Mohit)
- erp-shell.js MENU: Rate List, Slab Rate, SKU Master get `hide:1` (not in menu / Ctrl K, pages still open by link and keep
  their access rules). All Listings keywords include "rate list slab rate sku master" so search finds it. Inventory unchanged.
  Reached from All Listings: Slab Rate list button, ⋮ menu (Landing & scheme, Photo & sequence), Update rate / Edit SKU popups.

## Every master's Add / Edit popup in the same Flipkart look (17 Dec 2026, Mohit)
- After the SKU popup, Mohit asked the same look for every "first time add" master. New shared `lwb-fk-form.js`
  (`LWBFkForm.mount({card,title,grid,actions,primary,sections,tips,units,side,docs})`) re-dresses a page's own popup:
  header (‹ back, title, Save first in blue, Clear / Cancel), section tabs with filled counts, rows label | ⓘ | box | unit,
  red * from the label's "*", right panel = live name card + the page's photo / document uploads. Rows stay inside their
  own grid (e.g. fleet's `#form [data-drv]` still works); forms that re-render (fleet tabs) are re-dressed by an observer.
- Used in: customer-master (party), supplier-master, fleet-master (vehicle + employee), fixed-assets, users (Add user;
  Create Login is linked to its form with `form=`). Company / Brand stays an inline form (not a popup). No SQL.

## Add / Edit SKU popup in Flipkart "Add a Single Listing" style (17 Dec 2026, Mohit)
- Mohit sent Flipkart's single-listing form screenshots and asked the SKU popup to look like it, still a popup with the same fields and flow.
- New `sku-form-fk.js` (loaded by `sku-master.html` after master-popup) only re-arranges `#skuFormPanel`: header with ‹ back + title +
  Save / Clear / Cancel in one row, tabs per section with filled counts (green ✓ when complete), rows label | ⓘ | input | unit
  (INR, PCS, KG, PERCENTAGE), red * on required, right panel with live product title + "Front view" photo tile (opens the photo popup
  for a saved SKU). Phone: labels above inputs, side panel on top. No save logic or SQL changed.

## All Listings: stock, landing, grade rates and SKU on one page (17 Dec 2026, Mohit)
- Mohit wanted one page like Flipkart Seller Hub "All Listings" instead of four (Inventory saleable stock, Rate & Scheme landing,
  Slab Rate list, SKU Master), with edit buttons in the same place. His Flipkart screenshots: listing table, Update price popover,
  Update stock popover, Edit Listing side panel, ⋮ menu.
- New `listings.html` (Masters > All Listings, Admin + Sales Head): one row per SKU = photo + name (category, pcs, MRP, HSN, rate pack),
  Free stock (stock now − booked; same `lwb_inventory_ledger` today + `lwb_live_stock` as Inventory), last sale, Landing (same formula
  as rates.html `calcLanding`, incl. MEPD scheme), every grade / focus rate with margin (same colours as Slab Rate, ROI per grade),
  status badges. Tabs: All, In stock, Low, Out of stock, Rate not set, No rate pack, No sale 30+ days, Inactive. Search, category, sort, Excel.
  Row tap = side panel with stock, landing breakdown, all slab rates (grades + order size / transport) and SKU details.
- Editing reuses the existing pages' own popups and saves (no new save code): new `erp-embed.js` opens `rates.html?upd=<pack>&embed=1`
  (Update rate) or `sku-master.html?edit=<id>&embed=1` / `?new=1` (Edit / New SKU) in a see-through frame over the list; the frame tells
  the list "saved" (list reloads) or "closed". Same links without embed open the full page. `inventory.html?q=` fills the search.
- Rajnigandha SKUs show stock; their rates stay in Rajnigandha Rate List (link). No SQL.

## New SKU links to its rate pack by itself (17 Dec 2026, Mohit)
- Mohit asked if a new SKU added in SKU Master shows up by itself on its pack in Rate & Scheme (landing, increase, scheme, slab).
  It did only for Bulk add; the single "New SKU" form never linked, so 4 Coca-Cola SKUs had no pack (one, 250ML SALTY LEMON SODA,
  had a clear match: 250 ML KS MRP.10; the other three have no pack yet: 600ML CSD MRP 30, CAN 180ML CHARGE x2).
- sku-master.html `saveRateGroup`: a new / unlinked SKU is linked with `LWBPackMatch.match` (single clear match only) via
  `lwb_link_rate_skus`; the notice names the pack, or says no pack matches.
- rates.html `linkPendingSkus`: runs after every load (page open and after Save) for editors when SKU Link has no unsaved edits;
  links each unlinked active SKU to its single clear match (`suggestPack`) and shows a toast. Rajnigandha SKUs never match.
- Slab / grade rates, scheme, landing are per pack, so a linked SKU gets all of them. No SQL change.

## Speed: phone alerts, Live refresh, code files kept on the phone (17 Dec 2026, Mohit)
- Mohit: the ERP app was slow (web almost OK) and data should show at once. On 17 Dec the database (Micro, 1 GB RAM) ran out of
  memory and stopped answering 9:42-10:01 IST; Mohit moved it to Large (8 GB, 2 dedicated CPU) at 10:41 IST. Causes found in the
  logs: (1) every bell made the database call `lwb-web-push` (about 8 database reads each) even for people with no phone alerts:
  about 1,150 bells a day, only about 15 in 100 for people with alerts on; a burst of 40 urgent-order bells in one minute came just
  before the stop. (2) Live auto refresh: any save by anyone reloaded the whole list on every open ERP page within seconds.
  (3) About 1 MB of code downloaded / checked again on every page open.
- `lwb_speed_push_skip_setup.sql`: `lwb_push_enqueue()` (same as `lwb_pay_hide_setup.sql`'s version) now makes the phone-alert job
  only when the person has a subscription on https://luxurywristbrand.com; index on lwb_push_subscriptions(user_id, origin).
  Bells themselves are unchanged. If lwb_web_push_setup.sql or lwb_pay_hide_setup.sql is run again, run this file again after it.
- erp-shell.js `ERPLive`: the page remembers the words of the tables / functions it reads (party_payments -> party, payment).
  Another user's save whose names share a word refreshes the page as before (2-5 s, at most once in 20 s, spread over a few seconds);
  other saves wait for one shared refresh at most once a minute. Own saves unchanged. The erp-live event still fires for every note.
- sw.js: same-origin .js / .css with ?v=... and /vendor/ files are answered from the phone's cache at once and fetched fresh in the
  background (stale-while-revalidate, cache lwb-code-v1, one copy per file). Pages, data and unversioned files are never kept.
  Bump the ?v= when a page needs the new code in the same open (a file changed without a new ?v= is live from the next open).

## WhatsApp / website order: party's own grade rate and the order weight (17 Dec 2026, Mohit)
- Mohit: a party ordering from its own number (WhatsApp proves it; the website needs the WhatsApp code) should get the rate that runs
  for its grade, and the order weight should be added up automatically like in our system.
- `lwb_web_order_grade_rate_setup.sql`: `lwb_web_order_quote(party, items, transport)` = weight (cases x SKU unit_weight_kg), pallets,
  grade by `lwb_rate_grade_pick` (same ladder as New PO), rate = that grade's rate of the pack (`lwb_rate_slab_rates`), else the last
  PO rate; plus the "order X kg more for a better rate" hint (next grade of the party's ladder, same transport). Wrappers:
  `lwb_wa_order_quote(mobile, items)` (service role, WhatsApp) and `lwb_web_order_quote_web(p)` (anon, needs the verify token; else
  weight only). `lwb_web_order_po` now uses the quote's rates. `lwb_web_catalog` gives `kg` per product.
- WhatsApp (`lwb-wa-order`): a known party's cart (catalog or list) goes to stage `confirm`: bill with rate per line, amount, weight in
  kg + ton, hint, buttons Confirm order / Change / Cancel; "Confirm order" (or "ok"/"yes" typed) sends it. If the quote call fails
  the order goes as before. New numbers: weight in the cart, shop question, no rates. The grade name is never shown to the party.
- order.html: weight in the bottom bar; "Check your order" shows rate, amount, weight and the hint after the mobile is verified.
- Focus-party rate is not used here (`lwb_party_focus_today` needs a logged-in user). Transport is always DELIVERY.
- Tests: tests/whatsapp-order/party-rate.test.mjs (+ updated known-party tests), 35 pass.

## WhatsApp: order from WhatsApp's own photo catalog; chat in English / हिंदी / ગુજરાતી (17 Dec 2026, Mohit)

- Mohit wanted parties to order on 99926 99905 the way WhatsApp shops work: scroll product photos, + per product, send the cart. Catalog text in English. Chat starts in English with English / हिंदी / ગુજરાતી buttons; the choice is kept per mobile (session `lang`, kept after the 6 h expiry). Previews: project files `screenshots/whatsapp-catalog-english/`.
- `supabase/functions/lwb-wa-order/feed.js` (new): product list for Meta Commerce Manager, from `lwb_web_catalog()`. Title `250ML Thums Up (Case of 28)`, price = MRP in the name x pieces per case (a guide; the bill has the party's rate), photo from SKU Master, product_type / custom_label_0 = category. A product needs a photo, pieces per case and "MRP" in its name. Brands with any tobacco / pan masala product (Rajnigandha) are never in it: WhatsApp's Commerce Policy bans tobacco. Retailer id = `lwb-` + hash of the SKU name (renaming a SKU gives it a new id at the next feed fetch).
- Feed URL: `https://luxurywristbrand.com/api/wa-catalog` (`functions/api/wa-catalog.js` → Edge Function `?feed=catalog`, CSV).
- `logic.js`: input `{kind:'order'}` = cart from the catalog (`inputOf` reads Meta's `order` message). Known party: order at once; new number: shop name and area first. One `lwb_web_order_intake` per brand, note "WhatsApp catalog order[: party's cart note]". With secret `WA_CATALOG=on`, "Hi" sends a `catalog_message` and a line "To order RAJNIGANDHA, type "RAJNIGANDHA"" (typing a brand name opens its list chat). Without the secret, and when Meta refuses the catalog message (catalog not linked yet), the list chat runs. Also fixed: Coca-Cola's 12 categories now page with "More categories ▶" (TONIC and WATER were missing), Rajnigandha shows boxes instead of cases.
- Mohit's own steps (Meta, not code): `README_WHATSAPP_ORDER.md` → "WhatsApp catalog". Tests: `tests/whatsapp-order` (`catalog-lang.test.mjs`). No SQL.

## Ctrl K search: party → New order / Payment / Ledger (17 Dec 2026, Mohit)

- New `erp-cmdk.js` (loaded by `erp-shell.js` corp()): Ctrl K / Cmd K, or a click / tap on the top-bar search, opens one box over the page.
- Finds parties (`lwb_customer_master`, RLS scoped), and for the marked party lists New order (`order-entry.html?party=`),
  Receive payment (Admin / Accounts: `accounts-books.html?v=out&party=&pay=1`), Ledger (`accounts-books.html?v=led&party=`
  or `party-ledger.html?party=`), Outstanding, plus the party's last 5 orders (`warehouse-orders.html?find=<order no>`).
  Only pages the login's menu allows are offered; the pages check rights again. Pages / modules found with the same
  `findModules` as Module Search. Empty box: recent parties + quick actions. A word that matches nothing still goes to the
  Cashbook code / Payment hide word (`payWordOpen`).
- `accounts-books.html`: `?pay=1` opens the Receive popup for the party. `warehouse-orders.html`: `?find=` fills the PO search on All.
- `erp-keys.js`: Ctrl+K is now this search; `/` stays the page search. Test: `tests/cmdk`. No SQL.

## Corporate look on every page (17 Dec 2026, Mohit)

- Mohit: the whole system should look professional / corporate like a bank or MNC site (sent yonobusiness.sbi screenshots), in our green (teal) + gold. Design preview: project files `claude-design-demo/corporate/`.
- `erp-shell.js` `corp()` (runs on every page after the shell mounts, again after access refresh): computer (981 px+) gets a dark strip on top (System live, date, Shortcuts, WhatsApp Reports, Help & Complaints, A- / A / A+ text size in `localStorage lwbFs` → `--erp-zoom` on `.erp-main`, high contrast `lwbHc` → `body.erp-hc`), a logo + big module search (Ctrl K) + New PO (only when `order-entry.html` is allowed) in the top bar, and a menu bar (`.erp-hnav`) built from the same `menuForMe()` groups, each group opening a wide drop-down (`.erp-mega`, hover or click, Esc closes); the side menu is hidden there. Breadcrumb `.erp-bc` at the top of every page except Dashboard. Phone: logo in the top bar, side menu with name + A- / A / A+ on top.
- `bottomNav()`: now on every page, Dashboard too: Home · 2 daily pages · New PO (centre, only if allowed) · Menu (opens the side menu).
- New `lwb-corporate.css` (loaded by `corp()`): Inter font, neutral background, white 12 px cards, uppercase muted table heads, teal buttons, gold focus ring, round status badges. Presentation only; no SQL, no page logic.
- Cache key `erp-shell.js?v=20261217co` on all 88 pages.

## Claude design preview on the Dashboard (17 Dec 2026, Mohit)

- Mohit asked for a demo of Claude's own design on one page. New `claude-ui.css` (CSS only, loaded last in `dashboard.html`): Inter font with even-width digits, cool grey background, white cards with no gold top line, a coloured dot + coloured key number per card (Expenses amber, Outstanding red, Gross / Net Profit green, Net Profit card tinted), muted table headers, bold section titles, 44 px buttons on phone, teal focus ring, reduced motion. No JS or SQL change; drop the `<link>` to go back. Screenshots (mocked data): project files `claude-design-demo/`.

## Website order: Verify button next to Mobile (16 Dec 2026, Mohit)

- Mohit wanted the WhatsApp check next to the mobile box, with a known party's details filled in by themselves. Before: the code box was only in the review sheet, and a known party typed everything again.
- New `lwb_web_order_verify_setup.sql`: columns `token_hash`, `token_expires` on `lwb_web_order_otp`; `lwb_web_otp_verify(mobile, code)` (anon) checks the code with the same rules (10 minutes, 5 tries, a wrong code returns `{error}` so the try stays counted) and returns a 30-minute token (kept as a sha256 hash) plus `party {name, shop, city}` only when exactly one active party in `lwb_customer_master` has that mobile (`parties` gives the count). `lwb_web_order_submit` now takes `p.token` (good for 30 minutes, more than one order) or `p.code` as before, and answers `{error, need_verify}`. Party details show only after the right code. Tried on the test project (rolled back): wrong code, right code with party, code used once, token twice, bad and old token, no token, new number, code path, grants.
- `order.html`: Verify button in the Mobile box sends the code (Edge Function `lwb-web-order-otp`, not changed); a code row opens under the details, checks by itself at 6 digits, then "✓ Verified" and fills name, shop and area for a known party. Changing the mobile undoes the check. Send Order asks for Verify first; the review sheet has no code box now.

## Website orders need a WhatsApp code (bug check item 4, 16 Dec 2026, Mohit)

- Before: `order.html` (no login) could send an order with any mobile; for a known party's mobile `lwb_web_order_intake` made a pending PO in that party's name at once.
- New `lwb_web_order_otp_setup.sql`: table `lwb_web_order_otp` (server key only, code kept as a sha256 hash), `lwb_web_otp_reserve(mobile, hash)` (server key only: 45 s between codes, 4 an hour, 10 a day per mobile, 60 mobiles an hour for the whole site; 10-minute code), and `lwb_web_order_submit` now plpgsql: needs `p.code`, 5 wrong tries, a wrong / old code returns `{error, need_code}` instead of raising so the try stays counted. `lwb_web_order_intake` and WhatsApp orders (`lwb-wa-order`, channel WHATSAPP) do not change. Tried on the test project (rolled back): no code, wait, wrong code, right code (PO made), same code again, grants.
- `lwb_web_order_setup.sql` no longer defines `lwb_web_order_submit`, so running it again can not take the check away.
- New Edge Function `lwb-web-order-otp` (Verify JWT off, in `supabase/config.toml`): `{action:"send", mobile}` reserves, then sends the same Meta template as the login OTP (`WA_OTP_TEMPLATE_NAME`). Every send is one paid WhatsApp message.
- `order.html`: a WhatsApp code box in the review sheet. The main button reads "Get WhatsApp code" until a code is sent for that mobile, then "Confirm & Send"; Resend with a timer.

## Smaller items from the bug check (16 Dec 2026, Mohit)

- Calls that kept failing on live, now not made: `dashboard.html` asks `lwb_acc_shift_list` (cash box) only for Admin, Accounts, Cashier and Sales Head (the only roles `lwb_acc_shift_can_take` / `lwb_acc_shift_ok` ever allow); `warehouse-orders.html` `sendDelayAlerts` only for admin / manager / warehouse / accounts (as `lwb_order_delay_notify` allows) and not while viewing as someone.
- View as (view only): `live-location.js` does not start pinging, `gate-duty-nag.js` does not start, `dashboard.html` skips `lwb_task_due_bells`.
- `gate-duty-nag.js`: the 60-second check skips hidden tabs (their login can be out of date: the 401s on live), and an expired-login answer doesn't snooze the reminder.
- New `lwb_drop_duplicate_indexes.sql`: drops `idx_dispatch_order`, `idx_order_items_order`, `idx_orders_created_by`, `idx_orders_status`, each an exact copy of an `lwb_` index from `lwb_speed_setup.sql` (dropped only while the twin exists). Tried on the test project (rolled back). The 4 slower table rules from the database advisor are left as they are (not bugs).
- MPIN login and the Maps key for inactive users are in the login and security PR.
- Cache keys: `live-location.js` and `gate-duty-nag.js` `?v=20261216sz` (in erp-shell.js), `erp-shell.js?v=20261216sz` on all 88 pages.

## Orders, stock and search fixes from the bug check (16 Dec 2026, Mohit)

- Bug check doc items 20 to 25.
- `damage-register.html` New entry: "Saleable X CS" and the over-stock red mark show only to Sales Head / Admin (`appr`); the Godown Manager sees the pcs per case only, and an over-stock entry gets an alert without the number, so the blind night count stays blind (Mohit: fix all bugs). The page still reads `lwb_live_stock`, so the number is still in the network data.
- `dashboard.html` `#heroSearch` and `finance.html` `#fq` get `data-nosuggest`: the page's own result list and arrow / Esc keys work again; `erp-suggest.js` (#814) skips them.
- `erp-suggest.js` (v=20261216sy): Party / SKU lists are cached per login (`sessionStorage lwbSugM:<user id>`, user id read from the Supabase auth token) and recent searches too (`localStorage lwbSugR:<user id>:...`), so the next person on the same phone / PC doesn't see them; the old shared `lwbSugM` is removed. A list closed by Esc, Enter or a pick no longer re-opens when the lists finish loading (`cur.shut`, cleared by typing).
- Cache keys: `erp-suggest.js?v=20261216sy` (erp-shell.js, cashbook.html), `erp-shell.js?v=20261216sy` on all 88 pages.
- New `lwb_stock_audit_lock_old_save.sql`: logins can no longer call the old `lwb_stx_audit_save` (it skipped the "count every SKU" check of #802); `lwb_stx_audit_save2` (SECURITY DEFINER) still uses it inside. `stock-audit.html` has no fallback to the old save. Run this file again after `lwb_stock_transfer_setup.sql` or `lwb_security_restore_revokes.sql`. Tried on the test project (rolled back): save2 works as a Godown Manager.
- `sales.html` invoice date and `po-maker.html` `today()` use the IST day (were the UTC day before 5:30 AM).

## Driver trip fixes from the bug check (16 Dec 2026, Mohit)

- Bug check doc items 12 to 19.
- `driver-trip.html` Reached godown: when the page's own location fails (Android app WebView, #811), it uses the app's server location (`srvPos()`), as Reached already did. Before, the trip stayed Returning and the driver's next trip could not open.
- `driver-trip.html` and `gate-pass.html` office lists: a shown Gate OTP no longer stops the refresh. The code is kept for its 30 minutes (`shownCodes` / `GOTP` maps) and drawn on its trip card on every redraw, so Start without OTP / Close trip show at once.
- `driver-trip.html` driver: the OTP box is focused only the first time it shows; typed digits and focus are kept on every redraw, and an empty focused box no longer stops the refresh.
- `driver-trip.html` Reached: an app location older than 45 seconds is sent with accuracy 999, so the server (pins only at 150 m or better) never saves it as the party's pin.
- `driver-delivery.html` driver list: a delivery reported in the last 12 hours stays even after IST midnight, so payment / returns can still be entered for last evening's deliveries.
- `driver-trip.html` Gate OTP button: shown only to Admin, Sales Head and today's gate duty holder (`lwb_gate_me().is_holder` for Godown Managers); the server already refused the rest.
- New `lwb_driver_trip_fixes_setup.sql`: `lwb_dtrip_ensure` takes a per-driver transaction advisory lock (no "duplicate key" on `lwb_dtrip_open_one` when two screens refresh together), and a started trip's stop also counts as finished when its PO is no longer loaded / invoiced / dispatched (cancelled or taken off the vehicle), so the trip doesn't stay on road forever. Also defined in `lwb_driver_trip_setup.sql`: run this file again after it. Tried on the test project (rolled back).

## Money fixes from the bug check (16 Dec 2026, Mohit)

- Bug check doc items 7 to 11.
- `lwb_money_fixes_setup.sql`: `lwb_receipt_edit_check` now sets `needs_admin` for a locked payment entered on an earlier day or confirmed in the bank when its amounts / modes / date really change, not only when cash changes. Before, a UPI / bank payment showed 🔒 "Send to Admin" but the press tried a direct save that `lwb_money_lock_payment` refused, so nothing reached Admin. Remark / reference-only changes stay free. Tried on the test project (rolled back): same lines = false, UPI amount change = true, date change = true.
- Same file: `lwb_money_lock_entry` locks a cash book entry only when it was entered on an earlier day (rule C); a back-dated entry made today can be corrected today. Closed days stay locked by the day-close check.
- Both functions are also defined in `lwb_receipt_past_edit_setup.sql` / `lwb_money_lock_setup.sql`: run `lwb_money_fixes_setup.sql` again after either.
- `accounts-invoice.html`: orders, bills, Tally invoices and payments are read in pages of 1000 (the API gives at most 1000 rows per call; payments were sorted oldest first, so the newest ~490 were missing).
- `sales-outstanding.html`: payment lines are read 200 bills at a time and a full batch is split again, so no line is cut at 1000.
- `bank-statement.html`: "Confirm all sure" and the confirm box use the debit amount for money-out lines (were ₹0).

## Login and security fixes from the bug check (16 Dec 2026, Mohit)

- Bug check doc "Luxury Wrist Brand website: bug check, 16 Dec 2026", items 1, 3, 5, MPIN login and the maps key.
- `lwb_login_otp_enforce_setup.sql`: `lwb_maintenance_gate()` (PostgREST pre-request hook) now refuses any API call from a login that has not passed the OTP (`lwb_login_otp_ok()` false): HTTP 403, hint `lwb_otp`. Before, the OTP was only checked by the pages (`erp-shell.js` otpGuard), so a password alone opened the data through the API. Open without OTP: login page calls (user_profiles / lwb_user_page_access GET, lwb_login_otp_ok/today/remember, lwb_mpin_status/remove, lwb_reset_own_password, lwb_maintenance_status, lwb_view_as_end) and the Android app's own calls (lwb_track_me, lwb_driver_track_ping, lwb_gps_agree, lwb_task_my_sirens, lwb_task_siren_seen, lwb_task_update). On 16 Dec every live session without OTP was the Android app. View-as sessions are skipped. Any error in the check lets the call through. Realtime and Storage do not pass this hook. Other files that define the gate (maintenance, pay hide, view as): run this file again after any of them.
- Edge Functions `lwb-forgot-password-wa` (forgot password + Admin access code) and `login-whatsapp-otp`: a wrong-code try is counted with a conditional update (`.eq("tries", n)`), so many tries sent at once can no longer get past the 5-try limit.
- Edge Function `lwb-mpin-login`: the one-time link is opened with its own client (as `lwb-view-as`), so the OTP-session row is written with the server key. Before, `verifyOtp` signed the server client in as the user and the row could not be saved ("Login could not be opened").
- `view-as.js` + `erp-shell.js`: Logout while viewing as someone now ends the view AND signs Admin out on that device (before it put Admin's login back and opened Manage Users). ✕ Exit / Switch / Settings still go back to Admin. Admin's kept login (`lwbViewAsAdmin`) is also dropped when the view ends by a logout in another tab.
- `functions/api/maps-key.js`: the Google Maps key is given only to an active login (user_profiles.active).
- Cache keys: `erp-shell.js?v=20261216sx`, `view-as.js?v=20261216sx`.
- Not done here (need Mohit): web order check for `lwb_web_order_intake` (item 4), Supabase Auth CAPTCHA / rate limit against lockout abuse (item 2), making the repo private (item 6).

## Supabase apply: wait for database copies instead of failing (16 Dec 2026)

- On 16 Dec, "Supabase apply" on main failed 8 times ("canceling statement due to statement timeout", once "deadlock detected"); each needed "Re-run jobs", and `lwb_staff_app_board_setup.sql` was applied by hand. No SQL file was wrong.
- Cause: "System test" (every PR push) and "Daily backup" copy the live database with pg_dump, which holds a read lock on every table for 6 to 15 minutes. The apply job's first step ran `alter table lwb_sql_apply_log enable row level security` + `revoke` on every push; that needs the table to itself, so it waited behind the copy until the 2 minute statement limit (postgres role) stopped it.
- `.github/workflows/supabase-apply.yml`: before applying, waits (up to 20 min, every 20 s) while any other session has a transaction open for more than 30 s, then applies; the log table is only altered / revoked when it still needs it. No SQL file changed.


## View as: 👁 button in Admin's top bar + role chips + ⇄ Switch (16 Dec 2026, Mohit)

- Mohit wants to test every function as each role (driver, godown, cashier…) from his own phone. "View as user" (7 Dec, `view-as.js` + Edge Function `lwb-view-as`, read-only session) already did this but was only in Manage Users.
- `erp-shell.js`: Admin (not while viewing) gets a purple "👁 View as" button in the top bar on every page (icon only on phone); it loads `view-as.js` if needed and opens the picker.
- `view-as.js` (v=20261216va): picker role chips with counts (All / Sales Head / Salesman / Godown / Transport / Accounts / Cashier / Driver) instead of the role dropdown. Purple strip gets "⇄ Switch": Exit back to Admin on the same page and the picker opens again (`sessionStorage lwbVaPick`).
- Cache keys: `erp-shell.js?v=20261216vb`, `erp-shell.css?v=20261216va`. No SQL; view-only safety unchanged (database read-only for the view session).
## Search suggestions in every search box (16 Dec 2026, Mohit)

- Mohit: "search bar me 'Shree' likhun to neeche Shree Jagdish Stores, Shree Mamta ... sab suggestion aane chahiye, har ek search me".
- New `erp-suggest.js` (`window.LWBSearchSuggest`; `LWBSuggest` is the trip-suggest script), loaded by `erp-shell.js` (`?v=20261216sg` on all pages) and directly by `cashbook.html`. Works on every `type=search` box and text boxes whose placeholder / label / id says search, find, filter, खोज. Skips boxes with their own list (`list`, `role=combobox`, `aria-autocomplete`, `data-sku-pick`, `data-party-list`), Module Search, side menu Find a page, `data-nosuggest`.
- Suggestions: names on the page (kept even after the page's own filter hides rows), then Party Master + SKU Master (read once per tab, 30 min, RLS scope), empty box = last 8 searches of that box. Case-insensitive, every word anywhere, starts-with first; श्री / shri / sri = shree. ↑ ↓ Enter / tap picks and fires input + change + keyup. No SQL.
- Test: `tests/search-suggest` (`CHROME_PATH=... node --test`).

## My Trip: full-screen drive mode (16 Dec 2026)

- driver-trip.html: when the driver has a STARTED (or RETURNING) trip, `body.tp-fs` makes `#mapbox` fixed full screen: turn card on top, `#fsbar` at the bottom (stop, ₹, ✕ Close / 📍 Reached / ✓ Deliver).
- Opens by itself once per trip per session (`sessionStorage lwbFs<trip id>`); "▶ Start" button on the map opens it again; phone Back closes it (history state). Screen kept awake (Wake Lock) while open.

## Android app: page location gate off (16 Dec 2026)

- Inside the Android app (TWA, `ERPShell.isApp()`), Chrome's page geolocation can fail (POSITION_UNAVAILABLE) even with GPS on, while the native `DriverLocationService` sends GPS fine. `live-location.js` no longer shows the Location gate or sends OFF / DENIED inside the app.
- `driver-trip.html`: when the page has no GPS, uses `trip.driver_loc` (native app location, if under 3 min old) for the route and for 📍 Reached.
- Cache keys: `live-location.js?v=20261216lm4`, `erp-shell.js?v=20261216la`. Proper long-term fix: TWA location delegation in the APK.

## My Trip: tap a PO → order sheet (16 Dec 2026)

- `driver-trip.html`: Loading now (one pill per PO), trip stop rows and Done today rows open a sheet: items with cases (to load / loaded) and value, totals, next step and buttons (Navigate / Call / ✓ Deliver for a pending stop; Call / Payment / Return for a done one).
- `lwb_dtrip_order_setup.sql`: `lwb_dtrip_order(order_id)`, driver only, order must be assigned to the driver's mobile. Read only. Applied live 16 Dec.

## Location gate: unblock steps (16 Dec 2026)

- `live-location.js`: a site whose location is blocked never asks again, so 'Allow Location' alone did nothing (MEHUL VALVI's phone). The gate now lists Hindi steps (Chrome Site settings → Location → Allow; phone Settings → Apps → Chrome / LWB → Location). GPS-off shows its own one-line step. Cache keys bumped (`live-location.js?v=20261216lm3`, `erp-shell.js?v=20261216lg`).
- Order popup live map (`po-live-map.js`, v=20261216ph): when the vehicle GPS device is silent (>30 min) and the assigned driver's phone sent a location in the last 30 min, the phone is the truck on the map (badge "📱 Driver phone live"). New read-only RPC `lwb_po_driver_phone(order_no)` in `lwb_po_driver_phone_setup.sql` (same viewers as the map; applied live 16 Dec).

## My Trip: ✓ Deliver always shown (16 Dec 2026)

- `driver-trip.html`: the next-stop card showed ✓ Deliver only after 📍 Reached was saved. Reached needs phone GPS, so a driver with location off never got Deliver (LXY-01299, MEHUL VALVI). Now Deliver is always there; Reached stays first and highlighted while not done. A failed Reached toast says Deliver still works.
- In-app navigation (Porter / Rapido style) on `driver-trip.html`: road route from the driver's live phone location to the next stop (or godown when returning), next turn in Hindi + km, km / minutes left, arrival time. Google DirectionsService (traffic, finds an unpinned party by name), fallback OSRM public router (pinned party only). Re-routes when >70 m off the line, every 5 min otherwise.
- `lwb_driver_location_on.sql`: driver logins tracked again (`lwb_track_me` tracked only for role driver; `lwb_driver_track_ping` driver only). Other staff stay off (23 Nov switch-off). Applied live on 16 Dec.
- `lwb_driver_reached_godown_guard.sql`: Reached inside the godown circle is refused; 2 party pins that were saved at the godown were cleared. Applied live on 16 Dec.

## Driver Returns: "Count to verify" 14 but list empty under a brand (16 Dec 2026, Mohit)
- Bug: with brand COCA-COLA picked, the Count to verify tab showed 14 but the list said "No return count to verify". The 14 were no-bill gate returns (GR-0001..GR-0014, all COCA-COLA). The count was not brand filtered; the list filtered by the brand of the PO (`OB`, from order_items), and a no-bill return has no PO, so every one was hidden.
- Fix (`driver-returns.html`): each return count gets its brand from its own SKU lines (`v._br` via `LWBBrand.skuMap`), `vBrand()` used for both the count and the list, so they always match. No SQL.

## Rate card: 📷 Image (pack + rate only) and "With ROI" switch back (16 Dec 2026, Mohit)
- Mohit: "rate card ka photo khali chahiye, rate aur name" + "ROI ka option kyon nikal gaya".
- ROI: #739 (7 Dec) hid the "With ROI" toggle (landing always without ROI; "Use ROI ₹5" only on a row whose rate Admin changes). Now the toggle is back for Admin (default OFF): ON = every pack's landing − company ROI (`roiView`), "No ROI" for No-ROI categories; red "ROI ₹X used" lines unchanged.
- 📷 Image (everyone who sees the card): canvas PNG of the packs on screen (search / chip), saved rate only: party name, brand, date, PACK / RATE ₹. Phone: Share sheet; computer: Copy / Download. No SQL.

## Location mandatory again (16 Dec 2026, Mohit)
- Owner: "location mandatory; no location = no other access". `erp-shell.js` calls `liveLocation()` again and
  `live-location.js` has `GATE_ON=true`: phones (not desktop) in work hours (Live Tracking settings, 08:00–21:00,
  roles accounts/driver/manager/sales/transport/warehouse; Admin never) send location every 25 s / 50 m and get the
  full-screen "Location चालू करें" lock when permission is denied or GPS is off. Admin bell alert stays paused.
  erp-shell.js?v=20261216lm2, live-location.js?v=20261216lm2. Lock screen: English only, title + status (Permission: Denied / Location: Off) + "Allow Location".

## Trip map: Google map + driver's phone live location (16 Dec 2026, Mohit)
- `driver-trip.html`: Google map (GoogleMutant roadmap + TrafficLayer, same key as GPS Vehicles) via new
  `functions/api/maps-key.js` (any ERP login; returns env `GOOGLE_MAPS_KEY`). CARTO only until Google loads.
- Driver: own live blue dot + accuracy circle + heading from the phone (watchPosition), map follows on the
  way; ◎ button = back to my location. Office: driver trucks from phone location (live-location.js ping), refresh 15 s.
- Reflect vehicle GPS removed from trips: trigger `trg_lwb_dtrip_on_gps_back` / `lwb_dtrip_on_gps_back()` dropped
  (`lwb_driver_trip_setup.sql`); trip auto-closes only on the driver's phone inside the godown circle.

## Driver home = today's work only (16 Dec 2026, Mohit)
- Mohit: driver page had too much scroll and old deliveries; show only today's work: total / pending / delivered, which vehicle is loading (short), and the trip location once loading is done. Old history later only with permission (not built yet).
- SQL `lwb_driver_today_setup.sql`: `lwb_dtrip_today()` (driver only): today's POs with state LOADING (transport_allocated / loading), PENDING (same rule as the trip stops), DELIVERED / PARTIAL / NOT_DELIVERED (report today IST), OFFICE (Admin Delivered mark today).
- `driver-trip.html` driver view: 3 tiles (Today total, Pending, Delivered + not delivered), "📦 Loading now" vehicle chips, trip (map first on phone), only the stops still ahead, "✔ Done today" list. `role-dashboard.js` driver(): a driver login goes to driver-trip.html (card view kept for Admin preview; ?v=20261216dt). `driver-delivery.html`: a driver sees only POs in `lwb_dtrip_today`. Screenshots (mocked data): project files `driver-trip-today/`.

## Gate Pass: pallets back at the gate + party / vehicle pallet balance (16 Dec 2026, Mohit)
- Mohit: a vehicle takes e.g. 20 pallets to KHANA ENTERPRISE and comes back with 11-12; today's Gate Pass holder must count and approve it at the gate, so each party and each vehicle / driver has a pallet account. Same day: a party may send old pallets back with its own vehicle (e.g. 50 pending, 30 P + 20 S back): gate writes it with photos, the Sales Head verifies, then the party balance goes down.
- SQL `lwb_gate_pallet_setup.sql` (test `tests/gate-pallet`, PGlite, 4 tests): trip = POs out the same IST day on the same vehicle. `lwb_gate_pallet_checks` (one per checked trip), `lwb_gate_pallet_board(days)` (trips, vehicles, party balances from the Sheet & Pallet Ledger, pallets on POs waiting at the gate, party-vehicle returns, party names), `lwb_gate_pallet_check(p)` (holder / Admin; writes `orders.sp_ret_pallets / sp_ret_sheets` = same as the PO Pallet popup, ledger PARTY_IN source ORDER_RETURN with vehicle; re-count same day, older = Admin; bell GATE_PALLET to Admin + Sales Head when some stay with parties). `lwb_gate_pallet_ins` + `lwb_gate_pallet_in_add(p)` (gate holder / Admin / Sales Head, 1-6 photos in private bucket `lwb-gate-pallet-photos`, bell GATE_PALLET_IN) + `lwb_gate_pallet_in_verify(id, ok, note)` (Sales Head / Admin; OK = ledger PARTY_IN source GATE_IN, ref GATE-id; not OK = bell back to the gate). `lwb_gate_log.kind` + PALLET_IN.
- `gate-pass.html`: tab "▦ Pallets" with Vehicles back (per party Given / Back P / Back S / Left, live totals, Approve pallets) · Party vehicle (＋ Party pallets in, Verify / ✕ for Sales Head) · Balance (by vehicle / driver with "not counted" trips, by party with search) · Checked (↻ re-count). Out tab: "▦ 20 P" badge per vehicle and the pallet tick becomes required when the POs carry pallets. Bell kinds / routes in erp-operations-notifications.js. Screenshots (mocked data): project files `gate-pallet/`.
## Damage Register + blind night audit (16 Dec 2026, Mohit)
- Mohit: godown stock gets damaged / leaks / breaks / goes gasless, or good stock gets loose packing. Enter pcs + cases with photos, Sales Head approves. In-house and market damage / leakage / breakage = Destroy; purchase-time damage = Claim to company; all gasless = Claim; loose = Repack back to saleable. Today + till-date totals, pending destroy / claim / repack. Company pays ~0.15% of turnover as damage allowance (no manual claim): shown as info. Night audit: Godown Manager counts every SKU, set-aside stock not counted, cannot change after submit. Remove useless data from the dashboard.
- SQL `lwb_damage_register_setup.sql` (test `tests/damage-register`, PGlite, 5 tests): bucket LOOSE (bucket CHECKs rebuilt, named `lwb_stock_moves_from_ck / _to_ck`; an older setup file re-run would drop LOOSE again), `lwb_stock_moves.dmg_src` INHOUSE / MARKET / PURCHASE (old rows: RETURN_IN = MARKET, inward_id = PURCHASE, else INHOUSE, `lwb_dmg_src_of`). `lwb_dmg_route(src,bucket)` DESTROY / CLAIM / REPACK. `lwb_dmg_pool()` balance per source + type + SKU. `lwb_dmg_entry(p)` (godown: Saleable -> Damage / Leakage / Breakage / Gasless / Loose, PENDING), `lwb_dmg_close(p)` (Destroy needs witness; checked against that source's balance and the bucket), `lwb_dmg_board(from,to)` (skus, pending, history, allowance = Goods Inward value this month per company, work = purchase bills not checked in 3 days, returns to count / verify, tonight's audit). Approval / cancel = `lwb_stx_decide` / `lwb_stx_cancel`. `lwb_stx_adjust` counts LOOSE as held (not saleable).
- Audit: `lwb_stx_audit_pending` = every waiting move out of saleable (was only audit loss), so stock put aside and waiting is not "short". `lwb_stx_audit_sheet` gives no system / pending to a Godown Manager until submitted (blind). `lwb_stx_audit_save2` = guard + old save: a Godown Manager must count every active SKU with stock before Submit (`lwb_stx_audit_missing`). stock-audit.html uses save2, forced blind note, "✓ Counted".
- Page `damage-register.html` (menu Stock & Dispatch > Damage Register, Inventory tab "Damage", Gate Pass "🧾 Damage" button): Today's work chips, 5 KPIs, allowance line, tabs To do (Destroy / Claim / Repack groups, Repack shows boxes needed per pack), Approvals (Approve all), History. Photos (`STOCK_MOVE` docs) compulsory on entries and destroy. `?new=gasless` opens the entry. stock-transfer.html status table shows only columns that have a value. erp-shell ?v=20261216dr.
- Same day, Mohit ("why the whole list on the dashboard?"): page has no list on it: one ➕ Damage / Leakage / Gasless button, a row Destroy / Claim / Repack / Approve / History (counts), 5 total tiles, allowance line; each button opens its list in a popup (Destroy / Claim / Repack groups with their button, boxes needed; Approvals with Approve all); History = ERPList popup. `#destroy|#claim|#repack|#approve` open the popup. Godown Manager dashboard (role-dashboard.js warehouse): top = totals only (Pending orders, In loading, Delivered (loaded last 7 days), Delivery left, Returns; tap = list popup) + one row Damage / Gate Pass / Night Audit / Damage Register; the old work cards are folded under "My work details".
- Screenshots (mocked data): project files `damage-register/v2/`.

## Staff App Use board (16 Dec 2026, Mohit)
- Mohit: one Admin view of all ~42 staff: who has the app / login, who used it today, online / inactive, what each one is doing; drivers first, so he knows which driver can be given a trip and gets every driver on the app.
- SQL `lwb_staff_app_board_setup.sql`: `lwb_staff_app_board()` (Admin only, read only). People = active Employee Master rows + active logins that are not employees (login of an employee = user_id link, else same 10-digit mobile, else same name). Last seen = newest `auth.sessions` refresh; "Android app" = a session with user agent Dalvik; push = `lwb_push_subscriptions`; code given = live `lwb_pw_reset_codes`. Status ONLINE (seen < 75 min) / TODAY / IDLE (< 7 days) / INACTIVE / NEVER (login, never signed in) / NO_LOGIN. Today's work = rows made today (IST) in orders, delivery reports, driver reached, dtrip start / close, dispatch assign / loading done, cash entries, payments, goods inward, market report, task updates, collections, returns, labour, gate duty. Driver block: loads waiting (`lwb_dtrip_pending`), today's loads, delivered today, vehicle, open / today's trip, ready = Driver-role login + signed in + seen in last 2 days, else the reason.
- Page `staff-app.html` (Admin > Staff App Use): tiles (total, login made, used today, online, not opened today), driver card (Ready x / y, "load but no app" red), all staff list with group chips, search, status filter; actions ➕ Login बनाएँ (users.html?emp=<staff id> fills Add New User), 🔑 Code / Login (users.html?u=<id>&a=app opens the panel without Pages), 💬 WhatsApp nudge, 📞. Auto refresh 2 min. Screenshots (mocked data): project files `staff-app-use/english/`. Page text all English (Mohit, 16 Dec: no Hindi in the app); What's new panel now opens in English by default (हिंदी button still there).

## Driver trip, Porter / Rapido style: gate OTP, route map, auto return (16 Dec 2026, Mohit)
- Mohit: like Porter / Rapido: OTP at pickup, full route map, "destination done" at each stop, return to godown automatically. He decided: the OTP is given by the Gate Pass person who sends the vehicle out; NO party OTP (16 Dec).
- SQL `lwb_driver_trip_setup.sql` (test `tests/driver-trip`, PGlite, 4 tests): `lwb_dtrip` (one open trip per driver: READY -> STARTED -> RETURNING -> CLOSED). Stops = driver's loaded POs (dispatch driver mobile, loaded last 3 days) with no delivery report / Admin Delivered mark, sorted godown -> nearest pinned party; no pin = last. `lwb_dtrip_ensure` makes / refreshes the READY trip and moves STARTED -> RETURNING when every stop is done. `lwb_dtrip_my()` (driver), `lwb_dtrip_live(day)` (Admin / Sales Head / Godown Manager / gate holder). `lwb_dtrip_gate_code(trip)` = 4-digit code, 30 min, only `lwb_gate_can` (today's holder, Sales Head, Admin); `lwb_dtrip_start(code)` (5 wrong tries). `lwb_dtrip_admin(trip, START|CLOSE)` Admin backup. `lwb_dtrip_back(lat,lng)` closes inside the godown circle (max(godown_radius_m, 300)); trigger on `lwb_gps_events` BACK_GODOWN closes the vehicle's returning trip. Bells TRIP_START / TRIP_RETURN / TRIP_BACK to admin, manager, warehouse.
- Page `driver-trip.html` (menu "My Trip / Live Trips", roles admin manager warehouse driver): driver = gate OTP boxes -> map (Leaflet / CARTO) + next stop card (🧭 Navigate = Google Maps directions with live traffic, 📞 Call, 📍 Reached = `lwb_driver_reached`, ✓ Deliver = driver-delivery.html?order=) + stop strip + full route link -> Going back to godown (phone GPS auto close). Office = KPIs, trip cards with progress, 🔑 Gate OTP, Admin start / close, map with driver phone points (`lwb_staff_location`). Gate Pass page: "🔑 Trip OTP" strip for READY trips (holder / Sales Head / Admin). driver-delivery.html: "🚚 My Trip" button. erp-shell ?v=20261216tr. Screenshots (mocked data): project files `driver-trip-live/`.

## Landing Rate card on staff WhatsApp (16 Dec 2026, Mohit)

- Admin / Sales Head: WhatsApp 99926 99905 > Hi > More Services > "📋 Landing Rate" (or type "landing") gives a photo card
  of every active pack: PACK | GR | LANDING | BASE | MARGIN for today (negative margin red, packs with no Base show —).
- Formula = rates.html calcLanding (PO Maker LANDING sheet), today's MEPD scheme of the pack's SKU categories applied (* on the card).
  Checked: all 26 landing values match the last saved Rate List snapshot.
- `lwb_wa_staff_landing_setup.sql`: `lwb_wa_staff_landing(p_user)` (service role only; admin/manager only) gives packs + settings + today's schemes.
- `supabase/functions/lwb-wa-order/landing.js` (pure calc + SVG card + text fallback); index.ts renders PNG with resvg-wasm + Roboto,
  uploads to Meta media and sends type image. If the photo fails, the same rates go as text.
- Tests: tests/whatsapp-order/landing-card.test.mjs.
## What's new = Admin only (16 Dec 2026, Mohit)
- Mohit: system change notes were reaching every role; only Admin should ever see what changed in the system.
- `erp-shell.js` loads `whats-new.js` only for role admin; `whats-new.js` init / list return nothing for any other role (no ✨ button, no red count, no popup).
- `functions/_middleware.js`: `/whats-new.json` is served only when the request carries a login token for which Supabase `lwb_is_admin()` is true (else 404, `no-store`); `whats-new.js` sends the token. No SQL change.
- Tests `tests/whats-new` (5): non-admin roles get nothing and never download the list; admin panel as before; server gate 404 / 200.

## ERP on WhatsApp for staff, SBI-style menu (16 Dec 2026, Mohit)
- Mohit: like SBI WhatsApp banking, staff send "Hi" to 99926 99905; first time verify the number; then role-wise menu (Admin all, Salesman only his data), date pick (today / yesterday / month / previous month / FY / custom), orders, pending, delivered, outstanding.
- Meta: app 1442079171401437 now has the WABA webhook (callback https://luxurywristbrand.com/api/whatsapp, field messages, set 16 Dec via Graph `/{app}/subscriptions` with the app token); `WA_APP_SECRET` added by Mohit. So incoming messages reach `lwb-wa-order` for the first time (customer order chat goes live too).
- SQL `lwb_wa_staff_bot_setup.sql` (service_role only): `lwb_wa_staff` (verified numbers, code hash, 5 codes/hour, 5 tries, 10 min). `lwb_wa_staff_who(mobile)` = one active ERP user with that Login Mobile; `lwb_wa_staff_new_code` / `_check_code` / `_logout`; `lwb_wa_my_orders()` = website order scope (Admin-private POs, brand scope; sales role = own created / own sales_person / field salesman parties); `lwb_wa_staff_report(user, kind, from, to)` runs as the user (sets request.jwt.claims) for summary / orders / pending / delivered / outstanding (ledger balance, salesman own parties) / payments / cash (`lwb_acc_dashboard`).
- `supabase/functions/lwb-wa-order/staff.js` (tests `tests/whatsapp-order/staff-menu.test.mjs`): welcome with 3 quick buttons + "और सेवाएँ" list per role, date list like SBI "Select Duration", typed words ("kal ke order", "outstanding", "01/12 - 15/12"), report text with ₹ Indian style; Godown Manager sees no rupees; Driver / Transport get no menu. `index.ts`: staff numbers go to the staff menu before the order chat; the code goes with template `lwb_login_otp`.

## PAN of every other bill name of a group party (15 Dec 2026, Mohit)
- Mohit: a group party (SHREE JAGDISH TRADERS, GST on the main party, pakka bills) also buys kachcha in other Tally names (ROHIT TRADERS, ARATI TRADERS); PAN of each such name is a must; ledger stays on the main party.
- SQL `lwb_party_bill_name_pan_setup.sql` (test `tests/party-bill-name-pan`, PGlite, 3 tests): `lwb_tally_party_map.pan / pan_set_by / pan_set_at`. `lwb_party_bill_names()` = names under each main party (top of the group links) that are not Party Master parties themselves (salesman: own main parties). `lwb_party_bill_name_set(main id, name, pan)`: PAN must + format; a new name is linked via `lwb_party_group_set` (Admin / Accounts only); same PAN inside one group ok, on another party / group refused.
- `party-owner.html`: per main party a "👥 N other names · M PAN pending" button opens a panel (name, PAN, Save; Admin: + Add new name with PAN). Chip "Other names: PAN pending" (hidden at 0). Screenshots (mocked data): project files `party-gst-pan/6..8-*`.

## Parties split into GST / PAN only (15 Dec 2026, Mohit)
- Mohit: many parties are GST registered and many have only a PAN card; keep them separate.
- SQL `lwb_party_gst_pan_type_setup.sql` (test `tests/party-gst-pan`, PGlite, 5 tests): `lwb_customer_master.tax_reg` ('GST' / 'PAN' / NULL = not given, check constraint). `lwb_gstin_ok`, `lwb_pan_ok`. Trigger `lwb_customer_tax_reg_sync` keeps it right on any GSTIN / PAN save (valid GSTIN -> GST + PAN from GSTIN letters 3-12 when blank; GSTIN removed -> PAN or NULL; PAN removed -> NULL). Existing parties sorted once. `lwb_party_tax_list()` (Admin / Sales Head all, salesman own; owner_pending flag) and `lwb_party_tax_set(id, type, number, name)` (GST: GSTIN format, PAN auto; PAN: PAN format, GSTIN cleared; same number on another active party refused; with a name it also does the owner-name save of `lwb_party_owner_set`).
- `party-owner.html` = "Party Owner + GST / PAN": chips Owner name pending / GST / PAN only / Not given / All with counts; per row GST | PAN toggle + number (15 letters switches to GST by itself) + Save + live check (✓ PAN from GSTIN). Owner name input only for owner-pending rows. Menu title renamed in erp-shell.js. Screenshots (mocked data): project files `party-gst-pan/`.

## Security hardening part 2 + PR SQL tried on the test project first (12 Dec 2026, Mohit)
- Mohit: fix the Supabase advisor warnings, "as much protection as you can". Advisor before: 0 ERROR, 826 signed-in + 30 anon SECURITY DEFINER warnings, 2 mutable search_path, leaked password protection off (156 "RLS on, no policy" are INFO = deny-all by design).
- `lwb_security_harden_2.sql`: 98 SECURITY DEFINER helpers that no html / js / ts / kt file, policy, view, default, check, cron job or SECURITY INVOKER body names are closed to PUBLIC / anon / authenticated (service_role kept; other definer functions still call them as owner). 15 definer trigger functions closed the same way (triggers need no EXECUTE). `lwb_add_opening_stock`, `lwb_driver_list_assigned_orders`, `lwb_post_goods_inward` x3 closed to anon only. `set_sales_return_approval_requirement` / `validate_sales_return_qty` get `search_path = public, pg_temp`. Left open to anon on purpose: login, maintenance, web catalog / order, GPS device (secret), policy flag helpers. The ~710 page RPCs stay (each checks the role inside).
- `.github/workflows/auth-hardening.yml` (runs when it reaches main / by hand): Management API PATCH `password_hibp_enabled: true` (Pro plan).
- System test workflow now also runs on PRs that touch root `*.sql`: `.github/scripts/test-db-pr-sql.py` applies the PR's added / changed root SQL to the TEST project after the structure load, then the robot runs. PR runs do not write to the live report. New robot check: every `rpc("lwb_...")` in the pages must be executable by authenticated (or anon) on the test project.

## System test robot + security fix (12 Dec 2026, Mohit)
- Mohit: test every function by itself (cash in -> cash up, stock in / out, bill -> ledger), per role, plus cyber security; one Pass / Fail report with the reason.
- Separate Supabase project `lwb-erp-test` (ref apvedkueftoeywfgslox, Mumbai) made by Mohit. Workflow `.github/workflows/test-db-schema.yml` ("System test", nightly 2 AM IST + by hand + on PRs that touch it): pg_dump schema-only of live public schema + grants + storage buckets / policies (NO data) -> side branch `test-db-schema-files` -> `.github/scripts/test-db-apply.py` drops and reloads the test project (refuses live ref), stubs `net.http_post` (no WhatsApp / push), seeds `tests/system/seed.sql` (7 robot logins robot.<role>@test.lwb, fresh random password each run, MAIN warehouse, 3 SKUs, 2 parties, supplier, cash heads).
- Robot `tests/system/run.mjs` (Management API): function tests in rolled-back transactions on the test project (Cash In / Out / cancel, Goods Inward, damage request + approve); role access (who may / may not call cash entry, inward, stock move, role change); security (RLS on every live table, anon-open functions, anon row reads, sales calling admin functions, secrets in html / js, site headers, Supabase advisor); recon on LIVE read only (yesterday close = today open, no minus stock). Results -> `results.json` on the side branch and one row in live `lwb_system_test_log` (newest 60 kept).
- SQL `lwb_system_test_setup.sql`: table `lwb_system_test_log` (RLS on, no grants) + `lwb_system_test_runs(limit, id)` (Admin only). Page `system-test.html` (Settings > System Test Report): tiles, 4 area cards, role tabs, Fail first with reason, old runs list.
- Security fix (PR #790, `lwb_security_restore_revokes.sql`): 374 internal helpers (incl. `lwb_acc_reset_take` that could DELETE any table without login) closed to anon + authenticated; 818 more closed to anon only. Anon-executable functions on live 740 -> 89.

## LWB loading sign on every page (11 Dec 2026, Mohit)
- Mohit: wanted a branded loading sign (like Amazon's turning one) with the LWB logo while data loads. Showed 4 options (ring, blink, bounce, coin); he picked 1 = gold ring + pulse.
- `lwb-loader.js` (loaded by erp-shell.js on every ERP page; cashbook.html + order.html add it directly): a MutationObserver finds any element whose whole text is "Loading… / Loading... / Checking … / Connecting … / Fetching …" and decorates it, text unchanged: page-size message (#loading, block in body, wide plain box) = big 84px logo ring above text; table cell (colspan >= 2 or wide) = small ring + text + 3 shimmering skeleton bars; anything else = small 28px ring before text. Skips option/select/input. `LWBLoader.html(text)`, `.skel(n)`, `.decorate(node)` for page code. Inner text span has class `lwb-t` so it is never re-decorated (else endless loop).
- `erp-shell.css`: the boot "Loading…" (pages with `erp-shell.js data-auto`) is now the same logo + gold ring (html::before ring, html::after logo + text). Logo file `assets/lwb-loader.webp` (lwb part of assets/home/lwb-logo.webp, 200 px). erp-shell js/css ?v bumped to 20261211ld on all pages; `_headers` no-cache for /lwb-loader.js.

## Daily bank statement: payer memory, one-tap Confirm, daily tasks + money lock (11 Dec 2026)
- Mohit: Accounts uploads every bank's statement daily; the ERP should say which party / bill each credit is so Accounts only presses Confirm (party ledger gets the payment); unplaced lines stay as a task; daily upload task. Same day: once a payment is confirmed in the bank it must not change, and a cash book entry made today must not change tomorrow.
- SQL `lwb_bank_daily_match_setup.sql` (test `tests/bank-statement/bank-daily.test.mjs`, PGlite, 4 tests): `lwb_bank_payer(narration)` -> {key, name} (UPI handle + payer bank, NEFT / RTGS account no., IMPS name + bank, any VPA); table `lwb_bank_payer_map(pkey, party, company_id, n)` filled by trigger `lwb_bank_payer_learn` when a money-in line is matched to a party payment or booked as PARTY (undo takes it off); filled once from old matched lines. `lwb_bank_payer_sure(key)` = one party only and 2+ times (account no. / IMPS once). `lwb_bank_stmt_hints(bank)` (Admin / Accounts). `lwb_bank_automatch2(bank)` = when several ERP entries have the amount near the date, the one of the sure party. `lwb_bank_rematch(bank)` both passes (page calls it after an upload). `lwb_task_bank_sync()`: `BANK_UPLOAD` (Accounts, else Admin; one step per active bank, ticked when uploaded today or statement reaches yesterday; closes by itself) and `BANK_SUSPENSE` (Accounts + Admin; open lines, oldest 25 as steps, due = upload day + 2; closes when Suspense is empty). Cron `lwb_bank_daily_sync` (3-59/10 min) rematches every bank as Admin then the tasks.
- SQL `lwb_money_lock_setup.sql` (test `tests/bank-statement/money-lock.test.mjs`, PGlite, 2 tests): triggers `lwb_money_lock_payment` (lwb_tally_payments), `lwb_money_lock_entry` (lwb_acc_entries), `lwb_money_lock_verify` (lwb_acc_verify). Refused unless Admin (`lwb_money_lock_admin_ok()` true = Admin may; false = nobody) or no login (cron): change of amount / mode / date / party / brand (except giving a brand to no-brand money) / PO / cancel / delete of a non-cash payment confirmed in the bank (VERIFIED or matched / booked statement line) or of any payment entered on an earlier day; amount / kind / mode / bank / date / cancel of a cash book entry confirmed in the bank or of an earlier day; removing / changing a VERIFIED bank check. `lwb_bank_stmt_undo` patched in place: matched / booked line = Admin only. `lwb_receipt_lock` patched in place: also locked when confirmed in the bank or (non-cash) entered on an earlier day, so pages show the lock and "Send to Admin". NOTE: re-running `lwb_receipt_past_edit_setup.sql` or `lwb_bank_statement_setup.sql` drops these two patches; run this file again after them.
- UI `bank-statement.html`: per open line a suggestion (🔗 the only ERP entry of that amount, or the sure party's one; 👤 party from payer memory / name in narration / same as a bill or total due) with party due, brand and why; green ✓ Confirm = sure, outlined = check first; party with 2 brands and no known brand opens ✍ Book prefilled. "✓ Confirm all sure (N · ₹)" for green ones. Daily steps line. Undo only for Admin (others see 🔒). `tasks.html`: BANK_* tasks get an "Open Bank Statement" button. Screenshots (mocked data): project files `bank-daily-match/`.

## SKU sequence everywhere (6 Dec 2026, Mohit)
- Mohit: add a sequence per SKU in SKU Master (Thums Up 1, Sprite 2, 250 ml, then 250 ml Maaza Tetra...) and show SKUs in that order everywhere; give sales data to decide; make a task for him.
- lwb_sku_sequence_setup.sql: sku_master.seq_no (1-9999, blank allowed), RPC lwb_set_sku_seq(jsonb) (Admin / Sales Head, own brands), one task for Admin (auto_key SKU_SEQUENCE_SETUP) + bell.
- sku-rank.js?v=20261206s: order = seq_no asc (per name), then sold 90 days desc, then A-Z. New LWBSkuRank.cmp / setSeq / lines(db,rows) / seq / orders.
- SKU Master: Seq + "Sold 90d" (cases/IC, POs, #rank inside brand) columns; "Order: Sequence / Most sold" select; "⇅ Sequence" edit mode with Fill by sales + Save sequence.
- Sorted by sequence: order-entry SKU list, rate card packs (lowest seq of linked SKUs), PO review lines + PO/challan print (warehouse-orders), PO share image (po-share.js), approvals PO lines, tax invoice lines, inventory stock, goods-inward + opening-stock SKU lists, dashboard / godown-report / stock-transit / market-report SKU lists.
- Screenshots: project files `sku-sequence/`.
## Manage Users: search, filters, side panel (11 Dec 2026, Mohit)
- Mohit: users.html list had no search, a very wide row-per-user form (sideways + long scroll). Now: search (name / mobile / email / emp code / designation / role, every word must match), filters Role / Status / App (active, not started, code given) / Photo, count chips (All, Active, Inactive, Not started, Code given, No photo; tap = filter). Compact rows: avatar, name + mobile · emp code · designation, role badge + last sign-in, status pills (Active / Inactive, App active / Not started, Code given, No photo, Profit ON, limited brands, OTP / MPIN muted), ✎ Edit + 👁 View.
- Tap a row = right side panel (full screen on phone): Login details (name, role, mobile, status, email, new password + Auto) + Save, Pages, 👁 View, 📷 Photo & Docs in one row; App access (access code + WhatsApp / Copy, Reset OTP, Reset MPIN); Rights (Profit ON/OFF, Brands). Pages and Brands open inside the panel. Same RPCs as before; no SQL. `?u=<id>` (back from View as user) opens the panel with Pages. Screenshots (mocked data): project files `manage-users-search/`.

## Task Center, part 3: approvals + outstanding as tasks, team reporting (11 Dec 2026, Mohit)
- Mohit: everything on the Approvals page should be a task with the person who must give it; unpaid bills should reach the Sales Head of the party; bosses take a 6 PM daily / weekly report from their team. Designs: project files `approval-outstanding-design/`; built screenshots (mocked data): `task-auto-build/`.
- SQL `lwb_task_auto_links_setup.sql` (tests `tests/task-center/task-auto.test.mjs`): `lwb_tasks.auto_data`; `lwb_task_appr_sync()` reads the same lists as approvals.js AS THE ADMIN (sets `request.jwt.claim.sub` locally, restores it) and keeps one task per kind per owner (`auto_key APPR_<kind>`, link approvals.html#kind, due = oldest + 2 d, closes with closed_by_name System). Owner: Sales Head (`lwb_appr_head`: own if manager, Team-tree boss if a manager, else `lwb_rate_ask_head`) for po / market / change / loadqty / stock / dreturn / labour / party; Admin for rate / rent / bank / sreturn / payedit and when no head. Market / party use each person's own unread bells. A list that fails to load does not close its tasks. `lwb_task_os_sync()`: party balance from `lwb_party_ledger_b()` (as Admin), age = oldest unpaid bill, head via `lwb_party_salesman` -> `lwb_appr_head`; task `OUTSTANDING` per head (steps = parties, paid ones ticked "paid ✓" for the day), `OUTSTANDING_NOHEAD` to Admin. `lwb_task_auto_sync()` cron every 10 min (`lwb_task_auto_sync`), result in `lwb_task_auto_run`; `lwb_task_auto_sync_now()` from tasks.html (once in 3 min).
- SQL `lwb_task_report_setup.sql`: `lwb_task_report_plan` (boss, who TEAM / ROLE / NAMES, DAILY / WEEKLY + weekday, at_time, questions) + `lwb_task_report`. `lwb_task_report_tick()` cron every 15 min: report task (`auto_key REPORT_<plan>`) to each member 1 h before; boss bell summary (TASK_REPORT) at the time. `lwb_task_report_send(task, answers[])` closes the task, auto numbers from `lwb_report_auto` (POs created_by today, tasks done / pending / late). `lwb_report_plan_save/delete`, `lwb_task_report_plans()`, `lwb_task_report_day()`, `lwb_task_report_form()`.
- UI: task-center.js views `ap` (Approvals), `os` (Payments), `rp` (Reporting: plans, edit form, read reports); tasks.html view buttons (3 per row on phone), ?view=ap|os|rp, Open & approve / outstanding buttons on the task, report form inside a REPORT task (Mark done hidden there).

## Task Center, part 2: set the tree + ⬆ Request (11 Dec 2026, Mohit)
- Mohit: wants to move people up / down in the Team tree himself, see who can give a task to whom, and let staff tell the Admin "this is pending with you".
- SQL `lwb_task_tree_setup.sql` (tests `tests/task-center/task-tree.test.mjs`): table `lwb_task_boss(user_id, boss_id)` set only by Admin via `lwb_task_set_boss(user, boss|null)` (null = Auto; no loops). `lwb_task_under(user, boss)` walks the set tree. `lwb_tasks.kind` TASK / REQUEST. `lwb_task_kind_for(to)`: Admin / self / own level or below / own tree team -> TASK; senior -> REQUEST (cashier-type roles 99 not targets). `lwb_task_add` saves kind; REQUEST forced Normal (no siren), allow_pass false, bell "⬆ Request from X". `lwb_task_targets()` = give list with kind + in_team (tasks.html; `lwb_task_people` unchanged for party-buying). `lwb_task_visible` + tree boss chain. `lwb_task_center` up_id = Admin's pick first, `up_manual`, `requests` count, `can_edit`; scope adds the tree team.
- UI: task-center.js Team tree has a "Who can give a task to whom" card and, for Admin, ✏️ Edit tree (Reports to dropdown per person, saves at once, 📌 set). tasks.html: seniors grouped as "⬆ Request · role" in the form, "⬆ Request" tag in the list, pass-down picker skips requests. Screenshots: project files `task-tree-build/`.

## Task Center, part 1 (11 Dec 2026, Mohit)
- Mohit: the Tasks page showed little; he had to open 3-4 places to see who has which task and how much is done. Wanted a tree (Admin > Sales Head > salesman / driver / godown), % done, today's progress, late days, and pending tasks on every dashboard. Design previews: project files `task-center-design/`; built screenshots (mocked data): `task-center-build/`.
- SQL `lwb_task_center_setup.sql` (test `tests/task-center`, PGlite, 7 tests): `lwb_tasks` + `parent_id`, `checklist` [{t,d,by,at}], `repeat_every` ONCE/DAILY/WEEKLY, `proof` NONE/NOTE/PHOTO + `proof_path`, `link_type/link_id/link_label`, `allow_pass`. Bucket `lwb-task-photos` (own folder upload). `lwb_task_add` takes checklist / repeat / proof / allow_pass / link; `lwb_task_update` blocks the person's DONE without the note / photo (giver / Admin can still close). New `lwb_task_check(id, idx, done)`, `lwb_task_proof(id, path)`, `lwb_task_pass(id, uuid[], note)` (copies with parent_id, parent -> Started), `lwb_task_center(p_days)` (people + counts + `up_id`: salesman -> lwb_salesmen.head_id, else the senior who gave most tasks in 60 days, else Admin; Admin / Sales Head all, Godown Manager self + people he gave tasks, others self). Trigger `trg_lwb_task_center_after`: all copies closed with one done -> parent DONE ("Team"); parent closed -> open copies close; repeat task done -> next copy (+1 / +7 days, steps reset).
- `task-center.js` (tasks.html for admin / manager / warehouse): views Overview (KPIs, who has what with late first, donut, waiting on you) / Team tree / Task list; ?view=tree. tasks.html: form Repeat / Proof / About / Steps / Allow pass down; task body shows steps (tick), passed-down copies, photo proof (upload), ⤵ Pass down picker; PERSON tab from the Overview.
- `task-side.js` (dashboard.html, accounts-dashboard.html): right column >= 1300px, card on top below that; Team / Mine / Given by me; hides the dashboard's own "You have N tasks" strip and My Tasks button.
- Part 2 (not built yet): auto tasks for missing data / pending approvals, staff vacancy / absent tasks from PagarGuru, 9 PM WhatsApp + bell report.

## PagarGuru attendance + salary from present days (11 Dec 2026, Mohit)
- Mohit uses PagarGuru (attendance app, account LUXURY GROUP, Pro). Free "API Core" plan = read-only APIs (employees, attendance log, payroll log); webhooks need paid plans (not used). API key made in PagarGuru Setting > Integration/API Setting ("LWB ERP"), saved by Mohit as Edge Function secret `PAGARGURU_API_KEY`.
- Edge Function `lwb-pagarguru-sync` (supabase/functions, verify_jwt on, service role writes): `{"action":"employees"}` -> `lwb_pg_employee`; `{"action":"attendance","from","to","refresh_employees"}` -> `lwb_pg_attendance` (one PGA_ATTENDANCE_LOG_GET call per active employee); every run logged in `lwb_pg_sync_log`; one run per action per 3 min. pg_cron (set directly on live, not in the SQL file): `lwb-pg-employees` 05:15 UTC, `lwb-pg-attendance` 05:30 / 09:30 / 15:30 UTC (yesterday + today).
- `lwb_pagarguru_attendance_setup.sql`: tables (RLS on, no grants), `lwb_acc_staff.pg_code` (hand link), `lwb_pg_code_of(staff)` = hand link, else active PagarGuru employee with same 10-digit mobile, else same name; `lwb_pg_month(month)` (Accounts / Admin): per staff P / ½ / A / OT / Off, paid days = P + OT + Weekly Off + Holiday + ½ Half Day, salary = monthly ÷ days in month × paid days (current month till today), today's punch, day map, unlinked PagarGuru employees; `lwb_pg_link(staff, code)`.
- `attendance.html` (Accounts > Attendance, admin + accounts): month picker, Sync now, Fill salary from attendance (writes `lwb_acc_save_salaries` with a note), tap a staff = calendar. Phone = cards, column filter off. Top tiles like PagarGuru's dashboard (Total / Present / Absent / Half Day / Late Comers / Early Leaving / No punch, from today's punch of linked staff); tap a tile = only those staff. HR auto tasks (absent streak, vacancy, left) are with the task-management thread. Test `tests/pagarguru` (3).

## Day book shows party cash, ledger does not: Cash In "PARTY PAYMENT" (11 Dec 2026, Mohit)
- Cause: on 9 Dec RUDRA TRADERS ₹45,850 and SHREE OM TRADERS ₹58,523 cash were saved as a plain Cash In (head PARTY PAYMENT).
  A plain Cash In (lwb_acc_entries) is only in the cash book / Day book; the party ledger reads lwb_tally_payments, so the bills stayed due.
- Fix (accounts-dashboard.html save()): Cash In with head PARTY PAYMENT opens 💰 Party payment (same amount, mode, date, remark);
  Cash In from any party with bills asks first. lwb_acc_cashin_party_pay_fix_9dec.sql moves the 2 old rows to party payments
  (same time / person / cash) and cancels the Cash In rows, so cash in hand is unchanged.

## Cashier makes Tally bills, Accounts verifies (11 Dec 2026, Mohit)
- Mohit: Bills to make (given to Accounts) also for Cashier, because Cashier also makes bills. A bill made by Cashier gets a Verify option for Accounts; a bill made by Accounts needs nothing.
- `lwb_cashier_bill_verify_setup.sql`: `lwb_tally_invoices` + `made_by_role`, `verify_needed`, `verified_by`, `verified_at`. `lwb_bill_cashier()` = Cashier login or today's cashier (`lwb_acc_cashier()`), not Accounts / Admin. `lwb_save_tally_bills` lets Cashier in: his bill = to verify + bell (`TALLY_BILL_VERIFY`) to Accounts / Admin; he can change it only until verified; Accounts changing it = verified. `lwb_save_tally_invoice` lets Cashier in only through `lwb_save_tally_bills` (`lwb.cashier_bill` setting). Read lists of Bills to make (`lwb_bills_before_loading`, `lwb_tally_no_check`, `lwb_tally_no_problems`, `lwb_bill_mismatch_note/list`, `lwb_bill_made_as`, `lwb_admin_order_marks`) patched in place to allow Cashier. New `lwb_tally_bill_verify(order ids)` (Accounts / Admin) and `lwb_tally_verify_list(days)`.
- `acc-hub.js`: Cashier view tab row = Bills (Bills to make, Bills made) | Cash (...). "Bills made" tab badge = Cashier bills to verify (Accounts view).
- `party-billing.html`: opens for Cashier (view #cash); no ± Qty / Details for Cashier; Bills made: amber "⏳ To verify · NAME" tag + green "✓ Verify" button (Accounts / Admin), strip "N bills by Cashier to verify" with Show these / Verify all; verified = small green "✓ Verified" (title: who / when). Cashier: ✏️ Edit only on his unverified bills, else 🔒. Bills to make (Accounts) shows a strip "N bills by Cashier to verify · Verify now".
- Follow-up (11 Dec, Mohit: "option nahi aaya"): browsers kept the old erp-shell.js / acc-hub.js (same ?v=), so the script versions on every page went to ?v=20261211cb. Bump ?v= whenever erp-shell.js / acc-hub.js / role-dashboard.js change.
- `erp-shell.js`: menu "Bills to make" (party-billing.html#cash, Cashier), bottom bar "Bills", today's cashier gets the page too; `pageRole` takes the role of the ticked page itself. `role-dashboard.js`: Cashier home quick row + "🧾 Bills to make".

## Coca-Cola godown stock from the 10 Dec count + loading takes stock out (11 Dec 2026, Mohit)
- Mohit sent the 10.12.2026 godown count sheet (cases per SKU, Coca-Cola): set it as the opening; loaded / out for delivery / delivered POs are already out, POs waiting for loading are still godown stock.
- Found: `lwb_live_stock_base` = only Opening + Purchase rows, loading never took stock out (150 ml Maaza showed 21,842 cs, count 1,731).
- Done directly on live (11 Dec): 44 `lwb_inventory_movements` ADJUSTMENT rows, reference_no `COUNT-10-12-2026`, time 10 Dec 8:00 PM IST (last loading was 7:50 PM, nothing moved after 8 PM). All 54 sheet SKUs matched SKU Master (sheet names differ: THUMSUP = THUMS UP, TETRA = 150ML MAAZA, PULPPY = PULPY ORANGE, TONIC MRP 70 = TONIC WATER MRP 60, CAN 330 ML MRP 40 = MRP 70, ZERO MRP 20 = MRP 10). GINGER ALE (0 on sheet) has no SKU. Coca-Cola saleable now 1,054,748 pcs = sheet. Undo: delete those rows.
- SQL `lwb_stock_count_load_out_setup.sql` (applied directly on live, re-run on merge is safe): `lwb_count_load_out()` + `lwb_live_stock_base` now takes loaded qty x pack out for PO lines loaded at / after the SKU's latest `COUNT-...` row (loading done time, else Admin LOADED mark, else quick slip, else PO time when status is loaded or later). SKUs with no count (Rajnigandha) unchanged. 31 ms.
- Next count: insert ADJUSTMENT rows with reference_no `COUNT-<date>` at the count time.

## Driver WhatsApp test did not arrive: real delivery status (11 Dec 2026, Mohit)
- Mohit pressed "Send test to me" twice, nothing came. Cause: Meta accepts a normal text even outside the 24 h window (returns a message id, we logged SENT) and only later reports failed 131047 on the webhook, which `lwb-wa-order` ignored.
- `lwb_driver_trip_wa_status_setup.sql`: `lwb_trip_wa_log` + wa_status / wa_status_at / open_window; `lwb_trip_wa_status(wa_id, status, error)` (service role) from the webhook; `lwb_trip_wa_window(mobile10)` = a message from that mobile in `lwb_wa_seen` in the last 24 h; `lwb_trip_wa_test()` sends `window` (true = text, false = template) and returns it; `lwb_trip_wa_last()` returns wa_status + window.
- `lwb-wa-order` writes `value.statuses` (sent / delivered / read / failed + error) through `lwb_trip_wa_status`. `lwb-driver-trip-wa` test: text only inside the window, else template.
- vehicle-gps.html dialog: "send hi to 99926 99905 first" note, Delivered / Read badges, waits up to 30 s, "server did not answer" when still queued. Test `tests/gps-tracker/trip-wa.test.mjs` (5).

## Driver "Out for delivery" WhatsApp + 📍 Reached link (10 Dec 2026, Mohit)
- `lwb_driver_trip_wa_setup.sql`: when a GPS trip event LEFT_GODOWN is saved, each undelivered loaded PO (last 3 days) of that vehicle sends ONE WhatsApp (log `lwb_trip_wa_log`, unique per order) to the dispatch driver mobile, through Edge Function `lwb-driver-trip-wa` (same secret / project URL as `lwb_daily_wa_config`, same Meta secrets WA_ACCESS_TOKEN / WA_PHONE_NUMBER_ID).
- Real send = Meta template `lwb_driver_out_for_delivery` (lang en, Utility): body {{1}} PO, {{2}} party, {{3}} vehicle, {{4}} cases; URL button "📍 Reached" = `https://luxurywristbrand.com/driver-delivery.html?reach={{1}}` (order id). Template missing -> text (only delivered inside 24 h). `lwb_trip_wa_config.auto_on` turns it off.
- Admin: vehicle-gps.html "📲 WhatsApp test" dialog -> `lwb_trip_wa_test()` (sample of the latest PO with a vehicle to Admin's Login Mobile; text first, template if outside 24 h) and `lwb_trip_wa_last()` (last 20 sends with status / error).
- driver-delivery.html `?reach=<order id>`: driver opening the link marks 📍 Reached (phone GPS, `lwb_driver_reached`) if the order is his and not reached / reported yet.
- Test `tests/gps-tracker/trip-wa.test.mjs` (4).

## Fix: Admin Dashboard Expenses "—" / Accounts not loading (10 Dec 2026, Mohit)
- Cause: the 9 Dec Admin-PO filter (`lwb_admin_po_repatch`) wrote bare `created_by` inside `(SELECT * FROM public.orders WHERE ... created_by ...)`. In a PL/pgSQL function that has an OUT / RETURNS TABLE column `created_by` (e.g. `lwb_acc_lines()`) that is "column reference created_by is ambiguous", so `lwb_acc_dashboard` failed for everyone: Admin home Expenses / Net profit / Cash + Bank showed "—".
- Fix SQL `lwb_admin_po_filter_fix.sql` (functions only, no table locks; re-running the 9 Dec file hit a deadlock on `orders` policies): `lwb_admin_po_repatch()` filter now `public.orders lwb_apo ... lwb_apo.created_by`; new `lwb_admin_po_refilter()` swaps the old text in functions already patched. The Supabase apply workflow runs `lwb_admin_po_refilter()` after every apply too. NOTE: if `lwb_admin_po_private_setup.sql` is run again, run the fix file after it. Test `tests/admin-po-private` (4 tests, one with a created_by output column).

## New Sales Order: compact layout + SKU list with photos (10 Dec 2026)

- Mohit: lots of empty space, the real work (SKU lines) not highlighted, photos not prominent, SKU drop-down opened far from the box with no photos.
- Cause of the far-away list: the browser's own `<datalist>` popup is placed wrong under erp-fit.js CSS zoom (80-90% on computers).
- New `sku-pick.js` (inputs with `data-sku-pick="<datalist id>"`): own list under the box (above it when no room), photo (`LWBSkuImg.url`), name with the typed words marked, stock badge from the option label (green, amber < 200, red = no stock). Uses `LWBFit.z()` for the zoom. Keys: ↑ ↓ PgUp PgDn, Enter / Tab pick, Esc closes only the list (capture phase, so the page's Enter / Esc keys don't fire). A pick fires `input` (insertReplacementText) + `change`, like a datalist pick, so `lineSkuPicked` still jumps to Qty. The `<datalist id="skuMasterList">` stays as the data source (refreshSkuOptions unchanged).
- `order-entry.html` CSS block "Compact New Sales Order": computer = 3 columns (party | transport + bill note | priority + pallet & sheet), party due / missing details as slim strips, + Add SKU as a dashed bar under the lines (top one hidden ≥1180px), 54px photos, bold qty / rate, landing / profit pills, Order Summary rows wrap (numbers were cut) and 290px wide. Phone: 32px photo before the SKU name.

## SKU photo design: full bottle, light old bands (10 Dec 2026)

- Mohit's run showed: Limca / Kinley Soda tops cut, Monster Ultra light-grey old panel kept, Charged Gold photo with a street background.
- `sku-frame.js`: "not white" is now < 246 (clear bottles and white caps count); only bits fully left / right of the product (or tiny specks) are removed, so a cap above a label stays; old band search follows on to the white gap before the product and counts only coloured pixels (fixes a near-white band). Cache: `?v=20261210d` (#772 added no-cache for this file).
- Photos with a real scene behind (Charged Gold, Sprite 330 ml) can't be cleaned by this: need a new white-background photo.

## SKU photo design fixes: one band only, loose bits removed (10 Dec 2026)

- Mohit (after the first run): photos that already had a side band got a second one; Kinley Soda should be black; Sprite photo had extra bits; Campa needs proper photos.
- `sku-frame.js` `clean()`: an old band at the right edge (one colour, 7-45% of the width, found from the edge and followed left while the band colour fills 30% of a column) is cut off before the new band is added; small loose parts outside the product (< 12% of the biggest part and not inside it, e.g. a "24" badge) are made white. Kinley Soda band #141414. Campa rules (Cola, Zero, Orange, Lemon, Power Up, Energy, Cricket, Jeera, other).
- To redo saved ones: SKU Master > Make one design > tick "Show done ones too" > Tick all > Save (made from the kept plain photo).
- Campa photos: none in the repo and the image sites are blocked from the build machine; upload with the Photo button (design is added on upload).

## SKU photos: one design for every SKU (10 Dec 2026)

- Mohit: all SKU Master photos in one style, like the Limca packshot he sent (product on white, brand-colour band with the brand name turned up, dark size box "250 / ml" at the bottom). Asked about Canva; done in the browser instead so every photo is exactly the same and new photos get it on upload.
- `sku-frame.js` (`LWBSkuFrame.info / make / blob / load`): 800 px canvas; brand + colour from the SKU name (rules list at the top: Coke, Thums Up, Sprite, Fanta, Limca, Maaza, Kinley, Soda, Charged, Predator, Monster, Rajnigandha ...; unknown = first words, dark blue-grey); size from "250ML / 2.25L / 100 GM"; white edges of the photo are cut so the product fills the space.
- SQL `lwb_sku_photo_design_setup.sql` (test in `tests/sku-photo`): `sku_master.image_raw_url` = plain photo the design was made from (https only). `image_url` stays the photo shown everywhere.
- `sku-master.html` (Admin / Sales Head): orange bar "N SKU photos are not in the new design yet" > Make one design popup (preview grid, Tick all / Save ticked / Close; "Show done ones too" to make again). Source = plain photo, else current photo, else suggested photo (`assets/sku-photos`). The old suggested-photo bar is hidden while this works. Add / Change photo now saves the plain photo + the design.
- Checked with a mocked client at 1366 / 390 px: no side scroll, 18 saved in the flow. Screenshots: project files `sku-photos/uniform/`.

## New return shows the party's bills as bill reference (10 Dec 2026, Mohit)
Accounts · Tally › Return (no bill picked): the bill list came only from bills still due, so a paid bill (SAWARIYA TRADERS bill 11193, cash) never showed. `billsOf` in `party-billing.html` now lists every made bill of the main party (paid too, newest first, 30 max) with a Paid / Due tag; tapping one opens the return on that bill (credit note on it). Fill below = return without a bill, as before. No SQL.

## Live vehicle map in PO Track popup (10 Dec 2026, Mohit)
`po-live-map.js` (LWBPoMap.show/hide), loaded by warehouse-orders.html trackOrder() when the next step is "Delivered" (= Out for delivery) and the PO has a vehicle. Only if `lwb_gps_can_view` is ok (Admin, Sales Head, Godown Manager). Uses /api/gps (live truck), lwb_gps_trips (party pin, reached_at), lwb_gps_points_day (today's road since loading). Shows status, km to party, Reached time, "Open GPS" -> vehicle-gps.html?route=<vehicle> (opens that vehicle's Route tab).

## Driver "📍 Reached" button (10 Dec 2026, Mohit)
`lwb_driver_reached_setup.sql`: `lwb_driver_reached(order, lat, lng, accuracy)` (driver only, own delivery list) saves the tap in `lwb_driver_reached`; a party with no pin gets `geo_lat/geo_lng` from it when accuracy ≤ 150 m (pinned parties are never moved; > 500 m away is flagged in the bell); adds a REACHED_PARTY trip event (source = driver) + GPS_REACHED bell if GPS did not see it today. `lwb_driver_my_reached()` feeds the card line. driver-delivery.html: blue 📍 Reached button on pending cards (phone GPS, 4 buttons in one row on phone). WhatsApp link to drivers needs a new Meta template (not done). Test: tests/gps-tracker/driver-reached.test.mjs.

## GPS trip tracking + alerts, Porter / Blinkit style (10 Dec 2026, Mohit)
`lwb_gps_trip_events_setup.sql`: AFTER INSERT trigger on `lwb_gps_points` keeps a per-vehicle state (`lwb_gps_vstate`: godown / out, party it stands at) and writes `lwb_gps_events` (START, LEFT_GODOWN, REACHED_PARTY, LEFT_PARTY with minutes at party, BACK_GODOWN with trip minutes + km). Godown = Settings godown pin (`lwb_tracking_settings`), party = dispatch party pin (same rule as `lwb_gps_trips`). Bells GPS_START / GPS_OUT / GPS_REACHED / GPS_BACK go to admin, manager, warehouse only. `lwb_gps_events_day(day)` feeds vehicle-gps.html: status line on each Live card and Reports > Deliveries (one row per trip, Excel). Errors in the trigger never stop saving points. Test: tests/gps-tracker/trip-events.test.mjs.

## Daily backup of database + Storage files (10 Dec 2026, Mohit)
- Mohit: "सिस्टम क्रैश हो जाए या सर्वर कुछ भी हो जाए तो हिस्टोरिकल बैकअप चाहिए, हर दिन बैकअप लेते रहें।" Supabase itself keeps 8 daily DB copies (paid plan, PITR off; checked by the first run), inside Supabase only and without Storage files.
- `.github/workflows/daily-backup.yml` 3:00 AM IST + Run workflow: `pg_dump -Fc` of public / auth / storage (+ cron best-effort), exact row counts, test restore into a `postgres:17` service container (every table present, no table that had rows comes back empty), Storage files (new/changed 2 days nightly, all on Sunday or `all_files`) via `.github/scripts/backup-files.py` with the service key read from the Management API (`SUPABASE_ACCESS_TOKEN`). gpg AES-256, artifacts 90 days, 1st of month also on release `db-monthly-backups`. Repo is public: only counts / sizes in logs.
- Lock: gpg public-key encryption to `.github/backup-public-key.asc` (RSA-4096, fpr EC2ED533441465CB57756EDD96525A5BC6B3D891); the job never has the private key. Private key + password: project files `backups/BACKUP-PRIVATE-KEY.asc` + `BACKUP-KEY.txt`. (First version fetched a shared key from `/api/backup-key` with GitHub OIDC; Cloudflare Bot Fight Mode challenged the GitHub runner, so it was replaced, 10 Dec.)
- SQL `lwb_daily_backup_setup.sql`: `lwb_backup_log` (no API access), `lwb_backup_status(limit)` Admin only. Page `backups.html` (Settings > Daily Backup). Tests `tests/daily-backup` (OIDC check, log access).
- Restore steps: `docs/BACKUP_RESTORE.md`.

## Party owner name + PAN task (10 Dec 2026, Mohit)
- Mohit: "सभी को एक टास्क देना है ... सेल्समैन की पार्टी जितनी है उसको, और सेल साइड को सभी पार्टी ... नाम मैंडेटरी और पान कार्ड नंबर ऑप्शनल". Read as: owner / proprietor name (lwb_customer_master.contact_person) must, PAN optional, for every active party.
- SQL `lwb_party_owner_pan_task_setup.sql` (test `tests/party-owner`, PGlite, 5 tests), same pattern as the party mobile task. `lwb_party_owner_fills` = one row per party checked (old / new name + PAN, who, when); a party with a row is done for everyone. Tasks `auto_key = 'PARTY_OWNER_PAN'`, due today, one per salesman (own parties) + one per Sales Head (all parties), given on merge; close by themselves when the person's list is empty (bell to Admin).
- RPCs: `lwb_party_owner_pending()`, `_pending_count()`, `_set(customer, name, pan)` (name upper-cased, PAN AAAAA9999A or blank = keep saved PAN), `_tasks_give(due)`, `_progress()`.
- Page `party-owner.html` (menu Sales > Party Owner + PAN): name pre-filled if saved (tag "name saved · check"), PAN pre-filled from saved PAN or GSTIN; Dashboard strip "🪪 N parties need owner name + PAN"; Tasks page button opens the list.

## PO made by Admin is private (9 Dec 2026, Mohit)
- Mohit: "एडमिन ने जो PO बनाया ना सेल्स हेड और अकाउंट के अलावा किसी को भी नहीं दिखना चाहिए।" Salesman must not see the PO, its rate, the vehicle or that the party got goods.
- SQL `lwb_admin_po_private_setup.sql` (test `tests/admin-po-private`, PGlite, 3 tests). Settings row `lwb_admin_po_settings`: `maker_roles` (default admin) = POs whose `created_by` has this role are "Admin POs"; `viewer_roles` (admin, manager, accounts, cashier, warehouse, transport, driver) still see them. Everyone else (sales, any other role, inactive) is "blind" (`lwb_admin_po_blind()`); no login (cron / system) is never blind.
- Restrictive read policy `lwb_admin_po_scope` on `orders` and on every RLS table with an `order_id uuid` column (order_items, dispatch_assignments, erp_notifications, delivery reports ...). Trigger `trg_lwb_admin_po_bell_guard` drops new erp_notifications about an Admin PO for a non-viewer; old unread ones marked read.
- SECURITY DEFINER functions: `lwb_admin_po_repatch()` rewrites, from the live text, every STABLE definer function and a list of read functions salesman pages call (lwb_my_orders, last rates, party activity, targets, call list, returns ...): `FROM / JOIN public.orders [alias]` -> filtered subquery marked `/*lwb_admin_po_filter*/`. No effect for viewer roles. Volatile write functions (numbering, saves) are not touched. Log: `lwb_admin_po_patch_log`. The Supabase apply workflow runs `lwb_admin_po_repatch()` after every apply, so a file that rewrites one of these functions gets the filter back.
- UI: warehouse-orders.html shows a "🔒 Admin" tag on Admin POs, only for Admin / Sales Head / Accounts / Cashier.
- To also hide Sales Head POs: `update lwb_admin_po_settings set maker_roles = '{admin,manager}'`. To hide from Godown / Transport / Driver too: remove them from `viewer_roles`.

## GPS Route: Porter-style trips, godown -> party -> back (9 Dec 2026, Mohit)
`LWBGps.legs(rows,{godown,parties,reach})` (gps-report.js) splits a day into rounds: leaves the godown circle (≥250 m) -> parties reached in order -> back inside the circle. Going = up to the last party reached (none: farthest point), return = rest. vehicle-gps.html Route tab shows a trip card per round (going / return km and time, status badge) and draws going as a solid blue line, return as a dashed grey line, with arrows; green G pin = godown, red numbered pins = parties. Test in tests/gps-tracker/report.test.mjs.

## No siren for Admin (9 Dec 2026, Mohit)
"एडमिन के पेज पे कोई भी जात का सायरन नहीं बजना चाहिए।" `lwb_admin_no_siren_setup.sql`: trigger `trg_lwb_task_siren_zz_admin_off` keeps `siren` off for any task with an Admin; `lwb_task_my_sirens()` returns nothing for Admin (web + Android app); `lwb_task_siren_test()` raises "Siren is off for Admin"; clean-up of old Admin sirens / unread TASK_SIREN bells. Web: `task-siren.js` / `erp-shell.js` skip Admin, tasks.html hides the Siren demo button, `erp-notify-popup.js` (quiet for Admin) turns the "alert" and "delivery" sounds into the soft ding. Other roles unchanged. Tests: `tests/admin-no-siren`.

## GPS Vehicles access: Admin, Sales Head, Godown Manager only (9 Dec 2026, Mohit)
- Mohit: GPS of any vehicle only for Sales Head, Godown Manager and Admin; nobody else, nowhere else.
- `lwb_gps_can_view()` roles admin / manager / warehouse (Transport removed); all GPS RPCs and `/api/gps` use it. `erp-shell.js` `GPS_ROLES`: menu item only for these real roles, never via extra pages (menuFor + pageRole). `vehicle-gps.html` checks the real role too. Test `tests/gps-tracker/history.test.mjs` (salesman and transport refused).
## GPS history: route, parties reached, reports, Google map (9 Dec 2026, Mohit)
- Mohit: map should look like the Reflect app (Google Maps), show the party and where the vehicle went from / to, and the same reports as the app.
- SQL `lwb_gps_history_setup.sql` (test `tests/gps-tracker/history.test.mjs`, PGlite): `lwb_gps_config` (random `secret` made in the DB, never in the repo; keep_days 120, overspeed 60 km/h, reach 250 m), `lwb_gps_points` (one row per vehicle per fix, no client access). pg_cron `lwb_gps_collect` every minute -> `lwb_gps_tick()` -> net.http_post `https://luxurywristbrand.com/api/gps-collect` with header x-lwb-gps-secret; old points removed at 3 AM IST. `lwb_gps_collect_ok(secret)` / `lwb_gps_save(secret, points)` (anon, secret checked). `lwb_gps_trips(day)` = dispatch_assignments of the day by vehicle_no + party pin (lwb_customer_master.geo_lat/lng) + first saved point within reach_m (`reached_at`) + delivery report; godown from lwb_tracking_settings. `lwb_gps_points_day(day, vehicle)` compact rows.
- `functions/api/gps-collect.js` (checks the secret with Supabase first, then reads the GPS company and saves). `functions/api/gps.js` exports `fetchVehicles`/`normalise`; returns `maps_key` = Cloudflare env `GOOGLE_MAPS_KEY` (browser key locked to luxurywristbrand.com).
- `gps-report.js` (`LWBGps.analyse`, test `tests/gps-tracker/report.test.mjs`): km (odometer when sane, else GPS distance), Running / Idle / Stopped / no-data minutes, stops (5+ min), trips between stops, ignition ON/OFF periods, over speed runs.
- `vehicle-gps.html`: tabs Live / Route / Reports. Live: black number labels like the app, today's parties (⏳ / ✓ time) per vehicle and on the map. Route: vehicle + day, summary tiles, timeline (start, stops, reached party, last point), route line, numbered stops, over speed dots. Reports: Daily / Trip / Stoppage / Ignition / Over speed + Excel (phone hides less-needed columns). Map: Google Maps through Leaflet.GoogleMutant (`assets/leaflet/`) when `maps_key` is set, else CARTO Voyager.
- History starts from the day this went live; the GPS API itself gives only current positions.
## GPS Vehicles from Reflect Tracker (9 Dec 2026, Mohit)
- Mohit: our delivery vehicles have GPS (Reflect Tracker app, server app1.multitrackvts.com); show all of them in the ERP: live place, ignition, speed, km. Later link with dispatch, gate in/out and trip rent.
- Token: Cloudflare Pages secret `REFLECT_GPS_TOKEN` (production + preview). Never in this public repo or in the browser.
- `functions/api/gps.js` = `/api/gps` on our domain: needs the ERP login (Bearer Supabase access token), asks `lwb_gps_can_view()` (Admin, Sales Head, Transport, real role), then calls `positionsByToken` and turns each record into one shape (name, lat, lng, speed km/h, ignition, motion, time, address, odometer / today km). Reads Traccar style (attributes, knots, metres) and common Indian VTS keys. Admin also gets one raw record (`admin_sample`, token-like keys hidden) for the "ℹ GPS data" button. Test `tests/gps-tracker` (4 tests, mocked fetch).
- SQL `lwb_gps_tracker_setup.sql`: `lwb_gps_can_view()`, `lwb_gps_vehicles()` (active Vehicle Master numbers + default driver, for matching device names).
- `vehicle-gps.html` (menu Stock & Dispatch > GPS Vehicles): filter pills same words as the Reflect app (Mohit's app screenshots, 9 Dec): Running / Idle (engine ON, standing) / Stopped (engine OFF) / No data (30 min), search, cards (vehicle no., driver, speed, status, ignition, last update, today km, odometer, address, Map link), Leaflet map, refresh every 30 s.
- The GPS API could not be opened from the build machine (connection reset), so field names were not checked against real data yet; check with "ℹ GPS data" after merge.
## Return without a bill, added at the gate (9 Dec 2026, Mohit)
- Mohit: an old return of a party that is not on today's bill must also be added at the gate by party name, with the same count + Sales verify.
- SQL `lwb_return_no_bill_setup.sql` (test `tests/return-no-bill`, PGlite, 3 tests): table `lwb_gate_returns` (GR-0001, party, customer_id, bill_ref, salesman from `lwb_party_salesman`, lines in pcs, WAITING / SENT_BACK / VERIFIED / CANCELLED). `lwb_gate_return_add(p)` (Godown, Sales Head, Admin; also count again after Send back; bell RETURN_VERIFY ref_type GATE_RETURN_NB), `lwb_gate_return_verify(id, ok, note)` (Sales Head, Admin, party's salesman; stock moves SALEABLE / DAMAGE / GASLESS / LEAKAGE with no order), `lwb_gate_return_cancel(id, note)`, `lwb_gate_return_list()`. `lwb_my_verify_queue` + RETURN_VERIFY_NB. Party money is not changed.
- UI: `driver-returns.html` "+ Add return (no bill)" (party datalist, old bill no., SKU rows with 4 counts, + Add SKU), no-bill cards in Count to verify (No bill tag, Count again / Cancel); `?add=1` opens the popup. `gate-pass.html` Returns tab link "+ Add return (no bill)". GATE_RETURN_BACK bell opens the Verify tab.
- Checked with a mocked database at 1366 / 390 px: no side scroll, no JS errors. Screenshots: project files `return-no-bill/`.

## Night cash to Admin: no Received step, note count on WhatsApp; Substitute cashier (9 Dec 2026, Mohit)
- Mohit (screenshot: "Receive the cash · YOGESH PATEL → you · Handed ₹2,00,000" popup for Admin): Admin keeps the night cash only; he must not count / sign / press Received. Send him the note-wise count on WhatsApp. Cashier -> cashier receive stays. Also: cashier on leave / late and someone else works in his place.
- SQL `lwb_acc_tijori_no_receive_setup.sql` (test `tests/daily-whatsapp/tijori-no-receive.test.mjs`, PGlite, 8 tests): BEFORE INSERT trigger `trg_lwb_shift_tijori_auto` on `lwb_acc_shift_handovers`: a part to an Admin from a non-Admin = RECEIVED at once (received = handed, `auto_tijori`, note "Tijori · kept by Admin, no count"); AFTER INSERT `trg_lwb_shift_tijori_wa` starts the WhatsApp. `lwb_handover_wa_doc` / `_claim` replaced: Admin (tijori) parts get the image at once even when another part waits; others when all parts are done (each person once); image has "Notes to <ADMIN> (tijori)" from `part_notes`, status "Tijori". `lwb_acc_shift_give4(parts, notes, note, extra)` = give3 + `parts[].notes` (Admin's notes in a split; must add up, not more than counted) + Admin's bell text "No Received needed". Old waiting Admin parts closed the same way on apply.
- `lwb_acc_shift_assign(to, reason)` (Admin): substitute cashier = a waiting handover from the person who has the cash now (non-Admin holder of the last received batch, else Admin) to the substitute (cash list, not Admin), counted = book cash, no giver notes, note "SUBSTITUTE: …"; bells to both. The substitute gets the normal Receive popup (counts, signs) and becomes today's cashier; when the cashier comes, normal Hand over.
- accounts-dashboard.html: Hand over calls give4; Tijori part chip "Admin · no Received · WhatsApp"; split with Tijori shows "🔒 Tijori notes" box (auto big notes first, editable, ✓ when equal). Admin: "👤 Substitute" in the cash strip (icon only on phone) and "👤 Substitute cashier" in Cash handover tab -> popup (pick person, why: On leave / Late / Not well).
- Screenshots (mocked data): project files `tijori-no-receive/`.
- Follow-up same day (Mohit: build the 3 suggestions too): SQL `lwb_acc_cashier_morning_setup.sql` (test `tests/daily-whatsapp/cashier-morning.test.mjs`, PGlite, 4 tests). `lwb_acc_tijori_now()` = Admin parts of the last received batch. cron `lwb_tijori_morning` 03:30 UTC (9 AM IST): last night's cash still in tijori -> net.http_post {tijori: date} -> Edge Function `lwb-daily-whatsapp` (new `tijori` mode) -> `lwb_tijori_wa_claim(date)` (log kind TIJORI, once per Admin per day; off with handover_on). cron `lwb_cashier_reminder` 04:30 UTC (10 AM IST): cash still in tijori and no non-Admin Received today -> bell ACC_CASHIER_REMINDER to Admins, once a day. `lwb_acc_cashier_days(from, to)`: per IST day the non-Admin people who took the box that day, else carried from before; substitute = note 'SUBSTITUTE:%'; `no_cashier` days. accounts-dashboard.html Cash handover tab: "📅 Cashier days · <month of top-bar date>" table.
## Market return: Godown counts at the gate, Sales verifies, then stock (9 Dec 2026, Mohit)
- Mohit: when the vehicle comes back, the Godown Manager (gate pass) enters the return as Damage / Gasless / Leakage-Breakage; the return stays pending until the Sales Head or the salesman verifies; only then it goes into inventory. Mohit picked: Leakage / Breakage gets its own stock place (LEAKAGE), not Damage (OLN).
- SQL `lwb_return_verify_setup.sql` (test `tests/return-verify`, PGlite, 3 tests): `lwb_driver_delivery_returns.count_status` (WAITING / SENT_BACK / VERIFIED), `count_lines` (pcs per SKU: good, damage, gasless, leak, short), `count_by/at/note`, `verify_by/at/note`. `lwb_return_count(return, lines, note)` (Godown of the vehicle / gate holder / nobody given, Sales Head, Admin; no stock change; bell RETURN_VERIFY to salesman of the PO + Sales Heads + Admin). `lwb_return_verify(return, ok, note)` (Sales Head, Admin, salesman of the PO): ok = stock moves Good -> SALEABLE, Damage -> DAMAGE, Gasless -> GASLESS, Leak/Break -> LEAKAGE, goods received, bell RETURN_CHECKED; not ok = note needed, SENT_BACK, bell GATE_RETURN_BACK to the counter + loading GM. `lwb_return_verify_list()`.
- Patched in place: `lwb_receive_return_goods3/2` refuse a Godown login (must count + verify) and any return with an open count; `lwb_my_verify_queue` RETURN_RECEIVE leaves out WAITING, new RETURN_VERIFY item (manager / sales / admin); `lwb_gate_board` returns carry count_status / count_by / verify_note.
- UI: `driver-returns.html` count popup (4 columns, cases + pcs, Short auto), Approved cards show Waiting verify / Sent back (Count again); new tab "Count to verify" (Verify & add to stock / Send back); salesman opens this page with only that tab (menu Returns now also for Salesman). `gate-pass.html` Returns tab statuses Sales verify / Sent back / In stock. `role-dashboard.js` GM card skips counted returns. Bell routes RETURN_VERIFY, GATE_RETURN_BACK. `dashboard.html` Pending Work for Salesman too.
- Checked with a mocked database at 1366 / 390 px: no side scroll, no JS errors. Screenshots: project files `return-verify/`.
## Gate Pass duty reminder + purchase vehicle In / Empty (9 Dec 2026, Mohit)
- `gate-duty-nag.js` (loaded by erp-shell.js for Admin / Sales Head): if nobody holds today's Gate Pass duty
  (`lwb_gate_nag()` gives holder + Godown Managers), a popup asks to assign; "Later" = 5 min (localStorage
  `lwbGateNagAt`, shared by all pages/tabs); checks every minute, 8 AM–9 PM IST. Assign = `lwb_gate_assign`.
- Purchase vehicle check popup no longer asks Time Out. Time In stays; Out is one tap "🏁 Vehicle empty"
  (`lwb_purchase_vehicle_mark(bill,'IN'|'OUT')`, time = now). Godown dashboard purchase task steps:
  In → Check → Photo → Empty; a vehicle checked today stays on the card till Vehicle empty. Gate Pass page
  purchase rows get ▶ In / 🏁 Empty; Purchase report popup gets 🏁 Vehicle empty.
- SQL: `lwb_gate_duty_nag_vehicle_out_setup.sql` (new functions only). Test: tests/gate-pass.

## Lower rate ask rings only the salesman's own Sales Head (9 Dec 2026, Mohit)
- Mohit (screenshot: TSK-158 siren "Lower rate asked: H M TRADERS" from NADIM TINWALA ringing for Admin): it must go only to the Sales Head that salesman works under; no other Sales Head; Admin no siren, only a note "approval aaya, dena ho to de dijiye".
- SQL `lwb_rate_ask_head_only_setup.sql` (test `tests/rate-ask-head-only`, PGlite): `lwb_rate_ask_head(by, party)` = asker's `lwb_salesmen.head_id` (active manager), else head of the party's salesman. `lwb_rate_ask_tell` sends RATE_ASK bell + URGENT task only to that head; Admin gets a RATE_ASK_INFO bell (no task). No head found / a Sales Head asked: Admin gets a NORMAL task (no siren). `lwb_rate_ask_list` / `lwb_rate_ask_decide`: a Sales Head sees / decides only own team (+ asks with no head); Admin all. Clean-up cancels open wrong-person sirens; LWB-REPORT prints counts + salesmen without a head.
- rate-recheck.js (?v=20261209): Admin's login popup no longer opens by itself for rate asks (still via Rate card "Rate requests"). erp-operations-notifications.js (?v=20261209): RATE_ASK / RATE_ASK_INFO / RATE_ASK_DONE labels, "Asked ₹x" amount, link party-rates.html#asks.
- Checked other auto URGENT tasks: none else is a salesman's ask sent to every head. "Verify rates: landing changed" still goes to Admin + every Sales Head (company-wide, by design).

## ECRS Order: download ECRS / Ordered / Pending as images (9 Dec 2026, Mohit)
- Mohit (screenshot of the ECRS table): below the table, download each of the three parts (ECRS company, Ordered, Pending) as its own image with total cases, total discount; plus one image with all three.
- `ecrs.html`: button row under the table (`#dlBar`, shown when there are SKUs): ⬇ ECRS, ⬇ Order, ⬇ Pend, ⬇ All 3. `partCanvas(keys)` draws a canvas (3x scale) with SKU rows (CASE bold, PLT, PAY ₹ after disc) for SKUs that have cases in that part, then TOTAL CASE/PLT/PAY, TOTAL GR (before disc), TOTAL DISCOUNT (red), PAY (after disc). Group colours match the table (yellow / green / orange). `dlPart(k)` downloads a PNG named `ECRS|Ordered|Pending|ECRS Ordered Pending YYYY-MM-DD.png`. Pending uses max(0, ECRS − ordered), same as the table. No SQL.

## Every saved name in CAPITAL letters (8 Dec 2026, Mohit)
- Mohit (screenshot, Company dispatch Transport list: "buraq logistics", "mehta excel" next to "DEVANSHI SHIPPING"): everything on the website in CAPITAL; change old small-letter names, new ones capital by themselves, tell him what changed.
- Typing was already capital on every ERP page (erp-caps.js via erp-shell.js); the small-letter rows were older data. order.html (public order form) now loads erp-caps.js too.
- SQL `lwb_caps_names_setup.sql` (test `tests/caps-names`, PGlite): `lwb_caps_columns()` picks name-type text columns (name, full_name, *_name, transport, city, area, address, firm, shop, vehicle_no, designation ...), skipping key / e-mail / link / file / Tally words, PK and FK columns, and tables that copy outside data or keep logs (tally, gsync, gmail, stts, sp_stmt, bank_stmt, sku_alias, history, audit, backup, chat, push, wa, login, settings ...). upper() on every such cell with page triggers paused (session_replication_role = replica, else ALTER TABLE ... DISABLE TRIGGER USER); a row that clashes (unique) stays and is counted as skipped. Old values in `lwb_caps_backup` (run_at, tbl, col, pk_col, pk, old_value), counts in `lwb_caps_report`. Masters get trigger `zz_lwb_caps_upper` (lwb_caps_upper(cols...)) so new / edited names save capital (Excel import too).
- Supabase apply workflow now prints `RAISE NOTICE 'LWB-REPORT ...'` lines (counts only) to the run log / summary.


## ECRS Company dispatch: send godown location to driver (8 Dec 2026, Mohit)
- Mohit: after typing the driver number in the Company dispatch popup, send that driver the godown location on WhatsApp from there.
- purchase-stage.js dispatch(): new footer button "📍 Save + Location" (only when dial-book.js / LWBDial.sendLoc is loaded). It opens a blank tab on tap (beats popup blocker), runs the normal save (lwb_ecrs_dispatch + lwb_ecrs_on_way, which stores driver on the vehicle), then LWBDial.sendLoc({client, vehicle, win}) fills WhatsApp with the Hindi godown location for the driver number; the send is logged in Dial Book (lwb_vehicle_loc_sent). Popup widened to 600px; buttons wrap 2x2 on phone. Script ver 20261208w. No SQL.

## Purchase List: bulk Verify (All OK) / Tally done (8 Dec 2026, Mohit)
- Mohit: one-go Verify / Tally for the whole purchase list.
- purchase-register.html (Stages): tick box on every bill still needing the vehicle check (can.check) or the Tally mark (can.tally); header box selects all shown rows (ECRS orders too). Blue bar: "✓ Verify: All OK (n)" = lwb_purchase_damage_report(bill, today, "All OK (bulk verify)", []) per bill, "✓ Tally done (n)" = lwb_purchase_tally_done(bill, true, one optional voucher). Damage still goes through the row's Verify form. No SQL.

## Row click = view popup, edit inside (8 Dec 2026, Mohit)
- Mohit: clicking / double-clicking a Purchase List row did nothing; he wants a plain view popup (like the PO list, with SKUs) and Edit from inside it. Check every page for the same.
- Fixed: purchase-register.html (Stages + Bills rows `tr[data-row]` -> journey popup; Bills invoice no. now opens the view, was goods-inward edit), purchase-claims.html (row -> LWBPurchaseDamage.view, purchase-damage.js now loaded), sales-outstanding.html (bill / payment rows + cards -> data-drill-order, party rows -> data-drill-party), gate-pass.html (gone-out rows -> PO view), tax-invoice.html (rows -> PO view), sales-return.html (row -> ERPList popup with sales_return_items), credit-note.html (row -> Preview), sales-bill-scans.html (row -> open PDF).
- Purchase List: tick box on every ECRS order not yet received + select-all in the header; bar "N selected · ✕ Cancel · 🗑 Delete (Admin) · Clear" runs lwb_ecrs_close / lwb_ecrs_truck_delete per order with one reason (Mohit: old ECRS orders select karke delete).
- Already fine: PO List, My Sales, Party Billing, Party Ledger, Finance, Accounts Books, Loading / Dispatch, Transport Allocation, Daily report, Money overview, Direct Vehicle, Quick Slip, Tasks, ECRS page (SKUs on the card), Stock Transfer (one SKU per row). Masters (Customer / SKU / Supplier / Fleet / Users) open their edit form on purpose.
- Site pattern: a row with `data-drill-order` / `data-drill-party` opens the ERPList view (erp-list.js, loaded by erp-shell.js). No SQL.

## Purchase List: Update / Cancel / Delete an ECRS order, SKUs on every order (8 Dec 2026, Mohit)
- Mohit (screenshot of Stages > ECRS Ordered): "ae sabhi bill delete update cancel karna he ... sku order me dikhe". The rows there are ECRS orders (lwb_ecrs_trucks), not bills yet.
- purchase-register.html: every row shows SKU chips (name + cases, biggest first, 4 + "+N more" = Open); bills show their SKU lines the same way; a short-sent SKU is red. New "⋯" button per row (one row of buttons kept): ECRS order = ✏️ Update order (Admin / Sales Head), ✕ Cancel order = Not coming with a reason (Admin / Sales Head / Accounts, existing lwb_ecrs_close), ↩ Open again, 🗑 Delete order (Admin only, reason). Received bill = ✏️ Update bill / 🗑 Delete bill (existing flows, stock taken back). Same buttons in the Open popup, which also lists the order's change history. Cancelled orders now show in their own "✕ Cancelled" tab (were hidden).
- purchase-stage.js (?v=20261208e): `LWBPurchaseStage.editOrder` popup: SKU-wise pallets / cases, remove, + Add SKU (SKU Master with cases per pallet, top bar brand), truck size, reason.
- SQL `lwb_ecrs_order_edit_setup.sql` (test `tests/ecrs-order-edit`, PGlite, 4 tests): `lwb_ecrs_truck_log` + trigger on lwb_ecrs_trucks (every SKU / pallet change, cancel, reopen, delete, also from the ECRS page), `lwb_ecrs_truck_update(truck, rows, cap, reason)`, `lwb_ecrs_truck_delete(truck, reason)`, `lwb_ecrs_truck_log_list(truck)`. An order already received on a bill is refused (change / delete the bill instead). ECRS orders never move stock or money.
- Screenshots (mocked data): project files `purchase-ecrs-edit/`.

## One brand picker everywhere: SKU Master + Company / Brand > Pay company (8 Dec 2026, Mohit)

- Site-wide audit: every page already follows the top bar picker (erp-shell.js `brandTop`, `lwb:brand`) except SKU Master (visible chips with `{local:true}`, did not follow top bar changes) and Company / Brand > Pay company (own Company drop-down).
- sku-master.html: chips removed; `brand` follows `LWBBrand.get` + `lwb:brand`. "⚠ No company (N)" is a warning toggle shown only when SKUs have no company. Company column hidden (`table.one-brand .co-name`) when a brand is picked. Bulk "Set company" row shows only when SKUs are ticked. Unit filter stays (not a brand).
- companies.html Pay company: company = top bar brand (All brands = first company, with a muted hint); re-renders on `lwb:brand`. Party credit form's Company starts from the top bar brand.
- Form fields that save a brand on a record (SKU / supplier company, payment brand in party-pay.js, bank row brand, WhatsApp MGR brand, Brand reset) are data, not filters, and stay. No SQL.

## Every role has its own Dashboard, work numbers first (7 Dec 2026, Mohit)
- Mohit: Godown Manager Harsh Gajera had no Dashboard in the menu ("where does he start?"); the GM task dashboard spent most of the page on other things. Tally every role's work and give each a suitable dashboard.
- Dashboard always on: erp-shell.js `hiddenPages()` / `menuFor()` drop dashboard.html from hidden; users.html Pages shows it ticked + locked ("always on"). `lwb_dashboard_always_on_setup.sql` removes dashboard.html from every saved hidden list (cause for Harsh). erp-shell.js ?v=20261207v on every page.
- dashboard.html: every role gets the compact top (was Admin only): one slim row (name + role chip, 🔍, refresh, date); search, task list, photo banners, Post banner go under the dashboard ("Search · My tasks"); pending-task strip one line; empty "Pending Work" box hidden. Cashier no longer jumps to the Cashier page. Admin "view" list has Cashier / Transport / Driver too. Give task hidden for Accounts / Cashier / Driver.
- role-dashboard.js (?v=20261207rd): `strip()` = compact tiles row first on every role (rd-tl, "›" corner = opens list). Godown Manager: 6 count tiles (Load, Gate out, Unload, Returns, Tasks, Done today; tap = jump), Gate duty one slim line. Salesman: Today's orders, Today's target (still needed this month ÷ days left), month target %, Delivered today, Pending delivery; date-wise table (7 days + month: orders, ₹, cases, delivered). New Driver (to deliver now with Deliver → button, waiting for loading, done today, cash collected, trips date-wise), Transport (PO to give vehicle, vehicles out / free, at godown, delivered; lwb_vehicle_day + orders), Cashier (cash in hand, money in / out today, to receive from drivers, night handover, today's entries, cheques). Accounts: tiles before quick buttons.
- SQL `lwb_driver_my_days_setup.sql` (test `tests/driver-my-days`, PGlite, 4 tests): `lwb_driver_my_days(p_days)` day-wise trips / PO delivered / cases / cash for the logged-in Driver only (mobile match), others get [].
- Screenshots (mocked data): project files `role-dashboards-v2/`.

## Godown Manager dashboard = today's work as tasks (7 Dec 2026)
- Mohit: the Godown Manager / Gate Pass holder should see his work on the dashboard as tasks (which vehicle to load, which to unload, gate steps in order) and act from there.
- `role-dashboard.js` `warehouse()` rewritten (no SQL; reads `lwb_gate_board` when allowed): Gate Pass duty strip (yours / X has it + Call / nobody → "▶ Start my duty" = `lwb_gate_start` / handover → "✓ Take duty" = `lwb_gate_accept`), "N jobs to do · M done today" + chips (Load / Gate out / Unload / Returns / Tasks, tap = jump). Task cards per vehicle with number plate, driver 📞, PO · cases, step bar and one button: 1 Load (Came → Loading → Loaded → Tally bill → Gate out; Start loading / Continue → loading-dispatch.html?order=), 2 Gate out (holder: every loaded vehicle at the gate, Out for delivery → gate-pass.html?tab=out, bill pending = waiting; others: their own loaded vehicles, "Gate: NAME"), 3 Unload purchase (holder: every unchecked / photo-pending vehicle; others: given to them; "✓ Check & photo" / "📷 Add photo" opens purchase-damage.js form on the dashboard), 4 Returns (holder: list → driver-returns.html?order=; others: count). Side: My tasks, Done today, SKU-wise pending qty. CSS in role-dashboard.css ("Godown Manager: today's work as tasks"). Screenshots (mocked data): project files `gm-task-dashboard/`.

## ROI on a party / PO line: highlighted, not a loss (7 Dec 2026, Mohit)
- Mohit: "rate not working for a party -> I use ROI there; highlight it; with ROI it is not a loss".
- lwb_order_roi_setup.sql: `order_items.roi_used` (₹ / case), `lwb_order_roi_mark(order, [{sku, roi}])` (Admin), `lwb_rate_card_save` keeps lines[].roi when Admin saves.
- order-entry.html (Admin, Profit ON): ROI column has "+ ROI 5" / "ROI 5 ✓" per line (row.dataset.roiUse); landing − ROI, row light red (pf-roi), loss only if still below; summary "ROI ₹X used". Auto ✓ when the party's ROI offer rate is on the line (rate-card.js `rateCardRoiFor`, preloaded on party pick). Marks saved after PO save / modify.
- rate-card.js: landing always without ROI; "With ROI" toggle removed. Admin changing a rate gets "Use ROI ₹5" on that row -> margin after ROI, saved as offer line roi.
- profit-view.js (?v=20261207): cols/total/loss take roi; warehouse-orders PO view shows "ROI ₹X" chip, red row, "ROI ₹X used" in summary.

## Rate requests decided in the popup / Rate card, no Party Rate Offer link (7 Dec 2026, Mohit)
- Mohit still landed on Party Rate Offer: the "Rates to check" popup (rate-recheck.js, every page for Admin / Sales Head) had "Open asks" -> party-rates.html#asks and "Party offers" links.
- rate-recheck.js: pending PO lower-rate asks come from `lwb_rate_ask_list(p_days)` and get Keep / Approve / Reject inline (`lwb_rate_ask_decide(uuid,bool,bool)`); landing-changed tasks keep Open Slab Rate + Checked. `LWBRateRecheck.open()` / `.pending()`.
- rate-card.js: "Rate requests N" button (Admin / Sales Head) opens that popup. party-rates.html stays only behind Rate card "More ↗". No SQL.
## View as user fix: "permission denied for function lwb_view_as_open" (7 Dec 2026, Mohit)
- Live: picker stuck on "Opening…"; the error popup sat behind the picker. Cause: `lwb-view-as` ran verifyOtp on the server client, so the next call (lwb_view_as_open) went as the person, not with the server key. Now a separate client opens the session.
- view-as.js?v=20261207b: errors show in red inside the picker, 30 s time limit, fresh Admin token via client.auth.getSession().

## View as user: Admin sees the site exactly as any login (7 Dec 2026, Mohit)
- Mohit: check from the app and the web what each user (e.g. Nadim 3) sees, and change his view from there.
- Manage Users: "👁 View as user" button (picker: search + role filter + last 5 views) and "👁 View" on every active non-Admin row; side menu Admin > "View as User" (users.html#viewas).
- Edge Function `lwb-view-as` (Verify JWT ON): active Admin only, active non-Admin target only. Opens a real session for the person (one-time magic link made and used at once, same as lwb-mpin-login), records it with `lwb_view_as_open` and returns the tokens.
- SQL `lwb_view_as_setup.sql` (test `tests/view-as`, PGlite, 4 tests): table `lwb_view_as_sessions` (RPC only), `lwb_view_as_mode/me/open/end/log`. `lwb_maintenance_gate()` now first checks the JWT session_id: a view session gets `transaction_read_only = on` for every call (no insert / update / delete, inside RPCs too), only `/rpc/lwb_view_as_end` may write; after Exit or 2 hours every call is refused (PT403, hint `lwb_view_as_end`). Maintenance + Payment hide unchanged and apply to the viewed person. The person's "Last sign-in" is put back; his session is marked OTP-verified. NOTE: if lwb_maintenance_mode_setup.sql or lwb_pay_hide_setup.sql is run again, run lwb_view_as_setup.sql after it.
- `view-as.js`: Admin's login kept in `lwbViewAsAdmin`, person's session written to the normal auth key, then dashboard.html. Purple strip on top (name, role, VIEW ONLY, ⚙ Settings, ✕ Exit) + purple frame. Fetch guard: no Edge Function calls, no Storage uploads, no auth changes (refresh allowed, logout = Exit); read-only errors show "👁 View only: nothing is saved."; ended session = auto Exit. Exit ends the view session (rpc + auth logout), puts Admin's login back, goes back to Manage Users; ⚙ Settings opens users.html?u=<id> (row marked, Pages panel open).
- erp-shell.js (?v=20261207s): loads view-as.js while viewing; Logout = Exit; no idle logout, no task siren; erp-operations-notifications.js skips phone alert setup (Admin's phone alerts stay his).
- Works in the Android app too (same website in Chrome). Screenshots (mocked data): project files `view-as-user/`.

## Payment hide: fully silent (7 Dec 2026, Mohit)
- Mohit: Accounts saw the Accounts · Tally page with "Payment details are hidden." Nobody may see any sign that something is hidden; no notification either.
- erp-shell.js (?v=20261207q): a payment page while ON goes straight to the Dashboard with no message. A page left open when the switch goes ON reloads at the first refused call (404 hint `lwb_ph`), and the switch is re-read every 30 s / when the tab comes back.
- `lwb_pay_hide_setup.sql` (run again on merge): refused calls now answer a plain 404 "Not found" (was PT403 "Payment details are hidden."). New `lwb_pay_note(type, title)`; restrictive SELECT policy `lwb_pay_hide_notes` on erp_notifications hides payment / cash bells while ON (they come back when OFF); `lwb_push_enqueue()` sends no phone push for them while ON. NOTE: if lwb_web_push_setup.sql is run again, run lwb_pay_hide_setup.sql after it.
- No word "Accounts" while ON: side menu group "Accounts" shows as "Bills & Documents" (only bills / documents left; STTS Ledger also closed), breadcrumb same; Accounts / Cashier login label shows "Office" (top bar + Dashboard badge); old accDash box hidden. erp-shell.js ?v=20261207r.
- What's new entry 51 (Payment hide) taken out so other logins never read about it; next entry id is 52.

## Payment hide: secret owner switch (7 Dec 2026, Mohit)
- Mohit: one Admin option, opened only by a code word in Module Search and turned ON / OFF with a WhatsApp OTP, that hides every payment / accounting detail (advance, due, outstanding, cashier, cash in / out, receipts, ledgers) from everybody (Admin, Accounts, Cashier, Sales Head, Salesman). Only the PO / order flow stays.
- SQL `lwb_pay_hide_setup.sql` (test `tests/pay-hide`, PGlite, 7 tests): table `lwb_pay_hide` (one row: is_on, code word SHA-256, owner = main Admin, OTP hash / tries / sends), `lwb_pay_hide_log`. `lwb_pay_hidden()`, `lwb_pay_hide_state()` (every page), `lwb_pay_hide_word_ok(word)` (Admin, 10 wrong / 15 min lock), `lwb_pay_hide_info(word)`, `lwb_pay_hide_set(word, otp, on, new_word)`. No code word in the repo (public): before one is set, Admin types "payment hide" in Module Search once and sets it with the OTP.
- Server side: `lwb_maintenance_gate()` (PostgREST pre-request hook) now also refuses, for every login incl. Admin, every API name matched by `lwb_pay_hide_blocks()` (lwb_acc_*, cashbook, bank_stmt, sales_outstanding, payment_*, receipt*, party ledger / bills / credit / openings, tally payments, kasar, driver collections, company pay, dup notes, GST, evening report, daily summary / daily WhatsApp ...) with PT403 "Payment details are hidden.". Edge Functions (service role) are not stopped. NOTE: if `lwb_maintenance_mode_setup.sql` is run again, run `lwb_pay_hide_setup.sql` after it.
- Edge Function `lwb-pay-hide-otp` (Verify JWT ON): Admin + right code word -> 6-digit OTP on WhatsApp (template lwb_login_otp) to the OWNER's Login Mobile, never the caller's.
- `pay-hide.html` (not in any menu): status badge, Send OTP / OTP / ON-OFF in one row, change code word, last 8 changes.
- erp-shell.js (?v=20261207p on every page): `lwbPayHide` cache + `<html class="pay-hidden">`, payment pages dropped from menu / search / bottom bar and closed ("This page is closed right now"), cashier chip + evening report off, state re-read on every page (a change reloads it). Module Search Enter: Admin's code word opens pay-hide.html before the Cashbook code check.
- PO list: no Party Due column / Outstanding pill (CAN_PAY). New PO party-due box hidden. Dashboards (role-dashboard.js, admin-business.js): no Outstanding / Cash / Expenses / Net profit tiles, no outstanding / payable in brand-wise, no cheque / night-close alerts; Accounts home shows only orders + returns.
- Not covered: the scheduled daily WhatsApp report Edge Function still sends its own text; driver still enters cash collected at delivery.
- Screenshots (mocked data): project files `pay-hide/`.

## WhatsApp share: open WhatsApp only once (7 Dec 2026, Mohit)
- Mohit: godown location came twice in one WhatsApp message (2nd link stuck to the phone number).
- Cause: `wa-share.js` `wa()` used `window.open(u,"_blank","noopener")`, which always returns null, so the `if(!w)location.href=u` fallback also ran. wa.me opened twice and WhatsApp Desktop appended the 2nd text to the same chat draft.
- Fix: `window.open(u,"_blank")` + `w.opener=null`; fallback only when the popup is really blocked. Same path is used by Users > access code WhatsApp. `wa-share.js?v=20261207a`.

## PO pages in Light Luxury Gold theme (6 Dec 2026, Mohit)
- Mohit picked design "F2" (white + gold) out of 12 New Sales Order designs + 5 light colour combos (project files `po-entry-designs/`).
- New `po-gold-theme.css`, loaded after erp-shell.css in `order-entry.html` and `warehouse-orders.html`; both pages have `<body class="po-gold">`. Colours only, no layout / JS change: cream page, white cards, gold chosen options (Normal, Case / IC, transport, PO List tab, selected stage tab), gold Save PO / + New PO / Start order, total in green, line being typed gets a gold band. Urgent stays red. No SQL.
- Screenshots (mocked data): project files `po-gold-live/`.

## Party asks rate: only items not taken 30+ days + "Save PO" button (6 Dec 2026, Mohit)
- Mohit: salesmen should not ask a new rate every time; allow it only for an item the party is not taking (discontinuing). Button just "Save PO" (approval comes later).
- SQL `lwb_party_rate_ask_rules_setup.sql` (tests in `tests/party-sku-push`, 7 pass): `lwb_ask_item_last(party, item)` (SKU or Rate card pack via `lwb_rate_pack_skus`); `lwb_rate_ask_add` now refuses an item bought in the last 30 days, an item decided (Given / Counter / Rejected) in the last 30 days, and a 6th open ask per party.
- `push-items.js`: stopped = 30+ days (was 45); `LWBPush.askBlock()`; save popup shows "Rejected 04-Dec · ask after 03-Jan" instead of the ask box. `rate-card.js`: ask box only on never / 30+ packs, "—" otherwise, filter "30+".
- `order-entry.html` `newOrderButtonLabel`: "Save PO" for every login (was "Save PO for Approval" / "Submit to Warehouse Manager" / "Submit Order"); slip / rate-OK labels unchanged.

## Push items the party never bought + Party asks rate (6 Dec 2026, Mohit)
- Mohit: while taking an order, highlight the items a party has never bought / stopped buying and push them; in the Rate card show when each was last bought; let the party "ask a rate"; Delivery priority only Normal / Urgent.
- SQL `lwb_party_sku_push_setup.sql` (test `tests/party-sku-push`, PGlite, 6 tests): `lwb_party_sku_last(party)` (per SKU last PO date / cases / PO count, same qty rule as `lwb_sku_last_sale`, cancelled / rejected / draft / deleted left out; Admin, Sales Head, Salesman only his own party), `lwb_sku_party_count()` (parties per SKU, 90 days, count only), table `lwb_party_rate_asks` + `lwb_rate_ask_add / _list / _decide` (one open ask per party + item; Sales Head / Admin Give / Counter = continuous Party Rate Offer from today, note "Party asked rate"; Reject), table `lwb_order_push_notes` + `lwb_order_push_save / _get` (what the save popup showed for a PO). Tables closed to direct reads (RPC only).
- `push-items.js` (Order Entry + PO / Sales List): `LWBPush.load` on party pick; save popup once per order (never-bought of the brand by "parties buy" count + stopped 45+ days, max 10): cases add PO lines and the save runs again, "Party asks ₹", why not; after save the note + asks are stored. Approve (Sales Head / Admin, `approveOrder`, after the GST / Cash popup): KPIs, open asks with Give / Counter / ✕, pushed / not-added items with reason; when shown it replaces the plain approve confirm. Skipped for Pallet qty mode and cash sale.
- `rate-card.js`: badge per pack (Never bought / N days / date), red / orange row, filter chips All / Never / 45+ / Asked, "+" adds the pack SKU to the PO (`addSkuLine`), "Party asks ₹" column + "Send rate ask" for logins that cannot change rates; Sales Head / Admin see open asks under the pack with Give / Counter / ✕. Exposes `rateCardSkuRate`, `rateCardPackOf`, `rateCardPacksLoad` for the save popup.
- Priority: High button removed (Order Entry + PO / Sales List). An old High PO keeps High until Normal / Urgent is tapped (`keepOldHigh`).
- Salesman never sees landing / margin / ROI in these popups.

## Brand of every staff login + Admin task (6 Dec 2026, Mohit)
- Mohit: give Admin a task with a filter to set Coca-Cola / Rajnigandha / Both for Accounts, Cashier, Sales Head, Salesman; then each sees only their brand.
- SQL `lwb_user_brand_task_setup.sql` (test `tests/user-brands`, PGlite, 4 tests): table `lwb_user_brand_set` (who Admin has set; "Both" = all brands stored as no rows, still counted). `lwb_set_user_companies` now also takes Accounts / Cashier (Admin only), every active brand ticked = all, marks the login set. `lwb_my_brands()` = brands of the signed-in login for every brand role (Accounts / Cashier included). `lwb_user_brand_list()` Admin only. One URGENT task (auto_key USER_BRANDS) for the main Admin. NOTE: re-running `lwb_company_brand_setup.sql` puts back the old `lwb_set_user_companies`; run this file again after it.
- Accounts / Cashier are limited on the pages only (brand-filter.js `mine` = lwb_my_companies, else lwb_my_brands; top bar hidden for one brand; role-dashboard.js uses it for Accounts). Database row rules (lwb_my_companies) stay only for Sales Head / Salesman, so cash, bank and day book stay shared.
- tasks.html `ubBox`: role + brand (Not set yet / one brand / Both) filters, search, chips per company + Both, Save per person; task goes DONE when every login is set. users.html Brands pill now also for Accounts / Cashier.
- Screenshots (mocked data): project files `staff-brand-task/`.

## Brands separate everywhere: site audit (6 Dec 2026, Mohit)
- Mohit: Rate & Scheme > Party ROI popup listed Rajnigandha categories with COCA-COLA on top. Audited all 88 pages; fixed popups / dropdowns / SKU + category lists / counts that ignored the top brand.
- Coca-Cola-only pages (rates.html, party-rates.html ROI popup, ecrs.html SKU list, stts-ledger.html) use only Coca-Cola SKUs (lwb_companies name /coca/i). ROI save keeps other brands' hidden "no ROI" categories.
- Follow top brand + lwb:brand now: sales-team SKU Visibility, web-orders list/counts, dashboard approval pill + Focus SKU list, warehouse-orders Add SKU (PO's brand) + drafts, order-entry drafts, market-report, rate-card.js, sku-master categories, role-dashboard Accounts home, goods-inward SKU search, stock-transit/godown-report SKU lists, purchase-damage arrived popup, purchase-register suppliers/claims/missing bar, reports dropdowns, stock-audit summary, tax-invoice PO list, tally-check, sales-return lines, bill-change SKU lists, party-pay brand default + search balance, accounts-dashboard pay/dup notes/company paid/refund, party-billing PO changes + GST check, acc-hub/finance counts, customer-master, party-ledger opening brand, sales-outstanding salesmen, bank-statement.
- Not done (need SQL or owner's call): cashbook outstanding, stock-transfer Daily, gate-pass, transport-allocation, Salesman / Godown home, brand-wise targets, mixed-PO totals.
- Screenshots (mocked data): project files `brand-separation-audit/`. No SQL.

## Party Rate Offer folded into Rate card; Party ROI setting in Rate & Scheme (6 Dec 2026)
- Menu: "Party Rate Offer" removed (erp-shell.js). Page still works; opens from Rate card footer "More ↗" (Admin / Sales Head), Rate recheck and ROI report links.
- rates.html: new "Party ROI ⚙" button in the top bar shows lwb_party_roi_settings ₹/case; popup edits ₹/case + "ROI given on" categories (Admin only, `lwb_party_roi_settings_save`). Same data the Rate card "With ROI" uses.
- erp-shell.js?v=20261206f, rate-card.js?v=20261206c. No SQL.

## Rate card: ROI from Party Rate Offer setting (6 Dec 2026, Mohit)

Live: Rate & Scheme Landing ROI and main ROI are 0, so With ROI showed "ROI 0". The ₹5 lives in lwb_party_roi_settings (Party Rate Offer > ROI ⚙,
with No-ROI categories). rate-card.js roiOf(pack, sku): pack ROI, else that ₹ / case unless a linked SKU's category is No ROI ("No ROI"),
else Rate & Scheme ROI. Same landing as the Party Rate Offer popup (e.g. 250ML CSD 442.67 - 5 = 437.67). No SQL.
## One brand picker: Order Entry follows the top bar + Manage Users > Brands (6 Dec 2026, Mohit)
- Mohit: Order Entry had its own BRAND chips (local, not synced) next to the top bar picker, so top showed RAJNIGANDHA while the page chip was COCA-COLA. Keep only the top bar one.
- order-entry.html: no brand chips any more. `brandChoice` starts from `LWBBrand.get` and follows the `lwb:brand` event of the top bar. `#brandPick` now only holds the hint (slip / 2 POs), hidden when empty; the phone setup popup no longer carries Brand. A draft / website order of one brand switches the top bar to it (`useBrand` -> `LWBBrand.pick`).
- erp-shell.js `brandTop`: a login with exactly ONE brand gets no picker and no label at all (saved brand set to it).
- users.html: for Sales Head / Salesman rows a small "Brands: All / COCA-COLA" pill under Login opens a Brands row (chips + Save Brands) -> existing `lwb_set_user_companies` / `lwb_brand_team` (same data as Companies > Team brands and Sales Team Setup). All ticked = saved as all. No SQL.
- Screenshots (mocked data): project files `one-brand-picker/`.


## Rate card: (i) rate history + who can change rates (6 Dec 2026, Mohit)

- lwb_rate_card_perm_setup.sql: `lwb_rate_card_editors` (Sales Head / Salesman Admin allows), `lwb_rate_card_can_edit()` (Admin or allowed),
  `lwb_rate_card_info()`, `lwb_rate_card_people()` / `lwb_rate_card_people_set(user, on)` (Admin), `lwb_rate_card_save(p)` (allowed login:
  one CONTINUOUS Party Rate Offer from today; landing kept only for Admin / Sales Head), `lwb_rate_card_history(party, item)`.
  Test tests/rate-card/perm.test.mjs (PGlite, 2 tests).
- rate-card.js: rate boxes + Save only when can_edit (a Sales Head without permission sees rates + net landing, no boxes);
  Admin "👥 Who can change" list with Can change / View only per login; (i) on each pack opens the party's rate history
  (newest first, ± change, who, ROI tag, cancelled struck out).
- tests/whats-new: Admin list is capped at 40 rows (whats-new.js MAX_ROWS); the test now expects min(rows, 40).

## Rate card: ROI rate line in red (6 Dec 2026, Mohit)

Mohit: a pack whose party rate was made with ROI passed on must stand out. rate-card.js loads `lwb_party_rate_last(party)` (Admin / Sales Head)
and marks the pack whose rate comes from an offer line with roi > 0 (same offer no.): whole line light red, blinks 3 times, red tag
"ROI ₹5 used" (Admin) / "Special rate" (Sales Head, no ROI word). Salesman: nothing. No SQL.

## Rate card: With ROI fix (6 Dec 2026, Mohit)

Mohit: With ROI / Without ROI showed the same landing. Live packs have no own ROI and main ROI is 0, so calcLanding(pack, null) = no ROI.
rate-card.js roiOf(pack): pack ROI, else Rate & Scheme Landing ROI (roi_landing, the "ROI 5" of the PO grid), else main ROI; the value shows under each landing. No SQL.
## Confirm popup on top of a modal <dialog> (6 Dec 2026, Mohit)

- Bug: Order Entry > Drafts > 🗑 opened "Delete this draft?" behind the Drafts popup and it could not be clicked.
  The Drafts popup is a `<dialog>` opened with `showModal()` (browser top layer, page made inert), so the
  z-index 5000 `.erp-dlg-back` from `erp-shell.js` stayed under it.
- Fix (`erp-shell.js` alert / confirm / prompt): when a `dialog:modal` is open, the popup is put inside its own
  `<dialog class="erp-dlg-host">` opened with `showModal()`, so it is the newest top-layer item and works. Esc / Cancel
  close only the confirm; the page popup stays open. Fixes every confirm opened from any modal dialog on any page.
- Cache: erp-shell.js / erp-shell.css bumped to `?v=20261206d` on all pages.
  (then erp-shell.js `?v=20261206e` for the one-brand top bar change)

## Order Entry: Rate card popup (6 Dec 2026, Mohit)

Mohit: on a call the party asks "250 ml me kya rate?"; all pack rates should show at once after picking the party.
- rate-card.js: "📋 Rate card" button in the grade tag line (shown for every picked party). Popup lists every active rate pack
  (new `lwb_rate_card_packs()` in lwb_rate_card_setup.sql, any PO-entry login, names + SKU keys only) with the party's rate:
  same rule as the PO lines (lower of Party Rate Offer and Grade / Focus; else last bill; else slab; else rate list) + source line.
- Admin / Sales Head: rate box per pack, changed rows yellow, "Save N rates" -> `lwb_party_rate_offer_save` (CONTINUOUS, from today,
  item = pack name), then party rates reload so order lines use the new rate. Typing above the Grade / Focus rate warns that the lower one wins.
- Landing + margin per case: Admin "With ROI / Without ROI" switch (calcLanding with pack ROI or 0); Sales Head "Net landing" (ROI 0), the word ROI never shows.
- Salesman: view only, rate only. Test tests/rate-card (PGlite, 2 tests). Screenshots (mocked data): project files `rate-card/`.

## Share: Photo card button on phones (6 Dec 2026, Mohit)

iPhone WhatsApp did not build the Google Maps photo card for text that came through wa.me (PC WhatsApp does). wa-share.js: on touch phones with navigator.share a "Photo card" button opens the phone share menu with the first https link as url and the rest as text; the user picks WhatsApp + chat. Not tested on a real iPhone at merge time.

## Share: Godown location card (6 Dec 2026, Mohit)

Mohit sent "My location" from the computer: WhatsApp showed a bare 21°12'37"N pin (computer location is Wi-Fi based, approximate) and "�" for the 📍 emoji, twice (tapped twice).
- wa-share.js: chips Godown location / Office address put the Google Maps PLACE link first (lwb_tracking_settings.godown_map_url via new `lwb_share_info()`, any active login) + bold title + English address + "Contact: name - mobile". Tapping again replaces the block (no duplicates). My location now: one block, shows accuracy, warns above 300 m.
- To box searches the Dial Book (`lwb_dial_book`, names + half-hidden numbers, same who-sees-what, cached 5 min). On Send the full number comes from `lwb_dial_call(kind, ref, 'WhatsApp Share')`, so it is in the call log. 10 typed digits still work. No new SQL for this.
- `LWBShare.clean` drops emoji outside the basic plane from the wa.me text (WhatsApp Desktop shows them as "�"). SQL `lwb_share_places_setup.sql`.

## First-time access code + WhatsApp Share button (6 Dec 2026, Mohit)

Like the Members page of Everest Savings Mandal.
- users.html Login cell: "App active" (has signed in) or "Not started" pill. "Create access code" (never signed in) / "Reset code" (App active) -> `lwb_admin_access_code(user)` (Admin, active login with a Login Mobile) gives a 6-digit code, shown big with WhatsApp (wa.me to the user's mobile, message with luxurywristbrand.com/login.html?first=MOBILE) + Copy. "Code given · till" shows an unused code (`lwb_admin_access_codes()`).
- SQL `lwb_access_code_setup.sql`: code kept as sha256("reset:"+user+":"+code) in `lwb_pw_reset_codes` (same table/hash as the WhatsApp forgot-password), 3 days, 5 tries, `issued_by` / `issued_at` added. Test `tests/access-code` (PGlite, 2 tests).
- login.html "First time / Access code" form (`?first=MOBILE` opens it): mobile + code + new password -> Edge Function `lwb-forgot-password-wa` action "reset" (no change except `cashier` added to its roles, it was missing).
- wa-share.js `LWBShare` (url / wa / open / copy / SITE): reusable one-tap WhatsApp. erp-shell.js adds a "Share" button in the top bar on every page: To (optional), message, 📍 My location (one-time, on tap only), 🔗 This page link (always luxurywristbrand.com). Create Login "Send on WhatsApp" also uses it.

Mohit (LXY-00969 / LXY-00954): Track popup "Approved" showed only the time, no approver name.
- SQL `lwb_po_journey_who_setup.sql` (test `tests/po-journey-who`, PGlite, 2 tests): `lwb_po_journey_who(ids)` (Admin / Sales Head / Godown Manager / Accounts, max 50) returns names: made_by (orders.created_by), approved_by (orders.approved_by, else change log status -> approved), assigned_by (change log on the PO's dispatch_assignments row), loading_by / loaded_by (change log loading_started_at / loading_completed_at or status, else Admin Mark Loaded), bill_by (lwb_tally_invoices.entered_by, else change log), delivered_by (Admin / Sales Head mark, else driver report, else change log). Adds index `lwb_change_log (table_name, row_id)`. Steps before the change log (5 Nov 2026) may have no name.
- `warehouse-orders.html`: `loadJourneyData` also calls it (not for the bill popup); each step gets a "👤 Approved by / Assigned by / Started by / Loaded by / Bill by / Delivered by NAME" line (name bold green). PO made shows "Entered by" only when the login differs from the salesman. If the RPC fails the steps show without names. Screenshots (mocked data): project files `po-track-who/`.

## Order Entry: lower of Party Rate Offer and Grade / Focus rate (5 Dec 2026)

HARDIK AGENCY (Grade A, focus) got 455 from old offer RO-1811-01 while Focus rate was 450 (offer always won).
order-entry.html applyRates: when gradeFixed(row) < offer rate, the offer is ignored, the Grade / Focus line runs and the
hint says "Focus rate X used · offer Y (RO-..) is higher". lwb_offer_vs_grade_setup.sql: lwb_party_grade_rate(party, sku)
+ lwb_party_offer_item_lock lets a salesman save from the Grade / Focus rate up to the offer. Test in tests/party-grade.

## Slab Rate: "No SKU" tag + save check (5 Dec 2026)

Mohit: CAN.325ML PEDEATOR MRP. 70 is in Slab Rate (NO CATEGORY, all Set rate) but "325" finds nothing in SKU Master.
It is a rate pack with no SKU linked (no SKU exists), and no grade rate typed for it yet. rates.html: red "No SKU" tag
on such packs; after Save, every slab rate sent is checked against the reloaded list and a miss is alerted. No SQL.

## Update rate: list rate optional (5 Dec 2026)

Mohit could not save grade rates for 200ML CSD (list rate 0): Apply said "Apply List rate 0" and then "Enter the list
rate". rates.html openUpdate: list rate is optional when at least one grade rate is typed; header shows "List rate not
set" (no minus-landing margin); button reads "Save N grade rates (+ List rate X) from <date>". No SQL.

## Slab Rate: grade rates were never saved (5 Dec 2026)

Mohit set 150ML MZ grade rates in Update rate; the Rate Ledger showed them but the list said "Set rate" everywhere.
Cause: lwb_rate_slabs_save began with a bare `DELETE FROM lwb_rate_slab_rates`, which Supabase safeupdate refuses, so
every slab save failed after the ledger entry was written. lwb_slab_rate_save_fix_setup.sql: delete only rows not sent
+ upsert; once, grade / focus rates typed since 4 Dec are put back from the Rate Ledger (latest typed value, only where
missing). rates.html: history reads "A+ set 265" / "removed", auto note lists the grade rates, the 🚩 flag opens the
pack's Update rate (history). Lesson: never write a DELETE / UPDATE without WHERE in a function called from the app.

## Order Entry grade tag: no ladder text on empty order / focus party (5 Dec 2026)

Mohit saw GAYATRI COLDDRINK (Grade A, focus party) with "CASE SALE rate for this order · 1,500 kg more → C rate".
Cause: with 0 kg the grade ladder (pickGrade) meets no condition and falls to the lowest grade; and for a focus party the
Focus rate is filled anyway. Fix (order-entry.html showGradeTag): the "X rate for this order" / "more → rate" text is shown
only when the order has weight and the party is not a focus party. Grade badge + ★ Focus pill stay. No SQL.

## Admin Mark Delivered on Out for delivery POs (5 Dec 2026, Mohit)
- Bug: 50 POs sent Out for delivery together (Admin, no vehicle on Transport) → bulk Mark Delivered only said "No vehicle given", no date popup.
- Fix: the "vehicle first" rule skips a PO already Out for delivery (lwb_po_out_delivery row): `markIsGodown` in warehouse-orders.html and the vehicle check in `lwb_admin_mark_order` (lwb_admin_mark_load_deliver_setup.sql). Loaded / not-out POs still need the vehicle.

## Profit: Gross without ROI, Company ROI month wise (4 Dec 2026, Mohit)
- role-dashboard.js `landingOf(R,sku,day,noRoi)`: Business Overview and Today's Profit use landing BEFORE ROI (noRoi = true). Stock value in Business Overview too.
- lwb_company_roi_month_setup.sql: `lwb_company_roi_months(month, roi_per_case)`; `lwb_company_roi_set(month, roi)` (Admin, NULL = none); `lwb_company_roi_get(from, to)` = Coca-Cola Goods Inward cases (no-ROI categories left out) × that month's ROI.
- ROI ON / OFF chip in the Business Overview head (localStorage lwbBizRoi, default OFF, Mohit 5 Dec): OFF = Gross / Net without ROI; ON = Gross + ROI, Net = Gross + ROI − Expenses, P&L shows the ROI row.
- admin-business.js P&L: "+ Company ROI (support)" row (tap → months; tap a month → set ROI). Net = Gross + Company ROI − Expenses. Month with purchase but no ROI row shows "month not set" (amber).

## Sales Head task: party brand + Coca-Cola grade (4 Dec 2026, Mohit)
- lwb_party_brand_grade_task_setup.sql: one URGENT task per active Sales Head (auto_key PARTY_BRAND_GRADE).
- tasks.html `pbBox`: party list inside the task (search, pending first, 60 shown). Each party: Coca-Cola / Rajnigandha / Both chips + Coca-Cola grade (a must for Coca-Cola / Both) + Save → `lwb_party_brand_grade_save(customer, brand, grade)` (sets `brand_ids` for those two companies, grade via `lwb_party_slab_set`). Task goes DONE when every party is done.
- `lwb_party_brand_grade_list()` (Admin / Sales Head): active parties (not CASH SALE) + grades. Rajnigandha grade is decided later.

## ROI on a grade (pack wise) + grade meaning inside the task (4 Dec 2026, Mohit)
- Slab Rate → Update rate has an ROI column: tap "ROI ₹X" on a grade for that pack. Stored in `lwb_rate_slab_roi(pack_id, code)` via `lwb_rate_slab_roi_set(pack, codes[])` (Admin / Sales Head). ROI ₹ = Party Rate Offer ROI setting (`lwb_party_roi_settings.roi_per_case`); no-ROI categories show "No ROI".
- Margin of an ROI grade = rate − (landing − ROI) in the popup, the Slab Rate table (green ROI tag) and ± Grade rate preview. Display only: rates, PO Entry and the ROI report are unchanged.
- tasks.html: task with auto_key GRADE_MEANING_SETUP shows a box per grade; Save calls `lwb_rate_grade_info_save` and marks the task done when all are filled (else Started with a note).
- SQL: lwb_grade_roi_setup.sql. Test: tests/party-grade (9 tests).

## Grade meaning + cash sale / no-grade mapping (4 Dec 2026, Mohit)
- Slab Rate → Update rate shows only party grades (+ focus); the base rule slab is shown as "List rate (base)". Old rule slabs are hidden there (data kept).
- New "ⓘ Grade meaning" popup (rates.html `openGradeInfo`): a meaning per grade (`lwb_rate_slabs.note`) and two mappings in `lwb_rate_slabs.auto_for`: `cash` (CASH SALE party) and `nograde` (party with no grade). Saved by `lwb_rate_grade_info_save(p)` (Admin / Sales Head).
- `lwb_rate_grade_pick` (DB) and `pickGrade` (order-entry.html) start a party with no grade from the mapped grade; with no `nograde` mapping the old rule slabs still pick.
- First run maps CASE SALE → cash, and gives each active Admin one URGENT task (auto_key GRADE_MEANING_SETUP) to write the meanings.
- SQL: lwb_grade_meaning_setup.sql. Test: tests/party-grade (8 tests).

## Rates in ₹5 steps + special party rate ends on landing change (4 Dec 2026)
- rates.html Update rate: rates moved by themselves (Update OMS "move rates", other slabs following a typed base) go up to the next ₹5 (`up5`). Typed rates stay. party-rates.html margin box: landing + margin up to next ₹5.
- `lwb_party_offer_reset_setup.sql`: `lwb_party_rate_pack_changed` now sets diff = 0 (back to grade rate) on grade offer lines when a landing field changes (GR, MEPD %, OMS, QPS, free bottle, case); list-rate only change keeps the special rate. Fixed-rate lines get the recheck mark as before.

## Party Rate Offer = grade ± difference, many parties (4 Dec 2026)
- `lwb_party_offer_grade_setup.sql`: offer lines get `grade_code` + `diff`; save computes rate = grade Slab Rate + diff; trigger `lwb_party_offer_follow_grade` on `lwb_rate_slab_rates` moves running / upcoming offer lines when a grade rate changes (PO Entry reads the line rate as before). `lwb_party_rate_offer_save_many(p)` = same lines for many parties. List returns grade / diff.
- party-rates.html: One party / Many parties toggle, Grade select (auto = party grade), Fill all packs, − / + per line with grade rate and diff.
- rates.html#slab-rate: "± Grade rate" popup (one grade ± ₹ for shown packs with new margin) and − / + in Update rate.

## Slab Rate page: grades only + Create slab (4 Dec 2026)
- rates.html#slab-rate: "Other slabs" toggle removed (shows grades + focus; old rule slabs only if no grade exists). "+ Create slab" button opens the same Create slab popup (saves at once).

## Party grades + fixed rate + lower-rate ask (4 Dec 2026)
- `lwb_party_grade_setup.sql`: `lwb_rate_slabs.kind` (rule / grade / focus). Seeds grades A+, A, B+, B, C+, C, CASE SALE (converts same-named slabs) and FOCUS PARTY. Party grade = `lwb_customer_master.rate_slab_code` (set via `lwb_party_slab_set`; Sales Head can now too).
- Ladder: from the party's grade down, first ON grade whose condition (transport / kg / pallets) the order meets, else last grade (`lwb_rate_grade_pick`, same rule in order-entry `pickGrade`). Priority: Party Rate Offer > Focus rate (Team Target focus today) > grade rate.
- Salesman cannot go below the fixed rate: "Ask lower rate" saves `order_items.asked_rate/ask_note` (line keeps fixed rate). Bell + task to Admin / Sales Head; Approve / Reject on Party Rate Offer (`lwb_rate_ask_list`, `lwb_rate_ask_decide`, "Keep for this party" = Continuous offer).
- Landing change on a pack -> "Verify rates: landing changed" task (lists low-margin grade rates). `rate-recheck.js` popup "Rates to check" for admin / manager (loaded by erp-shell.js).
- Tests: `tests/party-grade`.

## Sales Targets: daily report image for the WhatsApp MGR group (2 Dec 2026)
- Report tab > "📷 Report image": canvas PNG (1080 wide) with month target / month achieved / today, each person's today target vs achieved (+ "Harsh took ₹X"), day total and month %. Always today + this brand month, follows the top bar brand and the team picker. Phone: share sheet (WhatsApp); computer: download.
- Code: `reportImage()` / `shareImage()` in `sales-targets.html`. No SQL.

## Sales Targets: sale counts for the party's salesman (2 Dec 2026)
- Mohit: Harsh (Coca-Cola Sales Head) also takes orders for parties of Vimal / Mayur / Nadeem / William; the value counts for the salesman the party is assigned to (`lwb_party_salesman`), and the target shows "Self ₹A · Harsh ₹B". Unassigned parties count for the brand's Sales Head (one active MANAGER login with that brand in `lwb_user_companies`; else taker if manager, else taker's head, else taker).
- `lwb_sales_targets_party_credit_setup.sql`: only `lwb_target_data` changes (o[6] = taker, `takers` = names). Other pages / daily WhatsApp report still credit the order taker.
- Tests: `tests/sales-targets/party-credit.test.mjs`.

## Sales Targets brand-wise + Coca-Cola calendar (2 Dec 2026)
- Mohit: Coca-Cola is counted on its own calendar (Dec 2026 = 28/11–31/12, weeks Sat–Fri), Rajnigandha on the normal month. Chosen: a separate target per brand.
- `lwb_sales_targets_brand_setup.sql`: `lwb_brand_calendar` (Coca-Cola 2026 filled from the Coke calendar; no row = normal month), `lwb_target_days_b` (day plan per brand), `lwb_brand_month()`. Brand targets live in `lwb_company_targets`; `lwb_sales_targets` is kept = total of brands (old pages / WhatsApp report).
- `lwb_target_data` now sends brands, cal, bt, old, days per brand and PO value split by line brand (o[5] = company). Brand-limited logins get only their brands. `lwb_target_save` is brand-wise; each brand's team total must equal its company target. Old one-number targets of one-brand people were copied to that brand; others: Admin splits in Setup ("before: ₹X all brands").
- `sales-targets.html`: follows the top bar brand; Month / Week / 2 Weeks use each brand's own dates; Report has a Brand-wise card; Setup has a brand switch, editable month dates, per-brand chain, day plan and SKU grid.
- Tests: `tests/sales-targets/brand.test.mjs`.
## Focus parties: many at once, From → Till (Mohit, 2 Dec 2026)
- Urgent task given to Sales Head Harsh (`lwb_task_harsh_focus_party_2dec.sql`, key FOCUS_PARTY_SETUP): min 5 focus parties per salesman (Mayur, Nadeem, Vimal, William), up to 8; daily follow-up + daily review.
- Sales Targets popup "★ Focus parties": add many parties as chips, From → Till (default today → month end), live "n / 5" count. New RPC `lwb_target_focus_save_many` (`lwb_target_focus_many_setup.sql`) writes one row per party per day, so daily done / not done still works.
- Team card: ★ badge = focus parties set (red "n / 5" under 5). My Target card groups by party with "x / y days ordered" for multi-day ranges; × removes the party for all days shown.
- Soft target for focus parties: later (Mohit).

## Sales Targets: company → Admin → Sales Head → salesman (2 Dec 2026)
- Mohit: company gives the target, Admin gives it down the chain (Sales Heads Harsh, Vishal → salesmen Mayur, Nadeem, Vimal, William). Month / 2 weeks / week / day / custom; value, volume, SKU-wise. Salesman sees today / yesterday vs target, SKUs, active / inactive outlets, focus parties, top items, evening summary; Sales Head his team; Admin all + company report. Salesmen never see margin / ROI support / landing rate / rate +/-.
- Page `sales-targets.html` (menu Sales > Sales Targets, icon `target`, roles admin manager sales). Tabs: Salesman = My Target; Sales Head = My Team / My Target / Report; Admin = Report / Team / Setup. Period bar: Today, Yesterday, Week (Mon–Sun), 2 Weeks (1–15 / 16–end), Month, Custom.
- Targets: month value + cases stay in `lwb_sales_targets` (company = salesman_id NULL). Day plan is worked out on the page: Sundays off, `lwb_target_days` holds day changes (amount or off); days before today = (month − changed days) ÷ working days, today and later = (month − sold before today − changed days) ÷ working days left (short days spread forward). Week / 2-week / custom target = sum of those days; cases and SKU targets follow the same share of the month.
- SQL `lwb_sales_targets_plan_setup.sql` (test `tests/sales-targets`, PGlite, 7 tests): `lwb_salesmen.head_id`, tables `lwb_target_days`, `lwb_target_skus` (month, salesman or NULL = company, sku_key, qty), `lwb_target_focus` (day, salesman, party, note); no direct table access. `lwb_target_scope()` (Admin all; Sales Head himself + salesmen with his head_id, everyone while no head_id is set; salesman himself). `lwb_target_data(from,to)` one jsonb read: people, targets, company (not for salesmen), days, skus_t, o = [person, day, party, PO total, POs], l = [person, day, sku, qty, value], sku_info {sku: [brand, unit]}, parties [person, party, last order, avg 90d], focus (done = that party has a PO that day), rank (salesman: his place only). Credit = PO sales person, else the login that made it (same as the daily WhatsApp report); cancelled / rejected / deleted left out. `lwb_target_save(p)` Admin only: people (head + target), company, SKU-wise (team cannot be more than the company SKU target), day plan; team total must equal the company target. `lwb_target_focus_save/_delete` Admin / Sales Head for his team.
- Evening WhatsApp report (lwb_daily_whatsapp_setup.sql) is unchanged; the page has its own summary card with Share on WhatsApp / Copy. Report tab: Excel ("Report for company") and WhatsApp text.

## SKU Master: price with dates + price history (2 Dec 2026)
- Mohit: edit each SKU's GR, MRP, OMS (cash-off or free bottles), MEPD, ROI, QPS in one place like Flipkart Edit Listing, with From / To dates (OMS / MEPD / QPS change weekly), and see an Amazon-style price history chart per field with a date filter (Week / Month / 3 Months / Year / All) and who changed it. Page text English only.
- Values are per price group (pack, `lwb_rate_packs`), shared by all its SKUs. SQL `lwb_pack_terms_setup.sql` (test `tests/pack-terms`, PGlite, 4 tests): `lwb_rate_packs.roi`, `.mrp`; table `lwb_pack_terms` (pack, field gr/mrp/oms/mepd/roi/qps, mode cash/bottles for OMS, value, valid_from, valid_to, note, source, created_by); `lwb_pack_terms_save(pack, terms)` (Admin / Sales Head; bell 'SKU price changed' to the other editors); `lwb_pack_terms_apply()` puts today's values on the packs (cron 00:05 IST, so future dates start by themselves; QPS ends -> 0, others keep the last value); trigger `lwb_pack_terms_log` records Rate & Scheme page edits as history; seeded once from `lwb_rate_history` + opening values.
- UI `sku-price.js` (loaded by sku-master.html, editors only): "₹ landing" button per row -> right panel (edit form + sticky landing summary + Price history: field / range selector, step chart with Today line and planned shading, NOW box, periods table with changed cells yellow). Pack ROI now used in landing everywhere (rates, order-entry, party-rates, role-dashboard, sales-common, `lwb_profit_breakdown_setup.sql`), else main ROI.
- Edit SKU popup also shows a "Price & scheme" strip (container `#spSkuPrice`, `LWBSkuPrice.strip`) with today's values and an "Edit price & history" button that opens the same panel (Mohit looked for it in Edit SKU). Note: `#spForm` is the panel's own form id, do not reuse it.
- Next: company claim (HCCB ledger: OMS / free bottles / ROI / QPS due vs received), then Rate List from SKU Master.

## What's new popup after every update (2 Dec 2026)
- Mohit: after each update, a popup / side panel tells every role (Salesman, Admin, Accounts …) what changed, numbered 1, 2, 3, in English and Hindi, with an OK button; and every future change must add its entry without being asked.
- `whats-new.json` = the list (newest first: id, date, roles, page, en {t,d}, hi {t,d}); `whats-new.js` = the panel (loaded by `erp-shell.js` `whatsNew()` after the bell). Right side panel on PC, bottom sheet on phone; EN / हिंदी toggle (remembered); NEW entries on top with a gold mark, "Earlier updates" muted below; Admin sees all with role tags; "Open page →" per entry; ✨ top bar button with red count. Opens by itself 1.2 s after a page opens when an unseen entry (≤ 14 days old) exists, and checks again every 10 min while the tab is open. "OK, seen" saves the top id.
- SQL `lwb_whats_new_setup.sql` (test `tests/whats-new`, PGlite + JSON format, 3 tests): table `lwb_whats_new_seen` (user_id, last_id; RLS own row read only), `lwb_whats_new_last()`, `lwb_whats_new_mark(id)` (keeps the higher number). Also saved on the phone (localStorage `lwbWnSeen:<uid>`), so it works if the RPC fails.
- Rule for every PR: `CLAUDE.md` + workflow `.github/workflows/whats-new-check.yml` (fails a PR that changes .html / .js / .css / .sql / Edge Functions without a new entry; `whats-new: skip` in the PR description for no-visible-change PRs). Seeded with the 1–2 Dec 2026 changes (ids 1–12).

## Party refund: give back extra money to a party (2 Dec 2026)
- Mohit: we took more money from a party than its bills and must give the extra back; how does it go in the ledger + an option in Cashier Add entry > Cash Out.
- SQL `lwb_party_refund_setup.sql` (test `tests/party-refund`, PGlite, 4 tests): head "Party refund" (Cash Out), table `lwb_party_refunds` (one per Cash Out entry: party = main party, company_id = brand, date, amount, mode). `lwb_party_allocs.order_id` now nullable + `refund_id` (check: PO or refund): a refund takes the party's free advance of that brand like a bill split, so Advance / Adjust / new-bill auto-adjust never use refunded money. `lwb_acc_party_refund(p)` (Accounts / Cashier / Admin; at most the free advance of that brand, Admin may give more; calls `lwb_acc_add_entry5`). Trigger `lwb_party_refund_sync_trg` on `lwb_acc_entries`: cancel = refund cancelled + advance back (then oldest due bill of that brand); amount / date / mode change follows. `lwb_party_ledger()` patched in place (pg_get_functiondef): row `PARTY_REFUND` = Debit "Refund to party · remark"; `lwb_party_ledger_b()` gives it the refund brand. NOTE: re-running `lwb_party_group_billing_setup.sql` puts back the ledger without refunds; run this file again after it.
- UI accounts-dashboard.html Add entry > Cash Out > Category "Party refund": party list only parties (money with us first), brand chips with advance, "Advance with us → After this refund" (red "party owes" when more), confirm, Dial Book / bill photo hidden. "party refund" is not an expense (finance.html, reports.html, admin-business.js). Ledger labels "Refund to party" (Dr) in accounts-books, party-billing, party-ledger, sales-outstanding. Screenshots (mocked data): project files `party-refund/`.

## PO / Sales: Flipkart-style layout, step 1 (1 Dec 2026)
- Mohit picked the Flipkart Seller Hub style (designs: project files `flipkart-style-designs/`) and asked to start with PO / Sales. Look only, same data.
- `warehouse-orders.html` (CSS block "Flipkart-style layout" at the end of the page style + `.pt-l` label span in `renderTabs`): stage tabs are count boxes (big number on top, step name below; selected = teal border). Phone: one row that scrolls sideways. Web (761px+): clicking a row opens the PO (Order Review / Edit PO) as a panel on the right, full height, with the list still visible; buttons stay at the bottom of the panel. Amount on rows is bold. No SQL. Action column untouched (another thread is changing it). Screenshots (mocked data): project files `po-flipkart-layout/`.

## WhatsApp after the cash handover (1 Dec 2026)
- Mohit: when the night cash handover is done (e.g. Yogesh bhai gives the cash to Admin and to the cashier Vishal), the giver and every receiver get a WhatsApp: how much cash, the notes.
- SQL `lwb_acc_handover_whatsapp_setup.sql` (test `tests/daily-whatsapp/handover-whatsapp.test.mjs`, PGlite, 6 tests): trigger `trg_lwb_handover_wa` on `lwb_acc_shift_handovers` (last waiting part of a batch Received / Cancelled, at least one Received) -> `lwb_handover_wa_call(batch)` (pg_net -> Edge Function `lwb-daily-whatsapp` with `{handover: batch}`) -> `lwb_handover_wa_claim(batch)` (one `lwb_daily_wa_log` row per person, kind HANDOVER, report_key = slip no., once; FAILED may go again) -> image from `lwb_handover_wa_doc(batch)`: date / time, given by, cash handed, office / other, book cash, difference, each receiver given / received / status, office lines, note count, note. Same template `lwb_daily_report` (body "Cash handover", date). No Login Mobile = skipped. Off switch `lwb_daily_wa_config.handover_on` (default on, separate from the daily reports switch). Every handover (morning too), not only night. Edge Function: `{handover}` mode added. Screenshots (mocked data): project files `handover-whatsapp/`.

## Who moves a PO step + qty fix after delivery (30 Nov 2026, from 1 Dec)
- Mohit: Mark Loaded = the Godown Manager doing the loading (or Admin); Out for delivery = today's Gate Pass holder (or Admin); Delivered = the driver (or Admin). Sales Head only views and follows up. Market returns are checked by the Godown Manager / Gate Pass holder. Accounts no longer change a PO before / at loading. After delivery a qty mismatch is fixed by the Sales Head (saved at once + Accounts task "Tally this mismatch") or Accounts (needs Sales Head OK).
- SQL `lwb_po_step_roles_setup.sql` (tests in `tests/bill-change`, 3 new): trigger `trg_lwb_orders_step_role_guard` (status -> loading / loaded: warehouse / admin / quick slip PO; -> delivered / closed / completed: driver / admin), trigger `trg_lwb_return_goods_role_guard` on `lwb_driver_delivery_returns.goods_received_at` (warehouse / admin), `lwb_po_delivered(order)` (driver report, Admin mark, status, Self Pickup / Direct / quick slip once loaded), `lwb_po_mismatch_task(change)` (URGENT `lwb_tasks` row + TASK_NEW bell per Accounts login; bell BILL_CHANGE_TALLY if the task table fails), `lwb_bill_change_request` (Accounts / Sales Head only after delivery; Sales Head applied at once; bell title "PO mismatch — Sales Head OK needed"), `lwb_bill_change_items` + `delivered`, `role`. Edited in place: `lwb_can_mark_po()` = Admin only (Manage Users tick hidden), `lwb_mark_out_for_delivery` / `lwb_undo_out_for_delivery` = Admin only, `lwb_gate_out` / `lwb_gate_undo_out` = holder or Admin, `lwb_gate_board.can_out`.
- UI: warehouse-orders.html (CAN_MARK = Admin, Out for delivery buttons Admin only, "👀 View only · next step" line for Sales Head / Accounts, "± Qty mismatch" on delivered POs -> bill-change.js), bill-change.js (Send to Sales Head / Save + tell Accounts / not delivered = locked), loading-dispatch.html (Sales Head view only), gate-pass.html (`canOut()`), driver-returns.html (no Sales Head receive), party-billing.html labels. Screenshots (mocked data): project files `po-step-roles/`.

## Gate Pass duty for Godown Managers (30 Nov 2026)
- Mohit: like Accounts / Cashier were split, one of the 4 Godown Managers holds today's "Gate Pass" duty (no cash); if he is absent it is handed to another. He stands at the gate: Out for delivery for billed + loaded vehicles, checks market returns, checks purchase vehicles (mismatch / short / damage / leakage / gasless per item).
- SQL `lwb_gate_pass_setup.sql` (test `tests/gate-pass`, PGlite, 3 tests): tables `lwb_gate_duty` (per IST day: ACTIVE holder, PENDING handover, DONE, CANCELLED; yesterday's duty never carries over) and `lwb_gate_log` (gate register OUT / UNDO_OUT / MISMATCH / OTHER_IN / OTHER_OUT / DUTY). RPCs `lwb_gate_start` (GM, nobody holds today), `lwb_gate_assign` (Admin / Sales Head, at once), `lwb_gate_handover` + `lwb_gate_accept` ("Take duty ✓") + `lwb_gate_cancel`, `lwb_gate_out(ids, vehicle, checks {bill,count,pallet}, note)` (holder or Admin / Sales Head; loaded + Tally bill + both ticks; writes `lwb_po_out_delivery` with out_by_name "NAME (Gate)"), `lwb_gate_undo_out` (today, reason), `lwb_gate_note` (MISMATCH lines WRONG_SKU / EXTRA / NOT_BILLED / OTHER, bell GATE_MISMATCH to Admin + Sales Head; OTHER_IN / OTHER_OUT entries), `lwb_gate_board()`, `lwb_gate_me()`. Bells GATE_DUTY / _OFF / GATE_HANDOVER; trigger mirrors PURCHASE_ARRIVED / DELIVERY_RETURN_RECEIVE to today's holder as GATE_PURCHASE / GATE_RETURN. Patched in place: `lwb_gm_bell_ok` (GATE_* reach GMs), `lwb_receive_return_goods3` (holder checks any return, note "Checked at gate"), `lwb_my_verify_queue`. Accounts / Admin "Out for delivery" in PO list kept as backup.
- UI: new `gate-pass.html` (menu Stock & Dispatch > Gate Pass; Admin, Sales Head, GM): duty strip (Start my duty / Hand over / Take duty / Assign), KPIs, tabs Out (per vehicle, bill pending rows locked, ticks Tally bill given + Cases counted + Pallet), Returns (→ driver-returns.html check popup), Purchase (Check vehicle = purchase-damage.js form, ⚠ Mismatch popup), Register (+ Gate entry). driver-returns.html: the holder sees every return. Bell kinds / routes in erp-operations-notifications.js (GM_BELL has GATE_). Screenshots (mocked data): project files `gate-pass/`.
- Follow-up (Mohit, same day): Purchase entry + Gate Pass = one vehicle check (same `lwb_purchase_checks`; whoever saves first, the other sees it and can Change; photo task closes by itself). Goods Inward picks today's gate holder as the Godown Manager by itself ("🚧 NAME · Gate pass today", via `lwb_gate_me`), so the arrived popup + task go to him; "Check later" is now "Check at gate". Purchase List: the gate holder sees every bill. Gate board: `photo_due` (damage saved, no photo) → "📷 Photo pending". Screenshots: `gate-pass/purchase-link/`.

## Ledger: Copy text + Image for WhatsApp (28 Nov 2026)
- Mohit (Ledger & Outstanding party ledger): a Copy button with only Date, Invoice no., Debit, Credit + closing balance; and a clean ledger image like the PO share image.
- `ledger-share.js` (LWBLedgerShare text / copyText / draw / show). accounts-books.html party ledger tools row: "📋 Copy" (WhatsApp text, pipe columns, *Total*, *Closing balance*) and "🖼 Image" (popup: Share on phone / Copy image / Download / Copy text). Invoice no.: bill of a GST (pakka) PO = Tally bill no., Cash (kachha) PO = PO no. (`lwb_order_bill_types`, bill made as first); kind not set = Tally no. (ERP bill = PO no.). Payments = "Payment", returns / notes with their no.; cancelled rows left out. Period / brand = what the ledger shows. No SQL. Screenshots (mocked data): project files `ledger-copy-image/`.
- Follow-up (Mohit, same day): bill popup (click a bill row) has "🖼 Share": image + text of that one bill (invoice no. by the same GST / Cash rule, date, brand, every SKU qty × rate = amount, total, payments set to it with date / mode / amount, bill amount, received, due now / PAID). LWBLedgerShare.showBill / billText / billDraw. Dialog footer buttons padding 9px so the row fits on web.
- Follow-up (Mohit, same day): at most 25 entries on one image / one text (WhatsApp shows more badly). Longer ledger = pages 1/N (BALANCE B/F at the top, BALANCE C/F at the end of each page, Total + Closing on the last); the toolbar Copy then opens the pages popup with a toast + amber note instead of one long text. Popup: ‹ page › , Share (all pages), Copy (this page), ⬇ PNG (all), 📄 PDF (all pages in one file, pdf-lib 1.17.1 from cdnjs), 📋 Text (this page). LWBLedgerShare.MAX / pages(d).
- Follow-up (Mohit, same day): ledger / bill image colour = Design 3 "Slate + amber" (dark slate bar, amber line under the title), not the PO blue. THEMES blue / teal / wine / slate in ledger-share.js, `LWBLedgerShare.setTheme(k)`. Previews: project files `ledger-copy-image/designs/`.

## GST or Cash bill on every PO (28 Nov 2026)
- Mohit: every order must say GST bill or Cash bill. Salesman does not choose, only writes a "Bill note". Sales Head / Admin choose. Accountant was confused when payment mode did not match the bill kind.
- SQL `lwb_order_bill_type_setup.sql` (test `tests/bill-type`, PGlite, 4 tests): `orders.bill_type` (GST / CASH), `bill_type_set_by/at`, `bill_note`, `bill_made_as`; `lwb_customer_master.bill_type` (party default). Trigger: new PO takes the party default (a salesman's value is ignored); only admin / manager change it; after the Tally bill is made only Admin via `lwb_set_order_bill_type(order, type, reason, party_default)` with a reason (Accounts bell BILL_TYPE_CHANGED). `lwb_set_party_bill_type`, `lwb_set_order_bill_note`, `lwb_order_bill_types(ids)` (with `required` = PO made after the setup ran; older POs are never blocked), `lwb_bill_made_as(order, as, reason)`, `lwb_bill_pay_mismatch(rows, reason)`, `lwb_bill_type_flag_list(days)`, `lwb_bill_type_flag_ok(ids)`, `lwb_bill_type_ask(order)`. Table `lwb_bill_type_flags` (BILL / PAYMENT mismatches), `lwb_bill_type_log`. Bells: BILL_TYPE_ASK, BILL_TYPE_CHANGED, BILL_TYPE_MISMATCH (Admin + Sales Head).
- `bill-type.js` (LWBBillType: load, tag, payCheck, askReason). `order-entry.html`: Bill note box (saved after the PO with the RPC). `warehouse-orders.html`: Order Review "Bill" box GST / Cash (required to Approve, also bulk approve), salesman note, "Make party default"; GST / CASH badge on PO rows. `party-billing.html`: badge + colour bar on Bills to make / Bills made; bill form shows the kind, the note and "Bill made as" (other kind = reason popup + bell); new PO with no kind = no bill, "Ask Sales Head"; new tab "⚠ GST/Cash" (acc-hub.js `bt`) lists mismatches, Admin taps OK. `party-pay.js` + `tally-payment.js`: payment mode vs bill check popup (GST bill = Bank / UPI / Cheque, Cash bill = Cash). Driver collection at delivery is not checked yet.
- Screenshots: `pakka-kachha-plan/live-build/`.

## Top bar: Ledger button out, phone top bar in one row (27 Nov 2026)
- Mohit (phone screenshot, icons cut off on the right): remove the 📒 Ledger top-bar button (PR 624) on web and phone; Module Search "ledger / khata / लेजर" and Ctrl+Alt+L stay.
- erp-shell.css / .js, phone (≤760px) only: Logout moved to the end of the side menu (`.erp-side-logout`), Live dot hidden (auto refresh still runs), Dial icon only, bell / dial / chat 32px (30px ≤380px), smaller ON switch, cashier chip max 76px (was squashed). Fits 360–430px. No SQL. Screenshots (mocked data): project files `topbar-tidy/`.

## PO list: Tally bill no. on every row + Bill made tab (27 Nov 2026)
- Mohit: the list must show which POs Accounts has billed in Tally (Bill pending alone is not enough to track).
- `warehouse-orders.html`: green "🧾 Bill <no>" badge in the Status cell of every PO with a Tally bill (`billMadeBadge`, from `lwb_po_flow_flags` / `lwb_po_journey`), new tab / filter "✅ Bill made" (Accounts / Admin), search finds the bill no. `loadFlowFlags` now also asks for approved / transport / loading POs (bill made before loading). No SQL.
- Note: Direct Vehicle page balance / status only counts `lwb_direct_vehicle_pay`; money booked through party payments does not show there. Screenshots (mocked data): project files `po-tally-bill-sign/`.




## Dial Book: extra numbers + no duplicate numbers (27 Nov 2026)
- Mohit: a party has 2-3 numbers (primary + extra); a number already in the ERP must never be saved again (no error popup, no notification); tell him whether the parties have duplicate numbers.
- Live count (read-only, 27 Nov 2026): 286 active parties with a mobile, 1 without a valid mobile, 272 different numbers; 13 numbers are used by 2+ parties (27 parties); 1 party number is also a login number.
- SQL `lwb_dial_book_numbers_setup.sql` (test 7 in `tests/dial-book`): table `lwb_contact_numbers` (kind PARTY / TEAM / STAFF, ref, mobile UNIQUE, label), `lwb_dial_owner(mobile)`, `lwb_dial_number_add` (returns saved=false + owner when the number already exists anywhere: party main, extra, login, Employee Master; max 3 extra; Salesman only own parties), `lwb_dial_number_remove`, `lwb_dial_call(kind, ref, source, number_id)` (old 3-arg version dropped), `lwb_dial_book()` + extras / dup_with, `lwb_dial_export()` every number once (extra numbers = more TEL lines). NOTE: re-running `lwb_dial_book_setup.sql` puts back the old 3-arg call / list / export; run this file again after it.
- UI dial-book.html: ➕ per row (label chips Owner / Shop / Office / Home / Munim / Other; duplicate = amber line "pehle se X ke naam pe saved hai, dobara save nahi kiya"), "📞 2 no." badge, Call with more numbers = picker (Admin / Sales Head ✕ remove), "⚠ Same no. N" filter + red "Same no.: X" badge (Admin / Sales Head / Accounts). Phone: Call is icon only. Screenshots + video (mocked data): project files `dial-book/extra-numbers/`.

## Dial Book + call log + purchase truck driver (27 Nov 2026)
- Mohit: one "Dial Book" like the phone (parties, team, purchase truck drivers) with a Call button and a record of who called whom. Sales Head / Accounts / Admin see all numbers, Salesman only his own parties, Godown Manager team + drivers (no parties for now). No import / export except an Admin contacts file. Purchase: vehicle no. + driver mobile entered once (linked), godown location sent on WhatsApp, next day call the driver from the vehicle row. Vehicle no. one fixed format.
- SQL `lwb_dial_book_setup.sql` (test `tests/dial-book`, PGlite, 6 tests): `lwb_vehicle_fmt` / `lwb_vehicle_key` (GJ05 BX 4471, 22 BH 1234 AA; state code list), table `lwb_vehicle_driver` (one row per vehicle key: driver mobile / name, ecrs_truck_id, loc_sent_at), table `lwb_dial_calls` (call log, result TALKED / NO_ANSWER / ORDER / PAYMENT / ON_WAY / BUSY / WRONG + note), `lwb_customer_master.party_type` WS (default) / RT. Internal `lwb_dial_all()` (full numbers, not granted). RPCs `lwb_dial_book()` (masked numbers 98•••••312, last call, my recent), `lwb_dial_call(kind, ref, source)` (full number + log row, scope checked, max 120 / hour), `lwb_dial_note`, `lwb_dial_log(from,to)` (Admin / Sales Head all, others own), `lwb_vehicle_driver_save` (Admin / Sales Head / Salesman / Accounts; ECRS order gets the vehicle no. if empty), `lwb_vehicle_loc_sent` (godown point from `lwb_tracking_settings`), `lwb_vehicle_drivers(vehicles[])`, `lwb_set_party_type` (Admin / Sales Head), `lwb_dial_export()` (Admin only; save_as name = PARTY + CITY + CC/RG + WS/RT, team "NAME LWB SALES HEAD", truck "GJ05 BX 4471 RAMESH TRUCK DRIVER").
- UI: `dial-book.html` (tabs Recent / Parties / Team / Drivers / Call log, search name / city / vehicle / last 4 digits, 📞 Call opens the dialer then a "Call kaisa raha?" bar, 💬 WhatsApp, 📍 location for trucks, WS/RT badge tap = change, ⬇ Contacts .vcf for Admin, 🚚 + Gaadi driver). `dial-book.js` (LWBDial call / driverPopup / sendLoc / rowBtns / wire), `vehicle-no.js` (LWBVeh check / fmt / attach). Top bar "📞 Dial" button on every page (erp-shell.js DIAL_ROLES, `.erp-dial-btn`), menu item hidden (nm), in Module Search. Purchase List Stages + ECRS truck cards: 📞 / 📍 / + Driver. Vehicle format checked in Goods Inward (blocks Save when typed wrong), ECRS dispatch popup, Fleet Master (saved without spaces as before), Gaadi popup.
- Limits: the website cannot know call duration or record calls; tel: shows the full number in the phone dialer. Gmail sync for now = import the Admin .vcf at contacts.google.com; automatic daily Google Contacts sync is a later step (needs Google API setup). Screenshots (mocked data): project files `dial-book/built/`.

## Old-day / handed-over cash payment edit needs Admin OK (27 Nov 2026)

- Mohit (NAVDURGA TRADERS (AMROLI) 26/11 cash entered ₹33,220, really ₹30,220): the 15:50 handover booked Short ₹3,653 (₹3,000 of it this mistake); next day Accounts edited the payment, so ₹3,000 came off twice and the book went ₹3,000 below the counted cash. Checked on live data with a read-only diagnostic run (numbers only; its log was deleted).
- One-time SQL `lwb_acc_cdiff_fix_26nov_navdurga.sql`: that Short + its Cash Out "Cash difference" entry become ₹653 (old row in `lwb_receipt_cash_adjust`); stops unless exactly one match; runs once.
- SQL `lwb_receipt_past_edit_setup.sql` (test `tests/past-day-edit`, PGlite, 2 tests): a payment with cash is LOCKED when paid on is before today or a cash box handover was given after it was entered (`lwb_receipt_lock`). Changing its cash (amount / mode / date) or deleting / cancelling it = Admin only; Accounts use `lwb_receipt_edit_ask` (reason needed, bell RECEIPT_EDIT_ASK to Admins), Admin `lwb_receipt_edit_decide` (approve / reject with reason; bell RECEIPT_EDIT_DONE / _REJECT to asker, Admins, Accounts, Cashier logins and that handover's people). On an Admin change the Cash difference of the first handover after the entry moves by the same amount (Short down when cash was too high, Extra down when too low; 0 = cancelled); left-over shown as a warning. `lwb_receipt_edit_check` (preview), `lwb_receipt_edit_asks`, `lwb_receipt_edit_cancel`, `lwb_receipt_edit_marks(from,to)`. Old bodies kept as `lwb_receipt_edit_core` / `lwb_receipt_delete_core`. NOTE: re-running `lwb_ledger_admin_edit_setup.sql` puts back the unguarded functions; run this file again after it.
- UI: accounts-books.html Edit shows "🔒 … needs Admin OK", Save becomes "Send to Admin" for Accounts; Cancel / Delete ask too. approvals.js section "Old cash payment change" (Admin). accounts-dashboard.html day book "✏️ Edited ₹old → ₹new" / "Adjusted" tags. Bell types in erp-operations-notifications.js. Screenshots (mocked data): project files `past-day-edit/built/`.
- Follow-up (Mohit, same day): Cash difference tab has "📅 Day-wise" (default) / Entries chips. Day-wise = per day − Short / + Extra / + Found / Written off / Day net (cash) / Open short after that day, newest on top, total row; phone shows Date, Short, Extra, Open short. No SQL (rows of `lwb_acc_cdiff_get`). Screenshots: `past-day-edit/cash-diff-daywise/`.

## Purchase stages like the PO list (27 Nov 2026)
- Mohit: Purchase List must show where the goods are: ECRS ordered -> On the way (company dispatch) -> Check pending -> Bill / Tally pending -> Claim open -> Completed (+ Short / Damage chip).
- SQL `lwb_purchase_stages_setup.sql` (test `tests/purchase-stages`, PGlite, 3 tests): `lwb_ecrs_trucks` + vehicle_no, invoice_no, invoice_date, sent_rows [{sku_id,name,cs}], dispatched_at/by, closed_at/by/note; table `lwb_purchase_stage` (inward_id PK, ecrs_truck_id unique, tally_at/by/voucher). RPCs `lwb_ecrs_dispatch` / `lwb_ecrs_close` (Admin, Sales Head, Accounts), `lwb_purchase_link_ecrs` (+ Godown Manager), `lwb_purchase_tally_done` (Admin, Accounts), `lwb_purchase_stage_list(from,to)`. Insert trigger on `lwb_goods_inward` links a new bill to a dispatched open truck with the same invoice no. (else vehicle no., dispatched within 10 days). Trigger on `lwb_purchase_bill_log`: EDIT moves the stage row to the new bill id, DELETE frees it.
- UI: `purchase-stage.js` (dispatch popup, shared). purchase-register.html: 🚚 Stages | 📋 Bills | ⚠ Claims; Stages view = stage tabs with counts, 5 KPIs (ordered / sent / short / damage / Tally pending), 6-dot tracker per row, one action per stage, Open = journey popup (steps with date / who, cases per SKU at each step, bill copy / Tally / claim boxes, ECRS order picker). ecrs.html: truck card "🚚 Company dispatched" + dispatch line. goods-inward.html `?ecrs=<truck>` (Receive) prefills vehicle / invoice / date and links on save. Screenshots (mocked data): project files `purchase-stages/live/`.

## Evening report PDF after the cash handover (26 Nov 2026)
- Mohit (sample "15-02-2026-evening_report.pdf"): same Daily Report on WhatsApp; after the handover, Admin gets a popup to download it; not downloaded = popup again every 5 minutes; downloaded = done for that day; next day again after the next handover.
- SQL `lwb_evening_report_setup.sql` (test `tests/daily-whatsapp/evening-report.test.mjs`, PGlite, 5 tests): `lwb_evening_doc(date)` builds the PDF rows. Page 1 = all brands: cash handover line, bank total, brand-wise today table (sales / received / purchase / paid), bank accounts (`lwb_acc_reset_bank_balance`), cheques received today (`lwb_acc_cheque_rows`), cheques given today (Cash Out mode CHEQUE). Then one part per brand (new page, like the sample): Total Sales (Tally / ERP bills from `lwb_party_ledger_b`), Total Payments Received (party / PO / driver payments), Total Purchase (`lwb_goods_inward`), Total Payments Done (`lwb_company_payments`, no credit notes), each with Today / Last 3 days / This Month and every line of the last 3 days. CredFlow-only parts of the sample (CF-Collect / CF-Pay, ads) are left out.
- "Handover done" = today's cash handover RECEIVED by an Admin, or today's Close Day (`lwb_ev_handover`). RPCs (Admin only): `lwb_evening_due()`, `lwb_evening_report(date)`, `lwb_evening_mark(date)` (table `lwb_evening_report_dl`, per Admin per day).
- `evening-report.js` (LWBEvening), loaded by erp-shell.js for Admin on every page: checks every 5 min, popup with handover + 4 key numbers + ⬇ Download PDF · 📲 WhatsApp · Later (5 min). The PDF is drawn in the browser with pdf-lib by the same `render.mjs` as the WhatsApp PDF (new rows h1 / sum / note / brk, th with own column widths).
- WhatsApp: new kind EVENING in `lwb_daily_whatsapp_setup.sql` (Admin on by default, PDF, goes with the daily reports after Close Day); `lwb_daily_wa_send(date,'TEST_EVENING')`; WhatsApp Reports page: "🌙 Evening PDF" button, Evening report column and preview. Screenshots (mocked data, PDF made in the browser): project files `evening-report/`.

## Daily Labour (dihadi) by the Godown Manager (26 Nov 2026)
- Mohit: the Godown Manager brings one-day market labour; he must enter name + mobile (both required) + today's wage. Morning: Admin / Sales Head may assign the day's labour to a GM; if not, the GM still enters. Night: today's cashier gives the GM at most that amount; more = change the amount, approved by a Sales Head / Admin. Daily popup: how many outside labour, total charge.
- SQL `lwb_daily_labour_setup.sql` (test `tests/daily-labour`, PGlite, 5 tests): tables `lwb_labour_plan` (day, gm, count, rate, note), `lwb_labour` (day, gm, name, mobile 10 digit, wage, work; soft remove), `lwb_labour_pay` (cash given = a normal Cash Out "Labour charge" entry via `lwb_acc_add_entry`; a cancelled entry is not counted), `lwb_labour_extra` (WAITING / APPROVED / REJECTED). RPCs `lwb_labour_day(day)`, `lwb_labour_plan_set` (Admin / Sales Head; bell LABOUR_PLAN to the GM), `lwb_labour_add / edit / remove` (GM: own, today, until cash is given; Admin / Sales Head: any GM, 7 days; one mobile once a day), `lwb_labour_pay` (lwb_acc_cashier() or Admin; never more than register + approved extra − given), `lwb_labour_extra_ask` (bell LABOUR_EXTRA to Admin + Sales Heads) / `_decide` (Admin / Sales Head, not the one who asked unless Admin; may approve less) / `_list`, `lwb_labour_find(mobile)` (repeat labour autofill), `lwb_labour_people(from,to)`, `lwb_labour_days(from,to)`. `lwb_gm_bell_ok` patched in place: LABOUR_* bells reach the GM.
- UI: new `labour.html` (menu Stock & Dispatch > Daily Labour; Admin, Sales Head, GM, Accounts view, Cashier): per GM card (plan badge, Above plan, Paid / Due), one-row add (mobile first, autofill name + last wage, "already entered today" warning), Repeat · Nd badge, 💵 Give cash popup (can give now; more = Ask approval of the extra), extra waiting / approved lines (Approve here too), tabs Labourers (30 days per mobile) and Day-wise, Excel. `labour.js` LWBLabour.popup on dashboard.html (once a day from 5 PM IST, else yesterday's). approvals.js section "Labour extra cash". Bell types / routes in erp-operations-notifications.js (GM_BELL too). Cashier Cash Out: picking head "Labour charge" asks to use Daily Labour (plain Cash Out with that head is still allowed for other labour). Screenshots (PGlite running the real SQL): project files `daily-labour/`.

## Duplicate / torn note from a party (26 Nov 2026)
- Mohit (photo of Party payment popup): a party pays cash and a note is duplicate or torn; we give it back on the next vehicle trip and take a good note. Ledger must show it pending, Admin + all get a popup, the next PO reminds, only today's cashier enters it, never in cash in hand.
- Money rule: Cash in the payment = good notes only; the duplicate is entered apart, so the ledger credits only the good cash and the amount stays due by itself. ✓ Collected = a normal party payment of the good note (cash in hand + ledger), then the note closes with that receipt.
- SQL `lwb_acc_dup_note_setup.sql` (test `tests/dup-note`, PGlite, 3 tests): table `lwb_dup_notes` (party = main party, company_id, kind DUPLICATE/TORN, notes {"500":1}, amount, receipt_id, status PENDING/COLLECTED/CANCELLED, collect_receipt_id). RPCs `lwb_acc_dup_add(p)` (lwb_acc_cashier() only; bell DUP_NOTE to Admin / Accounts / Sales Head / Cashier), `lwb_acc_dup_collect(id, receipt, note)` (cashier / Admin, receipt of the same party required), `lwb_acc_dup_cancel(id, reason)` (Admin, or who entered it same day), `lwb_acc_dup_list(days)`, `lwb_dup_pending()` (office staff, not sales / driver; with `keys` = every bill name of the party), `lwb_dup_for_party(name)` (any login, New PO).
- UI: party-pay.js ON / OFF switch "🧾 Duplicate / torn note" next to Money received (Mohit: hidden unless switched on), then the red "Dup / torn" line (o.canDup, note counts + Duplicate / Torn), saved with the receipt or alone; kasar hint off while a dup is typed. accounts-dashboard.html tab "Duplicate notes" (Cashier row, Tally More), alert strip, ✓ Collected opens the payment popup prefilled. dup-note.js (LWBDup) badge / strip / print used in accounts-books.html (Outstanding + Ledger), party-billing.html (To collect), warehouse-orders.html (PO list badge, PO popup strip, PO / slip / challan print "COLLECT: ..."), quick-slip.html print, order-entry.html (party picked). Not linked to the Damaged cash box (the note goes back to the party). Screenshots (mocked data): project files `dup-note/`.

## Today's cashier = the Sales Head holding the cash box (26 Nov 2026)
- Mohit: 3 Sales Heads, 1 Accountant, 1 Admin; one Sales Head is the cashier of the day. Cash is handed to him (Cash handover, he presses Received ✓); then he makes every Cash In / Cash Out / Party payment, and only he sees those tabs.
- SQL `lwb_acc_duty_cashier_setup.sql` (test 11 in `tests/cashier-role`): `lwb_acc_duty_cashier(user)` = active role `manager` with a RECEIVED part in the latest batch that has one (same holders as `lwb_acc_shift_list`). `lwb_acc_user()`, `lwb_acc_cashier()`, `lwb_acc_shift_ok(user)` also take him (cash book, party payment, kasar, hand over again; no Tally / bank check). `lwb_acc_on_duty()` -> {on_duty, since, amount} for the website. Every active Sales Head is added to `lwb_acc_cash_people`. Moves by itself when he hands the box on and the next person presses Received ✓. Admin / Accounts / Cashier unchanged.
- UI: erp-shell.js (cache `lwbDutyCash`, refreshed with page access for managers) adds `accounts-dashboard.html#cash` to the extra pages (page role = cashier, Cashier view only) + "Cashier" in the phone bottom bar; `ERPShell.onDuty()`. dashboard.html: green "You are today's cashier" strip with + Cash In / − Cash Out / Party pay / Cashier → (accounts-dashboard.html `?new=PAY` opens Party payment); after Received ✓ a Sales Head's dashboard reloads. acc-hub.js hides "‹ Finance" for him. Screenshots (PGlite running the real SQL): project files `today-cashier/`.
- Follow-up (Mohit, same day): no strip on the Dashboard; a small top-bar chip "💼 Cashier: Vishal" (phone "💼 Vishal", green "You" for the holder) on every page, only for Admin / Accounts / Sales Head / Cashier (erp-shell.js `cashierChip`, `lwb_acc_shift_list` holders, every 2 min; tap = Cashier page for staff / the holder). The duty strip on dashboard.html was taken out again (Admin's old cash box strip stays). SQL `lwb_acc_cash_people_roles_setup.sql` (test 12): only Admin / Accounts / Sales Head (+ Cashier role) can be in the cash list or be tagged (`lwb_acc_cash_role_ok`); Salesman rows removed. accounts-dashboard.html CASH_ROLE manager = "Sales Head". Screenshots: `today-cashier/top-chip/`.
- Follow-up (Mohit, same day, decision card "Admin sirf rakhwali"): at night the cash goes to Admin only to keep it. Cashier of the day = received parts of the latest handover received by a NON-Admin (`lwb_acc_cashier_batch()`, SQL `lwb_acc_cashier_admin_safe_setup.sql`, test 13); `lwb_acc_duty_cashier` uses it; Admin receiving keeps yesterday's cashier; next morning whoever Admin hands it to becomes cashier. `lwb_acc_today_cashier()` {cashiers, holders, pending} (Admin / Accounts / Sales Head only) feeds the chip: "💼 Cashier: Rakesh · cash with Mohit". Screenshots: `today-cashier/night-admin/`.

## Admin: Undo Delivered on a PO marked by mistake (25 Nov 2026)
- Mohit: some POs were only Loaded but got marked Delivered by mistake (~5 that day, e.g. SHREE JAGDISH TRADER LXY-00673/00655/00654); Admin needs a reverse option.
- Cause check: nothing marks a PO Delivered on payment / settlement ("Settled" is only a badge on a delivered PO). Delivered comes only from `lwb_admin_mark_order` (Admin / Sales Head, one PO or bulk "Mark Delivered") or a driver delivery report; the PO change history / mark log shows who.
- SQL `lwb_admin_undo_delivered_setup.sql` (test `tests/undo-delivered`, PGlite, 4 tests): `lwb_admin_undo_delivered(order, 'LOADED'|'OUT', reason)` Admin only: removes the DELIVERED mark, a driver report Delivered / Partial with no cash (with cash: refused), status delivered/closed/completed -> loaded; OUT (needs Tally bill) keeps / adds `lwb_po_out_delivery`, LOADED removes it; bells made by the status change are marked read (no push). Log table `lwb_po_undo_delivered` (mark / report before as jsonb, reason, who); `lwb_po_undo_delivered_log(ids)`.
- UI `warehouse-orders.html`: selection bar "↩ Undo Delivered (N)" (Admin, delivered POs) and "↩ Undo Delivered" in the PO / Track popup strip; popup: PO list + total, Loaded / Out for delivery, reason (required, quick chips). Log line "↩ Admin X took back Delivered → Loaded … · reason" in the strip. Screenshots (mocked data): project files `undo-delivered/`.

## Cash handover heads + Cash Difference ledger + Damaged cash (25 Nov 2026)
- Mohit (photo: counted ₹3,27,000 to Mohit, short ₹31,105): besides @tagged people, the rest can be "Office / Godown pe pada" or "Given to someone" (name), many lines; the last unexplained amount = Difference with its own ledger. Damaged notes were never in opening cash: keep them apart (not in cash in hand), give to bank, bank may pay less (₹250 for ₹500) = short.
- SQL `lwb_acc_cash_diff_damaged_setup.sql` (test 10 in `tests/cashier-role`): tables `lwb_acc_shift_extra` (OFFICE / OTHER lines per batch, stay in cash in hand), `lwb_acc_cash_diff` (SHORT / EXTRA from handover, FOUND, WRITE_OFF), `lwb_acc_damaged_cash` (OPENING / FROM_CASH / BANK). Heads "Cash difference" (IN + OUT), "Damaged cash" (OUT), "Damaged cash to bank" (IN). RPCs `lwb_acc_shift_give3(parts, notes, note, extra)` (difference = book − counted − office/other; short = Cash Out "Cash difference", extra = Cash In; bell to Admin), `lwb_acc_shift_cancel` (now also cancels heads + difference entry), `lwb_acc_shift_extras(from,to)`, `lwb_acc_cdiff_get/add/cancel` (Found = Cash In back; Write off Admin only, no cash change), `lwb_acc_dmg_get/add/bank/cancel` (Opening once, no cash change; From cash = Cash Out "Damaged cash"; Bank = face value out, bank paid = non-cash IN BANK waiting Bank check, rest = Bank short).
- UI accounts-dashboard.html: Hand over popup "Rest of the cash" lines + Box / Office / Difference badge; strip, table and "Cash with" show the heads; new tabs Cash difference and Damaged cash (Cashier row, Tally More); Opening card shows "🩹 Damaged ₹X apart". NOT_EXPENSE (admin-business.js, finance.html, reports.html) skips Cash difference + Damaged cash. Screenshots (mocked data, PGlite running the real SQL): project files `cash-diff-damaged/`.

## Reports section (24 Nov 2026)
- Mohit: one Reports section like every ERP: sales, purchase, every report date-wise, with filters, search, Excel.
- New page `reports.html` (last item of the side menu, below Admin). ADMIN ONLY (Mohit: no other login, not even a ticked page; the page checks the real role). No SQL, read only.
- Hub: every report in 7 groups (Sales, Purchase, Party & Outstanding, Cash Bank & Expenses, Stock, Dispatch & Vehicle, Team & Control), searchable, role-filtered. Reports that already had a page link to it (↗, e.g. accounts-books.html?v=out, accounts-dashboard.html?tab=deps, vehicle-report.html, inventory.html?tab=in).
- Built here (`?r=<id>&v=<view>`), dates + brand from the top bar, own filters, search, tap-column sort, totals, Excel (LWBSales.excel), Print:
  - Sales (orders + order_items, cancelled left out): Register PO-wise, Day-wise, Party-wise, SKU-wise, Salesman-wise. Filters party / salesman / status / Booked or Loaded qty. Salesman = party's salesman (lwb_party_activity), else who took the PO. Qty IC (Rajnigandha) / CS (Coca-Cola) never added.
  - Purchase (lwb_goods_inward + items, ~old bills left out): SKU-wise, Supplier-wise, Bill-wise.
  - Cash & Expenses (lwb_acc_dashboard lines, cancelled left out): Expense head-wise (same NOT_EXPENSE rule as Finance Home), Cash In / Out register.
- Checked with a mocked database at 1366 / 390 px: no side scroll, no JS errors. Screenshots: project files `reports-section/`.

## Outstanding: one number on Dashboard and Ledger & Outstanding (24 Nov 2026)
- Mohit: Dashboard Outstanding (brand picked) Coca-Cola ₹69.82 L / Rajnigandha ₹11.63 L, Ledger & Outstanding "To collect" ₹32.14 L / ₹12.05 L.
- Cause: with a brand picked, the Dashboard took `lwb_company_overview().outstanding` = only the bill dues of `lwb_tally_bill_rows`, each PO split by SKU value. It did not take off party advance / party payments not set to a bill, return credit, and did not add opening balances. Ledger & Outstanding uses `lwb_party_billing` (LWBPartyPay) per party per brand: due + opening − advance − returns, parties with net > 0 only.
- Fix (no SQL): `LWBPartyPay.outstanding(info, brand, days)` / `byBrand(info, daysOf)` in party-pay.js. role-dashboard.js (Admin + Accounts) and companies.html replace `ov.outstanding` with `byBrand` and the KPI uses `outstanding(PI, brand)`; "All brands" now also takes off return credit. Overdue = still due after advance on bills older than the company market credit days (30 for All). Screenshots (mocked data): project files `outstanding-same/`.
- Sales Head dashboard still uses `lwb_company_overview` (no party billing access).
## Approvals: tick many + approve together (24 Nov 2026)
- Mohit: on Approvals, a select box on every item + Select all, approve many at once, in every section.
- approvals.js: the act marked `many:true` is run by the panel's "✓ <act> N" button, item by item, same RPC as its own button (rate, market check, order change, trip rent with the row's rent, bank with the row's bank or the bank picked next to the button, stock transfer, new party). New: Driver return "✓ Approve" (`lwb_review_driver_return`) and Sales return "✓ Approve" (same update as sales-return.html) right on the row. New order approval: "Approve" opens `warehouse-orders.html?approve=id,id` which ticks them on Pending and runs its own bulkApprove (confirm now shows total ₹). Old "All checked" buttons replaced by Select all.
- One confirm with count, ₹ total and the list; failures are listed, the rest still go through. No SQL. Screenshots: project files `approvals-select-all/`.

## Friend swap fix: ₹1,00,000 "Other expense" of 23/11 (24 Nov 2026)
- Mohit: ₹1,00,000 came in bank and was given in cash on 23/11, but was entered as Cash Out / Other expense, so the Admin dashboard counted it in Expenses / Net profit.
- One-time SQL `lwb_acc_swap_fix_23nov_1lakh.sql` (test 3 in `tests/friend-swap`): the one matching entry (23/11, Cash Out, cash, Other expense, ₹1,00,000, no staff / vehicle / company / trip link) becomes a Friend swap (DEPOSIT, no head, `lwb_acc_swaps` row, person = its party or "FRIEND (23/11)"); old row in `lwb_acc_swap_fix_log`. Cash in hand unchanged; bank side waits in Bank check. Stops if not exactly one match.
- admin-business.js / finance.html NOT_EXPENSE also skip a head named "Friend swap". Screenshots: project files `friend-swap/fix-1lakh/`.

## Friend swap: bank <-> cash with a friend (23 Nov 2026)
- Mohit: in the friend circle someone sends money to our bank and we give the same cash (or gives cash and we send from bank). Not sales, not collection, not expense.
- SQL `lwb_acc_friend_swap_setup.sql` (test `tests/friend-swap`, PGlite, 2 tests): table `lwb_acc_swaps(entry_id, person)`; RPC `lwb_acc_swap_add(p {date, dir B2C|C2B, bank_id, amount, person, ref, remark})` saves through `lwb_acc_add_entry` as DEPOSIT (B2C: cash -, bank + after bank check) or WITHDRAW (C2B: cash +, bank -), party = person (upper case); `lwb_acc_swap_names()` (last 120 days). `lwb_acc_lines_all` patched in place: head "Friend swap" for these entries. Cancel = normal Cancel this entry.
- UI: Cashier / Accounts "🏦 Bank / Swap" button popup has a third choice "🔁 Friend swap" (direction, person + recent names, bank, amount, UTR, effect box). Day book: purple swap rows + tag, "🔁 Swap N" filter, strip with cash / bank net + Person-wise popup; Summary mode table rows. acc-hub.js `isSwap`: swaps are kept out of Cash In / Bank deposit cards (hand card shows "Swap ±X"); finance.html cash → bank excludes them. Screenshots (PGlite running the real SQL): project files `friend-swap/live/`.

## Vehicle Report: per vehicle / driver tons loaded, cases delivered (23 Nov 2026)
- Mohit: a driver dashboard: which vehicle delivered how much today, which driver did what, vehicle-wise; driver is fixed to a vehicle; tons loaded, cases delivered.
- Fixed driver = Employee Master driver's "Default vehicle" (`lwb_acc_staff.default_vehicle_id`, already there); no new table.
- SQL `lwb_vehicle_day_setup.sql` (read only; test `tests/vehicle-day`, PGlite, 2 tests): `lwb_vehicle_day(from, to)` -> {vehicles (active Vehicle Master + fixed drivers), rows (one per PO given a vehicle; day = loading done else vehicle given, India time; cases = total_qty, kg = total_weight, driver report / Admin mark delivered, driver return cases not rejected, trip no.)}. Admin / Manager / Transport / Accounts or a login given the page.
- `vehicle-report.html` (menu Stock & Dispatch > Vehicle Report; follows the top bar date): 4 count cards (Tons loaded, Cases delivered, Vehicles out, Pending delivery), Vehicle-wise / Driver-wise cards (Loaded T with % of capacity, Delivered cs, Parties, POs list), "Fixed driver not set" / "Drove: other driver" in amber, vehicles with no trip at the bottom.
- Checked with a mocked database at 1366 / 390 px: no side scroll, no JS errors. Screenshots: project files `vehicle-report/`.
- 24 Nov 2026 (Mohit): delivered PO LXY-00569 (Manshi Marketing) was not in the report. `lwb_vehicle_day` now also takes every PO delivered by the driver or marked by Admin in the range; day = delivered day, else loading done, else vehicle given. A PO with no vehicle on Transport Assignment shows in a red "No vehicle given" card. "PO weight not entered" when a vehicle has loaded POs with 0 kg. Test now has PO-7 (loaded 22, delivered 23) and PO-8 (no assignment). Screenshots: `vehicle-report/fix-missing-po/`.
- 24 Nov 2026 (Mohit): three zones. Rows carry `kind` from orders.transportation: GODOWN (our / hired vehicles from the godown, Transport Assignment), SELF (party vehicle, `lwb_order_pickup` vehicle / driver), DIRECT (company truck, `lwb_direct_vehicle.truck_label`). Page: zone count cards + tabs Godown Delivery / Self Pickup / Direct Vehicle; Godown shows every Vehicle Master vehicle (grey "No delivery" card when none). Screenshots: `vehicle-report/zones/`. Same day: the per vehicle boxes became one table (one line per vehicle: driver, POs, loaded T, delivered cs, status; tap = its POs below, total line; data-cf-off). Screenshots: `vehicle-report/table/`.

- 24 Nov 2026 (brand): the top bar All / Coca-Cola / Rajnigandha splits the report; with All, one line per brand on top (tap = that brand).
  Qty per PO from its SKU lines (SKU Master company + pack unit): Rajnigandha in IC, Coca-Cola in CS, never added together ("110 IC · 1,246 CS").
- 24 Nov 2026 (vehicle first): lwb_admin_mark_order refuses Mark Loaded / Delivered on a Godown Delivery PO with no vehicle on
  Transport Assignment (Self Pickup / Direct Vehicle are not held); warehouse-orders.html says so before the popup and leaves such POs out of a bulk mark.
- 24 Nov 2026 (fill): "No vehicle given" group: tick POs -> 🚚 Give vehicle (Admin / Sales Head / Transport). lwb_vehicle_day_fill
  (lwb_vehicle_day_fill_setup.sql) saves vehicle + driver on Transport Assignment for loaded / delivered Godown POs with no vehicle,
  assigned_at = delivered day; loading time, stock, bill, status untouched; loading bells it rings are marked read.
## Party ledger: newest entries were cut at 1000 rows (23 Nov 2026)
- Mohit: MANSHI MARKETING (KATARGAM) ₹1,11,600 cash party payment (23/11, by Yogesh) was in the Day book but not in the party ledger; "these mistakes keep repeating".
- Cause (checked on live data, counts only): `lwb_party_ledger_b()` returns one row per entry and the website API (PostgREST max rows) sends at most 1000 rows of a call. The ledger had 1039 rows, so the last rows of the SQL (party payments, credit notes, payment collection, driver money come after the Tally bills) were silently dropped: 12 of the 31 party payments of 23/11 were missing. The data was always saved right (`lwb_tally_payments`), so no backfill was needed.
- Fix: SQL `lwb_party_ledger_all_rows_fix.sql` (test `tests/ledger-all-rows`, PGlite, 2 tests): `lwb_party_ledger_bj()` = the same rows as ONE jsonb array (no row cap). New `ledger-rows.js` `LWBLedgerRows(client)` (bj first; before the SQL is in, the old calls 1000 rows at a time) used by accounts-books.html, party-billing.html, party-ledger.html (also `lwb_party_bills` paged), sales-outstanding.html.
- RULE for new code: never read a growing list with one plain `rpc()` / `select()`; return jsonb or page with `.range()`.
- Screenshots (mocked data): project files `ledger-all-rows/`.

## Day book: party payment on its "paid on" date (23 Nov 2026)
- Mohit: MAA TRADERS (BOMBY MARKET) ₹32,000 cash entered 23/11 with "paid on 07/11/2026" showed in today's Day book, Collected today and cash. Old money entered late must count on the paid on day.
- SQL `lwb_acc_paid_on_day_setup.sql` (test `tests/acc-paid-on`, PGlite, 3 tests): `lwb_acc_pay_day(pay_date, created_at)` = paid on date (not after the entry day); if that day was already closed (Close Day) before the entry, the first open day after the close (closed days stay locked). `lwb_acc_lines_all` patched in place (PAYMENT line only). `lwb_acc_lines()` also keeps party payments entered on / after the fresh start date even if paid on before it (bank check list). Driver money / old Payment Collection unchanged.
- accounts-dashboard.html Day book: a late-entered line shows "entered DD/MM hh:mm" under the date. Screenshots: project files `acc-paid-on-date/`.
- Follow-up same day (Mohit: opening cash counted on 22/11, old entries must never add to cash after it; ~Rs 18,000 mismatch): `lwb_acc_paid_on_strict_setup.sql` makes `lwb_acc_pay_day` = paid on date always (no move to the next open day after a close, which double-counted money already in the counted cash). New RPC `lwb_acc_late_lines(from,to)` (Accounts users): party payments entered in the dates with an older paid on date + `in_cash`. Day book shows an amber strip "⏪ N old-date payments entered today · ₹X · Cash ₹Y" + View popup (party, paid on / entered, amount + mode, ✓ In count / + Cash now / Not cash). Screenshots: `acc-paid-on-date/strict/`.
## Cash Sale party (23 Nov 2026)
- Mohit: small walk-in sales (Rs 5-500) all go to ONE party "CASH SALE"; no ledger per buyer, only buyer name + mobile; no transport.
- SQL `lwb_cash_sale_party_setup.sql` (test `tests/cash-sale`): `lwb_customer_master.is_cash_sale`, one CASH SALE party; `orders.cash_buyer_name / cash_buyer_mobile`; RPC `lwb_set_order_cash_buyer(order, name, mobile)` (maker or Admin); insert trigger makes every Cash Sale PO `SELF PICKUP`; party details guard skips the Cash Sale party.
- `order-entry.html`: picking CASH SALE (`isCashParty`, also by name) shows the yellow buyer box, hides Transport / vehicle / pallet-sheet / credit / party details / min weight; no Self pickup driver popup. `warehouse-orders.html`: "Cash" badge with buyer under the party, in search and PO print.

## Direct Vehicle: party advance, final qty, balance (23 Nov 2026)
- Mohit: a Direct Vehicle PO = company truck (ECRS order) goes straight to the party; party pays an advance (e.g. ₹50 L), company sends +/- cases (e.g. ₹55 L), balance (₹5 L) to collect. Needs its own place.
- New page `direct-vehicle.html` (Admin / Manager / Accounts; side menu Sales > Direct Vehicle; "🚛 Direct Vehicle" button next to PO List / Dashboard on PO / Sales). Lists orders with transportation `DIRECT VEHICLE%` (not cancelled): PO qty/amount, final qty/amount with +/- badge, received, balance (red to collect / blue give back / green clear), status (Advance pending, Advance in, Vehicle ordered, Balance due, Give back, Settled, Closed). Popup: money entries (date, mode RTGS/CASH/UPI/CHEQUE/REFUND, ref) + Add, company truck (lwb_ecrs_trucks of last 40 days, label "dd/mm Order N"), note, final cases per PO line (blank = PO qty, "Same as PO"), Hisab closed.
- SQL `lwb_direct_vehicle_setup.sql` (test `tests/direct-vehicle`, PGlite): tables `lwb_direct_vehicle` (order_id PK, truck_id/label, final_lines [{item_id,cs}], final_amount = final cs x order_items.rate, closed) and `lwb_direct_vehicle_pay`; RPCs `lwb_dv_pay_add`, `lwb_dv_pay_delete` (Admin / Accounts), `lwb_dv_save`. Only these tables are written: the party ledger / Tally bill are NOT changed (advance here is a separate tracker).
- `order-entry.html?tp=dv` opens New PO with Direct vehicle picked.

## Urgent task alarm in the Android app (22 Nov 2026)
- Mohit wanted the siren to ring on a phone that is lying untouched (web push can only play the normal notification tone once).
- Android app (new APK): `SirenAlarm.poll()` calls `lwb_task_my_sirens` once a minute from DriverLocationService (staff) or the new `TaskSirenService` (Admin / untracked logins, foreground type specialUse). A new ring (id@siren_count, remembered on the phone) posts an alarm notification on channel `task-siren-alarm` (ALARM sound `res/raw/task_siren.ogg`, insistent, bypass DND requested, SOS vibration) with a full-screen intent to `SirenActivity`: screen turns on over the lock screen, siren loops on the ALARM stream (rings on Silent; alarm volume raised to 70% while ringing, then restored), vibrates, ✅ Done (tap twice, `lwb_task_update` DONE) / ⏰ Later (`lwb_task_siren_seen`) / Open; stops after 3 min. Android 14+: the gate asks once for "Full screen notifications".
- SQL `lwb_task_siren_native_setup.sql`: `lwb_task_siren_test()` also leaves a DEMO row (id 0, 10 min) in `lwb_task_siren_demo` so "Send a demo siren to my phone" rings the app; `lwb_task_siren_seen(0)` clears it. Test: `tests/task-siren`.
- Limits: needs the new APK; phone must allow the app's notifications and battery "Unrestricted" (Samsung: not in Sleeping apps). Check is once a minute, so a ring can come up to ~1 min late. iPhone: not possible.

## Urgent task siren (22 Nov 2026)
- Mohit: an URGENT task must ring the person's phone with a siren every 20 min until done, only 9 AM - 8 PM IST.
- SQL `lwb_task_siren_setup.sql` (test `tests/task-siren`, PGlite): `lwb_tasks.siren / siren_next_at / siren_count / siren_seen_count / siren_last_at / siren_seen_at`; settings row `lwb_task_siren_config` (every_min 20, start_hour 9, end_hour 20). A new URGENT task from a person (no ref_type / auto_key) gets siren on (insert trigger); first ring at once, or 9 AM on the due date / next morning. pg_cron `lwb-task-siren` runs `lwb_task_siren_tick()` every minute: one `TASK_SIREN` bell per ring (older siren bells of that task marked read), next ring +20 min; outside hours it moves to 9 AM. Done / Cancelled stops it (status check); reopen / due change restarts. RPCs: `lwb_task_my_sirens()`, `lwb_task_siren_seen(id)`, `lwb_task_siren_set(id,on)` (giver / Admin), `lwb_task_siren_test()` (Admin demo push to self).
- Push: `logic.ts messageFor` gives TASK_SIREN `siren:true`, url `/tasks.html?siren=<id>`, one tag per task. `sw.js` shows it with requireInteraction, long vibration, renotify, and tells open ERP windows to ring.
- `task-siren.js` (loaded by erp-shell bell() on every page): checks every 60 s / on focus / on push; full-screen red alarm with Web Audio siren (wail + yelp, 60 s), Done (tap twice) / Later 20m / Open. Tasks page: 🚨 Urgent checkbox explains the siren, siren badge "rang N×", giver buttons Siren off / on, Admin "🚨 Siren demo".
- 22 Nov follow-up (vibration): the alarm buzzes a strong SOS pattern (1s x3 + short x3) every ~5.5 s until Done / Later (max 5 min), and keeps buzzing when the sound is muted; tap anywhere starts it if the phone blocked it. Push vibration is ~12 s. iPhone browsers have no vibration API.
- Limits: the phone banner uses the phone's normal notification sound (web push cannot play a custom siren); the loud siren plays only while the ERP app is open; Silent / DND / battery saver can mute or delay. A true alarm-style siren with the app closed needs native Android code (FCM + alarm channel + full-screen intent) and a new APK.

## Ledger & Outstanding: Admin edits / deletes any entry from its popup (21 Nov 2026)
- Mohit: from the ledger, Admin must be able to view / edit / update / delete every entry (only Admin, nobody else). Case: SHREE DEV NARAYAN (BHAIYA NAGAR) 17/11 ₹12,000 cash + ₹1,650 UPI entered twice.
- SQL `lwb_ledger_admin_edit_setup.sql` (test `tests/ledger-edit`, PGlite, 3 tests), all Admin only (`lwb_ledger_admin()`), every change in `lwb_ledger_edit_log` (kind, action, before / after jsonb, reason, who, when): `lwb_receipt_lines` (mode lines with ids), `lwb_receipt_edit(receipt, date, lines[{id?,mode,amount,ref}], remark, reason)` (lines edited in place so bank links keep their ids; new lines allowed; every old line must stay; splits above the new total are cut from the newest; more money goes to the brand's oldest bills), `lwb_receipt_delete` (= cancel + splits undone), `lwb_tally_bill_edit` (wraps `lwb_save_tally_bills`), `lwb_tally_bill_delete` (row removed, PO back to Bills to make, party splits back to advance), `lwb_party_return_edit` (date / note) / `lwb_party_return_delete`, `lwb_ledger_edit_log_for(ids)` (Admin / Accounts / Cashier read).
- `accounts-books.html`: Admin footer buttons ✏️ Edit / 🗑 Delete on Receipt, Sales bill (Edit bill / Delete bill) and new Goods return popup (PARTY_RETURN rows and CREDIT_NOTE rows of a return). The form opens inline at the top of the same popup (native date picker, one row of Save / Cancel, reason); after save the ledger reloads and the entry reopens with a "✏️ Edited by … · ₹old → ₹new · date old → new (reason)" line. Old "📅 Change date" button merged into Edit. Driver money / old payment collection / opening rows are not editable here.
- Checked with a mocked database at 1920 / 390 px with real clicks (edit, delete duplicate, bill edit, return edit + delete; Accounts sees no buttons): no side scroll, no JS errors. Screenshots: project files `ledger-admin-edit/`.
- Accounts too (Mohit 21 Nov 2026, decision card "Accounts: all"): `lwb_ledger_accounts_edit_setup.sql` makes `lwb_ledger_admin()` allow admin + accounts, and `canDate()` in accounts-books.html shows the buttons to both. Manager / Cashier still refused. The 📅 Date button on party-billing (lwb_receipt_set_date) stays Admin only.
- Tally style Cancel / Duplicate (same day, Mohit: "cancel, delete, alter, duplicate, like Tally"): `lwb_ledger_cancel(kind RECEIPT/TALLY_BILL/RETURN, ref, reason)` = same money effect as Delete but the entry stays in the ledger as a red "Cancelled" row with ₹0 (`lwb_ledger_cancelled(days)`, merged into the ledger rows as entry_kind CANCELLED; click = what it was, who cancelled, reason). `lwb_receipt_duplicate(receipt, date, lines, remark, reason)` = new party payment of the same party / brand (via lwb_party_receive), refs entered fresh. Buttons: Receipt ✏️ Edit · ⧉ Duplicate · ⛔ Cancel · 🗑 Delete; Bill ⛔ Cancel bill; Return ⛔ Cancel. Admin only. Test tests/ledger-edit (4 tests).

## Salesman: office POs of his parties = total qty + amount only (21 Nov 2026)
- Mohit (standing rule, whole site): a salesman sees and works only on the parties assigned to him (tasks, Party Mobile Pending, everything). The office also takes POs for his parties; for those he sees only total quantity and total amount: no rate, no SKU lines, nothing else. Never profit / loss or other parties' data.
- Audit: Party Master, orders, Party Call List, party activity, Party Mobile Pending (`lwb_party_mobile_pending` / `_set` own parties), tasks, complaints, market reports, ledger / outstanding (`lwb_ledger_viewer` excludes field salesmen), quick slips, credit were already limited in the database.
- SQL `lwb_salesman_office_order_hide_setup.sql` (test `tests/salesman-office-order`, PGlite, 3 tests): `order_items` restrictive policy `lwb_sales_item_scope` now = field salesman reads lines only of POs he created (headers of his parties' office POs stay readable, so target / achievement still count them). `lwb_my_orders`: office PO = id, PO no., date, party, status, total qty, total amount, delivery state, `office: true`, `brands` (brand ids), items `[]` (no driver / vehicle / receiver / notes / reason). `lwb_party_last_rates`, `lwb_party_sku_rate_history`, `lwb_po_line_history` patched in place: field salesman gets rates only from his own POs. NOTE: re-running `lwb_sales_team_setup.sql` would put back the old `lwb_sales_item_scope`; run this file again after it.
- UI: my-sales.html office cards show an "Office order" tag, no View SKUs / image / drill; brand filter uses `brands`; bill changes read only for own POs. sales-return.html explains an office PO return goes to the Sales Head. OFFICE-type salesmen (Sales Team Setup) are unchanged (all parties). Screenshots: project files `salesman-office-order/`.

## Tasks: Select all + bulk Mark Done (21 Nov 2026)
- Mohit: on Tasks > All staff wanted a Select all button to mark many tasks done at once.
- tasks.html (Admin, All staff tab only): checkbox on every pending row + header checkbox; bar above the list "Select all · N selected · Clear · ✅ Mark Done (N)". Select all = every pending task the list shows now (status / Given to / Given by / Type / search / person chip / KPI and the page column filter + "Search anything"). Confirm popup lists people (count each); then `lwb_task_update(id,'DONE', note 'Marked done together (bulk) by Admin')` per task, 5 at a time; each person gets the usual 🔔; failures listed. No SQL. Screenshots (sample data): project files `tasks-select-all/`.

## "+ New Party" button on the PO form (21 Nov 2026)
- Mohit: whoever makes a PO (sales, accounts, anyone with PO Entry) must add a missing party right from the PO form; a new party always needs name, address and mobile.
- order-entry.html: "+ New Party" button next to the party box (web + phone, all roles; hidden while modifying an order) opens the existing quick popup (`#partyDlg`, now centred on phone); on Save the party is created and picked in the PO. Old small "+ New Party" link to Party Master (new tab) removed. "+ Add new party" in the dropdown stays.
- SQL `lwb_party_new_required_setup.sql` (test `tests/party-new-required`, PGlite, 3 tests): replaces `lwb_sales_create_party` (same 9 args): name, address, 10-digit mobile (6-9, +91/0 allowed) required; same name (ignoring spaces/punctuation) OR same 10-digit mobile refused with the existing party's name. Who may call: unchanged (`lwb_po_entry_user`, includes anyone given order-entry.html in Manage Users).
- customer-master.html (Party Master, Admin): new party needs Billing Address + valid mobile; duplicate name / mobile refused (checked in the page). Editing an old party does not force these. Excel import / bulk name add unchanged.
- Screenshots (mocked data): project files `po-new-party/`.

## Party mobile numbers: task + pending list (21 Nov 2026)
- Mohit: every party without a mobile number must be a task for the Sales Head and each salesman, with a bell and a pending list where they type the number.
- SQL `lwb_party_mobile_task_setup.sql` (test `tests/party-mobile`, PGlite, 6 tests): missing = less than 10 digits, active, not merged. Owner = assigned salesman if his login is active, else Sales Head (office). `lwb_party_mobile_pending()` (salesman own, Admin / Sales Head all), `_pending_count()`, `lwb_party_mobile_set(id, mobile)` (only empty / short mobile; salesman own parties; log `lwb_party_mobile_fills`), `lwb_party_mobile_progress()` (Admin / Sales Head), `lwb_party_mobile_tasks_give(due)` (one task per salesman with pending + every active Sales Head; `lwb_tasks.auto_key = 'PARTY_MOBILE'`; skips people with an open one; run once in the file itself, giver = first active Admin). Statement triggers on `lwb_customer_master` (mobile / is_active) and `lwb_party_salesman` close a task as DONE when that person's list is empty (bell TASK_DONE to the giver).
- UI: new `party-mobile.html` (menu Sales > Party Mobile Pending): KPIs Pending / Filled / Filled today, Admin + Sales Head progress table with "🔔 Give task", search + salesman filter, one row per party with number box + Save (Enter works; row leaves the list). Dashboard strip "📞 N parties have no mobile number · Fill now" (admin / manager / sales); dashboard task row and tasks.html "📞 Open pending list" go to the page. Screenshots (sample data): project files `party-mobile-task/`.

## Change the date of a receipt (21 Nov 2026)
- Mohit: V S SALES (HARI NAGAR) ₹39,000 UPI was entered by Accounts on 21/11 but came on 20/11; no way to fix the date, so the ledger showed it on the wrong day.
- SQL `lwb_receipt_date_change_setup.sql` (test `tests/receipt-date`, PGlite, 2 tests): table `lwb_receipt_date_log` (receipt, old / new date, reason, who, when); `lwb_receipt_set_date(p_receipt_id, p_date, p_reason)` ADMIN ONLY (Mohit: such changes are only for Admin, nobody else), moves every mode line of the receipt (`lwb_tally_payments.pay_date`); no future date, not cancelled. Amount, modes, splits, brand, bank check, cash book (counts by entry time) unchanged. `lwb_receipt_date_log_list(p_days)` for Admin / Accounts / Cashier.
- UI: `party-pay.js` `LWBPartyPay.changeDate({client,receipt,today,onSaved})` popup (DD/MM/YYYY + 📅, Yesterday / Today, reason optional); `load()` adds `r.date_log`; `dateLogText(r)`. Ledger & Outstanding receipt popup: "📅 Change date" button (Admin only) opens an inline box in the same popup (native date picker, Yesterday, reason, Save date / Cancel; first version opened a second popup and did not open for Mohit on live) + amber "Date changed X → Y by …" line. Party & Collections > Payments: "📅 Date" next to Cancel (Admin only), "📅 was DD/MM" under the date. Screenshots: project files `receipt-date-change/`.

## Finance Home: one money page with brand-wise / party-wise split and drill-down (20 Nov 2026)
- Mohit: the Accounts / Cashier dashboard felt confusing; wanted one main finance page: party pay, cash in / out, deposit, close day, cheques, bank check, bills to make, every notification, cash flow, P&L, expenses, all split brand-wise (Coca-Cola, Rajnigandha, SQ) and party-wise, every number down to its entry / bill.
- New page `finance.html` (menu Accounts > Finance Home, Admin / Accounts / Cashier; phone bottom bar "Finance" for Accounts and Cashier; Ctrl+Alt+F from any page; "‹ Finance" link on the Accounts header via acc-hub.js). Follows the top bar brand + dates. Blocks: one action row (Party payment popup here, Cash In / Out / Deposit / Close Day open accounts-dashboard.html?new=); Money now (cash in hand, bank, to collect, advance, to pay companies, cheques) + net money position; Work waiting (every alert in one list, red first: bank check, bounced / due / in-bank cheques, bills to make, PO changes, 60d+ due, company bills late, GST, bank statement lines, opening cash, day not closed, cash handover); Brand-wise table (billed, collected, to collect, 60d+, advance, to pay company; phone = cards; brand name = top bar brand); Money in / out by day + mode; rough P&L (bills made − purchase bills − expenses, bills basis); Expenses by head; Parties (to collect with age / paid in dates / advance); Latest entries; Find anything (/ or Ctrl+K: party, bill, PO, cheque, amount).
- Drill-down: every figure opens an ERPList popup of the bills / entries behind it; a row opens the party ledger (accounts-books.html) or the entry card (date, who, mode, ref, PO, brand, bank check) with Party ledger / Day book of that day.
- Collected by brand: PO of the line → its brand; party payment → its receipt's brand (lwb_party_billing receipts); party with one brand → that brand; else "Not split". No SQL. Checked with sample data at 1366 / 390 px: no side scroll, no JS errors. Screenshots: project files `finance-home/`.

## Customer orders from the website: luxurywristbrand.com/order.html (20 Nov 2026)
- Mohit: customers should be able to send their order on our website (WhatsApp ordering later, same intake).
- `order.html` (public, no login; "Order Now" in the home page menu + footer): mobile, name, shop, area; one brand per order (chips), search + category chips, SKU list with − / + cases (no rates shown), sticky bar "N cases · N products" + Send Order, check popup with note, then "Order received W-123" + WhatsApp us. `?brand=coca` preselects a brand.
- `lwb_web_order_setup.sql`: table `lwb_web_orders` (intake for WEB / later WHATSAPP); `lwb_web_catalog()` (anon: active brands + SKUs, name / category / pcs / photo only); `lwb_web_order_submit(p)` (anon) -> `lwb_web_order_intake(p, channel)` (not callable from the browser; a WhatsApp Edge Function with service role should call it with 'WHATSAPP').
  - Mobile on exactly ONE active party (and not a slip brand) -> normal PO at once: orders + order_items, status pending_approval, sales_person "WEBSITE ORDER", created_by = party's salesman, rate = party's last PO rate of the SKU (0 if none). Sales Head approves in PO / Sales > Pending Review as usual.
  - New number / number on 2+ parties / slip brand (Rajnigandha) -> WAITING + bell WEB_ORDER to Admin / Sales Head.
  - Spam: valid Indian mobile, honeypot field, no links, 1-60 lines, 1-5000 cases, per mobile 3/hour 6/day, site 40 per 10 min, same order within 10 min = same W-no. Customer never sees party names or rates.
- `web-orders.html` (Sales > Website Orders, Admin / Sales Head): Waiting / PO made / Rejected tabs, call + WhatsApp links, Copy order link / Send link on WhatsApp, Make PO -> `order-entry.html?web=<id>` (brand + SKU cases filled, party filled when found) -> Submit marks it done (`lwb_web_order_done`); Reject (`lwb_web_order_reject`).
- WhatsApp orders (21 Nov 2026, number 99926 99905): Edge Function `lwb-wa-order` (chat: brand > products > cases > Send, logic in `logic.js`), webhook https://luxurywristbrand.com/api/whatsapp (`functions/api/whatsapp.js` -> Edge Function), Meta signature checked with secret `WA_APP_SECRET`, `lwb_whatsapp_order_setup.sql` (sessions, seen message ids, `lwb_wa_party`). Orders use the same intake with channel WHATSAPP. Setup steps + invite template text: `README_WHATSAPP_ORDER.md`. Tests: `tests/whatsapp-order` (7).
- Tests: `tests/web-order` (pglite, 9 tests). Screenshots: project files `website-order/`.

## Ledger & Outstanding: Tally-style Accounts books with full drill-down (20 Nov 2026)
- Mohit: Accounts (Yogesh bhai) could not tell where Outstanding and Ledger live, and ledger rows did not open. Wanted Tally style: separate Ledger / Outstanding sections, Ctrl+Alt+L for a ledger, every row down to the bill and its items, party-wise payment received.
- New page `accounts-books.html` (menu Accounts > Ledger & Outstanding, Admin + Accounts; Accounts bottom bar "Ledger" in place of PO List). Sections: Outstanding (party-wise with ageing 0-30 / 31-60 / 61-90 / 90+, or bill-wise; party -> its bills due), Ledger (List of ledgers, or one party: opening, every voucher with running Dr / Cr balance, closing; default This FY, or top bar dates), Receipts (register of every payment, mode split), Party payments (per party: opening, billed, received with modes, returns, balance now), Day book. KPI cards: To collect, Over 60 days, Advance, Received, Billed (period = top bar). Brand = top bar. Excel-style column filters (LWBCol), Excel, Print, Receive payment (LWBPartyPay).
- Drill down in one popup with Back / trail (Esc = one step back): ledger row -> Sales bill voucher (bill / CN / received / due, Tally bills, every item qty x rate, every payment with mode / ref / by / cheque status, ledger entries of the PO) or Receipt voucher (modes, refs, which bills it went to, advance) -> bill -> items; links Party ledger, Bill page, Open PO.
- Keys: Ctrl+Alt+L / O / R / P / D from every page for Admin / Accounts (erp-keys.js, also in the ? list); on the page Enter opens a row, L in a party = its ledger, Esc = back.
- Old ledger places now open it: Accounts hub tab "Party > Ledger" is a link "📒 Ledger & Outstanding ↗" (Tally and Party views), party-billing.html `?tab=led` / `?party=` and "Ledger →" buttons, party-ledger.html for Admin / Accounts (Admin keeps Opening Balance at `party-ledger.html#openingPanel`, or `?old=1`). Kasar entries (PR 496) show as "Kasar" vouchers. No SQL: uses lwb_party_billing, lwb_party_ledger_b, lwb_order_payments, orders / order_items.
- Checked with a mocked database at 1366 / 390 px: no side scroll, no JS errors. Screenshots (sample data): project files `accounts-books/`.

## Outstanding = Ledger, party money brand-wise (20 Nov 2026)
- Mohit: RAVI SALES (GOPI PURA) Outstanding showed ₹3,601 due (Part paid) while its ledger ended at −₹3,591. Cause: a party payment entered with "Choose bills" / "Keep as advance" left part of the money as advance of that brand while another bill of the same brand stayed due; the ledger nets them, the bill-wise list does not.
- SQL `lwb_party_brand_settle_setup.sql` (test `tests/party-settle`, PGlite, 3 tests): `lwb_party_receive` patched in place: after the chosen split, money still free of that brand goes to that brand's oldest due bills (never the other brand). One-time fix: every party + brand with free money and a due bill of the same brand is settled (oldest first); backup `lwb_party_settle_backup` (free / due / splits before) and `lwb_party_settle_log` (each new split; undo with `lwb_party_unadjust`). File stops if any party + brand still has both. No-brand money is not touched.
- `sales-outstanding.html`: brand = top bar picker (page dropdown gone, follows `lwb:brand`); brand tag on bills when All; Party-wise advance / opening of the chosen brand only; Ledger popup shows only the chosen brand's bills / payments, All = one box per brand (bills, paid, due / advance) + total. `party-ledger.html`: All = one box per brand above the party ledger. `warehouse-orders.html` Party Due follows the top bar brand. Screenshots (sample data): project files `outstanding-ledger-brand/`.

## Sales Head Outstanding + Payment column on PO / Sales (20 Nov 2026)
- Mohit: Sales Head sees every bill not fully paid: total billed, received, outstanding, unpaid / part-paid bill list, party-wise totals, party ledger; on PO / Sales the last column shows the payment of each PO (paid / part / pending, cash / GPay-UPI / bank / cheque) so he can tell Accounts / Cashier.
- New page `sales-outstanding.html` (Sales > Outstanding, Admin + Sales Head; Accounts may open it, no Tell button): cards Total billed / Payment received (mode split) / Outstanding / Over 30 days; tabs Unpaid bills, Party-wise (bills due, advance, outstanding = same net as Party & Collections via `LWBPartyPay.load`), Payments received; filters salesman, brand, bill date, status (pending, part, cheque not cleared, money with driver, paid); 📒 Ledger popup (`lwb_party_ledger_b`, link to party-ledger.html), 📣 Tell Accounts, Excel. `?q=` prefills search.
- `warehouse-orders.html`: Payment column (Admin, Sales Head, Accounts) after Status, column filter "Payment" (Paid / Part paid / Pending / Cheque not cleared / Bill not made) over the whole list (journey + payments loaded for every billed / delivered PO in the list). Tap = popup with each payment, Party ledger, Outstanding, Tell Accounts.
- SQL `lwb_sales_head_outstanding_setup.sql` (test `tests/sales-outstanding`, PGlite, 3 tests): `lwb_outstanding_viewer()`, `lwb_sales_outstanding(p_days)` (read-only copy of `lwb_party_billing` data without receipts + salesman + returns + last follow-up), `lwb_order_payments(ids)` (driver cash / online, office payment, party payment split; cheque status from `lwb_acc_cheques` / `lwb_acc_verify`), `lwb_payment_followup(order, party, note)` (bell `PAYMENT_FOLLOWUP` to Accounts, Cashier, Admin; 30 min per PO / party; log `lwb_payment_followups`). Bell opens Party & Collections / Cashier page.
- Checked with a mocked database at 1280 / 1366 / 1920 / 390 px: no side scroll, no JS errors. Screenshots: project files `sales-head-outstanding/built/`.

## One date filter in the top bar, next to Module Search (20 Nov 2026)
- Mohit: one Today / Yesterday / 7 Days / 30 Days / This Month / Custom filter on top for the whole site, every role; the date filters inside pages removed.
- `erp-period.js` (`LWBPeriod`): kept per device (`lwbPeriod` = {k,f,t}, default 7 Days), other tabs follow, relative ranges move on at midnight. `get()` / `set()` / `on(fn)` / event `lwb:period` / `bind(fromEl,toEl,{hide,run})` / `hide()` / `oneDay(noteEl)` / `mountTop(top,role)`. erp-shell.js `dateTop()` draws it right after `.erp-search` (phone: short label 7D / 10–18/11, custom = popup with From / To + Apply). Only pages that load erp-period.js show it; `data-roles="admin"` on the tag limits roles (Dashboard = Admin's Business Overview only).
- Pages following it (own chips / From-To hidden): warehouse-orders (list + Order Flow; open-PO tabs still show every open PO), dashboard Business Overview (admin-business.js; old lwbBizRange only as fallback), accounts-dashboard, money-overview, party-billing (Bills made + Party ledger; Bills to make = every waiting PO of any date), purchase-register, sales-bill-scans, tax-invoice, market-report, daily-report (one-day: last day of the range + note; driver history = range), godown-report (range), change-history, inventory, party-buying, party-calls report, quick-slip, team-report, sales-tracking (Month / Day boxes hidden), stock-transfer (moves, ledger with opening row, daily), companies Brand summary, party-rates list, po-maker Daily (last day; View in the list still opens any day).
- Follow-up (20 Nov 2026, Mohit: Accounts data did not change with the top date): Accounts · Tally / Party & Collections (party-billing.html) Payments, Returns, PO changes (Waiting always shown), GST months and the cash cards on top (acc-hub.js loadCash) follow the top bar and refresh on change; Cashier Cheques "Cleared / bounced" follow it (not-in-bank always shown). Also wired: My Sales (salesman: date card, My SKUs, My Orders Delivered / Cancelled / All; Not delivered = all), Night Stock Audit past audits, Bank Statement (suspense always shown), Driver Returns / Driver Collections done tabs (waiting tabs = all), Credit Note Preview. Balances (To collect, Advance, Outstanding, company payables) stay "as on today". Screenshots: project files `top-date-every-page/`.
- Kept on purpose: entry-form dates (bill / invoice / due / expected / audit date ...), Cashbook (own app, no top bar), ECRS plan day, Tally check (dates from the Tally file), Rate List "Rates on date" and scheme dates, Sales Trend graph 7D/30D/Month-wise, bell notifications date filter. No SQL.

## Accounts split: Tally (Accounts) · Cashier (new role) · Party & Collections (20 Nov 2026)
- Mohit: Yogesh bhai (Accounts) = Tally work (bills, bills made, bank check, GST filed / paid); he may also see Cash In / Out, Close Day, Party payment. A separate Cashier = only Cash In / Out, deposit, Close Day, day book; no GST. Party payment received / pending, ledger, ACRS = separate (Admin).
- Same two files, view in the URL hash (`acc-hub.js` VIEWS): `party-billing.html#tally` / `accounts-dashboard.html#tally` (Accounts · Tally: Bills to make, Bills made, PO changes, Returns | Bank check, Cheques, GST | Day book, Summary; More: groups, handover, staff, vehicles, Heads & Banks), `accounts-dashboard.html#cash` (Cashier: Day book, Cheques, Cash handover, Staff ledger, Vehicles; cards Opening / Cash In / Cash Out / Deposit / Cheques / Cash in hand), `party-billing.html#party` (To collect, Payments, Ledger, Returns, Party groups, ACRS ↗). Admin has Tally · Cashier · Party chips; Accounts gets Party only when Admin ticks "Party & Collections" in Manage Users > Pages. Menu: Accounts · Tally, Cashier, Party & Collections. Cashier Home = Cashier page.
- SQL `lwb_cashier_role_setup.sql` (test `tests/cashier-role`, PGlite, 7 tests; live functions changed in place from their current text): role `cashier` (role check, `lwb_admin_set_user_role`, `lwb_admin_create_user`); `lwb_acc_user()` = Admin / Accounts / Cashier, new `lwb_acc_tally_user()`, `lwb_acc_cashier()`. Tally only: Heads & Banks, salary setup, bank statement (`lwb_bank_*`), bank check. Bank check (verify / unverify, bank statement upload / book / undo) is now Admin OR Accounts (was Admin only); `lwb_acc_dashboard` returns `can_check`, `is_cashier`; bank-check bell to Admin + Accounts. Cashier may use `lwb_party_billing` / `lwb_party_receive` / `lwb_party_return_list` (Party payment) and `lwb_hired_reader`.
- Shift handover (cash box in the day, `lwb_acc_shift_handover_setup.sql`, test 8 in `tests/cashier-role`): table `lwb_acc_shift_handovers` (one PENDING at a time). `lwb_acc_shift_give(p_to, p_notes, p_note)` (holder counts notes; note required if short/extra vs book cash), `lwb_acc_shift_receive(p_id, p_amount, p_note)` (receiver or Admin), `lwb_acc_shift_cancel`, `lwb_acc_shift_people`, `lwb_acc_shift_list(p_from,p_to)` → holder / pending / rows. UI in accounts-dashboard.html: banner (Received ✓ / Cancel / Hand over / Admin 📞 Call), "Cash in hand now" shows holder, Day book strip, table on the Cash handover tab. Bells `ACC_SHIFT_HANDOVER`. Admin dashboard.html strip "Cash box now: <name>" + Call (holder today, else last cash entry today; mobile from user_profiles.mobile). Does not change cash amounts; it only records who holds the box.
- SQL `lwb_gst_register_setup.sql`: `lwb_gst_months` (GSTR-1 / 3B dates, tax as per 3B, ITC used, paid, paid on, challan, note), `lwb_gst_summary(months)` (ERP sales GST from Tally bills of the month: qty × rate incl. tax × (GST+cess)/(100+GST+cess) from SKU Master; purchase GST = purchase bills total − taxable), `lwb_gst_save(p)`. Admin / Accounts only. GST tab on party-billing.html: row per month, status Month running / 3B due / 3B late / Pay ₹X / Filed & paid, tap = fill form. Screenshots (mocked DB running the real SQL): project files `accounts-split/`.

## Bills to make: PO change value on the row + amount mismatch popup (19 Nov 2026)
- Mohit: after Accounts changes qty with ± Qty / Items, the new value did not show outside; a bill typed below / above the value (e.g. ₹1,00,000 PO, ₹95,000 typed) must ask "₹5,000 short, save anyway?" and save on yes.
- `party-billing.html`: `valOf(o)` = value the bill should be (PO change WAITING = erp + diff, else loaded / PO value) − returns. Bills to make Value cell: waiting change = old struck + new bold + "⏳ −₹X Admin" (tap = view change; removed from the PO column); approved change in 30 days = "Changed · was ₹X". Bill form always shows the value under the total with ✓ matches / ₹X short (red) / ₹X extra (amber). Save: total off by more than ₹1 (Edit: only when the amount changed; waiting change: the old value is OK too) = "Amount mismatch" popup (Go back / Yes, save) in place of the normal confirm, then `lwb_bill_mismatch_note`. Bills made: "⚠ ₹X short/extra" tag while the bill is still that amount.
- SQL `lwb_bill_amount_mismatch_setup.sql` (test `tests/bill-mismatch`, PGlite, 3 tests): table `lwb_bill_mismatches`, RPCs `lwb_bill_mismatch_note(order, expected, basis, change_id)` (bill amount read from lwb_tally_invoices; within ₹1 = not saved) and `lwb_bill_mismatch_list(days)`, Accounts / Admin.

## Order change approve: PO loaded / billed after the ask (19 Nov 2026)
- Mohit: Admin could not approve the PO change of LXY-00441 (AMBALAL TOBECO, 2.25L FANTA 10 CS removed, Rs 8,925 -> 2,275). It was asked before loading; the PO was loaded (10 CS) and the Tally bill entered at Rs 2,275 afterwards, so approve cut Rs 6,650 off the bill again and stopped with "The Tally bill 2275.00 would go to zero or below".
- SQL `lwb_bill_change_loaded_later_fix.sql` (test `tests/bill-change`, now 15): `lwb_bill_change_apply` switches a change asked before loading to the loaded qty when the PO is loaded now (loaded + approved qty, godown stock back, PO total follow; a line loaded with another qty stops with a clear send-back message); a Tally bill already at the new value (within Rs 1) is left as it is (`bill_applied.already = true`). Dry run on live data rolled back: approve worked.

## Godown Manager: only his own work bells + dashboard (19 Nov 2026)
- Mohit: GM gets bells only for work given to him (loading assigned, purchase vehicle to unload / photos, tasks). No bill made, PO change, approvals, delivery etc.
- SQL `lwb_gm_notify_scope_setup.sql` (test `tests/gm-notify-scope`, PGlite, 4 tests): `lwb_gm_bell_ok(user,type,order,ref_type,ref_id,title)`; BEFORE INSERT trigger `trg_lwb_gm_bell_filter` drops other bells for role warehouse (so no phone push); RESTRICTIVE SELECT policy `lwb_gm_own_work_bells` hides old ones; old unread ones marked read. Allowed: LOADING_ASSIGNMENT_DISPATCH (dispatch loading_manager_id or self-pickup godown_user_id = him, or "Loading Moved"), PURCHASE_ARRIVED (bill godown_user_id = him), TASK_*, DELIVERY_RETURN_RECEIVE (lwb_return_gm = him), CHAT_MSG, ANNOUNCEMENT. Loading bell with no GM chosen no longer goes to every GM.
- `erp-operations-notifications.js`: same rule by type (GM_BELL). `role-dashboard.js` warehouse: KPIs To load · To unload (purchase) · My tasks · Returns to check; cards My orders to load, Purchase to unload, My tasks, SKU-wise. Godown report card and "Loaded, on the way" removed.

## Pending tasks for every staff member + Admin "All staff" task list (19 Nov 2026)
- Mohit: every login (godown, driver, salesman, Sales Head, Accounts) must see "you have N pending tasks, complete them"; Admin must see one list of every person's tasks (who gave, to whom, done / pending, since when).
- `dashboard.html`: strip `#taskAlert` under the KPIs: "You have N pending tasks · M overdue" (amber, red when overdue, oldest late days) -> tasks.html. Admin also gets "Staff tasks: N pending · M overdue · X people" -> `tasks.html?tab=ALL`. My Tasks query limit 50 -> 300.
- `tasks.html`: Admin-only tab "All staff": KPI tiles (Pending / Overdue / Due today / Done in 7 days, click to filter), one chip per person with pending + late counts (click = filter), filters Given to / Given by / Type (staff / System = ref_type tasks like purchase photo) / Status / Search, table Task · Given to · Given by · Due · Pending since (days since given, red when overdue) · Status; phone shows cards. Row click opens the same details / notes / buttons. Pending tasks now load in full (closed ones latest 1000).
- No SQL: Admin already reads every lwb_tasks row (lwb_task_visible). Non-admin visibility unchanged. Screenshots (mocked data): project files `staff-pending-tasks/`.

## Auto-fit to screen (19 Nov 2026)
- Mohit kept zooming the browser out to 80% to fit pages. `erp-fit.js` (in `<head>` of every ERP page, before the title) now draws the page at 90% (screen 1100px+), 85% (1280px+), 80% (1700px+) with CSS `zoom` on `<html>`; phones / small tablets (under 1100px) unchanged; print unchanged. Page bodies use the full width on these screens (old 1200-1450px caps lifted).
- CSS zoom draws vh / vw short, so erp-fit.js rewrites vh / vw in stylesheets (and added `<style>` / inline styles) to `calc(N vh * var(--lwb-vz))`.
- Popups placed from `getBoundingClientRect()` must convert: use `LWBFit.rect(el)`, `LWBFit.vw()`, `LWBFit.vh()`, `LWBFit.z()` (done in erp-select, erp-multi, erp-colfilter, erp-info, PO SKU picker, PO trend tooltip). New pages: add `<script src="erp-fit.js"></script>` after the viewport meta. Opt out: `<html data-nofit>` (Live Tracking map).
- Users who still have browser zoom at 80% should press Ctrl+0 once.

## Late POs: highlight + bell only, never blocked (19 Nov 2026)
- Mohit: a PO past 36 hrs still has to be delivered; the Sales Head keeps full rights (transport, loading, bill, Mark delivered). Nothing in the UI or SQL blocks a late PO.
- `warehouse-orders.html`: the empty yellow bar under the header was `#rjWait` (`.rj-wait{display:flex}` beat `hidden`); fixed with `.rj-wait[hidden]{display:none}`. New red strip `#lateStrip` above the tabs: Delivery late 36h+ / Approval late 12h+ chips (moved out of the tab row), oldest PO + hours, "Work as usual · Admin & Sales Head alerted". `?late=delivery|approval` opens that list.
- `lwb_order_delay_alert_setup.sql`: table `lwb_order_delay_alerts` (order, kind) so each PO gets one bell per limit; `lwb_order_delay_notify_internal()` sends ORDER_DELAY_APPROVAL / ORDER_DELAY_DELIVERY to Admin + Sales Head (more than 3 new in one run = one combined bell). pg_cron every 30 min; PO / Sales also calls `lwb_order_delay_notify()` on open. Test: tests/order-delay-alert.

## Market return checked by the assigned Godown Manager (18 Nov 2026)
- lwb_gm_return_check_setup.sql: lwb_return_gm(order) = loading GM; "Receive Return Goods" bell + Pending Work only for that GM (all GMs when nobody given).
- driver-returns.html: GM sees only own returns; "Check return goods" popup = per SKU Good + Damaged (cases + pcs) + damage type, rest = Short. lwb_receive_return_goods3 moves stock (good -> saleable, damaged -> its place) and sends RETURN_CHECKED to salesman, Sales Head, Admin. Falls back to goods2 if SQL missing.
- Loading page (GM): tabs Sales · Loading / Purchase · Unloading (purchase bills with godown_user_id = me).

## Godown Manager scope (18 Nov 2026)
- Godown (warehouse) login: no PO / Sales, Quick Slip, Sales Return, Tax Invoice, Goods Inward, Vehicle / Employee Master, Fixed Assets (menu + `GM_OFF` redirect in erp-shell.js). Returns (from drivers) kept.
- Sees only orders assigned to them (dispatch_assignments.loading_manager_id or lwb_order_pickup.godown_user_id); delivered orders drop off. Scoping is in the UI + lwb_my_verify_queue, not RLS on orders.
- Tasks: lwb_task_visible = assignee, giver, Admin, Sales Head. Old-task popup off (`TASK_POPUP=false` in dashboard.html).
- Purchase: PURCHASE_ARRIVED popup + photo task only to the GM chosen on the bill (none chosen = nobody). GM sees only those bills in Purchase List, photo slots VEHICLE + DAMAGE.
- Loading: "Loaded from" (Shutter A-D / Main Entry Gate / Other) required -> dispatch_assignments.loaded_from; vehicle photo (LOADED) always required; Self Pickup orders let GM enter vehicle no, driver, mobile. SQL: lwb_godown_manager_scope_setup.sql.

## Vehicle Time In / Out optional (18 Nov 2026)
- Mohit: Time In / Time Out on the purchase vehicle check is optional, not mandatory. `purchase-damage.js`: labels say "(optional)"; Submit works with both empty ("Vehicle time not entered" in the confirm, no time call, times already saved stay); Time Out alone is refused ("Enter Time In too").
- SQL `lwb_purchase_time_optional_setup.sql` (after `lwb_purchase_damage_report_setup.sql`; test in `tests/purchase-damage`, now 7): `lwb_purchase_vehicle_time` returns without change when both are empty; Out without In refused; other checks as before.

## Bell notifications by type (18 Nov 2026)
- Mohit: order, approval, task notifications look the same; the type must be clear at a glance and the bell pleasant to use.
- `erp-operations-notifications.js`: every notification gets a type (Order / Delivery / Payment / Stock / Task / Update, `CATS` + `CAT_OF`) with its own colour, a line icon tile (SVG, in place of emoji) and a type tag. Filter tabs: All · To do (unread with an action: Approve / Verify / Make bill…) · one tab per type present, with unread counts. Cards grouped Today / Yesterday / Earlier; the action is a real button (opens the page, marks read) next to ✓. Same summary text and routes as before. No SQL.
- Date filter (same day): select at the end of the tabs row: All dates / Today / Yesterday / Last 7 days / Pick a date (date box; that day is read from the database, not cut by the latest-70 limit). Tab counts follow the date. Older day groups show the date (DD/MM/YYYY) instead of "Earlier".
- `erp-shell.css`: compact bell panel padding 0, max height min(620px, 78dvh).
- Checked with a mocked database at 1366 / 390 px: no side scroll, no JS errors. Screenshots: project files `notifications-by-type/`.

## Trip rent: 2+ parties on one trip ask their own rent + popup after Transport Assignment (18 Nov 2026)
- Mohit: a rent set once for a vehicle + party is used again with no question. A trip that goes to two parties together (e.g. Shree Jagdish + Devnarayan) asks its own rent, once per set of parties. Vishal enters it the same day from a popup.
- SQL `lwb_trip_party_set_rent_setup.sql` (run after `lwb_trip_rent_setup.sql`; re-running that older file would bring back the old "highest party rate" sync): `lwb_trip_sync` now uses the key "A + B" (party keys in name order) when a trip has 2+ parties; waiting rows use that key. party_key length limit raised to 1000 on party rates. `lwb_trip_rent_todo()` (admin/manager/transport) lists NEED_RATE trips with no WAITING rate; `lwb_trip_rent_set(pending, rate)`: Admin = VERIFIED + posted, others = WAITING + notify Admin.
- UI: `trip-rent-ask.js` popup (LWBRentAsk.check(db)) on `transport-allocation.html` after load and after each save. Test: `tests/trip-party-set`. The km chart test still tests the old farthest-party rule (km file alone).

## Trip rent by distance (km) x vehicle size: rent chart (18 Nov 2026)
- Mohit: rent of a per party hired vehicle goes by the party's km from the godown and the vehicle's ton. Parties at the same place (e.g. Shree Jagdish and Shree Devnarayan Marketing) have the same km, so the same rent.
- SQL `lwb_rent_km_chart_setup.sql` (after `lwb_rent_rate_card_setup.sql`): tables `lwb_rent_km_rates` (km_upto x size_ton -> rate), `lwb_rent_km_perkm` (beyond the last slab: rupees per km per size), `lwb_rent_party_km` (road km one way, set by hand). km of a party = road km if set, else straight-line map km (Party Master geo_lat/lng to Live Tracking godown).
- `lwb_rent_km_apply(vehicle, party)` writes the chart rent as a vehicle + party rate (note 'KM chart', from_card=true, VERIFIED) and posts waiting trips. Priority: vehicle's own rate > rate card > km chart. A trip with many parties takes the highest rate = farthest party. Trigger `trg_lwb_hired_a_km` on dispatch_assignments runs before the trip trigger. Already posted trip lines are not repriced when the chart or km changes.
- RPCs: `lwb_rent_km_get`, `lwb_rent_km_save(p)` (Admin, replaces the chart), `lwb_rent_party_km_set(party, km|null)`; `lwb_hired_rate_list2` groups and `lwb_hired_ledger2` lines carry `km`.
- 18 Nov follow-up: Mohit found slabs confusing (they check each party's rent on Porter). The page now shows the party x size rate card first, and hides the distance chart and party km while the chart has no rates (KM is set to null). The SQL stays; nothing applies with an empty chart.
- UI: Trip rent to set has the Rent chart (Admin edits, + km row, + size, Save chart), Party distance from godown (map km, road km, Save), km chip + "Set km" on Rate needed cards; the rate card is folded. Accounts hired ledger lines show "x km". Test: `tests/rent-km-chart`.

## Trip rent by vehicle size x party: rate card (18 Nov 2026)

- Mohit: hired vehicle rent is not one rate for all; it depends on the vehicle size (2 / 3 / 4 / 11 ton) and the party. Before, a per party rate was kept per vehicle + party, so each new vehicle needed every party's rate again. Mohit OK'd the plan without answering two points; built with: rent = size x party (load only shown), many parties in one trip = highest rate (no extra per drop yet).
- SQL `lwb_rent_rate_card_setup.sql` (test `tests/rent-rate-card`, PGlite, 3 tests): `lwb_vehicles.size_ton`; `lwb_hired_party_rates.from_card` (BEFORE trigger: any rate not written by the card = the vehicle's own rate); table `lwb_hired_rate_card` (size_ton + party_key, WAITING / VERIFIED / SENT_BACK). `lwb_rate_card_set(size, party, rate, note)` (Manager -> WAITING + HIRED_RATE_VERIFY bell, Admin -> VERIFIED), `lwb_rate_card_verify(id, ok, rate, note)`; `lwb_rate_card_apply(card, vehicle)` copies VERIFIED card rates into every active PARTY hired vehicle of that size (not over a vehicle's own VERIFIED rate) and posts the waiting trips (`lwb_hired_post_pending`). Triggers: vehicle size change (old card copies go) and vehicle put on PARTY rent. `lwb_hired_rate_list2` (+ size, load_kg, card per group, card list, sizes) and `lwb_hired_ledger2` (+ vehicle size, load_kg per line from `orders.total_weight`).
- UI: `fleet-master.html` Vehicle popup "Size (for trip rent)", size tag in the list; Trip rent to set: Rate card grid (party x size, tap a cell to edit, add row), Rate needed cards show size + load and save into the card when the vehicle has a size (else the old per vehicle rate), Waiting for Admin has card rates (Verify / Send back), "Special rates · one vehicle only". `accounts-dashboard.html` hired ledger uses ledger2 (fallback ledger): size in the header, "Load x T" on trip lines.
- Live sizes are empty until set in Vehicle Master; the card applies only to vehicles with a size and Ownership Hired · Per party.
- Checked with a mocked database at 1366 / 390 px: no page side scroll, no JS errors. Screenshots: project files `third-party-drivers/rate-card/`.

## Third-party drivers in Employee Master (18 Nov 2026)

- Mohit: Umesh Pawar (LWB0146) and Kuldip Kumar (LWB0147) are drivers of third-party transport, added as employees by mistake. They must not get salary / advance; their rent comes from the trips in the system.
- SQL `lwb_third_party_driver_setup.sql` (test `tests/third-party-driver`, PGlite, 4 tests): `lwb_acc_staff.third_party`; `lwb_emp_save2` takes `third_party` (Driver only; left out = unchanged; true = salary 0 and this month's salary rows removed); `lwb_emp_list2` adds `third_party`, `vehicle_ownership`, `hired` (rent setup of the default vehicle, `lwb_tp_hired`) and `month_trips` {trips, pos} (`lwb_tp_trips`: Transport Assignment this month by driver mobile or default vehicle; one trip = one vehicle on one day; cancelled POs left out); `lwb_acc_staff_list` adds `third_party`. Marks LWB0146 / LWB0147 third-party.
- They stay Working in Employee Master (driver pick list + Driver Portal login unchanged). Rent is paid on the vehicle: Vehicle Master > Ownership "Hired · fixed rent" (per trip / route / party / month) pulls the Transport Assignment trips from the start date into the hired rent ledger (Accounts > Vehicles > Hired vehicle rent).
- UI: `fleet-master.html` Employee type select (Company staff / Third-party driver, drivers only; salary locked at 0), chips All / Company staff / Third-party drivers; the third-party view shows Trips in <month> and Vehicle rent (Hired rate or "Rent not set"). Fixed the edit popup title showing the vehicle no. for drivers. `accounts-dashboard.html` leaves third-party drivers out of Staff, Salary and the Cash Out staff list.
- Checked with a mocked database at 1366 / 390 px: no side scroll, no JS errors. Screenshots: project files `third-party-drivers/built/`.

## Pallet / Sheet after delivery: given + returned on the PO (17 Nov 2026)

- Mohit: after a PO is delivered, write the pallets / sheets the party got (and gave back) from the PO list, so each party's pallet / sheet account is kept. Count only, no money.
- SQL `lwb_order_sp_return_setup.sql` (test `tests/order-sp-return`, PGlite, 4 tests): `orders.sp_ret_pallets / sp_ret_sheets`; RPC `lwb_set_order_sp(order, pallets, sheets, ret_pallets, ret_sheets)` for Admin / Sales Head / Accounts / Godown (`lwb_sp_user`), any stage except cancelled. Given = the same `sp_pallets / sp_sheets` + ledger PARTY_OUT row (source ORDER); Returned = ledger PARTY_IN row (source ORDER_RETURN, dated the day first written). `lwb_sp_order_changed` now also keeps / removes the returned row on rename, cancel, delete.
- `warehouse-orders.html`: "▦ Pallet" button on loaded / delivered POs (same roles) opens a small popup: Given to party / Returned by party (Pallet, Sheet), "Left with party · this PO" and "Party total left" (all ledger PARTY_OUT − PARTY_IN of the party), Ledger link, Save. Badge next to the PO no. "▦ 11P 40S ↩5P 10S" (red = some still with party, green = all back). PO popup: "▦ Pallet / Sheet · Given … Returned …" strip with Edit.
- Checked with a mocked database at 1366 / 390 px: no side scroll, no new JS errors. Screenshots: project files `pallet-sheet-after-delivery/`.

## Total Pending Delivery: SKU-wise total (17 Nov 2026)

- Mohit: in the Total Pending Delivery popup, show for each SKU the total qty of all pending orders together, and which parties need it.
- `warehouse-orders.html`: gold "▦ SKU-wise total" button next to the search box of the popup opens "Pending Delivery · SKU-wise": SKU (brand tag when 2+ brands), Total Qty (bold, CS / Box, "N not approved" in amber), POs, Parties (2 names + "+N more"; search finds a party), Weight, Amount; biggest qty first, totals row. Tap an SKU = the pending POs needing it (party, qty of that SKU, PO no., date, salesman, status, oldest first); tap a PO = open it. ‹ Back goes up one step. Line qty = loaded (once loaded), else approved, else ordered. Same pending rule as the popup (`lwb_po_summary_orders` bucket pending) + `order_items`. No SQL.
- `erp-list.js`: a link can have `cls` (e.g. "hi" = gold) and `top: true` (button in the search row instead of the footer).
- Checked with a mocked database at 1366 / 390 px: no side scroll, no JS errors. Screenshots: project files `pending-sku-wise/`.

## Tally bill save: permission fix (17 Nov 2026)

- Accounts (Yogesh Patel) splitting a bill into 2 on Bills made got "permission denied for function lwb_save_tally_bills" (the `authenticated` role had no EXECUTE on live). SQL `lwb_tally_bills_grant_fix.sql`: EXECUTE to authenticated (not anon) on every version of `lwb_save_tally_bills`, `lwb_save_tally_bill`, `lwb_save_tally_invoice`, `lwb_tally_staff`, `lwb_tally_no_check`, `lwb_tally_no_problems`; then, as role authenticated with a live active Accounts login, calls the save with a PO id that does not exist and fails the file if permission is still denied (expected "Order not found", nothing written). Who may save is still checked inside (Accounts / Admin). Any future `CREATE OR REPLACE` of an RPC should keep its own GRANT line.

## Tally bill: one invoice no. per line, no invoice no. twice (17 Nov 2026)

- Mohit: Accounts typed 3 invoice nos. in one bill line ("3673,3674,3675") with one merged amount; also a number entered twice must be refused at once.
- SQL `lwb_tally_invoice_no_rules_setup.sql` (test `tests/tally-invoice-no`, PGlite, 4 tests): trigger `lwb_tally_invoice_no_guard` on `lwb_tally_invoices` refuses a line with several numbers (, ; & + | "3673 3674" "3673-3675") and a number already on another PO of the same brand (`lwb_order_company`, unknown brand = every brand) in the same financial year (April start). Only numbers new on the row are checked, so old bills still save other fields. `lwb_save_tally_bills` re-made with the same rules (old same-bill-name / 400-day check moved to the trigger). RPCs `lwb_tally_no_check(order, date, nos[])` (live check) and `lwb_tally_no_problems()` (merged lines + numbers on 2 POs), Accounts / Admin.
- `party-billing.html`: while typing, red "One bill = one invoice no." with "Split into N bills" (same bill name, amounts typed again, "was ₹" shown), "Duplicate: already exists in LXY-… (party, date)"; Save blocked. Bills made: red "N bills to fix" bar with Show these, row tags "Merged bill nos." / "Duplicate no. X". Old rows are not split by the system. Screenshots: project files `invoice-no-rules/`.

## Order updates for Salesman, Sales Head and Admin; "Mark delivered" counted on dashboards (17 Nov 2026)

- Mohit (order-to-payment audit): the salesman, Sales Head and Admin must all hear what happens to an order, delivery too. Deliveries are marked by hand by Admin / Sales Head for now (drivers and Godown Managers not trained yet), so every screen must count "Mark delivered".
- SQL `lwb_order_updates_everyone_setup.sql` (test `tests/order-updates`, PGlite, 5 tests): `lwb_sales_order_alert` now blocks only LIVE_ / GPS_ / TRACK / LOADING_ASSIGNMENT for salesmen (13 Nov GPS patch had dropped every order bell for them). New bells: ORDER_APPROVED and ORDER_DISPATCHED (loaded = out for delivery) to the salesman who took the PO + the party's field salesman; ORDER_DELIVERED / _PARTIAL / _NOT_DELIVERED (driver report) and ORDER_DELIVERED ("Mark delivered", trigger on `lwb_admin_order_marks`) to salesmen + Sales Head + Admin (not the person doing it). One bell per person / PO / kind (`lwb_order_tell`). Sales Head copy (CC_) skips ORDER_APPROVED / ORDER_DISPATCHED. Old unread salesman order bells from before 17 Nov marked read once. Daily Report functions (`lwb_daily_summary`, `_b`, `_list`, `_list_b`) patched in place to read `lwb_day_delivery_rows(d)` = driver reports + marks of that date; pending delivery leaves marked POs out.
- `supabase/functions/lwb-web-push/logic.ts` + `erp-operations-notifications.js`: same salesman rule for phone push and the bell list; bell kinds "PO approved" / "Out for delivery".
- `role-dashboard.js` Sales Head "Today's delivery" and `team-report.html` count "Mark delivered" (Accounts home and salesman My Orders already did).
- Checked with a mocked database at 1366 / 390 px: no side scroll, no JS errors. Screenshots: project files `order-updates-everyone/`.

## PO change from Billing: note on the PO, approved qty follows, Edit while waiting (17 Nov 2026)

- Mohit: the PO must say what was changed (qty less / plus per SKU, old -> new amount) and the change must show everywhere (ledger, accounts, sales, sales team); also an Edit option for a change already sent.
- SQL `lwb_bill_change_po_note_setup.sql` (tests in `tests/bill-change`, 13): after loading, an applied change also moves `approved_qty` by the same +/- (once per change, `lwb_bill_changes.ok_synced`; short at loading kept), so every approved / booked screen (My Orders, dashboards, Sales Tracking Booked, Party Buying, targets) follows. `orders.bill_changes` jsonb = approved changes (lines, old / new, by, OK by, reason) kept by a trigger on status; old changes back-filled once. Booked stock only counts POs not loaded, so stock does not move from this.
- `warehouse-orders.html`: amber "✎ Bill changed" box above the SKU table, "✎ Bill 15 -> 13" under the line qty, "✎ Bill −₹" badge next to the PO no. in the list. `my-sales.html`: same badge + changed lines on the order card (reads `orders.bill_changes` separately).
- `bill-change.js`: a WAITING change has "✎ Edit change" (review popup) / "✎ Edit it" (items popup banner): the popup opens filled with what was sent (qty, rate, SKU, reason, note); sending again replaces the waiting one. An approved change cannot be edited: make a new change on top.

## PO change from Billing now updates the PO itself (17 Nov 2026)

- Mohit: a bill change made by Accounts in Billing "± Qty / Items" was not showing in the PO. Cause: on approve (or Admin's own Save change) only `order_items` lines and the Tally bill moved; the PO header `orders.total_qty / total_amount / total_weight` (PO list, PO popup "Order Amount", reports) never changed, and after loading the PO popup / print showed approved qty, not the loaded qty that the change moves.
- SQL `lwb_bill_change_po_sync_setup.sql` (tests in `tests/bill-change`, now 13): trigger on `lwb_bill_changes.bill_applied` (written by every `lwb_bill_change_apply`) runs `lwb_bill_change_po_sync(order, qty_col)`: new line weight from `sku_master.unit_weight_kg`, line amount / weight = approved x rate / weight, PO header = billed qty (loaded after loading, approved before). Old approved changes synced once.
- `warehouse-orders.html`: a loaded / delivered PO (view only) shows loaded qty ("Loaded · OK 15" under the qty), summary "Loaded Quantity (bill)" / "Bill Amount"; PO / challan print after loading uses loaded qty.
- A change from Accounts still waits for Admin / Sales Head approval before anything moves (by design).

## Party Buying: party / SKU / category-wise buying, never bought, not in N days, stopped (17 Nov 2026)

- Mohit: see how many times and how much each party bought, party-wise / SKU-wise / category-wise, with dates; a "non-selling" filter (SKUs a party never bought, or not in N days), and regular parties that stopped an item.
- New page `party-buying.html` (Sales, Admin / Sales Head), a tab next to Sales Tracking (PAGE_TABS; not drawn in the side menu, found by Module Search). No SQL: reads `lwb_party_activity`, `sku_master` (category, brand), orders + order_items (Booked / Loaded like Sales Tracking). Default dates: last 90 days.
- Filters in one row: From, To, Count as, Category, Salesman, Party, Search, Refresh, Excel (+ brand bar). Tabs: Party-wise, SKU-wise (with "Parties Not Bought"), Category-wise, Party × SKU (times, first / last buy, days ago, usual gap), Not Buying (red never / orange not in N+ days; per party or one party's SKU list, most-sold SKUs first), Stopped Buying (party bought an SKU 3+ times, now 2× its usual gap late). Excel = every tab.
- Checked with a mocked client at 1366 / 390 px: no side scroll, no JS errors. Not yet on live data. Screenshots: project files `party-buying/`.
- Same day (Mohit): a Rajnigandha-only party is not "not buying" Coca-Cola. New "Parties" filter: Brand buyers (default) = only parties that bought the chosen brand in these dates, and each party is checked only against SKUs of the brands it buys (Not Buying, SKU-wise Parties Not Bought, KPI); All active = every active party.
- Same day (Mohit): Party Master gets "Brands this party sells" (tick Rajnigandha / Coca-Cola / both). SQL `lwb_party_brands_setup.sql` (test `tests/party-brands`, PGlite, 2 tests): `lwb_customer_master.brand_ids uuid[]` (unknown ids / repeats dropped by a trigger, empty = NULL = not set), Party Master save patched in place to write it (Admin only). `customer-master.html`: brand chips in the party popup, brand tags under the party name, list filter All brands / <brand> parties / Brand not set. `party-buying.html`: a party with brands ticked uses them (Brand buyers + which SKUs it is checked against); a party with none goes by what it bought. Excel import / export does not carry brands yet.
- Same day (Mohit): Category, Salesman and Party filters are tick-box lists (`erp-multi.js`, `LWBMulti.mount(div, {all, onChange})`: button "All" / name / "N selected", popup with search, Tick shown, Clear (All)). Nothing ticked = All. One party ticked keeps the single-party views (Party × SKU title, Not Buying SKU list); several parties = per-party rows for just those.
- Same day (Mohit): the tick lists follow the brand on top: Category shows only that brand's SKU categories; Party / Salesman show only that brand's buyers (with Parties = Brand buyers). Ticks of another brand are dropped when the brand changes.
- Same day (Mohit): Excel-style filter / sort on every column of every tab, a row of Category-style "All ▾" boxes under the table head (`erp-colfilter.js`, `LWBCol.create({onChange})`: text = search + tick values, numbers = Min / Max, dates = From / To, sort both ways). On phone (no table head) the same boxes sit in a "⚙ Filter columns" grid above the cards (opens by itself when a filter is on). "N of M rows · K column filters ×" chip clears them. Totals and Excel follow the column filters. Not Buying list column: tick an SKU = parties missing it.
- Same day (Mohit): **Give task to salesmen** from Party Buying (Party-wise, Party × SKU, Not Buying, Stopped Buying): "📋 Give task" takes the parties on screen (after all filters), tick which ones, give to each party's own salesman (Office parties to a chosen person) or to chosen people, orders to bring, due date, priority, ⭐ items to push (SKUs these parties are not buying first), note. One task per person through `lwb_task_add` (no new SQL); details list the parties with days since last order and SKUs not bought (≤2000 chars). Dashboard: tasks due today / overdue pop up once when the person opens the ERP (again when a new one arrives; kept per device per day). ⭐ lines are highlighted there and on Tasks.
- Same day (Mohit): **Inventory: items not selling**. SQL `lwb_sku_last_sale_setup.sql` (read only; test `tests/sku-last-sale`, PGlite, 2 tests): `lwb_sku_last_sale()` = last PO date per SKU name (loaded / approved / ordered qty > 0; cancelled, rejected, draft, deleted not counted), for Admin / Sales Head / Godown / Accounts. Saleable Stock shows "Last sale N d ago" / "⚠ No sale N days" / "⚠ Never sold" under each SKU in stock (orange 15+, red 30+, yellow row 30+), KPI "Not Selling 30+ Days" (tap = filter) and a card filter No sale 15 / 30 / 60 / 90+ days. Excel adds Last Sale and Days Since Sale.
- Same day (Mohit): **Average selling rate**. Rate = `order_items.rate` (zero / free lines left out); average = Σ qty×rate ÷ Σ qty. SKU-wise adds Avg Rate, Low – High and Below Avg (parties whose own average is under the SKU average); tapping an SKU opens the new **Rate Check** tab for it: each party's avg rate vs the SKU average (₹ and %, red rows = below, lowest first), Low – High, last rate; All / Below avg / Above avg; × shows every SKU. Party × SKU adds Avg Rate. No SQL.

## Party Rate Offer: offer type + dates, rate fixed on new orders (22 Nov 2026)

- SQL `lwb_party_rate_offer_dates_setup.sql` (test `tests/party-rate-offer-dates`, PGlite, 5 tests): `lwb_party_rate_offers` + `offer_type` (ONE_TIME / CONTINUOUS / DATED), `valid_from`, `valid_to`, `used_at / used_order_id / used_order_no`. Old offers = CONTINUOUS from their own date. Save / list RPCs replaced (list + `state` RUNNING / UPCOMING / EXPIRED / USED / CANCELLED; running offers always listed). `lwb_party_offer_rates(party, order)` (any login) = fixed rate per SKU today: offer item = Rate List pack (its linked SKUs) or the SKU name; newest running offer wins. BEFORE trigger `lwb_party_offer_item_lock` on `order_items`: role sales / salesman (not Admin / Sales Head) must keep the offer rate (`OFFER_RATE_FIXED`); a ONE_TIME offer is marked used by the first order that takes one of its items (runs again if that order is deleted).
- `party-rates.html`: Offer type One-time / Continuous / Date range (+ To date), lock note, list chips by type and status with counts. `order-entry.html`: offer rate fills by itself; salesman rate box is read-only (green, −/+ hidden) with "🔒 Fixed rate ₹ · RO no · till date"; Admin / Sales Head can still change it.

## Party Rate Offer: rate per case given to one party, category-wise, with (i) past rates (16 Nov 2026)

- Mohit: like making a PO, pick a party, add categories / packs with the rate per case (e.g. 2.25L 650, 150ml Tetra 265, 250ml Maaza 465, 850ml Maaza 580, 1L Kinley 165), keep it as the rate given to that party, send it on WhatsApp; an (i) per line shows what rate this party got before vs now.
- SQL `lwb_party_rate_offer_setup.sql` (test `tests/party-rate-offer`, PGlite, 4 tests): `lwb_party_rate_offers` (RO-DDMM-NN, party name / key, date, note, ACTIVE / CANCELLED) + `lwb_party_rate_offer_lines` (item = pack / category, rate). RPCs `lwb_party_rate_offer_save(p)`, `lwb_party_rate_offer_list(days, party)`, `lwb_party_rate_last(party)`, `lwb_party_rate_history(party, item)` (with change from the one before), `lwb_party_rate_offer_cancel(id, note)` (Admin or maker). Admin / Sales Head only; no direct table access. Nothing else is changed (PO rates are not filled from it yet).
- `party-rates.html` (menu Sales > Party Rate Offer): party (Party Master list), date, lines (item list = Rate List packs only, "List ₹" = Slab 3 rate; SKU Master categories were dropped 16 Nov 2026 as they showed the same pack twice), Last given column with ▲ / ▼, (i) history popup, "Last rates of this party", Save · Image · WhatsApp · New in one row; Rates given list (search, days) with view / Image / WhatsApp / Use again / Cancel. Image = canvas PNG (phone share sheet, computer Copy / Download); WhatsApp = wa.me text.
- Same day (Mohit): each line also shows Landing ₹ (excl. ROI, same formula as Rate & Scheme with today's MEPD scheme, `LWBSales.landing`) and Margin = rate − landing (red when below). Only on screen, never on the image / WhatsApp.
- Same day (Mohit): "Margin ₹" box on each line (rate − landing less ROI); typing a margin sets rate = landing + margin, rounded to the rupee. The saved-offer popup shows Category · Rate · Landing · Margin (today's landing, less ROI). Screen only.
- Same day (Mohit): "ROI ₹" box next to the date (per case, kept on this device): landing shown = landing − ROI (650 with ROI 5 = 645). Note box removed. Image / WhatsApp = party name, category and rate only (no RO no., date, note, company or footer).
- Checked with a mocked client at 1366 / 390 px: no side scroll, no JS errors. Not yet on live data. Screenshots: project files `party-rate-offer/`.

## STTS Ledger: company Sales Register + STTS checked bill by bill against the Rate List (13 Nov 2026)

- Mohit: the DMS Sales Register (CSV) and the company STTS Ledger (XLS) must be checked by invoice no. and item: is the scheme on each bill (free bottles / ₹ off per case) the Rate List scheme of that day, and did the company accept the same in STTS. Kept apart from Rate & Scheme. ROI support (on purchase, top sheet bill) and QPS are the next parts (waiting for a sample top sheet / QPS STTS file).
- SQL `lwb_stts_ledger_setup.sql` (test `tests/stts-ledger`, PGlite, 4 tests): `lwb_stts_sales` (bill + line no.; upload again = replaced), `lwb_stts_claims` (PI / SI; newest upload replaces the dates it covers, since the portal gives the whole month), `lwb_stts_uploads`, `lwb_stts_pack_links` (company pack code -> Rate List pack). RPCs `lwb_stts_data(months)` (also Rate Ledger name / fb / oms per entry), `lwb_stts_sales_upload`, `lwb_stts_claims_upload` (Admin / Sales Head / Accounts), `lwb_stts_pack_link` (Admin / Sales Head). No direct table access.
- `stts-match.js` (`LWBStts`): parse both files, group by bill + pack code (first word of the item name), free bottles expected = floor(paid cases × Rate List free bottle), given = free line (discount ≥ 85% of the line), STTS = Quantity PC × bottles. ₹ off: given = Promotion Total, STTS = Discount; a bill without ₹ off is not flagged (only big bills get it; question open to Mohit).
- `stts-ledger.html` (Accounts > STTS Ledger): one Upload button (file type found by its columns), KPIs, Problem bills / All / Item-wise / Date-wise / Month-wise / Purchase margin (PI) / Pack link / Uploads, bill popup with Copy query / WhatsApp, Excel of problem bills. The 1-11 Nov 2026 files: 83 bills STTS short (₹16,284, 2.8 given, STTS 2.5-2.7), 1 bill with no free bottles. Screenshots: project files `stts-ledger/preview/`.
- Same day: Rate List free bottle OMS = GR / bottles × free bottles (the −₹1 removed, #354); Admin can fix an old Rate Ledger entry with a reason and fix log (`lwb_rate_ledger_fix_setup.sql`, #355).

## SKU photos: suggested photos for existing SKUs, approve + save in one go (13 Nov 2026)

- Mohit: find photos for every SKU in the system, show them to him to approve, then save them automatically.
- From the SKU Master export of 13 Nov 2026 (67 SKUs), 47 have a suggested photo: `sku-photo-suggest.js` (`LWB_SKU_PHOTO_SUGGEST`, SKU name -> [file, "same" / "close"]) + `assets/sku-photos/*.jpg` (19 photos, 480 px). One photo per brand + pack type (e.g. Thums Up PET for 250 ml to 2.25 L). Sources: official packshots from coca-cola.com/in and dsgroup.com, plus BigBasket product photos (cans, Thums Up / Coke PET, Monster). The repo is public, so these files are public too.
- No photo found (take with the phone): Zero Coke / Thums Up / Sprite, Thums Up cans, Predator, Gin Tonic, Pulpy Orange, Tulsi 00 tobacco, Rajnigandha sachets (17 g, 2.2 g, 4 g), Tulsi Khajoor, Senses.
- `sku-master.html`: green bar "Photos ready for N SKUs" (Admin / Sales Head, only SKUs with no photo) > Review photos popup: grid with tick boxes ("same" ticked, "close match" not), Tick all / Save ticked (N) / Close in one row. Save uploads each file to `lwb-sku-photos` and sets `image_url`. A renamed SKU no longer matches (by exact name).
- Checked with a mocked client and the real 67 SKU names at 1366 / 390 px: no side scroll, 43 saved in the flow. Screenshots: project files `sku-photos/suggest/`.

## SKU product photo: thumbnail next to the SKU name, upload in SKU Master (13 Nov 2026)

- Mohit: every SKU gets a product photo, shown small next to the SKU name like the Flipkart Seller Hub listing. He approved the preview (project files `sku-photos/preview/`), then asked for the upload option.
- SQL `lwb_sku_photo_setup.sql` (test `tests/sku-photo`, PGlite, 5 tests): `sku_master.image_url` (https link only, max 500), public bucket `lwb-sku-photos` (1 MB, JPEG / PNG / WebP; files `<sku id>/<time>.jpg`). Upload / change / remove: active Admin and Sales Head (`lwb_sku_photo_editor()`), only into the folder of a SKU that exists (`lwb_sku_photo_path_ok`). Read is public so thumbnails load fast everywhere.
- `sku-image.js` (`LWBSkuImg.load(rows)`, `.html(name, "sm")`, `.url(name)`): square thumbnail; no photo = dashed box with the first letters; tap = big photo. Loaded by `warehouse-orders.html` and `sku-master.html`.
- `warehouse-orders.html`: Order Review / Edit PO SKU table (40 px web, 44 px phone card) and the SKU search dropdown (30 px).
- `sku-master.html`: thumbnail in the SKU Name cell, "+ Photo" / "Photo" button next to Edit (tap a "+" box too). Popup: big photo, Add / Change photo (phone camera or gallery), Remove, Close in one row. The photo is shrunk in the browser to max 640 px JPEG before upload; the old file is removed after a change.
- Not yet: thumbnails on PO list cards, My Orders, Order Entry. Checked with a mocked client at 1366 / 390 px: no side scroll; upload flow called storage upload + `sku_master.image_url` update. Not yet checked on live data. Screenshots: project files `sku-photos/built/`.

## Order History Days: per role, how long a delivered PO stays in its lists (13 Nov 2026)

- Mohit: Admin sets, per role (Salesman, Sales Head, Driver, Accounts, Godown Manager, Transport), for how many days after delivery an order and its history stay visible to that role.
- SQL `lwb_order_visibility_setup.sql` (test `tests/order-visibility`, PGlite, 4 tests): table `lwb_order_visibility(role, days)`; empty = no limit, 0 = gone once delivered; Admin never limited. Delivered time = driver report DELIVERED / PARTIAL or Admin "Delivered" mark (same as `lwb_po_delivered_orders`). RPCs `lwb_order_visibility_list()` / `lwb_order_visibility_save(rows)` (Admin), `lwb_order_visibility_mine()`, `lwb_order_hidden_ids(ids)`.
- Driver: replaces `lwb_driver_my_delivery_orders` and policy `lwb_delivery_report_driver_12h` of `lwb_loading_workflow_setup.sql` part 4: Driver days when set, else 12 hours as before. If that file is edited and re-run, copy the `lwb_driver_keep()` change there too.
- Page `order-history-days.html` (Settings card + Module Search, Admin only). `erp-order-days.js` `ERPOrderDays.filter(client, rows, key)` drops hidden POs on: PO / Sales List (`warehouse-orders.html`, list only, not the trend graph), My Orders (`my-sales.html`, reads up to days+15 back), Accounts Billing (`accounts-invoice.html`), Transport Assignment, Driver Delivery (non-driver roles). Dashboards, ledgers, outstanding, stock and reports are not filtered. Page-side only (except driver): the data is not removed.
- Checked with a mocked client at 1366 / 390 px: no side scroll, no JS errors. Screenshots: project files `order-history-days/`.

## Team Chat: round chat button on every page, personal chats + @All groups (12 Nov 2026)

- Mohit: live chat for every login (Admin, Sales Head, Salesman, Godown, Accounts, Driver, Transport), like a WhatsApp group, from a round button in the bottom-right corner of every ERP page and the phone app (Jio-style). Tag one person = a personal chat only between the two; @All groups = everyone in it sees and replies; @name highlights the message for that person. Admin sees every chat (only looks, cannot write in others' chats). Chats are never deleted by themselves; only Admin deletes (one message or a whole chat).
- SQL `lwb_team_chat_setup.sql` (test `tests/team-chat`, PGlite, 6 tests). Tables `lwb_chat_rooms` (DIRECT pair user_a < user_b, or GROUP with gkey ALL / SALES / DRIVERS / GODOWN / ACCOUNTS and member roles; Admin and Sales Head are in every group), `lwb_chat_messages` (body up to 2000, mentions uuid[]), `lwb_chat_reads` (last read id per person). RLS read = member or Admin; no direct writes. RPCs `lwb_chat_people()`, `lwb_chat_open_direct(user)`, `lwb_chat_send(room, body, mentions)` (members only; non-member tags dropped), `lwb_chat_read(room)`, `lwb_chat_rooms_list(all)` (unread, @ flag; all = Admin's "Everyone's chats"), `lwb_chat_delete(room, message)` Admin. `lwb_chat_messages` is added to Supabase Realtime.
- Phone push: a message makes ONE unread `CHAT_MSG` bell row per chat per person (ref_type CHAT, ref_id = chat id); no more rows for that chat until it is read (tagged people always get one). The bell panel hides CHAT_MSG rows. `lwb-web-push` logic opens `/dashboard.html#chat` for CHAT_MSG (needs the function redeployed; before that it opens the Dashboard).
- `team-chat.js` (loaded by `erp-shell.js` for every logged-in role). New message = card above the button for 5 seconds with a shrinking bar (stays while the mouse / finger is on it), at most 3 at once; yellow = personal or @me, green = group. The button keeps the unread count (gold when an @ is waiting). Web: small window in the corner; phone: full screen under the top bar. Sits above the Salesman quick bar / Driver menu. Until the SQL is run the button does not show.
- Checked with a mocked client whose chat RPCs ran this SQL on PGlite at 1366 / 390 px (Admin, Salesman, Driver pages): no side scroll, no JS errors. Not yet checked on live data / real phones. Screenshots: project files `team-chat-preview/built/`.

## PO / Sales List: numbered steps 1-6 with hover details, PO print count (12 Nov 2026)

- Mohit: give each step a number (1 PO List, 2 Approved, 3 Transport, 4 Loading, 5 Delivered, 6 Settled), show on hover what happened at that step, and show whether a PO was already printed / changed and printed again.
- `warehouse-orders.html`: step line = numbered circles; hover a number = when / who (order created + salesman, approved time, transport time + vehicle + driver, loading time + person, delivery report, bill / received / due from `lwb_po_journey`, loaded for the orders on screen). 6 Settled = delivered and due ≤ ₹0.5. "Out for delivery" is now the gold state of step 5; "Settlement pending" of step 6.
- SQL `lwb_po_print_log_setup.sql` (test `tests/po-print-log`, PGlite, 3 tests): table `lwb_po_prints` (order, PO / CHALLAN, time, who, fingerprint of SKU + qty + rate), `lwb_po_print_mark(order, kind)`, `lwb_po_print_info(ids)` (prints, last time / person, changed = lines differ from the last print). Admin / Sales Head / Godown Manager / Accounts. Every PO / challan print from the PO list (single, from the popup and bulk) is saved. Badge under the PO no.: "🖨 2", red "🖨 2 · changed". Prints before this SQL are not known. Until the SQL runs the badge simply does not show.
- 12 Nov 2026 (Mohit): tap the 🖨 badge (or Track > "📜 Full history") = every print and every change of that PO (who, role, when, field old -> new) from the Change History log, via `lwb_po_history(order)` (prints for the 4 roles; changes Admin only). Test now 4 tests.
- 12 Nov 2026 (Mohit): 🖨 PO and 🖨 Bill (list buttons, popup, bulk print) only after transport is assigned (transport / loading / loaded / delivered; Self Pickup once approved): `printAllowed` / `printBlocked` in `warehouse-orders.html`.
- 641-1400 px: Lines column hidden, cell padding 6 px, so the table (with the PO / Bill buttons) has no side scroll at 1280. Checked with a mocked database at 1280 / 1366 / 1920 / 390 px. Screenshots: project files `po-status-tabs/steps/`.

## PO List "🖨 Bill": printer opens on the same page (12 Nov 2026)

- Mohit: the Bill button on the PO list moved to Tax Invoice Print and opened another tab; wanted the printer to open right there.
- `warehouse-orders.html` `taxBillPrint(id)`: loads `tax-invoice.html?direct=1&order=<id>` in a hidden iframe. Direct mode (`tax-invoice.html`, only inside a frame) opens the bill, Save & Print at once (same save / invoice no. rules), then tells the PO list (`postMessage {lwbTaxBill: done|edit|closed}`, same origin only). Rate / GST / party missing or a save error = the editor shows on the PO list as a full popup; Close or print removes it. Tax Invoice Print page itself is unchanged.
- Checked with a mocked database at 1366 / 390 px: good bill = print called, no page change; rate 0 = popup with "Enter the rate". Real printer dialog not checked here. Screenshots: project files `po-status-tabs/bill-print/`.

## PO / Sales List: 6 main tabs + "where is the order" steps (11 Nov 2026)

- Mohit: too many stage tabs on the PO list; wanted a compact page with Draft · PO List · Cancelled · Transport assigned · Delivery, an All view for every role, and each order showing the step it has reached.
- 12 Nov 2026: page opens on PO List > Pending approval (Mohit).
- `warehouse-orders.html` only (no SQL). Main tabs: Draft · PO List (pending + approved, no transport) · Transport Assigned (transport / loading / loaded) · Delivered · Cancelled · All. The old stages are small chips under their main tab (PO List: Pending approval, Full load, Merge, Self pickup; Transport Assigned: Transport assigned, Loading, Loaded / Billed; All: Urgent / High). Approval late / Delivery late stay at the right of the same row, only when the count is above 0. Default tab = PO List. All is open to every role that has this page (Admin, Sales Head, Godown Manager, Accounts); salesmen still use My Sales.
- Step line per PO: PO Created → Approved → Transport → Loading → Out for delivery → Delivered (green done, gold = now, red = cancelled). Computer: dots + "now" text in the Status column (no side scroll at 1280 / 1366); phone: full labelled line in the card. Phone tabs = 3 per row.
- Checked with a mocked database at 1366 / 390 px: no side scroll, no JS errors. Screenshots: project files `po-status-tabs/built/`.

## Company documents: KYC, licences, GST returns, renewal reminders, share link (11 Nov 2026)

- Mohit: one list of the company's documents (GSTR-1 / 3B, PAN, Aadhaar, GST certificate, licences), licence renewal reminders, and sending Aadhaar / PAN / GST certificate to a market party straight from there. He approved the preview (project files `documents-vault/`).
- SQL `lwb_company_docs_setup.sql` (test `tests/company-docs`, PGlite, 6 tests). `lwb_company_docs` (grp COMPANY / OWNER / LICENSE / GST / BANK / OTHER, name, no., whose, issue / expiry, remind_days, remind_roles, gst_type + gst_period + filed_on, fees, CA / contact, shareable, admin_only; Remove = removed_at), `lwb_company_doc_packs` (KYC Pack ...), `lwb_company_doc_shares` (32-hex token, files = watermarked copies, party, mobile, valid till 1 / 7 / 30 days, opened count, stop), `lwb_company_doc_reminders`. RPCs `lwb_cdoc_list / save / remove / pack_save / share_create / share_revoke / remind_now`; `lwb_cdoc_share_open(token)` is service role only.
- Files: `lwb_documents` entity COMPANY (FILE = originals, SHARE = watermarked copies). `lwb_documents_setup.sql` now allows COMPANY for admin / accounts (+ ticked `documents.html`) and checks `lwb_cdoc_file_ok(id)` in the storage policies and RPCs, so an "Only Admin" document's files are Admin only.
- Reminders: `lwb_cdoc_remind_internal()` 9:00 IST (pg_cron `lwb_company_doc_reminder`): DOC_RENEWAL at the chosen days before expiry, on the day, then every 7 days; DOC_GST_DUE for last month's GSTR-1 (11th) / GSTR-3B (20th) not saved as Filed: 3 days, 1 day before, on the day, then every 2 days. Bell + phone alert (route documents.html). WhatsApp Business API is still not live, so no automatic WhatsApp to staff.
- `documents.html` (menu Accounts > Documents, Admin / Accounts): KPIs, group tabs, list (phone = cards), Renew, add / edit popup with ERPDocs files, renewal list, GST tracker (FY grid, tap a month), recent shares (Stop). Share popup: packs, party from Party Master (mobile filled), valid 1 / 7 / 30 days, watermark "FOR <PARTY> ONLY · date" drawn in the browser (photos: canvas; PDF: pdf-lib 1.17.1 from cdnjs), then WhatsApp (wa.me with the link), Copy link, Email, or Send files (phone share sheet).
- `share.html` + Edge Function `supabase/functions/lwb-doc-share` (verify_jwt off; token only): party opens without login, 15-minute signed links, Open / Download. First open sends DOC_SHARE_OPENED to the sender.
- Aadhaar numbers on a photo can not be hidden automatically: save the masked Aadhaar from UIDAI.
- Checked with a mocked database at 1440 / 390 px: no side scroll, no JS errors; watermark on a photo checked in the browser, PDF watermark code checked with pdf-lib in Node. Not yet on live data.

## Tax invoice print in the Tally layout, off until Admin turns it on (11 Nov 2026)

- Mohit: when Accounts is away someone else makes the Tally bill and a mistake there cannot be changed; the ERP must print the same bill as the Tally print, without the sales invoice no., hidden until Admin turns it on. This is the new approval for an ERP tax invoice print (see the Tally rule below).
- SQL `lwb_tax_bill_print_setup.sql` (test `tests/tax-bill-print`, PGlite, 5 tests). `lwb_tax_bill_settings` (one row: enabled, until_date = today only / NULL = till off, roles accounts / manager / warehouse, seller jsonb = header, bank, UPI, jurisdiction, declaration; contact, e-mail, A/c no., IFSC, UPI start empty, Admin fills them) and `lwb_tax_bills` (one per PO: lines / addresses as printed, total, saves). RPC only: `lwb_tax_bill_access()`, `lwb_tax_bill_access_set(on, until, roles, seller)` Admin, `lwb_tax_bill_orders(days)`, `lwb_tax_bill_data(order)` (qty = loaded, else approved; HSN / GST / cess from SKU Master; party from Party Master by customer_id or name), `lwb_tax_bill_save(order, date, data, total)`. Admin can always use it.
- `tax-invoice.html` (menu Accounts > Tax Invoice Print; side menu for Admin, search only for others): PO list, editor (date, copy, rate incl. / without GST, billed / shipped to, editable lines) with a live A5 preview; Save / Save & Print. Taxable = amount / (1 + GST%) per HSN + rate, CGST / SGST half each, IGST when the party state code differs, round off to the rupee, amount in words (lakh / crore), Scan and Pay UPI QR with the amount (qrcode-generator from cdnjs). Bills to make (party-billing) shows "🧾 Tax bill" on each PO while it is on for the user.

## Trips: Porter / one-time vehicle rent, many parties in one trip = one rent (7 Nov 2026)

- Mohit: (1) a Porter / one-day vehicle is paid at once and Sales knows the rent; at driver assignment the vehicle is Own / Transport / Porter, and for Porter the rent, paid how and paid by are OPTIONAL then; if left empty a popup must ask later (after 1-2 hours / day close). (2) 2-3 parties' POs in one vehicle at a time = one trip, one rent (hired vehicles too). Per party vehicle: trip rent = highest verified party rate (Mohit picked this on the card).
- SQL `lwb_trip_rent_setup.sql` (after the three hired files; test `tests/trip-rent`, PGlite, 5 tests; old `tests/hired-vehicle-rent` still passes with it). Table `lwb_vehicle_trips` (T-DDMM-NN, vehicle, kind OWN / TRANSPORT / PORTER, driver, owner, rent, pay_mode CASH / ONLINE / ACCOUNTS, paid_by, acc_entry_id, status OPEN / CANCELLED). `dispatch_assignments.trip_id`, `lwb_hired_charges.trip_id`, `lwb_hired_pending.trip_id`; auto index replaced by `..._auto3_uidx` (day rule only for POs with no trip) + `..._trip_uidx` (one line per trip).
- Trigger `trg_lwb_hired_assignment_trip` now also on `trip_id`: a PO with a trip -> `lwb_trip_sync(trip)` = one auto TRIP line for the trip (trip rate / first route / highest verified party rate; unverified parties wait in Trip rent to set with trip_id; verify re-counts the same line). Trip with no PO left -> CANCELLED and its auto line cancelled. Old POs without trip keep one line per day. `lwb_hired_post_pending`, `lwb_hired_auto_fill`, `lwb_hired_ledger` (+ `trip_no`) re-made.
- RPCs: `lwb_trip_open(p)` (Admin / Sales Head / Transport; kind blank = from Vehicle Master, not in it = PORTER; trip_id = join, join=true = today's open trip of the vehicle with no PO loaded, order_id = keep its trip, new=true), `lwb_trip_find(vehicle, skip_order)`, `lwb_trip_of_orders(ids)`, `lwb_trip_rent_due()` (my Porter trips with no rent; due = 2 h old / older day / after 7 pm IST), `lwb_trip_rent_set(trip, p)`, Accounts: `lwb_trip_rent_list(from,to)`, `lwb_trip_rent_book(trip, p)` (Cash Out head Vehicle rent via `lwb_acc_add_entry`, party "owner · vehicle"), `lwb_trip_rent_cancel(trip, note)`.
- UI: new `trip-rent.js` (LWBTrip). Transport Allocation: Own / Transport / Porter buttons + optional Porter box; tick POs -> "🚚 One trip" (one popup, same driver / vehicle / trip for all); "Same trip T-.. with .." tick when the vehicle already has today's unloaded trip; trip no. under the status; phone list hides Date / Salesman / Qty / Amount / Weight (no side scroll). PO Approval & Driver (warehouse-orders) joins today's trip of the same vehicle by itself. erp-shell.js loads the "Porter rent to fill" popup for admin / manager / transport (Later = 1 hour, check every 10 min). Accounts Dashboard -> Vehicles -> "Porter rent" chip (To pay / Rent not filled / Booked, Book popup, No rent, Excel); hired ledger lines say "Trip T-.. · parties".
- Not done: the staff's cash handover is not reduced by "Cash now · paid by X" (Book makes a normal Cash Out from the office cash book). Checked with a mocked database at 390 / 1366 px: no side scroll, no JS errors. Not yet on live data. Screenshots: project files `trip-rent-plan/built/`.

## Approvals: one Admin dashboard for every permission (7 Nov 2026)

- Mohit: the "Market order — please check once" popup kept coming again and again. Wanted one small dashboard where every kind of permission is its own card with its pending count, tap = the list, approve right there, and the count on the main Dashboard.
- New `approvals.html` + `approvals.js` (LWBApprovals), menu item "Approvals" (Admin / Sales Head). No SQL: every list uses an RPC / table that already exists; a list the login can not read is left out.
- Cards (full names, Mohit 7 Nov 2026): Low rate approval (`lwb_rate_waiting` / `lwb_rate_approve`), Market check (unread ORDER_RATE_CHECK bells; "✓ Checked OK" / "✓ All checked" mark them read), New PO (pending orders, not the ones waiting for rate OK; opens the PO review), PO change (`lwb_bill_change_list` / `lwb_bill_change_decide`), Trip rent (`lwb_hired_rate_list` WAITING / `lwb_hired_rate_verify`, rate editable), Bank check (`lwb_acc_dashboard` pending, chips per bank with count + ₹, `lwb_acc_verify_line`), Stock move (`lwb_stx_moves` / `lwb_stx_decide`, full qty), Driver return (opens Returns), Sales return (opens page), New party (PARTY_CREATED bells).
- `erp-operations-notifications.js`: the Market order popup is removed; the bell row opens Approvals #market.
- `dashboard.html` (Admin / Sales Head, Mohit's change same day): no strip on the page, only "Waiting approval N" (red number) next to the Admin view dropdown; tap = `approvals.html`.
- Side menu (same day): Keyboard Shortcuts left out of the side menu (top bar keyboard button + Module Search open it). "Find a page" works like Module Search: searches keywords too, first match picked, ↑ / ↓ move, Enter opens, Esc clears.
- Filters (same day): Brand (companies of the PO's SKU lines, `LWBBrand.orderBrands`; stock move = its SKU; bank / trip rent / new party are not brand-wise and always show) and By (person who brought / entered it: All Sales Heads, All Salesmen from `lwb_sales_team`, or one person). Kept per device (`localStorage lwbApprFilter`); card counts follow. There is no "Sales Head team" link in the data yet, so team = role groups.
- Checked with a mocked database at 1366 / 390 px: no side scroll, no JS errors. Not yet checked on live data. Screenshots: project files `admin-approvals/`.

## Edit / Delete an old purchase bill (6 Nov 2026)

- Mohit: no way to change or remove an old purchase bill (the "Edit" on Purchase List was only the vehicle check; now labelled "Check").
- SQL `lwb_purchase_bill_edit_delete_setup.sql` (test `tests/purchase-bill-edit`, PGlite, 4 tests). Admin only. `lwb_purchase_bill_preview(bill)` (lines, stock now / after, check, photos, `can` / `why`), `lwb_purchase_bill_delete(bill, reason)`, `lwb_purchase_bill_edit(bill, reason, header, items)`, `lwb_purchase_bill_log_list(days)`. Table `lwb_purchase_bill_log` keeps the old bill, lines and stock rows.
- Stock: the bill's `lwb_inventory_movements` rows (found by a link column such as inward_id / reference_id / ref_id / source_id, an FK, a line-id column, else PURCHASE / INWARD rows with reference_no = invoice no. and SKU on the bill; carton-fix rows are copies so they match too) are deleted. None found and live stock does not read `lwb_goods_inward_items` = refused, nothing changed. The SQL result row says which link was found on live.
- Delete also: vehicle-check stock moves CANCELLED, check / claim deleted, photos hidden (`removed_at`), open photo tasks CANCELLED, PURCHASE_BILL bells removed, the COMPANY_IN pallet / sheet entry of the bill removed, other FK children removed.
- Edit: old invoice no. renamed for the moment, corrected bill posted through `lwb_post_goods_inward(_mrp)` (same GST / stock rules), check / claim, stock moves, photos, tasks, bells, other FK children, time in / out, godown manager moved to the new bill id; damage lines of a removed SKU dropped; old bill + its stock rows removed. One transaction.
- UI: Purchase List row (Admin) "✏️ Bill" -> `goods-inward.html?edit=<id>` (form filled, note on top, damage box / pallets / godown pick hidden, duplicate check ignores this bill, "Save changes" asks the reason). "🗑" -> popup with stock − per SKU and stock after, minus-stock / claim / photo warnings, reason, Delete bill. Screenshots: project files `purchase-bill-edit-delete/`.
- Not checked on live data: the real link column of `lwb_inventory_movements` (see the SQL result after merge).

## Inventory: Opening + In − Out = Closing, Stock Out fix, stock check (6 Nov 2026)

- Mohit (Rajnigandha screenshot): Stock In / Stock Out / opening did not add up; Stock Out showed 0 POs loaded.
- Causes found in `inventory.html`: Stock Out counted only status loaded / invoiced / delivered with a Loading & Dispatch time (dispatched, closed, completed, Admin-marked POs without a transport row were missed); the page never showed opening / closing, so the saleable number could not be checked; live stock (`lwb_live_stock_base`, created by hand, not in the repo) may not take loaded qty out at all.
- SQL `lwb_inventory_ledger_setup.sql` (read only, test `tests/inventory-ledger`, PGlite, 5 tests): `lwb_inventory_ledger(from, to)` (admin / manager / warehouse / accounts) returns per SKU opening (system on the morning of From = now − changes since), opening entries in the dates, purchase in, returns, other approved moves, out (loaded qty × pack; vehicle loaded time, else Admin LOADED mark; every status except cancelled / rejected), book closing, system stock at end of To; plus `out_lines` and `link` (does live stock follow loading: view reads order_items, trigger, or stock rows with an order / negative dispatch rows).
- Page: Saleable Stock tab = SKU | Opening | + In | ± Return / Other | − Stock Out | = Closing | Status; red "System …" line and an orange banner when system ≠ book (plus = loaded POs not taken out of godown stock). Phone: one card per SKU. Falls back to the old view (with the wider status list) until the SQL runs.
- Booked / Free (Mohit 6 Nov): `booked_pcs` = POs given but not loaded (any status except cancelled / rejected / after loading; drafts are their own table so never count), qty = approved else ordered − loaded. Columns Booked and Free (= Closing − Booked); Saleable Stock card shows Closing and Booked.
- Next if the banner shows: make live stock take loaded qty out (only loads after the SKU's Opening entry), after Mohit confirms.

## Goods Inward: vehicle / driver popup, brand rule, Transport Master SQL (6 Nov 2026)

- Mohit: after the supplier is chosen a popup must open for all vehicle details; Driver Name, Driver Mobile and Godown Manager required for COCA-COLA, optional for RAJNIGANDHA (no driver / Godown Manager step there). The page said "Transport Master not connected. Run transport-master-setup.sql", but that file never existed in the repo. Page must be compact (everything visible together).
- `goods-inward.html`: header row = Supplier, Invoice No., Invoice Date, Received Date, "🚚 Details" button; one summary line under it (vehicle · transport · LR · driver · godown · pallets / sheets · note · Edit). Popup (`#tdModal`) holds Vehicle, LR, Transport (+ Save New), Driver Name, Driver Mobile, Godown Manager (moved out of the damage box), Pallets, Sheets, Remarks; opens by itself after a supplier pick, Done checks the required fields, Esc / ✕ close. Rule `tdStrict()`: supplier company name contains RAJNI = all optional, any other brand (or no company) = required. A typed mobile must still be valid. Rajnigandha bill with no Godown Manager: no "vehicle arrived" call. Supplier search shows Loading / load error / empty master / brand filter messages instead of "No matching item found". Live stock failing no longer blocks the page.
- SQL `lwb_transport_master_setup.sql` (RUN ONCE, safe again; test `tests/transport-master`, PGlite, 3 tests): `lwb_transport_master` (name cleaned, unique ignoring case, is_active), RLS read = active login, add / change = Admin / Sales Head, grants. Without it the page still saves the typed transport name on the bill (+ Save New stays off).
- Not checked: whether the live `lwb_post_goods_inward` refuses an empty driver name / mobile (its source is not in the repo). If a Rajnigandha bill with no driver is refused, that function needs the driver check relaxed.
- 20 Nov 2026 (Mohit): it did refuse ("Enter Driver Name (1 to 100 characters)"). `lwb_goods_inward_driver_optional.sql` patches every live function's `IF … THEN RAISE EXCEPTION '…Driver Name / Mobile…'` in place with a guard (check runs only when a value is typed, marker `/*lwb:driver-optional*/`), drops NOT NULL on `lwb_goods_inward.driver_name / driver_mobile` and rebuilds their CHECKs as "blank or old rule"; stops with an error if any unguarded check is left. Brand rule (Coca-Cola required) stays on the page. Test `tests/goods-inward-driver-optional` (PGlite, 3 tests).
- Checked with a mocked database at 1366 / 390 px: no side scroll, no JS errors. Screenshots: project files `goods-inward-popup/`.
- Same day, Mohit: bill copy box too long -> one line beside "Damage / Leakage?": "Bill 📄 📷 · Damage photos 🖼 📷" (`ERPDocs.panel({compact:true})`, short slot name `s`; other pages unchanged). Damage options shortened. Phone stat tiles 3 per row.
- Godown Manager (WAREHOUSE) may enter the purchase bill when no Admin / Sales Head is there: menu + page open for warehouse, tag "GODOWN MANAGER — GOODS INWARD", no Godown Manager pick, no "Check later" (default "No"), no arrived popup / photo task (he adds photos himself). SQL `lwb_goods_inward_godown_setup.sql` widens the first `IN ('admin','manager')` check of the live `lwb_post_goods_inward` and `lwb_post_goods_inward_mrp` in place (its result must show "yes" twice); `lwb_purchase_mrp_billing_setup.sql` source also allows warehouse now; transport master add allows warehouse. Not checked: whether warehouse can read Supplier / SKU Master and insert into the Goods Inward tables if the base function is SECURITY INVOKER (result column `runs_as`). Screenshots: `goods-inward-popup/round2/`.
## Stock shown in the selling unit: IC / CS, not PCS (6 Nov 2026)

- Mohit: Inventory and other pages showed stock in PCS. Rajnigandha sells in IC (inner carton), Coca-Cola in CS (case); every quantity must show in that unit, loose pieces after a "+".
- Stock is still kept in PCS (no SQL, no data change). `brand-filter.js`: `LWBBrand.short(unit)` ("IC" / "CS"), `pack(pcs, perUnit, unit)` ("264 IC + 5 pcs", "4 CS", "7 pcs"), `packNum`, `packSum(list)` (totals per unit, "13,176 IC · 106 CS", IC and CS never added together), `units(client)` (SKU name -> unit: SKU's own pack_unit, else its company's). `pcs_per_case` = PCS per IC for Rajnigandha SKUs.
- Pages: Inventory (KPIs, Saleable Stock with pack under the SKU, Stock In / Out / Movements, Excel has Unit + IC / CS + Loose PCS; phone hides a few columns so nothing scrolls sideways), Stock Transfer (status, KPIs, new entry label + available, approvals, ledger, Excel), Night Audit, Opening Stock, Purchase List (bill qty, SKU lines, totals, Excel), Purchase Claims (lines, totals, mail text; the 20-case norm still counts IC + CS), purchase damage popup, Goods Inward total, Godown Report damage, Driver Returns, Driver Delivery (loaded SKU lines, return form labels). Stock Transfer daily report and past audits are database totals, labelled "IC / CS". Tally Check unchanged.
- Checked with a mocked database at 1366 / 390 px: no side scroll, no JS errors. Screenshots: project files `stock-selling-unit/`.

## Advance with 0 bills: same shop under another name (6 Nov 2026)

- Mohit: Billing & Outstanding "Advance with us" showed RG. SHIV TOBECO (PARVAT PATIYA) ₹20,000, AMBALAL ₹2, CHAMUDA ₹2 with 0 bills after the 3 Nov bank statement. Cause: the ₹20,000 was booked on the old Party Master / Tally name "RG. SHIV TOBECO (PARVAT PATIYA)", which is not linked to the main party "SHIV TOBECO (PARVAT PATIYA)" (opening ₹53,820), so it sits as advance there. The ₹2 = payment a little more than the bill.
- `party-pay.js`: `LWBPartyPay.lookalike(info, name)` / `core(name)` (RG, M/S, SHREE ... words dropped) finds the other main party with bills / opening. `party-billing.html`: advance popup has a "Check" column, Outstanding rows a ⚠ line ("Same shop as X?" / "Paid ₹2 extra (round off)"). `bank-statement.html`: Party payment on a party with no bill while a same-name party has bills asks "book on X?" first. `customer-master.html`: RG is a skip word, so Find Duplicates pairs RG. names with the main party (Merge moves the payment and adds the Tally link).
- No SQL. Live data not changed. Checked with a mocked database at 1366 / 390 px: no side scroll, no JS errors. Screenshots: project files `advance-check/`.

## Godown damage report for purchase vehicles (6 Nov 2026)

- Mohit: when a purchase vehicle reaches the godown, the Godown Manager must get a popup "vehicle arrived" and report damage / leakage with SKU, quantity, type and photos; after Submit the report goes to Admin and Sales Head.
- SQL `lwb_purchase_damage_report_setup.sql` (after purchase claim / register + stock transfer; test `tests/purchase-damage`, PGlite, 6 tests). `erp_notifications.ref_type / ref_id` (link to a non-order record). Mohit: only the Godown Manager he picks gets it. Goods Inward has a required "Godown Manager" select (`lwb_godown_managers()`, last pick remembered in localStorage `lwbGiGodown`); after save it calls `lwb_purchase_arrived(bill, manager)` (Admin / Sales Head) -> PURCHASE_ARRIVED to that person only (`lwb_goods_inward.godown_user_id`; called again with another person moves it and closes the old popup; none = all Godown Managers; already checked = nothing). The photo task also goes only to that person. `lwb_purchase_damage_report(inward, date, note, items)` (Admin / Sales Head / Godown Manager; not more than billed per SKU) saves through `lwb_save_purchase_check`, sends PURCHASE_DAMAGE / PURCHASE_CHECK_OK to Admin + MANAGER, marks the arrived bells read. Vehicle Time In / Time Out (`lwb_goods_inward.time_in / time_out`, `lwb_purchase_vehicle_time`, Admin / Sales Head / Godown Manager; out after in, not future) entered in the check popup (Time In defaults to the popup time, "Now" buttons); shown in the report, Purchase List vehicle cell ("In 10:20 · Out 11:40 (1h 20m)"), Excel (Time In, Time Out, Minutes in godown) and the Admin bell. A check saved anywhere also closes the arrived bells (`trg_lwb_pdr_arrived_done`).
- Stock: deferred trigger `trg_lwb_pdr_stock` on `lwb_purchase_checks` keeps APPROVED `lwb_stock_moves` (kind TRANSFER, source MANUAL, `inward_id`) equal to the check lines: Damage -> DAMAGE, Leakage -> LEAKAGE, Shortage -> LOSS (out of saleable, not held). A changed check cancels the old lines and books new ones; a deleted check cancels them. Old checks are not back-filled. Return to company / destroy stays in Stock Transfer.
- `purchase-damage.js` (LWBPurchaseDamage): `arrivals` popup (bell, any page; Report damage / All OK / Later 15 min, localStorage `lwbPurchaseSnooze`), `form` (All OK, or lines SKU · type · cases · PCS + photos + note), `view` (read-only report with photos, Change / Claims). Purchase List Verify / Edit, `?bill=` and `?report=` use it (the old wide inline table is gone). Bell: PURCHASE_ARRIVED opens `purchase-register.html?bill=`, PURCHASE_DAMAGE / _CHECK_OK `?report=`.
- Checked with a mocked database at 390 / 1366 px: no side scroll, no JS errors. Not yet checked on live data. Screenshots: project files `purchase-damage-report/`.

## Drill down everywhere: list → party → bill → items (5 Nov 2026)

- Mohit: tapping Outstanding gave the party list, but tapping a party did nothing. Every list row must open its detail, as deep as it goes (party → its bills → what is in the bill).
- `erp-list.js` (now loaded on every page by `erp-shell.js`): new `LWBDrill` — `order(row|id)` = PO / bill popup with SKU lines (ordered / approved / loaded / rate / amount; "Bill details" + "Open PO →"), `party(row|name)` = bills due of the main party (from `LWBPartyPay.load`, party-pay.js loaded on demand; tap a bill = its items, "Ledger →"); no bill due or no Billing access = the party's recent POs. No SQL.
- ERPList popups: a row with no own `onRow` opens `LWBDrill` by itself when it has `order_id` / `order_no`+`id` (PO) or `party` / `customer_name` (party); `drill:false` turns it off. A popup opened from a row has "‹ Back" + a trail ("To collect › PARTY"); Esc = one step back. New options `links:[{t,go}]` (footer buttons) and `load(ui)` (`ui.title()`, `ui.sub()`).
- Page rows: `data-drill-order="<id>"` (+ `data-drill-no`, `data-drill-bill`) or `data-drill-party="<name>"` on any element opens the same popup (click / Enter). Used on Billing & Outstanding (bill rows under a party, PO no. on Bills to make, Payments rows + split chips), Party Ledger (entry + bill rows), Money Overview (bill / PO rows), Daily Report (top outstanding, driver bill history), Accounts Dashboard (Party outstanding rows), My Orders cards. Accounts Dashboard count popups open the money line itself.
- Checked with a mocked database at 390 / 1366 px: no side scroll, no new JS errors. Not yet checked on live data. Screenshots: project files `drill-down/`.
## Every drop-down searches like the SKU box (5 Nov 2026)

- Mohit: the SKU box in New PO lets you type and the list narrows; every drop-down on the website (party, vehicle, employee, supplier, head, bank ...) must work the same way.
- New `erp-select.js` (LWBSelect), loaded by `erp-shell.js` on every ERP page (cashbook.html loads it directly). No page code changed: the page keeps its own `<select>`; a click / tap, or a letter typed on it, opens a search box right on top of it with the list under it. Every typed word must be in the name (anywhere); names that start with it come first. ↑ ↓ move, Enter picks and goes to the next field, Esc / outside tap closes. The pick sets `select.value` and fires input + change, so onchange code runs as before.
- Only single drop-downs with 6+ options (short ones like Active / Inactive stay native). Opt out: `data-nosearch` on the select or a block around it. Inputs that already search (SKU datalist, New PO party picker, Goods Inward supplier) are unchanged.
- Checked with a mocked database at 1366 / 390 px (Party Ledger party pick, keyboard pick), loaded on all ERP pages with no new JS errors, no side scroll. Screenshots: project files `search-dropdown/`.

## Hired vehicles: rent per party, Manager sets, Admin verifies (5 Nov 2026)

- Mohit: a third-party vehicle (e.g. Porter) taking an order to a party is paid per party. The first trip to a new party: Manager enters the rent, Admin verifies; after that every trip to that party adds by itself. Rate is per vehicle + party; 2 parties in one day = 2 lines.
- SQL `lwb_hired_party_rate_setup.sql` (after the two hired files; tests in `tests/hired-vehicle-rent`, 6 tests). Rent type `PARTY`. `lwb_hired_party_rates` (vehicle + party_key, rate, WAITING / VERIFIED / SENT_BACK, set_by, verified_by), `lwb_hired_pending` (trip days to a party with no verified rate, NEED_RATE / DONE / CANCELLED). `lwb_hired_charges.party_key`; the auto trip index is now one per vehicle + day + party (`lwb_hired_charges_auto2_uidx`). Party = `orders.customer_name` (upper, trimmed).
- RPCs: `lwb_hired_rate_list()` (Admin / Manager), `lwb_hired_rate_set(vehicle, party, rate, note)` (Manager → WAITING + bell HIRED_RATE_VERIFY to Admins; Admin → VERIFIED; Manager cannot change a verified rate), `lwb_hired_rate_verify(rate_id, ok, rate, note)` (Admin; OK posts all waiting days as auto lines; send back needs a note, bell HIRED_RATE_SENT_BACK to the setter). Ledger shows waiting days as grey "⏳" lines (₹0, not in balance).
- UI: Vehicle Master → "Trip rent to set" tab (Rate needed / Waiting for Admin / Verified party rates), "Per party" in the rent box. Accounts → Hired vehicle rent: "⏳ n waiting rate" tag, + Trip uses a verified party select.
- Checked with a mocked database at 390 / 1366 px as Manager and Admin: no side scroll, no JS errors. Screenshots: project files `hired-vehicle-ledger/party-rate/`.

## Hired vehicles: trip added by itself on Transport Assignment (5 Nov 2026)

- Mohit: when an order is assigned to a hired vehicle, its trip should come into the rent ledger by itself.
- SQL `lwb_hired_auto_trip_setup.sql` (after `lwb_hired_vehicle_rent_setup.sql`; tests in `tests/hired-vehicle-rent`, 5 tests). `lwb_hired_charges.auto` + one auto TRIP per vehicle per day. Trigger `trg_lwb_hired_assignment_trip` on `dispatch_assignments` (insert / vehicle_no / assigned_at): per trip / per route hired vehicles only, from the start date, not for cancelled orders; one trip a day (trip rate, or the first route's rate), more orders that day join the line (`order_nos`); a day with a hand trip only gets the order added. Order moved to another vehicle: taken off the old line, which is cancelled when empty (and revived if an order comes back). A day Accounts cancelled stays cancelled. Errors never stop the assignment (WARNING only).
- `lwb_hired_auto_fill(vehicle)`: Vehicle Master calls it after saving a per trip / route rent setup (assignments from the start date, up to 62 days back). `lwb_hired_ledger` lines carry `auto`; the ledger shows "· Auto".
- Checked with a mocked database at 390 / 1366 px: no side scroll, no JS errors. Screenshots: project files `hired-vehicle-ledger/auto-trip/`.

## Hired vehicles on fixed rent + rent ledger (5 Nov 2026)

- Mohit: outside pickups / Bolero work for us all the time on a fixed rent (per month, per route or per trip) and need a ledger of what we owe. Not staff, so not in Employee Master: they stay in Vehicle Master with Ownership "Hired · fixed rent" (saved as TRANSPORTER + a rent setup). One ledger per vehicle.
- SQL `lwb_hired_vehicle_rent_setup.sql` (test `tests/hired-vehicle-rent`, PGlite, 4 tests). Head "Vehicle rent" (OUT). Tables (RPC only): `lwb_hired_vehicles` (rent_type MONTHLY / TRIP / ROUTE, monthly_rent, trip_rate, start_date, opening_balance, cut_expenses, active), `lwb_hired_routes` (name + rate per vehicle), `lwb_hired_charges` (MONTH / TRIP / EXTRA, amount, cancel kept).
- Balance = opening + charges − Cash Out on the vehicle with head Vehicle rent − (if cut_expenses) every other Cash Out on that vehicle from the start date. `lwb_hired_post_months()` adds each month's rent on the 1st (first month for the days from the start date; a cancelled month is not added again); the Accounts page calls it once on open.
- RPCs: `lwb_hired_save(vehicle, p)` (Admin / Manager; `{active:false}` = not hired any more, ledger kept), `lwb_hired_setups()`, `lwb_hired_list(from, to)`, `lwb_hired_ledger(vehicle, from, to)`, `lwb_hired_dispatch_days(vehicle, from, to)` (Transport Assignment days of the vehicle with trips already added), `lwb_hired_add(p)` (TRIP: trips × trip / route rate + extra; EXTRA: + or − with remark), `lwb_hired_cancel(id, note)`. Readers: Accounts / Admin / Manager.
- UI: `fleet-master.html` vehicle popup: Ownership "Hired · fixed rent" (Admin / Manager) opens "How rent is counted" (Monthly fixed / Per trip / Per route + routes, start date, old balance, cut tick); list shows a Hired tag with the rate. `accounts-dashboard.html` Vehicles tab: "Own vehicle expenses | Hired vehicle rent" chips; hired cards (rent / paid / cut / to pay), Ledger popup (Date, Particulars, Amount, Balance, Cancel per rent line, Excel), "+ Trip" / "+ Extra" popup (tap a Transport Assignment day), Pay = Add entry Cash Out with the vehicle and head Vehicle rent.
- Checked with a mocked database (this SQL on PGlite) at 390 / 1366 px: no side scroll, no JS errors; trip, extra and a new hired vehicle saved from the pages. Not yet checked on live data. Screenshots: project files `hired-vehicle-ledger/live/`.

## Admin marks a PO Loaded / Delivered by hand, temporary (5 Nov 2026)

- Mohit: goods are delivered but the driver / Godown Manager often do not press Loaded / Delivered in the app, so the PO is stuck and Accounts cannot finish the bill. For now Admin may mark it.
- SQL `lwb_admin_mark_load_deliver_setup.sql` (test `tests/admin-mark-order`, PGlite, 7 tests). Table `lwb_admin_order_marks` (order, LOADED / DELIVERED, date, old status, note, who; RPC only). `lwb_admin_mark_order(order, loaded, delivered, date, note)` Admin only: Loaded = approved .. loading -> 'loaded', loaded qty = approved qty on lines with none, transport row gets loading start / end of that date (noon IST for a past day), godown loading bells read. Delivered = loaded / invoiced / dispatched -> 'delivered' (an unloaded PO is loaded first); refused when a driver report says Delivered / Partial; if the live status check refuses 'delivered' the PO stays loaded and the mark still counts. Date today or up to 90 days back, not before the PO date. Accounts get a TALLY_BILL_PENDING bell when no Tally bill yet. `lwb_admin_order_marks(ids | NULL = 90 days)`; `lwb_po_delivered_orders` also counts the Delivered mark.
- UI: `warehouse-orders.html` review popup and Track popup: dashed strip under the journey with "✓ Mark Loaded" / "✓ Mark Delivered" (Admin, by stage) and the log line ("Admin X marked Delivered on DD/MM/YYYY · note") for everyone. Small popup: Date + Note. `party-billing.html` Bills to make: marked POs always listed (old delivered ones too) with a "Delivered · by Admin" / "Loaded · by Admin" tag.
- Sales Head too (7 Nov 2026, Mohit): `lwb_can_mark_po()` = Admin, or an active Sales Head (MANAGER) unless Admin unticked **Manage Users > Pages > Dashboard rights > "Mark PO Loaded / Delivered"** (`warehouse-orders.html#mark` in `lwb_user_page_access.hidden`; ON by default). `lwb_admin_mark_order` uses it, so one PO and the selected-POs bulk Mark Loaded / Delivered work for him. `lwb_admin_order_marks.marked_by_role` (ADMIN / MANAGER) is returned by `lwb_admin_order_marks()` (function dropped + made again, shape changed); log line / Bills to make tag / Accounts bell say "Sales Head" or "Admin". Self pickup flow not touched.
- Checked with a mocked database at 1366 / 390 px: no side scroll, no JS errors. Screenshots: project files `admin-mark-delivered/`.

## PO image for WhatsApp, no order no. (5 Nov 2026)

- Mohit: Salesman, Sales Head and Admin need a "Share" on every created PO that gives a clean image for a WhatsApp group. Same card as before but the ORDER NO. row is removed and the colours are blue / white.
- New `po-share.js` (LWBPoShare): `draw()` makes the card (Date, Customer, Transport, SKU / Qty / Rate / Amount, Total qty + pallets, Total amount, Weight); `open(client, orderId)` loads `orders` + `order_items` (approved qty if set, else ordered) and shows a popup with preview + Share (phone share sheet) / Copy image / Download.
- Buttons: `my-sales.html#orders` card ("Share", not on cancelled), `warehouse-orders.html` list row and the Order Review popup footer (`#sharePoBtn`, next to Print PO; not on cancelled). `order-entry.html` image now uses the same card (no order no.), and its WhatsApp text no longer shows the order no. No SQL.
- Same day, Mohit: no "Share" button / popup; only a small image icon. One tap = `LWBPoShare.quick()`: computer copies the PNG to the clipboard, phone (coarse pointer / Android / iPhone) downloads it; copy refused -> download. Icon (`LWBPoShare.ICON`) on PO list rows, Order Review popup (`#sharePoBtn`) and My Orders cards. `show()` popup is kept but not used.
- Checked with a mocked database at 390 / 1366 px: no side scroll, no JS errors. Screenshots: project files `po-share-image/`.

## English only on every page (5 Nov 2026)

- Mohit: no Hindi word anywhere on the website / app; simple English only. Rule for all new work too.
- Hindi script text replaced (party payment popup, party due box + PO confirm, Billing & Outstanding brand pick). Hinglish words replaced: upad -> advance (Staff ledger, Employee Master, Accounts reset), udhari -> credit (Company / Brand, dashboards), kasar -> Discount (Cashbook), "Khud bharunga" -> "Manual (I will enter rates)" (PO rate slab), "Chhota Hathi" -> "Mini truck" (vehicle type list), "Shuru" -> "Start" (PO Maker). Data keys (UPAD, kasar, month_upad) are unchanged.
- Server error "Upad already taken" is shown as "Advance already taken" by the Accounts page (SQL not re-run on purpose). `lwb_english_labels_setup.sql` renames the head "Driver bhatta / food" to "Driver allowance / food".
- Kept: Indian business words that are normal English here (Godown, Challan, Paise, Lakh), people / party / company names, hidden search keywords in the menu.

## Return goods into stock + party credit limit on PO (5 Nov 2026)

- Same day, Mohit: Damage, Leakage and Breakage are one return option ("Damage / Leakage / Breakage (OLN)", claim). Driver return entry (driver-delivery.html) offers only that + Gasless + Low fill (saved as DAMAGE; old LEAKAGE / BREAKAGE rows show the same label). Receive popup places: Saleable | Damage / Leakage / Breakage (OLN) -> DAMAGE | Gasless | Expiry; `lwb_return_default_bucket` sends Leakage / Breakage to DAMAGE. Stock Transfer categories are unchanged.

- Mohit picked these from the full site review (project files `site-review-modules/review.md`).
- Returns: `lwb_return_stock_setup.sql` (test `tests/return-stock`, 4 PGlite tests). Godown "Receive goods → stock" on an approved driver return opens a popup: each SKU line goes to Saleable / Damage / Leakage / Breakage / Gasless / Expiry (default = driver's reason, Low fill = Damage). `lwb_receive_return_goods2(return, [{item_id, bucket}], note)` writes APPROVED `lwb_stock_moves` rows (kind RETURN_IN, from_bucket PARTY, source RETURN, order_id, return_item_id; unique per line), so `lwb_live_stock` / Stock Transfer / category ledger change at once. SKU not in SKU Master = skipped and written in the receive note. Old `lwb_receive_return_goods` now calls it with defaults. `lwb_return_receive_lines(return)` for the popup. Returns received before this are not back-filled. **If `lwb_driver_payment_setup.sql` is run again, run this file after it.**
- Credit: `lwb_party_credit_limit_setup.sql` (test `tests/party-credit`, 4 tests). `lwb_customer_master.credit_limit` (₹, blank = none, checked per brand; Party Master field, `lwb_party_master_save` patched in place). `lwb_party_credit(party, company)` = bills due (`lwb_tally_bill_rows`) + opening − advance of that brand, oldest unpaid bill days, credit days (party+brand, else party, else brand market days), over_limit / over_days; field salesman only his parties. `lwb_order_credit(order)`. `party-credit.js` (LWBCredit). New PO: red box under the party (one line per brand when All brands), confirm on Submit when over; a field salesman's Rajnigandha slip PO over credit is saved pending (no slip) for Sales Head approval. PO / Sales review popup shows the same box for open POs. Not blocked on the server.
- Checked with a mocked database at 390 / 1366 px: no side scroll, no JS errors. Not yet checked on live data. Screenshots: project files `return-stock-credit/`.

## Phone / app: forms in popups, photo buttons gold, keyboard Next (4 Nov 2026)

- Mohit: in the app no page should show an add form with the list under it; the form opens in a popup, less scrolling, Next on the keyboard goes to the next field, photo buttons stand out. No SQL.
- List first + "+ New ..." popup (`master-popup.js` mount): Vehicle / Employee Master (`fleet-master.html`; Excel opens from an "Excel" button in the list row; Edit opens the popup; closes after a good save; phone cards), Opening Stock (list + "+ Enter" per SKU without opening = popup with that SKU picked), Payment Collection, Goods in Transit, Party Ledger Opening Balance ("+ Opening" next to Refresh; `#openingPanel` opens it), Sales Bill PDFs ("⬆ Upload PDF").
- New `LWBMasterPopup.sheet({card, close, title})`: a page's own show / hide form card becomes a popup (opens when the page un-hides the card, ✕ / Esc / outside tap press the page's Close). Used by Complaint Box, Tasks, Godown Report, Market Report (Sales Head / Admin only; salesman keeps the form on the page).
- master-popup phone cards: "#" column hidden; a last column named Action or Review is the button row. Popup forms `.fm-grid` two columns, sticky Save row.
- `erp-shell.css`: on phone / touch, camera buttons (erp-docs 📷 Camera, Accounts 📷 Take photo, Driver Take Photo, Market photo tiles) are gold with a glow; plain photo file inputs get a gold button.
- `erp-keys.js`: sets `enterkeyhint` on focus (Next, Done on the last field, Search in a list search) unless the page set its own.
- Checked with a mocked database at 390 / 1366 px on all 55 pages: no side scroll, no new JS errors. Not yet checked on live data. Screenshots: project files `app-compact-popups/`.

## Party money brand-wise: Rajnigandha and Coca-Cola never mixed (4 Nov 2026)

- Mohit: one party buys both brands; their outstanding is separate and must stay separate. A payment must say which brand (like a PO), and every screen needs All / Rajnigandha / Coca-Cola. Step 1 (money) done here; Step 2 (brand filter on every other report / stock page) is next.
- SQL `lwb_brand_money_setup.sql` (test `tests/brand-money`, PGlite, 5 tests). Brand of a PO = `lwb_order_company(order)` (company of its SKU lines; NULL if mixed). `lwb_tally_payments.company_id` (party payments) and `lwb_party_opening_balances.company_id` (+ unique index party + brand; old one-per-party index dropped). Old rows got the brand by themselves when the party bought only one brand; two-brand parties' old money / opening stay "No brand" until Admin / Accounts picks it.
- `lwb_party_receive(.., p_company_id)` and `lwb_party_adjust(p_party, p_allocs, p_company_id)` (old signatures dropped): money goes only to that brand's bills, rest = that brand's advance (`lwb_party_apply_b`, `lwb_party_receipt_free_b`). No brand sent: party's only brand, else saved as "No brand", not split (bank statement). New Tally bill auto-adjust uses only its brand's advance. `lwb_party_receipt_brand(receipt, company)` gives old money a brand (refused while split to the other brand's PO). `lwb_set_party_opening_balance(.., p_company_id)` (old 4-arg dropped); brand needed for a two-brand party; amount 0 + NULL brand removes an old no-brand row. `lwb_party_openings()`, `lwb_party_ledger_b()` (ledger + company_id). `lwb_party_billing` now also returns company_id per bill / receipt, `advance_b`, `openings_b`, `companies`. Bank statement assign is patched in place (pg_get_functiondef) to pass `p->>'company_id'`.
- **Do not re-run** `lwb_party_group_billing_setup.sql` / `lwb_party_ledger_setup.sql` without this file after them: they would bring back the old 5-arg receive / 4-arg opening (ambiguous calls) and the one-per-party opening index.
- UI: `party-pay.js` popup has brand cards (बाकी per brand), required when 2+ brands; bills / summary / advance of that brand only; button "Save RAJNIGANDHA payment". `party-billing.html`: brand chips (LWBBrand, same saved choice); All = one column per brand + total to look at, "बिना brand" note; a brand = old columns for that brand; Payments tab shows brand tag or "Brand चुनें" select. `party-ledger.html`: brand chips, brand tag per row (All), opening panel with Brand + list of openings with Edit. `bank-statement.html`: Party payment asks the brand (single + bulk).
- Checked with a mocked database at 1366 / 390 px: no side scroll, no JS errors. Not yet checked on live data.

## Brand Data Reset: Rajnigandha fresh start (4 Nov 2026)

- Mohit asked: remove everything done in Rajnigandha till today (payments, purchase / stock, POs, bills, outstanding) so opening outstanding, payments and stock can be entered fresh.
- Page `brand-reset.html` (Admin only; Settings card "Brand Data Reset", Module Search; not in the side menu). Pick brand -> table of what goes (POs + linked, PO payments, party payments, opening balances, purchase bills, stock, payments to company) -> type the brand name -> "Delete <brand> data" -> steps run with a progress bar -> "Download backup" (JSON) + links to Opening Stock, Party opening balance, Billing & Outstanding, Company / Brand.
- SQL `lwb_brand_reset_setup.sql` (test `tests/brand-reset`, 5 PGlite tests). Creates only tables / functions; deletes nothing by itself. `lwb_brand_reset_preview(company)`, `lwb_brand_reset_start(company, typed_name)` (freezes order / inward / party lists in `lwb_brand_resets`), `lwb_brand_reset_step(reset_id)` (40 POs or 40 purchase bills or one stock table per call, all or nothing per call; call again to continue), `lwb_brand_reset_backup(reset_id, after)`. Every removed row is copied to `lwb_brand_reset_rows` first.
- Scope: POs having an SKU of the brand (walker like Admin Delete PO: foreign keys + any order_id column); party payments (no PO) + opening balances only of parties whose every PO is of that brand; Goods Inward bills with that brand's SKUs; `lwb_inventory_movements`, `lwb_stock_moves`, `lwb_stock_audit_lines`, `lwb_stock_transit` rows of its SKUs; `lwb_company_payments` of the company; cheque details / bank checks of removed payments. Kept: SKU Master, rate lists, parties, other brands, Accounts Dashboard cash / bank entries, party payments / opening of parties that also buy another brand (listed as a warning). A PO or purchase bill with two brands stops the reset (listed).

## Keyboard first on every page (4 Nov 2026)

- Mohit: 95% of the work must be done with Tab / Enter / arrows, not the mouse (Tally style). New `erp-keys.js`, loaded by `erp-shell.js` on every ERP page (cashbook.html loads it directly). It runs last (window, bubble) and does nothing when the page already handled the key (`preventDefault`); `data-keys="off"` on an element leaves its keys to the page.
- Enter = next field (skips read-only), Shift+Enter = previous, Ctrl+Enter in a textarea = next. Last field: the Save / Submit button gets the cursor (a real `<form>` still submits). A clear Save button of a block between two blocks is stopped on first. After a page's own name picker takes the Enter (value filled in), the cursor goes on to the next field.
- Search box over a list: Enter / ↓ goes into the first row. ↑ ↓ move between rows (same column), Enter / Space opens. Clickable rows / cards that are not buttons (`onclick`, pointer cursor) get `tabindex=0`. ← → between buttons in one row (Today / 7 Days, tabs).
- Shortcuts: `/` or Ctrl+K page search, Alt+M Module Search, Alt+N "+ New", Ctrl+S / Alt+S Save, Alt+1..9 tab, Alt+H Dashboard, `?` / F1 shortcut list (Hindi). A popup that opens puts the cursor in its first field, Tab stays inside, closing it returns the cursor. On a computer the page search has the cursor on load; a one-time tip says "? दबाएँ".
- `esc-close.js` exposes `LWBEsc.info()` (top popup + kind). Small fixes: order-entry empty last line + Enter goes to Submit; Enter handlers in accounts-invoice, party-billing, dashboard search now `preventDefault`; PO Maker header no longer makes a 6 px side scroll.
- Test: `tests/erp-keys` (Playwright on a small fixture page). Checked 57 pages with a mocked database at 1366 / 390 px: no new JS errors, no side scroll. Not yet checked on live data.

## Admin dashboard: every number opens its list (4 Nov 2026)

- Mohit: on a dashboard, tapping any number must open the full list behind it (e.g. which POs make the ₹50 L profit). Keyboard too.
- `admin-business.js` (Business Overview): all 8 KPI cards, every P&L row, every brand row + Total, every expense head and every Top SKU row carry `data-bzd`; tap or Tab + Enter opens an `erp-list.js` popup. Sales / Gross profit = PO-wise (tap a PO = its SKU lines with rate, landing, cost, profit, "Open PO →"); Purchase = Goods Inward bills (tap = SKUs); Expenses / a head = Accounts money-out lines; Net profit = GP of each PO + each expense (total = net); Outstanding = party-wise due (brand-wise when a brand is chosen); Stock value = SKU × landing; Cash + Bank = cash in hand + each bank; brand row = SKU-wise sales / GP / purchase / stock. A chart day opens that day's POs. Landing / GP columns are hidden when "See profit" is off.
- Expenses list follows NOT_EXPENSE from the order-to-payment audit (Contra / Asset purchase / GST not counted).
- `erp-list.js` (all list popups): ↓ from search goes to the rows, ↑ / ↓ move, Enter opens a row; negative money shows −₹; phone cards in two columns, no "#" line.
- Checked with a mocked database at 1366 px and 390 px: no side scroll, no JS errors. Not yet checked on live data.

## Order → payment audit fixes (4 Nov 2026)

- Admin Business Overview: Expenses / Net profit no longer count Supplier payment, Contra (bank transfer), Asset purchase or GST / Tax paid (`NOT_EXPENSE` in `admin-business.js`). Contra is also left out of money in / out on the Accounts home (`role-dashboard.js` accTotals) and of "All money in / out" and expense-by-head on the Accounts Dashboard (bank-wise rows keep it).
- Dashboard Outstanding now = bills due + party opening balance − advance (same as Billing & Outstanding); opening balance counts as 60+ days.
- Business Overview sales / profit use loaded qty once the PO is loaded (approved before that).
- `lwb_order_payment_audit_fixes.sql`: `lwb_office_receive_driver_payment` limits the money to what is still due (Tally bill − credit + debit notes − office money; no Tally bill: loaded value − office money). `lwb_head_cancel_order` refuses a PO with a Tally bill until a credit note squares it and no money is taken on it. Tests: `tests/order-payment-audit`.
- Open question to Mohit: Billing page "due" subtracts driver-reported money before the office receives it; Outstanding (`lwb_party_bills`) only after verify.

## PO entry on the phone: order setup popup after the party (4 Nov 2026)

- Mohit: on the phone, picking the party opens one popup ("Order for PARTY"): Brand chips, Transport (Delivery / Self pickup / Direct vehicle), Priority, Qty in (Case / Pallet), then "Start order →" which focuses the first SKU.
- The real controls (#brandPick, #tpGroup, #prioGroup) are moved into #setupDlg and back on close, so all old handlers stay. On ≤640 px the form shows only the party plus a summary line ("All brands · Delivery · High · Case ✎ Change") that reopens the popup. Desktop unchanged, no popup there.
- Not opened when editing a PO or opening a draft (pickParty(party, true)); a draft shows the summary line.
- Checked with a mocked database at 412 / 360 / 1366 px: no side scroll, no JS errors. Not yet checked on live data.

## PO entry on the phone: one line per SKU, Next key adds the next line (4 Nov 2026)

- Mohit: salesman order punching was slow on the phone. order-entry.html at ≤640 px now shows each SKU as one line: SKU | Qty (or Pallet) | Rate | ✕, under one small "SKU · Qty · Rate ₹" header (`.m-head`). No amount per line on the phone; the bottom bar shows total ₹ · cases · kg. Desktop table unchanged.
- Keyboard: SKU, Pallet, Qty and Rate have `enterkeyhint="next"`. Enter / Next walks SKU → Qty → Rate → next line; on the last line, a SKU with a quantity gets a new empty line (`lineEnter`). Picking a SKU from the list jumps to Qty (`lineSkuPicked`); Rate text is selected on focus.
- Phone Submit label is "Submit Order" (desktop keeps "Submit to Warehouse Manager").
- Checked with a mocked database at 412 / 360 / 1366 px (Case, Pallet, Direct vehicle CS / PALLET): 44 px lines, no side scroll, no JS errors. Not yet checked on live data.

## Rajnigandha: no own menu items; Rate List brand tabs; slip prints from PO / Sales (4 Nov 2026)

- Settings > "Rate List" (rates.html, was "Rate & Scheme") has brand tabs on top: Coca-Cola (rates.html) | Rajnigandha (rajni-rates.html, Admin only). "Rajnigandha Rate List" left the side menu (nm, par rates.html).
- "Rajnigandha Slips" (quick-slip.html) left the side menu for every role (nm, par PO / Sales); the page still opens from notifications, search, the PO save screen and the banner below.
- warehouse-orders.html: Print (list row and "Print PO" in the popup) on a PO whose every line is a quick-slip brand and that has a slip prints the thermal slip (quick-slip.html?order=..&print=1 in a hidden frame; Android opens the page). Other POs print the A5 PO as before.
- Admin / Sales Head see an amber "Rajnigandha: N waiting for Admin rate OK · M waiting for driver & vehicle" bar above the PO stage tabs (lwb_rate_waiting + lwb_quick_slip_list); it opens quick-slip.html.

## Returns and Inventory page tabs; Fixed Assets and Users popups (4 Nov 2026)

- Side menu: one "Returns" item (Driver Returns). Sales Return and Credit Note are hidden from the menu (still in search / Manage Users) and open as tabs on top of the Returns pages.
- One "Inventory" item. Goods in Transit, Stock Transfer, Night Audit and Opening are tabs on top of Inventory (`PAGE_TABS` + `pageTabs()` in erp-shell.js; a tab shows only if the login may open that page). `par` lights the parent menu item.
- Fixed Assets: list first, "+ New Asset" opens the form in a popup (master-popup.js). Edit opens the same popup; it closes after a good save.
- Manage Users: "+ New User" opens the create-login form in a popup (stays open after Create so the login details can be copied).
- Tally Bill / Tally Check were already hidden from the menu, no change.

## One "Purchase" menu item; Supplier and SKU Master list + popup (4 Nov 2026)

- Mohit: same as PO / Sales for Purchase, and the other masters list-first with the form in a popup. No SQL.
- Menu: "Purchase Entry (Goods Inward)" is `nm` for admin / manager with `par:"purchase-register.html"`; the list item is now "Purchase" (it already had "+ New Purchase"). Goods Inward has a "📋 Purchase List" link.
- New `master-popup.js` (`LWBMasterPopup.mount({panel, bar, newLabel, onNew, canNew, cancelAfter, cards, mainCol})`): moves a page's form section into a popup (✕ / Esc / backdrop / Cancel), adds "+ New …" to the list header, `#new` opens it, and on a phone turns the list table into cards (labels from the table head). Two-column form and sticky Save row on the phone.
- Supplier Master and SKU Master use it (Edit opens the popup, a good save closes it). SKU Master: Bulk add and Excel are buttons in the list row (one open at a time). Customer / Party Master keeps its own popup from the earlier change.
- Checked with a mocked database at 1366 px and 390 px: no side scroll. Not yet checked on live data.
- Still to do from `page-merge/merge-plan.md`: Fixed Assets / Users popups, Returns / Tally / Inventory merges.

## PO Filled %, one "PO / Sales" menu item, Party Master popup (4 Nov 2026)

- Mohit: show how much of a salesman's order was really loaded (order 100, loaded 90 = "90% filled"), merge New + List pages so the menu is shorter, and Party Master = list with "+ New Party" in a popup. No SQL.
- `warehouse-orders.html` (now titled **PO / Sales**): Qty cell of a Loaded / Billed or Delivered PO shows a "N% filled" badge (sum `order_items.loaded_qty` ÷ sum `ordered_qty`; green 100%, amber 90–99%, red below 90%; no badge when nothing loaded was saved, e.g. old POs). Filter **All fill / Full 100% / Short (<100%) / Below 90%** (only loaded / delivered POs pass). Excel has Loaded and Filled % columns. "+ New PO" (Admin / Sales Head) next to ⟳ Refresh.
- Menu: "PO / Sales Order" (`order-entry.html`) is `nm` for admin / manager / sales (not drawn in the side menu; still in Module Search, Manage Users and the phone bottom bar "New Order") and has `par` so "PO / Sales" is lit while it is open. Both list items are named "PO / Sales". `order-entry.html` link "📋 PO List".
- `customer-master.html`: the list is first; add / edit open in a popup (`#pmModal`, Esc / ✕ / Cancel close it, closes after a good save). Bulk add, Excel and Duplicates are buttons in the list's button row (one panel open at a time). `customer-master.html#new` opens the popup (PO entry "+ New Party" link). Phone: one compact card per party, no side scroll.
- Checked with a mocked database at 1366 px and 390 px: no side scroll. Not yet checked on live data.
- Planned next (Mohit agreed the plan, `page-merge/merge-plan.md` in project files): Purchase Entry + Purchase List, other masters as popups, Returns / Tally / Inventory merges.

## Accounts: own work in front, other pages view only, company payment entered once (4 Nov 2026)

- Mohit: Accounts (e.g. YOGESH PATEL) saw data it does not use. Its work is cash in / cash out, matching entries (bank), which order went where, and returns. Other pages it still needs to see, but not change; no money entry should be needed twice.
- Menu (`erp-shell.js`): items carry `vo:"accounts"` (Rajnigandha Slips, Purchase List, Sales Bill PDFs, Sheet & Pallet Ledger, Inventory, Stock Transfer / Damage, Night Stock Audit, Company / Brand, Fixed Assets). For Accounts they move to a "View only" group at the bottom. `ERPShell.viewOnly(role,page)` tells a page to hide its entry / edit buttons: sheet-pallet (no New Entry tab, no return letter save), sales-bill-scans (upload / edit Admin only now), fixed-assets (no edit), companies (no party udhari edit; Pay company shows bills + payments and a link to pay from the Accounts Dashboard). Purchase List, Stock Transfer, Night Stock Audit, Inventory and Rajnigandha Slips were already view only for Accounts. UI only: the RPC permissions are unchanged.
- Same day, Mohit: PO / Sales List, Driver Delivery / POD, Driver Collections, Daily Summary, Billing & Outstanding, Rajnigandha Slips and Sales Bill PDFs are not in the Accounts side menu (`nm:"accounts"`); they stay allowed and are found by Module Search / Dashboard search ("More") and the dashboard cards. Accounts bottom bar: Home, Cash, Bank, Returns.
- One entry for a company payment: SQL `lwb_accounts_company_pay_setup.sql` (test `tests/accounts-dashboard/company-pay.test.mjs`). `lwb_company_payments.acc_entry_id`; `lwb_acc_add_entry5(p)` = entry4 + `p.company_id` (only Cash Out, head Supplier payment) also saves the company payment (RTGS -> BANK). Cancelling the money entry cancels it (trigger); `lwb_company_pay_cancel` refuses a linked payment. Accounts Dashboard Add entry shows "Company paid" when head = Supplier payment; `?new=IN|OUT[&company=<id>]` opens Add entry. Admin's own form on Company / Brand still saves without cash / bank, as before.
- Accounts home (`role-dashboard.js` accounts): one row Cash In / Cash Out / Bank match / Returns; KPIs Cash in hand, Cash In, Cash Out, With drivers, Bank to match (`lwb_bank_stmt_open_count()`); cards Orders where are they (on vehicle, delivered / part / not delivered today), Returns (to approve, approved today, credit note to make), Outstanding (age + top 5); right side Pending Work, Night cash, Cheques (only when due), Brand-wise (view). Removed: Bills to make KPI and table (still in Pending Work), full outstanding list, "+ Give task" for Accounts.
- Checked with a mocked database at 1366 px and 390 px: no side scroll. Not yet checked on live data.

## Billing: bill names stay on the bill, PO item changes through Admin (3 Nov 2026)

- Mohit: a Tally bill name typed by Accounts (often a spelling variant) must not make a party; keep it under the main party as bill name + invoice no. + amount. One PO can have many bills (already allowed). Any change of PO items (qty + / −, rate, wrong SKU sent, SKU added / removed) by Accounts goes to Admin with a popup of the value difference; collection follows the approved value. Ideas shown as 4 options; Mohit picked D (name + invoice + amount only, no item split per bill) plus an "Items" button on each PO.
- SQL `lwb_bill_change_setup.sql` (test `tests/bill-change`, PGlite, 9 tests). `lwb_save_tally_bills` no longer inserts `lwb_tally_party_map` rows (bill name only in `lwb_tally_invoices.bills`; a name linked by hand to another main party is still refused). Table `lwb_bill_changes` (WAITING / APPROVED / SENT_BACK / REPLACED, one WAITING per PO, lines with sku_old / sku, qty_old / qty, rate_old / rate, kind QTY / RATE / SKU / ADD / REMOVE, old / new value, diff, bill_no). RPCs: `lwb_bill_change_items(order)`, `lwb_bill_change_request(order, items, reason, note, bill_no)` (full new line list; a line left out = removed; Accounts -> WAITING + BILL_CHANGE_APPROVAL bell to Admins; Admin -> applied at once), `lwb_bill_change_decide(id, approve, reply)` (Admin; refuses if the PO lines changed after the request, STALE), `lwb_bill_change_list(days)`. Applying changes `loaded_qty` after loading (else `approved_qty`), rate and sku_name; new SKU = new order_items row; the Tally bill amount and the chosen bill line move by the difference (refused if it would go to 0 or below). Bells BILL_CHANGE_APPROVED / BILL_CHANGE_SENT_BACK to the requester.
- Stock on PO change (6 Nov 2026): `lwb_bill_change_stock_setup.sql` (tests in `tests/bill-change`). After loading / delivery an approved change moves godown stock: fewer cases to party / removed -> back to Saleable, more / added -> out of Saleable, SKU replaced -> old back + new out, rate only -> none. `lwb_bill_change_apply` calls `lwb_bill_change_stock_before/after` (if present): APPROVED `lwb_stock_moves` rows kind + source BILL_CHANGE, PARTY <-> SALEABLE, order_id, bill_change_id; only the part the base stock view did not already move by itself (no double count). `lwb_bill_changes.stock_applied` lists it; popup shows "On approve, godown stock" chips. Fix: Send to Admin / Save change did nothing after the confirm (e.currentTarget null after await) — now shows an OK popup.
- `bill-change.js` (LWBBillChange.open / review). `party-billing.html`: "ⓘ Items / Edit" on every Bills to make card and "ⓘ Items" on every To collect bill row; "⏳ Waiting Admin ±₹" tag; new tab "PO changes" (count of waiting; Admin "Check & approve"). Bell opens `party-billing.html?tab=chg&change=<order>`. Bill name list also offers names used before on that main party. Phone: card footer in one row.
- Checked with a mocked client whose RPCs ran this SQL on PGlite at 1366 px and 390 px: no side scroll. Not yet checked on live data. Old auto links already in `lwb_tally_party_map` are left as they are.

## Esc closes any popup, every page (3 Nov 2026)

- Mohit: on any page, Esc must close the open popup, like Back (top one first, one per press).
- New `esc-close.js` (`LWBEsc`), loaded by `erp-shell.js` on every ERP page (cashbook.html loads it directly). No SQL.
- On Esc it finds the top open popup (big fixed backdrops, role=dialog boxes, non-modal `<dialog>`, `<details>` menus, positioned dropdown lists by class like list / menu / results / options / panel). Page code that already handles Esc runs first; if the page did nothing, it presses the popup's ✕ / Close / Cancel button, else taps the backdrop, else hides it. Modal `<dialog>` and the side menu are left to the browser / shell.
- `event.lwbPopup` is set when a popup is open; `order-entry.html` Esc = Save Draft now skips itself then, so Esc only closes the popup.
- Checked with a mocked database (1366 px and 390 px) on 6 pages + popup on popup + Sales Order draft; idle pages show no false popup.

## PO / Sales Order drafts (3 Nov 2026)

- Mohit: when goods are being given / bill made but the party has not confirmed, no PO should be made. Keep it as a Draft (Esc = save draft), open and edit it later, then submit it as a PO.
- SQL `lwb_po_draft_setup.sql` (test `tests/po-draft`, PGlite, 5 tests): table `lwb_po_drafts` (party, sales person, transport, line count, qty / amount / weight, form JSON in `data`; saver / editor names stamped by trigger). RLS: the saver + active Admin / Sales Head read / change / delete; Admin, Sales Head, Salesman can add. A draft is not an order: no PO no., no stock / approval / bell / Tally.
- `order-entry.html`: "📝 Save Draft (Esc)" next to Submit (phone: "📝 Draft"); Esc saves unless a popup, party list or menu is open (then Esc only closes it). Saving again updates the same draft (`?draft=<id>`). "📝 Drafts n" in the header opens the list (Open / 🗑). `?draft=<id>` fills the form (party, brand, transport, vehicle, pickup, priority, slab, SKU lines with rate). After Submit makes the PO, the draft is deleted. Not shown while modifying an existing order.
- `warehouse-orders.html`: "📝 Draft" tab before Pending Review (Admin / Sales Head; hidden until the SQL is run). Click a row / ✏️ Open goes to `order-entry.html?draft=<id>`; 🗑 deletes. Search and Sales person / Transport filters apply. "All" does not count drafts.
- Checked with a mocked database at 1366 px and 390 px: no side scroll. Not yet checked on live data.

## Dashboard top bar in one line (2 Nov 2026)

- Mohit: search, My Tasks, Give task and Post banner were big blocks pushing the Business Overview down. Now one line on `dashboard.html` (all roles): search box + "📋 My Tasks" (count badge, red when one is overdue) + "+ Give task" + "+ Post banner". The task list opens only when "My Tasks" is pressed (closed on every page load); the banner form still opens below on "+ Post banner". Phone: search on top, the 3 buttons in one row. No SQL.
- Brand pick on the role dashboard (Admin / Sales Head) is now a dropdown (`#rdBrand`, All brands / each company) right next to the "Admin view" dropdown in the page head, instead of the chips row (`brandPick()` in role-dashboard.js; same `lwbBrand` saved choice). Other pages keep their chips.

## Admin Business Overview on the Dashboard (2 Nov 2026)

- Mohit asked for a full business view on the Admin dashboard (sales / purchase register, SKU-wise, profit & loss, expenses, charts). 3 mockups were shown; Mohit picked design A. No SQL.
- New `admin-business.js` (`LWBBizDash`), mounted by `role-dashboard.js` admin view in `<section id="bzDash">` (styles `bz-` in `role-dashboard.css`). It replaces the old Admin KPI row and 7-day chart; Order Flow, Salesman today, Pending Work and the old Brand-wise (targets / to pay company) stay below. Alerts now show in its "Needs attention" card.
- Range Today / 7 Days / 30 Days / This Month (default), kept per browser `localStorage lwbBizRange`; follows the Brand chips.
- 8 KPIs: Sales, Purchase, Gross Profit, Expenses, Net Profit, Outstanding, Stock Value, Cash + Bank. Then Sales · Purchase · Gross profit line chart (at least 7 days), Profit & Loss, Brand-wise (sales, qty IC / cs, purchase, gross, margin, to collect, stock value), Expenses donut, Top 8 SKUs (qty, sales, margin bar, stock days), Needs attention.
- Sources: order_items qty × rate by order_date (cancelled / rejected out); landing = Rate & Scheme pack (`landingOf`, same as Today's Profit) else Rajnigandha Rate List landing (`lwb_price_limits_get`); lines without landing are left out of profit and counted in a note. Purchase = `lwb_goods_inward(_items)` total_amount by received_date. Expenses = `lwb_acc_dashboard` OUT lines without "Supplier payment" (company-wide, also when a brand is chosen). Stock = `lwb_po_stock` godown cases × landing. Cash + Bank = closing cash + active bank balances. Gross Profit card on Today opens the order-wise profit popup.
- Checked with a mocked database at 1366 px and 390 px: no side scroll. Not yet checked on live data.
## Purchase menu, Purchase List, Godown photo task, Sales Bill PDFs, duplicate invoice popup (2 Nov 2026)

- Mohit asked: a Purchase list like the PO list, easy to find in the menu; when Goods Inward says Damage / Leakage or Check later, the Godown Manager must get a task to upload photos of that vehicle; a register of the scanned sales bill PDFs uploaded every night, searchable by invoice no.; a popup as soon as a duplicate purchase invoice no. is typed.
- SQL: `lwb_purchase_register_setup.sql` (after `lwb_purchase_claim_setup.sql`, `lwb_documents_setup.sql`, `lwb_task_management_setup.sql`; **if lwb_purchase_claim_setup.sql is run again, run this file again after it**). Test: `tests/purchase-register` (PGlite, 6 tests).
- Menu: new group **Purchase** under Sales: Purchase Entry (Goods Inward), Purchase List (`purchase-register.html`, now admin / manager / warehouse / accounts), Purchase Claims, Sales Bill PDFs (`sales-bill-scans.html`). Removed from Inventory.
- Purchase List: tabs with counts (All / Check pending / Photo pending / Damage-Claim / Verified OK / No bill copy), supplier filter, Today / 7 / 30 Days / Month + dates, Excel, count cards open the list. Invoice no. click shows SKU lines. Godown Manager: Verify + photos, no amounts. Accounts: view only. Phone: one card per bill. `?bill=<id>` opens that bill's Verify (used by the task).
- Vehicle check: `lwb_save_purchase_check` is now SECURITY DEFINER and allows WAREHOUSE while claim is NONE / PENDING. Accounts / warehouse can read `lwb_purchase_checks`.
- Photo task: `lwb_tasks.ref_type / ref_id` ('PURCHASE_BILL', inward id). `lwb_purchase_photo_task(inward, assignees?)` (Admin / Sales Head) gives one task to every active WAREHOUSE login when the bill is not checked (CHECK) or has damage without a DAMAGE photo (PHOTO, urgent); nothing if an open task exists. Goods Inward calls it after save unless "No damage"; Purchase List calls it after a damage check and has a "📷 Task" button. Triggers on `lwb_purchase_checks` and `lwb_documents` (DAMAGE) close the tasks by themselves (`lwb_purchase_task_sync`) and send TASK_DONE to the giver. tasks.html shows "📷 Open bill: check + photos".
- Duplicate invoice: `lwb_purchase_invoice_find(text)` matches ignoring case, spaces, / and -. Goods Inward checks while typing; same supplier = popup + Save blocked (checked again on Save); other supplier = note only.
- Sales Bill PDFs: table `lwb_sales_bill_scans` + private bucket `lwb-sales-bills` (30 MB, PDF / JPG / PNG, path `<bill date>/<uid32>-...`). Upload / edit / remove Admin + Accounts (`lwb_sbs_add`, `lwb_sbs_update`), view / search also Sales Head (`lwb_sbs_find`, exact first then partial). Invoice box takes ranges ("LWB/101-LWB/140, 145"); "From Tally" fills the numbers saved in `lwb_tally_invoices` for that date. "Not in any PDF" = Tally bills of the dates whose number is in no PDF; days with Tally bills but no PDF are listed.

## PO Approval: Brand filter + last 7 days trend graphs (2 Nov 2026)

- Mohit asked: a Brand filter next to Sales person / Transport on `warehouse-orders.html`, and on the Dashboard view graphs of the last 7 days (day-wise rise / fall) for sales amount and quantity. No SQL.
- Brand of a PO = the companies of its SKU lines (`sku_master.company_id`, via `brand-filter.js` / LWBBrand). List shows a PO when any line is of the picked brand; tab counts follow. Lines are read in chunks of 150 order ids (`loadItemsFor`, cached; also fills the Lines column). Filter is hidden when the login has fewer than 2 brands.
- Dashboard "Sales Trend" (Mohit's change, same day): line graphs (up / down like a heartbeat), switch 7 Days / 30 Days / Month-wise (last 6 months, kept per device `localStorage lwbTrendMode`). Sales Amount line + Quantity with one line per brand in its own unit (Rajnigandha IC, Coca-Cola CS; never mixed). Each 7-day / month point shows ▲ / ▼ % vs the one before; badges "Today vs yesterday" / "This month vs last month"; hover / tap shows the day's values. Counts lines (approved qty, else ordered) × rate by `order_date` (India day); cancelled POs not counted. Own Brand + Sales person dropdowns, kept the same as the PO List ones (`syncFilter`). SVG drawn at the card width, redrawn on resize. 30 Days also shows a day-wise box per day (newest first: amount, ▲ / ▼ % vs the day before, brand-wise qty), Mohit asked to see every day's rise / fall.
- Toolbar (search, 3 filters, Today / 7 / 30 Days, dates, Excel) is one line at 1366 px; phone shows the 3 filters in one row.

## One quantity box per SKU line (2 Nov 2026)

- Mohit: the PO line had both Pallet and Qty (CS / BOX) boxes, but an order comes in one unit only. Now "Qty in [Case / Box | Pallet / Carton]" sits under the Delivery Priority buttons, next to "+ Add SKU" (kept per device, `localStorage lwbQtyBig`); only one box shows per line. Words follow the Brand pick (Coca-Cola: Case / Pallet, Rajnigandha: Box / Carton, All: both). Big unit shows "= 260 CS" / "= 60 BOX" under the box; the hidden box is filled from it, so saving is unchanged (cases / boxes are saved).
- Mohit (2 Nov 2026): PO form compact, so 10 SKU lines fit one screen with no up/down scroll (checked at 1366x657 and 1920x945 browser areas). "New Sales Order" and the Brand chips are one header line (no separate page title or "Order Details" / "Order Items" headings); rows, totals bar and buttons are one line each. Vehicle Number shows only for Direct vehicle (not Delivery). The form fills the whole free screen (full width; the SKU card stretches to the screen bottom with totals at the bottom edge; bigger text on screens 1600x850+). Desktop rules are scoped under `#oeMain` because erp-shell.css loads after the page style.
- Carton uses the same SKU Master field as Pallet (`cases_per_pallet`, label now "CS per Pallet / Box per Carton"): for a BOX SKU enter boxes per carton there. No SQL.
- Direct Vehicle whole-pallet mode (CS / PALLET buttons) is unchanged; the switch hides in that mode.

## Rajnigandha rate limit, Admin rate OK and profit (2 Nov 2026)

- Mohit asked: Rajnigandha gives a flat landing per box. Admin sets per SKU the landing, the min sale rate and the std sale rate. A Salesman / Sales Head rate below min must go to Admin; Admin only gets an "Approve" button (Mohit: no reject / change-rate options). Admin sees the profit (rate − landing). Sales roles never see landing / profit unless Admin ticks that person. Coca-Cola (chair rate, MS, QPS, ROI) is Phase 2, not built.
- SQL `lwb_rajni_rate_limit_setup.sql` (test `tests/rajni-rate-limit`): `lwb_sku_price_limits` (sku_key = upper SKU name) + `lwb_sku_price_history`, `lwb_price_viewers`, `lwb_rate_approvals` (WAITING / APPROVED + driver / vehicle typed on save), `lwb_order_landing` (landing kept per slip line when the slip is made). Functions: `lwb_sale_rates` (min + std only, any login), `lwb_price_limits_get/save`, `lwb_price_history`, `lwb_price_viewer_set`, `lwb_rate_request` (RATE_APPROVAL bell to Admins), `lwb_rate_waiting`, `lwb_rate_approve` (Admin; makes the slip with the saved driver / vehicle, RATE_APPROVED bell back), `lwb_slip_profit(from, to)`. Triggers: no `lwb_quick_slips` row below min unless Admin made it or approved it; after a slip only Admin can lower a line below min.
- `rajni-rates.html` (menu Sales > Rajnigandha Rate List, Admin only): edit landing / min / std, profit @ min / std, who-can-see list. `order-entry.html`: std rate fills by itself (after the party's last bill rate), below-min line turns red, button "Send to Admin for rate OK", save calls `lwb_rate_request` instead of the slip. `quick-slip.html`: "Waiting for Admin rate OK" card + approval popup (only Approve), Profit column and Sale / Profit total for Admin / ticked people.

## Rajnigandha quick slip (kachcha parchi) flow (2 Nov 2026)

- Mohit asked: Coca-Cola keeps the full PO flow. A Rajnigandha PO (Sales Head Vinesh Chalavadiya) is made, driver name + vehicle no. typed at once, a small thermal slip (3x4 or 2x4 inch) prints, and the PO goes straight to Accounts for the Tally bill. No approval / transport / loading in between. Slip shows PO, date, party name, party mobile + address (Party Master), SKU / qty / rate / amount, total. Mohit (later the same day): slip has no heading at all, no driver / vehicle lines (they are still entered and saved, shown on the Slips list), no driver mobile, and one "Receiver sign" line instead of Driver / Godown sign.
- SQL `lwb_quick_slip_setup.sql` (test `tests/quick-slip`): `lwb_companies.quick_slip` (ON for RAJNIGANDHA when the column is added), table `lwb_quick_slips` (RPC only), `lwb_quick_slip_dispatch(order, {driver_name, vehicle_no})` (Admin / Sales Head; approved PO whose every SKU is of one quick-slip brand, no dispatch assignment; sets loaded_qty = approved, status 'loaded' so the normal "Make Tally bill" popup goes to Accounts, re-worded "Rajnigandha Slip — Make Tally Bill"; godown "get ready" popup marked read; called again it only corrects driver / vehicle), `lwb_quick_slip_get`, `lwb_quick_slip_printed` (reprint count), `lwb_quick_slip_list(from, to)` (slips + approved Rajnigandha POs still waiting for driver / vehicle, e.g. a salesman's PO approved later).
- `order-entry.html`: Sales Head / Admin save with only quick-slip brand SKUs -> popup Driver Name + Vehicle Number -> PO saved approved -> slip made -> slip prints in a hidden frame (same as Print PO). Mixed Rajnigandha + other brand in one PO is refused (make separate POs). Salesman orders unchanged.
- Brand pick (2 Nov 2026, Mohit's correction): New Sales Order has Brand chips (All brands / RAJNIGANDHA / COCA-COLA; a brand-limited login sees only his; kept per device via LWBBrand). A brand limits the SKU list and the save button says "Save & Print Slip" for a quick-slip brand. Works for every login: a Salesman's Rajnigandha order is saved pending and `lwb_quick_slip_dispatch` turns it into a slip at once (approved_by = salesman, no Sales Head approval; he reads / prints only his own slips, Slips page open to sales). "All brands" with Rajnigandha + Coca-Cola lines saves 2 POs after a confirm (normal PO + slip PO, `createPoRecord`). Two quick-slip brands in one order are refused.
- Brand per salesman (2 Nov 2026, Mohit): Sales Team Setup > Salesmen has a Brand column (All brands / Only RAJNIGANDHA / Only COCA-COLA), saved with Save through `lwb_set_user_companies` (same data as Companies > Team brands). A one-brand salesman sees only that brand on New Sales Order (no chips, just the brand name); the godown Sales Head stays All brands. Only Admin can change a Sales Head's brand.
- `quick-slip.html` (menu Sales > Rajnigandha Slips; Admin, Sales Head, Accounts, Godown): slip list with View / Print / Reprint, waiting POs with "Driver & slip", 3 inch / 2 inch switch (kept per device), page height follows the slip so one long strip prints.

## Delete / Cancel / Modify orders at any stage (2 Nov 2026)

- Mohit: Admin deletes any sales order / PO (dummy and duplicate data); others only Cancel; Sales Head can modify or cancel even after the vehicle is loading / loaded (market cancels).
- SQL: `lwb_order_delete_cancel_setup.sql` (test `tests/order-delete-cancel`). Log table `lwb_order_audit` (DELETE / CANCEL / MODIFY, reason, who; a DELETE keeps a JSON copy of the order + SKU lines). No grants: read it in the SQL editor.
- `lwb_order_delete_preview(ids)` / `lwb_admin_delete_orders(ids, reason)`: Admin only, max 200, all or nothing. Deletes the orders and every linked row, found from the database foreign keys at any depth (ON DELETE SET NULL left to the database) plus any public table with an `order_id uuid` column without a foreign key (bells etc.).
- `lwb_head_cancel_order(id, reason, note)`: Admin / Sales Head, any status until delivered (status delivered or driver report DELIVERED / PARTIAL refuses: use Sales Return). After transport is assigned, Godown Manager (assignment `loading_manager_id`), Driver (mobile) and, once loaded, Accounts get an `ORDER_CANCELLED` bell. The salesman still gets the old cancel bell from the trigger. Salesman's own cancel (My Orders, pending only) is unchanged.
- `lwb_head_modify_order(id, items, note, reason)`: Admin / Sales Head while status is loading / loaded / invoiced and not delivered. Replaces the SKU lines (approved_qty, rate, weight; add / remove), cuts `loaded_qty` down to the new cases, recalculates totals, `ORDER_EDITED` bell to the same people. Earlier stages still save the old way (direct update on PO Approval).
- Page: `warehouse-orders.html` review popup has 🗑 Delete (Admin) and Cancel Order (Admin / Sales Head, any stage before delivery); the selection bar has 🗑 Delete selected (Admin). Delete asks for a reason, shows the linked rows that go with it, then needs DELETE typed. Not verified on live data yet.
- PO list rows (2 Nov 2026, Mohit): the Review / Edit PO / View button and the Challan button are gone. Clicking anywhere on a line (not its checkbox or buttons, `openRow`) opens the PO for edit. Challan prints from the popup (Challan button next to Print PO, approved POs).

## PO Approval list: stage tabs like the company DMS (2 Nov 2026)

- `warehouse-orders.html` only, no SQL. Mohit compared it with HCCB Vxceed DMS (Sales Order list: Posted / In Progress / Closed / Void / Blocked / Expired / Draft / All tabs with counts, date range, column filters, export).
- The 4 stat boxes + status dropdown are replaced by stage tabs with counts: Pending Review, Approved, Transport Assigned (transport_allocated / allocated), Loading, Loaded / Billed (loaded / invoiced / dispatched, not delivered), Delivered (delivery report or delivered status), Cancelled, All, plus Urgent / High, Approval late 12h+, Delivery late 36h+. Before this, a PO with transport assigned showed only under "All".
- The list is no longer the latest 300 orders: it loads orders whose `order_date` is in the chosen range (Today / 7 Days (default) / 30 Days / custom, max 5000) plus every open order (pending, approved, transport_allocated, allocated, loading) of any date.
- Sales person and Transportation filters (tab counts follow the search and filters), 50 per page with a pager and a total line (POs, CS, amount, KG), "Lines" column (SKU count, read from `order_items` for the orders on screen), "Updated HH:MM" next to Refresh, Excel of the current tab (`excel-io.js`).
- Select many (2 Nov 2026): checkbox before each Order No (and one in the header for the page). A gold bar shows count / CS / amount / KG with "Approve selected" (only when all are Pending Review; approves each PO as ordered through the same `approveOrder()` as the popup, one by one, stops at the first one that fails), "Print selected" (one print job, one A5 PO per page, via `printApprovedPO("po", parts)`) and Clear. Selection clears when the tab changes. On a phone the bar floats above the bottom menu.
- PO journey in the review popup: PO made → Approved → Transport assigned → Loading started → Vehicle loaded → Delivered, with time, person / vehicle / driver / godown manager and time taken (from `orders`, `dispatch_assignments`, delivery reports). Cancelled POs end with the reason.
- View switch (2 Nov 2026): a "📋 PO List | 📊 Dashboard" button at the top shows one at a time: Dashboard = the summary cards (`#poSummary`), PO List = tabs, filters and table (`#poListView`). Default PO List; the choice is kept per browser (`localStorage lwbPoView`). Also fixed: the selection bar and list footer ignored `hidden` (their CSS set display:flex), so an empty gold bar showed.
- Compact list (2 Nov 2026): on a computer the table fits the screen with no side scroll (checked at 1366 and 1600 px wide): smaller padding, Sales Person and Transport in one column, buttons in one row (Review / Edit PO, Print, 🚚 Transport (icon only under 1500 px), Challan). PO List / Dashboard switch sits next to the title; the open-PO note is now the date box tooltip. Phone hides the page title (top bar already names the page) and tightens the cards.
- Mohit said (2 Nov 2026) not to build Blocked / Expired for now. Draft was built on 3 Nov 2026 (see PO / Sales Order drafts).
- PO journey, 6 steps (2 Nov 2026, Mohit's list): PO made → Approved → Transport assigned → Loading start → Out for delivery → Delivered. "Out for delivery" = loading started (or loaded) AND Accounts entered the Tally bill no (`lwb_tally_invoices`); time = the later of bill and loading start. Waiting text: "Vehicle loaded · Tally bill pending" or "Bill X made · waiting for loading". Delivered = driver report DELIVERED / PARTIAL (NOT_DELIVERED shows as a note) or delivered status. A later step reached marks earlier ones done (old orders miss timestamps). Data comes from the read-only RPC `lwb_po_journey(p_ids uuid[])` (`lwb_po_journey_setup.sql`, Admin / Sales Head only, max 500, test `tests/po-journey`) because Sales Head cannot read `lwb_tally_invoices`; if the RPC fails the page falls back to `dispatch_assignments` only.
- 📍 Track button on every row of the PO list opens a small popup with the same journey (bottom sheet on phone). Row buttons got 2px less padding so the table still fits 1366 px. Phone stage tabs no longer bleed 4px past the screen.
- Direct print (2 Nov 2026, Mohit): Print / Challan in the PO list no longer opens the review popup first; `printQuietly()` loads the PO with `reviewOrder(id,false,true)` (quiet, no popup) and opens the printer dialog. "Print PO" after saving on New Sales Order loads `warehouse-orders.html?order=..&action=print` in a hidden frame (`printSavedPoInFrame`), so the printer dialog shows over the same page; the frame posts `{lwbPoPrint:"ready"|"done"}`. On Android, or if the frame does not answer in 20 s / cannot load the PO, the link opens the page normally (still no popup).
- Step 7 Collection + Tally bill from the list (2 Nov 2026, Mohit): `lwb_po_journey` now also returns `bill_amount`, `collected` (driver payments not rejected + `lwb_order_office_paid`) and `due` (same formula as `lwb_tally_bill_rows`: bill − credit + debit − collected; no Tally amount = loaded value − approved returns; NULL when no bill and nothing loaded). Return type changed, so the SQL drops the function first. Journey step 7 "Collection": done when due ≤ 0, else "₹X received of ₹Y · ₹Z due"; it is not back-filled by later steps (a party can pay before delivery). Accounts rows get "🧾 Bill" and Accounts / Admin get "🧾 Enter Tally bill no." in the Track popup: a small popup (bill no., amount, date) saving through `lwb_save_tally_bills` with one line in the party's own name. If a bill exists it only shows it and links to Billing & Outstanding (sub-firm bills / changes stay there).

## Self pickup driver details + one-line totals on New Sales Order (2 Nov 2026)
- Mohit asked: when Transportation = SELF PICKUP an outside driver (different every time) takes the goods. Mohit wants it at the end: after everything is filled, pressing Submit with SELF PICKUP opens a popup asking Driver Name, Driver Mobile (10 digits), Vehicle Number (typed) and Godown Manager (Employee Master, Work / Post = Godown Manager; required when the list has anyone). Back returns to the form without saving.
- SQL: `lwb_self_pickup_driver_setup.sql`. Table `lwb_order_pickup` (one row per order; read = whoever can read the order, via orders RLS; write only via RPC). `lwb_pickup_godown_managers()` (any active non-driver login, no salary) and `lwb_set_order_pickup(order, p)` (Admin / Sales Head / Godown / Transport any open order; salesman own order before approval; empty p or not SELF PICKUP clears). Saved after the order is created / modified, like priority. Shown in Message copy, Excel and the save popup.
- Totals (Total SKU, Pallet, Quantity, Amount, Final Weight) are one highlighted horizontal strip instead of a tall box (phone keeps the sticky total bar).
- Search old driver (2 Nov 2026): the popup has "Search old driver (name / mobile / vehicle)"; picking fills name, mobile and vehicle. Source `lwb_pickup_drivers()` (`lwb_self_pickup_driver_search.sql`): earlier `lwb_order_pickup` rows, one per mobile (else name + vehicle), newest first, max 500. A new driver typed once shows up next time.
- Bottom buttons (2 Nov 2026): Order image copy / Message copy / Excel / New Order and the "Share / Print / Excel" link are removed. Only Submit, plus Print for Sales Head / Admin (`headCreatesApprovedPo()`); Salesman has no Print.
- Godown Manager list fix (2 Nov 2026, `lwb_self_pickup_godown_list_fix.sql`): the list was empty because no Employee Master row had Work / Post "Godown Manager"; Godown Managers work with a Godown (warehouse) login. `lwb_pickup_godown_managers()` now returns Employee Master Godown / Warehouse Managers AND active warehouse logins (one per person: linked user_id or same mobile), each with `key` 'S:<staff id>' / 'U:<login id>'. `lwb_order_pickup.godown_user_id` added; `lwb_set_order_pickup` takes `p.godown_key` (old `godown_staff_id` still works).
- Mohit dropped "Search old driver" (types each time); the popup has only the 4 fields. `lwb_pickup_drivers()` stays in the DB, unused.
- Print: Order Entry print shows a "Self pickup: Driver | Mobile | Vehicle | Godown Manager" line; PO Approval PO print / challan fall back to `lwb_order_pickup` when no dispatch assignment exists (PO print also shows Driver Mobile).
- Old preview `erp-pro-redesign.luxury-wrist-brand.pages.dev` is a stale branch preview; the live site is `luxury-wrist-brand.pages.dev`.
- Not yet shown on PO Approval / Loading & Dispatch (they can `select` from `lwb_order_pickup`).
- Test: `tests/self-pickup` (PGlite, 4 tests).

## One staff list: Driver Master merged into Employee Master (31 Oct 2026)
- Mohit asked: no separate Driver Master. Every staff member is kept once in Employee Master with a Work / Post (Driver, Loader, Godown Manager, Manager, Supervisor, Godown helper, Packer, Picker, Salesman, Office, Accounts, Security, Other). Wherever a person is picked, the list of that post comes from Employee Master by itself; vehicles from Vehicle Master.
- SQL: `lwb_employee_roles_setup.sql`. Adds driver details to `lwb_acc_staff` (alt_mobile, license_no, license_expiry, default_vehicle_id, transporter_name, address). Copies every `lwb_drivers` row once (match by mobile, else same name without mobile, else new employee "Driver", salary 0; name clash gets " (last 4 digits)"); `lwb_drivers.staff_id` records where it went. A matched employee with another post becomes Driver and the old post is written in the note. DRIVER documents / Aadhaar-bank numbers are moved to STAFF/<employee id> (files stay where they are). `lwb_drivers` is kept, nothing deleted, and no page writes to it any more.
- RPCs: `lwb_staff_pick(role)` (active employees of one post: name, mobile, vehicle, transporter; no salary; read by Admin, Manager, Transport, Godown, Accounts, or a login ticked for PO Approval / Transport Assignment), `lwb_emp_list2()` / `lwb_emp_save2(p)` (Employee Master with driver details; they wrap `lwb_emp_list` / `lwb_emp_save`). A Driver needs a 10-digit mobile and one mobile = one working driver (Driver Portal still matches orders by that mobile).
- Pages: `fleet-master.html` has Vehicle Master + Employee Master (Work / Post select, driver fields shown only for Driver, Work / Post filter, Excel has the driver columns). Old link `#drivers` opens Employee Master filtered to Drivers; Transport gets a read-only Drivers list. PO Approval (`warehouse-orders.html`) and Transport Assignment use `lwb_staff_pick('driver')`. Godown Manager for loading still comes from Godown logins (`lwb_godown_managers`), because loading confirmation needs the login. STAFF documents now allow DL (driving licence).
- Free / On trip (1 Nov 2026): `lwb_vehicle_pick()` lists every active Vehicle Master vehicle; it and `lwb_staff_pick` carry `on_trip` = order numbers assigned in the last 10 days, status transport_allocated / allocated / loading / loaded / invoiced / dispatched, with no driver delivery report yet (`lwb_trips_open`, internal). PO Approval and Transport Assignment show free ones first; Vehicle Master shows Free / On trip.
- Test: `tests/employee-roles` (PGlite, 7 tests).

## Employee Master <-> ERP login (1 Nov 2026)
- Mohit asked: whoever is added in Employee Master must show up wherever that post is picked (drivers, Godown Managers, salesmen, task assignees). Tasks, Godown Manager (loading) and salesmen go to a person's own login, so each such employee gets a login linked to the employee.
- SQL: `lwb_employee_login_link_setup.sql`. `lwb_acc_staff.user_id` (unique). Linked by itself when the employee mobile = login mobile (backfill now; trigger on `lwb_acc_staff` insert / mobile change; AFTER trigger `zz_lwb_user_emp_autolink` on `user_profiles` that never blocks a login save). `lwb_emp_create_login(staff, password, role?, email?)` (Admin; role from Work / Post via `lwb_emp_login_role`: Driver=driver, Godown Manager=warehouse, Manager=manager, Salesman=sales, Accounts=accounts, Transport=transport), `lwb_emp_link_login(staff, user|null)` (Admin), `lwb_emp_logins()` (Employee Master keepers + Admin).
- Pages: Employee Master has an "ERP Login" column (role tag, or Admin "Create login" which asks the password and shows the login details to share). Manage Users > Add New User has "From Employee Master" (fills name, mobile, role; links after Create) and shows "Employee EMPxxx · post" on linked users. The pick lists (Tasks `lwb_task_people`, `lwb_godown_managers`, salesman lists) are unchanged: they list logins by role, so a linked employee appears there as soon as the login exists.
- Test: `tests/employee-login-link` (PGlite, 4 tests).

## Documents and photos on every record (31 Oct 2026)
- Mohit asked: staff photo compulsory for every employee / driver / salesman; Aadhaar + bank details of employees; driving licence + Aadhaar of drivers; PAN / GST / shop photo of parties; vehicle photo; fixed asset photos; purchase bill PDF / scan; damage / leakage / breakage photos by the Godown Manager.
- SQL: `lwb_documents_setup.sql`. Private bucket `lwb-documents`, path `ENTITY/<record id>/<DOC TYPE>/<uid without dashes>-<time>-<rand>.<jpg|pdf>`. Table `lwb_documents` (Remove = removed_at, never deleted), `lwb_doc_info` (Aadhaar no., PAN, bank account, IFSC, UPI). RPCs `lwb_doc_add / lwb_doc_list / lwb_doc_summary / lwb_doc_remove / lwb_doc_info_get / lwb_doc_info_save`. Access per record type in `lwb_doc_access(entity, doc_type, mode)` (+ ticked page; driver Aadhaar / bank / PAN only admin, manager, accounts).
- Record types: STAFF (Employee Master, lwb_acc_staff.id), DRIVER (lwb_drivers), USER (logins), VEHICLE, PARTY, SUPPLIER, PURCHASE_BILL (lwb_goods_inward.id: BILL + DAMAGE), ASSET, STOCK_MOVE (first STM no. of a request), ORDER (loading photos).
- **Update 31 Oct 2026 (Mohit): all photos / documents are OPTIONAL for now.** `STRICT` at the top of `erp-docs.js` is empty, so "required" slots show as Recommended (orange "No … " tags, no block on Save; Stock Transfer photo also optional). To make a record type compulsory later add it there, e.g. `STAFF:1`, `DRIVER:1`, `USER:1`, `ASSET:1`, `STOCK_MOVE:1`.
- Shared `erp-docs.js`: `ERPDocs.panel` (camera / gallery / PDF, resizes photos, new record = files wait until `flush(id)`), `ERPDocs.open` popup, `summary`, `badge`, `avatars`. Required slots: photo (+ Aadhaar for employees, licence + Aadhaar for drivers) block saving a NEW record; an old record without them asks before saving and shows "… missing" tags + filter "Documents missing".
- Wired: Vehicle / Driver / Employee Master, Manage Users (new login needs a photo; "📷 Photo & Docs" per row), Party Master, Supplier Master, Goods Inward (bill copy + damage photos after posting), Purchase Register (📎 Bill / Photos, damage photos in Verify), Stock Transfer (photo compulsory to Damage / Leakage / Breakage / Gasless / Expiry and Destroy), Loading & Dispatch (loaded vehicle + damage photos), new `fixed-assets.html` (`lwb_fixed_assets_setup.sql`, Asset ID FA001…, photo compulsory, menu Masters > Fixed Assets).
- A browser can not start a printer's scanner (no web access to TWAIN / WIA). Scan to PDF / JPG with the printer's button or app, then choose the file; on a phone take one photo per page.
- Tests: `tests/documents` (PGlite, 9 tests). Browser check with a mocked client at 1280 / 390 px; no live data written.

## Latest added / edited record first in every list (31 Oct 2026)
- Mohit's rule: in every list the record added, edited, modified, approved or cancelled last comes first.
- SQL: `lwb_latest_first_setup.sql`. Adds `updated_at` (and `created_at` if missing) to the list tables, old rows stay NULL (no mass update), and a BEFORE UPDATE trigger `zz_lwb_touch_updated_at` (function `lwb_touch_updated_at`) sets `updated_at = now()` on every real change. New list tables: add them to the array in that file.
- `lwb_emp_list()` now lives in `lwb_latest_first_setup.sql` too (adds `created_at` / `updated_at`); if `lwb_employee_master_setup.sql` is edited, keep those two fields there.
- Pages: `erp-recent.js` (`ERPRecent.sort(rows)`, newest of updated_at / created_at / cancelled_at / approved_at ... first; `ERPRecent.attach(client, table, rows)` for pages that read only some columns). Load it in the page head; new list pages should call it on load.
- Kept on purpose: PO lists keep Urgent / High first (latest first inside each priority); ledgers and day books stay in date order (running balance); dropdowns stay A–Z; Tasks / Complaint Box already sort by last activity.
- Test: `tests/latest-first` (PGlite).

## Stock Transfer, damage ledger, destroy and Night Audit (31 Oct 2026)

- Mohit asked (photo "Stock Transfer"): Saleable -> Damage / Leakage / Breakage / Gasless / Expiry / Loss, approved by Sales Head or Admin before saleable goes down; a ledger per category; Damage-to-Destroy; a nightly Godown Manager audit where a difference stays open until found, else Loss; a daily report (e.g. 5000 handled, 5 lost).
- SQL: `lwb_stock_transfer_setup.sql`. Tables `lwb_stock_moves` (one row per SKU line, `batch_id` groups a request; buckets SALEABLE, DAMAGE, LEAKAGE, BREAKAGE, GASLESS, EXPIRY, LOSS, DESTROYED, COMPANY_RETURN; status PENDING / APPROVED / REJECTED / CANCELLED), `lwb_stock_audits` (one per date, DRAFT / SUBMITTED), `lwb_stock_audit_lines`. No direct table access; RPCs `lwb_stx_*`.
- Allowed moves: Saleable -> 6 categories (TRANSFER); Damage..Expiry -> Destroyed (DESTROY, witness required) or Return to company; any category incl. Loss -> Saleable (TO_SALEABLE, e.g. lost stock found). All need approval (`lwb_stx_decide`, Admin / MANAGER; a Sales Head cannot approve his own request, Admin can; can approve less). Request checks available stock minus waiting requests; approval checks again.
- Stock link: the old view `lwb_live_stock` is renamed `lwb_live_stock_base`; a new `lwb_live_stock` with the same columns = base saleable + `lwb_stx_adjust()` (approved moves) and damaged_pcs + stock held in Damage..Expiry. So PO Entry, Inventory, Dashboard see it. Skipped with a NOTICE (page shows a warning) if the live object is not a plain one-row-per-SKU view. Undo: drop the new view and rename the base back.
- Night audit (`stock-audit.html`): count sheet per SKU (cases + pcs, ✓ = same as system, optional Blind count, print); draft, then Submit takes system stock at that moment. diff = physical - (system - loss waiting). Next count of a SKU replaces an older OPEN difference (RECOUNTED, `open_since` kept) or closes it as FOUND when it matches. Open difference -> Found (note) or Not found -> Loss (a Saleable -> Loss request, source AUDIT; reject / cancel reopens it). Audit never changes stock.
- Reports (`stock-transfer.html`): Stock Status per SKU, Approvals, History, Category Ledger (running balance + opening), Daily Report (`lwb_stx_daily`: handled = Goods Inward cases + loaded cases that day, transfers per category, loss per 1000 handled, audit result). Excel on each.
- Who: request / audit = admin, manager, warehouse (or ticked page); approve = admin, manager; Accounts view only; Sales / Driver / Transport none. Bells: STOCK_MOVE_PENDING (Admin + Sales Head), STOCK_MOVE_APPROVED / REJECTED (requester), STOCK_AUDIT_DIFF / OK (Admin + Sales Head). Photos go to the private `lwb-godown-photos` bucket.
- Tests: `tests/stock-transfer` (PGlite, 12 tests). Browser check with a mocked client whose RPCs ran this SQL on PGlite at 390 / 1280 px; no live data written.

## MRP-based purchase bills: Rajnigandha (31 Oct 2026)

- Pan masala / tobacco purchase bills charge GST on the **Deemed Taxable Value = Total MRP ÷ (1 + GST%)** (rounded to the rupee), and **Line Total = Net Sale + GST**. Checked on DS Group bill 322HA21087 (total ₹11,11,014.00 before ₹0.02 round off).
- `lwb_companies.purchase_billing` TAXABLE / MRP (Rajnigandha set to MRP; editable in Companies > master). Supplier Master has Company / Brand (`lwb_supplier_master.company_id`): Goods Inward then offers only that brand's SKUs.
- Goods Inward MRP lines: Net Sale, MRP per box (remembered in `sku_master.mrp_per_case`), Deemed Value (fills itself, can be typed). Saved through `lwb_post_goods_inward_mrp` (`lwb_purchase_mrp_billing_setup.sql`), which calls the live `lwb_post_goods_inward` and then writes `billing_mode, net_amount, mrp_amount, mrp_per_case, deemed_value` and `total_amount = net + GST` on the lines. Normal bills still call `lwb_post_goods_inward` directly. Test: `tests/purchase-mrp`.

## Count cards open their list (31 Oct 2026)

- Mohit asked: every card that shows a total number must open the list of the records behind it.
- `erp-list.js` (shared): `ERPList.open({title,sub,rows|load,cols,onRow,page})` shows a searchable list popup with totals (table on web, cards on phone); `ERPList.card(el, make)` / `ERPList.ids({numberId: make})` make a card clickable and add "View list ›".
- `lwb_po_summary_lists_setup.sql`: `lwb_po_summary_orders(card, from, to)` returns the orders behind each PO Approval summary card (same rules as `lwb_po_approval_summary`), and `lwb_daily_summary_list(date, card)` the records behind the Daily Summary cards. Read-only. Test: `tests/po-summary-lists`.
- Wired on: PO Approval, Dashboard (all roles), Loading & Dispatch, Transport Assignment, Accounts Dashboard, Billing & Outstanding, Payment Collection, Party Ledger, Daily Summary, Godown Report, Outside Market Stock, My Sales, Sales Tracking, Party Call List, Purchase Claims, Purchase Register, Sheet & Pallet Ledger, Company PO maker. Pages whose cards already switch the list below (Inventory, Team Work Report, Money Overview, Driver Collections, Driver Returns, Tally Bill Check, Driver phone) keep that.
- A new count card should use `ERPList` the same way.

## Automatic Supabase updates (30 Oct 2026)

- `.github/workflows/supabase-apply.yml`: when a PR is merged to `main`, every root `*.sql` file added or changed in it is run on the live Supabase database (commit order, stops on first error) and changed `supabase/functions/*` are deployed. No more pasting SQL in the SQL editor.
- Needs GitHub Actions secrets `SUPABASE_DB_PASSWORD` (database password; a full Session pooler URI in `SUPABASE_DB_URL` also works) and `SUPABASE_ACCESS_TOKEN` (only for Edge Functions).
- Write SQL so it is safe to run again (`create ... if not exists`, `create or replace`), because editing a file re-runs it.
- `-- lwb:no-auto-run` on a line skips a file (record-only / read-only scripts).
- Drop table/schema/column and truncate are refused unless the file has `-- lwb:allow-destructive`, added only after the owner's written OK.
- Applied files are logged in `public.lwb_sql_apply_log`. Actions > Supabase apply > Run workflow re-applies one named file.

## Source and infrastructure

- GitHub source: https://github.com/MOHIT8449/luxury-wrist-brand
- Deployed website: https://luxurywristbrand.com (own domain on Cloudflare Pages). Old https://luxury-wrist-brand.pages.dev and www. now 301-redirect to it (functions/_middleware.js).
- Database and authentication: Supabase (project slug `qstgwhbgbznxemajtave`)
- Static HTML + JavaScript frontend deployed from GitHub through Cloudflare Pages.
- Check the latest code in GitHub and screenshots / real Supabase results before claiming anything is working.
- **Never put Supabase service-role keys, Twilio Auth Tokens, Meta tokens, passwords or OTPs in GitHub or chats.**
- Staff emails, personal telephone numbers and private business records are intentionally omitted from this public repo handover.

## Non-negotiable user requirements

- Explain in **Hindi/Hinglish**, with **one or two exact steps at a time**; user generally sends screenshots after each step.
- **Tally remains a separate, independent accounting system.** Do not import or paste Tally data into this ERP, do not generate an official GST/Tally invoice in this ERP and do not sync Tally without explicit new approval. (11 Nov 2026: Mohit approved the Tax Invoice Print page, `tax-invoice.html`, off until Admin turns it on.)
- ERP serves office staff according to Admin-assigned permissions. Accounts role is **view-only for core operational records**, while any existing internal ERP bill interface is **not a statutory invoice**. Validate actual RLS/RPC access before expanding any editing rights.
- Never create fake sales, delivery, stock, return or cash/payment entries in production merely for testing.
- Every staff member uses their own ERP login. Auth users are created by Admin; no public self-signup.
- For a driver: assigned PO must match the **same Indian mobile number** saved with the driver's ERP profile and saved dispatch assignment; do not match by name alone.
- Warehouse/order flow: Salesman PO → Sales Head approve/modify → assign driver, vehicle and loading person → print → Dispatch actual loading → Accounts view and Tally bill separately → Driver delivery/POD/collection report → Office payment verification → Party Ledger/Outstanding → Returns/damage/stock management.
- UOM: **UOM1 = Cases**, **UOM0 = loose pieces**; rates are per case. SKU Master stores `pcs_per_case`, unit weight per case, and optional cases per pallet. Pallet/CS selection in sales order; manager can adjust approved quantity/rate/unit weight when reviewing PO.
- Driver collection is **report-only** until separately verified and posted by authorized Office staff. Do not automatically affect Tally, outstanding, stock or ledgers based only on a driver report.

## Existing website modules and important source files

- `login.html`: Email + password working; Mobile SMS OTP tab exists but **not operational** pending SMS provider configuration and phone registration in Supabase Auth.
- `dashboard.html`: role-based channel/dashboard; Admin User Permissions, Add New User link, Driver role and phone mapping.
- `order-entry.html`: Sales PO with Party Master, SKU, case/pallet quantity, rate, weight, transport choice.
- `warehouse-orders.html`: Sales Head review, approve/modify, Driver/Vehicle/Loading Person allocation and PO print.
- `loading-dispatch.html`: Dispatch/loading recording.
- `transport-allocation.html`: transport assignment view.
- `accounts-invoice.html`: view loaded PO; internal ERP bill references, **separate from Tally**.
- `customer-master.html`, `supplier-master.html`, `sku-master.html`: masters.
- `opening-stock.html`, `goods-inward.html`: stock functions; verify SQL/live behavior before recording material.
- `sales-return.html`, `credit-note.html`: return/credit functions; full ledger integration not yet verified.
- `driver-delivery.html`: Driver PO / Delivery Status / POD / Collection Report UI.
- `README_DRIVER_DELIVERY.md`: further Driver Module details and safeguards.

## Driver & Delivery: latest verified progress

1. `lwb_driver_delivery_setup.sql` ran in Supabase and showed **two results**: `delivery_reports_table` and `pod_private_bucket`. Private image bucket and driver reporting structures have been created.
2. A driver Auth user was created with Email login, given **DRIVER** role and saved Indian mobile in Dashboard; the Dashboard displayed a success confirmation for both role and phone mapping.
3. Initially, `user_profiles_role_check` rejected `driver`. The fix `lwb_allow_driver_role_fix.sql` was run; the subsequent assignment succeeded.
4. Driver Delivery page was accessible, but a screenshot still showed **Connecting to ERP / zero orders**. This is NOT verification of successful loading. Need to check whether list completes or errors and ensure that a *real*, assigned, actually loaded PO exists for this driver.
5. Sales Head's Driver dropdown originally only showed historical `dispatch_assignments`. This made the newly created driver invisible until first assignment.
6. Protected SQL function `lwb_sales_head_active_drivers()` was created in `lwb_sales_head_driver_directory.sql` and successfully executed in Supabase; screenshot confirmed one function row.
7. **Current GitHub `warehouse-orders.html` has now been verified to call `db.rpc("lwb_sales_head_active_drivers")` and merge active ERP DRIVER profiles with historic dispatch driver/vehicle selections.** For matching phone numbers, active ERP profile names take priority over old historical driver names. Browser dropdown behavior after deployment is **NOT YET CONFIRMED by screenshot**.

8. `lwb_driver_list_assigned_orders()` already exists in Supabase (verified 23 Oct 2026). Its live definition is now saved in `lwb_driver_assigned_orders_setup.sql` for record; no need to run it.
9. Sales Head and Transport screens now only accept a valid 10-digit Indian Driver Mobile and save it as 10 digits, because the Driver Portal matches orders by this number.

### Immediate NEXT STEP (high priority)

- With Admin/Sales Head login, open https://luxury-wrist-brand.pages.dev/warehouse-orders.html, perform a HARD REFRESH, open an **approved, not-yet-loading** PO, and click Driver Name dropdown.
- Check that the new active ERP driver appears and that selecting it fills the mapped driver mobile. If absent, read the on-page directory warning, browser console and latest GitHub code/RPC; debug without guessing.
- **Safety:** An older historical dispatch entry may use the same mobile number as the newly created Driver user. Inspect real assignment ownership; reusing a number could expose historic orders to the new login due to phone-only matching. Do not silently assume all old assigned POs belong to the newly provisioned Driver.
- Assign a real PO with correct driver+vehicle+loading person; only after actual loading confirm that driver's portal shows it. Do not fabricate orders or receipt data.
- Confirm independent authenticated driver session (new/incognito browser) rather than Admin's cached session.
- If portal remains stuck on `Connecting to ERP...`, inspect its initialization and the `lwb_driver_list_delivery_orders` RPC rather than claiming there are simply no POs.

## SMS and WhatsApp status (pending)

- User created a **Twilio Limited Trial** account, but its Messaging Services page showed **Upgrade** to create/manage service. User **explicitly decided NOT to upgrade** now.
- Supabase Phone Provider was toggled on but Twilio credentials and SMS sending configuration were not supplied; Supabase Auth user list showed no phones registered. Mobile OTP sign-in gave "Signups not allowed for otp". Continue using working **Email + Password** login.
- WhatsApp Business API automated driver notifications are **not live/confirmed**. Meta setup had account restrictions/delays. Never claim a WhatsApp was delivered just because an assignment was saved. WhatsApp integration work is postponed.
- Do not confuse Twilio SMS OTP (login) with WhatsApp Business API (outbound loading notifications).

## Workflow modules remaining to complete, in order

1. **Driver & Delivery** — assigned loaded PO, party details/address, delivery status, private POD photo, driver collection report; verify end-to-end and security.
2. **Payment Collection** — Office-verified cash/UPI/bank/cheque, pending, approval audit and cash rules. Never automatically post from driver reports.
3. **Party Ledger & Outstanding** — party-wise balance, receipts and credit/debit adjustments in independent ERP, no Tally import.
   - Built (branch `party-ledger`): `lwb_party_ledger_setup.sql` + `party-ledger.html` + `payment-collection.html`. Checked live 23 Oct 2026: `lwb_payment_collections` and `lwb_invoice_outstanding` were NEVER created (Phase 1 SQL not run), so this one script also creates them. Debit = ERP Internal Bills + old tax_invoices + optional Opening Balance (Admin only). Credit = Admin-POSTED payments + APPROVED driver returns + approved sales returns. Driver returns are approved / rejected on `driver-returns.html` (`lwb_driver_return_review_setup.sql`, Admin or Accounts; manager/warehouse view only). Approval only changes the ERP ledger; stock is not moved.
4. **Sales Return & Damage** — saleable restock; leakage/breakage to damaged/destroy; gasless to company return; same-bill deduction vs subsequent credit note and ledger settlement. Return from same party, proper original sale price, age and approval checks.
5. **Live Inventory & Stock** — inward, outward, reserve, returns, closing case/PCS by main warehouse; preserve movement audit trail and prevent fake stock.

## Safe handoff protocol for future ChatGPT sessions

- Read **this file** and `README_DRIVER_DELIVERY.md` first.
- Fetch relevant current GitHub HTML/SQL before code modifications; do not assume yesterday's code is still current.
- Test JS syntax and check actual database constraint/schema names before posting migrations.
- Deploy using GitHub commits. **GitHub commit != live Cloudflare deploy != successful functional test**. Ask for a screenshot of actual browser and database results.
- Do not perform live write operations with fake data to test.
- Guide the user with one or two steps at a time and stop for screenshot.

**New chat kickoff text:**
"Continue our LUXURY WRIST BRAND ERP project. Read `PROJECT_HANDOFF.md` from GitHub repo `MOHIT8449/luxury-wrist-brand`. The Driver/Delivery SQL is complete; DRIVER role and mobile mapping were saved; `lwb_sales_head_active_drivers` RPC ran successfully; `warehouse-orders.html` now merges active ERP drivers into the dropdown. First verify the new driver's name in Sales Head dropdown, correct matching mobile and actual loaded PO in Driver Portal. Email login only; Twilio/WhatsApp postponed. Guide me step by step in Hindi."

## Every salesman in Sales Team Setup; salesman sees only his parties (2 Nov 2026)

- Mohit: SKU Visibility / Targets / Morning Plan tick boxes showed only salesmen that already had a party; and a salesman (e.g. Nadim Tinwala) must see only his assigned parties everywhere.
- SQL: `lwb_salesman_party_scope_setup.sql`. Every SALES login gets a `lwb_salesmen` row (FIELD; OFFICE rows kept), and trigger `zz_lwb_user_salesman_autoadd` on `user_profiles` adds new SALES logins (never blocks the save). `lwb_set_sku_visibility`, `lwb_save_sales_targets`, `lwb_add_sales_plan_note` accept any SALES login (helper `lwb_ensure_salesman`, not callable by users).
- Field salesman (any SALES login not set to OFFICE): restrictive SELECT policy `lwb_sales_party_scope` added on `tax_invoices`, `sales_returns`, `sales_return_items`, `lwb_payment_collections` (only rows of orders visible to him / collections he submitted). `lwb_complaint_add` refuses a party or PO that is not his. Party Master, orders, order items, Party Call List, party activity, ledger / outstanding were already limited.
- `sales-team.html` lists every active SALES login in all tabs, and on Salesmen shows Employee Master "Salesman" posts that have no ERP login yet. `complaint-box.html` party field is a dropdown of the user's own parties (`party-list.js`).
- Compact format (Mohit, standing rule for every page): small inputs that never clip text, tight table rows, buttons in one row, no side scroll on phone. `sales.css` now has `.sl-stack` (phone: one compact card per table row, labels from the header); Sales Team Setup uses it on every tab.
- Sales Heads too (2 Nov 2026, `lwb_sales_head_in_team_setup.sql`): `lwb_sales_team()` also returns MANAGER logins (Sales Heads first); they can get parties / targets / area (row in `lwb_salesmen` as OFFICE). Mohit chose: a Sales Head still sees every party. Not in SKU Visibility (Sales Heads always see every SKU).
- Test: `tests/salesman-scope` (PGlite, 5 tests). Browser check with a mocked client at 1366 / 390 px; no live data written.

## Sales Team module (25 Oct 2026)

- SQL: `lwb_sales_team_setup.sql` (run once). Roles unchanged: Sales Head = MANAGER, salesmen = SALES.
- `sales-team.html` (Admin + Sales Head): set each SALES login as FIELD (own parties only) or OFFICE (all parties), assign parties, per-salesman SKU visibility (ONLY / HIDE), monthly targets (company + per salesman), morning plan notes and due days.
- `sales-tracking.html` (Admin + Sales Head): target vs achievement, daily work per salesman, SKU sales and margin (rate − Rate & Scheme landing excl. ROI), salesman SKUs, party-wise sales, no-order parties (2 / 3–4 / 5–9 / 10+ days / never).
- `my-sales.html` (SALES): today's plan, own target, own parties, orders and SKUs.
- FIELD salesman limits are database RLS (restrictive policies on `lwb_customer_master`, `orders`, `order_items`, `sku_master`) and `lwb_ledger_viewer()` excludes FIELD salesmen. A SALES user not yet set up keeps the old access.
- Morning bell (`SALES_PLAN`): pg_cron job `lwb_morning_sales_plan` at 8:30 IST when pg_cron is enabled; otherwise created when the salesman opens the Dashboard / My Sales, or by "Send today's plan".
- PO numbers now come from `lwb_next_order_no()` (field salesmen cannot read all orders).

## Logins by mobile or email (25 Oct 2026)

- SQL: `lwb_user_login_setup.sql`. Manage Users > Add New User creates the Supabase Auth user directly (Admin sets the password; no email confirmation). A user with no email gets the internal login email `m<mobile>@staff.lwb-erp.in`.
- Login page has one field: mobile number or email. A mobile is mapped to its login email by `lwb_login_email(login, password)`, which answers only when the password is correct and locks a mobile for 15 minutes after 8 wrong tries.
- Login mobile = `user_profiles.mobile` (also the driver mobile); it must be unique. Admin can change mobile / password per user. The SMS OTP tab was removed (it was never live).
- Phone: PO Entry SKU lines are cards under 640px; `manifest.webmanifest` lets staff "Add to Home screen".

## Godown Report (26 Oct 2026)

- SQL: `lwb_godown_report_setup.sql`. Godown managers use the WAREHOUSE role (shown as "WAREHOUSE — Godown Manager / Dispatch"), so they keep every warehouse screen.
- `godown-report.html` (admin, manager, warehouse): Vehicle Arrived (→ loading/unloading → done / left), Damage / Leakage (SKU, cases, pcs, photo in private bucket `lwb-godown-photos`), Staff Absent, Other Issue. Each report notifies active Admin + MANAGER users; they mark Seen / Action Taken and the reporter is notified. Reports never change stock.

## Per-user page access (26 Oct 2026)

- SQL: `lwb_user_page_access_setup.sql` (after the login SQL). Table `lwb_user_page_access(user_id, hidden text[])` stores only pages unticked for one user; saved by `lwb_admin_set_page_access(user_id, hidden)` (Admin only; Manage Users can never be hidden from an Admin).
- Manage Users > Pages: tick boxes for the user's role menu (role default = all ticked). Pages of other roles are greyed out; giving a page outside the role also needs the database rules for that page opened, so it is not offered yet.
- `erp-shell.js` drops hidden pages from the menu, dashboard Quick Access and search, and sends a user who opens a hidden page to their first open page. The list is cached in localStorage (`lwbHiddenPages`, filled at login) and re-read on every page. Hiding is a screen/menu control; data rules still follow the role.

## Salesman order follow-up (26 Oct 2026)

- SQL: `lwb_sales_order_followup_setup.sql` (after the sales team SQL).
- My Sales > My Orders (and two Dashboard tiles for SALES) use `lwb_my_orders(days)`: own orders, plus a Field salesman's party orders, with stage (waiting for approval → approved → driver assigned → loading → loaded / billed → delivered / part / not delivered, or cancelled with reason), driver/vehicle and the delivery report.
- Edit: `lwb_sales_edit_order(order_id, [{id, cases}])` lets only the salesman who created the order change cases or remove lines while it waits for approval (same pending list as PO Approval). Totals are recalculated, a pallet line becomes a cases line, and Admin + MANAGER get an `ORDER_EDITED` bell. After approval only the Sales Head changes it (PO Approval page, as before).
- Cancel: `lwb_sales_cancel_order(order_id, reason)` for the creator while pending; reason required. Trigger `trg_lwb_notify_order_cancelled` sends `ORDER_CANCELLED`: salesman cancelled → Admin + MANAGER; someone else cancelled → the salesman, with the reason.
- Delivery bell: trigger `trg_lwb_notify_order_delivered` on `lwb_delivery_reports` sends `ORDER_DELIVERED` / `ORDER_PARTIAL` / `ORDER_NOT_DELIVERED` to the creating salesman and the party's Field salesman.

## Salesman PO Entry rules (26 Oct 2026)

- SQL: `lwb_order_entry_rules_setup.sql`. `lwb_is_field_salesman()` now means "SALES login not set up as OFFICE", so a salesman not set up yet also sees and orders only his assigned parties (party RLS, order RLS, party rates, ledger).
- `lwb_party_last_rates` also returns `slab3_then` (Slab 3 on the bill date, from `lwb_rate_history` by pack name). PO Entry rate = last bill rate + (Slab 3 now − Slab 3 then); slab rate when the party was never billed.
- PO Entry for SALES hides "Rate kis slab se bhare" (stays Auto), Vehicle Number and the Party Master link.

## Salesman on Party Master (26 Oct 2026)

- SQL: `lwb_party_salesman_assign_setup.sql`. `lwb_assign_parties` accepts any active SALES login; one not in `lwb_salesmen` yet is added as FIELD on the first assignment.
- Sales Team Setup > Party Assignment lists every active SALES login ("not set up" until the first party).
- Party Master: "Salesman (whose party)" in the add/edit form, a Salesman column in the list, a salesman picker for Bulk Add, and a "Salesman" column in Excel export / template / import (name or login mobile; OFFICE = none; blank keeps the saved one). All save through `lwb_assign_parties`.

## Salesman phone Order Entry (26 Oct 2026)

- `order-entry.html` only, no SQL. For a SALES login, Order No, Date, Company and Sales Person are hidden (all filled automatically; Sales Person shows if the profile has no name).
- Phone (≤760px, sales): Transportation is three tap buttons (tap again to clear), one short card per SKU (Pallet only for Direct Vehicle), a dashed "+ Add SKU" under the list, and a fixed bar above the bottom nav with ₹ total, SKU/cases and Submit. Share / Print / Excel is folded under one link. Inputs use 16px so iPhone does not zoom.
- All roles: "Party's usual SKUs" buttons (from `lwb_party_last_rates`) fill the next empty SKU line with one tap.

## Party details rule + salesman new party (26 Oct 2026)

- SQL: `lwb_party_details_rule_setup.sql`. Party details are complete with a 10-digit mobile, a billing address and a PAN or GSTIN (`lwb_party_missing`).
- Trigger `trg_lwb_orders_party_details` (BEFORE INSERT on orders, SALES logins only): counts the order in `lwb_customer_master.kyc_orders_used` while details are missing and refuses it once that reaches the limit (`lwb_customer_master.kyc_free_orders`, else `lwb_sales_settings.kyc_free_orders`, default 3). Admin / Sales Head orders are not counted.
- PO Entry: a banner with "Fill details" (`lwb_sales_fill_party_details` fills empty fields only) and "+ Add new party" in the party list (`lwb_sales_create_party`: full details needed, duplicate names refused, assigned to the salesman, PARTY_CREATED notification to Admin / Sales Head).
- PO Entry: one line per SKU (the SKU list leaves out SKUs already on another line; Submit also checks).
- Default limit: Sales Team Setup > Morning Plan. Per-party limit and "Details missing only" filter: Party Master.

## Order weight and minimum order weight (26 Oct 2026)

- SQL: `lwb_min_order_weight_setup.sql` (`lwb_sales_settings.min_order_kg`, default 0 = none; `lwb_customer_master.min_order_kg` per party, blank = default; `lwb_save_min_order_kg`).
- PO Entry: weight per SKU line (salesman too), an "Order weight" box with a progress bar to the minimum, tons in the phone Submit bar. Below the minimum it only shows in orange (no confirm, no block: the minimum is a guide). Weight comes from SKU Master KG per case; SKUs without it are flagged.
- Default minimum: Sales Team Setup > Morning Plan. Per party: Party Master > Edit.

## Salesman modifies the whole order + Today / Month totals (26 Oct 2026)

- SQL: `lwb_sales_modify_order_setup.sql` (`lwb_sales_modify_order(order_id, transportation, items)`): creator only, pending only; keeps rows of SKUs still on the order, deletes removed ones, inserts new ones, recalculates totals, ORDER_EDITED bell to Admin / Sales Head with the change list.
- My Orders > "Modify Order" opens `order-entry.html?edit=<id>` with the order as taken (party and date locked, rates kept). The old inline "Change Cases" is gone (`lwb_sales_edit_order` is no longer called).
- Dashboard for SALES: "Today's Sales" and "This Month's Sales" (₹ and order count) plus the not-delivered / delivered tiles; the party-wise recent orders list and status pills are not shown to salesmen.

## Dashboard focus messages + Outside Market Stock (26 Oct 2026)

- SQL: `lwb_announcements_market_report_setup.sql`.
- Focus messages: `lwb_announcements` (message, optional SKU, `valid_until`, NULL = until removed). Admin / Sales Head post from the Dashboard ("📢 Post focus message": Today / 3 days / 1 week / Until removed) with `lwb_post_announcement`, remove with `lwb_remove_announcement`. Every role sees live messages at the top of the Dashboard; each active user gets an ANNOUNCEMENT bell.
- Outside Market Stock (`market-report.html`, menu Sales, roles admin / manager / sales): outlet, SKU, cases, outside rate, note, up to 3 photos (outlet / stock / vehicle) in private bucket `lwb-market-photos` (folder = uid). All fields optional, at least one needed (`lwb_add_market_report`). MARKET_REPORT bell to Admin / Sales Head; they mark Seen / Action Taken (`lwb_review_market_report`), salesman gets MARKET_REVIEW bell. Salesmen see only their own reports.
- Bell (`erp-operations-notifications.js`): ANNOUNCEMENT and MARKET_REPORT pop up once per device (localStorage `lwbPopped`) while unread and under 2 days old; MARKET_REPORT popup has "Open report".

## Party Assignment Excel import / export (26 Oct 2026)

- Sales Team Setup > Party Assignment: "⬇ Export Excel" (Party Name, City, Salesman for every party; Help sheet lists salesmen and mobiles) and "⬆ Import Excel".
- Import matches Party Name (case / spaces ignored); Salesman = name or login mobile, OFFICE = no salesman, blank = keep. Shows a summary (per salesman counts, rows not found) and assigns only after confirm, via `lwb_assign_parties` in batches of 200. No new SQL.

## Live stock + Goods in Transit on PO Entry (26 Oct 2026)

- SQL: `lwb_live_stock_po_setup.sql`.
- `lwb_po_stock()` returns per SKU: godown cases (floor of saleable_pcs / pcs_per_case from the existing `lwb_live_stock` view) and open transit cases. Empty for roles not allowed.
- Who sees stock: `lwb_sales_settings.stock_view_roles` (default admin, manager, warehouse; Admin always), ticked in Sales Team Setup > Morning Plan (`lwb_save_stock_view_roles`).
- Goods in Transit (`stock-transit.html`, Inventory menu, admin / manager / warehouse): `lwb_stock_transit` entries (truck / invoice no., expected date, SKU lines) via `lwb_add_stock_transit`; "Received in godown" / "Cancel" via `lwb_close_stock_transit`. Receiving does NOT add stock: Goods Inward still does that. The PO Maker in-transit numbers live only in that browser's localStorage and are not used.
- PO Entry: light text under each SKU "Godown · On the way · Total CS" (total turns red when the order is bigger), the empty Cases box shows "Stock N CS", and the SKU list shows stock as option labels. Refreshes every 5 minutes.

## Tick any page for any user (26 Oct 2026)

- SQL: `lwb_user_extra_pages_setup.sql` (`lwb_user_page_access.extra`, `lwb_has_page(page)`, `lwb_admin_set_pages(user, hidden, extra)`). Its last SELECT lists database rules that still check only the role.
- Manage Users > Pages: own-role pages untick → `hidden`; other-role pages tick → `extra` ("Tick every page" button). Old `lwb_admin_set_page_access` is used if the SQL is not run (other-role ticks then disabled).
- Shell: `menuFor(role,hidden,extra)`; `ERPShell.pageRole / pageRoleFresh(role)` = the role a page treats the user as (his own, or for a ticked other-role page that page's first non-admin MENU role). Guards in every page use it; `ERPShell.mount` still gets the real role. Data-auto pages use `page-role.js` (`lwbPageRole`). `LWBSales.start` returns `role` (page role) and `realRole`.
- Database: a ticked page passes these checks too: `lwb_sales_head` (sales-team / sales-tracking), `lwb_po_entry_user`, `lwb_godown_user`, `lwb_market_reporter`, `lwb_stock_keeper`, `lwb_can_view_stock`, `lwb_pc_user`, `lwb_sp_user`. Core tables (orders, dispatch, payments, bills, returns, inventory movements) have base RLS created outside this repo: those still check the role until updated.

## Tally Bill Check and private Cashbook (26 Oct 2026)

- SQL: `lwb_cashbook_tally_check_setup.sql` (after `lwb_user_extra_pages_setup.sql`). Menu group **Accounts**.
- `tally-check.html` (Admin + Accounts): Mohit asked (26 Oct 2026) to check every night that each dispatched PO has a Tally bill. Accounts chooses the Tally Sales Register export (Excel / CSV, several files allowed); it is **read in the browser only, Tally rows are not saved in the ERP**. Only Tally party name → ERP party links are saved (`lwb_tally_party_map`). Dispatched POs come from `lwb_tally_check_orders(from, to)`: status loaded / invoiced / dispatched / delivered, dated by `dispatch_assignments.loading_completed_at` (IST). ERP amount = internal ERP bill, else loaded qty × rate, else order total. The register has no PO number (Narration empty), so matching is party + date (bill dated dispatch day or next day) + amount; Tally = ERP or ERP + GST 5/12/18/28/40% counts as matched (Mohit did not say yet whether Tally amounts include GST). Several POs / bills for one party and day (Tally makes one bill per brand: voucher types COCA COLA, RAJNIGANDHA) are compared as day totals. Results: Bill missing in Tally, Amount differs, Tally bill with no ERP PO, Matched; Excel export.
- `cashbook.html` = Mohit's own Cashbook app (uploaded 26 Oct 2026), **kept the same on purpose** ("same to same"); do not redesign it. Only change: data lives in `lwb_cashbook` (one JSON row with a version) instead of browser localStorage, through `cashbook-erp.js`. The table has no grants; only `lwb_cashbook_*` SECURITY DEFINER functions, which open for an active Admin (unless Cashbook is unticked for him) or a user ticked "Cashbook" in Manage Users > Pages. A save sends the version it started from; if someone (or another tab) saved first, both changes are merged in the browser (books / entries / parties by id; the same field changed on both: this screen wins) and saved again (26 Oct 2026: Mohit's new books went missing with two Cashbook tabs open). Other users' changes appear within 20 seconds. Its short codes / 2006 year display stay. Passwords: Mohit asked (26 Oct 2026) for ONE password only, so setup asks one password and it opens everything with admin rights; passwords 2 / 3 and the separate admin login were removed (an old password 1 keeps working). The ERP still keeps a copy before the books are ever emptied (and one every 15 minutes, newest 300), and an ERP Admin who is also Cashbook admin restores it from Cashbook > Backup > Earlier copies. Moving old data: Backup in the old Cashbook file, then Restore in the ERP Cashbook.
- Driver cash in the Cashbook (26 Oct 2026, `lwb_cashbook_driver_cash_setup.sql`): a book's "Driver cash (ERP)" button lists driver-reported payments (`lwb_delivery_reports.cash_reported`, last 15 days) not yet in the Cashbook. "Add as Cash In" opens the normal Cash In form filled (amount, date, party via the Cashbook's Tally name links, mode, remark with driver + PO); the saved entry keeps `erpRef` = report id so it leaves the list. "Skip" stores the id in `state.erpSkip`. Read-only on the ERP side: driver reports, payments and ledgers are not changed.
- Stronger Cashbook + Tally queries (26 Oct 2026, `lwb_cashbook_secure_setup.sql`, run after the two files above). Mohit asked for full history, a private link, no one else seeing the page, and Tally duplicate / missing popups kept as queries until both sides are verified.
  - History: every save is diffed in the database against the data before it (`lwb_cashbook_audit_diff`) into `lwb_cashbook_audit` (who, when, action added / changed / verified / reported / change requested / request rejected / deleted / book added / book deleted, changed fields, old and new entry). No grants on the table; read only through `lwb_cashbook_history(key, party, entry)`. Cashbook shows it under **History** (filter by party, search), **Change history** in the party ledger, and **History** in an entry's window. Empty boxes saved as "" / 0 / false are not counted as changes.
  - Secret link: every `lwb_cashbook_*` function now takes `p_key`; the versions without a key are dropped. After Admin uses **Secret link** in the Cashbook (ERP Admin only), only a SHA-256 of the key is stored in `lwb_cashbook.link_key_hash` and nothing answers without the key (shows "Private page"). The page takes the key from `#k=...`, remembers it in localStorage `lwbCbKey` for that browser (refresh / new tab keep working; pasting the link into an open Cashbook tab reloads it) and removes it from the address bar. Lost link: in the SQL Editor `UPDATE public.lwb_cashbook SET link_key_hash = NULL WHERE id = 1;` then make a new one. Cashbook is `hide:1` in the ERP menu (not in menu, search or dashboard; still tickable in Manage Users).
  - Screen: name + time watermark over the page, page blurs when the tab is not in front, Cashbook locks itself (password again) after 5 minutes without use. Screenshots cannot be blocked in a web page; the watermark shows whose screen it was.
  - Tally Bill Check: rows that are exact copies (same bill no., party, date, amount, voucher type) are removed and shown in a popup; the same bill no. on different bills (same voucher type and financial year) and same party/date/amount without bill no. are shown but kept. After each check a popup gives the counts, and every non-matched row is synced to `lwb_tally_queries` (`lwb_tally_queries_sync`): key `po|<PO nos>` or `bill|<party>|<vtype>|<FY>|<bill no>`. Queries in the checked dates that are no longer found are closed "Matched in the check of …" (they reopen if they show again); Admin-closed ones stay closed. **Open queries** card: Accounts / Admin write the reason (status "Reason given"), only Admin closes ("Verified by Admin").
- Party Master parties in the Cashbook (26 Oct 2026, Mohit said YES, `lwb_cashbook_erp_parties_setup.sql`): when the Cashbook opens it reads `lwb_customer_master.customer_name` through `lwb_cashbook_erp_parties(p_key)` and adds names it does not have (compared without case / punctuation) to the Cash In party list, marked `erp: true`. `state.erpParties` keeps the names already handled, so a party deleted in the Cashbook is not added again.
- Cashbook code word (26 Oct 2026, Mohit asked for a short code like 401 instead of the long link; `lwb_cashbook_code_setup.sql`): the secret-link key can now be a 3–64 character code. Admin sets it in Cashbook > **Code word**. It is typed in the ERP top-bar **Module Search** + Enter (no module matches it, so `erp-shell.js` opens `cashbook.html#k=<code>`), or in the box on the Cashbook "Private page". The browser then remembers it. Server-side check is unchanged (`lwb_cashbook_ok`, SHA-256 only); the login must still be Admin / ticked. A short numeric code is easy to guess for someone who already has Admin access; Mohit chose convenience.

## Driver phone view and return photos (26 Oct 2026)

- `driver-delivery.html` on a phone: short order cards (tap a card to open), bottom bar To Deliver / Loading / Delivered / All with counts, compact popup, fixed Submit bars that step aside while the keyboard is open (`erp-shell.js` `watchKeyboard()`, now also used for the DRIVER role).
- Return tab: each SKU line is a card (SKU, CS + PCS + Reason, rate, amount). 1 to 10 photos are required (📷 Take Photo opens the camera, 🖼 Gallery), resized to 1280px JPEG and uploaded to the private bucket `lwb-return-photos`.
- SQL: `lwb_driver_return_photos_setup.sql` (run once): `photo_paths` column, bucket + policies, `lwb_driver_submit_delivery_return_with_photos` (wraps the existing submit; return is saved only with its photos), `lwb_office_driver_return_photos` for `driver-returns.html`, which shows the photos as thumbnails (tap to enlarge).
- PCS per Case for driver returns: `lwb_driver_return_pcs_fix.sql` adds `lwb_sku_pcs_per_case(sku_name)` (SKU Master value, else the "1X12" part of the SKU name) and uses it in `lwb_driver_return_options` / `lwb_driver_submit_delivery_return`, so PCS is never locked for SKUs whose SKU Master PCS per Case is empty.
- Return edit / approval: `lwb_driver_return_edit_setup.sql` adds status CANCELLED, `lwb_driver_list_order_returns`, `lwb_driver_cancel_delivery_return`, `lwb_driver_edit_delivery_return` (old return → CANCELLED, changed one saved as a new PENDING return), lets Sales Head (MANAGER) approve / reject on Driver Returns Approval, and makes `lwb_driver_return_options` count only APPROVED returns in `return_deduction` / net (`pending_deduction` shown apart). Driver collects the full amount until a return is approved.

## Return notifications: urgent popup + click opens page (2026-10-27)
- erp-operations-notifications.js: every bell row with a page opens it (marks read). Routes by type: driver returns → driver-returns.html?order=<id>; driver's return result / loading → driver-delivery.html?order=<id>[&tab=return]; godown → godown-report; market → market-report; loading dispatch → loading-dispatch / transport; orders → my-sales#orders / warehouse-orders. First page the login can open (erp-shell passes menuForMe pages).
- Unread DELIVERY_RETURN_PENDING / _OPERATIONS pop up on every page ("Verify now" / "Later"), again 15 min after Later (localStorage lwbReturnSnooze), not on driver-returns.html.
- driver-returns.html?order=<id> shows only that order (banner + Show all). driver-delivery.html?order=&tab= opens the order.
- lwb_return_notification_cleanup.sql: trigger on return status — CANCELLED deletes that return's office notifications (same order, created within 5 s of the return), APPROVED/REJECTED marks them read. Plus one-time clean-up.

## Driver order card shows return status (2026-10-27)
- driver-delivery.html: after the order list loads, the driver page calls lwb_driver_list_order_returns for each loaded order (loadReturnSummary). Each card then shows "✅ Return ₹X approved", "⏳ Return ₹X waiting for approval" and "❌ Return ₹X rejected: reason", plus Collect ₹(loaded value − approved). The payment line now says "Payment verification pending" so it is not mixed up with return approval.
- erp-operations-notifications.js: DELIVERY_RETURN_APPROVED / _REJECTED pop up once for the driver, with "Open order" (opens that order's Return tab, marks the notification read). No SQL needed.

## Driver payment (notes + UPI photo), Driver Collections, godown receive (2026-10-27)
- SQL: `lwb_driver_payment_setup.sql` (after `lwb_return_notification_cleanup.sql`, 4 rows true). New columns on `lwb_delivery_reports` (cash_amount, cash_notes jsonb, online_amount/mode/reference/photo_paths, payment_status PENDING/VERIFIED/REJECTED + reviewer) and `lwb_driver_delivery_returns` (goods_received_at/by/note). `payment_mode` now also allows CASH+UPI / CASH+BANK / CASH+CHEQUE.
- driver-delivery.html: order cards have a "💰 Payment" button (next to Return) that opens the Delivery tab at the payment entry (change form if already reported). Payment box = Net / Received / Outstanding at the top, Cash note count (500/200/100/50/20/10 with − / + buttons, plain text boxes so no spinner / mouse-wheel change, + coins) with auto total, UPI/Bank/Cheque amount + reference + 1–3 screenshot photos (bucket lwb-delivery-pod, path uid/order/upi-*.jpg). Submit goes through `lwb_driver_submit_delivery_with_payment` (old submit + `lwb_driver_save_payment`). After delivery the driver sees the payment and can correct it until Accounts verifies. Unpaid remainder = outstanding. Cards show "💰 Received • Outstanding • status".
- driver-collections.html (Admin / Accounts / Sales Head, menu Delivery): To verify / Outstanding / Verified / Rejected; Verify or Reject (reason) via `lwb_review_driver_collection`, which notifies the driver (DELIVERY_COLLECTION_VERIFIED/_REJECTED). Verify does NOT post ledger / Cashbook / Tally. Cashbook "Driver cash (ERP)" now takes only the cash part.
- Return approved → trigger `trg_lwb_return_approved_notify`: DELIVERY_RETURN_RECEIVE to WAREHOUSE (urgent popup "📦 Receive returned goods", snooze lwbReceiveSnooze) and DELIVERY_RETURN_DEDUCTED to Accounts/Admin (bill, return cut, collect). driver-returns.html Approved tab: "📦 Goods received" button (warehouse/manager/admin, `lwb_receive_return_goods`), which marks the receive notification read.
- Fix (27 Oct 2026): `lwb_driver_payment_photo_fix.sql` adds storage policy `lwb_delivery_pay_photo_upload` so drivers can upload `upi-*` payment photos in `uid/order_id/` for an order assigned to their phone or reported by them, any order status, until the payment is VERIFIED (the old POD policy needs status loaded / invoiced).

## Loading workflow: Godown Manager, Vehicle Loaded, Tally invoice no. (2026-10-27)
- SQL: `lwb_loading_workflow_setup.sql` (after `lwb_driver_payment_setup.sql`, last SELECT 6 rows true).
- PO Approval & Driver / Transport Assignment: "Godown Manager (Loading)" dropdown of active WAREHOUSE logins (`lwb_godown_managers()`), saved as `dispatch_assignments.loading_manager_id` + `loading_person` (name). Free-text box stays until the SQL is run. Assignment bell (`lwb_notify_loading_assignment`) now goes to that Godown Manager only (all godown staff when none chosen), Sales Head and the driver; the old manager gets "Loading moved" on a change.
- Loading & Dispatch: WAREHOUSE opens on "My Vehicles to Load"; only the assigned Godown Manager (Sales Head / Admin always) can Start / "✅ Confirm Vehicle Loaded" (screen check + trigger `trg_lwb_orders_loading_guard` on orders.status). Status stays `loaded` (shown "VEHICLE LOADED").
- Status → loaded: `trg_lwb_notify_vehicle_loaded` sends TALLY_BILL_PENDING to Accounts (urgent popup "Make Tally bill" until the invoice no. is saved) and VEHICLE_LOADED to Sales Head + Admin.
- Tally Bill & Invoice No. (`accounts-invoice.html`, now in menu Accounts): Accounts enters the Tally invoice no(s) (comma for several brand bills) + date via `lwb_save_tally_invoice`. Table `lwb_tally_invoices` is readable only by Accounts / Admin. First save marks TALLY_BILL_PENDING read and sends TALLY_BILL_DONE (no number) to Sales Head + Admin. orders.status is not changed.
- Driver: `lwb_driver_my_delivery_orders()` wraps `lwb_driver_list_delivery_orders()` (now not executable by logins) and drops a driver's order 12 hours after its delivery report; restrictive policy `lwb_delivery_report_driver_12h`; bell and driver page show only the last 12 hours of notifications.
- Responsibility: driver returns approved / rejected by WAREHOUSE (Godown Manager), Sales Head or Admin (Accounts view only; Accounts no longer get DELIVERY_RETURN_PENDING, filter trigger `trg_lwb_notification_route_filter`). Driver payments verified by Accounts or Admin only (Sales Head views).
- Sales Head copy: deferred trigger `trg_lwb_notify_sales_head_copy` copies every order notification (with order_id) of other logins to active MANAGER users as `CC_<type>` unless they already got one of the same kind for that order in the transaction. CC rows open the same page and never pop up. Errors are swallowed so they never block a save.
- Transport assignment popups (2026-10-27, no SQL): driver gets a one-time "🚚 New Transport Assignment" popup (LOADING_ASSIGNMENT_DRIVER, "Open order"). The assigned Godown Manager gets an urgent "🚛 Vehicle Loading Assignment" popup (LOADING_ASSIGNMENT_DISPATCH titled "Load This Vehicle"; again 15 min after Later, localStorage lwbLoadSnooze) until he opens that order on loading-dispatch.html (?order=<id> opens it and marks the notification read).
- PO Approval (2026-10-27, no SQL): Sales Head can change an approved PO (SKU, cases, rate, weight, note) until loading starts: footer button "Save Changes" (`canEditItems`), status and Driver / Vehicle stay; Cancel only while pending. List rows of approved POs have "🚚 Transport" (opens the order at Driver / Vehicle / Godown Manager) and "🖨 Print" next to Review / View. PO print is now A4 portrait with larger text and a "LUXURY WRIST BRAND" heading. Salesman's own change before approval was already there (My Sales > Modify Order).
- 🚚 Transport button (2026-10-27): opens the review modal in `transport-only` mode (CSS class on #reviewModal): a 620px popup with party / CS / KG / ₹ line, the Driver / Vehicle / Godown Manager / Mobile / Transport fields, and Close + Save in the footer; it closes 1.5 s after a successful save. Review / View still open the full modal.

## PO Print = Delivery Challan format (2026-10-27)
- 🖨 Print on PO Approval now prints a "DELIVERY CHALLAN / Order Bill" on A4, matching the format Mohit shared: Order No, Customer, Transportation, Date & Time, Sales Person, Total Items; a line with Godown Manager, Driver (mobile) and Vehicle No; SKU table with Qty, Rate, Amount, Unit Wt, Total Wt; totals with KG; Amount in Words; manager note if any.
- Footer still says it is not a GST invoice; the Tally bill is separate.
- Update: the challan now prints A4 **landscape**. If a PO has no saved Driver / Vehicle / Godown Manager, Print asks first: "🚚 Assign now" opens the Transport popup, "Print without them" prints with "—".

## Tally bill amount, credit / debit notes, money due per invoice (2026-10-27)
- SQL: `lwb_tally_bill_flow_setup.sql` (run after lwb_loading_workflow_setup.sql, lwb_driver_payment_setup.sql, lwb_cashbook_secure_setup.sql).
  Adds `lwb_tally_invoices.amount`, table `lwb_tally_notes` (CREDIT / DEBIT, Tally note no., date, amount, reason; cancelled, never deleted),
  `lwb_save_tally_bill` (wraps lwb_save_tally_invoice + amount), `lwb_save_tally_note`, `lwb_cancel_tally_note`,
  `lwb_tally_bill_status(p_days)` (Accounts / Admin) and `lwb_cashbook_invoice_due(p_key)` (Cashbook). Both read the internal `lwb_tally_bill_rows`.
- Due = Tally bill amount − credit notes + debit notes − money drivers reported (rejected payments left out). No Tally bill amount yet: ERP net (loaded × rate − approved returns).
- accounts-invoice.html: every row shows the driver's delivery report (Delivered / Part delivered / Not delivered / On the way); the order status stays "loaded" after delivery.
  Tabs Tally bill pending (inline invoice no. + date + amount + Submit; loaded POs, or dispatched / delivered in the last 30 days) /
  Money to collect / Credit note pending (approved return not yet covered by credit notes) / All. The PO modal keeps ERP bill create + print and lists the notes.
- tally-note.js: shared credit / debit note popup. Driver Collections opens it after Verify when a return still needs a credit note (or a delivery with a return is short);
  Driver Returns opens it for Admin after Approve.
- cashbook.html: "Money due (Tally bills)" button in a book (Cash In pre-filled with the due amount); Driver cash list shows the Tally bill no. and due.
- tally-check.html: first matches the bill no. Accounts entered against the register (amount must equal the amount entered), then the old party / date / amount match.
  New result "Bill no. entered, not in Sales Register" (query kind no_tally). Rows matched by party / date with a different bill no. are flagged.
- Receiver name optional (27 Oct 2026, Mohit): `lwb_driver_receiver_optional.sql` relaxes `lwb_delivery_proof_required` to POD photo only and removes the receiver check from `lwb_driver_submit_delivery` (string replace on its current definition). driver-delivery.html shows "(optional)". POD photo is still required for Delivered / Partial.
- POD photo optional (27 Oct 2026, Mohit, after a POD upload RLS error on LXY-00013 he said to leave the upload fix): `lwb_driver_pod_optional.sql` drops `lwb_delivery_proof_required` and switches off the "POD photo required" test in `lwb_driver_submit_delivery` (regex on the live definition). driver-delivery.html: photo "(optional)"; if a chosen photo fails to upload, the driver is asked to submit without it. A draft fix for the upload RLS (SECURITY DEFINER check `lwb_driver_can_upload_pod`) is on branch `driver-pod-upload-fix`, not merged or run.
- Delivery and Payment separate (27 Oct 2026, Mohit): driver popup has its own **💰 Payment** tab. Delivery tab = status, receiver (optional), POD (optional), note → "Submit Delivery" calls `lwb_driver_submit_delivery` with no collection. After a Delivered / Partial submit the Payment tab opens with the payment form (note count, UPI + photo, outstanding) → `lwb_driver_save_payment`. Before delivery the Payment tab says "Submit the delivery first". Cards show "💰 Payment not entered • Outstanding ₹…" until a payment is saved. `lwb_driver_submit_delivery_with_payment` is no longer used by the page.

## Tally bills in sub-firm names (2026-10-27)
- SQL: `lwb_tally_subfirm_bills_setup.sql` (after lwb_tally_bill_flow_setup.sql). Adds `lwb_tally_invoices.bills` jsonb [{firm, no, amount}]
  and `lwb_save_tally_bills(p_order_id, p_invoice_date, p_bills, p_note)`: invoice_no = the numbers joined, amount = total.
  A bill no. is unique per firm (each Tally company numbers its own bills). A sub-firm used is linked to the PO's party in `lwb_tally_party_map`
  (refused if it is already linked to another party), so money, notes, Cashbook and Tally Bill Check stay under ONE main party.
- accounts-invoice.html: one line per Tally bill (firm from the party + its linked sub-firms, invoice no., amount), "+ Sub-firm bill" adds a line.
- tally-check.html: a bill no. matches only a register row of that firm or of a Tally name linked to the PO's party; "same bill no. twice" is checked per file (one file = one Tally company).

## Tally bills from Accounts show in the Cashbook automatically (2026-10-27)
- SQL: `lwb_cashbook_erp_bills_setup.sql` → `lwb_cashbook_erp_bills(p_key)` (last 365 days, bills with an amount; lines, credit / debit note totals).
- cashbook.html `erpFeed()` adds each bill line to `tallyFeed()` under the PO's MAIN party (tallyMatch of the ERP party name), so it shows in
  Outstanding, the party ledger (chip "ERP · PO …"), and the Cash In "Pending bills" list. Credit notes minus debit notes go on the first line as "Credit note".
  A line whose bill no. + amount is already in the imported Tally register is skipped (no double count).
- "Money came: Cash In" (Money due list) and Driver cash "Add as Cash In" select the pending bill when exactly one fits, keeping the amount received.

## Tally Party Mapping: sub-firm -> main party, once (2026-10-28)

- New page `party-mapping.html` (Accounts > Tally Party Mapping, admin/accounts). It edits the same `lwb_tally_party_map` table that Tally Bill Check and the sub-firm bill lines use, through `lwb_tally_party_maps` / `lwb_tally_set_party_map`. No new SQL for the page.
- Three ways to map: type a main party + its sub-firms; choose the Tally Sales Register file (every name that is not an ERP party and not mapped yet is listed, pick the main party, Save all filled); or Excel export / import ("Tally Party (Sub-firm)", "Main Party (ERP)"). The main party must be in the ERP Party Master. Moving a firm that is already under another party asks first. × removes a link.
- Cashbook: `lwb_cashbook_party_maps_setup.sql` (`lwb_cashbook_party_maps(p_key)`, read only). `tallyMatch` uses it after the Cashbook's own saved Tally map, so imported register bills and ERP bills of a sub-firm go to the main party (chip "party mapping").
- Bulk (Mohit, 28 Oct): the upload takes the Tally **List of Ledgers** too (Name / Party / Ledger column, else the first column), not only the Sales Register. Every name is listed in tabs Need mapping / Mapped or skipped / Same as ERP party; the main party is chosen from the ERP list (a name not in the Party Master is refused), a close ERP name is pre-filled as "suggested · check", and Skip marks a non-party ledger (saved as skip, customer_name NULL). "Download to fill in Excel" gives the list for Import Excel; blank main-party rows are ignored on import.
- Rows (Mohit, 28 Oct): the page now keeps the full Tally party list (`lwb_tally_party_list_setup.sql`: table `lwb_tally_parties`, `lwb_tally_party_list()`, `lwb_tally_add_parties(text[])`, `lwb_tally_remove_party(text)`, all gated by `lwb_tally_check_user()`). Accounts adds names once (paste or file); every Tally party is a row with a Main party box (ERP list only) that saves on change. Tabs: Main party not set / Mapped / Skipped / All. The "one main party, many sub-firms" form and Excel stay below. Names already linked show even without the SQL.

## PO sales vs Tally sales, Tally stock vs ERP stock (2026-10-28)

- Tally Bill Check now shows at the top: PO sales (ERP, dispatched POs in the dates), Tally sales (Sales Register, skipped names left out) and the difference, split into GST on matched bills and "Not explained" (red when over ₹1). "Party wise: PO vs Tally" lists each party's PO total, Tally total and unexplained difference (Excel has a Party wise sheet). The result popup counts parties that differ.
- New card "Tally stock vs ERP stock": choose the Tally Stock Summary; items matched by name with `lwb_live_stock` (saleable pcs). A Tally quantity in box / case / ctn is compared with ERP cases, else pieces. Shows Quantity differs / In Tally only / In ERP only. Read only, no SQL.

## Money Overview for Accounts (2026-10-28)

- New page `money-overview.html` (Accounts > Money Overview, admin/accounts), data from `lwb_accounts_money(p_days)` (`lwb_accounts_money_setup.sql`, read only): every loaded PO of the last 120 days from `lwb_tally_bill_rows` plus delivery time, collection time, verify time, payment status, driver and vehicle.
- "Right now": 1 Loaded, Tally bill pending · 2 Bill made, not delivered yet · 3 Money with drivers (collected, payment PENDING) · 4 Outstanding with parties (over 30 days in red) · 5 Received (verified + Cashbook). Period strip (Today / Yesterday / 7 days / month / dates): bills made, delivered, driver collected, verified, Cash In at office.
- Lists: Outstanding party wise (aging 0–7 / 8–30 / 30+, expand to bills), Money with drivers (driver wise, link to Driver Collections), Not delivered yet, Tally bill pending (link to Tally Bill & Invoice No.), All POs; Excel of each.
- Cashbook: when this browser has the Cashbook key (`localStorage.lwbCbKey`) and the user can open the Cashbook, `lwb_cashbook_load` is read: Cash In entries with an invoice no. of an ERP bill (not driver cash added from the ERP, `erpRef`) reduce that bill's outstanding; Cash In entries not from drivers are the "Cash In at office" figure. Nothing is written.

## Complaint Box (29 Oct 2026)

- SQL: `lwb_complaint_box_setup.sql` (run once; check = 4 rows, all true). Tables `lwb_complaints` + `lwb_complaint_replies`, private bucket `lwb-complaint-photos`.
- `complaint-box.html` (every role, menu item under Dashboard): any login raises a complaint / query (Market, Godown, Driver / Delivery, Accounts / Payment, Other) with optional PO, party, photo, Urgent.
- RLS: a login reads only his own complaints; Admin + MANAGER read all. Writes only through `lwb_complaint_add(p)` and `lwb_complaint_reply(id, body, status)`.
- Status OPEN (waiting for office) → ANSWERED (office replied) → RESOLVED. Staff reply sends it back to OPEN; staff can tap "Problem solved"; a reply on a solved one opens it again.
- 🔔 COMPLAINT_NEW / COMPLAINT_REPLY / COMPLAINT_CLOSED to Admin + Sales Head; COMPLAINT_REPLY / COMPLAINT_RESOLVED to the raiser. Bell and popup open `complaint-box.html?id=N` (from "CMP-N" in the message).
- Dashboard Verify / Quick Actions: "Reply to complaints" (Admin / Sales Head, OPEN from others) and "Reply on your complaint" (any other role, ANSWERED).

## Website launch checklist (29 Oct 2026)

- Public pages: `index.html`, `privacy.html`, `terms.html` (style `assets/legal.css`), branded `404.html` (Cloudflare Pages serves it for any missing page).
- Homepage YouTube video (20 Nov 2026): "Watch our story" card in Awards & press, video id MdLvoDhWPn8, autoplays muted + loops when scrolled into view (youtube-nocookie embed, poster from i.ytimg.com until it loads). To change: edit data-id + links.
- Homepage awards (20 Nov 2026): `assets/home/awards-wall*.jpg` photo of the certificates wall + list (Flipkart Platinum/Gold Seller, Times of India, Flipkart Stories) under the Flipkart card; Times of India card uses `assets/home/times-of-india*.jpg` (clipping from the 22 Dec 2023 PDF Mohit shared).
- Homepage "Featured on Flipkart Stories" section (20 Nov 2026): banner image `assets/home/flipkart-story.jpg`, links to the Mar 2023 Flipkart Stories article; figures are as reported there.
- Homepage redesign (20 Nov 2026): `index.html` rebuilt mobile-first in the login page's teal + gold theme (Cormorant Garamond + Montserrat), sections Hero+stats, About, Brands, Business, Gallery (filter chips, first photos + "View all", tap-to-enlarge viewer), Contact. Logo file `assets/home/lwb-logo.webp` (same image as the login page).
- Homepage Gallery (30 Oct 2026; 20 Nov 2026: added fleet, brand cabins, conference room, accounts desk and removed look-alike duplicates): 16 warehouse / office photos in `assets/gallery/` (1800px, metadata and GPS removed) with 720px copies in `assets/gallery/thumbs/`. `index.html` shows them in a `#gallery` section (Facility, Warehouse Floor, Office & Dispatch, Stock on Hand) with a tap-to-enlarge viewer (swipe / arrow keys); hero background uses `05-warehouse-floor-1.jpg`. To add a photo: put both sizes in those folders and add one `gallery-item` button.
- `_headers`: every page gets `X-Robots-Tag: noindex` (ERP stays out of Google) except `/`, privacy, terms, robots, sitemap and `og-image.png`; plus HSTS, nosniff, SAMEORIGIN framing and referrer policy.
- `robots.txt`, `sitemap.xml`, `og-image.png` (1200×630 social preview), `favicon.ico` / `favicon-32.png`. Absolute URLs use `luxury-wrist-brand.pages.dev`: change them in `index.html` (canonical, og:url, og:image), `robots.txt` and `sitemap.xml` when a custom domain is added.
- Analytics: turn on Cloudflare Web Analytics in the Pages project (no code, no cookies, so no cookie banner needed).
- Homepage "WhatsApp Us" = office 9274382694; "Call Us" list (office, Coca-Cola sales Harsh / Vishal, Rajnigandha sales Vinas, accounts Yogesh) uses tel: links.

## Party Call List: parties with no order in time (29 Oct 2026)

- SQL: `lwb_party_call_list_setup.sql` (after the sales team SQL; check = 4 rows, all true). Column `lwb_customer_master.order_every_days` (1-90, blank = not on the list), table `lwb_party_calls` (read: Admin / Sales Head all, salesman own calls + calls on his parties; writes only via `lwb_party_call_save(p)`).
- `party-calls.html` (menu Sales, roles admin / manager / sales). Call List: parties whose last order (not cancelled) is N+ days old or never; salesman = his assigned parties, Admin / Sales Head = all (filter by salesman, "Office" = no salesman). Each card: 📞 Call (`tel:+91`), WhatsApp, + PO, Save call result: Order taken / Will order later (date 1-30 days, hidden until then) / No order (reason required) / Not reachable.
- A party called today moves to "Called today" and comes back the next day if still no order; a new PO removes it.
- Call Report (Admin / Sales Head; salesman sees "My Calls"): date range, caller, result, "Why parties did not order" counts, Excel. Set Order Days (Admin / Sales Head): per party box or tick many + "Set for selected" (`lwb_set_party_order_days`).
- Dashboard Verify / Quick Actions: "Call parties: no order in time" with count (`lwb_party_call_due_count`). No bells; orders, stock, ledger and Tally are not changed.

## Compact workspace for all roles (29 Oct 2026)

- `order-entry.html`: `compact-entry` is a presentation class for every allowed role; `sales-entry` remains SALES-only for existing role restrictions and saved vehicle behavior. Admin / Sales Head get the same compact mobile SKU cards, transport chips, total weight and fixed Submit Order bar. Date, company, sales person, slab and vehicle controls stay in More options; landing / margin is opt-in. Print temporarily expands metadata. No SQL or calculation changes.
- Shared `erp-shell.css` / `erp-shell.js`: compact spacing on the 43 pages using the shell, smaller header / bell, searchable mobile side menu, role-specific phone shortcuts respecting per-user page access, keyboard-aware footer and contained report-table scrolling. Driver keeps its existing bottom navigation. Public landing / legal / login pages and standalone Cashbook are outside this shared shell.
- `erp-operations-notifications.js`: removed automatic notification dialogs and repeated reminders. All notification rows, unread counts, routes and manual read controls remain in the bell. Explicit action errors / confirmations remain. Removed the shared observer that duplicated inline save successes as toasts.
- `_headers` revalidates the shared UI assets and PO Entry after deploy.
- Verification: JS syntax and diff checks; local browser mock (no production calls / writes) at 390px and 1280px for Admin / SALES PO entry, PO Approval, Dashboard, Inventory and warehouse Loading. PO entry: 40×640 + 50×520 = ₹51,600; 90 cases / 1,810 kg. PALLET: 1 pallet = 100 cases, ₹64,000 / 1,900 kg with the mock SKU. Sidebar stock search and quiet notification count verified. Other module checks are layout-shell checks, not a full live workflow verification. Real-device login / populated business data should still be checked by staff.

## Dashboard card layout correction (29 Oct 2026)

- User screenshot showed KPI groups squeezed side by side, overlapping labels / sales amounts, and the search icon over its placeholder. `dashboard.html` now uses a grid with individual metric cards (groups are display:contents), slate / green / amber / blue / red accents, wrapping labels and separate footer text; very long money values span the phone row. Search restores 40px left padding. Compact name + role badge replaces the long role explanation.
- Removed the Dashboard Quick Access section and its renderer. `erp-shell.js` does not create the fixed bottom shortcut bar on Dashboard, including after page-access refresh. Other pages keep their quick menus; Pending Work, module search and the side menu remain.
- `_headers`: Dashboard HTML revalidation added.
- Verification used actual Dashboard startup/rendering with a local read-only Supabase mock and the exact `dashboard.html` filename (so production page-specific selectors apply). Populated Admin / Manager fixtures checked at 320 / 390 / 1280 CSS-pixel frames, including ₹1,64,970 and ₹1,23,45,67,890. No metric overflow / text overlap / page horizontal overflow; no Dashboard bottom nav or Quick Access list; zero mock writes and no JS errors.

## Dense PO Entry — five SKU cards (29 Oct 2026)

- Removed Party's usual SKUs UI and its renderer / quick-add helper; party last-rate lookup and rate autofill are retained. Removed Entry help. Admin / Manager landing-and-margin toggle moved inside More options.
- Phone SKU cards use two short rows: SKU / remove, then Qty / Rate / Amount. Direct Vehicle CS mode also includes Pallet in the second row. Mobile rate ± buttons are hidden; rate is edited directly in its numeric field. Card padding / margins, Add SKU, total-weight and share spacing reduced. Informational stock / rate hints stay out of the compact row; low-stock and below-slab warnings still appear. Per-role restrictions, save logic and calculations are unchanged.
- Browser test with actual order-entry.html filename and mocked read-only Supabase: five populated cards are 99 CSS px high, and all five fit in the SKU-list viewport at 360×740 / 390×844; checked desktop 1280×900 and SALES / Admin roles. Direct Vehicle stays at 99px. Totals = 150 cases / ₹83,800 / 2,320 kg; rate edit 640→650 makes ₹84,200. No horizontal overflow or JS errors, zero writes.

## Phone Web Push (29 Oct 2026)

- Live Supabase migration `lwb_phone_web_push` applied; `lwb-web-push` Edge Function deployed and bootstrap succeeded (enabled=true, key pair generated inside server). Trigger on new ERP notifications and retry cron are installed; cron verification succeeded. No phones subscribed yet at server verification.
- `erp-push.js` adds Enable phone alerts / Test / Turn off inside the existing bell. No unsolicited in-page dialogs. `sw.js` handles encrypted phone pushes, recipient/device identity checks, same-origin clicks and post-login destinations. Explicit logout unsubscribes. `warehouse-orders.html?order=…` opens the authorized PO. Existing bell routes and recipients are preserved.
- Login reminder (2 Nov 2026, Mohit asked): on a phone (Android / iPhone UA), if server push is ready and this login has no active subscription, `erp-push.js` shows a "Turn on phone alerts" popup (Later / Allow) once per app open / login (sessionStorage `lwb-push-asked-<user>`, cleared on sign-out). Allow subscribes straight from that tap. If notifications are blocked, it shows Settings steps instead (no OS prompt possible). Desktop and already-on phones see nothing.
- Idle logout fix (2 Nov 2026, Mohit: no notifications after enabling): the 15-minute idle logout (and any expired session) fired SIGNED_OUT, which made `erp-push.js` unsubscribe the phone, so alerts died a few minutes after Enable. Now only a Logout tap (erp-shell.js sets localStorage `lwbPushLogout`) or a different user's login disconnects the phone; idle logout keeps alerts on.
- Android permission fix (2 Nov 2026, Mohit: Enable phone alerts did nothing in the Play app): manifest lacked androidbrowserhelper's `NotificationPermissionRequestActivity`, which Chrome needs to show Android 13+'s Allow dialog inside a TWA. Added it plus a status-bar `SMALL_ICON` (drawable/ic_notification.xml). Needs a new AAB upload to Play.
- Android manifest declares POST_NOTIFICATIONS, so the signed APK must be updated on Android for notification permission delegation. Existing TWA DelegationService remains. See README_PHONE_PUSH.md for staff steps, safe bootstrap, privacy, delivery limits and recovery.
- Seven Node tests pass: endpoint validation, encrypted round-trip, routes, service-worker recipient gating/clicks, opt-in/rebind/logout behavior. Live unauthorized dispatch/bootstrap/test return 401; registration rejects unsafe endpoints; tables/ACLs/RLS and cron verified. Private keys never returned to the client or stored in Git. Real phone permission + Test are the final device verification.

## Compact workspace throughout ERP (29 Oct 2026)

- Removed static introductory instruction banners from Accounts, Customer Master, Payment Collection, Group Loading and Driver Delivery. Accounts no longer opens with the large yellow Tally instructions. Runtime error/status nodes and business scripts/IDs are retained.
- Shared screen-only layout across all 43 ERP pages: reduced nested main padding, cards, forms, modal padding and tables; phone summary cards use two columns; tabs scroll within their panel; input text remains 16px and touch controls at least 40px. Accounts amounts remain readable. Dashboard hero margins match the narrower page gutter. Print styles remain separate.
- Successful ERPShell.alert calls now give a short inline live-region acknowledgement instead of a blocking success dialog. Error alerts, confirmations and prompts remain. Phone Web Push, permissions and notification recipients are unchanged.
- QA: browser inspected static fixtures for all 43 pages at 360px, no page overflow. Populated read-only mock Order Entry at 360/390/1280: five 99px phone SKU cards, correct 150 cases / ₹83,800 / 2,320kg, no errors or writes. Populated Dashboard at 320/390/1280: no card overlap or page overflow, no quick-access/bottom nav. Accounts 390px: no yellow banner, two-column summaries and contained tab/table scrolling. Verified success feedback has no dialog, error opens dialog and delete still requires confirmation. Business-script and element-ID comparison passed for all five HTML edits; JS syntax, whitespace check and existing seven push tests passed. Live business transactions were not created for QA; this is a presentation update, not certification of every operational workflow.

## Admin / Sales Head direct PO approval (29 Oct 2026)

- New Supabase RPC `lwb_head_create_approved_po` creates the PO header and SKU rows atomically with status=approved, approved_qty=ordered_qty, loaded_qty=0, approved_by/created_by=auth.uid(), and server approval timestamp. Totals are calculated from submitted quantities/rates and current SKU Master weights. Pallet quantities validate against current master cases/pallet. Pending-review notification trigger is skipped by the approved status.
- RPC is SECURITY INVOKER with empty search_path; anonymous EXECUTE revoked, authenticated granted, then actual active user_profiles role must be admin/manager. Extra page access, supplied salesman name and user metadata do not confer auto-approval. No RLS or grants on business tables changed. Existing party/KYC insert guard still runs.
- Order Entry uses the RPC only for a new PO by actual Admin / Sales Head login (retained before page-role mapping); button reads Save & Approve PO. Ordinary salesman submissions still use pending_approval and existing review. Existing pending POs and edit flow are unchanged. Approved PO is ready for transport assignment, not loaded or dispatched.
- Migration `lwb_head_po_auto_approval` applied live. Live checks verified caller role guard for all existing profiles plus anonymous, without inserting orders; RPC privileges/search_path/invoker verified and security advisor has no finding for this function. Six isolated PostgreSQL (PGlite) tests cover both allowed roles, denied roles/inactive/login, server identities/totals, invalid and duplicate SKUs, pallet snapshots, transaction rollback on SKU insert failure, and unchanged salesman pending notifications. Browser preview uses mocks only; no live test orders created.

## Compact Transport + saved PO Print / Edit (30 Oct 2026)

- Transport form uses two compact columns on phone: Driver/Mobile, Vehicle/Godown Manager, full-width optional Transport. Existing driver selection autofills mobile and configured default vehicle/transporter. Removed static explanatory paragraphs and normal directory-count hints; runtime warnings remain. One short Save Transport action stays in the footer. Fixed shared modal height conflict so the phone footer covers the full viewport cleanly.
- New Print PO actions appear on non-cancelled order cards and review/transport footer, including pending POs. PO printing does not require driver allocation. Delivery Challan remains separately labelled and retains approval/assignment handling. Printing reads the current saved header, items and assignment for that exact PO; unsaved SKU/note/transport changes block printing. PO status and printed time appear on the copy; it remains distinct from the Tally invoice.
- Approved editable orders now say Edit PO in the list; Save PO stays available before loading. Existing loading lock remains. New Admin/Sales Head PO creation reveals direct Print PO and Edit PO links to that saved order, using the existing authorized order deep link. No business-table or permission changes.
- Verification: five Node VM tests cover latest saved print quantities/rates, pending PO vs challan eligibility, unsaved changes, cancellation, escaping and driver autofill. JS syntax and whitespace checks pass. Browser mocks verified 360/390px phone layout (two columns, 191px transport grid, 57px footer, no overflow/errors), driver/mobile/default vehicle autofill, Print PO without allocation, and editable review footer. No live business test orders or assignments created.

## Accounts Dashboard: cash in / out, bank deposit, night handover, bank check (30 Oct 2026)

- SQL: `lwb_accounts_dashboard_setup.sql` (after `lwb_party_payment_collection_setup.sql`). Page `accounts-dashboard.html` (menu Accounts > Accounts Dashboard, admin + accounts; Accounts phone bottom bar "Cash"; link card on the Dashboard for admin / accounts).
- Money lines are read from their own tables, never copied: Payment Collection (`lwb_tally_payments`), driver money once Office received / verified it (`lwb_delivery_reports`, cash part and UPI part), old `lwb_payment_collections` POSTED, plus new manual entries `lwb_acc_entries` (Cash In with a head, Cash Out / expense with a head, Bank Deposit, Cash from Bank). The private Cashbook is not read. ERP money counts on the India date it was entered / received at the office; entered after that day was closed → next day.
- Heads: `lwb_acc_categories` (seeded Food, Canteen, Salary, Labour charge, Maintenance ...; Accounts adds, Admin switches off). Banks: `lwb_acc_banks` (opening balance + "as on" date, Admin only after creation).
- Cash in hand: `lwb_acc_cash_at(date)` = last night's counted cash (or what came back in the morning) + cash lines after it. First opening cash set once on the page (`lwb_acc_set_opening`; again only by Admin). Night: Close Day counts notes, hands cash to an active Admin / Sales Head (`lwb_acc_close_day`, bell ACC_CASH_HANDOVER; short / extra → ACC_CASH_DIFF to Admin). Morning: "Cash received back" (`lwb_acc_cash_returned`). A closed day takes no more manual entries; Admin "Reopen" cancels the last close (`lwb_acc_reopen_day`).
- Bank check: every UPI / Bank / RTGS / Cheque receipt and every cash deposit waits until Admin verifies it with the bank chosen (`lwb_acc_verify`, `lwb_acc_verify_line`); only verified money counts in the bank balance. One unread ACC_BANK_VERIFY bell per Admin is kept up to date (triggers on new UPI/bank Payment Collection and driver online money; manual entries). Rejection → ACC_BANK_REJECTED to whoever entered it.
- Tests: `tests/accounts-dashboard` (PGlite). Browser check used a mocked client whose RPCs ran this SQL on PGlite; no live data was written.

### Accounts Dashboard round 3: staff ledger, bill photo, GST bill, DD/MM/YYYY date box
- SQL: `lwb_accounts_staff_setup.sql` (after `lwb_accounts_dashboard_setup.sql`). Staff master `lwb_acc_staff` (monthly salary, opening balance: + = to pay him, − = upad with him) and month salary rows `lwb_acc_staff_salary`.
- Salary paid / upad are normal Cash Out entries (heads Salary / Staff advance, `staff_link`) with `staff_id`; upad given back is Cash In head "Staff advance return". Staff ledger = opening + month salaries − paid − upad + returned (`lwb_acc_staff_list`, `lwb_acc_staff_ledger`).
- Entries now carry `photo_paths` (private bucket `lwb-acc-bills`, folder = user id, max 5), `gst_bill`, `gst_amount`, `gstin`. Page saves through `lwb_acc_add_entry2`; extras read through `lwb_acc_extras`.
- Every date on the page is a custom DD/MM/YYYY text box with a 📅 calendar button (`dateBox()`), so the phone / browser locale can not show MM/DD.
- Tests: 8 PGlite tests.
- Add entry form follows the Cashbook layout: Cash In / Cash Out, Date (DD/MM/YYYY) + Time, Party (type name or short code; staff, Party Master `lwb_customer_master`, names used before), Amount + Count notes, Remark, Category + Payment mode, "Bill no. · photo · GST" fold, Save & add new. Time and note count are saved in `lwb_acc_entries.entry_time` / `cash_notes`.

### Accounts Dashboard: vehicle-wise expenses (30 Oct 2026)
- SQL: `lwb_accounts_vehicle_setup.sql` (after `lwb_accounts_staff_setup.sql` and `lwb_fleet_master_setup.sql`). `lwb_acc_entries.vehicle_id` → `lwb_vehicles` (Vehicle Master). New OUT heads: Vehicle service, Tyre, Driver bhatta / food, Toll / Parking, RTO / Insurance / PUC, Vehicle washing.
- Cash Out: pick the vehicle in "Paid to" (type the number, spaces ignored); page saves through `lwb_acc_add_entry3` (vehicle only on Cash Out, not with staff). Vehicles tab = `lwb_acc_vehicle_report(from,to)` per vehicle and head, `lwb_acc_vehicle_ledger(vehicle,from,to)`, Excel.
- Tests: 9 PGlite tests (then 10 with cheques).

## Billing & Outstanding: one flow after loading, group party, party payment with advance (30 Oct 2026)
- Mohit asked: remove Money Overview, Tally Bill & Invoice No., Tally Bill Check, Tally Party Mapping from the Accounts menu (now `hide:1`; pages still open by link, Manage Users can still tick them) and give one clear flow.
- New page `party-billing.html` (Accounts > Billing & Outstanding, admin/accounts; Accounts phone bar "Bills"). Tabs: **Bills to make** (POs whose loading is signed, no Tally bill yet: one line per bill = bill-in name + invoice no. + amount + DD/MM/YYYY date, `lwb_save_tally_bills`), **To collect** (main-party wise: bills due, advance, to collect; expand = each bill with its names/amounts, credit note, Receive, Adjust advance, Ledger), **Payments** (party payments with their split; × undo a split, Cancel a wrong payment), **Party groups** (main party + bill names under it). `accounts-invoice.html` without `?order=` now opens this page; TALLY_BILL_PENDING bell opens `party-billing.html?order=`.
- Group party = the existing links `lwb_tally_party_map` (bill name / ERP party → main party). `lwb_party_parent(name)` follows them. Party Ledger (`lwb_party_ledger`) and `lwb_party_bills` now give every row on the main party; Tally bills are one ledger row per bill line ("bill in PRIYA TRADERS").
- SQL `lwb_party_group_billing_setup.sql`: `lwb_tally_payments.order_id` may be NULL with `party` (party payment, one row per mode as before); `lwb_party_allocs` = split of a party payment over POs. `lwb_order_office_paid` adds the split, so every due figure drops. RPCs: `lwb_party_receive(party,date,lines,allocs,remark)` (allocs NULL = oldest bill first, [] = all advance), `lwb_party_adjust(party,allocs)`, `lwb_party_unadjust(alloc_id)`, `lwb_cancel_tally_payment` (also cancels the split), `lwb_party_group_set(member,parent|NULL)`, `lwb_party_billing(days)` (one JSON for the page). Cash ≥ ₹2 lakh per receipt refused (269ST). `lwb_acc_lines` shows a party payment as Cash In "Party payment" of the main party. `lwb_save_tally_bills` accepts any bill name of the same group.
- `party-pay.js`: shared popup (party combobox, Cash/UPI/Bank/Cheque + note count, Oldest first / Choose bills / Keep as advance, advance adjust). Accounts Dashboard: "💰 Party payment" button; Cash In from a party with bills shows its bills and "Receive against these bills"; Party outstanding tab is main-party wise with advance.
- Tests: `tests/party-group` (PGlite, 7 tests). Browser check used a mocked client whose RPCs ran this SQL on PGlite; no live data was written.
- One balance per party (30 Oct 2026, Mohit: AKASH showed "due 1,34,460 · adv 1,39,460", real advance 5,000): every screen shows net = bills due + opening − paid not yet set against bills (red to collect / green advance; `LWBPartyPay.balText`). "Paid, not adjusted" column + "Adjust now". `lwb_party_auto_adjust_setup.sql`: trigger on `lwb_tally_invoices` amount sets a party's unsplit money against its bills (oldest first) when a bill is saved; never blocks the save. Older parties with both: "Adjust now" once.

### Accounts Dashboard: cash only vs collection, cheque register + reminders (30 Oct 2026)
- Top cards are cash only: Opening + Cash In − Cash Out − Bank deposit = Cash in hand. Below them: party collection of the dates in all modes (cash / UPI / bank / cheque), "To collect" (bills due after advance, from Billing & Outstanding) and cheques not yet in the bank.
- SQL: `lwb_accounts_cheque_setup.sql` (after `lwb_accounts_vehicle_setup.sql`). `lwb_acc_cheques` keyed by (src, src_id) for every Cash In line with mode CHEQUE (Cash In entry, party payment, driver): cheque no., cheque date, party's bank, photos (bucket `lwb-acc-bills`), deposit date + our bank. Status IN_HAND → DEPOSITED → CLEARED / BOUNCED (the last two are Admin's bank check, `lwb_acc_verify`).
- RPCs: `lwb_acc_cheque_list`, `lwb_acc_save_cheque`, `lwb_acc_cheque_deposit`, `lwb_acc_cheque_undeposit`, `lwb_acc_cheque_remind_now`. Reminder `lwb_acc_cheque_remind_internal()` (pg_cron `lwb_acc_cheque_reminder`, 10:00 and 18:00 IST) bells Admin, Accounts and Sales Head (manager) with type ACC_CHEQUE_REMINDER while a cheque is due (cheque date reached, not deposited) or deposited but not cleared.
- Cash In by cheque asks cheque date, party's bank, photo; a party payment by cheque opens the cheque details right after saving.
- Tests: 10 PGlite tests.

### Employee Master (godown staff) + salary limit on upad (30 Oct 2026)
- Masters > Employee Master (`fleet-master.html#employees`, next to Vehicle / Driver Master). Admin, Manager and Godown (warehouse) add / edit; nobody deletes (mark Left). Excel import / export.
- Same rows as the Accounts Dashboard Staff ledger (`lwb_acc_staff`). SQL: `lwb_employee_master_setup.sql` (after the staff + vehicle files) adds `emp_code` (Employee ID, unique; blank = next EMPnnn by trigger, old staff got IDs), `joining_date`, `note`; RPCs `lwb_emp_list`, `lwb_emp_save` (`lwb_emp_editor()` = admin / manager / warehouse / accounts). Opening balance stays with Accounts.
- Salary limit: `lwb_acc_add_entry4` (the dashboard now calls it; it wraps `lwb_acc_add_entry3`). In one month, upad less upad returned can not go over the month's salary (the "Salary of month" row, else fixed salary; 0 = no limit), and salary paid in one month can not go over it either. Over the limit: error starting `OVER_SALARY`; Admin can save anyway (`over_salary:true`, entry marked `over_salary`).
- `lwb_acc_staff_list` is redefined there (adds emp_code, month_cap, month_upad_net). Paid to box finds staff by Employee ID too.
- Tests: 11 PGlite tests.

## Role-wise Dashboard (30 Oct 2026)

- `dashboard.html` now shows a separate home for each role, picked from the logged-in user's role: Admin, Sales Head (MANAGER), Accounts, Godown Manager (WAREHOUSE) and Salesman (SALES). Driver and Transport keep the old order-status Dashboard. Admin has a "… view" dropdown to look at any role's dashboard.
- Code: `role-dashboard.js` (`LWBRoleDash.start({client, role, uid, plan, box})`) + `role-dashboard.css` (class prefix `rd-`). No SQL: it only reads what existing pages read (`orders`, `order_items`, `lwb_po_approval_summary`, `lwb_acc_dashboard`, `lwb_party_billing` via `party-pay.js`, `lwb_acc_cheque_list`, `lwb_po_stock`, `lwb_sales_team`, `lwb_sales_targets`, `lwb_party_activity`, `lwb_delivery_reports`, `dispatch_assignments`, `lwb_vehicles`, `lwb_godown_reports`, `lwb_stock_transit`, `lwb_my_orders`, `lwb_my_sales_plan`, `lwb_party_bills`, `lwb_my_verify_queue`). A card whose data the role may not read, or that is not installed, is left out.
- Admin: today / month sales vs target, outstanding (+ over 30 days), cash in hand, short-stock SKUs, order flow (approval late after 12 h), 7-day sales chart, salesman today, alerts. Sales Head: approval queue (urgent first, then oldest), team target per salesman, driver to assign, no-order 5+ days, today's delivery, top SKUs. Accounts: cash in hand / in / out, money with drivers, bills to make, outstanding by age (0–15 / 16–30 / 31–60 / 60+), cheques due in 7 days, night handover. Godown: to load, loading vehicles with kg vs capacity, vehicles at godown, returns to receive, stock vs open orders, goods in transit, today's godown report. Salesman: quick buttons, target ring, today's plan, my orders, my parties to collect.
- Pending Work card (`lwb_my_verify_queue`) moves into the side column. Search, focus messages and the bell are unchanged. Links respect Manage Users > Pages (hidden pages are not linked).
- Verification: browser run with a mocked read-only Supabase at 1280 / 390 / 320 px for all five roles + driver: no page overflow, no JS errors, zero writes; same with every query refused. Real data still to be checked on the live site per role.

## Company / Brand: Rajnigandha, Coca-Cola (30 Oct 2026)

- SQL: `lwb_company_brand_setup.sql`. `lwb_companies` (seeded RAJNIGANDHA: company credit 4 days, market udhari 1 day; COCA-COLA 0 / 0), `sku_master.company_id`, `lwb_user_companies` (brand-wise Sales Head / Salesman; no row = all brands), `lwb_company_targets` (month × company × salesman, NULL = company total), `lwb_party_company_credit` (party udhari per company), `lwb_company_payments` (money paid to the company).
- Brand-limited Sales Head / Salesman: restrictive RLS `lwb_brand_sku_scope` (sku_master) and `lwb_brand_order_scope` (orders: own order, order without lines, or a line of his company / an SKU without company). Admin, Accounts, Godown always all. SECURITY DEFINER RPCs of other pages are not brand-filtered yet.
- RPCs: `lwb_company_save` (Admin), `lwb_set_sku_company`, `lwb_brand_team`, `lwb_set_user_companies` (Admin any; Sales Head only salesmen within his brands), `lwb_save_company_targets`, `lwb_company_month`, `lwb_set_party_company_credit`, `lwb_company_payables` / `lwb_company_pay` / `lwb_company_pay_cancel` (Admin / Accounts; cancel Admin), `lwb_company_overview(from,to)`.
- Pay company: purchase bills = Goods Inward items whose SKU has that company; pay by = invoice date + company credit days; payments clear oldest bill first. Not posted to Accounts Dashboard cash / bank.
- Outstanding per brand: `lwb_tally_bill_rows` due split by loaded SKU value; late = bill date + party udhari for that company (else company market days).
- Page `companies.html` (Masters > Company / Brand; admin, manager, accounts): Brand summary, Targets, Team brands, Pay company, Party udhari, Companies. SKU Master: Company column / field, brand chips, bulk "Set company", Excel "Company" column.
- `brand-filter.js` (`LWBBrand`): chips, choice kept in localStorage `lwbBrand`. Dashboard: chips for Admin / Sales Head (orders split by brand share), Brand-wise card (Admin, Sales Head, Accounts), brand-wise Sales Head sees only his brands' figures; Salesman "My brand targets".
- Box / Case unit: `lwb_companies.pack_unit` (CASE / BOX; RAJNIGANDHA = BOX on first add) and `sku_master.pack_unit` (NULL = company's). `lwb_company_month` / `lwb_company_overview` return `cases` and `boxes` separately; `LWBBrand.unitOf` / `unitByName` / `qty`. Companies tab "Sells in", SKU Master Unit field / filter / Excel "Unit" column, PO Entry placeholder Boxes / Cases, dashboard qty words.
- Tests: `tests/company-brand` (PGlite, 10 tests). Browser check used a mocked client whose queries ran this SQL on PGlite with RLS; no live data written.

## Task Management (31 Oct 2026)

- SQL: `lwb_task_management_setup.sql` (auto-applied on merge; check = 4 rows, all true). Tables `lwb_tasks` (one row per person; `batch_id` groups a task given to many) + `lwb_task_updates` (every status change / due change / note).
- Chain (channel wise): 1 Admin > 2 Sales Head (MANAGER) > 3 Godown Manager (WAREHOUSE) > 4 Accounts > 5 Salesman / Driver / Transport (`lwb_task_rank`). A login gives tasks to his own level or below (self included); Admin to anyone. `lwb_task_people()` lists who he can pick.
- RLS: a task is read by the person, the giver, Admin, and anyone senior to the person (Team view). Writes only through `lwb_task_add(p)` and `lwb_task_update(id, status, note, due)`.
- Status OPEN → IN_PROGRESS → DONE (person or giver). Giver / Admin: OPEN again, CANCELLED, change due date. A senior in Team view can only write a note.
- 🔔 TASK_NEW to the person; TASK_DONE / TASK_NOTE to the giver; TASK_REOPENED / TASK_CANCELLED / TASK_DUE_CHANGED / TASK_NOTE to the person. `lwb_task_due_bells()` (called when the Dashboard opens): TASK_DUE once a day for my tasks due today / overdue, TASK_OVERDUE once to the giver. Bells and phone push open `tasks.html?id=N` (from "TSK-N").
- `tasks.html` (menu under Dashboard, every role): Give a Task (title, details, due date with Today / Tomorrow / 3 days / 1 week, Urgent, people grouped by role with Select all), tabs My tasks / Given by me / Team, status filter, notes thread.
- Dashboard: "My Tasks" card for every role (pending, overdue first, + Give task, "Given by me: N pending · N late").
- Tests: `tests/task-management` (PGlite, 9 tests). Browser preview with mocked Supabase only; no live tasks created.

## Live Tracking: drivers and staff on a map (31 Oct 2026)

- SQL: `lwb_live_tracking_setup.sql`. Tables `lwb_tracking_settings` (one row: tracked roles, work hours, godown pin + circle, average speed for ETA), `lwb_staff_location` (latest point per user), `lwb_location_history` (route, 1 point a minute or every 40 m, kept 30 days), `lwb_trip_events` (LEFT_GODOWN / REACHED_PARTY / DELIVERY_REPORT / LEFT_PARTY / BACK_GODOWN). `lwb_customer_master.geo_lat / geo_lng` = party pin. No direct table access; everything goes through the RPCs.
- Phone: `live-location.js` (loaded by `erp-shell.js` on every page) asks `lwb_track_me`, then **silently** sends `lwb_track_ping` every 25 s / 50 m while the ERP is open on screen, only for tracked roles (default driver, sales, accounts, warehouse, transport) and only in work hours (default 08:00–21:00 IST). **No on-screen sign** — the staff member sees nothing (the phone's own one-time location prompt and the browser/OS location icon are shown by the phone and cannot be hidden by a website). A blocked permission is saved as DENIED and shown to the office on the map. `_headers` allows `geolocation=(self)`.
- Trip steps are marked **automatically by GPS** inside `lwb_track_ping` (outside godown circle → Left godown; within 150 m of the party pin → Reached; 300 m away after the report → Left party; back in the circle with nothing pending → Back at godown). The driver page shows NONE of this. (`lwb_trip_mark` still exists for an optional future manual fallback but no UI calls it.) Trigger `trg_lwb_trip_delivery_report` adds DELIVERY_REPORT and pins a party at its first delivery (driver GPS within 10 min, ±100 m). Tracking can never block a delivery report.
- `live-tracking.html` (menu Delivery; Admin, MANAGER, WAREHOUSE or a ticked page): map (Leaflet in `assets/leaflet/`, OpenStreetMap tiles with real street names, free). Each on-road driver's **actual travelled path today** is drawn live on the map (his GPS breadcrumb, so it follows the roads and shows which area he is in; recent ~15 min brighter), plus a dashed bee-line to the next party. Driver cards with steps and ETA (straight line × 1.3 at the set speed, no paid API), all-staff list, today's route, party pin by tap, settings (Admin / Sales Head). Auto-refresh every 20 s.
- Limits: a web page / the Chrome-based Android app gets GPS only while it is open on screen. Background tracking with the screen off needs a native Android foreground service (APK change) — not built.
- Tests: `tests/live-tracking` (PGlite, `npm ci && npm test`).

## Fingerprint / face / phone PIN unlock after 15 minutes (1 Nov 2026)
- Mohit asked (1 Nov 2026) to stop typing the password after the 15-minute auto logout. No SQL, no APK change: `quick-unlock.js` uses WebAuthn with the phone's own screen lock (platform authenticator, user verification required), which works inside the Android app (Chrome TWA), Chrome on phones and laptops with Windows Hello / Touch ID.
- After a full login (password + OTP) `login.html` offers "Unlock with fingerprint next time?" (Not now = asked again after 30 days). The key is made on that phone only; `localStorage.lwbUnlock = {uid, cred}`.
- 15 minutes idle with unlock ON for that login on that phone: `erp-shell.js` sets `localStorage.lwbLocked = {uid, back}` and opens `login.html?lock=1` instead of signing out. The Supabase session and the OTP-verified state stay. Every ERP page (and other tabs, via the storage event) sends a locked phone to the lock screen. Unlock = phone fingerprint / face / PIN, then the usual getUser + role + OTP checks, then back to the same page.
- Logout button (top bar or a page's own Logout) with unlock ON for that login on that phone: also LOCKS (`lwbLocked.why = "logout"`, reopens on the dashboard) instead of ending the session, so the next open needs only the fingerprint (Mohit, 1 Nov 2026: after Logout the fingerprint option did not show). "Login with password instead" on the lock screen ends the session fully, e.g. before handing the phone to someone else.
- Without unlock ON (or on a phone that does not support it) the old 15-minute logout and the Logout button are unchanged.
- On / off per phone: tap the round initial (avatar) in the ERP top bar.
- Limit: the lock is a screen lock on the phone; the login session itself stays on the phone while locked (same as before the 15 minutes). Pages without `erp-shell.js` (cashbook.html has its own password) are not locked.

## Bill as soon as the PO is approved; one Submit in Edit PO (1 Nov 2026)
- Mohit asked (1 Nov 2026): once a PO is approved its quantity is fixed, so Accounts and the Godown Manager must see it at once. The party waits at the cash counter for the bill; Accounts should not wait for loading to finish.
- SQL: `lwb_bill_before_loading_setup.sql`. `lwb_po_billable(status)` = approved, transport given, loading or later. `lwb_save_tally_invoice` (copied from `lwb_loading_workflow_setup.sql`) accepts the Tally bill no. from approval on (was: only after loading). `lwb_tally_bill_rows` (copied from `lwb_party_payment_collection_setup.sql`) also lists a PO billed before loading, so it is in To collect from the day of the bill. **If either of those older files is changed again, keep these two changes** (or re-run this file after it).
- `lwb_bills_before_loading()` (Accounts / Admin): approved POs not loaded and not billed (last 60 days). Billing & Outstanding > Bills to make shows them with a "Not loaded yet" tag and the PO value (approved qty × rate); loaded ones still show their loaded value.
- Popups: trigger `trg_lwb_flow_po_approved` (pending → approved, or a PO saved approved) sends `PO_APPROVED_BILL` to Accounts (opens Bills to make) and `PO_APPROVED_LOADING` to Godown Managers (opens Loading & Dispatch). Vehicle loaded on a PO billed already: no "Make Tally bill" popup; Accounts get a "Loaded value differs from the bill" note only when the loaded value is more than ₹1 away from the bill (make a credit / debit note).
- Loading & Dispatch also lists approved POs with no vehicle yet ("APPROVED · NO VEHICLE YET", view only: no Start / Confirm / Challan until the Sales Head gives driver and vehicle).
- Edit PO (`warehouse-orders.html`): the Delivery Challan, Save Driver & Vehicle, Save Transport, Save Note and Save PO buttons are replaced by ONE **Submit** in the footer (`submitPo`): one confirm, then it saves only what changed, in this order: Driver / Vehicle / Godown Manager, SKU lines (with the note), or the note alone. A pending PO still has **Approve PO**. Print PO stays. The list's Challan shortcut is unchanged.
- Tests: `tests/bill-before-loading` (PGlite, `npm ci && npm test`).

## Bank Statement: upload, auto match, Suspense (2 Nov 2026)

- Mohit asked: Admin uploads the bank statement of any dates (1st–7th, later 1st–10th); lines already uploaded are skipped; lines matching ERP money are matched by themselves; the rest wait in a Suspense list (like Tally suspense) where many lines are booked at once as party payment (outstanding drops), cash deposit, UPI / bank income, expense etc.
- SQL `lwb_bank_statement_setup.sql` (after `lwb_accounts_dashboard_setup.sql` + `lwb_party_group_billing_setup.sql`). Tables `lwb_bank_stmt_imports`, `lwb_bank_stmt_lines` (RPC only). Duplicate check = fingerprint per bank of date + debit + credit + narration (letters / digits) + ref + the n-th same line in the file. New heads: Bank charges, Loan EMI / Interest, GST / Tax paid (OUT), Bank interest, Loan received (IN).
- Auto match (`lwb_bank_automatch`, run on each upload): same amount + direction with an ERP line of `lwb_acc_lines()` that waits for the bank check (or is checked into this bank) or is a bank expense / cash withdrawn of this bank; matched when the ERP ref / UTR is in the narration, or when exactly one candidate is within −5…+4 days (cheque −30) on both sides. Match = `lwb_acc_verify` VERIFIED with this bank. Entries with another bank chosen are never matched.
- RPCs: `lwb_bank_stmt_import(bank, file, rows)` (Admin), `lwb_bank_stmt_list(bank, from, to)` (Admin / Accounts; suggestions for open lines), `lwb_bank_stmt_assign(ids[], {type PARTY|DEPOSIT|WITHDRAW|IN|OUT|IGNORE|MATCH, party, category_id, note, src, id})` (Admin; each line on its own, errors returned), `lwb_bank_stmt_undo(id)` (cancels what was booked, matched line not auto-matched again), `lwb_bank_stmt_remove_import(id)` (only when nothing of it is booked).
- PARTY = `lwb_party_receive` (UPI if narration has UPI, else BANK; oldest bill first) + bank-checked. DEPOSIT / WITHDRAW / IN / OUT = `lwb_acc_entries` row on the bank date written directly (closed days allowed: then only the bank balance changes, cash in hand starts from the counted cash).
- Page `bank-statement.html` (Accounts > Bank Statement; Admin books, Accounts view only). Reads Excel / CSV in the browser, finds the header row and columns (Date, Narration, Ref, Withdrawal / Deposit or Amount + Dr/Cr, Balance) by itself; columns can be changed and are remembered per bank. Suspense list with tick-all, sticky bar (book as + party / head + Save) above the phone bottom bar, party guessed from the narration, 🔗 Match popup. Links from Accounts Dashboard (Bank wise card, Bank check tab).
- Tests: `tests/bank-statement` (PGlite). Browser check used a mocked client whose RPCs ran this SQL on PGlite; no live data was written. PDF statements are not read yet.

## Brand filter on every page (Step 2)
- `brand-filter.js` now has `LWBBrand.mount(client,{into,after,onChange})` (All / each company chips, choice shared via localStorage `lwbBrand`, hidden when the user has < 2 brands), `LWBBrand.orderBrands(client,orderIds)` (Map order → Set of companies from its SKU lines) and `LWBBrand.has(set,b)`.
- Order pages filter by PO brand: Driver Collections, Payment Collection, Accounts Invoice, Sales Return, Credit Note, Driver Returns, Loading & Dispatch, Driver Delivery (office view only).
- SKU pages filter by SKU company: Opening Stock, Stock Transfer (Daily Report tab stays all brands), Goods in Transit, Night Audit (display only; the count sheet still saves every SKU), Godown Report (only damage rows; vehicles/staff stay), Market Report, Purchase List, Purchase Claims, Goods Inward (supplier search).
- Report pages count only that brand's SKU lines: Team Report, Sales Tracking, My Sales. Accounts Dashboard: brand chips on Party outstanding tab + "To collect" card.
- `lwb_brand_reports_setup.sql`: `lwb_order_has_company(order, company)`, `lwb_daily_summary_b(date, company)`, `lwb_daily_summary_list_b(date, card, company)`, `lwb_party_call_list_b(p_all, company)` (copies of the old functions with a brand filter; old ones untouched — if lwb_daily_summary / lwb_daily_summary_list / lwb_party_call_list change, change the _b copy too). Daily Summary and Party Call List call the _b version when a brand is chosen. Money Overview filters its PO rows by brand on the page.
- Not brand-wise: Tally Check (Tally bills carry no brand). Legacy `sales.html` is not linked in the menu.

## Coca-Cola min rate and Admin rate OK (2 Nov 2026)
- `lwb_cc_rate_limit_setup.sql` (needs `lwb_rajni_rate_limit_setup.sql`). Rate & Scheme > Slab Rate: **Min margin** per pack (Admin only) and **Min rate** = Landing (excl. ROI) + Min margin. Each Rate & Scheme save calls `lwb_pack_limits_sync`, which writes landing / min rate of the pack's linked SKUs into `lwb_sku_price_limits` (same table as the Rajnigandha Rate List). A scheme change counts only after the next Rate & Scheme save.
- Deferred trigger `lwb_rate_po_route` on `orders`: a non-Admin approved PO (Sales Head's own PO, or a Salesman PO approved by the Sales Head) with a line below the min rate goes back to `pending_approval`, a WAITING row in `lwb_rate_approvals`, and a `PO_RATE_APPROVAL` bell to Admin. Rajnigandha slips keep their own flow.
- PO / Sales List: tag "Wait Admin ₹ OK"; Admin gets "₹ Rate OK" (popup with only ✔ Approve → `lwb_rate_approve`, then the PO is approved and goes on: transport, loading, bill). `warehouse-orders.html?rate=<order id>` opens the popup (bell link). Admin approving the PO normally also counts as the rate OK.
- New Sales Order: Sales Head button "Send to Admin for rate OK" when a line is below min; message after save says it went to Admin.
- Salesman PO below min (5 Nov 2026 fix): deferred trigger `lwb_rate_po_punch` on `order_items` gives Admin the `PO_RATE_APPROVAL` bell as soon as the lines are saved (one bell per PO; WAITING row made then). Before this Admin heard nothing until the Sales Head approved, and #225 itself was never merged. Admin's Approve approves the PO directly; the Sales Head can't approve it below min.
- Tests: `tests/cc-rate-limit`.

## Cash of ₹2 lakh or more is allowed (5 Nov 2026)
- The ERP is the company's own record book (like Tally), so a cash receipt of ₹2,00,000 or more must save in full.
- `lwb_allow_large_cash_entries.sql` removes the old "Income Tax 269ST / compliance review" hard stop from every live function that had it (party payment, brand money, group billing, accounts Cash In, driver payment / delivery, office receive). It edits the live definition with `pg_get_functiondef`, so the newest version of each function stays.
- Party payment popup (`party-pay.js`) shows only a soft yellow note when cash is ₹2 lakh or more; Driver Delivery no longer blocks it.

## Suggest trips by area + vehicle size (Nov 2026)
- `lwb_trip_suggest_setup.sql`: `lwb_customer_master.area` (one-time party area). Guess when empty: name in brackets > GPS (nearest party with an area within 3 km) > same pincode > city (not Surat) > salesman area. RPCs `lwb_trip_suggest_data(order ids)`, `lwb_party_area_list(only_missing)`, `lwb_party_area_save(rows)` (Admin / Manager / Transport).
- `trip-suggest.js` (`LWBSuggest`): Transport Allocation shows the suggestion inside the PO list (Ready filter, "💡 Trip suggestion" bar: On/Off, By area / By salesman, vehicle kg; a header row per trip with Select / One trip) and in the Allocate popup ("Same side … + Add to this trip"). It groups ready POs by area (or salesman area), joins a no-area party to a party within 3 km, merges neighbouring areas while the total fits, packs first-fit up to the chosen vehicle kg (chips from Vehicle Master capacity_kg), suggests a free vehicle that fits. "Make this trip" opens the normal One trip popup. "📍 Party area" screen also on Party Master (📍 Area button).
- PO / Sales list (warehouse-orders.html), Approved tab: same trip-wise list with a header per trip (Select, 🚚 Transport (N PO)); the Transport popup shows same-side POs with ticks and saves the same driver / vehicle / trip on the ticked ones (sugApplyRest).
- Approved is split into two tabs: 🚛 Full load (PO weight ≥ FULL_LOAD_KG, default 3,000, set in the tab bar, localStorage lwbFullLoadKg) = one PO one vehicle, straight to Transport; 🧩 Merge (below it) = the trip suggestion. Transport Assignment page shows full loads as their own "🚛 Full load" trips (never merged).
- One place (Nov 2026): Transport Assignment (transport-allocation.html) has tabs 🧩 Merge / 🚛 Full load / ✓ Assigned / 🏬 Self Pickup / All (lwbTaTab). Merge = grouped trips with one "🚚 Assign N PO" button and "✕ trip से हटाएँ" per PO; bar has only the vehicle kg select + "⚙ Settings" (Group by Area/Salesman, Full load kg, 📍 Set area). Assigned = allocated POs until loading starts, grouped by trip, with Edit. Phone hides the stat cards and status column.
- Tests: `tests/trip-suggest`.

## UI/UX polish pass across the whole site (8 Nov 2026)

- Mohit asked for a "UI UX Pro" pass on the whole website. Checked all 61 pages with a mocked database at 1366 / 390 px: no page had side scroll before or after, no new JS errors.
- One brand action colour: page-level bright blue (#1769d8 / #1769df / #1769e0 / #1f6feb) primary buttons, links and chips -> brand teal #00434d; navy pressed tabs / bars (#13283f / #14253f / #0d2230) -> #002f37. Bank Deposit blue (#1d5fbf) and light info tags kept (they mean "bank" / "info"). PO share image colours (po-share.js) untouched.
- Top bar "ON" profit toggle: purple -> gold with teal text. Cashbook: brand blue -> teal, background ivory (dark mode brand = gold).
- `erp-shell.css` end, "UI/UX polish pass": two+ buttons in a table cell stay on one line; phone tool / filter bars let buttons share one line; Stock Audit sticky bar = note text line, note field, then Save draft + Submit audit in one row.
- Screenshots: project files `ui-ux-pro-polish/`.

## Sheet & Pallet: company ILS statement match + ledger start 1 Nov (19 Nov 2026)
- Mohit: check our Sheet & Pallet company ledger against the company ILS statement (opening + per vehicle / invoice Issue and Receipt), start the ledger from 1 Nov 2026 with the statement opening (older company and party entries cleared from the ledger), and mark purchase entries that do not match with a Query.
- SQL `lwb_sp_company_statement_setup.sql` (test `tests/sp-company-statement`, PGlite, 4 tests): `lwb_sp_stmt` + `lwb_sp_stmt_uploads` (read = `lwb_sp_user`), `lwb_sp_stmt_upload(p)` (Admin / Manager; same dates replaced), `lwb_sp_settings.start_date`, `lwb_sp_start_from(date, pallets, sheets)` (entries before the date hidden on the page, not deleted; company OPENING rows on / after the date replaced; NULL = show all), `lwb_sp_entries.query_note / query_at / query_by` (manual ⚑ Query, not logged as edit). No statement data is stored in the repo; it is uploaded on the page.
- `sheet-pallet.html`: new tab Company Match: upload the ILS Excel (SheetJS 0.18.5), company vs ours (opening, sent, got back, balance, difference), list per invoice / receipt with status (Match, difference, pallets not entered on purchase bill, purchase bill not entered, not in statement, receipt pending). Company pallets = Leap + Chep + Own. Our COMPANY_IN matched by invoice no. (else vehicle ±4 days); returns by vehicle (else same count) within 15 days. Company Ledger rows show the Query badge + ⚑ button; KPI shows company balance and diff. Opening Balance tab: Ledger Start Date card. History: old hidden entries.
- First upload asks to start the ledger from the statement's from-date with its opening.
- Checked with a mocked database at 1366 / 390 px: no side scroll, no JS errors. Screenshots: project files `sheet-pallet-company-match/`.
- Same day (Mohit): each Query on Company Match gets "Fix / Remark" (popup: company vs ours, our entries with Edit / Delete, duplicate warning, "+ Add entry" with the company figures; remark Short / Damaged / Excess / Our entry mistake / Other + pallets / sheets / note, status Open / Mailed / Closed; Closed = no longer a query) and "✉ Mail to company" (tick queries, To / Cc saved in `lwb_sp_settings.company_email / company_cc`, editable text, Open in Gmail / Email app / Copy / Excel, Mark mailed). SQL `lwb_sp_query_remarks_setup.sql` (`lwb_sp_stmt_remarks`, `lwb_sp_remark_save`, `lwb_sp_remark_status`; Admin / Manager). Test in `tests/sp-company-statement` (now 5). Screenshots: `sheet-pallet-company-match/query-fix/`.
- Same day (Mohit): one purchase invoice = one "Received from Company" entry. SQL `lwb_sp_invoice_once_setup.sql`: removes exact repeats already saved (same invoice key, pallets, sheets; first kept, copy in History) and trigger `lwb_sp_entries_invoice_once` refuses a second COMPANY_IN with the same invoice no. (`lwb_sp_inv_key`: letters + digits, upper case; OPENING BALANCE / blank free). Page checks the same before saving. Test in `tests/sp-company-statement` (now 6).

## One brand picker in the top bar (19 Nov 2026)
- Mohit: remove the brand chips / drop-downs inside pages; ONE All / Coca-Cola / Rajnigandha picker in the top bar next to the page name, for the whole site. New companies in Companies show by themselves.
- `erp-shell.js` `brandTop()`: picker after the page name (phone: short word, e.g. COCA, page name hidden). Kept per device (`lwbBrand`), follows in other tabs. Godown Manager and Driver: no picker. A Sales Head / Salesman tied to one brand (Companies > Team brands, `lwb_user_companies`) sees a fixed label; the database already limits his SKUs / POs (RLS `lwb_brand_sku_scope`, `lwb_brand_order_scope`). No SQL change.
- `brand-filter.js`: `LWBBrand.pick(id)` saves and tells every page; `mount()` draws nothing now, its onChange runs on pick; `chips()` is hidden and follows the top bar, except `{local:true}` (New PO brand, SKU Master "No company"). Event `lwb:brand` for pages with their own drop-down (dashboard, inventory, approvals, PO list, accounts dashboard).
- Expenses / cash entries have no brand, so they always show all brands.

### Party Due remarks + new tabs (20 Nov 2026)
- PO / Sales Party due popup: Party ledger / Outstanding open in a new tab; each bill opens tax-invoice.html in a new tab.
- Remarks (lwb_payment_remarks_setup.sql): Admin / Sales Head write a note on a party or one bill (quick chips + free text); Accounts reads; Accounts, Cashier, Admin, Sales Head get a PAYMENT_FOLLOWUP bell. Latest remark shows under the Party Due cell.
- Party Due column sorts by amount (erp-colfilter.js `sortNum`); "💰 Outstanding" pill = total due of the parties in the list shown.

### Party fix: Shree Dev Trading (Sachin) into Shree Bherunath (20 Nov 2026)
- Mohit: SHREE DEV TRADING (SACHIN) and SHREE BHERUNATH TREDING-(SACHIN) are one shop. One-time `lwb_party_fix_shree_dev_trading.sql` (auto-applied on merge): backs up every affected row to `lwb_party_fix_backup` (JSON), writes before / after counts to `lwb_party_fix_log`, renames every customer_name / party / party_name / party_key of the old party to Shree Bherunath, runs `lwb_merge_party` (id links, Tally name link) and deletes the old party (`lwb_delete_customer`). Rolls back if any PO / bill / payment is left on the old name. SHREE DEV COLDRINK (SAYAN) is a different party, not touched. Test `tests/party-fix-shree-dev` (PGlite).

## Kasar: small difference write-off (20 Nov 2026)
- Mohit: party pays Rs 5 / 10 / 20 less (or more) than the bill; let it go as KASAR so the bill does not stay in Outstanding; show it in the ledger and keep a Kasar ledger.
- SQL `lwb_kasar_setup.sql` (test `tests/kasar`, PGlite, 3 tests): kasar = `lwb_tally_notes` row with `is_kasar = true`, note no. `KASAR` (CREDIT = party paid less, DEBIT = party paid extra), so every due / outstanding / ledger figure counts it with no other SQL change. Max Rs 500 per entry; Accounts / Admin / Cashier enter (Cashier uses the Party payment popup), Undo only Accounts / Admin. RPCs `lwb_kasar_save(order, amount, LESS|EXTRA, date, remark)`, `lwb_kasar_cancel(id)` (kasar rows only), `lwb_kasar_list(days)` (Admin, Accounts, Sales Head), `lwb_party_receive_kasar(... , p_kasar)` (kasar first, then `lwb_party_receive` with the exact split). The credit / debit note alert (`lwb_flow_tally_note`) skips kasar (patched in place).
- `party-pay.js` (updated 21 Nov): Party payment popup has a "Kasar Rs" amount box (any amount up to Rs 500) with Paid less / Paid extra. The bill that takes the kasar is marked in the bill list (yellow row, "✂ Kasar Rs X" chip) with a box naming bill no / due / money / kasar. Paid less: money + kasar must fully close that bill (last bill in Oldest-first, or the last picked bill), else blocked. When nothing typed it suggests "Put Rs X in Kasar". Saved through `lwb_party_receive_kasar` (no new SQL).
- `sales-outstanding.html`: "✂ Kasar" button on bills with due <= Rs 500 (Admin / Accounts), Kasar tab (Entries / Party-wise, totals, Undo), Kasar chip on the bill status, Excel sheet "Kasar". Ledger popup and `party-ledger.html` label KASAR notes as "Kasar".


## Bills to make: PO missing under a brand + Make Bill in PO list (23 Nov 2026)
- Mohit: LXY-00560 (Rajnigandha, loaded, Sales Head marked Delivered) not in Accounts > Bills to make. Cause: `lwb_order_company` matched PO lines to SKU Master by exact name only, while the PO list (LWBBrand.skuMap) also uses renamed names (`lwb_sku_alias`) and same-words-other-order. NULL brand = hidden when a brand is picked in the top bar. Approved-not-loaded POs were also hidden whenever a brand was picked.
- SQL `lwb_bills_to_make_brand_fix.sql` (test `tests/bills-to-make-brand`, PGlite, 3 tests): `lwb_order_company` = exact → alias → word key; `lwb_bills_before_loading` + `company_id`. **Re-running `lwb_bill_before_loading_setup.sql` or `lwb_brand_money_setup.sql` later undoes this: run this file after them.**
- `LWBPartyPay.makeInBrand(o, brand)`: in Bills to make (party-billing, acc-hub counts, finance alert) a PO with no known brand (unmatched SKU or two brands) shows under every brand with an amber "No brand" tag.
- Other rules that keep a PO out of Bills to make (checked, kept): Tally bill already saved; status not approved…loaded/invoiced/dispatched/delivered (pending, cancelled); order date older than 400 days (loaded) / 60 days (approved, not loaded); delivered before 30 Sep 2026 without an Admin mark; search box text.
- warehouse-orders.html: Accounts get green "🧾 Make Bill" on each approved / transport / loading / loaded / delivered PO without a Tally bill (from `lwb_po_journey.bill_no`), all brands incl. Rajnigandha (the 20 Nov rule hid the old Bill button for Rajnigandha), also in the View PO popup footer; opens the Tally bill popup (`lwb_save_tally_bills`); button goes away after save. Track popup uses the same rule (dispatched / delivered POs too).

## Edit PO from the Transport popup; edited PO goes back to Approval Pending (25 Nov 2026)

- Mohit: on Transport Pending the row click opens only the small 🚚 Transport popup (SKU part hidden), so an approved PO could not be edited there. Popup now has **✏️ Edit PO** (`editFromTransport`, opens the full Edit PO, unsaved transport fields stay).
- SQL `lwb_po_reapproval_setup.sql` (test `tests/po-reapproval`, PGlite, 3 tests): `orders.reapprove_from / _by / _at / _note`; `lwb_po_send_reapproval(order, note)` (Admin / Sales Head, approved or transport_allocated only) -> status pending_approval, PO_REAPPROVAL bell to Admin, PO_EDIT_HOLD to the Godown Manager of an assigned vehicle. BEFORE UPDATE trigger `lwb_po_reapprove_back`: when approved again (any page) the status goes back to reapprove_from (driver / vehicle kept, PO_EDIT_APPROVED bell to the Godown Manager); only Admin may approve such a PO; any other status clears the marks.
- `warehouse-orders.html`: a Sales Head's SKU / cases / rate save on a Transport Pending / Transport Assigned PO asks once (change list shown), saves, then calls the RPC. Admin's own edit saves straight (`REAPPROVE_ADMIN = false`). List badge "✎ Edited", red box in the popup with the change list and where it returns; Sales Head sees "Waiting for Admin". Loading / loaded keep the old modify-with-reason flow.
- Screenshots: project files `po-edit-reapproval/`.
- Pallet after Edit PO (25 Nov 2026, LXY-00679 showed 10P after 1L Kinley 60 -> 120): `orders.sp_pallets` was filled once at PO entry. `warehouse-orders.html` `syncPoPallets`: after an SKU save, if the PO's pallet count equals the old auto count (cases ÷ `sku_master.cases_per_pallet`, rounded up), it is set to the new auto count via `lwb_set_order_sheet_pallet` (hand-typed counts stay). One-time `lwb_po_pallet_fix_lxy00679.sql` fixes LXY-00679.
- 26 Nov 2026, Mohit: sales side needs no Admin approval for an edit. `REAPPROVE_SALES_HEAD = false` in warehouse-orders.html (Sales Head's edit saves straight, PO stays on its step). `lwb_po_reapproval_off.sql` put the POs already waiting (LXY-00698, LXY-00684 ...) back on their step. The RPC / trigger stay in the database, unused.

## ECRS dispatch: driver mobile + "Vehicle on the way" alert (27 Nov 2026)
- Mohit: no separate "+ Driver" button on ECRS / Purchase List ECRS rows. Driver mobile + name are entered in the
  "Company dispatch" popup (purchase-stage.js) after checking the driver's bill cases against the ECRS order
  (green "same" / red "different: N cs less" bar).
- lwb_ecrs_on_way_setup.sql: lwb_ecrs_trucks.onway_at/onway_mobile/onway_by; RPC lwb_ecrs_on_way(truck, mobile, name, ordered_cs)
  saves the driver (lwb_vehicle_driver_save) and sends erp_notifications 'PURCHASE_ON_WAY' to active warehouse + manager
  logins (not the sender), once per driver number. Phone push goes through the existing erp_notifications trigger.
- Tests: tests/ecrs-on-way.

## Dial Book: Services tab, no reason on team calls, Gmail auto sync (28 Nov 2026)
- dial-book.js: result / reason bar only after PARTY calls.
- lwb_dial_services_setup.sql: lwb_dial_services (VENDOR / SERVICE / COMPLAINT, category, name, firm, area, unique mobile);
  lwb_dial_service_save / _remove / lwb_dial_services_list; lwb_dial_all + lwb_dial_owner redefined with SERVICE rows
  (re-running lwb_dial_book_setup.sql or lwb_dial_book_numbers_setup.sql removes them: run this file again after).
  Contact name: NAME FIRM CATEGORY LWB <GROUP>.
- accounts-dashboard.html: Cash Out has "Mobile (optional)" + list type; after save it calls lwb_dial_service_save (source Expense,
  category = expense category, firm = Paid to). Duplicate numbers are silently not saved.
- Gmail sync: lwb_gmail_sync_setup.sql (lwb_gsync_config / lwb_gsync_map, nightly cron 20:30 UTC = 2 AM IST) +
  Edge Function lwb-google-contacts (verify_jwt false; Admin JWT checked inside; cron uses x-lwb-gsync-secret).
  Admin pastes Google OAuth Client ID + Secret in Dial Book > Gmail sync; redirect URI https://luxurywristbrand.com/dial-book.html.
  Only contacts in Google label "LWB ERP" are created / deleted (changed contact = delete + create).
- Tests: tests/dial-services (services + gmail SQL).

## Truck drivers: every driver of a vehicle + phone name format (28 Nov 2026)
- `lwb_vehicle_driver_history_setup.sql`: `lwb_vehicle_driver_hist` keeps every driver mobile of a vehicle (name, transport, first/last trip, trips). `lwb_vehicle_driver` stays "current driver" (+ `transport_name`).
- Phone / Gmail name: vehicle no. first, then driver, then transport short name: `GJ05 BX 4471 RAMESH VIKAS` (`lwb_vehicle_save_as`, `lwb_transport_short`; same rule in JS `LWBDial.trShort`). No name: `DRIVER`.
- Goods Inward trigger takes the vehicle / driver / transport of every bill (old bills were taken in once). Never blocks a bill.
- `lwb_dial_all` is now owned by this file (VEHICLE rows: current driver of every vehicle, no 30-day limit, + old drivers `ref = KEY:mobile`, tag `Old driver`). If `lwb_dial_services_setup.sql` runs again, run this file after it.
- Company dispatch: Transport field + "Same driver" tick (blank mobile = vehicle's saved driver, alert still goes). `lwb_ecrs_on_way` now has 5 args (p_transport).
- Godown Manager can save a gaadi driver and send 📍 location.
- Gmail quick sync: driver / Services changes set `lwb_gsync_config.dirty_at`; cron `lwb_gmail_sync_quick` every 10 min calls `lwb_gsync_tick('quick')` only when due.
- Tests: tests/truck-drivers (7).
- Follow-up (28 Nov): Transport is a dropdown (`<select>`) of Transport Master + "➕ Naya transport" (`lwb_transport_add_setup.sql`). Company dispatch: everything required except the company invoice no.; Gaadi driver popup: name + transport required.
- Follow-up (28 Nov): call log, Recent tab and "Last call" only for Admin (`lwb_dial_calls_admin_only_setup.sql` redefines `lwb_dial_book` + `lwb_dial_log`; run it after the two Dial Book files if they run again).
- Follow-up (28 Nov): 🏢 Company tab (brand company sales team: GSM, RTM ...). Saved in `lwb_dial_services` with grp COMPANY (firm = company, category = post); kind COMPANY in `lwb_dial_all` (now owned by `lwb_dial_company_setup.sql`; run it after the history / services files if they run again). Phone name: `RAJESH PATEL CC GSM SURAT`.

## Loaded qty differs: Sales Head OK before bill / Out for delivery (30 Nov 2026)
- `lwb_loading_qty_ok_setup.sql`: table `lwb_loading_qty_checks` (one row per PO: PENDING / APPROVED / REJECTED / MATCHED).
  Trigger on orders status -> loaded compares `loaded_qty` with `approved_qty`; any difference = PENDING + `LOAD_QTY_CHECK` bell to Sales Head / Admin.
- While PENDING / REJECTED: no insert / change of `lwb_tally_invoices` (bill) and no `lwb_po_out_delivery` row (Gate Pass / PO list Out).
- `lwb_loading_qty_decide(order, ok, note)` (Sales Head / Admin): OK = `LOAD_QTY_OK` bell to Accounts + loader; Reject (reason) = PO back to `loading`, `LOAD_QTY_REJECTED` bell to the Godown Manager.
- Godown Manager cannot set loaded qty above approved (trigger on order_items); more qty / new SKU = Sales Head Edit PO.
- UI: loading-dispatch (note + badges), warehouse-orders (badge, OK / Send back on the PO), approvals.js section `loadqty`, party-billing (lock), gate-pass (not ready). Tests: tests/loading-qty-ok.
