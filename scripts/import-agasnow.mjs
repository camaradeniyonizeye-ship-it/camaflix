/* Import crawled agasobanuyenow rows into the four-peer catalog.
   Careful rules:
   - Junk filters: spam titles, anonsharing.com dead-domain links, #VALUE!
     garbage posters (cleared, not kept), rows with no working media link.
   - Dedupe by (normalized title + dubber) — inside the crawl, against the
     live DB, and across movie/series collisions (episode-backed series wins).
   - Four-way parallel insert with identical ids: primary first (server1 for
     movies, server2 for series), then the same explicit ids on the other
     three peers.
   Usage: node scripts/import-agasnow.mjs [--dry-run]
*/

import { readFileSync, existsSync, writeFileSync } from 'node:fs';

if (typeof fetch !== 'function') { console.error('Needs Node 18+'); process.exit(1); }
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
const DRY = process.argv.includes('--dry-run');

if (!existsSync('/tmp/agasnow-state.json')) { console.error('no crawl state /tmp/agasnow-state.json'); process.exit(1); }
const state = JSON.parse(readFileSync('/tmp/agasnow-state.json', 'utf8'));
const crawled = Object.values(state.done || {}).filter(Boolean);

const PEERS = {
  movies: [
    { name: 'server1', url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY, primary: true },
    { name: 'server2', url: process.env.SUPABASE_2_URL, key: process.env.SUPABASE_2_SERVICE_ROLE_KEY },
    { name: 'movies-mirror-2', url: process.env.SUPABASE_MOVIES_2_URL, key: process.env.SUPABASE_MOVIES_2_KEY },
    { name: 'series-mirror-2', url: process.env.SUPABASE_SERIES_2_URL, key: process.env.SUPABASE_SERIES_2_KEY }
  ],
  series: [
    { name: 'server2', url: process.env.SUPABASE_2_URL, key: process.env.SUPABASE_2_SERVICE_ROLE_KEY, primary: true },
    { name: 'server1', url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY },
    { name: 'movies-mirror-2', url: process.env.SUPABASE_MOVIES_2_URL, key: process.env.SUPABASE_MOVIES_2_KEY },
    { name: 'series-mirror-2', url: process.env.SUPABASE_SERIES_2_URL, key: process.env.SUPABASE_SERIES_2_KEY }
  ]
};
for (const t of Object.keys(PEERS)) PEERS[t] = PEERS[t].filter(n => n.url && n.key);

const normTitle = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const normDub = d => String(d || '').replace(/\s+/g, ' ').trim().toLowerCase();
const isDeadDomain = u => /anonsharing\.com/i.test(String(u || ''));
const badPoster = u => !u || /#VALUE!|placeholder|\/#|logo\.(png|jpe?g)/i.test(String(u));
const JUNK_TITLE = [/^home$/i, /^login$/i, /^page \d*/i, /^category/i, /^watch online$/i, /^click here$/i, /^download mp4$/i];

function rowScore(r) {
  let s = 0;
  if (/media\.agasobanuyenow\.com/i.test(String(r.downloadUrl || ''))) s += 5;
  if (String(r.watchUrl || '').trim()) s += 3;
  if (r.img && !badPoster(r.img)) s += 2;
  if (String(r.desc || '').trim()) s += 1;
  if (Array.isArray(r.episodes)) s += Math.min(5, r.episodes.length / 10);
  if (r.year) s += 1;
  return s;
}
function hasMedia(r) {
  const links = [r.watchUrl, r.downloadUrl, r.downloadOverride, ...(Array.isArray(r.episodes) ? r.episodes.flatMap(e => [e?.url, e?.downloadUrl]) : [])].filter(Boolean);
  return links.length > 0 && links.some(u => !isDeadDomain(u));
}

/* 1. Careful filters */
const dropped = { junkTitle: 0, deadLinks: 0, noMedia: 0 };
let cleaned = [];
for (const r of crawled) {
  const title = String(r.title || '').replace(/\s+/g, ' ').trim();
  if (title.length < 2 || JUNK_TITLE.some(p => p.test(title))) { dropped.junkTitle++; continue; }
  if (!hasMedia(r)) { dropped.noMedia++; continue; }
  if (isDeadDomain(r.watchUrl) && isDeadDomain(r.downloadUrl) && isDeadDomain(r.downloadOverride) && !(Array.isArray(r.episodes) && r.episodes.some(e => !isDeadDomain(e?.url || e?.downloadUrl)))) { dropped.deadLinks++; continue; }
  cleaned.push({
    title, type: r.type === 'series' ? 'series' : 'movie',
    slug: r.slug || '', dubber: String(r.dubber || '').replace(/^(.+?)\s+\1$/i, '$1').replace(/\s+/g, ' ').trim(),
    year: r.year ? parseInt(r.year, 10) || null : null,
    genre: String(r.genre || '').trim(), country: String(r.country || '').trim(),
    img: badPoster(r.img) ? '' : String(r.img || '').trim(),
    desc: String(r.desc || '').trim(), watchUrl: isDeadDomain(r.watchUrl) ? '' : String(r.watchUrl || '').trim(),
    downloadUrl: isDeadDomain(r.downloadUrl) ? '' : String(r.downloadUrl || '').trim(),
    downloadOverride: isDeadDomain(r.downloadOverride) ? '' : String(r.downloadOverride || '').trim(),
    episodes: Array.isArray(r.episodes) ? r.episodes.filter(e => e && (e.url || e.downloadUrl)).map(e => ({ num: e.num, season: e.season, title: e.title, url: isDeadDomain(e.url) ? '' : e.url, downloadUrl: isDeadDomain(e.downloadUrl) ? '' : e.downloadUrl })) : []
  });
}

/* 2. Dedupe by (title + dubber) inside the crawl — best row wins */
const byKey = new Map();
let crawlDupes = 0, typeCollisions = 0;
for (const r of cleaned) {
  const k = normTitle(r.title) + '|' + normDub(r.dubber);
  const prev = byKey.get(k);
  if (!prev) { byKey.set(k, r); continue; }
  if (prev.type !== r.type) {
    /* same title+dubber as both movie and series: keep the episode-backed one */
    typeCollisions++;
    const keepSeries = r.type === 'series' && r.episodes.length ? r : (prev.type === 'series' && prev.episodes.length ? prev : (rowScore(r) > rowScore(prev) ? r : prev));
    byKey.set(k, keepSeries);
    continue;
  }
  crawlDupes++;
  if (rowScore(r) > rowScore(prev)) byKey.set(k, r);
}
const unique = [...byKey.values()];

/* 3. Dedupe against the live DB (title + dubber) */
async function fetchAll(n, table) {
  const all = [];
  for (let from = 0; from < 200000; from += 1000) {
    const r = await fetch(`${n.url.replace(/\/+$/, '')}/rest/v1/${table}?select=id,title,dubber&order=id.asc&offset=${from}&limit=1000`, { headers: { apikey: n.key, Authorization: 'Bearer ' + n.key }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`${table} HTTP ${r.status}`);
    const rows = await r.json();
    if (!Array.isArray(rows) || !rows.length) break;
    all.push(...rows);
    if (rows.length < 1000) break;
  }
  return all;
}
const existing = new Set();
let dbRows = 0;
for (const [table, src] of [['movies', PEERS.movies[0]], ['series', PEERS.series[0]]]) {
  for (const r of await fetchAll(src, table)) {
    dbRows++;
    existing.add(normTitle(r.title) + '|' + normDub(r.dubber));
  }
}
const toImport = unique.filter(r => !existing.has(normTitle(r.title) + '|' + normDub(r.dubber)));
const already = unique.length - toImport.length;

console.log(`Crawl: ${crawled.length} rows`);
console.log(`Dropped: junk title=${dropped.junkTitle}, no working media=${dropped.noMedia}, dead-domain only=${dropped.deadLinks}`);
console.log(`Crawl-internal dupes merged (title+dubber): ${crawlDupes} | movie/series collisions resolved: ${typeCollisions}`);
console.log(`Unique after dedupe: ${unique.length} (movies=${unique.filter(r => r.type === 'movie').length}, series=${unique.filter(r => r.type === 'series').length})`);
console.log(`Already in DB (title+dubber match): ${already}`);
console.log(`TO IMPORT: ${toImport.length} (movies=${toImport.filter(r => r.type === 'movie').length}, series=${toImport.filter(r => r.type === 'series').length})`);
writeFileSync('/tmp/agasnow-import.json', JSON.stringify(toImport));
if (DRY) { console.log('dry-run: nothing written. Re-run without --dry-run to import.'); process.exit(0); }
if (!toImport.length) { console.log('nothing to import.'); process.exit(0); }

/* 4. Four-way import, identical ids */
const H = n => ({ apikey: n.key, Authorization: 'Bearer ' + n.key, 'Content-Type': 'application/json', Prefer: 'return=representation&select=id,title,dubber' });
const Hmin = n => ({ apikey: n.key, Authorization: 'Bearer ' + n.key, 'Content-Type': 'application/json', Prefer: 'return=minimal' });
async function nodeColumns(n, table) {
  try {
    const r = await fetch(`${n.url.replace(/\/+$/, '')}/rest/v1/`, { headers: { apikey: n.key, Authorization: 'Bearer ' + n.key }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) return null;
    const spec = await r.json();
    const def = spec.definitions && spec.definitions[table];
    return def && def.properties ? new Set(Object.keys(def.properties)) : null;
  } catch { return null; }
}
const mirrorCols = {};
const dbRow = r => ({
  title: r.title, type: r.type, year: r.year, genre: r.genre || null,
  genres: r.genre ? r.genre.split(',').map(g => g.trim()).filter(Boolean) : [],
  dubber: r.dubber || null, desc: r.desc || null, img: r.img || null,
  watchUrl: r.watchUrl || null, downloadUrl: r.downloadUrl || null,
  downloadOverride: r.downloadOverride || null,
  episodes: r.type === 'series' ? r.episodes : [],
  country: r.country || null, countries: r.country ? [r.country] : [],
  coming_soon: false
});

let imported = 0, errors = 0;
for (const type of ['movies', 'series']) {
  const rows = toImport.filter(r => (type === 'movies' ? 'movie' : 'series') === r.type);
  if (!rows.length) continue;
  const [primary, ...mirrors] = PEERS[type];
  for (let i = 0; i < rows.length; i += 100) {
    const batch = rows.slice(i, i + 100).map(dbRow);
    const r = await fetch(`${primary.url.replace(/\/+$/, '')}/rest/v1/${type}`, { method: 'POST', headers: Hmin(primary), body: JSON.stringify(batch), signal: AbortSignal.timeout(60000) });
    if (!r.ok) { errors += batch.length; console.error(`  ${primary.name} batch failed: HTTP ${r.status} ${(await r.text()).slice(0, 150)}`); continue; }
    /* select inserted rows back by title list (titles unique post-dedupe) */
    const titles = batch.map(b => `"${b.title.replace(/"/g, '""')}"`);
    const sel = await fetch(`${primary.url.replace(/\/+$/, '')}/rest/v1/${type}?select=id,title,dubber&title=in.(${encodeURIComponent(titles.join(','))})`, { headers: { apikey: primary.key, Authorization: 'Bearer ' + primary.key }, signal: AbortSignal.timeout(60000) });
    const back = sel.ok ? await sel.json() : [];
    const byKey = new Map(back.map(x => [normTitle(x.title) + '|' + normDub(x.dubber), x.id]));
    const withIds = batch.map(b => ({ ...b, id: byKey.get(normTitle(b.title) + '|' + normDub(b.dubber)) })).filter(b => b.id);
    errors += batch.length - withIds.length;
    for (const m of mirrors) {
      if (!mirrorCols[m.name + ":" + type]) mirrorCols[m.name + ":" + type] = await nodeColumns(m, type);
      const cols = mirrorCols[m.name + ":" + type];
      for (let j = 0; j < withIds.length; j += 100) {
        let chunk = withIds.slice(j, j + 100);
        if (cols) chunk = chunk.map(b => { const c = { ...b }; for (const k of Object.keys(c)) if (!cols.has(k)) delete c[k]; return c; });
        const mr = await fetch(`${m.url.replace(/\/+$/, '')}/rest/v1/${type}`, { method: 'POST', headers: Hmin(m), body: JSON.stringify(chunk), signal: AbortSignal.timeout(60000) });
        if (!mr.ok) { errors += chunk.length; console.error(`  ${m.name} mirror batch failed: HTTP ${mr.status} ${(await mr.text()).slice(0, 120)}`); }
      }
    }
    imported += withIds.length;
    process.stdout.write(`  ${type}: ${imported} imported\r`);
  }
}
console.log(`\nIMPORT COMPLETE: ${imported} rows into all ${PEERS.movies.length} peers, ${errors} errors.`);
if (errors) process.exit(1);
