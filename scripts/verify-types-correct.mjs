/* Re-verify every move recorded by verify-types-strict with FRESH TMDB
   queries (no trust in cached null sides) and revert wrong moves.

     node scripts/verify-types-correct.mjs
*/
import fs from 'node:fs';

const PIN = process.env.ADMIN_PIN || '';
const BASE = process.env.NEXT_PUBLIC_SITE_URL || 'https://camaflixfilms.camaradeniyonizeye.workers.dev';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const MOVES = '/tmp/verify-types-moves.json';
const CORRECTED = '/tmp/verify-types-corrected.json';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const norm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

let moves = [];
try { moves = JSON.parse(fs.readFileSync(MOVES, 'utf8')); } catch {}
let log = [];
try { log = JSON.parse(fs.readFileSync(CORRECTED, 'utf8')); } catch {}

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
  return Math.min(A.filter(w => setB.has(w)).length / A.length, B.filter(w => setA.has(w)).length / B.length);
}

async function tmdbType(query, type) {
  const q = new URLSearchParams({ query, type });
  try {
    const res = await fetch(BASE + '/api/tmdb?' + q.toString(), { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
    if (!res.ok) return { absent: res.status === 404, hit: null };
    const j = await res.json();
    return j && j.title ? { absent: false, hit: { title: j.title, year: j.year ? Number(j.year) : null } } : { absent: false, hit: null };
  } catch { return { absent: false, hit: null, error: true }; }
}

async function freshVerdict(title, year) {
  const [m, t] = await Promise.all([tmdbType(String(title).trim(), 'movie'), tmdbType(String(title).trim(), 'tv')]);
  await sleep(350);
  const strong = (r) => r && r.hit && sim(title, r.hit.title) >= 0.85 && (!year || !r.hit.year || Math.abs(Number(year) - r.hit.year) <= 1);
  const mStrong = strong(m), tStrong = strong(t);
  if (m.error || t.error) return { verdict: 'unknown', m, t };
  if (mStrong && !tStrong) return { verdict: 'movie', m, t };
  if (tStrong && !mStrong) return { verdict: 'series', m, t };
  return { verdict: 'ambiguous', m, t };
}

(async () => {
  console.log('moves to re-verify:', moves.length);
  let reverted = 0, confirmed = 0, unknown = 0;
  for (const mv of moves) {
    const fromType = mv.from === 'series' ? 'series' : 'movie';
    /* the moved row now lives in the "to" table under the same title */
    const { data: inTo } = await api('select', { table: mv.to, select: 'id,title,type,year,genre,country,dubber,img,desc,trailer,watchUrl,downloadUrl,downloadOverride,episodes', limit: 20000 });
    const row = inTo.find(r => norm(r.title) === norm(mv.title));
    if (!row) { log.push({ ...mv, action: 'missing', verdict: null }); fs.writeFileSync(CORRECTED, JSON.stringify(log, null, 1)); continue; }
    const v = await freshVerdict(row.title, row.year);
    let action;
    if (v.verdict === 'unknown') { action = 'kept (tmdb error)'; unknown++; }
    else if (v.verdict === 'ambiguous') { action = 'kept (ambiguous)'; }
    else if (v.verdict === fromType) {
      /* move was wrong: put the row back into its original table */
      const payload = { ...row };
      payload.type = fromType;
      if (fromType === 'movie') payload.episodes = [];
      if (!payload.year) delete payload.year;
      await api('insert', { table: mv.from, payload });
      await api('delete', { table: mv.to, match: { id: row.id } });
      action = 'REVERTED to ' + mv.from;
      reverted++;
    } else { action = 'confirmed ' + v.verdict; confirmed++; }
    console.log('  ' + mv.ref + ' "' + mv.title + '": ' + action + (v.mv && v.mv.hit ? ' [mv ' + v.mv.hit.title + ' ' + (v.mv.hit.year || '') + ']' : ' [mv absent]') + (v.tv && v.tv.hit ? ' [tv ' + v.tv.hit.title + ' ' + (v.tv.hit.year || '') + ']' : ' [tv absent]'));
    log.push({ ...mv, action, verdict: v.verdict });
    fs.writeFileSync(CORRECTED, JSON.stringify(log, null, 1));
    await sleep(250);
  }
  console.log('correction done: reverted', reverted, '| confirmed', confirmed, '| unknown', unknown);
})();
