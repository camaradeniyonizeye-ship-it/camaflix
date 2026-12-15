#!/usr/bin/env node
/* scripts/resolve-db-downloads.mjs — pre-click download-link transformer.
   Converts EVERY applicable indirect/landing link in Supabase into a verified
   direct .mp4 URL BEFORE users click, so clicks are instant (no probe delay).

   Server discipline (strict): movies stay on SUPABASE_URL (Server 1) only,
   series stay on SUPABASE_2_URL (Server 2) only. NO dual-writes.

   Usage:
     node scripts/resolve-db-downloads.mjs                 # dry-run (safe preview)
     node scripts/resolve-db-downloads.mjs --apply         # write DB + fallback
     node scripts/resolve-db-downloads.mjs --apply --refresh-all
     node scripts/resolve-db-downloads.mjs --limit=50 --concurrency=10

   Flags:
     --dry-run        (default) resolve and report, write nothing
     --apply          PATCH rows back to Supabase + sync data/catalog-fallback.json
     --refresh-all    also re-verify previously resolved / tokenized direct URLs
                      and re-resolve any that fail the Range probe
     --limit=N        cap rows processed per table (testing)
     --concurrency=N  parallel rows resolved at once (default 10)

   Uses the SHARED resolver in lib/api/download.js (resolveToDirectMp4) — the
   exact same logic /api/download applies at click time. Zero npm packages. */

import fs from "node:fs";
import path from "node:path";
import dl from "../lib/api/download.js";
const { resolveToDirectMp4, isDirectFileUrl, isPageFamilyUrl } = dl;

const APPLY = process.argv.includes("--apply");
const REFRESH_ALL = process.argv.includes("--refresh-all");
const LIMIT = (() => {
  const a = process.argv.find((x) => x.startsWith("--limit="));
  const n = a ? parseInt(a.split("=")[1], 10) : 0;
  return Number.isFinite(n) && n > 0 ? n : 0;
})();
const CONCURRENCY = (() => {
  const a = process.argv.find((x) => x.startsWith("--concurrency="));
  const n = a ? parseInt(a.split("=")[1], 10) : 10;
  return Number.isFinite(n) && n > 0 ? n : 10;
})();

const S1_URL = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const S1_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const S2_URL = (process.env.SUPABASE_2_URL || "").replace(/\/+$/, "");
const S2_KEY = process.env.SUPABASE_2_SERVICE_ROLE_KEY || "";

const FALLBACK_FILE = path.resolve("data/catalog-fallback.json");
const MAPPING_FILE = path.resolve("data/download-resolutions.json");

const TOKEN_RE = /(?:[?&])(?:token|expires|exp|sig|signature|st|e|se|k|key|h|hash|verify|dl|download_token)=/i;
const PLACEHOLDER_RE = /^https?:\/\/(?:live\.mp4|www\.live\.mp4)/i;

/* ------------------------- Supabase REST helpers ------------------------- */

async function fetchAllRows(baseUrl, key, table) {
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
      throw new Error(`${table} fetch failed (offset ${offset}): HTTP ${res.status} ${await res.text()}`);
    }
    const chunk = await res.json();
    rows.push(...chunk);
    const range = res.headers.get("content-range") || "";
    const total = Number(range.split("/")[1] || 0);
    if (!chunk.length || (total && rows.length >= total) || chunk.length < pageSize) break;
  }
  return rows;
}

async function upsertRows(baseUrl, key, table, rows) {
  let pushed = 0;
  for (let i = 0; i < rows.length; i += 100) {
    const batch = rows.slice(i, i + 100);
    const res = await fetch(`${baseUrl}/rest/v1/${table}?on_conflict=id`, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify(batch),
      signal: AbortSignal.timeout(120000),
    });
    if (!res.ok) {
      throw new Error(`${table} upsert batch ${i} failed: HTTP ${res.status} ${await res.text()}`);
    }
    pushed += batch.length;
  }
  return pushed;
}

/* --------------------------- link collection ----------------------------- */

const ROW_FIELDS = ["downloadOverride", "downloadUrl", "watchUrl"];
const EP_FIELDS = ["url", "dl", "watchUrl", "downloadUrl"];

function collectLinks(row) {
  const links = [];
  const seen = new Set();
  const add = (field, epIndex, url) => {
    const u = String(url || "").trim();
    if (!/^https?:\/\//i.test(u) || seen.has(u)) return;
    seen.add(u);
    links.push({ field, epIndex, url: u });
  };
  for (const f of ROW_FIELDS) add(f, null, row[f]);
  const eps = Array.isArray(row.episodes) ? row.episodes : [];
  eps.forEach((ep, i) => {
    if (!ep) return;
    for (const f of EP_FIELDS) add(f, i, ep[f]);
  });
  return links;
}

function setLink(row, field, epIndex, newUrl) {
  if (epIndex == null) {
    row[field] = newUrl;
  } else if (Array.isArray(row.episodes) && row.episodes[epIndex]) {
    row.episodes[epIndex][field] = newUrl;
  }
}

/* ------------------------- resolution machinery --------------------------- */

/* Global per-run cache: identical URLs across rows are resolved once. */
const resolveCache = new Map();
async function resolveOnce(url) {
  if (resolveCache.has(url)) return resolveCache.get(url);
  const result = await resolveToDirectMp4(url);
  resolveCache.set(url, result);
  return result;
}

/* Original-source map for --refresh-all: resolved URL -> what it came from. */
let mapping = { generatedAt: null, resolutions: [] };
const mappingByKey = new Map();
function loadMapping() {
  try {
    const parsed = JSON.parse(fs.readFileSync(MAPPING_FILE, "utf8"));
    if (Array.isArray(parsed.resolutions)) mapping = parsed;
  } catch { /* first run: no mapping yet */ }
  for (const r of mapping.resolutions || []) {
    mappingByKey.set(`${r.table}:${r.id}:${r.field}:${r.epIndex ?? -1}:${r.to}`, r.from);
  }
}
function recordMapping(table, id, field, epIndex, from, to) {
  if (!to || to === from) return;
  mappingByKey.set(`${table}:${id}:${field}:${epIndex ?? -1}:${to}`, from);
  mapping.resolutions = (mapping.resolutions || []).filter(
    (r) => !(r.table === table && r.id === id && r.field === field && r.epIndex === epIndex)
  );
  mapping.resolutions.push({ table, id, field, epIndex, from, to, at: new Date().toISOString() });
  if (mapping.resolutions.length > 20000) mapping.resolutions = mapping.resolutions.slice(-20000);
}

/* ------------------------------ host report ------------------------------ */

const hostStats = new Map();
function hostOf(u) {
  try { return new URL(u).hostname.replace(/^www\./i, ""); } catch { return "(invalid)"; }
}
function tally(host, bucket, sample) {
  let s = hostStats.get(host);
  if (!s) { s = { scanned: 0, transformed_to_mp4: 0, already_direct: 0, unresolvable_or_dead: 0, samples: [] }; hostStats.set(host, s); }
  s[bucket] += 1;
  if (sample && s.samples.length < 3) s.samples.push(sample);
}

/* ----------------------------- row processing ---------------------------- */

async function processRowAsync(serverLabel, table, row) {
  const links = collectLinks(row);
  if (!links.length) return { changed: false };
  let changed = false;
  for (const { field, epIndex, url } of links) {
    const host = hostOf(url);
    let stat = hostStats.get(host);
    if (!stat) { stat = { scanned: 0, transformed_to_mp4: 0, already_direct: 0, unresolvable_or_dead: 0, samples: [] }; hostStats.set(host, stat); }
    stat.scanned += 1;

    if (PLACEHOLDER_RE.test(url)) { stat.unresolvable_or_dead += 1; continue; }

    let from = url;

    /* --refresh-all: probe already-direct links; on failure, re-resolve from
       the recorded original (mapping) so expired tokens get renewed. */
    if (REFRESH_ALL && isDirectFileUrl(url) && !isPageFamilyUrl(url)) {
      resolveCache.delete(url);
      const r = await resolveOnce(url);
      if (r.verified) { stat.already_direct += 1; continue; }
      const original = mappingByKey.get(`${table}:${row.id}:${field}:${epIndex ?? -1}:${url}`);
      if (original && original !== url) {
        from = original;
        const r2 = await resolveOnce(original);
        if (r2.verified && r2.url && r2.url !== url) {
          setLink(row, field, epIndex, r2.url);
          recordMapping(table, row.id, field, epIndex, original, r2.url);
          stat.transformed_to_mp4 += 1;
          if (stat.samples.length < 3) stat.samples.push({ before: url, after: r2.url, row: `${table}#${row.id}` });
          changed = true;
        } else {
          stat.unresolvable_or_dead += 1;
        }
      } else {
        stat.unresolvable_or_dead += 1;
      }
      continue;
    }

    const r = await resolveOnce(url);
    if (r.kind === "invalid") { stat.unresolvable_or_dead += 1; continue; }

    if (r.kind === "direct") {
      if (r.verified) stat.already_direct += 1;
      else stat.unresolvable_or_dead += 1;
      continue;
    }

    if (r.verified && r.url && r.url !== url) {
      setLink(row, field, epIndex, r.url);
      recordMapping(table, row.id, field, epIndex, from, r.url);
      stat.transformed_to_mp4 += 1;
      if (stat.samples.length < 3) stat.samples.push({ before: url, after: r.url, row: `${table}#${row.id}` });
      changed = true;
    } else {
      stat.unresolvable_or_dead += 1;
    }
  }
  return { changed };
}

async function runPool(items, worker) {
  const results = [];
  let idx = 0;
  const lanes = Array.from({ length: Math.min(CONCURRENCY, Math.max(items.length, 1)) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await worker(items[i]);
    }
  });
  await Promise.all(lanes);
  return results;
}

/* --------------------------- fallback JSON sync --------------------------- */

function syncFallback({ moviesChanged, seriesChanged }) {
  if (!fs.existsSync(FALLBACK_FILE)) {
    console.log("fallback: data/catalog-fallback.json not found — skipped");
    return;
  }
  const fb = JSON.parse(fs.readFileSync(FALLBACK_FILE, "utf8"));
  let fbUpdates = 0;
  const syncList = (list, changedRows) => {
    if (!Array.isArray(list) || !changedRows.size) return;
    const byId = new Map();
    const bySlug = new Map();
    for (const r of changedRows) {
      if (r.id != null) byId.set(String(r.id), r);
      if (r.slug) bySlug.set(String(r.slug).toLowerCase(), r);
    }
    for (const fbRow of list) {
      const match =
        (fbRow.id != null && byId.get(String(fbRow.id))) ||
        (fbRow.slug && bySlug.get(String(fbRow.slug).toLowerCase()));
      if (!match) continue;
      for (const f of ROW_FIELDS) {
        if (match[f] !== undefined && fbRow[f] !== match[f] && typeof match[f] === "string") { fbRow[f] = match[f]; fbUpdates += 1; }
      }
      if (Array.isArray(match.episodes) && Array.isArray(fbRow.episodes) && fbRow.episodes.length === match.episodes.length) {
        match.episodes.forEach((ep, i) => {
          for (const f of EP_FIELDS) {
            if (ep && fbRow.episodes[i] && ep[f] !== undefined && fbRow.episodes[i][f] !== ep[f]) { fbRow.episodes[i][f] = ep[f]; fbUpdates += 1; }
          }
        });
      }
    }
  };
  syncList(fb.movies, moviesChanged);
  syncList(fb.series, seriesChanged);
  if (fbUpdates > 0) {
    fs.writeFileSync(FALLBACK_FILE, JSON.stringify(fb, null, 2) + "\n");
    console.log(`fallback: synced ${fbUpdates} link field(s) into data/catalog-fallback.json`);
  } else {
    console.log("fallback: no matching rows needed updates");
  }
}

/* ---------------------------------- main ---------------------------------- */

async function main() {
  console.log(`resolve-db-downloads: mode=${APPLY ? "APPLY" : "DRY-RUN"} refreshAll=${REFRESH_ALL} limit=${LIMIT || "all"} concurrency=${CONCURRENCY}`);
  if (!S1_URL || !S1_KEY || !S2_URL || !S2_KEY) {
    console.error("ERROR: set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_2_URL, SUPABASE_2_SERVICE_ROLE_KEY in the environment.");
    process.exit(1);
  }

  loadMapping();

  const [movies, series] = await Promise.all([
    fetchAllRows(S1_URL, S1_KEY, "movies"),
    fetchAllRows(S2_URL, S2_KEY, "series"),
  ]);
  console.log(`scanned server rows: movies=${movies.length} (Server 1) series=${series.length} (Server 2)`);

  const moviesJob = LIMIT ? movies.slice(0, LIMIT) : movies;
  const seriesJob = LIMIT ? series.slice(0, LIMIT) : series;

  const moviesResults = await runPool(moviesJob, (row) => processRowAsync("s1", "movies", row));
  const seriesResults = await runPool(seriesJob, (row) => processRowAsync("s2", "series", row));

  const moviesChangedRows = moviesJob.filter((_, i) => moviesResults[i] && moviesResults[i].changed);
  const seriesChangedRows = seriesJob.filter((_, i) => seriesResults[i] && seriesResults[i].changed);

  let pushedMovies = 0;
  let pushedSeries = 0;
  if (APPLY) {
    if (moviesChangedRows.length) pushedMovies = await upsertRows(S1_URL, S1_KEY, "movies", moviesChangedRows);
    if (seriesChangedRows.length) pushedSeries = await upsertRows(S2_URL, S2_KEY, "series", seriesChangedRows);
    if (moviesChangedRows.length || seriesChangedRows.length) {
      mapping.generatedAt = new Date().toISOString();
      fs.mkdirSync(path.dirname(MAPPING_FILE), { recursive: true });
      fs.writeFileSync(MAPPING_FILE, JSON.stringify(mapping, null, 2) + "\n");
    }
    console.log(`apply: upserted movies=${pushedMovies}/${moviesChangedRows.length} (Server 1) series=${pushedSeries}/${seriesChangedRows.length} (Server 2)`);
    syncFallback({ moviesChanged: new Set(moviesChangedRows), seriesChanged: new Set(seriesChangedRows) });
  } else {
    console.log(`dry-run: would update movies=${moviesChangedRows.length} (Server 1) series=${seriesChangedRows.length} (Server 2) — re-run with --apply to write`);
  }

  /* --------------------------- per-host report --------------------------- */
  const totals = { scanned: 0, transformed_to_mp4: 0, already_direct: 0, unresolvable_or_dead: 0 };
  const hostLines = [];
  for (const [host, s] of [...hostStats.entries()].sort((a, b) => b[1].scanned - a[1].scanned)) {
    totals.scanned += s.scanned;
    totals.transformed_to_mp4 += s.transformed_to_mp4;
    totals.already_direct += s.already_direct;
    totals.unresolvable_or_dead += s.unresolvable_or_dead;
    hostLines.push({ host, ...s });
  }

  console.log("\n================ PER-HOST REPORT ================");
  for (const h of hostLines) {
    console.log(`\n[${h.host}] scanned=${h.scanned} transformed_to_mp4=${h.transformed_to_mp4} already_direct=${h.already_direct} unresolvable_or_dead=${h.unresolvable_or_dead}`);
    for (const s of h.samples) {
      console.log(`   before: ${String(s.before).slice(0, 140)}`);
      console.log(`   after : ${String(s.after).slice(0, 140)}`);
    }
  }
  console.log("\n================ TOTALS ================");
  console.log(JSON.stringify({
    mode: APPLY ? "apply" : "dry-run",
    refreshAll: REFRESH_ALL,
    scanned: totals.scanned,
    transformed_to_mp4: totals.transformed_to_mp4,
    already_direct: totals.already_direct,
    unresolvable_or_dead: totals.unresolvable_or_dead,
    moviesRowsChanged: moviesChangedRows.length,
    seriesRowsChanged: seriesChangedRows.length,
    pushedMovies,
    pushedSeries,
    mappingEntries: (mapping.resolutions || []).length,
    hosts: hostLines.length,
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
