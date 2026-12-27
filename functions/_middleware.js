// Send everyone to our own domain.
// - luxury-wrist-brand.pages.dev (old production address) -> https://luxurywristbrand.com
// - www.luxurywristbrand.com -> https://luxurywristbrand.com
// Same path, query and #hash are kept, so open links, password-reset links
// and notification links still land on the right page.
// Branch previews (xxx.luxury-wrist-brand.pages.dev) are NOT redirected.
const OWN = "luxurywristbrand.com";
const MOVE = new Set(["luxury-wrist-brand.pages.dev", "www.luxurywristbrand.com"]);

// Android app download on our own domain (Mohit, 22 Nov 2026): /app.apk -> latest signed APK.
const APK = "https://github.com/MOHIT8449/luxury-wrist-brand/releases/download/android-app/lwb-erp.apk";

// Google Search Console ownership file (Mohit, 27 Dec 2026). Answered here because Pages redirects *.html to the
// address without .html, and Google wants the exact file. Keep it: Google checks again from time to time.
const GOOGLE_FILE = "googleef744e75212c143c.html";

// What's new list = Admin only (Mohit, 16 Dec 2026): /whats-new.json (system change notes) is served
// only to a logged-in Admin. The page sends its login token; Supabase lwb_is_admin() decides.
// Everyone else (other roles, not logged in, direct link) gets 404, so no one else can read what changed.
const SB = "https://qstgwhbgbznxemajtave.supabase.co";
const SB_KEY = "sb_publishable_YA2Pow327REqgrWPzVCZiA_nw1F32_o";
async function isAdmin(request) {
  const jwt = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!jwt) return false;
  try {
    const r = await fetch(SB + "/rest/v1/rpc/lwb_is_admin", {
      method: "POST",
      headers: { apikey: SB_KEY, authorization: "Bearer " + jwt, "content-type": "application/json" },
      body: "{}",
    });
    return r.ok && (await r.json()) === true;
  } catch (e) {
    return false;
  }
}

// Old pages removed (Mohit, 19 Dec 2026): old links, saved tasks and bookmarks land on the page that replaced them.
const GONE = {
  "/sales-outstanding": "/accounts-books.html?v=out",
  "/sales": "/warehouse-orders.html",
  "/po-maker": "/dashboard.html",
  "/sales-invoice-test": "/dashboard.html",
};
function goneTarget(url) {
  const to = GONE[url.pathname.replace(/\.html$/, "")];
  if (!to) return null;
  const out = new URL(to, url.origin);
  const party = url.searchParams.get("party") || url.searchParams.get("q");
  if (party && to.startsWith("/accounts-books")) out.searchParams.set("party", party);
  return out.toString();
}

export async function onRequest({ request, next }) {
  const url = new URL(request.url);
  if (url.hostname === OWN && (url.pathname === "/app.apk" || url.pathname === "/app")) {
    return Response.redirect(APK, 302);
  }
  if (MOVE.has(url.hostname)) {
    url.protocol = "https:";
    url.hostname = OWN;
    url.port = "";
    return Response.redirect(url.toString(), 301);
  }
  if (url.pathname === "/" + GOOGLE_FILE) {
    return new Response("google-site-verification: " + GOOGLE_FILE, { headers: { "content-type": "text/html; charset=utf-8" } });
  }
  const gone = goneTarget(url);
  if (gone) return Response.redirect(gone, 301);
  if (url.pathname === "/whats-new.json") {
    if (!(await isAdmin(request))) {
      return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
    }
    const res = await next();
    const out = new Response(res.body, res);
    out.headers.set("cache-control", "no-store, private");
    return out;
  }
  return next();
}
