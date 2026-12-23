const data = require("../data");
const { mergeCatalogRows, MOVIES_TABLE, SERIES_TABLE, sbHeaders, SUPABASE_URL } = require("../catalog-tables");
const { loadFallbackRows } = require("../catalog-fallback");

const CACHE_CONTROL = "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400";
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
    const path = String(req.url || "/api/catalog");
    return {
      cache: caches.default,
      request: new Request(base + (path.charAt(0) === "/" ? path : "/" + path), {
        headers: { accept: "application/json" }
      })
    };
  } catch (e) {
    return null;
  }
}

async function sendJson(req, res, code, obj, target) {
  const body = JSON.stringify(obj);
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", code === 200 ? CACHE_CONTROL : "no-store");
  if (code === 200 && target) {
    try {
      const response = new Response(body, {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": CACHE_CONTROL }
      });
      await target.cache.put(target.request, response);
    } catch (e) {}
  }
  res.end(body);
}

async function readBatches(table, extraType, params) {
  if (!SUPABASE_URL) return null;
  const p = new URLSearchParams(params);
  if (extraType) p.set("type", "eq." + extraType);
  let rows = [];
  for (let off = 0; off < 20000; off += 1000) {
    p.set("offset", String(off));
    p.set("limit", "1000");
    try {
      const r = await fetch(SUPABASE_URL + "/rest/v1/" + table + "?" + p.toString(), {
        headers: sbHeaders(),
        signal: AbortSignal.timeout(10000)
      });
      if (!r.ok) return null;
      const batch = await r.json().catch(function () { return []; });
      if (!Array.isArray(batch) || !batch.length) break;
      rows = rows.concat(batch);
      if (batch.length < 1000) break;
    } catch (e) {
      return null;
    }
  }
  return rows;
}

async function catalogRows(type, params) {
  let rows;
  if (type === "series") {
    rows = await readBatches(SERIES_TABLE, null, params);
    if (rows === null) rows = await readBatches(MOVIES_TABLE, "series", params);
  } else if (type === "movie") {
    rows = await readBatches(MOVIES_TABLE, "movie", params);
  } else {
    const pair = await Promise.all([
      readBatches(MOVIES_TABLE, null, params),
      readBatches(SERIES_TABLE, null, params)
    ]);
    if (pair[0] === null && pair[1] === null) rows = null;
    else rows = mergeCatalogRows(pair[0] || [], pair[1] || []);
  }
  if (rows === null) {
    rows = loadFallbackRows();
    if (type === "movie") rows = rows.filter(function (r) { return String(r && r.type || "movie") !== "series"; });
    if (type === "series") rows = rows.filter(function (r) { return String(r && r.type || "").toLowerCase() === "series"; });
  }
  return Array.isArray(rows) ? rows : [];
}

const DETAIL_FIELDS = 'id,title,type,year,genre,genres,country,countries,dubber,rating,views,img,"desc",created_at,coming_soon,episodes,"watchUrl","downloadUrl","downloadOverride","telegramUrl",trailer';

function itemMatches(row, id, slug) {
  if (!row) return false;
  if (id && String(row.id) === id) return true;
  if (!slug) return false;
  const titleSlug = data.catalogSlug(row.title);
  if (titleSlug === slug) return true;
  const dubberSlug = data.catalogSlug(row.dubber);
  return !!dubberSlug && titleSlug + "-by-" + dubberSlug === slug;
}

function fallbackItem(candidate, id, slug) {
  const rows = loadFallbackRows();
  return rows.find(function (r) { return itemMatches(r, id, slug); }) ||
    rows.find(function (r) {
      return candidate && r.title === candidate.title && String(r.dubber || "") === String(candidate.dubber || "");
    }) || candidate;
}

async function fetchItemDetails(candidate, id, slug) {
  if (!candidate) return null;
  if (candidate.watchUrl || candidate.downloadUrl || Array.isArray(candidate.episodes)) return candidate;
  if (!SUPABASE_URL) return fallbackItem(candidate, id, slug);
  const isSeries = String(candidate.type || "").toLowerCase() === "series";
  const tables = isSeries ? [SERIES_TABLE, MOVIES_TABLE] : [MOVIES_TABLE, SERIES_TABLE];
  for (const table of tables) {
    const p = new URLSearchParams();
    p.set("select", DETAIL_FIELDS);
    p.set("title", "eq." + candidate.title);
    if (candidate.dubber) p.set("dubber", "eq." + candidate.dubber);
    if (table === MOVIES_TABLE && isSeries) p.set("type", "eq.series");
    p.set("order", "id.desc");
    p.set("limit", "20");
    try {
      const r = await fetch(SUPABASE_URL + "/rest/v1/" + table + "?" + p.toString(), {
        headers: sbHeaders(),
        signal: AbortSignal.timeout(10000)
      });
      if (!r.ok) continue;
      const rows = await r.json().catch(function () { return []; });
      if (Array.isArray(rows) && rows.length) return rows[0];
    } catch (e) {}
  }
  return fallbackItem(candidate, id, slug);
}

module.exports = async function handler(req, res) {
  const target = req.method === "GET" ? cacheTarget(req) : null;
  if (target) {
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
      const rows = await catalogRows("all", itemParams);
      const candidate = rows.find(function (r) { return itemMatches(r, itemId, itemSlug); });
      if (!candidate) return await sendJson(req, res, 404, { error: "Catalog item not found." }, null);
      const detailed = await fetchItemDetails(candidate, itemId, itemSlug);
      const item = detailed && detailed.id == null
        ? Object.assign({}, detailed, { id: data.slimCatalogRow(detailed).id })
        : detailed;
      return await sendJson(req, res, 200, { items: [item], total: 1, hasMore: false }, target);
    }
    const rows = await catalogRows(type, params);
    const filtered = data.applyCatalogFilters(rows, {
      genre: genre,
      interpreter: interp,
      year: year,
      country: countryQ,
      q: search
    });
    filtered.sort(SORT_COMPARATORS[sort] || SORT_COMPARATORS.recent);
    const total = filtered.length;
    const list = full ? filtered : filtered.slice(offset, offset + limit);
    return await sendJson(req, res, 200, {
      items: data.slimCatalogRows(list),
      total: total,
      hasMore: full ? false : offset + list.length < total
    }, target);
  } catch (e) {
    return sendJson(req, res, 502, { error: "Catalog is temporarily unavailable." }, null);
  }
};
