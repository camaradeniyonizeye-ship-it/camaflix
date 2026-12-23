const { slugify } = require("../../slug");
const { fetchCatalogDual } = require("../../catalog-tables");
const { ADNET_HEAD, ADNET_BANNER } = require("../../adnet");

const SUPABASE_URL = "https://tawnugozqkjukpchjehd.supabase.co";
const SUPABASE_KEY = "sb_publishable_yVYvE080G-suCy5cmjFPkw_iWxaKrGD";
const CANONICAL_HOST = (String(process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "")) || "https://camaflixfilms.camaradeniyonizeye.workers.dev";
const SITE = CANONICAL_HOST;
const MOVIES_Q = "/rest/v1/movies?select=title,img,\"desc\",genre,dubber,year,country,type,created_at,coming_soon&order=created_at.desc&limit=1000";

/* PostgREST caps a single request at 1000 rows; paginate until a short page.
   Dual-table: movies + series merged, movies-only fallback pre-migration. */
async function fetchAllMovies() {
  const merged = await fetchCatalogDual(MOVIES_Q.replace("/rest/v1/movies?", "").replace(/&offset=\d+$/, ""));
  if (merged) return merged;
  let all = [];
  for (let off = 0; ; off += 1000) {
    const r = await fetch(SUPABASE_URL + MOVIES_Q + "&offset=" + off, {
      headers: { apikey: SUPABASE_KEY, Authorization: "Bearer " + SUPABASE_KEY }
    });
    if (!r.ok) break;
    const rows = await r.json();
    if (!Array.isArray(rows) || !rows.length) break;
    all = all.concat(rows);
    if (rows.length < 1000) break;
  }
  return all;
}

function originFor(req) {
  const host = req.headers && (req.headers["x-forwarded-host"] || req.headers.host);
  return CANONICAL_HOST;
}

const BOT_RE = /(bot|crawl|slurp|spider|facebookexternalhit|embedly|lighthouse|headless|preview|whatsapp|twitterbot|slackbot|discordapp|google|bing|yandex|duckduck|baidu)/;

function esc(s) {
  return String(s == null ? "" : s)
    .split("&").join("&amp;").split("<").join("&lt;").split(">").join("&gt;")
    .split('"').join("&quot;").split("'").join("&#39;");
}

function genrePage(name, works, req, reqSlug) {
  const SITE = originFor(req);
  const url = SITE + "/genre/" + reqSlug;
  const appHash = SITE + "/#genre-" + reqSlug;
  /* Site-wide poster background: first title's poster, blurred + dimmed. */
  const bgPoster = works.length && works[0].img ? works[0].img : "";
  const bgHtml = bgPoster
    ? '<div class="pbg" aria-hidden="true"><img src="' + esc(bgPoster) + '" alt="" decoding="async" referrerpolicy="no-referrer"><span></span></div>\n'
    : "";
  const desc = "Reba " + works.length + " filime z'icyiciro " + name + " zasobanuwe mu Kinyarwanda kuri Camaflix Films — yirebe cyangwa download kubuntu.";
  const ld = [
    {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: name + " Movies — Agasobanuye mu Kinyarwanda",
      description: desc,
      url: url
    },
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: name + " — Agasobanuye mu Kinyarwanda",
      numberOfItems: works.length,
      itemListElement: works.slice(0, 500).map((m, i) => ({
        "@type": "ListItem",
        position: i + 1,
        url: SITE + "/m/" + slugify(m.title),
        name: m.title + (m.year ? " (" + m.year + ")" : "")
      }))
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: SITE + "/" },
        { "@type": "ListItem", position: 2, name: "Movies", item: SITE + "/movies" },
        { "@type": "ListItem", position: 3, name: name, item: url }
      ]
    }
  ];
  const ldHtml = ld.map(o =>
    '<script type="application/ld+json">' + JSON.stringify(o).split("<").join("\\u003c") + "</script>"
  ).join("\n");

  const cards = works.slice(0, 200).map(m => {
    const ms = slugify(m.title);
    if (!ms) return "";
    const poster = m.img ? esc(m.img) : esc(SITE + "/icon-512.png");
    const soon = !!(m.comingSoon || m.coming_soon);
    const dubSlug = m.dubber ? slugify(m.dubber) : "";
    const metaSegs = [m.year, m.country, m.genre || (Array.isArray(m.genres) ? m.genres.join(", ") : "")].map(x => String(x || "").trim()).filter(Boolean).map(x => esc(x)).join(" \u2022 ");
    return '<a class="mcard" href="/watch/' + esc(ms) + '">' +
      '<img src="' + poster + '" alt="' + esc(m.title) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.style.visibility=\'hidden\'">' +
      "<h3>" + esc(m.title) + (soon ? " &#9203;" : "") + "</h3>" +
      (metaSegs ? '<p>' + metaSegs + "</p>" : "") +
      (m.dubber ? '<span class="dub">&#127908; ' + esc(m.dubber) + "</span>" : "") +
      "</a>";
  }).filter(Boolean).join("\n");

  return '<!DOCTYPE html>\n<html lang="rw">\n<head>\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    "<title>" + esc(name) + " Movies | Agasobanuye mu Kinyarwanda | Camaflix Films</title>\n" +
    '<meta name="description" content="' + esc(desc) + '">\n' +
    '<meta name="robots" content="index, follow">\n' +
    '<link rel="canonical" href="' + esc(url) + '">\n' +
    '<link rel="icon" href="/icon-512.png">\n' +
    '<meta property="og:type" content="website">\n' +
    '<meta property="og:title" content="' + esc(name) + " Movies | Agasobanuye mu Kinyarwanda\">\n" +
    '<meta property="og:description" content="' + esc(desc) + '">\n' +
    '<meta property="og:url" content="' + esc(url) + '">\n' +
    '<meta name="twitter:card" content="summary_large_image">\n' +
    '<meta name="twitter:title" content="' + esc(name) + " Movies \u2014 Camaflix Films\">\n" +
    ldHtml + "\n" +
    "<style>" +
    "body{background:#0a0a0a;color:#fff;font-family:system-ui,Arial,sans-serif;margin:0;padding:0 16px 40px}" +
    "header{padding:18px 0 4px}header a.brand{color:#FACC15;font-size:22px;font-weight:900;text-decoration:none}" +
    ".topnav{display:flex;flex-wrap:wrap;gap:14px;padding:8px 0 14px;border-bottom:1px solid #222}" +
    ".topnav a{color:#eee;text-decoration:none;font-weight:700;font-size:14px}" +
    "h1{font-size:26px;margin:20px 0 4px}" +
    "p{color:#bbb;line-height:1.6;max-width:760px}" +
    "a.btn{display:inline-block;background:#FACC15;color:#000;font-weight:900;padding:12px 20px;border-radius:12px;text-decoration:none;margin:14px 0}" +
    ".grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:16px;margin-top:16px}" +
    ".mcard{color:#fff;text-decoration:none;background:#141414;border-radius:12px;overflow:hidden;display:block}" +
    ".mcard img{width:100%;aspect-ratio:2/3;object-fit:cover;display:block;background:#1c1c1c}" +
    ".mcard h3{font-size:14px;margin:8px 10px 2px}" +
    ".mcard p{font-size:12px;margin:0 10px 4px;color:#999}" +
    ".mcard .dub{display:block;color:#FACC15;font-size:12px;font-weight:800;margin:0 10px 10px;text-decoration:none}" +
    "footer{border-top:1px solid #222;margin-top:30px;padding-top:14px;color:#777;font-size:13px}" +
    "footer a{color:#FACC15;text-decoration:none;margin:0 6px}" +
    ".breadcrumb{display:flex;align-items:center;flex-wrap:wrap;gap:7px;padding:14px 2px 2px;font-size:13.5px;color:#8a8a8a}" +
    ".breadcrumb a{color:#c9c9c9;text-decoration:none;font-weight:600}" +
    ".breadcrumb a:hover{color:#FACC15}" +
    ".breadcrumb .crumb-sep{color:#555}" +
    ".breadcrumb .crumb-here{color:#fff;font-weight:800}" +
    ".pbg{position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden}.pbg img{width:100%;height:100%;object-fit:cover;object-position:center 20%;filter:blur(34px) brightness(.3);transform:scale(1.15)}.pbg span{position:absolute;inset:0;background:linear-gradient(to bottom,rgba(10,10,10,.55),rgba(10,10,10,.75) 55%,rgba(10,10,10,.92))}.pbg~*{position:relative;z-index:1}" +
    "</style>\n" +
    ADNET_HEAD + "\n" +
    "</head>\n<body>\n" +
    bgHtml +
    '<header><a class="brand" href="/">&#127916; Camaflix Films</a>' +
    '<nav class="topnav"><a href="/">Home</a><a href="/movies">Filime</a><a href="/series">Series</a><a href="/abasobanuzi">Abasobanuzi</a><a href="/vip">VIP</a></nav></header>\n' +
    '<nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a><span class="crumb-sep">\u203A</span><a href="/movies">Movies</a><span class="crumb-sep">\u203A</span><span class="crumb-here">' + esc(name) + "</span></nav>\n" +
    "<h1>&#127917; " + esc(name) + " Movies</h1>" +
    "<p>" + works.length + " filime n'amaseries ya \"" + esc(name) + "\" yasobanuwe mu Kinyarwanda. Kanda kuri filime ubone yose — kubuntu, nta konti.</p>" +
    '<a class="btn" href="' + esc(appHash) + '">\\u25b6 REBA NONAHA kuri Camaflix app</a>\n' +
    '<div class="grid">' + cards + "</div>\n" +
    ADNET_BANNER + "\n" +
    "<footer>" +
    '<p><a href="/movies">Filime zose</a> &middot; <a href="/series">Series</a> &middot; <a href="/abasobanuzi">Abasobanuzi</a> &middot; <a href="/">Home</a></p>' +
    "<p>&copy; 2026 Camaflix Films</p>" +
    "</footer>\n" +
    "</body>\n</html>";
}

module.exports = async (req, res) => {
  if (require("../../shield").blocked(req)) { res.statusCode = 403; res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.end("Forbidden"); return; }
  const reqSlug = String((req.query && req.query.slug) || "").toLowerCase().replace(/^-+|-+$/g, "");
  const ua = String(req.headers["user-agent"] || "").toLowerCase();
  const isBot = BOT_RE.test(ua);
  res.setHeader("Vary", "User-Agent");
  const SITE = originFor(req);

  if (!reqSlug) { res.statusCode = 302; res.setHeader("Location", SITE + "/movies"); return res.end(); }

  try {
    const rows = await fetchAllMovies();
    const works = rows.filter(m => String(m.genre || "").split(",").some(part => slugify(part.trim()) === reqSlug));
    const name = (() => {
      for (const m of works) {
        for (const part of String(m.genre || "").split(",")) {
          if (slugify(part.trim()) === reqSlug) return part.trim();
        }
      }
      return "";
    })();

    if (!name) { res.statusCode = 302; res.setHeader("Location", SITE + "/movies"); return res.end(); }

    if (!isBot) {
      /* Humans land straight on the real, crawlable, filtered catalog page
        (/movies?genre=Action pre-filters server-side and pre-selects the
        dropdown) instead of the old /#genre-<slug> SPA hash hop, which needed
        the whole catalog to load client-side before any filtering happened
        and often landed on the plain homepage - "filters fail". */
      res.statusCode = 302;
      res.setHeader("Location", SITE + "/movies?genre=" + encodeURIComponent(name));
      return res.end();
    }

    res.statusCode = 200;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600");
    res.setHeader("X-Robots-Tag", "index, follow, max-image-preview:large");
    res.end(genrePage(name, works, req, reqSlug));
  } catch (e) {
    res.statusCode = 302;
    res.setHeader("Location", SITE + "/movies");
    res.end();
  }
};
