/* DUAL CATALOG TABLES — movies (type=movie) + series (type=series).
   After the split-series migration each kind lives in its own physical table.
   Every helper here degrades gracefully: when the `series` table does not
   exist yet (pre-migration) the series fetch fails and callers fall back to
   reading series rows from the movies table exactly as before, so the same
   build works before AND after the SQL migration runs. */

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "https://tawnugozqkjukpchjehd.supabase.co";
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_yVYvE080G-suCy5cmjFPkw_iWxaKrGD";

/* Server 2 (separate Supabase org -> its own 5 GB egress pool). When the env
   vars exist, ALL public series reads come from Server 2 and never touch
   Server 1's quota. Falls back to Server 1 when unset. */
const SERIES2_URL = process.env.SUPABASE_2_URL || process.env.NEXT_PUBLIC_SUPABASE_2_URL || "";
const SERIES2_ANON_KEY = process.env.SUPABASE_2_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_2_ANON_KEY || "";

const MOVIES_TABLE = "movies";
const SERIES_TABLE = "series";

function sbHeaders() {
  return { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + SUPABASE_ANON_KEY };
}

function series2Headers() {
  return { apikey: SERIES2_ANON_KEY, Authorization: "Bearer " + SERIES2_ANON_KEY };
}

/* One paginated table read. `qs` is a full PostgREST query string WITHOUT
   offset (select, order, filters...). Returns rows, or null when the table
   itself is unavailable (missing table / network failure). */
async function fetchTableAll(table, qs, opts) {
  const base = opts && opts.url ? opts.url : SUPABASE_URL;
  const headers = opts && opts.headers ? opts.headers : sbHeaders();
  let all = [];
  for (let off = 0; off < 40000; off += 1000) {
    try {
      const r = await fetch(base + "/rest/v1/" + table + "?" + qs + "&offset=" + off, {
        headers: headers,
        signal: AbortSignal.timeout(12000)
      });
      if (!r.ok) return all.length ? all : null;
      const rows = await r.json();
      if (!Array.isArray(rows)) return all.length ? all : null;
      all = all.concat(rows);
      if (rows.length < 1000) break;
    } catch (e) {
      return all.length ? all : null;
    }
  }
  return all;
}

/* Merge a movies read with a series read. When series rows arrived from the
   dedicated table, drop the movies rows still typed "series" (pre-migration
   leftovers) and dedupe by id so a half-migrated database never paints a
   title twice. */
function mergeCatalogRows(moviesRows, seriesRows) {
  const movies = Array.isArray(moviesRows) ? moviesRows : [];
  const series = Array.isArray(seriesRows) ? seriesRows : [];
  if (!series.length) return movies;
  const seriesIds = new Set(series.map(function (r) { return r && r.id; }));
  return movies
    .filter(function (r) { return r && String(r.type || "").toLowerCase() !== "series" && !seriesIds.has(r.id); })
    .concat(series);
}

/* Full-catalog read used by the SSR pages: movies + series merged, falling
   back to the movies table alone when the series table is unavailable.
   Series comes from Server 2 whenever SUPABASE_2_* is configured (own egress
   pool); Server 1 is the fallback so a missing Server 2 config never breaks
   the site. */
async function fetchCatalogDual(qs) {
  const moviesRows = await fetchTableAll(MOVIES_TABLE, qs);
  if (!moviesRows) return null;
  const seriesRows = SERIES2_URL && SERIES2_ANON_KEY
    ? await fetchTableAll(SERIES_TABLE, qs, { url: SERIES2_URL, headers: series2Headers() })
    : await fetchTableAll(SERIES_TABLE, qs);
  return mergeCatalogRows(moviesRows, seriesRows);
}

module.exports = {
  SUPABASE_URL: SUPABASE_URL,
  SERIES2_URL: SERIES2_URL,
  sbHeaders: sbHeaders,
  series2Headers: series2Headers,
  MOVIES_TABLE: MOVIES_TABLE,
  SERIES_TABLE: SERIES_TABLE,
  fetchTableAll: fetchTableAll,
  mergeCatalogRows: mergeCatalogRows,
  fetchCatalogDual: fetchCatalogDual
};
