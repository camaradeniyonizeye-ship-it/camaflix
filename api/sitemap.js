const { slugify } = require("../lib/slug");
const { videoSource } = require("../lib/player");

function esc(s) {
  return String(s == null ? "" : s)
    .split("&").join("&amp;").split("<").join("&lt;").split(">").join("&gt;")
    .split('"').join("&quot;").split("'").join("&apos;");
}

const SUPABASE_URL = "https://tawnugozqkjukpchjehd.supabase.co";
const SUPABASE_KEY = "sb_publishable_yVYvE080G-suCy5cmjFPkw_iWxaKrGD";
const CANONICAL_HOST = "https://camaflixfilms.vercel.app";
const SITE = CANONICAL_HOST;

function originFor(req) {
  const host = req.headers && (req.headers["x-forwarded-host"] || req.headers.host);
  return CANONICAL_HOST;
}

module.exports = async (req, res) => {
  const SITE = originFor(req);
  try {
    const r = await fetch(
      SUPABASE_URL + '/rest/v1/movies?select=title,img,"desc",dubber,genre,created_at,trailer,"watchUrl"&order=created_at.desc&limit=1000',
      { headers: { apikey: SUPABASE_KEY, Authorization: "Bearer " + SUPABASE_KEY } }
    );
    const rows = r.ok ? await r.json() : [];
    let dubRows = [];
    try {
      const rd = await fetch(
        SUPABASE_URL + '/rest/v1/dubbers?select=name,base_name&order=id.asc&limit=1000',
        { headers: { apikey: SUPABASE_KEY, Authorization: "Bearer " + SUPABASE_KEY } }
      );
      dubRows = rd.ok ? await rd.json() : [];
    } catch (eDub) {
      dubRows = [];
    }
    const seen = new Set();
    const urls = [];
    urls.push(
      "  <url><loc>" + SITE + "/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>"
    );
    const SECTIONS = [
      ["/movies", "daily", "0.9"],
      ["/series", "weekly", "0.7"],
      ["/interpreters", "weekly", "0.7"],
      ["/vip", "monthly", "0.6"],
      ["/about", "monthly", "0.4"],
      ["/privacy", "yearly", "0.3"],
      ["/terms", "yearly", "0.3"]
    ];
    for (const sec of SECTIONS) {
      urls.push(
        "  <url><loc>" + SITE + sec[0] + "</loc><changefreq>" + sec[1] + "</changefreq><priority>" + sec[2] + "</priority></url>"
      );
    }
    for (const row of rows) {
      const slug = slugify(row.title);
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      const title = row.title || "";
      const desc = String(row.desc || "").trim() ||
        title + " yasobanuwe mu Kinyarwanda na " + (row.dubber || "CamaFlix") + " — yirebe na download kuri Camaflix Films.";
      const src = videoSource(row);
      if (src) {
        const thumb = row.img || SITE + "/icon-512.png";
        const pub = row.created_at || new Date().toISOString();
        urls.push(
          "  <url><loc>" + SITE + "/m/" + slug + "</loc><changefreq>weekly</changefreq><priority>0.8</priority>\n" +
          "    <lastmod>" + esc(pub) + "</lastmod>\n" +
          "    <video:video>\n" +
          "      <video:thumbnail_loc>" + esc(thumb) + "</video:thumbnail_loc>\n" +
          "      <video:title>" + esc(title) + " — Agasobanuwe mu Kinyarwanda</video:title>\n" +
          "      <video:description>" + esc(desc.slice(0, 2000)) + "</video:description>\n" +
          (src.player
            ? "      <video:player_loc>" + esc(src.player) + "</video:player_loc>\n"
            : "      <video:content_loc>" + esc(src.content) + "</video:content_loc>\n") +
          "      <video:publication_date>" + esc(pub) + "</video:publication_date>\n" +
          "      <video:family_friendly>yes</video:family_friendly>\n" +
          "      <video:live>no</video:live>\n" +
          "    </video:video>\n" +
          "  </url>"
        );
      } else {
        const pub = row.created_at || new Date().toISOString();
        urls.push(
          "  <url><loc>" + SITE + "/m/" + slug + "</loc><changefreq>weekly</changefreq><priority>0.8</priority><lastmod>" + esc(pub) + "</lastmod></url>"
        );
      }
    }
    const dubSeens = new Set();
    const pushDub = (name) => {
      const ds = slugify(name);
      if (!ds || dubSeens.has(ds)) return;
      dubSeens.add(ds);
      urls.push(
        "  <url><loc>" + SITE + "/dubber/" + ds + "</loc><changefreq>weekly</changefreq><priority>0.6</priority></url>"
      );
    };
    for (const d of dubRows) pushDub(d.name);
    for (const row of rows) {
      if (row.dubber) pushDub(row.dubber);
    }
    const genreSeens = new Set();
    for (const row of rows) {
      const gs = slugify(String(row.genre || "").trim());
      if (!gs || genreSeens.has(gs)) continue;
      genreSeens.add(gs);
      urls.push(
        "  <url><loc>" + SITE + "/genre/" + gs + "</loc><changefreq>weekly</changefreq><priority>0.6</priority></url>"
      );
    }
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/xml; charset=utf-8");
    res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=60");
    res.end('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">\n' + urls.join("\n") + "\n</urlset>");
  } catch (e) {
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/xml; charset=utf-8");
    res.end('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>' + SITE + "/</loc></url>\n</urlset>");
  }
};
