/* Order Entry "Rate card" (Mohit, 6 Dec 2026).
   After a party is picked, the 📋 Rate card button (next to the grade sign) opens one popup with every pack
   (250 ml, 600 ml ...) and this party's rate, so all rates can be told on a call in one go.
   - Rate = same rule as the PO lines: lower of Party Rate Offer and Grade / Focus rate; else last bill; else slab.
   - Admin / Sales Head: change a rate right there (saved as a Party Rate Offer, from today, continuous) and see
     landing + margin per case. Admin: "With ROI" switch. Sales Head: Net landing (no ROI), the word ROI is not shown.
   - Salesman: view only, no landing / margin.
   - 18 Dec 2026 (Mohit): professional look (Flipkart Seller Hub style), packs grouped by SKU Master category + Category
     picker, tick boxes to put only some packs in the party image, Never / days status moved into ⓘ, Requests /
     Who can change moved into the ⋮ menu.
   - 16 Dec 2026 (Mohit): 📷 Image = clean photo of pack + rate only (for the party on WhatsApp); "With ROI" switch back for Admin.
   - 18 Dec 2026 (Mohit): tick packs (☐ per row, ☐ on top = all on screen) -> "📤 Send N" = image / WhatsApp text of only those
     packs with category + rate. Every Share / Copy / Download / WhatsApp is kept (lwb_rate_quote_setup.sql); "🕘 Sent" shows
     which list went to this party on which day, at what rate, by whom. Landing / margin / ROI never go to the party.
   Uses the page's own globals (order-entry.html): selectedParty, offerRates, partyRates, slab3BySku, landingBySku,
   rateSettings, pickGrade, focusSlab, slabRateFor, currentSlab, partyRateNow, calcLanding, loadPartyRates. */
(function(){
  let packs = null, roiOn = false, edits = new Map(), busy = false, roiPick = new Set();
  let canEditRates = false, peopleOpen = false, histOpen = -1, histRows = null;
  let roiLines = new Map();
  let imgOpen = false, lastRows = [];   // 16 Dec 2026 (Mohit): 📷 Image view; packs on screen now
  let catSel = new Set(), sel = new Set(), lastAll = [], sentOpen = false, sentRows = null, sentPick = -1, quoteDone = null, askEdits = new Map(), askBusy = false;   // filter chip, typed "Party asks ₹" per pack   // pack / item key -> {roi, offer_no}: Party Rate Offer lines marked "ROI rate" (Admin / Sales Head)
  /* 18 Dec 2026 (Mohit): professional look like Flipkart Seller Hub (white, clean lines, one accent), LWB teal + gold. */
  const css = `
#rateCardDlg{--rc-ink:#212121;--rc-mute:#6b7280;--rc-line:#e8eaee;--rc-teal:#122d4f;--rc-gold:#ff6a13;--rc-blue:#235695;--rc-green:#1a7f37;--rc-red:#c62828;
  width:min(640px,calc(100vw - 16px));max-height:calc(100dvh - 16px);margin:auto;inset:0;height:fit-content;border:0;border-radius:10px;padding:0;color:var(--rc-ink);
  box-shadow:0 20px 60px #10294740;font-family:Roboto,"Segoe UI",Arial,sans-serif}
#rateCardDlg::backdrop{background:#10294773}
.rc-wrap{display:flex;flex-direction:column;max-height:calc(100dvh - 16px)}
.rc-head{display:flex;align-items:center;gap:10px;padding:12px 14px 10px;border-bottom:1px solid var(--rc-line)}
.rc-head h3{font-size:16px;margin:0;line-height:1.25;font-weight:500;color:var(--rc-mute);overflow-wrap:anywhere}
.rc-head h3 b{display:block;font-size:17px;font-weight:600;color:var(--rc-ink)}
.rc-head small{display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:12px;color:var(--rc-mute);margin-top:4px}
.rc-chip{display:inline-block;padding:1px 8px;border-radius:4px;background:#fff3eb;border:1px solid #ffb385;color:#b84300;font-weight:700;font-size:11.5px}
.rc-chip.f{background:#eef4ff;border-color:#c9dbff;color:#235695}
.rc-x,.rc-dots{flex:none;width:32px;height:32px;border-radius:6px;border:1px solid var(--rc-line);background:#fff;font-size:15px;cursor:pointer;color:#4b5563;display:grid;place-items:center;padding:0;position:relative}
.rc-x:hover,.rc-dots:hover{background:#f5f6f8}
.rc-dots i{position:absolute;top:-4px;right:-4px;min-width:16px;height:16px;border-radius:8px;background:var(--rc-red);color:#fff;font:700 10px/16px Arial;font-style:normal;padding:0 3px}
.rc-dots i:empty{display:none}
.rc-menu{position:relative}
.rc-fly{display:none;position:absolute;right:0;top:calc(100% + 6px);z-index:20;min-width:230px;background:#fff;border-radius:8px;box-shadow:0 10px 30px #0f192929,0 0 0 1px #0f19290d;padding:6px 0}
.rc-menu.open .rc-fly{display:block}
.rc-fly button{display:flex;width:100%;align-items:center;gap:8px;border:0;background:none;padding:9px 14px;font-size:13.5px;color:var(--rc-ink);cursor:pointer;text-align:left}
.rc-fly button:hover{background:#f5f6f8}.rc-fly button[hidden]{display:none}
.rc-fly button b{margin-left:auto;background:var(--rc-red);color:#fff;border-radius:999px;padding:0 7px;font-size:11px}.rc-fly button b:empty{display:none}
.rc-tools [hidden],.rc-tools[hidden]{display:none!important}
.rc-ml{display:none;font-size:10.5px;color:#8a909a;font-weight:500;margin-top:2px;white-space:nowrap}
.rc-tools{display:flex;gap:8px;align-items:center;padding:10px 14px}
#rcFind{height:36px;border:1px solid var(--rc-line);border-radius:6px;font-size:13.5px;color:var(--rc-ink);background:#fff;margin:0}
#rcFind{flex:1 1 140px;min-width:0;padding:0 10px 0 34px;background:#fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%236b7280' stroke-width='2.2' stroke-linecap='round'%3E%3Ccircle cx='11' cy='11' r='7'/%3E%3Cpath d='m20 20-3.5-3.5'/%3E%3C/svg%3E") 10px center/16px no-repeat}
#rcFind:focus{outline:none;border-color:var(--rc-blue)}
.rc-cw{position:relative;flex:0 1 190px;min-width:0}
.rc-cb{width:100%;height:36px;border:1px solid var(--rc-line);border-radius:6px;background:#fff;padding:0 28px 0 10px;font-size:13.5px;font-weight:600;color:var(--rc-ink);cursor:pointer;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
  background:#fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%234b5563' stroke-width='2.4' stroke-linecap='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E") right 8px center/16px no-repeat}
.rc-cb.on{border-color:var(--rc-blue);color:var(--rc-blue);background-color:#f2f7ff}
.rc-cw.open .rc-cb{border-color:var(--rc-blue)}
.rc-cf{display:none;position:absolute;left:0;top:calc(100% + 4px);z-index:30;min-width:100%;width:max-content;max-width:min(300px,calc(100vw - 40px));max-height:min(360px,60dvh);overflow:auto;background:#fff;border-radius:8px;box-shadow:0 10px 30px #0f192929,0 0 0 1px #0f19290d;padding:6px 0}
.rc-cw.open .rc-cf{display:block}
.rc-cf label{display:flex;align-items:center;gap:9px;padding:8px 14px;font-size:13.5px;color:var(--rc-ink);cursor:pointer;white-space:nowrap}
.rc-cf label:hover{background:#f5f6f8}.rc-cf label.all{border-bottom:1px solid var(--rc-line);font-weight:600}
.rc-cf label small{margin-left:auto;padding-left:12px;color:var(--rc-mute);font-size:12px}
.rc-cf input{width:17px;height:17px;margin:0;accent-color:var(--rc-blue);cursor:pointer}
.rc-cf button{display:block;margin:6px 14px 4px auto;height:30px;padding:0 16px;border-radius:6px;border:0;background:var(--rc-blue);color:#fff;font-weight:600;font-size:13px;cursor:pointer}
.rc-roi{flex:none;display:inline-flex;align-items:center;gap:7px;height:36px;padding:0 10px;border-radius:6px;border:1px solid var(--rc-line);background:#fff;color:var(--rc-ink);font-weight:600;font-size:12.5px;cursor:pointer;white-space:nowrap}
.rc-roi::before{content:"";width:28px;height:16px;border-radius:8px;background:#cfd4dc;box-shadow:inset -12px 0 0 2px #cfd4dc,inset 0 0 0 2px #cfd4dc,inset 0 0 0 16px #fff;transition:.15s}
.rc-roi.on::before{background:var(--rc-blue);box-shadow:inset 12px 0 0 2px var(--rc-blue),inset 0 0 0 2px var(--rc-blue),inset 0 0 0 16px #fff}
.rc-list{overflow:auto;padding:0 0 4px;flex:1;min-height:0;border-top:1px solid var(--rc-line)}
.rc-t{width:100%;min-width:0!important;border-collapse:collapse;font-size:13.5px;table-layout:fixed}
.rc-ck{width:38px}.rc-cr{width:100px}.rc-cl{width:84px}.rc-cm{width:78px}.rc-ca{width:92px}
.rc-t th{position:sticky;top:0;z-index:2;background:#f5f6f8;color:var(--rc-mute);font-size:11.5px;font-weight:600;text-align:right;padding:8px 8px;border-bottom:1px solid var(--rc-line);letter-spacing:.02em}
.rc-t th:first-child,.rc-t td:first-child{text-align:center;padding-left:12px;padding-right:2px}
.rc-t th:nth-child(2){text-align:left}
.rc-t td{padding:8px 8px;border-bottom:1px solid #f0f1f4;text-align:right;vertical-align:middle}
.rc-t td.rc-p{text-align:left}
.rc-t tbody tr:hover td{background:#fafbfc}
.rc-t input[type=checkbox]{width:17px;height:17px;margin:0;accent-color:var(--rc-blue);cursor:pointer;vertical-align:middle}
tr.rc-g td{position:sticky;top:33px;z-index:1;background:#fff!important;padding:9px 12px 5px;text-align:left!important;border-bottom:1px solid var(--rc-line);font-size:11.5px;font-weight:700;letter-spacing:.06em;color:var(--rc-teal);text-transform:uppercase}
tr.rc-g td span{color:var(--rc-mute);font-weight:500;letter-spacing:0;text-transform:none;margin-left:6px}
tr.rc-g label{display:inline-flex;align-items:center;gap:9px;cursor:pointer}
tr.rc-sel td{background:#f2f7ff!important}
.rc-p b{display:block;font-size:14px;font-weight:500;color:var(--rc-ink);overflow-wrap:anywhere}
.rc-p b button{vertical-align:-3px;margin-left:6px}
.rc-p small{display:block;font-size:11.5px;color:#8a909a;margin-top:2px}
.rc-p small.hi{color:#b45309}
.rc-r{font-size:15px;font-weight:700;color:var(--rc-ink);white-space:nowrap}
.rc-r.none{color:#9aa3ad;font-weight:500;font-size:12px}
.rc-in{width:100%;max-width:84px;box-sizing:border-box;min-width:0!important;margin:0;height:34px;text-align:right;font-weight:700;font-size:15px;color:var(--rc-ink);border:1px solid #d7dbe1;border-radius:6px;padding:0 8px;background:#fff}
.rc-in:focus{outline:none;border-color:var(--rc-blue);box-shadow:0 0 0 3px #2356951f}
tr.rc-ch td{background:#fffaeb!important}
tr.rc-ch .rc-in{border-color:#d97706;color:#b45309}
@keyframes rcBlink{0%,100%{background:#fdecec}50%{background:#f6c4c4}}
tr.rc-roi td{background:#fdf1f1;animation:rcBlink 1.1s ease-in-out 3}
tr.rc-roi td:first-child{box-shadow:inset 3px 0 0 var(--rc-red)}
.rc-roib{display:inline-block;margin:4px 0 0;height:22px;padding:0 8px;border-radius:4px;border:1px dashed var(--rc-red);background:#fff;color:var(--rc-red);font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap}.rc-roib.on{background:var(--rc-red);color:#fff;border-style:solid}
.rc-roitag{display:inline-block;margin-top:3px;padding:1px 7px;border-radius:4px;background:#fdecec;color:var(--rc-red);font-size:10.5px;font-weight:700;white-space:nowrap}
.rc-l{color:var(--rc-mute);white-space:nowrap;font-size:13px}
.rc-roiv{display:block;font-size:10.5px;color:var(--rc-blue);font-weight:600}
.rc-m b{display:inline-block;min-width:44px;padding:2px 7px;border-radius:4px;font-size:12.5px;font-weight:700;text-align:center;white-space:nowrap}
.rc-m.pos b{background:#e8f5ec;color:var(--rc-green)}.rc-m.neg b{background:#fdecec;color:var(--rc-red)}
.rc-warn{font-size:11px;color:#b45309;font-weight:600;display:block;margin-top:2px}
.rc-foot{display:flex;gap:8px;align-items:center;padding:10px 14px;border-top:1px solid var(--rc-line);background:#fff}
.rc-foot .rc-note{flex:1;min-width:0;font-size:12px;color:var(--rc-mute)}
.rc-foot .rc-note b{color:var(--rc-blue)}
.rc-foot button{height:36px;padding:0 16px;border-radius:6px;font-weight:600;font-size:13.5px;cursor:pointer;border:1px solid #d7dbe1;background:#fff;color:var(--rc-ink);white-space:nowrap}
.rc-foot .rc-save{background:var(--rc-blue);border-color:var(--rc-blue);color:#fff}
.rc-foot .rc-save:disabled,.rc-foot .rc-asks:disabled{opacity:.45;cursor:default}
.rc-foot .rc-imgb{border-color:var(--rc-teal);color:var(--rc-teal)}
.rc-foot .rc-imgb.on{background:var(--rc-teal);color:#fff}
.rc-foot .rc-more{font-size:12.5px;font-weight:600;color:var(--rc-blue);text-decoration:none;white-space:nowrap}
.rc-dt{display:flex;gap:6px 12px;align-items:center;flex-wrap:wrap;padding:8px 14px;border-top:1px solid var(--rc-line);font-size:12.5px;color:var(--rc-mute)}.rc-dt[hidden]{display:none}
.rc-dt label{display:flex;align-items:center;gap:6px;font-weight:600;color:var(--rc-ink);margin:0}
.rc-dt input{width:136px!important;height:32px;min-width:0!important;margin:0;padding:0 6px;border:1px solid #d7dbe1;border-radius:6px;font:inherit;font-size:13px;background:#fff}
.rc-empty{padding:18px 14px;color:var(--rc-mute);font-size:13px}
.rc-i{width:20px;height:20px;border-radius:50%;border:1px solid #c7cdd6;background:#fff;color:#4b5563;font:italic 700 11px/1 Georgia,serif;cursor:pointer;padding:0}
.rc-i:hover,.rc-i.on{border-color:var(--rc-blue);color:#fff;background:var(--rc-blue)}
tr.rc-h td{background:#f7f9fc!important;padding:10px 12px;text-align:left}
.rc-st{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12px;color:var(--rc-mute);margin-bottom:8px}
.rc-st b{color:var(--rc-ink);font-weight:600}.rc-st .nv{color:var(--rc-red)}
.rc-hl{display:flex;flex-wrap:wrap;gap:6px}
.rc-hc{border:1px solid #dde3eb;border-radius:6px;background:#fff;padding:4px 9px;font-size:11.5px;color:var(--rc-mute);line-height:1.35}
.rc-hc b{font-size:13.5px;color:var(--rc-ink)}.rc-hc.first{border-color:var(--rc-green);background:#f2faf4}.rc-hc.first b{color:var(--rc-green)}
.rc-hc.off{opacity:.55;text-decoration:line-through}
.rc-up{color:var(--rc-red);font-weight:700}.rc-dn{color:var(--rc-green);font-weight:700}
.rc-pp{display:grid;gap:8px;padding:10px 14px}
.rc-pp p{margin:0;font-size:12.5px;color:var(--rc-mute)}
.rc-pr{display:flex;align-items:center;gap:8px;border:1px solid var(--rc-line);border-radius:6px;padding:8px 12px;font-size:13.5px}
.rc-pr b{flex:1;min-width:0;font-weight:500}.rc-pr small{color:#8a909a;font-weight:600}
.rc-pr button{height:30px;min-width:84px;border-radius:6px;border:1px solid #c5ccd6;background:#fff;font-weight:600;font-size:12.5px;cursor:pointer;color:#4b5563}
.rc-pr button.on{background:var(--rc-green);border-color:var(--rc-green);color:#fff}
.rc-add{width:24px;height:24px;border-radius:6px;border:1px solid #c9dbff;background:#eef4ff;color:var(--rc-blue);font-weight:700;font-size:16px;line-height:1;cursor:pointer;padding:0}
.rc-add:hover{background:var(--rc-blue);color:#fff}
.rc-add.done{background:#e8f5ec;border-color:#b7e0c3;color:var(--rc-green)}
.rc-ask{width:100%;max-width:80px;box-sizing:border-box;min-width:0!important;margin:0;height:32px;text-align:right;font-weight:700;font-size:13.5px;border:1px solid #d7dbe1;border-radius:6px;padding:0 6px}
.rc-ask.on{border-color:#d97706;background:#fffaeb;color:#b45309}
.rc-as{display:block;font-size:11px;font-weight:600;margin-top:2px;white-space:nowrap}
.rc-as.p{color:#b45309}.rc-as.r{color:var(--rc-red)}.rc-as.g{color:var(--rc-green)}
.rc-pa{display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-top:4px;font-size:11.5px;color:#b45309;font-weight:700}
.rc-pa button{height:24px;padding:0 9px;border-radius:4px;border:1px solid #d7dbe1;background:#fff;font-weight:600;font-size:11.5px;cursor:pointer}
.rc-pa button.g{background:var(--rc-green);border-color:var(--rc-green);color:#fff}.rc-pa button.x{color:var(--rc-red)}
.rc-foot .rc-asks{background:#b45309;border-color:#b45309;color:#fff}
.rc-iv{display:grid;gap:10px;padding:12px 14px;justify-items:center}
.rc-iv img{max-width:100%;max-height:54dvh;border:1px solid var(--rc-line);border-radius:6px;box-shadow:0 4px 16px #10294714}
.rc-iv p{margin:0;font-size:12.5px;color:var(--rc-mute);text-align:center}
.rc-ib{display:flex;gap:8px;flex-wrap:nowrap}
.rc-ib button{height:36px;padding:0 14px;border-radius:6px;font-weight:600;font-size:13.5px;cursor:pointer;border:1px solid #d7dbe1;background:#fff;color:var(--rc-ink);white-space:nowrap}
.rc-ib .g{background:var(--rc-green);border-color:var(--rc-green);color:#fff}
.rc-t input[type=checkbox]:disabled{opacity:.35;cursor:default}
.rc-foot .rc-imgb.snd{background:var(--rc-teal);color:#fff}

.rc-ib{flex-wrap:wrap;justify-content:center}
.rc-ib .wa{border-color:#16a34a;color:#15803d}
.rc-ok{color:var(--rc-green)!important;font-weight:700}
.rc-sl{display:grid;gap:8px;padding:10px 14px}
.rc-sl>p{margin:0;font-size:12.5px;color:var(--rc-mute)}
.rc-sc{border:1px solid var(--rc-line);border-radius:8px;background:#fff;overflow:hidden}
.rc-sc>button{display:flex;width:100%;align-items:center;gap:8px;border:0;background:none;padding:10px 12px;text-align:left;cursor:pointer;font-size:13.5px;color:var(--rc-ink)}
.rc-sc>button b{flex:1;min-width:0;font-weight:600}.rc-sc>button small{color:var(--rc-mute);font-size:12px;white-space:nowrap}
.rc-sc.on{border-color:var(--rc-blue)}.rc-sc.on>button{background:#f2f7ff}
.rc-sd{padding:4px 12px 12px}
.rc-sd table{width:100%;border-collapse:collapse;font-size:13px}
.rc-sd td{padding:6px 4px;border-bottom:1px solid #f0f1f4}.rc-sd td:last-child,.rc-sd th:last-child{text-align:right;white-space:nowrap}
.rc-sd th{font-size:11px;color:var(--rc-mute);text-align:left;padding:5px 4px;font-weight:600}
.rc-sd .rc-cat td{text-align:left!important;background:#fff3eb;font-weight:700;font-size:11px;color:#b84300;letter-spacing:.05em}
.rc-sd .rc-now{display:block;font-size:11px;font-weight:600}
.rc-sd .acts{display:flex;gap:6px;margin-top:10px}
.rc-sd .acts button{height:32px;padding:0 12px;border-radius:6px;border:1px solid var(--rc-blue);background:#fff;color:var(--rc-blue);font-weight:600;font-size:12.5px;cursor:pointer}
.gt-rc{height:28px;padding:0 11px;border-radius:999px;border:1px solid #235695;background:#eef4fc;color:#235695;font-weight:800;font-size:12px;cursor:pointer;white-space:nowrap}
.gt-rc:hover{background:#dbe8f8}
@media (max-width:560px){
  .rc-head{padding:10px 10px 8px}.rc-tools{padding:8px 10px;gap:6px;flex-wrap:wrap}#rcFind{flex:1 1 100%}.rc-cw{flex:1 1 0}
  .rc-t{font-size:12.5px}.rc-t th{font-size:10.5px;padding:7px 4px;line-height:1.15}.rc-t td{padding:7px 4px}
  .rc-t th:first-child,.rc-t td:first-child{padding-left:8px}
  .rc-ck{width:30px}.rc-cr{width:72px}.rc-cl{width:60px}.rc-cm{width:58px}.rc-ca{width:68px}
  .rc-in{font-size:13.5px;padding:0 5px}.rc-r{font-size:14px}.rc-p b{font-size:13px}.rc-p small{font-size:10.5px}.rc-p b button{margin-left:4px}
  .rc-m b{min-width:0;padding:2px 4px;font-size:11.5px}.rc-l{font-size:12px}
  .rc-foot{padding:8px 10px;gap:6px}.rc-foot .rc-sentb{padding:0 9px}.rc-foot .rc-note,.rc-foot .rc-more{display:none}.rc-foot button{padding:0 11px}
  .rc-wd{display:none}.rc-ask{font-size:12px}.rc-as{white-space:normal}
  tr.rc-g td{top:30px}
  .rc-ml{display:block}.rc-cm{width:64px}
}`;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  const rk = t => String(t || "").trim().replace(/\s+/g, " ").toUpperCase();
  const esc = t => String(t == null ? "" : t).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const nf = v => formatNumber(Math.round(v * 100) / 100);
  const role = () => String(currentProfile?.loginRole || currentProfile?.role || "").trim().toLowerCase();
  const head = () => ["admin","manager"].includes(role());
  const admin = () => role() === "admin";

  function dlg(){
    let d = document.getElementById("rateCardDlg");
    if(d) return d;
    d = document.createElement("dialog"); d.id = "rateCardDlg"; d.setAttribute("aria-labelledby", "rcTitle");
    // 18 Dec 2026 (Mohit): clean toolbar. Requests / Who can change / full page moved into the ⋮ menu; All / Never / 30+ chips
    // removed (buying status is in the ⓘ of each pack); Category picker + tick boxes for the party image.
    d.innerHTML = '<div class="rc-wrap"><div class="rc-head"><div style="flex:1;min-width:0"><h3 id="rcTitle">Rate card</h3><small id="rcSub"></small></div>' +
      '<div class="rc-menu" id="rcMenu" hidden><button type="button" class="rc-dots" id="rcDots" aria-label="More options" title="More options">⋮<i id="rcDotN"></i></button><div class="rc-fly">' +
        '<button type="button" id="rcReq" hidden title="Lower rates salesmen asked on POs: Approve / Reject here">📩 Rate requests <b id="rcReqN"></b></button>' +
        '<button type="button" id="rcPpl" hidden title="Who can change rates">👥 Who can change rates</button>' +
        '<button type="button" id="rcMore" hidden title="One-time offer, many parties at once, ROI report">↗ Party Rate Offer page</button></div></div>' +
      '<button type="button" class="rc-x" aria-label="Close" data-close>✕</button></div>' +
      '<div class="rc-tools"><input id="rcFind" type="search" placeholder="Search pack (e.g. 250)" autocomplete="off"><div class="rc-cw" id="rcCatW"><button type="button" class="rc-cb" id="rcCatB" aria-haspopup="true" aria-expanded="false">All categories</button><div class="rc-cf" id="rcCatF"></div></div><button type="button" id="rcRoi" class="rc-roi" hidden>ROI</button></div>' +
      '<div class="rc-list" id="rcList"></div>' +
      '<div class="rc-dt" id="rcDt" hidden><label>From<input type="date" id="rcFrom"></label><label>Till<input type="date" id="rcTill"></label><span>Till blank = no end date</span></div>' +
      '<div class="rc-foot"><span class="rc-note" id="rcNote"></span><button type="button" id="rcAsk" class="rc-asks" hidden disabled title="Send the rate the party asks to Sales Head / Admin">Send rate ask</button><button type="button" id="rcSent" class="rc-imgb rc-sentb" title="Rate lists sent to this party: which day, which rate">🕘<span class="rc-wd"> Sent</span></button><button type="button" id="rcImg" class="rc-imgb" title="Photo of pack name + rate, to send the party on WhatsApp. Tick packs to send only those.">📷 Image</button><button type="button" id="rcSave" class="rc-save" hidden disabled>Save</button><button type="button" data-close>Close</button></div></div>';
    document.body.appendChild(d);
    if(window.matchMedia) matchMedia("(max-width:560px)").addEventListener("change", () => { if(d.open && !peopleOpen && !imgOpen && !sentOpen) paint(); });
    d.querySelectorAll("[data-close]").forEach(b => b.onclick = () => close());
    // Esc on the WhatsApp share popup (moved inside this one) closes only that popup, not the Rate card.
    d.addEventListener("keydown", e => { if(e.key === "Escape" && d.querySelector(".lwb-ws-back")) d._wsEsc = Date.now(); }, true);
    d.addEventListener("cancel", e => { if(d.querySelector(".lwb-ws-back") || Date.now() - (d._wsEsc || 0) < 600){ e.preventDefault(); return; } if((edits.size || askEdits.size) && !confirm("Changed rates are not saved. Close?")) e.preventDefault(); });
    d.querySelector("#rcFind").oninput = () => paint();
    // 18 Dec 2026 (Mohit): category picker with tick boxes (the page's searchable drop-down opens behind this popup, so
    // no <select> here). Ticked categories = only their packs on screen; 📷 Image with no pack ticked = those packs.
    const cw = d.querySelector("#rcCatW"), cb = d.querySelector("#rcCatB");
    const cShut = () => { cw.classList.remove("open"); cb.setAttribute("aria-expanded", "false"); };
    cb.onclick = e => { e.stopPropagation(); const o = cw.classList.toggle("open"); cb.setAttribute("aria-expanded", String(o)); };
    d.addEventListener("click", e => { if(!cw.contains(e.target)) cShut(); });
    d.querySelector("#rcCatF").addEventListener("change", e => {
      const c = e.target.dataset.c; if(c == null) return;
      if(c === "*") catSel.clear(); else e.target.checked ? catSel.add(c) : catSel.delete(c);
      paint(); cw.classList.add("open");
    });
    d.querySelector("#rcCatF").addEventListener("click", e => { if(e.target.dataset.done != null) cShut(); });
    d.querySelector("#rcRoi").onclick = () => { roiOn = !roiOn; paint(); };
    d.querySelector("#rcImg").onclick = () => { imgOpen = !imgOpen; peopleOpen = false; sentOpen = false; quoteDone = null; imgOpen ? image() : paint(); foot(); };
    d.querySelector("#rcSent").onclick = () => { sentOpen = !sentOpen; imgOpen = false; peopleOpen = false; sentOpen ? sent() : paint(); foot(); };
    d.querySelector("#rcSave").onclick = save;
    d.querySelector("#rcAsk").onclick = sendAsks;
    const menu = d.querySelector("#rcMenu"), shut = () => menu.classList.remove("open");
    d.querySelector("#rcDots").onclick = e => { e.stopPropagation(); menu.classList.toggle("open"); };
    d.addEventListener("click", e => { if(!menu.contains(e.target)) shut(); });
    d.querySelector("#rcReq").onclick = () => { shut(); if(window.LWBRateRecheck) LWBRateRecheck.open(); };
    d.querySelector("#rcMore").onclick = () => { shut(); window.open("party-rates.html", "_blank", "noopener"); };
    document.addEventListener("lwb-rate-ask-decided", async () => { reqCount(); if(!selectedParty) return;
      try{ await loadPartyRates(selectedParty.customer_name); if(typeof applyRates === "function") applyRates(); if(d.open && !peopleOpen && !imgOpen && !sentOpen) paint(); }catch(e){} });
    d.querySelector("#rcPpl").onclick = () => { shut(); peopleOpen = !peopleOpen; imgOpen = false; sentOpen = false; peopleOpen ? people() : paint(); foot(); };
    return d;
  }
  function close(){
    if((edits.size || askEdits.size) && !confirm("Changed rates are not saved. Close?")) return;
    edits.clear(); askEdits.clear(); dlg().close();
  }

  /* Party's rate for one pack: same rule as applyRates (lower of offer and grade / focus). */
  function line(p){
    const key = p.skus.find(k => slab3BySku.has(k)) || p.skus[0];
    const g = pickGrade(), fs = focusSlab();
    const gs = g ? (orderWeightKg() > 0 ? g.slab : g.start) : null;
    const fr = fs ? slabRateFor(key, fs) : null, gr = gs ? slabRateFor(key, gs) : null;
    const base = fr != null ? fr : gr, baseLbl = fr != null ? "Focus rate" : gr != null ? "Grade " + gs.name : "";
    const offK = p.skus.find(k => offerRates.has(k)), offer = offK ? offerRates.get(offK) : null;
    let rate = null, src = "", hi = "";
    if(offer && base != null && number(base) < number(offer.rate)){ rate = number(base); src = baseLbl; hi = "Offer ₹" + nf(offer.rate) + " is higher"; }
    else if(offer){ rate = number(offer.rate); src = "Offer " + (offer.offer_no || "") + (offer.offer_type === "DATED" && offer.valid_to ? " till " + dayTxt(offer.valid_to) : ""); }
    else if(base != null){ rate = number(base); src = baseLbl; }
    else {
      const lk = p.skus.find(k => partyRates.has(k));
      if(lk){ rate = partyRateNow(partyRates.get(lk), lk); src = "Last bill"; }
      else {
        const cs = currentSlab().slab, sr = cs ? slabRateFor(key, cs) : null, std = saleLimits.get(key)?.std;
        if(sr != null){ rate = sr; src = "Slab " + (cs.name || ""); }
        else if(std != null){ rate = std; src = "Rate list"; }
      }
    }
    // ROI already passed on: the offer in use has its line marked "ROI rate" on the Party Rate Offer page.
    const rl = offer && src.startsWith("Offer") ? (roiLines.get(rk(offer.item)) || roiLines.get(rk(p.pack))) : null;
    var roiUsed = rl && number(rl.roi) > 0 && (!rl.offer_no || rl.offer_no === offer.offer_no) ? number(rl.roi) : 0;
    return {key, rate, src, hi, base, baseLbl, roiUsed};
  }
  // ROI ₹ per case used for "With ROI": the pack's own ROI, else the Company ROI (Rate & Scheme), none for a "No ROI" category.
  // 6 Dec 2026 (Mohit): live packs have no own ROI and main ROI is 0, so "With ROI" showed the same landing as
  // "Without ROI". Now it uses the Landing ROI (the "ROI 5" of the PO grid) when the pack has none.
  // 6 Dec 2026 (Mohit): ROI = the ₹ / case set on Party Rate Offer > ROI ⚙ (company gives ₹5 on purchase), except the
  // categories ticked "No ROI" there. A pack's own ROI (Edit SKU) wins. 23 Dec 2026: the old main ROI of Rate & Scheme is not used any more.
  let partyRoi = null;   // {roi, skip:Set of categories}
  async function loadPartyRoi(){
    if(partyRoi || !head()) return;
    try{
      const {data, error} = await db.from("lwb_party_roi_settings").select("roi_per_case,no_roi_categories").eq("id", 1).maybeSingle();
      if(!error && data) partyRoi = {roi: number(data.roi_per_case), skip: new Set((data.no_roi_categories || []).map(rk))};
    }catch(e){ console.warn("Rate card: ROI setting not loaded", e); }
  }
  function roiOf(pk, key){
    if(pk && pk.roi != null && pk.roi !== "") return number(pk.roi);   // 0 = no ROI on this pack
    if(partyRoi && partyRoi.roi > 0){
      const p = packs && packs.find(x => x.skus.includes(key));
      const cats = (p ? p.skus : [key]).map(k => rk(skuMasterByName.get(k)?.category)).filter(Boolean);
      return cats.some(c => partyRoi.skip.has(c)) ? 0 : partyRoi.roi;
    }
    return 0;
  }
  function landing(key){
    const pk = landingBySku.get(key);
    if(!pk || !rateSettings) return null;
    // Admin: with / without ROI. Sales Head: always net landing without ROI (Mohit, 6 Dec 2026).
    // 7 Dec 2026 (Mohit): landing is always without ROI; ROI comes off only on a line where ROI is used (roiLine).
    return calcLanding(pk, 0, key);
  }
  // ROI ₹ / case used on this pack line: picked now on a changed rate (Admin), or the party's saved ROI offer.
  function roiLine(i, L){
    if(edits.has(i)) return roiPick.has(i) ? roiOf(landingBySku.get(L.key), L.key) : 0;
    return L.roiUsed || 0;
  }
  // 16 Dec 2026 (Mohit): "With ROI" switch back (removed 7 Dec). ON = every pack's landing after the company ROI
  // (Admin only); OFF = ROI comes off only on a line where ROI is used. Red line / "ROI used" stay as before.
  function roiView(i, L){
    const u = roiLine(i, L);
    return u || (admin() && roiOn ? roiOf(landingBySku.get(L.key), L.key) : 0);
  }
  window.rateCardRoiFor = function(sku){  // order line: ROI ₹ of the party's ROI offer for this SKU (0 = none)
    if(!packs || !admin()) return 0;
    const k = rk(sku), p = packs.find(x => x.skus.includes(k)); if(!p) return 0;
    return line(p).roiUsed || 0;
  };

  // Category of a pack = SKU Master category of its first SKU that has one (Mohit 18 Dec 2026: rate card category wise).
  function catOf(p){
    if(typeof skuMasterByName === "undefined") return "";
    // "250ML CSD" / "1.25L CSD" -> "CSD": one group per drink type, not one per size (most packs are one size each).
    for(const k of p.skus){ const c = skuMasterByName.get(k)?.category; if(c && String(c).trim()) return rk(c).replace(/^\d+(\.\d+)?\s*(ML|L|LTR|G|GM)\s+/, "") || rk(c); }
    return "";
  }
  function paint(){
    const d = dlg(), list = d.querySelector("#rcList"), q = d.querySelector("#rcFind").value.trim().toUpperCase();
    const canEdit = canEditRates, showL = head() && rateSettings && landingBySku.size > 0;
    const side = peopleOpen || imgOpen || sentOpen;
    d.querySelector("#rcRoi").hidden = !(admin() && showL) || side;
    d.querySelector(".rc-tools").hidden = side;
    const ib = d.querySelector("#rcImg"); ib.hidden = peopleOpen || sentOpen; ib.classList.toggle("on", imgOpen); ib.classList.toggle("snd", !imgOpen && sel.size > 0);
    ib.textContent = imgOpen ? "← Rates" : sel.size ? "📤 Send " + sel.size : "📷 Image";
    ib.title = sel.size ? "Image / WhatsApp of the " + sel.size + " ticked pack" + (sel.size > 1 ? "s" : "") + " for the party (kept in 🕘 Sent)" : "Photo of pack name + rate only, to send the party on WhatsApp. Tick packs to send only those.";
    const sb = d.querySelector("#rcSent"); sb.hidden = peopleOpen || imgOpen; sb.classList.toggle("on", sentOpen); sb.innerHTML = sentOpen ? "← Rates" : '🕘<span class="rc-wd"> Sent</span>';
    const pb = d.querySelector("#rcPpl"); pb.hidden = !admin(); pb.textContent = peopleOpen ? "← Back to rates" : "👥 Who can change rates";
    d.querySelector("#rcMore").hidden = !head();
    d.querySelector("#rcMenu").hidden = !head();
    if(side) return;
    const rb = d.querySelector("#rcRoi"); rb.classList.toggle("on", roiOn); rb.innerHTML = '<span class="rc-wd">With </span>ROI';
    rb.title = roiOn ? "Landing after the company ROI. Tap to see landing without ROI" : "Tap to see every landing after the company ROI";
    if(!packs){ list.innerHTML = '<p class="rc-empty">Loading…</p>'; return; }
    // Only packs of the brand picked in the top bar (Mohit 6 Dec 2026): Rajnigandha shows no Coca-Cola pack.
    const inBrand = p => typeof brandHasSku !== "function" || typeof brandChoice === "undefined" || !brandChoice || p.skus.some(k => brandHasSku(k));
    // SKU Master sequence (Mohit 6 Dec 2026): packs follow the lowest sequence of their SKUs; packs with none keep Rate & Scheme order.
    const pseq = p => { const n = window.LWBSkuRank ? p.skus.map(k => LWBSkuRank.seq(k)).filter(Boolean) : []; return n.length ? Math.min(...n) : Infinity; };
    const bp0 = packs.filter(inBrand).map((p, i) => [p, pseq(p), i]).sort((a, b) => (a[1] - b[1]) || (a[2] - b[2])).map(x => x[0]);
    // Category wise: groups in the order of their first pack; packs keep their order inside a group.
    const cats = []; bp0.forEach(p => { const c = catOf(p); if(!cats.includes(c)) cats.push(c); });
    const bp = lastAll = cats.flatMap(c => bp0.filter(p => catOf(p) === c));
    [...catSel].forEach(c => { if(!cats.includes(c)) catSel.delete(c); });
    const cw = d.querySelector("#rcCatW"), cb = d.querySelector("#rcCatB");
    cw.hidden = cats.length < 2;
    cb.textContent = !catSel.size ? "All categories" : catSel.size === 1 ? ([...catSel][0] || "Other") : catSel.size + " categories";
    cb.classList.toggle("on", catSel.size > 0);
    d.querySelector("#rcCatF").innerHTML = '<label class="all"><input type="checkbox" data-c="*"' + (catSel.size ? "" : " checked") + "> All categories <small>" + bp.length + "</small></label>" +
      cats.map(c => '<label><input type="checkbox" data-c="' + esc(c) + '"' + (catSel.has(c) ? " checked" : "") + "> " + esc(c || "Other") + " <small>" + bp.filter(p => catOf(p) === c).length + "</small></label>").join("") +
      '<button type="button" data-done>Done</button>';
    // Buying status for this party + its asked rates (push-items.js, Mohit 6 Dec 2026). 18 Dec: status shown in ⓘ only.
    const PS = window.LWBPush && LWBPush.state.ok ? LWBPush : null;
    const stOf = p => PS ? PS.statusOf(p.skus) : null;
    const askOf = p => { if(!PS) return null; const ks = [rk(p.pack)].concat(p.skus); return PS.state.asks.find(a => ks.includes(rk(a.item_key || a.item))) || null; };
    const rows = bp.filter(p => (!q || p.pack.toUpperCase().includes(q) || p.skus.some(k => k.includes(q))) && (!catSel.size || catSel.has(catOf(p))));
    lastRows = rows;
    const showA = !canEdit && !!PS;   // cannot change the rate here: type what the party asks
    if(!rows.length){ list.innerHTML = '<p class="rc-empty">' + (bp.length ? "No pack matches." : packs.length ? "Rate card has no pack of the brand picked on top." : "No rate packs in Rate & Scheme yet.") + "</p>"; return; }
    // Phone: no Landing column, landing shows small under the margin (pack name gets the room).
    const narrow = window.matchMedia && matchMedia("(max-width:560px)").matches, showLc = showL && !narrow;
    const lh = admin() ? "LANDING" : "NET LANDING", nCol = 2 + (showL ? 1 : 0) + (showLc ? 1 : 0) + (showA ? 1 : 0) + 1;
    // Only packs with a rate can be ticked (nothing to send otherwise).
    const canTick = rows.filter(p => line(p).rate != null), allOn = canTick.length > 0 && canTick.every(p => sel.has(packs.indexOf(p)));
    const grp = cats.length > 1 && catSel.size !== 1;
    let lastCat = null;
    list.innerHTML = '<table class="rc-t" data-cf-off><colgroup><col class="rc-ck"><col><col class="rc-cr">' + (showLc ? '<col class="rc-cl">' : "") + (showL ? '<col class="rc-cm">' : "") + (showA ? '<col class="rc-ca">' : "") + "</colgroup>" +
      '<thead><tr><th><input type="checkbox" id="rcAll" aria-label="Tick all packs on screen"' + (allOn ? " checked" : "") + (canTick.length ? "" : " disabled") + "></th><th>PACK</th><th>RATE ₹</th>" + (showLc ? "<th>" + lh + "</th>" : "") + (showL ? "<th>MARGIN</th>" : "") + (showA ? "<th>PARTY ASKS ₹</th>" : "") + "</tr></thead><tbody>" +
      rows.map(p => {
        const c = catOf(p), gIdx = canTick.filter(x => catOf(x) === c).map(x => packs.indexOf(x));
        const gh = grp && c !== lastCat ? '<tr class="rc-g"><td colspan="' + nCol + '"><label><input type="checkbox" data-gc="' + esc(c) + '"' + (gIdx.length && gIdx.every(j => sel.has(j)) ? " checked" : "") + (gIdx.length ? "" : " disabled") + ' aria-label="Tick all ' + esc(c || "Other") + '">' + esc(c || "Other") + "</label></td></tr>" : "";
        lastCat = c;
        const L = line(p), i = packs.indexOf(p), ed = edits.has(i), r = ed ? edits.get(i) : L.rate;
        const ru = showL ? roiLine(i, L) : 0, ro = showL ? roiView(i, L) : 0, land0 = showL ? landing(L.key) : null, land = land0 == null ? null : land0 - ro, m = land != null && r != null && r !== "" ? number(r) - land : null;
        const roiAv = admin() && showL && ed && land0 != null ? roiOf(landingBySku.get(L.key), L.key) : 0;
        const roiBtn = roiAv > 0 ? '<button type="button" class="rc-roib' + (roiPick.has(i) ? " on" : "") + '" data-roi="' + i + '" title="Rate not working for this party? Use the company ROI ₹' + nf(roiAv) + ' / case on this rate">' + (roiPick.has(i) ? "ROI ₹" + nf(roiAv) + " ✓" : "Use ROI ₹" + nf(roiAv)) + "</button>" : "";
        const warn = ed && L.base != null && number(r) > number(L.base) ? '<span class="rc-warn">' + esc(L.baseLbl) + " ₹" + nf(L.base) + " is lower: party gets ₹" + nf(L.base) + "</span>" : "";
        // Admin sees "ROI ₹5 used"; Sales Head sees the red line as "Special rate" (no ROI word for the sales side).
        const roU = ed ? ru : L.roiUsed;
        const tag = roU ? '<span class="rc-roitag">' + (admin() ? "ROI ₹" + nf(roU) + " used" : "Special rate") + "</span>" : "";
        const ask = askOf(p), skuAdd = addSku(p), ps = stOf(p);
        const cls = [ed ? "rc-ch" : "", roU ? "rc-roi" : "", sel.has(i) ? "rc-sel" : ""].filter(Boolean).join(" ");
        const pend = ask && ask.status === "PENDING" && PS && PS.isHead() ? '<div class="rc-pa">Party asks ₹' + nf(ask.asked) + (ask.by ? " · " + esc(ask.by) : "") +
          ' <button type="button" class="g" data-ask="' + ask.id + '" data-act="GIVE">Give</button><button type="button" data-ask="' + ask.id + '" data-act="COUNTER">Counter</button><button type="button" class="x" data-ask="' + ask.id + '" data-act="REJECT" aria-label="Reject">✕</button></div>' : "";
        const aw = askEdits.has(i) ? askEdits.get(i) : "";
        // Rate ask only for an item not taken for 30+ days, once in 30 days (lwb_party_rate_ask_rules_setup.sql).
        const blk = PS && !(ask && ask.status === "PENDING") ? PS.askBlock([p.pack].concat(p.skus), ps) : "";
        const aSt = !ask ? "" : ask.status === "PENDING" ? '<span class="rc-as p">₹' + nf(ask.asked) + " pending</span>" : ask.status === "REJECTED" ? '<span class="rc-as r">₹' + nf(ask.asked) + " rejected</span>" : '<span class="rc-as g">Given ₹' + nf(ask.final_rate) + "</span>";
        // 18 Dec 2026 (Mohit): no "Grade A+ · Offer ₹x is higher" line under the pack (grade is on top); it is in the ⓘ.
        const sub = L.src + (L.hi ? " · " + L.hi : "");
        return gh + '<tr data-i="' + i + '"' + (cls ? ' class="' + cls + '"' : "") + '><td><input type="checkbox" data-sel="' + i + '"' + (sel.has(i) ? " checked" : "") + (L.rate == null ? " disabled" : "") + ' aria-label="Tick ' + esc(p.pack) + ' to send"></td>' +
          '<td class="rc-p"><b>' + esc(p.pack) + '<button type="button" class="rc-i' + (histOpen === i ? " on" : "") + '" data-h="' + i + '" aria-label="Details of ' + esc(p.pack) + '" title="Rate change history and last buying">i</button>' +
          (skuAdd ? '<button type="button" class="rc-add" data-add="' + i + '" title="Add ' + esc(skuAdd) + ' to this PO" aria-label="Add to PO">+</button>' : "") + "</b>" +
          tag + roiBtn + warn + pend + "</td>" +
          "<td>" + (canEdit ? '<input class="rc-in" type="number" inputmode="decimal" step="0.01" min="0" value="' + esc(r == null ? "" : r) + '" aria-label="Rate for ' + esc(p.pack) + '">'
            : L.rate == null ? '<span class="rc-r none">Not set</span>' : '<span class="rc-r">₹' + nf(L.rate) + "</span>") + "</td>" +
          (showLc ? '<td class="rc-l">' + (land == null ? "—" : nf(land) + (admin() && ro > 0 ? '<small class="rc-roiv">ROI −' + nf(ro) + "</small>" : "")) + "</td>" : "") + (showL ? '<td class="rc-m ' + (m == null ? "" : m > 0 ? "pos" : "neg") + '">' + (m == null ? "—" : "<b>" + (m > 0 ? "+" : m < 0 ? "−" : "") + nf(Math.abs(m)) + "</b>") + (land == null ? "" : '<small class="rc-ml">L ' + nf(land) + "</small>") + "</td>" : "") +
          (showA ? "<td>" + (blk ? '<span class="rc-as" style="color:#8a909a;white-space:normal" title="Rate ask only for items not taken for 30+ days, once in 30 days">' + (blk === "Bought in the last 30 days" ? "—" : esc(blk)) + "</span>"
            : '<input class="rc-ask' + (aw ? " on" : "") + '" type="number" inputmode="decimal" step="0.01" min="0" placeholder="₹" value="' + esc(aw) + '" aria-label="Rate the party asks for ' + esc(p.pack) + '">' + aSt) + "</td>" : "") + "</tr>" +
          (histOpen === i ? '<tr class="rc-h"><td colspan="' + nCol + '">' + (sub ? '<div class="rc-st"><span>Rate from <b>' + esc(sub) + "</b></span></div>" : "") + statusHtml(p, ps) + (canHist() ? histHtml() : "") + "</td></tr>" : "");
      }).join("") + "</tbody></table>";
    const tick = (ids, on) => { ids.forEach(j => on ? sel.add(j) : sel.delete(j)); paint(); };
    list.querySelector("#rcAll").onchange = e => tick(canTick.map(p => packs.indexOf(p)), e.target.checked);
    list.querySelectorAll("[data-gc]").forEach(b => b.onchange = () => tick(canTick.filter(p => catOf(p) === b.dataset.gc).map(p => packs.indexOf(p)), b.checked));
    list.querySelectorAll("[data-sel]").forEach(b => b.onchange = () => tick([Number(b.dataset.sel)], b.checked));
    list.querySelectorAll(".rc-i").forEach(b => b.onclick = () => openHist(Number(b.dataset.h)));
    list.querySelectorAll(".rc-roib").forEach(b => b.onclick = () => { const i = Number(b.dataset.roi); roiPick.has(i) ? roiPick.delete(i) : roiPick.add(i); paint(); });
    list.querySelectorAll(".rc-add").forEach(b => b.onclick = () => {
      const p = packs[Number(b.dataset.add)], name = addSku(p);
      if(!name || typeof addSkuLine !== "function") return;
      const row = addSkuLine(name, 0);
      b.classList.add("done"); b.textContent = "✓";
      document.getElementById("rcNote").textContent = name + " added to the PO. Type the cases there.";
      if(row) row.classList.add("rc-new");
    });
    list.querySelectorAll(".rc-ask").forEach(inp => inp.oninput = () => {
      const i = Number(inp.closest("tr").dataset.i);
      if(Number(inp.value) > 0) askEdits.set(i, inp.value); else askEdits.delete(i);
      inp.classList.toggle("on", askEdits.has(i)); foot();
    });
    list.querySelectorAll(".rc-pa button").forEach(b => b.onclick = async () => {
      const id = Number(b.dataset.ask), act = b.dataset.act, a = LWBPush.state.asks.find(x => x.id === id);
      let rate = null;
      if(act === "COUNTER"){ const v = prompt("Counter rate (₹ per case):", a ? String(a.our_rate || a.asked) : ""); if(v == null) return; rate = Number(v); if(!(rate > 0)){ alert("Enter a rate above 0."); return; } }
      if(act === "REJECT" && !confirm("Reject the asked rate ₹" + nf(a ? a.asked : 0) + "?")) return;
      b.parentNode.querySelectorAll("button").forEach(x => x.disabled = true);
      const r = await LWBPush.decide(id, act, rate);
      if(r && r.status !== "REJECTED"){ await loadPartyRates(selectedParty.customer_name); if(typeof applyRates === "function") applyRates(); }
      paint();
    });
    list.querySelectorAll(".rc-in").forEach(inp => {
      inp.oninput = () => {
        const i = Number(inp.closest("tr").dataset.i), L = line(packs[i]), was = edits.has(i);
        if(inp.value === "" || (L.rate != null && number(inp.value) === number(L.rate))) edits.delete(i); else edits.set(i, inp.value);
        if(!edits.has(i)) roiPick.delete(i);
        if(admin() && was !== edits.has(i)){ paint(); const ni = document.querySelector('#rcList tr[data-i="' + i + '"] .rc-in'); if(ni){ ni.focus(); const v = ni.value; ni.value = ""; ni.value = v; } }
        else repaintRow(inp.closest("tr"), i);
        foot();
      };
    });
    foot();
  }
  // Only the changed row (keeps the cursor in the box while typing).
  function repaintRow(tr, i){
    const p = packs[i], L = line(p), ed = edits.has(i), r = ed ? edits.get(i) : L.rate;
    tr.classList.toggle("rc-ch", ed);
    const w = tr.querySelector(".rc-warn"); if(w) w.remove();
    if(ed && L.base != null && number(r) > number(L.base)) tr.querySelector(".rc-p").insertAdjacentHTML("beforeend", '<span class="rc-warn">' + esc(L.baseLbl) + " ₹" + nf(L.base) + " is lower: party gets ₹" + nf(L.base) + "</span>");
    const mc = tr.querySelector(".rc-m"); if(!mc) return;
    const l0 = landing(L.key), land = l0 == null ? null : l0 - roiView(i, L), m = land != null && r != null && r !== "" ? number(r) - land : null;
    mc.className = "rc-m " + (m == null ? "" : m > 0 ? "pos" : "neg");
    mc.innerHTML = (m == null ? "—" : "<b>" + (m > 0 ? "+" : m < 0 ? "−" : "") + nf(Math.abs(m)) + "</b>") + (land == null ? "" : '<small class="rc-ml">L ' + nf(land) + "</small>");
  }
  const istDay = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const dayTxt = v => new Date(v + "T12:00:00+05:30").toLocaleDateString("en-IN", {day: "2-digit", month: "short", timeZone: "Asia/Kolkata"});
  function foot(){
    const d = dlg(), b = d.querySelector("#rcSave"), n = edits.size;
    const ab = d.querySelector("#rcAsk"), na = askEdits.size;
    ab.hidden = canEditRates || peopleOpen || imgOpen || sentOpen || !(window.LWBPush && LWBPush.state.ok); ab.disabled = !na || askBusy;
    ab.textContent = askBusy ? "Sending…" : na ? "Send " + na + " rate ask" + (na > 1 ? "s" : "") : "Send rate ask";
    // From / Till date of the changed rates (Mohit, 29 Dec 2026). After the Till date the party goes back to the grade rate.
    const dt = d.querySelector("#rcDt"), f = d.querySelector("#rcFrom"); dt.hidden = !canEditRates || !n || peopleOpen || imgOpen || sentOpen;
    f.min = d.querySelector("#rcTill").min = istDay(); if(!n){ f.value = ""; d.querySelector("#rcTill").value = ""; } else if(!f.value) f.value = istDay();
    b.hidden = !canEditRates || peopleOpen || imgOpen || sentOpen; b.disabled = !n || busy;
    b.textContent = busy ? "Saving…" : n ? "Save " + n + " rate" + (n > 1 ? "s" : "") : "Save";
    if(!(imgOpen && quoteDone)) d.querySelector("#rcNote").classList.remove("rc-ok");
    if(imgOpen){ if(!quoteDone) d.querySelector("#rcNote").textContent = "Pack, category + rate only. Kept in 🕘 Sent when you share it."; return; }
    if(sentOpen){ d.querySelector("#rcNote").textContent = "Rate lists sent to this party, newest first."; return; }
    if(!sel.size && !n && catSel.size){ d.querySelector("#rcNote").innerHTML = "<b>" + catSel.size + " categor" + (catSel.size > 1 ? "ies" : "y") + "</b> picked. 📷 Image = their packs."; return; }
    if(sel.size && !n){ d.querySelector("#rcNote").innerHTML = "<b>" + sel.size + " ticked</b>. Tap 📤 Send for the party image / WhatsApp."; return; }
    d.querySelector("#rcNote").textContent = canEditRates ? (n ? "Saved as this party's rate for these dates (Party Rate Offer)." : "Type a new rate to change it for this party.") : window.LWBPush && LWBPush.state.ok ? "Party asks ₹: only for items not taken 30+ days, once in 30 days." : "View only";
  }

  async function save(){
    if(!edits.size || busy || !selectedParty) return;
    const lines = [];
    for(const [i, v] of edits){
      const r = Number(v);
      if(!(r > 0)){ alert("Enter a rate above 0 for " + packs[i].pack + "."); return; }
      const lk = line(packs[i]).key, land = landingBySku.get(lk) && rateSettings ? calcLanding(landingBySku.get(lk), 0, lk) : null;
      const roi = roiPick.has(i) ? roiOf(landingBySku.get(lk), lk) : 0;
      lines.push({item: packs[i].pack, rate: r, landing: land == null ? null : Math.round(land * 100) / 100, roi: roi > 0 ? roi : null});
    }
    const from = document.getElementById("rcFrom").value || istDay(), till = document.getElementById("rcTill").value;
    if(from < istDay()){ alert("From date cannot be before today."); return; }
    if(till && till < from){ alert("Till date is before the From date."); return; }
    let done = "Saved. Order lines use the new rate.";
    busy = true; foot();
    try{
      // Admin / allowed Sales Head / Salesman (lwb_rate_card_perm_setup.sql): one continuous Party Rate Offer from today.
      const {data, error} = await db.rpc("lwb_rate_card_save", {p:{party_name: selectedParty.customer_name, party_code: selectedParty.customer_code || null, lines, valid_from: from, valid_to: till || null}});
      if(error) throw error;
      done = from > istDay() ? "Saved. The new rate starts on " + dayTxt(from) + (till ? ", till " + dayTxt(till) : "") + "." : till ? "Saved till " + dayTxt(till) + ". Order lines use the new rate." : done;
      edits.clear(); roiPick.clear();
      await loadPartyRates(selectedParty.customer_name);
      await loadRoiLines(); histOpen = -1;
      if(typeof applyRates === "function") applyRates();
    }catch(e){
      alert("Rate not saved: " + (e && e.message ? e.message : e));
    }finally{ busy = false; paint(); if(!edits.size) document.getElementById("rcNote").textContent = done; }
  }

  // First SKU of the pack that is in the SKU Master (and in the brand picked on top): "+" adds it to the PO.
  function addSku(p){
    if(typeof skuMasterByName === "undefined" || typeof addSkuLine !== "function") return "";
    const k = p.skus.find(x => skuMasterByName.has(x) && (typeof brandHasSku !== "function" || brandHasSku(x)));
    return k ? String(skuMasterByName.get(k).sku_name || k).trim() : "";
  }
  async function sendAsks(){
    if(!askEdits.size || askBusy || !selectedParty) return;
    const lines = [...askEdits].map(([i, v]) => ({item: packs[i].pack, asked: Number(v), our_rate: line(packs[i]).rate}));
    askBusy = true; foot();
    try{
      const {error} = await db.rpc("lwb_rate_ask_add", {p: {party_name: selectedParty.customer_name, lines}});
      if(error) throw error;
      askEdits.clear();
      await LWBPush.load(selectedParty.customer_name);
      document.getElementById("rcNote").textContent = lines.length + " rate ask" + (lines.length > 1 ? "s" : "") + " sent to Sales Head / Admin.";
    }catch(e){ alert("Rate ask not sent: " + (e && e.message ? e.message : e)); }
    finally{ askBusy = false; paint(); }
  }

  async function loadRoiLines(){
    roiLines = new Map();
    if(!head() || !selectedParty) return;
    try{
      const {data, error} = await db.rpc("lwb_party_rate_last", {p_party: selectedParty.customer_name});
      if(error) throw error;
      (Array.isArray(data) ? data : []).forEach(x => { if(number(x.roi) > 0) roiLines.set(rk(x.item_key || x.item), {roi: x.roi, offer_no: x.offer_no || ""}); });
    }catch(e){ console.warn("Rate card: ROI lines not loaded", e); }
  }

  const canHist = () => head() || canEditRates;
  const hDay = v => { const d = new Date(String(v).length <= 10 ? v + "T12:00:00+05:30" : v); return isNaN(d) ? "" : d.toLocaleDateString("en-IN",{day:"2-digit",month:"short",year:"2-digit",timeZone:"Asia/Kolkata"}); };
  // 18 Dec 2026 (Mohit): Never bought / last bought days moved off the row into the ⓘ panel.
  function statusHtml(p, ps){
    const PS = window.LWBPush && LWBPush.state.ok ? LWBPush : null;
    if(!PS || !ps) return "";
    const day = v => hDay(String(v).slice(0, 10));
    if(ps.kind === "never"){ const n = PS.parties(addSku(p) || p.skus[0]); return '<div class="rc-st"><span class="nv"><b class="nv">Never bought</b> by this party</span>' + (n ? "<span><b>" + n + "</b> other parties buy it</span>" : "") + "</div>"; }
    return '<div class="rc-st"><span>Last bought <b>' + esc(day(ps.last)) + "</b> (" + ps.days + " day" + (ps.days === 1 ? "" : "s") + " ago)</span>" + (ps.qty ? "<span>Last order <b>" + nf(ps.qty) + " cs</b></span>" : "") + (ps.n ? "<span><b>" + ps.n + "</b> orders</span>" : "") + "</div>";
  }
  function histHtml(){
    if(histRows == null) return '<span class="rc-hc">Loading…</span>';
    if(histRows === false) return '<span class="rc-hc">Could not load. Try again.</span>';
    if(!histRows.length) return '<span class="rc-hc">No rate given to this party for this pack yet (Grade / Focus rate only).</span>';
    const live = histRows.filter(x => x.status === "ACTIVE");
    return '<div class="rc-hl">' + histRows.map(x => {
      const on = x.status === "ACTIVE", k = live.indexOf(x), prev = on && k >= 0 ? live[k + 1] : null;
      const ch = prev ? number(x.rate) - number(prev.rate) : 0;
      return '<span class="rc-hc' + (on && k === 0 ? " first" : "") + (on ? "" : " off") + '" title="' + esc((x.offer_no || "") + (on ? "" : " · cancelled")) + '"><b>₹' + nf(x.rate) + "</b>" +
        (ch ? ' <span class="' + (ch > 0 ? "rc-up" : "rc-dn") + '">' + (ch > 0 ? "+" : "−") + nf(Math.abs(ch)) + "</span>" : "") +
        (number(x.roi) > 0 && admin() ? ' <span class="rc-roitag">ROI</span>' : "") +
        "<br>" + esc(hDay(x.offer_date)) + " · " + esc(x.by || "") + "</span>";
    }).join("") + "</div>";
  }
  async function openHist(i){
    if(histOpen === i){ histOpen = -1; paint(); return; }
    histOpen = i; histRows = null; paint();
    if(!canHist()) return;
    try{
      const {data, error} = await db.rpc("lwb_rate_card_history", {p_party: selectedParty.customer_name, p_item: packs[i].pack});
      if(error) throw error;
      if(histOpen === i){ histRows = Array.isArray(data) ? data : []; paint(); }
    }catch(e){ if(histOpen === i){ histRows = false; paint(); } }
  }
  // Admin: tick which Sales Head / Salesman may change rates here.
  async function people(){
    const d = dlg(), list = d.querySelector("#rcList");
    paint(); d.querySelector("#rcRoi").hidden = true;
    list.innerHTML = '<p class="rc-empty">Loading…</p>';
    let rows = [];
    try{ const {data, error} = await db.rpc("lwb_rate_card_people"); if(error) throw error; rows = Array.isArray(data) ? data : []; }
    catch(e){ list.innerHTML = '<p class="rc-empty">Could not load. Try again.</p>'; return; }
    const draw = () => {
      list.innerHTML = '<div class="rc-pp"><p>Admin can always change rates. Turn ON the sales-side logins who may change a party\'s rate in the Rate card. Others only see it.</p>' +
        (rows.length ? rows.map((x, j) => '<div class="rc-pr"><b>' + esc(x.name) + '</b><small>' + (x.role === "manager" ? "Sales Head" : "Salesman") + '</small><button type="button" data-j="' + j + '" class="' + (x.allowed ? "on" : "") + '">' + (x.allowed ? "Can change" : "View only") + "</button></div>").join("")
          : '<p>No active Sales Head / Salesman login.</p>') + "</div>";
      list.querySelectorAll("button[data-j]").forEach(b => b.onclick = async () => {
        const x = rows[Number(b.dataset.j)]; b.disabled = true;
        const {error} = await db.rpc("lwb_rate_card_people_set", {p_user: x.id, p_on: !x.allowed});
        if(error) alert("Not saved: " + error.message); else x.allowed = !x.allowed;
        draw();
      });
    };
    draw();
  }
  /* 16 Dec 2026 (Mohit): clean rate card photo for the party: only pack name + rate (no landing, margin, grade, offer).
     Packs = the list on screen (search / All / Never / 30+), saved rates only. Phone: share sheet; computer: Copy / Download. */
  function imgData(){
    const src = sel.size ? lastAll.filter(p => sel.has(packs.indexOf(p))) : lastRows;
    const ls = src.map(p => ({pack: p.pack, category: catOf(p), rate: line(p).rate})).filter(x => x.rate != null && number(x.rate) > 0);
    // Category groups in the order they first come; packs keep their order inside a group.
    const ord = []; ls.forEach(x => { if(!ord.includes(x.category)) ord.push(x.category); });
    ls.sort((a, b) => ord.indexOf(a.category) - ord.indexOf(b.category));
    const b = typeof pickedBrand === "function" ? pickedBrand() : null;
    const dt = new Date().toLocaleDateString("en-GB", {day: "2-digit", month: "short", year: "numeric"}).replace(/ /g, "-");
    return {party: String(selectedParty.customer_name || "").toUpperCase(), brand: b && b.name ? String(b.name).toUpperCase() : "", date: dt, lines: ls, cats: ls.some(x => x.category)};
  }
  // 18 Dec 2026 (Mohit): professional party image: dark teal header with gold line, category bands, clean rows.
  function drawImg(o){
    const sc = 2, W = 560, TH = 104, CH = 32, rowH = 44, FH = 46, FT = (b, z) => (b ? "600 " : "") + z + 'px "Segoe UI",Roboto,Arial,sans-serif';
    const cats = []; o.lines.forEach(l => { if(!cats.includes(l.category)) cats.push(l.category); });
    const grp = cats.length > 1 || (cats.length === 1 && cats[0]);
    const H = TH + 36 + o.lines.length * rowH + (grp ? cats.length * CH : 0) + FH;
    const cv = document.createElement("canvas"); cv.width = W * sc; cv.height = H * sc;
    const g = cv.getContext("2d"); g.scale(sc, sc); g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
    const txt = (t, x, y, z, c, b, al, mw) => { g.fillStyle = c; g.textAlign = al || "left"; g.textBaseline = "middle"; let s = z; g.font = FT(b, s); while(mw && g.measureText(t).width > mw && s > 10){ s--; g.font = FT(b, s); } g.fillText(t, x, y); };
    g.fillStyle = "#122d4f"; g.fillRect(0, 0, W, TH);
    g.fillStyle = "#ff6a13"; g.fillRect(0, TH - 4, W, 4);
    txt("LUXURY WRIST BRAND", 24, 24, 11.5, "#ff6a13", true);
    txt("RATE CARD", W - 24, 24, 11.5, "#ff6a13", true, "right");
    txt(o.party, 24, 54, 22, "#fff", true, "left", W - 48);
    txt([o.brand, "Rate per case", "As on " + o.date].filter(Boolean).join("   •   "), 24, 80, 12.5, "#b9c4d1", false, "left", W - 48);
    let y = TH; g.fillStyle = "#f5f6f8"; g.fillRect(0, y, W, 36);
    txt("PACK", 24, y + 18, 11.5, "#6b7280", true); txt("RATE (₹)", W - 24, y + 18, 11.5, "#6b7280", true, "right"); y += 36;
    const line1 = yy => { g.strokeStyle = "#eceef2"; g.lineWidth = 1; g.beginPath(); g.moveTo(24, yy - .5); g.lineTo(W - 24, yy - .5); g.stroke(); };
    (grp ? cats : [null]).forEach(c => {
      if(grp){ g.fillStyle = "#fff3eb"; g.fillRect(0, y, W, CH); g.fillStyle = "#ff6a13"; g.fillRect(0, y, 4, CH);
        txt(String(c || "Other").toUpperCase(), 24, y + CH / 2, 12, "#b84300", true); y += CH; }
      o.lines.filter(l => !grp || l.category === c).forEach(l => {
        txt(String(l.pack).toUpperCase(), 24, y + rowH / 2, 15.5, "#212121", false, "left", W - 190);
        txt("₹ " + nf(number(l.rate)), W - 24, y + rowH / 2, 18, "#122d4f", true, "right"); y += rowH; line1(y);
      });
    });
    txt("Rates per case, subject to change.  luxurywristbrand.com", W / 2, y + FH / 2, 11, "#8a909a", false, "center");
    return cv;
  }
  // Same list as WhatsApp text: party, brand + date, then category blocks of "PACK - ₹ rate".
  function waText(o){
    const out = ["*" + o.party + "*", [o.brand, "Rate per case", o.date].filter(Boolean).join(" · ")];
    let cat = null;
    o.lines.forEach(l => {
      if(o.cats && l.category !== cat){ cat = l.category; out.push("", "*" + (cat || "OTHER") + "*"); }
      else if(!o.cats && cat === null){ cat = ""; out.push(""); }
      out.push(String(l.pack).toUpperCase() + " - ₹" + nf(number(l.rate)));
    });
    out.push("", "- Luxury Wrist Brand");
    return out.join("\n");
  }
  // Keep this list once as sent (first Share / Copy / Download / WhatsApp of this view).
  async function record(o, via){
    if(quoteDone) return;
    quoteDone = {busy: true};
    try{
      const {data, error} = await db.rpc("lwb_rate_quote_save", {p: {party_name: selectedParty.customer_name, party_code: selectedParty.customer_code || null,
        brand: o.brand || null, via, lines: o.lines.map(l => ({pack: l.pack, category: l.category || null, rate: number(l.rate)}))}});
      if(error) throw error;
      quoteDone = data || {}; sentRows = null;
      const t = new Date(quoteDone.sent_at || Date.now()).toLocaleString("en-IN", {day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata"});
      const n = document.getElementById("rcNote"); if(n){ n.textContent = "✓ Kept in 🕘 Sent · " + t + " · " + o.lines.length + " pack" + (o.lines.length > 1 ? "s" : ""); n.classList.add("rc-ok"); }
    }catch(e){
      quoteDone = null;
      alert("Sent, but the list was not kept in 🕘 Sent: " + (e && e.message ? e.message : e));
    }
  }
  async function shareJs(){
    if(window.LWBShare) return window.LWBShare;
    try{ await new Promise((ok, bad) => { const s = document.createElement("script"); s.src = "wa-share.js?v=20261207a"; s.onload = ok; s.onerror = bad; document.head.appendChild(s); }); }catch(e){}
    return window.LWBShare || null;
  }
  async function image(){
    const d = dlg(), list = d.querySelector("#rcList");
    paint(); foot();
    if(!packs){ list.innerHTML = '<p class="rc-empty">Loading…</p>'; return; }
    const o = imgData();
    if(!o.lines.length){ list.innerHTML = '<p class="rc-empty">' + (sel.size ? "No ticked pack has a rate." : "No pack with a rate in this list.") + "</p>"; return; }
    const cv = drawImg(o), blob = await new Promise(ok => cv.toBlob(ok, "image/png"));
    const file = ("Rate card " + o.party + " " + o.date).replace(/[^\w .-]+/g, "").trim() + ".png";
    if(!imgOpen) return;
    list.innerHTML = '<div class="rc-iv"><img alt="Rate card image" src="' + cv.toDataURL("image/png") + '"><p>' + o.lines.length + " pack" + (o.lines.length > 1 ? "s" : "") + (sel.size ? " ticked" : "") + " · pack, category + rate only" + (edits.size ? " · unsaved rate changes are not in it" : "") + '</p>' +
      '<div class="rc-ib"><button type="button" class="g" data-a="share">📤 Share</button><button type="button" class="wa" data-a="wa">💬 WhatsApp text</button><button type="button" data-a="copy">📋 Copy</button><button type="button" data-a="dl">⬇ Download</button></div><p id="rcImsg"></p></div>';
    const say = t => { const m = document.getElementById("rcImsg"); if(m) m.textContent = t; };
    const f = new File([blob], file, {type: "image/png"});
    const canShare = !!(navigator.canShare && navigator.canShare({files: [f]}));
    const sb = list.querySelector('[data-a="share"]'); if(!canShare) sb.remove();
    list.querySelectorAll(".rc-ib button").forEach(b => b.onclick = async () => {
      const a = b.dataset.a;
      if(a === "share"){ try{ await navigator.share({files: [f], title: "Rate card"}); record(o, "IMAGE"); }catch(e){ if(e.name !== "AbortError") say("Could not share. Use Download."); } }
      else if(a === "copy"){ try{ await navigator.clipboard.write([new ClipboardItem({"image/png": blob})]); say("Copied. Paste it in WhatsApp."); record(o, "COPY"); }catch(e){ say("This browser cannot copy images. Use Download."); } }
      else if(a === "wa"){
        const text = waText(o), S = await shareJs();
        if(!S){ try{ window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank"); }catch(e){} record(o, "WHATSAPP"); return; }
        // Share popup (To = this party from the Dial Book). Moved inside this popup so it is on top and clickable.
        S.open({to: selectedParty.customer_name, text, title: "Rate list to the party", client: db});
        const bk = [...document.querySelectorAll(".lwb-ws-back")].pop();
        if(bk){ d.appendChild(bk); bk.querySelectorAll(".go,.cp,.ns").forEach(x => x.addEventListener("click", () => record(o, "WHATSAPP"))); }
      }
      else { const u = URL.createObjectURL(blob), x = document.createElement("a"); x.href = u; x.download = file; document.body.appendChild(x); x.click(); x.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000); say("Downloaded."); record(o, "DOWNLOAD"); }
    });
  }
  // 🕘 Sent: rate lists sent to this party (newest first). Tap one: its packs, category and rate then, + today's rate if changed.
  const sTime = v => { const d = new Date(v); return isNaN(d) ? "" : d.toLocaleString("en-IN", {day: "2-digit", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata"}); };
  const VIA = {IMAGE: "Image", WHATSAPP: "WhatsApp", COPY: "Copy", DOWNLOAD: "Download"};
  async function sent(){
    const d = dlg(), list = d.querySelector("#rcList");
    paint(); foot();
    if(sentRows == null){
      list.innerHTML = '<p class="rc-empty">Loading…</p>';
      try{ const {data, error} = await db.rpc("lwb_rate_quote_list", {p_party: selectedParty.customer_name}); if(error) throw error; sentRows = Array.isArray(data) ? data : []; }
      catch(e){ if(sentOpen) list.innerHTML = '<p class="rc-empty">Could not load. Try again.</p>'; return; }
    }
    if(!sentOpen) return;
    const nowOf = pk => { const p = packs && packs.find(x => rk(x.pack) === rk(pk)); return p ? line(p).rate : null; };
    list.innerHTML = '<div class="rc-sl"><p>' + (head() ? "Every rate list sent to this party." : "Rate lists you sent to this party.") + "</p>" + (sentRows.length ? sentRows.map((q, j) => {
      const on = sentPick === j, ls = Array.isArray(q.lines) ? q.lines : [];
      let cat = null, body = "";
      if(on){
        const cats = ls.some(l => l.category);
        body = '<div class="rc-sd"><table><thead><tr><th>Pack</th><th>Rate ₹</th></tr></thead><tbody>' + ls.map(l => {
          const now = nowOf(l.pack), ch = now != null && number(now) !== number(l.rate);
          const hd = cats && l.category !== cat ? (cat = l.category, '<tr class="rc-cat"><td colspan="2">' + esc(cat || "OTHER") + "</td></tr>") : "";
          return hd + "<tr><td>" + esc(l.pack) + "</td><td><b>₹" + nf(number(l.rate)) + "</b>" + (ch ? '<span class="rc-now ' + (number(now) > number(l.rate) ? "rc-up" : "rc-dn") + '">now ₹' + nf(number(now)) + "</span>" : "") + "</td></tr>";
        }).join("") + '</tbody></table><div class="acts"><button type="button" data-again="' + j + '">☑ Tick these packs again</button></div></div>';
      }
      return '<div class="rc-sc' + (on ? " on" : "") + '"><button type="button" data-s="' + j + '"><b>' + esc(sTime(q.sent_at)) + "</b><small>" + esc(q.count + " pack" + (q.count > 1 ? "s" : "") + " · " + (VIA[q.via] || q.via || "") + (q.by ? " · " + q.by : "")) + "</small><span>" + (on ? "▴" : "▾") + "</span></button>" + body + "</div>";
    }).join("") : '<p class="rc-empty">No rate list sent to this party yet. Tick packs and tap 📤 Send.</p>') + "</div>";
    list.querySelectorAll("[data-s]").forEach(b => b.onclick = () => { const j = Number(b.dataset.s); sentPick = sentPick === j ? -1 : j; sent(); });
    list.querySelectorAll("[data-again]").forEach(b => b.onclick = () => {
      const q = sentRows[Number(b.dataset.again)], ks = new Set((q.lines || []).map(l => rk(l.pack)));
      sel = new Set(); (packs || []).forEach((p, i) => { if(ks.has(rk(p.pack)) && line(p).rate != null) sel.add(i); });
      sentOpen = false; sentPick = -1; paint(); foot();
    });
  }
  async function loadInfo(){
    canEditRates = admin();
    try{ const {data, error} = await db.rpc("lwb_rate_card_info"); if(!error && data) canEditRates = !!data.can_edit; }catch(e){}
  }

  // Party picked (Admin): load packs + the party's ROI offers quietly, so order lines can mark "ROI used" by themselves.
  window.rateCardPreload = async function(){
    if(!admin() || !selectedParty) return;
    try{
      if(!packs){
        const {data, error} = await db.rpc("lwb_rate_card_packs");
        if(!error) packs = (Array.isArray(data) ? data : []).map(x => ({pack: String(x.pack || ""), skus: (x.skus || []).map(k => String(k).toUpperCase())}));
      }
      await Promise.all([loadRoiLines(), loadPartyRoi()]);
    }catch(e){}
  };
  window.rateCardRoiAv = function(sku){  // ROI ₹ that may be used on this SKU (0 = No-ROI category)
    if(!admin() || !partyRoi) return 0;
    const k = rk(sku), pk = landingBySku.get(k);
    return roiOf(pk, k);
  };
  /* Rate requests (Mohit, 7 Dec 2026): salesmen's lower-rate asks on POs are approved from here, not the old Party Rate Offer page. */
  async function reqCount(){
    const b = document.getElementById("rcReq"); if(!b) return;
    b.hidden = !head() || !window.LWBRateRecheck; if(b.hidden){ const dn = document.getElementById("rcDotN"); if(dn) dn.textContent = ""; return; }
    let n = 0; try { n = await LWBRateRecheck.pending(db); } catch(e) {}
    document.getElementById("rcReqN").textContent = n ? n : "";
    const dn = document.getElementById("rcDotN"); if(dn) dn.textContent = n ? n : "";
  }
  window.openRateCard = async function(){
    if(!selectedParty) return;
    const d = dlg(); edits.clear(); roiPick.clear(); askEdits.clear(); peopleOpen = false; imgOpen = false; histOpen = -1; catSel = new Set();
    sel = new Set(); sentOpen = false; sentRows = null; sentPick = -1; quoteDone = null;
    d.querySelector("#rcTitle").innerHTML = "Rate card<b>" + esc(String(selectedParty.customer_name || "").toUpperCase()) + "</b>";
    const g = pickGrade(), fs = focusSlab();
    d.querySelector("#rcSub").innerHTML = (g ? '<span class="rc-chip">Grade ' + esc(orderWeightKg() > 0 ? g.slab.name : g.start.name) + "</span>" : "") + (fs ? '<span class="rc-chip f">★ Focus party</span>' : "") + "<span>Rate per case</span>";
    d.querySelector("#rcFind").value = "";
    paint();
    try { d.showModal(); } catch(e) { d.setAttribute("open", ""); }
    const pushLoad = window.LWBPush && LWBPush.state.party !== rk(selectedParty.customer_name) ? LWBPush.load(selectedParty.customer_name) : null;
    await Promise.all([loadRoiLines(), loadInfo(), loadPartyRoi(), pushLoad, reqCount()]); paint();
    if(!packs){
      try{
        const {data, error} = await db.rpc("lwb_rate_card_packs");
        if(error) throw error;
        packs = (Array.isArray(data) ? data : []).map(x => ({pack: String(x.pack || ""), skus: (x.skus || []).map(k => String(k).toUpperCase())}));
      }catch(e){ document.getElementById("rcList").innerHTML = '<p class="rc-empty">Could not load the rate card. Try again.</p>'; return; }
    }
    paint();
  };
  // Save popup (push-items.js): this party's rate for one SKU, and the Rate card pack name of an SKU.
  window.rateCardSkuRate = key => { try{ return line({pack: key, skus: [rk(key)]}).rate; }catch(e){ return null; } };
  window.rateCardPackOf = key => { const p = packs && packs.find(x => x.skus.includes(rk(key))); return p ? p.pack : null; };
  window.rateCardPacksLoad = async () => {
    if(packs) return;
    try{ const {data, error} = await db.rpc("lwb_rate_card_packs"); if(!error) packs = (Array.isArray(data) ? data : []).map(x => ({pack: String(x.pack || ""), skus: (x.skus || []).map(k => String(k).toUpperCase())})); }catch(e){}
  };
  window.rateCardButton = () => '<button type="button" class="gt-rc" onclick="openRateCard()" title="All pack rates for this party">📋 Rate card</button>';
})();
