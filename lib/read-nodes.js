/* lib/read-nodes.js — ACTIVE load-balanced Supabase reads across the primary
   servers and their mirrors (replaces passive failover-only behavior).

   Node families (env-configured, all optional except Server 1):
     movies family : server1 (SUPABASE_URL) -> movies-mirror-2 -> movies-mirror-3
     series family : server2 (SUPABASE_2_URL) -> series-mirror-2 -> series-mirror-3
     vip family    : server1 + server2 + every configured mirror (after the
                     vip-sync SQL migration runs on them)

   Selection rules:
   - Each visitor/session gets ONE deterministic primary node: sticky pick via
     a stable FNV-1a hash of the session key over the weighted node list.
   - A mirror only becomes eligible for rotation when its row count has caught
     up with its family primary (parity gate, cached 30 min). Partial mirrors
     never serve catalog reads, so visitors can never see a shrunken catalog;
     the moment a mirror fills up (audit pipeline or manual fill) it enters
     rotation automatically with zero redeploy.
   - CAMAFLIX_MIRROR_ROTATE=force bypasses the parity gate (testing only);
     CAMAFLIX_MIRROR_ROTATE=off keeps 100% on the primaries.
   - Callers fall over to the next node only when the assigned node errors.

   Nothing here ever writes. Mirrors keep lowercase link columns, so rows read
   from a mirror are shaped back to the primary's camelCase field names. */

function trimUrl(u) {
  return String(u || "").replace(/\/+$/, "");
}

const RESTRICTED_SERVER1_HOST = "tawnugozqkjukpchjehd.supabase.co";

function server1Url(e) {
  return trimUrl((e && (e.SUPABASE_URL || e.NEXT_PUBLIC_SUPABASE_URL)) || "");
}

function isRestrictedServer1(url) {
  const value = String(url || "").toLowerCase();
  return !value || value.indexOf(RESTRICTED_SERVER1_HOST) !== -1;
}

function envKey() {
  const e = process.env || {};
  return e;
}

/* Canonical catalog field names (primary servers' schema). Mirrors store the
   link columns lowercase (watchurl, downloadurl, downloadoverride,
   telegramurl, vip_url); everything else is already lowercase-equal. */
const CANONICAL_FIELDS = [
  "id", "title", "type", "year", "genre", "genres", "country", "countries",
  "dubber", "rating", "views", "img", "trailer", "coming_soon", "episodes",
  "created_at", "desc", "watchUrl", "downloadUrl", "downloadOverride",
  "telegramUrl", "vipUrl", "vip_url", "video_url", "stream_url", "streamingLink", "streaming_link"
];

/* Case-insensitive row shaper: returns a row keyed by the primary's canonical
   names regardless of the source node's column casing. */
function shapeRow(row) {
  if (!row || typeof row !== "object") return row;
  const lowerKeys = {};
  for (const k of Object.keys(row)) {
    lowerKeys[k.toLowerCase()] = k;
  }
  const canonicalLower = new Set(CANONICAL_FIELDS.map(function (f) { return f.toLowerCase(); }));
  const out = {};
  for (const f of CANONICAL_FIELDS) {
    const src = lowerKeys[f.toLowerCase()];
    if (src !== undefined) out[f] = row[src];
  }
  /* Keep extra non-catalog columns, but drop lowercase duplicates of fields
     already copied under their canonical name. */
  for (const k of Object.keys(row)) {
    if (out[k] === undefined && canonicalLower.has(k.toLowerCase())) continue;
    if (out[k] === undefined) out[k] = row[k];
  }
  const aliases = {
    watchurl: "watchUrl", downloadurl: "downloadUrl", downloadoverride: "downloadOverride",
    telegramurl: "telegramUrl", video_url: "watchUrl", stream_url: "watchUrl",
    streaminglink: "watchUrl", streaming_link: "watchUrl"
  };
  for (const [lower, canonical] of Object.entries(aliases)) {
    const source = lowerKeys[lower];
    if (source !== undefined && row[source] && !out[canonical]) out[canonical] = row[source];
  }
  return out;
}

function shapeRows(rows) {
  if (!Array.isArray(rows)) return rows;
  return rows.map(shapeRow);
}

/* Stable weighted pick: FNV-1a over the session key, mod total weight. */
function stickyPick(nodes, sessionKey) {
  const usable = nodes.filter(function (n) { return n && n.url && n.key; });
  if (!usable.length) return null;
  const weights = usable.map(function (n) { return Math.max(1, Number(n.weight) || 1); });
  const total = weights.reduce(function (a, b) { return a + b; }, 0);
  let h = 2166136261;
  const s = String(sessionKey || Math.random());
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  let tick = h % total;
  for (let i = 0; i < usable.length; i++) {
    tick -= weights[i];
    if (tick < 0) return usable[i];
  }
  return usable[usable.length - 1];
}

/* Nodes with the primary first, the sticky pick swapped into first place. */
function orderedNodes(nodes, sessionKey) {
  const usable = nodes.filter(function (n) { return n && n.url && n.key; });
  const pick = stickyPick(usable, sessionKey);
  if (!pick) return [];
  const rest = usable.filter(function (n) { return n !== pick && !n.primary; });
  const primary = usable.filter(function (n) { return n.primary; });
  return [pick].concat(primary, rest);
}

/* Cheap exact count (Range 0-0 + Prefer count=exact). */
async function countRows(node, table, timeoutMs) {
  const r = await fetch(node.url + "/rest/v1/" + table + "?select=" + (node.countField || "id"), {
    headers: { apikey: node.key, Authorization: "Bearer " + node.key, Prefer: "count=exact", Range: "0-0" },
    signal: AbortSignal.timeout(timeoutMs || 8000)
  });
  if (!r.ok) throw new Error("HTTP " + r.status);
  const cr = r.headers.get("content-range") || "";
  const n = parseInt(String(cr).split("/")[1], 10);
  if (!isFinite(n)) throw new Error("no content-range");
  return n;
}

/* Parity gate cache: mirror name -> { at, ok }. */
const _parity = new Map();
const PARITY_TTL = 30 * 60 * 1000;

async function mirrorEligible(mirror, primary, table, rotateMode) {
  const mode = String(rotateMode || process.env.CAMAFLIX_MIRROR_ROTATE || "").toLowerCase();
  if (mode === "off") return false;
  if (mode === "force") return true;
  if (!mirror || !mirror.url || !mirror.key || !primary || !primary.url) return false;
  const cached = _parity.get(mirror.name);
  const now = Date.now();
  if (cached && now - cached.at < PARITY_TTL) return cached.ok;
  let ok = false;
  try {
    const [pc, mc] = await Promise.all([
      countRows(primary, table),
      countRows(mirror, table)
    ]);
    ok = mc >= pc;
  } catch (e) { ok = false; }
  _parity.set(mirror.name, { at: now, ok: ok });
  return ok;
}

/* Family node lists. Weight via READ_WEIGHT_<NAME> env (default: primary 2,
   mirror 1). */
function nodeWeight(name, isPrimary) {
  const e = envKey();
  const envName = "READ_WEIGHT_" + String(name).toUpperCase().replace(/[^A-Z0-9]/g, "_");
  const w = Number(e[envName]);
  if (isFinite(w) && w > 0) return w;
  return isPrimary ? 2 : 1;
}

/* First non-empty env value from a list of names. Read nodes accept any key
   kind (service role, anon or publishable) because catalog reads are public —
   a node configured with only a publishable key still serves failover reads. */
function firstEnv(e, names) {
  for (let i = 0; i < names.length; i++) {
    const v = e[names[i]];
    if (v) return v;
  }
  return "";
}

const S1_KEYS = ["SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEY", "SUPABASE_ANON_KEY", "SUPABASE_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY", "NEXT_SUPABASE_SERVICE_ROLE_KEY"];
const S2_KEYS = ["SUPABASE_2_SERVICE_ROLE_KEY", "SUPABASE_2_SECRET_KEY", "SUPABASE_2_KEY", "SUPABASE_2_ANON_KEY", "NEXT_PUBLIC_SUPABASE_2_ANON_KEY", "NEXT_PUBLIC_SUPABASE_2_PUBLISHABLE_KEY"];
const MOVIES2_KEYS = ["SUPABASE_MOVIES_2_SERVICE_ROLE_KEY", "SUPABASE_MOVIES_2_SECRET_KEY", "SUPABASE_MOVIES_2_KEY", "SUPABASE_MOVIES_2_ANON_KEY", "NEXT_PUBLIC_SUPABASE_MOVIES_2_ANON_KEY", "NEXT_PUBLIC_SUPABASE_MOVIES_2_PUBLISHABLE_KEY", "SUPABASE_MOVIES"];
const SERIES2_KEYS = ["SUPABASE_SERIES_2_SERVICE_ROLE_KEY", "SUPABASE_SERIES_2_SECRET_KEY", "SUPABASE_SERIES_2_KEY", "SUPABASE_SERIES_2_ANON_KEY", "NEXT_PUBLIC_SUPABASE_SERIES_2_ANON_KEY", "NEXT_PUBLIC_SUPABASE_SERIES_2_PUBLISHABLE_KEY"];

function moviesReadNodes(env) {
  const e = env || process.env;
  const s1Url = server1Url(e);
  const skipServer1 = isRestrictedServer1(s1Url);
  /* Four-peer reads: every server holds both tables, so movies can be served
     by all 4. Nodes whose movies table doesn't exist yet fail the parity
     count and stay out of rotation until seeded — zero redeploy cutover. */
  return [
    { name: "server1", primary: true, schema: "camel", table: "movies",
      url: skipServer1 ? "" : s1Url,
      key: firstEnv(e, S1_KEYS) },
    { name: "server2", schema: "camel", table: "movies",
      url: trimUrl(e.SUPABASE_2_URL || e.NEXT_PUBLIC_SUPABASE_2_URL || ""), key: firstEnv(e, S2_KEYS) },
    { name: "movies-mirror-2", schema: "lower", table: "movies",
      url: trimUrl(e.SUPABASE_MOVIES_2_URL || e.NEXT_PUBLIC_SUPABASE_MOVIES_2_URL || ""), key: firstEnv(e, MOVIES2_KEYS) },
    { name: "series-mirror-2", schema: "camel", table: "movies",
      url: trimUrl(e.SUPABASE_SERIES_2_URL || e.NEXT_PUBLIC_SUPABASE_SERIES_2_URL || ""), key: firstEnv(e, SERIES2_KEYS) }
  ].map(function (n) { n.weight = nodeWeight(n.name, n.primary); return n; });
}

function seriesReadNodes(env) {
  const e = env || process.env;
  const s1Url = server1Url(e);
  const skipServer1 = isRestrictedServer1(s1Url);
  return [
    { name: "server2", primary: true, schema: "camel", table: "series",
      url: trimUrl(e.SUPABASE_2_URL || e.NEXT_PUBLIC_SUPABASE_2_URL),
      key: firstEnv(e, S2_KEYS) },
    { name: "server1", schema: "camel", table: "series",
      url: skipServer1 ? "" : s1Url, key: firstEnv(e, S1_KEYS) },
    { name: "series-mirror-2", schema: "lower", table: "series",
      url: trimUrl(e.SUPABASE_SERIES_2_URL || e.NEXT_PUBLIC_SUPABASE_SERIES_2_URL || ""), key: firstEnv(e, SERIES2_KEYS) },
    { name: "movies-mirror-2", schema: "camel", table: "series",
      url: trimUrl(e.SUPABASE_MOVIES_2_URL || e.NEXT_PUBLIC_SUPABASE_MOVIES_2_URL || ""), key: firstEnv(e, MOVIES2_KEYS) }
  ].map(function (n) { n.weight = nodeWeight(n.name, n.primary); return n; });
}

/* VIP sync family: every server that (after the vip-sync SQL migration) holds
   public.vip_tokens + public.vip_subscribers. Service keys only — writes and
   activations run server-side. */
function vipNodes(env) {
  const e = env || process.env;
  const s1Url = server1Url(e);
  const skipServer1 = isRestrictedServer1(s1Url);
  return [
    { name: "server1", primary: true, table: "vip_tokens",
      url: skipServer1 ? "" : s1Url,
      key: e.SUPABASE_SERVICE_ROLE_KEY || e.SUPABASE_SECRET_KEY },
    { name: "server2", table: "vip_tokens",
      url: trimUrl(e.SUPABASE_2_URL), key: e.SUPABASE_2_SERVICE_ROLE_KEY || e.SUPABASE_2_KEY || e.SUPABASE_2_SECRET_KEY },
    { name: "movies-mirror-2", table: "vip_tokens",
      url: trimUrl(e.SUPABASE_MOVIES_2_URL), key: e.SUPABASE_MOVIES_2_SERVICE_ROLE_KEY || e.SUPABASE_MOVIES_2_KEY },
    { name: "series-mirror-2", table: "vip_tokens",
      url: trimUrl(e.SUPABASE_SERIES_2_URL), key: e.SUPABASE_SERIES_2_SERVICE_ROLE_KEY || e.SUPABASE_SERIES_2_KEY }
  ].filter(function (n) { return n.url && n.key; });
}

module.exports = {
  CANONICAL_FIELDS: CANONICAL_FIELDS,
  shapeRow: shapeRow,
  shapeRows: shapeRows,
  server1Url: server1Url,
  isRestrictedServer1: isRestrictedServer1,
  stickyPick: stickyPick,
  orderedNodes: orderedNodes,
  countRows: countRows,
  mirrorEligible: mirrorEligible,
  moviesReadNodes: moviesReadNodes,
  seriesReadNodes: seriesReadNodes,
  vipNodes: vipNodes
};
