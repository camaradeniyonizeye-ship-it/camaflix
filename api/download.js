const { Readable } = require("stream");

// Your media CDN (media.agasobanuyenow.com) only answers requests whose
// Referer is your own site. This proxy presents that referer. Override with
// MEDIA_SITE_REFERER env var if you add more hosts.
const MEDIA_SITE_REFERER = process.env.MEDIA_SITE_REFERER || "https://agasobanuyenow.com/";

function safeName(f) {
  const s = String(f || "").replace(/[\\/:*?"<>|\r\n]+/g, "_").trim();
  const cut = s.slice(0, 120);
  return cut || "Camaflix-Download.mp4";
}

module.exports = async (req, res) => {
  try {
    const q = req.query || {};
    const u = String(q.u || "");
    const f = String(q.f || "");
    const inline = String(q.inline || "") === "1";
    if (!/^https?:\/\//i.test(u)) {
      res.status(400).send("Missing or invalid url");
      return;
    }
    const headers = {
      "user-agent": "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
      "referer": MEDIA_SITE_REFERER
    };
    const range = req.headers && req.headers.range;
    if (range) headers["range"] = range;
    const upstream = await fetch(u, { redirect: "follow", headers });
    if (upstream.status !== 200 && upstream.status !== 206) {
      res.status(502).send("Upstream file not reachable");
      return;
    }
    res.status(upstream.status);
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "video/mp4");
    res.setHeader("Content-Disposition", (inline ? "inline" : "attachment") + '; filename="' + safeName(f) + '"');
    res.setHeader("Cache-Control", "no-store");
    const passThrough = ["content-length", "content-range", "accept-ranges"];
    for (const h of passThrough) {
      const v = upstream.headers.get(h);
      if (v) res.setHeader(h, v);
    }
    if (Readable.fromWeb) {
      Readable.fromWeb(upstream.body).pipe(res);
    } else {
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.end(buf);
    }
  } catch (e) {
    res.status(502).send("Download failed");
  }
};
