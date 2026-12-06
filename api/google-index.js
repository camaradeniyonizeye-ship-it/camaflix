// Google Web Search Indexing API — notifies Google to (re)index a URL instantly.
// Requires the GOOGLE_INDEXING_KEY env var on Vercel: the full JSON service-account key,
// and the service account must be added as a DELEGATED OWNER in Google Search Console.
const { google } = require("googleapis");

const INDEXING_SCOPE = "https://www.googleapis.com/auth/indexing";

module.exports = async (req, res) => {
  if (require("../lib/shield").blocked(req)) { res.statusCode = 403; res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.end("Forbidden"); return; }
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST only" });

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const url = String(body.url || "").trim();
    const type = body.type === "URL_DELETED" ? "URL_DELETED" : "URL_UPDATED";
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
