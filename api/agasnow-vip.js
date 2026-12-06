/* Agasobanuye Now VIP HD resolver. Their VIP server issues short-lived
   (~4h) m3u8 links behind their subscriber token, so the stream can never be
   stored at import time — it must be resolved at play time. The Owner puts
   their Agasobanuye Now subscriber token in the AGASNOW_VIP_TOKEN Vercel
   environment variable once; this endpoint then swaps a stored per-title
   vipRef for a fresh playable m3u8. Without the token it answers 503 and the
   player falls back to Server 1. Public (no admin PIN): visitors with a
   Camaflix VIP device play it; the scraper shield still applies. */
module.exports = async (req, res) => {
  if (require("../lib/shield").blocked(req)) { res.statusCode = 403; res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.end("Forbidden"); return; }
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method === "OPTIONS") { res.statusCode = 204; res.end(); return; }
  if (req.method !== "GET" && req.method !== "POST") { res.statusCode = 405; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ success: false, error: "Method not allowed" })); return; }
  let ref = "";
  if (req.method === "GET") ref = String((req.query && req.query.ref) || "");
  else {
    let raw = "";
    try { raw = await new Promise((resolve, reject) => { let b = ""; req.on("data", c => { b += c; if (b.length > 4096) reject(new Error("too large")); }); req.on("end", () => resolve(b)); req.on("error", reject); }); } catch (eRaw) { raw = ""; }
    try { const body = JSON.parse(raw); ref = String((body && body.ref) || ""); } catch (eParse) { ref = ""; }
  }
  ref = ref.trim().slice(0, 160);
  if (!ref) { res.statusCode = 400; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ success: false, error: "Missing ref" })); return; }
  const token = process.env.AGASNOW_VIP_TOKEN || "";
  if (!token) { res.statusCode = 503; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ success: false, error: "AGASNOW_VIP_TOKEN is not configured in Vercel environment variables." })); return; }
  try {
    const r = await fetch("https://agasobanuyenow.com/api/vip/get_stream.php?ref=" + encodeURIComponent(ref), {
      headers: {
        "Authorization": "Bearer " + token,
        "Referer": "https://agasobanuyenow.com/",
        "Origin": "https://agasobanuyenow.com",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
      },
      signal: AbortSignal.timeout(15000)
    });
    const data = await r.json().catch(() => null);
    if (!r.ok || !data) { res.statusCode = 502; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ success: false, error: "VIP stream resolve failed (HTTP " + r.status + ")" })); return; }
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify({ success: !!data.success, stream_url: String(data.stream_url || ""), error: String(data.message || "") }));
  } catch (eVip) {
    res.statusCode = 502;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ success: false, error: "VIP stream unreachable" }));
  }
};
