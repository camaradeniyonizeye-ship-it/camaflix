const { Readable } = require("stream");

function safeName(f) {
  const s = String(f || "").replace(/[\\/:*?"<>|\r\n]+/g, "_").trim();
  const cut = s.slice(0, 120);
  return cut || "Camaflix-Download.mp4";
}

/* agasobanuyestore safelink payloads ARE base64 direct-file URLs (the client
   decodes them in parseUniversalLink); decode here too so raw safelink values
   pasted into download fields still download through the proxy. */
function decodeSafelink(u) {
  const m = String(u || "").match(/agasobanuyestore\.com\/safelink\?url=([A-Za-z0-9_-]+)/i);
  if (!m) return "";
  try {
    let b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    const dec = Buffer.from(b64, "base64").toString("utf8");
    return /^https?:\/\//i.test(dec) ? dec : "";
  } catch (e) {
    return "";
  }
}

module.exports = async (req, res) => {
  if (require("../lib/shield").blocked(req)) { res.statusCode = 403; res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.end("Forbidden"); return; }
  try {
    const u = String((req.query && req.query.u) || "");
    const f = String((req.query && req.query.f) || "");
    if (!/^https?:\/\//i.test(u)) {
      res.status(400).send("Missing or invalid url");
      return;
    }
    const target = decodeSafelink(u) || u;
    const host = (target.match(/^https?:\/\/([^\/?#]+)/i) || [])[1] || "";
    const hostParts = host.split(".");
    const parentHost = hostParts.length > 2 ? hostParts.slice(1).join(".") : "";
    const baseHeaders = {
      "user-agent": "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
    };
    /* Hotlink-protected file hosts only serve their files with a Referer from
       their own site — a visitor's browser gets 403 because ours is a
       cross-origin page. Escalate: no Referer, then the host's own root, then
       the registrable parent root (media.agasobanuyenow.com rejects its own
       subdomain but accepts https://agasobanuyenow.com/). */
    const referers = ["", "https://" + host + "/", parentHost ? "https://" + parentHost + "/" : ""];
    let upstream = null;
    for (let i = 0; i < referers.length; i++) {
      const headers = referers[i] ? { ...baseHeaders, referer: referers[i] } : baseHeaders;
      upstream = await fetch(target, { redirect: "follow", headers });
      if (upstream.status !== 403) break;
    }
    if (!upstream.ok || !upstream.body) {
      res.status(502).send("Upstream file not reachable");
      return;
    }
    const ct = upstream.headers.get("content-type") || "";
    if (/^text\/html/i.test(ct)) {
      /* Never deliver a web page (host landing page, Drive virus-scan
         interstitial, expired-link notice) masquerading as a video file. */
      res.status(502).send("This link opened a web page, not a file — open it in a new tab to download.");
      return;
    }
    res.setHeader("Content-Type", ct || "video/mp4");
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
