#!/usr/bin/env node
/* scripts/export-whatsapp-posts.mjs — ready-to-paste WhatsApp Channel posts.

   Data discipline (strict): movies are read ONLY from SUPABASE_URL
   (Server 1, table public.movies); series are read ONLY from SUPABASE_2_URL
   (Server 2, table public.series). NO dual-reads across servers and no
   writes anywhere. When the DB env vars are absent (local run), it falls
   back to the matching bucket in data/catalog-fallback.json.

   Flags:
     --limit=20        max titles (default 20; 0 = all)
     --type=all        all | movies | series
     --slug=<slug>     export one specific title by its watch slug
     --query=<text>    export titles whose name contains <text>
     --out=<path>      base output path (default out/whatsapp-channel-posts);
                       writes <out>.txt and <out>.json

   Zero npm packages. Run: node scripts/export-whatsapp-posts.mjs          */

import fs from "node:fs";
import path from "node:path";

/* ----------------------------- CLI flags -------------------------------- */

function flag(name, def) {
  const hit = process.argv.find((a) => a.startsWith("--" + name + "="));
  return hit ? hit.split("=").slice(1).join("=") : def;
}
const LIMIT = (() => {
  const n = parseInt(flag("limit", "20"), 10);
  return Number.isFinite(n) && n > 0 ? n : 0; /* 0 = no cap */
})();
const TYPE = (flag("type", "all") || "all").toLowerCase();
const SLUG_FILTER = flag("slug", "").trim().toLowerCase();
const QUERY = flag("query", "").trim().toLowerCase();
const OUT_BASE = flag("out", "out/whatsapp-channel-posts").replace(/\.txt$|\.json$/, "");

const SITE = "https://camaflixfilms.vercel.app";
const S1_URL = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const S1_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const S2_URL = (process.env.SUPABASE_2_URL || "").replace(/\/+$/, "");
const S2_KEY = process.env.SUPABASE_2_SERVICE_ROLE_KEY || "";

/* ------------------------------ helpers --------------------------------- */

/* Mirrors lib/slug.js so /watch/<slug> links always resolve on the site. */
function slugify(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const DIRECT_FILE_RE = /\.(mp4|mkv|webm|m4v|mov)(?:[?#]|$)/i;
const PAGE_FAMILY_RE = /(^|\.)(anonsharing\.com|burstcloud\.co|vibuxer\.com)$/i;

function isDirectFileUrl(u) {
  return DIRECT_FILE_RE.test(String(u || ""));
}

/* Absolute https:// OG image: TMDB/Google/host URLs pass through (http
   upgraded), relative paths get the site prefix, nothing -> site icon. */
function absoluteOgImage(img) {
  const u = String(img || "").trim();
  if (!u) return SITE + "/icon-512.png";
  if (/^https:\/\//i.test(u)) return u;
  if (/^http:\/\//i.test(u)) return u.replace(/^http:/i, "https:");
  return SITE + (u.charAt(0) === "/" ? u : "/" + u);
}

function firstText(...vals) {
  for (const v of vals) {
    const s = String(v || "").trim();
    if (s) return s;
  }
  return "";
}

function shortDescription(desc, fallback) {
  let s = String(desc || "").replace(/\s+/g, " ").trim();
  if (!s) return fallback;
  if (s.length <= 220) return s;
  const cut = s.slice(0, 220);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 120 ? cut.slice(0, lastSpace) : cut).replace(/[,.;:]$/, "") + "…";
}

/* Direct .mp4 from the row when possible, otherwise the site's slug proxy
   (which resolves + verifies Bunny/MediaFire/landing pages at click time). */
function downloadLinkFor(row, slug) {
  const cand = firstText(row.downloadOverride, row.downloadUrl);
  if (/^https?:\/\//i.test(cand) && isDirectFileUrl(cand) && !PAGE_FAMILY_RE.test(cand)) {
    return cand.replace(/^http:/i, "https:");
  }
  return SITE + "/api/download?slug=" + encodeURIComponent(slug);
}

function pickOgImage(row) {
  return absoluteOgImage(firstText(row.og_image, row.backdrop, row.poster, row.img));
}

function pickGenre(row) {
  return firstText(row.genre, Array.isArray(row.genres) ? row.genres.join(", ") : "") || "—";
}

function pickCountry(row) {
  return firstText(row.country, Array.isArray(row.countries) ? row.countries.join(", ") : "") || "—";
}

/* ------------------------- data loading (strict) ------------------------- */

async function fetchTable(baseUrl, key, table) {
  const rows = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const res = await fetch(`${baseUrl}/rest/v1/${table}?select=*`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Range: `${offset}-${offset + pageSize - 1}`,
        Prefer: "count=exact",
      },
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) {
      throw new Error(`${table} fetch failed (offset ${offset}): HTTP ${res.status}`);
    }
    const chunk = await res.json();
    rows.push(...chunk);
    const total = Number((res.headers.get("content-range") || "").split("/")[1] || 0);
    if (!chunk.length || (total && rows.length >= total) || chunk.length < pageSize) break;
  }
  return rows;
}

function fallbackRows(kind) {
  const file = path.resolve("data/catalog-fallback.json");
  const fb = JSON.parse(fs.readFileSync(file, "utf8"));
  return Array.isArray(fb[kind]) ? fb[kind] : [];
}

async function loadBucket(kind, table, url, key) {
  if (url && key) {
    try {
      const rows = await fetchTable(url, key, table);
      console.log(`source: ${table} via Supabase (${url}) — ${rows.length} rows`);
      return { rows, source: "supabase" };
    } catch (e) {
      console.error(`WARN: ${table} fetch failed (${e.message}) — falling back to data/catalog-fallback.json`);
    }
  }
  const rows = fallbackRows(kind);
  console.log(`source: ${kind} via data/catalog-fallback.json fallback — ${rows.length} rows`);
  return { rows, source: "fallback" };
}

/* ------------------------------ entries --------------------------------- */

function toEntry(row, kindLabel, source) {
  const title = String(row.title || "").trim();
  if (!title) return null;
  const slug = slugify(row.slug || title) || String(row.id || "");
  if (!slug) return null;
  const year = row.year ? String(row.year) : "";
  return {
    title,
    slug,
    type: kindLabel,
    interpreter: firstText(row.dubber, "CamaFlix Team"),
    genre: pickGenre(row),
    country: pickCountry(row),
    year,
    description: shortDescription(
      row.desc,
      `Reba "${title}" yisobanuye mu Kinyarwanda kuri Camaflix Films — urebe cyangwa ukure ho ubwawe.`
    ),
    watchUrl: `${SITE}/watch/${encodeURIComponent(slug)}`,
    downloadUrl: downloadLinkFor(row, slug),
    ogImage: pickOgImage(row),
    createdRaw: String(row.created_at || ""),
    source,
  };
}

function formatPost(e) {
  const yearPart = e.year ? ` (${e.year})` : "";
  return [
    `*${e.title}${yearPart}* — Yasobanuwe na *${e.interpreter}*`,
    `Genre: ${e.genre} | Country: ${e.country} | Year: ${e.year || "—"}`,
    ``,
    e.description,
    ``,
    `Reba cyangwa ukureho (Watch / Download):`,
    e.watchUrl,
    ``,
    `Direct Download Link:`,
    e.downloadUrl,
    ``,
    `OG Image: ${e.ogImage}`,
    `----------------------------------------`,
  ].join("\n");
}

/* -------------------------------- main ----------------------------------- */

async function main() {
  console.log(`export-whatsapp-posts: limit=${LIMIT || "all"} type=${TYPE}${SLUG_FILTER ? ` slug=${SLUG_FILTER}` : ""}${QUERY ? ` query="${QUERY}"` : ""}`);

  const [moviesBucket, seriesBucket] = await Promise.all([
    TYPE === "series" ? Promise.resolve(null) : loadBucket("movies", "movies", S1_URL, S1_KEY),
    TYPE === "movies" ? Promise.resolve(null) : loadBucket("series", "series", S2_URL, S2_KEY),
  ]);

  const entries = [];
  const seenSlugs = new Set();
  const pushRows = (bucket, kindLabel) => {
    if (!bucket) return;
    for (const row of bucket.rows) {
      const e = toEntry(row, kindLabel, bucket.source);
      if (!e || seenSlugs.has(e.slug)) continue;
      if (SLUG_FILTER && e.slug !== SLUG_FILTER && String(row.id || "") !== SLUG_FILTER) continue;
      if (QUERY) {
        const hay = (e.title + " " + e.interpreter).toLowerCase();
        if (!hay.includes(QUERY)) continue;
      }
      seenSlugs.add(e.slug);
      entries.push(e);
    }
  };
  pushRows(moviesBucket, "movie");
  pushRows(seriesBucket, "series");

  /* Newest first (created_at desc) when browsing; slug/query exports keep
     their natural match order. */
  let selected = entries;
  if (!SLUG_FILTER && !QUERY) {
    selected = entries
      .slice()
      .sort((a, b) => String(b.createdRaw || "").localeCompare(String(a.createdRaw || "")));
  }
  if (LIMIT) selected = selected.slice(0, LIMIT);

  if (!selected.length) {
    console.error("No titles matched — check --slug/--query/--type filters.");
    process.exit(1);
  }

  const posts = selected.map(formatPost);

  fs.mkdirSync(path.dirname(path.resolve(OUT_BASE + ".txt")), { recursive: true });
  const txtPath = OUT_BASE + ".txt";
  const jsonPath = OUT_BASE + ".json";
  fs.writeFileSync(txtPath, posts.join("\n\n") + "\n");
  fs.writeFileSync(
    jsonPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        site: SITE,
        filters: { limit: LIMIT || null, type: TYPE, slug: SLUG_FILTER || null, query: QUERY || null },
        sources: {
          movies: moviesBucket ? moviesBucket.source : "skipped",
          series: seriesBucket ? seriesBucket.source : "skipped",
        },
        count: selected.length,
        posts: selected,
      },
      null,
      2
    ) + "\n"
  );

  console.log(`\nwrote ${posts.length} post(s):\n  ${path.resolve(txtPath)}\n  ${path.resolve(jsonPath)}\n`);

  /* First 5 posts straight into the log for copy-paste from CI. */
  console.log("================ FIRST 5 WHATSAPP POSTS ================");
  for (const p of posts.slice(0, 5)) {
    console.log(p);
    console.log("");
  }
  console.log(`(${posts.length} total — download the artifact for the rest)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
