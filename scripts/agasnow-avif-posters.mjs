/* Agasnow poster pass: fetch avif posters for every title.
   - Rows whose img is an img.agasobanuyenow.com cover get their avif variant
     probed (cover-640.avif / posters/*-poster.avif) and switched to avif when
     it actually loads (200 image/avif). Working jpg kept as fallback.
   - Rows with an empty img but an agasnow slug get their poster fetched from
     the detail page og:image (jpg) with the same avif upgrade.
   - Updates go to ALL four peers with identical ids.
   Usage: node scripts/agasnow-avif-posters.mjs [--dry-run]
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
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36', Referer: 'https://agasobanuyenow.com/', Accept: 'image/avif,image/webp,image/*,*/*;q=0.8' };
async function probeImg(u) {
  if (!u) return false;
  try { const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(12000) }); return r.status === 200 && /image\/avif/i.test(r.headers.get('content-type') || ''); } catch { return false; }
}
async function fetchImg(u) {
  try { const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(15000) }); const m = String(r.headers.get('content-type') || '').match(/image\/(avif|jpe?g|webp)/i); return r.ok && m ? u : ''; } catch { return ''; }
}
function avifCandidates(img, isTv) {
  const out = [];
  const m = String(img || '').match(/^(https:\/\/img\.agasobanuyenow\.com\/assets\/images\/)movies\/covers\/(.+)-cover\.jpg(\?.*)?$/i);
  if (m) { out.push(`${m[1]}movies/covers/${m[2]}-cover-640.avif`); out.push(`${m[1]}movies/posters/${m[2]}-poster.avif`); }
  const t = String(img || '').match(/^(https:\/\/img\.agasobanuyenow\.com\/assets\/images\/)tv-shows\/covers\/(.+)-cover\.jpg(\?.*)?$/i);
  if (t) { out.push(`${t[1]}tv-shows/covers/${t[2]}-cover-640.avif`); out.push(`${t[1]}tv-shows/posters/${t[2]}-poster.avif`); }
  return out;
}
function slugOf(r, table) {
  const w = String(r.watchUrl || '');
  let m = w.match(/\/embed\/movie\/([^/]+)/i);
  if (m) return decodeURIComponent(m[1]);
  m = w.match(/\/embed\/tv\/([^/]+)/i) || (table === 'series' ? String(JSON.stringify(r.episodes || [])).match(/\/embed\/tv\/([^/]+)/i) : null);
  return m ? decodeURIComponent(m[1]) : '';
}
async function fetchAll(n, table, cols) {
  const all = [];
  for (let from = 0; from < 100000; from += 1000) {
    const r = await fetch(`${n.url.replace(/\/+$/,'')}/rest/v1/${table}?select=${cols}&order=id.asc&offset=${from}&limit=1000`, { headers: { apikey: n.key, Authorization: 'Bearer ' + n.key }, signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error(`${n.name}/${table} HTTP ${r.status}`);
    const rows = await r.json();
    if (!Array.isArray(rows) || !rows.length) break;
    all.push(...rows);
    if (rows.length < 1000) break;
  }
  return all;
}
const H = n => ({ apikey: n.key, Authorization: 'Bearer ' + n.key, 'Content-Type': 'application/json', Prefer: 'return=minimal' });
async function pool(items, worker, size = 10) {
  let i = 0;
  const run = async () => { while (i < items.length) { const it = items[i++]; await worker(it); } };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, run));
}

for (const table of ['movies', 'series']) {
  const [primary, ...mirrors] = PEERS[table];
  console.log(`\n=== ${table} posters (primary: ${primary.name}) ===`);
  const rows = await fetchAll(primary, table, 'id,title,img,watchUrl,episodes');
  const updates = [];
  let avifUpgraded = 0, jpgKept = 0, filled = 0;

  /* map of crawl posters for empty-img fill */
  let crawlPosters = new Map();
  if (existsSync('/tmp/agasnow-state.json')) {
    const state = JSON.parse(readFileSync('/tmp/agasnow-state.json', 'utf8'));
    for (const r of Object.values(state.done || {}).filter(Boolean)) {
      if (r && r.img && String(r.img).trim()) crawlPosters.set(r.slug, r.img);
    }
  }

  await pool(rows.filter(r => (String(r.img || '').trim() && /img\.agasobanuyenow\.com/i.test(r.img)) || !String(r.img || '').trim()).slice(), async (r) => {
    const img = String(r.img || '').trim();
    const isTv = table === 'series';
    if (img) {
      const cands = avifCandidates(img, isTv);
      let avif = '';
      for (const c of cands) { if (await probeImg(c)) { avif = c; break; } }
      if (avif) { updates.push({ id: r.id, img: avif }); avifUpgraded++; }
      else jpgKept++;
    } else {
      const slug = slugOf(r, table);
      const poster = crawlPosters.get(slug) || '';
      if (poster) {
        const cands = avifCandidates(poster, isTv);
        let final = '';
        for (const c of cands) { if (await probeImg(c)) { final = c; break; } }
        if (!final) final = await fetchImg(poster);
        if (final) { updates.push({ id: r.id, img: final }); filled++; }
      }
    }
  }, 12);
  console.log(`avif upgrades: ${avifUpgraded}, jpg kept (no avif variant): ${jpgKept}, empty posters filled from crawl: ${filled}`);
  if (DRY) { console.log('dry-run: nothing written.'); continue; }
  await pool(updates, async (u) => {
    for (const n of PEERS[table]) {
      const r = await fetch(`${n.url.replace(/\/+$/,'')}/rest/v1/${table}?id=eq.${u.id}`, { method: 'PATCH', headers: H(n), body: JSON.stringify({ img: u.img }), signal: AbortSignal.timeout(30000) });
      if (!r.ok) console.error(`  PATCH ${n.name} id ${u.id} failed: HTTP ${r.status}`);
    }
  }, 8);
  console.log(`posters updated on all ${PEERS[table].length} peers: ${updates.length}`);
}
console.log(DRY ? '\ndry-run complete.' : '\nDONE.');
