// WhatsApp order page (Mohit, 26 Dec 2026): wa-order.html shows every product with its rate; the cases come back
// here and the bill goes to the chat. Pure, no network: used by index.ts and tests/whatsapp-order.
//
// The page never sends a mobile or a rate: the link key gives the number, the database gives the rates.
// Tobacco brands are not on the page (same rule as the WhatsApp catalog, feed.js); they stay in the list chat.
import { catalogBrandIds } from "./feed.js";

export const PAGE_URL = "https://luxurywristbrand.com/wa-order";
export const pageLink = (token) => PAGE_URL + "#" + token;

export function pageBrandIds(catalog) {
  const skus = (catalog && catalog.skus) || [];
  return catalogBrandIds(catalog).filter((id) => skus.some((s) => s.brand === id));
}
export function pageSkus(catalog) {
  const ok = new Set(pageBrandIds(catalog));
  return ((catalog && catalog.skus) || []).filter((s) => ok.has(s.brand));
}

// What the page sent -> cart lines: products on the page only, whole cases, each product once.
export function pageCart(catalog, items) {
  const by = new Map(pageSkus(catalog).map((s) => [s.name, s])), out = new Map();
  for (const it of Array.isArray(items) ? items.slice(0, 300) : []) {
    const s = by.get(String((it && it.sku) || "")), q = Number(it && it.qty);
    if (s && Number.isInteger(q) && q >= 1 && q <= 5000) out.set(s.name, { sku: s.name, qty: q, brand: s.brand });
  }
  return [...out.values()];
}

// The chat state once the page's cart is in: the bill is shown and waits for Confirm order.
// Products of the other brands (list chat) that were already in the cart stay in it.
export function pageState(state, catalog, cart) {
  const onPage = new Set(pageBrandIds(catalog)), old = state || {};
  const rest = (old.cart || []).map((c) => ({ ...c, brand: c.brand || old.brand })).filter((c) => !onPage.has(c.brand));
  return { ...old, stage: "confirm", brand: cart[0].brand, cat: "", page: 0, sku: "", note: undefined, cart: [...rest, ...cart] };
}
export function pageCartOf(state, catalog) {
  const onPage = new Set(pageBrandIds(catalog)), st = state || {};
  return (st.cart || []).filter((c) => onPage.has(c.brand || st.brand)).map((c) => ({ sku: c.sku, qty: c.qty }));
}

// First order of a new number: firm and name, and the phone's location or area + address (Mohit, 26 Dec 2026).
// The mobile is never taken from the page: it is the WhatsApp number that asked for the link.
export function pageDetails(d) {
  const f = (k, min, max) => {
    const v = String((d && d[k]) ?? "").replace(/\s+/g, " ").trim().slice(0, max);
    return v.length < min || !/\p{L}/u.test(v) || /(https?:\/\/|www\.)/i.test(v) ? "" : v;
  };
  const geo = pageGeo(d && d.geo);
  const r = { firm: f("firm", 2, 100), name: f("name", 2, 60), area: f("area", 2, 60) || null, address: f("address", 5, 200) || null, ...geo };
  return r.firm && r.name && (geo.geo_lat !== null || (r.area && r.address)) ? r : null;
}
// A point in India, 100 m or better (the same limit as the ERP's shop location). Anything else counts as no location.
function pageGeo(g) {
  const ok = g && [g.lat, g.lng, g.acc].every((n) => typeof n === "number" && Number.isFinite(n))
    && g.lat >= 6 && g.lat <= 38 && g.lng >= 68 && g.lng <= 98 && g.acc >= 0 && g.acc <= 100;
  return ok ? { geo_lat: g.lat, geo_lng: g.lng, geo_acc: Math.round(g.acc) } : { geo_lat: null, geo_lng: null, geo_acc: null };
}
