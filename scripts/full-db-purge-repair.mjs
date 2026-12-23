/* Full DB purge & repair for Camaflix — standalone Node script, zero serverless functions.
   Backup -> purge scraper junk / empty rows -> fix doubled & wrong dubbers ->
   clean titles -> dedupe (keep working links) -> junk poster detection +
   TMDB/OMDb metadata repair -> link health audit -> title-vs-link mismatch
   audit -> clean batch CSV exports.

   Usage:
     node scripts/full-db-purge-repair.mjs --dry-run   (default: writes nothing to DB)
     node scripts/full-db-purge-repair.mjs --apply     (writes only to Server 1 movies
                                                        and Server 2 series, zero dual-writes)
   Optional env: TMDB_API_KEY, OMDB_API_KEY (metadata re-fetch), --skip-health
   to skip HTTP checks when offline. */

import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

if (typeof fetch !== 'function') {
  console.error('This script needs Node 18+ (built-in fetch). Your Node is ' + process.version);
  process.exit(1);
}

const APPLY = process.argv.includes('--apply');
const SKIP_HEALTH = process.argv.includes('--skip-health');
const MODE = APPLY ? 'APPLY' : 'DRY-RUN';
const BACKUPS_DIR = 'backups';
const EXPORTS_DIR = 'exports';
const BATCH_SIZE = 1000;

function loadEnvFile(file) {
  if (!existsSync(file)) return;
  for (const rawLine of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^export\s+/, '');
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (!(key in process.env)) process.env[key] = val;
  }
}
loadEnvFile('.env');
loadEnvFile('.env.local');

function firstOf(row, keys) {
  for (const k of keys) {
    const v = row[k];
    if (v !== undefined && v !== null && String(v).trim() !== '') return v;
  }
  return '';
}
function flatten(v) {
  if (v === undefined || v === null) return '';
  if (Array.isArray(v)) return v.map(flatten).filter(Boolean).join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
function csvCell(v) {
  let s = flatten(v).replace(/\r\n?|\n+/g, ' ').trim();
  if (s.includes('"')) s = s.replace(/"/g, '""');
  if (s.includes('"') || s.includes(',') || s.includes(';')) s = '"' + s + '"';
  return s;
}
function writeCsv(file, headers, rows) {
  const bom = '\uFEFF';
  const body = [headers.join(','), ...rows.map(r => headers.map(h => csvCell(r[h])).join(','))].join('\n');
  writeFileSync(file, bom + body + '\n');
}

/* ---------------- 1. Mandatory backup ---------------- */

async function fetchAllRows(base, key, table) {
  const all = [];
  const pageSize = 1000;
  for (let from = 0; from < 200000; from += pageSize) {
    const url = `${base}/rest/v1/${table}?select=*&order=id.asc&offset=${from}&limit=${pageSize}`;
    const r = await fetch(url, {
      headers: { apikey: key, Authorization: 'Bearer ' + key },
      signal: AbortSignal.timeout(30000)
    });
    if (!r.ok) throw new Error(`${table} HTTP ${r.status} ${r.statusText}`);
    const rows = await r.json();
    if (!Array.isArray(rows)) throw new Error(`${table}: unexpected response`);
    all.push(...rows);
    process.stdout.write(`  ${table}: ${all.length} rows fetched\r`);
    if (rows.length < pageSize) break;
  }
  process.stdout.write('\n');
  return all;
}

function pickNode(envUrl, ...envKeys) {
  const url = process.env[envUrl];
  const key = envKeys.map(k => process.env[k]).find(Boolean);
  if (url && key) return { url: url.replace(/\/+$/, ''), key };
  return null;
}

const server1 = pickNode('SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY');
const server2 = pickNode('SUPABASE_2_URL', 'SUPABASE_2_SERVICE_ROLE_KEY', 'SUPABASE_2_ANON_KEY');

if (!server1 || !server2) {
  console.error('ABORT: missing Supabase credentials. Need SUPABASE_URL(+key) for Server 1 movies and SUPABASE_2_URL(+key) for Server 2 series.');
  process.exit(1);
}

mkdirSync(BACKUPS_DIR, { recursive: true });
mkdirSync(EXPORTS_DIR, { recursive: true });

const ts = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
const backupFile = join(BACKUPS_DIR, `full-backup-${ts}.json`);

console.log(`\n=== CAMAFLIX FULL DB PURGE & REPAIR — ${MODE} ===`);
console.log('Step 1/7: backing up Server 1 (movies) + Server 2 (series)...');

let rawMovies, rawSeries;
try {
  [rawMovies, rawSeries] = await Promise.all([
    fetchAllRows(server1.url, server1.key, 'movies'),
    fetchAllRows(server2.url, server2.key, 'series')
  ]);
} catch (e) {
  console.error('ABORT: backup fetch failed:', e.message);
  process.exit(1);
}
if (!rawMovies.length || !rawSeries.length) {
  console.error(`ABORT: backup is empty (movies=${rawMovies.length}, series=${rawSeries.length}). Nothing will be modified.`);
  process.exit(1);
}
writeFileSync(backupFile, JSON.stringify({
  created_at: new Date().toISOString(),
  mode: MODE,
  server1: { url: server1.url, table: 'movies', rows: rawMovies.length },
  server2: { url: server2.url, table: 'series', rows: rawSeries.length },
  movies: rawMovies,
  series: rawSeries
}));
console.log(`Backup saved: ${backupFile} (movies=${rawMovies.length}, series=${rawSeries.length}, ${(statSync(backupFile).size / 1048576).toFixed(1)} MB)`);

/* ---------------- Field mapping (primaries use camelCase) ---------------- */

function mapRow(row, { table }) {
  return {
    id: firstOf(row, ['id', 'movie_id']),
    table,
    type: table === 'series' ? 'series' : 'movie',
    title: String(firstOf(row, ['title', 'name'])),
    original_title: String(firstOf(row, ['original_title', 'orig_title', 'originalTitle'])),
    year: String(firstOf(row, ['year', 'release_year', 'releaseYear'])),
    country: String(firstOf(row, ['country', 'countries'])),
    genre: String(firstOf(row, ['genre', 'genres', 'category'])),
    dubber: String(firstOf(row, ['dubber', 'interpreter', 'interpreter_name', 'umasobanuzi'])),
    season: String(firstOf(row, ['season', 'season_number'])),
    episode: String(firstOf(row, ['episode', 'episode_number', 'part'])),
    episodes: String(firstOf(row, ['episodes'])),
    description: String(firstOf(row, ['description', 'desc', 'plot', 'synopsis', 'overview'])),
    poster_url: String(firstOf(row, ['poster_url', 'poster', 'img', 'image', 'thumbnail', 'poster_path'])),
    backdrop_url: String(firstOf(row, ['backdrop_url', 'backdrop', 'backdrop_path'])),
    trailer_url: String(firstOf(row, ['trailer_url', 'trailer', 'trailerUrl', 'youtube'])),
    video_url: String(firstOf(row, ['video_url', 'watchUrl', 'watch_url', 'stream_url', 'link', 'url'])),
    mirror_url: String(firstOf(row, ['mirror_url', 'mirrorUrl', 'mirror', 'downloadOverride'])),
    download_url: String(firstOf(row, ['download_url', 'downloadUrl', 'download'])),
    is_vip: String(firstOf(row, ['vip_url', 'vipUrl', 'vip', 'is_vip'])),
    created_at: String(firstOf(row, ['created_at', 'createdAt'])),
    updated_at: String(firstOf(row, ['updated_at', 'updatedAt'])),
    _raw: row
  };
}
const movies = rawMovies.map(r => mapRow(r, { table: 'movies' }));
const series = rawSeries.map(r => mapRow(r, { table: 'series' }));

/* Corrupted episodes columns: an importer ran String() over object arrays,
   leaving literal "[object Object],[object Object],..." — unusable episode
   data. Clear it (in apply) so those rows are judged on their real links. */
const corruptedEpisodesRows = [];
let corruptedEpisodes = 0;
for (const r of [...movies, ...series]) {
  if (r.episodes && r.episodes.includes('[object Object]')) {
    corruptedEpisodes++;
    corruptedEpisodesRows.push({ table: r.table, id: r.id, title: r.title, type: r.type, dubber: r.dubber, episodes_before: r.episodes.slice(0, 120) });
    r.episodes = '';
  }
}

/* ---------------- 2. Purge scraper junk & empty rows ---------------- */

const JUNK_TITLE_PATTERNS = [
  /^home$/i, /^login$/i, /^register$/i, /^whatsapp/i, /^telegram/i, /^contact us$/i,
  /^privacy policy$/i, /^terms/i, /^page \d*/i, /^category/i, /^latest movies$/i,
  /^watch online$/i, /^download mp4$/i, /^click here$/i, /^adsterra/i, /^monetag/i
];
function isJunkTitle(title) {
  const t = title.trim();
  if (t.length < 2) return true;
  if (/^\d+$/.test(t)) return true;
  return JUNK_TITLE_PATTERNS.some(p => p.test(t));
}
function hasAnyLink(r) {
  return Boolean(r.video_url || r.mirror_url || r.download_url);
}

const junkRows = [];
const emptyRows = [];
const kept = [];
for (const r of [...movies, ...series]) {
  if (isJunkTitle(r.title)) { junkRows.push(r); continue; }
  if (!hasAnyLink(r)) { emptyRows.push({ ...r, reason: 'no video/mirror/download link (nothing to show)' }); continue; }
  kept.push(r);
}
const moviesKept = kept.filter(r => r.table === 'movies');
const seriesKept = kept.filter(r => r.table === 'series');

/* ---------------- 3. Dubber repair ---------------- */

const CANONICAL_DUBBERS = [
  'Rocky Kimomo', 'Junior Giti', 'Sankara', 'Savimbi', 'Gaheza', 'Perfect', 'Caleb',
  'B the Great', 'Dylan', 'Fazzo', 'Pk', 'Senior', 'Yanga', 'Nkuba', 'Hakim',
  'Bruce', 'Kappo', 'Siniya', 'Mungeli', 'Kim', 'Lee Creator', 'VJ TCR'
];
const CANON_MAP = new Map(CANONICAL_DUBBERS.map(n => [n.toLowerCase(), n]));
const ALIAS_MAP = new Map([
  ['rocky kimomo', 'Rocky Kimomo'], ['rocky', 'Rocky Kimomo'], ['kimomo', 'Rocky Kimomo'],
  ['junior giti', 'Junior Giti'], ['junior', 'Junior Giti'], ['giti', 'Junior Giti'],
  ['vj tcr', 'VJ TCR'], ['vj', 'VJ TCR'], ['tcr', 'VJ TCR'],
  ['b the great', 'B the Great'], ['bthe great', 'B the Great'], ['b-the-great', 'B the Great'],
  ['lee creator', 'Lee Creator'], ['lee', 'Lee Creator'],
  ['pk', 'Pk'], ['p.k', 'Pk']
]);
for (const n of CANONICAL_DUBBERS) if (!ALIAS_MAP.has(n.toLowerCase())) ALIAS_MAP.set(n.toLowerCase(), n);

const JUNK_DUBBER_VALUES = new Set(['hd', '1080p', '720p', '480p', 'full movie', 'agasobanuye', 'unknown', 'admin', 'n/a', 'na', 'none', 'null', '', 'camaflix', 'camaflix films']);
const GENRE_WORDS = new Set(['action', 'horror', 'comedy', 'drama', 'romance', 'thriller', 'adventure', 'sci-fi', 'fantasy', 'documentary', 'animation', 'crime', 'mystery', 'family']);

function collapseRepeats(name) {
  let prev = name.trim().replace(/\s+/g, ' ');
  for (let i = 0; i < 5; i++) {
    const next = prev.replace(/^(.+?)\s+\1$/i, '$1');
    if (next === prev) break;
    prev = next;
  }
  return prev;
}
function isJunkDubber(name) {
  const n = name.trim().toLowerCase();
  if (JUNK_DUBBER_VALUES.has(n)) return true;
  if (/^\d{4}$/.test(n)) return true;
  if (GENRE_WORDS.has(n)) return true;
  return false;
}
function fixDubber(r) {
  const orig = r.dubber;
  let d = collapseRepeats(orig);
  const lower = d.toLowerCase().trim();
  if (isJunkDubber(d)) {
    const fromTitle = extractDubberFromText(`${r.title} ${r.description}`);
    d = fromTitle || 'Unknown';
  } else if (CANON_MAP.has(lower)) {
    d = CANON_MAP.get(lower);
  } else if (ALIAS_MAP.has(lower)) {
    d = ALIAS_MAP.get(lower);
  }
  return { fixed: d !== orig, from: orig, to: d };
}
function extractDubberFromText(text) {
  /* Kinyarwanda descriptions credit the interpreter ("yasobanuwe na Sankara").
     Trust a canonical name only when it appears as a standalone word, longest
     first so "Junior Giti" wins over partials. */
  for (const n of [...CANONICAL_DUBBERS].sort((a, b) => b.length - a.length)) {
    if (new RegExp('\\b' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(text)) return n;
  }
  const m = text.match(/(?:yasobanuwe na|yasobanuye na|by|agasobanuye n[yl][ae]?|umasobanuye)\s+([A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+)?)/);
  if (m) {
    const cand = collapseRepeats(m[1]);
    if (!isJunkDubber(cand)) return ALIAS_MAP.get(cand.toLowerCase()) || cand;
  }
  return '';
}
let dubberFixes = 0;
const dubberChangeLog = [];
for (const r of kept) {
  const res = fixDubber(r);
  if (res.fixed) {
    dubberFixes++;
    dubberChangeLog.push({ id: r.id, table: r.table, title: r.title, from: res.from, to: res.to });
    r.dubber = res.to;
  }
}

/* ---------------- 4. Title cleanup + dedupe ---------------- */

function decodeEntities(s) {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(parseInt(n, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
}
function cleanTitle(raw, dubber) {
  let t = decodeEntities(String(raw)).replace(/\s+/g, ' ').trim();
  t = t.replace(/[\(\[\{](19|20)\d{2}[\)\]\}]/g, '').trim();
  t = t.replace(/\b(19|20)\d{2}\b\s*$/,'').trim();
  const dub = (dubber || '').trim();
  if (dub && dub.toLowerCase() !== 'unknown') {
    const esc = dub.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(`\\s*[-–—|]\\s*${esc}\\s*$`, 'i'), '');
  }
  t = t.replace(/\s*[-–—|]\s*agasobanuye.*$/i, '').replace(/\bagasobanuye\b\s*(by.*)?$/i, '').trim();
  t = t.replace(/[\s\-–—|]+$/, '').trim();
  return t;
}
function normalizeTitle(t) {
  return cleanTitle(t, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
let titleCleaned = 0;
for (const r of kept) {
  const cleaned = cleanTitle(r.title, r.dubber);
  if (cleaned && cleaned !== r.title) { titleCleaned++; r.title = cleaned; }
}

/* ---------------- Health checks (shared cache) ---------------- */

const healthCache = new Map();
async function checkUrl(url, { expectVideo = false } = {}) {
  if (!url) return { ok: false, status: 0, kind: 'empty' };
  const cacheKey = url + (expectVideo ? '|v' : '');
  if (healthCache.has(cacheKey)) return healthCache.get(cacheKey);
  let res;
  try {
    const r = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      headers: { Range: 'bytes=0-1' },
      signal: AbortSignal.timeout(6000)
    });
    const ctype = (r.headers.get('content-type') || '').toLowerCase();
    const clen = parseInt(r.headers.get('content-length') || '0', 10) || 0;
    const isHtml = ctype.includes('text/html');
    const finalUrl = r.url || url;
    let dead = [404, 410].includes(r.status) || r.status >= 500;
    if (!dead && /mediafire\.com/i.test(url) && /error|removed|invalid|blocked|denied|notfound/i.test(finalUrl)) dead = true;
    let kind = 'ok';
    if (dead) kind = 'dead';
    else if (isHtml) kind = 'html-page';
    res = { ok: !dead && (!expectVideo || !isHtml), status: r.status, kind, ctype, clen, finalUrl };
  } catch {
    res = { ok: false, status: 0, kind: 'network-error', ctype: '', clen: 0 };
  }
  healthCache.set(cacheKey, res);
  return res;
}
async function pool(items, worker, concurrency = 15) {
  let i = 0;
  const results = new Array(items.length);
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      results[idx] = await worker(items[idx], idx);
    }
  }));
  return results;
}
function isDirectFile(u) {
  return /\.(mp4|mkv|webm|mov|m3u8|avi|mp3|m4a)(\?|$)/i.test(u) || /b-cdn\.net|mediadelivery\.net|cdn-centaurus|od\.lk/i.test(u);
}

/* Embed/player hosts legitimately return text/html on a HEAD probe — a 200
   from them is VALID, not dead. A link is dead only on 404/410/5xx, network /
   DNS failure, anonsharing.com, or a MediaFire error/removed page. */
const EMBED_HOSTS = /agasobanuyenow\.com\/embed|isatafilez\.my|mediafire\.com|drive\.google\.com|bunny|vidhide|streamtape|dood/i;
const DEAD_DOMAINS = /anonsharing\.com/i;

/* Title-vs-link mismatch helpers (used during link evaluation). */
const STOP_TOKENS = new Set(['agasobanuye', 'ubwiza', 'full', 'movie', 'movies', 'hd', 'mp4', 'mkv', 'web', 'dl', 'webdl', 'x264', 'x265', 'hevc', '1080p', '720p', '480p', '360p', 'bluray', 'brrip', 'dvdrip', 'download', 'watch', 'online', 'free', 'the', 'a', 'an', 'of', 'and', 'part', 'season', 'episode', 'ep', 's01', 'e01']);
function filenameTitle(u) {
  try {
    const path = decodeURIComponent(new URL(u).pathname);
    const base = path.split('/').pop().replace(/\.(mp4|mkv|webm|mov|m3u8|avi)$/i, '');
    let s = base.replace(/[\._\-]+/g, ' ').replace(/\s*\b(1080p|720p|480p|360p|WEB[- ]?DL|BluRay|x264|x265|HEVC|Agasobanuye)\b.*/gi, '');
    const dubberWords = CANONICAL_DUBBERS.flatMap(d => d.toLowerCase().split(/\s+/));
    s = s.split(/\s+/).filter(w => w && !dubberWords.includes(w.toLowerCase())).join(' ');
    return s.trim();
  } catch { return ''; }
}
function tokens(s) {
  return new Set(s.toLowerCase().split(/\s+/).filter(w => w.length > 1 && !STOP_TOKENS.has(w)));
}
function similarity(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / Math.min(A.size, B.size);
}
function fileTitleOf(r, field) {
  const key = `_fileTitle_${field}`;
  if (!(key in r)) {
    const u = r[field];
    let ft = '';
    if (u && isDirectFile(u)) {
      ft = filenameTitle(u);
      if (tokens(ft).size < 2) ft = '';
    }
    r[key] = ft;
  }
  return r[key];
}
function isMismatched(r, field) {
  const ft = fileTitleOf(r, field);
  return Boolean(ft) && similarity(ft, r.title) < 0.2;
}
function linkUsable(r, field) {
  const url = r[field];
  if (!url) return { usable: false, why: 'empty' };
  if (DEAD_DOMAINS.test(url)) return { usable: false, why: 'dead-domain (anonsharing.com)' };
  const expectVideo = isDirectFile(url);
  const h = healthCache.get(url + (expectVideo ? '|v' : ''));
  if (h) {
    if (h.kind === 'dead' || h.kind === 'network-error') return { usable: false, why: h.kind };
    if (h.kind === 'html-page') {
      if (EMBED_HOSTS.test(url)) return { usable: h.status === 200, why: h.status === 200 ? 'ok (embed host)' : `embed-http-${h.status}` };
      if (expectVideo) return { usable: false, why: 'html-page on direct-file host' };
      return { usable: true, why: 'html-page (unknown wrapper host, 200)' };
    }
  }
  return { usable: true, why: SKIP_HEALTH ? 'ok (health skipped)' : 'ok' };
}
function rowHasUsableLink(r) {
  return ['video_url', 'mirror_url', 'download_url'].some(f =>
    !r._null_fields?.includes(f) && linkUsable(r, f).usable && !isMismatched(r, f));
}

/* Run health checks: media links + posters (unless skipped). */
const brokenLinks = [];
const mismatches = [];
let badMirrorsNulled = 0;
if (!SKIP_HEALTH) {
  console.log('Step: health-checking media links (HEAD + Range 0-1, concurrency 15, 6s timeout)...');
  const linkTargets = [];
  for (const r of kept) {
    for (const field of ['video_url', 'mirror_url', 'download_url']) {
      if (r[field]) linkTargets.push({ row: r, field });
    }
  }
  let done = 0;
  await pool(linkTargets, async ({ row, field }) => {
    const res = await checkUrl(row[field], { expectVideo: isDirectFile(row[field]) });
    done++;
    if (done % 500 === 0) process.stdout.write(`  links checked: ${done}/${linkTargets.length}\r`);
    const embedOk = res.kind === 'html-page' && EMBED_HOSTS.test(row[field]) && res.status === 200;
    if (!embedOk && (['dead', 'network-error'].includes(res.kind) || (res.kind === 'html-page' && isDirectFile(row[field])))) {
      brokenLinks.push({ table: row.table, id: row.id, title: row.title, field, url: row[field], status: res.status, kind: res.kind, content_type: res.ctype });
    }
  }, 15);
  process.stdout.write(`  links checked: ${done}/${linkTargets.length}\n`);
}

/* Null out wrong mirror_url / download_url (mismatched filename or dead
   domain) WITHOUT deleting the movie — then delete a row only when every
   link column is empty, dead, or mismatched after clearing. */
for (const r of kept) {
  for (const f of ['video_url', 'mirror_url', 'download_url']) {
    if (!r[f] || !isMismatched(r, f)) continue;
    const ft = fileTitleOf(r, f);
    mismatches.push({ table: r.table, id: r.id, db_title: r.title, detected_file_title: ft, video_url: r.video_url, download_url: r.download_url, similarity: similarity(ft, r.title).toFixed(2), field: f });
    if (f !== 'video_url') {
      r._null_fields = r._null_fields || [];
      r._null_fields.push(f);
      badMirrorsNulled++;
      r[f] = '';
    }
  }
  if (!rowHasUsableLink(r)) {
    emptyRows.push({ ...r, reason: 'all links empty/dead/mismatched after clearing bad mirrors' });
  }
}
const emptyIds = new Set(emptyRows.map(r => `${r.table}:${r.id}`));
for (let i = kept.length - 1; i >= 0; i--) {
  if (emptyIds.has(`${kept[i].table}:${kept[i].id}`)) kept.splice(i, 1);
}

if (!SKIP_HEALTH) {
  console.log('Step: health-checking posters (status 200, image/*, >= 5000 bytes)...');
  const posterTargets = [];
  for (const r of kept) {
    if (r.poster_url) posterTargets.push({ row: r, field: 'poster_url' });
    if (r.backdrop_url) posterTargets.push({ row: r, field: 'backdrop_url' });
  }
  const JUNK_POSTER_WORDS = /logo|icon|avatar|placeholder|default|banner|whatsapp|no-image|data:image/i;
  let pdone = 0;
  await pool(posterTargets, async ({ row, field }) => {
    pdone++;
    if (pdone % 500 === 0) process.stdout.write(`  posters checked: ${pdone}/${posterTargets.length}\r`);
    const u = row[field];
    if (JUNK_POSTER_WORDS.test(u)) { row[`_${field}_junk`] = 'junk-keyword'; return; }
    const res = await checkUrl(u);
    if (!res.ok || !res.ctype.startsWith('image/') || (res.clen > 0 && res.clen < 5000)) {
      row[`_${field}_junk`] = `http-${res.kind}-status-${res.status}-ctype-${res.ctype || 'none'}-len-${res.clen}`;
    }
  }, 15);
  process.stdout.write(`  posters checked: ${pdone}/${posterTargets.length}\n`);
}

/* ---------------- 5. TMDB / OMDb metadata repair ---------------- */

const TMDB_KEY = process.env.TMDB_API_KEY || '';
const OMDB_KEY = process.env.OMDB_API_KEY || '919b6872';
let metadataRepaired = 0;
if (!TMDB_KEY && !OMDB_KEY) {
  console.log('Step: TMDB/OMDb re-fetch SKIPPED (no TMDB_API_KEY / OMDB_API_KEY in env).');
} else {
  console.log('Step: re-fetching missing metadata from TMDB/OMDb...');
  const need = kept.filter(r =>
    !r.year || +r.year < 1950 || +r.year > 2026 || !r.genre || !r.country || !r.description ||
    r._poster_url_junk);
  await pool(need, async (r) => {
    try {
      if (TMDB_KEY) {
        const q = encodeURIComponent(r.title);
        const sr = await fetch(`https://api.themoviedb.org/3/search/${r.table === 'series' ? 'tv' : 'movie'}?api_key=${TMDB_KEY}&query=${q}`, { signal: AbortSignal.timeout(8000) });
        if (sr.ok) {
          const data = await sr.json();
          const hit = (data.results || [])[0];
          if (hit) {
            const det = await fetch(`https://api.themoviedb.org/3/${r.table === 'series' ? 'tv' : 'movie'}/${hit.id}?api_key=${TMDB_KEY}`, { signal: AbortSignal.timeout(8000) });
            const d = det.ok ? await det.json() : hit;
            const newYear = (d.release_date || d.first_air_date || '').slice(0, 4);
            if ((!r.year || +r.year < 1950 || +r.year > 2026) && newYear) { r.year = newYear; metadataRepaired++; }
            if (!r.genre && Array.isArray(d.genres) && d.genres.length) { r.genre = d.genres.map(g => g.name).join(', '); metadataRepaired++; }
            if (!r.country && Array.isArray(d.production_countries) && d.production_countries.length) { r.country = d.production_countries.map(c => c.iso_3166_1).join(', '); metadataRepaired++; }
            if (!r.description && d.overview) { r.description = d.overview; metadataRepaired++; }
            if (r._poster_url_junk && d.poster_path) { r.poster_url = `https://image.tmdb.org/t/p/w500${d.poster_path}`; r._poster_url_junk = null; metadataRepaired++; }
            if (d.backdrop_path && (r._backdrop_url_junk || !r.backdrop_url)) { r.backdrop_url = `https://image.tmdb.org/t/p/w780${d.backdrop_path}`; r._backdrop_url_junk = null; }
          }
        }
      }
      if (OMDB_KEY && (!r.year || !r.genre || !r.country || !r.description || r._poster_url_junk)) {
        const or = await fetch(`https://www.omdbapi.com/?apikey=${OMDB_KEY}&t=${encodeURIComponent(r.title)}${r.year ? `&y=${r.year}` : ''}`, { signal: AbortSignal.timeout(8000) });
        if (or.ok) {
          const d = await or.json();
          if (d && d.Response !== 'False') {
            if ((!r.year || +r.year < 1950) && d.Year) { r.year = d.Year; metadataRepaired++; }
            if (!r.genre && d.Genre) { r.genre = d.Genre; metadataRepaired++; }
            if (!r.country && d.Country) { r.country = d.Country; metadataRepaired++; }
            if (!r.description && d.Plot && d.Plot !== 'N/A') { r.description = d.Plot; metadataRepaired++; }
            if (r._poster_url_junk && d.Poster && d.Poster !== 'N/A') { r.poster_url = d.Poster; r._poster_url_junk = null; metadataRepaired++; }
          }
        }
      }
    } catch {}
  }, 10);
}

/* ---------------- 6. Dedupe (keep working links, merge best metadata) ---------------- */

function dedupeKey(r) {
  return `${normalizeTitle(r.title)}|${(r.dubber || 'unknown').toLowerCase()}|${r.season || ''}|${r.episode || ''}`;
}
function mergeScore(r) {
  let s = 0;
  if (r.video_url && !r._null_fields?.includes('video_url') && linkUsable(r, 'video_url').usable && !isMismatched(r, 'video_url')) s += 10;
  if (r.download_url && !r._null_fields?.includes('download_url') && linkUsable(r, 'download_url').usable && !isMismatched(r, 'download_url')) s += 5;
  if (r.mirror_url && !r._null_fields?.includes('mirror_url') && linkUsable(r, 'mirror_url').usable) s += 2;
  if (r.poster_url && !r._poster_url_junk) s += 2;
  if (r.trailer_url) s += 1;
  if (r.description) s += 1;
  if (r.year) s += 1;
  return s;
}
const groups = new Map();
for (const r of kept) {
  const k = dedupeKey(r);
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(r);
}
const survivors = [];
const duplicateMerges = [];
for (const [, grp] of groups) {
  grp.sort((a, b) => mergeScore(b) - mergeScore(a));
  const keep = grp[0];
  for (const dupe of grp.slice(1)) {
    duplicateMerges.push({ table: keep.table, kept_id: keep.id, kept_title: keep.title, merged_id: dupe.id, merged_title: dupe.title, kept_video_url: keep.video_url, merged_video_url: dupe.video_url });
    for (const f of ['original_title', 'poster_url', 'backdrop_url', 'trailer_url', 'description', 'genre', 'country', 'year']) {
      if (!keep[f] && dupe[f]) keep[f] = dupe[f];
    }
    if (keep._poster_url_junk && dupe.poster_url && !dupe._poster_url_junk) { keep.poster_url = dupe.poster_url; keep._poster_url_junk = null; }
  }
  survivors.push(keep);
}

/* Pass 2: placeholder-dubber duplicates. The same movie often exists twice —
   once with a real interpreter (correct links) and once as a TMDB-enriched
   copy stamped CamaFlix/Unknown (wrong links, wrong type). Merge every
   placeholder copy into the best real-dubber row of the same normalized
   title; never delete a real-dubber row here. */
function isPlaceholderDubber(d) {
  const n = String(d || '').trim();
  return !n || n.toLowerCase() === 'unknown' || isJunkDubber(n);
}
const titleGroups = new Map();
for (const r of survivors) {
  const k = normalizeTitle(r.title) + '|' + (r.season || '') + '|' + (r.episode || '');
  if (!titleGroups.has(k)) titleGroups.set(k, []);
  titleGroups.get(k).push(r);
}
const placeholderMerges = [];
for (const [, grp] of titleGroups) {
  const real = grp.filter(r => !isPlaceholderDubber(r.dubber));
  const ph = grp.filter(r => isPlaceholderDubber(r.dubber));
  if (!real.length || !ph.length) continue;
  real.sort((a, b) => mergeScore(b) - mergeScore(a));
  const keep = real[0];
  for (const dupe of ph) {
    placeholderMerges.push({ table: dupe.table, kept_id: keep.id, kept_title: keep.title, kept_dubber: keep.dubber, merged_id: dupe.id, merged_title: dupe.title, merged_dubber: dupe.dubber, merged_table_type: dupe.type, kept_video_url: keep.video_url, merged_video_url: dupe.video_url });
    for (const f of ['poster_url', 'backdrop_url', 'trailer_url', 'description', 'genre', 'country', 'year']) {
      if (!keep[f] && dupe[f]) keep[f] = dupe[f];
    }
  }
}
const phIds = new Set(placeholderMerges.map(m => `${m.table}:${m.merged_id}`));
for (let i = survivors.length - 1; i >= 0; i--) {
  if (phIds.has(`${survivors[i].table}:${survivors[i].id}`)) survivors.splice(i, 1);
}
const survivorsMovies = survivors.filter(r => r.table === 'movies');
const survivorsSeries = survivors.filter(r => r.table === 'series');

/* ---------------- Title-vs-link mismatches are collected during link
   evaluation (see above): bad mirror_url / download_url entries are nulled
   and logged; video_url mismatches are flagged only. ---------------- */

/* ---------------- 7. Outputs ---------------- */

writeCsv(join(EXPORTS_DIR, 'purged-junk-rows.csv'),
  ['table', 'id', 'title', 'dubber', 'video_url', 'download_url', 'reason'],
  junkRows.map(r => ({ table: r.table, id: r.id, title: r.title, dubber: r.dubber, video_url: r.video_url, download_url: r.download_url, reason: 'scraper junk / spam title' })));

writeCsv(join(EXPORTS_DIR, 'purged-empty-and-junk.csv'),
  ['table', 'id', 'title', 'dubber', 'video_url', 'mirror_url', 'download_url', 'reason'],
  emptyRows.map(r => ({ table: r.table, id: r.id, title: r.title, dubber: r.dubber, video_url: r.video_url, mirror_url: r.mirror_url, download_url: r.download_url, reason: r.reason })));

writeCsv(join(EXPORTS_DIR, 'broken-links-audit.csv'),
  ['table', 'id', 'title', 'field', 'url', 'http_status', 'kind', 'content_type'],
  brokenLinks);

writeCsv(join(EXPORTS_DIR, 'mismatched-title-vs-link.csv'),
  ['table', 'id', 'db_title', 'detected_file_title', 'video_url', 'download_url', 'similarity', 'field'],
  mismatches);

writeCsv(join(EXPORTS_DIR, 'dubber-fixes.csv'),
  ['table', 'id', 'title', 'from', 'to'], dubberChangeLog);

writeCsv(join(EXPORTS_DIR, 'placeholder-duplicates-merged.csv'),
  ['table', 'kept_id', 'kept_title', 'kept_dubber', 'merged_id', 'merged_title', 'merged_dubber', 'merged_type', 'kept_video_url', 'merged_video_url'],
  placeholderMerges);

writeCsv(join(EXPORTS_DIR, 'corrupted-episodes.csv'),
  ['table', 'id', 'title', 'type', 'dubber', 'episodes_before'],
  corruptedEpisodesRows);

const CSV_HEADERS = ['source_server', 'table_name', 'id', 'type', 'title', 'original_title', 'year', 'country', 'genre', 'dubber', 'season', 'episode', 'description', 'poster_url', 'backdrop_url', 'trailer_url', 'video_url', 'mirror_url', 'download_url', 'is_vip', 'created_at', 'updated_at'];
function toCsvRow(r) {
  return {
    source_server: r.table === 'movies' ? 'server1' : 'server2', table_name: r.table, id: r.id, type: r.type,
    title: r.title, original_title: r.original_title, year: r.year, country: r.country, genre: r.genre,
    dubber: r.dubber, season: r.season, episode: r.episode, description: r.description,
    poster_url: r.poster_url, backdrop_url: r.backdrop_url, trailer_url: r.trailer_url,
    video_url: r.video_url, mirror_url: r.mirror_url, download_url: r.download_url,
    is_vip: r.is_vip, created_at: r.created_at, updated_at: r.updated_at
  };
}
function writeBatches(prefix, rows) {
  const files = [];
  for (let i = 0, batch = 1; i < rows.length; i += BATCH_SIZE, batch++) {
    const name = join(EXPORTS_DIR, `${prefix}-batch-${String(batch).padStart(2, '0')}.csv`);
    writeCsv(name, CSV_HEADERS, rows.slice(i, i + BATCH_SIZE).map(toCsvRow));
    files.push({ file: name, rows: Math.min(BATCH_SIZE, rows.length - i) });
  }
  return files;
}
const movieBatches = writeBatches('clean-movies', survivorsMovies);
const seriesBatches = writeBatches('clean-series', survivorsSeries);

/* ---------------- 8. Apply (writes only to Server 1 movies / Server 2 series) ---------------- */

let appliedUpdates = 0, appliedDeletes = 0, applyErrors = 0;
if (APPLY) {
  console.log('\nStep: APPLY — writing repairs to Server 1 (movies) and Server 2 (series)...');
  async function rest(method, node, table, qs, body) {
    const r = await fetch(`${node.url}/rest/v1/${table}${qs}`, {
      method,
      headers: { apikey: node.key, Authorization: 'Bearer ' + node.key, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30000)
    });
    if (!r.ok) throw new Error(`${method} ${table} ${qs} -> HTTP ${r.status}`);
    return r;
  }
  const rawKeys = {
    title: ['title', 'name'], dubber: ['dubber', 'interpreter', 'interpreter_name', 'umasobanuzi'],
    year: ['year', 'release_year', 'releaseYear'], country: ['country', 'countries'],
    genre: ['genre', 'genres', 'category'], description: ['description', 'desc', 'plot', 'synopsis', 'overview'],
    poster_url: ['poster_url', 'poster', 'img', 'image', 'thumbnail', 'poster_path'],
    episodes: ['episodes']
  };
  const rowsToPatch = survivors.filter(r =>
    Object.entries(rawKeys).some(([f, keys]) => String(firstOf(r._raw, keys) || '') !== String(r[f] || '')) ||
    typeof r._poster_url_junk === 'string' || r._null_fields?.length
  );
  await pool(rowsToPatch, async (r) => {
    const node = r.table === 'movies' ? server1 : server2;
    const patch = {};
    for (const [f, keys] of Object.entries(rawKeys)) {
      const cur = String(firstOf(r._raw, keys) || '');
      if (cur !== String(r[f] || '')) {
        /* episodes cleared from "[object Object]..." junk must be written as
           JSON null (jsonb/array columns reject an empty string). */
        patch[keys.find(k => k in r._raw) || keys[0]] = (f === 'episodes' && !r[f]) ? null : r[f];
      }
    }
    for (const f of r._null_fields || []) {
      const keys = f === 'mirror_url'
        ? ['mirror_url', 'mirrorUrl', 'mirror', 'downloadOverride']
        : ['download_url', 'downloadUrl', 'download'];
      patch[keys.find(k => k in r._raw) || keys[0]] = null;
    }
    if (typeof r._poster_url_junk === 'string') {
      const pk = rawKeys.poster_url.find(k => k in r._raw) || 'poster_url';
      patch[pk] = r.poster_url || '';
    }
    try {
      await rest('PATCH', node, r.table, `?id=eq.${encodeURIComponent(r.id)}`, patch);
      appliedUpdates++;
    } catch (e) { applyErrors++; console.error('  PATCH failed:', e.message); }
  }, 8);

  const toDelete = [...junkRows, ...emptyRows.filter(r => r.id), ...duplicateMerges.map(m => ({ table: m.table, merged_id: m.merged_id })), ...placeholderMerges.map(m => ({ table: m.table, merged_id: m.merged_id }))];
  await pool(toDelete, async (r) => {
    const node = r.table === 'movies' ? server1 : server2;
    try {
      await rest('DELETE', node, r.table, `?id=eq.${encodeURIComponent(r.merged_id ?? r.id)}`);
      appliedDeletes++;
    } catch (e) { applyErrors++; console.error('  DELETE failed:', e.message); }
  }, 8);
}

/* ---------------- Summary ---------------- */

console.log(`
================= ${MODE} SUMMARY =================
Backup:                     ${backupFile}
Server 1 movies raw:        ${rawMovies.length}
Server 2 series raw:        ${rawSeries.length}

Junk rows flagged:          ${junkRows.length}   (exports/purged-junk-rows.csv)
Rows with no link at all:   ${emptyRows.filter(r => r.reason.startsWith('no video')).length}
Rows all-dead/mismatched after clearing: ${emptyRows.filter(r => !r.reason.startsWith('no video')).length}   (exports/purged-empty-and-junk.csv)
Bad mirror/download links to null:       ${badMirrorsNulled}
Doubled/wrong dubbers fixed:${dubberFixes}   (exports/dubber-fixes.csv)
Placeholder-dubber duplicates merged:    ${placeholderMerges.length}   (exports/placeholder-duplicates-merged.csv)
Corrupted episodes columns cleared:      ${corruptedEpisodes}   (exports/corrupted-episodes.csv)
Titles cleaned:             ${titleCleaned}
Duplicates merged:          ${duplicateMerges.length}   (kept row = best working links)
Metadata rows repaired:     ${metadataRepaired}${TMDB_KEY ? '' : '  (TMDB_API_KEY not set in this sandbox — OMDb fallback used)'}
Junk posters cleared:       ${kept.filter(r => r._poster_url_junk).length}
Broken links flagged:       ${brokenLinks.length}   (exports/broken-links-audit.csv)
Title-vs-link mismatches:   ${mismatches.length}   (exports/mismatched-title-vs-link.csv)

Clean movies rows:          ${survivorsMovies.length} across ${movieBatches.length} batch file(s)
Clean series rows:          ${survivorsSeries.length} across ${seriesBatches.length} batch file(s)
${APPLY ? `Applied: ${appliedUpdates} rows patched, ${appliedDeletes} rows deleted, ${applyErrors} errors` : 'DB untouched (dry-run). Re-run with --apply to write repairs.'}
=================================================`);
