// The customer's bill as a photo, made for the customer: not our staff PO image (Mohit, 26 Dec 2026).
// Pure, no network: index.ts turns the SVG into a PNG with resvg + Roboto; tests/whatsapp-order reads the same SVG.
// Our logo colours: top bar, accent on it, accent line, text, muted text, lines, soft panel
const C = { top: "#102947", on: "#f2bd9c", bar: "#b26336", ink: "#102947", mut: "#5b6b80", ln: "#e1e7ee", soft: "#f3f6fa" };
// assets/lwb-mark.svg, 624 x 212
const LOGO = '<path fill="#102947" fill-rule="evenodd" d="M48 29H101L66 158H188L203 205H0Z M492 29H574C623 29 635 90 601 114C642 141 619 205 569 205H378L446 98H560C575 98 580 71 560 71H465Z M470 140L453 167H561C578 167 578 140 561 140Z"/><path fill="#B26336" d="M155 29H213L239 110L325 26L355 116L444 0H499L359 205H334L301 114L217 212Z"/>';
const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const fmt = (v) => n(v).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// Width of a text in Roboto, a little on the safe side.
const wide = (s, size, bold) => [...String(s)].reduce((a, c) => a + (/[A-Z&@%₹mw]/.test(c) ? 0.68 : /[0-9a-z]/.test(c) ? 0.565 : 0.34), 0) * size * (bold ? 1.03 : 1);
// The photo's font has Latin letters only: a name in another script is not drawn as empty boxes.
export const latin = (s) => !/[^\u0020-\u024F\u2010-\u2027₹]/.test(String(s || ""));

export function billDate(ms) {
  const d = new Date(ms + 330 * 60e3), p = (x) => String(x).padStart(2, "0"), h = d.getUTCHours();
  return p(d.getUTCDate()) + "/" + p(d.getUTCMonth() + 1) + "/" + d.getUTCFullYear() + ", " + p(h % 12 || 12) + ":" + p(d.getUTCMinutes()) + " " + (h < 12 ? "AM" : "PM");
}

const MRP = /\s+MRP\s*[:\-]?\s*(\d+(?:\.\d+)?)(?:\/-)?\s*$/i;

// b = {date, customer, brand, unit, q: lwb_wa_order_quote result, items: [{sku, qty}], pcs: {sku: pieces in a case}}
export function billSvg(b) {
  const W = 720, L = 36, R = W - 36, QX = 432, RX = 540, q = b.q || {};
  const lines = Array.isArray(q.lines) && q.lines.length ? q.lines : b.items;
  const cases = lines.reduce((a, l) => a + n(l.qty), 0), unit = b.unit || "case", many = (k) => unit + (k === 1 ? "" : unit === "box" ? "es" : "s");
  const out = [];
  const t = (x, y, txt, size, fill, o = {}) => {
    txt = String(txt);
    let k = size;
    while (o.room && k > size * 0.72 && wide(txt, k, o.b) > o.room) k--;
    while (o.room && txt.length > 4 && wide(txt, k, o.b) > o.room) txt = txt.slice(0, -2).trimEnd() + "…";
    out.push(`<text x="${x}" y="${y}" font-size="${k}" font-weight="${o.b ? 700 : 400}" fill="${fill}" text-anchor="${o.a || "start"}"${o.s ? ` letter-spacing="${o.s}"` : ""}>${esc(txt)}</text>`);
  };
  const box = (x, y, w, h, fill, r) => out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"${r ? ` rx="${r}"` : ""}/>`);

  box(0, 0, W, 112, C.top); box(0, 112, W, 5, C.bar);
  box(L, 24, 124, 64, "#ffffff", 8);
  out.push(`<g transform="translate(${L + 12} 39) scale(0.16)">${LOGO}</g>`);
  t(L + 144, 52, "LUXURY WRIST BRAND", 27, "#ffffff", { b: 1, s: 1.5 });
  t(L + 144, 84, "Order summary", 19, C.on);
  if (b.brand && latin(b.brand)) t(R, 84, b.brand, 19, C.on, { b: 1, a: "end", room: 260 });

  t(L, 156, "Customer", 16, C.mut); t(L, 187, b.customer || "-", 25, C.ink, { b: 1, room: 420 });
  t(R, 156, "Date", 16, C.mut, { a: "end" }); t(R, 186, b.date, 18, C.ink, { b: 1, a: "end" });

  let y = 214;
  box(L, y, R - L, 38, C.soft, 6);
  t(L + 12, y + 25, "Product", 16, C.mut, { b: 1 }); t(QX, y + 25, unit === "box" ? "Boxes" : "Cases", 16, C.mut, { b: 1, a: "end" });
  t(RX, y + 25, "Rate", 16, C.mut, { b: 1, a: "end" }); t(R - 12, y + 25, "Amount", 16, C.mut, { b: 1, a: "end" });
  y += 38;
  lines.forEach((l, i) => {
    const m = String(l.sku).match(MRP), pcs = n((b.pcs || {})[l.sku]), rated = l.rate != null;
    const info = [m ? "MRP ₹" + m[1] : "", pcs ? pcs + " pcs in a " + unit : ""].filter(Boolean).join("  ·  ");
    if (i) box(L, y, R - L, 1, C.ln);
    t(L + 12, y + (info ? 27 : 38), String(l.sku).replace(MRP, " ").replace(/\s+/g, " ").trim(), 19, C.ink, { b: 1, room: 320 });
    if (info) t(L + 12, y + 49, info, 15, C.mut, { room: 320 });
    t(QX, y + 38, fmt(l.qty), 20, C.ink, { b: 1, a: "end" });
    t(RX, y + 38, rated ? "₹" + fmt(l.rate) : "On call", rated ? 19 : 17, C.mut, { a: "end" });
    t(R - 12, y + 38, rated ? "₹" + fmt(l.amount) : "-", 20, C.ink, { b: 1, a: "end" });
    y += 62;
  });

  y += 8;
  box(L, y, R - L, 92, C.top, 10);
  t(L + 20, y + 40, "Total amount", 19, C.on);
  t(L + 20, y + 68, fmt(cases) + " " + many(cases) + (n(q.kg) > 0 ? "  ·  " + fmt(Math.round(n(q.kg))) + " kg" : ""), 17, "#ffffff");
  t(R - 20, y + 60, q.amount != null ? "₹" + fmt(q.amount) : "Rate on call", 38, "#ffffff", { b: 1, a: "end", room: 330 });
  y += 92;
  t(W / 2, y + 34, "Rate of today. GST and scheme as per the bill.", 16, C.mut, { a: "middle" });
  t(W / 2, y + 60, "WhatsApp 99926 99905  ·  luxurywristbrand.com", 16, C.ink, { b: 1, a: "middle" });
  const H = y + 84;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#fff"/><g font-family="Roboto">${out.join("")}</g></svg>`;
}
