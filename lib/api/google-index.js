// Google Web Search Indexing API — notifies Google to (re)index a URL instantly.
// Requires the GOOGLE_INDEXING_KEY env var on the deployment: the full JSON
// service-account key, and the service account must be added as a DELEGATED
// OWNER in Google Search Console.
//
// Two payload styles are accepted:
//   1. Manual:      { "url": "https://.../watch/slug", "type": "URL_UPDATED" }
//   2. Supabase DB  { "type": "INSERT"|"UPDATE"|"DELETE", "table": "movies",
//      Webhook:       "record": { "title": "..." }, "old_record": { ... } }
//      Point a Supabase Database Webhook (movies table, all events) at
//      POST /api/google-index with header x-admin-secret = INDEXING_ADMIN_SECRET.
//      DELETE events notify URL_DELETED; inserts/updates notify URL_UPDATED.
// If INDEXING_ADMIN_SECRET is set on the deployment, that header is REQUIRED.
//
// implements the OAuth2 JWT-bearer flow with plain fetch + Web Crypto so this
// file has no googleapis dependency (the SDK is far too large for the
// Cloudflare Workers 3 MiB bundle limit) and runs on both Node and Workers.
const { slugify } = require("../slug");
const { SITE } = require("../layout");

const INDEXING_SCOPE = "https://www.googleapis.com/auth/indexing";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const PUBLISH_URL = "https://indexing.googleapis.com/v3/urlNotifications:publish";

function base64url(input) {
  return Buffer.from(input).toString("base64url");
}

function pemToKeyObject(pem) {
  const b64 = String(pem || "")
    .replace(/-----BEGIN [^-]+-----/g, "")
    .replace(/-----END [^-]+-----/g, "")
    .replace(/\s+/g, "");
  return Buffer.from(b64, "base64");
}

async function getAccessToken(creds) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64url(JSON.stringify({
    iss: creds.client_email,
    scope: INDEXING_SCOPE,
    aud: TOKEN_URL,
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = header + "." + payload;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToKeyObject(creds.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    Buffer.from(unsigned, "utf8")
  );
  const assertion = unsigned + "." + base64url(Buffer.from(signature));
  const tokenRes = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + encodeURIComponent(assertion),
  });
  const tokenBody = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokenBody.access_token) {
    throw new Error("Google OAuth token exchange failed: HTTP " + tokenRes.status + " " + JSON.stringify(tokenBody).slice(0, 200));
  }
  return tokenBody.access_token;
}

module.exports = async (req, res) => {
  /* Supabase Database Webhooks POST with a "supabase-edge-runtime/..." UA that
     the anti-scrape shield would 403 — this endpoint must accept them. */
  const hookUa = /^supabase/i.test(String((req.headers || {})["user-agent"] || ""));
  if (require("../shield").blocked(req) && !hookUa) { res.statusCode = 403; res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.end("Forbidden"); return; }
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-admin-secret");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST only" });

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});

    /* Shared-secret gate: enforced whenever INDEXING_ADMIN_SECRET is configured. */
    if (process.env.INDEXING_ADMIN_SECRET) {
      const sent = String(req.headers["x-admin-secret"] || "");
      if (sent !== process.env.INDEXING_ADMIN_SECRET) {
        return res.status(401).json({ ok: false, error: "Unauthorized (x-admin-secret)" });
      }
    }

    /* Supabase Database Webhook payload -> derive URL + notification type. */
    let url = String(body.url || "").trim();
    let type = body.type === "URL_DELETED" ? "URL_DELETED" : "URL_UPDATED";
    const isWebhook = body.table === "movies" &&
      ["INSERT", "UPDATE", "DELETE"].indexOf(body.type) !== -1;
    if (isWebhook) {
      const row = body.type === "DELETE" ? body.old_record : body.record;
      const title = String((row && row.title) || "").trim();
      if (!title || /^title$/i.test(title)) {
        return res.status(200).json({ ok: true, skipped: true, reason: "Placeholder or empty row" });
      }
      const slug = slugify(title);
      if (!slug) {
        return res.status(200).json({ ok: true, skipped: true, reason: "Slugify produced no path" });
      }
      url = SITE + "/watch/" + slug;
      type = body.type === "DELETE" ? "URL_DELETED" : "URL_UPDATED";
    }

    if (!/^https?:\/\/.+/i.test(url)) {
      return res.status(400).json({ ok: false, error: "A valid absolute url is required" });
    }
    if (!process.env.GOOGLE_INDEXING_KEY) {
      return res.status(500).json({ ok: false, error: "GOOGLE_INDEXING_KEY env var is not set on this deployment" });
    }

    let creds;
    try { creds = JSON.parse(process.env.GOOGLE_INDEXING_KEY); }
    catch (e) { return res.status(500).json({ ok: false, error: "GOOGLE_INDEXING_KEY is not valid JSON (paste the whole service-account key file)" }); }

    const token = await getAccessToken(creds);
    const publishRes = await fetch(PUBLISH_URL, {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ url, type }),
    });
    const publishBody = await publishRes.json().catch(() => ({}));
    if (!publishRes.ok) {
      return res.status(502).json({ ok: false, error: "Google Indexing API failed: HTTP " + publishRes.status + " " + JSON.stringify(publishBody).slice(0, 200) });
    }
    return res.status(200).json({ ok: true, data: publishBody });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
