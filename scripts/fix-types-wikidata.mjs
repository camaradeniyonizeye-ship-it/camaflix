/* Wikidata-based movie/series type authority.
   For every row in both tables: find the Wikidata entity, read P31
   (instance of) -> film classes vs TV classes, gate on P577 year when both
   are known. A row whose verdict contradicts its current table is MOVED
   (full payload snapshot kept in /tmp/wd-types-moves.json for revert).
   Titles Wikidata does not know stay in their current table.

     node scripts/fix-types-wikidata.mjs
*/
import fs from 'node:fs';

const PIN = process.env.ADMIN_PIN || '';
const BASE = process.env.NEXT_PUBLIC_SITE_URL || 'https://camaflixfilms.camaradeniyonizeye.workers.dev';
const WIKI_UA = 'CamaflixCatalogAudit/1.0 (https://camaflixfilms.camaradeniyonizeye.workers.dev; contact@camaflix.com)';
const CACHE = '/tmp/wd-types-cache.json';
const MOVES = '/tmp/wd-types-moves.json';
const PROG_M = '/tmp/wd-types-movies.json';
const PROG_S = '/tmp/wd-types-series.json';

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

const FILM_Q = new Set(['Q11424', 'Q2485636', 'Q202866', 'Q4024814', 'Q15744341', 'Q2267306', 'Q130232', 'Q29168811']);
const TV_Q = new Set(['Q5398426', 'Q581714', 'Q3331189', 'Q15416', 'Q2395692', 'Q21338182', 'Q125975928', 'Q27759686']);

function cleanForSearch(title) {
  let t = String(title || '').trim();
  t = t.replace(/\s*[(\[](19|20)\d{2}[)\]]\s*/g, ' ');
  t = t.replace(/\s*[.\-–—]+\s*(Sankra\s+)?Agasobanuye.*$/i, '');
  t = t.replace(/\s*-\s*Mu Kinyarwanda\s*$/i, '');
  t = t.replace(/\s+\d{0,2}\s?[b-dB-D]$/, '');
  t = t.replace(/\s+Part\s+[2-9]$/i, '');
  return t.replace(/\s{2,}/g, ' ').trim();
}

function sim(rowTitle, hitTitle) {
  const A = norm(rowTitle).split(' ').filter(Boolean);
  const B = norm(hitTitle).split(' ').filter(Boolean);
  if (!A.length || !B.length) return 0;
  const setB = new Set(B), setA = new Set(A);
  return Math.min(A.filter(w => setB.has(w)).length / A.length, B.filter(w => setA.has(w)).length / B.length);
}

async function wdLookup(title, year) {
  const key = norm(title) + '|' + (year || '');
  if (cache[key]) return cache[key];
  const clean = cleanForSearch(title);
  const attempts = [clean + (year ? ' ' + year : ''), clean];
  let out = { verdict: 'unknown' };
  for (const search of attempts) {
    try {
      const sUrl = 'https://www.wikidata.org/w/api.php?action=wbsearchentities&search=' + encodeURIComponent(search) + '&language=en&format=json&limit=5&type=item';
      const sRes = await fetch(sUrl, { headers: { 'User-Agent': WIKI_UA }, signal: AbortSignal.timeout(9000) });
      if (!sRes.ok) continue;
      const sj = await sRes.json();
      const cands = (sj.search || []).filter(s => /film|television|tv series|miniseries|web series|animated|direct-to-video/i.test(s.description || ''));
      if (!cands.length) continue;
      const eRes = await fetch('https://www.wikidata.org/w/api.php?action=wbgetentities&ids=' + cands.map(s => s.id).join('|') + '&props=claims&format=json', { headers: { 'User-Agent': WIKI_UA }, signal: AbortSignal.timeout(9000) });
      if (!eRes.ok) continue;
      const ej = await eRes.json();
      const filmHits = [], tvHits = [];
      for (const s of cands) {
        const ent = ej.entities && ej.entities[s.id];
        if (!ent || !ent.claims) continue;
        const p31 = (ent.claims.P31 || []).map(c => c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value && c.mainsnak.datavalue.value.id).filter(Boolean);
        const isFilm = p31.some(q => FILM_Q.has(q));
        const isTv = p31.some(q => TV_Q.has(q));
        if (!isFilm && !isTv) continue;
        const p577 = ent.claims.P577 || [];
        let wikiYear = null;
        if (p577.length) {
          const dv = p577[0].mainsnak && p577[0].mainsnak.datavalue && p577[0].mainsnak.datavalue.value;
          if (dv && dv.time) wikiYear = parseInt(dv.time.slice(1, 5), 10);
        }
        const cls = isFilm && !isTv ? 'movie' : isTv && !isFilm ? 'series' : null;
        if (!cls) continue;
        const simOk = sim(title, s.label) >= 0.85;
        const yearOk = !year || !wikiYear || Math.abs(Number(year) - wikiYear) <= 1;
        const hit = { qid: s.id, label: s.label, wikiYear, sim: sim(title, s.label), exactYear: year && wikiYear && Number(year) === wikiYear };
        if (simOk && yearOk) (cls === 'movie' ? filmHits : tvHits).push(hit);
      }
      const exactYear = list => list.filter(h => h.exactYear);
      if (filmHits.length && !tvHits.length) out = { verdict: 'movie', ...bestOf(filmHits) };
      else if (tvHits.length && !filmHits.length) out = { verdict: 'series', ...bestOf(tvHits) };
      else if (filmHits.length && tvHits.length) {
        const fY = exactYear(filmHits), tY = exactYear(tvHits);
        if (fY.length && !tY.length) out = { verdict: 'movie', ...bestOf(fY) };
        else if (tY.length && !fY.length) out = { verdict: 'series', ...bestOf(tY) };
        else out = { verdict: 'unknown' };
      }
      if (out.verdict !== 'unknown') break;
    } catch {}
    await sleep(120);
  }
  cache[key] = out;
  return out;
}

function bestOf(list) {
  const sorted = list.slice().sort((a, b) => (b.exactYear ? 1 : 0) - (a.exactYear ? 1 : 0) || b.sim - a.sim);
  return { qid: sorted[0].qid, wikiYear: sorted[0].wikiYear, label: sorted[0].label };
}

function loadList(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return []; } }
function saveList(f, l) { fs.writeFileSync(f, JSON.stringify(l)); }

async function processTable(table, otherTable, progFile, refPrefix) {
  const { data: rows } = await api('select', { table, select: 'id,title,type,year,genre,country,dubber,img,desc,trailer,watchUrl,downloadUrl,downloadOverride,episodes', limit: 20000 });
  const done = new Set(loadList(progFile));
  const todo = rows.filter(r => !done.has(r.id));
  console.log(table + ' rows to check:', todo.length, '(done:', done.size + ')');
  let moved = 0, kept = 0, unknown = 0, i = 0;
  for (const r of todo) {
    const ref = refPrefix + r.id;
    try {
      const v = await wdLookup(r.title, r.year);
      if ((v.verdict === 'movie' || v.verdict === 'series') && v.verdict !== r.type) {
        const { id: _drop, ...payload } = { ...r, type: v.verdict };
        if (v.verdict === 'movie' && !Array.isArray(payload.episodes)) payload.episodes = [];
        await api('insert', { table: otherTable, payload });
        await api('delete', { table, match: { id: r.id } });
        moves.push({ ref, title: r.title, from: table, to: otherTable, qid: v.qid, wikiYear: v.wikiYear, payload: r });
        fs.writeFileSync(MOVES, JSON.stringify(moves, null, 1));
        moved++;
        console.log('  MOVED ' + ref + ' "' + r.title + '" ' + r.type + ' -> ' + v.verdict + ' (wd ' + v.label + ' ' + (v.wikiYear || '') + ')');
      } else if (v.verdict === 'unknown') unknown++;
      else kept++;
    } catch (e) { console.log('  ERR ' + ref, e.message.slice(0, 130)); }
    done.add(r.id);
    i++;
    if (i % 40 === 0) {
      saveList(progFile, [...done]);
      fs.writeFileSync(CACHE, JSON.stringify(cache));
      console.log('  progress', i, '/', todo.length, '| moved', moved, '| kept', kept, '| unknown', unknown);
    }
    await sleep(200);
  }
  saveList(progFile, [...done]);
  fs.writeFileSync(CACHE, JSON.stringify(cache));
  console.log(table + ' pass done: moved', moved, '| kept', kept, '| unknown', unknown);
}

const mode = process.argv[2] || 'run';

if (mode === 'audit') {
  /* Re-judge every move with the strict matcher; revert wrong moves using
     the stored payload snapshot. */
  console.log('moves to audit:', moves.length);
  let reverted = 0, confirmed = 0, unknown = 0;
  for (const mv of moves) {
    try {
      const { data: inTo } = await api('select', { table: mv.to, select: 'id,title,type,year,genre,country,dubber,img,desc,trailer,watchUrl,downloadUrl,downloadOverride,episodes', limit: 20000 });
      const row = inTo.find(r => norm(r.title) === norm(mv.title));
      if (!row) { confirmed++; continue; }
      const v = await wdLookup(row.title, row.year);
      let action;
      if (v.verdict === 'unknown') { action = 'kept (unknown)'; unknown++; }
      else {
        const originalType = mv.from === 'series' ? 'series' : 'movie';
        if (v.verdict === originalType) {
          await api('insert', { table: mv.from, payload: { ...mv.payload, type: originalType } });
          await api('delete', { table: mv.to, match: { id: row.id } });
          action = 'REVERTED to ' + mv.from;
          reverted++;
        } else { action = 'confirmed ' + v.verdict; confirmed++; }
      }
      console.log('  ' + mv.ref + ' "' + mv.title + '": ' + action + (v.label ? ' (wd ' + v.label + ' ' + (v.wikiYear || '') + ')' : ''));
    } catch (e) { console.log('  ERR ' + mv.ref, e.message.slice(0, 130)); }
    await sleep(220);
  }
  console.log('audit done: reverted', reverted, '| confirmed', confirmed, '| unknown', unknown);
  process.exit(0);
}

await processTable('series', 'movies', PROG_S, 'S');
await processTable('movies', 'series', PROG_M, 'M');
console.log('WIKIDATA TYPE PASS COMPLETE. total moves:', moves.length);
