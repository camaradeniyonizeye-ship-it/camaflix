#!/usr/bin/env node
/* DB CLEAN — CLI runner for the shared 7-point catalog hygiene audit.
   Usage:
     npm run db:clean                       (dry run over movies + series)
     npm run db:clean -- --apply            (write repairs back to Supabase)
     npm run db:clean -- --table=movies --check-links
   Env: SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY,
   TMDB_API_KEY (optional — enables TMDB year/poster/trailer backfill),
   OMDB_API_KEY (optional — enables the OMDb anchor + TMDB dual-source check).
   Reads .env.local then .env when present (no extra packages). */

import { readFileSync } from "node:fs";
import { auditAndRepairRow, buildCanonicalDubbers } from "../lib/db-hygiene.js";

function loadEnvFile(path) {
  try {
    const txt = readFileSync(path, "utf8");
    txt.split(/\r?\n/).forEach(function (line) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m) return;
      let v = m[2].trim();
      if ((v.startsWith("\"") && v.endsWith("\"")) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (!(m[1] in process.env)) process.env[m[1]] = v;
    });
  } catch (e) {}
}
loadEnvFile(".env.local");
loadEnvFile(".env");

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/+$/, "");
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
const TMDB_API_KEY = process.env.TMDB_API_KEY || process.env.TMDB_KEY || "";
const OMDB_API_KEY = process.env.OMDB_API_KEY || "";

const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const CHECK_LINKS = args.includes("--check-links");
const tableArg = (args.find(function (a) { return a.startsWith("--table="); }) || "--table=all").split("=")[1] || "all";
const CHECK_REMOTE = true; /* poster/trailer liveness: cheap HEAD checks, on by default */

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY (set them in .env.local / .env or the environment).");
  process.exit(1);
}

function plog(method, table, query, body, prefer) {
  return fetch(SUPABASE_URL + "/rest/v1/" + table + "?" + query, {
    method: method,
    headers: Object.assign({
      apikey: SERVICE_KEY,
      Authorization: "Bearer " + SERVICE_KEY,
      "Content-Type": "application/json"
    }, prefer ? { Prefer: prefer } : {}),
    body: body ? JSON.stringify(body) : undefined
  });
}

/* Canonical dubber spelling comes straight from the `dubbers` table. */
async function fetchDubbers() {
  const r = await plog("GET", "dubbers", "select=name", null, null);
  if (!r.ok) return [];
  return r.json().catch(function () { return []; });
}

const SUMMARY = { scanned: 0, titlesSlugs: 0, years: 0, genresCountries: 0, dubbers: 0, posters: 0, trailers: 0, descriptions: 0, ratings: 0, deadLinks: 0, verified: 0, quarantined: 0 };

function bump(field) {
  if (field === "title" || field === "slug") SUMMARY.titlesSlugs++;
  else if (field === "year") SUMMARY.years++;
  else if (field === "genre" || field === "country") SUMMARY.genresCountries++;
  else if (field === "dubber") SUMMARY.dubbers++;
  else if (field === "img") SUMMARY.posters++;
  else if (field === "trailer") SUMMARY.trailers++;
  else if (field === "description") SUMMARY.descriptions++;
  else if (field === "rating") SUMMARY.ratings++;
}

function printDiff(row, changes, links) {
  console.log("\n# " + (row.id || "?") + " — " + String(row.title || "").slice(0, 70));
  changes.forEach(function (c) {
    const before = String(c.before == null ? "" : c.before).replace(/\s+/g, " ").slice(0, 60);
    const after = String(c.after == null ? "" : c.after).replace(/\s+/g, " ").slice(0, 60);
    console.log("  " + c.field.padEnd(9) + " " + before + "  ->  " + after);
  });
  if (links) {
    const l = Object.keys(links).map(function (k) { return k + ":" + links[k]; }).join(" ");
    console.log("  links     " + l);
  }
}

async function runPass(label, target) {
  const BATCH = 250;
  let offset = 0;
  let total = null;
  console.log("\n=== " + label + " ===");
  for (;;) {
    const q = new URLSearchParams();
    q.set("select", "*");
    q.set("order", "id.asc");
    q.set("limit", String(BATCH));
    q.set("offset", String(offset));
    q.set("type", "eq." + target.type);
    /* Split tables: series rows live in the dedicated `series` table after the
       migration; pre-migration that read fails and we fall back to the movies
       table filtered by type. */
    let table = target.table;
    let r = await plog("GET", table, q.toString(), null, "count=exact");
    if (!r.ok && target.table === "series") {
      table = "movies";
      r = await plog("GET", table, q.toString(), null, "count=exact");
    }
    if (!r.ok) {
      console.error("Supabase read failed (" + r.status + "): " + (await r.text().catch(function () { return ""; })).slice(0, 300));
      process.exit(1);
    }
    const cr = r.headers.get("content-range") || "";
    const t = parseInt(cr.split("/")[1], 10);
    if (Number.isFinite(t)) total = t;
    const rows = await r.json().catch(function () { return []; });
    if (!Array.isArray(rows) || !rows.length) break;

    const usedSlugs = new Set();
    for (const row of rows) {
      SUMMARY.scanned++;
      const out = await auditAndRepairRow(row, target.type === "series" ? "series" : "movie", canonicalDubbers, {
        tmdbApiKey: TMDB_API_KEY,
        omdbApiKey: OMDB_API_KEY,
        checkRemote: CHECK_REMOTE,
        checkLinks: CHECK_LINKS,
        usedSlugs: usedSlugs
      });
      if (out.verified && out.verified.status === "verified") SUMMARY.verified++;
      if (out.verified && out.verified.status === "needs_review") SUMMARY.quarantined++;
      if (out.verified && out.verified.status === "needs_review") {
        console.log("  quarantine match_status=needs_review (OMDb vs TMDB mismatch blocked)");
      }
      if (out.changed || CHECK_LINKS) printDiff(row, out.changes, CHECK_LINKS ? out.links : null);
      out.changes.forEach(function (c) { if (c.field !== "title" && c.field !== "slug") bump(c.field); });
      if (out.deadLinks) SUMMARY.deadLinks += out.deadLinks;

      if (APPLY && out.changed) {
        const patch = {};
        ["title", "slug", "year", "genre", "country", "dubber", "img", "trailer", "description", "rating"].forEach(function (k) {
          if (out.changes.some(function (c) { return c.field === k; })) patch[k] = row[k];
        });
        if (out.hasMatchStatusColumn && out.matchStatus) patch.match_status = out.matchStatus;
        if (Object.keys(patch).length) {
          const w = await plog("PATCH", table, "id=eq." + encodeURIComponent(row.id), patch, "return=minimal");
          if (!w.ok) console.error("  PATCH failed for id " + row.id + " (" + w.status + ")");
        }
      }
    }

    offset += rows.length;
    if (total != null) console.error("  ... " + Math.min(offset, total) + " / " + total + (APPLY ? " [APPLY]" : " [dry run]"));
    if (rows.length < BATCH) break;
    if (total != null && offset >= total) break;
  }
}

const dubberRows = await fetchDubbers();
const canonicalDubbers = buildCanonicalDubbers(dubberRows);
console.log("Camaflix DB hygiene — " + (APPLY ? "APPLY MODE (writes repairs)" : "DRY RUN (no writes)") +
  " | TMDB " + (TMDB_API_KEY ? "on" : "off") + " | OMDb " + (OMDB_API_KEY ? "on" : "off") +
  " | link liveness " + (CHECK_LINKS ? "on" : "off"));

if (tableArg === "movies" || tableArg === "all") await runPass("Movies", { table: "movies", type: "movie" });
if (tableArg === "series" || tableArg === "all") await runPass("Series", { table: "series", type: "series" });

console.log("\n===== SUMMARY =====");
console.log("Total Scanned:            " + SUMMARY.scanned);
console.log("Titles/Slugs Fixed:       " + SUMMARY.titlesSlugs);
console.log("Years Fixed:              " + SUMMARY.years);
console.log("Genres/Countries Normal.: " + SUMMARY.genresCountries);
console.log("Dubbers Fixed:            " + SUMMARY.dubbers);
console.log("Posters Repaired:         " + SUMMARY.posters);
console.log("Trailers Filled:          " + SUMMARY.trailers);
console.log("Descriptions Repaired:    " + SUMMARY.descriptions);
console.log("Ratings Repaired:         " + SUMMARY.ratings);
console.log("Dead Links Found:         " + SUMMARY.deadLinks);
console.log("Verified (OMDb+TMDB):     " + SUMMARY.verified);
console.log("Quarantined needs_review: " + SUMMARY.quarantined);
