/* Seed the four-peer catalog: after supabase/four-peer-catalog.sql creates the
   missing tables, copy both tables to every node with ids preserved so all 4
   servers are identical and the read parity gate admits them automatically.
   Idempotent: existing ids are patched to match, missing ids are inserted.

   Usage: node scripts/seed-four-peers.mjs
*/

import { readFileSync, existsSync } from 'node:fs';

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

const MOVIES_SRC = { name: 'server1', url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY };
const SERIES_SRC = { name: 'server2', url: process.env.SUPABASE_2_URL, key: process.env.SUPABASE_2_SERVICE_ROLE_KEY };
const targets = [
  { table: 'movies', src: MOVIES_SRC, dsts: [
    { name: 'server2', url: process.env.SUPABASE_2_URL, key: process.env.SUPABASE_2_SERVICE_ROLE_KEY },
    { name: 'series-mirror-2', url: process.env.SUPABASE_SERIES_2_URL, key: process.env.SUPABASE_SERIES_2_KEY }
  ] },
  { table: 'series', src: SERIES_SRC, dsts: [
    { name: 'movies-mirror-2', url: process.env.SUPABASE_MOVIES_2_URL, key: process.env.SUPABASE_MOVIES_2_KEY }
  ] }
].filter(t => t.src?.url && t.src?.key && t.dsts.every(d => d.url && d.key));

async function fetchAll(n, table) {
  const all = [];
  for (let from = 0; from < 200000; from += 1000) {
    const r = await fetch(`${n.url.replace(/\/+$/, '')}/rest/v1/${table}?select=*&order=id.asc&offset=${from}&limit=1000`, { headers: { apikey: n.key, Authorization: 'Bearer ' + n.key }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`${n.name}/${table} HTTP ${r.status}`);
    const rows = await r.json();
    if (!Array.isArray(rows)) throw new Error('bad response');
    all.push(...rows);
    if (rows.length < 1000) break;
  }
  return all;
}
function norm(v) { return v === null || v === undefined ? null : (typeof v === 'object' ? JSON.stringify(v) : String(v)); }

let errs = 0;
for (const { table, src, dsts } of targets) {
  const srcRows = await fetchAll(src, table);
  console.log(`\n=== ${table}: source ${src.name} = ${srcRows.length} rows ===`);
  for (const dst of dsts) {
    let dstRows;
    try { dstRows = await fetchAll(dst, table); } catch (e) {
      console.error(`  ${dst.name}: table not ready — run supabase/four-peer-catalog.sql there first (${e.message})`);
      errs++; continue;
    }
    const byId = new Map(dstRows.map(r => [String(r.id), r]));
    let ins = 0, patch = 0;
    for (const row of srcRows) {
      const twin = byId.get(String(row.id));
      if (!twin) {
        const r = await fetch(`${dst.url.replace(/\/+$/, '')}/rest/v1/${table}`, { method: 'POST', headers: { apikey: dst.key, Authorization: 'Bearer ' + dst.key, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify(row), signal: AbortSignal.timeout(30000) });
        if (!r.ok) { errs++; console.error(`  ${dst.name} POST ${row.id} HTTP ${r.status}`); continue; }
        ins++;
      } else {
        const diff = {};
        for (const [k, v] of Object.entries(row)) { if (k === 'id') continue; if (norm(v) !== norm(twin[k])) diff[k] = v; }
        if (Object.keys(diff).length) {
          const r = await fetch(`${dst.url.replace(/\/+$/, '')}/rest/v1/${table}?id=eq.${encodeURIComponent(row.id)}`, { method: 'PATCH', headers: { apikey: dst.key, Authorization: 'Bearer ' + dst.key, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify(diff), signal: AbortSignal.timeout(30000) });
          if (!r.ok) { errs++; console.error(`  ${dst.name} PATCH ${row.id} HTTP ${r.status}`); continue; }
          patch++;
        }
      }
    }
    console.log(`  ${dst.name}: inserted=${ins} patched=${patch} (table now mirrors ${src.name})`);
  }
}
console.log(`\nSEED COMPLETE${errs ? ` with ${errs} errors` : ''}. Parity gate admits every node within 30 min (or restart the serverless functions to pick it up instantly).`);
if (errs) process.exit(1);
