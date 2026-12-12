/* Seed Server 2 (new Supabase org) with the series catalog.
   Reads series rows from data/catalog-fallback.json and upserts them into
   the public.series table on Server 2. Server 1 is never touched.

   Required env (Vercel + .env.local):
     SUPABASE_2_URL              new project URL
     SUPABASE_2_SERVICE_ROLE_KEY new project service_role key

   Run: node scripts/seed-server2-series.mjs
   After it finishes, run the setval line printed in the output inside the
   Server 2 SQL Editor. */

import { readFileSync } from 'node:fs';

const URL2 = process.env.SUPABASE_2_URL || '';
const KEY2 = process.env.SUPABASE_2_SERVICE_ROLE_KEY || '';
if (!URL2 || !KEY2) {
  console.error('Missing SUPABASE_2_URL or SUPABASE_2_SERVICE_ROLE_KEY in environment.');
  console.error('Copy both keys from the new Supabase project: Settings -> API.');
  process.exit(1);
}

/* Migration source: Server 1's live series table first (always the freshest
   truth), merged with the committed fallback JSON so titles that were never
   yet written to Server 1 (mujyosi batch) migrate too. DB rows win. */
const S1_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://tawnugozqkjukpchjehd.supabase.co';
const S1_ANON = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_yVYvE080G-suCy5cmjFPkw_iWxaKrGD';

async function readServer1Series() {
  const all = [];
  for (let off = 0; off < 60000; off += 1000) {
    try {
      const r = await fetch(S1_URL + '/rest/v1/series?select=*&order=id.asc&limit=1000&offset=' + off, {
        headers: { apikey: S1_ANON, Authorization: 'Bearer ' + S1_ANON },
        signal: AbortSignal.timeout(20000)
      });
      if (!r.ok) break;
      const rows = await r.json();
      all.push(...rows);
      if (rows.length < 1000) break;
    } catch (e) { break; }
  }
  return all;
}

console.log('reading Server 1 series...');
const dbRows = await readServer1Series();
const payload = JSON.parse(readFileSync('data/catalog-fallback.json', 'utf8'));

const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const byKey = new Map();
for (const r of payload.series || []) byKey.set(norm(r.title) + '|' + norm(r.dubber), { ...r, source: 'fallback' });
for (const r of dbRows) byKey.set(norm(r.title) + '|' + norm(r.dubber), r);
const rows = [...byKey.values()];
console.log('migration set:', rows.length, '(from Server 1:', dbRows.length, '| fallback-only:', rows.length - dbRows.length, ')');

function clean(row) {
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === undefined || v === null || v === '') continue;
    if (['hidden_reason', 'detail_url', 'source', 'slug'].includes(k)) continue;
    out[k] = v;
  }
  return out;
}

let ok = 0, failed = 0, idSkipped = 0, maxId = 0;
const CHUNK = 300;
for (let i = 0; i < rows.length; i += CHUNK) {
  const chunk = rows.slice(i, i + CHUNK).map(clean);
  const withIds = chunk.filter(r => Number.isInteger(r.id));
  const noIds = chunk.filter(r => !Number.isInteger(r.id));
  idSkipped += noIds.length;
  for (const r of withIds) if (r.id > maxId) maxId = r.id;
  const body = withIds.concat(noIds.map(r => { const { id, ...rest } = r; return rest; }));
  if (!body.length) continue;
  try {
    const r = await fetch(URL2 + '/rest/v1/series?onConflict=id', {
      method: 'POST',
      headers: { apikey: KEY2, Authorization: 'Bearer ' + KEY2, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000)
    });
    if (r.ok) {
      const saved = await r.json().catch(() => []);
      ok += Array.isArray(saved) ? saved.length : 0;
    } else {
      failed += body.length;
      const t = await r.text();
      console.log('CHUNK FAIL HTTP', r.status, '|', t.slice(0, 200));
    }
  } catch (e) { failed += body.length; console.log('CHUNK ERR', e.message); }
  process.stdout.write('  seeded ' + Math.min(i + CHUNK, rows.length) + '/' + rows.length + '\r');
}
console.log('');
console.log('seed done: saved', ok, '| failed', failed, '| rows without DB id (id assigned by Server 2):', idSkipped);
console.log('max explicit id:', maxId);
console.log('NEXT STEP - run in Server 2 SQL Editor:');
console.log("  select setval(pg_get_serial_sequence('public.series','id'), greatest((select max(id) from public.series), " + maxId + "));");
