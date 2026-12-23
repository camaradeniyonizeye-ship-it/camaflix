/* Full-catalog XML sitemap: paginated 1,000-row Supabase loops so every
   movie, series and interpreter (3,300+ records) is indexed without
   hitting the PostgREST single-request limit. */

const SITE = (String(process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "")) || "https://camaflixfilms.camaradeniyonizeye.workers.dev";
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "https://tawnugozqkjukpchjehd.supabase.co";
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";

const GENRES = ["action", "romance", "horror", "indian", "cartoon", "scifi", "drama", "comedy"];

function slugify(name) {
  return String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

async function fetchAll(table, select) {
  const out = [];
  for (let off = 0; off < 100000; off += 1000) {
    try {
      const r = await fetch(SUPABASE_URL + "/rest/v1/" + table + "?select=" + select + "&limit=1000&offset=" + off, {
        headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + SUPABASE_ANON_KEY },
      });
      if (!r.ok) break;
      const rows = await r.json();
      if (!Array.isArray(rows)) break;
      out.push.apply(out, rows);
      if (rows.length < 1000) break;
    } catch (e) {
      break;
    }
  }
  return out;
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

  if (SUPABASE_ANON_KEY) {
    const rows = await fetchAll("movies", "title,type,dubber,created_at");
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
  }

  return urls;
}
