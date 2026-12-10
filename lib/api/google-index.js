// Google Web Search Indexing API — notifies Google to (re)index a URL instantly.
// Requires the GOOGLE_INDEXING_KEY env var on Vercel: the full JSON service-account key,
// and the service account must be added as a DELEGATED OWNER in Google Search Console.
//
// Two payload styles are accepted:
//   1. Manual:      { "url": "https://.../watch/slug", "type": "URL_UPDATED" }
//   2. Supabase DB  { "type": "INSERT"|"UPDATE"|"DELETE", "table": "movies",
//      Webhook:       "record": { "title": "..." }, "old_record": { ... } }
//      Point a Supabase Database Webhook (movies table, all events) at
//      POST /api/google-index with header x-admin-secret = INDEXING_ADMIN_SECRET.
//      DELETE events notify URL_DELETED; inserts/updates notify URL_UPDATED.
// If INDEXING_ADMIN_SECRET is set on the deployment, that header is REQUIRED.
const { google } = require("googleapis");
const { slugify } = require("../slug");
const { SITE } = require("../layout");

const INDEXING_SCOPE = "https://www.googleapis.com/auth/indexing";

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

    const auth = new google.auth.GoogleAuth({ credentials: creds, scopes: [INDEXING_SCOPE] });
    const indexing = google.indexing({ version: "v3", auth });
    const result = await indexing.urlNotifications.publish({ requestBody: { url, type } });
    return res.status(200).json({ ok: true, data: result.data });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
