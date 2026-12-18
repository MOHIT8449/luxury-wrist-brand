/* Order Entry "Rate card" (Mohit, 6 Dec 2026).
   After a party is picked, the 📋 Rate card button (next to the grade sign) opens one popup with every pack
   (250 ml, 600 ml ...) and this party's rate, so all rates can be told on a call in one go.
   - Rate = same rule as the PO lines: lower of Party Rate Offer and Grade / Focus rate; else last bill; else slab.
   - Admin / Sales Head: change a rate right there (saved as a Party Rate Offer, from today, continuous) and see
     landing + margin per case. Admin: "With ROI" switch. Sales Head: Net landing (no ROI), the word ROI is not shown.
   - Salesman: view only, no landing / margin.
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
  let sel = new Set(), lastAll = [], sentOpen = false, sentRows = null, sentPick = -1, quoteDone = null;   // 18 Dec 2026: ticked pack indexes, sent lists
  let flt = "all", askEdits = new Map(), askBusy = false;   // filter chip, typed "Party asks ₹" per pack   // pack / item key -> {roi, offer_no}: Party Rate Offer lines marked "ROI rate" (Admin / Sales Head)
  const css = `
#rateCardDlg{width:min(600px,calc(100vw - 16px));max-height:calc(100dvh - 16px);margin:auto;inset:0;height:fit-content;border:0;border-radius:12px;padding:0;box-shadow:0 18px 50px #18284140}
#rateCardDlg::backdrop{background:#0f172a66}
.rc-wrap{display:flex;flex-direction:column;max-height:calc(100dvh - 16px)}
.rc-head{display:flex;align-items:center;gap:8px;padding:10px 12px 6px;border-bottom:1px solid #eef0f4}
.rc-head h3{font-size:15px;margin:0;line-height:1.2;overflow-wrap:anywhere}
.rc-head small{display:block;font-size:11.5px;color:#6b7686;font-weight:600;margin-top:2px}
.rc-x{flex:none;width:30px;height:30px;border-radius:50%;border:1px solid #d5dae2;background:#fff;font-size:15px;cursor:pointer;color:#3c4654}
.rc-tools{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 12px}
.rc-tools input{flex:1 1 120px;min-width:100px;height:32px;padding:0 10px;border:1px solid #d5dae2;border-radius:8px;font-size:13px}
.rc-roi{flex:none;height:32px;padding:0 10px;border-radius:999px;border:1px solid #1d5fa8;background:#fff;color:#1d5fa8;font-weight:800;font-size:12px;cursor:pointer;white-space:nowrap}
.rc-roi.on{background:#1d5fa8;color:#fff}
.rc-list{overflow:auto;padding:0 12px 6px;flex:1;min-height:0}
.rc-t{width:100%;min-width:0!important;border-collapse:collapse;font-size:13px;table-layout:fixed}
.rc-cr{width:96px}.rc-cl{width:84px}.rc-cm{width:74px}
.rc-t th{position:sticky;top:0;background:#f6f7f9;color:#5b6770;font-size:11px;font-weight:800;text-align:right;padding:5px 6px;text-transform:uppercase;letter-spacing:.02em}
.rc-t th:first-child{text-align:left}
.rc-t td{padding:5px 6px;border-bottom:1px solid #f0f2f5;text-align:right;vertical-align:middle}
.rc-t td:first-child{text-align:left}
.rc-p b{display:block;font-size:13px;color:#1c2836;overflow-wrap:anywhere}
.rc-p small{display:block;font-size:10.5px;color:#8a93a0;font-weight:600}
.rc-p small.hi{color:#b45309}
.rc-r{font-size:15px;font-weight:900;color:#12632f;white-space:nowrap}
.rc-r.none{color:#9aa3ad;font-weight:600;font-size:12px}
.rc-in{width:78px;min-width:0!important;margin:0;height:30px;text-align:right;font-weight:900;font-size:14px;color:#12632f;border:1px solid #cfd6df;border-radius:7px;padding:0 6px}
tr.rc-ch td{background:#fff8e1}
/* 6 Dec 2026 (Mohit): rate made with the ROI passed on (Party Rate Offer line marked ROI) -> whole line light red, blinks 3 times */
@keyframes rcBlink{0%,100%{background:#fdecec}50%{background:#f6c4c4}}
tr.rc-roi td{background:#fdecec;animation:rcBlink 1.1s ease-in-out 3}
tr.rc-roi td:first-child{box-shadow:inset 4px 0 0 #d92d20}
.rc-roib{display:inline-block;margin:2px 0 0 4px;height:22px;padding:0 8px;border-radius:999px;border:1px dashed #d92d20;background:#fff;color:#b42318;font-size:10.5px;font-weight:800;cursor:pointer;white-space:nowrap}.rc-roib.on{background:#d92d20;color:#fff;border-style:solid}
.rc-roitag{display:inline-block;margin-top:2px;padding:1px 7px;border-radius:999px;background:#d92d20;color:#fff;font-size:10px;font-weight:800;white-space:nowrap}
tr.rc-ch .rc-in{border-color:#d97706;color:#b45309}
.rc-l{color:#5b6770;white-space:nowrap}
.rc-roiv{display:block;font-size:10px;color:#1d5fa8;font-weight:700}
.rc-m{font-weight:800;white-space:nowrap}
.rc-m.pos{color:#12632f}.rc-m.neg{color:#b42318}
.rc-warn{font-size:10.5px;color:#b45309;font-weight:700;display:block}
.rc-foot{display:flex;gap:8px;align-items:center;padding:8px 12px;border-top:1px solid #eef0f4}
.rc-foot .rc-note{flex:1;min-width:0;font-size:11px;color:#6b7686}
.rc-foot button{height:34px;padding:0 14px;border-radius:8px;font-weight:800;font-size:13px;cursor:pointer;border:1px solid #d5dae2;background:#fff;color:#1c2836;white-space:nowrap}
.rc-foot .rc-save{background:#12632f;border-color:#12632f;color:#fff}
.rc-foot .rc-save:disabled{opacity:.45;cursor:default}
.rc-foot .rc-more{font-size:12px;font-weight:800;color:#1d4ed8;text-decoration:none;white-space:nowrap}
.rc-empty{padding:14px 2px;color:#6b7686;font-size:13px}
.rc-i{width:20px;height:20px;border-radius:50%;border:1px solid #1d5fa8;background:#eef4fc;color:#1d5fa8;font:italic 700 11px/1 Georgia,serif;cursor:pointer;padding:0;margin-left:5px;vertical-align:1px}
.rc-i.on{background:#1d5fa8;color:#fff}
tr.rc-h td{background:#f6f9fd;padding:6px}
.rc-hl{display:flex;flex-wrap:wrap;gap:5px}
.rc-hc{border:1px solid #dbe3ee;border-radius:8px;background:#fff;padding:3px 7px;font-size:11px;color:#5b6770;line-height:1.3}
.rc-hc b{font-size:13px;color:#1c2836}.rc-hc.first{border-color:#12632f;background:#f2faf4}.rc-hc.first b{color:#12632f}
.rc-hc.off{opacity:.55;text-decoration:line-through}
.rc-up{color:#b42318;font-weight:800}.rc-dn{color:#12632f;font-weight:800}
.rc-req b{background:#c8102e;color:#fff;border-radius:999px;padding:0 7px;margin-left:3px;font-size:11px}.rc-req b:empty{display:none}
.rc-ppl{flex:none;height:32px;padding:0 10px;border-radius:999px;border:1px solid #5b6770;background:#fff;color:#3c4654;font-weight:800;font-size:12px;cursor:pointer;white-space:nowrap}
.rc-pp{display:grid;gap:6px;padding:6px 0}
.rc-pp p{margin:0;font-size:12px;color:#6b7686}
.rc-pr{display:flex;align-items:center;gap:8px;border:1px solid #e3e7ee;border-radius:8px;padding:7px 10px;font-size:13px}
.rc-pr b{flex:1;min-width:0}.rc-pr small{color:#8a93a0;font-weight:700}
.rc-pr button{height:28px;min-width:74px;border-radius:999px;border:1px solid #c5ccd6;background:#fff;font-weight:800;font-size:12px;cursor:pointer;color:#5b6770}
.rc-pr button.on{background:#12632f;border-color:#12632f;color:#fff}
/* 6 Dec 2026 (Mohit): never bought / stopped items + "Party asks ₹" (push-items.js) */
.rc-flt{display:flex;gap:4px;flex:none}
.rc-flt button{height:30px;padding:0 9px;border-radius:999px;border:1px solid #d5dae2;background:#fff;font-weight:800;font-size:11.5px;color:#5b6770;cursor:pointer;white-space:nowrap}
.rc-flt button.on{background:#0f2a35;border-color:#0f2a35;color:#fff}
.rc-flt button.nv{color:#b42318;border-color:#f1b4ae}.rc-flt button.nv.on{background:#d92d20;border-color:#d92d20;color:#fff}
tr.rc-nv td{background:#fff8f7}tr.rc-nv td:first-child{box-shadow:inset 4px 0 0 #d92d20}
tr.rc-st td:first-child{box-shadow:inset 4px 0 0 #b54708}
.rc-p .lp-badge{margin-left:4px}
.rc-add{float:right;width:24px;height:24px;border-radius:50%;border:0;background:#12632f;color:#fff;font-weight:900;font-size:15px;line-height:1;cursor:pointer;margin-left:6px}
.rc-add.done{background:#dcf3e3;color:#12632f}
.rc-ca{width:88px}
.rc-ask{width:76px;min-width:0!important;margin:0;height:30px;text-align:right;font-weight:900;font-size:13px;border:1px solid #cfd6df;border-radius:7px;padding:0 6px}
.rc-ask.on{border-color:#d97706;background:#fff8e1;color:#b45309}
.rc-as{display:block;font-size:10.5px;font-weight:700;margin-top:2px;white-space:nowrap}
.rc-as.p{color:#b45309}.rc-as.r{color:#b42318}.rc-as.g{color:#12632f}
.rc-pa{display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-top:3px;font-size:11px;color:#b45309;font-weight:800}
.rc-pa button{height:22px;padding:0 8px;border-radius:999px;border:1px solid #d5dae2;background:#fff;font-weight:800;font-size:11px;cursor:pointer}
.rc-pa button.g{background:#12632f;border-color:#12632f;color:#fff}.rc-pa button.x{color:#b42318}
.rc-foot .rc-asks{background:#b45309;border-color:#b45309;color:#fff}
.rc-foot .rc-asks:disabled{opacity:.45;cursor:default}
/* 16 Dec 2026 (Mohit): 📷 Image of pack + rate only */
.rc-img{border-color:#12632f;color:#12632f}.rc-img.on{background:#12632f;color:#fff}
.rc-iv{display:grid;gap:8px;padding:6px 0;justify-items:center}
.rc-iv img{max-width:100%;max-height:52dvh;border:1px solid #e3e7ee;border-radius:8px}
.rc-iv p{margin:0;font-size:12px;color:#6b7686;text-align:center}
.rc-ib{display:flex;gap:6px;flex-wrap:nowrap}
.rc-ib button{height:34px;padding:0 12px;border-radius:8px;font-weight:800;font-size:13px;cursor:pointer;border:1px solid #d5dae2;background:#fff;color:#1c2836;white-space:nowrap}
.rc-ib .g{background:#12632f;border-color:#12632f;color:#fff}
.rc-cs{width:30px}
.rc-t th.rc-ck,.rc-t td.rc-ck{text-align:center;padding-left:2px;padding-right:2px}
.rc-ck input{width:18px;height:18px;margin:0;cursor:pointer;accent-color:#12632f;vertical-align:middle}
.rc-ck input:disabled{cursor:default;opacity:.35}
tr.rc-sel td{background:#eefaf1}
.rc-img.snd{background:#12632f;border-color:#12632f;color:#fff}
.rc-ib{flex-wrap:wrap;justify-content:center}
.rc-ib .wa{border-color:#16a34a;color:#15803d}
.rc-ok{color:#12632f!important;font-weight:800}
.rc-sl{display:grid;gap:6px;padding:6px 0}
.rc-sl>p{margin:0;font-size:12px;color:#6b7686}
.rc-sc{border:1px solid #e3e7ee;border-radius:8px;background:#fff}
.rc-sc>button{display:flex;width:100%;align-items:center;gap:8px;border:0;background:none;padding:8px 10px;text-align:left;cursor:pointer;font-size:13px;color:#1c2836}
.rc-sc>button b{flex:1;min-width:0}.rc-sc>button small{color:#6b7686;font-weight:700;font-size:11.5px;white-space:nowrap}
.rc-sc.on{border-color:#12632f}.rc-sc.on>button{background:#f2faf4}
.rc-sd{padding:4px 10px 10px}
.rc-sd table{width:100%;border-collapse:collapse;font-size:12.5px}
.rc-sd td{padding:4px 4px;border-bottom:1px solid #f0f2f5}.rc-sd td:last-child,.rc-sd th:last-child{text-align:right;white-space:nowrap}
.rc-sd th{font-size:10.5px;color:#5b6770;text-align:left;padding:3px 4px;text-transform:uppercase}
.rc-sd .rc-cat td{background:#f6f7f9;font-weight:800;font-size:11px;color:#5b6770}
.rc-sd .rc-now{display:block;font-size:10.5px;font-weight:700}
.rc-sd .acts{display:flex;gap:6px;margin-top:8px}
.rc-sd .acts button{height:30px;padding:0 12px;border-radius:8px;border:1px solid #12632f;background:#fff;color:#12632f;font-weight:800;font-size:12px;cursor:pointer}
.gt-rc{height:28px;padding:0 11px;border-radius:999px;border:1px solid #1d5fa8;background:#eef4fc;color:#1d5fa8;font-weight:800;font-size:12px;cursor:pointer;white-space:nowrap}
.gt-rc:hover{background:#dbe8f8}
@media (max-width:560px){
  .rc-t{font-size:12px}.rc-t th{font-size:10px;padding:4px 3px;white-space:normal;line-height:1.15}.rc-t td{padding:5px 3px}
  .rc-in{width:64px;font-size:13px}.rc-r{font-size:14px}
  .rc-cr{width:72px}.rc-cl{width:62px}.rc-cm{width:54px}.rc-p b{font-size:12.5px}
  .rc-foot .rc-note{display:none}
  .rc-wd{display:none}.rc-tools input{flex-basis:90px}
  .rc-tools{flex-wrap:wrap}.rc-flt{width:100%}.rc-flt button{flex:1;padding:0 4px}
  .rc-ca{width:66px}.rc-ask{width:60px;font-size:12px}.rc-as{white-space:normal}
  .rc-cs{width:26px}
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
    d.innerHTML = '<div class="rc-wrap"><div class="rc-head"><div style="flex:1;min-width:0"><h3 id="rcTitle">Rate card</h3><small id="rcSub"></small></div>' +
      '<button type="button" class="rc-x" aria-label="Close" data-close>✕</button></div>' +
      '<div class="rc-tools"><input id="rcFind" type="search" placeholder="Find pack (e.g. 250)" autocomplete="off"><button type="button" id="rcRoi" class="rc-roi on" hidden>With ROI</button><button type="button" id="rcImg" class="rc-ppl rc-img" title="Photo of pack name + rate only, to send the party on WhatsApp">📷 Image</button><button type="button" id="rcSent" class="rc-ppl" title="Rate lists sent to this party: which day, which rate">🕘<span class="rc-wd"> Sent</span></button><button type="button" id="rcPpl" class="rc-ppl" hidden title="Who can change rates">👥 Who can change</button><button type="button" id="rcReq" class="rc-ppl rc-req" hidden title="Lower rates salesmen asked on POs: Approve / Reject here">📩 Requests <b id="rcReqN"></b></button><span class="rc-flt" id="rcFlt"></span></div>' +
      '<div class="rc-list" id="rcList"></div>' +
      '<div class="rc-foot"><span class="rc-note" id="rcNote"></span><a id="rcMore" class="rc-more" href="party-rates.html" target="_blank" rel="noopener" hidden title="Rarely needed: one-time offer, many parties at once, WhatsApp image, ROI report">More ↗</a><button type="button" id="rcAsk" class="rc-asks" hidden disabled title="Send the rate the party asks to Sales Head / Admin">Send rate ask</button><button type="button" id="rcSave" class="rc-save" hidden disabled>Save</button><button type="button" data-close>Close</button></div></div>';
    document.body.appendChild(d);
    d.querySelectorAll("[data-close]").forEach(b => b.onclick = () => close());
    // Esc on the WhatsApp share popup (moved inside this one) closes only that popup, not the Rate card.
    d.addEventListener("keydown", e => { if(e.key === "Escape" && d.querySelector(".lwb-ws-back")) d._wsEsc = Date.now(); }, true);
    d.addEventListener("cancel", e => { if(d.querySelector(".lwb-ws-back") || Date.now() - (d._wsEsc || 0) < 600){ e.preventDefault(); return; } if((edits.size || askEdits.size) && !confirm("Changed rates are not saved. Close?")) e.preventDefault(); });
    d.querySelector("#rcFind").oninput = () => paint();
    d.querySelector("#rcRoi").onclick = () => { roiOn = !roiOn; paint(); };
    d.querySelector("#rcImg").onclick = () => { imgOpen = !imgOpen; peopleOpen = false; sentOpen = false; quoteDone = null; imgOpen ? image() : paint(); foot(); };
    d.querySelector("#rcSent").onclick = () => { sentOpen = !sentOpen; imgOpen = false; peopleOpen = false; sentOpen ? sent() : paint(); foot(); };
    d.querySelector("#rcSave").onclick = save;
    d.querySelector("#rcAsk").onclick = sendAsks;
    d.querySelector("#rcReq").onclick = () => { if(window.LWBRateRecheck) LWBRateRecheck.open(); };
    document.addEventListener("lwb-rate-ask-decided", reqCount);
    d.querySelector("#rcPpl").onclick = () => { peopleOpen = !peopleOpen; imgOpen = false; sentOpen = false; peopleOpen ? people() : paint(); foot(); };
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
    else if(offer){ rate = number(offer.rate); src = "Offer " + (offer.offer_no || ""); }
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
  // ROI ₹ per case used for "With ROI": the pack's own ROI, else ROI on Rate & Scheme (Landing ROI, else main ROI).
  // 6 Dec 2026 (Mohit): live packs have no own ROI and main ROI is 0, so "With ROI" showed the same landing as
  // "Without ROI". Now it uses the Landing ROI (the "ROI 5" of the PO grid) when the pack has none.
  // 6 Dec 2026 (Mohit): ROI = the ₹ / case set on Party Rate Offer > ROI ⚙ (company gives ₹5 on purchase), except the
  // categories ticked "No ROI" there. A pack's own ROI (Rate & Scheme) wins; with neither, Rate & Scheme Landing / main ROI.
  let partyRoi = null;   // {roi, skip:Set of categories}
  async function loadPartyRoi(){
    if(partyRoi || !head()) return;
    try{
      const {data, error} = await db.from("lwb_party_roi_settings").select("roi_per_case,no_roi_categories").eq("id", 1).maybeSingle();
      if(!error && data) partyRoi = {roi: number(data.roi_per_case), skip: new Set((data.no_roi_categories || []).map(rk))};
    }catch(e){ console.warn("Rate card: ROI setting not loaded", e); }
  }
  function roiOf(pk, key){
    const S = rateSettings || {};
    const own = pk && pk.roi != null && pk.roi !== "" ? number(pk.roi) : 0;
    if(own > 0) return own;
    if(partyRoi && partyRoi.roi > 0){
      const p = packs && packs.find(x => x.skus.includes(key));
      const cats = (p ? p.skus : [key]).map(k => rk(skuMasterByName.get(k)?.category)).filter(Boolean);
      return cats.some(c => partyRoi.skip.has(c)) ? 0 : partyRoi.roi;
    }
    return number(S.roi_landing) > 0 ? number(S.roi_landing) : number(S.roi_main);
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

  function paint(){
    const d = dlg(), list = d.querySelector("#rcList"), q = d.querySelector("#rcFind").value.trim().toUpperCase();
    const canEdit = canEditRates, showL = head() && rateSettings && landingBySku.size > 0;
    d.querySelector("#rcRoi").hidden = !(admin() && showL) || peopleOpen || imgOpen || sentOpen;
    const ib = d.querySelector("#rcImg"); ib.hidden = peopleOpen || sentOpen; ib.classList.toggle("on", imgOpen); ib.classList.toggle("snd", !imgOpen && sel.size > 0);
    ib.textContent = imgOpen ? "← Rates" : sel.size ? "📤 Send " + sel.size : "📷 Image";
    ib.title = sel.size ? "Image / WhatsApp of the " + sel.size + " ticked pack" + (sel.size > 1 ? "s" : "") + " for the party (kept in 🕘 Sent)" : "Photo of pack name + rate only, to send the party on WhatsApp. Tick packs to send only those.";
    const sb = d.querySelector("#rcSent"); sb.hidden = peopleOpen || imgOpen; sb.classList.toggle("on", sentOpen); sb.innerHTML = sentOpen ? "← Rates" : '🕘<span class="rc-wd"> Sent</span>';
    const pb = d.querySelector("#rcPpl"); pb.hidden = !admin(); pb.innerHTML = peopleOpen ? "← Rates" : '👥<span class="rc-wd"> Who can change</span>';
    d.querySelector("#rcMore").hidden = !head() || peopleOpen || imgOpen || sentOpen;
    if(peopleOpen || imgOpen || sentOpen) return;
    const rb = d.querySelector("#rcRoi"); rb.classList.toggle("on", roiOn); rb.innerHTML = '<span class="rc-wd">With </span>ROI' + (roiOn ? " ✓" : "");
    rb.title = roiOn ? "Landing after the company ROI. Tap to see landing without ROI" : "Tap to see every landing after the company ROI";
    if(!packs){ list.innerHTML = '<p class="rc-empty">Loading…</p>'; return; }
    // Only packs of the brand picked in the top bar (Mohit 6 Dec 2026): Rajnigandha shows no Coca-Cola pack.
    const inBrand = p => typeof brandHasSku !== "function" || typeof brandChoice === "undefined" || !brandChoice || p.skus.some(k => brandHasSku(k));
    // SKU Master sequence (Mohit 6 Dec 2026): packs follow the lowest sequence of their SKUs; packs with none keep Rate & Scheme order.
    const pseq = p => { const n = window.LWBSkuRank ? p.skus.map(k => LWBSkuRank.seq(k)).filter(Boolean) : []; return n.length ? Math.min(...n) : Infinity; };
    const bp = lastAll = packs.filter(inBrand).map((p, i) => [p, pseq(p), i]).sort((a, b) => (a[1] - b[1]) || (a[2] - b[2])).map(x => x[0]);
    // Never bought / stopped (30+ days) for this party + its asked rates (push-items.js, Mohit 6 Dec 2026).
    const PS = window.LWBPush && LWBPush.state.ok ? LWBPush : null;
    const stOf = p => PS ? PS.statusOf(p.skus) : null;
    const askOf = p => { if(!PS) return null; const ks = [rk(p.pack)].concat(p.skus); return PS.state.asks.find(a => ks.includes(rk(a.item_key || a.item))) || null; };
    const fb = d.querySelector("#rcFlt");
    if(PS){
      const nN = bp.filter(p => stOf(p).kind === "never").length, nS = bp.filter(p => stOf(p).kind === "stopped").length, nA = bp.filter(p => { const a = askOf(p); return a && a.status === "PENDING"; }).length;
      if(flt === "asked" && !nA) flt = "all";
      fb.innerHTML = [["all", "All"], ["never", "Never " + nN, "nv"], ["stopped", "30+ " + nS]].concat(nA ? [["asked", "Asked " + nA]] : [])
        .map(x => '<button type="button" data-f="' + x[0] + '" class="' + (x[2] || "") + (flt === x[0] ? " on" : "") + '">' + x[1] + "</button>").join("");
      fb.querySelectorAll("button").forEach(b => b.onclick = () => { flt = b.dataset.f; paint(); });
    } else fb.innerHTML = "";
    const rows = bp.filter(p => !q || p.pack.toUpperCase().includes(q) || p.skus.some(k => k.includes(q)))
      .filter(p => !PS || flt === "all" || (flt === "asked" ? (askOf(p) || {}).status === "PENDING" : stOf(p).kind === flt));
    lastRows = rows;
    const showA = !canEdit && !!PS;   // cannot change the rate here: type what the party asks
    if(!rows.length){ list.innerHTML = '<p class="rc-empty">' + (bp.length && flt !== "all" ? "No pack in this list." : bp.length ? "No pack matches." : packs.length ? "Rate card has no pack of the brand picked on top." : "No rate packs in Rate & Scheme yet.") + "</p>"; return; }
    const lh = admin() ? "Landing" : "Net landing";
    const canTick = rows.filter(p => line(p).rate != null), allOn = canTick.length > 0 && canTick.every(p => sel.has(packs.indexOf(p)));
    list.innerHTML = '<table class="rc-t" data-cf-off><colgroup><col class="rc-cs"><col><col class="rc-cr">' + (showL ? '<col class="rc-cl"><col class="rc-cm">' : "") + (showA ? '<col class="rc-ca">' : "") + "</colgroup>" +
      "<thead><tr><th class=\"rc-ck\"><input type=\"checkbox\" id=\"rcAll\"" + (allOn ? " checked" : "") + (canTick.length ? "" : " disabled") + ' aria-label="Tick all packs on screen" title="Tick all packs on screen"></th>' + "<th>Pack</th><th>Rate ₹</th>" + (showL ? "<th>" + lh + "</th><th>Margin</th>" : "") + (showA ? "<th>Party asks ₹</th>" : "") + "</tr></thead><tbody>" +
      rows.map(p => {
        const L = line(p), i = packs.indexOf(p), ed = edits.has(i), r = ed ? edits.get(i) : L.rate;
        const ru = showL ? roiLine(i, L) : 0, ro = showL ? roiView(i, L) : 0, land0 = showL ? landing(L.key) : null, land = land0 == null ? null : land0 - ro, m = land != null && r != null && r !== "" ? number(r) - land : null;
        const roiAv = admin() && showL && ed && land0 != null ? roiOf(landingBySku.get(L.key), L.key) : 0;
        const roiBtn = roiAv > 0 ? '<button type="button" class="rc-roib' + (roiPick.has(i) ? " on" : "") + '" data-roi="' + i + '" title="Rate not working for this party? Use the company ROI ₹' + nf(roiAv) + ' / case on this rate">' + (roiPick.has(i) ? "ROI ₹" + nf(roiAv) + " ✓" : "Use ROI ₹" + nf(roiAv)) + "</button>" : "";
        const warn = ed && L.base != null && number(r) > number(L.base) ? '<span class="rc-warn">' + esc(L.baseLbl) + " ₹" + nf(L.base) + " is lower: party gets ₹" + nf(L.base) + "</span>" : "";
        // Admin sees "ROI ₹5 used"; Sales Head sees the red line as "Special rate" (no ROI word for the sales side).
        const roU = ed ? ru : L.roiUsed;
        const tag = roU ? '<span class="rc-roitag">' + (admin() ? "ROI ₹" + nf(roU) + " used" : "Special rate") + "</span>" : "";
        const ps = stOf(p), ask = askOf(p), skuAdd = addSku(p);
        const on = sel.has(i);
        const cls = [on ? "rc-sel" : "", ed ? "rc-ch" : "", roU ? "rc-roi" : "", ps && ps.kind === "never" ? "rc-nv" : ps && ps.kind === "stopped" ? "rc-st" : ""].filter(Boolean).join(" ");
        const pend = ask && ask.status === "PENDING" && PS && PS.isHead() ? '<div class="rc-pa">Party asks ₹' + nf(ask.asked) + (ask.by ? " · " + esc(ask.by) : "") +
          ' <button type="button" class="g" data-ask="' + ask.id + '" data-act="GIVE">Give</button><button type="button" data-ask="' + ask.id + '" data-act="COUNTER">Counter</button><button type="button" class="x" data-ask="' + ask.id + '" data-act="REJECT" aria-label="Reject">✕</button></div>' : "";
        const aw = askEdits.has(i) ? askEdits.get(i) : "";
        // Rate ask only for an item not taken for 30+ days, once in 30 days (lwb_party_rate_ask_rules_setup.sql).
        const blk = PS && !(ask && ask.status === "PENDING") ? PS.askBlock([p.pack].concat(p.skus), ps) : "";
        const aSt = !ask ? "" : ask.status === "PENDING" ? '<span class="rc-as p">₹' + nf(ask.asked) + " pending</span>" : ask.status === "REJECTED" ? '<span class="rc-as r">₹' + nf(ask.asked) + " rejected</span>" : '<span class="rc-as g">Given ₹' + nf(ask.final_rate) + "</span>";
        return '<tr data-i="' + i + '"' + (cls ? ' class="' + cls + '"' : "") + '><td class="rc-ck"><input type="checkbox" class="rc-tk"' + (on ? " checked" : "") + (L.rate == null ? " disabled" : "") + ' aria-label="Tick ' + esc(p.pack) + ' to send"></td><td class="rc-p">' + (skuAdd ? '<button type="button" class="rc-add" data-add="' + i + '" title="Add ' + esc(skuAdd) + ' to this PO" aria-label="Add to PO">+</button>' : "") + "<b>" + esc(p.pack) + (ps ? PS.badge(ps) : "") + (canHist() ? '<button type="button" class="rc-i' + (histOpen === i ? " on" : "") + '" data-h="' + i + '" aria-label="Rate history of ' + esc(p.pack) + '" title="When this party\'s rate changed">i</button>' : "") + "</b><small" + (L.hi ? ' class="hi"' : "") + ">" + esc(L.src + (L.hi ? " · " + L.hi : "")) + (ps && ps.kind === "never" && PS.parties(skuAdd || p.skus[0]) ? " · " + PS.parties(skuAdd || p.skus[0]) + " parties buy" : ps && ps.kind !== "never" && ps.qty ? " · last " + nf(ps.qty) + " cs" : "") + "</small>" + tag + roiBtn + warn + pend + "</td>" +
          "<td>" + (canEdit ? '<input class="rc-in" type="number" inputmode="decimal" step="0.01" min="0" value="' + esc(r == null ? "" : r) + '" aria-label="Rate for ' + esc(p.pack) + '">'
            : L.rate == null ? '<span class="rc-r none">Not set</span>' : '<span class="rc-r">₹' + nf(L.rate) + "</span>") + "</td>" +
          (showL ? '<td class="rc-l">' + (land == null ? "—" : nf(land) + (admin() && ro > 0 ? '<small class="rc-roiv">ROI −' + nf(ro) + "</small>" : admin() && roiOn ? '<small class="rc-roiv" style="color:#8a93a0">No ROI</small>' : "")) + '</td><td class="rc-m ' + (m == null ? "" : m > 0 ? "pos" : "neg") + '">' + (m == null ? "—" : (m > 0 ? "+" : m < 0 ? "−" : "") + nf(Math.abs(m))) + "</td>" : "") +
          (showA ? "<td>" + (blk ? '<span class="rc-as" style="color:#8a93a0;white-space:normal" title="Rate ask only for items not taken for 30+ days, once in 30 days">' + (blk === "Bought in the last 30 days" ? "—" : esc(blk)) + "</span>"
            : '<input class="rc-ask' + (aw ? " on" : "") + '" type="number" inputmode="decimal" step="0.01" min="0" placeholder="₹" value="' + esc(aw) + '" aria-label="Rate the party asks for ' + esc(p.pack) + '">' + aSt) + "</td>" : "") + "</tr>" +
          (histOpen === i ? '<tr class="rc-h"><td colspan="' + ((showL ? 5 : 3) + (showA ? 1 : 0)) + '">' + histHtml() + "</td></tr>" : "");
      }).join("") + "</tbody></table>";
    list.querySelectorAll(".rc-i").forEach(b => b.onclick = () => openHist(Number(b.dataset.h)));
    list.querySelectorAll(".rc-tk").forEach(c => c.onchange = () => { const i = Number(c.closest("tr").dataset.i); c.checked ? sel.add(i) : sel.delete(i); paint(); });
    const ca = list.querySelector("#rcAll"); if(ca) ca.onchange = () => { canTick.forEach(p => { const i = packs.indexOf(p); ca.checked ? sel.add(i) : sel.delete(i); }); paint(); };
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
    mc.textContent = m == null ? "—" : (m > 0 ? "+" : m < 0 ? "−" : "") + nf(Math.abs(m));
  }
  function foot(){
    const d = dlg(), b = d.querySelector("#rcSave"), n = edits.size;
    const ab = d.querySelector("#rcAsk"), na = askEdits.size;
    ab.hidden = canEditRates || peopleOpen || imgOpen || sentOpen || !(window.LWBPush && LWBPush.state.ok); ab.disabled = !na || askBusy;
    ab.textContent = askBusy ? "Sending…" : na ? "Send " + na + " rate ask" + (na > 1 ? "s" : "") : "Send rate ask";
    b.hidden = !canEditRates || peopleOpen || imgOpen || sentOpen; b.disabled = !n || busy;
    b.textContent = busy ? "Saving…" : n ? "Save " + n + " rate" + (n > 1 ? "s" : "") : "Save";
    if(!(imgOpen && quoteDone)) d.querySelector("#rcNote").classList.remove("rc-ok");
    if(imgOpen){ if(!quoteDone) d.querySelector("#rcNote").textContent = "Pack, category + rate only. Kept in 🕘 Sent when you share it."; return; }
    if(sentOpen){ d.querySelector("#rcNote").textContent = "Rate lists sent to this party, newest first."; return; }
    if(sel.size && !n){ d.querySelector("#rcNote").textContent = sel.size + " pack" + (sel.size > 1 ? "s" : "") + " ticked. Tap 📤 Send on top."; return; }
    d.querySelector("#rcNote").textContent = canEditRates ? (n ? "Saved as this party's rate from today (Party Rate Offer)." : "Type a new rate to change it for this party.") : window.LWBPush && LWBPush.state.ok ? "Party asks ₹: only for items not taken 30+ days, once in 30 days." : "View only";
  }

  async function save(){
    if(!edits.size || busy || !selectedParty) return;
    const lines = [];
    for(const [i, v] of edits){
      const r = Number(v);
      if(!(r > 0)){ alert("Enter a rate above 0 for " + packs[i].pack + "."); return; }
      const lk = line(packs[i]).key, land = landingBySku.get(lk) && rateSettings ? calcLanding(landingBySku.get(lk), null, lk) : null;
      const roi = roiPick.has(i) ? roiOf(landingBySku.get(lk), lk) : 0;
      lines.push({item: packs[i].pack, rate: r, landing: land == null ? null : Math.round(land * 100) / 100, roi: roi > 0 ? roi : null});
    }
    busy = true; foot();
    try{
      // Admin / allowed Sales Head / Salesman (lwb_rate_card_perm_setup.sql): one continuous Party Rate Offer from today.
      const {data, error} = await db.rpc("lwb_rate_card_save", {p:{party_name: selectedParty.customer_name, party_code: selectedParty.customer_code || null, lines}});
      if(error) throw error;
      edits.clear(); roiPick.clear();
      await loadPartyRates(selectedParty.customer_name);
      await loadRoiLines(); histOpen = -1;
      if(typeof applyRates === "function") applyRates();
      document.getElementById("rcNote").textContent = "Saved " + (data && data.offer_no ? data.offer_no : "") + ". Order lines use the new rate.";
    }catch(e){
      alert("Rate not saved: " + (e && e.message ? e.message : e));
    }finally{ busy = false; paint(); if(!edits.size) document.getElementById("rcNote").textContent = "Saved. Order lines use the new rate."; }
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
     Packs = the list on screen (search / All / Never / 30+), saved rates only. Phone: share sheet; computer: Copy / Download.
     18 Dec 2026 (Mohit): packs ticked -> only those (in rate card order), grouped by category; + WhatsApp text; every send is
     kept as one sent list (lwb_rate_quote_save) and shown under 🕘 Sent. */
  // Category of a pack: SKU Master category of its SKUs (first one set), e.g. "250ML CSD", "CAN CSD".
  function catOf(p){
    if(typeof skuMasterByName === "undefined") return "";
    for(const k of p.skus){ const c = String(skuMasterByName.get(k)?.category || "").trim(); if(c) return c.toUpperCase(); }
    return "";
  }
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
  function drawImg(o){
    const sc = 2, W = 520, TH = 64, rowH = 42, catH = 28, FT = (b, z) => (b ? "bold " : "") + z + 'px "Segoe UI",Arial,sans-serif';
    const nCat = o.cats ? new Set(o.lines.map(l => l.category)).size : 0;
    const H = TH + rowH + o.lines.length * rowH + nCat * catH + 30;
    const cv = document.createElement("canvas"); cv.width = W * sc; cv.height = H * sc;
    const g = cv.getContext("2d"); g.scale(sc, sc); g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
    const txt = (t, x, y, z, c, b, al, mw) => { g.fillStyle = c; g.textAlign = al || "left"; g.textBaseline = "middle"; let s = z; g.font = FT(b, s); while(mw && g.measureText(t).width > mw && s > 10){ s--; g.font = FT(b, s); } g.fillText(t, x, y); };
    g.fillStyle = "#0b3d91"; g.fillRect(0, 0, W, TH);
    txt(o.party, W / 2, 24, 20, "#fff", true, "center", W - 30);
    txt([o.brand, "Rate per case", o.date].filter(Boolean).join("  ·  "), W / 2, 48, 13, "#dbe6f7", false, "center", W - 30);
    let y = TH; g.fillStyle = "#ffde59"; g.fillRect(0, y, W, rowH);
    txt("PACK", 20, y + rowH / 2, 14, "#000", true); txt("RATE ₹", W - 20, y + rowH / 2, 14, "#000", true, "right"); y += rowH;
    let cat = null, k = 0;
    o.lines.forEach(l => {
      if(o.cats && l.category !== cat){
        cat = l.category; k = 0;
        g.fillStyle = "#e8eef8"; g.fillRect(0, y, W, catH);
        txt(cat || "OTHER", 20, y + catH / 2, 12.5, "#0b3d91", true, "left", W - 40); y += catH;
      }
      g.fillStyle = k++ % 2 ? "#f7f9fc" : "#fff"; g.fillRect(0, y, W, rowH);
      g.strokeStyle = "#dfe4ea"; g.lineWidth = 1; g.beginPath(); g.moveTo(0, y + rowH - .5); g.lineTo(W, y + rowH - .5); g.stroke();
      txt(String(l.pack).toUpperCase(), 20, y + rowH / 2, 17, "#111", true, "left", W - 170);
      txt("₹ " + nf(number(l.rate)), W - 20, y + rowH / 2, 20, "#0b3d91", true, "right"); y += rowH;
    });
    txt("Luxury Wrist Brand", W / 2, y + 15, 11, "#8a93a0", false, "center");
    g.strokeStyle = "#0b3d91"; g.lineWidth = 2; g.strokeRect(1, 1, W - 2, H - 2);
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
    b.hidden = !head() || !window.LWBRateRecheck; if(b.hidden) return;
    let n = 0; try { n = await LWBRateRecheck.pending(db); } catch(e) {}
    document.getElementById("rcReqN").textContent = n ? n : "";
  }
  window.openRateCard = async function(){
    if(!selectedParty) return;
    const d = dlg(); edits.clear(); roiPick.clear(); askEdits.clear(); peopleOpen = false; imgOpen = false; histOpen = -1; flt = "all";
    sel = new Set(); sentOpen = false; sentRows = null; sentPick = -1; quoteDone = null;
    d.querySelector("#rcTitle").textContent = "📋 Rate card · " + String(selectedParty.customer_name || "").toUpperCase();
    const g = pickGrade(), fs = focusSlab();
    d.querySelector("#rcSub").textContent = [fs ? "★ Focus party" : "", g ? "Grade " + (orderWeightKg() > 0 ? g.slab.name : g.start.name) : "", "rate per case"].filter(Boolean).join(" · ");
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
