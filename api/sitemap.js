const { slugify } = require("../lib/slug");

const SUPABASE_URL = "https://tawnugozqkjukpchjehd.supabase.co";
const SUPABASE_KEY = "sb_publishable_yVYvE080G-suCy5cmjFPkw_iWxaKrGD";
const SITE = "https://camaflix.vercel.app";

function originFor(req) {
  const host = req.headers && (req.headers["x-forwarded-host"] || req.headers.host);
  if (!host) return SITE;
  const proto = (req.headers["x-forwarded-proto"] || "https").split(",")[0];
  return proto + "://" + host;
}

module.exports = async (req, res) => {
  const SITE = originFor(req);
  try {
    const r = await fetch(
      SUPABASE_URL + "/rest/v1/movies?select=title&order=created_at.desc&limit=1000",
      { headers: { apikey: SUPABASE_KEY, Authorization: "Bearer " + SUPABASE_KEY } }
    );
    const rows = r.ok ? await r.json() : [];
    const seen = new Set();
    const urls = [];
    urls.push(
      "  <url><loc>" + SITE + "/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>"
    );
    for (const row of rows) {
      const slug = slugify(row.title);
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      urls.push(
        "  <url><loc>" + SITE + "/m/" + slug + "</loc><changefreq>weekly</changefreq><priority>0.8</priority></url>"
      );
    }
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/xml; charset=utf-8");
    res.setHeader("Cache-Control", "s-maxage=3600, stale-while-revalidate");
    res.end('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls.join("\n") + "\n</urlset>");
  } catch (e) {
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/xml; charset=utf-8");
    res.end('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>' + SITE + "/</loc></url>\n</urlset>");
  }
};
