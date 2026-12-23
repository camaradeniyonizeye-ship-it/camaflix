/* Host-link repair: normalize MediaFire page links, strip junk params, and
   remove expired download####.mediafire.com token links (they redirect to
   MediaFire's download_repair bot-check page). Applies to
   data/catalog-fallback.json AND the live DB rows (via the admin API). */

import { readFileSync, writeFileSync } from 'node:fs';

const ADMIN = (process.env.NEXT_PUBLIC_SITE_URL || 'https://camaflixfilms.camaradeniyonizeye.workers.dev') + '/api/admin';
const PIN = process.env.ADMIN_PIN || 'camarade';
const FILE = 'data/catalog-fallback.json';

function fixUrl(u) {
  if (typeof u !== 'string') return { url: u, changed: false, dropped: false };
  let s = u.trim();
  if (!s || s === '#') return { url: u, changed: false, dropped: false };
  const isTokenLink = /^https:\/\/download\d+\.mediafire\.com\//i.test(s);
  if (isTokenLink) return { url: '', changed: true, dropped: true };
  let out = s;
  if (/^mediafire\.com\//i.test(out)) out = 'https://www.' + out;
  else if (/^https:\/\/mediafire\.com\//i.test(out)) out = out.replace(/^https:\/\/mediafire\.com\//i, 'https://www.mediafire.com/');
  else if (/^http:\/\/mediafire\.com\//i.test(out)) out = out.replace(/^http:\/\/mediafire\.com\//i, 'https://www.mediafire.com/');
  out = out.replace(/\?action=check$/i, '');
  const changed = out !== s;
  return { url: out, changed, dropped: false };
}

function fixEpisodes(eps) {
  if (!Array.isArray(eps)) return { eps, changed: false, dropped: 0 };
  let changed = false, dropped = 0;
  const out = eps.map(e => {
    const n = { ...e };
    for (const k of ['dl', 'url', 'watchUrl']) {
      if (typeof n[k] !== 'string') continue;
      const f = fixUrl(n[k]);
      if (f.dropped) { n[k] = ''; dropped++; changed = true; }
      else if (f.changed) { n[k] = f.url; changed = true; }
    }
    return n;
  });
  return { eps: out, changed, dropped };
}

const payload = JSON.parse(readFileSync(FILE, 'utf8'));
const dbPatches = [];

for (const [listKey, table] of [['movies', 'movies'], ['series', 'series']]) {
  for (const row of payload[listKey]) {
    let changed = false;
    const patch = {};
    if (typeof row.downloadUrl === 'string') {
      const f = fixUrl(row.downloadUrl);
      if (f.dropped) { row.downloadUrl = ''; patch.downloadUrl = ''; changed = true; }
      else if (f.changed) { row.downloadUrl = f.url; patch.downloadUrl = f.url; changed = true; }
    }
    const ef = fixEpisodes(row.episodes);
    if (ef.changed) { row.episodes = ef.eps; patch.episodes = ef.eps; changed = true; }
    if (changed && row.id) dbPatches.push({ table, id: row.id, title: row.title, patch });
  }
}

writeFileSync(FILE, JSON.stringify(payload));
console.log('fallback repaired | DB rows needing patch:', dbPatches.length);

let ok = 0, fail = 0;
for (const p of dbPatches) {
  try {
    const r = await fetch(ADMIN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-pin': PIN },
      body: JSON.stringify({ action: 'update', table: p.table, payload: p.patch, match: { id: p.id } })
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok && (!j.error || Array.isArray(j.data))) ok++;
    else { fail++; console.log('FAIL', p.table, p.id, p.title, JSON.stringify(j).slice(0, 120)); }
  } catch (e) { fail++; console.log('ERR', p.table, p.id, e.message); }
}
console.log('DB patch done: ok', ok, '| failed', fail);
