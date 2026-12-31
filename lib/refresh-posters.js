// Weekly auto-rotating TMDB poster refresh for every movie & series in the
// catalog. Triggered by the Cloudflare cron bridge (weekly, see
// wrangler.jsonc triggers + scripts/patch-worker-cron.mjs) or manually from
// the Owner Portal.
//
// Rotation: each run picks a rotating window of BATCH titles (ordered by id)
// so the whole catalog cycles over consecutive weekly runs. Manually uploaded
// or non-TMDB posters are NOT skipped — whenever TMDB has a match with
// official posters, the row's img is replaced with a fresh /t/p/original URL
// (picking one different from the current poster when several exist). The
// existing poster is only kept when TMDB returns zero matches or zero posters.
// Rows saved before trailer auto-fetch shipped (empty `trailer` column) also
// get their official TMDB YouTube trailer backfilled here.
//
// AVIF self-hosting: every refreshed poster is also republished as a small
// 600x900 AVIF in the public Supabase Storage 'posters' bucket (see
// lib/poster-avif.js) and the row's img points there instead of the multi-MB
// TMDB original. A storage failure never blocks a refresh - the TMDB URL is
// written as fallback. A bulk conversion sweep for the whole existing catalog
// runs with ?convert=1 (or action=convert_posters from the Owner Portal).
//
// Auth (either one):
//   - Authorization: Bearer $CRON_SECRET   (cron bridge / any cron caller)
//   - x-admin-pin:   $ADMIN_PIN            (Owner Portal manual trigger)
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const TMDB_API_KEY = process.env.TMDB_API_KEY || "";
const { certPathFor, isAdultTitle, pickDisplayGenre } = require("./adult-rating");
const { selfHostPoster } = require("./poster-avif");
const WORKER_AVIF_DISABLED = true;
const BATCH_SIZE = 60; /* 30 -> 60: weekly poster rotation covers the library in half the weeks; the manual full sweep (?all=1) is unaffected */
const TMDB_IMG = "https://image.tmdb.org/t/p/original";

function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

function sbHeaders(serviceKey) {
  return { apikey: serviceKey, Authorization: "Bearer " + serviceKey, Accept: "application/json" };
}

// --- Optional backup_img column -------------------------------------------
// The backup_img column (AVIF rollback copy) is optional: catalogs created
// before AVIF self-hosting shipped do not have it, and PostgREST answers
// HTTP 400 / code 42703 ("column movies.backup_img does not exist") for ANY
// select or patch that references it. That 400 is what surfaced in the Owner
// Portal as "Supabase movies fetch failed: HTTP 400". We probe once, degrade
// gracefully, and simply stop writing the rollback copy when it is absent.
let _hasBackupImg = true;

function isMissingColumn(status, bodyText) {
  return status === 400 && /42703|backup_img/i.test(String(bodyText || ""));
}

// --- Strict TMDB match verification ---------------------------------------
// A title search alone is not enough (e.g. "Hercules" returns the 1997
// animation, the 2005 TV film and the 2014 Dwayne Johnson film). A candidate
// is only accepted when the title AND the release year agree with the catalog
// row; overview overlap breaks remaining ties.

function saneYear(v) {
  const y = parseInt(v, 10);
  return (y >= 1900 && y <= 2100) ? y : null;
}

function yearOf(dateStr) {
  const m = String(dateStr || "").match(/^(\d{4})/);
  return m ? parseInt(m[1], 10) : null;
}

function normTitle(t) {
  return String(t || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

// Drop season markers so "Lupin: Season 1" can match TMDB's "Lupin".
function coreTitle(t) {
  return normTitle(t).replace(/\b(season|saison|temporada)\s*\d+\b/g, " ").replace(/\bs\d{1,2}\b/g, " ").replace(/\s+/g, " ").trim();
}

function overviewBonus(rowDesc, candOverview) {
  const a = normTitle(rowDesc).split(" ").filter(w => w.length > 3);
  if (!a.length || !candOverview) return 0;
  const b = new Set(normTitle(candOverview).split(" "));
  const hit = a.filter(w => b.has(w)).length;
  return Math.min(hit / a.length, 0.6) * 2; // 0..1.2
}

// Returns the verified best candidate or null (null = keep the row as-is).
// Rescue pass: when strict year verification rejects every candidate (wrong
// or missing row year, e.g. Hercules stored as 2020) the row's own description
// — which the Owner Portal copied from TMDB — picks the right era, and the
// candidate's year is written back to the row.
function rescueMatch(row, list) {
  const descWords = normTitle(row.desc).split(" ").filter(w => w.length > 3);
  if (descWords.length < 6) return null;
  const rTitle = coreTitle(row.title);
  const exact = (list || []).filter(c => c && c.id && coreTitle(c.title || c.name || "") === rTitle);
  if (!exact.length) return null;
  const scored = exact.map(c => ({ c, bonus: overviewBonus(row.desc, c.overview) }));
  scored.sort((a, b) => b.bonus - a.bonus);
  if (scored[0].bonus < 0.5) return null;
  if (scored.length > 1 && scored[1].bonus > scored[0].bonus - 0.25) return null;
  return scored[0].c;
}

// Returns { top, yearFix } for the verified best candidate, or null
// (null = keep the row as-is). yearFix is a TMDB year to write back to the
// row (missing year backfill or a rescue correction).
function pickVerifiedMatch(results, row) {
  const list = Array.isArray(results) ? results.slice(0, 6) : [];
  const rTitle = coreTitle(row.title);
  if (!rTitle) return null;
  const rYear = saneYear(row.year);
  const passed = [];
  for (const cand of list) {
    if (!cand || !cand.id) continue;
    const cTitle = coreTitle(cand.title || cand.name || "");
    if (!cTitle) continue;
    const titleEq = cTitle === rTitle;
    const titleIn = cTitle.includes(rTitle) || rTitle.includes(cTitle);
    if (!titleEq && !titleIn) continue;
    passed.push({ cand, titleEq, cYear: yearOf(cand.release_date || cand.first_air_date) });
  }
  // Exactly one title-passing candidate: the row's year (not the movie) is
  // what's wrong — adopt it and write the TMDB year back. This rescues rows
  // stored with badly wrong years (e.g. The Terminator as 2015).
  if (passed.length === 1) {
    const p = passed[0];
    if (!p.titleEq && !p.cYear) return null;
    const yearFix = (p.cYear && p.cYear !== rYear) ? p.cYear : null;
    return { top: p.cand, yearFix };
  }
  const scored = [];
  for (const p of passed) {
    const cand = p.cand;
    const cYear = p.cYear;
    let score = p.titleEq ? 6 : 3;
    if (rYear && cYear) {
      const dy = Math.abs(cYear - rYear);
      if (dy > 2) continue; // wrong era (e.g. animation vs live action)
      score += dy === 0 ? 4 : (dy === 1 ? 3 : 1);
    } else if (rYear && !cYear) {
      if (!p.titleEq) continue; // containment without a year is too weak
      score += 1;
    } else if (!rYear && cYear) {
      score += 1;
    } else if (!rYear && !cYear && !p.titleEq) {
      continue;
    }
    score += overviewBonus(row.desc, cand.overview);
    score += Math.min(cand.popularity || 0, 10) / 100;
    scored.push({ cand, score });
  }
  if (scored.length) {
    scored.sort((a, b) => b.score - a.score);
    const top = scored[0].cand;
    if (rYear) return { top, yearFix: null };
    // Without a catalog year, identical titles from different eras are
    // ambiguous — refuse to guess unless the description rescues one.
    const topYear = yearOf(top.release_date || top.first_air_date);
    const rivals = scored.filter(s =>
      coreTitle(s.cand.title || s.cand.name || "") === coreTitle(top.title || top.name || "") &&
      yearOf(s.cand.release_date || s.cand.first_air_date) !== topYear);
    if (!rivals.length) return { top, yearFix: topYear };
  }
  const rescued = rescueMatch(row, list);
  if (rescued) {
    return { top: rescued, yearFix: yearOf(rescued.release_date || rescued.first_air_date) };
  }
  return null;
}

// "https://image.tmdb.org/t/p/original/abc123.jpg" -> "/abc123.jpg" (null otherwise)
function tmdbFilePathOf(url) {
  const m = String(url || "").match(/image\.tmdb\.org\/t\/p\/[^/]+(\/[A-Za-z0-9]+\.(?:jpg|jpeg|png|webp))/i);
  return m ? m[1] : null;
}

async function tmdbGet(path, query) {
  const isBearer = TMDB_API_KEY.length > 40;
  const url = "https://api.themoviedb.org/3" + path + "?" + query +
    (isBearer ? "" : "&api_key=" + encodeURIComponent(TMDB_API_KEY));
  const headers = isBearer ? { Authorization: "Bearer " + TMDB_API_KEY, Accept: "application/json" } : { Accept: "application/json" };
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
  if (!r.ok) {
    let msg = "HTTP " + r.status;
    try { const j = await r.json(); if (j && j.status_message) msg = "(" + r.status + ") " + j.status_message; } catch (e) {}
    throw new Error("TMDB API error " + msg);
  }
  return r.json();
}

async function refreshRow(row, serviceKey, summary) {
  const mediaType = (row.type || "movie") === "series" ? "tv" : "movie";
  const rYear = saneYear(row.year);
  const yearQuery = rYear ? (mediaType === "tv" ? "&first_air_date_year=" + rYear : "&year=" + rYear) : "";
  let searchData;
  try {
    searchData = await tmdbGet("/search/" + mediaType, "query=" + encodeURIComponent(row.title || "") + "&include_adult=true&language=en-US&page=1" + yearQuery);
  } catch (err) {
    summary.errors.push({ id: row.id, title: row.title, error: err.message });
    return;
  }
  const picked = pickVerifiedMatch(searchData && searchData.results, row);
  if (!picked) {
    summary.skipped.push({ id: row.id, title: row.title, reason: "No confident TMDB match (searched as " + mediaType + (rYear ? ", year " + rYear : "") + ") \u2014 kept existing poster" });
    return;
  }
  const top = picked.top;

  // Age ratings and keywords come back in parallel with the posters so the
  // batch stays fast; a ratings/keywords failure must never block the update.
  const certPromise = tmdbGet(certPathFor(mediaType, top.id), "").catch(() => null);
  const kwPromise = tmdbGet("/" + mediaType + "/" + top.id + "/keywords", "").catch(() => null);
  const vidPromise = tmdbGet("/" + mediaType + "/" + top.id + "/videos", "language=en-US").catch(() => null);
  const detailPromise = tmdbGet("/" + mediaType + "/" + top.id, "language=en-US").catch(() => null);
  let imageData;
  try {
    imageData = await tmdbGet("/" + mediaType + "/" + top.id + "/images", "include_image_language=en,null");
  } catch (err) {
    summary.errors.push({ id: row.id, title: row.title, error: err.message });
    return;
  }
  const certData = await certPromise;
  const kwData = await kwPromise;
  const vidData = await vidPromise;
  const detailData = await detailPromise;
  const posters = (imageData && Array.isArray(imageData.posters)) ? imageData.posters.filter(p => p && p.file_path) : [];

  // Same trailer priority as /api/tmdb: official Trailer > Trailer > Teaser.
  const vids = (vidData && Array.isArray(vidData.results)) ? vidData.results.filter(v => v && v.site === "YouTube" && v.key) : [];
  const bestVideo =
    vids.find(v => v.type === "Trailer" && v.official === true) ||
    vids.find(v => v.type === "Trailer") ||
    vids.find(v => v.type === "Teaser") ||
    null;

  const patch = {};
  if (picked.yearFix && picked.yearFix !== saneYear(row.year)) {
    patch.year = picked.yearFix;
  }
  if (posters.length) {
    const currentPath = tmdbFilePathOf(row.img);
    const pick = (currentPath ? posters.find(p => p.file_path !== currentPath) : null) || posters[0];
    const newUrl = TMDB_IMG + pick.file_path;
    if (newUrl !== String(row.img || "").trim()) patch.img = newUrl;
  } else if (String(row.trailer || "").trim() || !bestVideo) {
    summary.skipped.push({ id: row.id, title: row.title, reason: "Found on TMDB (id " + top.id + ") but zero official posters" });
    return;
  }
  // Self-host the new poster as a small AVIF instead of hotlinking the
  // multi-MB TMDB original. On failure the TMDB URL above is kept as fallback.
  if (patch.img && !WORKER_AVIF_DISABLED) {
    try {
      patch.img = await selfHostPoster(serviceKey, row, patch.img);
    } catch (avifErr) {
      summary.avifFallbacks.push({ id: row.id, title: row.title, error: avifErr.message });
    }
  }
  // Keep one copy of the pre-AVIF URL so any conversion can be rolled back
  // (skipped entirely when the catalog has no backup_img column).
  if (patch.img && _hasBackupImg && !String(row.backup_img || "").trim() && String(row.img || "").trim()) {
    patch.backup_img = String(row.img).trim();
  }
  const adult = isAdultTitle(mediaType, top, certData, kwData);
  if (adult && String(row.genre || "").trim() !== "Erotic") {
    patch.genre = "Erotic";
  } else if (!adult && String(row.genre || "").trim() === "Erotic") {
    // Rows wrongly marked "Erotic" by the retired TV-MA rule (heist series
    // like Berlin/Lupin, action films, documentaries ...) get their real
    // TMDB genre back. Heist/crime must never read as Erotica to visitors.
    const realGenre = pickDisplayGenre(detailData && detailData.genres);
    if (realGenre) patch.genre = realGenre;
  }
  if (bestVideo && !String(row.trailer || "").trim()) {
    patch.trailer = "https://www.youtube.com/watch?v=" + bestVideo.key;
  }
  if (!Object.keys(patch).length) {
    summary.unchanged.push({ id: row.id, title: row.title });
    return;
  }

  let patchRes = await fetch(SUPABASE_URL + "/rest/v1/" + (row.__table || "movies") + "?id=eq." + encodeURIComponent(row.id), {
    method: "PATCH",
    headers: { ...sbHeaders(serviceKey), "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify(patch)
  });
  if (!patchRes.ok && patchRes.status === 400 && patch.backup_img !== undefined) {
    const bodyText = await patchRes.text().catch(() => "");
    if (isMissingColumn(patchRes.status, bodyText)) {
      _hasBackupImg = false;
      delete patch.backup_img;
      patchRes = await fetch(SUPABASE_URL + "/rest/v1/" + (row.__table || "movies") + "?id=eq." + encodeURIComponent(row.id), {
        method: "PATCH",
        headers: { ...sbHeaders(serviceKey), "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify(patch)
      });
    }
  }
  if (!patchRes.ok) {
    let msg = "HTTP " + patchRes.status;
    try { const j = await patchRes.json(); if (j && j.message) msg = j.message; } catch (e) {}
    summary.errors.push({ id: row.id, title: row.title, error: "Supabase update failed: " + msg });
    return;
  }
  const entry = { id: row.id, title: row.title, poster: patch.img || row.img };
  if (patch.genre) entry.genreFixed = true;
  if (patch.trailer) entry.trailerAdded = true;
  if (patch.year) entry.yearFixed = true;
  summary.updated.push(entry);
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
  const convertRequested = new URL(req.url, "http://localhost").searchParams.get("convert") === "1" || String(req.headers["x-convert-posters"] || "") === "1";
  if (convertRequested) return json(res, 200, { ok: true, converted: [], errors: [], remaining: 0, done: true, message: "AVIF conversion is disabled on Workers; use the CI poster conversion workflow." });

  try {
    const countRes = await fetch(SUPABASE_URL + "/rest/v1/movies?select=id", {
      headers: { ...sbHeaders(serviceKey), Prefer: "count=exact", Range: "0-0" }
    });
    const cr = countRes.headers.get("content-range");
    const total = cr ? parseInt(String(cr).split("/")[1], 10) : 0;
    if (!total) return json(res, 200, { ok: true, message: "Catalog is empty — nothing to refresh.", updated: [], skipped: [], unchanged: [], errors: [] });

    const windows = Math.ceil(total / BATCH_SIZE);
    const fetchRows = async (offset) => {
      const baseSelect = 'id,title,type,img,genre,trailer,year,"desc"';
      const fetchOnce = async (withBackup) => {
        /* "desc" MUST stay quoted: it is a reserved word and PostgREST 400s the
           whole fetch when it is sent bare (this broke every refresh run). */
        const sel = withBackup ? 'id,title,type,img,backup_img,genre,trailer,year,"desc"' : baseSelect;
        const rowsRes = await fetch(SUPABASE_URL + "/rest/v1/movies?select=" + sel + "&order=id.asc&limit=" + BATCH_SIZE + "&offset=" + offset, {
          headers: sbHeaders(serviceKey)
        });
        if (rowsRes.ok) {
          const rows = await rowsRes.json();
          if (Array.isArray(rows)) {
            rows.forEach(function (r) { if (r) r.__table = "movies"; });
            /* Split tables: sweep the matching slice of the `series` table too
               (ignored when it does not exist yet). */
            try {
              const sRes = await fetch(SUPABASE_URL + "/rest/v1/series?select=" + sel + "&order=id.asc&limit=" + BATCH_SIZE + "&offset=" + offset, {
                headers: sbHeaders(serviceKey)
              });
              if (sRes.ok) {
                const sRows = await sRes.json();
                if (Array.isArray(sRows)) sRows.forEach(function (r) { if (r) r.__table = "series"; });
                return rows.concat(sRows);
              }
            } catch (eS) {}
          }
          return rows;
        }
        const bodyText = await rowsRes.text().catch(() => "");
        if (_hasBackupImg && withBackup && isMissingColumn(rowsRes.status, bodyText)) {
          _hasBackupImg = false;
          return fetchOnce(false);
        }
        throw new Error("Supabase movies fetch failed: HTTP " + rowsRes.status + (bodyText ? " \u2014 " + bodyText.slice(0, 200) : ""));
      };
      const rows = await fetchOnce(_hasBackupImg);
      return Array.isArray(rows) ? rows : [];
    };
    const CONCURRENCY = 6;
    const processRows = async (rows, summary) => {
      const queue = rows.slice();
      async function worker() {
        while (queue.length) {
          const row = queue.shift();
          try { await refreshRow(row, serviceKey, summary); }
          catch (err) { summary.errors.push({ id: row.id, title: row.title, error: err.message }); }
        }
      }
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
    };

    const newSummary = (offset) => ({ ok: true, total, offset, checked: 0, updated: [], skipped: [], unchanged: [], errors: [], avifFallbacks: [], yearsFixed: 0 });

    // Bulk AVIF conversion sweep (Owner Portal button or ?convert=1):
    // republishes every non-AVIF poster as a small self-hosted AVIF. Each
    // invocation converts one time-budgeted chunk in id order; already
    // converted rows drop out of the filter automatically, so repeated
    // clicks walk the whole catalog to completion with no cursor needed.
    const sp = new URL(req.url, "http://localhost").searchParams;
    if (sp.get("convert") === "1" || String(req.headers["x-convert-posters"] || "") === "1") {
      const summary = { ok: true, converted: [], errors: [], remaining: null, done: false, message: "" };
      const started = Date.now();
      const TIME_BUDGET_MS = 45000;
      /* Up to 150 posters per round: the 45s budget is the real limiter —
         workers stop when it runs out and the next click continues from
         there, so ~20 rounds walk the whole 3,000+ poster catalog. */
      /* "%" is PostgREST's wildcard ("*" would be a literal and never match,
         so already-converted rows used to stay in the sweep forever). */
      const avifFilter = "&img=not.is.null&img=not.ilike." + encodeURIComponent("%.avif");
      const fetchSweepRows = async (withBackup) => {
        const sel = withBackup ? "id,title,type,img,backup_img" : "id,title,type,img";
        const rowsRes = await fetch(SUPABASE_URL + "/rest/v1/movies?select=" + sel + avifFilter + "&order=id.asc&limit=150", {
          headers: sbHeaders(serviceKey)
        });
        if (rowsRes.ok) {
          const rows = await rowsRes.json();
          if (Array.isArray(rows)) {
            rows.forEach(function (r) { if (r) r.__table = "movies"; });
            try {
              const sRes = await fetch(SUPABASE_URL + "/rest/v1/series?select=" + sel + avifFilter + "&order=id.asc&limit=150", {
                headers: sbHeaders(serviceKey)
              });
              if (sRes.ok) {
                const sRows = await sRes.json();
                if (Array.isArray(sRows)) sRows.forEach(function (r) { if (r) r.__table = "series"; });
                return rows.concat(sRows);
              }
            } catch (eS) {}
          }
          return rows;
        }
        const bodyText = await rowsRes.text().catch(() => "");
        if (_hasBackupImg && withBackup && isMissingColumn(rowsRes.status, bodyText)) {
          _hasBackupImg = false;
          return fetchSweepRows(false);
        }
        throw new Error("Supabase movies fetch failed: HTTP " + rowsRes.status + (bodyText ? " \u2014 " + bodyText.slice(0, 200) : ""));
      };
      const queue = (await fetchSweepRows(_hasBackupImg)).filter(r => r && r.id);
      async function convertWorker() {
        while (queue.length) {
          if (Date.now() - started > TIME_BUDGET_MS) return;
          const row = queue.shift();
          try {
            const url = await selfHostPoster(serviceKey, row, row.img);
            const patch = { img: url };
            if (_hasBackupImg && !String(row.backup_img || "").trim() && String(row.img || "").trim()) patch.backup_img = String(row.img).trim();
            const patchBody = () => JSON.stringify(patch);
            let pr = await fetch(SUPABASE_URL + "/rest/v1/" + (row.__table || "movies") + "?id=eq." + encodeURIComponent(row.id), {
              method: "PATCH",
              headers: { ...sbHeaders(serviceKey), "Content-Type": "application/json", Prefer: "return=minimal" },
              body: patchBody()
            });
            if (!pr.ok && pr.status === 400 && patch.backup_img !== undefined) {
              const bodyText = await pr.text().catch(() => "");
              if (isMissingColumn(pr.status, bodyText)) {
                _hasBackupImg = false;
                delete patch.backup_img;
                pr = await fetch(SUPABASE_URL + "/rest/v1/" + (row.__table || "movies") + "?id=eq." + encodeURIComponent(row.id), {
                  method: "PATCH",
                  headers: { ...sbHeaders(serviceKey), "Content-Type": "application/json", Prefer: "return=minimal" },
                  body: patchBody()
                });
              }
            }
            if (!pr.ok) {
              let msg = "HTTP " + pr.status;
              try { const j = await pr.json(); if (j && j.message) msg = j.message; } catch (e) {}
              throw new Error("Supabase update failed: " + msg);
            }
            summary.converted.push({ id: row.id, title: row.title });
          } catch (err) {
            summary.errors.push({ id: row.id, title: row.title, error: err.message });
          }
        }
      }
      await Promise.all(Array.from({ length: 8 }, convertWorker));
      const cntRes = await fetch(SUPABASE_URL + "/rest/v1/movies?select=id" + avifFilter, {
        headers: { ...sbHeaders(serviceKey), Prefer: "count=exact", Range: "0-0" }
      });
      const cr = cntRes.headers.get("content-range");
      summary.remaining = cr ? parseInt(String(cr).split("/")[1], 10) : null;
      const failedNote = summary.errors.length ? " " + summary.errors.length + " failed (retried on the next click)." : "";
      if (summary.remaining === 0) {
        summary.done = true;
        summary.message = "All posters are now self-hosted AVIF." + failedNote;
      } else if (summary.remaining == null) {
        summary.message = "Batch done, but the remaining count could not be read." + failedNote;
      } else {
        summary.message = summary.remaining + " poster(s) left \u2014 click again to convert the next batch." + failedNote;
      }
      return json(res, 200, summary);
    }

    // Full sweep (Owner Portal button): process every title in the catalog in
    // one run so wrong genres/posters/years are fixed immediately, with a soft
    // time budget in case the catalog grows beyond one invocation.
    const wantsAll = new URL(req.url, "http://localhost").searchParams.get("all") === "1" ||
      String(req.headers["x-refresh-all"] || "") === "1";
    if (wantsAll) {
      const summary = newSummary(0);
      const started = Date.now();
      const TIME_BUDGET_MS = 50000;
      for (let w = 0; w < windows; w++) {
        if (w > 0 && Date.now() - started > TIME_BUDGET_MS) {
          summary.partial = true;
          summary.nextHint = "Catalog is large \u2014 run the refresh again to continue from window " + w + " of " + windows + ".";
          break;
        }
        const rows = await fetchRows(w * BATCH_SIZE);
        summary.checked += rows.length;
        await processRows(rows, summary);
      }
      summary.updated.forEach(u => { if (u.yearFixed) summary.yearsFixed++; });
      return json(res, 200, summary);
    }

    // Rotation: the weekly base window advances automatically each week, and a
    // manual trigger (Owner Portal) passes ?window=N / x-refresh-window to move
    // further ahead so repeated clicks never re-process the same batch.
    const weeklyBase = Math.floor(Date.now() / (7 * 86400000)) % windows;
    let extra = parseInt(new URL(req.url, "http://localhost").searchParams.get("window"), 10);
    if (isNaN(extra)) extra = parseInt(String(req.headers["x-refresh-window"] || ""), 10);
    if (isNaN(extra) || extra < 0) extra = 0;
    const offset = ((weeklyBase + (extra % windows)) % windows) * BATCH_SIZE;
    const rows = await fetchRows(offset);
    if (!rows.length) return json(res, 200, { ok: true, message: "No titles in this rotation window.", updated: [], skipped: [], unchanged: [], errors: [] });

    const summary = newSummary(offset);
    summary.checked = rows.length;
    await processRows(rows, summary);
    summary.updated.forEach(u => { if (u.yearFixed) summary.yearsFixed++; });
    return json(res, 200, summary);
  } catch (err) {
    return json(res, 500, { error: err && err.name === "TimeoutError" ? "Request timed out" : (err && err.message) || "Poster refresh failed" });
  }
};
