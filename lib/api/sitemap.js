const { SITE, fetchCatalogRows } = require("../layout");
const { slugify } = require("../slug");

function esc(s) {
  return String(s == null ? "" : s)
    .split("&").join("&amp;").split("<").join("&lt;").split(">").join("&gt;")
    .split('"').join("&quot;").split("'").join("&#39;");
}

function dubberSlugOf(name) {
  return String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function sendXml(res, urls, now) {
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map(function (u) {
      return "  <url>\n    <loc>" + esc(SITE + u[0]) + "</loc>\n" +
        (u[1] ? "    <lastmod>" + esc(u[1]) + "</lastmod>\n" : "") +
        (u[2] ? "    <changefreq>" + esc(u[2]) + "</changefreq>\n" : "") +
        (u[3] ? "    <priority>" + esc(u[3]) + "</priority>\n" : "") +
        "  </url>";
    }).join("\n") + "\n</urlset>";

  res.statusCode = 200;
  res.setHeader("Content-Type", "text/xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=600, s-maxage=600");
  res.end(xml);
}

function staticUrls(now) {
  return [
    ["/", now, "daily", "1.0"],
    ["/movies", now, "daily", "0.9"],
    ["/series", now, "daily", "0.9"],
    ["/abasobanuzi", now, "weekly", "0.8"],
    ["/about", now, "monthly", "0.5"],
    ["/vip", now, "weekly", "0.6"],
    ["/dmca", now, "monthly", "0.3"]
  ];
}

async function buildSitemap(urls, now) {
  const rows = await fetchCatalogRows();

  const seenSlugs = new Set();
  (rows || []).forEach(function (m) {
    const slug = slugify(m && m.title);
    if (!slug || seenSlugs.has(slug)) return;
    seenSlugs.add(slug);
    urls.push(["/watch/" + slug, (m.created_at || "").slice(0, 10) || now, "weekly", "0.8"]);
  });

  const seenDubbers = new Set();
  (rows || []).forEach(function (m) {
    const d = (m && m.dubber || "").trim();
    if (!d) return;
    const ds = dubberSlugOf(d);
    if (!ds || seenDubbers.has(ds)) return;
    seenDubbers.add(ds);
    urls.push(["/umusobanuzi/" + ds, now, "weekly", "0.7"]);
  });

  const seenGenres = new Set();
  (rows || []).forEach(function (m) {
    const g = String(m && m.genre || "");
    if (!g) return;
    g.split(",").forEach(function (part) {
      const name = part.trim();
      if (!name) return;
      const gs = slugify(name);
      if (!gs || seenGenres.has(gs)) return;
      seenGenres.add(gs);
      urls.push(["/genre/" + gs, now, "weekly", "0.6"]);
    });
  });
}

module.exports = async (req, res) => {
  if (require("../shield").blocked(req)) { res.statusCode = 403; res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.end("Forbidden"); return; }
  const now = new Date().toISOString().slice(0, 10);
  let urls = staticUrls(now);
  try {
    await buildSitemap(urls, now);
    sendXml(res, urls, now);
  } catch (e) {
    // Never 500: fall back to the static pages so Google always gets a valid sitemap
    try {
      sendXml(res, staticUrls(now), now);
    } catch (e2) {
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/xml; charset=utf-8");
      res.end('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n</urlset>');
    }
  }
};
