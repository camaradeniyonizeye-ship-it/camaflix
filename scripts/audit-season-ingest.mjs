#!/usr/bin/env node
/* Season ingestion audit — series/season flow into Supabase Server 2 (series)
   and data/catalog-fallback.json.

   Locked to the REAL pipeline files (there is no scripts/importers/ dir):
     - scripts/crawl-agasnow.mjs   (agasnow source: episodes carry {num,season})
     - scripts/crawl-mujyosi.mjs   (mujyosi source: merge phase)
     - scripts/build-rich-fallback.mjs (kinyafilms + agasobanuyelive + ncdtv)
     - scripts/merge-agasnow.mjs   (fallback merge, key = norm(title) only)
     - scripts/seed-server2-series.mjs (Server 1 series + fallback -> Server 2)
     - scripts/parent-parts-fuzzy.mjs  (part-row -> parent attachment)
     - lib/db-hygiene.js           (title/season-label hygiene rules)

   READ-ONLY: never writes to either Supabase server. Server 2 "would-be
   upsert" errors are predicted by replaying seed-server2-series.mjs's exact
   chunking/id rules against live Server 2 data when SUPABASE_2_URL +
   SUPABASE_2_SERVICE_ROLE_KEY are present.

   Env (optional, read-only): SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL +
     SUPABASE_ANON_KEY / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (Server 1),
     SUPABASE_2_URL + SUPABASE_2_SERVICE_ROLE_KEY (Server 2).
   Reads .env.local then .env when present (no extra packages).

   Run: node scripts/audit-season-ingest.mjs
   Out: reports/season-ingest-audit.json
*/
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';

function loadEnvFile(f) {
  if (!existsSync(f)) return;
  for (const line of readFileSync(f, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnvFile('.env.local');
loadEnvFile('.env');

const S1_URL = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://tawnugozqkjukpchjehd.supabase.co').replace(/\/+$/, '');
const S1_KEY = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_yVYvE080G-suCy5cmjFPkw_iWxaKrGD';
const URL2 = (process.env.SUPABASE_2_URL || '').replace(/\/+$/, '');
const KEY2 = process.env.SUPABASE_2_SERVICE_ROLE_KEY || '';

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const dubberKey = (s) => norm(s) || '(none)';

function seasonFromEpisode(e) {
  if (e && Number.isInteger(e.season) && e.season > 0) return e.season;
  if (e && Number.isInteger(e.s) && e.s > 0) return e.s;
  return 1;
}
/* "S01E02", "1x02", "Season 1 Episode 2" episode-title variants */
function episodeLabelVariant(e) {
  const t = String((e && e.title) || '');
  if (/\bs\d{1,2}\s?e\d{1,3}\b/i.test(t)) return 'S##E##';
  if (/\b\d{1,2}x\d{1,3}\b/i.test(t)) return 'N##xN##';
  if (/season\s*\d+/i.test(t)) return 'Season N';
  return null;
}
/* Series-title season suffixes that split one show into duplicate rows */
function titleSeasonSuffix(title) {
  const t = String(title || '');
  let m = t.match(/\b(?:season|saison)\s*(\d{1,2})\s*$/i);
  if (m) return { label: m[0], season: parseInt(m[1], 10) };
  m = t.match(/\s*\bs(\d{1,2})\b\s*$/i);
  if (m) return { label: m[0], season: parseInt(m[1], 10) };
  m = t.match(/\s*\((?:season|saison)\s*(\d{1,2})\)\s*$/i);
  if (m) return { label: m[0], season: parseInt(m[1], 10) };
  return null;
}
function playableEpisode(e) {
  return Boolean(e && (String(e.url || '').trim() || String(e.watchUrl || '').trim() || String(e.dl || '').trim()));
}
function rowHasPlayable(r) {
  if (Array.isArray(r.episodes) && r.episodes.length) return r.episodes.some(playableEpisode);
  return Boolean(String(r.watchUrl || '').trim() || String(r.downloadUrl || '').trim() ||
    String(r.downloadOverride || '').trim() || String(r.server2Url || '').trim() || String(r.telegramUrl || '').trim());
}
async function readRest(base, key, table) {
  const all = [];
  for (let off = 0; off < 60000; off += 1000) {
    try {
      const r = await fetch(`${base}/rest/v1/${table}?select=*&order=id.asc&limit=1000&offset=${off}`, {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(20000)
      });
      if (!r.ok) { all.errors = all.errors || []; all.errors.push(`HTTP ${r.status} @ offset ${off}`); break; }
      const rows = await r.json();
      all.push(...rows);
      if (rows.length < 1000) break;
    } catch (e) { (all.errors = all.errors || []).push(String(e.message)); break; }
  }
  return all;
}

const audit = { generatedAt: new Date().toISOString(), missingPaths: [], sources: {}, fallback: null, server1: null, server2: null, findings: {} };

/* ---- 0. Path check (report, never guess) ---- */
for (const p of ['scripts/importers/series.mjs', 'scripts/importers/seasons.mjs', 'lib/supabase-series.js']) {
  if (!existsSync(p)) audit.missingPaths.push(p);
}
const REAL_FILES = ['scripts/crawl-agasnow.mjs', 'scripts/crawl-mujyosi.mjs', 'scripts/build-rich-fallback.mjs',
  'scripts/merge-agasnow.mjs', 'scripts/seed-server2-series.mjs', 'scripts/parent-parts-fuzzy.mjs', 'lib/db-hygiene.js'];
audit.realPipelineFiles = REAL_FILES.filter((p) => existsSync(p));

/* ---- 1. Fallback series analysis ---- */
const payload = JSON.parse(readFileSync('data/catalog-fallback.json', 'utf8'));
const series = payload.series || [];
const bySource = {};
const dupByKey = new Map();      // norm(title)|norm(dubber) -> rows
const dupByTitle = new Map();    // norm(title) only (merge-agasnow key)
const seasonSplit = [];          // same base title differing only by season suffix
const noEpisodes = [];
const noPlayable = [];
const orphanSeasons = [];        // episode season > 1 without lower seasons present
const labelVariants = {};
let episodesTotal = 0, episodesNoPlay = 0;

for (const r of series) {
  const src = String(r.source || 'unknown');
  bySource[src] = (bySource[src] || 0) + 1;

  const k = norm(r.title) + '|' + dubberKey(r.dubber);
  (dupByKey.get(k) || dupByKey.set(k, []).get(k)).push(r.id ?? null);
  const kt = norm(r.title);
  (dupByTitle.get(kt) || dupByTitle.set(kt, []).get(kt)).push(r.id ?? null);

  const suf = titleSeasonSuffix(r.title);
  if (suf) seasonSplit.push({ id: r.id ?? null, title: r.title, season: suf.season, label: suf.label });

  const eps = Array.isArray(r.episodes) ? r.episodes : [];
  if (!eps.length) { noEpisodes.push({ id: r.id ?? null, title: r.title, source: src }); continue; }
  if (!rowHasPlayable(r)) noPlayable.push({ id: r.id ?? null, title: r.title, source: src });
  episodesTotal += eps.length;
  const seasonsPresent = new Set();
  for (const e of eps) {
    if (!playableEpisode(e)) episodesNoPlay++;
    seasonsPresent.add(seasonFromEpisode(e));
    const lv = episodeLabelVariant(e);
    if (lv) labelVariants[lv] = (labelVariants[lv] || 0) + 1;
  }
  const min = Math.min(...seasonsPresent);
  if (min > 1) orphanSeasons.push({ id: r.id ?? null, title: r.title, seasons: [...seasonsPresent].sort((a, b) => a - b) });
}

const dupSeriesByKey = [...dupByKey.entries()].filter(([, ids]) => ids.length > 1)
  .map(([k, ids]) => ({ key: k, rows: ids }));
const dupSeriesByTitle = [...dupByTitle.entries()].filter(([, ids]) => ids.length > 1).length;

/* season-split families: strip suffix, group by base title|dubber */
const baseIndex = new Map();
for (const r of series) {
  const suf = titleSeasonSuffix(r.title);
  const base = suf ? r.title.slice(0, r.title.length - suf.label.length) : r.title;
  const k = norm(base) + '|' + dubberKey(r.dubber);
  (baseIndex.get(k) || baseIndex.set(k, []).get(k)).push({ id: r.id ?? null, title: r.title, season: suf ? suf.season : null });
}
const splitFamilies = [...baseIndex.entries()].filter(([, rows]) => {
  const withSeason = rows.filter((r) => r.season);
  return withSeason.length > 0 && rows.length > withSeason.length;
}).map(([k, rows]) => ({ key: k, rows }));

audit.fallback = {
  file: 'data/catalog-fallback.json',
  seriesTotal: series.length,
  bySource,
  episodesTotal,
  episodesWithoutPlayableLink: episodesNoPlay,
  seriesWithoutEpisodes: { count: noEpisodes.length, sample: noEpisodes.slice(0, 25) },
  seriesWithoutPlayableLink: { count: noPlayable.length, sample: noPlayable.slice(0, 25) },
  duplicates: {
    byTitleAndDubber: { count: dupSeriesByKey.length, sample: dupSeriesByKey.slice(0, 25) },
    byTitleOnly: dupSeriesByTitle
  },
  seasonSplits: {
    seriesTitlesWithSeasonSuffix: { count: seasonSplit.length, sample: seasonSplit.slice(0, 25) },
    splitFamiliesSameBase: { count: splitFamilies.length, sample: splitFamilies.slice(0, 15) }
  },
  orphanSeasons: { count: orphanSeasons.length, sample: orphanSeasons.slice(0, 25) },
  episodeLabelVariants: labelVariants
};

/* ---- 2. Server 1 series (read-only, anon key) ---- */
try {
  const s1 = await readRest(S1_URL, S1_KEY, 'series');
  const s1Errors = s1.errors || [];
  const s1ByKey = new Map(s1.map((r) => [norm(r.title) + '|' + dubberKey(r.dubber), r]));
  /* Replay seed-server2-series.mjs key logic: DB rows overwrite fallback rows. */
  const overwritten = series.filter((r) => s1ByKey.has(norm(r.title) + '|' + dubberKey(r.dubber))).length;
  /* Id collisions the seed's seenIds guard resolves — and which copy wins. */
  const s1Ids = new Set(s1.map((r) => (Number.isInteger(r.id) ? r.id : -1)));
  const idCollisions = series.filter((r) => Number.isInteger(r.id) && s1Ids.has(r.id));
  audit.server1 = {
    url: S1_URL,
    seriesTotal: s1.length,
    readErrors: s1Errors,
    keyOverlapsFallback: overwritten,
    idCollisionsWithFallback: { count: idCollisions.length, sample: idCollisions.slice(0, 20).map((r) => ({ id: r.id, title: r.title, fallbackTitle: (series.find((f) => f.id === r.id) || {}).title || null })) }
  };
} catch (e) {
  audit.server1 = { url: S1_URL, error: String(e.message) };
}

/* ---- 3. Server 2 series + would-be upsert replay (read-only) ---- */
if (URL2 && KEY2) {
  try {
    const s2 = await readRest(URL2, KEY2, 'series');
    const s2Errors = s2.errors || [];
    const s2Ids = new Set(s2.map((r) => (Number.isInteger(r.id) ? r.id : -1)));
    const s2Keys = new Set(s2.map((r) => norm(r.title) + '|' + dubberKey(r.dubber)));
    /* seed-server2-series.mjs would upsert: S1 rows + fallback rows not
       key-collapsed. Predict on_conflict=id and plain-insert chunk errors. */
    const dbRows = audit.server1 && audit.server1.seriesTotal != null ? [] : [];
    const migrationSet = []; const seenIds = new Set();
    const s1rows = (audit.server1 && audit.server1.seriesTotal != null) ? await readRest(S1_URL, S1_KEY, 'series') : [];
    for (const r of [...(payload.series || []), ...s1rows]) migrationSet.push(r);
    const wouldUpsert = [];
    const keyMap = new Map();
    for (const r of migrationSet) keyMap.set(norm(r.title) + '|' + dubberKey(r.dubber), r);
    for (const r of keyMap.values()) {
      if (Number.isInteger(r.id)) {
        if (seenIds.has(r.id)) { continue; }
        seenIds.add(r.id);
      }
      wouldUpsert.push(r);
    }
    const conflictTargets = wouldUpsert.filter((r) => Number.isInteger(r.id) && s2Ids.has(r.id));
    const newInserts = wouldUpsert.filter((r) => !Number.isInteger(r.id));
    audit.server2 = {
      url: URL2,
      seriesTotal: s2.length,
      readErrors: s2Errors,
      wouldUpsertTotal: wouldUpsert.length,
      onConflictIdUpdates: { count: conflictTargets.length, sample: conflictTargets.slice(0, 20).map((r) => ({ id: r.id, title: r.title })) },
      plainInserts: { count: newInserts.length, sample: newInserts.slice(0, 20).map((r) => ({ title: r.title, dubber: r.dubber || null })) },
      alreadyPresentByTitleDubber: [...s2Keys].filter((k) => keyMap.has(k)).length,
      note: 'READ-ONLY replay of seed-server2-series.mjs chunk/id rules; nothing was written.'
    };
  } catch (e) {
    audit.server2 = { url: URL2, error: String(e.message) };
  }
} else {
  audit.server2 = { skipped: 'SUPABASE_2_URL / SUPABASE_2_SERVICE_ROLE_KEY not set — Server 2 not queried.' };
}

/* ---- 4. Headline findings ---- */
audit.findings = {
  summary: [
    `fallback series: ${series.length} across ${Object.keys(bySource).length} sources`,
    `series with no episodes: ${noEpisodes.length}`,
    `episodes without any playable link: ${episodesNoPlay}`,
    `duplicate title|dubber keys inside fallback: ${dupSeriesByKey.length}`,
    `series titles carrying a season suffix (split risk): ${seasonSplit.length}`,
    `split families (bare title + "Season N" twin): ${splitFamilies.length}`,
    `orphan seasons (starts at S>1): ${orphanSeasons.length}`
  ],
  knownRisks: [
    'merge-agasnow.mjs dedupes by norm(title) ONLY — two shows with the same title but different dubbers are silently merged (its "skipped" counter is never incremented).',
    'seed-server2-series.mjs keys on norm(title)|norm(dubber): a dubber mismatch between fallback and Server 1 yields TWO Server 2 rows (duplicate series).',
    'seed-server2-series.mjs comment says "Server 1 is the authority" for id collisions, but map insertion order keeps the FALLBACK copy first — the DB copy is dropped instead.',
    'No importer strips S01 / "Season 1" labels from series titles; such titles become separate Server 2 rows rather than season 2 of the base row.',
    'parent-parts-fuzzy.mjs attaches Part rows to the best >0.99 token-overlap parent and DELETES the child — single-token titles can attach to the wrong parent.'
  ]
};

mkdirSync('reports', { recursive: true });
writeFileSync('reports/season-ingest-audit.json', JSON.stringify(audit, null, 2));
console.log(audit.findings.summary.join('\n'));
console.log('\nfull report -> reports/season-ingest-audit.json');
