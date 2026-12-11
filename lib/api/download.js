const { Readable } = require("stream");
const { slugify } = require("../slug");
const { fetchCatalogRows } = require("../layout");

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

/* Mirror the client's parseUniversalLink download side: Google Drive share
   links become direct drive.usercontent downloads, safelinks decode to their
   payload, everything else passes through untouched. */
function resolveDirectFile(u) {
  const s = String(u || "").trim();
  if (!s || !/^https?:\/\//i.test(s)) return "";
  const sl = decodeSafelink(s);
  if (sl) return sl;
  const drive = s.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i)
    || s.match(/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/i)
    || s.match(/drive\.usercontent\.google\.com\/download\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/i);
  if (drive) return "https://drive.usercontent.google.com/download?id=" + drive[1] + "&export=download&confirm=t";
  return s;
}

function isDirectFileUrl(u) {
  const s = String(u || "").toLowerCase();
  if (/\.(mp4|mkv|webm|mov|avi|m4v|mp3|m4a|aac|ogg|wav|3gp|ts)(\?|#|$)/.test(s)) return true;
  return s.indexOf("drive.usercontent.google.com/download") !== -1;
}

/* Slug-based resolution: same catalog cache and match order as the watch page
   (slugify(title), then numeric id). URL priority per row:
   selected part/episode dl > downloadOverride > downloadUrl > watchUrl >
   telegramUrl, with direct-file candidates preferred over embed pages. */
async function resolveBySlug(slug, part) {
  const rows = await fetchCatalogRows();
  if (!rows || !rows.length) return { row: null, url: "" };
  const want = String(slug || "").toLowerCase().replace(/^-+|-+$/g, "");
  const row = rows.find(function (r) { return slugify(r.title) === want; })
    || rows.find(function (r) { return parseInt(r.id, 10) === parseInt(want, 10); })
    || null;
  if (!row) return { row: null, url: "" };
  const eps = Array.isArray(row.episodes) ? row.episodes : [];
  /* part is the EPISODE NUMBER (S1-Ep44 -> part=44), not the array position:
     match the episode whose episode/num field equals it first, falling back
     to position only for rows that never numbered their episodes. */
  const epNo = parseInt(part, 10) || 1;
  const ep = eps.find(function (e) {
    return e && (parseInt(e.episode, 10) || parseInt(e.num, 10)) === epNo;
  }) || (epNo >= 1 && epNo <= eps.length ? eps[epNo - 1] : null);
  const cand = [];
  if (ep) {
    cand.push(ep.dl, ep.downloadUrl, ep.url);
  }
  cand.push(row.downloadOverride, row.downloadUrl, row.watchUrl, row.telegramUrl);
  const resolved = cand.map(resolveDirectFile).filter(function (u) { return /^https?:\/\//i.test(u); });
  const direct = resolved.find(isDirectFileUrl);
  return { row: row, url: direct || resolved[0] || "" };
}

module.exports = async (req, res) => {
  if (require("../shield").blocked(req)) { res.statusCode = 403; res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.end("Forbidden"); return; }
  try {
    const u = String((req.query && req.query.u) || "");
    const slug = String((req.query && req.query.slug) || "").trim();
    const part = String((req.query && req.query.part) || "");
    let f = String((req.query && req.query.f) || "");
    let target = "";
    if (/^https?:\/\//i.test(u)) {
      target = resolveDirectFile(decodeSafelink(u) || u);
    } else if (slug) {
      const r = await resolveBySlug(slug, part);
      target = r.url;
      if (!f && r.row) f = String(r.row.title || "") + "-Camaflix.mp4";
    }
    if (!target) {
      res.status(400).send("Missing or invalid download source");
      return;
    }
    if (!isDirectFileUrl(target)) {
      /* Embed/landing hosts (youtube, vimeo, mega, mediafire, stream pages):
         no file bytes to proxy, so hand the visitor to the host's page via a
         302 instead of delivering an HTML page disguised as a video. */
      res.statusCode = 302;
      res.setHeader("Location", target);
      res.end();
      return;
    }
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

/* Shared with lib/api/watch.js so the Download control applies the exact
   same Drive-normalization and direct-file rules as this proxy. */
module.exports.resolveDirectFile = resolveDirectFile;
module.exports.isDirectFileUrl = isDirectFileUrl;
