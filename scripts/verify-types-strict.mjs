/* STRICT type verification + revert of the earlier lenient pass.
   Similarity is symmetric min-coverage (a hit only counts when the row title
   and the TMDB title cover each other), the year must agree within +/-1, and
   a row is only MOVED when exactly ONE type matches strongly. Ambiguous rows:
   - recently moved suspects (movies id >= 3198): revert to series
   - everything else: keep current type
   Reuses /tmp/verify-types-cache.json from the earlier pass (no re-fetch).

     node scripts/verify-types-strict.mjs
*/
import fs from 'node:fs';

const PIN = process.env.ADMIN_PIN || '';
const BASE = process.env.NEXT_PUBLIC_SITE_URL || 'https://camaflixfilms.camaradeniyonizeye.workers.dev';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const CACHE = '/tmp/verify-types-cache.json';
const MOVES = '/tmp/verify-types-moves.json';
const SUSPECT_MIN_ID = 3198;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const norm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

let cache = {};
try { cache = JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch {}
let moves = [];
try { moves = JSON.parse(fs.readFileSync(MOVES, 'utf8')); } catch {}

async function api(action, body) {
  const res = await fetch(BASE + '/api/admin', {
    method: 'POST',
    headers: { 'x-admin-pin': PIN, 'content-type': 'application/json' },
    body: JSON.stringify({ action, ...body }),
  });
  const j = await res.json().catch(() => ({}));
  if (j.error) throw new Error(action + ' -> ' + JSON.stringify(j).slice(0, 300));
  return j;
}

function sim(rowTitle, hitTitle) {
  const A = norm(rowTitle).split(' ').filter(Boolean);
  const B = norm(hitTitle).split(' ').filter(Boolean);
  if (!A.length || !B.length) return 0;
  const setB = new Set(B), setA = new Set(A);
  const covAB = A.filter(w => setB.has(w)).length / A.length;
  const covBA = B.filter(w => setA.has(w)).length / B.length;
  return Math.min(covAB, covBA);
}

const yearOk = (row, hit) => !row.year || !hit.year || Math.abs(Number(row.year) - Number(hit.year)) <= 1;

function strictVerdict(row, v, ambiguousDefault) {
  const mv = v.mv, tv = v.tv;
  const movieStrong = mv && sim(row.title, mv.title) >= 0.85 && yearOk(row, mv);
  const tvStrong = tv && sim(row.title, tv.title) >= 0.85 && yearOk(row, tv);
  if (movieStrong && !tvStrong) return 'movie';
  if (tvStrong && !movieStrong) return 'series';
  /* ambiguous: single-episode rows pointing at direct file hosts are movies */
  const eps = Array.isArray(row.episodes) ? row.episodes : [];
  const url = (eps[0] && (eps[0].url || eps[0].watchUrl)) || row.watchUrl || '';
  if (/drive\.google\.com\/file|mediafire\.com\/file|mega\.nz\/file/i.test(url)) return 'movie';
  if (eps.length > 1) return 'series';
  return ambiguousDefault;
}

async function tmdbType(query, type) {
  const q = new URLSearchParams({ query, type });
  try {
    const res = await fetch(BASE + '/api/tmdb?' + q.toString(), { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(9000) });
    if (!res.ok) return null;
    const j = await res.json();
    return j && j.title ? { title: j.title, year: j.year ? Number(j.year) : null } : null;
  } catch { return null; }
}

async function ensureCache(row) {
  const key = norm(row.title) + '|' + (row.year || '');
  if (cache[key]) return cache[key];
  const [mv, tv] = await Promise.all([tmdbType(String(row.title).trim(), 'movie'), tmdbType(String(row.title).trim(), 'tv')]);
  await sleep(300);
  const v = { verdict: 'keep', mv: mv || null, tv: tv || null };
  cache[key] = v;
  return v;
}

function payloadFrom(r, newType) {
  const p = {
    title: r.title, type: newType, year: r.year || null, genre: r.genre || '', country: r.country || '',
    dubber: r.dubber || '', img: r.img || '', desc: r.desc || '', trailer: r.trailer || '',
    watchUrl: r.watchUrl || '', downloadUrl: r.downloadUrl || '', downloadOverride: r.downloadOverride || '',
    episodes: Array.isArray(r.episodes) ? r.episodes : [],
  };
  if (newType === 'series' && !p.episodes.length && p.watchUrl) {
    p.episodes = [{ num: 1, title: 'Episode 1', url: p.watchUrl, watchUrl: p.watchUrl, dl: p.downloadUrl || '' }];
  }
  if (newType === 'movie') p.episodes = [];
  if (!p.year) delete p.year;
  return p;
}

async function moveRow(row, fromTable, toTable, ref, why) {
  await api('insert', { table: toTable, payload: payloadFrom(row, toTable === 'series' ? 'series' : 'movie') });
  await api('delete', { table: fromTable, match: { id: row.id } });
  moves.push({ ref, title: row.title, from: fromTable, to: toTable, why });
  fs.writeFileSync(MOVES, JSON.stringify(moves, null, 1));
}

async function passOver(rows, table, otherTable, refPrefix, ambiguousDefault, onlyIds) {
  const done = new Set(moves.filter(m => m.from === table).map(m => m.ref));
  let moved = 0, kept = 0, i = 0;
  for (const r of rows) {
    if (onlyIds && !onlyIds(r)) continue;
    const ref = refPrefix + r.id;
    if (done.has(ref)) continue;
    try {
      const v = await ensureCache(r);
      const verdict = strictVerdict(r, v, ambiguousDefault);
      if (verdict !== r.type && (verdict === 'movie' || verdict === 'series')) {
        await moveRow(r, table, otherTable, ref, 'strict:' + verdict);
        moved++;
        console.log('  ' + (verdict !== table ? 'MOVED ' + ref : 'KEPT ' + ref) + ' "' + r.title + '" -> ' + verdict);
      } else kept++;
    } catch (e) { console.log('  ERR ' + ref, e.message.slice(0, 130)); }
    i++;
    if (i % 40 === 0) { fs.writeFileSync(CACHE, JSON.stringify(cache)); console.log('  progress', i, '/', rows.length, '| moved', moved, '| kept', kept); }
    await sleep(220);
  }
  fs.writeFileSync(CACHE, JSON.stringify(cache));
  console.log('pass done (' + table + '): moved', moved, '| kept', kept, '| scanned', i);
}

(async () => {
  /* Pass 1: recently moved suspects -> strict re-judge, ambiguous reverts to series. */
  const { data: moviesRows } = await api('select', { table: 'movies', select: 'id,title,type,year,genre,country,dubber,img,desc,trailer,watchUrl,downloadUrl,downloadOverride,episodes', limit: 20000 });
  const suspects = moviesRows.filter(r => r.id >= SUSPECT_MIN_ID);
  console.log('suspect movies rows (id >= ' + SUSPECT_MIN_ID + '):', suspects.length);
  await passOver(suspects, 'movies', 'series', 'M', 'series', r => r.id >= SUSPECT_MIN_ID);

  /* Pass 2: remaining series rows -> ambiguous keeps series. */
  const { data: seriesRows } = await api('select', { table: 'series', select: 'id,title,type,year,genre,country,dubber,img,desc,trailer,watchUrl,downloadUrl,downloadOverride,episodes', limit: 20000 });
  await passOver(seriesRows, 'series', 'movies', 'S', 'keep', null);

  /* Pass 3: remaining movies rows (id < SUSPECT_MIN_ID) -> ambiguous keeps movie. */
  const { data: moviesRows2 } = await api('select', { table: 'movies', select: 'id,title,type,year,genre,country,dubber,img,desc,trailer,watchUrl,downloadUrl,downloadOverride,episodes', limit: 20000 });
  const rest = moviesRows2.filter(r => r.id < SUSPECT_MIN_ID);
  console.log('remaining movies rows to verify:', rest.length);
  await passOver(rest, 'movies', 'series', 'M', 'keep', r => r.id < SUSPECT_MIN_ID);
  console.log('ALL PASSES COMPLETE. total moves:', moves.length);
})();
