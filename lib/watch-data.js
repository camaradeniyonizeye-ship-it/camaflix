const { fetchTableAll, mergeCatalogRows, MOVIES_TABLE, SERIES_TABLE } = require("./catalog-tables");
const { fetchCatalogRows } = require("./layout");
const { findRowByWatchSlug, multiDubberSetFor, slugify } = require("./slug");

const DETAIL_FIELDS = 'id,title,type,year,genre,genres,dubber,rating,views,country,countries,img,"desc",created_at,coming_soon,episodes,"watchUrl","downloadUrl","downloadOverride","telegramUrl",trailer';
const CARD_FIELDS = 'id,title,type,year,genre,genres,dubber,rating,views,country,countries,img,created_at,coming_soon,episodes';
const CANDIDATE_FIELDS = 'id,title,type,dubber,img,"watchUrl","downloadUrl"';
const VARIANT_FIELDS = 'id,title,type,dubber';
const NAV_FIELDS = 'id,title,type,dubber';

function queryString(fields, filters, order, limit) {
  const p = new URLSearchParams();
  p.set("select", fields);
  Object.keys(filters || {}).forEach(function (key) { p.set(key, filters[key]); });
  if (order) p.set("order", order);
  p.set("limit", String(limit || 1000));
  return p.toString();
}

async function fetchBoth(fields, filters, order, limit, preserveIds) {
  const qs = queryString(fields, filters, order, limit);
  const pair = await Promise.all([
    fetchTableAll(MOVIES_TABLE, qs).catch(function () { return null; }),
    fetchTableAll(SERIES_TABLE, qs).catch(function () { return null; })
  ]);
  if (!Array.isArray(pair[0]) && !Array.isArray(pair[1])) return null;
  if (preserveIds) return dedupeRows((pair[0] || []).concat(pair[1] || []));
  return mergeCatalogRows(pair[0] || [], pair[1] || []);
}

function dedupeRows(rows) {
  const seen = new Set();
  return (rows || []).filter(function (row) {
    if (!row) return false;
    const key = [row.type || "movie", row.id == null ? "" : row.id, slugify(row.title), slugify(row.dubber)].join(":");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function pickRow(matches) {
  const rows = (matches || []).slice().sort(function (a, b) {
    return (parseInt(b && b.id, 10) || 0) - (parseInt(a && a.id, 10) || 0);
  });
  return rows.find(function (r) {
    return r && String(r.img || "").trim() && (String(r.watchUrl || "").trim() || String(r.downloadUrl || "").trim());
  }) || rows.find(function (r) { return r && String(r.img || "").trim(); }) || rows[0] || null;
}

function resolveFromRows(rows, slug, idParam) {
  const source = Array.isArray(rows) ? rows : [];
  let match = null;
  if (idParam) match = source.find(function (r) { return parseInt(r.id, 10) === idParam; }) || null;
  if (!match && slug) {
    match = pickRow(findRowByWatchSlug(source, slug)) ||
      source.find(function (r) { return parseInt(r.id, 10) === parseInt(slug, 10); }) || null;
  }
  return match;
}

function titlePattern(value) {
  const words = String(value || "").toLowerCase().split("-").filter(Boolean);
  return words.length ? "*" + words.join("*") + "*" : "";
}

async function variantsForRow(row) {
  if (!row || !row.title) return row ? [row] : [];
  const variants = await fetchBoth(VARIANT_FIELDS, { title: "ilike." + row.title }, null, 100, true);
  return variants && variants.length ? variants : [row];
}

async function makeTarget(row, fallbackRows) {
  const variants = fallbackRows
    ? fallbackRows.filter(function (r) { return slugify(r && r.title) === slugify(row.title); })
    : await variantsForRow(row);
  return {
    m: row,
    variants: variants,
    multi: multiDubberSetFor(fallbackRows || variants),
    fallbackRows: fallbackRows || null
  };
}

async function fetchWatchTarget(slug, idParam) {
  const numericId = idParam || (/^\d+$/.test(String(slug || "")) ? parseInt(slug, 10) : 0);
  if (numericId) {
    const rows = await fetchBoth(DETAIL_FIELDS, { id: "eq." + numericId }, null, 10, true);
    const match = rows && rows.find(function (r) { return parseInt(r.id, 10) === numericId; });
    if (match) return makeTarget(match, null);
  }

  if (slug) {
    const suffix = /^(.+?)-by-([a-z0-9-]+)$/.exec(slug);
    const patterns = suffix ? [suffix[1], slug] : [slug];
    const groups = await Promise.all(patterns.map(function (pattern) {
      return fetchBoth(CANDIDATE_FIELDS, { title: "ilike." + titlePattern(pattern) }, null, 100, true);
    }));
    const candidates = dedupeRows([].concat.apply([], groups.filter(Boolean)));
    const candidate = pickRow(findRowByWatchSlug(candidates, slug));
    if (candidate) {
      const details = await fetchBoth(DETAIL_FIELDS, { id: "eq." + candidate.id }, null, 10, true);
      const match = details && details.find(function (r) { return String(r.id) === String(candidate.id); });
      if (match) return makeTarget(match, null);
    }
  }

  let rows = [];
  try { rows = await fetchCatalogRows(true); } catch (e) {}
  const match = resolveFromRows(rows, slug, idParam);
  if (!match) return { m: null, variants: [], multi: new Set(), fallbackRows: rows, catalogUnavailable: !rows.length };
  return makeTarget(match, rows);
}

async function fetchWatchPools(row) {
  const dubber = String(row.dubber || "").trim();
  const genres = String(row.genre || "").split(",").map(function (g) { return g.trim(); }).filter(Boolean);
  const moreRequest = dubber
    ? fetchBoth(CARD_FIELDS, { dubber: "ilike.*" + dubber + "*" }, null, 24).catch(function () { return []; })
    : Promise.resolve([]);
  const relatedRequest = genres.length
    ? fetchBoth(CARD_FIELDS, { or: "(" + genres.map(function (g) { return "genre.ilike.*" + g + "*"; }).join(",") + ")" }, null, 24).catch(function () { return []; })
    : Promise.resolve([]);
  const topRequest = fetchBoth(CARD_FIELDS, null, "views.desc.nullslast", 24).catch(function () { return []; });
  const pool = await Promise.all([moreRequest, relatedRequest, topRequest]);
  let relatedRows = dedupeRows(pool[1] || []);
  const genreNeedles = genres.map(function (g) { return g.toLowerCase(); });
  const genreMatches = relatedRows.filter(function (r) {
    const value = String(r.genre || "").toLowerCase();
    return genreNeedles.some(function (g) { return value.indexOf(g) !== -1; });
  }).length;
  if (genreMatches < 4) {
    const fallback = await fetchBoth(CARD_FIELDS, { type: "eq." + (row.type || "movie") }, null, 24).catch(function () { return []; });
    relatedRows = dedupeRows(relatedRows.concat(fallback || []));
  }
  return { moreRows: dedupeRows(pool[0] || []), relatedRows: relatedRows, topRows: dedupeRows(pool[2] || []) };
}

async function fetchWatchVariants(rows) {
  const titles = Array.from(new Set((rows || []).map(function (r) { return String(r && r.title || "").trim(); }).filter(Boolean)));
  if (!titles.length) return [];
  const list = titles.map(function (title) { return '"' + title.replace(/"/g, '\\"') + '"'; }).join(",");
  const variants = await fetchBoth(VARIANT_FIELDS, { title: "in.(" + list + ")" }, null, 1000, true).catch(function () { return []; });
  return variants || [];
}

let navCache = { at: 0, value: null };
async function fetchWatchNavCounts() {
  if (navCache.value && Date.now() - navCache.at < 300000) return navCache.value;
  const rows = await fetchBoth(NAV_FIELDS, null, null, 1000, true);
  if (!rows || !rows.length) return null;
  const dubs = new Set();
  let movies = 0;
  let series = 0;
  rows.forEach(function (row) {
    if (!row) return;
    if (String(row.type || "").toLowerCase() === "series") series++;
    else movies++;
    const dubber = String(row.dubber || "").trim().toLowerCase();
    if (dubber) dubs.add(dubber);
  });
  navCache = { at: Date.now(), value: { movies: movies, series: series, dubbers: dubs.size } };
  return navCache.value;
}

module.exports = {
  fetchWatchTarget: fetchWatchTarget,
  fetchWatchPools: fetchWatchPools,
  fetchWatchVariants: fetchWatchVariants,
  fetchWatchNavCounts: fetchWatchNavCounts,
  dedupeRows: dedupeRows
};
