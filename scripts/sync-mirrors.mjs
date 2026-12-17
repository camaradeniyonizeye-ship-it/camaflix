/* Make the read mirrors exact copies of the restored primaries (mirrors are
   full peers — every primary change must land here in parallel too).
   - Backs up each mirror fully before touching it.
   - Deletes mirror rows that no longer exist on the primary.
   - PATCHes shared rows whose fields drifted from the primary.
   - POSTs primary rows missing on the mirror.
   Column shaping mirrors lib/api/admin.js shapeForMirror: case-insensitive
   column mapping via an OpenAPI probe.

   Usage: node scripts/sync-mirrors.mjs
*/

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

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

const jobs = [
  { label: 'movies-mirror-2', url: process.env.SUPABASE_MOVIES_2_URL, key: process.env.SUPABASE_MOVIES_2_KEY, table: 'movies', primaryUrl: process.env.SUPABASE_URL, primaryKey: process.env.SUPABASE_SERVICE_ROLE_KEY },
  { label: 'series-mirror-2', url: process.env.SUPABASE_SERIES_2_URL, key: process.env.SUPABASE_SERIES_2_KEY, table: 'series', primaryUrl: process.env.SUPABASE_2_URL, primaryKey: process.env.SUPABASE_2_SERVICE_ROLE_KEY }
].filter(j => j.url && j.key && j.primaryUrl && j.primaryKey);
if (!jobs.length) { console.error('ABORT: mirror or primary credentials missing.'); process.exit(1); }

const H = j => ({ apikey: j.key, Authorization: 'Bearer ' + j.key, 'Content-Type': 'application/json', Prefer: 'return=minimal' });
async function fetchAll(url, key, table, qs = '') {
  const all = [];
  for (let from = 0; from < 200000; from += 1000) {
    const r = await fetch(`${url.replace(/\/+$/, '')}/rest/v1/${table}?select=*&${qs}&order=id.asc&offset=${from}&limit=1000`.replace('?select=*&&', '?select=*&'), { headers: { apikey: key, Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`${table} HTTP ${r.status}`);
    const rows = await r.json();
    if (!Array.isArray(rows)) throw new Error('bad response');
    all.push(...rows);
    if (rows.length < 1000) break;
  }
  return all;
}
async function probeColumns(j) {
  const spec = await fetch(j.url.replace(/\/+$/, '') + '/rest/v1/', { headers: { apikey: j.key, Authorization: 'Bearer ' + j.key, Accept: 'application/openapi+json' }, signal: AbortSignal.timeout(10000) });
  if (!spec.ok) throw new Error('OpenAPI probe failed ' + spec.status);
  const def = (await spec.json()).definitions?.[j.table];
  const cols = def?.properties ? Object.keys(def.properties) : null;
  if (!cols?.length) throw new Error('no columns for ' + j.table);
  return cols;
}
function normVal(v) {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v) || typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

mkdirSync('backups', { recursive: true });
const ts = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
let totals = { del: 0, upd: 0, ins: 0, err: 0 };

for (const j of jobs) {
  console.log(`\n=== ${j.label} (${j.table}) ===`);
  const cols = await probeColumns(j);
  console.log(`  mirror columns (${cols.length}): ${cols.slice(0, 8).join(',')}${cols.length > 8 ? '...' : ''}`);

  const mirrorRows = await fetchAll(j.url, j.key, j.table);
  const primaryRows = await fetchAll(j.primaryUrl, j.primaryKey, j.table);
  console.log(`  mirror rows: ${mirrorRows.length} | primary rows: ${primaryRows.length}`);

  const bfile = join('backups', `mirror-pre-sync-${j.label}-${ts}.json`);
  writeFileSync(bfile, JSON.stringify({ created_at: new Date().toISOString(), mirror: j.label, rows: mirrorRows }));
  console.log(`  mirror backup: ${bfile}`);

  const lower = {}; cols.forEach(c => { lower[c.toLowerCase()] = c; });
  const pById = new Map(primaryRows.map(r => [String(r.id), r]));
  const mById = new Map(mirrorRows.map(r => [String(r.id), r]));

  const toDelete = [...mById.keys()].filter(id => !pById.has(id));
  for (let i = 0; i < toDelete.length; i += 500) {
    const chunk = toDelete.slice(i, i + 500);
    const r = await fetch(`${j.url.replace(/\/+$/, '')}/rest/v1/${j.table}?id=in.(${chunk.join(',')})`, { method: 'DELETE', headers: H(j), signal: AbortSignal.timeout(30000) });
    if (!r.ok) { totals.err++; console.error(`  DELETE batch failed: HTTP ${r.status}`); }
    else totals.del += chunk.length;
  }
  console.log(`  deleted ${totals.del} mirror rows missing from primary`);

  const toInsert = [];
  const patches = [];
  for (const [id, p] of pById) {
    const m = mById.get(id);
    if (!m) { toInsert.push(p); continue; }
    const patch = {};
    for (const [pf, pv] of Object.entries(p)) {
      if (pf === 'id' || pf === 'created_at') continue;
      const mc = lower[pf.toLowerCase()];
      if (!mc) continue;
      if (normVal(pv) !== normVal(m[mc])) patch[mc] = pv;
    }
    if (Object.keys(patch).length) patches.push({ id: p.id, patch });
  }
  console.log(`  drifted rows to patch: ${patches.length} | rows to insert: ${toInsert.length}`);

  let done = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (patches.length) {
      const { id, patch } = patches.shift();
      try {
        const r = await fetch(`${j.url.replace(/\/+$/, '')}/rest/v1/${j.table}?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', headers: H(j), body: JSON.stringify(patch), signal: AbortSignal.timeout(30000) });
        if (!r.ok) { totals.err++; console.error(`  PATCH ${id} failed: HTTP ${r.status} ${(await r.text()).slice(0, 120)}`); }
        else totals.upd++;
      } catch (e) { totals.err++; console.error(`  PATCH ${id} error: ${e.message}`); }
      if (++done % 50 === 0) process.stdout.write(`  patched ${done}\r`);
    }
  }));

  for (const p of toInsert) {
    const body = {};
    for (const c of cols) {
      if (c === 'id' || c === 'created_at') { if (c === 'id') body.id = p.id; continue; }
      const src = Object.keys(p).find(k => k.toLowerCase() === c.toLowerCase());
      if (src !== undefined) body[c] = p[src];
    }
    try {
      const r = await fetch(`${j.url.replace(/\/+$/, '')}/rest/v1/${j.table}`, { method: 'POST', headers: H(j), body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
      if (!r.ok) { totals.err++; console.error(`  POST ${p.id} failed: HTTP ${r.status} ${(await r.text()).slice(0, 120)}`); }
      else totals.ins++;
    } catch (e) { totals.err++; console.error(`  POST ${p.id} error: ${e.message}`); }
  }
  console.log(`  ${j.label} synced.`);
}

console.log(`\nMIRROR SYNC COMPLETE: ${totals.del} deleted, ${totals.upd} patched, ${totals.ins} inserted, ${totals.err} errors.`);
if (totals.err) process.exit(1);
