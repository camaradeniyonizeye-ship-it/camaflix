/* Build the offline catalog snapshot: data/catalog-fallback.json.
   DATA-SAVER MODE: listing pages only, zero detail-page crawling, capped at
   MAX_PAGES = 15 listing pages per source (well under 12 MB of bandwidth,
   finishes in seconds). KinyaFilms' REST listing already carries every field
   including video links; the other sources are discovered from their listing
   endpoints or sitemap (a single tiny request each) and store their upstream
   detail_url so /watch/[slug] can fetch that ONE page on demand at request
   time instead of at build time.

   Every record is cleaned with the lib/db-hygiene rules, deduped by
   (slug, dubber), and merged into the existing snapshot: rows captured by an
   earlier richer crawl (or a previous run) are never lost.

   Run: node scripts/build-rich-fallback.mjs
   (wired as: npm run build:fallback) */

import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
process.chdir(repoRoot);

const admin = require("../lib/api/admin.js");
const H = admin._scraperHelpers;
const hygiene = require("../lib/db-hygiene.js");
const { slugify } = require("../lib/slug.js");

const OUT_FILE = path.join(repoRoot, "data", "catalog-fallback.json");
const MAX_PAGES = 15;
const PAGE_DELAY_MS = 250;
const MAX_SITEMAP_ENTRIES = 1500;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function log(msg) {
  process.stdout.write(msg + "\n");
}

/* Title from a sitemap slug: "avengers-endgame-2019" -> "Avengers Endgame". */
function titleFromSlug(slug) {
  const base = decodeURIComponent(String(slug || "")).replace(/\.(html?|php)$/i, "");
  return base
    .replace(/[-_]+/g, " ")
    .replace(/\b\d{4}\b\s*$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .slice(0, 200);
}

/* ------------------------------------------------------------------ */
/* listing entry -> slim catalog row (same shape the site reads)       */
/* ------------------------------------------------------------------ */

function listingToRow(entry) {
  if (!entry || !String(entry.title || "").trim()) return null;
  const row = {
    title: String(entry.title).trim().slice(0, 200),
    type: entry.type === "series" ? "series" : "movie",
    year: parseInt(entry.year, 10) || null,
    genre: String(entry.genre || "").trim(),
    genres: [],
    dubber: String(entry.dubber || "").trim(),
    rating: 0,
    views: 0,
    country: "",
    countries: [],
    img: String(entry.poster || ""),
    desc: hygiene.decodeEntities(String(entry.desc || "")).replace(/\s+/g, " ").trim(),
    created_at: entry.created_at || new Date().toISOString(),
    coming_soon: false,
    episodes: [],
    watchUrl: "",
    downloadUrl: "",
    downloadOverride: "",
    telegramUrl: "",
    trailer: String(entry.trailer || ""),
    slug: "",
    source: String(entry.source || ""),
    detail_url: String(entry.detail_url || "")
  };

  (entry.parts || []).forEach((p, i) => {
    const url = String(p.streamingLink || p.downloadLink || "");
    const dl = String(p.downloadLink || "");
    if (!url && !dl) return;
    const isSeries = row.type === "series";
    row.episodes.push({
      num: i + 1,
      season: 1,
      episode: i + 1,
      part: isSeries ? i + 1 : i === 0 ? "A" : "B",
      title: isSeries ? "Episode " + (i + 1) : "Part " + (i === 0 ? "A" : "B"),
      url: url || dl,
      videoUrl: url || dl,
      downloadLink: dl
    });
  });
  (entry.episodes || []).forEach((e, i) => {
    if (!e) return;
    const url = String(e.streamingLink || e.videoUrl || e.url || "");
    const dl = String(e.downloadLink || "");
    if (!url && !dl) return;
    const epNo = parseInt(e.ep || e.episode || e.num, 10) || i + 1;
    row.episodes.push({
      num: epNo,
      season: parseInt(e.season, 10) || 1,
      episode: epNo,
      part: epNo,
      title: String(e.title || e.label || "Episode " + epNo).slice(0, 80),
      url: url || dl,
      videoUrl: url || dl,
      downloadLink: dl
    });
  });
  row.episodes.sort((a, b) => (a.season - b.season) || (a.episode - b.episode));
  const first = row.episodes[0] || {};
  row.watchUrl = first.url || "";
  row.downloadUrl = first.downloadLink || first.url || "";

  hygiene.cleanTitleAndSlug(row);
  if (!row.title || H.SRC_JUNK_TITLE.test(row.title)) return null;
  if (!row.slug) {
    row.slug = slugify(row.title + (row.year ? "-" + row.year : "")) || slugify(row.title);
  }
  row.genres = row.genre ? row.genre.split(",").map((g) => g.trim()).filter(Boolean) : [];
  row.countries = row.country ? row.country.split(",").map((c) => c.trim()).filter(Boolean) : [];
  if (!row.episodes.length && !row.watchUrl && !row.downloadUrl && !row.detail_url) return null;
  return row;
}

/* ------------------------------------------------------------------ */
/* Source 1: KinyaFilms REST listing (carries links + metadata inline) */
/* ------------------------------------------------------------------ */

async function crawlKinyaFilms() {
  const rows = [];
  let offset = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    let arr = null;
    try {
      const r = await H.kinyaFetch("/Movies?select=id,title,type,year,umusobanuzi,posterImageUrl,description,genre,video_url,download_link&limit=300&offset=" + offset + "&order=id");
      if (!r || !r.ok) break;
      arr = await r.json();
    } catch (e) {
      log("  kinyafilms page offset=" + offset + " failed: " + (e && e.message));
      break;
    }
    if (!Array.isArray(arr) || !arr.length) break;

    const seasonIds = arr.filter((x) => x && x.type === "Season").map((x) => x.id);
    const epsBySeries = new Map();
    if (seasonIds.length) {
      try {
        const er = await H.kinyaFetch("/episodes?select=series_id,episode_number,title,video_url&series_id=in.(" + seasonIds.join(",") + ")&order=series_id.asc,episode_number.asc");
        if (er && er.ok) {
          const eps = await er.json();
          (Array.isArray(eps) ? eps : []).forEach((e) => {
            if (!epsBySeries.has(e.series_id)) epsBySeries.set(e.series_id, []);
            epsBySeries.get(e.series_id).push({
              ep: e.episode_number,
              title: e.title,
              streamingLink: H.kinyaNormalizeVideoUrl(e.video_url),
              downloadLink: ""
            });
          });
        }
      } catch (e) {}
    }

    arr.forEach((raw) => {
      const doc = H.kinyaDocFromRow(raw);
      if (epsBySeries.has(raw.id)) doc.episodes = epsBySeries.get(raw.id);
      rows.push(listingToRow({
        title: doc.title,
        type: doc.type === "Season" ? "series" : "movie",
        year: doc.year,
        genre: doc.category,
        dubber: doc.dubber,
        poster: doc.poster,
        desc: doc.description,
        parts: doc.parts,
        episodes: doc.episodes,
        source: "kinyafilms"
      }));
    });

    log("  kinyafilms: " + rows.length + " rows (listing page " + (page + 1) + ")");
    if (arr.length < 300) break;
    offset += 300;
    await sleep(PAGE_DELAY_MS);
  }
  return rows;
}

/* ------------------------------------------------------------------ */
/* Source 2: Agasobanuye Live WordPress listing (id, title, date, link) */
/* ------------------------------------------------------------------ */

async function crawlAgasobanuyeLive() {
  const rows = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    let arr = null;
    try {
      const r = await fetch("https://www.agasobanuyelive.com/wp-json/wp/v2/posts?per_page=100&page=" + page + "&_fields=id,title,date,link", {
        headers: H.SOURCE_BROWSER_HEADERS,
        signal: AbortSignal.timeout(8000)
      });
      if (!r.ok) break;
      arr = await r.json();
    } catch (e) {
      log("  agaslive listing page " + page + " failed: " + (e && e.message));
      break;
    }
    if (!Array.isArray(arr) || !arr.length) break;
    arr.forEach((p) => {
      rows.push(listingToRow({
        title: hygiene.decodeEntities(String((p.title && p.title.rendered) || "")).replace(/\s+/g, " "),
        year: H.yearFromSlugOrTitle(String(p.link || "")) || H.yearFromSlugOrTitle(String((p.title && p.title.rendered) || "")),
        created_at: p.date || undefined,
        detail_url: String(p.link || ""),
        source: "agasobanuyelive",
        type: /\bS\d{1,2}\b|season/i.test(String((p.title && p.title.rendered) || "")) ? "series" : "movie"
      }));
    });
    log("  agaslive: " + rows.length + " rows (listing page " + page + ")");
    if (arr.length < 100) break;
    await sleep(PAGE_DELAY_MS);
  }
  return rows;
}

/* ------------------------------------------------------------------ */
/* Sources 3+4: sitemap listings (one tiny request per source)         */
/* ------------------------------------------------------------------ */

async function crawlSitemapListing(label, sitemapUrl, pathRe, detailUrlFor) {
  const rows = [];
  let ids = [];
  try {
    const sm = await H.fetchSourceHtml(sitemapUrl);
    ids = H.extractSitemapUrls(sm, pathRe);
  } catch (e) {
    log("  " + label + " sitemap failed: " + (e && e.message));
    return rows;
  }
  log("  " + label + ": " + ids.length + " slugs in sitemap");
  /* Numeric-ID slugs (e.g. agasobanuyefilms.com/watch/2473/) carry no title
     in the URL at all: a catalog row named "2473" is junk, so skip them. */
  const named = ids.filter((id) => !/^\d+$/.test(id));
  if (named.length < ids.length) log("  " + label + ": skipped " + (ids.length - named.length) + " numeric-ID slugs");
  ids = named;
  if (ids.length > MAX_SITEMAP_ENTRIES) ids = ids.slice(0, MAX_SITEMAP_ENTRIES);
  ids.forEach((id) => {
    rows.push(listingToRow({
      title: titleFromSlug(id),
      year: H.yearFromSlugOrTitle(id),
      detail_url: detailUrlFor(id),
      source: label,
      type: /\bS\d{1,2}\b|season/i.test(id) ? "series" : "movie"
    }));
  });
  log("  " + label + ": " + rows.length + " rows from listing");
  return rows;
}

/* ------------------------------------------------------------------ */
/* Merge + clean + write                                               */
/* ------------------------------------------------------------------ */

function rowLinkCount(row) {
  let n = row.trailer ? 1 : 0;
  (row.episodes || []).forEach((e) => {
    if (e.videoUrl || e.url) n++;
    if (e.downloadLink && e.downloadLink !== e.videoUrl && e.downloadLink !== e.url) n++;
  });
  return n;
}

function mergeRows(existing, incoming) {
  const byKey = new Map();
  const keyOf = (row) => (slugify(String(row.slug || row.title || "")) + "|" + String(row.dubber || "").toLowerCase());
  existing.forEach((row) => byKey.set(keyOf(row), row));
  incoming.forEach((row) => {
    const key = keyOf(row);
    const prev = byKey.get(key);
    if (!prev) { byKey.set(key, row); return; }
    /* Keep whichever copy carries more playable/downloadable links; enrich
       the keeper with anything new the other copy knows. */
    if (rowLinkCount(row) > rowLinkCount(prev)) {
      row.views = Math.max(row.views || 0, prev.views || 0);
      row.created_at = prev.created_at || row.created_at;
      row.detail_url = row.detail_url || prev.detail_url || "";
      byKey.set(key, row);
    } else {
      prev.detail_url = prev.detail_url || row.detail_url || "";
      if (!prev.created_at) prev.created_at = row.created_at;
    }
  });
  return Array.from(byKey.values());
}

function finalize(rows) {
  const canonDubbers = {};
  rows.forEach((row) => {
    hygiene.normalizeGenreAndCountry(row);
    hygiene.canonicalizeDubber(row, canonDubbers);
    row.genres = row.genre ? row.genre.split(",").map((g) => g.trim()).filter(Boolean) : [];
    row.countries = row.country ? row.country.split(",").map((c) => c.trim()).filter(Boolean) : [];
    if (!row.created_at) row.created_at = new Date().toISOString();
  });
  rows.sort((a, b) => (parseInt(b.year, 10) || 0) - (parseInt(a.year, 10) || 0) ||
    String(b.created_at || "").localeCompare(String(a.created_at || "")));
  return rows;
}

function aggregateInterpreters(rows) {
  const counts = new Map();
  rows.forEach((row) => {
    const name = String(row.dubber || "").trim();
    if (!name) return;
    counts.set(name, (counts.get(name) || 0) + 1);
  });
  return Array.from(counts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

async function main() {
  const started = Date.now();
  log("Building fallback catalog (data-saver: listing pages only)...");

  const rows = [];
  log("[1/3] KinyaFilms listing");
  rows.push(...(await crawlKinyaFilms()));
  log("[2/3] Agasobanuye Live listing");
  rows.push(...(await crawlAgasobanuyeLive()));
  log("[3/3] Sitemap listings (Agasobanuye Films + NCD TV)");
  rows.push(...(await crawlSitemapListing(
    "agasobanuyefilms",
    "https://agasobanuyefilms.com/sitemap-films.xml",
    /\/watch\/([A-Za-z0-9._~%-]+?)\/?$/i,
    (id) => "https://agasobanuyefilms.com/watch/" + id + "/"
  )));
  rows.push(...(await crawlSitemapListing(
    "ncdtv",
    "https://ncdtv.net/sitemap.xml",
    /\/title\/([A-Za-z0-9._~%-]+)$/i,
    (id) => "https://ncdtv.net/title/" + id
  )));

  const clean = rows.filter(Boolean);
  log("Clean rows this run: " + clean.length);

  const movies = finalize(clean.filter((r) => r.type !== "series"));
  const series = finalize(clean.filter((r) => r.type === "series"));
  log("This run: " + movies.length + " movies | " + series.length + " series");

  /* Merge with any existing snapshot so previously captured rich rows
     (links, posters, descriptions) are never lost. Placeholder rows whose
     whole title is a bare number AND that carry no links (numeric-ID slugs
     from an older run) are purged: real titles like "1917" or "24" that have
     links or a naming detail_url are kept. */
  const isPlaceholder = (row) => /^\d{1,5}$/.test(String(row.title || "").trim()) && !rowLinkCount(row);
  let prevMovies = [];
  let prevSeries = [];
  let prevTotalM = 0;
  let prevTotalS = 0;
  try {
    const prev = JSON.parse(fs.readFileSync(OUT_FILE, "utf8"));
    prevTotalM = prev.totalMovies || 0;
    prevTotalS = prev.totalSeries || 0;
    prevMovies = (Array.isArray(prev.movies) ? prev.movies : []).filter((r) => !isPlaceholder(r));
    prevSeries = (Array.isArray(prev.series) ? prev.series : []).filter((r) => !isPlaceholder(r));
  } catch (e) {}

  const mergedMovies = finalize(mergeRows(prevMovies, movies));
  const mergedSeries = finalize(mergeRows(prevSeries, series));
  const interpreters = aggregateInterpreters(mergedMovies.concat(mergedSeries));

  const out = {
    generatedAt: new Date().toISOString(),
    totalMovies: mergedMovies.length,
    totalSeries: mergedSeries.length,
    movies: mergedMovies,
    series: mergedSeries,
    interpreters
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  /* Minified JSON: no indentation, keeps the file (and git push) small. */
  fs.writeFileSync(OUT_FILE, JSON.stringify(out));
  const kb = Math.round(fs.statSync(OUT_FILE).size / 1024);
  log("Wrote " + OUT_FILE + " (" + kb + " KB, minified)");
  log("Movies: " + mergedMovies.length + " (was " + prevTotalM + ")");
  log("Series: " + mergedSeries.length + " (was " + prevTotalS + ")");
  log("Interpreters: " + interpreters.length);
  log("Done in " + Math.round((Date.now() - started) / 1000) + "s");
}

main().catch((e) => {
  process.stderr.write("FATAL: " + ((e && e.stack) || e) + "\n");
  process.exit(1);
});
