# LWB — Customer orders on WhatsApp (number 99926 99905)

Customer writes "Hi" / "Order" (or taps **Order करें** on our template) → picks brand → products → cases →
**ऑर्डर भेजो** → gets "ऑर्डर मिल गया W-25". The order goes to the same place as website orders
(`lwb_web_order_intake`, channel WHATSAPP): number on one party = pending PO at once, else **Sales > Website Orders**.

Code: `supabase/functions/lwb-wa-order` (logic.js = chat steps, tested in `tests/whatsapp-order`),
`functions/api/whatsapp.js` (our domain → Edge Function), `lwb_whatsapp_order_setup.sql`. All deploy / run on merge.

## One-time setup (Admin)

1. **App Secret** → Supabase → Edge Functions → Secrets → add `WA_APP_SECRET` = Meta App Dashboard → App settings → Basic → App secret.
   (`WA_ACCESS_TOKEN`, `WA_PHONE_NUMBER_ID` are already there.) Never paste it in chat.
2. **Webhook** → Meta App Dashboard → WhatsApp → Configuration → Webhook → Edit:
   - Callback URL: `https://luxurywristbrand.com/api/whatsapp`
   - Verify token: `lwb-wa-order` (or set your own in secret `WA_VERIFY_TOKEN`)
   - Verify and save, then under Webhook fields **Subscribe** to `messages`.
3. Test: send "Hi" to 99926 99905 from any phone.

## Template to invite customers (Marketing, name `lwb_order_invite`, Hindi)
- Header: image (logo / products)
- Body: `नमस्ते {{1}} 🙏 Luxury Wrist Brand से आज का ऑर्डर दीजिए। Coca-Cola, Rajnigandha और बाकी सभी प्रोडक्ट। नीचे Order करें दबाइए, 1 मिनट में ऑर्डर बुक।`
- Footer: `Luxury Wrist Brand, Surat`
- Button: Quick reply `Order करें`

Cost (approx., Meta changes it): replies within 24 h of the customer's message are free; each template
message ~₹0.80–0.90 (marketing) / ~₹0.12–0.15 (utility).

## Staff menu (16 Dec 2026)
If the sender's number is the Login Mobile of an active ERP user, the staff menu runs instead of the order chat:
"Hi" -> first time a 6-digit code (template `lwb_login_otp`) -> menu by role (Admin / Sales Head / Accounts / Cashier /
Salesman / Godown Manager) -> date -> report. Code: `staff.js`, SQL `lwb_wa_staff_bot_setup.sql`. Webhook and
`WA_APP_SECRET` were set on 16 Dec 2026.

## Landing Rate card (16 Dec 2026)

Admin and Sales Head: More Services > "📋 Landing Rate" (or type "landing") sends today's landing / base rate / margin of every
active Coca-Cola pack as a photo card (same formula as the Rate List page). Data: `lwb_wa_staff_landing(user)` from
`lwb_wa_staff_landing_setup.sql`; card: `supabase/functions/lwb-wa-order/landing.js`.

## WhatsApp catalog and languages (17 Dec 2026)

The chat starts in English; the first "Hi" also shows **English / हिंदी / ગુજરાતી** buttons (typing "Language" shows them again).
Once the catalog is on, "Hi" sends WhatsApp's own catalog: the party scrolls photos, adds cases with **+**, sends the cart,
and gets "✅ Order received: W-41". The cart goes to `lwb_web_order_intake` like every WhatsApp order. Rajnigandha is not
allowed in a WhatsApp catalog (tobacco), so the party types "Rajnigandha" and gets the list chat.

One-time setup (Admin, in Meta; nothing to run in the database):
1. Meta **Commerce Manager** → Add catalog → E-commerce → Upload product info, owned by the same business as the WhatsApp number.
2. Catalog → Data sources → Add items → **Data feed** → Scheduled feed → URL `https://luxurywristbrand.com/api/wa-catalog`,
   repeat **daily**, currency INR. About 57 Coca-Cola products come in with photo, case size and price.
3. WhatsApp Manager → Account tools → **Catalog** → choose this catalog → link it to 99926 99905.
4. WhatsApp Manager → Phone numbers → 99926 99905 → Settings → **Commerce settings**: turn on "Show catalog" and "Enable cart".
5. Supabase → Edge Functions → Secrets → add `WA_CATALOG` = `on`. (Remove it to go back to the list chat.)
6. Test: send "Hi" from your own phone, open the catalog, add 1 case, send the cart, check Sales > Website Orders.

Price in the catalog = MRP x pieces per case, only a guide; the bill has the party's own rate. A product shows only when it has a
photo, pieces per case and "MRP" in its SKU name. Cost: replies to the party within 24 hours are free (same as today).

## Party's own rate and the order weight (17 Dec 2026)

A party whose mobile is on one party in Party Master gets, after it sends the cart, a bill: each product at its own grade rate,
the amount, the total weight (e.g. "705 kg (0.7 ton)") and, when a bigger order gets a better grade, "Order 795 kg more to get a
better rate". It taps **Confirm order** and the PO is made at the same rates. The rate is picked like New PO: the party's grade,
then down the ladder by weight / pallets (Rate & Scheme > Slab Rate). The website order page shows the same after the WhatsApp code.
Needs `lwb_web_order_grade_rate_setup.sql` (applied by the Supabase apply workflow on merge). New numbers see the weight only.

## Order page: all products at once (26 Dec 2026)

"Hi" sends one button, **Open order page**: every Coca-Cola product with its rate on one page. The customer fills the cases and taps
Send order, the bill comes in the chat, and **Confirm order** there places it. A number in Party Master gets its own grade's rate; a
new number gets grade C and fills name, firm, area and address at the top of the page on its first order (`lwb_wa_customer_details_setup.sql`). A link works 3 hours, on the first phone that opens it.
Rajnigandha stays in the chat (type "Rajnigandha"). Nothing to set up in Meta. To go back to the old chat, add the Supabase Edge
Function secret `WA_ORDER_PAGE` = `off`.
