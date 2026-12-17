/* Seasons audit: check every series in the DB against agasobanuyenow's live
   episode list, fetch any missing episodes (watch page -> mp4) and update the
   episodes jsonb on ALL four peers with identical ids.
   Also reports multipart movies (one agasnow page = one mp4; parts are
   separate slugs already covered by the sitemap crawl).
   Usage: node scripts/agasnow-episodes-audit.mjs [--dry-run]
*/
import { readFileSync, existsSync } from 'node:fs';
function loadEnvFile(f){if(!existsSync(f))return;for(const l of readFileSync(f,'utf8').split(/\r?\n/)){const t=l.trim().replace(/^export\s+/,'');if(!t||t.startsWith('#'))continue;const i=t.indexOf('=');if(i<1)continue;let v=t.slice(i+1).trim();if((v[0]=='"'&&v.endsWith('"'))||(v[0]=="'"&&v.endsWith("'")))v=v.slice(1,-1);if(!(t.slice(0,i).trim() in process.env))process.env[t.slice(0,i).trim()]=v;}}
loadEnvFile('.env');loadEnvFile('.env.local');
const DRY = process.argv.includes('--dry-run');
const PEERS = [
  { name: 'server2', url: process.env.SUPABASE_2_URL, key: process.env.SUPABASE_2_SERVICE_ROLE_KEY, primary: true },
  { name: 'server1', url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY },
  { name: 'movies-mirror-2', url: process.env.SUPABASE_MOVIES_2_URL, key: process.env.SUPABASE_MOVIES_2_KEY },
  { name: 'series-mirror-2', url: process.env.SUPABASE_SERIES_2_URL, key: process.env.SUPABASE_SERIES_2_KEY }
];
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36', Referer: 'https://agasobanuyenow.com/' };
async function get(u) {
  await new Promise(res => setTimeout(res, 400));
  for (let i = 0; i < 3; i++) {
    try { const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(18000) }); if (r.status === 403 || r.status === 429) { await new Promise(res => setTimeout(res, 3000)); continue; } return r.status === 200 ? await r.text() : ''; } catch (e) { await new Promise(res => setTimeout(res, 800)); }
  }
  return '';
}
function pickLinks(html) {
  const urls = [];
  const re = /https?:\\?\/\\?\/[^"'\s<>\\]+\.mp4[^"'\s<>\\]*/gi;
  let m;
  while ((m = re.exec(html))) urls.push(m[0].replace(/\\\//g, '/').replace(/&amp;/g, '&'));
  return { stream: urls.find(u => u.indexOf('/download/') === -1) || '', download: urls.find(u => u.indexOf('/download/') !== -1) || '' };
}
function epsFromDetail(text, slug) {
  const esc = String(slug).replace(/[.*+?^${}()[\]\\]/g, '\\$&');
  const re = new RegExp('/watch/tv/' + esc + '/(\\d{1,2})/(\\d{1,3})', 'gi');
  const seen = new Set(), out = [];
  let m;
  while ((m = re.exec(text))) { const k = m[1] + '-' + m[2]; if (!seen.has(k)) { seen.add(k); out.push({ s: parseInt(m[1], 10) || 1, e: parseInt(m[2], 10) || 0 }); } }
  out.sort((a, b) => (a.s - b.s) || (a.e - b.e));
  return out;
}
async function pool(items, worker, size = 6) {
  let i = 0;
  const run = async () => { while (i < items.length) { const it = items[i++]; await worker(it); } };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, run));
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

const table = 'series';
const [primary] = PEERS;
const rows = await fetchAll(primary, table, 'id,title,episodes,watchUrl');
console.log(`series rows: ${rows.length}`);
function slugOf(r) {
  const eps = Array.isArray(r.episodes) ? r.episodes : [];
  for (const e of eps) { const m = String(e && (e.url || e.dl) || '').match(/\/embed\/tv\/([^/]+)/i); if (m) return decodeURIComponent(m[1]); }
  const m = String(r.watchUrl || '').match(/\/embed\/tv\/([^/]+)/i);
  if (m) return decodeURIComponent(m[1]);
  const s = JSON.stringify(r.episodes || []).match(/\/watch\/tv\/([^/]+)\//i);
  return s ? decodeURIComponent(s[1]) : '';
}
const audits = [];
let noSlug = 0;
await pool(rows, async (r) => {
  const slug = slugOf(r);
  if (!slug) { noSlug++; return; }
  const detail = await get('https://agasobanuyenow.com/tv/' + slug);
  if (!detail || !/<h1/i.test(detail)) { audits.push({ id: r.id, title: r.title, slug, live: [], liveCount: -1 }); return; }
  const live = epsFromDetail(detail, slug);
  audits.push({ id: r.id, title: r.title, slug, live, liveCount: live.length });
}, 2);
const reachable = audits.filter(a => a.liveCount >= 0);
const missingRows = reachable.filter(a => {
  const r = rows.find(x => x.id === a.id);
  const mine = new Set((Array.isArray(r.episodes) ? r.episodes : []).map(e => (e.season || 1) + '-' + e.num));
  return a.live.some(p => !mine.has(p.s + '-' + p.e));
});
console.log(`slug derived: ${rows.length - noSlug}/${rows.length} (no slug: ${noSlug})`);
console.log(`agasnow detail reachable: ${reachable.length} (page 404/other: ${audits.length - reachable.length})`);
const totalLive = reachable.reduce((n, a) => n + a.liveCount, 0);
console.log(`live episodes on agasnow for reachable series: ${totalLive}`);
console.log(`series with MISSING episodes: ${missingRows.length}`);
let missingEps = 0;
for (const a of missingRows) {
  const r = rows.find(x => x.id === a.id);
  const mine = new Set((Array.isArray(r.episodes) ? r.episodes : []).map(e => (e.season || 1) + '-' + e.num));
  const miss = a.live.filter(p => !mine.has(p.s + '-' + p.e));
  missingEps += miss.length;
  console.log(`  "${r.title}" (id ${r.id}, ${r.slug}): live ${a.live.length} eps, missing ${miss.length} -> ${miss.slice(0, 6).map(p => 'S' + p.s + 'E' + p.e).join(', ')}${miss.length > 6 ? '...' : ''}`);
}
console.log(`total missing episodes: ${missingEps}`);
if (DRY || !missingRows.length) { console.log(DRY ? 'dry-run complete.' : 'nothing to fetch.'); process.exit(0); }

/* fetch missing episodes and update */
const Hn = PEERS.map(n => n);
let added = 0, failed = 0;
for (const a of missingRows) {
  const r = rows.find(x => x.id === a.id);
  const mine = new Set((Array.isArray(r.episodes) ? r.episodes : []).map(e => (e.season || 1) + '-' + e.num));
  const miss = a.live.filter(p => !mine.has(p.s + '-' + p.e));
  const fresh = [];
  for (const p of miss) {
    const wHtml = await get(`https://agasobanuyenow.com/watch/tv/${r.slug || a.slug}/${p.s}/${p.e}`);
    const links = wHtml ? pickLinks(wHtml) : { stream: '', download: '' };
    if (!links.download && !links.stream) failed++;
    fresh.push({ num: p.e, season: p.s, title: 'Episode ' + p.e, url: `https://agasobanuyenow.com/embed/tv/${r.slug || a.slug}/${p.s}/${p.e}`, downloadUrl: links.download || links.stream || '' });
  }
  const merged = [...(Array.isArray(r.episodes) ? r.episodes : []), ...fresh].sort((x, y) => ((x.season || 1) - (y.season || 1)) || ((x.num || 0) - (y.num || 0)));
  r.episodes = merged;
  added += fresh.length;
  for (const n of Hn) {
    const rr = await fetch(`${n.url.replace(/\/+$/,'')}/rest/v1/series?id=eq.${r.id}`, { method: 'PATCH', headers: H(n), body: JSON.stringify({ episodes: merged }), signal: AbortSignal.timeout(60000) });
    if (!rr.ok) console.error(`  PATCH ${n.name} id ${r.id} failed: HTTP ${rr.status} ${(await rr.text()).slice(0, 100)}`);
  }
  console.log(`  +${fresh.length} eps on "${r.title}" (id ${r.id}) -> now ${merged.length}`);
}
console.log(`DONE: ${added} episodes added across ${missingRows.length} series on all 4 peers, ${failed} episode pages gave no mp4.`);
