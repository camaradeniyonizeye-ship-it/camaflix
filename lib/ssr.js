/* Shared data layer for the Next.js SSR catalog pages. Rows come from the
   same lib/layout fetchers the watch/genre/interpreter functions use, so
   caching behavior stays identical across the site. */
const { fetchCatalogRows, fetchDubbers } = require("./layout");

/* Fast Supabase keys, env-first with the legacy names as fallback. Exported
   so every SSR entry point resolves the same project URL/keys. */
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || "";

let _cache = { rows: null, dubberMap: null, at: 0 };
async function catalog() {
  if (_cache.rows && Date.now() - _cache.at < 60000) return _cache;
  const [rows, dubbers] = await Promise.all([fetchCatalogRows(), fetchDubbers()]);
  const dubberMap = {};
  (dubbers || []).forEach(function (d) {
    if (d && d.name) dubberMap[String(d.name).trim().toLowerCase()] = d.img || "";
  });
  const movies = rows.filter(function (r) { return (r.type || "movie") !== "series"; });
  const series = rows.filter(function (r) { return (r.type || "") === "series"; });
  _cache = { rows, movies, series, dubberMap, at: Date.now() };
  return _cache;
}

function genreList(m) {
  if (Array.isArray(m.genres) && m.genres.length) return m.genres.map(function (g) { return String(g).trim(); }).filter(Boolean);
  return String(m.genre || "").split(",").map(function (g) { return g.trim(); }).filter(Boolean);
}
function countryList(m) {
  if (Array.isArray(m.countries) && m.countries.length) return m.countries.map(function (c) { return String(c).trim(); }).filter(Boolean);
  return String(m.country || "").split(",").map(function (c) { return c.trim(); }).filter(Boolean);
}
function countryKey(s) { return String(s || "").toLowerCase().replace(/[^a-z]/g, ""); }
function sameName(a, b) { return String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase(); }

/* One shared filter+sort+paginate engine for /movies, /series and /search.
   params: { g, y, c, d, sort, page, q } */
function filterSort(rows, params, forceType) {
  const p = params || {};
  let list = rows.slice();
  if (forceType === "movie") list = list.filter(function (m) { return (m.type || "movie") !== "series"; });
  if (forceType === "series") list = list.filter(function (m) { return (m.type || "") === "series"; });
  const q = String(p.q || "").trim().toLowerCase();
  if (q) {
    const words = q.split(/\s+/).filter(Boolean);
    list = list.filter(function (m) {
      const hay = String(m.title || "").toLowerCase() + " " + String(m.dubber || "").toLowerCase() + " " + genreList(m).join(" ").toLowerCase();
      return words.every(function (w) { return hay.indexOf(w) !== -1; });
    });
  }
  if (p.g) list = list.filter(function (m) { return genreList(m).some(function (x) { return x.toLowerCase() === String(p.g).toLowerCase(); }); });
  if (p.y) list = list.filter(function (m) { return String(m.year) === String(p.y); });
  if (p.c) list = list.filter(function (m) { return countryList(m).some(function (x) { return countryKey(x) === countryKey(p.c); }); });
  if (p.d) list = list.filter(function (m) { return sameName(m.dubber, p.d); });
  const sort = String(p.sort || "recent");
  if (sort === "popular") list.sort(function (a, b) { return (b.views || 0) - (a.views || 0); });
  else if (sort === "rated") list.sort(function (a, b) { return (b.rating || 8.9) - (a.rating || 8.9); });
  else if (sort === "az") list.sort(function (a, b) { return String(a.title).localeCompare(String(b.title)); });
  else {
    list.sort(function (a, b) {
      const ya = parseInt(a.year, 10) || 0, yb = parseInt(b.year, 10) || 0;
      if (yb !== ya) return yb - ya;
      return (Date.parse(b.created_at || "") || 0) - (Date.parse(a.created_at || "") || 0);
    });
  }
  return list;
}

/* 58 per batch: on mobile the catalog grid is 2 columns, so 58 fills exactly
   29 full rows with no orphan/gap row. Desktop uses the same batch size. */
const PAGE_SIZE = 58;
function paginate(list, params) {
  const total = list.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  let page = parseInt((params || {}).page, 10) || 1;
  if (page < 1) page = 1;
  if (page > pages) page = pages;
  return { slice: list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), page: page, pages: pages, total: total };
}

/* Distinct filter option lists for the <select>s. */
function options(rows) {
  const g = {}, y = {}, c = {}, d = {};
  rows.forEach(function (m) {
    genreList(m).forEach(function (x) { g[x] = 1; });
    if (m.year) y[String(m.year)] = 1;
    countryList(m).forEach(function (x) { c[x] = 1; });
    const dv = String(m.dubber || "").trim();
    if (dv) d[dv] = 1;
  });
  const numSort = function (a, b) { return (parseInt(b, 10) || 0) - (parseInt(a, 10) || 0); };
  return {
    genres: Object.keys(g).sort(),
    years: Object.keys(y).sort(numSort),
    countries: Object.keys(c).sort(),
    dubbers: Object.keys(d).sort()
  };
}

module.exports = { catalog, filterSort, paginate, options, PAGE_SIZE, genreList, countryList, SUPABASE_URL, SUPABASE_ANON_KEY };
