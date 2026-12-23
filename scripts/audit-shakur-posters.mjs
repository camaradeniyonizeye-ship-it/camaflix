import fs from 'node:fs';

const PIN = process.env.ADMIN_PIN || '';
const BASE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://camaflixfilms.camaradeniyonizeye.workers.dev') + '/api/admin';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

async function adminSelect(select) {
  const res = await fetch(BASE, {
    method: 'POST',
    headers: { 'x-admin-pin': PIN, 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'select', table: 'movies', select, limit: 20000 }),
  });
  const j = await res.json().catch(() => ({}));
  if (!Array.isArray(j.data)) throw new Error('select failed: ' + JSON.stringify(j).slice(0, 400));
  return j.data;
}

const sel = 'id,title,img,type,year,dubber';
const all = await adminSelect(sel);
const movies = all.filter(r => r.type !== 'series');
const series = all.filter(r => r.type === 'series');
console.log('movies:', movies.length, 'series:', series.length, 'total:', all.length);

const shakurRows = all.filter(r => /oshakurfilms\.com/.test(r.img || ''));
console.log('shakur-host rows:', shakurRows.length);

const urlCount = new Map();
for (const r of all) {
  const u = (r.img || '').trim();
  if (!u) continue;
  urlCount.set(u, (urlCount.get(u) || 0) + 1);
}

async function head(u) {
  try {
    const res = await fetch(u, { method: 'HEAD', headers: { 'User-Agent': UA, Referer: 'https://oshakurfilms.com/' }, redirect: 'follow', signal: AbortSignal.timeout(8000) });
    return { status: res.status, len: Number(res.headers.get('content-length') || 0), ct: res.headers.get('content-type') || '' };
  } catch (e) { return { status: 0, len: 0, ct: 'ERR:' + e.message.slice(0, 40) }; }
}

const suspect = [];
for (const r of shakurRows) suspect.push({ row: r, reason: 'shakur-host', shares: urlCount.get(r.img) - 1 });
for (const r of all) {
  const u = (r.img || '').trim();
  if (!u || /oshakurfilms\.com/.test(u)) continue;
  if (/encrypted-tbn|cloudinary\.com|img\.youtube\.com|dashboard\.oshakurfilms/.test(u)) {
    suspect.push({ row: r, reason: 'lowq-host', shares: urlCount.get(u) - 1 });
  }
}

const results = [];
let i = 0;
for (const s of suspect) {
  const h = await head(s.row.img);
  results.push({ id: s.row.id, title: s.row.title, type: s.row.type, img: s.row.img, reason: s.reason, shares: s.shares, ...h });
  i++;
  if (i % 20 === 0) console.log('checked', i, '/', suspect.length);
  await new Promise(r2 => setTimeout(r2, 60));
}

fs.writeFileSync('/tmp/poster-audit.json', JSON.stringify(results, null, 2));
console.log('total suspects:', results.length);
const tiny = results.filter(r => r.len > 0 && r.len < 25000);
const shared = results.filter(r => r.shares >= 2);
const dead = results.filter(r => r.status !== 200);
console.log('tiny(<25KB):', tiny.length, 'shared>=3 titles:', shared.filter(r => r.shares >= 2).length, 'dead:', dead.length);
console.log('--- tiny sample:');
for (const r of tiny.slice(0, 30)) console.log(r.title, '|', r.len, 'bytes |', r.img.slice(0, 110));
console.log('--- shared>=2 sample:');
for (const r of shared.slice(0, 20)) console.log(r.title, '| x' + (r.shares + 1), '|', r.img.slice(0, 110));
console.log('--- dead sample:');
for (const r of dead.slice(0, 20)) console.log(r.title, '|', r.status, r.ct, '|', r.img.slice(0, 110));
