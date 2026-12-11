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

const SORTS = {
  recent: "year.desc.nullslast,created_at.desc.nullslast",
  popular: "views.desc.nullslast",
  rated: "rating.desc.nullslast",
  az: "title.asc.nullslast"
};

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
  params.set("select", 'id,title,type,year,genre,genres,country,countries,dubber,rating,views,img,trailer,coming_soon,episodes,created_at');
  if (type !== "all") params.set("type", "eq." + type);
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
    let rows = [];
    for (let off = 0; off < MAX_ROWS; off += BATCH) {
      params.set("offset", String(off));
      params.set("limit", String(BATCH));
      const r = await fetch(SUPABASE_URL + "/rest/v1/movies?" + params.toString(), {
        headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + SUPABASE_ANON_KEY },
        signal: AbortSignal.timeout(10000)
      });
      if (!r.ok) return json(res, 502, { error: "Catalog is temporarily unavailable." });
      const batch = await r.json().catch(() => []);
      if (!Array.isArray(batch) || !batch.length) break;
      rows = rows.concat(batch);
      if (batch.length < BATCH) break;
    }
    /* Strict token-safe pass, then paginate locally so offset/limit/total
       always describe the exactly-filtered list. */
    const filtered = data.applyCatalogFilters(rows, {
      genre: genre,
      interpreter: interp,
      year: year,
      country: countryQ,
      q: search
    });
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
