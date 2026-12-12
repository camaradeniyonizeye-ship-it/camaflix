/* Crawler for mujyosi.store (ISATA) — agasobanuye source with TMDB posters
   and direct isatafilez.my .mp4 downloads.

   Phases:
     node scripts/crawl-mujyosi.mjs discover   # all ids via genre listings
     node scripts/crawl-mujyosi.mjs details    # parse detail pages (resumable)
     node scripts/crawl-mujyosi.mjs merge      # merge into data/catalog-fallback.json
*/
import fs from 'node:fs';

const BASE = 'https://mujyosi.store';
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36', Accept: 'text/html' };
const STATE = '/tmp/mujyosi-state.json';
const phase = process.argv[2] || '';

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(12000), redirect: 'follow' });
      if (r.status === 429 || r.status === 503) {
        await sleep(3000 * (attempt + 1));
        continue;
      }
      if (r.status === 404) return { status: 404, text: null };
      if (!r.ok) return { status: r.status, text: null };
      return { status: 200, text: await r.text() };
    } catch { await sleep(1500); }
  }
  return { status: 0, text: null };
}

function loadState() {
  try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return { ids: {}, details: {} }; }
}
function saveState(s) { fs.writeFileSync(STATE, JSON.stringify(s)); }

function stripTags(html) { return html.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim(); }
function decode(s) { return String(s || '').replace(/&#38;|&amp;/g, '&').replace(/&#0?39;|&#8217;|&rsquo;|&#x27;/g, "'").replace(/&quot;|&ldquo;|&rdquo;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').trim(); }

/* ---------- phase: discover ---------- */
async function phaseDiscover() {
  const state = loadState();
  state.ids = state.ids || {};
  /* Listings are client-side paginated with no API, so sweep the numeric id
     ranges directly (detail 404s are cheap). */
  let added = 0;
  for (let id = 1; id <= 3300; id++) { const k = 'movie:' + id; if (!state.ids[k]) { state.ids[k] = { id, type: 'movie' }; added++; } }
  for (let id = 1; id <= 540; id++) { const k = 'series:' + id; if (!state.ids[k]) { state.ids[k] = { id, type: 'series' }; added++; } }
  state.missing = state.missing || {};
  saveState(state);
  const movies = Object.values(state.ids).filter(x => x.type === 'movie').length;
  const series = Object.values(state.ids).filter(x => x.type === 'series').length;
  console.log('discover done: ' + movies + ' movie ids, ' + series + ' series ids queued (+' + added + ' new)');
}

/* ---------- phase: details ---------- */
function parseDetail(html, id, type) {
  let title = decode((html.match(/<title>([^<]+)<\/title>/i) || [])[1] || '');
  title = title.replace(/\s*-\s*Download Free.*$/i, '').replace(/\s*-\s*Agasobanuye.*$/i, '').trim();
  if (!title) return null;
  const dubber = decode(((html.match(/Agasobanuye by ([A-Za-z .'’-]{2,40})</i) || [])[1] || '').trim());
  const poster = (html.match(/https:\/\/image\.tmdb\.org\/t\/p\/(?:w500|original)\/[A-Za-z0-9._-]+\.(?:jpg|png|webp)/i) || [])[0] || '';
  const trailerKey = (html.match(/youtube\.com\/embed\/([A-Za-z0-9_-]{6,})/) || [])[1] || '';
  const dls = [...new Set([...html.matchAll(/https:\/\/isatafilez\.my\/[^"'\s<>\\]+/g)].map(m => m[0]))];
  const text = stripTags(html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' '));
  const yearM = text.match(/Y Year\s+((?:19|20)\d{2})\b/) || text.match(/\b((?:19|20)\d{2})\b/);
  const year = yearM ? Number(yearM[1]) || null : null;
  const ratingM = text.match(/Advertisement\s+(\d(?:\.\d)?)\s+/) || text.match(/^\s*(\d(?:\.\d)?)\s+/);
  const rating = ratingM ? Number(ratingM[1]) || null : null;
  const descM = text.match(/Synopsis\s+(.{30,600}?)\s+(?:Y Year|Year)\b/);
  const desc = descM ? decode(descM[1]).trim() : '';
  const runtimeM = text.match(/T Runtime\s+([0-9hms ]{2,15})/i);
  const genre = (text.match(/Genre[s]?\s+([A-Za-z|, ]{3,40})/) || [])[1] || '';
  const country = /america/i.test(html) ? 'America' : /india|bollywood/i.test(html) ? 'India' : /korea/i.test(html) ? 'Korea' : /philippines/i.test(html) ? 'Philippines' : /nigeria|nollywood/i.test(html) ? 'Nigeria' : /china/i.test(html) ? 'China' : '';
  return { mujyosiId: id, type, title, dubber, poster, trailer: trailerKey ? 'https://www.youtube.com/watch?v=' + trailerKey : '', downloads: dls, year, rating, desc, runtime: runtimeM ? runtimeM[1].trim() : '', genre: genre.trim(), country };
}

async function phaseDetails() {
  const state = loadState();
  state.details = state.details || {};
  state.missing = state.missing || {};
  const all = Object.values(state.ids || {});
  const missing = state.missing;
  const todo = all.filter(x => !state.details[x.type + ':' + x.id] && !missing[x.type + ':' + x.id]);
  console.log('details to fetch:', todo.length, '(done:', Object.keys(state.details).length + ')');
  let i = 0, errs = 0;
  const BATCH = 3;
  for (let j = 0; j < todo.length; j += BATCH) {
    const batch = todo.slice(j, j + BATCH);
    const results = await Promise.all(batch.map(async x => {
      const res = await get(BASE + '/' + x.type + '/' + x.id);
      return { x, res };
    }));
    for (const { x, res } of results) {
      i++;
      if (res.status === 404) { state.missing[x.type + ':' + x.id] = 1; continue; }
      if (!res.text) { errs++; continue; }
      const d = parseDetail(res.text, x.id, x.type);
      if (d) state.details[x.type + ':' + x.id] = d; else errs++;
    }
    if (i % 100 < BATCH) {
      saveState(state);
      console.log('  progress', i, '/', todo.length, '| parse misses', errs);
    }
    await sleep(500);
  }
  saveState(state);
  console.log('details done:', Object.keys(state.details).length, 'parsed | misses', errs);
}

/* ---------- phase: merge ---------- */
async function phaseMerge() {
  const state = loadState();
  const details = Object.values(state.details || {});
  console.log('parsed details:', details.length);
  const fbPath = 'data/catalog-fallback.json';
  const fb = JSON.parse(fs.readFileSync(fbPath, 'utf8'));
  const norm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const byTitle = new Map(fb.movies.concat(fb.series).map(r => [norm(r.title), r]));

  let added = 0, enriched = 0;
  for (const d of details) {
    if (!d.title || (!d.downloads.length && !d.trailer)) continue;
    const existing = byTitle.get(norm(d.title));
    const dl = d.downloads[0] || '';
    const watchUrl = dl.replace('/files/', '/e/').replace(/\.mp4$/, '') || '';
    if (existing) {
      let touched = false;
      if (!existing.downloadUrl && dl) { existing.downloadUrl = dl; touched = true; }
      if (!existing.watchUrl && watchUrl) { existing.watchUrl = watchUrl; touched = true; }
      if (!existing.trailer && d.trailer) { existing.trailer = d.trailer; touched = true; }
      if (!existing.img && d.poster) { existing.img = d.poster; touched = true; }
      if (!existing.desc && d.desc) { existing.desc = d.desc; touched = true; }
      if (touched) enriched++;
      continue;
    }
    const row = {
      title: d.title, type: d.type, slug: (d.type + '-' + d.mujyosiId + '-' + norm(d.title).replace(/\s+/g, '-')).slice(0, 90),
      source: 'mujyosi', detail_url: BASE + '/' + d.type + '/' + d.mujyosiId,
      dubber: d.dubber || '', year: d.year || null, genre: d.genre || '', country: d.country || '',
      img: d.poster, desc: d.desc, trailer: d.trailer,
      watchUrl, downloadUrl: dl, downloadOverride: '', server2Url: '', vipRef: '', episodes: [],
    };
    if (!row.year) delete row.year;
    if (d.type === 'series') {
      row.episodes = d.downloads.map((u, idx) => {
        const m = u.match(/Ep(\d+)/i);
        return { num: m ? Number(m[1]) : idx + 1, title: 'Episode ' + (m ? Number(m[1]) : idx + 1), url: watchUrl, dl: u };
      });
      if (row.episodes.length) row.watchUrl = row.episodes[0].url;
    }
    if (d.type === 'movie') (fb.movies = fb.movies || []).push(row); else (fb.series = fb.series || []).push(row);
    byTitle.set(norm(d.title), row);
    added++;
  }
  fb.generatedAt = new Date().toISOString();
  fs.writeFileSync(fbPath, JSON.stringify(fb));
  console.log('merge done: added', added, 'new rows | enriched', enriched, 'existing | catalog now', fb.movies.length, 'movies +', fb.series.length, 'series');
}

const phases = { discover: phaseDiscover, details: phaseDetails, merge: phaseMerge };
if (!phases[phase]) { console.log('usage: node scripts/crawl-mujyosi.mjs <discover|details|merge>'); process.exit(1); }
await phases[phase]();
