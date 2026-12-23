#!/usr/bin/env node
/* scripts/export-whatsapp-posts.mjs — ready-to-paste WhatsApp Channel posts.

   Data discipline (strict, READ-ONLY with mirror failover): movies are
   read from SUPABASE_URL (Server 1, public.movies) FIRST, failing over to
   the movie mirrors (SUPABASE_MOVIES_2_*, SUPABASE_MOVIES_3_*) only if the
   primary fails or is unconfigured; series read from SUPABASE_2_URL
   (public.series) first, failing over to SUPABASE_SERIES_2_* /
   SUPABASE_SERIES_3_* the same way. NO dual-reads (one source wins), NO
   writes anywhere. When no DB source is available (local run), it falls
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

/* Canonical watch slug straight from the site's own slug module (lib/slug.js)
   so every /watch/<slug> link matches the live routing in lib/api/watch.js. */
import slugPkg from "../lib/slug.js";
const { slugFor } = slugPkg;
import {
  movieSources,
  seriesSources,
  readTableWithFailover,
} from "../lib/db-read-failover.mjs";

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

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://camaflixfilms.camaradeniyonizeye.workers.dev";

/* ------------------------------ helpers --------------------------------- */

/* Mirrors lib/slug.js so /watch/<slug> links always resolve on the site. */
function slugify(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/* Absolute https:// OG image: TMDB/Google/host URLs pass through (http
   upgraded), relative paths get the site prefix, nothing -> site icon.
   Kept for the JSON reference only — it never appears in the post text. */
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

function fallbackRows(kind) {
  const file = path.resolve("data/catalog-fallback.json");
  const fb = JSON.parse(fs.readFileSync(file, "utf8"));
  return Array.isArray(fb[kind]) ? fb[kind] : [];
}

async function loadBucket(kind, table) {
  /* Primary first, mirrors only on failure (read-only failover). */
  const sources = kind === "movies" ? movieSources() : seriesSources();
  const { rows, source, errors } = await readTableWithFailover(sources, table);
  if (rows.length || source !== "none") return { rows, source };
  if (errors.length) console.error(`${table}: all sources failed — ${errors.join(" | ")}`);
  const fb = fallbackRows(kind);
  console.log(`source: ${kind} via data/catalog-fallback.json fallback — ${fb.length} rows`);
  return { rows: fb, source: "fallback" };
}

/* ------------------------------ entries --------------------------------- */

function toEntry(row, kindLabel, source) {
  const title = String(row.title || "").trim();
  if (!title) return null;
  /* Canonical live-routing slug (lib/slug.js slugFor) — matches exactly how
     lib/api/watch.js resolves /watch/<slug> rows. */
  const slug = slugFor(row);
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
    ogImage: pickOgImage(row),
    createdRaw: String(row.created_at || ""),
    source,
  };
}

/* Clean single-link Channel post: ONLY the watch URL, so WhatsApp renders
   one Open-Graph poster preview card from it. No download links, no raw
   image URLs in the post body (ogImage stays in the JSON for reference). */
function formatPost(e) {
  const yearPart = e.year ? ` (${e.year})` : "";
  return [
    `*${e.title}${yearPart}* — Yasobanuwe na *${e.interpreter}*`,
    `Genre: ${e.genre} | Country: ${e.country} | Year: ${e.year || "—"}`,
    ``,
    e.description,
    ``,
    `Kanda hano uyirebe (Click to Watch):`,
    e.watchUrl,
    `----------------------------------------`,
  ].join("\n");
}

/* -------------------------------- main ----------------------------------- */

async function main() {
  console.log(`export-whatsapp-posts: limit=${LIMIT || "all"} type=${TYPE}${SLUG_FILTER ? ` slug=${SLUG_FILTER}` : ""}${QUERY ? ` query="${QUERY}"` : ""}`);

  const [moviesBucket, seriesBucket] = await Promise.all([
    TYPE === "series" ? Promise.resolve(null) : loadBucket("movies", "movies"),
    TYPE === "movies" ? Promise.resolve(null) : loadBucket("series", "series"),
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
