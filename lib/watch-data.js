const { fetchTableAll, mergeCatalogRows, MOVIES_TABLE, SERIES_TABLE } = require("./catalog-tables");
const { findRowByWatchSlug, findRowByNormalizedSlug, multiDubberSetFor, slugify } = require("./slug");
const { groupCatalogRows, normalizeRow, normalizeRows, parentIdOf, parseTitle } = require("./catalog-normalize");
const { loadFallbackRows } = require("./catalog-fallback");
const { moviesReadNodes, seriesReadNodes } = require("./read-nodes");

const DETAIL_FIELDS = 'id,title,type,year,genre,genres,dubber,rating,views,country,countries,img,"desc",created_at,coming_soon,episodes,"watchUrl","downloadUrl","downloadOverride","telegramUrl",trailer';
const CARD_FIELDS = 'id,title,type,year,genre,genres,dubber,rating,views,country,countries,img,created_at,coming_soon,episodes';
const CANDIDATE_FIELDS = 'id,title,type,dubber,img,"watchUrl","downloadUrl"';
const VARIANT_FIELDS = 'id,title,type,dubber,episodes,"watchUrl","downloadUrl","downloadOverride"';
const NAV_FIELDS = 'id,title,type,dubber,episodes';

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
  if (preserveIds) return dedupeRows(normalizeRows((pair[0] || []).concat(pair[1] || [])));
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

function hasPlayback(row) {
  const r = normalizeRow(row);
  return Boolean(r.watchUrl || r.downloadUrl || r.downloadOverride || (Array.isArray(r.episodes) && r.episodes.some(function (ep) {
    return ep && (ep.url || ep.watchUrl || ep.video_url || ep.dl || ep.downloadUrl || ep.download_url);
  })));
}

function pickRow(matches) {
  const rows = (matches || []).map(normalizeRow).sort(function (a, b) {
    return (parseInt(b && b.id, 10) || 0) - (parseInt(a && a.id, 10) || 0);
  });
  return rows.find(function (r) {
    return r && String(r.img || "").trim() && hasPlayback(r);
  }) || rows.find(function (r) { return r && String(r.img || "").trim(); }) || rows[0] || null;
}

function resolveFromRows(rows, slug, idParam) {
  const source = Array.isArray(rows) ? rows : [];
  let match = idParam ? pickRow(source.filter(function (r) { return parseInt(r.id, 10) === idParam; })) : null;
  if (!match && slug) {
    match = pickRow(findRowByWatchSlug(source, slug));
    if (!match) match = pickRow(findRowByNormalizedSlug(source, slug));
    if (!match && /^\d+$/.test(String(slug))) {
      match = pickRow(source.filter(function (r) { return parseInt(r.id, 10) === parseInt(slug, 10); }));
    }
  }
  return match;
}

function mergePlaybackRow(base, donor) {
  const out = Object.assign({}, base || {});
  const incoming = normalizeRow(donor || {});
  ["watchUrl", "downloadUrl", "downloadOverride", "telegramUrl"].forEach(function (field) {
    if (!out[field] && incoming[field]) out[field] = incoming[field];
  });
  if ((!Array.isArray(out.episodes) || !out.episodes.length) && Array.isArray(incoming.episodes) && incoming.episodes.length) {
    out.episodes = incoming.episodes;
  }
  ["img", "desc", "trailer", "year", "genre", "country"].forEach(function (field) {
    if (!out[field] && incoming[field]) out[field] = incoming[field];
  });
  return normalizeRow(out);
}

async function withPlaybackFallback(match) {
  if (!match || match.watchUrl || (Array.isArray(match.episodes) && match.episodes.length)) return match;
  const isSeries = String(match.type || "").toLowerCase() === "series";
  const table = isSeries ? SERIES_TABLE : MOVIES_TABLE;
  const nodes = (isSeries ? seriesReadNodes() : moviesReadNodes()).filter(function (node) {
    return node && node.url && node.key;
  });
  if (!nodes.length) return match;
  const qs = queryString(DETAIL_FIELDS, { id: "eq." + match.id }, null, 10, true);
  const results = await Promise.all(nodes.map(function (node) {
    return fetchTableAll(table, qs, { url: node.url, headers: { apikey: node.key, Authorization: "Bearer " + node.key } }).catch(function () { return null; });
  }));
  let merged = normalizeRow(match);
  results.forEach(function (rows) {
    (Array.isArray(rows) ? rows : []).forEach(function (row) {
      if (!row || String(row.id) !== String(match.id)) return;
      if (String(row.type || "movie").toLowerCase() !== String(match.type || "movie").toLowerCase()) return;
      merged = mergePlaybackRow(merged, row);
    });
  });
  return merged;
}

function titlePattern(value) {
  const words = String(value || "").toLowerCase().split("-").filter(Boolean);
  return words.length ? "*" + words.join("*") + "*" : "";
}

function rowMatchesVariant(variant, row, slug) {
  if (!variant || !row) return false;
  if (row.id != null && variant.id != null && String(row.id) === String(variant.id)) return true;
  const titles = [variant.title].concat(Array.isArray(variant.watchAliases) ? variant.watchAliases : []);
  return titles.some(function (title) {
    return title === row.title || slugify(title) === slugify(row.title) || (slug && slugify(title) === slug);
  });
}

async function explicitVariantsForRow(row) {
  const hasParentColumn = Boolean(parentIdOf(row)) || Object.prototype.hasOwnProperty.call(row, "parent_id") || Object.prototype.hasOwnProperty.call(row, "parentId");
  if (!hasParentColumn) return null;
  const requests = [];
  const parentId = parentIdOf(row);
  if (parentId) requests.push(fetchBoth(DETAIL_FIELDS, { id: "eq." + parentId }, null, 10, true).catch(function () { return []; }));
  const childParent = parentId || row.id;
  if (childParent != null) requests.push(fetchBoth(DETAIL_FIELDS, { parent_id: "eq." + childParent }, null, 100, true).catch(function () { return []; }));
  const results = await Promise.all(requests);
  const extra = dedupeRows([].concat.apply([], results.filter(Boolean)));
  if (!extra.length) return null;
  return groupCatalogRows(normalizeRows(dedupeRows([row].concat(extra))));
}

async function variantsForRow(row) {
  if (!row || !row.title) return row ? [row] : [];
  const explicit = await explicitVariantsForRow(row);
  if (explicit) return explicit;
  const parsed = parseTitle(row.title, row.type);
  const base = parsed.base || row.title;
  const variants = await fetchBoth(DETAIL_FIELDS, { title: "ilike." + titlePattern(base) }, null, 200, true).catch(function () { return []; });
  const source = variants && variants.length ? variants : [row];
  const grouped = groupCatalogRows(source);
  if (!grouped.some(function (variant) { return rowMatchesVariant(variant, row, ""); })) {
    grouped.push.apply(grouped, groupCatalogRows([row]));
  }
  return grouped;
}

async function makeTarget(row, fallbackRows, providedVariants) {
  const variants = providedVariants || (fallbackRows ? groupCatalogRows(fallbackRows) : await variantsForRow(row));
  const match = mergePlaybackRow(variants.find(function (variant) { return rowMatchesVariant(variant, row, ""); }) || normalizeRow(row), row);
  return {
    m: match,
    variants: variants,
    multi: multiDubberSetFor(fallbackRows || variants),
    fallbackRows: fallbackRows || null
  };
}

async function fetchWatchTarget(slug, idParam) {
  const numericId = idParam || (/^\d+$/.test(String(slug || "")) ? parseInt(slug, 10) : 0);
  if (numericId) {
    const rows = await fetchBoth(DETAIL_FIELDS, { id: "eq." + numericId }, null, 10, true);
    const match = rows && pickRow(rows.filter(function (r) { return parseInt(r.id, 10) === numericId; }));
    if (match) return makeTarget(await withPlaybackFallback(match), null);
  }

  if (slug) {
    const suffix = /^(.+?)-by-([a-z0-9-]+)$/.exec(slug);
    const patterns = suffix ? [suffix[1], slug] : [slug];
    const withoutPart = slug.replace(/-[a-z]$/i, "");
    if (withoutPart !== slug && withoutPart.length > 3 && patterns.indexOf(withoutPart) === -1) patterns.unshift(withoutPart);
    const groups = await Promise.all(patterns.map(function (pattern) {
      return fetchBoth(CANDIDATE_FIELDS, { title: "ilike." + titlePattern(pattern) }, null, 100, true);
    }));
    const candidates = dedupeRows([].concat.apply([], groups.filter(Boolean)));
    const candidate = pickRow(findRowByWatchSlug(candidates, slug)) ||
      pickRow(findRowByNormalizedSlug(candidates, slug));
    if (candidate) {
      const details = await fetchBoth(DETAIL_FIELDS, { id: "eq." + candidate.id }, null, 10, true);
      const sameType = details && details.filter(function (r) {
        return String(r.id) === String(candidate.id) && String(r.type || "movie").toLowerCase() === String(candidate.type || "movie").toLowerCase();
      });
      const match = sameType && sameType.length ? pickRow(sameType) : (details && pickRow(details.filter(function (r) { return String(r.id) === String(candidate.id); })));
      if (match) return makeTarget(await withPlaybackFallback(match), null);
    }
  }

  const rows = loadFallbackRows();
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
  return groupCatalogRows(variants || []);
}

let navCache = { at: 0, value: null };
async function fetchWatchNavCounts() {
  if (navCache.value && Date.now() - navCache.at < 300000) return navCache.value;
  const rows = groupCatalogRows(await fetchBoth(NAV_FIELDS, null, null, 1000, true) || []);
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
