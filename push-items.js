/* Push items a party does not buy (Mohit, 6 Dec 2026). lwb_party_sku_push_setup.sql
   - LWBPush.load(party): per SKU last bought date / cases for this party, parties per SKU (90 days), party asked rates.
   - LWBPush.status(skuKey): never / stopped (30+ days) / slow (16-30) / ok, for badges (Rate card, save popup).
   - Order Entry "Save PO": one popup with the never-bought / stopped items of the brand: add qty, "Party asks ₹",
     why not. LWBPush.afterSave() keeps what was shown (Sales Head / Admin see it when approving) and sends the asks.
   - PO / Sales List "Approve": LWBPush.approveCheck() shows that note + the party's open rate asks
     (Give / Counter / Reject = Party Rate Offer from today) before the PO is approved.
   Salesman never sees landing / margin / ROI here. */
(function(){
  const css = `
.lp-dlg{width:min(860px,calc(100vw - 12px));max-height:calc(100dvh - 12px);margin:auto;inset:0;height:fit-content;border:0;border-radius:12px;padding:0;box-shadow:0 18px 50px #18284140}
.lp-dlg::backdrop{background:#0f172a80}
.lp-w{display:flex;flex-direction:column;max-height:calc(100dvh - 12px)}
.lp-h{display:flex;gap:8px;align-items:flex-start;padding:10px 12px 8px;border-bottom:1px solid #eef0f4}
.lp-h h3{margin:0;font-size:15px;line-height:1.25}.lp-h small{display:block;font-size:12px;color:#6b7686;margin-top:2px}
.lp-x{flex:none;width:30px;height:30px;border-radius:50%;border:1px solid #d5dae2;background:#fff;font-size:15px;cursor:pointer;color:#3c4654}
.lp-b{overflow:auto;padding:6px 12px 8px;flex:1;min-height:0}
.lp-t{width:100%;min-width:0!important;border-collapse:collapse;font-size:13px;table-layout:fixed}
.lp-t th{position:sticky;top:0;z-index:1;background:#fbf1dc;color:#4a3b1a;font-size:11px;font-weight:800;text-align:left;padding:6px;text-transform:uppercase}
.lp-t td{padding:6px;border-bottom:1px solid #f0f2f5;vertical-align:middle}
.lp-t tr.nv td{background:#fff8f7}.lp-t tr.nv td:first-child{box-shadow:inset 4px 0 0 #d92d20}
.lp-t tr.st td:first-child{box-shadow:inset 4px 0 0 #b54708}
.lp-n b{display:block;font-size:12.5px;color:#1c2836;overflow-wrap:anywhere}
.lp-n small{display:block;font-size:11px;color:#6b7686;margin-top:2px}
.lp-r{font-weight:900;color:#12632f;white-space:nowrap}
.lp-q{display:inline-flex;align-items:center;border:1px solid #d5dae2;border-radius:999px;overflow:hidden;height:30px}
.lp-q button{width:28px;height:30px;border:0;background:#fff;font-weight:900;font-size:15px;cursor:pointer;color:#1c2836}
.lp-q input{width:40px;min-width:0!important;height:30px;border:0;border-left:1px solid #e5e8ee;border-right:1px solid #e5e8ee;text-align:center;font-weight:900;font-size:13px;padding:0;margin:0}
.lp-a{width:76px;min-width:0!important;height:30px;border:1px solid #cfd6df;border-radius:7px;padding:0 6px;font-weight:900;font-size:13px;text-align:right;margin:0}
.lp-a.on{border-color:#d97706;background:#fff8e1;color:#b45309}
.lp-s{width:100%;min-width:0!important;height:30px;border:1px solid #d5dae2;border-radius:7px;font-size:12px;padding:0 4px;background:#fff;margin:0}
.lp-f{display:flex;gap:8px;align-items:center;padding:8px 12px;border-top:1px solid #eef0f4;flex-wrap:wrap}
.lp-f .lp-sum{flex:1;min-width:160px;font-size:12px;color:#6b7686}
.lp-f .lp-sum b{color:#12632f}
.lp-btn{height:36px;padding:0 14px;border-radius:8px;font-weight:800;font-size:13px;cursor:pointer;border:1px solid #d5dae2;background:#fff;color:#1c2836;white-space:nowrap}
.lp-btn.go{background:#12632f;border-color:#12632f;color:#fff}
.lp-btn.sm{height:28px;padding:0 10px;font-size:12px}
.lp-btn.red{color:#b42318}
.lp-badge{display:inline-block;border-radius:999px;padding:1px 8px;font-size:10.5px;font-weight:800;white-space:nowrap;vertical-align:1px}
.lp-badge.never{background:#d92d20;color:#fff}.lp-badge.stopped{background:#fde7d6;color:#b54708}
.lp-badge.slow{background:#fff4c2;color:#8a6100}.lp-badge.ok{background:#dcf3e3;color:#12632f}
.lp-k{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:4px 0 8px}
.lp-k div{border:1px solid #e3e7ee;border-radius:9px;padding:6px 8px}
.lp-k b{display:block;font-size:19px;font-weight:900}.lp-k small{font-size:10.5px;font-weight:700;color:#5b6770}
.lp-lbl{font-size:10.5px;font-weight:800;color:#5b6770;text-transform:uppercase;letter-spacing:.03em;margin:8px 0 4px}
.lp-chips{display:flex;flex-wrap:wrap;gap:5px}
.lp-chip{border:1px solid #f1b4ae;background:#fff5f4;border-radius:999px;padding:3px 10px;font-size:11.5px;font-weight:800;color:#b42318}
.lp-chip.ok{border-color:#9cc7a9;background:#f3fbf5;color:#12632f}
.lp-chip span{color:#5b6770;font-weight:700}
.lp-acts{display:flex;gap:4px;flex-wrap:nowrap}.lp-short{display:none}.lp-mr{display:none}
@media (max-width:600px){.lp-mr{display:inline;color:#12632f;font-weight:900}}
.lp-empty{padding:10px 2px;color:#6b7686;font-size:13px}
@media (max-width:600px){
  .lp-t{font-size:12px}.lp-t th{font-size:10px;padding:5px 3px}.lp-t td{padding:5px 3px}
  .lp-ph{display:none}.lp-a{width:58px;font-size:12px}.lp-q input{width:30px}.lp-q button{width:24px}
  .lp-full{display:none}.lp-short{display:inline!important}.lp-acts .lp-btn.sm{padding:0 8px}
  .lp-k{grid-template-columns:1fr 1fr}
  .lp-f .lp-btn{flex:1}
}`;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  const rk = t => String(t || "").trim().replace(/\s+/g, " ").toUpperCase();
  const esc = t => String(t == null ? "" : t).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const num = v => { const n = Number(String(v == null ? "" : v).replace(/,/g, "")); return Number.isFinite(n) ? n : 0; };
  const nf = v => (Math.round(num(v) * 100) / 100).toLocaleString("en-IN", {maximumFractionDigits: 2});
  const todayIst = () => new Date(new Date().toLocaleString("en-US", {timeZone: "Asia/Kolkata"}).replace(/,.*/, "") + " 12:00");
  const MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const day = d => { const x = new Date(String(d).slice(0, 10) + "T12:00:00"); return isNaN(x) ? "" : String(x.getDate()).padStart(2, "0") + "-" + MON[x.getMonth()]; };
  const REASONS = ["Party said no", "Rate high", "Has stock", "Try next time", "Other dealer"];

  const S = {party: "", last: new Map(), counts: null, asks: [], ok: false, seq: 0};
  const roleNow = () => { const cp = typeof currentProfile !== "undefined" ? currentProfile : null; return String((cp && (cp.loginRole || cp.role)) || "").trim().toLowerCase(); };
  const isHead = () => ["admin", "manager"].includes(roleNow());

  async function load(party){
    const key = rk(party), seq = ++S.seq;
    S.party = key; S.last = new Map(); S.asks = []; S.ok = false;
    if(!key || typeof db === "undefined") return S;
    try{
      const [a, c, k] = await Promise.all([
        db.rpc("lwb_party_sku_last", {p_party: party}),
        S.counts ? {data: null} : db.rpc("lwb_sku_party_count"),
        db.rpc("lwb_rate_ask_list", {p_party: party})
      ]);
      if(seq !== S.seq) return S;
      if(a.error) throw a.error;
      (a.data || []).forEach(x => S.last.set(rk(x.sku_key), x));
      if(!S.counts){ S.counts = new Map(); if(!c.error) (c.data || []).forEach(x => S.counts.set(rk(x.sku_key), Number(x.parties) || 0)); }
      S.asks = k.error ? [] : (Array.isArray(k.data) ? k.data : []);
      S.ok = true;
    }catch(e){ console.warn("Push items not loaded (lwb_party_sku_push_setup.sql)", e); }
    if(typeof window.onPushLoaded === "function") try{ window.onPushLoaded(); }catch(e){}
    return S;
  }
  function status(key){
    const x = S.last.get(rk(key));
    if(!x) return {kind: "never", days: null};
    const days = Math.max(0, Math.round((todayIst() - new Date(String(x.last_date).slice(0, 10) + "T12:00:00")) / 864e5));
    return {kind: days > 30 ? "stopped" : days > 15 ? "slow" : "ok", days, last: x.last_date, qty: num(x.last_qty), n: x.po_count};
  }
  // Best (newest) status over many SKU keys (a Rate card pack has several SKUs).
  function statusOf(keys){
    let best = null;
    (keys || []).forEach(k => { const s = status(k); if(s.kind !== "never" && (!best || s.days < best.days)) best = s; });
    return best || {kind: "never", days: null};
  }
  function badge(s){
    if(!S.ok) return "";
    if(s.kind === "never") return '<span class="lp-badge never">Never bought</span>';
    return '<span class="lp-badge ' + s.kind + '" title="Last bought ' + esc(day(s.last)) + '">' + (s.kind === "ok" ? day(s.last) : s.days + " days") + "</span>";
  }
  const parties = key => (S.counts && S.counts.get(rk(key))) || 0;
  /* Rate ask rules (lwb_party_rate_ask_rules_setup.sql, Mohit 6 Dec 2026): only an item never bought / not ordered
     for 30+ days, and once in 30 days after Sales Head / Admin decided. Returns why not, or "" when allowed. */
  function askBlock(items, st){
    if(st && st.kind !== "never" && st.kind !== "stopped") return "Bought in the last 30 days";
    const ks = (items || []).map(rk);
    const d = S.asks.filter(a => a.status !== "PENDING" && a.decided_at && ks.includes(rk(a.item_key || a.item)))
      .sort((a, b) => String(b.decided_at).localeCompare(String(a.decided_at)))[0];
    if(!d) return "";
    const at = new Date(d.decided_at), next = new Date(at.getTime() + 30 * 864e5);
    if(next <= new Date()) return "";
    return (d.status === "REJECTED" ? "Rejected" : "Given ₹" + nf(d.final_rate)) + " " + day(at.toISOString()) + " · ask after " + day(next.toISOString());
  }
  const openAsk = item => S.asks.find(a => a.status === "PENDING" && rk(a.item_key || a.item) === rk(item));

  function dialog(id){
    let d = document.getElementById(id);
    if(d) return d;
    d = document.createElement("dialog"); d.id = id; d.className = "lp-dlg";
    document.body.appendChild(d);
    return d;
  }

  /* Save popup. o = {party, inOrder:Set(keys), candidates:[{key, name}], rateFor:key=>rate, itemFor:key=>pack/sku name}
     Resolves null (nothing to show), false (back to the order) or {add:[{name, qty}], notes:[...], asks:[...]}. */
  function saveCheck(o){
    if(!S.ok || rk(o.party) !== S.party) return Promise.resolve(null);
    const pool = (o.candidates || []).filter(c => !o.inOrder.has(rk(c.key))).map(c => ({...c, s: status(c.key)}));
    const never = pool.filter(c => c.s.kind === "never").sort((a, b) => parties(b.key) - parties(a.key) || a.name.localeCompare(b.name));
    const stopped = pool.filter(c => c.s.kind === "stopped").sort((a, b) => b.s.days - a.s.days);
    const rows = never.slice(0, stopped.length ? 7 : 10).concat(stopped).slice(0, 10);
    if(!rows.length) return Promise.resolve(null);
    const nAll = never.length, sAll = stopped.length;
    const d = dialog("lpSaveDlg"), mobQ = matchMedia("(max-width:600px)").matches;
    return new Promise(done => {
      let settled = false;
      const finish = v => { if(settled) return; settled = true; try{ d.close(); }catch(e){} done(v); };
      d.innerHTML = '<div class="lp-w"><div class="lp-h"><div style="flex:1;min-width:0"><h3>🎯 Before saving · push these items</h3><small>' + esc(o.party) +
        (nAll ? ' has <b style="color:#d92d20">never bought ' + nAll + "</b>" : "") + (nAll && sAll ? " and" : sAll ? " has" : "") +
        (sAll ? ' <b style="color:#b54708">stopped ' + sAll + "</b> (30+ days)" : "") + " items" + (o.brand ? " of " + esc(o.brand) : "") + "</small></div>" +
        '<button type="button" class="lp-x" data-back aria-label="Back to the order">✕</button></div>' +
        '<div class="lp-b"><table class="lp-t" data-cf-off><colgroup><col><col class="lp-ph" style="width:64px"><col style="width:' + (mobQ ? 86 : 112) + 'px"><col style="width:' + (mobQ ? 66 : 90) + 'px"><col class="lp-ph" style="width:128px"></colgroup>' +
        "<thead><tr><th>Item</th><th class=\"lp-ph\">Rate ₹</th><th>Qty</th><th>" + (mobQ ? "Asks ₹" : "Party asks ₹") + "</th><th class=\"lp-ph\">If not, why?</th></tr></thead><tbody>" +
        rows.map((c, i) => {
          const r = o.rateFor ? o.rateFor(c.key) : null, pc = parties(c.key);
          const sub = c.s.kind === "never" ? (pc ? pc + " parties buy" : "") : "Last " + day(c.s.last) + " · " + nf(c.s.qty) + " cs";
          const blk = askBlock([o.itemFor ? o.itemFor(c.key) : c.name, c.name], c.s);
          const sel = '<select class="lp-s" data-i="' + i + '" aria-label="Why not"><option value="">—</option>' + REASONS.map(x => "<option>" + esc(x) + "</option>").join("") + "</select>";
          return '<tr class="' + (c.s.kind === "never" ? "nv" : "st") + '" data-i="' + i + '"><td class="lp-n"><b>' + esc(c.name) + "</b><small>" + badge(c.s) + " " + esc(sub) + (r == null ? "" : ' <span class="lp-mr">₹' + nf(r) + "</span>") + "</small>" +
            '<div class="lp-mob" style="margin-top:4px">' + sel.replace('class="lp-s"', 'class="lp-s lp-s2"') + "</div></td>" +
            '<td class="lp-r lp-ph">' + (r == null ? '<span style="color:#9aa3ad;font-weight:600">—</span>' : "₹" + nf(r)) + "</td>" +
            '<td><span class="lp-q"><button type="button" data-d="-1">−</button><input class="lp-qi" type="number" inputmode="numeric" min="0" step="1" placeholder="0" aria-label="Cases"><button type="button" data-d="1">+</button></span></td>' +
            '<td>' + (blk ? '<small style="display:block;font-size:10.5px;color:#8a93a0;font-weight:700;line-height:1.25" title="Rate ask: once in 30 days">' + esc(blk) + "</small>" : '<input class="lp-a" type="number" inputmode="decimal" min="0" step="0.01" placeholder="₹" aria-label="Party asks rate">') + "</td>" +
            '<td class="lp-ph">' + sel + "</td></tr>";
        }).join("") + "</tbody></table></div>" +
        '<div class="lp-f"><span class="lp-sum" id="lpSum"></span><button type="button" class="lp-btn" data-skip>Skip, save as is</button><button type="button" class="lp-btn go" data-go>Save PO</button></div></div>';
      const mob = matchMedia("(max-width:600px)").matches;
      d.querySelectorAll(".lp-mob").forEach(x => x.hidden = !mob);
      const rowsEl = [...d.querySelectorAll("tbody tr")];
      const reasonOf = tr => { const a = tr.querySelector(".lp-s2"), b = tr.querySelector("td.lp-ph .lp-s"); return (mob ? a.value : b.value) || ""; };
      const paint = () => {
        let n = 0, amt = 0, asks = 0;
        rowsEl.forEach(tr => {
          const q = Math.max(0, Math.round(num(tr.querySelector(".lp-qi").value))), c = rows[+tr.dataset.i], r = o.rateFor ? o.rateFor(c.key) : null;
          if(q > 0){ n++; amt += q * num(r); }
          const a = tr.querySelector(".lp-a"); if(a){ a.classList.toggle("on", num(a.value) > 0); if(num(a.value) > 0) asks++; }
        });
        d.querySelector("#lpSum").innerHTML = (n ? "Adding <b>" + n + " new item" + (n > 1 ? "s" : "") + (amt ? " · +₹" + nf(amt) : "") + "</b>" : "Add cases to push an item") +
          (asks ? " · " + asks + " rate ask" + (asks > 1 ? "s" : "") + " go to Sales Head / Admin" : "");
        d.querySelector("[data-go]").textContent = n ? "Add & Save PO" : "Save PO";
      };
      d.querySelectorAll(".lp-q button").forEach(b => b.onclick = () => { const i = b.parentNode.querySelector("input"); i.value = String(Math.max(0, Math.round(num(i.value)) + Number(b.dataset.d))) || ""; if(i.value === "0") i.value = ""; paint(); });
      d.querySelectorAll("input").forEach(i => i.oninput = paint);
      const collect = withQty => {
        const add = [], notes = [], asks = [];
        rowsEl.forEach(tr => {
          const c = rows[+tr.dataset.i], q = withQty ? Math.max(0, Math.round(num(tr.querySelector(".lp-qi").value))) : 0, a = tr.querySelector(".lp-a") ? num(tr.querySelector(".lp-a").value) : 0, why = reasonOf(tr);
          const r = o.rateFor ? o.rateFor(c.key) : null;
          if(q > 0) add.push({name: c.name, qty: q});
          notes.push({sku: c.name, kind: c.s.kind === "never" ? "NEVER" : "STOPPED", last: c.s.last ? String(c.s.last).slice(0, 10) : null,
                      added: q > 0, qty: q || null, reason: q > 0 ? null : why || null, asked: a > 0 ? a : null});
          if(a > 0) asks.push({item: o.itemFor ? o.itemFor(c.key) : c.name, asked: a, our_rate: r, reason: why || (q > 0 ? "With this PO" : "")});
        });
        return {add, notes, asks};
      };
      d.querySelector("[data-back]").onclick = () => finish(false);
      d.oncancel = e => { e.preventDefault(); finish(false); };
      d.querySelector("[data-skip]").onclick = () => finish(collect(false));
      d.querySelector("[data-go]").onclick = () => finish(collect(true));
      paint();
      try{ d.showModal(); }catch(e){ d.setAttribute("open", ""); }
    });
  }

  async function afterSave(orderId, party, res){
    if(!res) return "";
    let note = "";
    try{
      if(orderId && res.notes && res.notes.length){
        const {error} = await db.rpc("lwb_order_push_save", {p_order_id: orderId, p_rows: res.notes});
        if(error) throw error;
      }
      if(res.asks && res.asks.length){
        const {error} = await db.rpc("lwb_rate_ask_add", {p: {party_name: party, order_id: orderId || null, lines: res.asks}});
        if(error) throw error;
        note = "\n\n" + res.asks.length + " party rate ask" + (res.asks.length > 1 ? "s" : "") + " sent to Sales Head / Admin.";
      }
    }catch(e){ console.warn("Push note not saved", e); note = "\n\nPush note / rate ask not saved: " + (e && e.message ? e.message : e); }
    return note;
  }

  // Sales Head / Admin decide one rate ask. Resolves the new status or null.
  async function decide(id, act, rate){
    const {data, error} = await db.rpc("lwb_rate_ask_decide", {p_id: id, p_action: act, p_rate: rate == null ? null : rate});
    if(error){ alert("Not saved: " + error.message); return null; }
    const a = S.asks.find(x => x.id === id); if(a){ a.status = data.status; a.final_rate = data.rate; a.offer_no = data.offer_no; }
    return data;
  }
  function askRows(list, withActs){
    if(!list.length) return "";
    return '<table class="lp-t" data-cf-off><colgroup><col><col style="width:74px"><col class="lp-ph" style="width:74px"><col style="width:66px">' + (withActs ? '<col style="width:' + (matchMedia("(max-width:600px)").matches ? 104 : 168) + 'px">' : "") + "</colgroup>" +
      '<thead><tr><th>Item</th><th>Asked</th><th class="lp-ph">Our rate</th><th>Diff</th>' + (withActs ? "<th>Action</th>" : "") + "</tr></thead><tbody>" +
      list.map(a => {
        const diff = a.our_rate != null ? num(a.asked) - num(a.our_rate) : null;
        return '<tr data-ask="' + a.id + '" style="background:#fffaf0"><td class="lp-n"><b>' + esc(a.item) + "</b><small>" + esc([a.reason, a.by, a.our_rate != null ? "ours ₹" + nf(a.our_rate) : ""].filter(Boolean).join(" · ")) + "</small></td>" +
          '<td><b style="color:#b45309;font-size:14px">₹' + nf(a.asked) + '</b></td><td class="lp-ph">' + (a.our_rate != null ? "₹" + nf(a.our_rate) : "—") + "</td>" +
          '<td><b style="color:' + (diff == null ? "#6b7686" : diff < 0 ? "#b42318" : "#12632f") + '">' + (diff == null ? "—" : (diff > 0 ? "+" : diff < 0 ? "−" : "") + nf(Math.abs(diff))) + "</b></td>" +
          (withActs ? '<td class="lp-acts-td"><span class="lp-acts"><button type="button" class="lp-btn sm go" data-act="GIVE" title="Give the asked rate (Party Rate Offer from today)"><span class="lp-full">Give</span><span class="lp-short">✓</span></button><button type="button" class="lp-btn sm" data-act="COUNTER" title="Counter: give another rate"><span class="lp-full">Counter</span><span class="lp-short">✎</span></button><button type="button" class="lp-btn sm red" data-act="REJECT" aria-label="Reject">✕</button></span></td>' : "") + "</tr>";
      }).join("") + "</tbody></table>";
  }
  function wireAsks(box, after){
    box.querySelectorAll("[data-act]").forEach(b => b.onclick = async () => {
      const tr = b.closest("tr"), id = Number(tr.dataset.ask), a = S.asks.find(x => x.id === id), act = b.dataset.act;
      let rate = null;
      if(act === "COUNTER"){
        const v = prompt("Counter rate for " + (a ? a.item : "this item") + " (₹ per case):", a ? String(a.our_rate || a.asked) : "");
        if(v == null) return; rate = num(v); if(!(rate > 0)){ alert("Enter a rate above 0."); return; }
      }
      if(act === "REJECT" && !confirm("Reject the asked rate ₹" + nf(a ? a.asked : 0) + "?")) return;
      tr.querySelectorAll("button").forEach(x => x.disabled = true);
      const r = await decide(id, act, rate);
      if(r){ tr.querySelector(".lp-acts-td").innerHTML = '<b style="color:' + (r.status === "REJECTED" ? "#b42318" : "#12632f") + '">' + (r.status === "REJECTED" ? "Rejected" : (r.status === "GIVEN" ? "Given" : "Counter") + " ₹" + nf(r.rate) + "<br><small>" + esc(r.offer_no || "") + "</small>") + "</b>"; if(after) after(); }
      else tr.querySelectorAll("button").forEach(x => x.disabled = false);
    });
  }

  /* Approve popup (PO / Sales List). Resolves null (nothing to show), true (approve) or false (back). */
  async function approveCheck(order){
    if(!order || !order.id || !isHead()) return null;
    let notes = [];
    try{
      const [n] = await Promise.all([db.rpc("lwb_order_push_get", {p_order_id: order.id}), load(order.customer_name)]);
      notes = n.error ? [] : (Array.isArray(n.data) ? n.data : []);
    }catch(e){ return null; }
    const asks = S.asks.filter(a => a.status === "PENDING");
    if(!notes.length && !asks.length) return null;
    const added = notes.filter(x => x.added), left = notes.filter(x => !x.added), nev = left.filter(x => x.kind === "NEVER");
    const d = dialog("lpApproveDlg");
    return new Promise(done => {
      let settled = false;
      const finish = v => { if(settled) return; settled = true; try{ d.close(); }catch(e){} done(v); };
      d.innerHTML = '<div class="lp-w"><div class="lp-h"><div style="flex:1;min-width:0"><h3>✅ Approve ' + esc(order.order_no || "PO") + " · " + esc(order.customer_name || "") + "</h3><small>By <b>" + esc(order.sales_person || "") + "</b>" +
        (order.total_amount != null ? " · ₹" + nf(order.total_amount) : "") + "</small></div><button type=\"button\" class=\"lp-x\" data-back aria-label=\"Back\">✕</button></div>" +
        '<div class="lp-b"><div class="lp-k"><div><b style="color:#12632f">' + added.length + "</b><small>New items added ✓</small></div>" +
        '<div><b style="color:#d92d20">' + nev.length + "</b><small>Never bought, not added</small></div>" +
        '<div><b style="color:#b45309">' + asks.length + "</b><small>Rate asked by party</small></div>" +
        '<div><b style="color:#1d5fa8">' + S.last.size + "</b><small>SKUs this party buys</small></div></div>" +
        (asks.length ? '<div class="lp-lbl">Party asked rate · decide</div><div id="lpAsks">' + askRows(asks, true) + "</div>" : "") +
        (added.length ? '<div class="lp-lbl">Pushed in this PO</div><div class="lp-chips">' + added.map(x => '<span class="lp-chip ok">' + esc(x.sku) + (x.qty ? " · " + nf(x.qty) + " cs" : "") + "</span>").join("") + "</div>" : "") +
        (left.length ? '<div class="lp-lbl">Not added · reason</div><div class="lp-chips">' + left.map(x => '<span class="lp-chip">' + esc(x.sku) + " · <span>" + esc(x.reason || (x.kind === "NEVER" ? "never bought" : "stopped")) + "</span></span>").join("") + "</div>" : "") +
        '</div><div class="lp-f"><span class="lp-sum">Give / Counter = this party\'s rate from today (Party Rate Offer)</span><button type="button" class="lp-btn" data-back>Back</button><button type="button" class="lp-btn go" data-go>Approve PO</button></div></div>';
      d.querySelectorAll("[data-back]").forEach(b => b.onclick = () => finish(false));
      d.oncancel = e => { e.preventDefault(); finish(false); };
      d.querySelector("[data-go]").onclick = () => finish(true);
      const box = d.querySelector("#lpAsks"); if(box) wireAsks(box);
      try{ d.showModal(); }catch(e){ d.setAttribute("open", ""); }
    });
  }

  window.LWBPush = {load, status, statusOf, badge, parties, openAsk, askBlock, saveCheck, afterSave, approveCheck, askRows, wireAsks, decide,
    get state(){ return S; }, isHead, day, nf};
})();
