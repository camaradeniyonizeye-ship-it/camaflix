/* DUAL CATALOG TABLES — movies (type=movie) + series (type=series).
   After the split-series migration each kind lives in its own physical table.
   Every helper here degrades gracefully: when the `series` table does not
   exist yet (pre-migration) the series fetch fails and callers fall back to
   reading series rows from the movies table exactly as before, so the same
   build works before AND after the SQL migration runs. */

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";

const { orderedNodes, mirrorEligible, shapeRows, isRestrictedServer1 } = require("./read-nodes");
const { groupCatalogRows, normalizeRows } = require("./catalog-normalize");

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
  if (!opts || !opts.url) {
    const nodes = table === SERIES_TABLE ? seriesNodesCached() : moviesNodesCached();
    return balancedTableAll(nodes, table, qs);
  }
  const base = opts.url;
  const headers = opts.headers || sbHeaders();
  if (!base || !headers.apikey) return null;
  let all = [];
  const seen = new Set();
  for (let off = 0; off < 40000; off += 1000) {
    try {
      const r = await fetch(base + "/rest/v1/" + table + "?" + qs + "&offset=" + off, {
        headers: headers,
        signal: AbortSignal.timeout(12000)
      });
      if (!r.ok) return all.length ? all : null;
      const rows = await r.json();
      if (!Array.isArray(rows)) return all.length ? all : null;
      /* Rows inserted mid-pagination shift every id-desc page offset and the
         newest titles reappear on later pages — dedupe by id as pages merge. */
      for (const row of rows) {
        if (row && row.id != null) {
          if (seen.has(row.id)) continue;
          seen.add(row.id);
        }
        all.push(row);
      }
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
  if (!series.length) return groupCatalogRows(normalizeRows(movies));
  const seriesIds = new Set(series.map(function (r) { return r && r.id; }));
  return groupCatalogRows(normalizeRows(movies
    .filter(function (r) { return r && String(r.type || "").toLowerCase() !== "series" && !seriesIds.has(r.id); })
    .concat(series)));
}

/* Full-catalog read used by the SSR pages: movies + series merged, falling
   back to the movies table alone when the series table is unavailable.

   ACTIVE LOAD BALANCING: each call takes an optional sticky session key and
   serves from one deterministic node per session across the family's primary
   + mirrors. A mirror only enters rotation once its row count has caught up
   with the family primary (parity gate in lib/read-nodes.js) — a partial
   mirror never serves catalog reads, so a visitor can never see a shrunken
   catalog. The assigned node's failure falls over to the primary, then to
   the remaining mirrors. Mirror rows are shaped from their lowercase link
   columns back to the primary's camelCase names before merging. */
async function fetchCatalogDual(qs, sessionKey) {
  const moviesRows = await balancedTableAll(moviesNodesCached(), MOVIES_TABLE, qs, sessionKey);
  const seriesRows = await balancedTableAll(seriesNodesCached(), SERIES_TABLE, qs, sessionKey);
  /* One family down must not blank the whole site: when the movies read
     fails but the series family responds (or vice versa) the available half
     still renders. Only a total failure of both returns null so callers can
     trigger their retry + offline-snapshot fallback. */
  if (!moviesRows && !seriesRows) return null;
  return mergeCatalogRows(moviesRows || [], seriesRows || []);
}

/* Family node lists resolved once per invocation (env is stable per lambda). */
function moviesNodesCached() { return moviesNodesCache || (moviesNodesCache = require("./read-nodes").moviesReadNodes()); }
function seriesNodesCached() { return seriesNodesCache || (seriesNodesCache = require("./read-nodes").seriesReadNodes()); }
let moviesNodesCache = null;
let seriesNodesCache = null;

/* Sticky load-balanced full-table read across a family's nodes:
   the session's assigned (parity-eligible) node first, then the primary,
   then the remaining mirrors as a last resort. Only nodes with both a URL
   and a key can serve reads; when the family primary is not fully configured
   (missing env vars) the first usable peer takes over instead of failing the
   whole family - every peer holds the same catalog, so any of them can serve. */
async function balancedTableAll(nodes, table, qs, sessionKey) {
  const usable = nodes.filter(function (n) {
    return n && n.url && n.key && !isRestrictedServer1(n.url);
  });
  const hasPrimary = usable.some(function (n) { return n.primary; });
  const restrictedPrimary = nodes.some(function (n) { return n.primary && isRestrictedServer1(n.url); });
  const primary = usable.find(function (n) { return n.primary; }) ||
    (table === SERIES_TABLE
      ? usable.find(function (n) { return n.name === "server2" || n.name === "series-mirror-2"; })
      : usable.find(function (n) { return n.name === "movies-mirror-2"; })) || usable[0];
  if (!primary) return null;
  const ordered = orderedNodes(usable, sessionKey);
  const order = [];
  for (const n of ordered) {
    if (n === primary) { order.push(n); continue; }
    /* Parity gate: partial mirrors stay out of rotation. */
    if ((restrictedPrimary && (n.name === "movies-mirror-2" || n.name === "series-mirror-2")) || await mirrorEligible(n, primary, table)) order.push(n);
  }
  if (order.indexOf(primary) === -1) order.push(primary);
  for (const n of ordered) if (order.indexOf(n) === -1) order.push(n);
  if (!hasPrimary && order[0] !== primary) {
    order.splice(order.indexOf(primary), 1);
    order.unshift(primary);
  }

  function moveFallbackNext(current) {
    const names = table === SERIES_TABLE
      ? (current && current.name === "server2" ? ["series-mirror-2", "server2"] : ["server2", "series-mirror-2"])
      : (current && current.name === "server1" ? ["movies-mirror-2"] : ["movies-mirror-2", "server2"]);
    const fallback = names.map(function (name) {
      return usable.find(function (n) { return n.name === name && n !== current; });
    }).find(Boolean);
    if (!fallback) return;
    const currentIndex = order.indexOf(current);
    const fallbackIndex = order.indexOf(fallback);
    if (currentIndex < 0 || fallbackIndex <= currentIndex + 1) return;
    order.splice(fallbackIndex, 1);
    order.splice(currentIndex + 1, 0, fallback);
  }

  let emptyRows = null;
  for (const n of order) {
    try {
      const rows = await fetchTableAll(table, qs, { url: n.url, headers: { apikey: n.key, Authorization: "Bearer " + n.key } });
      if (rows === null) { moveFallbackNext(n); continue; }
      if (rows.length) return shapeRows(rows);
      if (!emptyRows) emptyRows = rows;
      moveFallbackNext(n);
    } catch (e) { moveFallbackNext(n); }
  }
  return emptyRows;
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
