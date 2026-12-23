/* Full-catalog XML sitemap: uses the shared cached catalog fetcher
   (lib/layout fetchCatalogRows) which has in-process caching + edge caching,
   so Supabase is hit at most once per 5 minutes instead of per request. */

const { fetchCatalogRows } = require("../../lib/layout");

export const revalidate = 86400;

const SITE = (String(process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "")) || "https://watch.camaflixfilms.workers.dev";

const GENRES = ["action", "romance", "horror", "indian", "cartoon", "scifi", "drama", "comedy"];

function slugify(name) {
  return String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export default async function sitemap() {
  const now = new Date().toISOString().slice(0, 10);

  const urls = [
    { url: SITE + "/", lastModified: now, changeFrequency: "daily", priority: 1.0 },
    { url: SITE + "/movies", lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: SITE + "/series", lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: SITE + "/abasobanuzi", lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: SITE + "/vip", lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    { url: SITE + "/about", lastModified: now, changeFrequency: "monthly", priority: 0.5 },
    { url: SITE + "/privacy", lastModified: now, changeFrequency: "monthly", priority: 0.3 },
    { url: SITE + "/terms", lastModified: now, changeFrequency: "monthly", priority: 0.3 },
    { url: SITE + "/dmca", lastModified: now, changeFrequency: "monthly", priority: 0.3 },
  ];

  GENRES.forEach(function (g) {
    urls.push({ url: SITE + "/movies?genre=" + g, lastModified: now, changeFrequency: "weekly", priority: 0.7 });
  });

  try {
    const rows = await fetchCatalogRows();
    const seenTitles = new Set();
    const seenDubbers = new Set();
    /* Multi-dubber titles need one URL per dubbing: count distinct dubbers
       per title slug first, then emit "-by-<dubber>" URLs for every version
       (plus the plain slug, which routes to the newest row). */
    const dubbersByTitle = {};
    (rows || []).forEach(function (m) {
      const t = slugify(m && m.title);
      if (!t) return;
      const d = slugify(m && m.dubber) || "-";
      (dubbersByTitle[t] = dubbersByTitle[t] || {})[d] = 1;
    });
    (rows || []).forEach(function (m) {
      const t = slugify(m && m.title);
      const isSeries = String(m.type || "").toLowerCase() === "series";
      const base = SITE + (isSeries ? "/series/" : "/watch/");
      if (t && !seenTitles.has(t)) {
        seenTitles.add(t);
        urls.push({
          url: base + t,
          lastModified: String(m.created_at || "").slice(0, 10) || now,
          changeFrequency: "weekly",
          priority: 0.8,
        });
      }
      if (t && Object.keys(dubbersByTitle[t] || {}).length > 1) {
        const d = slugify(m && m.dubber);
        if (d) {
          const full = t + "-by-" + d;
          if (!seenTitles.has(full)) {
            seenTitles.add(full);
            urls.push({
              url: base + full,
              lastModified: String(m.created_at || "").slice(0, 10) || now,
              changeFrequency: "weekly",
              priority: 0.8,
            });
          }
        }
      }
      const d = String((m && m.dubber) || "").trim();
      const ds = slugify(d);
      if (ds && !seenDubbers.has(ds)) {
        seenDubbers.add(ds);
        urls.push({ url: SITE + "/umusobanuzi/" + ds, lastModified: now, changeFrequency: "weekly", priority: 0.75 });
      }
    });
  } catch (e) {}

  return urls;
}
