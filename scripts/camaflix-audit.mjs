/* CamaFlix catalog cleaner + auditor.
   Dry-run: node scripts/camaflix-audit.mjs
   Probe:   node scripts/camaflix-audit.mjs --probe
   Apply:   node scripts/camaflix-audit.mjs --probe --apply
            (requires SUPABASE_SERVICE_ROLE_KEY / SUPABASE_2_SERVICE_ROLE_KEY
             env vars - anon keys are refused; DB pushes need explicit go)

   Zero npm packages, 0 Vercel functions, Kinyarwanda words untouched.
   Interpreter (dubber) names are NEVER rewritten: spelling variants are only
   COUNTED in the report - merging interpreters needs the owner's verified
   spellings. Writes data/catalog-cleaned.json + reports/catalog-clean-audit.json. */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { buildWorkerUrl } from "../lib/worker-client.js";

const APPLY = process.argv.includes("--apply");
const PROBE = process.argv.includes("--probe");
function argValue(flag, fallback) {
  const i = process.argv.indexOf(flag);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const PROBE_MAX = Math.max(0, parseInt(argValue("--probe-max", "48"), 10) || 48);
const REFERER = process.env.AUDIT_REFERER || "https://camaflixfilms.vercel.app/";
const DATA_DIR = path.resolve("data");
const FALLBACK_FILE = path.join(DATA_DIR, "catalog-fallback.json");
const CLEAN_OUT = path.join(DATA_DIR, "catalog-cleaned.json");
const REPORT_OUT = path.resolve("reports/catalog-clean-audit.json");
const HASH_FILE = path.resolve("reports/.upload-hashes.json");

/* NOT applied to data - report-only. Merging interpreters (e.g. spelling
   variants of the same person) is the owner's call, one batch at a time. */
const DUBBER_ALIAS_KEYS = ["rocky", "rk", "junior", "jr giti", "sankara", "sankra", "savimbi", "gaheza", "pk"];

const GENRE_ALIASES = new Map([
  ["intambara", "War"],
  ["urukundo", "Romance"],
  ["ibitwenge", "Comedy"],
  ["ubwoba", "Horror"],
  ["ibikorwa", "Action"],
  ["ikinamico", "Drama"],
  ["siyansi", "Sci-Fi"],
  ["inkuru mpamo", "Documentary"],
  ["animasiyo", "Animation"],
]);

const INFIX_PART_RE =
  /^(.*?)(?:\s*[-:–—]\s*|\s+)(?:season\s*0*(\d{1,2})|s0*(\d{1,2}))(?:\s*[-:–—]\s*|\s+)\[?(?:pt\.?|part)\s*0*(\d{1,2})\]?\s*$/i;
const TRAILING_PART_RE =
  /^(.*?)(?:\s*[-:–—]\s*|\s+)\[?(?:pt\.?|part)\s*0*(\d{1,2})\]?\s*$/i;
const TRAILING_LETTER_RE = /^(.*?\d)\s*([A-D])\s*$/i;
const SEASON_RE = /(?:^|\s|[-:–—])(?:season\s*0*(\d{1,2})|s0*(\d{1,2}))(?=\s|[-:–—]|$)/i;
const BAD_POSTER_RE = /^(?:data:image|\/_next\/image)/i;
const DIRECT_FILE_RE = /\.(mp4|mkv|webm|mov|m4v)(\?|$)/i;
const STOP_WORDS = new Set(["the", "and", "for", "with", "part", "season", "movie", "film", "full"]);

function decodeEntities(text) {
  return String(text || "")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .normalize("NFC");
}

function cleanText(raw) {
  return decodeEntities(raw)
    .replace(/\[(?:hd|fhd|4k|cam|ts|rip)\]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function splitPart(rawTitle) {
  const title = cleanText(rawTitle);
  const infix = title.match(INFIX_PART_RE);
  if (infix) {
    return { base: infix[1].trim(), season: Number(infix[2] ?? infix[3]), part: Number(infix[4]), matched: true };
  }
  const part = title.match(TRAILING_PART_RE);
  if (part) {
    return { base: part[1].trim(), season: null, part: Number(part[2]), matched: true };
  }
  const letter = title.match(TRAILING_LETTER_RE);
  if (letter) {
    return { base: letter[1].trim(), season: null, part: letter[2].toUpperCase().charCodeAt(0) - 64, matched: true };
  }
  return { base: title, season: null, part: null, matched: false };
}

/* Exact normalized match only - single/short titles can never fuzzy-merge. */
function canAttachSafely(parentTitle, childBase) {
  const p = cleanText(parentTitle).toLowerCase().split(/\s+/).filter(Boolean);
  const c = cleanText(childBase).toLowerCase().split(/\s+/).filter(Boolean);
  if (p.length === 0 || c.length === 0) return false;
  return p.join(" ") === c.join(" ");
}

function normalizeDubber(raw) {
  return cleanText(raw);
}

function normalizeGenres(raw) {
  const list = Array.isArray(raw)
    ? raw
    : String(raw || "").split(/[,/|]/).map((s) => s.trim());
  const mapped = list
    .map((g) => cleanText(g))
    .filter(Boolean)
    .map((g) => GENRE_ALIASES.get(g.toLowerCase()) || g);
  return [...new Set(mapped)].sort((a, b) => a.localeCompare(b));
}

function extractYear(row, rawTitle) {
  const direct = Number(row.year ?? row.releaseYear);
  if (direct >= 1900 && direct <= 2035) return direct;
  const fromTitle = String(rawTitle || "").match(/\b(19\d{2}|20[0-3]\d)\b/);
  return fromTitle ? Number(fromTitle[1]) : null;
}

function parseSeasonNumber(row, title) {
  const fromField = Number(row.season);
  if (fromField > 0) return fromField;
  const match = String(title || "").match(SEASON_RE);
  return match ? Number(match[1] ?? match[2]) : null;
}

function extractItems(json) {
  if (Array.isArray(json)) return json;
  if (json && Array.isArray(json.items)) return json.items;
  if (json && Array.isArray(json.catalog)) return json.catalog;
  if (json && (Array.isArray(json.movies) || Array.isArray(json.series))) {
    return [...(json.movies || []), ...(json.series || [])];
  }
  return [];
}

function firstLink(obj) {
  if (!obj) return "";
  for (const key of ["dl", "downloadOverride", "downloadUrl", "downloadLink", "watchUrl", "streamingLink", "videoUrl", "url", "telegramUrl"]) {
    const val = obj[key];
    if (typeof val === "string" && /^https?:\/\//i.test(val.trim())) return val.trim();
  }
  return "";
}

/* Episodes carry part letters ("A"/"B") in the real data - never Number() one
   blindly. Falls back to the parsed title part, then 1-based index. */
function toPartNumber(ep, parsed, idx) {
  const raw = ep.part ?? ep.episode ?? ep.num;
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return n;
  if (typeof raw === "string" && /^[a-d]$/i.test(raw.trim())) return raw.toUpperCase().charCodeAt(0) - 64;
  if (parsed && parsed.matched && Number.isFinite(parsed.part)) return parsed.part;
  return idx + 1;
}

function normalizeEpisode(ep, idx) {
  const source = ep || {};
  const parsed = splitPart(source.title || "");
  const partNum = toPartNumber(source, parsed, idx);
  const watchUrl =
    ["watchUrl", "streamingLink", "videoUrl", "url"]
      .map((k) => source[k])
      .find((v) => typeof v === "string" && /^https?:\/\//i.test(String(v).trim())) || "";
  const dl =
    ["dl", "downloadUrl", "downloadLink", "downloadOverride"]
      .map((k) => source[k])
      .find((v) => typeof v === "string" && /^https?:\/\//i.test(String(v).trim())) || watchUrl;

  return {
    part: partNum,
    num: Number(source.num ?? partNum) || partNum,
    season: source.season != null ? Number(source.season) : parsed.season,
    title: cleanText(source.title || "Part " + partNum),
    url: watchUrl,
    dl,
  };
}

function recordKey(row) {
  const base = splitPart(row.title).base.toLowerCase();
  const season = row.season ? "s" + String(row.season).padStart(2, "0") : "s00";
  const dubber = String(row.dubber || "").toLowerCase();
  return row.type + "::" + base + "::" + season + "::" + dubber;
}

function hasSlugMismatch(title, link) {
  if (!link) return false;
  let pathname = "";
  try {
    pathname = decodeURIComponent(new URL(link).pathname).toLowerCase();
  } catch (e) {
    return false;
  }
  const slugWords = pathname.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  if (slugWords.length === 0) return false;
  const titleWords = splitPart(title)
    .base.toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  if (titleWords.length === 0) return false;
  return !titleWords.some((w) => slugWords.some((s) => s.includes(w) || w.includes(s)));
}

function normalizeRow(raw) {
  const rawTitle = cleanText(raw.title || raw.name || "");
  const year = extractYear(raw, rawTitle);
  const titleWithoutTrailingYear = rawTitle.replace(/\s*\((?:19\d{2}|20[0-3]\d)\)\s*$/, "").trim();
  const episodes = Array.isArray(raw.episodes) ? raw.episodes.map(normalizeEpisode) : [];
  const season = parseSeasonNumber(raw, titleWithoutTrailingYear);
  /* Keep the row's own type when present - multi-part MOVIES carry episodes
     too; only infer a type when the row has none. */
  const type = raw.type === "series" || raw.type === "movie"
    ? raw.type
    : season != null || episodes.length > 1
      ? "series"
      : "movie";
  /* Real poster field is img (poster/image are legacy fallbacks). */
  const poster = String(raw.img || raw.poster || raw.image || "").trim();
  const badPoster = !poster || BAD_POSTER_RE.test(poster);
  const dubber = normalizeDubber(raw.dubber || raw.interpreter || raw.umusobanuzi);

  return Object.assign({}, raw, {
    type,
    title: titleWithoutTrailingYear,
    year,
    season,
    dubber,
    genres: normalizeGenres(raw.genres ?? raw.genre ?? raw.category),
    img: badPoster ? "" : poster,
    episodes,
  });
}

function loadLiveRows() {
  if (!fs.existsSync(DATA_DIR)) return [];
  const files = fs
    .readdirSync(DATA_DIR)
    .filter((f) => f.endsWith(".json") && f !== "catalog-cleaned.json")
    .sort();
  const rows = [];
  for (const file of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), "utf8"));
      rows.push(...extractItems(parsed));
    } catch (e) {
      /* Skip malformed non-catalog JSON files */
    }
  }
  return rows;
}

function loadGitRescuedRows(maxCommits) {
  if (!fs.existsSync(FALLBACK_FILE)) return [];
  let commits = [];
  try {
    const out = execFileSync("git", ["log", "-n", String(maxCommits || 40), "--pretty=format:%H", "--", FALLBACK_FILE], { encoding: "utf8" });
    commits = out.split(/\r?\n/).filter(Boolean);
  } catch (e) {
    return [];
  }
  const rescued = [];
  for (const hash of commits.slice(1)) {
    try {
      const blob = execFileSync("git", ["show", hash + ":" + FALLBACK_FILE], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
      rescued.push(...extractItems(JSON.parse(blob)));
    } catch (e) {
      /* Ignore unreadable historical snapshots */
    }
  }
  return rescued;
}

async function probeViaWorker(targetUrl, title) {
  const probeUrl = buildWorkerUrl(targetUrl, title);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(probeUrl, {
      method: "GET",
      headers: { Referer: REFERER, Range: "bytes=0-1" },
      redirect: "follow",
      signal: controller.signal,
    });
    if (res.body && res.body.cancel) await res.body.cancel();
    return {
      ok: res.status === 200 || res.status === 206,
      status: res.status,
      authorized: res.status !== 403,
      supportsRange: res.status === 206 || res.headers.get("accept-ranges") === "bytes",
      contentLength: res.headers.get("content-length"),
      contentRange: res.headers.get("content-range"),
    };
  } catch (err) {
    return { ok: false, status: 0, error: String((err && err.name) || "Error") };
  } finally {
    clearTimeout(timer);
  }
}

function rowHash(row) {
  return createHash("sha1").update(JSON.stringify(row)).digest("hex");
}

async function pushTableBatch(baseUrl, apiKey, table, rows) {
  if (!baseUrl || !apiKey || rows.length === 0) return 0;
  const endpoint = new URL(baseUrl.replace(/\/$/, "") + "/rest/v1/" + table);
  const withId = rows.filter((r) => r.id != null);
  const withoutId = rows.filter((r) => r.id == null);
  let pushed = 0;
  for (const [group, useConflict] of [[withId, true], [withoutId, false]]) {
    for (let i = 0; i < group.length; i += 100) {
      const batch = group.slice(i, i + 100);
      if (useConflict) endpoint.searchParams.set("on_conflict", "id");
      else endpoint.searchParams.delete("on_conflict");
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          apikey: apiKey,
          Authorization: "Bearer " + apiKey,
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates,return=minimal",
        },
        body: JSON.stringify(batch),
      });
      if (!res.ok) {
        throw new Error(table + " batch " + i + " failed with HTTP " + res.status + ": " + (await res.text()).slice(0, 200));
      }
      pushed += batch.length;
    }
  }
  return pushed;
}

(async () => {
  const byKey = new Map();
  let rescuedCount = 0;
  for (const raw of loadLiveRows()) {
    const row = normalizeRow(raw);
    const key = recordKey(row);
    if (!byKey.has(key)) byKey.set(key, row);
  }
  for (const raw of loadGitRescuedRows()) {
    const row = normalizeRow(raw);
    const key = recordKey(row);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, row);
      rescuedCount += 1;
    } else if (!firstLink(existing) && firstLink(row)) {
      byKey.set(key, Object.assign({}, existing, { watchUrl: row.watchUrl || existing.watchUrl, dl: row.dl || existing.dl }));
    }
  }
  const rows = [...byKey.values()];

  /* Group part rows (Pt.2 / Part 3 / 2B / "X - S01 Pt.4") under an exact-base,
     same-dubber parent. Exact match only - no fuzzy title merging. */
  const parentsByBase = new Map();
  for (const row of rows) {
    if (!splitPart(row.title).matched) {
      const base = row.title.toLowerCase();
      if (!parentsByBase.has(base)) parentsByBase.set(base, []);
      parentsByBase.get(base).push(row);
    }
  }
  const removedKeys = new Set();
  let groupedParts = 0;
  for (const row of rows) {
    const parsed = splitPart(row.title);
    if (!parsed.matched) continue;
    const candidates = parentsByBase.get(parsed.base.toLowerCase()) || [];
    const parent = candidates.find((p) => p.dubber === row.dubber && canAttachSafely(p.title, parsed.base));
    if (!parent) continue;
    const link = firstLink(row);
    parent.episodes.push({
      part: parsed.part,
      num: parsed.part,
      season: parsed.season ?? parent.season,
      title: "Part " + parsed.part,
      url: row.watchUrl || link,
      dl: row.dl || link,
    });
    parent.episodes.sort((a, b) => a.part - b.part);
    removedKeys.add(recordKey(row));
    groupedParts += 1;
  }
  const cleaned = rows.filter((r) => !removedKeys.has(recordKey(r)));

  const missingPosters = [];
  const linkMismatches = [];
  const missingLinks = [];
  const deadLinks = [];
  const dubberAliasCandidates = [];
  for (const row of cleaned) {
    const link = firstLink(row) || firstLink(row.episodes && row.episodes[0]);
    if (!row.img) missingPosters.push(row.title);
    if (!link) missingLinks.push(row.title);
    else if (hasSlugMismatch(row.title, link)) linkMismatches.push({ title: row.title, link: link.slice(0, 140) });
    if (row.dubber && DUBBER_ALIAS_KEYS.includes(row.dubber.toLowerCase())) {
      dubberAliasCandidates.push({ title: row.title, dubber: row.dubber });
    }
  }

  if (PROBE) {
    const targets = cleaned
      .map((r) => ({ title: r.title, url: firstLink(r) || firstLink(r.episodes && r.episodes[0]) }))
      .filter((t) => DIRECT_FILE_RE.test(t.url || ""))
      .slice(0, PROBE_MAX);
    for (let i = 0; i < targets.length; i += 8) {
      const chunk = targets.slice(i, i + 8);
      const results = await Promise.all(chunk.map((t) => probeViaWorker(t.url, t.title)));
      results.forEach((result, idx) => {
        if (!result.ok) deadLinks.push(Object.assign({}, chunk[idx], { url: chunk[idx].url.slice(0, 140) }, result));
      });
    }
  }

  fs.mkdirSync(path.dirname(REPORT_OUT), { recursive: true });
  fs.writeFileSync(CLEAN_OUT, JSON.stringify(cleaned, null, 2));

  const prevHashes = fs.existsSync(HASH_FILE) ? JSON.parse(fs.readFileSync(HASH_FILE, "utf8")) : {};
  const nextHashes = {};
  const changedMovies = [];
  const changedSeries = [];
  for (const row of cleaned) {
    const key = recordKey(row);
    const hash = rowHash(row);
    nextHashes[key] = hash;
    if (prevHashes[key] !== hash) {
      if (row.type === "series") changedSeries.push(row);
      else changedMovies.push(row);
    }
  }

  let pushedMovies = 0;
  let pushedSeries = 0;
  let applyError = "";
  if (APPLY) {
    try {
      const s1Key = process.env.SUPABASE_SERVICE_ROLE_KEY;
      const s2Key = process.env.SUPABASE_2_SERVICE_ROLE_KEY;
      if (!process.env.SUPABASE_URL || !s1Key) throw new Error("--apply refused: SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY required (anon keys never write)");
      if (!process.env.SUPABASE_2_URL || !s2Key) throw new Error("--apply refused: SUPABASE_2_URL + SUPABASE_2_SERVICE_ROLE_KEY required");
      pushedMovies = await pushTableBatch(process.env.SUPABASE_URL, s1Key, "movies", changedMovies);
      pushedSeries = await pushTableBatch(process.env.SUPABASE_2_URL, s2Key, "series", changedSeries);
      fs.writeFileSync(HASH_FILE, JSON.stringify(nextHashes, null, 2));
    } catch (e) {
      applyError = String((e && e.message) || e);
    }
  }

  const report = {
    generatedAt: new Date().toISOString(),
    mode: APPLY ? "apply" : PROBE ? "probe" : "dry-run",
    totalClean: cleaned.length,
    rescuedFromGit: rescuedCount,
    groupedParts,
    missingPosters: missingPosters.length,
    missingLinks: missingLinks.length,
    linkMismatches: linkMismatches.length,
    deadLinks: deadLinks.length,
    dubberAliasCandidates: dubberAliasCandidates.length,
    pendingMovies: changedMovies.length,
    pendingSeries: changedSeries.length,
    pushedMovies,
    pushedSeries,
    applyError,
    sampleMismatches: linkMismatches.slice(0, 25),
    sampleDeadLinks: deadLinks.slice(0, 25),
    sampleAliasCandidates: dubberAliasCandidates.slice(0, 25),
  };
  fs.writeFileSync(REPORT_OUT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
})().catch((e) => {
  console.error("AUDIT FAILED:", e && e.message);
  process.exit(1);
});
