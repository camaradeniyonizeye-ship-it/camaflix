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
const PAGE_SIZE = 24;
function paginate(list, params) {
  const total = list.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  let page = parseInt((params || {}).page, 10) || 1;
  if (page < 1) page = 1;
  if (page > pages) page = pages;
  return { slice: list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), page: page, pages: pages, total: total };
}

/* Distinct filter option lists for the <select>s: deterministic cleaning so
   dropdowns never show raw comma-joined strings or messy casing — split on
   , / |, normalize aliases, title-case, drop garbage, dedupe, strict sort. */
const GENRE_ALIASES = { scifi: "Science Fiction", sciencefiction: "Science Fiction" };
function titleCaseWord(s) {
  return String(s || "").toLowerCase().replace(/(^|[\s'\-\/])([a-z])/g, function (m, p1, p2) { return p1 + p2.toUpperCase(); });
}
function splitMulti(v) {
  return String(v || "").split(/[,\/|]/).map(function (s) { return s.trim(); }).filter(Boolean);
}
function normalizeGenre(g) {
  const raw = String(g || "").trim();
  if (!raw) return "";
  const key = raw.toLowerCase().replace(/[\s_\-]+/g, "");
  if (GENRE_ALIASES[key]) return GENRE_ALIASES[key];
  if (/^\d+$/.test(raw)) return "";
  return titleCaseWord(raw);
}
/* Lowercase match list for a genre query so "Science Fiction" also matches
   rows storing "Sci-Fi" / "SciFi" (mirrors the API's or-filter). */
function genreMatchList(g) {
  const gl = String(g || "").trim().toLowerCase();
  if (!gl) return [];
  const key = gl.replace(/[\s_\-]+/g, "");
  if (key === "scifi" || key === "sciencefiction") return ["science fiction", "sci-fi", "scifi"];
  return [gl];
}
function options(rows) {  const gset = new Set(), yset = new Set(), cset = new Set(), dmap = new Map();
  const maxYear = new Date().getFullYear() + 1;
  (rows || []).forEach(function (m) {
    const gs = (Array.isArray(m.genres) && m.genres.length) ? m.genres : splitMulti(m.genre);
    gs.forEach(function (x) { const n = normalizeGenre(x); if (n) gset.add(n); });
    const yr = parseInt(m.year, 10);
    if (yr >= 1950 && yr <= maxYear) yset.add(String(yr));
    const cs = (Array.isArray(m.countries) && m.countries.length) ? m.countries : splitMulti(m.country);
    cs.forEach(function (x) { const c = titleCaseWord(x); if (c && !/^\d+$/.test(c)) cset.add(c); });
    const dv = String(m.dubber || "").replace(/\s+/g, " ").trim();
    if (dv) { const k = dv.toLowerCase(); if (!dmap.has(k)) dmap.set(k, titleCaseWord(dv)); }
  });
  const loc = function (a, b) { return a.localeCompare(b); };
  return {
    genres: Array.from(gset).sort(loc),
    years: Array.from(yset).sort(function (a, b) { return Number(b) - Number(a); }),
    countries: Array.from(cset).sort(loc),
    dubbers: Array.from(dmap.values()).sort(loc)
  };
}

module.exports = { catalog, filterSort, paginate, options, PAGE_SIZE, genreList, countryList, genreMatchList, SUPABASE_URL, SUPABASE_ANON_KEY };
