// TMDB lookup for the Owner Portal: returns the top match for a title with
// ultra-high-res (/original/) poster and backdrop URLs.
const { certPathFor, eroticAwareGenre } = require("../lib/adult-rating");
const TMDB_API_KEY = process.env.TMDB_API_KEY || "";

function json(res, code, obj, cache) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", cache || "no-store");
  res.end(JSON.stringify(obj));
}

// Reads TMDB's own { status_message } so the Owner Portal shows the exact
// upstream reason (invalid key, rate limit, ...) with the HTTP status code.
async function tmdbError(res) {
  let msg = "HTTP " + res.status;
  try {
    const j = await res.json();
    if (j && j.status_message) msg = "(" + res.status + ") " + j.status_message;
  } catch (e) {}
  return "TMDB API error " + msg;
}

module.exports = async (req, res) => {
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });

  const query = typeof req.query.query === "string" ? req.query.query.trim() : "";
  if (!query) return json(res, 400, { error: "Missing search query" });
  if (!TMDB_API_KEY) return json(res, 500, { error: "TMDB_API_KEY is missing in Vercel environment variables" });

  let mediaType = req.query.type === "series" ? "tv" : "movie";
  const isBearer = TMDB_API_KEY.length > 40;
  const headers = isBearer
    ? { Authorization: "Bearer " + TMDB_API_KEY, Accept: "application/json" }
    : { Accept: "application/json" };
  const keyQuery = isBearer ? "" : "&api_key=" + encodeURIComponent(TMDB_API_KEY);

  // Retry helpers: the Owner Portal can request a later match (?match=N) or
  // paste a TMDB link / numeric id (themoviedb.org/movie/1646787-sundutan or
  // 1646787) to fetch the exact title when the search brought the wrong one.
  const byId = query.match(/themoviedb\.org\/(movie|tv)\/(\d+)/i) || (/^\d+$/.test(query) ? [null, null, query] : null);
  const directId = byId ? byId[2] : null;
  if (byId && byId[1]) mediaType = byId[1].toLowerCase();
  let match = parseInt(req.query.match, 10);
  if (isNaN(match) || match < 0) match = 0;

  try {
    let top = null;
    let matches = 1;
    let matchUsed = 0;
    if (directId) {
      top = { id: directId };
    } else {
      const searchRes = await fetch(
        `https://api.themoviedb.org/3/search/${mediaType}?query=${encodeURIComponent(query)}&include_adult=true&language=en-US&page=1${keyQuery}`,
        { headers, signal: AbortSignal.timeout(10000) }
      );
      if (!searchRes.ok) return json(res, 502, { error: await tmdbError(searchRes) });
      const searchData = await searchRes.json();
      const results = (searchData && Array.isArray(searchData.results)) ? searchData.results : [];
      if (!results.length) return json(res, 404, { error: `No match found on TMDB for '${query}' (searched as ${mediaType})` });
      matches = results.length;
      matchUsed = Math.min(match, matches - 1);
      top = results[matchUsed];
    }

    const detailRes = await fetch(
      `https://api.themoviedb.org/3/${mediaType}/${top.id}?language=en-US&append_to_response=${mediaType === "tv" ? "content_ratings,keywords,videos" : "release_dates,keywords,videos"}${keyQuery}`,
      { headers, signal: AbortSignal.timeout(10000) }
    );
    if (!detailRes.ok) return json(res, 502, { error: await tmdbError(detailRes) });
    const d = await detailRes.json();

    if (!d.poster_path) {
      return json(res, 404, { error: `Found '${d.title || d.name || query}' on TMDB, but no official poster image is available` });
    }

    const releaseDate = d.release_date || d.first_air_date || "";

    // Best official YouTube trailer: official Trailer > any Trailer > Teaser.
    const vids = (d.videos && Array.isArray(d.videos.results))
      ? d.videos.results.filter(v => v && v.site === "YouTube" && v.key)
      : [];
    const bestVideo =
      vids.find(v => v.type === "Trailer" && v.official === true) ||
      vids.find(v => v.type === "Trailer") ||
      vids.find(v => v.type === "Teaser") ||
      null;
    const trailerUrl = bestVideo ? "https://www.youtube.com/watch?v=" + bestVideo.key : null;
    const trailerEmbedUrl = bestVideo ? "https://www.youtube.com/embed/" + bestVideo.key : null;
    return json(res, 200, {
      title: d.title || d.name || "",
      year: releaseDate ? releaseDate.slice(0, 4) : "",
      country: (d.production_countries && d.production_countries[0] && d.production_countries[0].name) || (d.origin_country && d.origin_country[0]) || "",
      genre: eroticAwareGenre(mediaType, top && top.adult !== undefined ? top : d, mediaType === "tv" ? d.content_ratings : d.release_dates, d.keywords, (d.genres && d.genres[0] && d.genres[0].name) || ""),
      rating: d.vote_average ? Number(d.vote_average.toFixed(1)) : null,
      description: d.overview || "",
      poster_url: "https://image.tmdb.org/t/p/original" + d.poster_path,
      backdrop_url: d.backdrop_path ? "https://image.tmdb.org/t/p/original" + d.backdrop_path : null,
      trailer_url: trailerUrl,
      trailer_embed_url: trailerEmbedUrl,
      match: matchUsed,
      matches
    }, directId ? "no-store" : "public, s-maxage=86400, stale-while-revalidate=604800");
  } catch (err) {
    return json(res, 502, { error: err && err.message ? err.message : "Failed to fetch from TMDB" });
  }
};
