const data = require("../data");
const { mergeCatalogRows, MOVIES_TABLE, SERIES_TABLE, fetchTableAll } = require("../catalog-tables");
const { loadFallbackRows } = require("../catalog-fallback");
const { groupCatalogRows, normalizeRow, normalizeRows } = require("../catalog-normalize");

const CACHE_CONTROL = "public, max-age=300, s-maxage=1800, stale-while-revalidate=3600";
const SORTS = {
  recent: "year.desc.nullslast,created_at.desc.nullslast,id.desc",
  popular: "views.desc.nullslast",
  rated: "rating.desc.nullslast",
  az: "title.asc.nullslast"
};
const SORT_COMPARATORS = {
  recent: function (a, b) {
    const ya = Number(a && a.year) || 0, yb = Number(b && b.year) || 0;
    if (ya !== yb) return yb - ya;
    const ca = String((a && a.created_at) || ""), cb = String((b && b.created_at) || "");
    if (ca !== cb) return cb.localeCompare(ca);
    return (Number(b && b.id) || 0) - (Number(a && a.id) || 0);
  },
  popular: function (a, b) { return (Number(b && b.views) || 0) - (Number(a && a.views) || 0); },
  rated: function (a, b) { return (Number(b && b.rating) || 0) - (Number(a && a.rating) || 0); },
  az: function (a, b) { return String((a && a.title) || "").localeCompare(String((b && b.title) || "")); }
};

function cacheTarget(req) {
  try {
    if (!globalThis.caches || !caches.default || typeof Request === "undefined") return null;
    const base = String(process.env.NEXT_PUBLIC_SITE_URL || "https://watch.camaflixfilms.workers.dev").replace(/\/+$/, "");
    const url = new URL(String(req.url || "/api/catalog"), base);
    const headers = req.headers || {};
    const refresh = url.searchParams.has("refresh") || String(headers["x-camaflix-refresh"] || headers["X-Camaflix-Refresh"] || "") === "1";
    url.searchParams.delete("refresh");
    const full = url.searchParams.get("full") === "1" || url.searchParams.get("full") === "true";
    const request = new Request(url.toString(), { headers: { accept: "application/json" } });
    let rescueRequest = null;
    if (full) {
      const rescueUrl = new URL(url.toString());
      rescueUrl.searchParams.set("__camaflix_rescue", "1");
      rescueRequest = new Request(rescueUrl.toString(), { headers: { accept: "application/json" } });
    }
    return { cache: caches.default, request, rescueRequest, refresh };
  } catch (e) {
    return null;
  }
}

async function sendJson(req, res, code, obj, target, cacheable) {
  const body = JSON.stringify(obj);
  const canCache = code === 200 && cacheable !== false;
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", canCache ? CACHE_CONTROL : "no-store");
  if (canCache && target) {
    try {
      await target.cache.put(target.request, new Response(body, {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": CACHE_CONTROL }
      }));
      if (target.rescueRequest) {
        await target.cache.put(target.rescueRequest, new Response(body, {
          status: 200,
          headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=604800" }
        }));
      }
    } catch (e) {}
  }
  res.end(body);
}

async function sendRescue(res, target) {
  if (!target || !target.rescueRequest || target.refresh) return false;
  try {
    const hit = await target.cache.match(target.rescueRequest);
    if (!hit) return false;
    const body = await hit.text();
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=86400");
    res.end(body);
    return true;
  } catch (e) {
    return false;
  }
}

async function sendCatalogResult(req, res, obj, target, fromFallback) {
  if (fromFallback && await sendRescue(res, target)) return;
  return sendJson(req, res, 200, obj, fromFallback ? null : target, !fromFallback);
}

async function readBatches(table, extraType, params) {
  const p = new URLSearchParams(params);
  if (extraType) p.set("type", "eq." + extraType);
  p.set("limit", "1000");
  p.delete("offset");
  const rows = await fetchTableAll(table, p.toString());
  return Array.isArray(rows) ? rows : null;
}

async function catalogRows(type, params, withMeta) {
  let rows;
  let usedFallback = false;
  if (type === "series") {
    rows = await readBatches(SERIES_TABLE, null, params);
    if (rows === null) rows = await readBatches(MOVIES_TABLE, "series", params);
  } else if (type === "movie") {
    rows = await readBatches(MOVIES_TABLE, "movie", params);
  } else {
    const movies = await readBatches(MOVIES_TABLE, null, params);
    const series = await readBatches(SERIES_TABLE, null, params);
    if (movies === null && series === null) rows = null;
    else rows = mergeCatalogRows(movies || [], series || []);
  }
  if (rows === null) {
    usedFallback = true;
    rows = loadFallbackRows();
    if (type === "movie") rows = rows.filter(function (r) { return String(r && r.type || "movie") !== "series"; });
    if (type === "series") rows = rows.filter(function (r) { return String(r && r.type || "").toLowerCase() === "series"; });
  }
  const result = groupCatalogRows(normalizeRows(Array.isArray(rows) ? rows : []));
  return withMeta ? { rows: result, fallback: usedFallback } : result;
}

const DETAIL_FIELDS = 'id,title,type,year,genre,genres,country,countries,dubber,rating,views,img,"desc",created_at,coming_soon,episodes,"watchUrl","downloadUrl","downloadOverride","telegramUrl",trailer';

function itemMatches(row, id, slug) {
  if (!row) return false;
  if (id && String(row.id) === id) return true;
  if (!slug) return false;
  const titles = [row.title].concat(Array.isArray(row.watchAliases) ? row.watchAliases : []);
  const titleSlug = data.catalogSlug(row.title);
  if (titles.some(function (title) { return data.catalogSlug(title) === slug; })) return true;
  const dubberSlug = data.catalogSlug(row.dubber);
  if (!dubberSlug) return false;
  return titles.some(function (title) { return data.catalogSlug(title) + "-by-" + dubberSlug === slug; }) || titleSlug + "-by-" + dubberSlug === slug;
}

function fallbackItem(candidate, id, slug) {
  const rows = loadFallbackRows();
  return rows.find(function (r) { return itemMatches(r, id, slug); }) ||
    rows.find(function (r) {
      return candidate && r.title === candidate.title && String(r.dubber || "") === String(candidate.dubber || "");
    }) || candidate;
}

function mergeItemCandidate(candidate, detailed) {
  if (!detailed) return candidate;
  if (Array.isArray(candidate.watchAliases) && candidate.watchAliases.length) {
    return Object.assign({}, detailed, candidate);
  }
  return detailed;
}

async function fetchItemDetails(candidate, id, slug) {
  if (!candidate) return null;
  const isSeries = String(candidate.type || "").toLowerCase() === "series";
  const tables = isSeries ? [SERIES_TABLE, MOVIES_TABLE] : [MOVIES_TABLE, SERIES_TABLE];
  for (const table of tables) {
    const p = new URLSearchParams();
    p.set("select", DETAIL_FIELDS);
    if (candidate.id != null) p.set("id", "eq." + candidate.id);
    else {
      p.set("title", "eq." + candidate.title);
      if (candidate.dubber) p.set("dubber", "eq." + candidate.dubber);
    }
    if (table === MOVIES_TABLE && isSeries) p.set("type", "eq.series");
    p.set("order", "id.desc");
    p.set("limit", candidate.id != null ? "1" : "20");
    const rows = await fetchTableAll(table, p.toString());
    if (Array.isArray(rows) && rows.length) {
      const row = rows.find(function (item) {
        return String(item.id) === String(candidate.id) && String(item.type || "movie").toLowerCase() === String(candidate.type || "movie").toLowerCase();
      }) || rows[0];
      return mergeItemCandidate(candidate, normalizeRow(row));
    }
  }
  return mergeItemCandidate(candidate, fallbackItem(candidate, id, slug));
}

module.exports = async function handler(req, res) {
  const target = req.method === "GET" ? cacheTarget(req) : null;
  if (target && !target.refresh) {
    try {
      const hit = await target.cache.match(target.request);
      if (hit) {
        res.statusCode = hit.status;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", CACHE_CONTROL);
        res.end(await hit.text());
        return;
      }
    } catch (e) {}
  }
  if (req.method !== "GET") return sendJson(req, res, 405, { error: "Method not allowed" }, null);

  const q = req.query || {};
  const full = q.full === "1" || q.full === "true";
  const slim = q.slim === "1" || q.slim === "true";
  const type = q.type === "series" || q.type === "movie" ? q.type : "all";
  const offset = Math.max(0, parseInt(q.offset, 10) || 0);
  const limit = Math.min(48, Math.max(1, parseInt(q.limit, 10) || 24));
  const sort = SORTS[q.sort] ? q.sort : "recent";
  const params = new URLSearchParams();
  params.set("select", data.CATALOG_CARD_FIELDS);
  params.set("order", SORTS[sort]);

  const genre = String(q.genre || "").trim().slice(0, 60);
  const interp = String(q.interpreter || q.dubber || "").trim().slice(0, 80);
  const year = String(q.year || "").trim().slice(0, 6);
  const countryQ = String(q.country || "").trim().slice(0, 60);
  const search = String(q.q || "").trim().slice(0, 60);
  if (interp) params.set("dubber", "ilike.*" + interp + "*");
  if (year) params.set("year", "eq." + (parseInt(year, 10) || year));
  const orParts = [];
  if (search) {
    orParts.push("title.ilike.*" + search + "*");
    orParts.push("dubber.ilike.*" + search + "*");
  }
  if (orParts.length) params.set("or", "(" + orParts.join(",") + ")");

  try {
    const itemId = String(q.item || q.id || "").trim();
    const itemSlug = String(q.slug || "").trim();
    if (itemId || itemSlug) {
      const itemParams = new URLSearchParams();
      itemParams.set("select", data.CATALOG_CARD_FIELDS);
      itemParams.set("order", SORTS.recent);
      const catalog = await catalogRows("all", itemParams, true);
      const candidate = catalog.rows.find(function (r) { return itemMatches(r, itemId, itemSlug); });
      if (!candidate) return await sendJson(req, res, 404, { error: "Catalog item not found." }, null);
      const detailed = await fetchItemDetails(candidate, itemId, itemSlug);
      const item = detailed && detailed.id == null
        ? Object.assign({}, detailed, { id: data.slimCatalogRow(detailed).id })
        : detailed;
      return await sendCatalogResult(req, res, { items: [item], total: 1, hasMore: false, fallback: catalog.fallback }, target, catalog.fallback);
    }
    const catalog = await catalogRows(type, params, true);
    const filtered = data.applyCatalogFilters(catalog.rows, {
      genre: genre,
      interpreter: interp,
      year: year,
      country: countryQ,
      q: search
    });
    filtered.sort(SORT_COMPARATORS[sort] || SORT_COMPARATORS.recent);
    const total = filtered.length;
    const list = (full || slim) ? filtered : filtered.slice(offset, offset + limit);
    return await sendCatalogResult(req, res, {
      items: data.slimCatalogRows(list),
      total: total,
      hasMore: (full || slim) ? false : offset + list.length < total,
      fallback: catalog.fallback
    }, target, catalog.fallback);
  } catch (e) {
    if (await sendRescue(res, target)) return;
    return sendJson(req, res, 502, { error: "Catalog is temporarily unavailable." }, null);
  }
};
