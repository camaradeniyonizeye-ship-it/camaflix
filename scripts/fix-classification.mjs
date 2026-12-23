/* Fix classification + parenting in the live DB.
   Evidence: the crawl catalog (data/catalog-fallback.json) records each
   title's true type; single-episode rows without series markers are movies.

     node scripts/fix-classification.mjs to-movies    # series rows that are movies
     node scripts/fix-classification.mjs parent-parts # merge Part B/C rows into parents
     node scripts/fix-classification.mjs parent-seasons # merge "X Season N" rows into parents
   Ids are referenced with the M#/S# convention. Every step checkpoints.
*/
import fs from 'node:fs';

const PIN = process.env.ADMIN_PIN || '';
const BASE = process.env.NEXT_PUBLIC_SITE_URL || 'https://camaflixfilms.camaradeniyonizeye.workers.dev';
const phase = process.argv[2] || '';
const PROGRESS = '/tmp/fix-class-progress.json';
const MOVED = '/tmp/fix-class-moved.json';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const norm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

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

function loadProgress() { try { return JSON.parse(fs.readFileSync(PROGRESS, 'utf8')); } catch { return { toMovies: [], parented: [], seasons: [] }; } }
function saveProgress(p) { fs.writeFileSync(PROGRESS, JSON.stringify(p)); }

async function readTables() {
  const { data: merged } = await api('select', { table: 'movies', select: 'id,title,type,year,genre,country,dubber,img,desc,trailer,watchUrl,downloadUrl,downloadOverride,episodes', limit: 20000 });
  const { data: seriesRows } = await api('select', { table: 'series', select: 'id,title,type,year,genre,country,dubber,img,desc,trailer,watchUrl,downloadUrl,downloadOverride,episodes', limit: 20000 });
  return { moviesRows: merged.filter(r => r.type !== 'series'), seriesRows };
}

/* Strip a trailing part suffix: "X B", "X 2B", "X Part 2", "X - Dubber B". */
function splitPartSuffix(title) {
  let t = String(title || '').trim();
  let part = null;
  const dubSplit = t.split(' - ');
  if (dubSplit.length > 1 && /[b-d]$/i.test(dubSplit[dubSplit.length - 1].trim())) {
    part = dubSplit.pop().trim().toUpperCase();
    t = dubSplit.join(' - ').trim();
  }
  let m = t.match(/^(.*?)\s*\b(\d{1,2})\s?([b-d])\b$/i);
  if (m) return { base: (m[1] + ' ' + m[2]).trim(), part: m[3].toUpperCase() };
  m = t.match(/^(.*?)\s*\bpart\s*([2-9])\b$/i);
  if (m) return { base: m[1].trim(), part: m[2] };
  m = t.match(/^(.*?)\s+([b-d])$/i);
  if (m) return { base: m[1].trim(), part: m[2].toUpperCase() };
  if (part) return { base: t, part };
  return { base: t, part: null };
}

/* ---------------- phase: to-movies ---------------- */
async function phaseToMovies() {
  const fb = JSON.parse(fs.readFileSync('data/catalog-fallback.json', 'utf8'));
  const fbByTitle = new Map(fb.movies.concat(fb.series).map(r => [norm(r.title), r]));
  const { moviesRows, seriesRows } = await readTables();
  const mvByTitle = new Map(moviesRows.map(r => [norm(r.title), r]));
  const progress = loadProgress();

  const targets = [];
  for (const r of seriesRows) {
    if (progress.toMovies.includes(r.id)) continue;
    const f = fbByTitle.get(norm(r.title));
    const eps = Array.isArray(r.episodes) ? r.episodes : [];
    const hasMulti = eps.length > 1;
    const hasSeasons = eps.some(e => e.season && Number(e.season) > 1);
    const titleMarker = /\bS\d{1,2}\b|season|\bE\d{1,3}\b|\bep(isode)?\s*\d/i.test(r.title);
    const isPart = splitPartSuffix(r.title).part !== null;
    let isMovie = false;
    if (f && f.type === 'movie') isMovie = true;
    else if (!f && !hasMulti && !hasSeasons && !titleMarker) isMovie = true;
    if (isMovie) targets.push({ row: r, isPart, f });
  }
  console.log('series rows to reclassify as movies:', targets.length);

  let moved = 0, merged_ = 0, errs = 0;
  for (const { row, isPart } of targets) {
    try {
      if (isPart) { console.log('  S' + row.id + ' "' + row.title + '" is a part row — left for parent-parts'); progress.toMovies.push(row.id); saveProgress(progress); continue; }
      const eps = Array.isArray(row.episodes) ? row.episodes : [];
      const first = eps[0] || {};
      const payload = {
        title: row.title,
        type: 'movie',
        year: row.year || null,
        genre: row.genre || '',
        country: row.country || '',
        dubber: row.dubber || '',
        img: row.img || '',
        desc: row.desc || '',
        trailer: row.trailer || '',
        watchUrl: row.watchUrl || first.url || '',
        downloadUrl: row.downloadUrl || first.dl || first.downloadUrl || '',
        downloadOverride: row.downloadOverride || '',
        episodes: [],
      };
      if (!payload.year) delete payload.year;
      const existing = mvByTitle.get(norm(row.title));
      if (existing) {
        const patch = {};
        if (!existing.watchUrl && payload.watchUrl) patch.watchUrl = payload.watchUrl;
        if (!existing.downloadUrl && payload.downloadUrl) patch.downloadUrl = payload.downloadUrl;
        if (!existing.img && payload.img) patch.img = payload.img;
        if (!existing.desc && payload.desc) patch.desc = payload.desc;
        if (Object.keys(patch).length) await api('update', { table: 'movies', match: { id: existing.id }, payload: patch });
        merged_++;
        console.log('  M' + existing.id + ' already exists; merged missing fields from S' + row.id);
      } else {
        const ins = await api('insert', { table: 'movies', payload });
        const newId = Array.isArray(ins.data) && ins.data[0] ? ins.data[0].id : null;
        moved++;
        console.log('  moved S' + row.id + ' "' + row.title + '" -> M' + newId);
      }
      await api('delete', { table: 'series', match: { id: row.id } });
      progress.toMovies.push(row.id);
      saveProgress(progress);
    } catch (e) {
      errs++;
      console.log('  ERR S' + row.id, e.message.slice(0, 150));
    }
    await sleep(250);
  }
  console.log('to-movies done: inserted', moved, '| merged into existing', merged_, '| errors', errs);
}

/* ---------------- phase: parent-parts ---------------- */
async function phaseParentParts() {
  const { moviesRows, seriesRows } = await readTables();
  const progress = loadProgress();
  const mvByTitle = new Map(moviesRows.map(r => [norm(r.title), r]));
  const done = new Set(progress.parented);

  const partRows = [];
  for (const r of moviesRows) { const s = splitPartSuffix(r.title); if (s.part) partRows.push({ row: r, base: s.base, part: s.part, table: 'movies' }); }
  for (const r of seriesRows) { const s = splitPartSuffix(r.title); if (s.part) partRows.push({ row: r, base: s.base, part: s.part, table: 'series' }); }
  console.log('part rows to parent:', partRows.length);

  let ok = 0, noParent = 0, errs = 0;
  for (const { row, base, part, table } of partRows) {
    const key = table + row.id;
    if (done.has(key)) continue;
    try {
      let parent = mvByTitle.get(norm(base));
      if (!parent) parent = moviesRows.find(r => norm(r.title).startsWith(norm(base) + ' ') && /^a$/i.test(splitPartSuffix(r.title).part || ''));
      if (!parent) { noParent++; console.log('  NO PARENT for "' + row.title + '" (base "' + base + '") — logged, not merged'); done.add(key); continue; }
      const eps = Array.isArray(parent.episodes) ? parent.episodes.slice() : [];
      if (eps.some(e => String(e.part || '').toUpperCase() === String(part).toUpperCase())) { done.add(key); continue; }
      const childEps = Array.isArray(row.episodes) ? row.episodes : [];
      const first = childEps[0] || {};
      eps.push({
        part: String(part).toUpperCase(),
        title: 'Part ' + String(part).toUpperCase(),
        num: eps.length + 1,
        url: row.watchUrl || first.url || '',
        watchUrl: row.watchUrl || first.url || '',
        dl: row.downloadUrl || first.dl || first.downloadUrl || '',
      });
      const patch = { episodes: eps };
      if (!parent.downloadUrl && (row.downloadUrl || first.dl)) patch.downloadUrl = row.downloadUrl || first.dl;
      await api('update', { table: 'movies', match: { id: parent.id }, payload: patch });
      await api('delete', { table, match: { id: row.id } });
      ok++;
      console.log('  parented ' + (table === 'series' ? 'S' : 'M') + row.id + ' "' + row.title + '" into M' + parent.id + ' "' + parent.title + '" as Part ' + String(part).toUpperCase());
      done.add(key);
      saveProgress(progress);
    } catch (e) {
      errs++;
      console.log('  ERR ' + (table === 'series' ? 'S' : 'M') + row.id, e.message.slice(0, 150));
    }
    await sleep(250);
  }
  progress.parented = [...done];
  saveProgress(progress);
  console.log('parent-parts done: merged', ok, '| no parent found', noParent, '| errors', errs);
}

/* ---------------- phase: parent-seasons ---------------- */
async function phaseParentSeasons() {
  const { seriesRows } = await readTables();
  const progress = loadProgress();
  const done = new Set(progress.seasons);
  const byBase = new Map();
  for (const r of seriesRows) {
    const m = String(r.title || '').match(/^(.*?)\s*[Ss]eason\s*(\d{1,2})$/);
    if (m) { const base = norm(m[1]); if (!byBase.has(base)) byBase.set(base, []); byBase.get(base).push({ row: r, season: Number(m[2]) }); }
  }
  let ok = 0, noParent = 0;
  for (const [base, group] of byBase) {
    const parent = seriesRows.find(r => norm(r.title) === base);
    if (!parent) { noParent += group.length; continue; }
    for (const { row, season } of group) {
      const key = 'S' + row.id;
      if (done.has(key)) continue;
      try {
        const eps = Array.isArray(parent.episodes) ? parent.episodes.slice() : [];
        const childEps = Array.isArray(row.episodes) ? row.episodes : [];
        for (const e of childEps) {
          eps.push({ ...e, season, title: e.title || ('Episode ' + (e.num || '')) });
        }
        await api('update', { table: 'series', match: { id: parent.id }, payload: { episodes: eps } });
        await api('delete', { table: 'series', match: { id: row.id } });
        ok++;
        console.log('  merged S' + row.id + ' "' + row.title + '" into S' + parent.id + ' "' + parent.title + '" (season ' + season + ', ' + childEps.length + ' eps)');
        done.add(key);
        saveProgress(progress);
        await sleep(250);
      } catch (e) { console.log('  ERR S' + row.id, e.message.slice(0, 150)); }
    }
  }
  progress.seasons = [...done];
  saveProgress(progress);
  console.log('parent-seasons done: merged', ok, '| no parent', noParent);
}

const phases = { 'to-movies': phaseToMovies, 'parent-parts': phaseParentParts, 'parent-seasons': phaseParentSeasons };
if (!phases[phase]) { console.log('usage: node scripts/fix-classification.mjs <to-movies|parent-parts|parent-seasons>'); process.exit(1); }
if (!PIN) { console.log('set ADMIN_PIN env'); process.exit(1); }
await phases[phase]();
