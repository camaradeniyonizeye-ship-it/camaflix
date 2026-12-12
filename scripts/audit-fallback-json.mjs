/* Full audit + optimization of data/catalog-fallback.json.
   Phase A: quality metrics (entities, missing fields, dupes, dubber variants).
   Phase B: clean - decode entities, canonicalize dubbers, collapse prefix
   variants, dedupe by (slug, dubber), strip empty keys, compact episode key
   aliases. Phase C: write minified, rebuild interpreters index, print report. */

import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const hygiene = require('../lib/db-hygiene.js');

const FILE = 'data/catalog-fallback.json';
const bytesOf = () => statSync(FILE).size;
const mb = b => (b / 1048576).toFixed(2) + ' MB';

function decode(s) {
  return String(s == null ? '' : s)
    .replace(/&#0?38;|&amp;/g, '&').replace(/&#0?39;|&#8217;|&rsquo;|&#x27;|'/g, "'")
    .replace(/&quot;|&ldquo;|&rdquo;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/&#038;/g, '&').trim();
}

function normTitle(s) {
  return String(s || '').toLowerCase().normalize('NFC').replace(/[^a-z0-9]+/g, ' ').trim();
}

function slugify(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function hasPlayable(r) {
  if (r.downloadUrl || r.watchUrl || r.telegramUrl) return true;
  return Array.isArray(r.episodes) && r.episodes.some(e => e && (e.url || e.dl || e.watchUrl));
}

/* ---------- Phase A: audit ---------- */
const before = bytesOf();
const payload = JSON.parse(readFileSync(FILE, 'utf8'));
const movies = payload.movies || [];
const series = payload.series || [];
const all = [...movies, ...series];

let entityRows = 0, missingSlug = 0, missingPoster = 0, missingPlayable = 0, junkRows = 0;
const dubberCount = new Map();

for (const r of all) {
  if (/&#0?38;|&amp;|&#0?39;|&#8217;|&quot;/.test(String(r.title) + String(r.desc) + String(r.dubber))) entityRows++;
  if (!r.slug) missingSlug++;
  if (!r.img) missingPoster++;
  if (!hasPlayable(r)) missingPlayable++;
  const junk = !hasPlayable(r) && !r.img && !r.desc;
  if (junk) junkRows++;
  const d = String(r.dubber || '').trim();
  if (d) dubberCount.set(d, (dubberCount.get(d) || 0) + 1);
}

const seen = new Map();
let dupPairs = 0;
for (const r of all) {
  const key = slugify(r.title) + '|' + String(r.dubber || '').trim().toLowerCase();
  seen.set(key, (seen.get(key) || 0) + 1);
}
for (const n of seen.values()) if (n > 1) dupPairs += n - 1;

const names = [...dubberCount.keys()];
let prefixVariants = 0;
const prefixMap = new Map();
for (const a of names) {
  if (a.length < 3) continue;
  for (const b of names) {
    if (a !== b && b.length > a.length && b.toLowerCase().startsWith(a.toLowerCase())) {
      prefixMap.set(a, b);
      prefixVariants++;
      break;
    }
  }
}

console.log('================ FALLBACK JSON AUDIT ================');
console.log('movies'.padEnd(28), movies.length);
console.log('series'.padEnd(28), series.length);
console.log('interpreters (indexed)'.padEnd(28), Array.isArray(payload.interpreters) ? payload.interpreters.length : 0);
console.log('distinct dubbers'.padEnd(28), dubberCount.size);
console.log('file size'.padEnd(28), mb(before));
console.log('rows with HTML entities'.padEnd(28), entityRows);
console.log('rows missing slug'.padEnd(28), missingSlug);
console.log('rows missing poster'.padEnd(28), missingPoster);
console.log('rows with no playable URL'.padEnd(28), missingPlayable);
console.log('junk rows (no link+poster+desc)'.padEnd(28), junkRows);
console.log('duplicate (slug,dubber) rows'.padEnd(28), dupPairs);
console.log('dubber prefix variants'.padEnd(28), prefixVariants);
if (prefixVariants) for (const [a, b] of [...prefixMap].slice(0, 12)) console.log('   ', JSON.stringify(a), '->', JSON.stringify(b));

/* ---------- Phase B: clean ---------- */
function canonDubber(d) {
  let out = String(d || '').trim();
  try {
    const c = hygiene.canonicalizeDubber ? hygiene.canonicalizeDubber(out) : out;
    if (typeof c === 'string' && c.trim()) out = c.trim();
  } catch (e) {}
  const upper = prefixMap.get(out);
  if (upper) out = upper;
  return out;
}

function cleanEpisode(e) {
  if (!e || typeof e !== 'object') return null;
  const n = {};
  const url = e.url || e.videoUrl || e.streamingLink || '';
  const dl = e.dl || e.downloadUrl || e.downloadLink || '';
  for (const k of ['num', 'season', 'episode', 'part', 'title']) {
    if (e[k] !== undefined && e[k] !== null && e[k] !== '') n[k] = e[k];
  }
  if (url) n.url = String(url);
  if (dl && dl !== url) n.dl = String(dl);
  if (e.watchUrl && e.watchUrl !== url && e.watchUrl !== dl) n.watchUrl = String(e.watchUrl);
  /* added_at only powers the "new episode" badge (02-cards) - keep it for
     recent episodes, drop it for older ones to save ~25 bytes x thousands. */
  if (e.added_at) {
    const ts = Date.parse(e.added_at);
    if (ts && Date.now() - ts < 90 * 86400000) n.added_at = e.added_at;
  }
  return Object.keys(n).length ? n : null;
}

function richScore(r) {
  return (r.downloadUrl ? 2 : 0) + (r.watchUrl ? 2 : 0) + (Array.isArray(r.episodes) ? Math.min(r.episodes.length, 5) : 0) + (r.img ? 1 : 0) + (r.desc ? 1 : 0) + (r.trailer ? 1 : 0) + (r.id ? 1 : 0);
}

const cleaned = { movies: [], series: [] };
const mergedBy = new Map();

function cleanList(list, outKey) {
  const byKey = new Map();
  for (const r of list) {
    const title = decode(r.title).replace(/\s+/g, ' ').trim();
    if (!title) continue;
    const dubber = canonDubber(decode(r.dubber));
    const row = { ...r, title, dubber };
    if (row.desc) row.desc = decode(row.desc).replace(/\s+/g, ' ').trim();
    if (!row.slug) row.slug = slugify(title);
    if (row.year !== undefined && row.year !== null && row.year !== '') {
      const y = parseInt(row.year, 10);
      if (!(y >= 1950 && y <= 2027)) row.year = null;
      else row.year = y;
    } else row.year = null;
    if (row.year === null) delete row.year;
    if (Array.isArray(row.episodes)) {
      const eps = row.episodes.map(cleanEpisode).filter(Boolean);
      const uniq = new Map();
      for (const e of eps) uniq.set(String(e.num || e.part || e.title || e.url || Math.random()), e);
      row.episodes = [...uniq.values()];
      if (!row.episodes.length) delete row.episodes;
    }
    if (row.img) row.img = decode(row.img);
    if (row.trailer) row.trailer = decode(row.trailer);

    const key = row.slug + '|' + row.dubber.toLowerCase();
    const prev = byKey.get(key);
    if (!prev) byKey.set(key, row);
    else {
      const keep = richScore(row) >= richScore(prev) ? row : prev;
      const lose = keep === row ? prev : row;
      for (const k of Object.keys(lose)) {
        if (keep[k] === undefined || keep[k] === null || keep[k] === '' || (Array.isArray(keep[k]) && !keep[k].length)) keep[k] = lose[k];
      }
      if (Array.isArray(lose.episodes) && Array.isArray(keep.episodes)) {
        const have = new Set(keep.episodes.map(e => String(e.num || e.title || e.url)));
        for (const e of lose.episodes) if (!have.has(String(e.num || e.title || e.url))) keep.episodes.push(e);
      }
      byKey.set(key, keep);
      mergedBy.set(key, (mergedBy.get(key) || 0) + 1);
    }
  }
  cleaned[outKey] = [...byKey.values()];
}

cleanList(movies, 'movies');
cleanList(series, 'series');

/* strip empty keys on every row */
function prune(obj) {
  for (const k of Object.keys(obj)) {
    const v = obj[k];
    if (v === null || v === '' || v === undefined || (Array.isArray(v) && !v.length)) delete obj[k];
    else if (v && typeof v === 'object' && !Array.isArray(v)) prune(v);
  }
  return obj;
}

function cleanUrl(u) {
  let s = decode(u);
  return s.replace(/ /g, '%20').replace(/'/g, '%27');
}

/* deep pass: every string field decoded; URL fields re-encoded URL-safe */
function deepDecode(node) {
  if (typeof node === 'string') return /^https?:\/\//i.test(node) ? cleanUrl(node) : decode(node);
  if (Array.isArray(node)) return node.map(deepDecode);
  if (node && typeof node === 'object') {
    for (const k of Object.keys(node)) node[k] = deepDecode(node[k]);
    return node;
  }
  return node;
}

const dubberIndex = new Map();
for (const r of [...cleaned.movies, ...cleaned.series]) {
  deepDecode(r);
  prune(r);
  if (r.dubber) dubberIndex.set(r.dubber, (dubberIndex.get(r.dubber) || 0) + 1);
}

/* ---------- Phase C: write minified + report ---------- */
payload.movies = cleaned.movies.sort((a, b) => (b.year || 0) - (a.year || 0));
payload.series = cleaned.series.sort((a, b) => (b.year || 0) - (a.year || 0));
payload.totalMovies = payload.movies.length;
payload.totalSeries = payload.series.length;
payload.interpreters = [...dubberIndex.entries()]
  .map(([name, count]) => ({ name, count }))
  .sort((a, b) => b.count - a.count);
payload.generatedAt = new Date().toISOString();

writeFileSync(FILE, JSON.stringify(payload));
const after = bytesOf();

console.log('---------------- AFTER OPTIMIZATION ----------------');
console.log('movies'.padEnd(28), payload.movies.length, '(merged', movies.length - payload.movies.length + ')');
console.log('series'.padEnd(28), payload.series.length, '(merged', series.length - payload.series.length + ')');
console.log('interpreters (rebuilt)'.padEnd(28), payload.interpreters.length);
console.log('file size'.padEnd(28), mb(after), '(was', mb(before) + ', saved', (100 - after / before * 100).toFixed(1) + '%)');
console.log('====================================================');
