/* Repair audit damage, verified against git history snapshots:
   1. Revert weak-match fills: posters/genres/trailers filled by the OMDb/
      TMDB passes whose source match does not STRICTLY match the row title
      (similarity < 0.85) are reverted to missing.
   2. Restore 58 rows whose valid links were stripped by sandbox liveness
      checks (host pages 403 datacenter IPs but work in visitor browsers).
   3. Un-merge (slug,dubber) merges that collapsed different-year remakes.
   4. Reclassify movies that carry real multi-season episode structure.
   Snapshots: /tmp/pre-audit.json (before deep audit), git 1161cac9 (before
   liveness strips), git bf57b5c5 (before dedupe merge). */

import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { execSync } from 'node:child_process';

const FILE = 'data/catalog-fallback.json';
const norm = s => String(s || '').toLowerCase().normalize('NFC').replace(/[^a-z0-9]+/g, ' ').trim();
const tokens = s => norm(s).split(' ').filter(Boolean);
function similarity(a, b) {
  const A = new Set(tokens(a)), B = new Set(tokens(b));
  if (!A.size || !B.size) return 0;
  let n = 0; for (const t of A) if (B.has(t)) n++;
  return n / Math.max(A.size, B.size);
}
const SUFFIX_RE = /(\s*\((?:part\s+)?[a-c0-9]+\)|\s*\bpart\s+[a-c0-9]+|\s+s\d+[- ]?ep\d+|\s+season\s+\d+|\s+episode\s+\d+|\s+ep\d+|\s+\d+[a-c])\s*$/i;
const baseTitle = s => String(s || '').replace(SUFFIX_RE, '');
const key = r => norm(r.title) + '|' + norm(r.dubber);

const payload = JSON.parse(readFileSync(FILE, 'utf8'));
const preAudit = JSON.parse(readFileSync('/tmp/pre-audit.json', 'utf8'));
const preDedupe = JSON.parse(execSync('git show bf57b5c5:data/catalog-fallback.json', { maxBuffer: 64e6 }).toString());
const preVerify = JSON.parse(execSync('git show 1161cac9:data/catalog-fallback.json', { maxBuffer: 64e6 }).toString());

const preIdx = new Map();
for (const r of [...preAudit.movies, ...preAudit.series]) preIdx.set(key(r), r);
const preDedupeIdx = new Map();
for (const r of [...preDedupe.movies, ...preDedupe.series]) {
  const k = key(r);
  if (!preDedupeIdx.has(k)) preDedupeIdx.set(k, []);
  preDedupeIdx.get(k).push(r);
}
const preVerifyIdx = new Map();
for (const r of [...preVerify.movies, ...preVerify.series]) preVerifyIdx.set(key(r), r);

const _tmdbMemo = new Map();
async function matchTitleFor(r) {
  const ck = norm(baseTitle(r.title)) + '|' + (parseInt(r.year, 10) || '');
  if (_tmdbMemo.has(ck)) return _tmdbMemo.get(ck);
  let out = null;
  try {
    const q = new URLSearchParams({ query: baseTitle(r.title), type: String(r.type) === 'series' ? 'series' : 'movie' });
    if (parseInt(r.year, 10) >= 1950) q.set('year', String(r.year));
    const res = await fetch('https://camaflixfilms.camaradeniyonizeye.workers.dev/api/tmdb?' + q.toString(), { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(12000) });
    if (res.ok) {
      const j = await res.json();
      if (j && j.title) out = { title: j.title };
    }
  } catch (e) {}
  _tmdbMemo.set(ck, out);
  await new Promise(res => setTimeout(res, 250));
  return out;
}

let revertedPoster = 0, revertedGenre = 0, revertedTrailer = 0, keptStrong = 0;

for (const r of [...payload.movies, ...payload.series]) {
  const was = preIdx.get(key(r));
  if (!was) continue;
  const filled = k => !was[k] && r[k];
  if (!filled('img') && !filled('genre') && !filled('trailer')) continue;
  const m = await matchTitleFor(r);
  const sim = m ? similarity(baseTitle(r.title), m.title) : 0;
  if (m && sim >= 0.85) { keptStrong++; continue; }
  if (filled('img')) { delete r.img; revertedPoster++; }
  if (filled('genre')) { delete r.genre; delete r.genres; revertedGenre++; }
  if (filled('trailer')) { delete r.trailer; revertedTrailer++; }
}
console.log('weak fills reverted: posters', revertedPoster, '| genres', revertedGenre, '| trailers', revertedTrailer, '| strong matches kept:', keptStrong);

/* ---- 2. restore wrongly stripped links ---- */
const hidden = payload.hidden || [];
const restored = [];
payload.hidden = hidden.filter(r => {
  const pre = preVerifyIdx.get(key(r));
  if (r.hidden_reason !== 'dead-link' || !pre) return true;
  if (pre.downloadUrl) r.downloadUrl = pre.downloadUrl;
  if (pre.watchUrl) r.watchUrl = pre.watchUrl;
  if (Array.isArray(pre.episodes) && pre.episodes.length) r.episodes = pre.episodes;
  if (r.downloadUrl || r.watchUrl || (Array.isArray(r.episodes) && r.episodes.some(e => e && (e.url || e.dl)))) {
    delete r.hidden_reason;
    restored.push(r);
    return false;
  }
  return true;
});
console.log('rows restored from dead-link strips:', restored.length, '| still hidden:', payload.hidden.length);

/* ---- 3. un-merge different-year remakes ---- */
const curIdx = new Map();
for (const r of [...payload.movies, ...payload.series]) {
  const k = key(r);
  if (!curIdx.has(k)) curIdx.set(k, []);
  curIdx.get(k).push(r);
}
let unmerged = 0;
for (const [k, olds] of preDedupeIdx) {
  if (olds.length < 2) continue;
  const cur = curIdx.get(k);
  if (!cur || !cur.length) continue;
  const kept = cur[0];
  for (const old of olds) {
    const yDiff = Math.abs((parseInt(old.year, 10) || 0) - (parseInt(kept.year, 10) || 0));
    const same = old.title === kept.title && norm(old.dubber) === norm(kept.dubber);
    if (!same || yDiff <= 1) continue;
    if (olds.some(o => o !== old && (o.year === old.year))) continue;
    const copy = { ...old };
    copy.slug = old.slug + '-' + (parseInt(old.year, 10) || 'x');
    (copy.type === 'series' ? payload.series : payload.movies).push(copy);
    unmerged++;
  }
}
console.log('different-year remakes un-merged:', unmerged);

/* ---- 4. reclassify movies with real season/episode structure ---- */
let reclassed = 0;
const stillMovie = [];
for (const r of payload.movies) {
  const eps = Array.isArray(r.episodes) ? r.episodes : [];
  const multi = eps.some(e => (parseInt(e.season, 10) > 1) || (parseInt(e.episode, 10) > 1) || (eps.length > 2 && !e.part));
  if (multi) { r.type = 'series'; payload.series.push(r); reclassed++; }
  else stillMovie.push(r);
}
payload.movies = stillMovie;
console.log('movies reclassified as series (real episode structure):', reclassed);

payload.totalMovies = payload.movies.length;
payload.totalSeries = payload.series.length;
writeFileSync(FILE, JSON.stringify(payload));
 console.log('FINAL: movies', payload.movies.length, '| series', payload.series.length, '| hidden', payload.hidden.length, '| size', (statSync(FILE).size / 1048576).toFixed(2), 'MB');
