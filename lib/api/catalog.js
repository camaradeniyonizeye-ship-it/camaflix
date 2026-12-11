/* GET /api/catalog — paginated catalog feed powering the Load More button on
   /movies, /series and /umusobanuzi/[slug]. Same filters and sort semantics as
   the SSR catalog pages (case-insensitive partial genre/interpreter matches,
   eq year, or-search over title+interpreter), served from Supabase PostgREST
   with the publishable key and a slim card-only column select.

   Params: type (movie|series|all), offset (0), limit (24, max 48),
   genre, interpreter (or dubber), year, q, sort (recent|popular|rated|az).
   Returns { items, total, hasMore }. */
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
const { fetchTableAll, mergeCatalogRows, MOVIES_TABLE, SERIES_TABLE, sbHeaders } = require("../catalog-tables");

const SORTS = {
  recent: "year.desc.nullslast,created_at.desc.nullslast",
  popular: "views.desc.nullslast",
  rated: "rating.desc.nullslast",
  az: "title.asc.nullslast"
};

/* In-process mirrors of the PostgREST sorts for the merged type=all path. */
const SORT_COMPARATORS = {
  recent: function (a, b) {
    const ya = Number(a && a.year) || 0, yb = Number(b && b.year) || 0;
    if (ya !== yb) return yb - ya;
    return String((b && b.created_at) || "").localeCompare(String((a && a.created_at) || ""));
  },
  popular: function (a, b) { return (Number(b && b.views) || 0) - (Number(a && a.views) || 0); },
  rated: function (a, b) { return (Number(b && b.rating) || 0) - (Number(a && a.rating) || 0); },
  az: function (a, b) { return String((a && a.title) || "").localeCompare(String((b && b.title) || "")); }
};

/* Shared single-table page response: parse rows + content-range total. */
function paginated(res, r, offset) {
  return r.json().then(function (payload) {
    const list = Array.isArray(payload) ? payload : [];
    const cr = r.headers.get("content-range") || "";
    const total = parseInt(cr.split("/")[1], 10);
    const safeTotal = Number.isFinite(total) ? total : offset + list.length;
    return json(res, 200, {
      items: list,
      total: safeTotal,
      hasMore: offset + list.length < safeTotal
    });
  }, function () {
    return json(res, 200, { items: [], total: offset, hasMore: false });
  });
}

function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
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
  params.set("select", 'id,title,type,year,genre,country,dubber,rating,views,img,trailer,coming_soon,episodes,created_at');
  const genre = String(q.genre || "").trim().slice(0, 60);
  if (genre) {
    const gl = genre.toLowerCase().replace(/[\s_\-]+/g, "");
    if (gl === "scifi" || gl === "sciencefiction") {
      params.set("or", "(genre.ilike.*" + encodeURIComponent("Science Fiction") + "*,genre.ilike.*" + encodeURIComponent("Sci-Fi") + "*,genre.ilike.*" + encodeURIComponent("SciFi") + "*)");
    } else {
      params.set("genre", "ilike.*" + encodeURIComponent(genre) + "*");
    }
  }
  const interp = String(q.interpreter || q.dubber || "").trim().slice(0, 80);
  if (interp) params.set("dubber", "ilike.*" + encodeURIComponent(interp) + "*");
  const year = String(q.year || "").trim().slice(0, 6);
  if (year) params.set("year", "eq." + encodeURIComponent(year));
  const search = String(q.q || "").trim().slice(0, 60);
  if (search) params.set("or", "(title.ilike.*" + encodeURIComponent(search) + "*,dubber.ilike.*" + encodeURIComponent(search) + "*)");
  params.set("order", SORTS[sort]);

  try {
    /* Split tables: series rows live in the `series` table after the split
       migration. type=series reads it with a movies-table fallback (pre-
       migration); type=all merges both tables. type=movie stays on movies. */
    if (type === "series") {
      params.set("offset", String(offset));
      params.set("limit", String(limit));
      let r = await fetch(SUPABASE_URL + "/rest/v1/" + SERIES_TABLE + "?" + params.toString(), {
        headers: sbHeaders(), signal: AbortSignal.timeout(10000)
      });
      if (!r.ok) {
        params.set("type", "eq.series");
        r = await fetch(SUPABASE_URL + "/rest/v1/" + MOVIES_TABLE + "?" + params.toString(), {
          headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + SUPABASE_ANON_KEY, Prefer: "count=exact" },
          signal: AbortSignal.timeout(10000)
        });
      }
      if (!r.ok) return json(res, 502, { error: "Catalog is temporarily unavailable." });
      return paginated(res, r, offset);
    }

    if (type === "movie") {
      params.set("type", "eq.movie");
      params.set("offset", String(offset));
      params.set("limit", String(limit));
      const r = await fetch(SUPABASE_URL + "/rest/v1/" + MOVIES_TABLE + "?" + params.toString(), {
        headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + SUPABASE_ANON_KEY, Prefer: "count=exact" },
        signal: AbortSignal.timeout(10000)
      });
      if (!r.ok) return json(res, 502, { error: "Catalog is temporarily unavailable." });
      return paginated(res, r, offset);
    }

    /* type=all: pull offset+limit from BOTH tables, merge (dropping any
       pre-migration series leftovers still sitting in movies), re-sort with
       the active sort, slice the requested page. */
    const need = offset + limit;
    const [moviesRows, seriesRows] = await Promise.all([
      fetchTableAll(MOVIES_TABLE, params.toString() + "&limit=" + need),
      fetchTableAll(SERIES_TABLE, params.toString() + "&limit=" + need)
    ]);
    if (moviesRows === null && seriesRows === null) return json(res, 502, { error: "Catalog is temporarily unavailable." });
    const merged = mergeCatalogRows(moviesRows || [], seriesRows || []);
    const total = merged.length;
    merged.sort(SORT_COMPARATORS[sort] || SORT_COMPARATORS.recent);
    const items = merged.slice(offset, offset + limit);
    return json(res, 200, {
      items: items,
      total: total,
      hasMore: offset + items.length < total
    });
  } catch (e) {
    return json(res, 502, { error: "Catalog is temporarily unavailable." });
  }
};
