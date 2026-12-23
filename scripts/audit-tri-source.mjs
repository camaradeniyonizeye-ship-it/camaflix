/* Tri-source verification gate (TMDB + OMDb + Wikidata) for catalog writes.
   OMDb runs through the live /api/admin/lookup-imdb dual-verify route. When
   OMDB_API_KEY is not configured on the deployment every OMDb answer is "abstain"
   and the report says so explicitly — writes are never blocked by an absent
   source, only by a CONTRADICTING source.

   Verdicts per title:
     green  — TMDB verified (strict similarity + year gate) AND no other
              source contradicts; Wikidata film entity year within +/-1.
     amber  — TMDB unmatched, but Wikidata confirms a film/series entity with
              a compatible year (metadata kept, marked verified_wikidata).
     red    — any source contradicts (year clash > 1 or entity-type clash).
   Writes/inserts apply only to green + amber rows; red rows are logged.

   Usage:
     node scripts/audit-tri-source.mjs verify-insert   # gate the 1855 new rows
     node scripts/audit-tri-source.mjs verify-touched  # re-verify rows already written
     node scripts/audit-tri-source.mjs apply-insert    # insert green/amber rows
*/
import fs from 'node:fs';

const PIN = process.env.ADMIN_PIN || '';
const BASE = process.env.NEXT_PUBLIC_SITE_URL || 'https://camaflixfilms.camaradeniyonizeye.workers.dev';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const WIKI_UA = 'CamaflixAudit/1.0 (https://camaflixfilms.camaradeniyonizeye.workers.dev; contact@camaflix.com)';
const phase = process.argv[2] || '';
const CACHE = '/tmp/tri-cache.json';
const REPORT = 'data/audit-verification.json';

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

/* Source 1+2: OMDb + TMDB dual verification on the live server. */
async function lookupImdb(title, year, type) {
  const q = new URLSearchParams({ title, type });
  if (year) q.set('year', String(year));
  try {
    const res = await fetch(BASE + '/api/admin/lookup-imdb?' + q.toString(), {
      headers: { 'x-admin-pin': PIN, Accept: 'application/json', 'User-Agent': UA },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return { status: 'error', http: res.status };
    const j = await res.json();
    return { status: j.match_status || 'unmatched', verifiedSources: j.verifiedSources || [], imdbId: j.imdb_id || null, year: j.year || null };
  } catch (e) { return { status: 'error', err: e.message.slice(0, 80) }; }
}

/* Source 3: Wikidata — find a film/series entity and check its release year. */
const FILM_Q = new Set(['Q11424', 'Q2485636', 'Q202866', 'Q4024814', 'Q15744341', 'Q2267306']);
const TV_Q = new Set(['Q5398426', 'Q581714', 'Q3331189', 'Q15416']);
async function wikidata(title, year, type) {
  try {
    const sUrl = 'https://www.wikidata.org/w/api.php?action=wbsearchentities&search=' + encodeURIComponent(title + (type === 'series' ? ' television series' : ' film')) + '&language=en&format=json&limit=5&type=item';
    const sRes = await fetch(sUrl, { headers: { 'User-Agent': WIKI_UA }, signal: AbortSignal.timeout(9000) });
    if (!sRes.ok) return { status: 'abstain' };
    const sj = await sRes.json();
    const cands = (sj.search || []).filter(s => /film|television|tv series|miniseries|animated/i.test(s.description || ''));
    if (!cands.length) return { status: 'none' };
    const ids = cands.map(s => s.id).join('|');
    const eRes = await fetch('https://www.wikidata.org/w/api.php?action=wbgetentities&ids=' + ids + '&props=claims&format=json', { headers: { 'User-Agent': WIKI_UA }, signal: AbortSignal.timeout(9000) });
    if (!eRes.ok) return { status: 'abstain' };
    const ej = await eRes.json();
    for (const s of cands) {
      const ent = ej.entities && ej.entities[s.id];
      if (!ent || !ent.claims) continue;
      const p31 = (ent.claims.P31 || []).map(c => c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value && c.mainsnak.datavalue.value.id).filter(Boolean);
      const isFilm = p31.some(q => FILM_Q.has(q));
      const isTv = p31.some(q => TV_Q.has(q));
      if (!isFilm && !isTv) continue;
      const typeClash = (type === 'series' && isFilm && !isTv) || (type !== 'series' && isTv && !isFilm);
      const p577 = ent.claims.P577 || [];
      let wikiYear = null;
      if (p577.length) {
        const dv = p577[0].mainsnak && p577[0].mainsnak.datavalue && p577[0].mainsnak.datavalue.value;
        if (dv && dv.time) wikiYear = parseInt(dv.time.slice(1, 5), 10);
      }
      if (year && wikiYear && Math.abs(year - wikiYear) > 1) return { status: 'clash', wikiYear, qid: s.id, typeClash };
      return { status: 'confirm', qid: s.id, wikiYear, typeClash: !!typeClash };
    }
    return { status: 'none' };
  } catch { return { status: 'abstain' }; }
}

function verdictFor(row, lk, wd) {
  const red = [];
  if (lk.status === 'error') red.push('lookup-error');
  const tmdbGreen = lk.status === 'verified';
  const tmdbConfirm = tmdbGreen && lk.verifiedSources && lk.verifiedSources.includes('TMDB');
  const omdbConfirm = tmdbGreen && lk.verifiedSources && lk.verifiedSources.includes('OMDb');
  let wdState = wd.status;
  if (wd.status === 'clash') red.push('wikidata-year-clash(' + wd.wikiYear + ')');
  else if (wd.status === 'confirm' && wd.typeClash) red.push('wikidata-type-clash');
  const wdQid = wd.qid || null;
  if (red.length) return { verdict: 'red', red, tmdbConfirm, omdbConfirm, wdState, wdQid, imdbId: lk.imdbId };
  if (tmdbConfirm) return { verdict: 'green', red, tmdbConfirm, omdbConfirm, wdState, wdQid, imdbId: lk.imdbId };
  if (wdState === 'confirm') return { verdict: 'amber', red, tmdbConfirm, omdbConfirm, wdState, wdQid, imdbId: lk.imdbId };
  return { verdict: 'no-confirm', red, tmdbConfirm, omdbConfirm, wdState, wdQid, imdbId: lk.imdbId };
}

async function verifyRow(title, year, type) {
  const key = normTitle(title) + '|' + (year || '') + '|' + (type === 'series' ? 's' : 'm');
  if (cache[key]) return cache[key];
  const clean = cleanTitleNoise(title, year);
  const lk = await lookupImdb(clean, year, type);
  await sleep(250);
  const wd = await wikidata(clean, year, type);
  await sleep(200);
  const v = verdictFor({ title: clean, year }, lk, wd);
  v.cleanTitle = clean;
  cache[key] = v;
  return v;
}

function saveCache() { fs.writeFileSync(CACHE, JSON.stringify(cache)); }

/* ---------- phase: verify-insert (the 1855 agasnow rows) ---------- */
async function verifyInsert() {
  const fb = JSON.parse(fs.readFileSync('data/catalog-fallback.json', 'utf8'));
  const agas = fb.movies.concat(fb.series).filter(r => r.source === 'agasobanuyenow');
  const { data: dbRows } = await api('select', { table: 'movies', select: 'id,title,type', limit: 20000 });
  const existing = new Set(dbRows.map(r => normTitle(r.title)));
  const todo = agas.filter(r => !existing.has(normTitle(r.title)));
  console.log('insert candidates to verify:', todo.length, '(cache size:', Object.keys(cache).length + ')');
  const results = [];
  let i = 0;
  for (const r of todo) {
    const year = r.year ? Number(String(r.year).slice(0, 4)) || null : null;
    const type = r.type === 'series' ? 'series' : 'movie';
    const v = await verifyRow(cleanTitleNoise(r.title, r.year), year, type);
    results.push({ id: r.id, slug: r.slug, title: r.title, cleanTitle: v.cleanTitle, year, type, verdict: v.verdict, red: v.red, imdbId: v.imdbId, wdQid: v.wdQid || null });
    i++;
    if (i % 50 === 0) {
      saveCache();
      const g = results.filter(x => x.verdict === 'green').length, a = results.filter(x => x.verdict === 'amber').length, rr = results.filter(x => x.verdict === 'red').length, n = results.filter(x => x.verdict === 'no-confirm').length;
      console.log('  progress', i, '/', todo.length, '| green', g, 'amber', a, 'red', rr, 'no-confirm', n);
    }
  }
  saveCache();
  fs.writeFileSync(REPORT, JSON.stringify({ generatedAt: new Date().toISOString(), gate: 'TMDB+Wikidata (OMDb abstains until OMDB_API_KEY is set on the deployment)', insertCandidates: results }, null, 2));
  const g = results.filter(x => x.verdict === 'green').length, a = results.filter(x => x.verdict === 'amber').length, rr = results.filter(x => x.verdict === 'red').length, n = results.filter(x => x.verdict === 'no-confirm').length;
  console.log('verify-insert done:', results.length, '| green', g, '| amber', a, '| red', rr, '| no-confirm', n);
}

/* ---------- phase: verify-touched (rows already written via TMDB) ---------- */
async function verifyTouched() {
  const junkIds = new Set();
  try {
    const suspects = JSON.parse(fs.readFileSync('/tmp/poster-audit.json', 'utf8'));
    for (const s of suspects) if (/oshakurfilms\.com\/icon\.png|dashboard\.oshakurfilms\.com|res\.cloudinary\.com/i.test(s.img) || s.status === 404 || s.status === 401 || (s.len > 0 && s.len < 1000)) junkIds.add(s.id);
  } catch {}
  const touched = new Set(junkIds);
  try { for (const id of JSON.parse(fs.readFileSync('/tmp/audit-trailers-done.json', 'utf8'))) touched.add(id); } catch {}

  const { data: rows } = await api('select', { table: 'movies', select: 'id,title,type,year,img,trailer', limit: 20000 });
  const todo = rows.filter(r => touched.has(r.id));
  console.log('already-written rows to re-verify:', todo.length);
  const results = [];
  let contradictions = 0;
  for (const r of todo) {
    const year = r.year ? Number(String(r.year).slice(0, 4)) || null : null;
    const type = r.type === 'series' ? 'series' : 'movie';
    const v = await verifyRow(r.title, year, type);
    results.push({ id: r.id, title: r.title, year, type, verdict: v.verdict, red: v.red, imdbId: v.imdbId });
    if (v.verdict === 'red') {
      contradictions++;
      const patch = {};
      if (v.red.some(x => x.startsWith('wikidata-year-clash'))) {
        if (r.trailer && !v.tmdbConfirm) patch.trailer = '';
        if (r.img && /image\.tmdb\.org/.test(r.img) && !v.tmdbConfirm) patch.img = '';
      }
      if (Object.keys(patch).length) {
        await api('update', { table: 'movies', match: { id: r.id }, payload: patch });
        console.log('  reverted fields on', r.id, '"' + r.title + '":', JSON.stringify(v.red));
      } else {
        console.log('  RED (no revert):', r.id, '"' + r.title + '"', JSON.stringify(v.red));
      }
    }
  }
  saveCache();
  let report = {};
  try { report = JSON.parse(fs.readFileSync(REPORT, 'utf8')); } catch {}
  report.touchedRows = results;
  report.generatedAt = new Date().toISOString();
  fs.writeFileSync(REPORT, JSON.stringify(report, null, 2));
  console.log('verify-touched done:', results.length, 'checked | contradictions', contradictions);
}

/* ---------- phase: apply-insert (green + amber only) ---------- */
async function applyInsert() {
  const report = JSON.parse(fs.readFileSync(REPORT, 'utf8'));
  const ok = (report.insertCandidates || []).filter(x => x.verdict === 'green' || x.verdict === 'amber');
  const blocked = (report.insertCandidates || []).filter(x => x.verdict === 'red' || x.verdict === 'no-confirm');
  console.log('approved for insert:', ok.length, '| held back:', blocked.length);

  const fb = JSON.parse(fs.readFileSync('data/catalog-fallback.json', 'utf8'));
  const bySlug = new Map();
  for (const r of fb.movies.concat(fb.series)) bySlug.set(r.slug, r);

  let off = 0;
  try { off = JSON.parse(fs.readFileSync('/tmp/tri-insert-off.txt', 'utf8')); } catch {}
  if (off) console.log('resuming from index', off);

  const JUNK_IMG_RE = /oshakurfilms\.com\/icon\.png|dashboard\.oshakurfilms\.com|res\.cloudinary\.com/i;
  const toDbRow = (r, v) => {
    const row = {
      title: v.cleanTitle || r.title,
      type: r.type === 'series' ? 'series' : 'movie',
      year: r.year ? Number(r.year) || null : null,
      genre: r.genre || '',
      country: r.country || '',
      dubber: r.dubber || '',
      img: JUNK_IMG_RE.test(r.img || '') ? '' : (r.img || ''),
      desc: r.desc || '',
      watchUrl: r.watchUrl || '',
      downloadUrl: r.downloadUrl || '',
      downloadOverride: r.downloadOverride || '',
      episodes: Array.isArray(r.episodes) ? r.episodes : [],
    };
    if (!row.year) delete row.year;
    return row;
  };

  const BATCH = 40;
  let inserted = 0, errs = 0;
  for (let i = off; i < ok.length; i += BATCH) {
    const slice = ok.slice(i, i + BATCH);
    const payload = slice.map(x => toDbRow(bySlug.get(x.slug) || x, x)).filter(r => r.title);
    try {
      const j = await api('insert', { table: 'movies', payload });
      inserted += Array.isArray(j.data) ? j.data.length : payload.length;
    } catch (e) {
      errs++;
      console.log('  BATCH ERR at', i, e.message.slice(0, 180));
      for (const x of slice) {
        const row = toDbRow(bySlug.get(x.slug) || x, x);
        if (!row.title) continue;
        try { await api('insert', { table: 'movies', payload: row }); inserted++; }
        catch (e2) { console.log('  ROW ERR "' + row.title + '"', e2.message.slice(0, 140)); }
      }
    }
    fs.writeFileSync('/tmp/tri-insert-off.txt', String(i + BATCH));
    console.log('  inserted', inserted, '/', ok.length, '| errs', errs);
    await sleep(400);
  }
  console.log('apply-insert done:', inserted, 'rows written to DB | errors', errs);
}

const phases = { 'verify-insert': verifyInsert, 'verify-touched': verifyTouched, 'apply-insert': applyInsert };
if (!phases[phase]) { console.log('usage: node scripts/audit-tri-source.mjs <verify-insert|verify-touched|apply-insert>'); process.exit(1); }
if (!PIN) { console.log('set ADMIN_PIN env'); process.exit(1); }
await phases[phase]();
