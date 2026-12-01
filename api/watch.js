const fs = require("fs");
const path = require("path");
const { slugify } = require("../lib/slug");
const { videoSource } = require("../lib/player");

const SUPABASE_URL = "https://tawnugozqkjukpchjehd.supabase.co";
const SUPABASE_KEY = "sb_publishable_yVYvE080G-suCy5cmjFPkw_iWxaKrGD";
const CANONICAL_HOST = "https://camaflixfilms.vercel.app";

const FIELDS = 'select=title,img,"desc",dubber,year,rating,type,created_at,coming_soon,trailer,"watchUrl"&limit=2000';

function esc(s) {
  return String(s == null ? "" : s)
    .split("&").join("&amp;").split("<").join("&lt;").split(">").join("&gt;")
    .split('"').join("&quot;").split("'").join("&#39;");
}

function shellPath() {
  return path.join(__dirname, "..", "index.html");
}

// WhatsApp/Facebook link previews fetch og:image directly; raw Drive file URLs are HTML pages,
// so convert them to Drive's thumbnail endpoint (public raw image bytes), like client posterUrl().
function posterFor(img, site) {
  const u = String(img || "").trim();
  if (!u) return site + "/icon-512.png";
  if (u.indexOf("drive.google.com") !== -1 || u.indexOf("googleusercontent.com") !== -1 || /^[-\w]{20,}$/.test(u)) {
    const id = u.match(/[-\w]{20,}/);
    if (id) return "https://drive.google.com/thumbnail?id=" + id[0] + "&sz=w600";
  }
  if (u.indexOf("http") === 0) return u;
  return site + (u.charAt(0) === "/" ? u : "/" + u);
}

function injectHeroMeta(html, tags) {
  let out = String(html);
  out = out.replace(/<title>[\s\S]*?<\/title>/i, "<title>" + esc(tags.title) + "</title>");
  if (tags.ogType) {
    out = out.replace(/(<meta property="og:type" content=")[^"]*(")/i, "$1" + esc(tags.ogType).split("$").join("$$") + "$2");
  }
  out = out.replace(/(<link rel="canonical" href=")[^"]*(")/i, "$1" + esc(tags.url).split("$").join("$$") + "$2");
  const swaps = [
    [/(<meta property="og:title" content=")[^"]*(")/i, tags.ogTitle],
    [/(<meta property="og:description" content=")[^"]*(")/i, tags.desc],
    [/(<meta property="og:url" content=")[^"]*(")/i, tags.url],
    [/(<meta property="og:image" content=")[^"]*(")/i, tags.image],
    [/(<meta name="twitter:title" content=")[^"]*(")/i, tags.ogTitle],
    [/(<meta name="twitter:image" content=")[^"]*(")/i, tags.image]
  ];
  swaps.forEach(function (sw) {
    out = out.replace(sw[0], "$1" + esc(sw[1]).split("$").join("$$") + "$2");
  });
  return out.replace(/<\/head>/i, tags.headExtra + "</head>");
}

// Catalog rows are shared across warm invocations so WhatsApp's crawler (short
// fetch timeout) always gets a fast response; one retry guards transient errors.
let _rowsCache = { rows: null, at: 0 };
async function fetchCatalogRows() {
  if (_rowsCache.rows && Date.now() - _rowsCache.at < 60000) return _rowsCache.rows;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(SUPABASE_URL + "/rest/v1/movies?" + FIELDS, {
        headers: { apikey: SUPABASE_KEY, Authorization: "Bearer " + SUPABASE_KEY }
      });
      if (r.ok) {
        const rows = await r.json();
        if (Array.isArray(rows) && rows.length) {
          _rowsCache.rows = rows;
          _rowsCache.at = Date.now();
          return rows;
        }
      }
    } catch (e) {}
    if (i === 0) { await new Promise(function (res) { setTimeout(res, 400); }); }
  }
  return _rowsCache.rows || [];
}

module.exports = async (req, res) => {
  let html = null;
  try {
    html = await fs.promises.readFile(shellPath(), "utf8");
  } catch (e) {}

  const url = String(req.url || "").split("?")[0];
  const seg = url.split("/").filter(Boolean);
  const kind = (seg[1] || "").toLowerCase();
  const slug = String(seg[2] || "").toLowerCase().replace(/^-+|-+$/g, "");
  const season = seg[3] || "";
  const epArg =parseInt(seg[4], 10) || parseInt(seg[3], 10) || 0;

  const SITE = CANONICAL_HOST;

  const notFound = function () {
    if (html == null) { res.statusCode = 302; res.setHeader("Location", SITE + "/"); return res.end(); }
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.end(html);
  };

  if (!slug || !html) { return notFound(); }
  if (kind !== "movie" && kind !== "tv" && kind !== "series") { return notFound(); }

  const watchUrl = SITE + "/watch/" + (kind === "movie" ? "movie" : "tv") + "/" + slug +
    (kind === "movie" ? "" : "/" + (season || "1") + "/" + (epArg || 1));

  const rows = await fetchCatalogRows();
  const m = rows.find(function (row) { return slugify(row.title) === slug; }) || null;

  if (m) {
    const title = m.title || "Camaflix Films";
    const isTv = kind !== "movie";
    const epLabel = isTv && epArg ? " Episode " + epArg : "";
    const desc = (m.desc || "").trim() ||
      title + " yasobanuwe mu Kinyarwanda na " + (m.dubber || "CamaFlix") + " — yirebe na download kuri Camaflix Films.";
    const poster = posterFor(m.img, SITE);
    const posterType = /\.png(\?|$)/i.test(poster) ? "image/png" : "image/jpeg";
    const isIconPoster = poster.indexOf("icon-512.png") !== -1;
    const posterW = isIconPoster ? "512" : "480";
    const posterH = isIconPoster ? "512" : "720";
    const src = videoSource(m);
    const catLabel = isTv ? "Series" : "Movies";
    const catUrl = SITE + (isTv ? "/series" : "/movies");
    const seasonNo = parseInt(season, 10) || 1;

    const videoNode = {
      "@type": "VideoObject",
      name: title + (epLabel ? epLabel : "") + " | Agasobanuwe mu Kinyarwanda",
      description: desc,
      thumbnailUrl: [poster],
      uploadDate: (m.created_at || new Date().toISOString()),
      embedUrl: (src && src.player) ? src.player : watchUrl,
      url: watchUrl,
      inLanguage: "rw"
    };

    const movieNode = {
      "@type": isTv ? "TVEpisode" : "Movie",
      "@id": watchUrl + "#movie",
      name: title,
      description: desc,
      image: poster,
      url: watchUrl,
      inLanguage: "rw",
      trailer: videoNode
    };
    if (m.created_at) { movieNode.datePublished = m.created_at; }
    if (isTv) {
      movieNode.partOfSeason = {
        "@type": "TVSeason",
        seasonNumber: seasonNo,
        partOfSeries: { "@type": "TVSeries", name: title, url: catUrl }
      };
      if (epArg) { movieNode.episodeNumber = epArg; }
    }

    const ld = {
      "@context": "https://schema.org",
      "@graph": [
        movieNode,
        {
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Home", item: SITE + "/" },
            { "@type": "ListItem", position: 2, name: catLabel, item: catUrl },
            { "@type": "ListItem", position: 3, name: title, item: watchUrl }
          ]
        }
      ]
    };

    const headExtra =
      '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">\n' +
      '<meta property="og:locale" content="rw_RW">\n' +
      '<meta property="og:image:secure_url" content="' + esc(poster) + '">\n' +
      '<meta property="og:image:type" content="' + posterType + '">\n' +
      '<meta property="og:image:width" content="' + posterW + '">\n' +
      '<meta property="og:image:height" content="' + posterH + '">\n' +
      '<meta property="og:image:alt" content="' + esc(title) + '">\n' +
      '<script type="application/ld+json">' + JSON.stringify(ld).split("<").join("\\u003c") + "</script>\n";
    const injected = injectHeroMeta(html, {
      title: title + (m.year ? " (" + m.year + ")" : "") + (epLabel ? epLabel : "") + " | Agasobanuwe mu Kinyarwanda | Camaflix Films",
      ogTitle: title + (m.year ? " (" + m.year + ")" : "") + (epLabel ? epLabel : "") + " | Agasobanuwe mu Kinyarwanda",
      desc: desc.slice(0, 300),
      url: watchUrl,
      image: poster,
      ogType: isTv ? "video.episode" : "video.movie",
      headExtra: headExtra
    });
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=600");
    res.setHeader("X-Robots-Tag", "index, follow, max-image-preview:large");
    return res.end(injected);
  }

  return notFound();
};
