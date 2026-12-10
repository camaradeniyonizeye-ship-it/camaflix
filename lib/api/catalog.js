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
  params.set("select", 'id,title,type,year,genre,country,dubber,rating,views,img,trailer,coming_soon,episodes,created_at');
  if (type !== "all") params.set("type", "eq." + type);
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
  params.set("offset", String(offset));
  params.set("limit", String(limit));

  try {
    const r = await fetch(SUPABASE_URL + "/rest/v1/movies?" + params.toString(), {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + SUPABASE_ANON_KEY, Prefer: "count=exact" },
      signal: AbortSignal.timeout(10000)
    });
    if (!r.ok) return json(res, 502, { error: "Catalog is temporarily unavailable." });
    const items = await r.json().catch(() => []);
    const cr = r.headers.get("content-range") || "";
    const total = parseInt(cr.split("/")[1], 10);
    const list = Array.isArray(items) ? items : [];
    return json(res, 200, {
      items: list,
      total: Number.isFinite(total) ? total : offset + list.length,
      hasMore: offset + list.length < (Number.isFinite(total) ? total : offset + list.length)
    });
  } catch (e) {
    return json(res, 502, { error: "Catalog is temporarily unavailable." });
  }
};
