const { SITE, fetchCatalogRows } = require("../lib/layout");

function esc(s) {
  return String(s == null ? "" : s)
    .split("&").join("&amp;").split("<").join("&lt;").split(">").join("&gt;")
    .split('"').join("&quot;").split("'").join("&apos;");
}

function dubberSlugOf(name) {
  return String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

module.exports = async (req, res) => {
  const rows = await fetchCatalogRows();
  const now = new Date().toISOString().slice(0, 10);

  const urls = [];
  urls.push(["/", now, "daily", "1.0"]);
  urls.push(["/movies", now, "daily", "0.9"]);
  urls.push(["/series", now, "daily", "0.9"]);
  urls.push(["/interpreters", now, "weekly", "0.8"]);
  urls.push(["/about", now, "monthly", "0.5"]);
  urls.push(["/vip", now, "weekly", "0.6"]);

  const seenSlugs = new Set();
  (rows || []).forEach(function (m) {
    const slug = String(m && m.title || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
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
    urls.push(["/interpreter/" + ds, now, "weekly", "0.7"]);
  });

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
};
