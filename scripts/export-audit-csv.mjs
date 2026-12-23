/* Export the entire Camaflix catalog into batch CSV files under exports/
   for Notebook-based audits. Movies come from Server 1 (SUPABASE_URL),
   series from Server 2 (SUPABASE_2_URL), paginated 1,000 rows at a time so
   nothing is capped. The read-only mirrors (SUPABASE_MOVIES_2_* and
   SUPABASE_SERIES_2_* on Render/GitHub, or *_MIRROR_* locally) are exported
   into their own batch files with a primary-vs-mirror drift check. With no
   working credentials it falls back to data/catalog-fallback.json. Zero
   serverless functions touched — standalone node.
   Usage: node scripts/export-audit-csv.mjs [--batch-size=1000] */

import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

if (typeof fetch !== 'function') {
  console.error('Export failed: this script needs Node 18+ (built-in fetch). Your Node is ' + process.version + ' — upgrade and re-run.');
  process.exit(1);
}

const BATCH_SIZE = Math.max(1, parseInt((process.argv.find(a => a.startsWith('--batch-size=')) || '').split('=')[1] || '1000', 10) || 1000);
const EXPORTS_DIR = 'exports';
const FALLBACK_FILE = 'data/catalog-fallback.json';

const HEADERS = ['source_server','table_name','id','type','title','original_title','year','country','genre','dubber','season','episode','description','poster_url','backdrop_url','trailer_url','video_url','mirror_url','download_url','is_vip','created_at','updated_at'];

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

function firstOf(row, keys) {
  for (const k of keys) {
    const v = row[k];
    if (v !== undefined && v !== null && String(v).trim() !== '') return v;
  }
  return '';
}

function flatten(v) {
  if (v === undefined || v === null) return '';
  if (Array.isArray(v)) return v.map(flatten).filter(Boolean).join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function csvCell(v) {
  let s = flatten(v).replace(/\r\n?|\n+/g, ' ').trim();
  if (s.includes('"')) s = s.replace(/"/g, '""');
  if (s.includes('"') || s.includes(',') || s.includes(';')) s = '"' + s + '"';
  return s;
}

function toCsvRow(row) {
  return HEADERS.map(h => csvCell(row[h])).join(',');
}

async function fetchAllRows(base, key, table) {
  const all = [];
  const pageSize = 1000;
  for (let from = 0; from < 200000; from += pageSize) {
    const to = from + pageSize - 1;
    const url = `${base}/rest/v1/${table}?select=*&order=id.asc&offset=${from}&limit=${pageSize}`;
    const r = await fetch(url, {
      headers: { apikey: key, Authorization: 'Bearer ' + key },
      signal: AbortSignal.timeout(30000)
    });
    if (!r.ok) throw new Error(`${table} HTTP ${r.status} ${r.statusText}`);
    const rows = await r.json();
    if (!Array.isArray(rows)) throw new Error(`${table}: unexpected response`);
    all.push(...rows);
    process.stdout.write(`  ${table}: ${all.length} rows fetched\r`);
    if (rows.length < pageSize) break;
  }
  process.stdout.write('\n');
  return all;
}

function pickNode(envUrl, envKey, envKeyAlt, label) {
  const url = process.env[envUrl];
  const key = process.env[envKey] || process.env[envKeyAlt];
  if (url && key) return { label, url: url.replace(/\/+$/, ''), key };
  return null;
}

/* Mirror schemas use lowercase columns (watchurl, downloadoverride, ...);
   primaries use camelCase — probe every known variant per field. */
function mapRow(row, { source, table, fallbackType }) {
  const type = String(firstOf(row, ['type', 'kind']) || fallbackType || (table === 'series' ? 'series' : 'movie')).toLowerCase() === 'series' ? 'series' : 'movie';
  const vipRaw = firstOf(row, ['vip_url', 'vipUrl', 'vip', 'is_vip', 'is_vip']);
  const isVip = vipRaw !== '' && vipRaw !== 'false' && vipRaw !== '0' && vipRaw !== 'no';
  return {
    source_server: source,
    table_name: table,
    id: firstOf(row, ['id', 'movie_id']),
    type,
    title: firstOf(row, ['title', 'name']),
    original_title: firstOf(row, ['original_title', 'orig_title', 'originalTitle', 'originalname']),
    year: firstOf(row, ['year', 'release_year', 'releaseYear']),
    country: firstOf(row, ['country', 'countries']),
    genre: firstOf(row, ['genre', 'genres', 'category']),
    dubber: firstOf(row, ['dubber', 'interpreter', 'interpreter_name', 'umasobanuzi']),
    season: '',
    episode: '',
    description: firstOf(row, ['description', 'desc', 'plot', 'synopsis', 'overview']),
    poster_url: firstOf(row, ['poster_url', 'poster', 'img', 'image', 'thumbnail', 'poster_path', 'posterurl']),
    backdrop_url: firstOf(row, ['backdrop_url', 'backdrop', 'backdrop_path', 'backdropUrl']),
    trailer_url: firstOf(row, ['trailer_url', 'trailer', 'trailerUrl', 'youtube']),
    video_url: firstOf(row, ['video_url', 'watchUrl', 'watch_url', 'stream_url', 'link', 'url', 'videoUrl', 'streamUrl', 'watchurl', 'streamurl']),
    mirror_url: firstOf(row, ['mirror_url', 'mirrorUrl', 'mirror', 'downloadOverride', 'downloadoverride']),
    download_url: firstOf(row, ['download_url', 'downloadUrl', 'download', 'downloadurl']),
    is_vip: isVip ? 'true' : 'false',
    created_at: firstOf(row, ['created_at', 'createdAt', 'created']),
    updated_at: firstOf(row, ['updated_at', 'updatedAt', 'updated'])
  };
}

function mapEpisodes(seriesRow, { source, table }) {
  const eps = seriesRow.episodes || seriesRow.parts || seriesRow.partList;
  if (!Array.isArray(eps) || !eps.length) return [];
  const parent = mapRow(seriesRow, { source, table, fallbackType: 'series' });
  return eps.map((ep, i) => {
    const epObj = (ep && typeof ep === 'object') ? ep : { value: ep };
    const row = { ...parent };
    row.id = `${parent.id || parent.title}-e${i + 1}`;
    row.season = firstOf(epObj, ['season', 'part', 's']) || '';
    row.episode = firstOf(epObj, ['episode', 'num', 'n', 'e', 'title']) || (i + 1);
    const epVideo = firstOf(epObj, ['video_url', 'watchUrl', 'watch_url', 'stream_url', 'link', 'url', 'videoUrl', 'watchurl']);
    if (epVideo) row.video_url = epVideo;
    const epMirror = firstOf(epObj, ['mirror_url', 'mirrorUrl', 'mirror', 'downloadOverride', 'downloadoverride']);
    if (epMirror) row.mirror_url = epMirror;
    const epDl = firstOf(epObj, ['download_url', 'downloadUrl', 'download', 'downloadurl']);
    if (epDl) row.download_url = epDl;
    const epPoster = firstOf(epObj, ['poster_url', 'poster', 'img', 'image', 'thumbnail']);
    if (epPoster) row.poster_url = epPoster;
    return row;
  });
}

function clearExports() {
  mkdirSync(EXPORTS_DIR, { recursive: true });
  for (const f of readdirSync(EXPORTS_DIR)) {
    if (f.endsWith('.csv') || f === 'audit-summary.txt') {
      rmSync(join(EXPORTS_DIR, f));
    }
  }
}

function pad(n, width) {
  return String(n).padStart(width, '0');
}

function writeBatches(kind, rows) {
  const files = [];
  const width = Math.max(2, String(Math.max(1, Math.ceil(rows.length / BATCH_SIZE))).length);
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const chunk = rows.slice(i, i + BATCH_SIZE);
    const name = `${kind}-batch-${pad(i / BATCH_SIZE + 1, width)}.csv`;
    const body = '\uFEFF' + HEADERS.join(',') + '\n' + chunk.map(toCsvRow).join('\n') + '\n';
    writeFileSync(join(EXPORTS_DIR, name), body, 'utf8');
    files.push({ name, rows: chunk.length });
  }
  if (!rows.length) {
    const name = `${kind}-batch-01.csv`;
    writeFileSync(join(EXPORTS_DIR, name), '\uFEFF' + HEADERS.join(',') + '\n', 'utf8');
    files.push({ name, rows: 0 });
  }
  return files;
}

function missingCount(rows, field) {
  return rows.filter(r => !String(r[field] || '').trim()).length;
}

function normKey(title) {
  return String(title || '').toLowerCase().normalize('NFC').replace(/[^a-z0-9]+/g, ' ').trim();
}

function drift(primaryRows, mirrorRows) {
  const base = new Set(primaryRows.filter(r => !r.season && !r.episode).map(r => normKey(r.title) + '|' + r.type));
  const mir = new Set(mirrorRows.filter(r => !r.season && !r.episode).map(r => normKey(r.title) + '|' + r.type));
  let missingInMirror = 0;
  for (const k of base) if (!mir.has(k)) missingInMirror++;
  let extraInMirror = 0;
  for (const k of mir) if (!base.has(k)) extraInMirror++;
  return { primary: base.size, mirror: mir.size, missingInMirror, extraInMirror };
}

async function tryFetchTable(node, table, source, fallbackType) {
  try {
    console.log(`Fetching ${table} from ${node.label} (${new URL(node.url).host})...`);
    const raw = await fetchAllRows(node.url, node.key, table);
    const rows = raw.map(r => mapRow(r, { source, table, fallbackType }));
    rows.push(...raw.flatMap(r => mapEpisodes(r, { source, table })));
    return { rows, raw: raw.length, error: null };
  } catch (e) {
    console.log(`${table} fetch from ${node.label} failed: ${e.message}`);
    return { rows: [], raw: 0, error: e.message };
  }
}

async function main() {
  console.log(`Camaflix audit export — batch size ${BATCH_SIZE}`);
  const s1 = pickNode('SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY', 'server-1');
  const s2 = pickNode('SUPABASE_2_URL', 'SUPABASE_2_SERVICE_ROLE_KEY', 'SUPABASE_2_ANON_KEY', 'server-2');
  const mMovies = pickNode('SUPABASE_MOVIES_2_URL', 'SUPABASE_MOVIES_2_KEY', 'SUPABASE_MOVIES_2_ANON_KEY', 'movies-mirror-2')
    || pickNode('SUPABASE_MOVIES_MIRROR_URL', 'SUPABASE_MOVIES_MIRROR_KEY', 'SUPABASE_MOVIES_MIRROR_KEY', 'movies-mirror');
  const mSeries = pickNode('SUPABASE_SERIES_2_URL', 'SUPABASE_SERIES_2_KEY', 'SUPABASE_SERIES_2_ANON_KEY', 'series-mirror-2')
    || pickNode('SUPABASE_SERIES_MIRROR_URL', 'SUPABASE_SERIES_MIRROR_KEY', 'SUPABASE_SERIES_MIRROR_KEY', 'series-mirror');

  let movieRows = [];
  let seriesRows = [];
  const mirrorSets = [];
  const sourceNote = [];

  if (s1) {
    const res = await tryFetchTable(s1, 'movies', s1.label);
    movieRows = res.rows;
    if (!res.error) sourceNote.push(`movies: ${s1.label} (${new URL(s1.url).host}) — ${res.raw} rows`);
  } else {
    console.log('Server 1 credentials missing (SUPABASE_URL / service or anon key).');
  }

  const seriesNodes = s2 ? [s2, s1].filter(Boolean) : (s1 ? [s1] : []);
  for (const node of seriesNodes) {
    if (seriesRows.length) break;
    const res = await tryFetchTable(node, 'series', node.label, 'series');
    if (res.rows.length) {
      seriesRows = res.rows;
      if (!res.error) sourceNote.push(`series: ${node.label} (${new URL(node.url).host}) — ${res.raw} rows`);
    }
  }

  for (const [node, table, kind, primaryRows] of [
    [mMovies, 'movies', 'movies-mirror', movieRows],
    [mSeries, 'series', 'series-mirror', seriesRows]
  ]) {
    if (!node) { mirrorSets.push({ label: null, kind, rows: [], note: null }); continue; }
    const res = await tryFetchTable(node, table, node.label, table === 'series' ? 'series' : 'movie');
    mirrorSets.push({ label: node.label, kind, rows: res.rows, note: res.error ? `${node.label}: unreachable (${res.error}) — skipped` : `${node.label} (${new URL(node.url).host}) — ${res.raw} rows` });
    if (!res.error) sourceNote.push(`${table} mirror: ${node.label} (${new URL(node.url).host}) — ${res.raw} rows`);
  }

  if (!movieRows.length && !seriesRows.length) {
    console.log('No live data available — falling back to data/catalog-fallback.json');
    const fb = JSON.parse(readFileSync(FALLBACK_FILE, 'utf8'));
    const movies = (fb.movies || []).map(r => mapRow(r, { source: 'fallback-json', table: 'movies', fallbackType: 'movie' }));
    const series = (fb.series || []).map(r => mapRow(r, { source: 'fallback-json', table: 'series', fallbackType: 'series' }));
    const eps = (fb.series || []).flatMap(r => mapEpisodes(r, { source: 'fallback-json', table: 'series' }));
    movieRows = movies;
    seriesRows = [...series, ...eps];
    sourceNote.push(`fallback: data/catalog-fallback.json — ${movies.length} movies, ${series.length} series`);
  }

  clearExports();
  const movieFiles = writeBatches('movies', movieRows);
  const seriesFiles = writeBatches('series', seriesRows);
  const mirrorFiles = [];
  for (const m of mirrorSets) mirrorFiles.push(...writeBatches(m.kind, m.rows));

  const lines = [];
  lines.push('CAMAFLIX FILMS — FULL DATABASE AUDIT EXPORT');
  lines.push(`Generated: ${new Date().toISOString()}`);
  lines.push('');
  lines.push('== Sources ==');
  sourceNote.forEach(n => lines.push('- ' + n));
  lines.push('');
  lines.push('== Totals ==');
  lines.push(`Movies exported: ${movieRows.length}`);
  lines.push(`Series exported (rows incl. episodes): ${seriesRows.length}`);
  const mirrorTotal = mirrorSets.reduce((a, m) => a + m.rows.length, 0);
  lines.push(`Mirror rows exported: ${mirrorTotal}`);
  lines.push(`Combined total: ${movieRows.length + seriesRows.length + mirrorTotal}`);
  lines.push('');
  lines.push('== Movies batch files ==');
  for (const f of movieFiles) {
    const size = statSync(join(EXPORTS_DIR, f.name)).size;
    lines.push(`${f.name} — ${f.rows} rows — ${(size / 1024).toFixed(1)} KB`);
  }
  lines.push('');
  lines.push('== Series batch files ==');
  for (const f of seriesFiles) {
    const size = statSync(join(EXPORTS_DIR, f.name)).size;
    lines.push(`${f.name} — ${f.rows} rows — ${(size / 1024).toFixed(1)} KB`);
  }
  lines.push('');
  lines.push('== Mirror batch files ==');
  for (const f of mirrorFiles) {
    const size = statSync(join(EXPORTS_DIR, f.name)).size;
    lines.push(`${f.name} — ${f.rows} rows — ${(size / 1024).toFixed(1)} KB`);
  }
  lines.push('');
  lines.push('== Mirror drift (by normalized title + type, series rows only) ==');
  for (const m of mirrorSets) {
    if (!m.label) { lines.push(`${m.kind}: not configured (set SUPABASE_${m.kind.toUpperCase().replace(/-/g, '_')}_URL / _KEY) — skipped`); continue; }
    if (!m.rows.length) { lines.push(`${m.label}: empty or unreachable — skipped`); continue; }
    const primary = m.kind === 'movies-mirror' ? movieRows : seriesRows;
    const d = drift(primary, m.rows);
    lines.push(`${m.label}: primary ${d.primary} vs mirror ${d.mirror} — missing in mirror: ${d.missingInMirror}, extra in mirror: ${d.extraInMirror}`);
  }
  lines.push('');
  lines.push('== Missing-field counts (movies) ==');
  for (const field of ['video_url', 'poster_url', 'trailer_url', 'dubber', 'description']) {
    lines.push(`${field}: ${missingCount(movieRows, field)} of ${movieRows.length}`);
  }
  lines.push('');
  lines.push('== Missing-field counts (series) ==');
  for (const field of ['video_url', 'poster_url', 'trailer_url', 'dubber', 'description']) {
    lines.push(`${field}: ${missingCount(seriesRows, field)} of ${seriesRows.length}`);
  }
  const summary = lines.join('\n') + '\n';
  writeFileSync(join(EXPORTS_DIR, 'audit-summary.txt'), summary, 'utf8');

  console.log('\n' + summary);
  console.log(`Done: ${movieFiles.length} movie, ${seriesFiles.length} series, ${mirrorFiles.length} mirror batch file(s) in ${EXPORTS_DIR}/`);
}

main().catch(e => {
  const msg = String(e.message || e);
  console.error('Export failed: ' + msg);
  if (/HTTP 40[13]/.test(msg)) console.error('-> Your Supabase key was rejected. Check SUPABASE_SERVICE_ROLE_KEY / SUPABASE_2_SERVICE_ROLE_KEY in .env.local: one line each, full sb_secret_... value, no quotes.');
  else if (/HTTP 404/.test(msg)) console.error('-> Table not found on that server. Verify SUPABASE_URL / SUPABASE_2_URL point at the movies and series primaries.');
  else if (/ENOENT/.test(msg) && /catalog-fallback/.test(msg)) console.error('-> Run this from the repo root (the folder containing package.json): cd camaflix && npm run export:audit');
  else if (/timeout|ECONNRESET|ENOTFOUND|fetch failed/i.test(msg)) console.error('-> Network issue reaching Supabase. Re-run; the script resumes from scratch and falls back to data/catalog-fallback.json if both servers are unreachable.');
  process.exit(1);
});
