// "Landing Rate" card for the staff WhatsApp menu (Mohit, 16 Dec 2026). Pure (no network), tested with node.
// Same formula as All Listings (listings.html calcLanding = CC PO Maker LANDING sheet):
//   E = GR x MEPD% (today's MEPD scheme of the pack's SKU categories, else the pack's MEPD %, else the default)
//   with free bottles: margin at Base = (Base - (GR - E - QPS - GR/case x free)) / (1 + free/case),
//                      OMS = GR/case x free - margin/case x free
//   else OMS = the pack's OMS, margin = Base - landing.   Landing = GR - E - OMS - QPS (without ROI: it comes off only where it is used on a party).
// data = lwb_wa_staff_landing(user) : {today, settings:{mepd_pct}, packs:[...], schemes:[...]}

const n = (v) => (v === "" || v == null || isNaN(+v)) ? 0 : +v;
const blank = (v) => v === "" || v == null;
const r2 = (v) => Math.round(+(v * 100).toFixed(6)) / 100;
const up = (v) => String(v || "").replace(/\s+/g, " ").trim().toUpperCase();

// Latest-entered scheme (valid today, sent by the database) covering one of the pack's categories.
function packScheme(cats, schemes) {
  let best = null;
  for (const s of schemes || []) {
    if (!(s.categories || []).some((x) => (cats || []).includes(up(x)))) continue;
    if (!best || String(s.created_at) > String(best.created_at)) best = s;
  }
  return best;
}

export function landingRows(data) {
  const set = data.settings || {};
  return (data.packs || []).map((r) => {
    const C = n(r.case_config), D = n(r.gr), F = n(r.free_bottle), H = n(r.qps) + n(r.wpl);
    const sc = packScheme(r.cats, data.schemes);
    const pct = sc ? n(sc.mepd_pct) : blank(r.mepd_pct) ? n(set.mepd_pct) : n(r.mepd_pct);
    const E = D * pct / 100;
    const P = n(r.slab3_rate);
    let J, O;
    if (F > 0 && C) {
      const Q = (D / C - 1) * F; // bottle rate less ₹1 (Mohit, 31 Dec 2026)
      const base = D - E - H - Q;
      O = r2((P - base) / (1 + F / C));
      const G = Q - (O / C) * F;
      J = D - E - G - H;
    } else {
      J = D - E - n(r.oms) - H;
      O = r2(P - J);
    }
    return { pack: String(r.pack_name || "").trim(), gr: D, mepd: r2(pct), scheme: !!sc, landing: r2(J), base: P || null, margin: P ? O : null };
  });
}

export const dmy = (s) => { const [y, m, d] = String(s).slice(0, 10).split("-"); return d + "/" + m + "/" + y; };
const num = (v) => { const x = r2(v); return Number.isInteger(x) ? String(x) : x.toFixed(2); };
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Pack row colour, same families as the Rate List image (slab-image.js).
export function shade(name) {
  const s = String(name).toUpperCase();
  if (/TONIC/.test(s)) return "#dbe7f6";
  if (/MONSTER|PEDEATOR/.test(s) && /CAN/.test(s)) return "#fff0c2";
  if (/ZERO|RIMZIM|PEADETOR|\bMZ\b|MMPO/.test(s)) return "#fbe0d0";
  if (/\bKS\b|\bKW\b/.test(s)) return "#fff0c2";
  return "#e2efd9";
}

// Card as SVG (index.ts turns it into a PNG with resvg; the node test renders the same SVG).
export function landingSvg(rows, today) {
  const W = 760, X = [0, 330, 420, 540, 650, 760];
  const HEAD = ["PACK", "GR", "LANDING", "BASE", "MARGIN"];
  const fit = (s, w, size, bold) => { s = String(s); const max = Math.floor((w - 20) / (size * (bold ? 0.6 : 0.55))); return s.length <= max ? s : s.slice(0, max - 1).trimEnd() + "…"; };
  const t = (x, y, w, s, o = {}) => {
    const size = o.size || 19, a = o.align || "middle";
    const tx = a === "start" ? x + 12 : a === "end" ? x + w - 12 : x + w / 2;
    return `<text x="${tx}" y="${y}" font-size="${size}" font-weight="${o.bold ? 700 : 400}" fill="${o.fill || "#1f2937"}" text-anchor="${a}" dominant-baseline="central">${esc(fit(s, w, size, o.bold))}</text>`;
  };
  const out = [];
  let y = 0;
  out.push(`<rect x="0" y="0" width="${W}" height="84" fill="#0f2a4a"/>`);
  out.push(t(0, 30, W, "LUXURY WRIST BRAND", { size: 26, bold: true, fill: "#ffffff" }));
  out.push(t(0, 62, W, "Today's Landing Rate · " + dmy(today), { size: 19, bold: true, fill: "#ffd54f" }));
  y = 84;
  const RH = 40;
  for (let i = 0; i < 5; i++) {
    out.push(`<rect x="${X[i]}" y="${y}" width="${X[i + 1] - X[i]}" height="${RH}" fill="#ffff00" stroke="#9ca3af" stroke-width="1.5"/>`);
    out.push(t(X[i], y + RH / 2, X[i + 1] - X[i], HEAD[i], { bold: true, size: 17, align: i === 0 ? "start" : "middle", fill: "#111827" }));
  }
  y += RH;
  for (const r of rows) {
    const bg = shade(r.pack);
    for (let i = 0; i < 5; i++) out.push(`<rect x="${X[i]}" y="${y}" width="${X[i + 1] - X[i]}" height="${RH}" fill="${i === 2 ? "#ffffff" : bg}" stroke="#9ca3af" stroke-width="1.5"/>`);
    const m = r.margin;
    out.push(t(X[0], y + RH / 2, X[1] - X[0], r.pack + (r.scheme ? " *" : ""), { bold: true, size: 17, align: "start" }));
    out.push(t(X[1], y + RH / 2, X[2] - X[1], num(r.gr), { size: 17, fill: "#4b5563" }));
    out.push(t(X[2], y + RH / 2, X[3] - X[2], num(r.landing), { bold: true, size: 20, fill: "#0b3d91" }));
    out.push(t(X[3], y + RH / 2, X[4] - X[3], r.base ? num(r.base) : "—", { size: 17, fill: "#4b5563" }));
    out.push(t(X[4], y + RH / 2, X[5] - X[4], m == null ? "—" : num(m), { bold: true, size: 18, fill: m == null ? "#9ca3af" : m < 0 ? "#c62828" : "#1b7f3a" }));
    y += RH;
  }
  const anyScheme = rows.some((r) => r.scheme);
  const note = (anyScheme ? "* MEPD scheme of today applied · " : "") + "Landing per case · Margin at Base rate";
  out.push(t(0, y + 22, W, note, { size: 15, fill: "#6b7280" }));
  y += 44;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${y}" viewBox="0 0 ${W} ${y}">` +
    `<rect width="${W}" height="${y}" fill="#ffffff"/><g font-family="Roboto">${out.join("")}</g></svg>`;
}

// Text version: the photo's caption, and the whole message if the photo cannot be made.
export function landingCaption(rows, today) {
  return "📋 *Today's Landing Rate* · " + dmy(today) + "\n" + rows.length + " packs · Coca-Cola Rate List\n_Full list: https://luxurywristbrand.com/listings.html_";
}
export function landingText(rows, today) {
  const L = ["📋 *Today's Landing Rate* · " + dmy(today), "_Pack — Landing (Base · Margin)_", ""];
  rows.forEach((r, i) => L.push((i + 1) + ". " + r.pack + (r.scheme ? " *" : "") + " — *" + num(r.landing) + "*" +
    (r.base ? " (" + num(r.base) + " · " + (r.margin < 0 ? "🔴 " : "") + num(r.margin) + ")" : "")));
  if (rows.some((r) => r.scheme)) L.push("", "_* MEPD scheme of today applied_");
  L.push("", "_Full list: https://luxurywristbrand.com/listings.html_");
  return L.join("\n").slice(0, 4000);
}
