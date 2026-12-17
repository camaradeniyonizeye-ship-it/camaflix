/* Restore Server 1 (movies) + Server 2 (series) to an exact backup snapshot.
   Deletes rows created after the snapshot, re-inserts rows deleted since,
   and PATCHes every changed row back to its snapshot values. Writes a fresh
   pre-restore backup first so the operation is always reversible.

   Usage: node scripts/restore-from-backup.mjs --backup=backups/full-backup-<ts>.json
*/

import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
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

const backupArg = (process.argv.find(a => a.startsWith('--backup=')) || '').split('=').slice(1).join('=');
if (!backupArg || !existsSync(backupArg)) {
  console.error('ABORT: pass --backup=backups/full-backup-<timestamp>.json (existing file).');
  process.exit(1);
}
const backup = JSON.parse(readFileSync(backupArg, 'utf8'));
if (!Array.isArray(backup.movies) || !Array.isArray(backup.series) || !backup.movies.length) {
  console.error('ABORT: backup file has no movies/series arrays.');
  process.exit(1);
}

const nodes = {
  movies: { url: process.env.SUPABASE_URL.replace(/\/+$/, ''), key: process.env.SUPABASE_SERVICE_ROLE_KEY, table: 'movies' },
  series: { url: process.env.SUPABASE_2_URL.replace(/\/+$/, ''), key: process.env.SUPABASE_2_SERVICE_ROLE_KEY, table: 'series' }
};

async function fetchAll(node) {
  const all = [];
  for (let from = 0; from < 200000; from += 1000) {
    const r = await fetch(`${node.url}/rest/v1/${node.table}?select=*&order=id.asc&offset=${from}&limit=1000`, {
      headers: { apikey: node.key, Authorization: 'Bearer ' + node.key },
      signal: AbortSignal.timeout(30000)
    });
    if (!r.ok) throw new Error(`${node.table} HTTP ${r.status}`);
    const rows = await r.json();
    if (!Array.isArray(rows)) throw new Error(`${node.table}: bad response`);
    all.push(...rows);
    if (rows.length < 1000) break;
  }
  return all;
}

function stable(v) { return JSON.stringify(v, Object.keys(v || {}).sort()); }

async function rest(node, method, qs, body) {
  const r = await fetch(`${node.url}/rest/v1/${node.table}${qs}`, {
    method,
    headers: { apikey: node.key, Authorization: 'Bearer ' + node.key, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000)
  });
  if (!r.ok) throw new Error(`${method} ${node.table} ${qs} -> HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

console.log(`RESTORE from ${backupArg}`);
console.log(`  snapshot: movies=${backup.movies.length}, series=${backup.series.length} (taken ${backup.created_at})`);

const current = {};
for (const t of ['movies', 'series']) {
  process.stdout.write(`  fetching current ${t}...\r`);
  current[t] = await fetchAll(nodes[t]);
  process.stdout.write(`  current ${t}: ${current[t].length} rows\n`);
}

/* Pre-restore safety backup — the only way back if this restore is wrong. */
mkdirSync('backups', { recursive: true });
const ts = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
const preFile = join('backups', `pre-restore-${ts}.json`);
writeFileSync(preFile, JSON.stringify({
  created_at: new Date().toISOString(),
  restored_from: backupArg,
  movies: current.movies,
  series: current.series
}));
console.log(`Pre-restore backup saved: ${preFile} (${(statSync(preFile).size / 1048576).toFixed(1)} MB)`);

let totalDel = 0, totalIns = 0, totalUpd = 0, errors = 0;
for (const t of ['movies', 'series']) {
  const node = nodes[t];
  const snap = new Map(backup[t].map(r => [String(r.id), r]));
  const cur = new Map(current[t].map(r => [String(r.id), r]));

  const toDelete = [...cur.keys()].filter(id => !snap.has(id));
  const toInsert = [...snap.keys()].filter(id => !cur.has(id)).map(id => snap.get(id));
  const toUpdate = [...snap.keys()].filter(id => cur.has(id) && stable(snap.get(id)) !== stable(cur.get(id))).map(id => snap.get(id));

  console.log(`\n${t}: snapshot=${snap.size} current=${cur.size} | delete=${toDelete.length} insert=${toInsert.length} revert=${toUpdate.length}`);

  let done = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (toUpdate.length) {
      const row = toUpdate.shift();
      try { await rest(node, 'PATCH', `?id=eq.${encodeURIComponent(row.id)}`, row); } catch (e) { errors++; console.error('  revert failed:', e.message); }
      if (++done % 250 === 0) process.stdout.write(`  reverted ${done}\r`);
    }
  }));
  for (const row of toDelete) {
    try { await rest(node, 'DELETE', `?id=eq.${encodeURIComponent(row.id)}`); totalDel++; } catch (e) { errors++; console.error('  delete failed:', e.message); }
  }
  for (const row of toInsert) {
    try { await rest(node, 'POST', '', row); totalIns++; } catch (e) { errors++; console.error('  insert failed:', e.message); }
  }
  totalUpd += done;
  console.log(`  ${t} done: ${totalDel} deleted so far, ${totalIns} inserted so far, ${done} reverted`);
}

console.log(`\nRESTORE COMPLETE: ${totalDel} deleted, ${totalIns} re-inserted, ${totalUpd} reverted, ${errors} errors.`);
console.log('Verify with: node scripts/export-audit-csv.mjs  (or re-fetch counts)');
if (errors) process.exit(1);
