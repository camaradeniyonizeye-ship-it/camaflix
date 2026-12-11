/* POST /api/admin/db-hygiene — batched 7-point catalog audit & repair for the
   Owner Portal. Same admin authorization as /api/admin (service key + Owner PIN
   in the x-admin-pin header) and the same PostgREST helper conventions as
   lib/api/admin.js. The catalog lives in ONE `movies` table where `type`
   is "movie" | "series", so the blueprint's table selector maps to a type
   filter and both selectors scan the same table safely.

   Body: { table: "movies" | "series", mode: "preview" | "apply",
           checkLinks: boolean, offset: number, limit: number (max 50) }
   Returns { ok, table, offset, scanned, total, repairedCount, deadLinksCount,
             changes, nextOffset, done }. */

const crypto = require("crypto");

const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
const ADMIN_PIN = process.env.ADMIN_PIN || "";
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "https://tawnugozqkjukpchjehd.supabase.co";
const TMDB_API_KEY = process.env.TMDB_API_KEY || process.env.TMDB_KEY || "";
const OMDB_API_KEY = process.env.OMDB_API_KEY || "";

const { auditAndRepairRow, buildCanonicalDubbers } = require("../db-hygiene");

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

async function postgrest(method, table, body, query, prefer) {
  const headers = {
    apikey: SERVICE_KEY,
    Authorization: "Bearer " + SERVICE_KEY,
    "Content-Type": "application/json"
  };
  if (prefer) headers.Prefer = prefer;
  const r = await fetch(SUPABASE_URL + "/rest/v1/" + table + (query ? "?" + query : ""), {
    method: method,
    headers: headers,
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
  if (!r.ok) {
    const msg = data && data.message ? data.message : "Supabase request failed (" + r.status + ")";
    return { ok: false, status: r.status, error: msg };
  }
  return { ok: true, data: data, headers: r.headers };
}

/* Confirmed repair write: PATCH with return=representation + select=id so the
   response proves the row was actually written (return=minimal would report
   success even when nothing was saved). If the write fails because an optional
   new column (imdb_id, tmdb_id, metadata_locked, match_status) does not exist
   in the table schema yet, retry ONCE with those stripped so the core fields
   (title, slug, year, genre, country, dubber, img, trailer, description,
   rating) still persist. */
const OPTIONAL_COLUMNS = ["imdb_id", "tmdb_id", "metadata_locked", "match_status"];

async function patchRowConfirmed(table, patch, id) {
  const query = "id=eq." + encodeURIComponent(id) + "&select=id";
  let w = await postgrest("PATCH", table, patch, query, "return=representation");
  if (w.ok && Array.isArray(w.data) && w.data.length) return { ok: true, saved: w.data.length };
  const firstError = w.ok ? "Update matched 0 rows" : w.error;
  const stripped = {};
  Object.keys(patch).forEach(function (k) {
    if (OPTIONAL_COLUMNS.indexOf(k) === -1) stripped[k] = patch[k];
  });
  if (Object.keys(stripped).length && Object.keys(stripped).length < Object.keys(patch).length) {
    w = await postgrest("PATCH", table, stripped, query, "return=representation");
    if (w.ok && Array.isArray(w.data) && w.data.length) return { ok: true, saved: w.data.length };
    return { ok: false, error: w.ok ? "Update matched 0 rows" : w.error };
  }
  return { ok: false, error: firstError };
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });
  if (!SERVICE_KEY) return json(res, 500, { error: "SUPABASE_SERVICE_ROLE_KEY is not configured in Vercel environment variables." });
  if (!ADMIN_PIN) return json(res, 500, { error: "ADMIN_PIN is not configured in Vercel environment variables." });
  if (!verifyPin(req.headers["x-admin-pin"], ADMIN_PIN)) return json(res, 401, { error: "Invalid admin PIN" });

  const body = req.body || {};
  const table = body.table === "series" ? "series" : "movies";
  const mode = body.mode === "apply" ? "apply" : "preview";
  const checkLinks = !!body.checkLinks;
  const checkRemote = body.checkRemote === true;
  const offset = Math.max(0, parseInt(body.offset, 10) || 0);
  let limit = Math.min(50, Math.max(1, parseInt(body.limit, 10) || 40));

  /* Stay inside the serverless time budget: remote verification (OMDb + TMDB)
     and link liveness are network-bound, so shrink the batch instead of
     timing out. The portal loop keeps calling with nextOffset, so coverage
     is unchanged — only the per-invocation batch is smaller. */
  const remoteVerify = !!(OMDB_API_KEY || TMDB_API_KEY);
  if (checkLinks) limit = Math.min(limit, 6);
  else if (remoteVerify) limit = Math.min(limit, 12);

  try {
    /* Canonical dubber spellings from the `dubbers` table, cached per invocation. */
    let canonicalDubbers = body.__canonicalDubbers;
    if (!canonicalDubbers) {
      const dOut = await postgrest("GET", "dubbers", null, "select=name");
      canonicalDubbers = buildCanonicalDubbers(dOut.ok ? dOut.data : []);
    }

    /* Split tables: `series` reads the dedicated table with a fallback to the
       movies table (pre-migration); `movies` reads only type=movie rows. */
    const params = new URLSearchParams();
    params.set("select", "*");
    params.set("order", "id.asc");
    params.set("limit", String(limit));
    params.set("offset", String(offset));
    if (table === "series") params.set("type", "eq.series");
    else params.set("type", "eq.movie");

    let readTable = table === "series" ? "series" : "movies";
    let out = await postgrest("GET", readTable, null, params.toString(), "count=exact");
    if (!out.ok && table === "series") {
      readTable = "movies";
      out = await postgrest("GET", readTable, null, params.toString(), "count=exact");
    }
    if (!out.ok) return json(res, out.status, { error: out.error });
    const rows = Array.isArray(out.data) ? out.data : [];
    const cr = (out.headers && out.headers.get("content-range")) || "";
    const total = Number.isFinite(parseInt(cr.split("/")[1], 10)) ? parseInt(cr.split("/")[1], 10) : offset + rows.length;

    const changes = [];
    let repairedCount = 0;
    let savedCount = 0;
    const dbErrors = [];
    let deadLinksCount = 0;
    const usedSlugs = new Set();

    /* Bounded-concurrency audit: 5 rows in flight keeps each batch well under
       the function timeout while still cutting wall time ~5x vs sequential. */
    const CONCURRENCY = 5;
    let cursor = 0;
    async function auditWorker() {
      while (cursor < rows.length) {
        const row = rows[cursor++];
        const result = await auditAndRepairRow(row, table === "series" ? "series" : "movie", canonicalDubbers, {
          tmdbApiKey: TMDB_API_KEY,
          omdbApiKey: OMDB_API_KEY,
          checkRemote: checkRemote,
          checkLinks: checkLinks,
          usedSlugs: usedSlugs
        });
        if (result.verified && result.verified.status === "needs_review") {
          changes.push({ id: row.id, title: row.title, field: "match_status", before: "", after: "needs_review" });
        }
        deadLinksCount += result.deadLinks;
        Object.keys(result.links || {}).forEach(function (k) {
          if (result.links[k] === "dead") {
            changes.push({ id: row.id, title: row.title, field: k + " link", before: "", after: "dead" });
          }
        });
        if (!result.changed) continue;
        repairedCount++;
        result.changes.forEach(function (c) {
          changes.push({ id: row.id, title: row.title, field: c.field, before: c.before, after: c.after });
        });
        if (mode === "apply") {
          const patch = {};
          ["title", "slug", "year", "genre", "country", "dubber", "img", "trailer", "description", "rating"].forEach(function (k) {
            if (result.changes.some(function (c) { return c.field === k; })) patch[k] = row[k];
          });
          if (result.hasMatchStatusColumn && result.matchStatus) patch.match_status = result.matchStatus;
          if (Object.keys(patch).length) {
            const w = await patchRowConfirmed(readTable, patch, row.id);
            if (w.ok) {
              savedCount += w.saved;
            } else {
              dbErrors.push({ id: row.id, title: row.title, error: w.error });
              changes.push({ id: row.id, title: row.title, field: "error", before: "", after: w.error });
              repairedCount--;
            }
          }
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, rows.length) }, auditWorker));

    const scanned = rows.length;
    return json(res, 200, {
      ok: true,
      table: table,
      mode: mode,
      offset: offset,
      scanned: scanned,
      total: total,
      repairedCount: repairedCount,
      savedCount: savedCount,
      dbErrors: dbErrors.length,
      errors: dbErrors,
      deadLinksCount: deadLinksCount,
      changes: changes,
      nextOffset: offset + scanned,
      done: offset + scanned >= total
    });
  } catch (err) {
    return json(res, 500, { error: "DB hygiene audit failed: " + (err && err.message) });
  }
};
