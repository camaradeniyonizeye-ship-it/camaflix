/* GET /api/trailers-fetch — daily auto-fetcher for the Camaflix Trailers twin
   site (NEXT_PUBLIC_TRAILERS_SITE_URL, deployed from the Camaflix-Traillers
   repo).

   The twin site plays the SAME trailers, posters, titles and metadata the
   main catalog already has (it reads `movies` where trailer is not empty
   live, so nothing is copied here). This endpoint only maintains
   `upcoming_trailers`: films & series releasing soon that are NOT on Camaflix
   yet, pulled from TMDB /movie/upcoming + /tv/on_the_air with their official
   YouTube trailer, and upserted idempotently on tmdb_id so the daily cron
   never creates duplicates.

   Auth: 'Authorization: Bearer <CRON_SECRET>' (Cloudflare cron bridge or
         any caller holding the secret) or
         'x-admin-pin: <ADMIN_PIN>' (Owner Portal button).
   Budget: ~45 s per invocation (Workers free tier CPU limits).

   If the `upcoming_trailers` table does not exist yet the response says
   exactly what to do: run supabase/trailers-setup.sql in the SQL Editor. */
const SUPABASE_URL = process.env.SUPABASE_URL || "https://tawnugozqkjukpchjehd.supabase.co";
const TMDB_API_KEY = process.env.TMDB_API_KEY || "";

function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

function sbHeaders(serviceKey) {
  return { apikey: serviceKey, Authorization: "Bearer " + serviceKey, "Content-Type": "application/json", Accept: "application/json" };
}

function isMissingTable(status, bodyText) {
  return status === 404 || status === 403 || /PGRST205|does not exist|Could not find the table/i.test(String(bodyText || ""));
}

// Best official YouTube video: official Trailer > any Trailer > Teaser.
function pickVideo(list) {
  const vids = Array.isArray(list) ? list : [];
  return vids.find(v => v.type === "Trailer" && v.official === true) ||
    vids.find(v => v.type === "Trailer") ||
    vids.find(v => v.type === "Teaser") ||
    null;
}

function ytUrl(key) {
  return key ? "https://www.youtube.com/watch?v=" + encodeURIComponent(key) : "";
}

function tmdbAuth(url) {
  const isBearer = TMDB_API_KEY.length > 40;
  return isBearer
    ? { url: url + (url.includes("?") ? "&" : "?") + "language=en-US", headers: { Authorization: "Bearer " + TMDB_API_KEY, Accept: "application/json" } }
    : { url: url + (url.includes("?") ? "&" : "?") + "api_key=" + encodeURIComponent(TMDB_API_KEY) + "&language=en-US", headers: { Accept: "application/json" } };
}

async function tmdbGet(path, params) {
  const q = new URLSearchParams(params || {}).toString();
  const { url, headers } = tmdbAuth("https://api.themoviedb.org/3" + path + (q ? "?" + q : ""));
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error("TMDB " + path + " failed: HTTP " + res.status);
  return res.json();
}

// Normalize a TMDB movie/tv list item into an upcoming_trailers row shape.
function toItem(raw, type) {
  const release = raw.release_date || raw.first_air_date || "";
  return {
    tmdb_id: raw.id,
    title: String(raw.title || raw.name || "").trim(),
    type,
    genre_ids: Array.isArray(raw.genre_ids) ? raw.genre_ids : [],
    year: release ? parseInt(String(release).slice(0, 4), 10) : null,
    overview: String(raw.overview || "").slice(0, 1200),
    poster: raw.poster_path ? "https://image.tmdb.org/t/p/w342" + raw.poster_path : "",
    backdrop: raw.backdrop_path ? "https://image.tmdb.org/t/p/w780" + raw.backdrop_path : "",
    release_date: release || null,
    popularity: Number(raw.popularity || 0)
  };
}

// Clean the genre text: TMDB list endpoints only carry numeric genre_ids.
const MOVIE_GENRES = { 28: "Action", 12: "Adventure", 16: "Animation", 35: "Comedy", 80: "Crime", 99: "Documentary", 18: "Drama", 10751: "Family", 14: "Fantasy", 36: "History", 27: "Horror", 10402: "Music", 9648: "Mystery", 10749: "Romance", 878: "Sci-Fi", 10770: "TV Movie", 53: "Thriller", 10752: "War", 37: "Western" };
const TV_GENRES = { 10759: "Action", 16: "Animation", 35: "Comedy", 80: "Crime", 99: "Documentary", 18: "Drama", 10751: "Family", 10762: "Kids", 9648: "Mystery", 10763: "News", 10764: "Reality", 10765: "Sci-Fi", 10766: "Soap", 10767: "Talk", 10768: "War", 37: "Western" };
function genreText(ids, type) {
  const map = type === "series" ? TV_GENRES : MOVIE_GENRES;
  return (ids || []).map(id => map[id]).filter(Boolean).join(", ");
}

module.exports = async (req, res) => {
  const cronSecret = process.env.CRON_SECRET || "";
  const adminPin = process.env.ADMIN_PIN || "";
  const cronOk = !!cronSecret && req.headers["authorization"] === "Bearer " + cronSecret;
  const pinOk = !!adminPin && String(req.headers["x-admin-pin"] || "") === adminPin;
  if (!cronOk && !pinOk) return json(res, 401, { error: "Unauthorized. Send 'Authorization: Bearer <CRON_SECRET>' (cron caller) or 'x-admin-pin: <ADMIN_PIN>' (Owner Portal)." });

  if (!TMDB_API_KEY) return json(res, 500, { error: "TMDB_API_KEY is missing in environment variables" });
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!serviceKey) return json(res, 500, { error: "SUPABASE_SERVICE_ROLE_KEY is missing in environment variables" });

  const sp = new URL(req.url, "http://localhost").searchParams;
  const pages = Math.min(Math.max(parseInt(sp.get("pages"), 10) || 2, 1), 5);
  const summary = { ok: true, checked: 0, added: 0, updated: 0, skipped_no_trailer: 0, errors: [], mode: "upcoming" };

  const started = Date.now();
  const TIME_BUDGET_MS = 45000;

  // Verify the table exists FIRST so the owner gets the setup instruction
  // instead of one 404 per upsert attempt.
  try {
    const probe = await fetch(SUPABASE_URL + "/rest/v1/upcoming_trailers?select=tmdb_id&limit=1", { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey } });
    const bodyText = await probe.text().catch(() => "");
    if (!probe.ok && isMissingTable(probe.status, bodyText)) {
      return json(res, 424, {
        ok: false,
        setup_required: true,
        error: "The 'upcoming_trailers' table does not exist yet in the Supabase project.",
        fix: "Open Supabase Dashboard > SQL Editor and run supabase/trailers-setup.sql once, then retry."
      });
    }
  } catch (e) {
    return json(res, 502, { ok: false, error: "Supabase unreachable: " + e.message });
  }

  // Fetch list pages, then per-title videos, upserting as we go.
  try {
    const lists = [];
    for (let p = 1; p <= pages; p++) {
      if (Date.now() - started > TIME_BUDGET_MS) break;
      try {
        const mv = await tmdbGet("/movie/upcoming", { page: p });
        (mv.results || []).forEach(r => lists.push(toItem(r, "movie")));
      } catch (e) { summary.errors.push({ source: "movie/upcoming", error: e.message }); }
      try {
        const tv = await tmdbGet("/tv/on_the_air", { page: p });
        (tv.results || []).forEach(r => lists.push(toItem(r, "series")));
      } catch (e) { summary.errors.push({ source: "tv/on_the_air", error: e.message }); }
    }

    const seen = new Set();
    const queue = lists.filter(r => r.tmdb_id && r.title && !seen.has(r.tmdb_id) && seen.add(r.tmdb_id));

    async function worker() {
      while (queue.length) {
        if (Date.now() - started > TIME_BUDGET_MS) return;
        const item = queue.shift();
        summary.checked++;
        try {
          // Official trailer via the per-title videos endpoint.
          try {
            const vids = await tmdbGet("/" + (item.type === "series" ? "tv" : "movie") + "/" + item.tmdb_id + "/videos", {});
            const best = pickVideo(vids.results || []);
            if (best) item.trailer_url = ytUrl(best.key);
            else item.trailer_url = "";
          } catch (e) { item.trailer_url = ""; }
          if (!item.trailer_url) { summary.skipped_no_trailer++; }

          const row = {
            tmdb_id: item.tmdb_id,
            title: item.title,
            type: item.type,
            year: item.year,
            genre: genreText(item.genre_ids, item.type),
            overview: item.overview,
            poster: item.poster,
            backdrop: item.backdrop,
            trailer_url: item.trailer_url || "",
            release_date: item.release_date,
            popularity: item.popularity
          };

          const up = await fetch(SUPABASE_URL + "/rest/v1/upcoming_trailers?on_conflict=tmdb_id", {
            method: "POST",
            headers: { ...sbHeaders(serviceKey), Prefer: "resolution=merge-duplicates,return=representation" },
            body: JSON.stringify(row)
          });
          if (!up.ok) {
            const t = await up.text().catch(() => "");
            summary.errors.push({ tmdb_id: item.tmdb_id, title: item.title, error: "Supabase upsert failed: HTTP " + up.status + (t ? " — " + t.slice(0, 140) : "") });
            return;
          }
          const saved = await up.json().catch(() => []);
          if (Array.isArray(saved) && saved[0] && saved[0].created_at) {
            // PostgREST returns the merged row either way; distinguish a fresh
            // insert from an update via Prefer return timestamps is unreliable,
            // so count both as "updated" unless created_at is within 3 s.
            const fresh = saved[0].created_at && (Date.now() - new Date(saved[0].created_at).getTime()) < 4000;
            if (fresh) summary.added++; else summary.updated++;
          } else {
            summary.updated++;
          }
        } catch (e) {
          summary.errors.push({ tmdb_id: item.tmdb_id, title: item.title, error: e.message });
        }
      }
    }
    await Promise.all(Array.from({ length: 4 }, worker));

    summary.message = "Upcoming trailers sync complete: " + summary.checked + " checked, " +
      summary.added + " added, " + summary.updated + " updated, " + summary.skipped_no_trailer + " without an official trailer yet.";
    return json(res, 200, summary);
  } catch (e) {
    return json(res, 500, { ok: false, error: e.message, summary });
  }
};
