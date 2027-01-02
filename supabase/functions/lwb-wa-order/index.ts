/**
 * Luxury Wrist Brand — take customer orders on WhatsApp (Mohit, 21 Nov 2026).
 *
 * Meta WhatsApp Cloud API webhook. Meta calls https://luxurywristbrand.com/api/whatsapp
 * (Cloudflare Pages Function functions/api/whatsapp.js passes it here unchanged).
 *   GET  : webhook check (hub.verify_token = WA_VERIFY_TOKEN, default "lwb-wa-order").
 *   POST : messages. Signature X-Hub-Signature-256 is checked with WA_APP_SECRET (Meta App > Settings > Basic);
 *          without that secret nothing is read.
 * Chat steps are in logic.js (brand > products > cases > Send). The order goes to
 * lwb_web_order_intake(p, 'WHATSAPP') (lwb_web_order_setup.sql): known party = pending PO at once,
 * else Website Orders. State per mobile in lwb_wa_sessions; each Meta message id is handled once (lwb_wa_seen).
 *
 * Function name: lwb-wa-order (verify_jwt = false in supabase/config.toml: Meta has no Supabase login).
 * Secrets: WA_ACCESS_TOKEN, WA_PHONE_NUMBER_ID (already set), WA_APP_SECRET, optional WA_VERIFY_TOKEN, WA_GRAPH_VERSION.
 * Needs lwb_whatsapp_order_setup.sql.
 *
 * Staff menu (16 Dec 2026, lwb_wa_staff_bot_setup.sql + staff.js): when the sender's number is the Login Mobile
 * of one active ERP user, the SBI-style staff menu runs instead of the order chat. First time a 6-digit code
 * (template lwb_login_otp) verifies the number; reports run in the database as that ERP user.
 * WhatsApp catalog (17 Dec 2026, Mohit): GET ?feed=catalog (https://luxurywristbrand.com/api/wa-catalog) gives the
 * English product list for Meta Commerce Manager (feed.js). With secret WA_CATALOG = "on", "Hi" sends WhatsApp's own
 * catalog; a cart sent from it is one order per brand. Without that secret the list chat runs as before.
 * Chat language: English first, English / हिंदी / ગુજરાતી buttons (kept in the session).
 * Order page (26 Dec 2026, Mohit, lwb_wa_order_page_setup.sql + page.js): "Hi" sends a button to wa-order.html (all
 * products, own rate; a new number gets grade C). The page calls POST ?page=1 {a: open | rates | send, t: link key, d: phone key}.
 * "send" puts the bill in the chat of the number that asked for the link; the order is made only by Confirm order there.
 * Secret WA_ORDER_PAGE = "off" goes back to the catalog / list chat.
 * Demo (2 Jan 2027, Mohit, demo.js): Admin, Sales Head or Salesman (own parties) types "Demo <party name>" and gets that party's
 * post, order page and bill on his own number. It is kept in his session (state.demo); nothing goes to the party and no order is made.
 * Team post (2 Jan 2027, Mohit): "Demo" alone, or the template sent by ?team=1 (teamCall), gives Admin / Sales Head / Salesman the
 * post by own name with a demo order page (grade C, DEMO PARTY).
 * Landing Rate (16 Dec 2026, lwb_wa_staff_landing_setup.sql + landing.js): Admin / Sales Head get today's landing,
 * base rate and margin as a photo card (same formula as rates.html); if the photo fails the same rates go as text.
 */
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { step, fresh, wake, inputOf, apiBody, doneText, orderGroups, mainMenu, tr, billMsgs } from "./logic.js";
import { billSvg, billDate, latin } from "./bill-image.js";
import { feedCsv } from "./feed.js";
import { pageLink, pageSkus, pageCart, pageState, pageCartOf, pageDetails } from "./page.js";
import { DEMO_ROLES, demoPick, demoIntro, demoBill, demoPress, postMsg, TEAM_DEMO, TEAM_TEMPLATE, teamPost, teamPage, teamTemplate, teamTemplateSend, POST } from "./demo.js";
import { staffStep, menu as staffMenu, reportReplies } from "./staff.js";
import { landingRows, landingSvg, landingCaption, landingText } from "./landing.js";
import { initWasm, Resvg } from "npm:@resvg/resvg-wasm@2.6.2";

// Photo cards (Landing Rate): SVG -> PNG with resvg + Roboto, same engine and files as lwb-daily-whatsapp.
const WASM_URL = "https://cdn.jsdelivr.net/npm/@resvg/resvg-wasm@2.6.2/index_bg.wasm";
const FONT_URLS = [
  "https://cdn.jsdelivr.net/npm/@expo-google-fonts/roboto@0.2.3/Roboto_400Regular.ttf",
  "https://cdn.jsdelivr.net/npm/@expo-google-fonts/roboto@0.2.3/Roboto_700Bold.ttf",
];
let wasmReady: any = null, fonts: any = null;
async function svgToPng(svg: string) {
  if (!wasmReady) wasmReady = fetch(WASM_URL).then((r) => { if (!r.ok) throw Error("image engine download failed"); return r.arrayBuffer(); }).then((b) => initWasm(b));
  await wasmReady;
  if (!fonts) fonts = await Promise.all(FONT_URLS.map(async (u) => { const r = await fetch(u); if (!r.ok) throw Error("font download failed"); return new Uint8Array(await r.arrayBuffer()); }));
  return new Resvg(svg, { font: { fontBuffers: fonts, defaultFontFamily: "Roboto", loadSystemFonts: false }, fitTo: { mode: "zoom", value: 1.5 } }).render().asPng();
}

const SESSION_HOURS = 6;
const enc = new TextEncoder();

async function validSignature(raw: string, header: string, secret: string) {
  const m = /^sha256=([0-9a-f]{64})$/i.exec(header || "");
  if (!m || !secret) return false;
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(raw)));
  const hex = Array.from(sig).map((b) => b.toString(16).padStart(2, "0")).join("");
  // constant-time compare
  let diff = hex.length ^ m[1].length;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ (m[1].toLowerCase().charCodeAt(i) || 0);
  return diff === 0;
}
function sameText(a: string, b: string) {
  if (!a || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function mobile10(raw: string) {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  return /^[6-9]\d{9}$/.test(d) ? d : "";
}

const indiaToday = () => new Date(Date.now() + 330 * 60e3).toISOString().slice(0, 10);

// One message from an ERP staff number. Returns the replies to send.
async function staffTurn(db: any, mobile: string, who: any, input: any, sendOtp: (code: string) => Promise<boolean>,
  uploadPng: (bytes: Uint8Array, name: string) => Promise<string>) {
  const sess = await db.from("lwb_wa_sessions").select("state,updated_at").eq("mobile", mobile).maybeSingle();
  let state: any = sess.data?.state?.mode === "staff" ? sess.data.state : {};
  if (sess.data && Date.now() - Date.parse(sess.data.updated_at) > SESSION_HOURS * 3600e3) state = {};
  const ctx: any = { who: { name: who.name, role: who.role, verified: !!who.verified }, today: indiaToday(), now: Date.now() };
  const r: any = staffStep(state, input, ctx);
  let replies: any[] = r.replies, next = r.state;
  const a = r.action;
  if (a?.type === "send_code") {
    const c = await db.rpc("lwb_wa_staff_new_code", { p_mobile: mobile });
    if (c.data?.code) {
      if (!(await sendOtp(c.data.code))) replies = [{ type: "text", body: "Could not send the code. Please send \"Hi\" again after some time." }];
    } else {
      replies = [{ type: "text", body: c.data?.error === "too_many" ? "5 codes sent in the last hour. Please send \"Hi\" again after 1 hour." : "Verification failed right now. Please try again after some time." }];
    }
  } else if (a?.type === "check_code") {
    const c = await db.rpc("lwb_wa_staff_check_code", { p_mobile: mobile, p_code: a.code });
    if (c.data?.ok) {
      ctx.who.verified = true;
      next = { mode: "staff", stage: "idle", kind: "", codeAt: 0 };
      replies = staffMenu(ctx, "✅ Number verified. This number is now linked to your ERP login.");
    } else {
      const e = c.data?.error;
      const body = e === "wrong" ? "❌ Wrong code. " + (c.data.left > 0 ? c.data.left + " tries left." : "Please ask for a new code.")
        : "⌛ The code has expired. Please ask for a new code.";
      replies = [{ type: "buttons", body, buttons: [{ id: "v:resend", title: "🔁 Send new code" }] }];
    }
  } else if (a?.type === "report" && a.kind === "landing") {
    const rep = await db.rpc("lwb_wa_staff_landing", { p_user: who.user_id });
    if (rep.error || !rep.data || rep.data.error) {
      console.error("staff landing", rep.error?.message || rep.data?.error);
      replies = [{ type: "text", body: "Could not make the Landing Rate card right now. Please try again or open https://luxurywristbrand.com/rates.html" }];
    } else {
      const rows = landingRows(rep.data), day = rep.data.today || ctx.today;
      const next3 = { type: "buttons", body: "What would you like to see next? 👇", buttons: [{ id: "m:menu", title: "🏠 Main Menu" }, { id: "s:more", title: "☰ More Services" }] };
      try {
        const id = await uploadPng(await svgToPng(landingSvg(rows, day)), "landing-rate-" + day + ".png");
        replies = [{ type: "image", media_id: id, caption: landingCaption(rows, day) }, next3];
      } catch (e) {
        console.error("landing card", String(e).slice(0, 300));
        replies = [{ type: "text", body: landingText(rows, day) }, next3];   // photo failed: same rates as text
      }
    }
  } else if (a?.type === "report") {
    const rep = await db.rpc("lwb_wa_staff_report", { p_user: who.user_id, p_kind: a.kind, p_from: a.from, p_to: a.to });
    if (rep.error || !rep.data || rep.data.error) {
      console.error("staff report", rep.error?.message || rep.data?.error);
      replies = [{ type: "text", body: "Could not make the report right now. Please try again or open https://luxurywristbrand.com" }];
    } else replies = reportReplies(rep.data);
  } else if (a?.type === "demo" || a?.type === "demo_press" || a?.type === "demo_team") {
    const sendPost = async (msg: (url: string) => any = postMsg) => {
      const t = await db.rpc("lwb_wa_link_new", { p_mobile: mobile });
      if (t.error || !t.data) { console.error("demo link", t.error?.message); return { type: "text", body: "Could not make the demo right now. Please try again after some time." }; }
      return msg(pageLink(t.data));
    };
    if (a.type === "demo_team") {
      next = { ...next, demo: TEAM_DEMO };
      replies = [await sendPost(a.tapped ? teamPage : (u) => teamPost(who.name, u))];
    } else if (a.type === "demo") {
      let rows: any[] = [];
      if (a.name.length >= 3) {
        let q = db.from("lwb_customer_master").select("id,customer_name,mobile").eq("is_active", true);
        for (const w of a.name.split(" ")) q = q.ilike("customer_name", "%" + w + "%");
        const f = await q.order("customer_name").limit(200);
        if (f.error) console.error("demo party", f.error.message);
        rows = f.data || [];
        if (/^sales/.test(who.role) && rows.length) {
          const own = await db.from("lwb_party_salesman").select("customer_id").eq("salesman_id", who.user_id).in("customer_id", rows.map((r: any) => r.id));
          if (own.error) console.error("demo own parties", own.error.message);
          const ids = new Set((own.data || []).map((r: any) => r.customer_id));
          rows = rows.filter((r: any) => ids.has(r.id));
        }
      }
      const p: any = demoPick(a.name, rows);
      if (p.say) replies = [{ type: "text", body: p.say }];
      else { next = { ...next, demo: p.party }; replies = [demoIntro(p.party.name), await sendPost()]; }
    } else {
      const c = await db.rpc("lwb_web_catalog");
      const d: any = demoPress(a.id, { catalog: c.data || { brands: [], skus: [] }, party: next.demo }, next.demo);
      replies = d.page && next.demo ? [await sendPost(next.demo.team ? teamPage : postMsg)] : d.replies || demoPress("", {}, null).replies;
    }
  } else if (a?.type === "logout") {
    await db.rpc("lwb_wa_staff_logout", { p_mobile: mobile });
  }
  await db.from("lwb_wa_sessions").upsert({ mobile, state: next, updated_at: new Date().toISOString() });
  return replies;
}

function serverDb() {
  const serverUrl = Deno.env.get("SUPABASE_URL");
  let projectSecret = "";
  try { projectSecret = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default || ""; } catch { /* legacy */ }
  const serverSecret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("LWB_DB_SECRET_KEY") || projectSecret;
  if (!serverUrl || !serverSecret) return null;
  return createClient(serverUrl, serverSecret, { auth: { autoRefreshToken: false, persistSession: false } });
}

// Name on the bill photo; a name the photo font can not draw gives the mobile.
const billName = (mobile: string, ...names: any[]) => names.find((x) => x && latin(x)) || mobile;

// The bill of a cart: one quote per brand (party's own grade; a new number gets grade C). null = quote failed.
async function quoteCart(db: any, mobile: string, state: any) {
  const quotes: any[] = [];
  for (const g of orderGroups(state)) {
    const q = await db.rpc("lwb_wa_order_quote", { p_mobile: mobile, p_items: g.items });
    if (q.error) { console.error("quote", q.error.message); return null; }
    quotes.push({ ...g, q: q.data });
  }
  return quotes;
}

// Details a new number filled on the order page (lwb_wa_customer_details_setup.sql). null = not filled yet.
async function customerOf(db: any, mobile: string) {
  const r = await db.from("lwb_wa_customers").select("firm,name,area,address,geo_lat,geo_lng,geo_acc").eq("mobile", mobile).maybeSingle();
  if (r.error) throw new Error("customer details: " + r.error.message);
  return r.data || null;
}

// wa-order.html. The link key decides the number; nothing the page says about the customer or the rate is used.
async function pageCall(db: any, body: any, send: (to: string, m: any) => Promise<boolean>,
  billPhotos: (quotes: any[], cat: any, customer: string) => Promise<string[] | null>) {
  const a = String(body?.a || "");
  if (!["open", "rates", "send"].includes(a)) return { error: "bad_request" };
  const link = await db.rpc("lwb_wa_link_use", { p_token: String(body?.t || ""), p_device: String(body?.d || ""), p_send: a === "send" });
  if (link.error) { console.error("page link", link.error.message); return { error: "server" }; }
  if (!link.data?.mobile) return { error: link.data?.error || "expired" };
  const mobile = link.data.mobile;
  const cat = await db.rpc("lwb_web_catalog");
  if (cat.error || !cat.data) { console.error("page catalog", cat.error?.message); return { error: "server" }; }
  const sess = await db.from("lwb_wa_sessions").select("state,updated_at").eq("mobile", mobile).maybeSingle();
  const old = sess.data?.state || fresh();
  const stale = !!sess.data && Date.now() - Date.parse(sess.data.updated_at) > SESSION_HOURS * 3600e3;
  // Staff demo: the page and the bill of that party, sent only to this staff number (demo.js).
  let demo: any = null;
  if (old.mode === "staff" && old.demo) {
    const s = await db.rpc("lwb_wa_staff_who", { p_mobile: mobile });
    if (stale || s.error || !DEMO_ROLES.includes(s.data?.role) || !(s.data?.verified || old.demo.team)) return { error: "expired" };
    demo = old.demo;
  }
  const rateOf = demo ? demo.mobile : mobile;
  const who = await db.rpc("lwb_wa_party", { p_mobile: rateOf });
  if (who.error) { console.error("page party", who.error.message); return { error: "server" }; }
  const party = demo?.team ? { name: demo.name } : who.data?.count === 1 ? { name: who.data.name } : null;
  const isNew = !demo && who.data?.count === 0;
  if (demo && !party) return { error: "expired" };
  const cart = a === "open" && demo ? demo.cart || [] : a === "open" ? (stale ? [] : pageCartOf(old, cat.data)) : pageCart(cat.data, body.items);
  if (a !== "send") {
    const sheet = await db.rpc("lwb_wa_page_sheet", { p_mobile: rateOf, p_items: cart.map((c: any) => ({ sku: c.sku, qty: c.qty })) });
    if (sheet.error || !sheet.data) { console.error("page sheet", sheet.error?.message); return { error: "server" }; }
    if (demo) sheet.data.party = demo.team ? demo.name : "DEMO · " + demo.name;
    if (a === "rates") return { sheet: sheet.data };
    const skus = pageSkus(cat.data);
    const names = (cat.data.brands || []).filter((b: any) => skus.some((s: any) => s.brand === b.id)).map((b: any) => b.name);
    const mine = isNew ? { mobile, details: await customerOf(db, mobile) } : {};
    return { ...mine, lang: old.lang || "en", sheet: sheet.data, brands: names, cart, skus: skus.map((s: any) => ({ name: s.name, category: s.category, pcs: s.pcs, unit: s.unit, kg: s.kg, img: s.img })) };
  }
  if (!cart.length) return { error: "empty" };
  if (cart.length > 60) return { error: "too_many_products" };
  if (demo) {
    const st: any = pageState(fresh(), cat.data, cart);
    const qs = await quoteCart(db, rateOf, st);
    if (!qs) return { error: "server" };
    const kept = await db.from("lwb_wa_sessions").upsert({ mobile, state: { ...old, demo: { ...demo, cart } }, updated_at: new Date().toISOString() });
    if (kept.error) { console.error("demo session", kept.error.message); return { error: "server" }; }
    for (const m of demoBill({ catalog: cat.data, party }, st, qs, await billPhotos(qs, cat.data, billName(rateOf, demo.team ? demo.name : "DEMO · " + demo.name)))) {
      if (!(await send("91" + mobile, m))) return { error: "not_sent" };
    }
    return { ok: true };
  }
  let cust: any = null;
  if (isNew) {
    cust = pageDetails(body.c);
    if (!cust) return { error: "details" };
    const kept = await db.from("lwb_wa_customers").upsert({ mobile, ...cust, updated_at: new Date().toISOString() });
    if (kept.error) { console.error("page details", kept.error.message); return { error: "server" }; }
  }
  const state: any = pageState(stale ? { ...fresh(), lang: old.lang || "" } : { ...fresh(), ...old }, cat.data, cart);
  if (cust) { state.shop = cust.firm; state.city = cust.area || ""; }
  const quotes = await quoteCart(db, mobile, state);
  if (!quotes) return { error: "server" };
  const saved = await db.from("lwb_wa_sessions").upsert({ mobile, state, updated_at: new Date().toISOString() });
  if (saved.error) { console.error("page session", saved.error.message); return { error: "server" }; }
  const photos = await billPhotos(quotes, cat.data, billName(mobile, party?.name, cust?.firm));
  for (const m of billMsgs({ catalog: cat.data, party }, state, quotes, photos)) {
    if (!(await send("91" + mobile, m))) {
      await db.from("lwb_wa_sessions").upsert({ mobile, state: old, updated_at: sess.data?.updated_at || new Date().toISOString() });
      return { error: "not_sent" };
    }
  }
  return { ok: true };
}

// Team post (demo.js), called only from the database with the daily-report secret (x-lwb-wa-secret), never by a browser:
//   {a:"template"}        make the template in Meta if it is not there; gives its status.
//   {a:"send", users:[]}  the post to these ERP users. Only active Admin / Sales Head / Salesman; a party can not get it.
async function teamCall(db: any, body: any, graphUrl: string, token: string, phoneId: string) {
  const meta = async (path: string, init: any = {}) => {
    const r = await fetch(graphUrl + path, { ...init, headers: { Authorization: "Bearer " + token, ...(init.headers || {}) }, signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = j.error || {}; throw Error((path.split("?")[0].split("/").pop() + ": " + (e.code || r.status) + " " + (e.error_user_msg || e.error_data?.details || e.message || "")).slice(0, 300)); }
    return j;
  };
  const asJson = (v: any) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(v) });
  if (body?.a === "template") {
    const info = (await meta("/debug_token?input_token=" + encodeURIComponent(token))).data || {};
    // The WhatsApp account that has our number: from the token, the system user's accounts, or the id Meta's webhook showed in the log.
    let ids: string[] = (info.granular_scopes || []).filter((g: any) => /^whatsapp_business_/.test(g.scope)).flatMap((g: any) => g.target_ids || []), why = "";
    if (!ids.length) {
      try { ids = ((await meta("/" + (info.user_id || "me") + "/assigned_whatsapp_business_accounts?fields=id,name")).data || []).map((x: any) => String(x.id)); }
      catch (e) { why = (e as Error).message; }
    }
    if (/^\d+$/.test(String(body.waba || ""))) ids.unshift(String(body.waba));
    let waba = "";
    for (const id of new Set(ids)) {
      const n = await meta("/" + id + "/phone_numbers?fields=id").catch((e) => { why = e.message; return {}; });
      if ((n.data || []).some((x: any) => String(x.id) === phoneId)) { waba = id; break; }
    }
    if (!waba) return { error: "no_account", tried: ids.length, why, scopes: info.scopes || [] };
    const find = async () => ((await meta("/" + waba + "/message_templates?fields=name,status,category,rejected_reason&name=" + TEAM_TEMPLATE.name)).data || []).find((t: any) => t.name === TEAM_TEMPLATE.name);
    const old = await find();
    if (old) return { template: old };
    const img = new Uint8Array(await (await fetch(POST.image)).arrayBuffer());
    if (img[0] !== 0xff || img[1] !== 0xd8) return { error: "post_photo" };
    const up = await meta("/" + info.app_id + "/uploads?file_name=post.jpg&file_type=image%2Fjpeg&file_length=" + img.length, { method: "POST" });
    const h = await meta("/" + up.id, { method: "POST", headers: { Authorization: "OAuth " + token, file_offset: "0" }, body: img });
    return { made: await meta("/" + waba + "/message_templates", asJson(teamTemplate(h.h))) };
  }
  if (body?.a !== "send" || !Array.isArray(body.users) || !body.users.length || body.users.length > 20) return { error: "bad_request" };
  const u = await db.from("user_profiles").select("id,full_name,role,mobile").eq("active", true).in("id", body.users);
  if (u.error) return { error: u.error.message };
  const sent: any[] = [];
  for (const p of u.data || []) {
    const mobile = mobile10(p.mobile);
    if (!mobile || !DEMO_ROLES.includes(String(p.role || "").trim().toLowerCase())) { sent.push({ id: p.id, ok: false, error: "not allowed" }); continue; }
    try { const r = await meta("/" + phoneId + "/messages", asJson(teamTemplateSend("91" + mobile, p.full_name))); sent.push({ id: p.id, ok: true, wa: r.messages?.[0]?.id, status: r.messages?.[0]?.message_status }); }
    catch (e) { sent.push({ id: p.id, ok: false, error: String((e as Error).message).slice(0, 300) }); }
  }
  return { sent };
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  // Product list for the WhatsApp catalog (Meta Commerce Manager reads it on a schedule). Public: same data as order.html.
  if (req.method === "GET" && url.searchParams.get("feed") === "catalog") {
    const db = serverDb();
    if (!db) return new Response("not configured", { status: 503 });
    const c = await db.rpc("lwb_web_catalog");
    if (c.error || !c.data) { console.error("feed", c.error?.message); return new Response("catalog not available", { status: 503 }); }
    return new Response(feedCsv(c.data), { headers: { "content-type": "text/csv; charset=utf-8", "cache-control": "public, max-age=900" } });
  }
  if (req.method === "GET") {
    const want = Deno.env.get("WA_VERIFY_TOKEN") || "lwb-wa-order";
    if (url.searchParams.get("hub.mode") === "subscribe" && url.searchParams.get("hub.verify_token") === want) {
      return new Response(url.searchParams.get("hub.challenge") || "", { status: 200 });
    }
    return new Response("Forbidden", { status: 403 });
  }
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const raw = await req.text();
  if (raw.length > 200000) return new Response("Too large", { status: 413 });
  const token = Deno.env.get("WA_ACCESS_TOKEN"), phoneId = Deno.env.get("WA_PHONE_NUMBER_ID");
  const graph = Deno.env.get("WA_GRAPH_VERSION") || "v26.0";
  const send = async (to: string, m: any) => {
    const r = await fetch("https://graph.facebook.com/" + graph + "/" + phoneId + "/messages", {
      method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify(apiBody(to, m)),
    });
    if (!r.ok) console.error("WhatsApp send failed", r.status, (await r.text()).slice(0, 300));
    return r.ok;
  };
  const uploadPng = async (bytes: Uint8Array, name: string) => {
    const f = new FormData();
    f.append("messaging_product", "whatsapp");
    f.append("type", "image/png");
    f.append("file", new Blob([bytes], { type: "image/png" }), name);
    const r = await fetch("https://graph.facebook.com/" + graph + "/" + phoneId + "/media", { method: "POST", headers: { Authorization: "Bearer " + token }, body: f });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.id) throw Error("media upload " + r.status + " " + JSON.stringify(j).slice(0, 200));
    return String(j.id);
  };
  // The bill photos (one per brand). null = no photo: the same bill goes as text.
  const billPhotos = async (quotes: any[], cat: any, customer: string) => {
    if (/^(off|0|false|no)$/i.test(Deno.env.get("WA_BILL_PHOTO") || "")) return null;
    try {
      const ids: string[] = [];
      for (const g of quotes) {
        const b = (cat.brands || []).find((x: any) => x.id === g.brand);
        const box = (cat.skus || []).some((x: any) => x.brand === g.brand && /box/i.test(x.unit || ""));
        const svg = billSvg({ date: billDate(Date.now()), customer, brand: b?.name || "", unit: box ? "box" : "case", q: g.q, items: g.items,
          pcs: Object.fromEntries((cat.skus || []).map((x: any) => [x.name, x.pcs])) });
        ids.push(await uploadPng(await svgToPng(svg), "order.png"));
      }
      return ids;
    } catch (e) { console.error("bill photo", String(e).slice(0, 300)); return null; }
  };
  if (url.searchParams.get("page") === "1") {
    const json = (v: any) => new Response(JSON.stringify(v), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
    const pdb = serverDb();
    if (raw.length > 30000 || !pdb || !token || !phoneId) return json({ error: "server" });
    try { return json(await pageCall(pdb, JSON.parse(raw), send, billPhotos)); }
    catch (e) { console.error("order page", String(e).slice(0, 300)); return json({ error: "server" }); }
  }
  if (url.searchParams.get("team") === "1") {
    const tdb = serverDb();
    if (!tdb || !token || !phoneId) return new Response("not configured", { status: 503 });
    const c = await tdb.from("lwb_daily_wa_config").select("webhook_secret").eq("id", 1).maybeSingle();
    if (!sameText(req.headers.get("x-lwb-wa-secret") || "", c.data?.webhook_secret || "")) return new Response("Unauthorized", { status: 401 });
    let out: any;
    try { out = await teamCall(tdb, JSON.parse(raw), "https://graph.facebook.com/" + graph, token, phoneId); }
    catch (e) { out = { error: String((e as Error).message).slice(0, 300) }; }
    return new Response(JSON.stringify(out), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
  }
  const secret = Deno.env.get("WA_APP_SECRET") || "";
  if (!secret) { console.error("WA_APP_SECRET not set: message ignored"); return new Response("ok"); }
  if (!(await validSignature(raw, req.headers.get("x-hub-signature-256") || "", secret))) return new Response("Bad signature", { status: 401 });

  let body: any;
  try { body = JSON.parse(raw); } catch { return new Response("ok"); }
  const db = serverDb();
  if (!token || !phoneId || !db) { console.error("WhatsApp order not configured"); return new Response("ok"); }
  const catalogOn = /^(on|1|true|yes)$/i.test(Deno.env.get("WA_CATALOG") || "");
  const pageOn = !/^(off|0|false|no)$/i.test(Deno.env.get("WA_ORDER_PAGE") || "");

  let catalog: any = null;
  for (const entry of body?.entry || []) {
    for (const change of entry?.changes || []) {
      const v = change?.value || {};
      if (String(v?.metadata?.phone_number_id || "") !== phoneId) continue;   // another number of the account
      // Delivery result of messages we sent (driver trip WhatsApp log; other messages are ignored there).
      for (const st of v.statuses || []) {
        const id = String(st?.id || ""), status = String(st?.status || "");
        if (!id || !status) continue;
        const er = (st.errors || [])[0];
        const msg = er ? ((er.code ? er.code + ": " : "") + (er.error_data?.details || er.title || er.message || "")).slice(0, 280) : null;
        if (status !== "read") console.log("wa status", id, status, msg || "", "account", String(entry?.id || ""));
        try { await db.rpc("lwb_trip_wa_status", { p_wa_id: id, p_status: status, p_error: msg }); } catch { /* not set up */ }
      }
      const names = new Map((v.contacts || []).map((c: any) => [String(c.wa_id), String(c?.profile?.name || "").slice(0, 60)]));
      for (const msg of v.messages || []) {
        const from = String(msg.from || ""), mobile = mobile10(from);
        const input = inputOf(msg);
        if (!mobile || !input) continue;
        // Meta may send the same message again: handle it once.
        const seen = await db.from("lwb_wa_seen").insert({ msg_id: String(msg.id || "").slice(0, 200), mobile });
        if (seen.error) { if (seen.error.code === "23505") continue; console.error("seen", seen.error.message); }

        // ERP staff number: staff menu, never the customer order chat.
        try {
          const who = await db.rpc("lwb_wa_staff_who", { p_mobile: mobile });
          if (who.data?.staff) {
            const sendOtp = async (code: string) => {
              const r = await fetch("https://graph.facebook.com/" + graph + "/" + phoneId + "/messages", {
                method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
                body: JSON.stringify({ messaging_product: "whatsapp", to: from, type: "template", template: {
                  name: Deno.env.get("WA_OTP_TEMPLATE_NAME") || "lwb_login_otp",
                  language: { code: Deno.env.get("WA_OTP_TEMPLATE_LANG") || "en_US" },
                  components: [{ type: "body", parameters: [{ type: "text", text: code }] },
                    { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] }] } }),
              });
              if (!r.ok) console.error("staff code send failed", r.status, (await r.text()).slice(0, 300));
              return r.ok;
            };
            const replies = await staffTurn(db, mobile, who.data, input, sendOtp, uploadPng);
            for (const m of replies) await send(from, m);
            continue;
          }
          if (who.data?.many) {
            await send(from, { type: "text", body: "This number is on more than one ERP user. Please ask Admin to fix the Login Mobile." });
            continue;
          }
        } catch (e) {
          console.error("staff menu failed", String(e).slice(0, 300));
          await send(from, { type: "text", body: "Something went wrong. Please send \"Hi\" again after some time." });
          continue;
        }

        let lang = "en";
        try {
          if (!catalog) {
            const c = await db.rpc("lwb_web_catalog");
            catalog = c.data || { brands: [], skus: [] };
          }
          const who = await db.rpc("lwb_wa_party", { p_mobile: mobile });
          const party = who.data && who.data.count === 1 ? { name: who.data.name } : null;
          const isNew = who.data?.count === 0;
          const cust = isNew ? await customerOf(db, mobile) : null;
          const ctx: any = { catalog, party, profileName: cust?.name || names.get(from) || "", catalogOn, pageOn, needDetails: pageOn && isNew && !cust };
          const sess = await db.from("lwb_wa_sessions").select("state,updated_at").eq("mobile", mobile).maybeSingle();
          // 5 minutes without a message closes the chat (wake in logic.js).
          const woke: any = wake(sess.data?.state, input, sess.data ? Date.now() - Date.parse(sess.data.updated_at) : 0);
          const state = cust ? { ...woke.state, shop: cust.firm, city: cust.area || "" } : woke.state;
          lang = state.lang || "en";

          const r: any = step(state, woke.input, ctx);
          let replies = r.replies;
          let next = r.state;
          if (r.quote) {
            // Its bill with its own rate and the weight first (lwb_web_order_grade_rate_setup.sql, lwb_wa_order_page_setup.sql).
            const quotes = await quoteCart(db, mobile, next);
            if (quotes) replies = [...replies, ...billMsgs(ctx, next, quotes, await billPhotos(quotes, catalog, billName(mobile, party?.name, next.shop)))];
            else if (!party && !next.shop) { next.stage = "shop"; replies = [...replies, { type: "text", body: tr(lang, "askShop") }]; }
            else r.submit = { shop: next.shop, city: next.city };   // quote not set up: send the order as before
          }
          if (r.submit) {
            // One order per brand (a catalog cart can hold more than one brand).
            const done: any[] = [], bad: string[] = [], badBrands: string[] = [];
            const note = typeof next.note === "string" ? "WhatsApp catalog order" + (next.note ? ": " + next.note : "") : "WhatsApp order";
            for (const g of orderGroups(next)) {
              const p = {
                mobile, name: (party?.name || ctx.profileName || r.submit.shop || "WhatsApp customer").slice(0, 60),
                shop: r.submit.shop || party?.name || "", city: r.submit.city || "", brand: g.brand,
                items: g.items, note: note.slice(0, 300),
              };
              const res = await db.rpc("lwb_web_order_intake", { p, p_channel: "WHATSAPP" });
              if (res.error) { bad.push(String(res.error.message || "").slice(0, 200)); badBrands.push(g.brand); }
              else done.push({ ...g, ref: res.data?.ref || "" });
            }
            replies = [];
            if (done.length) replies.push({ type: "text", body: doneText(ctx, next, done) });
            if (bad.length) replies.push({ type: "text", body: tr(next.lang, "failed", { e: bad.join("; ") }) });
            if (!bad.length) next = { ...fresh(), shop: next.shop, city: next.city, lang: next.lang };   // remember the shop for next time
            else if (done.length) next = { ...next, cart: next.cart.filter((c: any) => badBrands.includes(c.brand || next.brand)) };   // keep only what did not go
          }
          await db.from("lwb_wa_sessions").upsert({ mobile, state: next, updated_at: new Date().toISOString() });
          for (const reply of replies) {
            let m = reply;
            if (m.type === "page") {
              const t = await db.rpc("lwb_wa_link_new", { p_mobile: mobile });
              if (t.error) console.error("page link", t.error.message);
              m = t.data ? { ...m, type: "cta", url: pageLink(t.data) } : m;
            }
            const ok = m.type !== "page" && await send(from, m);
            // Catalog not linked to this number yet, no page link, or Meta refused the message: fall back to the list chat.
            if (!ok && ["catalog", "cta", "page"].includes(m.type)) {
              const st2 = { ...next, stage: "idle" };
              const fb = mainMenu({ ...ctx, catalogOn: false, pageOn: false }, st2);
              for (const f of fb) await send(from, f);
              await db.from("lwb_wa_sessions").upsert({ mobile, state: st2, updated_at: new Date().toISOString() });
              break;
            }
          }
        } catch (e) {
          console.error("order chat failed", String(e).slice(0, 300));
          await send(from, { type: "text", body: tr(lang, "error") });
        }
      }
    }
  }
  return new Response("ok");
});
