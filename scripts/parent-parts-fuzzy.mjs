/* Fuzzy parent retry for part rows that had no exact-base parent. */
import fs from 'node:fs';

const PIN = process.env.ADMIN_PIN || '';
const BASE = 'https://camaflixfilms.vercel.app';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const norm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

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

function splitPartSuffix(title) {
  let t = String(title || '').trim();
  let m = t.match(/^(.*?)\s*\b(\d{1,2})\s?([b-d])\b$/i);
  if (m) return { base: (m[1] + ' ' + m[2]).trim(), part: m[3].toUpperCase() };
  m = t.match(/^(.*?)\s*\bpart\s*([2-9])\b$/i);
  if (m) return { base: m[1].trim(), part: m[2] };
  m = t.match(/^(.*?)\s+([b-d])$/i);
  if (m) return { base: m[1].trim(), part: m[2].toUpperCase() };
  return { base: t, part: null };
}

async function readTables() {
  const { data: merged } = await api('select', { table: 'movies', select: 'id,title,type,year,watchUrl,downloadUrl,downloadOverride,episodes', limit: 20000 });
  const { data: seriesRows } = await api('select', { table: 'series', select: 'id,title,type,year,watchUrl,downloadUrl,downloadOverride,episodes', limit: 20000 });
  return { moviesRows: merged.filter(r => r.type !== 'series'), seriesRows };
}

(async () => {
  const { moviesRows, seriesRows } = await readTables();
  const targets = [];
  for (const [table, rows] of [['movies', moviesRows], ['series', seriesRows]]) {
    for (const r of rows) {
      const s = splitPartSuffix(r.title);
      if (s.part) targets.push({ row: r, base: s.base, part: s.part, table });
    }
  }
  console.log('part rows still unparented:', targets.length);

  const all = moviesRows.map(r => ({ row: r, table: 'movies', ref: 'M' + r.id })).concat(seriesRows.map(r => ({ row: r, table: 'series', ref: 'S' + r.id })));
  let ok = 0, none = 0;
  for (const t of targets) {
    const baseTokens = norm(t.base).split(' ').filter(Boolean);
    let best = null, bestScore = 0;
    for (const c of all) {
      if (c.row.id === t.row.id && c.table === t.table) continue;
      const cTokens = norm(c.row.title).split(' ').filter(Boolean);
      let overlap = 0;
      for (const w of baseTokens) if (cTokens.includes(w)) overlap++;
      const score = overlap / baseTokens.length;
      if (score > bestScore) { bestScore = score; best = c; }
    }
    if (!best || bestScore < 0.99) { none++; console.log('  still no parent: "' + t.row.title + '" (best: ' + (best ? best.ref + ' "' + best.row.title + '" ' + bestScore.toFixed(2) : 'none') + ')'); continue; }
    const eps = Array.isArray(best.row.episodes) ? best.row.episodes.slice() : [];
    if (eps.some(e => String(e.part || '').toUpperCase() === t.part)) { console.log('  ' + best.ref + ' already has part ' + t.part); continue; }
    const childEps = Array.isArray(t.row.episodes) ? t.row.episodes : [];
    const first = childEps[0] || {};
    eps.push({ part: t.part, title: 'Part ' + t.part, num: eps.length + 1, url: t.row.watchUrl || first.url || '', watchUrl: t.row.watchUrl || first.url || '', dl: t.row.downloadUrl || first.dl || '' });
    await api('update', { table: best.table, match: { id: best.row.id }, payload: { episodes: eps } });
    await api('delete', { table: t.table, match: { id: t.row.id } });
    ok++;
    console.log('  parented ' + (t.table === 'series' ? 'S' : 'M') + t.row.id + ' "' + t.row.title + '" -> ' + best.ref + ' "' + best.row.title + '" as Part ' + t.part);
    await sleep(250);
  }
  console.log('fuzzy parenting done: merged', ok, '| unresolved', none);
})();
