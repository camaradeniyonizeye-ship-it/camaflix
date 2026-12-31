const { Readable } = require("stream");
const { slugify, findRowByWatchSlug } = require("../slug");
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

/* Hosts whose links look like files but serve web pages. They are never
   streamed blind — verified at request time, opened as a page on failure. */
function isPageFamilyUrl(u) {
  try { return /(^|\.)anonsharing\.com$|(^|\.)burstcloud\.co$/i.test(new URL(String(u)).hostname); } catch (e) { return false; }
}

/* Bunny Stream: embed and playlist links carry the video GUID, and the same
   pull zone serves direct MP4 renditions next to the playlist. This turns
   watch-only links (the majority of imported catalog rows) into real
   downloads without re-importing anything. */
const BUNNY_ZONE_BY_LIBRARY = { "747755": "vz-9500e621-42b.b-cdn.net" };
for (const variable of ["BUNNY_ZONE_BY_LIBRARY", "BUNNY_CDN_ZONES"]) {
  try {
    const configured = JSON.parse(process.env[variable] || "{}");
    if (configured && typeof configured === "object" && !Array.isArray(configured)) {
      Object.keys(configured).forEach(function (key) {
        if (typeof configured[key] === "string" && configured[key].trim()) BUNNY_ZONE_BY_LIBRARY[key] = configured[key].trim();
      });
    }
  } catch (e) {}
}
function expandBunnyDirect(u) {
  const out = [];
  let m = String(u || "").match(/^(https:\/\/vz-[a-z0-9-]+\.b-cdn\.net)\/([a-f0-9-]{36})\//i);
  if (!m) m = String(u || "").match(/^(https:\/\/vz-[a-z0-9-]+\.b-cdn\.net)\/([a-f0-9-]{36})$/i);
  if (m) {
    const b = m[1] + "/" + m[2];
    out.push(b + "/play_1080p.mp4", b + "/play_720p.mp4", b + "/play_480p.mp4", b + "/original.mp4");
    return out;
  }
  m = String(u || "").match(/^https:\/\/iframe\.mediadelivery\.net\/embed\/(\d+)\/([a-f0-9-]{36})/i);
  if (m && BUNNY_ZONE_BY_LIBRARY[m[1]]) {
    const b = "https://" + BUNNY_ZONE_BY_LIBRARY[m[1]] + "/" + m[2];
    out.push(b + "/play_1080p.mp4", b + "/play_720p.mp4", b + "/play_480p.mp4", b + "/original.mp4");
  }
  return out;
}

/* Verify a candidate is a real file (not a web page) before downloading:
   a Range request with the same Referer escalation the streaming path uses.
   Results are cached for 24h so repeat clicks and probes are instant.
   All three Referer levels race in parallel (bounded by the 6s timeout) so a
   picky host no longer costs 3x6s of serial retries. */
const verifyCache = new Map();
async function verifyDirectFile(u) {
  const hit = verifyCache.get(u);
  if (hit && Date.now() - hit.t < 86400000) return hit.ok;
  let ok = false;
  try {
    const host = (String(u).match(/^https?:\/\/([^\/?#]+)/i) || [])[1] || "";
    const hp = host.split(".");
    const parent = hp.length > 2 ? hp.slice(1).join(".") : "";
    const refs = ["", "https://" + host + "/", parent ? "https://" + parent + "/" : ""];
    const attempts = refs.map((ref) => (async () => {
      const headers = { "range": "bytes=0-0", "user-agent": "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36" };
      if (ref) headers.referer = ref;
      const r = await fetch(u, { redirect: "follow", headers, signal: AbortSignal.timeout(4000) });
      const ct = (r.headers.get("content-type") || "").toLowerCase();
      try { if (r.body) await r.body.cancel(); } catch (eCancel) {}
      return (r.status === 200 || r.status === 206) && !ct.includes("text/html") && !ct.includes("application/json");
    })());
    ok = await Promise.any(attempts).catch(() => false);
  } catch (e) { ok = false; }
  verifyCache.set(u, { ok: ok, t: Date.now() });
  if (verifyCache.size > 800) verifyCache.clear();
  return ok;
}

/* MediaFire file pages (www.mediafire.com/file/...) embed the direct
   download####.mediafire.com link in their HTML. The direct link is
   session-bound and expires, so it is resolved at click time and cached
   for 30 minutes only. */
const mfCache = new Map();
async function resolveMediaFirePage(u) {
  if (!/^https:\/\/(?:www\.)?mediafire\.com\/file\//i.test(String(u))) return "";
  /* Stored links may arrive double-encoded (%2528 for "(") — unfold first. */
  while (/%25[0-9A-Fa-f]{2}/.test(u)) u = u.replace(/%25([0-9A-Fa-f]{2})/g, "%$1");
  const hit = mfCache.get(u);
  if (hit && Date.now() - hit.t < 1800000) return hit.url;
  let out = "";
  try {
    const r = await fetch(u, {
      redirect: "follow",
      headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36", "accept": "text/html,*/*;q=0.8" },
      signal: AbortSignal.timeout(10000)
    });
    const h = await r.text();
    const m = h.match(/https:\/\/download\d+\.mediafire\.com\/[^"'\s<>\\]+/i);
    if (m) out = m[0].replace(/&amp;/g, "&");
  } catch (e) { out = ""; }
  mfCache.set(u, { url: out, t: Date.now() });
  if (mfCache.size > 500) mfCache.clear();
  return out;
}

/* Resolve a single raw URL to a verified downloadable target, applying the
   same Bunny-conversion and page-family rules as resolveBySlug (Bunny
   renditions verified in parallel, priority order kept). */
async function resolveVerifiedUrl(u) {
  const mf = await resolveMediaFirePage(u);
  if (mf) return { url: mf, verified: await verifyDirectFile(mf) };
  const renditions = expandBunnyDirect(u);
  if (renditions.length) {
    const verdicts = await Promise.all(renditions.map(async (d) => ({ d: d, ok: await verifyDirectFile(d) })));
    const winner = verdicts.find(function (v) { return v.ok; });
    if (winner) return { url: winner.d, verified: true };
  }
  if (isDirectFileUrl(u) && !isPageFamilyUrl(u)) {
    return { url: u, verified: await verifyDirectFile(u) };
  }
  if (isPageFamilyUrl(u) && (await verifyDirectFile(u))) return { url: u, verified: true };
  return { url: u, verified: false };
}

/* Slug-based resolution: same catalog cache and match order as the watch page
   (slugify(title), then numeric id). URL priority per row:
   selected part/episode dl > downloadOverride > downloadUrl > watchUrl >
   telegramUrl, with direct-file candidates preferred over embed pages. */
async function resolveBySlug(slug, part) {
  const rows = await fetchCatalogRows();
  if (!rows || !rows.length) return { row: null, url: "" };
  const want = String(slug || "").toLowerCase().replace(/^-+|-+$/g, "");
  const row = findRowByWatchSlug(rows, want)[0]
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
  const seen = new Set();
  const candUrls = cand.map(resolveDirectFile).filter(function (u) {
    if (!/^https?:\/\//i.test(u) || seen.has(u)) return false;
    seen.add(u);
    return true;
  });
  /* Verify every file candidate IN PARALLEL (priority order preserved: the
     first candidate in Bunny-then-direct order that verified wins). Serial
     probing let one dead host stall the click for 6s per Referer level. */
  const fileCandidates = [];
  for (const u of candUrls) {
    for (const d of expandBunnyDirect(u)) {
      if (seen.has(d)) continue;
      seen.add(d);
      fileCandidates.push(d);
    }
  }
  const pageFallbacks = [];
  for (const u of candUrls) {
    if (isDirectFileUrl(u) && !isPageFamilyUrl(u)) fileCandidates.push(u);
    else pageFallbacks.push(u);
  }
  if (fileCandidates.length) {
    const verdicts = await Promise.all(fileCandidates.map(async (u) => ({ u: u, ok: await verifyDirectFile(u) })));
    const winner = verdicts.find(function (v) { return v.ok; });
    if (winner) return { row: row, url: winner.u, verified: true };
  }
  /* MediaFire pages resolve to fresh direct links at click time; page-family
     links sometimes DO stream the file once requested with the right Referer
     — only open the page when both fail. */
  if (pageFallbacks.length) {
    const mfVerdicts = await Promise.all(pageFallbacks.map(async (u) => {
      const mf = await resolveMediaFirePage(u);
      if (mf && (await verifyDirectFile(mf))) return mf;
      if (isPageFamilyUrl(u) && (await verifyDirectFile(u))) return u;
      return "";
    }));
    const mfHit = mfVerdicts.find(Boolean);
    if (mfHit) return { row: row, url: mfHit, verified: true };
  }
  return { row: row, url: pageFallbacks[0] || "", verified: false };
}

module.exports = async (req, res) => {
  if (require("../shield").blocked(req)) { res.statusCode = 403; res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.end("Forbidden"); return; }
  try {
    const u = String((req.query && req.query.u) || "");
    const slug = String((req.query && req.query.slug) || "").trim();
    const part = String((req.query && req.query.part) || "");
    const probe = String((req.query && req.query.probe) || "") === "1";
    let f = String((req.query && req.query.f) || "");
    let target = "";
    let targetVerified = false;
    if (/^https?:\/\//i.test(u)) {
      target = resolveDirectFile(decodeSafelink(u) || u);
      /* Page-family links and Bunny embeds/playlists passed by URL are
         resolved exactly like slug rows: Bunny converts to a verified MP4
         rendition, page families stream only when verification passes. */
      if (target && (isPageFamilyUrl(target) || expandBunnyDirect(target).length)) {
        const vr = await resolveVerifiedUrl(target);
        target = vr.url;
        targetVerified = vr.verified;
      } else {
        targetVerified = !!target && isDirectFileUrl(target) && !isPageFamilyUrl(target);
      }
    } else if (slug) {
      const r = await resolveBySlug(slug, part);
      target = r.url;
      targetVerified = !!r.verified;
      if (!f && r.row) f = String(r.row.title || "") + "-Camaflix.mp4";
    }
    let downloadable = !!target && (targetVerified || (isDirectFileUrl(target) && !isPageFamilyUrl(target)));
    if (target && !downloadable) {
      const resolved = await resolveToDirectMp4(target);
      if (resolved && resolved.url && resolved.verified) {
        target = resolved.url;
        targetVerified = true;
        downloadable = true;
      }
    }
    const probeReply = function (obj, status) {
      res.statusCode = status || 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify(obj));
    };
    if (!target) {
      if (probe) { probeReply({ ok: false, mode: "none" }); return; }
      res.status(400).send("Missing or invalid download source");
      return;
    }
    if (!downloadable) {
      /* Embed/landing hosts (youtube, vimeo, mega, mediafire, stream pages):
         no file bytes to proxy, so hand the visitor to the host's page via a
         302 instead of delivering an HTML page disguised as a video. */
      if (probe) { probeReply({ ok: true, mode: "page", url: target }); return; }
      res.statusCode = 302;
      res.setHeader("Location", target);
      res.end();
      return;
    }
    if (probe) { probeReply({ ok: true, mode: "file" }); return; }
    const host = (target.match(/^https?:\/\/([^\/?#]+)/i) || [])[1] || "";
    const hostParts = host.split(".");
    const parentHost = hostParts.length > 2 ? hostParts.slice(1).join(".") : "";
    const baseHeaders = {
      "user-agent": "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
    };
    /* Forward the browser's Range request so downloads can pause/resume and
       seek: without this the function streams one whole file per request and
       The 60s cap kills long downloads mid-file. */
    const clientRange = String((req.headers && (req.headers.range || req.headers.Range)) || "").trim();
    if (clientRange) baseHeaders.range = clientRange;
    /* Hotlink-protected file hosts only serve their files with a Referer from
       their own site — a visitor's browser gets 403 because ours is a
       cross-origin page. Escalate: no Referer, then the host's own root, then
       the registrable parent root (media.agasobanuyenow.com rejects its own
       subdomain but accepts https://agasobanuyenow.com/). */
    const referers = ["", "https://" + host + "/", parentHost ? "https://" + parentHost + "/" : ""];
    let upstream = null;
    for (let i = 0; i < referers.length; i++) {
      const headers = referers[i] ? { ...baseHeaders, referer: referers[i] } : baseHeaders;
      upstream = await fetch(target, { redirect: "follow", headers, signal: AbortSignal.timeout(15000) });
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
    res.setHeader("Accept-Ranges", "bytes");
    if (clientRange && upstream.status === 206) {
      res.statusCode = 206;
      const cr = upstream.headers.get("content-range");
      if (cr) res.setHeader("Content-Range", cr);
    }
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

/* ==================== Shared indirect -> direct MP4 resolver ====================
   resolveToDirectMp4(rawUrl) turns ANY catalog link (Drive share, Bunny embed,
   MediaFire / BurstCloud / AnonSharing / Vibuxer / HgCloud / Audinifer /
   Hanerix landing page, generic HTML5/JWPlayer/Plyr page) into a verified
   direct .mp4 URL. Used by /api/download at click time AND by
   scripts/resolve-db-downloads.mjs to pre-resolve links in Supabase before
   users ever click. Zero new dependencies. */

const GENERIC_UA = "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
const LANDING_TIMEOUT_MS = 8000;
const MAX_CANDIDATE_PROBES = 8;

/* Classic Dean-Edwards packer: eval(function(p,a,c,k,e,d){...}('payload',radix,count,'k1|k2|...'.split('|'))) */
function unpackPackedScripts(html) {
  const scripts = [];
  const re = /eval\(function\(p,a,c,k,e,[a-z]*\)\{[\s\S]*?\}\(\s*(['"])([\s\S]*?)\1\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(['"])([\s\S]*?)\5\.split\(\s*(['"])([\s\S]*?)\7\s*\)/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    try {
      const p = m[2];
      const a = parseInt(m[3], 10) || 10;
      const k = m[6].split(m[8] || "|");
      let out = p;
      for (let c = k.length - 1; c >= 0; c--) {
        if (!k[c]) continue;
        out = out.replace(new RegExp("\\b" + c.toString(a).replace(/[$]/g, "\\$") + "\\b", "g"), k[c]);
      }
      scripts.push(out);
    } catch (e) { /* skip malformed packer payloads */ }
  }
  return scripts;
}

/* Pull every plausible media URL out of a landing page: plain .mp4 URLs,
   <video>/<source> tags, player config file:/src:/sources: entries,
   <a download>/<a href=.mp4> links, atob() payloads and packed-eval scripts. */
function extractMediaCandidates(html, baseUrl) {
  const found = [];
  const seen = new Set();
  const push = (raw) => {
    if (!raw) return;
    const u = String(raw).replace(/\\\//g, "/").trim();
    if (!u || u.length > 2048) return;
    try {
      const abs = new URL(u, baseUrl).href;
      if (!/^https?:/i.test(abs) || seen.has(abs)) return;
      seen.add(abs);
      found.push(abs);
    } catch (e) { /* not a URL */ }
  };
  let m;
  const fileRe = /https?:\/\/[^\s"'<>()\\]+?\.(?:mp4|mkv|webm|m4v|mov)(?:\?[^\s"'<>()\\]*)?/gi;
  while ((m = fileRe.exec(html))) push(m[0]);
  const tagRe = /<(?:video|source)\b[^>]*?\ssrc\s*=\s*["']([^"']+)["']/gi;
  while ((m = tagRe.exec(html))) push(m[1]);
  const cfgRe = /(?:\bfile\b|\bsrc\b)\s*:\s*["']([^"']+\.(?:mp4|mkv|webm|m4v|mov)[^"']*)["']/gi;
  while ((m = cfgRe.exec(html))) push(m[1]);
  const aRe = /<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>/gi;
  while ((m = aRe.exec(html))) {
    if (/\bdownload\b/i.test(m[0]) || /\.(?:mp4|mkv|webm|m4v|mov)(?:\?|#|$)/i.test(m[1])) push(m[1]);
  }
  const atobRe = /atob\(\s*["']([A-Za-z0-9+/=]+)["']\s*\)/g;
  while ((m = atobRe.exec(html))) {
    try {
      const dec = Buffer.from(m[1], "base64").toString("utf8");
      if (/^https?:\/\//i.test(dec)) push(dec);
    } catch (e) { /* bad base64 */ }
  }
  for (const script of unpackPackedScripts(html)) {
    let mm;
    const re2 = /https?:\/\/[^\s"'<>()\\]+?\.(?:mp4|mkv|webm|m4v|mov)(?:\?[^\s"'<>()\\]*)?/gi;
    while ((mm = re2.exec(script))) push(mm[0]);
  }
  return found;
}

/* Fetch a landing page with browser-like headers and harvest candidate media
   URLs. Referer is the raw page URL itself (what a real visitor would send). */
async function extractFromLandingPage(u) {
  let html = "";
  let finalUrl = u;
  try {
    const res = await fetch(u, {
      redirect: "follow",
      headers: { "user-agent": GENERIC_UA, "referer": u, "accept": "text/html,application/xhtml+xml,*/*;q=0.8" },
      signal: AbortSignal.timeout(LANDING_TIMEOUT_MS),
    });
    finalUrl = res.url || u;
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    if (/^text\/html|^application\/javascript|^text\/plain/i.test(ct)) {
      html = await res.text();
    } else if (!/^application\/json/i.test(ct)) {
      /* The landing URL itself served file bytes - treat it as the direct link. */
      try { if (res.body) await res.body.cancel(); } catch (eCancel) {}
      const ok = await verifyDirectFile(finalUrl);
      return { url: ok ? finalUrl : "", verified: ok };
    } else {
      try { if (res.body) await res.body.cancel(); } catch (eCancel) {}
    }
  } catch (e) {
    return { url: "", verified: false };
  }
  if (!html) return { url: "", verified: false };
  const candidates = extractMediaCandidates(html, finalUrl);
  let probed = 0;
  for (const c of candidates) {
    if (probed >= MAX_CANDIDATE_PROBES) break;
    probed += 1;
    if (await verifyDirectFile(c)) return { url: c, verified: true };
  }
  return { url: candidates[0] || "", verified: false };
}

/* Resolve ONE raw catalog link into a verified direct media URL.
   Returns { input, url, verified, kind } where kind is one of:
     direct | drive | bunny | mediafire | page | none | invalid
   "verified" always means a Range: bytes=0-1 probe returned 200/206 with a
   non-HTML content-type (verifyDirectFile). */
async function resolveToDirectMp4(rawUrl) {
  const s = String(rawUrl || "").trim();
  if (!/^https?:\/\//i.test(s)) return { input: s, url: "", verified: false, kind: "invalid" };

  /* 1) Safelink decode + Drive share -> usercontent direct form. */
  const normalized = resolveDirectFile(s);
  if (/drive\.usercontent\.google\.com\/download/i.test(normalized) && normalized !== s) {
    const ok = await verifyDirectFile(normalized);
    return { input: s, url: normalized, verified: ok, kind: "drive" };
  }

  /* 2) Bunny embeds/playlists -> direct MP4 renditions (1080p first). */
  const renditions = expandBunnyDirect(normalized);
  if (renditions.length) {
    for (const d of renditions) {
      if (await verifyDirectFile(d)) return { input: s, url: d, verified: true, kind: "bunny" };
    }
    return { input: s, url: renditions[0], verified: false, kind: "bunny" };
  }

  /* 3) MediaFire file pages -> fresh session-bound direct link. */
  if (/^https:\/\/(?:www\.)?mediafire\.com\//i.test(normalized)) {
    const mf = await resolveMediaFirePage(normalized);
    if (mf) {
      const ok = await verifyDirectFile(mf);
      return { input: s, url: mf, verified: ok, kind: "mediafire" };
    }
    return { input: s, url: "", verified: false, kind: "mediafire" };
  }

  /* 4) Already a direct file URL: just verify it (24h cached probe). */
  if (isDirectFileUrl(normalized) && !isPageFamilyUrl(normalized)) {
    const ok = await verifyDirectFile(normalized);
    return { input: s, url: normalized, verified: ok, kind: "direct" };
  }

  /* 5) Everything else is a landing/embed page: fetch + extract + verify. */
  const page = await extractFromLandingPage(normalized);
  return { input: s, url: page.url, verified: page.verified, kind: "page" };
}

/* Shared with lib/api/watch.js so the Download control applies the exact
   same Drive-normalization and direct-file rules as this proxy. */
module.exports.resolveDirectFile = resolveDirectFile;
module.exports.resolveToDirectMp4 = resolveToDirectMp4;
module.exports.extractMediaCandidates = extractMediaCandidates;
module.exports.isDirectFileUrl = isDirectFileUrl;
module.exports.isPageFamilyUrl = isPageFamilyUrl;
module.exports.expandBunnyDirect = expandBunnyDirect;
module.exports.resolveMediaFirePage = resolveMediaFirePage;
