/* GET /api/catalog — paginated catalog feed powering the Load More button on
   /movies, /series and /umusobanuzi/[slug]. Server-side PostgREST filters act
   only as a cheap SUPERSET pre-filter; the strict token-safe matching from
   lib/data.js (whole genre tokens, alias groups, exact interpreter names)
   runs on the returned rows before pagination, so counts and pages are exact
   and short genre words can never substring-match inside longer ones
   ("Art" can't match "Martial Arts", "War" can't match "Star Wars").

   Params: type (movie|series|all), offset (0), limit (24, max 48),
   genre, interpreter (or dubber), year, country, q, sort (recent|popular|rated|az).
   Returns { items, total, hasMore }. */
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
const data = require("../data");
const { mergeCatalogRows, MOVIES_TABLE, SERIES_TABLE, sbHeaders } = require("../catalog-tables");

const SORTS = {
  recent: "year.desc.nullslast,created_at.desc.nullslast,id.desc",
  popular: "views.desc.nullslast",
  rated: "rating.desc.nullslast",
  az: "title.asc.nullslast"
};

/* In-process mirrors of the PostgREST sorts for the merged type=all path. */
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

function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  /* Edge cache successful catalog pages for 5 min (SWR 10): repeat page loads
     and Load More taps hit the Vercel edge and consume ZERO Supabase egress.
     Errors stay uncacheable. */
  res.setHeader("Cache-Control", code === 200
    ? "public, s-maxage=300, stale-while-revalidate=600"
    : "no-store");
  res.end(JSON.stringify(obj));
}

module.exports = async (req, res) => {
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return json(res, 503, { error: "Catalog is not configured." });

  const q = req.query || {};
  const type = q.type === "series" || q.type === "movie" ? q.type : "all";
  const offset = Math.max(0, parseInt(q.offset, 10) || 0);
  const limit = Math.min(48, Math.max(1, parseInt(q.limit, 10) || 24));
  const sort = SORTS[q.sort] ? q.sort : "recent";

  const params = new URLSearchParams();
  params.set("select", 'id,title,type,year,genre,genres,country,countries,dubber,rating,views,img,trailer,coming_soon,episodes,created_at');
  /* Type routing happens per-branch in the fetch below: series reads the
     dedicated `series` table (fallback movies eq.series), movie reads
     movies, all merges both tables. */
  /* Only sound supersets may be pre-filtered server-side: interpreter (ilike
     substring is a superset of the exact match) and q (same fields as the
     post-filter checks). Genre/country are NOT pre-filtered because a true
     token match can live in the `genres`/`countries` arrays while the plain
     `genre`/`country` strings omit it — pre-filtering those would drop real
     matches, so the strict post-filter sees every row of the type. */
  const orParts = [];
  const genre = String(q.genre || "").trim().slice(0, 60);
  const interp = String(q.interpreter || q.dubber || "").trim().slice(0, 80);
  if (interp) params.set("dubber", "ilike.*" + interp + "*");
  const year = String(q.year || "").trim().slice(0, 6);
  if (year) params.set("year", "eq." + (parseInt(year, 10) || year));
  const countryQ = String(q.country || "").trim().slice(0, 60);
  const search = String(q.q || "").trim().slice(0, 60);
  if (search) {
    orParts.push("title.ilike.*" + search + "*");
    orParts.push("dubber.ilike.*" + search + "*");
  }
  if (orParts.length) params.set("or", "(" + orParts.join(",") + ")");
  params.set("order", SORTS[sort]);

  try {
    /* PostgREST caps a single request at 1,000 rows; loop in 1,000-row
       batches so the strict post-filter sees the full catalog (same trick
       lib/layout fetchCatalogRows uses). Hard cap 20,000 rows for safety. */
    const MAX_ROWS = 20000;
    const BATCH = 1000;
    const readBatches = async (table, extraType) => {
      const p = new URLSearchParams(params);
      if (extraType) p.set("type", "eq." + extraType);
      let rows = [];
      for (let off = 0; off < MAX_ROWS; off += BATCH) {
        p.set("offset", String(off));
        p.set("limit", String(BATCH));
        const r = await fetch(SUPABASE_URL + "/rest/v1/" + table + "?" + p.toString(), {
          headers: sbHeaders(), signal: AbortSignal.timeout(10000)
        });
        if (!r.ok) return null;
        const batch = await r.json().catch(() => []);
        if (!Array.isArray(batch) || !batch.length) break;
        rows = rows.concat(batch);
        if (batch.length < BATCH) break;
      }
      return rows;
    };

    /* Split tables: series rows live in the `series` table after the split
       migration. type=series reads it with a movies-table fallback (pre-
       migration); type=movie stays on movies; type=all merges both tables. */
    let rows;
    if (type === "series") {
      rows = await readBatches(SERIES_TABLE, null);
      if (rows === null) rows = await readBatches(MOVIES_TABLE, "series");
    } else if (type === "movie") {
      rows = await readBatches(MOVIES_TABLE, "movie");
    } else {
      const [moviesRows, seriesRows] = await Promise.all([
        readBatches(MOVIES_TABLE, null),
        readBatches(SERIES_TABLE, null)
      ]);
      if (moviesRows === null && seriesRows === null) return json(res, 502, { error: "Catalog is temporarily unavailable." });
      rows = mergeCatalogRows(moviesRows || [], seriesRows || []);
    }
    if (rows === null) return json(res, 502, { error: "Catalog is temporarily unavailable." });

    /* Strict token-safe pass, then paginate locally so offset/limit/total
       always describe the exactly-filtered list. */
    const filtered = data.applyCatalogFilters(rows, {
      genre: genre,
      interpreter: interp,
      year: year,
      country: countryQ,
      q: search
    });
    if (type === "all") filtered.sort(SORT_COMPARATORS[sort] || SORT_COMPARATORS.recent);
    const total = filtered.length;
    const list = filtered.slice(offset, offset + limit);
    return json(res, 200, {
      items: list,
      total: total,
      hasMore: offset + list.length < total
    });
  } catch (e) {
    return json(res, 502, { error: "Catalog is temporarily unavailable." });
  }
};
