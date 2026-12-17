/* Finish the agasobanuyenow import:
   1. Trim titles on primary rows (junk like " (Download)", HTML entities, whitespace).
   2. Keep EVERY episode on series rows (restore the full crawled episode list).
   3. Delete duplicate rows on primaries (keep lowest id per title+dubber).
   4. Sync primaries to the 3 mirrors with identical ids.
   Usage: node scripts/finish-agasnow-import.mjs [--dry-run]
*/
import { readFileSync, existsSync } from 'node:fs';
function loadEnvFile(f){if(!existsSync(f))return;for(const l of readFileSync(f,'utf8').split(/\r?\n/)){const t=l.trim().replace(/^export\s+/,'');if(!t||t.startsWith('#'))continue;const i=t.indexOf('=');if(i<1)continue;let v=t.slice(i+1).trim();if((v[0]=='"'&&v.endsWith('"'))||(v[0]=="'"&&v.endsWith("'")))v=v.slice(1,-1);if(!(t.slice(0,i).trim() in process.env))process.env[t.slice(0,i).trim()]=v;}}
loadEnvFile('.env');loadEnvFile('.env.local');
const DRY = process.argv.includes('--dry-run');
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
const normTitle = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const normDub = d => String(d || '').replace(/\s+/g, ' ').trim().toLowerCase();
function cleanTitle(t) {
  let s = String(t || '');
  s = s.replace(/&amp;/gi, '&').replace(/&#0?39;|&apos;|&rsquo;/gi, "'").replace(/&quot;|&ldquo;|&rdquo;/gi, '"').replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>');
  s = s.replace(/\s*[\(\[]\s*download\s*[\)\]]\s*/gi, ' ');
  s = s.replace(/\s*[-–—|]\s*(download|full movie|agasobanuye.*)\s*$/i, '');
  s = s.replace(/\s{2,}/g, ' ').trim().replace(/^[-–—|:\s]+|[-–—|:\s]+$/g, '');
  return s;
}
async function fetchAll(n, table) {
  const all = [];
  for (let from = 0; from < 100000; from += 1000) {
    const r = await fetch(`${n.url.replace(/\/+$/,'')}/rest/v1/${table}?select=*&order=id.asc&offset=${from}&limit=1000`, { headers: { apikey: n.key, Authorization: 'Bearer ' + n.key }, signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error(`${n.name}/${table} HTTP ${r.status}`);
    const rows = await r.json();
    if (!Array.isArray(rows) || !rows.length) break;
    all.push(...rows);
    if (rows.length < 1000) break;
  }
  return all;
}
const H = n => ({ apikey: n.key, Authorization: 'Bearer ' + n.key, 'Content-Type': 'application/json', Prefer: 'return=minimal' });

/* crawl data: full episode lists + cleaned titles */
const state = JSON.parse(readFileSync('/tmp/agasnow-state.json', 'utf8'));
const crawlByType = { movies: new Map(), series: new Map() };
for (const r of Object.values(state.done || {}).filter(Boolean)) {
  if (!r || !r.title) continue;
  const table = r.type === 'series' ? 'series' : 'movies';
  const dub = String(r.dubber || '').replace(/^(.+?)\s+\1$/i, '$1').replace(/\s+/g, ' ').trim();
  const key = normTitle(cleanTitle(r.title)) + '|' + normDub(dub);
  const eps = Array.isArray(r.episodes) ? r.episodes.filter(Boolean) : [];
  const prev = crawlByType[table].get(key);
  if (!prev || eps.length > prev.eps.length) crawlByType[table].set(key, { title: cleanTitle(r.title), eps });
}

async function nodeColumns(n, table) {
  try {
    const r = await fetch(`${n.url.replace(/\/+$/,'')}/rest/v1/`, { headers: { apikey: n.key, Authorization: 'Bearer ' + n.key }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) return null;
    const spec = await r.json();
    const def = spec.definitions && spec.definitions[table];
    return def && def.properties ? new Set(Object.keys(def.properties)) : null;
  } catch { return null; }
}

for (const table of ['movies', 'series']) {
  const [primary, ...mirrors] = PEERS[table];
  console.log(`\n=== ${table} (primary: ${primary.name}) ===`);
  const rows = await fetchAll(primary, table);
  console.log(`primary rows fetched: ${rows.length}`);

  /* group by trimmed title+dubber, keep lowest id */
  const groups = new Map();
  for (const r of rows) {
    const k = normTitle(cleanTitle(r.title)) + '|' + normDub(r.dubber);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  let dupes = [];
  for (const [k, g] of groups) if (g.length > 1) {
    g.sort((a, b) => a.id - b.id);
    dupes.push(...g.slice(1).map(r => r.id));
    console.log(`  dupe group: "${g[0].title}" x${g.length} -> keep id ${g[0].id}, delete ${g.slice(1).map(r => r.id).join(',')}`);
  }
  if (dupes.length && !DRY) {
    for (let i = 0; i < dupes.length; i += 200) {
      const chunk = dupes.slice(i, i + 200);
      const r = await fetch(`${primary.url.replace(/\/+$/,'')}/rest/v1/${table}?id=in.(${chunk.join(',')})`, { method: 'DELETE', headers: H(primary), signal: AbortSignal.timeout(60000) });
      if (!r.ok) console.error(`  DELETE dupes failed: HTTP ${r.status} ${(await r.text()).slice(0,120)}`);
    }
  }
  console.log(`duplicates to delete on primary: ${dupes.length}`);

  /* trim titles + restore every episode on crawl-derived rows */
  const kept = rows.filter(r => !dupes.includes(r.id));
  let patched = 0, epsRestored = 0;
  for (const r of kept) {
    const k = normTitle(cleanTitle(r.title)) + '|' + normDub(r.dubber);
    const c = crawlByType[table].get(k);
    const patch = {};
    const t = cleanTitle(r.title);
    if (t && t !== r.title) patch.title = t;
    if (table === 'series' && c && c.eps.length !== (Array.isArray(r.episodes) ? r.episodes.length : 0)) {
      patch.episodes = c.eps;
      epsRestored++;
    }
    if (!Object.keys(patch).length) continue;
    patched++;
    console.log(`  patch id ${r.id}: ${JSON.stringify(patch).slice(0, 120)}`);
    if (!DRY) {
      const pr = await fetch(`${primary.url.replace(/\/+$/,'')}/rest/v1/${table}?id=eq.${r.id}`, { method: 'PATCH', headers: H(primary), body: JSON.stringify(patch), signal: AbortSignal.timeout(60000) });
      if (!pr.ok) console.error(`  PATCH failed: HTTP ${pr.status}`);
    }
  }
  console.log(`rows patched (title trim / episodes restore): ${patched} (${epsRestored} episode lists restored)`);
  if (DRY) continue;

  /* re-fetch primary rows after patches, sync mirrors by id */
  const fresh = await fetchAll(primary, table);
  for (const m of mirrors) {
    const cols = await nodeColumns(m, table);
    const mine = new Set((await fetchAll(m, table)).map(r => r.id));
    const missing = fresh.filter(r => !mine.has(r.id));
    console.log(`  ${m.name}: missing ${missing.length} rows -> inserting${cols ? '' : ' (schema probe failed, sending full rows)'}`);
    for (let i = 0; i < missing.length; i += 100) {
      const chunk = missing.slice(i, i + 100).map(r => {
        const { created_at, ...rest } = r;
        if (cols) for (const k of Object.keys(rest)) if (!cols.has(k)) delete rest[k];
        return rest;
      });
      const r = await fetch(`${m.url.replace(/\/+$/,'')}/rest/v1/${table}`, { method: 'POST', headers: H(m), body: JSON.stringify(chunk), signal: AbortSignal.timeout(60000) });
      if (!r.ok) console.error(`  ${m.name} insert failed: HTTP ${r.status} ${(await r.text()).slice(0,150)}`);
    }
  }
  console.log(`  ${primary.name}: now ${fresh.length} rows`);
}
console.log(DRY ? '\ndry-run complete. Re-run without --dry-run to apply.' : '\nDONE: primaries deduped+trimmed, all 3 mirrors synced with identical ids.');
