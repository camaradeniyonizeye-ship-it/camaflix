/* One-shot DB -> fallback snapshot sync. While Supabase is still readable,
   pull every row of movies + series into data/catalog-fallback.json so the
   committed backup holds the full DB state even if egress gets restricted.
   DB rows win over fallback rows for shared fields; fallback-only extras
   (detail_url, source) are preserved. Minified output. */

import { readFileSync, writeFileSync } from 'node:fs';

const BASE = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://tawnugozqkjukpchjehd.supabase.co';
const ANON = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_yVYvE080G-suCy5cmjFPkw_iWxaKrGD';
const FILE = 'data/catalog-fallback.json';

const KEEP = ['id', 'title', 'type', 'year', 'genre', 'genres', 'dubber', 'rating', 'views', 'desc', 'img', 'watchUrl', 'downloadUrl', 'telegramUrl', 'episodes', 'created_at', 'country', 'downloadOverride', 'countries', 'coming_soon', 'vip_url', 'trailer', 'slug', 'source', 'detail_url'];

function normTitle(s) {
  return String(s || '').toLowerCase().normalize('NFC').replace(/[^a-z0-9]+/g, ' ').trim();
}

function slugify(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

async function fetchTable(table) {
  const all = [];
  for (let off = 0; off < 60000; off += 1000) {
    const r = await fetch(`${BASE}/rest/v1/${table}?select=*&order=id.asc&limit=1000&offset=${off}`, {
      headers: { apikey: ANON, Authorization: 'Bearer ' + ANON },
      signal: AbortSignal.timeout(20000)
    });
    if (!r.ok) throw new Error(table + ' HTTP ' + r.status);
    const rows = await r.json();
    all.push(...rows);
    if (rows.length < 1000) break;
  }
  return all;
}

const payload = JSON.parse(readFileSync(FILE, 'utf8'));
payload.movies = payload.movies || [];
payload.series = payload.series || [];

const dbMovies = await fetchTable('movies');
const dbSeries = await fetchTable('series');
console.log('DB read:', dbMovies.length, 'movies +', dbSeries.length, 'series');

function indexFallback(list) {
  const byKey = new Map();
  for (const row of list) {
    const t = normTitle(row.title);
    if (t) byKey.set(t + '|' + String(row.type || 'movie'), row);
  }
  return byKey;
}

function pickFields(row) {
  const out = {};
  for (const k of KEEP) if (row[k] !== undefined && row[k] !== null && row[k] !== '') out[k] = row[k];
  if (out.type !== 'series') out.type = 'movie';
  if (!out.slug && out.title) out.slug = slugify(out.title);
  return out;
}

let updated = 0, added = 0;

function mergeTable(dbRows, fallbackList) {
  const idx = indexFallback(fallbackList);
  for (const dbRow of dbRows) {
    const key = normTitle(dbRow.title) + '|' + (String(dbRow.type).toLowerCase() === 'series' ? 'series' : 'movie');
    const existing = idx.get(key);
    const dbPick = pickFields(dbRow);
    dbPick.source = dbPick.source || 'supabase';
    if (existing) {
      const merged = { ...existing, ...dbPick };
      if (!merged.episodes && existing.episodes) merged.episodes = existing.episodes;
      Object.assign(existing, merged);
      updated++;
    } else {
      fallbackList.push(dbPick);
      idx.set(key, dbPick);
      added++;
    }
  }
}

mergeTable(dbMovies, payload.movies);
mergeTable(dbSeries, payload.series);

payload.generatedAt = new Date().toISOString();
payload.totalMovies = payload.movies.length;
payload.totalSeries = payload.series.length;

writeFileSync(FILE, JSON.stringify(payload));
const kb = Math.round(JSON.stringify(payload).length / 1024);
console.log('merge done: DB rows updated in place:', updated, '| DB-only rows added:', added);
console.log('fallback now:', payload.totalMovies, 'movies +', payload.totalSeries, 'series |', kb, 'KB minified');
