const { Readable } = require("stream");

function safeName(f) {
  const s = String(f || "").replace(/[\\/:*?"<>|\r\n]+/g, "_").trim();
  const cut = s.slice(0, 120);
  return cut || "Camaflix-Download.mp4";
}

module.exports = async (req, res) => {
  try {
    const u = String((req.query && req.query.u) || "");
    const f = String((req.query && req.query.f) || "");
    if (!/^https?:\/\//i.test(u)) {
      res.status(400).send("Missing or invalid url");
      return;
    }
    const upstream = await fetch(u, {
      redirect: "follow",
      headers: {
        "user-agent": "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
      }
    });
    if (!upstream.ok || !upstream.body) {
      res.status(502).send("Upstream file not reachable");
      return;
    }
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "video/mp4");
    res.setHeader("Content-Disposition", 'attachment; filename="' + safeName(f) + '"');
    res.setHeader("Cache-Control", "no-store");
    const len = upstream.headers.get("content-length");
    if (len) res.setHeader("Content-Length", len);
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
