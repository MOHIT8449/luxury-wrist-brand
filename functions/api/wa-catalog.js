// WhatsApp catalog product list on our own domain (Mohit, 17 Dec 2026):
// https://luxurywristbrand.com/api/wa-catalog is the "data feed" URL in Meta Commerce Manager.
// The Edge Function lwb-wa-order builds the CSV (English, Coca-Cola and other non-tobacco brands; see feed.js).
const TARGET = "https://qstgwhbgbznxemajtave.supabase.co/functions/v1/lwb-wa-order?feed=catalog";

export async function onRequest({ request }) {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
  const r = await fetch(TARGET);
  const body = request.method === "HEAD" ? null : await r.text();
  return new Response(body, {
    status: r.status,
    headers: { "content-type": r.ok ? "text/csv; charset=utf-8" : "text/plain; charset=utf-8", "cache-control": "public, max-age=900" },
  });
}
