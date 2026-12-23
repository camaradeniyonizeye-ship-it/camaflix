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

const sleep = ms => new Promise(r => setTimeout(r, ms));
const norm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const suspects = JSON.parse(fs.readFileSync('/tmp/poster-audit.json', 'utf8'));
const junkIds = new Set(suspects.filter(s => /oshakurfilms\.com\/icon\.png|dashboard\.oshakurfilms\.com|res\.cloudinary\.com/i.test(s.img) || s.status === 404 || s.status === 401 || (s.len > 0 && s.len < 1000)).map(s => s.id));
const state = JSON.parse(fs.readFileSync('/tmp/agasnow-posters.json', 'utf8'));
const shakurMap = state.shakurMap || {};

const { data: rows } = await api('select', { table: 'movies', select: 'id,title,type,year,img,dubber', limit: 20000 });
const nulled = rows.filter(r => junkIds.has(r.id) && !r.img);
console.log('rows still without poster:', nulled.length);

const mapEntries = Object.entries(shakurMap);
let fixed = 0, none = 0;

for (const r of nulled) {
  let base = String(r.title || '').replace(/\s*\b(Part\s*)?[A-Z]\s*$/, '').replace(/\s*\bPart\s*\d+\s*$/i, '').replace(/\s*\d+\s*$/, '').trim() || r.title;
  const tokens = norm(base).split(' ').filter(Boolean);
  const tokSet = new Set(tokens);
  let best = null, bestScore = 0;
  for (const [slug, url] of mapEntries) {
    const slugTokens = slug.split('-');
    let overlap = 0;
    for (const st of slugTokens) if (tokSet.has(st)) overlap++;
    const score = overlap / Math.max(tokens.length, 1);
    if (score > bestScore && overlap >= Math.max(2, tokens.length - 1)) { bestScore = score; best = url; }
  }
  if (!best) { none++; console.log('  no page match: "' + r.title + '"'); continue; }
  try {
    const res = await fetch(best, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000), redirect: 'follow' });
    const html = await res.text();
    const m = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
    const img = m ? m[1] : '';
    if (!img || JUNKTEST(img)) { none++; console.log('  no og:image: "' + r.title + '"'); continue; }
    const head = await fetch(img, { method: 'HEAD', headers: { 'User-Agent': UA, Referer: 'https://www.oshakurfilms.com/' }, signal: AbortSignal.timeout(8000) }).catch(() => null);
    const len = Number(head && head.headers ? (head.headers.get('content-length') || 0) : 0);
    const ct = (head && head.headers ? head.headers.get('content-type') : '') || '';
    if (!head || head.status !== 200 || !ct.startsWith('image') || (len > 0 && len < 25000)) { none++; console.log('  bad image (' + head ? head.status + ' ' + len + 'B' : 'timeout' + '): "' + r.title + '"'); continue; }
    await api('update', { table: 'movies', match: { id: r.id }, payload: { img } });
    fixed++;
    console.log('  fixed "' + r.title + '" <- ' + img.slice(0, 90));
  } catch (e) { none++; console.log('  fetch err "' + r.title + '":', e.message.slice(0, 80)); }
  await sleep(400);
}
console.log('shakur backfill done: fixed', fixed, '| none', none);

function JUNKTEST(u) {
  return /icon\.png|play2\.jpg|tsvg_no_img|no_image|placeholder|logo/i.test(u);
}
