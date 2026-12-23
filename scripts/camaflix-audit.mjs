/* CamaFlix catalog cleaner + auditor (v2 - canonical dubber resolution).
   Dry-run: node scripts/camaflix-audit.mjs
   Probe:   node scripts/camaflix-audit.mjs --probe
   Apply:   node scripts/camaflix-audit.mjs --probe --apply
            (requires SUPABASE_SERVICE_ROLE_KEY / SUPABASE_2_SERVICE_ROLE_KEY
             env vars - anon keys are refused; DB pushes need explicit go)

   Zero npm packages, 0 serverless functions, Kinyarwanda words untouched.
   Interpreter resolution: EXACT alias/canonical matches (owner-approved
   CANONICAL_DUBBERS list) resolve to one name; fuzzy typo suggestions are
   REPORT-ONLY and never rewrite data automatically. Writes
   data/catalog-cleaned.json + reports/catalog-clean-audit.json. */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { buildWorkerUrl } from "../lib/worker-client.js";

/* UNLOCKED 2026-12-14 by owner instruction: --apply is now allowed. The apply
   path still refuses anon/publishable keys and takes full-row backups to
   docs/audit/ before any mutation. */
const SYSTEM_LOCKED = false;
if (SYSTEM_LOCKED && process.argv.includes("--apply")) {
  console.error("BLOCKED: SYSTEM_LOCKED is enabled. Database pushes are disabled.");
  process.exit(1);
}

const APPLY = process.argv.includes("--apply");
const PROBE = process.argv.includes("--probe");
function argValue(flag, fallback) {
  const i = process.argv.indexOf(flag);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
function argIncludes(flag) {
  return process.argv.includes(flag);
}
const PROBE_MAX = Math.max(0, parseInt(argValue("--probe-max", "48"), 10) || 48);
const REFERER = process.env.AUDIT_REFERER || process.env.NEXT_PUBLIC_SITE_URL || "https://camaflixfilms.camaradeniyonizeye.workers.dev";
const DATA_DIR = path.resolve("data");
const FALLBACK_FILE = path.join(DATA_DIR, "catalog-fallback.json");
const CLEAN_OUT = path.join(DATA_DIR, "catalog-cleaned.json");
const REPORT_OUT = path.resolve("reports/catalog-clean-audit.json");
const HASH_FILE = path.resolve("reports/.upload-hashes.json");

/* Owner-approved canonical interpreter spellings. Rows whose dubber matches an
   alias key exactly are resolved to the canonical name (counted in the report
   as status "alias"). Anything else is left untouched. */
const CANONICAL_DUBBERS = [
  "ANDRE", "B the Great", "B.man", "Bigwi", "Bingo", "Buringanire", "Caleb",
  "CamaFlix", "Chapa", "Cyber", "Da Prince", "Didier", "Dr David",
  "Dylan Kabaka", "Estimator", "Fasterman", "Fey", "Fred", "Gaheza",
  "Genius", "Govener", "Habibu", "Hakim", "JASCOV", "Jackson", "Jonathan",
  "Jovi", "Junior Giti", "K.david", "Kappo", "Kim", "Lee Creator", "Master P",
  "Moses", "Mr Fire", "Mr Jingo", "Mr Nice", "Mr. Jeromy", "Mungeli",
  "Mutibano", "Nkuba", "Nyabami", "Oliver", "PK", "Perfect", "Professor",
  "Remmy Debande", "Robert", "Rocky Kimomo", "Rumuri", "Rwakilala", "Ryan",
  "Saga", "Saiger", "Sankara", "Savimbi", "Scratch", "Senior Kwifarashi",
  "Sikov", "Silver", "Simon", "Siniya", "Six", "Stephen", "The Future",
  "Tristar", "Vj Diva", "Vj Eric", "Vj Ice", "Vj Kabosi", "Vj King",
  "Vj Steppin", "Vj Tcr", "Yakuza", "Yaman", "Yanga", "Yeah Man", "Yusufu",
  "Zacky",
];

function normKey(text) {
  return String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

const DUBBER_ALIASES = new Map([
  ["doctor", "Dr David"],
  ["dr david", "Dr David"],
  ["dylan", "Dylan Kabaka"],
  ["dylan kabaka", "Dylan Kabaka"],
  ["eric da cheif", "Vj Eric"],
  ["vj eric", "Vj Eric"],
  ["kaboss", "Vj Kabosi"],
  ["vj kabosi", "Vj Kabosi"],
  ["remy", "Remmy Debande"],
  ["remmy debande", "Remmy Debande"],
  ["rocky", "Rocky Kimomo"],
  ["rk", "Rocky Kimomo"],
  ["rocky kimomo", "Rocky Kimomo"],
  ["junior", "Junior Giti"],
  ["jr giti", "Junior Giti"],
  ["pk", "PK"],
]);
for (const name of CANONICAL_DUBBERS) {
  DUBBER_ALIASES.set(normKey(name), name);
}

/* Owner-issued alias corrections (user instruction, 2026-12-14 rev 2). Applied
   AFTER the canonical list so these win:
   - Kaboss / Vj Kabosi / Kabosi / Doctor Kaboss  -> Vj Kaboss
   - B the Greater / B The Great / b the great    -> B the Great
   - Senior Kwifarashi / Siniya Kwifarashi        -> Siniya
   - Cyber and Bigwi stay STRICTLY SEPARATE (cyber bigwi -> Cyber) */
const DUBBER_OVERRIDES = new Map([
  ["sankra", "Sankara"],
  ["sankara da premier", "Sankara"],
  ["sankara da premiere", "Sankara"],
  ["sankra de premier", "Sankara"],
  ["kaboss", "Vj Kaboss"],
  ["kabosi", "Vj Kaboss"],
  ["vj kabosi", "Vj Kaboss"],
  ["vj kaboss", "Vj Kaboss"],
  ["doctor kaboss", "Vj Kaboss"],
  ["b the great", "B the Great"],
  ["b the greater", "B the Great"],
  ["senior kwifarashi", "Siniya"],
  ["siniya kwifarashi", "Siniya"],
  ["cyber", "Cyber"],
  ["cyber bigwi", "Cyber"],
  ["skov", "Sikov"],
  ["gaheza simba", "Gaheza Simba"],
  ["hakim the professor", "Hakim"],
]);
for (const [k, v] of DUBBER_OVERRIDES) DUBBER_ALIASES.set(k, v);

const GENRE_ALIASES = new Map([
  ["intambara", "War"],
  ["urukundo", "Romance"],
  ["ibitwenge", "Comedy"],
  ["ubwoba", "Horror"],
  ["ibikorwa", "Action"],
  ["ikinamico", "Drama"],
  ["siyansi", "Science Fiction"],
  ["sci-fi", "Science Fiction"],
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
const DIRECT_RE = /\.(mp4|mkv|webm|mov|m4v)(\?|$)/i;
const STOP_WORDS = new Set([
  "the", "and", "for", "with", "part", "pt", "season", "movie", "film",
  "full", "hd", "fhd", "mp4", "mkv", "agasobanuye", "kinyarwanda",
]);

/* Owner-issued cleaning rules (dry-run audit only; DB pushes hard-locked). */
const PLACEHOLDER_DUBBERS = new Set(["camaflix", "oshakur7", "unknown"]);
const BAD_LINKS = [
  { re: /mortal\+?engines\.mp4/i, name: "mortal engines" },
  { re: /pallichattambi\.mp4/i, name: "pallichattambi" },
  { re: /^http:\/\/live\.mp4\/?$/i, name: "" },
];
const GENRE_JUNK_RE = /\s*watch\s+trailer\s+download\s+links\s*/gi;
const SERIES_TITLE_RES = [/\bs\d{1,2}\s*e\s*\d{1,3}\b/i, /\beps?(?:isode)?\s*\d{1,3}\b/i, /\bseason\s*\d{1,2}\b/i];
const cleanStats = {
  strippedLinks: 0,
  dubberExtracted: 0,
  dubberUnknown: 0,
  genreCleaned: 0,
  typeReclassified: 0,
  yearFixed: 0,
  titleSuffixStripped: 0,
  dubberFromTitle: 0,
  overrideMismatches: 0,
  overrideStripped: 0,
  splitMoviesKeptMovie: 0,
  episodesRenumbered: 0,
};

/* Rule 2: trailing dubber tags embedded in titles ("Apex - Gaheza",
   "Thrash . Junior Giti", "Moana (Gaheza)", "Runner Ya Rocky",
   "Blades Of The Guardians Perfect"). A suffix is only removed when the
   captured name resolves to a KNOWN dubber/alias - real titles are never
   truncated. Bare trailing words (" Perfect") are only stripped when the row
   has no usable dubber, so movies that share a dubber's name (Rocky, Saga,
   Kim, Cyber) are never mangled. */
const DUBBER_SUFFIX_PATTERNS = [
  /\s+[-\u2013\u2014]\s*([A-Za-z][A-Za-z0-9.' ]{1,30})$/i,
  /\s+\.\s*([A-Za-z][A-Za-z0-9.' ]{1,30})$/i,
  /\s*\(([^()]{2,40})\)$/i,
  /\s+ya\s+([A-Za-z][A-Za-z0-9.' ]{1,30})$/i,
  /\s+([A-Za-z][A-Za-z0-9.']{1,30})$/i,
];

function stripTitleDubberSuffix(title, allowBareWord) {
  let out = String(title || "").trim();
  let found = "";
  for (let pass = 0; pass < 3; pass += 1) {
    let removed = false;
    for (let pi = 0; pi < DUBBER_SUFFIX_PATTERNS.length; pi += 1) {
      const isBare = pi === DUBBER_SUFFIX_PATTERNS.length - 1;
      if (isBare && !allowBareWord) continue;
      const m = out.match(DUBBER_SUFFIX_PATTERNS[pi]);
      if (!m) continue;
      const cand = m[1].trim();
      const key = normKey(cand);
      if (!key || !DUBBER_ALIASES.has(key)) continue;
      /* Never trim hyphen/minus titles: "Godzilla Minus One" must survive. */
      if (/\bminus\b/i.test(cand) || /\bminus\b/i.test(out.slice(m.index))) continue;
      const remainder = out.slice(0, m.index).replace(/[\s\-.\u2013\u2014]+$/, "").trim();
      if (!remainder || normKey(remainder).length < 2) continue;
      out = remainder;
      found = cand;
      removed = true;
      break;
    }
    if (!removed) break;
  }
  return { title: out, dubber: found };
}

/* Rule 1: wrong future year (>= 2026) recovered from desc "(1999)" or
   detail_url "...-1999" / "...-1999/". Only 1950-2025 accepted. */
function fixFutureYear(row, year) {
  if (!(Number(year) >= 2026)) return { year, fixed: false };
  const candidates = [];
  const dm = String(row.desc || row.description || "").match(/\((\d{4})\)/);
  if (dm) candidates.push(Number(dm[1]));
  const um = String(row.detail_url || row.detailUrl || "").match(/-(\d{4})(?:$|\/)/);
  if (um) candidates.push(Number(um[1]));
  for (const c of candidates) {
    if (c >= 1950 && c <= 2025) return { year: c, fixed: true };
  }
  return { year, fixed: false };
}

/* Rule 4: only URLs carrying a real video filename can be cross-checked
   against the title. Opaque stream IDs (drive.google.com, mediadelivery.net
   embeds, hgcloud.to, abyssplayer.com, ...) are never flagged. */
const FILENAME_URL_RE = /\.(mp4|mkv|avi|m4v|ts)(?:\?|$)/i;

/* Opaque stream-ID hosts: their path/ID carries no filename, so even a
   .mp4-looking path there is not a title-matchable filename. */
const OPAQUE_HOST_RE = /(?:^|\.)(mediadelivery\.net|b-cdn\.net|drive\.google\.com|hgcloud\.to|abyssplayer\.com|vibuxer\.com|audinifer\.com|hanerix\.com)$/i;

/* Valid alternate-title filenames: real releases whose file name differs from
   the catalog title (Spanish originals, franchise spellings, typos in the
   source file). A filename containing one of these tokens always matches. */
const FILENAME_TITLE_ALIASES = [
  "la casa de papel", "la casa", "vis a vis", "legend of hank", "saw 3d",
  "hobs and show", "hamraaz", "the elixer", "the choosen", "underworld 3",
];

function filenameAliasMatch(title, fname) {
  const f = normKey(fname || "");
  if (!f) return false;
  return FILENAME_TITLE_ALIASES.some((a) => f.includes(a));
}

/* Pure hex-hash filenames (e.g. anonsharing.com/68a49c0b0681dd.mp4) carry no
   title information - never flag them as mismatches. */
function isHashFilename(fname) {
  return /^[0-9a-f]{10,}$/i.test(String(fname || "").trim());
}

function isOpaqueUrl(url) {
  try {
    return OPAQUE_HOST_RE.test(new URL(url).hostname);
  } catch (e) {
    return false;
  }
}

/* Extract the real video filename from a URL - pathname (including
   URL-encoded paths like The%20General%27s%20Daughter.mp4) and query-string
   paths (?file=Name.mp4, ?url=..., &title=...). */
function urlFilename(url) {
  try {
    const u = new URL(url);
    const p = decodeURIComponent(u.pathname);
    const m = p.match(/([^/]+)\.(?:mp4|mkv|avi|m4v|ts)$/i);
    if (m) return m[1];
    for (const val of u.searchParams.values()) {
      const d = decodeURIComponent(String(val || ""));
      const qm = d.match(/([^/]+)\.(?:mp4|mkv|avi|m4v|ts)(?:$|[?&])/i);
      if (qm) return qm[1];
    }
    return "";
  } catch (e) {
    return "";
  }
}

/* downloadOverride whose real video filename contradicts the row title is
   nulled automatically - UNLESS episodes[0].url carries the same filename
   (override confirmed by the actual episode file). episodes[].url is NEVER
   touched by this rule. */
function stripConflictingOverride(row, title) {
  const override = typeof row.downloadOverride === "string" ? row.downloadOverride.trim() : "";
  if (!override || !FILENAME_URL_RE.test(override)) return false;
  const ovName = urlFilename(override);
  if (scoreTitleMatch(title, ovName || override).ok) return false;
  const ep0 = Array.isArray(row.episodes) ? row.episodes[0] : null;
  const ep0Url = ep0 ? String(ep0.dl || ep0.url || "") : "";
  if (ep0Url && FILENAME_URL_RE.test(ep0Url)) {
    const epName = urlFilename(ep0Url);
    const ovKey = normKey(splitPart(ovName || override).base);
    if (epName && normKey(splitPart(epName).base) === ovKey) return false;
  }
  row.downloadOverride = "";
  cleanStats.overrideStripped += 1;
  return true;
}

function cleanText(raw) {
  return String(raw || "")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .normalize("NFC")
    .replace(/\[(?:hd|fhd|4k|cam|ts|rip)\]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function titleTokens(text) {
  return normKey(text).split(/\s+/).filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

/* Used ONLY for report suggestions - never rewrites data. */
function editDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j += 1) dp[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[a.length][b.length];
}

function resolveDubber(raw) {
  const cleaned = cleanText(raw);
  const key = normKey(cleaned);
  if (!key) return { status: "missing", raw: cleaned, canonical: "", suggestion: "" };
  if (DUBBER_ALIASES.has(key)) {
    const canonical = DUBBER_ALIASES.get(key);
    return { status: canonical === cleaned ? "ok" : "alias", raw: cleaned, canonical, suggestion: canonical };
  }
  let best = "";
  let bestDist = Infinity;
  for (const [aliasKey, canonical] of DUBBER_ALIASES.entries()) {
    const dist = editDistance(key, aliasKey);
    if (dist < bestDist) {
      bestDist = dist;
      best = canonical;
    }
  }
  const suggestion = bestDist <= 2 && Math.abs(key.length - normKey(best).length) <= 2 ? best : "";
  /* Typo suggestions are report-only: the raw spelling is kept. */
  return { status: suggestion ? "typo" : "unknown", raw: cleaned, canonical: cleaned, suggestion };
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
  /* Standalone trailing letter part: "The Odyssey A", "Jailer 2 B". */
  const letterOnly = title.match(/^(.+?)\s+([a-d])$/i);
  if (letterOnly && letterOnly[1].trim()) {
    return { base: letterOnly[1].trim(), season: null, part: letterOnly[2].toUpperCase().charCodeAt(0) - 64, matched: true };
  }
  const letter = title.match(TRAILING_LETTER_RE);
  if (letter) {
    return { base: letter[1].trim(), season: null, part: letter[2].toUpperCase().charCodeAt(0) - 64, matched: true };
  }
  return { base: title, season: null, part: null, matched: false };
}

/* (a) Strip known wrong-file/placeholder links unless the row's own title
   matches the file name ("unless title matches"). */
function stripBadLinks(row, title) {
  const t = normKey(title);
  let stripped = 0;
  const check = (v) => {
    if (typeof v !== "string" || !v) return v;
    for (const bad of BAD_LINKS) {
      if (bad.re.test(v) && (!bad.name || !t.includes(bad.name))) {
        stripped += 1;
        return "";
      }
    }
    return v;
  };
  for (const field of ["downloadOverride", "downloadUrl", "watchUrl"]) {
    const before = row[field];
    const after = check(before);
    if (after !== before) row[field] = after;
  }
  if (Array.isArray(row.episodes)) {
    for (const ep of row.episodes) {
      for (const field of ["url", "dl"]) {
        const before = ep[field];
        const after = check(before);
        if (after !== before) ep[field] = after;
      }
    }
  }
  if (stripped) cleanStats.strippedLinks += 1;
  return stripped;
}

/* (b) Extract the real interpreter when dubber is missing or a placeholder
   ("Camaflix", "CamaFlix", "Oshakur7"). Sources, in order:
     desc:      "... yasobanuwe na <Name> mu Kinyarwanda"
     detail_url: "...-by-<slug>"  (matched against the canonical list first)
   Never guesses beyond these two; falls back to "CamaFlix" (owner request:
   the DB must never show the anonymous "Unknown" label). Distinct dubbers
   are never collapsed - exact evidence only. */
function extractDubber(raw) {
  const desc = String(raw.desc || raw.description || "");
  const m = desc.match(/(?:yasobanuw|yashobanuw|yasobanuy)[a-z]*\s+na\s+(.{2,40}?)\s+(?:mu|m)\s+Kinyarwanda/i);
  if (m && m[1].trim()) return m[1].trim();
  const url = String(raw.detail_url || raw.detailUrl || "");
  const s = url.match(/-by-([a-z0-9-]+)/i);
  if (s) {
    const slugWords = s[1].replace(/-+/g, " ").trim();
    if (DUBBER_ALIASES.has(normKey(slugWords))) return DUBBER_ALIASES.get(normKey(slugWords));
    return slugWords.split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  }
  return "CamaFlix";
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
  const match = String(rawTitle || "").match(/\b(19\d{2}|20[0-3]\d)\b/);
  return match ? Number(match[1]) : null;
}

function parseSeason(row, title) {
  const direct = Number(row.season);
  if (direct > 0) return direct;
  const match = String(title || "").match(SEASON_RE);
  return match ? Number(match[1] ?? match[2]) : null;
}

function firstLink(obj) {
  if (!obj) return "";
  for (const key of ["dl", "downloadOverride", "downloadUrl", "downloadLink", "watchUrl", "streamingLink", "videoUrl", "url", "telegramUrl"]) {
    const val = obj[key];
    if (typeof val === "string" && /^https?:\/\//i.test(val.trim())) return val.trim();
  }
  return "";
}

/* Episodes carry part letters ("A"/"B") in real data - never Number() blindly. */
function toPartNumber(ep, parsed, idx) {
  const raw = ep.part ?? ep.episode ?? ep.num;
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return n;
  if (typeof raw === "string" && /^[a-d]$/i.test(String(raw).trim())) return String(raw).toUpperCase().charCodeAt(0) - 64;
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

function normalizeRow(raw) {
  const rawTitle = cleanText(raw.title || raw.name || "");
  const rawDubberPre = String(raw.dubber || raw.interpreter || raw.umusobanuzi || "").trim();
  const needsDubber =
    !rawDubberPre ||
    PLACEHOLDER_DUBBERS.has(normKey(rawDubberPre)) ||
    normKey(rawDubberPre) === "unknown";
  /* Rule 2 first: embedded dubber tags must leave the title BEFORE part/season
     splitting so "Apex - Gaheza A" groups with "Apex". */
  const suffix = stripTitleDubberSuffix(rawTitle, needsDubber);
  if (suffix.dubber) cleanStats.titleSuffixStripped += 1;
  const year0 = extractYear(raw, suffix.title || rawTitle);
  const fixedYear = fixFutureYear(raw, year0);
  if (fixedYear.fixed) cleanStats.yearFixed += 1;
  const year = fixedYear.year;
  const title = (suffix.title || rawTitle).replace(/\s*\((?:19\d{2}|20[0-3]\d)\)\s*$/, "").trim();
  const episodes = Array.isArray(raw.episodes) ? raw.episodes.map(normalizeEpisode) : [];
  /* Raw data repeats part letters (A,B,B,... or six episodes all "B"):
     renumber duplicates sequentially so every episode keeps a distinct part. */
  const seenParts = new Set();
  for (const ep of episodes) {
    const p = Number(ep.part) || 0;
    if (seenParts.has(p)) {
      const maxPart = episodes.reduce((m, e) => Math.max(m, Number(e.part) || 0), 0);
      const next = maxPart + 1;
      if (Number(ep.num) === p || !Number.isFinite(Number(ep.num))) ep.num = next;
      ep.part = next;
      cleanStats.episodesRenumbered += 1;
    } else {
      seenParts.add(p);
    }
  }
  const season = parseSeason(raw, title);

  /* (a) Wrong-file / placeholder link stripping (title-matched files kept). */
  const work = Object.assign({}, raw, { episodes });
  stripBadLinks(work, title);
  /* Conflicting downloadOverride filenames (R.I.P.D_2.mp4, The_Protector.mp4,
     Abigail_.mp4, Special_26.mp4, Tiger_3.mp4, ...) are nulled. episodes[].url
     is kept intact. */
  stripConflictingOverride(work, title);

  /* (d) Series reclassification: episode-marker titles or 2+ distinct
     episodes are series even when stored as type "movie". */
  let type = raw.type === "series" || raw.type === "movie"
    ? raw.type
    : season != null || episodes.length > 1
      ? "series"
      : "movie";
  const epNums = new Set(episodes.map((e) => e.part + "/" + e.num));
  /* 2-part split movies (A/B, Part 1/Part 2) are NEVER series - their episode
     entries are part splits, not episodes. */
  const splitMovieEpisodes =
    episodes.length >= 2 &&
    episodes.length <= 4 &&
    episodes.every((e) => {
      const t = normKey(e.title);
      return /^part \d+$/.test(t) || /^[a-d]$/.test(t) || /^part [a-d]$/.test(t);
    });
  if (splitMovieEpisodes) cleanStats.splitMoviesKeptMovie += 1;
  const markerHit =
    SERIES_TITLE_RES.some((re) => re.test(title)) || (epNums.size >= 2 && !splitMovieEpisodes);
  if (markerHit && type !== "series") {
    type = "series";
    cleanStats.typeReclassified += 1;
  }

  /* (b) Placeholder/missing dubber: recover from the title suffix first, then
     from desc / detail_url. Distinct dubbers are never collapsed. */
  const rawDubber = String(raw.dubber || raw.interpreter || raw.umusobanuzi || "").trim();
  let dubberInfo;
  if (suffix.dubber && needsDubber) {
    dubberInfo = resolveDubber(suffix.dubber);
    dubberInfo = Object.assign({}, dubberInfo, { status: "from-title", raw: rawDubber || "(missing)", from: suffix.dubber });
    cleanStats.dubberFromTitle += 1;
  } else if (!rawDubber || PLACEHOLDER_DUBBERS.has(normKey(rawDubber))) {
    const extracted = extractDubber(raw);
    if (extracted && extracted !== "Unknown") {
      dubberInfo = resolveDubber(extracted);
      dubberInfo = Object.assign({}, dubberInfo, { status: "extracted", raw: rawDubber || "(missing)", from: extracted });
      cleanStats.dubberExtracted += 1;
    } else if (needsDubber) {
      dubberInfo = { status: "fallback", raw: rawDubber || "(missing)", canonical: "CamaFlix", suggestion: "" };
      cleanStats.dubberUnknown += 1;
    } else {
      dubberInfo = resolveDubber(rawDubber);
    }
  } else {
    dubberInfo = resolveDubber(rawDubber);
  }

  /* (c) Genre pollution cleanup ("Watch Trailer Download Links" junk;
     "Erotic" dropped when Animation or Family is present). */
  const genreRaw = Array.isArray(raw.genres) ? raw.genres.join(", ") : String(raw.genre ?? raw.category ?? "");
  const cleanedGenreStr = genreRaw.replace(GENRE_JUNK_RE, " ").replace(/\s+/g, " ").trim();
  const hasKidsGenre = /animation|family/i.test(cleanedGenreStr);
  const cleanedGenreList = cleanedGenreStr
    .split(/[,/|]/)
    .map((g) => g.trim())
    .filter(Boolean)
    .filter((g) => !(hasKidsGenre && /^erotic$/i.test(g)));
  const originalGenreList = Array.isArray(raw.genres) ? raw.genres : String(raw.genre ?? "").split(/[,/|]/);
  if (cleanedGenreList.join("|") !== originalGenreList.map((g) => String(g).trim()).join("|")) {
    cleanStats.genreCleaned += 1;
  }

  /* Real poster field is img (poster/image are legacy fallbacks). */
  const poster = String(raw.img || raw.poster || raw.image || "").trim();
  return Object.assign({}, work, {
    type,
    title,
    year,
    season,
    dubber: dubberInfo.canonical,
    dubberCheck: dubberInfo,
    genres: normalizeGenres(cleanedGenreList),
    genre: cleanedGenreList.join(", "),
    img: !poster || BAD_POSTER_RE.test(poster) ? "" : poster,
    episodes,
  });
}

function recordKey(row) {
  const base = splitPart(row.title).base.toLowerCase();
  const season = row.season ? "s" + String(row.season).padStart(2, "0") : "s00";
  return row.type + "::" + base + "::" + season + "::" + String(row.dubber || "").toLowerCase();
}

function scoreTitleMatch(title, remoteLabel) {
  const tTokens = titleTokens(splitPart(title).base);
  const rTokens = titleTokens(remoteLabel);
  if (tTokens.length === 0 || rTokens.length === 0) return { ok: true, overlap: 1 };
  const hits = tTokens.filter((t) => rTokens.some((r) => r === t || r.includes(t) || t.includes(r)));
  const overlap = hits.length / tTokens.length;
  return { ok: overlap >= 0.5, overlap: Number(overlap.toFixed(2)) };
}

function dispositionFilename(header) {
  const utf8 = String(header || "").match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utf8) return decodeURIComponent(utf8[1]).trim();
  const plain = String(header || "").match(/filename\s*=\s*"?([^";]+)"?/i);
  return plain ? plain[1].trim() : "";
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

function loadLiveRows() {
  if (!fs.existsSync(DATA_DIR)) return [];
  const files = fs
    .readdirSync(DATA_DIR)
    .filter((f) => f.endsWith(".json") && f !== "catalog-cleaned.json")
    .sort();
  const out = [];
  for (const file of files) {
    try {
      out.push(...extractItems(JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), "utf8"))));
    } catch (e) {
      /* Skip non-catalog JSON files */
    }
  }
  return out;
}

function loadGitRescuedRows(maxCommits) {
  if (!fs.existsSync(FALLBACK_FILE)) return [];
  let commits = [];
  try {
    commits = execFileSync("git", ["log", "-n", String(maxCommits || 40), "--pretty=format:%H", "--", FALLBACK_FILE], { encoding: "utf8" })
      .split(/\r?\n/)
      .filter(Boolean);
  } catch (e) {
    return [];
  }
  const out = [];
  for (const hash of commits.slice(1)) {
    try {
      const blob = execFileSync("git", ["show", hash + ":" + FALLBACK_FILE], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
      out.push(...extractItems(JSON.parse(blob)));
    } catch (e) {
      /* Ignore unreadable historical revisions */
    }
  }
  return out;
}

async function probeContent(url, title) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const isDirect = DIRECT_RE.test(url);
    const target = isDirect ? buildWorkerUrl(url, title) : url;
    const res = await fetch(target, {
      method: "GET",
      headers: { Referer: REFERER, Range: isDirect ? "bytes=0-1" : "bytes=0-4095" },
      redirect: "follow",
      signal: controller.signal,
    });
    const cd = dispositionFilename(res.headers.get("content-disposition") || "");
    const ctype = (res.headers.get("content-type") || "").toLowerCase();
    let remoteLabel = cd || (() => { try { return decodeURIComponent(new URL(res.url || url).pathname); } catch (e) { return ""; } })();
    if (ctype.includes("text/html")) {
      const html = (await res.text()).slice(0, 4096);
      const htmlTitle = html.match(/<title[^>]*>([^<]+)<\/title>/i);
      if (htmlTitle) remoteLabel = htmlTitle[1].trim();
    } else if (res.body && res.body.cancel) {
      await res.body.cancel();
    }
    return {
      ok: res.status === 200 || res.status === 206,
      status: res.status,
      authorized: res.status !== 403,
      remoteLabel,
    };
  } catch (err) {
    return { ok: false, status: 0, remoteLabel: String((err && err.name) || "Error") };
  } finally {
    clearTimeout(timer);
  }
}

/* ---- Live server deduplication plan (read-only; pushes stay SYSTEM_LOCKED) ----
   Fetches every existing row from Server 1 (movies) and Server 2 (series),
   normalizes them with the SAME title + dubber alias rules as the cleaned
   catalog, then plans UPDATE vs INSERT vs duplicate-merge/delete by
   (normalized_title, normalized_dubber). Also detects rows living on the
   WRONG server so nothing is duplicated across servers.
   NOTE vs spec: Server 1 has no `slug` column and the override column is
   `downloadOverride` (camelCase) - verified live via HTTP 400/200 probes. */
const S1_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "https://tawnugozqkjukpchjehd.supabase.co";
const S1_KEY = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_yVYvE080G-suCy5cmjFPkw_iWxaKrGD";
const ADMIN_API = process.env.CAMAFLIX_ADMIN_URL || "https://camaflixfilms.camaradeniyonizeye.workers.dev/api/admin";
const ADMIN_PIN = process.env.CAMAFLIX_ADMIN_PIN || "camarade";
const SERVER_FIELDS = "id,title,dubber,year,episodes,downloadOverride";

async function fetchServer1Rows() {
  const rows = [];
  const PAGE = 1000;
  for (let start = 0; ; start += PAGE) {
    const res = await fetch(S1_URL + "/rest/v1/movies?select=" + encodeURIComponent(SERVER_FIELDS), {
      headers: {
        apikey: S1_KEY,
        Authorization: "Bearer " + S1_KEY,
        Range: start + "-" + (start + PAGE - 1),
        Prefer: "count=exact",
      },
    });
    if (res.status === 416) break; /* range past end of table */
    if (!res.ok) throw new Error("Server 1 movies fetch failed: HTTP " + res.status);
    const batch = await res.json();
    rows.push(...batch);
    const cr = res.headers.get("content-range") || "";
    const total = Number(cr.split("/")[1] || 0);
    if (batch.length < PAGE || (total > 0 && rows.length >= total)) break;
  }
  return rows;
}

async function adminSelect(table) {
  const res = await fetch(ADMIN_API, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-admin-pin": ADMIN_PIN },
    body: JSON.stringify({ action: "select", table, match: {}, select: SERVER_FIELDS }),
  });
  if (!res.ok) throw new Error("Admin API " + table + " select failed: HTTP " + res.status);
  const json = await res.json();
  return Array.isArray(json.data) ? json.data : [];
}

async function fetchServer2Rows() {
  const url2 = process.env.SUPABASE_2_URL;
  const key2 = process.env.SUPABASE_2_SERVICE_ROLE_KEY || process.env.SUPABASE_2_ANON_KEY;
  if (url2 && key2) {
    const rows = [];
    const PAGE = 1000;
    for (let start = 0; ; start += PAGE) {
      const res = await fetch(url2.replace(/\/$/, "") + "/rest/v1/series?select=" + encodeURIComponent(SERVER_FIELDS), {
        headers: {
          apikey: key2,
          Authorization: "Bearer " + key2,
          Range: start + "-" + (start + PAGE - 1),
          Prefer: "count=exact",
        },
      });
      if (res.status === 416) break;
      if (!res.ok) throw new Error("Server 2 series fetch failed: HTTP " + res.status);
      const batch = await res.json();
      rows.push(...batch);
      const cr = res.headers.get("content-range") || "";
      const total = Number(cr.split("/")[1] || 0);
      if (batch.length < PAGE || (total > 0 && rows.length >= total)) break;
    }
    return rows;
  }
  /* No Server 2 service key in this environment: read through the site's
     admin API (it routes series to Server 2 automatically). */
  return adminSelect("series");
}

function serverMatchKey(title, dubber) {
  return normKey(splitPart(title).base) + "::" + normKey(dubber || "Unknown");
}

/* Server rows go through the SAME normalization as cleaned rows: title
   cleaning, embedded-dubber suffix stripping, and the alias map (Vj Kaboss,
   B the Great, Siniya; Cyber and Bigwi kept separate). */
function normalizeServerRow(row) {
  const rawTitle = cleanText(row.title || "");
  const rawDubber = String(row.dubber || "").trim();
  const needsDubber =
    !rawDubber ||
    PLACEHOLDER_DUBBERS.has(normKey(rawDubber)) ||
    normKey(rawDubber) === "unknown";
  const suffix = stripTitleDubberSuffix(rawTitle, needsDubber);
  const title = suffix.title || rawTitle;
  let dubber;
  if (suffix.dubber && needsDubber) dubber = resolveDubber(suffix.dubber).canonical || "CamaFlix";
  else dubber = resolveDubber(rawDubber).canonical || "CamaFlix";
  return {
    id: row.id,
    title,
    dubber,
    year: row.year == null ? null : Number(row.year),
    episodes: Array.isArray(row.episodes) ? row.episodes : [],
  };
}

function groupServerRows(rows) {
  const groups = new Map();
  for (const row of rows) {
    const n = normalizeServerRow(row);
    const key = serverMatchKey(n.title, n.dubber);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(n);
  }
  /* Oldest (lowest id) row is the primary/merge target. */
  for (const list of groups.values()) list.sort((a, b) => Number(a.id) - Number(b.id));
  return groups;
}

/* ---- Truth check step 2: remote verification + metadata enrichment ----
   One OMDb call (?t=<clean_title>) returns Type, Genre, Year, Poster and Plot,
   so the SAME lookup cleans genres, years, posters and descriptions.
   Results are cached in reports/omdb-type-cache.json (keys spent once per
   title; entries without metadata are refreshed once). Keys come from env
   (OMDB_API_KEY / TMDB_API_KEY); without a key everything is skipped
   gracefully. */
const OMDB_TYPE_CACHE = path.resolve("reports/omdb-type-cache.json");

function loadTypeCache() {
  try {
    return JSON.parse(fs.readFileSync(OMDB_TYPE_CACHE, "utf8"));
  } catch (e) {
    return {};
  }
}

/* Title-only lookups can match the WRONG film when several share a name
   (e.g. "The Last Sunrise" 2005 short war film vs the 2026 romantic drama).
   A year hint from the row disambiguates; title-only is the fallback. */
async function lookupRemoteMeta(title, yearHint) {
  const omdbKey = process.env.OMDB_API_KEY;
  if (omdbKey) {
    const attempts = [];
    if (Number.isFinite(yearHint) && yearHint >= 1900 && yearHint <= 2035) {
      attempts.push("&y=" + encodeURIComponent(yearHint));
    }
    attempts.push("");
    for (const suffix of attempts) {
      try {
        const res = await fetch(
          "https://www.omdbapi.com/?apikey=" + encodeURIComponent(omdbKey) + "&t=" + encodeURIComponent(title) + suffix,
          { signal: AbortSignal.timeout(6000) }
        );
        if (res.ok) {
          const json = await res.json();
          if (json && json.Response === "True" && json.Type) {
            return {
              type: String(json.Type).toLowerCase(),
              genre: String(json.Genre || ""),
              year: String(json.Year || ""),
              poster: String(json.Poster || ""),
              plot: String(json.Plot || ""),
              hintYear: Number.isFinite(yearHint) ? yearHint : null,
              source: "omdb",
            };
          }
        }
      } catch (e) {
        /* try next attempt */
      }
    }
  }
  /* TMDB_API_KEY (v3 key or v4 JWT) or TMDB_READ_ACCESS_TOKEN (v4 JWT). */
  const tmdbKey = process.env.TMDB_API_KEY || process.env.TMDB_READ_ACCESS_TOKEN;
  if (tmdbKey) {
    const isBearer = tmdbKey.length > 60 && tmdbKey.startsWith("eyJ");
    const tmdbFetch = async (extraQuery) => {
      const res = await fetch(
        "https://api.themoviedb.org/3/search/multi?" + (isBearer ? "" : "api_key=" + encodeURIComponent(tmdbKey) + "&") + "query=" + encodeURIComponent(title) + (extraQuery || ""),
        Object.assign(
          { signal: AbortSignal.timeout(6000) },
          isBearer ? { headers: { Authorization: "Bearer " + tmdbKey, Accept: "application/json" } } : {}
        )
      );
      if (!res.ok) return null;
      const json = await res.json();
      const hit = json && Array.isArray(json.results) ? json.results[0] : null;
      if (hit && (hit.media_type === "movie" || hit.media_type === "tv")) {
        return {
          type: hit.media_type === "tv" ? "series" : "movie",
          genre: "",
          year: String(hit.release_date || hit.first_air_date || "").slice(0, 4),
          poster: hit.poster_path ? "https://image.tmdb.org/t/p/w500" + hit.poster_path : "",
          plot: String(hit.overview || ""),
          hintYear: Number.isFinite(yearHint) ? yearHint : null,
          source: "tmdb",
        };
      }
      return null;
    };
    try {
      /* Year hint first (same wrong-film protection as OMDb), title-only fallback. */
      if (Number.isFinite(yearHint) && yearHint >= 1900 && yearHint <= 2035) {
        const hinted = await tmdbFetch("&year=" + encodeURIComponent(yearHint));
        if (hinted) return hinted;
      }
      const plain = await tmdbFetch("");
      if (plain) return plain;
    } catch (e) {
      /* fall through */
    }
  }
  return null;
}

/* A row's own genres are considered junk (replaceable by OMDb's) when empty,
   still carrying "Watch Trailer Download Links" remnants, carrying the
   misplaced "Rwanda" country token, or carrying the false "Erotic" tag. */
function rowGenresAreJunk(row) {
  const g = (Array.isArray(row.genres) ? row.genres.join(", ") : String(row.genre || "")).trim();
  if (!g) return true;
  GENRE_JUNK_RE.lastIndex = 0;
  const junk = GENRE_JUNK_RE.test(g);
  GENRE_JUNK_RE.lastIndex = 0;
  return junk || /\brwanda\b/i.test(g) || /\berotic\b/i.test(g);
}

/* Ambiguous titles: episode markers (S01E01 / Ep 01 / Season N) OR rows whose
   placement disagrees with where they already live on the servers. */
function collectAmbiguousRows(rows, s1Groups, s2Groups) {
  const out = [];
  for (const row of rows) {
    const marker = SERIES_TITLE_RES.some((re) => re.test(row.title));
    const key = serverMatchKey(row.title, row.dubber);
    const onWrongServer =
      (row.type === "series" && (s1Groups.get(key) || []).length > 0) ||
      (row.type === "movie" && (s2Groups.get(key) || []).length > 0);
    if (marker || onWrongServer) out.push({ row, marker, onWrongServer });
  }
  return out;
}

function planDedupe(cleanedRows, s1Groups, s2Groups) {
  const stats = {
    moviesToUpdate: 0,
    moviesToInsert: 0,
    serverMovieDuplicatesToDelete: 0,
    seriesToUpdate: 0,
    seriesToInsert: 0,
    serverSeriesDuplicatesToDelete: 0,
    crossServerMoviesOnSeries: 0,
    crossServerSeriesOnMovies: 0,
  };
  const movieUpdateKeys = new Set();
  const seriesUpdateKeys = new Set();
  const movieInserts = [];
  const seriesInserts = [];
  const crossServerSamples = [];
  /* Full operation plan retained for --apply: exact server ids for PATCH,
     DELETE, and cross-server removal. */
  const movieUpdates = [];
  const seriesUpdates = [];
  const movieDuplicateIds = [];
  const seriesDuplicateIds = [];
  const movieCrossDeleteIds = []; /* series wrongly sitting in Server 1 movies */
  const seriesCrossDeleteIds = []; /* movies wrongly sitting in Server 2 series */
  const movieInsertRows = [];
  const seriesInsertRows = [];

  /* Server-side duplicate detection (independent of cleaned items):
     alias duplicates (Vj Kabosi + Vj Kaboss) and unmerged A/B parts land on
     the same (normalized_title, normalized_dubber) key. Extras are scheduled
     for deletion; the oldest id is the merge/update target. */
  for (const [key, list] of s1Groups) {
    if (list.length >= 2) {
      movieUpdateKeys.add(key);
      stats.serverMovieDuplicatesToDelete += list.length - 1;
      const sorted = [...list].sort((a, b) => Number(a.id) - Number(b.id));
      for (const extra of sorted.slice(1)) movieDuplicateIds.push(extra.id);
    }
  }
  for (const [key, list] of s2Groups) {
    if (list.length >= 2) {
      seriesUpdateKeys.add(key);
      stats.serverSeriesDuplicatesToDelete += list.length - 1;
      const sorted = [...list].sort((a, b) => Number(a.id) - Number(b.id));
      for (const extra of sorted.slice(1)) seriesDuplicateIds.push(extra.id);
    }
  }

  for (const row of cleanedRows) {
    const key = serverMatchKey(row.title, row.dubber);
    const isSeries = row.type === "series";
    const homeGroups = isSeries ? s2Groups : s1Groups;
    const otherGroups = isSeries ? s1Groups : s2Groups;
    const matches = homeGroups.get(key) || [];
    if (matches.length >= 1) {
      /* 1 match -> UPDATE that id; 2+ -> merge into the oldest id. */
      (isSeries ? seriesUpdateKeys : movieUpdateKeys).add(key);
      const oldest = [...matches].sort((a, b) => Number(a.id) - Number(b.id))[0];
      (isSeries ? seriesUpdates : movieUpdates).push({ id: oldest.id, row });
    } else {
      const elsewhere = otherGroups.get(key) || [];
      if (elsewhere.length > 0) {
        /* Already lives on the OTHER server - never insert a second copy.
           The misplaced server rows are scheduled for deletion (the cleaned
           row is inserted/updated on its home server by the plan). */
        (isSeries ? seriesUpdateKeys : movieUpdateKeys).add(key);
        if (isSeries) {
          stats.crossServerSeriesOnMovies += 1;
          for (const m of elsewhere) movieCrossDeleteIds.push(m.id);
        } else {
          stats.crossServerMoviesOnSeries += 1;
          for (const m of elsewhere) seriesCrossDeleteIds.push(m.id);
        }
        (isSeries ? seriesInsertRows : movieInsertRows).push(row);
        if (crossServerSamples.length < 20) {
          crossServerSamples.push({
            title: row.title,
            dubber: row.dubber,
            cleanedType: row.type,
            foundOn: isSeries ? "server1-movies" : "server2-series",
            serverId: elsewhere[0].id,
          });
        }
      } else {
        (isSeries ? seriesInserts : movieInserts).push(row.title);
        (isSeries ? seriesInsertRows : movieInsertRows).push(row);
      }
    }
  }

  stats.moviesToUpdate = movieUpdateKeys.size;
  stats.seriesToUpdate = seriesUpdateKeys.size;
  stats.moviesToInsert = movieInserts.length;
  stats.seriesToInsert = seriesInserts.length;
  return { stats, movieInserts, seriesInserts, crossServerSamples, movieUpdates, seriesUpdates, movieDuplicateIds, seriesDuplicateIds, movieCrossDeleteIds, seriesCrossDeleteIds, movieInsertRows, seriesInsertRows };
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
      if (!res.ok) throw new Error(table + " batch " + i + " failed with HTTP " + res.status + ": " + (await res.text()).slice(0, 200));
      pushed += batch.length;
    }
  }
  return pushed;
}

/* Merge an episode into a parent without creating duplicate part numbers;
   an existing slot without links is upgraded by the incoming one. */
function mergePartEpisode(parent, ep) {
  if (!Array.isArray(parent.episodes)) parent.episodes = [];
  const existing = parent.episodes.find((e) => Number(e.part) === Number(ep.part));
  if (!existing) {
    parent.episodes.push(ep);
    parent.episodes.sort((a, b) => a.part - b.part);
    return true;
  }
  const hasLink = (e) => Boolean(e.url || e.dl);
  if (!hasLink(existing) && hasLink(ep)) {
    existing.url = ep.url || existing.url;
    existing.dl = ep.dl || existing.dl;
  }
  return false;
}

async function main() {
  const byKey = new Map();
  let rescuedFromGit = 0;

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
      rescuedFromGit += 1;
    } else if (!firstLink(existing) && firstLink(row)) {
      byKey.set(key, Object.assign({}, existing, {
        watchUrl: row.watchUrl || existing.watchUrl,
        dl: row.dl || existing.dl,
      }));
    }
  }

  const allRows = [...byKey.values()];
  const parentsByBase = new Map();
  for (const row of allRows) {
    if (!splitPart(row.title).matched) {
      const base = row.title.toLowerCase();
      if (!parentsByBase.has(base)) parentsByBase.set(base, []);
      parentsByBase.get(base).push(row);
    }
  }

  const removedKeys = new Set();
  let groupedParts = 0;
  for (const row of allRows) {
    const parsed = splitPart(row.title);
    if (!parsed.matched) continue;
    const candidates = parentsByBase.get(parsed.base.toLowerCase()) || [];
    const parent = candidates.find(
      (p) => p.dubber === row.dubber && normKey(p.title) === normKey(parsed.base)
    );
    if (!parent) continue;
    const link = firstLink(row);
    mergePartEpisode(parent, {
      part: parsed.part,
      num: parsed.part,
      season: parsed.season != null ? parsed.season : parent.season,
      title: "Part " + parsed.part,
      url: row.watchUrl || link,
      dl: row.dl || link,
    });
    removedKeys.add(recordKey(row));
    groupedParts += 1;
  }

  /* Unmarked Part A rows pair with marked Part B/C/D siblings: when no
     unmarked parent exists, the A row becomes the parent and B/C/D rows
     merge into it as sequential episodes. Never across dubbers. */
  let unmarkedPartAPaired = 0;
  for (const row of allRows) {
    if (removedKeys.has(recordKey(row))) continue;
    const parsed = splitPart(row.title);
    if (!parsed.matched || parsed.part !== 1) continue;
    const baseNorm = normKey(parsed.base);
    const dubberNorm = String(row.dubber || "").toLowerCase();
    const siblings = allRows.filter((o) => {
      if (o === row || removedKeys.has(recordKey(o))) return false;
      const p2 = splitPart(o.title);
      return (
        p2.matched &&
        p2.part >= 2 &&
        normKey(p2.base) === baseNorm &&
        String(o.dubber || "").toLowerCase() === dubberNorm
      );
    });
    if (siblings.length === 0) continue;
    const linkA = firstLink(row);
    if (row.episodes.length === 0 && linkA) {
      row.episodes.push({
        part: 1,
        num: 1,
        season: parsed.season != null ? parsed.season : row.season,
        title: "Part 1",
        url: row.watchUrl || linkA,
        dl: row.dl || linkA,
      });
    }
    for (const sib of siblings) {
      const p2 = splitPart(sib.title);
      const link = firstLink(sib);
      mergePartEpisode(row, {
        part: p2.part,
        num: p2.part,
        season: p2.season != null ? p2.season : row.season,
        title: "Part " + p2.part,
        url: sib.watchUrl || link,
        dl: sib.dl || link,
      });
      removedKeys.add(recordKey(sib));
      unmarkedPartAPaired += 1;
    }
    row.episodes.sort((a, b) => a.part - b.part);
  }

  const cleaned = allRows.filter((r) => !removedKeys.has(recordKey(r)));

  /* 2-part split movies stored as type "series" (e.g. "The Odyssey - Gaheza"
     with Part A / Part B episodes) are demoted back to movies. Runs AFTER the
     removal filter so the type change cannot collide removed/kept recordKeys. */
  let splitMoviesDemoted = 0;
  for (const row of cleaned) {
    if (row.type !== "series") continue;
    if (!Array.isArray(row.episodes) || row.episodes.length < 2 || row.episodes.length > 4) continue;
    if (SERIES_TITLE_RES.some((re) => re.test(row.title))) continue;
    const allParts = row.episodes.every((e) => {
      const t = normKey(e.title);
      return /^part \d+$/.test(t) || /^part [a-d]$/.test(t) || /^[a-d]$/.test(t);
    });
    if (allParts) {
      row.type = "movie";
      splitMoviesDemoted += 1;
    }
  }
  /* Standalone trailing " A" on single-part movies with no " B" sibling:
     the A was a split-part marker whose siblings never made it into the
     catalog (Jailer 2 A -> Jailer 2). Only when no row under the SAME
     dubber already carries the bare base title. */
  let trailingAStripped = 0;
  for (const row of cleaned) {
    const m = String(row.title || "").match(/^(.*\S)\s+A$/);
    if (!m) continue;
    if (row.type === "series") continue;
    if (Array.isArray(row.episodes) && row.episodes.length > 1) continue;
    const base = m[1].trim();
    const baseKey = normKey(base);
    if (baseKey.length < 3) continue;
    const hasSibling = cleaned.some(
      (r) => r !== row && normKey(r.dubber) === normKey(row.dubber) && normKey(splitPart(r.title).base) === baseKey
    );
    if (hasSibling) continue;
    row.title = base;
    trailingAStripped += 1;
  }
  const dubberIssues = [];
  const crossDubberCollisions = [];
  const linkMismatches = [];
  const deadLinks = [];
  const missingPosters = [];
  const missingLinks = [];
  const seenSlot = new Map();
  const seenMismatchUrl = new Set();
  const recoveryTargets = [];

  for (const row of cleaned) {
    if (row.dubberCheck.status !== "ok") {
      dubberIssues.push(Object.assign({ title: row.title }, row.dubberCheck));
    }
    if (!row.img) missingPosters.push(row.title);
    const link = firstLink(row) || firstLink(row.episodes && row.episodes[0]);
    if (!link) {
      missingLinks.push(row.title);
      recoveryTargets.push({ row, brokenUrl: "", kind: "missing" });
      continue;
    }
    const slot = normKey(splitPart(row.title).base) + "::s" + (row.season || 0);
    const prev = seenSlot.get(slot);
    if (prev && prev.link === link && prev.dubber !== row.dubber) {
      crossDubberCollisions.push({ title: row.title, link: link.slice(0, 140), dubbers: [prev.dubber, row.dubber] });
    }
    seenSlot.set(slot, { link, dubber: row.dubber });
    /* Rule 4: only real filenames (or disagreeing overrides) are flagged.
       Opaque stream IDs are never mismatches. */
    const override = typeof row.downloadOverride === "string" ? row.downloadOverride.trim() : "";
    const dlUrl = typeof row.downloadUrl === "string" ? row.downloadUrl.trim() : "";
    if (override && FILENAME_URL_RE.test(override) && !isOpaqueUrl(override)) {
      const ovName = urlFilename(override);
      const ovMatch = scoreTitleMatch(row.title, ovName || override);
      const dlName = dlUrl && FILENAME_URL_RE.test(dlUrl) ? urlFilename(dlUrl) : "";
      const dlMatch = dlName ? scoreTitleMatch(ovName || override, dlName) : { ok: true, overlap: 1 };
      if (!ovMatch.ok || !dlMatch.ok) {
        cleanStats.overrideMismatches += 1;
        if (!seenMismatchUrl.has(override)) {
          seenMismatchUrl.add(override);
          linkMismatches.push({
            title: row.title,
            innerFile: ovName || "",
            link: override.slice(0, 140),
            downloadUrl: dlUrl ? dlUrl.slice(0, 140) : undefined,
            overlap: Number(Math.min(ovMatch.overlap, dlMatch.overlap).toFixed(2)),
            source: "override-vs-title-or-url",
          });
        }
      }
    } else if (FILENAME_URL_RE.test(link) && !isOpaqueUrl(link)) {
      const fname = urlFilename(link) || link;
      const staticMatch = scoreTitleMatch(row.title, fname);
      if (!staticMatch.ok && !filenameAliasMatch(row.title, fname) && !isHashFilename(fname) && !seenMismatchUrl.has(link)) {
        seenMismatchUrl.add(link);
        recoveryTargets.push({ row, brokenUrl: link, kind: "row" });
        linkMismatches.push({ title: row.title, innerFile: urlFilename(link), link: link.slice(0, 140), overlap: staticMatch.overlap, source: "url-filename" });
      }
    }
    /* Cornerstone: episodes[].url inner filenames must match the row title
       too. Mismatched episode links are FLAGGED only - never modified. */
    for (const ep of Array.isArray(row.episodes) ? row.episodes : []) {
      const epUrl = typeof (ep && ep.url) === "string" ? ep.url.trim() : "";
      if (!epUrl || seenMismatchUrl.has(epUrl)) continue;
      if (!FILENAME_URL_RE.test(epUrl) || isOpaqueUrl(epUrl)) continue;
      const inner = urlFilename(epUrl);
      if (inner && !scoreTitleMatch(row.title, inner).ok && !filenameAliasMatch(row.title, inner) && !isHashFilename(inner)) {
        seenMismatchUrl.add(epUrl);
        recoveryTargets.push({ row, brokenUrl: epUrl, kind: "episode", ep });
        linkMismatches.push({ title: row.title, innerFile: inner, link: epUrl.slice(0, 140), source: "episode-url" });
      }
    }
  }

  if (PROBE) {
    const targets = cleaned
      .map((r) => ({ row: r, title: r.title, url: firstLink(r) || firstLink(r.episodes && r.episodes[0]) }))
      .filter((t) => t.url)
      .slice(0, PROBE_MAX);
    for (let i = 0; i < targets.length; i += 8) {
      const chunk = targets.slice(i, i + 8);
      const results = await Promise.all(chunk.map((t) => probeContent(t.url, t.row.title)));
      results.forEach((info, idx) => {
        if (!info.ok) {
          /* status 0 = network failure (sandbox/host block), NOT a confirmed
             dead link - reported but never nulled or replaced. */
          if (info.status >= 400) {
            recoveryTargets.push({ row: chunk[idx].row, brokenUrl: chunk[idx].url, kind: "dead", definite: true });
          }
          deadLinks.push(Object.assign({}, { title: chunk[idx].title, url: chunk[idx].url.slice(0, 140) }, info));
          return;
        }
        const match = scoreTitleMatch(chunk[idx].title, info.remoteLabel);
        /* Rule 4 gate: opaque stream IDs are never mismatches. */
        if (!match.ok && FILENAME_URL_RE.test(chunk[idx].url) && !isOpaqueUrl(chunk[idx].url)) {
          linkMismatches.push({
            title: chunk[idx].title,
            innerFile: urlFilename(chunk[idx].url) || "",
            link: chunk[idx].url.slice(0, 140),
            remoteLabel: String(info.remoteLabel || "").slice(0, 120),
            overlap: match.overlap,
            source: "live-header-or-html",
          });
        }
      });
    }
  }

  /* Live server rows: fetched ONCE here, used by link recovery AND the
     deduplication plan. Read-only; pushes stay hard-blocked by SYSTEM_LOCKED. */
  let s1Rows = [];
  let s2Rows = [];
  let serverFetchError = "";
  try {
    [s1Rows, s2Rows] = await Promise.all([fetchServer1Rows(), fetchServer2Rows()]);
  } catch (e) {
    serverFetchError = String((e && e.message) || e);
  }

  /* ---- Real-link recovery: for every flagged/dead/missing link, hunt a
     VERIFIED replacement from the live servers + importer sources BEFORE
     nulling the bad link. Cornerstone gate: candidate inner filename must
     match the row title (or be an opaque embed from the exact
     (title, dubber) source row) AND a 2500ms 2-byte probe must succeed. ---- */
  const recovery = {
    attempted: 0,
    recovered: 0,
    nulled: 0,
    recoveredTitles: [],
    stillMissingTitles: [],
  };

  function harvestUrls(r) {
    const urls = new Set();
    const add = (v) => {
      if (typeof v === "string" && /^https?:\/\//i.test(v.trim())) urls.add(v.trim());
    };
    add(r && r.dl);
    add(r && r.url);
    add(r && r.watchUrl);
    add(r && r.downloadUrl);
    add(r && r.downloadOverride);
    add(r && r.downloadLink);
    add(r && r.streamingLink);
    for (const ep of Array.isArray(r && r.episodes) ? r.episodes : []) {
      add(ep && ep.url);
      add(ep && ep.dl);
      add(ep && ep.downloadUrl);
      add(ep && ep.downloadOverride);
      add(ep && ep.watchUrl);
    }
    return [...urls];
  }

  function buildUrlIndex(rowsArr, source) {
    const idx = new Map();
    for (const r of rowsArr) {
      if (!r) continue;
      const base = normKey(splitPart(String(r.title || "")).base);
      if (!base) continue;
      const urls = harvestUrls(r);
      if (!urls.length) continue;
      if (!idx.has(base)) idx.set(base, []);
      idx.get(base).push({ dubber: normKey(String(r.dubber || "")), urls, source: source || "db" });
    }
    return idx;
  }

  async function verifyCandidateUrl(url, title) {
    const isDirect = FILENAME_URL_RE.test(url);
    const target = isDirect ? buildWorkerUrl(url, title) : url;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch(target, {
        method: "GET",
        headers: { Referer: REFERER, Range: "bytes=0-1" },
        redirect: "follow",
        signal: controller.signal,
      });
      await res.body?.cancel();
      if (res.status !== 200 && res.status !== 206) return false;
      const ctype = (res.headers.get("content-type") || "").toLowerCase();
      /* A direct-file candidate that answers with HTML is a landing page,
         not the movie file. Embed (opaque) candidates may be HTML players. */
      if (isDirect && ctype.includes("text/html")) return false;
      return true;
    } catch (e) {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  function applyReplacement(t, url) {
    if (t.kind === "episode" && t.ep) {
      t.ep.url = url;
      if (typeof t.ep.dl === "string" && (!t.ep.dl || t.ep.dl === t.brokenUrl)) t.ep.dl = url;
      return;
    }
    const row = t.row;
    const keys = ["dl", "downloadOverride", "downloadUrl", "downloadLink", "watchUrl", "streamingLink", "videoUrl", "url", "telegramUrl"];
    for (const k of keys) {
      if (typeof row[k] === "string" && row[k].trim() === t.brokenUrl) {
        row[k] = url;
        return;
      }
    }
    const ep0 = Array.isArray(row.episodes) ? row.episodes[0] : null;
    if (ep0) {
      if (typeof ep0.url === "string" && ep0.url.trim() === t.brokenUrl) ep0.url = url;
      if (typeof ep0.dl === "string" && ep0.dl.trim() === t.brokenUrl) ep0.dl = url;
    }
  }

  function nullBrokenLink(t) {
    const row = t.row;
    const keys = ["dl", "downloadOverride", "downloadUrl", "downloadLink", "watchUrl", "streamingLink", "videoUrl", "url", "telegramUrl"];
    for (const k of keys) {
      if (typeof row[k] === "string" && row[k].trim() === t.brokenUrl) {
        row[k] = "";
        return true;
      }
    }
    if (t.kind === "episode" && t.ep) {
      if (typeof t.ep.url === "string" && t.ep.url.trim() === t.brokenUrl) t.ep.url = "";
      if (typeof t.ep.dl === "string" && t.ep.dl.trim() === t.brokenUrl) t.ep.dl = "";
      return true;
    }
    const ep0 = Array.isArray(row.episodes) ? row.episodes[0] : null;
    if (ep0) {
      if (typeof ep0.url === "string" && ep0.url.trim() === t.brokenUrl) ep0.url = "";
      if (typeof ep0.dl === "string" && ep0.dl.trim() === t.brokenUrl) ep0.dl = "";
      return true;
    }
    return false;
  }

  if (recoveryTargets.length && !serverFetchError) {
    const srcIndex = buildUrlIndex([...s1Rows, ...s2Rows], "live-db");
    /* Importer sources' snapshot in the repo: kinyafilms, agasobanuyelive,
       agasobanuyefilms, ncdtv, agasobanuyenow, mujyosi rows. */
    try {
      const fbJson = JSON.parse(fs.readFileSync(FALLBACK_FILE, "utf8"));
      const fbIndex = buildUrlIndex(extractItems(fbJson), "importer-snapshot");
      for (const [base, entries] of fbIndex) {
        if (!srcIndex.has(base)) srcIndex.set(base, entries);
        else srcIndex.get(base).push(...entries);
      }
    } catch (e) {
      /* snapshot unavailable - live DB + live KinyaFilms still cover recovery */
    }
    /* Live KinyaFilms REST query per unique target title (the one configured
       source with a queryable REST API). */
    let kinyaQuery = null;
    try {
      const { createRequire } = await import("node:module");
      const nodeRequire = createRequire(import.meta.url);
      const admin = nodeRequire("../lib/api/admin.js");
      const helpers = admin && admin._scraperHelpers;
      if (helpers && typeof helpers.kinyaFetch === "function") kinyaQuery = helpers.kinyaFetch;
    } catch (e) {
      kinyaQuery = null;
    }
    if (kinyaQuery) {
      const uniqTitles = [...new Set(recoveryTargets.map((t) => splitPart(t.row.title).base))].slice(0, 80);
      for (const title of uniqTitles) {
        try {
          const q = encodeURIComponent("ilike.*" + title.replace(/[%,]/g, " ").trim() + "*");
          const r = await kinyaQuery("/Movies?select=title,umusobanuzi,video_url,download_link&title=" + q + "&limit=5");
          if (!r || !r.ok) continue;
          const arr = await r.json();
          for (const k of Array.isArray(arr) ? arr : []) {
            const kBase = normKey(splitPart(String(k.title || "")).base);
            if (!kBase) continue;
            if (!srcIndex.has(kBase)) srcIndex.set(kBase, []);
            srcIndex.get(kBase).push({
              dubber: normKey(String(k.umusobanuzi || "")),
              urls: [k.video_url, k.download_link].filter((u) => typeof u === "string" && /^https?:\/\//i.test(u)),
              source: "kinyafilms-live",
            });
          }
        } catch (e) {
          /* per-title query failure never blocks the audit */
        }
      }
    }
    for (const t of recoveryTargets) {
      recovery.attempted += 1;
      const base = normKey(splitPart(t.row.title).base);
      const dubKey = normKey(t.row.dubber || "");
      const entries = srcIndex.get(base) || [];
      const exact = entries.filter((e) => e.dubber && e.dubber === dubKey);
      const rest = entries.filter((e) => !exact.includes(e));
      let applied = false;
      outer: for (const entry of [...exact, ...rest]) {
        const exactDub = entry.dubber && entry.dubber === dubKey;
        for (const cand of entry.urls) {
          if (cand === t.brokenUrl) continue;
          const fname = urlFilename(cand);
          const nameOk = fname ? scoreTitleMatch(t.row.title, fname).ok || filenameAliasMatch(t.row.title, fname) : false;
          const opaque = isOpaqueUrl(cand) || isHashFilename(fname);
          if (!nameOk && !(opaque && exactDub)) continue;
          if (!(await verifyCandidateUrl(cand, t.row.title))) continue;
          applyReplacement(t, cand);
          recovery.recovered += 1;
          recovery.recoveredTitles.push({
            title: t.row.title,
            url: cand.slice(0, 140),
            via: exactDub ? "exact-title-dubber" : "title-match",
            source: entry.source,
          });
          applied = true;
          break outer;
        }
      }
      if (!applied) {
        /* Only CONFIRMED wrong-file/403/404 links get nulled - never links
           that merely could not be probed (status 0 / network blocks). */
        if (t.definite !== false && t.kind !== "missing" && nullBrokenLink(t)) recovery.nulled += 1;
        recovery.stillMissingTitles.push({ title: t.row.title, kind: t.kind });
      }
    }
  } else if (recoveryTargets.length && serverFetchError) {
    recovery.stillMissingTitles.push({ title: "(all targets)", kind: "server-fetch-failed: " + serverFetchError });
  }

  /* Exported rows carry no dubberCheck field (kept internally for the report).
     Created AFTER link recovery so recovered/nulled links are included. */
  const exportRows = cleaned.map((row) => {
    const out = Object.assign({}, row);
    delete out.dubberCheck;
    return out;
  });

  /* Live server deduplication plan (read-only). Runs BEFORE any pushing;
     pushes remain hard-blocked by SYSTEM_LOCKED. */
  const dedupe = {
    existingServerMovies: 0,
    existingServerSeries: 0,
    error: "",
  };
  let lastPlan = null; /* full op plan kept for --apply */
  try {
    if (serverFetchError) throw new Error(serverFetchError);
    dedupe.existingServerMovies = s1Rows.length;
    dedupe.existingServerSeries = s2Rows.length;
    const s1Groups = groupServerRows(s1Rows);
    const s2Groups = groupServerRows(s2Rows);

    /* Truth check step 2: remote verification AND metadata enrichment
       (genres / years / posters / descriptions) from the same OMDb call. */
    const typeCache = loadTypeCache();
    let cacheDirty = false;
    const ambiguous = collectAmbiguousRows(exportRows, s1Groups, s2Groups);
    /* Enrichment targets: ambiguous rows, plus rows missing a poster or
       description, or carrying junk genres. */
    const targets = [];
    const seenTargets = new Set();
    /* Junk-metadata rows first (genres/years/posters/descs), then rows that
       are ONLY type-ambiguous. Cache hits inside either group are free. */
    const ambiguousTitles = new Set();
    for (const item of ambiguous) {
      const t = splitPart(item.row.title).base;
      if (!seenTargets.has(t)) ambiguousTitles.add(t);
    }
    for (const row of exportRows) {
      const t = splitPart(row.title).base;
      if (seenTargets.has(t)) continue;
      if (!row.img || rowGenresAreJunk(row) || !String(row.desc || row.description || row.plot || "").trim()) {
        seenTargets.add(t);
        targets.push(row);
      }
    }
    for (const item of ambiguous) {
      const t = splitPart(item.row.title).base;
      if (!seenTargets.has(t)) {
        seenTargets.add(t);
        targets.push(item.row);
      }
    }
    const omdb = {
      ambiguousTitles: ambiguous.length,
      enrichTargets: targets.length,
      keyPresent: Boolean(process.env.OMDB_API_KEY || process.env.TMDB_API_KEY),
      verified: 0,
      verifiedSeries: 0,
      verifiedMovies: 0,
      reclassifiedByTruth: 0,
      genresFixed: 0,
      yearsFixed: 0,
      postersFilled: 0,
      descsFilled: 0,
      lookupMisses: 0,
      probed: 0,
      probedAlive: 0,
    };
    const overrides = new Map();
    /* --omdb-max is a FETCH budget: cache hits are always processed (free),
       only uncached rows spend budget. Default covers the full target set
       within OMDb's 1,000/day free tier. */
    const LOOKUP_BUDGET = Math.max(0, parseInt(argValue("--omdb-max", "600"), 10) || 600);
    let fetches = 0;
    const verifyList = targets.slice(0, 900);
    /* Parallel lookups, chunks of 8. */
    for (let i = 0; i < verifyList.length; i += 8) {
      const chunk = verifyList.slice(i, i + 8);
      const results = await Promise.all(
        chunk.map(async (row) => {
          const clean = splitPart(row.title).base;
          const rowYear = Number(row.year);
          const hint = Number.isFinite(rowYear) && rowYear >= 1900 && rowYear <= 2035 ? rowYear : null;
          const cached = typeCache[clean];
          let meta = cached && cached.type && cached.genre && (cached.hintYear ?? null) === hint ? cached : null;
          if (!meta && cached && cached.type && (cached.hintYear ?? null) === hint) {
            meta = cached; /* type-only cache entry still gives the type */
          }
          if (!meta) {
            if (cached && cached.miss && !argIncludes("--omdb-refresh")) return { row, meta: null };
            if (fetches >= LOOKUP_BUDGET) return { row, meta: cached || null };
            fetches += 1;
            const found = await lookupRemoteMeta(clean, hint);
            if (found) {
              meta = found;
              typeCache[clean] = Object.assign({ at: new Date().toISOString() }, found);
              cacheDirty = true;
            } else {
              /* Cache the miss so re-runs don't spend budget on the same title.
                 Only when OMDb itself was tried - a TMDB-only pass must not
                 record misses for titles OMDb may still resolve. */
              if (process.env.OMDB_API_KEY) {
                typeCache[clean] = { miss: true, hintYear: hint, at: new Date().toISOString() };
                cacheDirty = true;
              }
            }
          }
          return { row, meta };
        })
      );
      for (const { row, meta } of results) {
        if (!meta) {
          omdb.lookupMisses += 1;
          continue;
        }
        if (meta.type === "series" || meta.type === "movie") {
          omdb.verified += 1;
          if (meta.type === "series") omdb.verifiedSeries += 1;
          else omdb.verifiedMovies += 1;
          if (meta.type !== row.type) {
            overrides.set(recordKey(row), meta.type);
            omdb.reclassifiedByTruth += 1;
          }
        }
        /* Genre cleaning: replace only when the row's own genres are junk. */
        if (meta.genre && meta.genre !== "N/A" && rowGenresAreJunk(row)) {
          const omdbList = normalizeGenres(meta.genre.split(",").map((s) => s.trim()));
          if (omdbList.length) {
            const before = Array.isArray(row.genres) ? row.genres.join("|") : String(row.genre || "");
            if (omdbList.join("|") !== normalizeGenres(Array.isArray(row.genres) ? row.genres : String(row.genre || "").split(/[,/|]/)).join("|")) {
              row.genres = omdbList;
              row.genre = omdbList.join(", ");
              omdb.genresFixed += 1;
            }
          }
        }
        /* Year: fill missing or impossible years only (legit differences kept). */
        const rowYear = Number(row.year);
        const badYear = !Number.isFinite(rowYear) || rowYear < 1950 || rowYear > 2025;
        const ym = String(meta.year || "").match(/(\d{4})/);
        const oy = ym ? Number(ym[1]) : 0;
        if (oy >= 1950 && oy <= 2025 && badYear && rowYear !== oy) {
          row.year = oy;
          omdb.yearsFixed += 1;
        }
        /* Poster: fill only rows that have none. */
        if (!row.img && meta.poster && meta.poster !== "N/A" && /^https?:\/\//i.test(meta.poster)) {
          row.img = meta.poster;
          omdb.postersFilled += 1;
        }
        /* Description: fill only rows that have none. */
        if (!String(row.desc || row.description || row.plot || "").trim() && meta.plot && meta.plot !== "N/A") {
          row.desc = meta.plot;
          omdb.descsFilled += 1;
        }
      }
    }
    /* Parallel playable-link probes (chunks of 8, 2500ms, 2 bytes, cancelled). */
    const probeTargets = ambiguous.slice(0, 300)
      .map(({ row }) => ({ row, url: firstLink(row) || firstLink(row.episodes && row.episodes[0]) }))
      .filter((t) => t.url);
    for (let i = 0; i < probeTargets.length; i += 8) {
      const chunk = probeTargets.slice(i, i + 8);
      const results = await Promise.all(chunk.map((t) => probeContent(t.url, t.row.title)));
      results.forEach((info) => {
        omdb.probed += 1;
        if (info.ok) omdb.probedAlive += 1;
      });
    }
    if (cacheDirty) fs.writeFileSync(OMDB_TYPE_CACHE, JSON.stringify(typeCache, null, 2));
    dedupe.omdb = omdb;

    /* Planning uses truth-checked types so rows land on the right server. */
    const planningRows = overrides.size
      ? exportRows.map((r) => {
          const ov = overrides.get(recordKey(r));
          return ov ? Object.assign({}, r, { type: ov }) : r;
        })
      : exportRows;
    const plan = planDedupe(planningRows, s1Groups, s2Groups);
    lastPlan = plan;
    Object.assign(dedupe, plan.stats);
    dedupe.sampleCrossServer = plan.crossServerSamples;
    dedupe.sampleMovieInserts = plan.movieInserts.slice(0, 20);
    dedupe.sampleSeriesInserts = plan.seriesInserts.slice(0, 20);
  } catch (e) {
    dedupe.error = String((e && e.message) || e);
  }

  fs.mkdirSync(path.dirname(REPORT_OUT), { recursive: true });
  fs.writeFileSync(CLEAN_OUT, JSON.stringify(exportRows, null, 2));

  const prevHashes = fs.existsSync(HASH_FILE) ? JSON.parse(fs.readFileSync(HASH_FILE, "utf8")) : {};
  const nextHashes = {};
  const changedMovies = [];
  const changedSeries = [];
  for (const row of exportRows) {
    const key = recordKey(row);
    const hash = createHash("sha1").update(JSON.stringify(row)).digest("hex");
    nextHashes[key] = hash;
    if (prevHashes[key] !== hash) {
      if (row.type === "series") changedSeries.push(row);
      else changedMovies.push(row);
    }
  }

  let pushedMovies = 0;
  let pushedSeries = 0;
  let applyError = "";
  let deletedMovieDuplicates = 0;
  let deletedSeriesDuplicates = 0;
  let deletedCrossServerRows = 0;
  const mirrorResults = [];
  let applyBackupFile = "";
  if (APPLY) {
    try {
      const s1Url = process.env.SUPABASE_URL;
      const s1Key = process.env.SUPABASE_SERVICE_ROLE_KEY;
      const s2Url = process.env.SUPABASE_2_URL;
      const s2Key = process.env.SUPABASE_2_SERVICE_ROLE_KEY;
      if (!s1Url || !s1Key) throw new Error("--apply refused: SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY required (anon keys never write)");
      if (!s2Url || !s2Key) throw new Error("--apply refused: SUPABASE_2_URL + SUPABASE_2_SERVICE_ROLE_KEY required");
      if (!lastPlan) throw new Error("--apply refused: dedupe plan unavailable (server fetch failed?)");

      /* FULL-ROW BACKUP of both servers before any mutation (rollback safety). */
      fs.mkdirSync("docs/audit", { recursive: true });
      applyBackupFile = "docs/audit/db-apply-backup-" + new Date().toISOString().replace(/[:.]/g, "-") + ".json";
      fs.writeFileSync(
        applyBackupFile,
        JSON.stringify(
          {
            backedUpAt: new Date().toISOString(),
            server1Movies: s1Rows,
            server2Series: s2Rows,
            scheduledOps: {
              movieUpdateIds: lastPlan.movieUpdates.map((u) => u.id),
              seriesUpdateIds: lastPlan.seriesUpdates.map((u) => u.id),
              movieInsertCount: lastPlan.movieInsertRows.length,
              seriesInsertCount: lastPlan.seriesInsertRows.length,
              movieDuplicateIds: lastPlan.movieDuplicateIds,
              seriesDuplicateIds: lastPlan.seriesDuplicateIds,
              movieCrossDeleteIds: lastPlan.movieCrossDeleteIds,
              seriesCrossDeleteIds: lastPlan.seriesCrossDeleteIds,
            },
          },
          null,
          2
        )
      );

      /* Real column whitelist per server (one select=* row) so payloads can
         never reference a column the table does not have. Prefer the OpenAPI
         schema first — it works even when the table is EMPTY (fresh mirrors
         are empty on first rebuild). */
      const columnsFor = async (url, key, table) => {
        try {
          const spec = await fetch(url.replace(/\/$/, "") + "/rest/v1/", {
            headers: { apikey: key, Authorization: "Bearer " + key, Accept: "application/openapi+json" },
          });
          if (spec.ok) {
            const json = await spec.json();
            const def = json && json.definitions && json.definitions[table];
            const cols = def && def.properties ? Object.keys(def.properties) : null;
            if (cols && cols.length) return cols;
          }
        } catch (eSpec) { /* fall through to the row probe */ }
        const res = await fetch(url.replace(/\/$/, "") + "/rest/v1/" + table + "?select=*&limit=1", {
          headers: { apikey: key, Authorization: "Bearer " + key },
        });
        if (!res.ok) throw new Error(table + " schema probe failed: HTTP " + res.status);
        const arr = await res.json();
        if (!Array.isArray(arr) || !arr.length) throw new Error(table + " schema probe found no columns (empty table and no OpenAPI schema)");
        return Object.keys(arr[0]);
      };
      const pickPayload = (row, cols) => {
        const out = {};
        for (const k of cols) {
          if (k === "id" || k === "created_at") continue;
          if (row[k] !== undefined) out[k] = row[k];
        }
        return out;
      };
      const restCall = async (url, key, table, method, path, body) => {
        const res = await fetch(url.replace(/\/$/, "") + "/rest/v1/" + table + path, {
          method,
          headers: {
            apikey: key,
            Authorization: "Bearer " + key,
            "Content-Type": "application/json",
            Prefer: method === "POST" ? "resolution=merge-duplicates,return=minimal" : "return=minimal",
          },
          body: body == null ? undefined : JSON.stringify(body),
        });
        if (!res.ok) throw new Error(table + " " + method + path + " failed: HTTP " + res.status + ": " + (await res.text()).slice(0, 200));
        return res;
      };
      const deleteIds = async (url, key, table, ids) => {
        for (let i = 0; i < ids.length; i += 200) {
          const chunk = ids.slice(i, i + 200);
          await restCall(url, key, table, "DELETE", "?id=in.(" + chunk.join(",") + ")", null);
        }
      };
      const pushUpdates = async (url, key, table, cols, updates) => {
        for (let i = 0; i < updates.length; i += 50) {
          for (const { id, row } of updates.slice(i, i + 50)) {
            await restCall(url, key, table, "PATCH", "?id=eq." + encodeURIComponent(String(id)), pickPayload(row, cols));
          }
        }
      };
      const pushInserts = async (url, key, table, cols, rows) => {
        /* PostgREST PGRST102: every object in a batch must share the exact
           same key set. Normalize each payload to the FULL column list with
           null for missing fields. */
        const keySet = cols.filter((k) => k !== "id" && k !== "created_at");
        const payloads = rows.map((r) => {
          const out = {};
          for (const k of keySet) out[k] = r[k] === undefined ? null : r[k];
          return out;
        });
        for (let i = 0; i < payloads.length; i += 100) {
          await restCall(url, key, table, "POST", "", payloads.slice(i, i + 100));
        }
      };

      const movieCols = await columnsFor(s1Url, s1Key, "movies");
      const seriesCols = await columnsFor(s2Url, s2Key, "series");

      /* Server 1 (movies) */
      await pushUpdates(s1Url, s1Key, "movies", movieCols, lastPlan.movieUpdates);
      await pushInserts(s1Url, s1Key, "movies", movieCols, lastPlan.movieInsertRows);
      await deleteIds(s1Url, s1Key, "movies", lastPlan.movieDuplicateIds);
      deletedMovieDuplicates = lastPlan.movieDuplicateIds.length;
      await deleteIds(s1Url, s1Key, "movies", lastPlan.movieCrossDeleteIds);
      deletedCrossServerRows += lastPlan.movieCrossDeleteIds.length;
      pushedMovies = lastPlan.movieUpdates.length + lastPlan.movieInsertRows.length;

      /* Server 2 (series) */
      await pushUpdates(s2Url, s2Key, "series", seriesCols, lastPlan.seriesUpdates);
      await pushInserts(s2Url, s2Key, "series", seriesCols, lastPlan.seriesInsertRows);
      await deleteIds(s2Url, s2Key, "series", lastPlan.seriesDuplicateIds);
      deletedSeriesDuplicates = lastPlan.seriesDuplicateIds.length;
      await deleteIds(s2Url, s2Key, "series", lastPlan.seriesCrossDeleteIds);
      deletedCrossServerRows += lastPlan.seriesCrossDeleteIds.length;
      pushedSeries = lastPlan.seriesUpdates.length + lastPlan.seriesInsertRows.length;

      /* Optional mirrors: SUPABASE_MOVIES_2_* / SUPABASE_MOVIES_3_* mirror
         Server 1 (movies); SUPABASE_SERIES_2_* / SUPABASE_SERIES_3_* mirror
         Server 2 (series). Mirrors use their own auto-increment ids, so a
         full idempotent rebuild (clear + insert every cleaned row of that
         type) is the only correct sync. Best effort per mirror. */
      const movieMirrorRows = [...lastPlan.movieUpdates.map((u) => u.row), ...lastPlan.movieInsertRows];
      const seriesMirrorRows = [...lastPlan.seriesUpdates.map((u) => u.row), ...lastPlan.seriesInsertRows];
      const mirrorPairs = [
        { name: "movies-mirror-2", url: process.env.SUPABASE_MOVIES_2_URL, key: process.env.SUPABASE_MOVIES_2_SERVICE_ROLE_KEY || process.env.SUPABASE_MOVIES_2_KEY, table: "movies", cols: movieCols, rows: movieMirrorRows },
        { name: "movies-mirror-3", url: process.env.SUPABASE_MOVIES_3_URL, key: process.env.SUPABASE_MOVIES_3_SERVICE_ROLE_KEY || process.env.SUPABASE_MOVIES_3_KEY, table: "movies", cols: movieCols, rows: movieMirrorRows },
        { name: "series-mirror-2", url: process.env.SUPABASE_SERIES_2_URL, key: process.env.SUPABASE_SERIES_2_SERVICE_ROLE_KEY || process.env.SUPABASE_SERIES_2_KEY, table: "series", cols: seriesCols, rows: seriesMirrorRows },
        { name: "series-mirror-3", url: process.env.SUPABASE_SERIES_3_URL, key: process.env.SUPABASE_SERIES_3_SERVICE_ROLE_KEY || process.env.SUPABASE_SERIES_3_KEY, table: "series", cols: seriesCols, rows: seriesMirrorRows },
      ];
      for (const m of mirrorPairs) {
        if (!m.url || !m.key) continue;
        const mirror = { name: m.name, pushed: 0, cleared: false, error: "" };
        try {
          /* Probe the MIRROR's own columns — mirror schemas can differ from
             the primaries (e.g. no downloadOverride) and reusing the primary
             column list caused PGRST204 rejections (mirrors stayed at 0 rows). */
          const mirrorCols = await columnsFor(m.url, m.key, m.table);
          /* Mirror columns may also differ in NAME CASE (watchurl vs watchUrl).
             Shape each row to the mirror schema, matching columns
             case-insensitively, so no data lands as NULL. */
          const shaped = m.rows.map((row) => {
            const out = {};
            const rowKeys = Object.keys(row);
            for (const c of mirrorCols) {
              if (c === "id" || c === "created_at") continue;
              let v = row[c];
              if (v === undefined) {
                const lower = c.toLowerCase();
                for (const rk of rowKeys) {
                  if (rk.toLowerCase() === lower) { v = row[rk]; break; }
                }
              }
              out[c] = v === undefined ? null : v;
            }
            return out;
          });
          await restCall(m.url, m.key, m.table, "DELETE", "?id=gte.0", null);
          mirror.cleared = true;
          await pushInserts(m.url, m.key, m.table, mirrorCols, shaped);
          mirror.pushed = m.rows.length;
        } catch (e) {
          mirror.error = String((e && e.message) || e);
        }
        mirrorResults.push(mirror);
      }

      fs.writeFileSync(HASH_FILE, JSON.stringify(nextHashes, null, 2));
    } catch (e) {
      applyError = String((e && e.message) || e);
    }
  }

  const report = {
    generatedAt: new Date().toISOString(),
    mode: APPLY ? "apply" : PROBE ? "probe" : "dry-run",
    systemLocked: SYSTEM_LOCKED,
    totalClean: exportRows.length,
    rescuedFromGit,
    groupedParts,
    strippedWrongLinks: cleanStats.strippedLinks,
    dubberExtracted: cleanStats.dubberExtracted,
    dubberSetUnknown: cleanStats.dubberUnknown,
    genreRowsCleaned: cleanStats.genreCleaned,
    typeReclassifiedToSeries: cleanStats.typeReclassified,
    yearFixed: cleanStats.yearFixed,
    titleSuffixStripped: cleanStats.titleSuffixStripped,
    dubberFromTitle: cleanStats.dubberFromTitle,
    overrideMismatches: cleanStats.overrideMismatches,
    overrideStripped: cleanStats.overrideStripped,
    missingPosters: missingPosters.length,
    missingLinks: missingLinks.length,
    dubberIssuesCount: dubberIssues.length,
    dubberAliasAppliedCount: dubberIssues.filter((d) => d.status === "alias").length,
    crossDubberCollisionsCount: crossDubberCollisions.length,
    linkMismatchesCount: linkMismatches.length,
    deadLinksCount: deadLinks.length,
    pendingMovies: changedMovies.length,
    pendingSeries: changedSeries.length,
    existingServerMovies: dedupe.existingServerMovies,
    existingServerSeries: dedupe.existingServerSeries,
    moviesToUpdate: dedupe.moviesToUpdate || 0,
    moviesToInsert: dedupe.moviesToInsert || 0,
    serverMovieDuplicatesToDelete: dedupe.serverMovieDuplicatesToDelete || 0,
    seriesToUpdate: dedupe.seriesToUpdate || 0,
    seriesToInsert: dedupe.seriesToInsert || 0,
    serverSeriesDuplicatesToDelete: dedupe.serverSeriesDuplicatesToDelete || 0,
    crossServerMoviesOnSeries: dedupe.crossServerMoviesOnSeries || 0,
    crossServerSeriesOnMovies: dedupe.crossServerSeriesOnMovies || 0,
    unmarkedPartAPaired: unmarkedPartAPaired,
    splitMoviesKeptMovie: cleanStats.splitMoviesKeptMovie,
    splitMoviesDemoted: splitMoviesDemoted,
    episodesRenumbered: cleanStats.episodesRenumbered,
    omdbVerifiedSeries: (dedupe.omdb && dedupe.omdb.verifiedSeries) || 0,
    omdbVerifiedMovies: (dedupe.omdb && dedupe.omdb.verifiedMovies) || 0,
    truthCheck: dedupe.omdb || { ambiguousTitles: 0, keyPresent: false, note: "dedupe fetch failed - truth check skipped" },
    dedupeError: dedupe.error,
    dedupeSampleCrossServer: dedupe.sampleCrossServer || [],
    dedupeSampleMovieInserts: dedupe.sampleMovieInserts || [],
    dedupeSampleSeriesInserts: dedupe.sampleSeriesInserts || [],
    pushedMovies,
    pushedSeries,
    applyError,
    deletedMovieDuplicates,
    deletedSeriesDuplicates,
    deletedCrossServerRows,
    mirrorResults,
    applyBackupFile,
    dubberIssues: dubberIssues.slice(0, 60),
    crossDubberCollisions: crossDubberCollisions.slice(0, 25),
    linkMismatches: linkMismatches.slice(0, 500),
    deadLinks: deadLinks.slice(0, 500),
    linksRecoveredFromSources: recovery.recovered,
    linksNulledNoReplacement: recovery.nulled,
    recoveryAttempted: recovery.attempted,
    trailingAStripped: trailingAStripped,
    recoveredTitles: recovery.recoveredTitles.slice(0, 100),
    stillMissingTitles: recovery.stillMissingTitles.slice(0, 100),
  };
  fs.writeFileSync(REPORT_OUT, JSON.stringify(report, null, 2));
  /* Console output: ONLY the requested counters (full detail in the file). */
  console.log(
    JSON.stringify(
      {
        unmarkedPartAPaired: report.unmarkedPartAPaired,
        omdbVerifiedSeries: report.omdbVerifiedSeries,
        omdbVerifiedMovies: report.omdbVerifiedMovies,
        existingServerMovies: report.existingServerMovies,
        existingServerSeries: report.existingServerSeries,
        moviesToUpdate: report.moviesToUpdate,
        moviesToInsert: report.moviesToInsert,
        serverMovieDuplicatesToDelete: report.serverMovieDuplicatesToDelete,
        seriesToUpdate: report.seriesToUpdate,
        seriesToInsert: report.seriesToInsert,
        serverSeriesDuplicatesToDelete: report.serverSeriesDuplicatesToDelete,
        pushedMovies: report.pushedMovies,
        pushedSeries: report.pushedSeries,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
