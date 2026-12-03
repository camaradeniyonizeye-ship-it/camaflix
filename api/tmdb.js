// TMDB lookup for the Owner Portal: returns the top match for a title with
// ultra-high-res (/original/) poster and backdrop URLs.
const TMDB_API_KEY = process.env.TMDB_API_KEY || "";

function json(res, code, obj, cache) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", cache || "no-store");
  res.end(JSON.stringify(obj));
}

module.exports = async (req, res) => {
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });

  const query = typeof req.query.query === "string" ? req.query.query.trim() : "";
  if (!query) return json(res, 400, { error: "Missing search query" });
  if (!TMDB_API_KEY) return json(res, 500, { error: "TMDB_API_KEY is not configured in Vercel environment variables." });

  const mediaType = req.query.type === "series" ? "tv" : "movie";
  const isBearer = TMDB_API_KEY.length > 40;
  const headers = isBearer
    ? { Authorization: "Bearer " + TMDB_API_KEY, Accept: "application/json" }
    : { Accept: "application/json" };
  const keyQuery = isBearer ? "" : "&api_key=" + encodeURIComponent(TMDB_API_KEY);

  try {
    const searchRes = await fetch(
      `https://api.themoviedb.org/3/search/${mediaType}?query=${encodeURIComponent(query)}&include_adult=false&language=en-US&page=1${keyQuery}`,
      { headers, signal: AbortSignal.timeout(10000) }
    );
    if (!searchRes.ok) throw new Error("TMDB search failed (" + searchRes.status + ")");
    const searchData = await searchRes.json();
    const top = searchData && searchData.results && searchData.results[0];
    if (!top) return json(res, 404, { error: "No matching title found on TMDB" });

    const detailRes = await fetch(
      `https://api.themoviedb.org/3/${mediaType}/${top.id}?language=en-US${keyQuery}`,
      { headers, signal: AbortSignal.timeout(10000) }
    );
    if (!detailRes.ok) throw new Error("TMDB details failed (" + detailRes.status + ")");
    const d = await detailRes.json();

    const releaseDate = d.release_date || d.first_air_date || "";
    return json(res, 200, {
      title: d.title || d.name || "",
      year: releaseDate ? releaseDate.slice(0, 4) : "",
      country: (d.production_countries && d.production_countries[0] && d.production_countries[0].name) || (d.origin_country && d.origin_country[0]) || "",
      genre: (d.genres && d.genres[0] && d.genres[0].name) || "",
      rating: d.vote_average ? Number(d.vote_average.toFixed(1)) : null,
      description: d.overview || "",
      poster_url: d.poster_path ? "https://image.tmdb.org/t/p/original" + d.poster_path : null,
      backdrop_url: d.backdrop_path ? "https://image.tmdb.org/t/p/original" + d.backdrop_path : null
    }, "public, s-maxage=86400, stale-while-revalidate=604800");
  } catch (err) {
    return json(res, 502, { error: err && err.name === "TimeoutError" ? "TMDB request timed out" : "Failed to fetch from TMDB" });
  }
};
