/* GET /api/admin/lookup-imdb — single-title OMDb + TMDB dual-source lookup
   for the Owner Portal. Same admin authorization as POST /api/admin/db-hygiene
   (service key + Owner PIN in the x-admin-pin header).

   Query: ?title=Title&year=2024&type=movie|series  or  ?imdb_id=tt1234567
   Returns { ok, query, match_status, source, imdb_id, tmdb_id, tmdb_type,
             year, country, poster_path, verifiedSources } where
   verifiedSources is ["OMDb","TMDB"] only when both sources confirm the
   same tt id, needs_review markers report the blocked mismatch, and
   match_status is "unmatched" when neither source could confirm the row. */

const crypto = require("crypto");

const { resolveVerifiedMetadata, lastOmdbStatus } = require("../db-hygiene");

const ADMIN_PIN = process.env.ADMIN_PIN || "";

function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

function verifyPin(provided, expected) {
  if (!expected || !provided) return false;
  const a = Buffer.from(String(provided));
  const b = Buffer.from(String(expected));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = async (req, res) => {
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });
  if (!ADMIN_PIN) return json(res, 500, { error: "ADMIN_PIN is not configured in Vercel environment variables." });
  if (!verifyPin(req.headers["x-admin-pin"], ADMIN_PIN)) return json(res, 401, { error: "Invalid admin PIN" });

  const q = req.query || {};
  const imdbId = String(q.imdb_id || "").trim();
  const title = String(q.title || "").trim();
  const year = parseInt(q.year, 10) || null;
  const type = String(q.type || "movie").toLowerCase() === "series" ? "series" : "movie";
  if (!imdbId && !title) return json(res, 400, { error: "Provide imdb_id or title" });

  const row = { id: null, title: title, year: year, type: type };
  if (imdbId) row.imdb_id = imdbId;

  const resolved = await resolveVerifiedMetadata(row, type, {
    tmdbApiKey: process.env.TMDB_API_KEY || process.env.TMDB_KEY || "",
    omdbApiKey: process.env.OMDB_API_KEY || ""
  });

  if (resolved.status === "skipped") {
    return json(res, 503, { error: "Set OMDB_API_KEY and/or TMDB_API_KEY in Vercel environment variables to verify titles." });
  }

  const bothSources = Array.isArray(resolved.verifiedSources) &&
    resolved.verifiedSources.indexOf("OMDb") !== -1 &&
    resolved.verifiedSources.indexOf("TMDB") !== -1;

  return json(res, 200, {
    ok: true,
    query: { imdb_id: imdbId || null, title: title || null, year: year, type: type },
    match_status: resolved.status === "verified" ? "verified" : (resolved.status === "needs_review" ? "needs_review" : "unmatched"),
    source: resolved.source || null,
    imdb_id: resolved.imdbId || null,
    tmdb_id: resolved.tmdbId || null,
    tmdb_type: resolved.tmdbKind || null,
    year: resolved.year || null,
    country: resolved.country || null,
    poster_path: (resolved.tmdb && resolved.tmdb.poster_path) || null,
    verifiedSources: bothSources ? ["OMDb", "TMDB"] : (resolved.verifiedSources || []),
    omdb_imdb_id: resolved.omdbImdbId || null,
    omdb_status: lastOmdbStatus()
  });
};
