/* Deep catalog audit for data/catalog-fallback.json.
   1. Proves OMDb connectivity. 2. Strips embedded years/dubber tags from
   titles (no network). 3. For rows missing poster/year, cross-checks OMDb
   (1,000/day budget, cached, 120ms polite delay) with Wikidata fallback.
   High-confidence matches only: typo fixes preserve Part/season suffixes,
   posters reject N/A. 4. Re-slugs, re-dedupes (slug,dubber), saves minified.
   Checkpoints to /tmp so re-runs resume. */

import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const OMDB_KEY = process.env.OMDB_API_KEY || '919b6872';
const FILE = 'data/catalog-fallback.json';
const CACHE_FILE = '/tmp/deep-audit-cache.json';
const STATE_FILE = '/tmp/deep-audit-state.json';
const OMDB_BUDGET = 800;

/* ---------- helpers ---------- */
const norm = s => String(s || '').toLowerCase().normalize('NFC').replace(/[^a-z0-9]+/g, ' ').trim();
const slugify = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function tokens(s) { return norm(s).split(' ').filter(Boolean); }
function similarity(a, b) {
  const A = new Set(tokens(a)), B = new Set(tokens(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / Math.max(A.size, B.size);
}

const SUFFIX_RE = /(\s*\((?:part\s+)?[a-c0-9]+\)|\s*\bpart\s+[a-c0-9]+|\s+s\d+[- ]?ep\d+|\s+season\s+\d+|\s+episode\s+\d+|\s+ep\d+|\s+\d+[a-c])\s*$/i;
function splitSuffix(title) {
  const m = String(title || '').match(SUFFIX_RE);
  return { base: m ? title.slice(0, m.index) : title, suffix: m ? m[0] : '' };
}

function decode(s) {
  return String(s == null ? '' : s)
    .replace(/&#(\d{2,5});/g, (_, n) => { try { return String.fromCodePoint(parseInt(n, 10)); } catch (e) { return ' '; } })
    .replace(/&#x([0-9a-fA-F]{2,5});/g, (_, n) => { try { return String.fromCodePoint(parseInt(n, 16)); } catch (e) { return ' '; } })
    .replace(/&#0?38;|&amp;/g, '&').replace(/&#0?39;|&#8217;|&rsquo;|&#x27;|'/g, "'")
    .replace(/&quot;|&ldquo;|&rdquo;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').trim();
}

/* ---------- load ---------- */
const before = statSync(FILE).size;
const payload = JSON.parse(readFileSync(FILE, 'utf8'));
const all = [...payload.movies, ...payload.series];

/* ---------- OMDb live test ---------- */
let omdbLive = false;
try {
  const r = await fetch('https://www.omdbapi.com/?i=tt3896198&apikey=' + OMDB_KEY, { signal: AbortSignal.timeout(10000) });
  const j = await r.json().catch(() => ({}));
  omdbLive = j.Response === 'True';
  console.log('OMDb live test: HTTP', r.status, '| Response:', j.Response, '|', j.Title ? 'title=' + j.Title : 'error=' + (j.Error || '?'));
} catch (e) { console.log('OMDb live test: FAILED |', e.message); }

/* ---------- pass 1: strip embedded years + dubber tags (offline) ---------- */
const DUBBER_NAMES = [...new Set(all.map(r => String(r.dubber || '').trim()).filter(d => d.length >= 3))];
const DUBBER_RE = new RegExp('(?:\\[|\\(|\\b)(?:agasobanuye\\s+by\\s+|by\\s+|dub\\s+by\\s+)(' + DUBBER_NAMES.map(d => d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')).join('|') + ')(?:\\]|\\)|(?=\\s|$))', 'i');
const BARE_DUBBER_RE = new RegExp('[-–:|]+\\s*(' + DUBBER_NAMES.map(d => d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')).join('|') + ')\\s*(?:agasobanuye|dubbed)?\\s*$', 'i');

let yearsStripped = 0, dubbersStripped = 0, titlesTidied = 0;

for (const r of all) {
  let t = decode(r.title).replace(/\s+/g, ' ').trim();
  const orig = t;

  const dubberM = t.match(DUBBER_RE) || t.match(BARE_DUBBER_RE);
  if (dubberM) {
    const found = DUBBER_NAMES.find(d => d.toLowerCase() === norm(dubberM[1]));
    if (!r.dubber && found) r.dubber = found;
    t = t.replace(dubberM[0], ' ');
  }
  if (/\[?dubbed\]?|agasobanuye/i.test(t)) t = t.replace(/\[?dubbed\]?/ig, ' ').replace(/\bagasobanuye\b/ig, ' ');

  const yearM = t.match(/\((\d{4})\)/) || t.match(/\[(\d{4})\]/) || t.match(/[-–:|]\s*((?:19|20)\d{2})\s*$/) || t.match(/\b((?:19|20)\d{2})\s*$/);
  if (yearM) {
    const y = parseInt(yearM[1], 10);
    const cur = parseInt(r.year, 10);
    if (!(cur >= 1950 && cur <= 2027) && y >= 1950 && y <= 2027) r.year = y;
    t = t.replace(yearM[0], ' ');
    yearsStripped++;
  }

  t = t.replace(/\(\s*\)|\[\s*\]/g, ' ').replace(/\s*[-–|]\s*$/g, '').replace(/\s{2,}/g, ' ').replace(/[\s,;:.]+$/g, '').trim();
  if (t && t !== orig) { r.title = t; titlesTidied++; }
}
console.log('titles tidied (dubber tags, years, junk stripped):', titlesTidied, '| years extracted:', yearsStripped);

/* ---------- pass 2: OMDb/Wikidata backfill ---------- */
const cache = existsSync(CACHE_FILE) ? JSON.parse(readFileSync(CACHE_FILE, 'utf8')) : {};
const state = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, 'utf8')) : { done: {} };
let omdbCalls = 0, omdbExhausted = false;

async function omdbTitle(title, year) {
  if (!omdbLive || omdbExhausted) return null;
  const key = norm(title) + (year ? '|' + year : '');
  if (cache[key] !== undefined) return cache[key];
  if (omdbCalls >= OMDB_BUDGET) { omdbExhausted = true; return null; }
  omdbCalls++;
  const u = 'https://www.omdbapi.com/?t=' + encodeURIComponent(title) + (year ? '&y=' + year : '') + '&apikey=' + OMDB_KEY;
  let out = null;
  try {
    const r = await fetch(u, { signal: AbortSignal.timeout(9000) });
    const j = await r.json().catch(() => ({}));
    if (j.Response === 'True') out = { title: j.Title, year: parseInt(j.Year, 10) || null, poster: j.Poster && j.Poster !== 'N/A' && j.Poster.startsWith('http') ? j.Poster : '', genre: j.Genre && j.Genre !== 'N/A' ? j.Genre.split(',')[0].trim() : '', country: j.Country && j.Country !== 'N/A' ? j.Country.split(',')[0].trim() : '' };
    else if (/limit/i.test(String(j.Error))) omdbExhausted = true;
  } catch (e) {}
  cache[key] = out;
  await sleep(120);
  return out;
}

async function wikidata(title) {
  const key = 'wd:' + norm(title);
  if (cache[key] !== undefined) return cache[key];
  let out = null;
  try {
    const s = await fetch('https://www.wikidata.org/w/api.php?action=wbsearchentities&search=' + encodeURIComponent(title) + '&language=en&format=json&limit=1&origin=*', { signal: AbortSignal.timeout(9000) });
    const sj = await s.json();
    const hit = sj.search && sj.search[0];
    if (hit) {
      const d = await fetch('https://www.wikidata.org/w/api.php?action=wbgetentities&ids=' + hit.id + '&props=claims&languages=en&format=json&origin=*', { signal: AbortSignal.timeout(9000) });
      const dj = await d.json();
      const claims = dj.entities && dj.entities[hit.id] && dj.entities[hit.id].claims || {};
      const yClaim = claims.P577 && claims.P577[0] && claims.P577[0].mainsnak && claims.P577[0].mainsnak.datavalue && claims.P577[0].mainsnak.datavalue.value;
      const year = yClaim && yClaim.time ? parseInt(String(yClaim.time).slice(1, 5), 10) : null;
      if (year >= 1950 && year <= 2027) out = { year, title: hit.label || title };
    }
  } catch (e) {}
  cache[key] = out;
  await sleep(120);
  return out;
}

const candidates = all
  .filter(r => !state.done[r.slug + '|' + norm(r.title)])
  .filter(r => !r.img || !(parseInt(r.year, 10) >= 1950))
  .sort((a, b) => ((b.downloadUrl || (b.episodes || []).length ? 1 : 0) - (a.downloadUrl || (a.episodes || []).length ? 1 : 0)) || ((b.desc ? 1 : 0) - (a.desc ? 1 : 0)));

console.log('backfill candidates:', candidates.length, '(missing poster or year)');
let fixedPosters = 0, fixedYears = 0, fixedTitles = 0, fixedGenre = 0, checked = 0;

for (const r of candidates) {
  const key = r.slug + '|' + norm(r.title);
  if (omdbExhausted && !omdbLive) break;
  checked++;
  const { base, suffix } = splitSuffix(r.title);
  const omdb = await omdbTitle(base, parseInt(r.year, 10) || null);

  if (omdb && similarity(base, omdb.title) >= 0.5) {
    if (!r.img && omdb.poster) { r.img = omdb.poster; fixedPosters++; }
    if (!(parseInt(r.year, 10) >= 1950) && omdb.year) { r.year = omdb.year; fixedYears++; }
    if (!r.genre && omdb.genre) { r.genre = omdb.genre; r.genres = [omdb.genre]; fixedGenre++; }
    if (!r.country && omdb.country) r.country = omdb.country;
    if (similarity(base, omdb.title) < 0.93 && norm(omdb.title) !== norm(base)) {
      r.title = omdb.title + (suffix || '');
      fixedTitles++;
    }
  } else if (!(parseInt(r.year, 10) >= 1950)) {
    const wd = await wikidata(base);
    if (wd && similarity(base, wd.title) >= 0.5) { r.year = wd.year; fixedYears++; }
  }
  state.done[key] = 1;
  if (checked % 50 === 0) {
    writeFileSync(CACHE_FILE, JSON.stringify(cache));
    writeFileSync(STATE_FILE, JSON.stringify(state));
    console.log('  progress', checked, '/', candidates.length, '| posters+' + fixedPosters, 'years+' + fixedYears, 'titles+' + fixedTitles, '| omdb calls', omdbCalls, omdbExhausted ? '(budget reached)' : '');
  }
  if (omdbExhausted && !omdbLive) break;
}

writeFileSync(CACHE_FILE, JSON.stringify(cache));
writeFileSync(STATE_FILE, JSON.stringify(state));
console.log('backfill done: checked', checked, '| posters backfilled', fixedPosters, '| years backfilled', fixedYears, '| typos corrected', fixedTitles, '| genres filled', fixedGenre, '| OMDb calls used', omdbCalls, omdbExhausted ? '(BUDGET REACHED - rerun to continue)' : '');

/* ---------- pass 3: re-slug + dedupe ---------- */
for (const r of all) if (r.title) r.slug = slugify(r.title);

function richScore(r) {
  return (r.downloadUrl ? 2 : 0) + (r.watchUrl ? 2 : 0) + (Array.isArray(r.episodes) ? Math.min(r.episodes.length, 5) : 0) + (r.img ? 1 : 0) + (r.desc ? 1 : 0) + (r.trailer ? 1 : 0) + (r.id ? 1 : 0);
}

function dedupe(list) {
  const byKey = new Map();
  const out = [];
  for (const r of list) {
    const key = r.slug + '|' + String(r.dubber || '').toLowerCase();
    const prev = byKey.get(key);
    if (!prev) { byKey.set(key, r); out.push(r); continue; }
    const keep = richScore(r) >= richScore(prev) ? r : prev;
    const lose = keep === r ? prev : r;
    for (const k of Object.keys(lose)) {
      if (keep[k] === undefined || keep[k] === null || keep[k] === '' || (Array.isArray(keep[k]) && !keep[k].length)) keep[k] = lose[k];
    }
    if (Array.isArray(lose.episodes) && Array.isArray(keep.episodes)) {
      const have = new Set(keep.episodes.map(e => String(e.num || e.title || e.url)));
      for (const e of lose.episodes) if (!have.has(String(e.num || e.title || e.url))) keep.episodes.push(e);
    }
    byKey.set(key, keep);
  }
  return out;
}

const postDedupe = all.length;
payload.movies = dedupe(payload.movies);
payload.series = dedupe(payload.series);

const dubberIndex = new Map();
for (const r of [...payload.movies, ...payload.series]) if (r.dubber) dubberIndex.set(r.dubber, (dubberIndex.get(r.dubber) || 0) + 1);
payload.totalMovies = payload.movies.length;
payload.totalSeries = payload.series.length;
payload.interpreters = [...dubberIndex.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
payload.generatedAt = new Date().toISOString();

writeFileSync(FILE, JSON.stringify(payload));
const after = statSync(FILE).size;
console.log('---------------- RESULT ----------------');
console.log('rows before/after dedupe:', postDedupe, '->', payload.movies.length + payload.series.length);
console.log('movies:', payload.movies.length, '| series:', payload.series.length, '| interpreters:', payload.interpreters.length);
console.log('file size:', (after / 1048576).toFixed(2), 'MB (was', (before / 1048576).toFixed(2) + ' MB)');
