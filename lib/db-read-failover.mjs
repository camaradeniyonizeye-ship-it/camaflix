/* lib/db-read-failover.mjs — read-only Supabase access with mirror failover
   for Camaflix's 4-server mirror setup.

   Source order (STRICT — read-only, zero dual-writes):
     movies: SUPABASE_URL (Server 1 primary)  -> SUPABASE_MOVIES_2_* -> SUPABASE_MOVIES_3_*
     series: SUPABASE_2_URL (Server 2 primary) -> SUPABASE_SERIES_2_* -> SUPABASE_SERIES_3_*

   A mirror is used ONLY if the primary (and earlier mirrors) are unconfigured
   or the read fails. Nothing here ever writes to any server. */

function trimUrl(u) {
  return (u || "").replace(/\/+$/, "");
}

function server1Url(env) {
  const url = trimUrl(env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || "");
  return url.toLowerCase().includes("tawnugozqkjukpchjehd.supabase.co") ? "" : url;
}

/* Ordered candidate list per data type. Each entry: {name, url, key}. */
export function movieSources(env = process.env) {
  return [
    { name: "server1 (primary)", url: server1Url(env), key: env.SUPABASE_SERVICE_ROLE_KEY },
    { name: "movies-mirror-2", url: trimUrl(env.SUPABASE_MOVIES_2_URL), key: env.SUPABASE_MOVIES_2_SERVICE_ROLE_KEY || env.SUPABASE_MOVIES_2_KEY },
    { name: "movies-mirror-3", url: trimUrl(env.SUPABASE_MOVIES_3_URL), key: env.SUPABASE_MOVIES_3_SERVICE_ROLE_KEY || env.SUPABASE_MOVIES_3_KEY },
  ];
}

export function seriesSources(env = process.env) {
  return [
    { name: "server2 (primary)", url: trimUrl(env.SUPABASE_2_URL), key: env.SUPABASE_2_SERVICE_ROLE_KEY || env.SUPABASE_2_KEY },
    { name: "series-mirror-2", url: trimUrl(env.SUPABASE_SERIES_2_URL), key: env.SUPABASE_SERIES_2_SERVICE_ROLE_KEY || env.SUPABASE_SERIES_2_KEY },
    { name: "series-mirror-3", url: trimUrl(env.SUPABASE_SERIES_3_URL), key: env.SUPABASE_SERIES_3_SERVICE_ROLE_KEY || env.SUPABASE_SERIES_3_KEY },
  ];
}

/* Range-paginated PostgREST read (1000/page). Read-only: GET only. */
export async function fetchTable(baseUrl, key, table, timeoutMs = 30000, options = {}) {
  const rows = [];
  const pageSize = Math.max(1, Number(options.limit) || 1000);
  const select = options.select || "*";
  const order = options.order ? `&order=${encodeURIComponent(options.order)}` : "";
  const limit = options.limit ? `&limit=${pageSize}` : "";
  for (let offset = 0; ; offset += pageSize) {
    const res = await fetch(`${baseUrl}/rest/v1/${table}?select=${encodeURIComponent(select)}${order}${limit}`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Range: `${offset}-${offset + pageSize - 1}`,
        Prefer: "count=exact",
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`${table} fetch failed (offset ${offset}): HTTP ${res.status}`);
    const chunk = await res.json();
    rows.push(...chunk);
    const total = Number((res.headers.get("content-range") || "").split("/")[1] || 0);
    if (!chunk.length || (options.limit && rows.length >= options.limit) || (total && rows.length >= total) || chunk.length < pageSize) break;
  }
  return rows;
}

/* Try each configured source in order; first success wins. Skips
   unconfigured entries silently, collects errors from failed ones. */
export async function readTableWithFailover(sources, table, log = console.log, options = {}) {
  const errors = [];
  for (const c of sources) {
    if (!c.url || !c.key) continue;
    try {
      const rows = await fetchTable(c.url, c.key, table, 30000, options);
      if (!rows.length) {
        errors.push(`${c.name}: empty result`);
        log(`WARN: ${table} read from ${c.name} returned no rows — trying next mirror...`);
        continue;
      }
      if (c.name.includes("primary")) log(`source: ${table} via ${c.name} (${c.url}) — ${rows.length} rows`);
      else log(`source: ${table} via FAILOVER ${c.name} (${c.url}) — ${rows.length} rows (primary unavailable)`);
      return { rows, source: c.name, errors };
    } catch (e) {
      errors.push(`${c.name}: ${e.message}`);
      log(`WARN: ${table} read from ${c.name} failed (${e.message}) — trying next mirror...`);
    }
  }
  return { rows: [], source: "none", errors };
}
