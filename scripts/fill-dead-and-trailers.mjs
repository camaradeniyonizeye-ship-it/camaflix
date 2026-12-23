/* Fill dead rows (no playable link) from their sources, then backfill
   trailers for visible rows via the site's own /api/tmdb route.
   Passes (all checkpointed to /tmp, resumable):
     fill   - mujyosi rows via enrichRowOnDemand, other hosts via direct
              detail-page probing (mediafire/file link extraction)
     tmdb   - trailers + poster/year/genre backfill for rows still missing
              them, playable rows first
   Checkpointed state: /tmp/fill-dead-state.json, /tmp/tmdb-fill-cache.json */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { enrichRowOnDemand } = require('../lib/catalog-fallback.js');

const FILE = 'data/catalog-fallback.json';
const STATE_FILE = '/tmp/fill-dead-state.json';
const CACHE_FILE = '/tmp/tmdb-fill-cache.json';
const BASE = process.env.NEXT_PUBLIC_SITE_URL || 'https://camaflixfilms.camaradeniyonizeye.workers.dev';
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };

const sleep = ms => new Promise(r => setTimeout(r, ms));
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const state = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, 'utf8')) : { fillDone: {} };
const cache = existsSync(CACHE_FILE) ? JSON.parse(readFileSync(CACHE_FILE, 'utf8')) : {};

const payload = JSON.parse(readFileSync(FILE, 'utf8'));
const all = [...payload.movies, ...payload.series];
const hasPlay = r => r.downloadUrl || r.watchUrl || r.telegramUrl || (Array.isArray(r.episodes) && r.episodes.some(e => e && (e.url || e.dl || e.watchUrl)));
const rowKey = r => r.slug + '|' + norm(r.title);

async function probeDetail(url) {
  try {
    const r = await fetch(url, { headers: { ...UA, Referer: new URL(url).origin + '/' }, redirect: 'follow', signal: AbortSignal.timeout(10000) });
    if (!r.ok) return null;
    const html = await r.text();
    const dls = [...new Set([...html.matchAll(/https:\/\/www\.mediafire\.com\/file\/[^"'<>\s\\]+/gi)].map(m => m[0].replace(/&amp;/g, '&')))];
    const mfs = [...new Set([...html.matchAll(/https:\/\/isatafilez\.my\/files\/[^"'<>\s\\]+\.mp4/gi)].map(m => m[0]))];
    const tm = html.match(/image\.tmdb\.org\/t\/p\/(?:w500|original)\/[A-Za-z0-9._-]+\.(?:jpg|png|webp)/i);
    return { dls, mfs, tmdbPoster: tm ? 'https://' + tm[0] : '' };
  } catch (e) { return null; }
}

const phase = process.argv[2] || 'fill';

/* Liveness: a filled link must actually respond. Direct files must return
   2xx with a video/octet type; host pages (mediafire, isatafilez) must at
   least return 2xx HTML. Anything else (403/404/5xx) marks the row dead. */
async function isLive(url) {
  try {
    const r = await fetch(url, { headers: { ...UA, Referer: new URL(url).origin + '/', Range: 'bytes=0-1023' }, redirect: 'follow', signal: AbortSignal.timeout(12000) });
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    await r.body?.cancel?.();
    if (r.status >= 200 && r.status < 300) {
      if (/video|octet-stream|mpegurl|application\/json/.test(ct)) return true;
      if (/text\/html/.test(ct)) return true; /* host-page family */
      return ct !== '';
    }
    return false;
  } catch (e) { return false; }
}

if (phase === 'agasnow') {
  const dead = all.filter(r => !hasPlay(r) && /agasobanuyenow\.com/.test(r.detail_url || '') && !state.fillDone[rowKey(r)]);
  console.log('agasnow dead rows to fill:', dead.length);
  let filled = 0;
  for (const r of dead) {
    try {
      const page = await fetch(r.detail_url, { headers: { ...UA, Referer: 'https://agasobanuyenow.com/' }, signal: AbortSignal.timeout(12000) });
      const html = page.status === 200 ? await page.text() : '';
      const watchLinks = [...new Set([...html.matchAll(/https:\/\/agasobanuyenow\.com\/watch\/[^"'\s<>]+/gi)].map(m => m[0]))];
      const eps = [];
      for (const w of watchLinks.slice(0, 40)) {
        const m = w.match(/\/watch\/tv\/([^/]+)\/(\d+)\/(\d+)/i);
        const epNo = m ? parseInt(m[3], 10) : eps.length + 1;
        const wp = await fetch(w, { headers: { ...UA, Referer: r.detail_url }, signal: AbortSignal.timeout(12000) });
        const wt = wp.status === 200 ? await wp.text() : '';
        const stream = (wt.match(/https:\/\/media\.agasobanuyenow\.com\/(?!download\/)[^"'<>\s\\]+\.mp4/gi) || [])[0];
        const dl = (wt.match(/https:\/\/media\.agasobanuyenow\.com\/download\/[^"'<>\s\\]+\.mp4/gi) || [])[0];
        if (stream || dl) eps.push({ num: epNo, season: m ? parseInt(m[2], 10) : 1, episode: epNo, title: 'Episode ' + epNo, url: stream || dl, dl: dl || stream || '' });
        await sleep(300);
      }
      if (eps.length) {
        r.episodes = eps;
        if (!r.downloadUrl) r.downloadUrl = eps[0].dl || eps[0].url;
        if (!r.watchUrl) r.watchUrl = eps[0].url;
      }
    } catch (e) {}
    state.fillDone[rowKey(r)] = hasPlay(r) ? 'filled' : 'empty';
    if (hasPlay(r)) filled++;
    await sleep(300);
    if (filled % 10 === 0 && filled) { writeFileSync(STATE_FILE, JSON.stringify(state)); writeFileSync(FILE, JSON.stringify(payload)); }
  }
  writeFileSync(STATE_FILE, JSON.stringify(state));
  writeFileSync(FILE, JSON.stringify(payload));
  console.log('agasnow fill done: newly filled', filled, '| still dead:', all.filter(r => !hasPlay(r)).length);
}

if (phase === 'verify') {
  const filledRows = all.filter(r => hasPlay(r) && !state.liveChecked?.[rowKey(r)] && state.fillDone[rowKey(r)]);
  console.log('rows from fill session to liveness-check:', filledRows.length);
  state.liveChecked = state.liveChecked || {};
  let live = 0, dead = 0;
  for (const r of filledRows) {
    const links = [r.downloadUrl, r.watchUrl, ...(r.episodes || []).slice(0, 3).flatMap(e => [e.url, e.dl])].filter(Boolean).slice(0, 3);
    let anyLive = false;
    for (const u of links) { if (await isLive(u)) { anyLive = true; break; } }
    state.liveChecked[rowKey(r)] = anyLive ? 'live' : 'dead-link';
    if (anyLive) live++;
    else {
      /* strip the dead fill so the row counts as linkless and gets hidden */
      delete r.downloadUrl; delete r.watchUrl;
      if (Array.isArray(r.episodes)) { for (const e of r.episodes) { delete e.url; delete e.dl; delete e.watchUrl; } }
      if (!hasPlay(r)) delete r.episodes;
      dead++;
    }
    await sleep(200);
    if ((live + dead) % 50 === 0) { writeFileSync(STATE_FILE, JSON.stringify(state)); writeFileSync(FILE, JSON.stringify(payload)); console.log('  progress live', live, '| dead-link', dead); }
  }
  writeFileSync(STATE_FILE, JSON.stringify(state));
  writeFileSync(FILE, JSON.stringify(payload));
  console.log('liveness done: live', live, '| dead links stripped', dead);
}

if (phase === 'hide') {
  const dead = all.filter(r => !hasPlay(r));
  const hidden = payload.hidden || [];
  for (const r of dead) {
    payload.movies = payload.movies.filter(x => x !== r);
    payload.series = payload.series.filter(x => x !== r);
    r.hidden_reason = state.liveChecked?.[rowKey(r)] === 'dead-link' ? 'dead-link'
      : (state.fillDone[rowKey(r)] === 'review' ? 'review-page' : 'no-source-link');
    hidden.push(r);
  }
  payload.hidden = hidden;
  payload.totalMovies = payload.movies.length;
  payload.totalSeries = payload.series.length;
  writeFileSync(FILE, JSON.stringify(payload));
  console.log('hidden:', hidden.length, '| visible now:', payload.movies.length, 'movies +', payload.series.length, 'series');
}

if (phase === 'fill') {
  const dead = all.filter(r => !hasPlay(r) && r.detail_url && !state.fillDone[rowKey(r)]);
  console.log('dead rows with detail_url to try:', dead.length);
  let filled = 0, junk = 0;
  for (const r of dead) {
    let host = '';
    try { host = new URL(r.detail_url).hostname.replace(/^www\./, ''); } catch (e) {}
    if (host === 'mujyosi.store') {
      await enrichRowOnDemand(r);
    } else if (/review|news|blog/i.test(r.detail_url)) {
      state.fillDone[rowKey(r)] = 'review';
      junk++;
      continue;
    } else {
      const d = await probeDetail(r.detail_url);
      if (d && (d.dls.length || d.mfs.length)) {
        const eps = [];
        const urls = d.dls.length ? d.dls : d.mfs;
        urls.forEach((u, i) => eps.push({ num: i + 1, season: 1, episode: i + 1, title: urls.length > 1 ? 'Part ' + String.fromCharCode(65 + i) : 'Part A', url: u, dl: u }));
        if (!r.episodes || !r.episodes.length) r.episodes = eps;
        if (!r.downloadUrl) r.downloadUrl = urls[0];
        if (!r.watchUrl) r.watchUrl = urls[0];
        if (!r.img && d.tmdbPoster) r.img = d.tmdbPoster;
      }
    }
    state.fillDone[rowKey(r)] = hasPlay(r) ? 'filled' : 'empty';
    if (hasPlay(r)) filled++;
    await sleep(400);
    if (filled % 40 === 0 && filled) {
      writeFileSync(STATE_FILE, JSON.stringify(state));
      writeFileSync(FILE, JSON.stringify(payload));
      console.log('  progress filled', filled, '| junk marked', junk);
    }
  }
  writeFileSync(STATE_FILE, JSON.stringify(state));
  writeFileSync(FILE, JSON.stringify(payload));
  console.log('fill pass done: newly filled', filled, '| junk/review pages marked', junk, '| still dead:', all.filter(r => !hasPlay(r)).length);
}

if (phase === 'tmdb') {
  const todo = all
    .filter(r => !r.trailer || !r.img || !(parseInt(r.year, 10) >= 1950))
    .sort((a, b) => (hasPlay(b) ? 1 : 0) - (hasPlay(a) ? 1 : 0));
  console.log('tmdb backfill candidates:', todo.length);
  let trailers = 0, posters = 0, years = 0, none = 0;
  for (const r of todo) {
    const key = norm(r.title) + (r.year ? '|' + r.year : '');
    let hit = cache[key];
    if (hit === undefined) {
      try {
        const q = new URLSearchParams({ query: r.title, type: String(r.type) === 'series' ? 'series' : 'movie' });
        if (parseInt(r.year, 10) >= 1950) q.set('year', String(r.year));
        const res = await fetch(BASE + '/api/tmdb?' + q.toString(), { headers: UA, signal: AbortSignal.timeout(12000) });
        hit = res.ok ? await res.json() : null;
        if (hit && hit.poster_url === undefined) hit = null;
      } catch (e) { hit = null; }
      cache[key] = hit;
      await sleep(280);
    }
    if (hit) {
      if (!r.trailer && hit.trailer_url) { r.trailer = hit.trailer_url; trailers++; }
      if (!r.img && hit.poster_url) { r.img = hit.poster_url; posters++; }
      if (!(parseInt(r.year, 10) >= 1950) && hit.year) { r.year = parseInt(hit.year, 10) || r.year; years++; }
      if (!r.desc && hit.description) r.desc = String(hit.description).slice(0, 600);
      if (!r.genre && hit.genre) { r.genre = hit.genre; r.genres = [hit.genre]; }
      if (!r.country && hit.country) r.country = hit.country;
    } else none++;
    if (trailers % 50 === 0 && trailers) {
      writeFileSync(CACHE_FILE, JSON.stringify(cache));
      writeFileSync(FILE, JSON.stringify(payload));
      console.log('  progress trailers+' + trailers, 'posters+' + posters, 'years+' + years, '| none', none);
    }
  }
  writeFileSync(CACHE_FILE, JSON.stringify(cache));
  writeFileSync(FILE, JSON.stringify(payload));
  console.log('tmdb pass done: trailers+' + trailers, 'posters+' + posters, 'years+' + years, '| no tmdb match:', none);
}
