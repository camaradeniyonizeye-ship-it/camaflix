/* Repair id-collision damage: movies and series are separate tables with
   overlapping id sequences, so earlier audits that PATCHed table "movies"
   with a series row's id hit the wrong row. Every value written is
   recomputable, so this heals deterministically:

     node scripts/repair-tables.mjs collateral  # heal movies rows hit by series patches
     node scripts/repair-tables.mjs series-posters  # junk posters on series table
     node scripts/repair-tables.mjs series-trailers # missing trailers on series table
     node scripts/repair-tables.mjs titles-audit    # the 7 title renames
*/
import fs from 'node:fs';

const PIN = process.env.ADMIN_PIN || '';
const BASE = process.env.NEXT_PUBLIC_SITE_URL || 'https://camaflixfilms.camaradeniyonizeye.workers.dev';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const phase = process.argv[2] || '';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const normTitle = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function cleanTitleNoise(title, year) {
  let t = String(title || '').trim();
  if (year) t = t.replace(/\s*[(\[](19|20)\d{2}[)\]]\s*/g, ' ');
  t = t.replace(/\s*[.\-–—]+\s*(Sankra\s+)?Agasobanuye.*$/i, '');
  t = t.replace(/\s*-\s*Mu Kinyarwanda\s*$/i, '');
  t = t.replace(/\s*(HD|Google Drive)\s*$/i, '');
  return t.replace(/\s{2,}/g, ' ').trim();
}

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

/* Update the table the id ACTUALLY lives in (no auto-retry games).
   Id convention: M# = movies table, S# = series table (ids overlap!). */
const refOf = (table, id) => (table === 'series' ? 'S' : 'M') + id;
async function updateTable(table, id, patch) {
  const j = await api('update', { table, match: { id }, payload: patch });
  return Array.isArray(j.data) && j.data.length ? j.data[0] : null;
}

async function tmdbLookup(query, type, year) {
  const q = new URLSearchParams({ query, type });
  if (year) q.set('year', String(year));
  try {
    const res = await fetch(BASE + '/api/tmdb?' + q.toString(), { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(9000) });
    if (!res.ok) return null;
    const j = await res.json();
    return j && j.poster_url !== undefined ? j : null;
  } catch { return null; }
}

const JUNK_IMG_RE = /oshakurfilms\.com\/icon\.png|dashboard\.oshakurfilms\.com|res\.cloudinary\.com/i;

/* Pure per-table reads: select 'series' returns the series table only;
   table 'movies' merges series rows in, so filter them out by type. */
async function readTables() {
  const { data: merged } = await api('select', { table: 'movies', select: 'id,title,type,img,trailer,year,genre,desc,dubber', limit: 20000 });
  const { data: seriesRows } = await api('select', { table: 'series', select: 'id,title,type,img,trailer,year,genre,desc,dubber', limit: 20000 });
  const moviesRows = merged.filter(r => r.type !== 'series');
  return { moviesRows, seriesRows: seriesRows };
}

/* ---------------- phase: collateral (heal invisible movies rows) ----------------
   Movies rows whose id collides with a series id are dropped from merged
   reads, but they exist. Earlier phases PATCHed them with data derived from
   the SERIES row of the same id. This re-reads them via a same-id no-op
   PATCH (returns the full row), recomputes exactly what was written, and
   heals each row from its own identity. */
const TITLE_RENAMES = [
  { from: 'Beautiful Disaster . Sankra Agasobanuye Mu Kinyarwanda', to: 'Beautiful Disaster' },
  { from: 'Prey - Sankra Agasobanuye Mu Kinyarwanda', to: 'Prey' },
  { from: 'A Man of Reason (2022) B', to: 'A Man of Reason B' },
];

async function readHiddenMoviesRow(id) {
  const j = await api('update', { table: 'movies', match: { id }, payload: { id } });
  return Array.isArray(j.data) && j.data.length ? j.data[0] : null;
}

async function phaseCollateral() {
  const { seriesRows } = await readTables();
  const seriesById = new Map(seriesRows.map(r => [r.id, r]));

  const junkIds = new Set();
  const audit = JSON.parse(fs.readFileSync('/tmp/poster-audit.json', 'utf8'));
  for (const s of audit) if (JUNK_IMG_RE.test(s.img) || s.status === 404 || s.status === 401 || (s.len > 0 && s.len < 1000)) junkIds.add(s.id);
  let trailerIds = [];
  try { trailerIds = JSON.parse(fs.readFileSync('/tmp/audit-trailers-done.json', 'utf8')); } catch {}
  const procIds = new Set([...junkIds, ...trailerIds].filter(id => seriesById.has(id)));
  console.log('collided ids to inspect:', procIds.size);

  let healed = 0, clean = 0, renames = 0;
  for (const id of procIds) {
    const hidden = await readHiddenMoviesRow(id);
    if (!hidden) { clean++; continue; }
    const sr = seriesById.get(id);
    const patch = {};
    let title = hidden.title;

    /* Undo the 3 wrongly-applied title renames first. */
    const renamed = TITLE_RENAMES.find(t => t.to === title && sr.title === t.from);
    if (renamed) {
      const recovered = await recoverTitleFromFallback(hidden, sr);
      if (recovered) { patch.title = recovered; title = recovered; renames++; console.log('  id', id, ': restored title "' + recovered + '"'); }
      else console.log('  id', id, ': RENAME UNRECOVERED — title still "' + title + '" (dubber ' + hidden.dubber + ', year ' + hidden.year + ', desc ' + String(hidden.desc || '').slice(0, 60) + ')');
    }

    /* Recompute what the phases wrote for the SERIES title and heal it. */
    const sTitle = cleanTitleNoise(sr.title, sr.year);
    const sType = sr.type === 'series' ? 'tv' : 'movie';
    const wrong = junkIds.has(id) || trailerIds.includes(id) ? await tmdbLookup(sTitle, 'tv', sr.year) : null;
    if (wrong) {
      if (hidden.img && hidden.img === wrong.poster_url) {
        const own = await tmdbLookup(cleanTitleNoise(title, hidden.year), 'movie', hidden.year);
        patch.img = own && own.poster_url ? own.poster_url : '';
      }
      if (hidden.trailer && hidden.trailer === wrong.trailer_url) {
        const own = await tmdbLookup(cleanTitleNoise(title, hidden.year), 'movie', hidden.year);
        patch.trailer = own && own.trailer_url ? own.trailer_url : '';
      }
    }
    if (Object.keys(patch).length) {
      try { await updateTable('movies', id, patch); healed++; console.log('  healed M' + id, JSON.stringify(patch).slice(0, 110)); }
      catch (e) { console.log('  ERR M' + id, e.message.slice(0, 120)); }
    } else clean++;
    await sleep(250);
  }
  console.log('collateral done: healed', healed, '| clean', clean, '| renames restored', renames);
}

/* Recover a hidden row's true title from the fallback catalog using the
   fields my phases never touched: dubber + year + genre + desc. */
async function recoverTitleFromFallback(hidden, seriesRow) {
  const fb = JSON.parse(fs.readFileSync('data/catalog-fallback.json', 'utf8'));
  const all = fb.movies.concat(fb.series);
  const dubs = String(hidden.dubber || '').trim().toLowerCase();
  const year = hidden.year || null;
  const descWords = normTitle(hidden.desc || '').split(' ').filter(w => w.length > 5);
  const descSet = new Set(descWords);
  let best = null, bestScore = 0;
  for (const r of all) {
    if (dubs && String(r.dubber || '').trim().toLowerCase() !== dubs) continue;
    if (year && r.year && Number(r.year) !== Number(year)) continue;
    let score = 0;
    const words = normTitle(r.desc || '').split(' ');
    for (const w of words) if (descSet.has(w)) score++;
    if (score > bestScore) { bestScore = score; best = r; }
  }
  return best && bestScore >= 8 ? best.title : null;
}

/* ---------------- phase: series-posters ---------------- */
async function phaseSeriesPosters() {
  const { seriesRows } = await readTables();
  const junk = seriesRows.filter(r => JUNK_IMG_RE.test(r.img || ''));
  const empty = seriesRows.filter(r => !r.img && !JUNK_IMG_RE.test(r.img || ''));
  console.log('series junk posters:', junk.length, '| series missing poster:', empty.length);
  let fixed = 0, nulled = 0, errs = 0;
  for (const r of junk) {
    const clean = cleanTitleNoise(r.title, r.year);
    const hit = await tmdbLookup(clean, 'tv', r.year);
    const patch = { img: hit && hit.poster_url ? hit.poster_url : '' };
    if (hit && !r.year && hit.year) patch.year = hit.year;
    try { await updateTable('series', r.id, patch); patch.img ? fixed++ : nulled++; }
    catch (e) { errs++; console.log('  ERR S' + r.id, e.message.slice(0, 120)); }
    await sleep(300);
  }
  console.log('series-posters done: backfilled', fixed, '| nulled', nulled, '| errors', errs);
}

/* ---------------- phase: series-trailers ---------------- */
async function phaseSeriesTrailers() {
  const { seriesRows } = await readTables();
  const todo = seriesRows.filter(r => !r.trailer);
  console.log('series rows missing trailer:', todo.length);
  let found = 0, none = 0, errs = 0;
  for (const r of todo) {
    const clean = cleanTitleNoise(r.title, r.year);
    const hit = await tmdbLookup(clean, 'tv', r.year);
    const patch = {};
    if (hit && hit.trailer_url) patch.trailer = hit.trailer_url;
    if (hit && !r.year && hit.year) patch.year = hit.year;
    if (hit && !r.genre && hit.genre) patch.genre = hit.genre;
    if (Object.keys(patch).length) {
      try { await updateTable('series', r.id, patch); if (patch.trailer) found++; }
      catch (e) { errs++; console.log('  ERR S' + r.id, e.message.slice(0, 120)); }
    }
    if (hit && hit.trailer_url) found; else none++;
    await sleep(280);
  }
  console.log('series-trailers done: found', found, '| none', none, '| errors', errs);
}

/* ---------------- phase: titles-audit ---------------- */
const TITLE_FIXES = [
  ['Abominable (2019) - Mu Kinyarwanda', 'Abominable'],
  ['Jurassic World Rebirth (2025)', 'Jurassic World Rebirth'],
  ['Back on the Society (2021)', 'Back on the Society'],
  ['Jigsaw (2017)', 'Jigsaw'],
  ['Beautiful Disaster . Sankra Agasobanuye Mu Kinyarwanda', 'Beautiful Disaster'],
  ['Prey - Sankra Agasobanuye Mu Kinyarwanda', 'Prey'],
  ['A Man of Reason (2022) B', 'A Man of Reason B'],
];
async function phaseTitlesAudit() {
  const { moviesRows, seriesRows } = await readTables();
  for (const [from, to] of TITLE_FIXES) {
    const sr = seriesRows.find(r => r.title === from);
    if (!sr) { console.log('  "' + from + '": not a series row (safe)'); continue; }
    const mr = moviesRows.find(r => r.id === sr.id && r.title === to);
    if (mr) console.log('  COLLISION: movies id ' + mr.id + ' was renamed to "' + to + '" (original title lost) — needs manual review; desc: ' + String(mr.desc || '').slice(0, 90));
    else console.log('  "' + from + '": series row ok, no movies collision');
  }
}

/* ---------------- phase: movies-trailers ---------------- */
async function phaseMoviesTrailers() {
  const { moviesRows } = await readTables();
  const todo = moviesRows.filter(r => !r.trailer);
  console.log('movies rows missing trailer:', todo.length);
  let found = 0, none = 0, errs = 0;
  for (const r of todo) {
    const clean = cleanTitleNoise(r.title, r.year);
    const hit = await tmdbLookup(clean, 'movie', r.year);
    const patch = {};
    if (hit && hit.trailer_url) patch.trailer = hit.trailer_url;
    if (hit && !r.year && hit.year) patch.year = hit.year;
    if (hit && !r.genre && hit.genre) patch.genre = hit.genre;
    if (!r.img && hit && hit.poster_url) patch.img = hit.poster_url;
    if (Object.keys(patch).length) {
      try { await updateTable('movies', r.id, patch); if (patch.trailer) found++; }
      catch (e) { errs++; console.log('  ERR M' + r.id, e.message.slice(0, 120)); }
    }
    if (!(hit && hit.trailer_url)) none++;
    await sleep(280);
  }
  console.log('movies-trailers done: found', found, '| none', none, '| errors', errs);
}

const phases = { collateral: phaseCollateral, 'series-posters': phaseSeriesPosters, 'series-trailers': phaseSeriesTrailers, 'titles-audit': phaseTitlesAudit, 'movies-trailers': phaseMoviesTrailers };
if (!phases[phase]) { console.log('usage: node scripts/repair-tables.mjs <collateral|series-posters|series-trailers|titles-audit|movies-trailers>'); process.exit(1); }
if (!PIN) { console.log('set ADMIN_PIN env'); process.exit(1); }
await phases[phase]();
