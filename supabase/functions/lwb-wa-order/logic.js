// WhatsApp order chat (Mohit, 21 Nov 2026): pure steps, no network / database here, so it is tested
// with node (tests/whatsapp-order). index.ts reads the message, keeps the state per mobile and sends the replies.
//
// 17 Dec 2026 (Mohit): chat starts in English; English / हिंदी / ગુજરાતી buttons change it (kept per mobile).
// When the WhatsApp catalog is on (ctx.catalogOn), "Hi" sends WhatsApp's own catalog: the customer adds
// cases with +, sends the cart, and the cart comes back here as {kind:'order'}. Brands that are not in the
// catalog (Rajnigandha: tobacco is not allowed in WhatsApp shopping) keep the list chat: type the brand name.
//
// 17 Dec 2026 (Mohit): a known party (its number is in Party Master) first gets its bill with its own grade
// rate and the order weight (step returns quote:true; index.ts asks lwb_wa_order_quote and calls billMsgs),
// then "Confirm order" sends it. A new number sees the weight in the cart and is asked for the shop, as before.
//
// 26 Dec 2026 (Mohit): with ctx.pageOn, "Hi" gives one button that opens the order page with all products
// (page.js, wa-order.html). The page's cart comes back as a bill in this chat; a new number gets the bill too
// (grade C rate) and is asked for the shop name after Confirm order. Rajnigandha keeps the list chat.
//
// step(state, input, ctx) -> {state, replies:[msg...], submit?:{shop, city}, quote?:true}
//   state  : {stage, brand, cat, page, sku, cart:[{sku,qty,brand?}], shop, city, lang}
//   input  : {kind:'text', text} | {kind:'pick', id} | {kind:'order', items:[{id, qty}], note}
//   ctx    : {catalog:{brands:[{id,name}], skus:[{name,brand,category,pcs,unit,kg}]}, party:{name}|null, profileName, catalogOn, pageOn}
//   msg    : {type:'text', body} | {type:'buttons', body, buttons:[{id,title}]}
//            | {type:'list', body, button, sections:[{title, rows:[{id,title,description}]}]}
//            | {type:'catalog', body, footer}
//            | {type:'page', body, footer, button}  index.ts makes the link and sends it as {type:'cta', url}
// WhatsApp limits: list = max 10 rows in all, row title 24, row description 72, section title 24,
// list button 20, reply buttons max 3 with title 20, footer 60.
import { catalogBrandIds, cartIndex } from "./feed.js";
import { pageBrandIds } from "./page.js";

export const MAX_ROWS = 10;
export const LANGS = ["en", "hi", "gu"];
const PHONE = "92743 82694";

const S = {
  hello: { en: "Hello", hi: "नमस्ते", gu: "નમસ્તે" },
  welcome: { en: "Welcome to Luxury Wrist Brand.", hi: "Luxury Wrist Brand में आपका स्वागत है।", gu: "Luxury Wrist Brand માં આપનું સ્વાગત છે." },
  closed: { en: "Online orders are closed right now. Please call " + PHONE + ".", hi: "अभी ऑनलाइन ऑर्डर बंद है। कृपया " + PHONE + " पर कॉल करें।", gu: "હાલ ઓનલાઇન ઓર્ડર બંધ છે. કૃપા કરી " + PHONE + " પર કૉલ કરો." },
  whichBrand: { en: "Which brand do you want to order?", hi: "कौन से ब्रांड का ऑर्डर देना है?", gu: "કઈ બ્રાન્ડનો ઓર્ડર આપવો છે?" },
  brandBtn: { en: "Choose brand", hi: "ब्रांड चुनें", gu: "બ્રાન્ડ પસંદ કરો" },
  brands: { en: "Brands", hi: "ब्रांड", gu: "બ્રાન્ડ" },
  noProducts: { en: "{b}: no product is online right now.", hi: "{b} का कोई प्रोडक्ट अभी ऑनलाइन नहीं है।", gu: "{b} ની કોઈ પ્રોડક્ટ હાલ ઓનલાઇન નથી." },
  pickCat: { en: "{b}: choose a category 👇", hi: "{b}: कैटेगरी चुनें 👇", gu: "{b}: કેટેગરી પસંદ કરો 👇" },
  catBtn: { en: "Category", hi: "कैटेगरी", gu: "કેટેગરી" },
  nProducts: { en: "{n} products", hi: "{n} प्रोडक्ट", gu: "{n} પ્રોડક્ટ" },
  moreCats: { en: "More categories ▶", hi: "और कैटेगरी ▶", gu: "વધુ કેટેગરી ▶" },
  moreCatsD: { en: "See the other categories", hi: "बाकी कैटेगरी देखें", gu: "બાકીની કેટેગરી જુઓ" },
  moreProds: { en: "More products ▶", hi: "और प्रोडक्ट ▶", gu: "વધુ પ્રોડક્ટ ▶" },
  moreProdsD: { en: "See the next products", hi: "अगले प्रोडक्ट देखें", gu: "આગળની પ્રોડક્ટ જુઓ" },
  pickProduct: { en: "{t}: choose a product 👇", hi: "{t}: प्रोडक्ट चुनें 👇", gu: "{t}: પ્રોડક્ટ પસંદ કરો 👇" },
  productBtn: { en: "Products", hi: "प्रोडक्ट", gu: "પ્રોડક્ટ" },
  perCase: { en: "{n} pcs / {u}", hi: "{n} pcs / {u}", gu: "{n} pcs / {u}" },
  yourOrder: { en: "🛒 Your order ({b})", hi: "🛒 आपका ऑर्डर ({b})", gu: "🛒 તમારો ઓર્ડર ({b})" },
  total: { en: "Total", hi: "कुल", gu: "કુલ" },
  bMore: { en: "➕ More products", hi: "➕ और प्रोडक्ट", gu: "➕ વધુ પ્રોડક્ટ" },
  bSend: { en: "✅ Send order", hi: "✅ ऑर्डर भेजो", gu: "✅ ઓર્ડર મોકલો" },
  bCancel: { en: "❌ Cancel", hi: "❌ रद्द करें", gu: "❌ રદ કરો" },
  cancelled: { en: "OK, the order is cancelled. Type \"Order\" to start a new one.", hi: "ठीक है, ऑर्डर रद्द कर दिया। नया ऑर्डर देने के लिए \"Order\" लिखें।", gu: "બરાબર, ઓર્ડર રદ કર્યો. નવો ઓર્ડર આપવા \"Order\" લખો." },
  pending: { en: "Your last order is still open:", hi: "आपका पिछला ऑर्डर अभी बाकी है:", gu: "તમારો છેલ્લો ઓર્ડર હજી બાકી છે:" },
  noBrand: { en: "This brand is not available now.", hi: "ये ब्रांड अभी नहीं है।", gu: "આ બ્રાન્ડ હાલ નથી." },
  oneBrand: { en: "One brand per order. Send or cancel this order first, then order {b}.", hi: "एक ऑर्डर में एक ही ब्रांड। पहले ये ऑर्डर भेजें या रद्द करें, फिर {b} का ऑर्डर दें।", gu: "એક ઓર્ડરમાં એક જ બ્રાન્ડ. પહેલા આ ઓર્ડર મોકલો કે રદ કરો, પછી {b} નો ઓર્ડર આપો." },
  howMany: { en: "{s}: how many {u}? Type a number", hi: "{s}: कितने {u}? नंबर लिखें", gu: "{s}: કેટલા {u}? નંબર લખો" },
  had: { en: " (now {n}, type 0 to remove)", hi: " (अभी {n}, 0 लिखें तो हट जाएगा)", gu: " (હાલ {n}, 0 લખો તો નીકળી જશે)" },
  stop: { en: ".", hi: "।", gu: "." },
  nothing: { en: "No product chosen yet.", hi: "अभी कोई प्रोडक्ट नहीं चुना।", gu: "હજી કોઈ પ્રોડક્ટ પસંદ નથી કરી." },
  askShop: { en: "Last step: type your shop name and area.\nFor example: Jay Ambe Store, Varachha Surat", hi: "आखिरी कदम: अपनी दुकान का नाम और एरिया लिखें।\nजैसे: Jay Ambe Store, Varachha Surat", gu: "છેલ્લું પગલું: તમારી દુકાનનું નામ અને વિસ્તાર લખો.\nજેમ કે: Jay Ambe Store, Varachha Surat" },
  onlyNumber: { en: "Type only the number of {u}, for example 10.", hi: "सिर्फ़ {u} का नंबर लिखें, जैसे 10।", gu: "ફક્ત {u} નો નંબર લખો, જેમ કે 10." },
  shopAgain: { en: "Type your shop name and area, for example: Jay Ambe Store, Varachha Surat", hi: "दुकान का नाम और एरिया लिखें, जैसे: Jay Ambe Store, Varachha Surat", gu: "દુકાનનું નામ અને વિસ્તાર લખો, જેમ કે: Jay Ambe Store, Varachha Surat" },
  notGot: { en: "Sorry, I did not get that. Choose below 👇", hi: "समझ नहीं आया। नीचे से चुनें 👇", gu: "સમજાયું નહીં. નીચેથી પસંદ કરો 👇" },
  done: { en: "✅ Order received: {ref}", hi: "✅ ऑर्डर मिल गया: {ref}", gu: "✅ ઓર્ડર મળી ગયો: {ref}" },
  doneLine: { en: "{b} · {n} {u} · {k} products", hi: "{b} · {n} {u} · {k} प्रोडक्ट", gu: "{b} · {n} {u} · {k} પ્રોડક્ટ" },
  doneEnd: { en: "Our team will confirm the rate and delivery. Thank you 🙏", hi: "हमारी टीम रेट और डिलीवरी कन्फ़र्म करेगी। धन्यवाद 🙏", gu: "અમારી ટીમ રેટ અને ડિલિવરી કન્ફર્મ કરશે. આભાર 🙏" },
  failed: { en: "The order did not go: {e}\nPlease call " + PHONE + ".", hi: "ऑर्डर नहीं गया: {e}\nकृपया " + PHONE + " पर कॉल करें।", gu: "ઓર્ડર ગયો નહીં: {e}\nકૃપા કરી " + PHONE + " પર કૉલ કરો." },
  error: { en: "Something went wrong. Please write again after a while or call " + PHONE + ".", hi: "अभी कुछ गड़बड़ है। कृपया थोड़ी देर बाद फिर लिखें या " + PHONE + " पर कॉल करें।", gu: "હાલ કંઈક ગડબડ છે. થોડી વાર પછી ફરી લખો અથવા " + PHONE + " પર કૉલ કરો." },
  langSet: { en: "OK, I will write in English.", hi: "ठीक है, अब हिंदी में लिखेंगे।", gu: "બરાબર, હવે ગુજરાતીમાં લખીશું." },
  catalog: { en: "Tap the button below to see all products. Add cases with +, then send the cart 🛒\nPrice shown is about MRP × pieces; your bill has your own rate.",
    hi: "नीचे बटन दबाकर सारे प्रोडक्ट देखें। + से केस डालें, फिर कार्ट भेजें 🛒\nदिखाया दाम लगभग MRP × पीस है; बिल में आपका अपना रेट लगेगा।",
    gu: "નીચે બટન દબાવી બધી પ્રોડક્ટ જુઓ. + થી કેસ ઉમેરો, પછી કાર્ટ મોકલો 🛒\nબતાવેલો ભાવ અંદાજે MRP × પીસ છે; બિલમાં તમારો પોતાનો રેટ લાગશે." },
  page: { en: "Tap the button to see all products on one page with your rate. Fill the cases and send the order 🛒",
    hi: "नीचे बटन दबाएँ: सारे प्रोडक्ट आपके रेट के साथ एक ही पेज पर हैं। केस भरें और ऑर्डर भेजें 🛒",
    gu: "નીચે બટન દબાવો: બધી પ્રોડક્ટ તમારા રેટ સાથે એક જ પેજ પર છે. કેસ ભરો અને ઓર્ડર મોકલો 🛒" },
  pageAgain: { en: "Tap the button to change the cases 👇", hi: "केस बदलने के लिए नीचे बटन दबाएँ 👇", gu: "કેસ બદલવા નીચે બટન દબાવો 👇" },
  needDetails: { en: "Before the first order we need your firm name, name and location or address. Tap the button, fill them at the top and send the order again 👇",
    hi: "पहले ऑर्डर से पहले आपकी फर्म का नाम, आपका नाम और लोकेशन या पता चाहिए। नीचे बटन दबाएँ, सबसे ऊपर भरें और ऑर्डर फिर भेजें 👇",
    gu: "પહેલા ઓર્ડર પહેલાં તમારી ફર્મનું નામ, તમારું નામ અને લોકેશન અથવા સરનામું જોઈએ. નીચે બટન દબાવો, સૌથી ઉપર ભરો અને ઓર્ડર ફરી મોકલો 👇" },
  pageBtn: { en: "Open order page", hi: "ऑर्डर पेज खोलें", gu: "ઓર્ડર પેજ ખોલો" },
  pageFoot: { en: "हिंदी / ગુજરાતી: type Language", hi: "भाषा बदलने के लिए Language लिखें", gu: "ભાષા બદલવા Language લખો" },
  billEndNew: { en: "Today's rate. GST and scheme as per the bill.", hi: "आज का रेट। GST और स्कीम बिल के हिसाब से।", gu: "આજનો રેટ. GST અને સ્કીમ બિલ મુજબ." },
  footer: { en: "To change language, type Language", hi: "भाषा बदलने के लिए Language लिखें", gu: "ભાષા બદલવા Language લખો" },
  other: { en: "To order {b}, type \"{b}\".", hi: "{b} का ऑर्डर देना हो तो \"{b}\" लिखें।", gu: "{b} નો ઓર્ડર આપવો હોય તો \"{b}\" લખો." },
  gone: { en: "{n} product(s) in your cart are not available now, so I left them out.", hi: "कार्ट के {n} प्रोडक्ट अभी नहीं मिलते, उन्हें छोड़ दिया।", gu: "કાર્ટની {n} પ્રોડક્ટ હાલ મળતી નથી, એ છોડી દીધી." },
  noneLeft: { en: "None of the products in your cart is available now. Please call " + PHONE + ".", hi: "कार्ट का कोई प्रोडक्ट अभी नहीं मिलता। कृपया " + PHONE + " पर कॉल करें।", gu: "કાર્ટની કોઈ પ્રોડક્ટ હાલ મળતી નથી. કૃપા કરી " + PHONE + " પર કૉલ કરો." },
  weight: { en: "⚖️ Weight: {kg} kg ({t} ton)", hi: "⚖️ वज़न: {kg} kg ({t} टन)", gu: "⚖️ વજન: {kg} kg ({t} ટન)" },
  bill: { en: "🧾 Your order with your rate ({b})", hi: "🧾 आपके रेट से आपका ऑर्डर ({b})", gu: "🧾 તમારા રેટ સાથે તમારો ઓર્ડર ({b})" },
  billLine: { en: "• {s}\n   {n} {u} × ₹{r} = ₹{a}", hi: "• {s}\n   {n} {u} × ₹{r} = ₹{a}", gu: "• {s}\n   {n} {u} × ₹{r} = ₹{a}" },
  billNoRate: { en: "• {s}\n   {n} {u} (rate on the bill)", hi: "• {s}\n   {n} {u} (रेट बिल में)", gu: "• {s}\n   {n} {u} (રેટ બિલમાં)" },
  amount: { en: "💰 Amount: ₹{a}", hi: "💰 रकम: ₹{a}", gu: "💰 રકમ: ₹{a}" },
  moreKg: { en: "💡 Order {kg} kg more to get a better rate.", hi: "💡 {kg} kg और मँगाएँ तो रेट और अच्छा मिलेगा।", gu: "💡 {kg} kg વધુ મંગાવો તો રેટ વધુ સારો મળશે." },
  morePal: { en: "💡 Order {p} pallet more to get a better rate.", hi: "💡 {p} पैलेट और मँगाएँ तो रेट और अच्छा मिलेगा।", gu: "💡 {p} પૅલેટ વધુ મંગાવો તો રેટ વધુ સારો મળશે." },
  billEnd: { en: "Rate as per your account today. GST and scheme as per the bill.", hi: "रेट आज के आपके खाते के हिसाब से है। GST और स्कीम बिल के हिसाब से।", gu: "રેટ આજના તમારા ખાતા મુજબ છે. GST અને સ્કીમ બિલ મુજબ." },
  someOnCall: { en: "Rate on call: our team will tell you the rate of those products.", hi: "On call: उन प्रोडक्ट का रेट हमारी टीम बताएगी।", gu: "On call: તે પ્રોડક્ટનો રેટ અમારી ટીમ જણાવશે." },
  confirmQ: { en: "Shall I place this order?", hi: "ये ऑर्डर भेज दें?", gu: "આ ઓર્ડર મોકલી દઈએ?" },
  bOk: { en: "✅ Confirm order", hi: "✅ ऑर्डर पक्का करें", gu: "✅ ઓર્ડર પાકો કરો" },
  bChange: { en: "✏️ Change", hi: "✏️ बदलें", gu: "✏️ બદલો" },
  doneEndRate: { en: "Rate as shown above. Our team will confirm the delivery. Thank you 🙏", hi: "रेट ऊपर दिखाए हिसाब से। हमारी टीम डिलीवरी कन्फ़र्म करेगी। धन्यवाद 🙏", gu: "રેટ ઉપર બતાવ્યા મુજબ. અમારી ટીમ ડિલિવરી કન્ફર્મ કરશે. આભાર 🙏" },
  case1: { en: "case", hi: "केस", gu: "કેસ" }, caseN: { en: "cases", hi: "केस", gu: "કેસ" },
  box1: { en: "box", hi: "बॉक्स", gu: "બોક્સ" }, boxN: { en: "boxes", hi: "बॉक्स", gu: "બોક્સ" },
};
const L = (st) => (LANGS.includes(st && st.lang) ? st.lang : "en");
export function tr(lang, k, vars) {
  const e = S[k] || {}; let t = e[LANGS.includes(lang) ? lang : "en"] || e.en || k;
  for (const [a, b] of Object.entries(vars || {})) t = t.split("{" + a + "}").join(String(b));
  return t;
}
// Language chooser: always in all three, so anyone can read it.
export function langMenu(lead) {
  return { type: "buttons", body: (lead ? lead + "\n\n" : "") + "Choose your language 👇\nअपनी भाषा चुनें · તમારી ભાષા પસંદ કરો",
    buttons: [{ id: "l:en", title: "English" }, { id: "l:hi", title: "हिंदी" }, { id: "l:gu", title: "ગુજરાતી" }] };
}

const keep = (st) => ({ ...fresh(), shop: st.shop || "", city: st.city || "", lang: st.lang || "" });
export const fresh = () => ({ stage: "idle", brand: "", cat: "", page: 0, sku: "", cart: [], shop: "", city: "", lang: "" });
const cut = (s, n) => { s = String(s || ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const norm = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const START = /^(hi+|hello|hey|hii|order|order karen|order karein|order करें|ऑर्डर|ऑर्डर करें|menu|start|namaste|नमस्ते|jai shree krishna|kem cho|કેમ છો|નમસ્તે|ઓર્ડર)\b/i;
// The whole message is a greeting ("Hi", "Hello 🙏"): starts again at any step, also when a number or a shop name was asked.
const GREET = /^(hi+|hello|hey|order|menu|start|namaste|नमस्ते|ऑर्डर|નમસ્તે|ઓર્ડર|kem cho|કેમ છો)[\s\p{P}\p{S}]*$/iu;
const CANCEL = /^(cancel|stop|रद्द|रद्द करें|band|बंद|રદ|બંધ)\b/i;
const YES = /^(yes|ok|okay|confirm|done|haa?n?|ha|हाँ|हां|हा|ठीक है|પાકો|હા)$/i;
const LANGNAME = { english: "en", hindi: "hi", "हिंदी": "hi", "हिन्दी": "hi", gujarati: "gu", "ગુજરાતી": "gu" };
const LANGWORD = /^(language|lang|bhasha|bhasa|भाषा|ભાષા)$/i;

function brandSkus(ctx, brand) { return (ctx.catalog.skus || []).filter((s) => s.brand === brand); }
function brandName(ctx, id) { return ((ctx.catalog.brands || []).find((b) => b.id === id) || {}).name || ""; }
function cats(list) { return [...new Set(list.map((s) => s.category || "Other"))]; }
function skuOf(ctx, name) { return (ctx.catalog.skus || []).find((s) => s.name === name) || null; }
const isBox = (s) => /box/i.test((s && s.unit) || "");
function unitWord(lang, sku, n) { return tr(lang, (isBox(sku) ? "box" : "case") + (n === 1 ? "1" : "N")); }
const brandOf = (st, c) => c.brand || st.brand;

export function hello(ctx, lang) {
  const who = ctx.party && ctx.party.name ? ctx.party.name : ctx.profileName || "";
  return tr(lang, "hello") + (who ? " " + who : "") + " 🙏";
}

// Brands ordered on the order page (empty when the page is off).
const onPage = (ctx) => (ctx.pageOn ? pageBrandIds(ctx.catalog) : []);
function pageMsg(ctx, lang, lead, key) {
  return { type: "page", body: (lead ? lead + "\n\n" : "") + tr(lang, key || "page"), footer: tr(lang, "pageFoot"), button: tr(lang, "pageBtn") };
}
// A bill with rates before the order goes: a known party, and anyone ordering a brand of the order page.
const getsBill = (ctx, st) => !!ctx.party || (st.cart || []).some((c) => onPage(ctx).includes(brandOf(st, c)));

function brandMenu(ctx, lang, lead) {
  const brands = (ctx.catalog.brands || []).slice(0, MAX_ROWS);
  if (!brands.length) return { type: "text", body: tr(lang, "closed") };
  return {
    type: "list", body: (lead ? lead + "\n" : "") + tr(lang, "whichBrand"), button: tr(lang, "brandBtn"),
    sections: [{ title: tr(lang, "brands"), rows: brands.map((b) => {
      const some = brandSkus(ctx, b.id).slice(0, 4).map((s) => s.name).join(", ");
      return { id: "b:" + b.id, title: cut(b.name, 24), description: cut(some, 72) };
    }) }],
  };
}

// Products of the brand: one list when they fit, else categories first (pages of 9 + "More"), then pages of 9 + "More".
function productMenu(ctx, st) {
  const lang = L(st);
  const all = brandSkus(ctx, st.brand);
  const bn = brandName(ctx, st.brand);
  if (!all.length) return { type: "text", body: tr(lang, "noProducts", { b: bn }) };
  const cs = cats(all);
  if (all.length > MAX_ROWS && cs.length > 1 && !st.cat) {
    const per = cs.length > MAX_ROWS ? MAX_ROWS - 1 : MAX_ROWS;
    const page = Math.max(0, Math.min(st.page || 0, Math.ceil(cs.length / per) - 1));
    const rows = cs.slice(page * per, page * per + per).map((c, j) => ({ id: "c:" + (page * per + j), title: cut(c, 24),
      description: cut(tr(lang, "nProducts", { n: all.filter((s) => (s.category || "Other") === c).length }), 72) }));
    if (cs.length > per * (page + 1)) rows.push({ id: "cp:" + (page + 1), title: tr(lang, "moreCats"), description: tr(lang, "moreCatsD") });
    return { type: "list", body: tr(lang, "pickCat", { b: bn }), button: tr(lang, "catBtn"), sections: [{ title: tr(lang, "catBtn"), rows }] };
  }
  const list = st.cat ? all.filter((s) => (s.category || "Other") === st.cat) : all;
  const per = list.length > MAX_ROWS ? MAX_ROWS - 1 : MAX_ROWS;
  const page = Math.max(0, Math.min(st.page || 0, Math.ceil(list.length / per) - 1));
  const rows = list.slice(page * per, page * per + per).map((s) => {
    const inCart = (st.cart || []).find((c) => c.sku === s.name);
    return { id: "p:" + s.name, title: cut(s.name, 24),
      description: cut([s.name.length > 24 ? s.name : "", s.pcs ? tr(lang, "perCase", { n: s.pcs, u: unitWord(lang, s, 1) }) : "",
        inCart ? "🛒 " + inCart.qty + " " + unitWord(lang, s, inCart.qty) : ""].filter(Boolean).join(" · "), 72) };
  });
  if (list.length > per * (page + 1)) rows.push({ id: "pg:" + (page + 1), title: tr(lang, "moreProds"), description: tr(lang, "moreProdsD") });
  return { type: "list", body: tr(lang, "pickProduct", { t: bn + (st.cat ? " · " + st.cat : "") }), button: tr(lang, "productBtn"),
    sections: [{ title: cut(st.cat || bn, 24), rows }] };
}

function totalLine(ctx, lang, items) {
  const n = items.reduce((a, c) => a + c.qty, 0);
  const box = items.length && items.every((c) => isBox(skuOf(ctx, c.sku)));
  return { n, u: tr(lang, (box ? "box" : "case") + (n === 1 ? "1" : "N")) };
}
export function cartText(ctx, st) {
  const lang = L(st);
  const brands = [...new Set(st.cart.map((c) => brandOf(st, c)))];
  const t = totalLine(ctx, lang, st.cart);
  return tr(lang, "yourOrder", { b: brands.map((b) => brandName(ctx, b)).join(", ") }) + "\n" +
    st.cart.map((c) => "• " + c.sku + " — " + c.qty + " " + unitWord(lang, skuOf(ctx, c.sku), c.qty)).join("\n") +
    "\n" + tr(lang, "total") + ": " + t.n + " " + t.u + weightLine(ctx, lang, st.cart);
}
// Indian grouping: 12,34,567.
export const inr = (n) => {
  const v = Math.round(Number(n) * 100) / 100, neg = v < 0;
  let [a, b] = Math.abs(v).toFixed(2).split(".");
  a = a.length > 3 ? a.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + a.slice(-3) : a;
  return (neg ? "-" : "") + a + (b === "00" ? "" : "." + b);
};
const tonOf = (kg) => (Math.round(Number(kg) / 100) / 10).toFixed(1);
// Cases × each product's weight (SKU master), the same sum as New PO. Empty when a product has no weight.
function weightLine(ctx, lang, items) {
  let kg = 0;
  for (const c of items || []) {
    const w = Number((skuOf(ctx, c.sku) || {}).kg);
    if (!(w > 0)) return "";
    kg += c.qty * w;
  }
  return kg > 0 ? "\n" + tr(lang, "weight", { kg: inr(Math.round(kg)), t: tonOf(kg) }) : "";
}

// The bill a known party sees before it confirms. quotes = [{brand, items, q}] where q is lwb_wa_order_quote.
export function billMsgs(ctx, st, quotes, photos) {
  const lang = L(st);
  const buttons = [{ id: "a:ok", title: tr(lang, "bOk") }, { id: "a:more", title: tr(lang, "bChange") }, { id: "a:cancel", title: tr(lang, "bCancel") }];
  // The bill as a photo per brand (bill-image.js), then a short message with the total and the buttons.
  if (photos && photos.length === quotes.length && photos.length) {
    const sum = quotes.map(({ brand, items, q }) => {
      const t = totalLine(ctx, lang, items), out = ["*" + brandName(ctx, brand) + "* · " + t.n + " " + t.u];
      if (q && q.amount != null) out.push(tr(lang, "amount", { a: inr(q.amount) }));
      if (q && Array.isArray(q.lines) && q.lines.some((l) => l.rate == null)) out.push(tr(lang, "someOnCall"));
      if (q && q.more && Number(q.more.kg) > 0) out.push(tr(lang, "moreKg", { kg: inr(q.more.kg) }));
      else if (q && q.more && Number(q.more.pallets) > 0) out.push(tr(lang, "morePal", { p: q.more.pallets }));
      return out.join("\n");
    });
    return [...photos.map((id) => ({ type: "image", media_id: id })),
      { type: "buttons", body: sum.join("\n\n") + "\n\n" + tr(lang, ctx.party ? "billEnd" : "billEndNew") + "\n\n" + tr(lang, "confirmQ"), buttons }];
  }
  const parts = quotes.map(({ brand, items, q }) => {
    const lines = (q && Array.isArray(q.lines) && q.lines.length ? q.lines : items.map((c) => ({ sku: c.sku, qty: c.qty })));
    const t = totalLine(ctx, lang, items);
    const out = [tr(lang, "bill", { b: brandName(ctx, brand) })];
    for (const l of lines) {
      const sku = skuOf(ctx, l.sku), u = unitWord(lang, sku, Number(l.qty));
      out.push(l.rate != null ? tr(lang, "billLine", { s: l.sku, n: l.qty, u, r: inr(l.rate), a: inr(l.amount) })
        : tr(lang, "billNoRate", { s: l.sku, n: l.qty, u }));
    }
    out.push(tr(lang, "total") + ": " + t.n + " " + t.u);
    if (q && q.amount != null) out.push(tr(lang, "amount", { a: inr(q.amount) }));
    if (q && Number(q.kg) > 0) out.push(tr(lang, "weight", { kg: inr(Math.round(Number(q.kg))), t: tonOf(q.kg) }));
    else { const w = weightLine(ctx, lang, items); if (w) out.push(w.trim()); }
    if (q && q.more && Number(q.more.kg) > 0) out.push(tr(lang, "moreKg", { kg: inr(q.more.kg) }));
    else if (q && q.more && Number(q.more.pallets) > 0) out.push(tr(lang, "morePal", { p: q.more.pallets }));
    return out.join("\n");
  });
  const body = parts.join("\n\n") + "\n\n" + tr(lang, ctx.party ? "billEnd" : "billEndNew");
  // A long bill does not fit in a button message (1024): send it as text, then the buttons.
  if (body.length + tr(lang, "confirmQ").length + 2 > 1000) return [{ type: "text", body }, { type: "buttons", body: tr(lang, "confirmQ"), buttons }];
  return [{ type: "buttons", body: body + "\n\n" + tr(lang, "confirmQ"), buttons }];
}
function cartMenu(ctx, st, lead) {
  const lang = L(st);
  return { type: "buttons", body: (lead ? lead + "\n\n" : "") + cartText(ctx, st),
    buttons: [{ id: "a:more", title: tr(lang, "bMore") }, { id: "a:send", title: tr(lang, "bSend") }, { id: "a:cancel", title: tr(lang, "bCancel") }] };
}

// What "Hi" opens: WhatsApp's own catalog (when on), else the brand list.
export function mainMenu(ctx, st, lead) {
  const lang = L(st);
  const pages = onPage(ctx);
  if (pages.length) {
    st.stage = "brand";
    const others = (ctx.catalog.brands || []).filter((b) => !pages.includes(b.id) && brandSkus(ctx, b.id).length);
    const m = pageMsg(ctx, lang, lead);
    if (others.length) m.body += "\n\n" + others.map((b) => tr(lang, "other", { b: b.name })).join("\n");
    return [m];
  }
  const inCat = ctx.catalogOn ? catalogBrandIds(ctx.catalog) : [];
  if (inCat.length) {
    st.stage = "brand";
    const out = [{ type: "catalog", body: (lead ? lead + "\n\n" : "") + tr(lang, "catalog"), footer: tr(lang, "footer") }];
    const others = (ctx.catalog.brands || []).filter((b) => !inCat.includes(b.id) && brandSkus(ctx, b.id).length);
    if (others.length) out.push({ type: "text", body: others.map((b) => tr(lang, "other", { b: b.name })).join("\n") });
    return out;
  }
  const brands = ctx.catalog.brands || [];
  if (brands.length === 1) {
    st.brand = brands[0].id; st.stage = "product";
    return [...(lead ? [{ type: "text", body: lead }] : []), productMenu(ctx, st)];
  }
  st.stage = "brand";
  return [brandMenu(ctx, lang, lead)];
}

// Whole cases: "10", "10 case", "१०", "૧૦".
export function parseQty(text) {
  const t = String(text || "").replace(/[०-९]/g, (d) => String("०१२३४५६७८९".indexOf(d)))
    .replace(/[૦-૯]/g, (d) => String("૦૧૨૩૪૫૬૭૮૯".indexOf(d))).trim();
  const m = t.match(/^(\d{1,4})\s*(cs|case|cases|केस|पेटी|peti|box|boxes|बॉक्स|કેસ|પેટી|બોક્સ)?\.?$/i);
  return m ? Number(m[1]) : null;
}

// Match a typed product name ("thums up 250") to one SKU of the brand.
function findSku(ctx, brand, text) {
  const words = norm(text).split(" ").filter(Boolean);
  if (!words.length) return null;
  const hits = brandSkus(ctx, brand).filter((s) => words.every((w) => norm(s.name).includes(w)));
  return hits.length === 1 ? hits[0] : null;
}
// Typed a brand name ("Rajnigandha").
function findBrand(ctx, text) {
  const t = norm(text);
  if (!t) return null;
  return (ctx.catalog.brands || []).find((b) => norm(b.name) === t || norm(b.name).replace(/ /g, "") === t.replace(/ /g, "")) || null;
}

// 5 minutes without a message closes the chat (Mohit, 26 Dec 2026): the next message starts fresh. The language and the
// shop name stay. A bill that waits for Confirm order, or for the shop name after it, stays open for 6 hours: the
// customer may be checking it. "Hi" after 5 minutes starts fresh there too.
export const IDLE_MS = 5 * 60e3, BILL_MS = 6 * 3600e3;
export function wake(state, input, age) {
  const st = state || fresh();
  if (!(age > IDLE_MS)) return { state: st, input };
  const text = input.kind === "text" ? String(input.text || "").trim() : "";
  const pick = input.kind === "pick" ? String(input.id || "") : "";
  const bill = ["confirm", "shop"].includes(st.stage) || /^a:(ok|send|more|cancel)$/.test(pick);
  if (age <= BILL_MS && bill && !GREET.test(text)) return { state: st, input };
  // An old list or button: its cart is gone, so open the start message.
  const old = /^(c|cp|pg|p):|^a:(ok|send|more)$/.test(pick);
  return { state: keep(st), input: old ? { kind: "pick", id: "order" } : input };
}

export function step(state, input, ctx) {
  let st = { ...fresh(), ...(state || {}) };
  st.cart = Array.isArray(st.cart) ? st.cart.slice() : [];
  const out = (replies, extra) => ({ state: st, replies, ...(extra || {}) });
  const pick = input.kind === "pick" ? String(input.id || "") : "";
  const text = input.kind === "text" ? String(input.text || "").trim() : "";
  let lang = L(st);
  const firstTime = !st.lang;

  // Cart sent from the WhatsApp catalog: it is the whole order.
  if (input.kind === "order") {
    const idx = cartIndex(ctx.catalog);
    const items = [];
    let gone = 0;
    for (const it of input.items || []) {
      const p = idx.get(String(it.id || ""));
      const q = Math.floor(Number(it.qty) || 0);
      if (!p || q <= 0) { gone++; continue; }
      const had = items.find((c) => c.sku === p.sku);
      if (had) had.qty += q; else items.push({ sku: p.sku, qty: q, brand: p.brand });
    }
    st = keep(st);
    if (!items.length) return out([{ type: "text", body: tr(lang, "noneLeft") }]);
    st.cart = items.slice(0, 60);
    st.brand = items[0].brand;
    st.note = String(input.note || "").replace(/\s+/g, " ").trim().slice(0, 200);
    const pre = gone ? [{ type: "text", body: tr(lang, "gone", { n: gone }) }] : [];
    if (!getsBill(ctx, st) && !st.shop) {
      st.stage = "shop";
      return out([...pre, { type: "text", body: cartText(ctx, st) + "\n\n" + tr(lang, "askShop") }]);
    }
    if (getsBill(ctx, st)) { st.stage = "confirm"; return out(pre, { quote: true }); }
    return out(pre, { submit: { shop: st.shop, city: st.city } });
  }

  if (pick.startsWith("l:") && LANGS.includes(pick.slice(2))) {
    st.lang = lang = pick.slice(2);
    if (st.cart.some((c) => onPage(ctx).includes(brandOf(st, c)))) {
      // A bill waiting for Confirm order comes again in the new language; else the page opens with its cases.
      return st.stage === "confirm" ? out([], { quote: true }) : out(mainMenu(ctx, st, tr(lang, "langSet")));
    }
    if (st.cart.length) return out([cartMenu(ctx, st, tr(lang, "langSet"))]);
    st = keep(st);
    return out(mainMenu(ctx, st, tr(lang, "langSet")));
  }
  if (!pick && LANGWORD.test(text)) return out([langMenu()]);
  if (!pick && st.stage !== "shop" && LANGNAME[text.toLowerCase()]) return step(st, { kind: "pick", id: "l:" + LANGNAME[text.toLowerCase()] }, ctx);

  if (pick === "a:cancel" || CANCEL.test(text)) {
    st = keep(st);
    return out([{ type: "text", body: tr(lang, "cancelled") }]);
  }
  // Template "Order करें" button, or hi / order typed: start (keep a half-made cart).
  if (/^(order|start|ORDER)$/i.test(pick) || (!pick && (GREET.test(text) || (START.test(text) && st.stage !== "qty" && st.stage !== "shop")))) {
    const head = hello(ctx, lang) + " " + tr(lang, "welcome");
    // Cases already picked for the order page: the page opens with them filled in.
    if (st.cart.some((c) => onPage(ctx).includes(brandOf(st, c)))) { st.sku = ""; return out([langMenu(), ...mainMenu(ctx, st, head)]); }
    if (st.cart.length) return out([cartMenu(ctx, st, hello(ctx, lang) + " " + tr(lang, "pending"))]);
    st = keep(st);
    // Before a language is chosen: English, with the language buttons first.
    // With the order page: the language buttons come with every "Hi", the page button last (Mohit, 26 Dec 2026).
    if (onPage(ctx).length) return out([langMenu(), ...mainMenu(ctx, st, head)]);
    if (firstTime) return out([langMenu(head), ...mainMenu(ctx, st)]);
    return out(mainMenu(ctx, st, head));
  }
  const typedBrand = !pick && text && st.stage !== "qty" && st.stage !== "shop" ? findBrand(ctx, text) : null;
  const bpick = pick.startsWith("b:") ? pick.slice(2) : typedBrand ? typedBrand.id : "";
  if (bpick) {
    const id = bpick;
    if (!brandName(ctx, id)) return out([brandMenu(ctx, lang, tr(lang, "noBrand"))]);
    if (st.cart.length && st.cart.some((c) => brandOf(st, c) !== id)) {
      return out([cartMenu(ctx, st, tr(lang, "oneBrand", { b: brandName(ctx, id) }))]);
    }
    st.brand = id; st.cat = ""; st.page = 0; st.stage = "product";
    if (onPage(ctx).includes(id)) return out([pageMsg(ctx, lang)]);
    return out([productMenu(ctx, st)]);
  }
  // A product list sent before the order page was on: open the page instead.
  if (/^(c|cp|pg|p):/.test(pick) && onPage(ctx).includes(st.brand)) { st.stage = "brand"; st.sku = ""; return out([pageMsg(ctx, lang)]); }
  if (pick.startsWith("c:")) {
    const c = cats(brandSkus(ctx, st.brand))[Number(pick.slice(2))];
    st.cat = c || ""; st.page = 0; st.stage = "product";
    return out([productMenu(ctx, st)]);
  }
  if (pick.startsWith("cp:")) { st.cat = ""; st.page = Number(pick.slice(3)) || 0; st.stage = "product"; return out([productMenu(ctx, st)]); }
  if (pick.startsWith("pg:")) { st.page = Number(pick.slice(3)) || 0; return out([productMenu(ctx, st)]); }
  if (pick.startsWith("p:")) {
    const s = brandSkus(ctx, st.brand).find((x) => x.name === pick.slice(2));
    if (!s) return out([productMenu(ctx, st)]);
    st.sku = s.name; st.stage = "qty";
    const had = st.cart.find((c) => c.sku === s.name);
    return out([{ type: "text", body: tr(lang, "howMany", { s: s.name, u: unitWord(lang, s, 2) }) + (had ? tr(lang, "had", { n: had.qty }) : "") + tr(lang, "stop") }]);
  }
  if (pick === "a:more") {
    st.cat = ""; st.page = 0; st.stage = "product";
    if (!st.brand) return out(mainMenu(ctx, st));
    if (onPage(ctx).includes(st.brand)) return out([pageMsg(ctx, lang, "", "pageAgain")]);
    return out([productMenu(ctx, st)]);
  }
  if (pick === "a:send") {
    if (!st.cart.length) return out(st.brand ? [productMenu(ctx, st)] : mainMenu(ctx, st, tr(lang, "nothing")));
    if (!getsBill(ctx, st) && !st.shop) {
      st.stage = "shop";
      return out([{ type: "text", body: tr(lang, "askShop") }]);
    }
    if (getsBill(ctx, st)) { st.stage = "confirm"; return out([], { quote: true }); }
    return out([], { submit: { shop: st.shop, city: st.city } });
  }
  // A new number confirms a bill of the order page but its details are not saved yet: they are filled on the page.
  if (ctx.needDetails && st.cart.some((c) => onPage(ctx).includes(brandOf(st, c)))
      && (pick === "a:ok" || (text && (st.stage === "shop" || (st.stage === "confirm" && YES.test(text)))))) {
    st.stage = "confirm";
    return out([pageMsg(ctx, lang, "", "needDetails")]);
  }
  // Bill seen: Confirm order (or "yes" typed).
  if ((pick === "a:ok" || (YES.test(text) && st.stage === "confirm")) && st.cart.length) {
    if (st.stage !== "confirm" && getsBill(ctx, st)) { st.stage = "confirm"; return out([], { quote: true }); }
    st.quoted = st.stage === "confirm";
    if (!ctx.party && !st.shop) { st.stage = "shop"; return out([{ type: "text", body: tr(lang, "askShop") }]); }
    return out([], { submit: { shop: st.shop, city: st.city } });
  }

  if (st.stage === "qty" && text) {
    const n = parseQty(text);
    const sku = skuOf(ctx, st.sku);
    if (n == null || n > 5000) return out([{ type: "text", body: tr(lang, "onlyNumber", { u: unitWord(lang, sku, 2) }) }]);
    st.cart = st.cart.filter((c) => c.sku !== st.sku);
    if (n > 0) st.cart.push({ sku: st.sku, qty: n, brand: st.brand });
    if (st.cart.length > 60) st.cart = st.cart.slice(0, 60);
    st.sku = ""; st.stage = "cart";
    if (!st.cart.length) return out([productMenu(ctx, st)]);
    return out([cartMenu(ctx, st)]);
  }
  if (st.stage === "shop" && text) {
    const clean = text.replace(/\s+/g, " ").slice(0, 160);
    if (clean.length < 3 || /(https?:\/\/|www\.)/i.test(clean)) return out([{ type: "text", body: tr(lang, "shopAgain") }]);
    const i = clean.indexOf(",");
    st.shop = (i > 0 ? clean.slice(0, i) : clean).trim().slice(0, 100);
    st.city = (i > 0 ? clean.slice(i + 1) : "").trim().slice(0, 60);
    return out([], { submit: { shop: st.shop, city: st.city } });
  }
  // Typed a product name while choosing products: "thums up 250".
  if (text && st.brand && (st.stage === "product" || st.stage === "cart")) {
    const s = findSku(ctx, st.brand, text);
    if (s) { st.sku = s.name; st.stage = "qty"; return out([{ type: "text", body: tr(lang, "howMany", { s: s.name, u: unitWord(lang, s, 2) }) + tr(lang, "stop") }]); }
    return out([st.cart.length ? cartMenu(ctx, st, tr(lang, "notGot")) : productMenu(ctx, st)]);
  }
  // Anything else: start.
  if (st.cart.length) return out([cartMenu(ctx, st)]);
  st = keep(st);
  const head = hello(ctx, lang) + " " + tr(lang, "welcome");
  if (onPage(ctx).length) return out([langMenu(), ...mainMenu(ctx, st, head)]);
  if (firstTime) return out([langMenu(head), ...mainMenu(ctx, st)]);
  return out(mainMenu(ctx, st, head));
}

// Cart split by brand: one order per brand (an order has one brand).
export function orderGroups(st) {
  const m = new Map();
  for (const c of st.cart || []) {
    const b = brandOf(st, c);
    if (!m.has(b)) m.set(b, []);
    m.get(b).push({ sku: c.sku, qty: c.qty });
  }
  return [...m].map(([brand, items]) => ({ brand, items }));
}

// After the order is saved. done = [{brand, items, ref}] (or a ref string for one brand).
export function doneText(ctx, st, done) {
  const lang = L(st);
  const list = typeof done === "string" || done == null ? orderGroups(st).map((g) => ({ ...g, ref: done || "" })) : done;
  return list.map((g) => {
    const t = totalLine(ctx, lang, g.items);
    return tr(lang, "done", { ref: g.ref }) + "\n" + tr(lang, "doneLine", { b: brandName(ctx, g.brand), n: t.n, u: t.u, k: g.items.length });
  }).join("\n\n") + "\n" + tr(lang, st.quoted ? "doneEndRate" : "doneEnd");
}

// Meta webhook message -> input. Returns null for messages we do not read (status, reaction...).
export function inputOf(msg) {
  if (!msg || typeof msg !== "object") return null;
  if (msg.type === "text") return { kind: "text", text: String(msg.text?.body || "").slice(0, 500) };
  if (msg.type === "interactive") {
    const r = msg.interactive?.list_reply || msg.interactive?.button_reply;
    return r ? { kind: "pick", id: String(r.id || "").slice(0, 200) } : null;
  }
  // Cart sent from the WhatsApp catalog.
  if (msg.type === "order") {
    const items = (msg.order?.product_items || []).slice(0, 100).map((p) => ({ id: String(p?.product_retailer_id || "").slice(0, 100), qty: Number(p?.quantity) || 0 }));
    return { kind: "order", items, note: String(msg.order?.text || "").slice(0, 300) };
  }
  // Template quick-reply button ("Order करें").
  if (msg.type === "button") return { kind: "pick", id: /order/i.test(String(msg.button?.payload || msg.button?.text || "")) ? "order" : String(msg.button?.payload || "").slice(0, 200) };
  return { kind: "text", text: "" };
}

// Reply -> Meta Cloud API message body.
export function apiBody(to, m) {
  const base = { messaging_product: "whatsapp", recipient_type: "individual", to };
  if (m.type === "buttons") return { ...base, type: "interactive", interactive: { type: "button", body: { text: cut(m.body, 1024) },
    action: { buttons: m.buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id, title: cut(b.title, 20) } })) } } };
  if (m.type === "list") return { ...base, type: "interactive", interactive: { type: "list", body: { text: cut(m.body, 1024) },
    action: { button: cut(m.button, 20), sections: m.sections.map((s) => ({ title: cut(s.title, 24),
      rows: s.rows.slice(0, MAX_ROWS).map((r) => ({ id: cut(r.id, 200), title: cut(r.title, 24), ...(r.description ? { description: cut(r.description, 72) } : {}) })) })) } } };
  if (m.type === "cta") return { ...base, type: "interactive", interactive: { type: "cta_url",
    ...(m.image ? { header: { type: "image", image: { link: m.image } } } : {}), body: { text: cut(m.body, 1024) },
    ...(m.footer ? { footer: { text: cut(m.footer, 60) } } : {}),
    action: { name: "cta_url", parameters: { display_text: cut(m.button, 20), url: m.url } } } };
  if (m.type === "catalog") return { ...base, type: "interactive", interactive: { type: "catalog_message", body: { text: cut(m.body, 1024) },
    ...(m.footer ? { footer: { text: cut(m.footer, 60) } } : {}),
    action: { name: "catalog_message", ...(m.thumb ? { parameters: { thumbnail_product_retailer_id: m.thumb } } : {}) } } };
  if (m.type === "image") return { ...base, type: "image", image: { id: m.media_id, ...(m.caption ? { caption: cut(m.caption, 1024) } : {}) } };
  return { ...base, type: "text", text: { body: cut(m.body, 4096), preview_url: false } };
}
