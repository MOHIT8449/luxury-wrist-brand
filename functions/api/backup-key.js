// /api/backup-key — gives the backup lock key to our own "Daily backup" GitHub job only (Mohit, 10 Dec 2026).
//
// The repo is public, so the nightly database / files copies (.github/workflows/daily-backup.yml) are
// locked with AES-256 before they are stored. The key is the Cloudflare Pages secret LWB_BACKUP_KEY
// (production only, never in the repo). The job proves who it is with a GitHub OIDC token: signed by
// GitHub, for this repository, the daily-backup workflow on main. Anything else gets 403.
// Restore steps: docs/BACKUP_RESTORE.md.

const ISSUER = "https://token.actions.githubusercontent.com";
const AUDIENCE = "luxurywristbrand.com/backup";
const REPO = "mohit8449/luxury-wrist-brand";
const WORKFLOWS = [`${REPO}/.github/workflows/daily-backup.yml@refs/heads/main`];

let jwksCache = null; // {at, keys}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

function b64urlBytes(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const b64urlJson = (s) => JSON.parse(new TextDecoder().decode(b64urlBytes(s)));

async function githubKeys(force) {
  if (!force && jwksCache && Date.now() - jwksCache.at < 3600e3) return jwksCache.keys;
  const r = await fetch(`${ISSUER}/.well-known/jwks`, { cf: { cacheTtl: 600 } });
  if (!r.ok) throw new Error("jwks " + r.status);
  const { keys } = await r.json();
  jwksCache = { at: Date.now(), keys };
  return keys;
}

// Returns the token's claims when GitHub signed it and it is our backup job; otherwise throws.
export async function verifyGithubToken(token, now = Date.now() / 1000, keysFn = githubKeys) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("not a token");
  const head = b64urlJson(parts[0]);
  const claims = b64urlJson(parts[1]);
  if (head.alg !== "RS256" || !head.kid) throw new Error("alg");
  let jwk = (await keysFn(false)).find((k) => k.kid === head.kid);
  if (!jwk) jwk = (await keysFn(true)).find((k) => k.kid === head.kid);
  if (!jwk) throw new Error("kid");
  const key = await crypto.subtle.importKey(
    "jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlBytes(parts[2]),
    new TextEncoder().encode(parts[0] + "." + parts[1]));
  if (!ok) throw new Error("signature");
  if (claims.iss !== ISSUER) throw new Error("iss");
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(AUDIENCE)) throw new Error("aud");
  if (!(claims.exp > now) || (claims.nbf && claims.nbf > now + 60)) throw new Error("expired");
  if (String(claims.repository || "").toLowerCase() !== REPO) throw new Error("repo");
  if (claims.ref !== "refs/heads/main") throw new Error("ref");
  if (!WORKFLOWS.includes(String(claims.job_workflow_ref || "").toLowerCase()))
    throw new Error("workflow");
  if (!["schedule", "workflow_dispatch"].includes(claims.event_name)) throw new Error("event");
  return claims;
}

export async function onRequestPost({ request, env }) {
  if (!env.LWB_BACKUP_KEY) return json({ error: "not set up" }, 503);
  const auth = request.headers.get("authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  try {
    await verifyGithubToken(token);
  } catch (e) {
    return json({ error: "not allowed" }, 403);
  }
  return json({ key: env.LWB_BACKUP_KEY });
}

export const onRequestGet = () => json({ error: "not allowed" }, 405);
