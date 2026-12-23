/* Full catalog audit + insert against the live DB via the admin API.
   Phases (run one at a time, all checkpoint-resumable):
     node scripts/audit-db-full.mjs posters   -> clean Shakur junk posters + TMDB backfill
     node scripts/audit-db-full.mjs trailers  -> backfill missing trailers/years via TMDB
     node scripts/audit-db-full.mjs titles    -> strip year/noise suffixes from titles
     node scripts/audit-db-full.mjs insert    -> insert new agasobanuyenow rows from fallback JSON
*/
import fs from 'node:fs';

const PIN = process.env.ADMIN_PIN || '';
const BASE = process.env.NEXT_PUBLIC_SITE_URL || 'https://camaflixfilms.camaradeniyonizeye.workers.dev';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const phase = process.argv[2] || '';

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

async function updateRow(table, id, patch) {
  const j = await api('update', { table, match: { id }, payload: patch });
  return Array.isArray(j.data) ? j.data.length : 0;
}

async function tmdb(query, type, year) {
  const q = new URLSearchParams({ query, type });
  if (year) q.set('year', String(year));
  try {
    const res = await fetch(BASE + '/api/tmdb?' + q.toString(), { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(9000) });
    if (!res.ok) return null;
    const j = await res.json();
    return j && j.poster_url !== undefined ? j : null;
  } catch { return null; }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const normTitle = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const JUNK_IMG_RE = /oshakurfilms\.com\/icon\.png|dashboard\.oshakurfilms\.com|res\.cloudinary\.com/i;

function cleanTitleNoise(title, year) {
  let t = String(title || '').trim();
  if (year) t = t.replace(/\s*[(\[](19|20)\d{2}[)\]]\s*/g, ' ');
  t = t.replace(/\s*[.\-–—]+\s*(Sankra\s+)?Agasobanuye.*$/i, '');
  t = t.replace(/\s*-\s*Mu Kinyarwanda\s*$/i, '');
  return t.replace(/\s{2,}/g, ' ').trim();
}

/* ---------------- phase: posters ---------------- */
async function phasePosters() {
  const suspects = JSON.parse(fs.readFileSync('/tmp/poster-audit.json', 'utf8'));
  const junk = suspects.filter(s => JUNK_IMG_RE.test(s.img) || s.status === 404 || s.status === 401 || (s.len > 0 && s.len < 1000));
  console.log('junk-poster rows to fix:', junk.length);
  let fixed = 0, nulled = 0, errs = 0;
  for (const s of junk) {
    const clean = cleanTitleNoise(s.title, s.year);
    const type = s.type === 'series' ? 'tv' : 'movie';
    const hit = await tmdb(clean, type, s.year);
    const patch = {};
    if (hit && hit.poster_url) patch.img = hit.poster_url;
    else patch.img = '';
    if (hit && !s.year && hit.year) patch.year = hit.year;
    try {
      await updateRow('movies', s.id, patch);
      if (patch.img) fixed++; else nulled++;
    } catch (e) { errs++; console.log('  ERR id', s.id, e.message.slice(0, 120)); }
    await sleep(350);
  }
  console.log('posters done: backfilled', fixed, '| nulled', nulled, '| errors', errs);
}

/* ---------------- phase: trailers ---------------- */
async function phaseTrailers() {
  let doneList = [];

  const { data: rows } = await api('select', { table: 'movies', select: 'id,title,type,year,genre,img,trailer', limit: 20000 });
  const todo = rows.filter(r => !r.trailer && !doneList.includes(r.id));
  console.log('rows missing trailer:', todo.length, '(already done:', doneList.length + ')');
  let found = 0, missing = 0, errs = 0;
  for (const r of todo) {
    const clean = cleanTitleNoise(r.title, r.year);
    const type = r.type === 'series' ? 'tv' : 'movie';
    const hit = await tmdb(clean, type, r.year);
    if (hit) {
      const patch = {};
      if (hit.trailer_url) patch.trailer = hit.trailer_url;
      if (!r.year && hit.year) patch.year = hit.year;
      if (!r.genre && hit.genre) patch.genre = hit.genre;
      if (!r.img && hit.poster_url) patch.img = hit.poster_url;
      if (Object.keys(patch).length) {
        try { await updateRow('movies', r.id, patch); } catch (e) { errs++; console.log('  ERR id', r.id, e.message.slice(0, 120)); }
      }
      if (patch.trailer) found++; else missing++;
    } else missing++;
    doneList.push(r.id);
    if (doneList.length % 40 === 0) {
      fs.writeFileSync('/tmp/audit-trailers-done.json', JSON.stringify(doneList));
      console.log('  progress', doneList.length, '| trailers found', found, '| none', missing, '| errs', errs);
    }
    await sleep(350);
  }
  fs.writeFileSync('/tmp/audit-trailers-done.json', JSON.stringify(doneList));
  console.log('trailers done: found', found, '| none on TMDB', missing, '| errors', errs);
}

/* ---------------- phase: titles ---------------- */
async function phaseTitles() {
  const { data: rows } = await api('select', { table: 'movies', select: 'id,title,year', limit: 20000 });
  const fixes = [];
  for (const r of rows) {
    const clean = cleanTitleNoise(r.title, r.year);
    if (clean && clean !== String(r.title || '').trim()) fixes.push({ id: r.id, from: r.title, to: clean });
  }
  console.log('title fixes:', fixes.length);
  for (const f of fixes.slice(0, 80)) console.log('  "' + f.from + '" -> "' + f.to + '"');
  let ok = 0, errs = 0;
  for (const f of fixes) {
    try { await updateRow('movies', f.id, { title: f.to }); ok++; }
    catch (e) { errs++; console.log('  ERR id', f.id, e.message.slice(0, 120)); }
    await sleep(120);
  }
  console.log('titles done: updated', ok, '| errors', errs);
}

/* ---------------- phase: insert ---------------- */
async function phaseInsert() {
  const fb = JSON.parse(fs.readFileSync('data/catalog-fallback.json', 'utf8'));
  const agas = fb.movies.concat(fb.series).filter(r => r.source === 'agasobanuyenow');
  console.log('agasnow rows in fallback:', agas.length);

  const { data: dbRows } = await api('select', { table: 'movies', select: 'id,title,type', limit: 20000 });
  const existing = new Set(dbRows.map(r => normTitle(r.title)));
  const newRows = agas.filter(r => !existing.has(normTitle(r.title)));
  console.log('not yet in DB:', newRows.length);

  let off = 0;
  try { off = JSON.parse(fs.readFileSync('/tmp/audit-insert-off.txt', 'utf8')); } catch {}
  if (off) console.log('resuming from offset', off);

  const toDbRow = r => {
    const img = JUNK_IMG_RE.test(r.img || '') ? '' : (r.img || '');
    const row = {
      title: cleanTitleNoise(r.title, r.year) || r.title,
      type: r.type === 'series' ? 'series' : 'movie',
      year: r.year ? Number(r.year) || null : null,
      genre: r.genre || '',
      country: r.country || '',
      dubber: r.dubber || '',
      img,
      desc: r.desc || '',
      watchUrl: r.watchUrl || '',
      downloadUrl: r.downloadUrl || '',
      downloadOverride: r.downloadOverride || '',
      episodes: Array.isArray(r.episodes) ? r.episodes : [],
    };
    if (!row.year) delete row.year;
    return row;
  };

  const BATCH = 50;
  let inserted = 0, errs = 0;
  for (let i = off; i < newRows.length; i += BATCH) {
    const batch = newRows.slice(i, i + BATCH).map(toDbRow);
    try {
      const j = await api('insert', { table: 'movies', payload: batch });
      inserted += Array.isArray(j.data) ? j.data.length : batch.length;
    } catch (e) {
      errs++;
      console.log('  BATCH ERR at', i, e.message.slice(0, 200));
      try {
        for (const row of batch) {
          try { await api('insert', { table: 'movies', payload: row }); inserted++; }
          catch (e2) { console.log('  ROW ERR "' + row.title + '"', e2.message.slice(0, 140)); }
        }
      } catch {}
    }
    fs.writeFileSync('/tmp/audit-insert-off.txt', String(i + BATCH));
    console.log('  inserted', inserted, '/', newRows.length, '| errs', errs);
    await sleep(400);
  }
  console.log('insert done:', inserted, 'new rows | errors', errs);
}

const phases = { posters: phasePosters, trailers: phaseTrailers, titles: phaseTitles, insert: phaseInsert };
if (!phases[phase]) {
  console.log('usage: node scripts/audit-db-full.mjs <posters|trailers|titles|insert>');
  process.exit(1);
}
if (!PIN) { console.log('set ADMIN_PIN env'); process.exit(1); }
await phases[phase]();
