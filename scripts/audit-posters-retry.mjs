import fs from 'node:fs';

const PIN = process.env.ADMIN_PIN || '';
const BASE = process.env.NEXT_PUBLIC_SITE_URL || 'https://camaflixfilms.camaradeniyonizeye.workers.dev';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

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

async function tmdb(query, type, year) {
  const q = new URLSearchParams({ query, type });
  if (year) q.set('year', String(year));
  try {
    const res = await fetch(BASE + '/api/tmdb?' + q.toString(), { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(9000) });
    if (!res.ok) return null;
    const j = await res.json();
    return j && j.poster_url !== undefined ? j : null;
  } catch { return null; }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

const suspects = JSON.parse(fs.readFileSync('/tmp/poster-audit.json', 'utf8'));
const junkIds = new Set(suspects.filter(s => /oshakurfilms\.com\/icon\.png|dashboard\.oshakurfilms\.com|res\.cloudinary\.com/i.test(s.img) || s.status === 404 || s.status === 401 || (s.len > 0 && s.len < 1000)).map(s => s.id));

const { data: rows } = await api('select', { table: 'movies', select: 'id,title,type,year,img', limit: 20000 });
const nulled = rows.filter(r => junkIds.has(r.id) && !r.img);
console.log('nulled rows to retry:', nulled.length);

let fixed = 0, still = 0;
for (const r of nulled) {
  let base = String(r.title || '');
  base = base.replace(/\s*\b(Part\s*)?[A-Z]\s*$/,'').replace(/\s*\bPart\s*\d+\s*$/i,'').replace(/\s*\d+\s*$/,'').trim();
  if (base.length < 2) base = String(r.title || '');
  const type = r.type === 'series' ? 'tv' : 'movie';
  const hit = await tmdb(base, type, r.year) || await tmdb(base, type, '');
  if (hit && hit.poster_url) {
    await api('update', { table: 'movies', match: { id: r.id }, payload: { img: hit.poster_url } });
    fixed++;
    console.log('  fixed "' + r.title + '" via "' + base + '"');
  } else still++;
  await sleep(350);
}
console.log('retry done: backfilled', fixed, '| still no poster', still);
