const { SITE, fetchCatalogRows } = require("../lib/layout");
const { slugify } = require("../lib/slug");

function esc(s) {
  return String(s == null ? "")
    .split("&").join("&amp;").split("<").join("&lt;").split(">").join("&gt;")
    .split('"').join("&quot;").split("'").join("&#39;");
}

function dubberSlugOf(name) {
  return String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

module.exports = async (req, res) => {
  let urls = [];
  const now = new Date().toISOString().slice(0, 10);
  try {
    return await buildSitemap(req, res, urls, now);
  } catch (e) {
    // Never 500: fall back to the static pages so Google always gets a valid sitemap
    try {
      [["/", now, "daily", "1.0"], ["/movies", now, "daily", "0.9"], ["/series", now, "daily", "0.9"],
       ["/abasobanuzi", now, "weekly", "0.8"], ["/vip", now, "weekly", "0.6"], ["/about", now, "monthly", "0.5"]]
        .forEach(function (u) { urls.push(u); });
      return sendXml(res, urls, now);
    } catch (e2) {
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/xml; charset=utf-8");
      res.end('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n</urlset>');
    }
  }
};

async function buildSitemap(req, res, urls, now) {
  const rows = await fetchCatalogRows();
  const now = new Date().toISOString().slice(0, 10);

  const urls = [];
  // Static pages
  urls.push(["/", now, "daily", "1.0"]);
  urls.push(["/movies", now, "daily", "0.9"]);
  urls.push(["/series", now, "daily", "0.9"]);
  urls.push(["/abasobanuzi", now, "weekly", "0.8"]);
  urls.push(["/favorites", now, "weekly", "0.4"]);
  urls.push(["/vip", now, "weekly", "0.6"]);
  urls.push(["/about", now, "monthly", "0.5"]);
  urls.push(["/privacy", now, "monthly", "0.3"]);
  urls.push(["/terms", now, "monthly", "0.3"]);

  // Genre collection pages (one per genre found in the catalog)
  const seenGenres = new Set();
  (rows || []).forEach(function (m) {
    const raw = [].concat(Array.isArray(m && m.genres) ? m.genres : [], m && m.genre ? [m.genre] : []);
    raw.forEach(function (g) {
      String(g || "").split(",").forEach(function (p) {
        const name = p.trim();
        const gs = slugify(name);
        if (!name || !gs || seenGenres.has(gs.toLowerCase())) return;
        seenGenres.add(gs.toLowerCase());
        urls.push(["/genre/" + gs, now, "weekly", "0.7"]);
      });
    });
  });

  // Watch pages (one per title)
  const seenSlugs = new Set();
  (rows || []).forEach(function (m) {
    const slug = slugify(m && m.title);
    if (!slug || seenSlugs.has(slug)) return;
    seenSlugs.add(slug);
    urls.push(["/watch/" + slug, (m.created_at || "").slice(0, 10) || now, "weekly", "0.8"]);
  });

  // Interpreter profile pages (one per dubber)
  const seenDubbers = new Set();
  (rows || []).forEach(function (m) {
    const d = (m && m.dubber || "").trim();
    if (!d) return;
    const ds = dubberSlugOf(d);
    if (!ds || seenDubbers.has(ds)) return;
    seenDubbers.add(ds);
    urls.push(["/umusobanuzi/" + ds, now, "weekly", "0.7"]);
  });

  return sendXml(res, urls, now);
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
  res.setHeader("Cache-Control", "s-maxage=600, stale-while-revalidate=1800");
  res.end(xml);
}
