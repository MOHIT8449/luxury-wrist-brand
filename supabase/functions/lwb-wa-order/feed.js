// WhatsApp catalog (Mohit, 17 Dec 2026): the product list Meta Commerce Manager reads, and the id that comes
// back in a customer's cart. Pure, no network: used by index.ts (feed + cart) and tests/whatsapp-order.
//
// Catalog text is English (Mohit). Price = MRP x pieces per case, only a guide: the bill has the party's rate.
// Tobacco / pan masala brands never go in (WhatsApp Commerce Policy: no buying or selling tobacco); they stay
// on the old list chat. A brand is left out when any of its products looks like tobacco.

const TOBACCO = /tobacco|pan\s*masala|gutkha|gutka|zarda|khaini|cigar|bidi|beedi|hookah|snuff|rajnigandha/i;
export const SHOP_LINK = "https://luxurywristbrand.com/order.html";

// Stable id for a product name, sent to Meta as retailer id and read back from the cart.
function fnv(s, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(16).padStart(8, "0");
}
const key = (name) => String(name || "").toUpperCase().replace(/\s+/g, " ").trim();
export function retailerId(name) { const k = key(name); return "lwb-" + fnv(k, 2166136261) + fnv(k, 3735928559); }

// "250ML COKE MRP 20", "MRP30", "MRP : 30", "MRP 10/-" -> 20, 30, 30, 10
export function mrpOf(name) {
  const m = String(name || "").match(/MRP\s*[:\-]?\s*(\d+(?:\.\d+)?)/i);
  return m ? Number(m[1]) : null;
}
// "250ML THUMS UP MRP 20" -> "250ML Thums Up"
export function cleanTitle(name) {
  return String(name || "").replace(/MRP\s*[:\-]?\s*\d+(?:\.\d+)?\s*(\/-)?/ig, " ").replace(/\s+/g, " ").trim()
    .split(" ").map((w) => (/\d/.test(w) || w.length <= 1 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())).join(" ");
}

// Brands that may be in the WhatsApp catalog.
export function catalogBrandIds(catalog) {
  const skus = (catalog && catalog.skus) || [];
  return ((catalog && catalog.brands) || [])
    .filter((b) => !TOBACCO.test(b.name || "") && !skus.some((s) => s.brand === b.id && TOBACCO.test((s.category || "") + " " + (s.name || ""))))
    .map((b) => b.id);
}

// One row per product Meta can show: needs a photo, pieces per case and an MRP in the name.
export function feedRows(catalog) {
  const ok = new Set(catalogBrandIds(catalog));
  const bname = new Map(((catalog && catalog.brands) || []).map((b) => [b.id, b.name]));
  return ((catalog && catalog.skus) || []).filter((s) => ok.has(s.brand) && s.img && Number(s.pcs) > 0 && mrpOf(s.name)).map((s) => {
    const pcs = Number(s.pcs), mrp = mrpOf(s.name), unit = /box/i.test(s.unit || "") ? "Box" : "Case";
    return {
      id: retailerId(s.name), sku: s.name, brand: s.brand,
      title: cleanTitle(s.name) + " (" + unit + " of " + pcs + ")",
      description: unit + " of " + pcs + " pcs. MRP Rs " + mrp + " per piece" + (s.category ? ". " + s.category : "") +
        ". Price shown is MRP x pieces; your bill has your own rate.",
      availability: "in stock", condition: "new", price: (mrp * pcs).toFixed(2) + " INR",
      link: SHOP_LINK, image_link: s.img, brand_name: bname.get(s.brand) || "", product_type: s.category || "Other",
    };
  });
}

const COLS = ["id", "title", "description", "availability", "condition", "price", "link", "image_link", "brand", "product_type", "custom_label_0"];
const cell = (v) => { const t = String(v == null ? "" : v).replace(/[\r\n]+/g, " "); return /[",]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
export function feedCsv(catalog) {
  return [COLS.join(","), ...feedRows(catalog).map((r) =>
    [r.id, r.title, r.description, r.availability, r.condition, r.price, r.link, r.image_link, r.brand_name, r.product_type, r.product_type].map(cell).join(","))].join("\n") + "\n";
}

// Cart id -> product (only products that are in the catalog today).
export function cartIndex(catalog) { return new Map(feedRows(catalog).map((r) => [r.id, { sku: r.sku, brand: r.brand }])); }
