// Staff WhatsApp menu, SBI-style (Mohit, 16 Dec 2026). Pure steps (no network / database), tested with node
// in tests/whatsapp-order. index.ts finds the ERP user of the sender's number, runs staffStep(), does the
// action (send code / check code / report / logout) and sends the replies.
//
// staffStep(state, input, ctx) -> {state, replies:[msg], action?}
//   state  : {mode:'staff', stage:'idle'|'code'|'date', kind, codeAt}
//   input  : {kind:'text', text} | {kind:'pick', id}
//   ctx    : {who:{name, role, verified}, today:'YYYY-MM-DD' (India), now: ms}
//   action : {type:'send_code'} | {type:'check_code', code} | {type:'report', kind, from, to, label} | {type:'logout'} | {type:'demo', name} | {type:'demo_press', id}
// After a report index.ts calls reportReplies(data, ctx) for the text + buttons.

import { demoName, DEMO_ROLES } from "./demo.js";

const cut = (s, n) => { s = String(s || ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

export const ROLE_NAME = {
  admin: "Admin", manager: "Sales Head", accounts: "Accounts", cashier: "Cashier",
  sales: "Salesman", salesman: "Salesman", warehouse: "Godown Manager", driver: "Driver", transport: "Transport",
};
export const MENU_ROLES = ["admin", "manager", "accounts", "cashier", "sales", "salesman", "warehouse"];

// Services and who may open them (the database checks the same again).
export const SERVICES = [
  { id: "summary", title: "📊 Full Summary", desc: "Orders, delivery, payments, outstanding together", dated: true,
    roles: ["admin", "manager", "accounts", "cashier", "sales", "salesman", "warehouse"] },
  { id: "orders", title: "📦 Orders", desc: "Number of orders, amount, which orders", dated: true,
    roles: ["admin", "manager", "accounts", "cashier", "sales", "salesman", "warehouse"] },
  { id: "pending", title: "⏳ Pending Orders", desc: "Orders not delivered yet", dated: false,
    roles: ["admin", "manager", "accounts", "cashier", "sales", "salesman", "warehouse"] },
  { id: "delivered", title: "✅ Delivered Orders", desc: "Orders delivered on the chosen dates", dated: true,
    roles: ["admin", "manager", "accounts", "cashier", "sales", "salesman", "warehouse"] },
  { id: "outstanding", title: "💰 Outstanding", desc: "Money due till today, party-wise", dated: false,
    roles: ["admin", "manager", "accounts", "sales", "salesman"] },
  { id: "payments", title: "💵 Payments Received", desc: "Party payments: cash, UPI, bank", dated: true,
    roles: ["admin", "manager", "accounts", "cashier"] },
  { id: "cash", title: "🏦 Cash Book", desc: "Opening, cash in, cash out, closing", dated: true,
    roles: ["admin", "accounts", "cashier"] },
  // Today's landing / base / margin as a rate-list photo (landing.js). Admin + Sales Head only, like the Rate List page.
  { id: "landing", title: "📋 Landing Rate", desc: "Today's landing, base rate and margin card", dated: false,
    roles: ["admin", "manager"] },
];
export const servicesFor = (role) => SERVICES.filter((s) => s.roles.includes(role));
const svc = (id) => SERVICES.find((s) => s.id === id);

// ---- dates (India day comes in as ctx.today) ------------------------------------------------
const pad = (n) => String(n).padStart(2, "0");
const iso = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() + "-" + pad(t.getUTCMonth() + 1) + "-" + pad(t.getUTCDate()); };
const parts = (s) => s.split("-").map(Number);
export const dmy = (s) => { const [y, m, d] = parts(s); return pad(d) + "/" + pad(m) + "/" + y; };

export const PERIODS = [
  { id: "today", title: "Today" },
  { id: "yday", title: "Yesterday" },
  { id: "week", title: "Last 7 Days" },
  { id: "month", title: "Current Month" },
  { id: "pmonth", title: "Previous Month" },
  { id: "3m", title: "Previous 3 Months" },
  { id: "fy", title: "Current Financial Year" },
  { id: "pfy", title: "Previous Financial Year" },
  { id: "custom", title: "Custom Date Range", desc: "e.g. 15/12 or 01/12 - 15/12" },
];

export function periodRange(id, today) {
  const [y, m, d] = parts(today);
  const fyStart = m >= 4 ? y : y - 1;
  switch (id) {
    case "today": return { from: today, to: today };
    case "yday": { const t = iso(y, m, d - 1); return { from: t, to: t }; }
    case "week": return { from: iso(y, m, d - 6), to: today };
    case "month": return { from: iso(y, m, 1), to: today };
    case "pmonth": return { from: iso(y, m - 1, 1), to: iso(y, m, 0) };
    case "3m": return { from: iso(y, m - 3, 1), to: iso(y, m, 0) };
    case "fy": return { from: iso(fyStart, 4, 1), to: today };
    case "pfy": return { from: iso(fyStart - 1, 4, 1), to: iso(fyStart, 3, 31) };
    default: return null;
  }
}
export function rangeLabel(from, to, today) {
  if (from === to) return from === today ? "Today " + dmy(from) : dmy(from);
  return dmy(from) + " to " + dmy(to);
}

// "15/12", "15-12-2026", "1/12 - 15/12", "01/12/2026 se 15/12/2026", "15.12.26"
export function parseDates(text, today) {
  const t = String(text || "").replace(/[०-९]/g, (x) => String("०१२३४५६७८९".indexOf(x)));
  const re = /(\d{1,2})[\/\-.](\d{1,2})(?:[\/\-.](\d{2,4}))?/g;
  const [ty] = parts(today);
  const out = [];
  let mm;
  while ((mm = re.exec(t)) && out.length < 2) {
    const d = +mm[1], m = +mm[2];
    let y = mm[3] ? +mm[3] : ty;
    if (y < 100) y += 2000;
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    const s = iso(y, m, d);
    if (+s.slice(8) !== d) return null;   // 31/02
    out.push(s);
  }
  if (!out.length) return null;
  let [from, to] = out.length === 2 ? out : [out[0], out[0]];
  if (to < from) [from, to] = [to, from];
  if (from > today) return null;
  if (to > today) to = today;
  return { from, to };
}

// ---- menus -----------------------------------------------------------------------------------
function welcome(ctx, lead) {
  const w = ctx.who;
  const s = servicesFor(w.role);
  const third = s.find((x) => x.id === "outstanding") || s.find((x) => x.id === "pending");
  return {
    type: "buttons",
    body: (lead ? lead + "\n\n" : "") + "🙏 Welcome to *Luxury Wrist Brand ERP*\nHello *" + w.name + "* (" + (ROLE_NAME[w.role] || w.role) + ")\n\nExplore our services 👇",
    buttons: [
      { id: "q:today", title: "📊 Today Summary" },
      { id: "s:orders", title: "📦 Orders" },
      { id: "s:" + third.id, title: third.id === "outstanding" ? "💰 Outstanding" : "⏳ Pending Orders" },
    ],
  };
}
function moreList(ctx) {
  const rows = servicesFor(ctx.who.role).map((s) => ({ id: "s:" + s.id, title: s.title, description: s.desc }));
  rows.push({ id: "x:logout", title: "🚪 Logout", description: "Stop ERP WhatsApp on this number" });
  return { type: "list", body: "Tap below to explore More Services 👇", button: "☰ More Services",
    sections: [{ title: "Services", rows: rows.slice(0, 10) }] };
}
function dateList(kind) {
  return { type: "list", body: (svc(kind)?.title || "") + "\nSelect the duration 📅", button: "📅 Select Duration",
    sections: [{ title: "Duration", rows: PERIODS.map((p) => ({ id: "d:" + kind + ":" + p.id, title: p.title, ...(p.desc ? { description: p.desc } : {}) })) }] };
}
export const menu = (ctx, lead) => [welcome(ctx, lead), moreList(ctx)];

const START = /^(hi+|hello|hey|hii+|menu|start|namaste|नमस्ते|हाय|मेनू|jai shree krishna|kem cho)\b/i;
const WORDS = [
  [/landing|लैंडिंग|rate ?list|रेट/i, "landing"],
  [/outstanding|आउटस्टैंडिंग|baki|बाकी/i, "outstanding"],
  [/pending|पेंडिंग/i, "pending"],
  [/deliver|डिलीवर/i, "delivered"],
  [/payment|पेमेंट/i, "payments"],
  [/cash|कैश/i, "cash"],
  [/order|ऑर्डर/i, "orders"],
  [/summary|सार|report|रिपोर्ट/i, "summary"],
];

// ---- one step --------------------------------------------------------------------------------
export function staffStep(state, input, ctx) {
  let st = { mode: "staff", stage: "idle", kind: "", codeAt: 0, ...(state && state.mode === "staff" ? state : {}) };
  const out = (replies, action) => ({ state: st, replies, ...(action ? { action } : {}) });
  const pick = input.kind === "pick" ? String(input.id || "") : "";
  const text = input.kind === "text" ? String(input.text || "").trim() : "";
  const w = ctx.who;
  const now = ctx.now || Date.now();

  if (!MENU_ROLES.includes(w.role)) {
    return out([{ type: "text", body: "Hello " + w.name + " 🙏\nThe WhatsApp menu is not available for " + (ROLE_NAME[w.role] || w.role) + " yet. Please use https://luxurywristbrand.com" }]);
  }

  // The team demo has no party's data, so it works before the number is verified too.
  const demoRole = DEMO_ROLES.includes(w.role);
  if (demoRole && pick === "demo:start") return out([], { type: "demo_team", tapped: true });
  if (demoRole && !pick && demoName(text) === "") return out([], { type: "demo_team" });
  if (demoRole && st.demo?.team && pick.startsWith("demo:")) return out([], { type: "demo_press", id: pick });

  // ---- first time: verify the number with a 6-digit code ----
  if (!w.verified) {
    const code = text.replace(/\s/g, "").match(/^\d{6}$/);
    if (code && st.stage === "code") return out([], { type: "check_code", code: code[0] });
    if (pick === "v:resend" || st.stage !== "code" || now - (st.codeAt || 0) > 10 * 60e3) {
      st = { ...st, stage: "code", codeAt: now };
      return out([{ type: "text", body: "Hello *" + w.name + "* 🙏\nThis number is registered in the ERP as *" + (ROLE_NAME[w.role] || w.role) + "*.\n\n🔐 First-time verification: we have sent you a 6-digit code. Please type the code here (valid for 10 minutes)." }],
        { type: "send_code" });
    }
    return out([{ type: "buttons", body: "🔐 Please type the 6-digit code sent above.", buttons: [{ id: "v:resend", title: "🔁 Send new code" }] }]);
  }

  // Admin, Sales Head, Salesman: a party's WhatsApp order as the party sees it (demo.js).
  if (demoRole) {
    const name = pick ? null : demoName(text);
    if (name !== null) { st = { ...st, stage: "idle", kind: "" }; return out([], { type: "demo", name }); }
    if (pick.startsWith("demo:")) return out([], { type: "demo_press", id: pick });
  }
  if (pick === "x:logout") {
    st = { mode: "staff", stage: "idle", kind: "", codeAt: 0 };
    return out([{ type: "text", body: "✅ Logged out. Next time you send \"Hi\" you will need to verify with a code again." }], { type: "logout" });
  }
  if (pick === "m:menu" || pick === "v:resend" || (!pick && START.test(text))) {
    st = { ...st, stage: "idle", kind: "" };
    return out(menu(ctx));
  }
  if (pick === "s:more") return out([moreList(ctx)]);
  if (pick === "q:today") {
    const t = ctx.today;
    return out([], { type: "report", kind: "summary", from: t, to: t });
  }
  if (pick.startsWith("s:")) {
    const s = svc(pick.slice(2));
    if (!s || !s.roles.includes(w.role)) return out(menu(ctx, "This service is not available for you."));
    if (!s.dated) return out([], { type: "report", kind: s.id, from: ctx.today, to: ctx.today });
    st = { ...st, stage: "pick", kind: s.id };
    return out([dateList(s.id)]);
  }
  if (pick.startsWith("d:")) {
    const [, kind, pid] = pick.split(":");
    const s = svc(kind);
    if (!s || !s.roles.includes(w.role)) return out(menu(ctx));
    if (pid === "custom") {
      st = { ...st, stage: "date", kind };
      return out([{ type: "text", body: "📅 Type the date:\n• One day: *15/12*\n• Date range: *01/12 - 15/12*\n• With year: *01/04/2026 - 31/03/2027*" }]);
    }
    const r = periodRange(pid, ctx.today);
    if (!r) return out([dateList(kind)]);
    st = { ...st, stage: "idle" };
    return out([], { type: "report", kind, from: r.from, to: r.to });
  }
  if (st.stage === "date" && text) {
    const r = parseDates(text, ctx.today);
    if (!r) return out([{ type: "text", body: "Could not read the date. Type like: 15/12 or 01/12 - 15/12" }]);
    st = { ...st, stage: "idle" };
    return out([], { type: "report", kind: st.kind || "summary", from: r.from, to: r.to });
  }
  // typed words: "outstanding", "pending", "order kal" ...
  if (text) {
    const hit = WORDS.find(([re]) => re.test(text));
    const s = hit && svc(hit[1]);
    if (s && s.roles.includes(w.role)) {
      if (!s.dated) return out([], { type: "report", kind: s.id, from: ctx.today, to: ctx.today });
      const when = /\b(kal|yesterday)\b|कल/i.test(text) ? "yday" : /\b(aaj|today)\b|आज/i.test(text) ? "today" : "";
      if (when) { const r = periodRange(when, ctx.today); return out([], { type: "report", kind: s.id, from: r.from, to: r.to }); }
      const typed = parseDates(text, ctx.today);
      if (typed) return out([], { type: "report", kind: s.id, from: typed.from, to: typed.to });
      st = { ...st, stage: "pick", kind: s.id };
      return out([dateList(s.id)]);
    }
  }
  return out(menu(ctx, "Sorry, I did not understand 🙂 Please choose below."));
}

// ---- report text -----------------------------------------------------------------------------
export function rs(n) {
  const v = Math.round(Number(n) || 0);
  const neg = v < 0, s = String(Math.abs(v));
  const last3 = s.slice(-3), rest = s.slice(0, -3);
  return (neg ? "-" : "") + "₹" + (rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," : "") + last3;
}
const STATUS = { pending_approval: "Approval pending", approved: "Approved", transport_allocated: "Vehicle assigned", loading: "Loading",
  loaded: "Loaded", invoiced: "Billed", dispatched: "Dispatched", cancelled: "Cancelled" };
const st = (s) => STATUS[s] || s;
const list = (rows, f, n) => (rows || []).slice(0, n || 10).map((r, i) => (i + 1) + ". " + f(r)).join("\n");

export function reportText(d) {
  const L = [];
  const label = rangeLabel(d.from, d.to, d.today);
  const head = { summary: "📊 *Summary*", orders: "📦 *Orders*", pending: "⏳ *Pending Orders*", delivered: "✅ *Delivered Orders*",
    outstanding: "💰 *Outstanding*", payments: "💵 *Payments Received*", cash: "🏦 *Cash Book*" }[d.kind] || "📊";
  const asNow = d.kind === "pending" || d.kind === "outstanding";
  L.push(head + " · " + (asNow ? "as of " + dmy(d.today) : label));
  if (d.role === "sales" || d.role === "salesman") L.push("_Only your orders / parties_");
  const full = d.kind !== "summary";

  if (d.orders) {
    const o = d.orders;
    L.push("", "📦 Orders: *" + o.count + "* · *" + rs(o.amount) + "* · " + o.cases + " cases" + (o.cancelled ? " · cancelled " + o.cancelled : ""));
    if (full && o.by_sales && o.by_sales.length) L.push("Salesman-wise:\n" + list(o.by_sales, (r) => r.name + " — " + r.count + " · " + rs(r.amount), 8));
    if (full && o.list && o.list.length) L.push("Top orders:\n" + list(o.list, (r) => r.party + " — *" + rs(r.amount) + "* (" + st(r.status) + ")"));
  }
  if (d.delivered) {
    const o = d.delivered;
    L.push("", "✅ Delivered: *" + o.count + "* · *" + rs(o.amount) + "*");
    if (full && o.list && o.list.length) L.push(list(o.list, (r) => r.party + " — " + rs(r.amount)));
  }
  if (d.pending) {
    const o = d.pending;
    const bs = Object.entries(o.by_status || {}).map(([k, v]) => st(k) + " " + v).join(" · ");
    L.push("", "⏳ Pending (now): *" + o.count + "* · *" + rs(o.amount) + "*" + (bs ? "\n" + bs : ""));
    if (full && o.list && o.list.length) L.push(list(o.list, (r) => dmy(r.date).slice(0, 5) + " " + r.party + " — " + rs(r.amount) + " (" + st(r.status) + ")", 15));
  }
  if (d.payments) {
    const p = d.payments;
    const bm = Object.entries(p.by_mode || {}).map(([k, v]) => k + " " + rs(v)).join(" · ");
    L.push("", "💵 Payments: *" + rs(p.amount) + "* (" + p.count + ")" + (p.pending ? " · ⚠️ to verify " + rs(p.pending) : "") + (bm ? "\n" + bm : ""));
  }
  if (d.cash) {
    const c = d.cash;
    if (c.error) L.push("", "🏦 Cash: not available now");
    else L.push("", "🏦 Cash: opening " + rs(c.opening) + "\n➕ In *" + rs(c.cash_in) + "* · ➖ Out *" + rs(c.cash_out) + "*\n🟰 Closing *" + rs(c.closing) + "*" +
      (c.last_close ? "\n_Last Close Day: " + dmy(c.last_close) + "_" : ""));
  }
  if (d.outstanding) {
    const o = d.outstanding;
    L.push("", "💰 Outstanding: *" + rs(o.total) + "* · " + o.parties + " parties" + (o.bills ? " · " + o.bills + " bills" : ""));
    if (o.list && o.list.length) L.push(list(o.list, (r) => (r.days > 30 ? "🔴 " : "") + r.party + " — *" + rs(r.amount) + "*" + (r.days != null ? " · " + r.days + (r.days === 1 ? " day" : " days") : ""), full ? 15 : 5));
    if (full && o.list && o.list.some((r) => r.days > 30)) L.push("_🔴 = bill older than 30 days_");
  }
  L.push("", "_Full details: https://luxurywristbrand.com_");
  let t = L.join("\n");
  // Godown Manager: counts and cases only, no rupees (same as the website).
  if (d.role === "warehouse") t = t.replace(/\s*[·—]?\s*\*?₹[\d,]+\*?/g, "");
  return cut(t, 4000);
}

export function reportReplies(d) {
  const buttons = [{ id: "m:menu", title: "🏠 Main Menu" }, { id: "s:more", title: "☰ More Services" }];
  const s = svc(d.kind);
  if (s && s.dated) buttons.splice(1, 0, { id: "s:" + d.kind, title: "📅 Other Dates" });
  return [{ type: "text", body: reportText(d) }, { type: "buttons", body: "What would you like to see next? 👇", buttons }];
}
