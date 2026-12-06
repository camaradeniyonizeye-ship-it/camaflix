// TMDB lookup for the Owner Portal: returns the top match for a title with
// ultra-high-res (/original/) poster and backdrop URLs.
const { certPathFor, eroticAwareGenre, pickDisplayGenre } = require("../lib/adult-rating");
const TMDB_API_KEY = process.env.TMDB_API_KEY || "";

function json(res, code, obj, cache) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", cache || "no-store");
  res.end(JSON.stringify(obj));
}

// Best official YouTube video: official Trailer > any Trailer > Teaser.
function pickVideo(list) {
  const vids = Array.isArray(list) ? list : [];
  return vids.find(v => v.type === "Trailer" && v.official === true) ||
    vids.find(v => v.type === "Trailer") ||
    vids.find(v => v.type === "Teaser") ||
    null;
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
  if (require("../lib/shield").blocked(req)) { res.statusCode = 403; res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.end("Forbidden"); return; }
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

  /* Optional year hint (?year=) — pasted from source-site slugs or catalog
     rows — disambiguates same-name titles from different eras by narrowing
     the TMDB search and re-ranking candidates toward the hinted year. */
  const yearHint = (() => {
    const y = parseInt(req.query.year, 10);
    return (y >= 1900 && y <= 2105) ? y : null;
  })();

  /* Optional source-synopsis hint (?overview=) \u2014 the description scraped
     from the source site. Two movies can share a title AND a year; the plot
     almost never lies. Candidates are re-ranked by plot-word overlap and the
     response carries an overview_score so the caller can reject a bad match. */
  const overviewHint = String(req.query.overview || "").slice(0, 1200).trim();
  const normWords = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(w => w.length > 3);
  const plotOverlap = (srcText, candText) => {
    const src = new Set(normWords(srcText));
    if (!src.size) return null;
    const cand = normWords(candText);
    if (!cand.length) return 0;
    const hit = cand.reduce((n, w) => n + (src.has(w) ? 1 : 0), 0);
    return Math.round(Math.min(100, (hit / Math.min(12, src.size)) * 100));
  };

  // Season awareness: "Lupin: Season 1", "Lupin S02" or a pasted
  // themoviedb.org/tv/.../season/2 link targets one season — the search drops
  // the season suffix, and the response carries that season's poster and
  // episode count instead of the series-wide ones.
  let seasonNum = null;
  let searchQuery = query;
  if (mediaType === "tv") {
    const urlSeason = query.match(/\/season\/(\d{1,2})/i);
    const wordSeason = query.match(/\bseason\s*(\d{1,2})\b/i) || query.match(/\bs(\d{1,2})\b/i);
    const sm = urlSeason || wordSeason;
    if (sm) {
      seasonNum = Math.min(parseInt(sm[1], 10), 100);
      if (!directId) {
        searchQuery = query.replace(urlSeason ? /\/season\/\s*\d{1,2}/i : /\bseason\s*\d{1,2}\b|\bs\d{1,2}\b/ig, " ")
          .replace(/[\s:.\-–—,]+$/g, "")
          .replace(/\s{2,}/g, " ")
          .trim();
        if (!searchQuery) searchQuery = query;
      }
    }
  }

  try {
    let top = null;
    let matches = 1;
    let matchUsed = 0;
    if (directId) {
      top = { id: directId };
    } else {
      const yearQuery = yearHint
        ? (mediaType === "tv" ? "&first_air_date_year=" + yearHint : "&year=" + yearHint)
        : "";
      const searchRes = await fetch(
        `https://api.themoviedb.org/3/search/${mediaType}?query=${encodeURIComponent(searchQuery)}&include_adult=true&language=en-US&page=1${yearQuery}${keyQuery}`,
        { headers, signal: AbortSignal.timeout(10000) }
      );
      if (!searchRes.ok) return json(res, 502, { error: await tmdbError(searchRes) });
      const searchData = await searchRes.json();
      let results = (searchData && Array.isArray(searchData.results)) ? searchData.results : [];
      if (!results.length && yearHint) {
        /* The hinted year can miss remakes stored under a different year —
           retry once without the year filter so a wrong hint never 404s. */
        const retryRes = await fetch(
          `https://api.themoviedb.org/3/search/${mediaType}?query=${encodeURIComponent(searchQuery)}&include_adult=true&language=en-US&page=1${keyQuery}`,
          { headers, signal: AbortSignal.timeout(10000) }
        );
        if (retryRes.ok) {
          const retryData = await retryRes.json();
          results = (retryData && Array.isArray(retryData.results)) ? retryData.results : [];
        }
      }
      if (!results.length) return json(res, 404, { error: `No match found on TMDB for '${searchQuery}' (searched as ${mediaType})` });
      matches = results.length;
      matchUsed = Math.min(match, matches - 1);
      /* With a year hint, exact-title same-year candidates win over whatever
         TMDB's raw relevance put first (fixes "same name, different movie"). */
      if (yearHint && !matchUsed) {
        const norm = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
        const q = norm(searchQuery);
        const yearOf = (c) => parseInt(String(c.release_date || c.first_air_date || "").slice(0, 4), 10) || 0;
        const scored = results.slice(0, 8).map((c, i) => {
          const t = norm(c.title || c.name || "");
          let s = 0;
          if (t === q) s += 4; else if (t.includes(q) || q.includes(t)) s += 2;
          const cy = yearOf(c);
          if (cy === yearHint) s += 3; else if (cy && Math.abs(cy - yearHint) <= 1) s += 1;
          if (overviewHint) {
            const ov = plotOverlap(overviewHint, c.overview || "");
            if (ov !== null) s += ov >= 60 ? 4 : ov >= 40 ? 3 : ov >= 25 ? 2 : ov >= 10 ? 1 : 0;
          }
          return { c, s, i };
        });
        scored.sort((a, b) => b.s - a.s || a.i - b.i);
        if (scored[0].s >= 4 && scored[0].i !== 0) top = scored[0].c;
        else top = results[0];
      } else {
        top = results[matchUsed];
      }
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

    // Best official YouTube trailer: official Trailer > any Trailer > Teaser.
    // A fetched season overrides this below with its own trailer when present.
    const vids = (d.videos && Array.isArray(d.videos.results))
      ? d.videos.results.filter(v => v && v.site === "YouTube" && v.key)
      : [];
    let bestVideo = pickVideo(vids);

    // Season-specific info: that season's poster (falls back to the series
    // poster), its exact episode count, and its own trailer (a season
    // trailer wins over the series-wide one).
    let seasonEpisodes = null;
    let seasonPosterPath = null;
    if (mediaType === "tv" && seasonNum) {
      const [seasonRes, seasonImgRes, seasonVidRes] = await Promise.all([
        fetch(`https://api.themoviedb.org/3/tv/${top.id}/season/${seasonNum}?language=en-US${keyQuery}`, { headers, signal: AbortSignal.timeout(10000) }).catch(() => null),
        fetch(`https://api.themoviedb.org/3/tv/${top.id}/season/${seasonNum}/images?include_image_language=en,null${keyQuery}`, { headers, signal: AbortSignal.timeout(10000) }).catch(() => null),
        fetch(`https://api.themoviedb.org/3/tv/${top.id}/season/${seasonNum}/videos?language=en-US${keyQuery}`, { headers, signal: AbortSignal.timeout(10000) }).catch(() => null)
      ]);
      if (seasonRes && seasonRes.ok) {
        const sd = await seasonRes.json().catch(() => null);
        if (sd && Array.isArray(sd.episodes)) seasonEpisodes = sd.episodes.length;
      }
      if (seasonImgRes && seasonImgRes.ok) {
        const si = await seasonImgRes.json().catch(() => null);
        const ps = si && Array.isArray(si.posters) ? si.posters.filter(p => p && p.file_path) : [];
        if (ps.length) seasonPosterPath = ps[0].file_path;
      }
      if (seasonVidRes && seasonVidRes.ok) {
        const sv = await seasonVidRes.json().catch(() => null);
        const sVids = (sv && Array.isArray(sv.results)) ? sv.results.filter(v => v && v.site === "YouTube" && v.key) : [];
        const sBest = pickVideo(sVids);
        if (sBest) bestVideo = sBest;
      }
    }

    const releaseDate = d.release_date || d.first_air_date || "";

    const trailerUrl = bestVideo ? "https://www.youtube.com/watch?v=" + bestVideo.key : null;
    const trailerEmbedUrl = bestVideo ? "https://www.youtube.com/embed/" + bestVideo.key : null;
    return json(res, 200, {
      media_type: mediaType,
      overview_score: overviewHint ? plotOverlap(overviewHint, d.overview || "") : null,
      title: d.title || d.name || "",
      year: releaseDate ? releaseDate.slice(0, 4) : "",
      country: (d.production_countries && d.production_countries[0] && d.production_countries[0].name) || (d.origin_country && d.origin_country[0]) || "",
      genre: eroticAwareGenre(mediaType, top && top.adult !== undefined ? top : d, mediaType === "tv" ? d.content_ratings : d.release_dates, d.keywords, pickDisplayGenre(d.genres)),
      rating: d.vote_average ? Number(d.vote_average.toFixed(1)) : null,
      description: d.overview || "",
      poster_url: "https://image.tmdb.org/t/p/original" + (seasonPosterPath || d.poster_path),
      backdrop_url: d.backdrop_path ? "https://image.tmdb.org/t/p/original" + d.backdrop_path : null,
      trailer_url: trailerUrl,
      trailer_embed_url: trailerEmbedUrl,
      season: mediaType === "tv" && seasonNum ? seasonNum : null,
      season_episodes: seasonEpisodes,
      match: matchUsed,
      matches
    }, directId ? "no-store" : "public, s-maxage=86400, stale-while-revalidate=604800");
  } catch (err) {
    return json(res, 502, { error: err && err.message ? err.message : "Failed to fetch from TMDB" });
  }
};
