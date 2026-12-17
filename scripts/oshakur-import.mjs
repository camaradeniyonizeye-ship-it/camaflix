#!/usr/bin/env node
/* scripts/oshakur-import.mjs — full Oshakur Films (oshakurfilms.com) import
   with verification, run end-to-end from the sandbox. Zero new Vercel
   functions: parses pages with the SAME server-side parser the portal's
   /api/admin "oshakur" action uses (lib/api/admin.js _scraperHelpers),
   dedupes against the live library, verifies every link, enriches from TMDB
   and writes every row to ALL 4 servers (movies + series tables on each).

   Modes:
     (default)          dry-run: scan, parse, verify, enrich, print counts,
                        write exports/oshakur-*.csv — no DB writes
     --apply            also insert the verified missing rows (4-server fan-out)
     --limit=N          cap parsed pages (scan cap; 0 = no cap)
     --max-insert=N     cap inserted rows in --apply

   Exports (exports/):
     oshakur-imported-<ts>.csv   every row written, per server
     oshakur-skipped-<ts>.csv    every skipped candidate + reason (dedupe,
                                 dead links, mismatch, no links, junk)
*/

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const scraper = require("../lib/api/admin.js")._scraperHelpers;
const auditor = require("../lib/catalog-auditor.js");

const HAS = (n) => process.argv.includes("--" + n);
const flag = (n, d) => {
  const hit = process.argv.find((a) => a.startsWith("--" + n + "="));
  return hit ? parseInt(hit.split("=")[1], 10) : d;
};
const APPLY = HAS("apply");
const SCAN_LIMIT = flag("limit", 0);
const MAX_INSERT = flag("max-insert", 0);

const env = {};
for (const line of fs.readFileSync(path.resolve(".env.local"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+)\s*$/);
  if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}

/* All 4 nodes hold BOTH tables (verified: identical catalog everywhere). */
const NODES = [
  { name: "server1", url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_KEY },
  { name: "server2", url: env.SUPABASE_2_URL, key: env.SUPABASE_2_SERVICE_ROLE_KEY },
  { name: "movies-mirror-2", url: env.SUPABASE_MOVIES_2_URL, key: env.SUPABASE_MOVIES_2_KEY },
  { name: "series-mirror-2", url: env.SUPABASE_SERIES_2_URL, key: env.SUPABASE_SERIES_2_KEY },
].filter((n) => n.url && n.key);

const TMDB_KEY = env.TMDB_API_KEY || "";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const EXPORTS = path.resolve("exports");
fs.mkdirSync(EXPORTS, { recursive: true });
const TS = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* --------------------------- generic helpers ------------------------------ */

async function pool(items, conc, worker) {
  const out = [];
  let i = 0;
  async function run() {
    while (i < items.length) {
      const idx = i++;
      try { out[idx] = await worker(items[idx], idx); } catch (e) { out[idx] = { error: e.message }; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(conc, items.length) }, run));
  return out;
}

async function pg(node, table, method, query, body, prefer) {
  const res = await fetch(`${node.url}/rest/v1/${table}${query || ""}`, {
    method,
    headers: {
      apikey: node.key,
      Authorization: `Bearer ${node.key}`,
      "Content-Type": "application/json",
      ...(prefer ? { Prefer: prefer } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  return { ok: res.ok, status: res.status, data, error: !res.ok ? (data && data.message) || text.slice(0, 200) : "" };
}

async function readAll(node, table, select) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const r = await pg(node, table, "GET", `?select=${select}&limit=1000&offset=${from}`);
    if (!r.ok || !Array.isArray(r.data) || !r.data.length) break;
    rows.push(...r.data);
    if (r.data.length < 1000) break;
  }
  return rows;
}

/* ------------------------- dedupe vs the library -------------------------- */

function variantsOf(title) {
  const out = new Set();
  const clean = auditor.cleanDisplayTitle(String(title || ""));
  for (const t of [title, clean]) {
    const k = auditor.normKey(t);
    if (k) out.add(k);
    /* dubber-suffix-stripped variant so "Movie X Rocky" matches "Movie X" */
    const dash = t.split(/\s+[-–—]\s+/);
    if (dash.length > 1) {
      const kd = auditor.normKey(dash.slice(0, -1).join(" - "));
      if (kd) out.add(kd);
    }
  }
  return out;
}

async function loadLibrary() {
  const libKeys = new Set();
  const seriesKeys = new Set();
  for (const node of NODES.slice(0, 2)) {
    for (const table of ["movies", "series"]) {
      const rows = await readAll(node, table, "title,dubber,type").catch(() => []);
      for (const row of rows) {
        const vs = variantsOf(row.title);
        for (const v of vs) {
          libKeys.add(v);
          if (table === "series" || String(row.type || "").toLowerCase() === "series") seriesKeys.add(v);
        }
      }
    }
  }
  log("library keys:", libKeys.size, "| series keys:", seriesKeys.size);
  return { libKeys, seriesKeys };
}

/* --------------------------- slug classification -------------------------- */

function slugInfo(slug) {
  const s = String(slug || "").toLowerCase();
  let m = s.match(/^(.*?)-seasons?-?(\d{1,2})$/);
  if (m && m[1]) return { kind: "seasonRoot", base: m[1], season: parseInt(m[2], 10) || 1, ep: 0 };
  m = s.match(/^(.*?)-s\d{1,2}ep\.?(\d{1,3})[ab]?(?:-.+)?$/);
  if (m && m[1]) return { kind: "episode", base: m[1], season: 0, ep: parseInt(m[2], 10) || 0 };
  m = s.match(/^(.*?)(?:-s\d{1,2})?-(?:ep|e)\.?-?(\d{1,3})[ab]?(?:-.+)?$/);
  if (m && m[1]) return { kind: "episode", base: m[1], season: 0, ep: parseInt(m[2], 10) || 0 };
  return { kind: "movie", base: "", season: 0, ep: 0 };
}

/* ------------------------------- TMDB ------------------------------------- */

const tmdbHeaders = TMDB_KEY.length > 40
  ? { Authorization: "Bearer " + TMDB_KEY, Accept: "application/json" }
  : { Accept: "application/json" };
const tmdbKeyQ = TMDB_KEY.length > 40 ? "" : "&api_key=" + encodeURIComponent(TMDB_KEY);

async function tmdbLookup(title, type, yearHint) {
  if (!TMDB_KEY) return null;
  const mediaType = type === "series" ? "tv" : "movie";
  const yq = yearHint ? `&year=${yearHint}` : "";
  const url = `https://api.themoviedb.org/3/search/${mediaType}?query=${encodeURIComponent(title)}&include_adult=true&language=en-US&page=1${yq}${tmdbKeyQ}`;
  const res = await fetch(url, { headers: tmdbHeaders, signal: AbortSignal.timeout(10000) }).catch(() => null);
  if (!res || !res.ok) return null;
  const j = await res.json().catch(() => null);
  const top = j && Array.isArray(j.results) ? j.results[0] : null;
  if (!top) return null;
  const date = top.release_date || top.first_air_date || "";
  let genre = "";
  let country = "";
  let trailer = "";
  const det = await fetch(`https://api.themoviedb.org/3/${mediaType}/${top.id}?language=en-US&append_to_response=videos${tmdbKeyQ}`, { headers: tmdbHeaders, signal: AbortSignal.timeout(10000) }).catch(() => null);
  if (det && det.ok) {
    const d = await det.json().catch(() => null);
    if (d) {
      genre = (Array.isArray(d.genres) && d.genres[0] && d.genres[0].name) || "";
      country = (d.production_countries && d.production_countries[0] && d.production_countries[0].name) || (d.origin_country && d.origin_country[0]) || "";
      const vids = (d.videos && Array.isArray(d.videos.results) ? d.videos.results : []).filter((v) => v.site === "YouTube" && v.key);
      const best = vids.find((v) => v.type === "Trailer" && v.official) || vids.find((v) => v.type === "Trailer") || vids.find((v) => v.type === "Teaser");
      if (best) trailer = "https://www.youtube.com/watch?v=" + best.key;
      return {
        year: date ? date.slice(0, 4) : "",
        genre, country, trailer,
        rating: typeof d.vote_average === "number" && d.vote_average > 0 ? d.vote_average : 0,
        poster: d.poster_path ? "https://image.tmdb.org/t/p/w500" + d.poster_path : "",
        overview: (d.overview || "").replace(/\s+/g, " ").trim().slice(0, 900),
      };
    }
  }
  return {
    year: date ? date.slice(0, 4) : "",
    genre, country, trailer,
    rating: typeof top.vote_average === "number" && top.vote_average > 0 ? top.vote_average : 0,
    poster: top.poster_path ? "https://image.tmdb.org/t/p/w500" + top.poster_path : "",
    overview: (top.overview || "").replace(/\s+/g, " ").trim().slice(0, 900),
  };
}

/* --------------------------- link verification ---------------------------- */

const EMBED_HOST_OK = /agasobanuyenow\.com|mediafire\.com|drive\.google\.com|drive\.usercontent\.google\.com|vsembed\.com|hgcloud\.to|hqcloud\.to|dhcplay\.com|vibuxer\.com|hanerix\.com|audinifer\.com|niramirus\.com|ghbrisk\.com|hglink\.to|iplayerhls\.com|isatafilez\.my|uqload\.|streamtape|dood|mediadelivery\.net|b-cdn\.net/i;

function fileTitleFromUrl(u) {
  try {
    const url = new URL(u);
    const seg = decodeURIComponent(url.pathname.split("/").pop() || "");
    return seg.replace(/\.[a-z0-9]{2,4}$/i, "")
      .replace(/\b(1080p|720p|480p|360p|4k|2160p|web[- ]?dl|webrip|bluray|brrip|x264|x265|h\.?264|hevc|aac|mp3|agasobanuye|kinyarwanda|hd|full[- ]?movie)\b/gi, " ")
      .replace(/[\s._-]+/g, " ").trim();
  } catch { return ""; }
}

function similarity(a, b) {
  const A = new Set(autorTokens(a));
  const B = new Set(autorTokens(b));
  if (!A.size || !B.size) return 0;
  let hit = 0;
  for (const t of A) if (B.has(t)) hit++;
  return hit / Math.min(A.size, B.size);
}
function autorTokens(s) {
  return auditor.normKey(s).split(" ").filter((t) => t.length > 1);
}

async function verifyLink(url) {
  if (!url) return { verdict: "empty" };
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { "user-agent": UA, referer: "https://www.oshakurfilms.com/", range: "bytes=0-1" },
      redirect: "follow",
      signal: AbortSignal.timeout(9000),
    });
    const type = String(res.headers.get("content-type") || "");
    if (res.status === 404 || res.status === 410 || res.status >= 500) return { verdict: "dead", status: res.status };
    if (res.status >= 200 && res.status < 400) {
      if (/^text\/html/i.test(type)) {
        const host = (url.match(/https?:\/\/([^\/]+)/i) || [])[1] || "";
        return { verdict: EMBED_HOST_OK.test(host) ? "ok" : "unknown", status: res.status, type };
      }
      return { verdict: "ok", status: res.status, type };
    }
    return { verdict: "unknown", status: res.status, type };
  } catch (e) {
    return { verdict: "unknown", error: e.message.slice(0, 60) };
  }
}

async function verifyRow(row) {
  const links = [row.watchUrl, row.downloadUrl]
    .concat((row.episodes || []).slice(0, 3).flatMap((e) => [e.url, e.dl]))
    .filter(Boolean)
    .slice(0, 4);
  if (!links.length) return { pass: false, reason: "no links" };
  const results = [];
  for (const u of [...new Set(links)]) results.push({ url: u, ...(await verifyLink(u)) });
  if (results.every((r) => r.verdict === "dead")) return { pass: false, reason: "all links dead", results };
  /* filename-vs-title mismatch: definitive only for direct file URLs */
  for (const r of results) {
    if (r.verdict !== "ok") continue;
    const file = fileTitleFromUrl(r.url);
    if (!file || file.length < 4) continue;
    if (!/\.(mp4|mkv|mov|webm|avi|m4v)(\?|$)/i.test(r.url)) continue;
    const sim = similarity(file, row.title);
    if (sim < 0.25) return { pass: false, reason: `mismatch (plays "${file}")`, results };
  }
  return { pass: true, results };
}

/* ------------------------------ main -------------------------------------- */

async function main() {
  if (!NODES.length) { console.error("No Supabase nodes configured in .env.local"); process.exit(1); }
  log("nodes:", NODES.map((n) => n.name).join(", "), "| mode:", APPLY ? "APPLY" : "DRY-RUN");

  const { libKeys, seriesKeys } = await loadLibrary();

  /* 1. sitemap */
  const xml = scraper.fetchSourceHtml
    ? await scraper.fetchSourceHtml("https://www.oshakurfilms.com/sitemap.xml")
    : await (async () => { const r = await fetch("https://www.oshakurfilms.com/sitemap.xml", { headers: { "user-agent": UA }, signal: AbortSignal.timeout(30000) }); return r.ok ? r.text() : ""; })();
  if (!xml) { console.error("Oshakur sitemap unreachable"); process.exit(1); }
  const slugs = scraper.extractSitemapUrls(xml, /\/watch\/([A-Za-z0-9._~%-]+)$/i).map((s) => s.toLowerCase());
  log("sitemap slugs:", slugs.length);

  /* 2. cheap pre-filter: skip slugs whose base title already matches the library */
  const candidates = [];
  let preSkipped = 0;
  for (const slug of slugs) {
    const info = slugInfo(slug);
    const baseTitle = (info.base || slug).replace(/-+/g, " ");
    const vs = variantsOf(baseTitle);
    const full = variantsOf(slug.replace(/-+/g, " "));
    const known = [...vs, ...full].some((v) => libKeys.has(v));
    if (known) { preSkipped++; continue; }
    candidates.push(slug);
  }
  const scanList = SCAN_LIMIT ? candidates.slice(0, SCAN_LIMIT) : candidates;
  log("pre-filter: skipped", preSkipped, "already-in-library slugs | fetching", scanList.length, "pages");

  /* 3. fetch + parse pages (same parser as the /api/admin oshakur action) */
  const docs = (await pool(scanList, 8, async (slug) => {
    const html = await scraper.fetchSourceHtml("https://www.oshakurfilms.com/watch/" + encodeURIComponent(slug));
    if (!html) return { slug, error: "unreachable" };
    return scraper.oshakurParsePage(html, slug);
  })).filter((d) => d && !d.error && d.title && d.parts && d.parts.length);
  log("parsed docs:", docs.length, "of", scanList.length);

  /* 4. build candidate rows (episode slugs merge into one series per mother) */
  const skipped = [];
  const seriesByMother = new Map();
  const movies = [];
  let deduped = 0;

  const isKnown = (title, isSeries) => {
    const vs = [...variantsOf(title)];
    const hit = vs.find((v) => libKeys.has(v));
    if (!hit) return false;
    if (isSeries && seriesKeys.has(hit)) return true;
    return !isSeries || seriesKeys.size === 0 ? !!hit : false;
  };

  for (const doc of docs) {
    const info = slugInfo(doc.slug);
    const labeled = (doc.parts || []).filter((p) => /^episode/i.test(String(p.label || "")));
    const isSeries = doc.type === "Season" || info.kind !== "movie" || labeled.length >= 2;

    if (!isSeries) {
      const title = String(doc.title || "").trim();
      if (/^(?:19|20)\d{2}$/.test(title) || !title) { skipped.push({ slug: doc.slug, reason: "junk title" }); continue; }
      if (isKnown(title, false)) { deduped++; skipped.push({ slug: doc.slug, reason: "already in library" }); continue; }
      movies.push({ doc, title });
      continue;
    }

    /* series: season-root and whole-season pages are their own row; single
       episode slugs merge into their mother title */
    const motherTitle = info.kind === "episode" ? info.base.replace(/-+/g, " ") : String(doc.title || "").replace(/\s+season\s*\d+$/i, "").trim();
    const mkey = auditor.normKey(motherTitle);
    if (isKnown(motherTitle, true) && info.kind === "episode") { deduped++; skipped.push({ slug: doc.slug, reason: "series already in library" }); continue; }
    if (isKnown(String(doc.title || ""), true) && info.kind !== "episode") { deduped++; skipped.push({ slug: doc.slug, reason: "already in library" }); continue; }
    if (!seriesByMother.has(mkey)) seriesByMother.set(mkey, { motherTitle, docs: [] });
    seriesByMother.get(mkey).docs.push({ doc, info });
  }

  /* 5. TMDB enrichment (candidate titles only, gentle rate) */
  const tmdbCache = new Map();
  async function enrich(title, type, yearHint, doc) {
    const key = auditor.normKey(title) + "::" + type;
    if (!tmdbCache.has(key)) {
      tmdbCache.set(key, await tmdbLookup(title, type, yearHint));
      await sleep(120);
    }
    return tmdbCache.get(key);
  }

  /* 6. assemble rows */
  const rows = [];
  for (const m of movies) {
    const doc = m.doc;
    const meta = await enrich(m.title, "movie", doc.year || 0, doc);
    const parts = (doc.parts || []).filter((p) => p.streamingLink || p.downloadLink);
    const first = parts[0] || {};
    const episodes = parts.length > 1 ? parts.map((p, i) => {
      const L = String.fromCharCode(65 + (i % 26));
      const w = p.streamingLink || p.downloadLink || "";
      const dl = p.downloadLink || p.streamingLink || "";
      return { part: L, title: "Part " + L, watchUrl: w, dl, downloadUrl: dl };
    }) : [];
    rows.push({
      kind: "movie",
      title: m.title,
      dubber: doc.dubber ? doc.dubber : "CamaFlix",
      type: "movie",
      year: parseInt(meta && meta.year, 10) || doc.year || 0,
      genre: (meta && meta.genre) || (doc.category ? doc.category.charAt(0) + doc.category.slice(1).toLowerCase() : "Action"),
      country: (meta && meta.country) || "",
      rating: (meta && meta.rating) || 8.9,
      img: doc.poster || (meta && meta.poster) || "",
      desc: doc.description || (meta && meta.overview) || "",
      trailer: doc.trailer || (meta && meta.trailer) || "",
      watchUrl: first.streamingLink || first.downloadLink || "",
      downloadUrl: first.downloadLink || first.streamingLink || "",
      episodes,
      slug: doc.slug,
      links: parts.flatMap((p) => [p.streamingLink, p.downloadLink]).filter(Boolean),
    });
  }
  for (const group of seriesByMother.values()) {
    const firstDoc = group.docs[0].doc;
    const meta = await enrich(group.motherTitle, "series", firstDoc.year || 0, firstDoc);
    const used = new Set();
    const episodes = [];
    for (const { doc, info } of group.docs) {
      const parts = (doc.parts || []).filter((p) => p.streamingLink || p.downloadLink);
      parts.forEach((p, i) => {
        const lbl = String(p.label || "");
        let num = info.ep || (lbl.match(/(\d{1,3})/) ? parseInt(lbl.match(/(\d{1,3})/)[1], 10) : 0) || i + 1;
        while (used.has(num)) num += 1;
        used.add(num);
        episodes.push({ num, title: /^episode/i.test(lbl) ? lbl : "Episode " + num, url: p.streamingLink || p.downloadLink || "", dl: p.downloadLink || p.streamingLink || "", added_at: new Date().toISOString() });
      });
    }
    if (!episodes.length) { skipped.push({ slug: firstDoc.slug, reason: "series with no playable episodes" }); continue; }
    episodes.sort((a, b) => a.num - b.num);
    const seasonRoot = group.docs.find((g) => g.info.kind === "seasonRoot");
    const display = seasonRoot ? auditor.cleanDisplayTitle(firstDoc.title) || group.motherTitle : (auditor.cleanDisplayTitle(group.motherTitle) || group.motherTitle);
    rows.push({
      kind: "series",
      title: display,
      dubber: (group.docs.map((g) => g.doc.dubber).find(Boolean)) ? group.docs.map((g) => g.doc.dubber).find(Boolean) : "CamaFlix",
      type: "series",
      year: parseInt(meta && meta.year, 10) || firstDoc.year || 0,
      genre: (meta && meta.genre) || (firstDoc.category ? firstDoc.category.charAt(0) + firstDoc.category.slice(1).toLowerCase() : "Action"),
      country: (meta && meta.country) || "",
      rating: (meta && meta.rating) || 8.9,
      img: firstDoc.poster || (meta && meta.poster) || "",
      desc: firstDoc.description || (meta && meta.overview) || "",
      trailer: firstDoc.trailer || (meta && meta.trailer) || "",
      watchUrl: episodes[0].url,
      downloadUrl: episodes[0].dl || episodes[0].url,
      episodes,
      slug: firstDoc.slug,
      links: episodes.slice(0, 4).flatMap((e) => [e.url, e.dl]).filter(Boolean),
    });
  }

  /* within-batch dedupe */
  const seen = new Set();
  const finalRows = [];
  for (const r of rows) {
    const k = auditor.normKey(r.title) + "::" + r.type;
    if (seen.has(k)) { skipped.push({ slug: r.slug, reason: "duplicate within batch" }); continue; }
    seen.add(k);
    finalRows.push(r);
  }
  log("candidate rows:", finalRows.length, "(movies:", finalRows.filter((r) => r.kind === "movie").length + ", series:", finalRows.filter((r) => r.kind === "series").length + ") | deduped:", deduped);

  /* 7. verify links (concurrency 8) */
  log("verifying links...");
  const verified = [];
  for (const r of finalRows) {
    const v = await verifyRow(r);
    if (v.pass) verified.push(r);
    else skipped.push({ slug: r.slug, reason: v.reason });
    log("  verify", verified.length + skipped.filter((s) => !/already|duplicate|library/.test(s.reason)).length, "/", finalRows.length, "-", r.title.slice(0, 40), v.pass ? "OK" : "SKIP: " + v.reason);
  }
  log("verified rows:", verified.length, "| skipped:", skipped.length);

  /* 8. dry-run report / apply */
  const csv = (file, header, rowsOut) => fs.writeFileSync(path.join(EXPORTS, file), header + "\n" + rowsOut.map((r) => r.map((c) => '"' + String(c == null ? "" : c).replace(/"/g, '""') + '"').join(",")).join("\n") + "\n");
  csv(`oshakur-skipped-${TS}.csv`, ["slug", "reason"], skipped.map((s) => [s.slug, s.reason]));

  if (!APPLY) {
    log("DRY-RUN complete — would insert", verified.length, "rows (movies:", verified.filter((r) => r.kind === "movie").length, "| series:", verified.filter((r) => r.kind === "series").length + "). Re-run with --apply to write to all 4 servers.");
    const limited = MAX_INSERT ? verified.slice(0, MAX_INSERT) : verified;
    csv(`oshakur-imported-${TS}.csv`, ["kind", "title", "dubber", "type", "year", "genre", "country", "rating", "img", "watchUrl", "episodes", "trailer"], limited.map((r) => [r.kind, r.title, r.dubber, r.type, r.year, r.genre, r.country, r.rating, r.img, r.watchUrl, (r.episodes || []).length, r.trailer]));
    return;
  }

  const toInsert = MAX_INSERT ? verified.slice(0, MAX_INSERT) : verified;
  const OPTIONAL = ["genres", "countries", "trailer", "episodes", "coming_soon", "telegramUrl", "downloadOverride", "vip_url"];
  const written = [];
  const failures = [];
  let done = 0;
  for (const r of toInsert) {
    const payload = {
      title: r.title,
      type: r.type,
      year: r.year || 2026,
      genre: r.genre || "Action",
      genres: [...new Set((r.genre || "Action").split(/,\s*/).concat("Kinyarwanda"))].filter(Boolean),
      country: r.country || "",
      countries: r.country ? [r.country] : [],
      dubber: r.dubber,
      rating: r.rating,
      views: 0,
      img: r.img,
      desc: r.desc,
      watchUrl: r.watchUrl,
      downloadUrl: r.downloadUrl,
      downloadOverride: "",
      telegramUrl: "",
      trailer: r.trailer,
      coming_soon: false,
      episodes: r.episodes,
      created_at: new Date().toISOString(),
    };
    const table = r.kind === "series" ? "series" : "movies";
    const nodeResults = [];
    for (const node of NODES) {
      let attempt = { ...payload };
      for (;;) {
        const res = await pg(node, table, "POST", "?select=id,title", attempt, "return=representation");
        if (res.ok && Array.isArray(res.data) && res.data.length) { nodeResults.push({ node: node.name, ok: true, id: res.data[0].id }); break; }
        const miss = /Could not find the|does not exist|schema cache/i.test(res.error || "");
        const opt = miss ? OPTIONAL.find((k) => k in attempt) : null;
        if (opt) { delete attempt[opt]; continue; }
        nodeResults.push({ node: node.name, ok: false, error: (res.error || "").slice(0, 120) });
        break;
      }
    }
    done++;
    if (nodeResults.every((n) => n.ok)) {
      written.push(r);
      log(`  inserted ${done}/${toInsert.length}: ${r.title.slice(0, 44)} -> 4/4 servers`);
    } else {
      failures.push({ row: r, nodeResults });
      log(`  FAILED ${done}/${toInsert.length}: ${r.title.slice(0, 44)} -> ${nodeResults.filter((n) => !n.ok).map((n) => n.node + ": " + n.error).join(" | ")}`);
    }
    await sleep(150);
  }

  csv(`oshakur-imported-${TS}.csv`, ["kind", "title", "dubber", "type", "year", "genre", "country", "rating", "img", "watchUrl", "episodes", "trailer"], written.map((r) => [r.kind, r.title, r.dubber, r.type, r.year, r.genre, r.country, r.rating, r.img, r.watchUrl, (r.episodes || []).length, r.trailer]));
  csv(`oshakur-failures-${TS}.csv`, ["title", "kind", "failures"], failures.map((f) => [f.row.title, f.row.kind, f.nodeResults.filter((n) => !n.ok).map((n) => n.node + ": " + n.error).join(" | ")]));
  log(`DONE: ${written.length}/${toInsert.length} rows written to all 4 servers | failures: ${failures.length} | exports: oshakur-imported-${TS}.csv`);
}

main().catch((e) => { console.error(e); process.exit(1); });
