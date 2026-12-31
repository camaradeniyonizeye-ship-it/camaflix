const { slugify, findRowByWatchSlug, findRowByNormalizedSlug } = require("../../slug");
const { fetchCatalogDual } = require("../../catalog-tables");
const { videoSource } = require("../../player");
const { groupCatalogRows, normalizeRows } = require("../../catalog-normalize");

const CANONICAL_HOST = (String(process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "")) || "https://watch.camaflixfilms.workers.dev";
const SITE = CANONICAL_HOST;

function originFor(req) {
  const host = req.headers && (req.headers["x-forwarded-host"] || req.headers.host);
  return CANONICAL_HOST;
}
const FIELDS = 'select=id,title,img,"desc",dubber,genre,year,country,rating,type,created_at,coming_soon,trailer,episodes,"watchUrl","downloadUrl","downloadOverride","telegramUrl"&limit=1000';

const BOT_RE = /(bot|crawl|slurp|spider|facebookexternalhit|embedly|lighthouse|headless|preview|whatsapp|twitterbot|slackbot|discordapp|google|bing|yandex|duckduck|baidu)/;

function esc(s) {
  return String(s == null ? "" : s)
    .split("&").join("&amp;").split("<").join("&lt;").split(">").join("&gt;")
    .split('"').join("&quot;").split("'").join("&#39;");
}

function pageFor(m, slug, SITE, allRows) {
  const src = videoSource(m);  const genres = String(m.genre || "").trim();
  const genreLinks = genres.split(",").map(g => g.trim()).filter(Boolean).map(g => {
    const gs = slugify(g);
    return gs ? '<a href="' + SITE + "/genre/" + esc(gs) + '" style="color:#FACC15">' + esc(g) + "</a>" : "";
  }).filter(Boolean).join(" \u2022 ");
  const title = m.title || "Camaflix Films";
  const desc = (m.desc || "").trim() ||
    title + " yasobanuwe mu Kinyarwanda na " + (m.dubber || "CamaFlix") + " — yirebe na download kuri Camaflix Films.";
  const poster = m.img ? m.img : SITE + "/icon-512.png";
  /* Site-wide poster background: blurred + dimmed, same as the hero. */
  const bgHtml = m.img
    ? '<div class="pbg" aria-hidden="true"><img src="' + esc(poster) + '" alt="" decoding="async" referrerpolicy="no-referrer"><span></span></div>\n'
    : "";
  const posterType = /\.png(\?|$)/i.test(poster) ? "image/png" : "image/jpeg";
  const isIconPoster = poster.indexOf("icon-512.png") !== -1;
  const posterW = isIconPoster ? "512" : "480";
  const posterH = isIconPoster ? "512" : "720";
  const year = m.year || "";
  const country = m.country || "";
  /* Meta tag pattern: YEAR • COUNTRY • GENRE (genre kept as links) — empty segments skipped */
  const metaParts = [String(year || "").trim(), String(country || "").trim()].filter(Boolean);
  if (genreLinks) metaParts.push(genreLinks);
  const metaLineHtml = metaParts.join(" \u2022 ");
  const dubber = m.dubber || "CamaFlix";
  const fullTitle = title + (year ? " (" + year + ")" : "");
  const isTvKind = m.type === "series" || (Array.isArray(m.episodes) && m.episodes.length > 0);
  const watch = SITE + (isTvKind ? "/watch/tv/" + slug + "/1/1" : "/watch/movie/" + slug);
  const ld = {
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name: title + " — Agasobanuye mu Kinyarwanda",
    description: desc,
    thumbnailUrl: [poster],
    uploadDate: (m.created_at || new Date().toISOString()),
    embedUrl: (src && src.player) ? src.player : watch,
    url: SITE + "/m/" + slug
  };
  const pool = Array.isArray(allRows) ? allRows.filter(r => r && slugify(r.title) && slugify(r.title) !== slug) : [];
  const mGenre = String(m.genre || "").toLowerCase();
  pool.sort((a, b) => {
    const as = String(a.genre || "").toLowerCase() === mGenre ? 0 : 1;
    const bs = String(b.genre || "").toLowerCase() === mGenre ? 0 : 1;
    return as - bs;
  });
  const related = pool.slice(0, 10).map(r =>
    '<a href="' + SITE + "/m/" + slugify(r.title) + '" style="display:inline-block;margin:4px 6px;padding:6px 12px;background:#161616;border:1px solid #333;border-radius:10px;color:#eee;text-decoration:none;font-size:13px">' + esc(r.title) + "</a>"
  ).join("\n");
  const relatedHtml = related
    ? '\n<h2 style="font-size:15px;margin:24px 0 8px">Ibindi bisobanuwe kuri CamaFlix</h2>\n<div style="max-width:560px">' + related + "</div>\n"
    : "";

  return '<!DOCTYPE html>\n<html lang="rw">\n<head>\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<title>' + esc(fullTitle) + " | Agasobanuye mu Kinyarwanda | Camaflix Films</title>\n" +
    '<meta name="description" content="' + esc(desc.slice(0, 300)) + '">\n' +
    '<link rel="canonical" href="' + SITE + "/m/" + slug + '">\n' +
    '<meta property="og:type" content="video.movie">\n' +
    '<meta property="og:title" content="' + esc(fullTitle + " | Agasobanuye mu Kinyarwanda") + '">\n' +
    '<meta property="og:description" content="' + esc(desc.slice(0, 300)) + '">\n' +
    '<meta property="og:image" content="' + esc(poster) + '">\n' +
    '<meta property="og:image:secure_url" content="' + esc(poster) + '">\n' +
    '<meta property="og:image:type" content="' + posterType + '">\n' +
    '<meta property="og:image:width" content="' + posterW + '">\n' +
    '<meta property="og:image:height" content="' + posterH + '">\n' +
    '<meta property="og:url" content="' + SITE + "/m/" + slug + '">\n' +
    '<meta name="twitter:card" content="summary_large_image">\n' +
    '<meta name="twitter:title" content="' + esc(fullTitle) + '">\n' +
    '<meta name="twitter:image" content="' + esc(poster) + '">\n' +
    '<meta name="robots" content="index, follow">\n' +
    '<script type="application/ld+json">' + JSON.stringify(ld).split("<").join("\\u003c") + "</script>\n" +
    '<style>body{background:#0a0a0a;color:#fff;font-family:system-ui,Arial,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;text-align:center;padding:24px}img{width:180px;border-radius:12px;display:block;margin:0 auto 14px}h1{font-size:20px;margin:6px 0}p{color:#bbb;max-width:460px;line-height:1.6}a{display:inline-block;margin-top:18px;background:#FACC15;color:#000;font-weight:900;padding:12px 22px;border-radius:12px;text-decoration:none;font-size:15px}.pbg{position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden}.pbg img{width:100%;height:100%;object-fit:cover;object-position:center 20%;filter:blur(34px) brightness(.3);transform:scale(1.15)}.pbg span{position:absolute;inset:0;background:linear-gradient(to bottom,rgba(10,10,10,.55),rgba(10,10,10,.75) 55%,rgba(10,10,10,.92))}.pbg~*{position:relative;z-index:1}</style>\n' +
    "</head>\n<body>\n" + bgHtml + "<div>\n" +
    '<img src="' + esc(poster) + '" alt="' + esc(title) + '">\n' +
    "<h1>" + esc(title) + "</h1>\n" +
    '<p style="color:#FACC15;font-weight:700">Yasobanuwe na <a href="' + esc(SITE + "/dubber/" + slugify(dubber)) + '" style="color:#FACC15">' + esc(dubber) + " — Kinyarwanda</a></p>\n" +
    (metaLineHtml ? "<p>" + metaLineHtml + "</p>\n" : "") +
    "<p>" + esc(desc.slice(0, 400)) + "</p>\n" +
    '<a href="' + esc(watch) + '">▶ YIREBE UBU kuri Camaflix Films</a>\n' +
    relatedHtml +
    "</div>\n</body>\n</html>";
}

// Catalog rows are shared across warm invocations so WhatsApp's crawler (short
// fetch timeout) always gets a fast response; one retry guards transient errors.
// PostgREST caps a single request at 1000 rows, so pages are fetched with
// offset until a short page ends the loop.
let _rowsCache = { rows: null, at: 0 };
async function fetchCatalogRows() {
  if (_rowsCache.rows && Date.now() - _rowsCache.at < 60000) return _rowsCache.rows;
  let all = null;
  for (let attempt = 0; attempt < 2 && !all; attempt++) {
    all = await fetchCatalogDual(FIELDS);
    if (all && !all.length) all = null;
    if (!all && attempt === 0) { await new Promise(function (res) { setTimeout(res, 400); }); }
  }
  if (all && all.length) {
    _rowsCache.rows = all;
    _rowsCache.at = Date.now();
    return all;
  }
  if (!_rowsCache.rows) {
    try {
      const fallback = require("../../catalog-fallback").loadFallbackRows();
      if (fallback.length) {
        _rowsCache.rows = groupCatalogRows(normalizeRows(fallback));
        _rowsCache.at = Date.now();
      }
    } catch (e) {}
  }
  return _rowsCache.rows || [];
}

module.exports = async (req, res) => {
  if (require("../../shield").blocked(req)) { res.statusCode = 403; res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.end("Forbidden"); return; }
  const SITE = originFor(req);
  const slug = String((req.query && req.query.slug) || "").toLowerCase().replace(/^-+|-+$/g, "");
  const ua = String(req.headers["user-agent"] || "").toLowerCase();
  const isBot = BOT_RE.test(ua);
  res.setHeader("Vary", "User-Agent");
  const deepLink = SITE + "/#movie-" + slug;

  if (!slug) { res.statusCode = 302; res.setHeader("Location", SITE + "/"); return res.end(); }

  try {
    const rows = await fetchCatalogRows();
    const m = findRowByWatchSlug(rows, slug)[0] ||
      findRowByNormalizedSlug(rows, slug)[0] ||
      rows.find(row => String(row.id) === slug) ||
      rows.find(row => slugify(row.title) === slug);

    if (!m) { res.statusCode = 302; res.setHeader("Location", SITE + "/"); return res.end(); }

    if (!isBot) {
      /* TV = rows explicitly typed as series; movies with parts stay movies. */
      const tvKind = String(m.type || "").toLowerCase() === "series";
      res.statusCode = 302;
      res.setHeader("Location", SITE + (tvKind ? "/watch/tv/" + slug + "/1/1" : "/watch/movie/" + slug));
      return res.end();
    }

    res.statusCode = 200;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=600");
    res.setHeader("X-Robots-Tag", "index, follow, max-image-preview:large");
    res.end(pageFor(m, slug, SITE, rows));
  } catch (e) {
    res.statusCode = 302;
    res.setHeader("Location", deepLink ? SITE + "/" : "/");
    res.end();
  }
};
