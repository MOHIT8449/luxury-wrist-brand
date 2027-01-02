// Demo of a party's WhatsApp order for Admin, Sales Head and Salesman (Mohit, 2 Jan 2027). They type "Demo <party name>"
// on 99926 99905 and get on their own number exactly what that party would get: today's post with Order Now, the order page at the
// party's rate, the bill and the last message. Pure, no network: used by index.ts and tests/whatsapp-order.
//
// Nothing goes to the party and no order is made: the demo lives only in that staff session (state.demo), the
// bill's buttons carry "demo:" ids, and those never reach the order intake.
import { tr, billMsgs, doneText } from "./logic.js";

export const DEMO_ROLES = ["admin", "manager", "sales", "salesman"];   // a salesman: only his own parties (index.ts)

export const POST = {
  image: "https://luxurywristbrand.com/assets/wa-posts/250ml-2027-01-02.jpg",
  body: "Good day 🙏\nOrder your *250 ml* for today: Thums Up, Sprite, Fanta and Coca-Cola.\n\nTap Order Now, fill the cases and send. The page shows your own rate.",
  button: "🛒 Order Now",
};
export const postMsg = (url) => ({ type: "cta", image: POST.image, body: POST.body, button: POST.button, footer: "Luxury Wrist Brand", url });

// "Demo Jagdish" -> "jagdish"; "Demo" -> ""; anything else -> null.
export function demoName(text) {
  const m = /^demo(?:\s+(.*))?$/is.exec(String(text || "").trim());
  return m ? (m[1] || "").replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60) : null;
}

// Parties found by name -> what to say, or the party to show. rows: [{customer_name, mobile}].
export function demoPick(name, rows) {
  if (name.length < 3) return { say: "Type *Demo* and the party name. For example: Demo Jagdish" };
  const list = (rows || []).map((r) => ({ name: r.customer_name, mobile: String(r.mobile || "").replace(/\D/g, "").slice(-10) }));
  const ok = list.filter((r) => /^[6-9]\d{9}$/.test(r.mobile));
  if (!list.length) return { say: "No active party of yours found with the name \"" + name + "\". Check the name and type again." };
  if (!ok.length) return { say: "*" + list[0].name + "* has no mobile number in Party Master, so it can not order on WhatsApp yet." };
  const same = ok.find((r) => r.name.toLowerCase() === name.toLowerCase());
  if (ok.length > 1 && !same) return { say: "More than one party found. Type Demo and the full name:\n" + ok.slice(0, 8).map((r) => "• " + r.name).join("\n") };
  return { party: same || ok[0] };
}

export const demoIntro = (party) => ({ type: "text", body: "🧪 *DEMO*\nThis is what *" + party + "* will get on WhatsApp 👇\nIt comes only to you. Nothing goes to the party and no order is made." });

// The bill of the demo: the same messages as a party gets, with buttons that can not place an order.
export function demoBill(ctx, state, quotes, photos) {
  return billMsgs(ctx, state, quotes, photos).map((m) => m.buttons
    ? { ...m, body: "🧪 DEMO\n" + m.body, buttons: m.buttons.map((b) => ({ ...b, id: "demo:" + b.id })) } : m);
}

// A demo button: {replies} or {page:true} to send the post again.
export function demoPress(id, ctx, demo) {
  if (id === "demo:a:more") return { page: true };
  if (id === "demo:a:cancel") return { replies: [{ type: "text", body: "🧪 DEMO\n" + tr("en", "cancelled") }] };
  const cart = (demo && demo.cart) || [];
  if (id !== "demo:a:ok" || !cart.length) return { replies: [{ type: "text", body: "This demo has closed. Type Demo and the party name to start again." }] };
  return { replies: [
    { type: "text", body: "🧪 DEMO\n" + doneText(ctx, { lang: "en", cart, brand: cart[0].brand, quoted: true }, "DEMO") },
    { type: "text", body: "✅ Demo finished. No order was made.\n\nIn a real order *" + demo.name + "* gets the message above and the PO comes in PO / Sales for approval." },
  ] };
}
