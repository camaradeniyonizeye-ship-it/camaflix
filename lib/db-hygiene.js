/* DB HYGIENE — shared 7-point audit & repair logic.
   Used by BOTH scripts/clean-catalog-db.mjs (CLI) and POST /api/admin/db-hygiene
   (Owner Portal) so the exact same fixes run everywhere.

   Actual catalog schema (single `movies` table, `type` = "movie" | "series"):
     interpreter -> `dubber`   poster -> `img`   trailer -> `trailer`
     stream/download links live in the `episodes` jsonb array ({url|watchUrl}),
     plus row-level `video_url` / `download_url` when present.
   tableType: "movie" | "series" (drives the TMDB movie/tv endpoints). */

const CANONICAL_GENRES = [
  "Action", "Adventure", "Animation", "Biography", "Comedy", "Crime",
  "Documentary", "Drama", "Family", "Fantasy", "History", "Horror",
  "Music", "Mystery", "Romance", "Science Fiction", "Thriller", "War", "Western"
];

const GENRE_ALIASES = {
  "sci-fi": "Science Fiction", "scifi": "Science Fiction",
  "science-fiction": "Science Fiction", "science fiction": "Science Fiction",
  "cartoon": "Animation", "anime": "Animation", "animated": "Animation", "animation": "Animation",
  "rom-com": "Romance", "romantic": "Romance", "romance": "Romance",
  "spy thriller": "Thriller", "heist": "Crime"
};

const NATIONALITY_TO_COUNTRY = {
  "indian": "India", "korean": "South Korea", "chinese": "China", "asian": "Asia",
  "nigerian": "Nigeria", "american": "USA", "japanese": "Japan",
  "spanish": "Spain", "british": "UK", "philippines": "Philippines"
};

const DUBBER_OVERRIDES = {
  "kaboss": "Kaboss",
  "rocky": "Rocky Kimomo", "rocky kimomo": "Rocky Kimomo",
  "junior": "Junior Giti", "junior giti": "Junior Giti",
  "sankara": "Sankara", "savimbi": "Savimbi", "gaheza": "Gaheza", "vj tcr": "VJ TCR"
};

/* Map lowercase name -> exact canonical spelling. Built from the `dubbers`
   table (name -> trimmed exact spelling) with the hardcoded overrides winning. */
function buildCanonicalDubbers(dubberRows) {
  const map = {};
  (Array.isArray(dubberRows) ? dubberRows : []).forEach(function (d) {
    const name = String((d && d.name) || "").replace(/\s+/g, " ").trim();
    if (name) map[name.toLowerCase()] = name;
  });
  Object.keys(DUBBER_OVERRIDES).forEach(function (k) { map[k] = DUBBER_OVERRIDES[k]; });
  return map;
}

function decodeEntities(s) {
  return String(s || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#0?39;|&#x27;|&apos;|&#8217;/gi, "'")
    .replace(/&quot;|&#0?34;/gi, "\"")
    .replace(/&ndash;|&#8211;/gi, "-")
    .replace(/&mdash;|&#8212;/gi, "-")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

function collapseSpaces(s) {
  return String(s || "").replace(/\s+/g, " ").trim();
}

/* 1. Title cleanup + stray-year extraction + clean unique slug.
   Returns the extracted 4-digit year (or null). Mutates row.title / row.slug. */
function cleanTitleAndSlug(row, usedSlugs) {
  const changes = [];
  const beforeTitle = String(row.title || "");
  let title = decodeEntities(beforeTitle).normalize("NFC");
  title = title.replace(/^watch\s+/i, "");
  title = title.replace(/\bfull\s+movie\b/gi, "");
  title = title.replace(/\[hd\]/gi, "");
  title = title.replace(/\(agasobanuye\)/gi, "");
  title = title.replace(/\bagasobanuye\b/gi, "");
  title = collapseSpaces(title).replace(/[-\u2013\u2014:,|.\s]+$/g, "").replace(/^[-\u2013\u2014:,|.\s]+/g, "").trim();

  let extractedYear = null;
  const ym = title.match(/\s*[\(\[]((?:19|20)\d{2})[\)\]]\s*$/);
  if (ym) {
    const y = parseInt(ym[1], 10);
    if (y >= 1950 && y <= 2027) {
      extractedYear = y;
      title = collapseSpaces(title.replace(ym[0], ""));
    }
  }

  if (title && title !== beforeTitle) {
    changes.push({ field: "title", before: beforeTitle, after: title });
    row.title = title;
  }

  /* The live `movies` table has no slug column (slugs derive from titles at
     render time); only normalize slugs for rows that actually carry one. */
  if ("slug" in row) {
    const slug = String(row.slug || "");
    const needsSlug = !slug || /\s/.test(slug) || /[A-Z]/.test(slug) || /\.html?$/i.test(slug) || /[^a-z0-9-]/.test(slug);
    if (needsSlug) {
      let base = (title || slug || "title").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "title";
      let candidate = base;
      let n = 2;
      const taken = usedSlugs || new Set();
      while (taken.has(candidate)) candidate = base + "-" + (n++);
      taken.add(candidate);
      if (candidate !== slug) {
        changes.push({ field: "slug", before: slug, after: candidate });
        row.slug = candidate;
      }
    } else if (usedSlugs) {
      usedSlugs.add(slug.toLowerCase());
    }
  }
  return { extractedYear: extractedYear, changes: changes };
}

/* 2. Year validation + TMDB fallback. Mutates row.year.
   Returns the TMDB search result (or null) for poster/trailer reuse.
   prefetchedTmdb: a result already resolved by the dual-source verifier, so
   no duplicate TMDB search is fired. */
async function verifyAndFillYear(row, extractedYear, tmdbApiKey, tableType, prefetchedTmdb) {
  const y = parseInt(row.year, 10);
  if (Number.isInteger(y) && y >= 1950 && y <= 2027) {
    row.year = y;
    return prefetchedTmdb || null;
  }
  let candidate = Number.isInteger(parseInt(extractedYear, 10)) ? parseInt(extractedYear, 10) : null;
  let tmdb = prefetchedTmdb || null;
  if (!candidate && !tmdb && tmdbApiKey) tmdb = await tmdbSearch(row, tableType, tmdbApiKey);
  if (!candidate && tmdb) {
    const d = String((tmdb && (tmdb.release_date || tmdb.first_air_date)) || "");
    const m = d.match(/^((?:19|20)\d{2})/);
    if (m) candidate = parseInt(m[1], 10);
  }
  if (candidate && candidate >= 1950 && candidate <= 2027) {
    row.year = candidate;
    return tmdb;
  }
  return tmdb;
}

async function tmdbSearch(row, tableType, tmdbApiKey) {
  const title = String(row.title || "").trim();
  if (!title) return null;
  const kind = tableType === "series" ? "tv" : "movie";
  try {
    const r = await fetch("https://api.themoviedb.org/3/search/" + kind + "?api_key=" + encodeURIComponent(tmdbApiKey) +
      "&query=" + encodeURIComponent(title), { signal: AbortSignal.timeout(5000) });
    if (!r.ok) return null;
    const data = await r.json();
    return (data && Array.isArray(data.results) && data.results[0]) || null;
  } catch (e) { return null; }
}

/* 3. Genre alias map + nationality extraction + canonical genre whitelist. */
function normalizeGenreAndCountry(row) {
  const changes = [];
  const beforeGenre = String(row.genre || "");
  const beforeCountry = String(row.country || "");
  const rawTokens = beforeGenre.split(/[,\/|]/).map(function (t) { return collapseSpaces(t); }).filter(Boolean);
  const genres = [];
  let movedCountry = "";

  rawTokens.forEach(function (tok) {
    const low = tok.toLowerCase();
    if (NATIONALITY_TO_COUNTRY[low]) {
      if (!movedCountry) movedCountry = NATIONALITY_TO_COUNTRY[low];
      return;
    }
    if (GENRE_ALIASES[low]) {
      const c = GENRE_ALIASES[low];
      if (genres.indexOf(c) === -1) genres.push(c);
      return;
    }
    const c = tok.replace(/\b\w/g, function (ch) { return ch.toUpperCase(); }).replace(/\bOf\b|\bThe\b/g, function (w) { return w.toLowerCase() === "of" ? "of" : w; });
    if (CANONICAL_GENRES.indexOf(c) !== -1 && genres.indexOf(c) === -1) genres.push(c);
  });

  genres.sort(function (a, b) { return a.localeCompare(b); });
  const nextGenre = genres.length ? genres.join(", ") : "Drama";
  if (nextGenre !== beforeGenre) {
    changes.push({ field: "genre", before: beforeGenre, after: nextGenre });
    row.genre = nextGenre;
  }

  const countryClean = collapseSpaces(beforeCountry);
  if (movedCountry && (!countryClean || countryClean.toLowerCase() === "unknown")) {
    changes.push({ field: "country", before: beforeCountry, after: movedCountry });
    row.country = movedCountry;
  }
  return changes;
}

/* 4. Interpreter (dubber) canonicalization. Mutates row.dubber. */
function canonicalizeDubber(row, canonicalDubbers) {
  const before = String(row.dubber || "");
  const clean = collapseSpaces(decodeEntities(before));
  if (!clean) return [];
  const map = canonicalDubbers || {};
  let next = map[clean.toLowerCase()] ||
    clean.split(" ").map(function (w) { return w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w; }).join(" ");
  if (next !== before) {
    row.dubber = next;
    return [{ field: "dubber", before: before, after: next }];
  }
  return [];
}

/* 5. Poster URL check + TMDB repair. Field: `img`. */
async function verifyAndRepairPoster(row, tmdbResult, checkRemote) {
  const before = String(row.img || "").trim();
  const looksUrl = /^https?:\/\//i.test(before);
  if (looksUrl && !checkRemote) return [];
  if (looksUrl && checkRemote) {
    const ok = await urlIsLive(before, 5000);
    if (ok) return [];
  }
  const path = tmdbResult && tmdbResult.poster_path;
  if (path) {
    const next = "https://image.tmdb.org/t/p/w500" + path;
    if (next !== before) {
      row.img = next;
      return [{ field: "img", before: before, after: next }];
    }
  }
  return [];
}

/* 6. Trailer URL normalization + TMDB fill. Field: `trailer`. */
async function verifyAndFillTrailer(row, tmdbResult, tmdbApiKey, checkRemote) {
  const before = String(row.trailer || "").trim();
  let next = normalizeTrailerUrl(before);
  let invalid = !next || !/^https?:\/\//i.test(next);
  if (next && !invalid && checkRemote && /youtube\.com|youtu\.be/i.test(next)) {
    /* YouTube pages answer 200 even for removed videos; only flag clearly
       broken hosts. Empty/normalized links are the real repair target. */
    invalid = !(await urlIsLive(next, 5000));
  }
  if (invalid && tmdbResult && tmdbResult.id && tmdbApiKey) {
    const kind = tableTypeKind(row);
    try {
      const r = await fetch("https://api.themoviedb.org/3/" + kind + "/" + tmdbResult.id +
        "/videos?api_key=" + encodeURIComponent(tmdbApiKey), { signal: AbortSignal.timeout(5000) });
      if (r.ok) {
        const data = await r.json();
        const vids = (data && Array.isArray(data.results)) ? data.results : [];
        const pick = vids.find(function (v) { return v && v.site === "YouTube" && v.type === "Trailer" && v.key; }) ||
          vids.find(function (v) { return v && v.site === "YouTube" && v.type === "Teaser" && v.key; });
        if (pick) next = "https://www.youtube.com/watch?v=" + pick.key;
      }
    } catch (e) {}
  }
  next = normalizeTrailerUrl(next);
  if (next && next !== before) {
    row.trailer = next;
    return [{ field: "trailer", before: before, after: next }];
  }
  if (!next && before) {
    row.trailer = "";
    return [{ field: "trailer", before: before, after: "(empty)" }];
  }
  return [];
}

function tableTypeKind(row) {
  if (row && String(row.type || "").toLowerCase() === "series") return "tv";
  return "movie";
}

function normalizeTrailerUrl(u) {
  const s = String(u || "").trim();
  if (!s) return "";
  let m = s.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/i);
  if (m) return "https://www.youtube.com/watch?v=" + m[1];
  if (/^https?:\/\/(www\.)?youtube\.com\/watch\?/i.test(s)) return s;
  if (/^https?:\/\//i.test(s)) return s;
  return "";
}

/* 7. Stream / download link liveness. Derives the three blueprint slots from
   the real schema: video = 1st episode link, server2 = 2nd episode link,
   download = row download fields. Never mutates the row. */
async function checkLinksLiveness(row, checkLinks) {
  if (!checkLinks) return { video: "skipped", server2: "skipped", download: "skipped" };
  const eps = Array.isArray(row.episodes) ? row.episodes : [];
  const epUrl = function (i) {
    const e = eps[i];
    if (!e) return "";
    return String(e.url || e.watchUrl || e.video_url || "").trim();
  };
  const video = String(row.video_url || row.watchUrl || "").trim() || epUrl(0);
  const server2 = String(row.server2_url || "").trim() || epUrl(1);
  const download = String(row.download_url || row.downloadUrl || row.downloadOverride || "").trim();
  const out = {};
  out.video = await classifyLink(video);
  out.server2 = await classifyLink(server2);
  out.download = await classifyLink(download);
  return out;
}

async function classifyLink(url) {
  if (!url || !/^https?:\/\//i.test(url)) return "empty";
  if (await urlIsLive(url, 6000)) return "live";
  return "dead";
}

/* HEAD with GET+Range fallback on 405. True for HTTP 200..399. */
async function urlIsLive(url, timeoutMs) {
  try {
    let r = await fetch(url, { method: "HEAD", redirect: "follow", signal: AbortSignal.timeout(timeoutMs) });
    if (r.status === 405 || r.status === 501) {
      r = await fetch(url, { method: "GET", redirect: "follow", signal: AbortSignal.timeout(timeoutMs), headers: { Range: "bytes=0-1" } });
    }
    return r.status >= 200 && r.status < 400;
  } catch (e) { return false; }
}

/* ===== Dual-source verification: OMDb anchor + TMDB cross-check ===== */

const OMDB_COUNTRY_MAP = {
  "united states": "USA", "usa": "USA", "united states of america": "USA",
  "united kingdom": "UK", "uk": "UK", "great britain": "UK",
  "south korea": "South Korea", "korea": "South Korea", "republic of korea": "South Korea",
  "india": "India", "japan": "Japan", "china": "China", "nigeria": "Nigeria",
  "spain": "Spain", "philippines": "Philippines", "france": "France",
  "germany": "Germany", "canada": "Canada", "australia": "Australia"
};

function normalizeOmdbCountry(raw) {
  const first = String(raw || "").split(",")[0].trim();
  if (!first) return "";
  return OMDB_COUNTRY_MAP[first.toLowerCase()] || first;
}

function omdbYearOf(omdb) {
  const m = String((omdb && omdb.Year) || "").match(/^((?:19|20)\d{2})/);
  return m ? parseInt(m[1], 10) : null;
}

/* Last OMDb failure reason, surfaced by /api/admin/lookup-imdb so a missing,
   mistyped or unactivated key is never mistaken for "OMDb abstained". */
let _lastOmdbStatus = { called: false, ok: false, error: "" };

function lastOmdbStatus() { return _lastOmdbStatus; }

async function omdbFetch(params, omdbApiKey) {
  _lastOmdbStatus = { called: true, ok: false, error: "" };
  if (!omdbApiKey) {
    _lastOmdbStatus.error = "OMDB_API_KEY is not set on this deployment";
    return null;
  }
  const qs = new URLSearchParams(params);
  qs.set("apikey", omdbApiKey);
  qs.set("plot", "full");
  try {
    const r = await fetch("https://www.omdbapi.com/?" + qs.toString(), { signal: AbortSignal.timeout(5000) });
    if (!r.ok) {
      _lastOmdbStatus.error = "OMDb HTTP " + r.status;
      return null;
    }
    const data = await r.json();
    if (!data || data.Response === "False") {
      _lastOmdbStatus.error = String((data && data.Error) || "OMDb returned no match");
      return null;
    }
    _lastOmdbStatus.ok = true;
    return data;
  } catch (e) {
    _lastOmdbStatus.error = "OMDb request failed: " + (e && e.message || "network error");
    return null;
  }
}

function ratingFromOmdb(omdb) {
  const raw = String((omdb && omdb.imdbRating) || "").trim();
  if (!raw || raw === "N/A") return null;
  const v = parseFloat(raw);
  if (!Number.isFinite(v) || v <= 0 || v > 10) return null;
  return Math.round(v * 10) / 10;
}

function voteFromTmdb(meta) {
  const v = Number(meta && meta.vote_average);
  if (!Number.isFinite(v) || v <= 0 || v > 10) return null;
  return Number(v.toFixed(1));
}

function cleanPlotText(s) {
  let t = decodeEntities(String(s || "")).normalize("NFC");
  t = collapseSpaces(t).trim();
  if (!t || /^n\/?a$/i.test(t)) return "";
  return t;
}

/* Verified description + rating extracted from the two sources. TMDB overview
   wins for plot text (cleaner UTF-8); OMDb imdbRating wins for the score. */
function attachVerifiedExtras(res, omdb, tmdbMeta) {
  const omdbRating = ratingFromOmdb(omdb);
  const tmdbRating = voteFromTmdb(tmdbMeta);
  res.rating = omdbRating != null ? omdbRating : tmdbRating;
  res.plot = cleanPlotText(tmdbMeta && tmdbMeta.overview) || cleanPlotText(omdb && omdb.Plot) || "";
  return res;
}

async function tmdbFind(imdbId, tmdbApiKey) {
  try {
    const r = await fetch("https://api.themoviedb.org/3/find/" + encodeURIComponent(imdbId) +
      "?api_key=" + encodeURIComponent(tmdbApiKey) + "&external_source=imdb_id",
      { signal: AbortSignal.timeout(5000) });
    if (!r.ok) return null;
    const data = await r.json();
    if (!data) return null;
    if (Array.isArray(data.movie_results) && data.movie_results.length) return { kind: "movie", meta: data.movie_results[0] };
    if (Array.isArray(data.tv_results) && data.tv_results.length) return { kind: "tv", meta: tvEpisodeNormalize(data.tv_results[0]) };
    return null;
  } catch (e) { return null; }
}

function tvEpisodeNormalize(meta) {
  return Object.assign({}, meta, { release_date: meta.first_air_date || meta.release_date });
}

async function tmdbExternalIds(id, kind, tmdbApiKey) {
  try {
    const r = await fetch("https://api.themoviedb.org/3/" + kind + "/" + id +
      "/external_ids?api_key=" + encodeURIComponent(tmdbApiKey), { signal: AbortSignal.timeout(5000) });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { return null; }
}

function titleSimilarity(a, b) {
  const norm = function (s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); };
  const sa = norm(a), sb = norm(b);
  if (!sa || !sb) return 0;
  if (sa === sb) return 1;
  const bigrams = function (s) {
    const out = new Set();
    for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2));
    return out;
  };
  const ba = bigrams(sa), bb = bigrams(sb);
  if (!ba.size || !bb.size) return 0;
  let hits = 0;
  ba.forEach(function (g) { if (bb.has(g)) hits++; });
  return (2 * hits) / (ba.size + bb.size);
}

function validYearOf(row) {
  const y = parseInt(row.year, 10);
  return (Number.isInteger(y) && y >= 1950 && y <= 2027) ? y : null;
}

/* Resolve one row against OMDb (anchor) and TMDB (cross-check).
   options: { tmdbApiKey, omdbApiKey }
   Returns { status: "verified"|"needs_review"|"unmatched"|"skipped",
             source, imdbId, tmdbId, tmdbKind, tmdb (search/find result for
             poster+trailer reuse), year, country, verifiedSources }. */
async function resolveVerifiedMetadata(row, tableType, options) {
  const opts = options || {};
  const omdbApiKey = opts.omdbApiKey || "";
  const tmdbApiKey = opts.tmdbApiKey || "";
  if (!omdbApiKey && !tmdbApiKey) {
    _lastOmdbStatus = { called: false, ok: false, error: "OMDB_API_KEY is not set on this deployment" };
    return { status: "skipped" };
  }

  const cleanTitle = collapseSpaces(decodeEntities(String(row.title || "")));
  const validYear = validYearOf(row);
  const kind = tableType === "series" ? "tv" : "movie";
  const rowImdb = /^tt\d{7,9}$/.test(String(row.imdb_id || "").trim()) ? String(row.imdb_id).trim() : "";

  let omdb = null;
  let tmdbFindRes = null;
  let tmdbSearchRes = null;
  let tmdbKind = kind;

  /* Direct imdb_id lookup first: both sources answer for the same tt id. */
  if (rowImdb) {
    if (omdbApiKey) omdb = await omdbFetch({ i: rowImdb }, omdbApiKey);
    if (tmdbApiKey) tmdbFindRes = await tmdbFind(rowImdb, tmdbApiKey);
    if (omdb && tmdbFindRes) {
      const oy = omdbYearOf(omdb);
      const ty = yearFromDates(tmdbFindRes.meta);
      if (validYear && oy && Math.abs(validYear - oy) > 1) {
        console.error("OMDb vs TMDB mismatch blocked for id " + (row.id || "?") + " (year gate)");
        return { status: "needs_review", source: "imdb_id", omdb: omdb, tmdb: tmdbFindRes.meta, imdbId: rowImdb, verifiedSources: [] };
      }
      return attachVerifiedExtras({
        status: "verified", source: "imdb_id", imdbId: rowImdb,
        tmdbId: tmdbFindRes.meta.id, tmdbKind: tmdbFindRes.kind,
        tmdb: tmdbFindRes.meta, year: oy || ty || validYear,
        country: normalizeOmdbCountry(omdb.Country),
        verifiedSources: ["OMDb", "TMDB"]
      }, omdb, tmdbFindRes.meta);
    }
    if (omdb) {
      return attachVerifiedExtras({
        status: "verified", source: "imdb_id", imdbId: String(omdb.imdbID || rowImdb),
        tmdbId: null, tmdbKind: kind, tmdb: null, year: omdbYearOf(omdb) || validYear,
        country: normalizeOmdbCountry(omdb.Country), verifiedSources: ["OMDb"]
      }, omdb, null);
    }
    if (tmdbFindRes) {
      return attachVerifiedExtras({
        status: "verified", source: "imdb_id", imdbId: rowImdb,
        tmdbId: tmdbFindRes.meta.id, tmdbKind: tmdbFindRes.kind, tmdb: tmdbFindRes.meta,
        year: yearFromDates(tmdbFindRes.meta) || validYear, country: "", verifiedSources: ["TMDB"]
      }, null, tmdbFindRes.meta);
    }
    return { status: "unmatched", source: null, verifiedSources: [] };
  }

  /* 3A: OMDb title(+year) anchor. */
  let omdbImdbId = null;
  if (omdbApiKey && cleanTitle) {
    const params = { t: cleanTitle, type: kind === "tv" ? "series" : "movie" };
    if (validYear) params.y = String(validYear);
    omdb = await omdbFetch(params, omdbApiKey);
    if (omdb && /^tt\d{7,9}$/.test(String(omdb.imdbID || ""))) {
      const oy = omdbYearOf(omdb);
      if (!validYear || !oy || Math.abs(validYear - oy) <= 1) {
        omdbImdbId = String(omdb.imdbID);
        if (tmdbApiKey) tmdbFindRes = await tmdbFind(omdbImdbId, tmdbApiKey);
      }
    }
  }

  if (omdbImdbId) {
    if (tmdbFindRes) {
      return attachVerifiedExtras({
        status: "verified", source: "omdb", imdbId: omdbImdbId,
        tmdbId: tmdbFindRes.meta.id, tmdbKind: tmdbFindRes.kind, tmdb: tmdbFindRes.meta,
        year: omdbYearOf(omdb) || yearFromDates(tmdbFindRes.meta) || validYear,
        country: normalizeOmdbCountry(omdb.Country), verifiedSources: ["OMDb", "TMDB"]
      }, omdb, tmdbFindRes.meta);
    }
    return attachVerifiedExtras({
      status: "verified", source: "omdb", imdbId: omdbImdbId, tmdbId: null,
      tmdbKind: kind, tmdb: null, year: omdbYearOf(omdb) || validYear,
      country: normalizeOmdbCountry(omdb.Country), verifiedSources: ["OMDb"]
    }, omdb, null);
  }

  /* 3B: TMDB cross-check fallback (strict similarity + year gate). */
  if (tmdbApiKey && cleanTitle) {
    const params = new URLSearchParams({ api_key: tmdbApiKey, query: cleanTitle });
    if (validYear) params.set("year", String(validYear));
    try {
      const r = await fetch("https://api.themoviedb.org/3/search/" + kind + "?" + params.toString(),
        { signal: AbortSignal.timeout(5000) });
      if (r.ok) {
        const data = await r.json();
        const results = (data && Array.isArray(data.results)) ? data.results : [];
        for (const cand of results.slice(0, 3)) {
          const candTitle = cand.title || cand.name || "";
          const ty = yearFromDates(cand);
          const sim = titleSimilarity(cleanTitle, candTitle);
          const yearOk = !validYear || !ty || Math.abs(validYear - ty) <= 1;
          if (sim >= 0.85 && yearOk) {
            tmdbSearchRes = cand;
            const ext = await tmdbExternalIds(cand.id, kind, tmdbApiKey);
            const tmdbImdb = ext && /^tt\d{7,9}$/.test(String(ext.imdb_id || "")) ? String(ext.imdb_id) : null;
            if (omdb && omdb.imdbID && tmdbImdb && String(omdb.imdbID) !== tmdbImdb) {
              console.error("OMDb vs TMDB mismatch blocked for id " + (row.id || "?") + " (" + String(omdb.imdbID) + " vs " + tmdbImdb + ")");
              return {
                status: "needs_review", source: "tmdb", imdbId: tmdbImdb,
                omdbImdbId: String(omdb.imdbID), tmdbId: cand.id, tmdbKind: kind,
                tmdb: cand, year: ty || validYear, verifiedSources: []
              };
            }
            return attachVerifiedExtras({
              status: "verified", source: "tmdb", imdbId: tmdbImdb,
              tmdbId: cand.id, tmdbKind: kind, tmdb: cand,
              year: ty || validYear, country: "", verifiedSources: ["TMDB"]
            }, null, cand);
          }
        }
      }
    } catch (e) {}
  }

  return { status: "unmatched", source: null, verifiedSources: [] };
}

function yearFromDates(meta) {
  const m = String((meta && (meta.release_date || meta.first_air_date)) || "").match(/^((?:19|20)\d{2})/);
  return m ? parseInt(m[1], 10) : null;
}

/* Apply a verified resolution to the row: country fill from the OMDb anchor
   and the match_status marker (verified vs needs_review quarantine). Only
   touches values that are missing or "Unknown". */
function applyVerifiedMetadata(row, resolved, changes) {
  if (!resolved || resolved.status === "skipped") return;
  const ch = changes || [];

  if (resolved.status === "verified" && resolved.country) {
    const c = collapseSpaces(String(row.country || ""));
    if (!c || c.toLowerCase() === "unknown") {
      ch.push({ field: "country", before: String(row.country || ""), after: resolved.country });
      row.country = resolved.country;
    }
  }

  const prevStatus = String(row.match_status || "");
  const nextStatus = resolved.status === "needs_review" ? "needs_review" : "verified";
  if (prevStatus !== nextStatus) {
    ch.push({ field: "match_status", before: prevStatus, after: nextStatus });
    row.match_status = nextStatus;
  }
}

/* ===== Description + rating repair from the verified sources ===== */

const HTML_ENTITY_RE = /&(quot|amp|lt|gt|apos|nbsp|ndash|mdash|#0?39|#821[127]|#821[67]);/i;
const BAD_DESCRIPTION_PATTERNS = [
  /no description available/i,
  /watch full movie/i,
  /^(watch|download|stream)\b.*\bonline\b/i
];
/* Scores that keep showing up as scraper defaults; a verified real rating
   replaces them (metadata_locked rows are never touched). */
const SUSPICIOUS_DEFAULT_RATINGS = new Set(["8.9", "9.0", "10.0"]);

function descriptionIsBad(existing) {
  const raw = String(existing || "").trim();
  if (!raw) return true;
  if (raw.length < 35) return true;
  if (/(\.\.\.|…)\s*$/.test(raw)) return true;
  if (HTML_ENTITY_RE.test(raw)) return true;
  return BAD_DESCRIPTION_PATTERNS.some(function (re) { return re.test(raw); });
}

/* Fill/repair row.rating (OMDb imdbRating first, TMDB vote_average fallback)
   and row.description (TMDB overview or OMDb Plot) from a VERIFIED resolution
   only. A clean custom description of 40+ characters is never overwritten. */
function repairDescriptionAndRating(row, resolved, changes) {
  if (!resolved || resolved.status !== "verified") return;
  const ch = changes || [];

  const verifiedRating = Number(resolved.rating);
  const hasVerifiedRating = Number.isFinite(verifiedRating) && verifiedRating >= 1 && verifiedRating <= 10;
  if (hasVerifiedRating) {
    const cur = Number(row.rating);
    const curValid = Number.isFinite(cur) && cur >= 1 && cur <= 10;
    const suspicious = curValid && !locked(row) && SUSPICIOUS_DEFAULT_RATINGS.has(cur.toFixed(1));
    if (!curValid || suspicious) {
      const next = Math.round(verifiedRating * 10) / 10;
      if (next !== Number(row.rating)) {
        ch.push({ field: "rating", before: row.rating == null ? "" : String(row.rating), after: String(next) });
        row.rating = next;
      }
    }
  }

  const before = String(row.description || "");
  const beforeClean = cleanPlotText(before);
  const keepExisting = beforeClean && beforeClean.length >= 40 && !descriptionIsBad(before);
  if (!keepExisting) {
    const plot = cleanPlotText(resolved.plot);
    if (plot && plot.length >= 40 && plot !== beforeClean) {
      ch.push({ field: "description", before: before, after: plot });
      row.description = plot;
    }
  }
}

function locked(row) {
  return row && row.metadata_locked === true;
}

/* Full 7-point audit for one row. Mutates the row in place.
   options: { tmdbApiKey, omdbApiKey, checkRemote (poster/trailer liveness),
              checkLinks }
   Returns { changed, changes, links, deadLinks, matchStatus,
             hasMatchStatusColumn, verified }. */
async function auditAndRepairRow(row, tableType, canonicalDubbers, options) {
  const opts = options || {};
  const changes = [];
  const usedSlugs = opts.usedSlugs || new Set();
  const hasMatchStatusColumn = Object.prototype.hasOwnProperty.call(row, "match_status");

  const t = cleanTitleAndSlug(row, usedSlugs);
  changes.push.apply(changes, t.changes);

  const verified = (opts.omdbApiKey || opts.tmdbApiKey)
    ? await resolveVerifiedMetadata(row, tableType, { tmdbApiKey: opts.tmdbApiKey, omdbApiKey: opts.omdbApiKey })
    : null;
  const tmdb = verified && verified.tmdb ? verified.tmdb : null;

  const candidateYear = t.extractedYear || (verified && verified.year) || null;
  const yearBefore = row.year;
  await verifyAndFillYear(row, candidateYear, opts.tmdbApiKey, tableType, tmdb);
  if (row.year !== yearBefore && String(row.year) !== String(yearBefore == null ? "" : yearBefore)) {
    changes.push({ field: "year", before: yearBefore == null ? "" : String(yearBefore), after: String(row.year) });
  }

  changes.push.apply(changes, normalizeGenreAndCountry(row));
  changes.push.apply(changes, canonicalizeDubber(row, canonicalDubbers));
  applyVerifiedMetadata(row, verified, changes);
  repairDescriptionAndRating(row, verified, changes);
  changes.push.apply(changes, await verifyAndRepairPoster(row, tmdb, !!opts.checkRemote));
  changes.push.apply(changes, await verifyAndFillTrailer(row, tmdb, opts.tmdbApiKey, !!opts.checkRemote));

  const links = await checkLinksLiveness(row, !!opts.checkLinks);
  const deadLinks = Object.keys(links).filter(function (k) { return links[k] === "dead"; }).length;

  return {
    changed: changes.length > 0,
    changes: changes,
    links: links,
    deadLinks: deadLinks,
    matchStatus: String(row.match_status || ""),
    hasMatchStatusColumn: hasMatchStatusColumn,
    verified: verified ? {
      status: verified.status,
      source: verified.source || null,
      imdbId: verified.imdbId || null,
      tmdbId: verified.tmdbId || null,
      verifiedSources: verified.verifiedSources || []
    } : null
  };
}

module.exports = {
  auditAndRepairRow: auditAndRepairRow,
  resolveVerifiedMetadata: resolveVerifiedMetadata,
  applyVerifiedMetadata: applyVerifiedMetadata,
  lastOmdbStatus: lastOmdbStatus,
  repairDescriptionAndRating: repairDescriptionAndRating,
  buildCanonicalDubbers: buildCanonicalDubbers,
  cleanTitleAndSlug: cleanTitleAndSlug,
  verifyAndFillYear: verifyAndFillYear,
  normalizeGenreAndCountry: normalizeGenreAndCountry,
  canonicalizeDubber: canonicalizeDubber,
  verifyAndRepairPoster: verifyAndRepairPoster,
  verifyAndFillTrailer: verifyAndFillTrailer,
  checkLinksLiveness: checkLinksLiveness,
  decodeEntities: decodeEntities,
  normalizeTrailerUrl: normalizeTrailerUrl,
  DUBBER_OVERRIDES: DUBBER_OVERRIDES,
  CANONICAL_GENRES: CANONICAL_GENRES
};
