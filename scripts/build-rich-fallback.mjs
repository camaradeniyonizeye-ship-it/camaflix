/* Build the offline rich catalog snapshot: data/catalog-fallback.json.
   Crawls every configured upstream source (KinyaFilms, Agasobanuye Live,
   Agasobanuye Films, NCD TV) WITHOUT touching Supabase at all, cleans each
   record with the lib/db-hygiene rules, dedupes by (slug, dubber), merges
   multi-part movies and series episodes, aggregates the interpreter list and
   merges everything into the existing snapshot (previous rows are never lost).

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
const PAGE_DELAY_MS = 300;
const DETAIL_CONCURRENCY = 5;
const DETAIL_TIMEOUT_MS = 8000;
const MAX_SITEMAP_PAGES = 1500;
const MAX_AGASLIVE_PAGES = 30;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* kinyaFetch returns the raw Response (after any key auto-refresh). */
async function kinyaJson(path) {
  const r = await H.kinyaFetch(path);
  if (!r || !r.ok) throw new Error("kinyafilms " + (r ? r.status : "no response") + " for " + path.slice(0, 60));
  return r.json();
}

function log(msg) {
  process.stdout.write(msg + "\n");
}

/* ------------------------------------------------------------------ */
/* doc -> rich catalog row (same shape the site reads from Supabase)   */
/* ------------------------------------------------------------------ */

function docLinkCount(doc) {
  let n = doc.trailer ? 1 : 0;
  (doc.parts || []).forEach((p) => {
    if (p.streamingLink) n++;
    if (p.downloadLink && p.downloadLink !== p.streamingLink) n++;
  });
  return n;
}

function docToCatalogRow(doc, source) {
  if (!doc || !String(doc.title || "").trim()) return null;
  const row = {
    title: String(doc.title).trim().slice(0, 200),
    type: doc.type === "Season" || doc.type === "series" ? "series" : "movie",
    year: parseInt(doc.year, 10) || null,
    genre: String(doc.category || "").trim(),
    genres: [],
    dubber: String(doc.dubber || "").trim(),
    rating: 0,
    views: 0,
    country: "",
    countries: [],
    img: String(doc.poster || ""),
    desc: hygiene.decodeEntities(String(doc.description || "")).replace(/\s+/g, " ").trim(),
    created_at: new Date().toISOString(),
    coming_soon: false,
    episodes: [],
    watchUrl: "",
    downloadUrl: "",
    downloadOverride: "",
    telegramUrl: "",
    trailer: String(doc.trailer || ""),
    slug: "",
    source: String(source || "")
  };

  (doc.parts || []).forEach((p, i) => {
    const stream = String(p.streamingLink || "");
    const dl = String(p.downloadLink || "");
    const partNo = i + 1;
    const isSeries = row.type === "series";
    row.episodes.push({
      num: partNo,
      season: 1,
      episode: partNo,
      part: isSeries ? partNo : partNo === 1 ? "A" : "B",
      title: isSeries ? (doc.episodeTitles && doc.episodeTitles[i]) || "Episode " + partNo : "Part " + partNo,
      url: stream || dl,
      videoUrl: stream || dl,
      streamingLink: stream,
      downloadLink: dl
    });
  });

  (doc.episodes || []).forEach((e, i) => {
    if (!e) return;
    const stream = String(e.streamingLink || e.videoUrl || e.url || "");
    const dl = String(e.downloadLink || "");
    const epNo = parseInt(e.ep || e.episode || e.num, 10) || i + 1;
    row.episodes.push({
      num: epNo,
      season: parseInt(e.season, 10) || 1,
      episode: epNo,
      part: epNo,
      title: String(e.title || e.label || "Episode " + epNo).slice(0, 80),
      url: stream || dl,
      videoUrl: stream || dl,
      streamingLink: stream,
      downloadLink: dl
    });
  });

  row.episodes.sort((a, b) => (a.season - b.season) || (a.episode - b.episode));
  const first = row.episodes[0] || {};
  row.watchUrl = first.streamingLink || first.url || first.videoUrl || "";
  row.downloadUrl = first.downloadLink || first.videoUrl || first.url || "";

  hygiene.cleanTitleAndSlug(row);
  if (!row.title || H.SRC_JUNK_TITLE.test(row.title)) return null;
  if (!row.slug) {
    row.slug = slugify(row.title + (row.year ? "-" + row.year : "")) || slugify(row.title);
  }
  row.genres = row.genre ? row.genre.split(",").map((g) => g.trim()).filter(Boolean) : [];
  row.countries = row.country ? row.country.split(",").map((c) => c.trim()).filter(Boolean) : [];
  if (!row.episodes.length && !row.watchUrl && !row.downloadUrl) return null;
  return row;
}

/* ------------------------------------------------------------------ */
/* Source 1: KinyaFilms (REST API, key auto-refreshed by kinyaFetch)   */
/* ------------------------------------------------------------------ */

async function crawlKinyaFilms() {
  const docs = [];
  const rawRows = [];
  let offset = 0;
  while (true) {
    let arr = null;
    try {
      arr = await kinyaJson("/Movies?select=id,title,type,year,umusobanuzi,posterImageUrl,description,genre,video_url,download_link&limit=300&offset=" + offset + "&order=id");
    } catch (e) {
      log("  kinyafilms page offset=" + offset + " failed: " + (e && e.message));
      break;
    }
    if (!Array.isArray(arr) || !arr.length) break;
    rawRows.push(...arr);
    log("  kinyafilms: fetched " + rawRows.length + " rows (offset " + offset + ")");
    if (arr.length < 300 || offset >= 9000) break;
    offset += 300;
    await sleep(PAGE_DELAY_MS);
  }

  const seasonIds = rawRows.filter((r) => r && r.type === "Season").map((r) => r.id);
  const epsBySeries = new Map();
  for (let i = 0; i < seasonIds.length; i += 100) {
    const batch = seasonIds.slice(i, i + 100);
    try {
      const eps = await kinyaJson("/episodes?select=series_id,episode_number,title,video_url&series_id=in.(" + batch.join(",") + ")&order=series_id.asc,episode_number.asc");
      (Array.isArray(eps) ? eps : []).forEach((e) => {
        if (!epsBySeries.has(e.series_id)) epsBySeries.set(e.series_id, []);
        epsBySeries.get(e.series_id).push({
          ep: e.episode_number,
          title: e.title,
          streamingLink: H.kinyaNormalizeVideoUrl(e.video_url),
          downloadLink: ""
        });
      });
    } catch (e) {
      log("  kinyafilms episodes batch failed: " + (e && e.message));
    }
    await sleep(PAGE_DELAY_MS);
  }
  log("  kinyafilms: episodes for " + epsBySeries.size + " series");

  rawRows.forEach((r) => {
    const doc = H.kinyaDocFromRow(r);
    if (epsBySeries.has(r.id)) doc.episodes = epsBySeries.get(r.id);
    docs.push(doc);
  });
  return docs;
}

/* ------------------------------------------------------------------ */
/* Source 2: Agasobanuye Live (WordPress REST)                         */
/* ------------------------------------------------------------------ */

async function crawlAgasobanuyeLive() {
  const docs = [];
  const ids = [];
  for (let page = 1; page <= MAX_AGASLIVE_PAGES; page++) {
    try {
      const r = await fetch("https://www.agasobanuyelive.com/wp-json/wp/v2/posts?per_page=100&page=" + page + "&_fields=id,title", {
        headers: H.SOURCE_BROWSER_HEADERS,
        signal: AbortSignal.timeout(DETAIL_TIMEOUT_MS)
      });
      if (!r.ok) break;
      const arr = await r.json();
      if (!Array.isArray(arr) || !arr.length) break;
      arr.forEach((p) => ids.push(p.id));
      log("  agaslive: " + ids.length + " post ids (page " + page + ")");
      if (arr.length < 100) break;
      await sleep(PAGE_DELAY_MS);
    } catch (e) {
      log("  agaslive listing page " + page + " failed: " + (e && e.message));
      break;
    }
  }

  for (let i = 0; i < ids.length; i += 20) {
    const batch = ids.slice(i, i + 20);
    try {
      const r = await fetch("https://www.agasobanuyelive.com/wp-json/wp/v2/posts?per_page=20&include=" + batch.join(",") + "&_fields=id,title,content,link", {
        headers: H.SOURCE_BROWSER_HEADERS,
        signal: AbortSignal.timeout(DETAIL_TIMEOUT_MS)
      });
      if (r.ok) {
        const arr = await r.json();
        (Array.isArray(arr) ? arr : []).forEach((p) => {
          try { docs.push(H.agasliveParsePost(p)); } catch (e) {}
        });
      }
    } catch (e) {}
    if (i % 100 === 0) log("  agaslive: parsed " + docs.length + " posts");
    await sleep(PAGE_DELAY_MS);
  }
  return docs;
}

/* ------------------------------------------------------------------ */
/* Sources 3+4: Agasobanuye Films + NCD TV (sitemaps -> detail pages)  */
/* ------------------------------------------------------------------ */

async function crawlSitemapSource(label, sitemapUrl, pathRe, pageUrlFor, type) {
  const docs = [];
  let ids = [];
  try {
    const sm = await H.fetchSourceHtml(sitemapUrl);
    ids = H.extractSitemapUrls(sm, pathRe);
  } catch (e) {
    log("  " + label + " sitemap failed: " + (e && e.message));
    return docs;
  }
  log("  " + label + ": " + ids.length + " detail pages in sitemap");
  if (ids.length > MAX_SITEMAP_PAGES) ids = ids.slice(0, MAX_SITEMAP_PAGES);

  let done = 0;
  for (let i = 0; i < ids.length; i += DETAIL_CONCURRENCY) {
    const batch = ids.slice(i, i + DETAIL_CONCURRENCY);
    const results = await Promise.allSettled(batch.map(async (id) => {
      const html = await H.fetchSourceHtml(pageUrlFor(id));
      return H.srcPageDoc(html, id, type, new URL(pageUrlFor(id)).hostname.replace(/^www\./, ""));
    }));
    results.forEach((res) => {
      if (res.status === "fulfilled" && res.value) docs.push(res.value);
    });
    done += batch.length;
    if (done % 100 < DETAIL_CONCURRENCY) log("  " + label + ": " + done + "/" + ids.length + " pages parsed, " + docs.length + " docs");
    await sleep(PAGE_DELAY_MS);
  }
  return docs;
}

/* ------------------------------------------------------------------ */
/* Merge + clean + write                                               */
/* ------------------------------------------------------------------ */

function rowLinkCount(row) {
  let n = row.trailer ? 1 : 0;
  (row.episodes || []).forEach((e) => {
    if (e.streamingLink) n++;
    if (e.downloadLink && e.downloadLink !== e.streamingLink) n++;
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
    /* Keep whichever copy carries more playable/downloadable links. */
    if (rowLinkCount(row) > rowLinkCount(prev)) {
      row.views = Math.max(row.views || 0, prev.views || 0);
      row.created_at = prev.created_at || row.created_at;
      byKey.set(key, row);
    } else if (row.episodes && row.episodes.length && (!prev.episodes || !prev.episodes.length)) {
      prev.episodes = row.episodes;
      prev.watchUrl = prev.watchUrl || row.watchUrl;
      prev.downloadUrl = prev.downloadUrl || row.downloadUrl;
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
  log("Building rich fallback catalog (no Supabase involved)...");

  const allDocs = [];
  log("[1/4] KinyaFilms");
  (await crawlKinyaFilms()).forEach((d) => allDocs.push({ doc: d, source: "kinyafilms" }));
  log("[2/4] Agasobanuye Live");
  (await crawlAgasobanuyeLive()).forEach((d) => allDocs.push({ doc: d, source: "agasobanuyelive" }));
  log("[3/4] Agasobanuye Films");
  (await crawlSitemapSource(
    "agasobanuyefilms",
    "https://agasobanuyefilms.com/sitemap-films.xml",
    /\/watch\/([A-Za-z0-9._~%-]+?)\/?$/i,
    (id) => "https://agasobanuyefilms.com/watch/" + id + "/",
    "Movie"
  )).forEach((d) => allDocs.push({ doc: d, source: "agasobanuyefilms" }));
  log("[4/4] NCD TV");
  (await crawlSitemapSource(
    "ncdtv",
    "https://ncdtv.net/sitemap.xml",
    /\/title\/([A-Za-z0-9._~%-]+)$/i,
    (id) => "https://ncdtv.net/title/" + id,
    "Movie"
  )).forEach((d) => allDocs.push({ doc: d, source: "ncdtv" }));

  log("Parsed docs: " + allDocs.length + " — converting to catalog rows");
  const rows = [];
  allDocs.forEach(({ doc, source }) => {
    const row = docToCatalogRow(doc, source);
    if (row) rows.push(row);
  });
  log("Clean rows: " + rows.length);

  const movies = finalize(rows.filter((r) => r.type !== "series"));
  const series = finalize(rows.filter((r) => r.type === "series"));
  log("Movies: " + movies.length + " | Series: " + series.length);

  /* Merge with any existing snapshot so previously saved rows never vanish. */
  let prevMovies = [];
  let prevSeries = [];
  let prevTotalM = 0;
  let prevTotalS = 0;
  try {
    const prev = JSON.parse(fs.readFileSync(OUT_FILE, "utf8"));
    prevTotalM = prev.totalMovies || 0;
    prevTotalS = prev.totalSeries || 0;
    prevMovies = Array.isArray(prev.movies) ? prev.movies : [];
    prevSeries = Array.isArray(prev.series) ? prev.series : [];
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
  fs.writeFileSync(OUT_FILE, JSON.stringify(out));
  const kb = Math.round(fs.statSync(OUT_FILE).size / 1024);
  log("Wrote " + OUT_FILE + " (" + kb + " KB)");
  log("Movies: " + mergedMovies.length + " (was " + prevTotalM + ")");
  log("Series: " + mergedSeries.length + " (was " + prevTotalS + ")");
  log("Interpreters: " + interpreters.length);
  log("Done in " + Math.round((Date.now() - started) / 1000) + "s");
}

main().catch((e) => {
  process.stderr.write("FATAL: " + ((e && e.stack) || e) + "\n");
  process.exit(1);
});
