/* Verify every catalog row's movie/series type against TMDB (both types
   queried, year + title similarity compared). Rows whose verdict contradicts
   their current table are MOVED to the correct table (insert + delete).

     node scripts/verify-types.mjs            # run/resume full pass
   Cache + per-table progress in /tmp so it is resumable.
*/
import fs from 'node:fs';

const PIN = process.env.ADMIN_PIN || '';
const BASE = process.env.NEXT_PUBLIC_SITE_URL || 'https://camaflixfilms.camaradeniyonizeye.workers.dev';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const CACHE = '/tmp/verify-types-cache.json';
const PROG_M = '/tmp/verify-types-movies.json';
const PROG_S = '/tmp/verify-types-series.json';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const norm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

let cache = {};
try { cache = JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch {}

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

function titleSim(a, b) {
  const A = norm(a).split(' '), B = norm(b).split(' ');
  const setB = new Set(B);
  let hit = 0;
  for (const w of A) if (setB.has(w)) hit++;
  return hit / Math.max(A.length, 1);
}

async function tmdbType(query, type) {
  const q = new URLSearchParams({ query, type });
  try {
    const res = await fetch(BASE + '/api/tmdb?' + q.toString(), { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(9000) });
    if (!res.ok) return null;
    const j = await res.json();
    if (!j || !j.title) return null;
    return { title: j.title, year: j.year ? Number(j.year) : null };
  } catch { return null; }
}

async function verifyType(title, year) {
  const key = norm(title) + '|' + (year || '');
  if (cache[key]) return cache[key];
  const [mv, tv] = await Promise.all([
    tmdbType(String(title).trim(), 'movie'),
    tmdbType(String(title).trim(), 'tv'),
  ]);
  await sleep(300);
  const score = (hit) => {
    if (!hit) return 0;
    const sim = titleSim(title, hit.title);
    if (sim < 0.6) return 0;
    let s = sim;
    if (year && hit.year) s += Math.abs(Number(year) - hit.year) <= 1 ? 0.5 : -0.4;
    return s;
  };
  const sm = score(mv), st = score(tv);
  let verdict = 'keep';
  if (sm > 0 && st === 0) verdict = 'movie';
  else if (st > 0 && sm === 0) verdict = 'series';
  else if (sm > 0 && st > 0) verdict = sm >= st ? 'movie' : 'series';
  const v = { verdict, mv: mv || null, tv: tv || null };
  cache[key] = v;
  return v;
}

function loadList(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return []; } }
function saveList(f, l) { fs.writeFileSync(f, JSON.stringify(l)); }

function payloadFrom(r, newType) {
  const p = {
    title: r.title,
    type: newType,
    year: r.year || null,
    genre: r.genre || '',
    country: r.country || '',
    dubber: r.dubber || '',
    img: r.img || '',
    desc: r.desc || '',
    trailer: r.trailer || '',
    watchUrl: r.watchUrl || '',
    downloadUrl: r.downloadUrl || '',
    downloadOverride: r.downloadOverride || '',
    episodes: Array.isArray(r.episodes) ? r.episodes : [],
  };
  if (newType === 'series' && !p.episodes.length && p.watchUrl) {
    p.episodes = [{ num: 1, title: 'Episode 1', url: p.watchUrl, watchUrl: p.watchUrl, dl: p.downloadUrl || '' }];
  }
  if (newType === 'movie') p.episodes = [];
  if (!p.year) delete p.year;
  return p;
}

async function processTable(table, otherTable, progFile, refPrefix) {
  const { data: rows } = await api('select', { table, select: 'id,title,type,year,genre,country,dubber,img,desc,trailer,watchUrl,downloadUrl,downloadOverride,episodes', limit: 20000 });
  const done = new Set(loadList(progFile));
  const todo = rows.filter(r => !done.has(r.id));
  console.log(table + ' rows to verify:', todo.length, '(done:', done.size + ')');
  let moved = 0, kept = 0, errs = 0, i = 0;
  for (const r of todo) {
    try {
      const v = await verifyType(r.title, r.year);
      const ref = refPrefix + r.id;
      if ((v.verdict === 'movie' || v.verdict === 'series') && v.verdict !== r.type) {
        const payload = payloadFrom(r, v.verdict);
        await api('insert', { table: otherTable, payload });
        await api('delete', { table, match: { id: r.id } });
        moved++;
        console.log('  MOVED ' + ref + ' "' + r.title + '" ' + r.type + ' -> ' + v.verdict + (v.mv ? ' (mv ' + (v.mv.title || '') + ' ' + (v.mv.year || '') + ')' : '') + (v.tv ? ' (tv ' + (v.tv.title || '') + ' ' + (v.tv.year || '') + ')' : ''));
      } else kept++;
    } catch (e) { errs++; console.log('  ERR ' + refPrefix + r.id, e.message.slice(0, 130)); }
    done.add(r.id);
    i++;
    if (i % 40 === 0) {
      saveList(progFile, [...done]);
      fs.writeFileSync(CACHE, JSON.stringify(cache));
      console.log('  progress', i, '/', todo.length, '| moved', moved, '| kept', kept, '| errs', errs);
    }
    await sleep(250);
  }
  saveList(progFile, [...done]);
  fs.writeFileSync(CACHE, JSON.stringify(cache));
  console.log(table + ' verify done: moved', moved, '| kept', kept, '| errors', errs);
}

(async () => {
  await processTable('series', 'movies', PROG_S, 'S');
  await processTable('movies', 'series', PROG_M, 'M');
})();
