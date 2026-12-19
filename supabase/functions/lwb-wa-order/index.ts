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
 * Landing Rate (16 Dec 2026, lwb_wa_staff_landing_setup.sql + landing.js): Admin / Sales Head get today's landing,
 * base rate and margin as a photo card (same formula as rates.html); if the photo fails the same rates go as text.
 */
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { step, fresh, inputOf, apiBody, doneText, orderGroups, mainMenu, tr, billMsgs } from "./logic.js";
import { feedCsv } from "./feed.js";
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
  const secret = Deno.env.get("WA_APP_SECRET") || "";
  if (!secret) { console.error("WA_APP_SECRET not set: message ignored"); return new Response("ok"); }
  if (!(await validSignature(raw, req.headers.get("x-hub-signature-256") || "", secret))) return new Response("Bad signature", { status: 401 });

  let body: any;
  try { body = JSON.parse(raw); } catch { return new Response("ok"); }
  const token = Deno.env.get("WA_ACCESS_TOKEN"), phoneId = Deno.env.get("WA_PHONE_NUMBER_ID");
  const db = serverDb();
  if (!token || !phoneId || !db) { console.error("WhatsApp order not configured"); return new Response("ok"); }
  const catalogOn = /^(on|1|true|yes)$/i.test(Deno.env.get("WA_CATALOG") || "");
  const graph = Deno.env.get("WA_GRAPH_VERSION") || "v26.0";

  const send = async (to: string, m: any) => {
    const r = await fetch("https://graph.facebook.com/" + graph + "/" + phoneId + "/messages", {
      method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify(apiBody(to, m)),
    });
    if (!r.ok) console.error("WhatsApp send failed", r.status, (await r.text()).slice(0, 300));
    return r.ok;
  };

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
          const ctx: any = { catalog, party, profileName: names.get(from) || "", catalogOn };
          const sess = await db.from("lwb_wa_sessions").select("state,updated_at").eq("mobile", mobile).maybeSingle();
          let state = sess.data?.state || fresh();
          // Old session: start again, but keep the chosen language.
          if (sess.data && Date.now() - Date.parse(sess.data.updated_at) > SESSION_HOURS * 3600e3) state = { ...fresh(), lang: state.lang || "" };
          lang = state.lang || "en";

          const r: any = step(state, input, ctx);
          let replies = r.replies;
          let next = r.state;
          if (r.quote) {
            // Known party: its bill with its own grade rate and the weight first (lwb_web_order_grade_rate_setup.sql).
            const quotes: any[] = [];
            let qok = true;
            for (const g of orderGroups(next)) {
              const q = await db.rpc("lwb_wa_order_quote", { p_mobile: mobile, p_items: g.items });
              if (q.error) { console.error("quote", q.error.message); qok = false; break; }
              quotes.push({ ...g, q: q.data });
            }
            if (qok) replies = [...replies, ...billMsgs(ctx, next, quotes)];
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
          for (const m of replies) {
            const ok = await send(from, m);
            // Catalog not linked to this number yet (or Meta refused it): fall back to the list chat.
            if (!ok && m.type === "catalog") {
              const st2 = { ...next, stage: "idle" };
              const fb = mainMenu({ ...ctx, catalogOn: false }, st2);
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
