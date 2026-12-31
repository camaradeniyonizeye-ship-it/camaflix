// Server-side endpoints in a single function (the legacy platform capped deployments
// at 12 serverless functions, so the visitor VIP scope lives here too):
//   scope "vip"   -> visitor token activation / payments lookup. No PIN; the
//                    visitor only sends their code and device id, and the
//                    lookup and binding run here with the service role key.
//   anything else -> admin write proxy. The Owner Portal / studio UI send
//                    their PIN in the x-admin-pin header, verified with a
//                    constant-time comparison, then the write runs against
//                    Supabase using the service role key (bypasses RLS).
// The service key and PIN never reach the browser.
const crypto = require("crypto");
const handleRefreshPosters = require("../refresh-posters");
const { auditCatalogRows, sourceDocsToRows, proofItemsFromReport, applyLivenessVerdicts } = require("../catalog-auditor");

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
const ADMIN_PIN = process.env.ADMIN_PIN || "";

const ALLOWED_TABLES = new Set([
  "movies", "series", "dubbers", "ads", "notifications", "comments", "likes", "ratings",
  "vip_tokens", "vip_subscribers", "vip_grants", "tournament_players", "tournament_hits"
]);

const TOKEN_PLANS = { 1: { label: "Daily Pass", amount: "500 RWF" }, 7: { label: "Weekly Pass", amount: "1,500 RWF" }, 30: { label: "Monthly VIP", amount: "3,000 RWF" }, 90: { label: "Quarterly Pro", amount: "8,000 RWF" }, 365: { label: "Annual Ultra", amount: "12,000 RWF" } };

function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(obj));
}

function verifyPin(provided, expected) {
  if (!provided || !expected) return false;
  const a = Buffer.from(String(provided));
  const b = Buffer.from(String(expected));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function matchToQuery(match) {
  const p = new URLSearchParams();
  Object.keys(match || {}).forEach(function (k) {
    const v = match[k];
    if (Array.isArray(v)) p.set(k, "in.(" + v.map(function (x) { return String(x); }).join(",") + ")");
    else p.set(k, "eq." + String(v));
  });
  return p.toString();
}

/* Server 2 (separate Supabase org): when configured, ALL series reads and
   writes route there so both projects only carry half the catalog egress.
   Movies stay on Server 1. */
const SERIES2_URL = process.env.SUPABASE_2_URL || "";
const SERIES2_SERVICE_KEY = process.env.SUPABASE_2_SERVICE_ROLE_KEY || process.env.SUPABASE_2_KEY || "";

async function postgrest(method, table, body, query, prefer) {
  if (String(method).toUpperCase() === "GET") return postgrestRead(table, query, prefer);
  const useServer2 = table === "series" && SERIES2_URL && SERIES2_SERVICE_KEY;
  const base = useServer2 ? SERIES2_URL : SUPABASE_URL;
  const serviceKey = useServer2 ? SERIES2_SERVICE_KEY : SERVICE_KEY;
  const headers = {
    apikey: serviceKey,
    Authorization: "Bearer " + serviceKey,
    "Content-Type": "application/json"
  };
  if (prefer) headers.Prefer = prefer;
  const url = base + "/rest/v1/" + table + (query ? "?" + query : "");
  const r = await fetch(url, {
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
  return { ok: true, data: data };
}

function safeEq(v) {
  return "eq." + encodeURIComponent(String(v));
}

/* ---- Multi-server VIP sync (Server 1 + Server 2 + every configured mirror) ----

   vip_tokens / vip_subscribers are replicated across all active servers so a
   visitor can activate or verify a token against ANY node without touching
   Server 1. Every replicated write runs in parallel (Promise.allSettled) and
   a node missing the vip tables (SQL migration not run yet) fails silently
   without affecting the primary write. */

const { vipNodes, orderedNodes, moviesReadNodes, seriesReadNodes, countRows, shapeRows } = require("../read-nodes");

function vipNodeList() {
  return vipNodes({
    SUPABASE_URL: SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
    SUPABASE_2_URL: process.env.SUPABASE_2_URL,
    SUPABASE_2_SERVICE_ROLE_KEY: process.env.SUPABASE_2_SERVICE_ROLE_KEY || process.env.SUPABASE_2_KEY,
    SUPABASE_MOVIES_2_URL: process.env.SUPABASE_MOVIES_2_URL,
    SUPABASE_MOVIES_2_SERVICE_ROLE_KEY: process.env.SUPABASE_MOVIES_2_SERVICE_ROLE_KEY || process.env.SUPABASE_MOVIES_2_KEY,
    SUPABASE_SERIES_2_URL: process.env.SUPABASE_SERIES_2_URL,
    SUPABASE_SERIES_2_SERVICE_ROLE_KEY: process.env.SUPABASE_SERIES_2_SERVICE_ROLE_KEY || process.env.SUPABASE_SERIES_2_KEY
  });
}

/* Same request as postgrest(), but pinned to an explicit node. */
async function postgrestNode(node, method, table, body, query, prefer) {
  const headers = {
    apikey: node.key,
    Authorization: "Bearer " + node.key,
    "Content-Type": "application/json"
  };
  if (prefer) headers.Prefer = prefer;
  const url = node.url + "/rest/v1/" + table + (query ? "?" + query : "");
  const r = await fetch(url, {
    method: method,
    headers: headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000)
  });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
  if (!r.ok) {
    const msg = data && data.message ? data.message : "Supabase request failed (" + r.status + ")";
    return { ok: false, status: r.status, error: msg };
  }
  return { ok: true, data: data };
}

function adminReadNodes(table) {
  const nodes = (table === "series" ? seriesReadNodes() : (/^vip_/.test(table) ? vipNodeList() : moviesReadNodes()))
    .filter(function (n) { return n && n.url && n.key; });
  let primary;
  if (table === "series") primary = nodes.find(function (n) { return n.primary; }) || nodes.find(function (n) { return n.name === "server2"; });
  else if (/^vip_/.test(table)) primary = nodes.find(function (n) { return n.name === "server2"; });
  else primary = nodes.find(function (n) { return n.primary; }) || nodes.find(function (n) { return n.name === "movies-mirror-2"; });
  primary = primary || nodes[0];
  return primary ? [primary].concat(nodes.filter(function (n) { return n !== primary; })) : [];
}

async function postgrestRead(table, query, prefer) {
  const nodes = adminReadNodes(table);
  let lastError = null;
  for (const node of nodes) {
    try {
      const result = await postgrestNode(node, "GET", table, null, query, prefer);
      if (!result.ok) {
        lastError = result;
        continue;
      }
      return { ok: true, data: Array.isArray(result.data) ? shapeRows(result.data) : result.data };
    } catch (e) {
      lastError = { ok: false, status: 502, error: e.message };
    }
  }
  return lastError || { ok: false, status: 502, error: "No database read nodes are configured." };
}

/* Replicate one vip_tokens / vip_subscribers write to every OTHER vip node in
   parallel (Promise.allSettled), AWAITED by every caller: serverless
   can freeze un-awaited promises after the response, so fire-and-forget
   replication could silently never run. A hard 4s race caps the worst case —
   the primary write is already committed, so a slow mirror only delays the
   response briefly and can never fail it. A node missing the vip tables (SQL
   migration not run yet) fails silently. */
async function replicateVip(method, table, body, query, excludeName) {
  const targets = vipNodeList().filter(function (n) { return n.name !== excludeName; });
  if (!targets.length) return;
  const settled = await Promise.race([
    Promise.allSettled(targets.map(function (n) {
      return postgrestNode(n, method, table, body, query);
    })),
    new Promise(function (res) { setTimeout(res, 4000); })
  ]);
  if (Array.isArray(settled)) {
    const failed = settled.filter(function (r) { return r.status === "rejected" || !r.value || !r.value.ok; }).length;
    if (failed) console.log("[vip-sync] " + method + " " + table + " replicated to " + (targets.length - failed) + "/" + targets.length + " nodes (" + failed + " failed)");
  }
}

/* ---- Community & config replication (dubbers, ads, notifications,
   comments, likes, ratings, vip_grants, tournament_players/hits) ----

   The generic write actions commit to Server 1 first; these tables are then
   replicated to every OTHER node in parallel (Promise.allSettled, awaited,
   4s race) so mirrors serve the same data as the primaries for every
   activity. A node missing a table (sync SQL not run there yet) fails
   silently without affecting the primary write. Updates and deletes are
   only translatable when the match uses natural keys (code, movie+device,
   ...): auto-increment ids differ per server, so id-only matches are
   skipped and logged instead of touching the wrong mirror row. */

const COMMUNITY_TABLES = new Set(["dubbers", "ads", "notifications", "comments", "likes", "ratings", "vip_grants", "tournament_players", "tournament_hits"]);

function communityMatchQuery(match) {
  const parts = [];
  for (const k of Object.keys(match || {})) {
    if (k === "id") return null;
    parts.push(k + "=eq." + encodeURIComponent(String(match[k])));
  }
  return parts.length ? parts.join("&") : null;
}

async function replicateCommunity(method, table, payload, match, extraQuery) {
  if (!COMMUNITY_TABLES.has(table)) return;
  const targets = vipNodeList().filter(function (n) { return n.name !== "server1"; });
  if (!targets.length) return;
  let query = extraQuery || "select=*";
  if (method !== "POST") {
    const q = communityMatchQuery(match);
    if (!q) {
      console.log("[community-sync] " + method + " " + table + " skipped: id-only match cannot be translated to mirror rows");
      return;
    }
    query = q;
  }
  const settled = await Promise.race([
    Promise.allSettled(targets.map(function (n) {
      return postgrestNode(n, method, table, method === "DELETE" ? null : payload, query);
    })),
    new Promise(function (res2) { setTimeout(res2, 4000); })
  ]);
  if (Array.isArray(settled)) {
    const failed = settled.filter(function (r) { return r.status === "rejected" || !r.value || !r.value.ok; }).length;
    if (failed) console.log("[community-sync] " + method + " " + table + " replicated to " + (targets.length - failed) + "/" + targets.length + " nodes (" + failed + " failed)");
  }
}

/* ---- Catalog write replication (movies / series mirrors) ----

   EVERY portal content write — upload, edit, dubber change, episode update,
   delete, dedupe, broken-link reset — is replicated to every mirror server
   of that table's family, in parallel and AWAITED (same guarantee as
   replicateVip: serverless runtimes can freeze un-awaited promises after the
   response). Mirror ids are the mirrors' OWN auto-increment values and do
   NOT match primary ids (verified live: primary id 7546 = mirror id 4372),
   so every patch/delete resolves the mirror row by the natural key
   title+year first and targets that mirror id. Payloads are shaped to each
   mirror's own (lowercase) columns via an OpenAPI probe cached 30 minutes.
   A failing mirror never fails the primary write, which is committed before
   replication starts; a hard 5s race bounds the added latency. */

const MIRROR_COL_TTL = 1800000;
const mirrorColCache = new Map(); // "name|table" -> { at, cols }

async function mirrorColumns(node, table) {
  const cacheKey = node.name + "|" + table;
  const hit = mirrorColCache.get(cacheKey);
  if (hit && Date.now() - hit.at < MIRROR_COL_TTL) return hit.cols;
  const spec = await fetch(node.url + "/rest/v1/", {
    headers: { apikey: node.key, Authorization: "Bearer " + node.key, Accept: "application/openapi+json" },
    signal: AbortSignal.timeout(6000)
  });
  let cols = null;
  if (spec.ok) {
    const j = await spec.json();
    const def = j && j.definitions && j.definitions[table];
    cols = def && def.properties ? Object.keys(def.properties) : null;
  }
  if (!cols || !cols.length) throw new Error("mirror column probe failed");
  mirrorColCache.set(cacheKey, { at: Date.now(), cols: cols });
  return cols;
}

/* Map a payload onto a mirror's own columns, case-insensitively (watchUrl ->
   watchurl etc.). fullSet=true (batch inserts) gives every mirror column a
   value (null when missing) so all objects in one POST batch share a single
   key set (PostgREST PGRST102); fullSet=false sends only keys present in the
   payload so a patch can never null data it did not touch. id/created_at are
   left to the mirror's own defaults. */
function shapeForMirror(payload, cols, fullSet) {
  const lower = {};
  Object.keys(payload).forEach(function (k) { lower[k.toLowerCase()] = k; });
  const out = {};
  for (const c of cols) {
    if (c === "id" || c === "created_at" || c === "__mirrorpatch") continue;
    const src = lower[c.toLowerCase()];
    if (src !== undefined) out[c] = payload[src];
    else if (fullSet) out[c] = null;
  }
  return out;
}

function catalogMirrorNodes(table) {
  const nodes = table === "series" ? seriesReadNodes() : moviesReadNodes();
  return nodes.filter(function (n) { return !n.primary && n.url && n.key; });
}

/* Resolve a row on a mirror by title+year (mirror ids are NOT primary ids). */
async function findMirrorRowId(node, table, row) {
  const t = String(row && row.title || "").trim();
  if (!t) return null;
  let q = "select=id&title=eq." + encodeURIComponent(t);
  const y = row && row.year !== undefined && row.year !== null && String(row.year).trim() !== "" ? String(row.year).trim() : null;
  if (y) q += "&year=eq." + encodeURIComponent(y);
  q += "&limit=1";
  const r = await postgrestNode(node, "GET", table, null, q);
  const arr = r.ok && Array.isArray(r.data) ? r.data : [];
  return arr.length ? arr[0].id : null;
}

async function postMirrorRows(node, table, rows, cols) {
  const body = rows.map(function (r) { return shapeForMirror(r, cols, true); });
  let out = await postgrestNode(node, "POST", table, body);
  /* Mirror id sequences can lag behind explicit-id bulk loads (409 duplicate
     key on a fresh auto-increment): retry once with explicit ids past the
     mirror's current max so portal uploads never bounce off a stale sequence. */
  if (!out.ok && /23505|duplicate key/i.test(String(out.error || ""))) {
    const mx = await postgrestNode(node, "GET", table, null, "select=id&order=id.desc&limit=1");
    let next = (mx.ok && Array.isArray(mx.data) && mx.data[0] ? parseInt(mx.data[0].id, 10) : 0) + 1;
    for (const r of body) r.id = next++;
    out = await postgrestNode(node, "POST", table, body);
  }
  if (!out.ok) throw new Error(out.error);
}

async function replicateCatalogNode(node, table, method, rows, payload) {
  const cols = await mirrorColumns(node, table);
  if (method === "insert" || method === "sync") {
    const src = rows.length ? rows : (payload ? [payload] : []);
    const updates = [];
    const inserts = [];
    for (const row of src) {
      if (method === "sync") {
        const mirrorId = await findMirrorRowId(node, table, row);
        if (mirrorId != null) { updates.push({ id: mirrorId, row: row }); continue; }
      }
      inserts.push(row);
    }
    for (const u of updates) {
      const out = await postgrestNode(node, "PATCH", table, shapeForMirror(u.row, cols, false), "id=eq." + encodeURIComponent(u.id));
      if (!out.ok) throw new Error(out.error);
    }
    for (let i = 0; i < inserts.length; i += 100) {
      await postMirrorRows(node, table, inserts.slice(i, i + 100), cols);
    }
    return;
  }
  const httpMethod = method === "update" ? "PATCH" : "DELETE";
  for (const row of rows) {
    const patch = row && row.__mirrorPatch ? row.__mirrorPatch : payload;
    if (httpMethod === "PATCH" && (!patch || !Object.keys(patch).length)) continue;
    const mirrorId = await findMirrorRowId(node, table, row);
    if (mirrorId == null) continue;
    const out = await postgrestNode(node, httpMethod, table, httpMethod === "PATCH" ? shapeForMirror(patch, cols, false) : null, "id=eq." + encodeURIComponent(mirrorId));
    if (!out.ok) throw new Error(out.error);
  }
}

/* method: "insert" (always POST to mirror), "sync" (PATCH when the mirror
   already has the title+year, else POST), "update" (PATCH by mirror id, skip
   rows the mirror does not have), "delete" (DELETE by mirror id). rows are
   the primary's own affected rows (return=representation) — they carry the
   title+year key. A row may carry __mirrorPatch to give it its own patch
   body (dedupe merge). */
async function replicateCatalog(method, table, rows, payload) {
  if (table !== "movies" && table !== "series") return;
  const affected = (Array.isArray(rows) ? rows : [rows]).filter(function (r) { return r && r.title; });
  if (!affected.length) return;
  const nodes = catalogMirrorNodes(table);
  if (!nodes.length) return;
  const settled = await Promise.race([
    Promise.allSettled(nodes.map(function (n) { return replicateCatalogNode(n, table, method, affected, payload); })),
    new Promise(function (r2) { setTimeout(r2, 5000); })
  ]);
  if (Array.isArray(settled)) {
    const failed = settled.filter(function (r) { return r.status === "rejected"; }).length;
    if (failed) {
      const why = settled.filter(function (r) { return r.status === "rejected"; })
        .map(function (r) { return String(r.reason && r.reason.message || r.reason); }).join("; ");
      console.log("[catalog-sync] " + method + " " + table + " replicated to " + (nodes.length - failed) + "/" + nodes.length + " mirrors (" + failed + " failed: " + why + ")");
    }
  }
}

/* Optional newer columns that may not exist in every table schema yet. A
   write dying with "Could not find the 'x' column" retries ONCE with those
   stripped so the core fields still save (see postgrestWrite). */
const OPTIONAL_COLUMNS = ["imdb_id", "tmdb_id", "metadata_locked", "match_status"];
const SCHEMA_ERR_RE = /could not find the|column .* does not exist|schema cache/i;

function bodyHasOptionalColumn(body) {
  const arr = Array.isArray(body) ? body : [body];
  return OPTIONAL_COLUMNS.some(function (k) {
    return arr.some(function (r) { return r && Object.prototype.hasOwnProperty.call(r, k); });
  });
}

function stripOptionalColumns(body) {
  const arr = (Array.isArray(body) ? body : [body]).map(function (r) {
    const c = Object.assign({}, r);
    OPTIONAL_COLUMNS.forEach(function (k) { delete c[k]; });
    return c;
  });
  return Array.isArray(body) ? arr : arr[0];
}

/* Write wrapper for catalog rows: identical to postgrest(), but a schema
   error caused by the optional columns retries without them. */
async function postgrestWrite(method, table, body, query, prefer) {
  let out = await postgrest(method, table, body, query, prefer);
  if (!out.ok && SCHEMA_ERR_RE.test(String(out.error || "")) && body && typeof body === "object" && bodyHasOptionalColumn(body)) {
    out = await postgrest(method, table, stripOptionalColumns(body), query, prefer);
  }
  return out;
}

/* ---- Watermark pipeline (GitHub Actions watermark.yml) ---- */

/* Rows written through the portal are auto-enqueued for the watermark
   workflow only when they carry a DIRECT video URL the FFmpeg runner can
   actually download and re-encode. Host landing pages / embeds (YouTube,
   Mega, MediaFire, Telegram, Bunny embeds) can never be re-encoded, so
   they are skipped and the row keeps its original link. */
const WM_SKIP_HOST_RE = /youtube\.com|youtu\.be|mega\.nz|mediafire\.com|t\.me|telegram\.(?:me|com)|(?:player|iframe)\.mediadelivery\.net/i;
const wmTriggered = new Map(); // "table:id" -> timestamp (one dispatch per row per hour)

function wmDirectVideoUrl(row) {
  const cands = [row && row.downloadOverride, row && row.downloadUrl, row && row.watchUrl];
  for (const u of cands) {
    const s = String(u || "").trim();
    if (!/^https:\/\//i.test(s) || WM_SKIP_HOST_RE.test(s)) continue;
    if (/\.(mp4|mkv|webm|mov|m4v)(\?|#|$)/i.test(s) || /drive\.usercontent\.google\.com\/download/i.test(s)) return s;
  }
  return "";
}

async function triggerWatermarkWorkflow(opts) {
  const token = process.env.GITHUB_TOKEN || "";
  const repo = process.env.GITHUB_REPO || "camaradeniyonizeye-ship-it/camaflix";
  const movieUrl = String((opts && opts.movieUrl) || "");
  const table = opts && opts.table === "series" ? "series" : "movies";
  const movieId = parseInt(opts && opts.movieId, 10);
  const title = String((opts && opts.title) || "video");
  if (!token || !movieUrl || !Number.isInteger(movieId) || movieId <= 0) return { skipped: true, reason: "missing config or id" };
  const key = table + ":" + movieId;
  const last = wmTriggered.get(key) || 0;
  if (Date.now() - last < 3600000) return { skipped: true, reason: "recently triggered" };
  wmTriggered.set(key, Date.now());
  if (wmTriggered.size > 200) wmTriggered.clear();
  /* Corner blur patch follows the source's own watermark position. */
  const delogo = /agasobanuyenow/i.test(movieUrl) ? "x=20:y=20:w=190:h=55" : "x=20:y=20:w=180:h=50";
  const outputName = title.replace(/[^a-zA-Z0-9 _-]/g, "").trim().slice(0, 80) || "video";
  const r = await fetch("https://api.github.com/repos/" + repo + "/actions/workflows/watermark.yml/dispatches", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      ref: "main",
      inputs: { movie_id: String(movieId), table: table, movie_url: movieUrl, output_name: outputName, delogo_coords: delogo }
    }),
    signal: AbortSignal.timeout(8000)
  });
  if (!r.ok) throw new Error("GitHub workflow dispatch failed (" + r.status + ")");
  return { ok: true };
}

/* Fire-and-forget: saving a movie must never fail or slow down because the
   GitHub API is slow — the workflow simply does not start on errors. */
function wmFireTrigger(row, table) {
  try {
    const movieUrl = wmDirectVideoUrl(row);
    if (!movieUrl) return;
    triggerWatermarkWorkflow({ movieId: row && row.id, table: table, movieUrl: movieUrl, title: row && row.title })
      .catch(function () {});
  } catch (e) { /* never block a save */ }
}

async function vipScope(res, reqBody) {
  const { action, code, device } = reqBody || {};
  const cleanCode = String(code || "").trim();
  const cleanDevice = String(device || "").trim();
  if (!cleanDevice || (action !== "payments" && !cleanCode)) return json(res, 400, { error: "Missing code or device" });

  try {
    if (action === "payments") {
      // A visitor sees only the payment rows recorded for their own device id.
      // The ledger is authoritative on Server 1 (activation replicates to it).
      const prefix = "Device " + cleanDevice.slice(0, 10);
      const q = "select=created_at,pass,amount,expires&name=eq." + encodeURIComponent(prefix) + "&order=id.desc&limit=100";
      const out = await postgrest("GET", "vip_subscribers", null, q);
      if (!out.ok) return json(res, 500, { error: "Lookup failed" });
      return json(res, 200, { data: out.data || [] });
    }

    /* Sticky activation node: the device's hash picks ONE server (primary or
       mirror) for this device's lookups, so repeat verifications never touch
       Server 1 unless that node is down. Tokens are replicated to every node,
       but older tokens may exist only on the primary — a not_found on the
       assigned node keeps searching the remaining nodes before giving up. */
    const nodes = vipNodeList();
    if (!nodes.length) return json(res, 500, { error: "VIP servers not configured" });
    const order = orderedNodes(nodes, "vip-" + cleanDevice);
    let tok = null;
    let tokNode = null;
    for (const node of order) {
      const out = await postgrestNode(node, "GET", "vip_tokens", null, "select=id,code,customer,days,activated_at,expires_at,device_id,extra_devices,pending_device&code=" + safeEq(cleanCode));
      const hit = Array.isArray(out.data) && out.data[0];
      if (out.ok && hit) { tok = hit; tokNode = node; break; }
    }
    if (!tok) return json(res, 200, { status: "not_found" });

    const approved = String(tok.extra_devices || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean);
    const expMs = tok.expires_at ? Date.parse(tok.expires_at) : 0;

    if (tok.activated_at && tok.device_id && tok.device_id !== cleanDevice && !approved.includes(cleanDevice)) {
      if (tok.pending_device !== cleanDevice) {
        await postgrestNode(tokNode, "PATCH", "vip_tokens", { pending_device: cleanDevice }, "id=" + safeEq(tok.id));
        await replicateVip("PATCH", "vip_tokens", { pending_device: cleanDevice }, "id=" + safeEq(tok.id), tokNode.name);
      }
      return json(res, 200, { status: "bound", expires_at: tok.expires_at || null });
    }

    if (!tok.activated_at || !expMs) {
      const newExp = new Date(Date.now() + (tok.days || 1) * 86400000);
      const plan = TOKEN_PLANS[tok.days] || { label: (tok.days || 1) + " Days", amount: "" };
      const patch = {
        activated_at: new Date().toISOString(),
        expires_at: newExp.toISOString(),
        device_id: cleanDevice
      };
      const upd = await postgrestNode(tokNode, "PATCH", "vip_tokens", patch, "id=" + safeEq(tok.id));
      if (!upd.ok) return json(res, 500, { error: "Activation failed" });
      /* Replicate the activation + ledger row everywhere in parallel so the
         token is consistent on every server (Server 1 included). Replication
         keys on `code` — auto-increment ids differ per server. */
      await replicateVip("PATCH", "vip_tokens", patch, "code=" + safeEq(tok.code), tokNode.name);
      const ledger = [{
        name: tok.customer || ("Device " + cleanDevice.slice(0, 10)),
        pass: "\uD83D\uDC51 " + plan.label + " (Token " + tok.code + ")",
        amount: plan.amount,
        expires: newExp.toISOString().split("T")[0]
      }];
      await replicateVip("POST", "vip_subscribers", ledger, "select=*", tokNode.name);
      await postgrestNode(tokNode, "POST", "vip_subscribers", ledger, "select=*", "return=representation").catch(function () {});
      return json(res, 200, { status: "activated", expires_at: newExp.toISOString(), plan: plan });
    }

    return json(res, 200, { status: "ok", expires_at: tok.expires_at, plan: TOKEN_PLANS[tok.days] || { label: (tok.days || 1) + " Days", amount: "" } });
  } catch (err) {
    return json(res, 500, { error: "Internal server error" });
  }
}

/* Parse one Oshakur Films /watch/<slug> page (raw HTML) into a Daddy-M-shaped
   doc: { title, dubber, category, type, poster, description, parts }. Their
   markup is plain Next.js HTML, so everything is read defensively with regexes:
   title from <h1>, poster/description from og: meta tags, genre from their
   ?category= links, dubber from interpreter links, and the external Watch /
   Download anchors (in page order) become the parts array. */
function oshakurStripTags(s) {
  return String(s || "")
    .replace(/<[a-z\/!][^>]*>/gi, " ")
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;|&#x27;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ").trim();
}

/* Release year found in a slug or title ("abominable-2019-...",
   "air-force-one-down-2024-dylan", "A Man of Reason 2022"). Feeds the TMDB
   search as a disambiguation hint so same-name titles from different eras
   resolve to the right movie. */
function yearFromSlugOrTitle(s) {
  const m = String(s || "").match(/\b(19[2-9]\d|20[0-4]\d)\b/);
  const y = m ? parseInt(m[1], 10) : 0;
  return (y >= 1920 && y <= 2049) ? y : 0;
}

/* Weekly-digest / recap posts on the source sites ("Films Zasohotse",
   "Za Weekend", "Yabaye Iki"...) are catalog noise, never real titles. The
   parsers blank their titles so no importer can file them into the DB. */
const SRC_JUNK_TITLE = /zasohotse|za week(?:nd|end)|weekly|zo kureba|yabaye iki|ukunda agasobanuye|nizindi\b|films za muri|icyumweru cya|urukurikirane rw\s*'|iyi paji/i;

/* Markdown fallback (jina relay answers in Markdown, not HTML): rebuild the
   Daddy-M-shaped doc from "Title:" headers, paragraphs, images and links. */
function srcMdDoc(md, slug, type) {
  const doc = { slug: slug, title: "", dubber: "", category: "", type: type || "Movie", poster: "", description: "", parts: [], episodes: [] };
  const t = String(md || "");
  const titleM = t.match(/^Title:\s*(.+)$/mi) || t.match(/^#\s+(.+)$/mi);
  if (titleM) {
    doc.title = titleM[1].replace(/\[(.+)\]\(.*\)/g, "$1").trim().slice(0, 200);
    if (SRC_JUNK_TITLE.test(doc.title)) doc.title = "";
    const yM = doc.title.match(/\s*\((19\d{2}|20\d{2})\)\s*$/);
    if (yM) { doc.year = parseInt(yM[1], 10); doc.title = doc.title.slice(0, yM.index).trim(); }
  }
  const imgM = t.match(/!\[[^\]]*\]\((https?:\/\/[^\s\)]+)\)/i);
  if (imgM) doc.poster = srcRealPoster(imgM[1]);
  const bodyM = t.match(/Markdown Content:\s*\n?([\s\S]*)/i);
  const body = bodyM ? bodyM[1] : t;
  const paras = body.split(/\n\s*\n/).map(p => p
    .replace(/!\[[^\]]*\]\([^\)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^\)]*\)/g, "$1")
    .replace(/[#*_>`]/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
  const descPara = paras.find(p => p.length >= 60);
  if (descPara) doc.description = descPara.slice(0, 900);
  const SOCIAL = /(^|\.)(whatsapp\.com|chat\.whatsapp\.com|t\.me|telegram\.me|youtube\.com|youtu\.be|facebook\.com|instagram\.com|x\.com|twitter\.com|tiktok\.com|googleapis\.com|apple\.com|vercel\.com|nextjs\.org|github\.com|themoviedb\.org|image\.tmdb\.org|imdb\.com|oshakurfilms\.com|agasobanuyenow\.com)$/i;
  const seen = new Set();
  const linkRe = /\[([^\]]{0,40})\]\((https?:\/\/[^\s\)]+)\)/gi;
  let lm2;
  while ((lm2 = linkRe.exec(body))) {
    const href = cleanSrcUrl(lm2[2]);
    const host = (href.match(/https?:\/\/([^\/?#"']+)/i) || [])[1] || "";
    if (!host) continue;
    if (SOCIAL.test(host)) {
      /* The source site's own watch pages ARE the real play links in a
         Markdown dump \u2014 only its nav/category chrome is junk. */
      const isSrcPage = /\/(watch|dl|download|episode)s?\//i.test(href) || /\.(mp4|mkv|mov|webm|avi|m4v)(\?|$)/i.test(href);
      if (!isSrcPage) continue;
    }
    const text2 = String(lm2[1] || "").toLowerCase().trim();
    if (seen.has(href)) continue;
    if (/watch|play|stream/.test(text2) || /\.(mp4|mkv|mov|webm|avi|m4v)(\?|$)/i.test(href)) { doc.parts.push({ streamingLink: href, downloadLink: href }); seen.add(href); }
    else if (/download|\bdl\b/.test(text2)) { doc.parts.push({ streamingLink: "", downloadLink: href }); seen.add(href); }
    if (doc.parts.length >= 6) break;
  }
  return doc;
}

/* Oshakur embeds a schema.org ld+json block with a Movie/TVEpisode entry per
   /watch page — the most reliable source for the full (untruncated)
   description, the real genre and the YouTube trailer (og:description is cut
   at ~160 chars, and their genre nav lists EVERY genre on every page). */
function oshakurLdEntry(html) {
  const out = {};
  const re = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    let data;
    try { data = JSON.parse(m[1]); } catch (e) { continue; }
    const graph = Array.isArray(data && data["@graph"]) ? data["@graph"] : [data];
    for (const entry of graph) {
      if (!entry || typeof entry !== "object") continue;
      const type = String(entry["@type"] || "");
      if (!/^(Movie|TVSeries|TVEpisode)$/.test(type)) continue;
      if (!out.description && String(entry.description || "").length >= 40) out.description = String(entry.description);
      if (!out.genre && entry.genre) out.genre = String(Array.isArray(entry.genre) ? entry.genre[0] : entry.genre);
      const tr = (entry.trailer && (entry.trailer.embedUrl || entry.trailer.contentUrl)) || "";
      const key = String(tr).match(/(?:embed\/|watch\?v=|shorts\/)([A-Za-z0-9_-]{6,})/);
      if (!out.trailer && key) out.trailer = "https://www.youtube.com/watch?v=" + key[1];
      if (/^TV/.test(type)) out.season = true;
    }
  }
  return out;
}

/* Uploader-account names on the source site ("OSHAkur7") are not
   interpreters — a row credited to them has no real dubber. */
const SRC_UPLOADER_DUBBER = /^(?:oshakur\d*|admin|camaflix|daddy\s?m)$/i;

function oshakurParsePage(html, slug) {
  /* Markdown-only response (jina free tier): parse the fallback doc, add the
     year hint from the slug, and return early. */
  if (!/<h1/i.test(html)) {
    const mdDoc = srcMdDoc(html, slug, "Movie");
    mdDoc.year = yearFromSlugOrTitle(slug) || yearFromSlugOrTitle(mdDoc.title);
    return mdDoc;
  }
  const doc = { slug: slug, title: "", dubber: "", category: "", type: "Movie", poster: "", description: "", parts: [] };
  doc.year = yearFromSlugOrTitle(slug) || yearFromSlugOrTitle(doc.title);
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  doc.title = oshakurStripTags(h1 ? h1[1] : "").slice(0, 200);
  if (SRC_JUNK_TITLE.test(doc.title)) doc.title = "";
  const ogImg = html.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  if (ogImg) doc.poster = srcRealPoster(ogImg[1]);
  const ld = oshakurLdEntry(html);
  /* Full description from their ld+json first (og:description is cut with an
     ellipsis), the raw og tag only as a fallback. */
  if (ld.description) doc.description = ld.description.replace(/\s+/g, " ").trim().slice(0, 900);
  if (!doc.description) {
    const ogDesc = html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)
      || html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i);
    if (ogDesc) doc.description = ogDesc[1].replace(/\s+/g, " ").trim().slice(0, 900);
  }
  if (ld.trailer) doc.trailer = ld.trailer;
  /* The title's real genre is the red pill right after the <h1> (and their
     ld+json genre). Scanning category= links over the WHOLE page grabs the
     site-wide genre nav (every genre on every page) instead. */
  const headSeg = html.slice(h1 ? h1.index : 0, (h1 ? h1.index : 0) + 5000);
  const pillM = headSeg.match(/<span class="rounded bg-red-700[^"]*">([^<]+)</i)
    || headSeg.match(/href=["'][^"']*category=([A-Za-z]+)[^"']*["']/i);
  if (pillM) doc.category = oshakurStripTags(pillM[1]).toUpperCase().slice(0, 40);
  else if (ld.genre) doc.category = ld.genre.toUpperCase().slice(0, 40);
  let dub = "";
  let sawDubberAnchor = false;
  /* The row's interpreter is the first dubber link AFTER the <h1> (its
     header pill). Site-wide lists ("more from Skov" sidebars, the dubbers
     nav) also carry /abasobanuzi/ links but appear much later — the old
     whole-document scan credited rows with the wrong interpreter. */
  if (h1) {
    const afterH1 = html.slice(h1.index + h1[0].length, h1.index + h1[0].length + 12000);
    const dm2 = afterH1.match(/<a[^>]+href=["'][^"']*(?:abasobanuzi|umusobanuzi|dubber|translator)[^"']*["'][^>]*>([\s\S]*?)<\/a>/i);
    if (dm2) {
      sawDubberAnchor = true;
      const t2 = oshakurStripTags(dm2[1]);
      /* Uploader-account credits (OSHAkur7) mean the row has no interpreter —
         leave it empty instead of stealing a sidebar name. */
      if (t2 && t2.length <= 60 && !SRC_UPLOADER_DUBBER.test(t2) && t2.toLowerCase() !== doc.title.toLowerCase()) dub = t2;
    }
  }
  if (!dub && !sawDubberAnchor) {
    const dubRe = /<a[^>]+href=["'][^"']*(?:abasobanuzi|umusobanuzi|dubber|translator)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
    let dm;
    while ((dm = dubRe.exec(html))) {
      const t = oshakurStripTags(dm[1]);
      if (t && t.length <= 60 && !SRC_UPLOADER_DUBBER.test(t) && t.toLowerCase() !== doc.title.toLowerCase()) { dub = t; break; }
    }
  }
  if (!dub && !sawDubberAnchor) {
    const sp = html.match(/<(?:span|div|p)[^>]*class=["'][^"']*dubber[^"']*["'][^>]*>([\s\S]*?)<\/(?:span|div|p)>/i);
    if (sp) dub = oshakurStripTags(sp[1]).slice(0, 60);
  }
  doc.dubber = dub;
  /* Season verdict: ld+json TVEpisode/TVSeries or a season slug (Episode-
     labeled parts are checked after the parts loop below). The generic
     "Season" text match is gone — every page carries a Season badge in its
     chrome, which used to type EVERY Oshakur title as a season. */
  if (ld.season || /-s\d{1,2}-/.test(slug)) doc.type = "Season";
  /* NOTE: google.com is NOT in this suffix list on purpose \u2014 Drive links
     (drive.google.com / docs.google.com) are the main video hosts. Plain
     Google pages are excluded by exact host below instead. */
  const SOCIAL = /(^|\.)(whatsapp\.com|chat\.whatsapp\.com|t\.me|telegram\.me|youtube\.com|youtu\.be|facebook\.com|instagram\.com|x\.com|twitter\.com|tiktok\.com|googleapis\.com|apple\.com|vercel\.com|nextjs\.org|github\.com|themoviedb\.org|image\.tmdb\.org|imdb\.com|oshakurfilms\.com)$/i;
  const watches = [];
  const downloads = [];
  const seen = new Set();
  const aRe = /<a[^>]+href=["'](https?:\/\/[^"'\s]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let am;
  while ((am = aRe.exec(html))) {
    const href = am[1];
    const host = (href.match(/https?:\/\/([^\/?#"'']+)/i) || [])[1] || "";
    if (!host || SOCIAL.test(host)) continue;
    /* Block bare Google pages (search/share/play badges) but keep Drive. */
    if (/^(?:(?:www|play|accounts|mail|news|maps|sites)\.)?google\.com$/i.test(host)) continue;
    const text = oshakurStripTags(am[2]).toLowerCase();
    if (!text || text.length > 40 || seen.has(href)) continue;
    if (/watch|play|stream/.test(text)) { watches.push(href); seen.add(href); }
    else if (/download|\bdl\b/.test(text)) { downloads.push(href); seen.add(href); }
  }
  if (!watches.length && !downloads.length) {
    /* Fallback: Watch/Download may be <button data-href=...> rather than
       anchors — scan raw link attributes for external URLs as a last resort. */
    const fbRe = /(?:href|data-(?:href|url|link))=["'](https?:\/\/[^"'\s]+)["']/gi;
    let fm;
    while ((fm = fbRe.exec(html))) {
      const href = fm[1];
      const host = (href.match(/https?:\/\/([^\/?#"'']+)/i) || [])[1] || "";
      if (!host || SOCIAL.test(host) || seen.has(href)) continue;
      if (/\.(png|jpe?g|webp|gif|svg|ico|css|js|woff2?)(\?|$)/i.test(href)) continue;
      watches.push(href); seen.add(href);
      if (watches.length >= 6) break;
    }
  }
  /* Season pages list every entry as "Episode N" + Watch + Download. Capture
     those labels (between the Watch/Download heading and Summary) in order so
     episodes keep their real numbers, and treat a multi-episode page as a
     Season even when the slug does not say "season" (e.g. /watch/griselda). */
  /* Episode/part labels live on .episode-label spans inside the episode list
     (a hidden React shell), in document order — one per part. No such spans
     means the page has no real episode list: leave labels empty rather than
     sweep up "Episode 6 added" badges from recommendation cards. */
  const labels = [];
  const lRe = /class="episode-label[^"]*">([^<]+)</gi;
  let lm;
  while ((lm = lRe.exec(html))) {
    const t = oshakurStripTags(lm[1]);
    if (t) labels.push(t);
  }
  const n = Math.max(watches.length, downloads.length);
  const episodeLabels = labels.filter(l => /^episode/i.test(l)).length;
  if (episodeLabels >= 2 && n >= 2) doc.type = "Season";
  for (let i = 0; i < n; i++) {
    const part = { streamingLink: watches[i] || downloads[i] || "", downloadLink: downloads[i] || watches[i] || "" };
    if (labels[i]) part.label = labels[i];
    doc.parts.push(part);
  }
  return mergeMdDoc(doc, srcMdDoc(html, slug, "Movie"));
}

/* Some source sites expose a generic site-wide cover (Agasobanuye Now's
   agasobanuye-cover.png) as og:image on every page — that is branding, not
   the title's poster, so reject it and let the TMDB poster fill the row. */
function srcRealPoster(raw) {
  const u = cleanSrcUrl(raw);
  if (!u) return "";
  if (/(?:agasobanuye|oshakur|daddym?)[-_]?(?:cover|logo|placeholder)\.(?:png|jpe?g|webp|gif)(?:$|[?#])/i.test(u)) return "";
  /* Site branding + low-quality thumbnails the audit already flags as junk
     (Google image thumbs, uploader dashboards, cloudinary temps) — reject so
     the TMDB poster fills the row instead. */
  if (/encrypted-tbn\d*\.gstatic\.com|dashboard\.oshakurfilms\.com|oshakurfilms\.com\/(?:icon|images\/logo)|res\.cloudinary\.com/i.test(u)) return "";
  return u;
}

/* Merge a Markdown-parsed doc into the HTML-parsed one: any field the strict
   HTML parser could not read (og tags hidden behind a bot wall) is filled
   from the Markdown fallback so imports never publish empty titles. */
function mergeMdDoc(doc, md) {
  if (!md) return doc;
  ["title", "dubber", "category", "poster", "description", "year"].forEach(k => {
    if (!String(doc[k] || "").trim() && String(md[k] || "").trim()) doc[k] = md[k];
  });
  if ((!doc.parts || !doc.parts.length) && md.parts && md.parts.length) doc.parts = md.parts;
  if ((!doc.episodes || !doc.episodes.length) && md.episodes && md.episodes.length) doc.episodes = md.episodes;
  return doc;
}

/* ===== Agasobanuye Now (agasobanuyenow.com) helpers. Their sitemaps list
   every title with the type in the path (/movies/<slug> vs /tv/<slug>) and
   the dubber encoded in the slug ("titanic-by-rocky"). Video links live one
   hop deeper: movie streams on /embed/movie/<slug> (an ArtPlayer page with a
   url: "https://media.agasobanuyenow.com/<Title>.mp4" config) and episode
   streams/downloads directly in each /watch/tv/<slug>/<s>/<e> page HTML. */
function agasnowDecode(s) {
  return String(s || "")
    .replace(/&apos;|&#0?39;|&#x27;/g, "'")
    .replace(/&quot;/g, '"').replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .trim();
}

/* "johnny-english-3:-strikes-again-by-junior-giti" -> title + dubber guess.
   The dubber sits AFTER the LAST "-by-" (titles like "stand-by-me" keep
   their inner "-by-", the dubber tail is always last). */
function agasnowSlugParts(slug) {
  const s = agasnowDecode(slug).toLowerCase().replace(/^agasobanuye-/, "").replace(/^movie-/, "");
  const i = s.lastIndexOf("-by-");
  if (i > 0) {
    return { title: s.slice(0, i).replace(/-+/g, " ").trim(), dubber: s.slice(i + 4).replace(/-+/g, " ").trim() };
  }
  return { title: s.replace(/-+/g, " ").trim(), dubber: "" };
}

/* Parse a detail page (/movies/<slug> or /tv/<slug>) into a Daddy-M-shaped
   doc. Movies additionally get one part (stream + download) filled by the
   caller; TV docs carry an episodes array of [season, ep] pairs instead. */
/* Episode links: /watch/tv/<slug>/<season>/<ep> (deduped, in order). The
   scan runs on raw text, so it works identically on HTML and on the Markdown
   dump the jina relay returns. */
function agasnowEpisodesFromText(text, slug) {
  const esc = String(slug).replace(/[.*+?^${}()[\]\\]/g, "\\$&");
  const re = new RegExp("/watch/tv/" + esc + "/(\\d{1,2})/(\\d{1,3})", "gi");
  const seen = new Set();
  const eps = [];
  let em;
  while ((em = re.exec(text))) {
    const key = em[1] + "-" + em[2];
    if (seen.has(key)) continue;
    seen.add(key);
    eps.push([parseInt(em[1], 10) || 1, parseInt(em[2], 10) || 0]);
  }
  eps.sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
  return eps;
}

function agasnowParseDetail(html, slug, type) {
  /* Markdown-only response (jina free tier): fall back to the Markdown
     parser and keep the TV episode scan (it works on plain text). */
  if (!/<h1/i.test(html)) {
    const mdDoc = srcMdDoc(html, slug, type === "tv" ? "Season" : "Movie");
    mdDoc.year = yearFromSlugOrTitle(slug) || yearFromSlugOrTitle(mdDoc.title);
    if (type === "tv") mdDoc.episodes = agasnowEpisodesFromText(html, slug);
    return mdDoc;
  }
  const doc = { slug: slug, type: type === "tv" ? "Season" : "Movie", title: "", dubber: "", poster: "", description: "", parts: [], episodes: [] };
  doc.year = yearFromSlugOrTitle(slug) || yearFromSlugOrTitle(doc.title);
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  let title = oshakurStripTags(h1 ? h1[1] : "");
  title = title.replace(/\s*\((?:19|20)\d{2}\)\s*/g, " ").replace(/\s*Agasobanuye\s+by\s+[\s\S]*$/i, " ").replace(/\s*[-|]\s*Agasobanuye Now\s*$/i, " ").replace(/\s+/g, " ").trim();
  const guess = agasnowSlugParts(slug);
  doc.title = title || (guess.title.charAt(0).toUpperCase() + guess.title.slice(1));
  if (SRC_JUNK_TITLE.test(doc.title)) doc.title = "";
  doc.dubber = guess.dubber ? guess.dubber.replace(/\b\w/g, c => c.toUpperCase()) : "";
  const ogImg = html.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  if (ogImg) doc.poster = srcRealPoster(ogImg[1]);
  const ogDesc = html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i);
  if (ogDesc) doc.description = oshakurStripTags(ogDesc[1]).slice(0, 900);
  if (type === "tv") doc.episodes = agasnowEpisodesFromText(html, slug);
  return mergeMdDoc(doc, srcMdDoc(html, slug, type === "tv" ? "Season" : "Movie"));
}

/* The ArtPlayer embed page carries the real stream in  url: "..."  with
   escaped slashes (https:\/\/media...). Unescape and return it. */
function agasnowEmbedStream(embedHtml) {
  const m = embedHtml.match(/url:\s*["']([^"']+)["']/i);
  if (!m) return "";
  return m[1].replace(/\\\//g, "/").trim();
}

/* Server 2 watch page (/watch/server/2): its player script carries
   const downloadId = "...mp4"  — a direct file our own player can stream.
   Non-mp4 ids (wixmp urlset) need manifests we cannot repackage, so they
   are skipped and the title keeps Server 1 only. */
function agasnowServer2(html) {
  const s = String(html || "");
  const m = s.match(/const\s+downloadId\s*=\s*"([^"]+)"/i);
  if (m) {
    const u = m[1].replace(/\\\//g, "/").trim();
    if (/\.mp4([?#]|$)/i.test(u)) return u;
  }
  /* Server 2's dominant shape: a third-party embed host (abyssplayer.com)
     rendered inside .player-container. Those hosts ship no X-Frame-Options,
     so the iframe URL plays directly in our page player. */
  const ifr = s.match(/<div class="player-container">\s*<iframe[^>]*src="(https?:\/\/[^"\s]+)"/i)
    || s.match(/<iframe[^>]*class="[^"]*player[^"]*"[^>]*src="(https?:\/\/[^"\s]+)"/i)
    || s.match(/<iframe[^>]*src="(https?:\/\/[^"\s]+)"[^>]*>\s*<\/iframe>\s*<\/div>\s*<div[^>]*class="[^"]*player-actions/i);
  if (ifr && !/agasobanuyenow\.com\/(?:movies|movie|tv|series)\//i.test(ifr[1])) return ifr[1].replace(/&amp;/g, "&").trim();
  return "";
}

/* VIP watch page (/watch/server/vip):  const vipRef = "<opaque ref>"  is the
   per-title key their player sends to /api/vip/get_stream.php. Their token
   gate stays theirs — we store the ref and resolve the m3u8 at play time
   through /api/watch?vip=1 (their links expire after ~4h). */
function agasnowVipRef(html) {
  const m = String(html || "").match(/const\s+vipRef\s*=\s*"([^"]+)"/i);
  return m ? m[1].trim() : "";
}

function agasnowPickLinks(html) {
  const urls = [];
  const re = /https?:\\?\/\\?\/[^"'\s<>\\]+\.mp4[^"'\s<>\\]*/gi;
  let m;
  while ((m = re.exec(html))) urls.push(m[0].replace(/\\\//g, "/").replace(/&amp;/g, "&"));
  const stream = urls.find(u => u.indexOf("/download/") === -1) || "";
  const download = urls.find(u => u.indexOf("/download/") !== -1) || "";
  return { stream: stream, download: download };
}

/* ===== New source fetchers (KinyaFilms, Agasobanuye Live, Agasobanuye
   Films, NCD TV) — shared helpers. Every parser emits the same Daddy-M-shaped
   doc the importers feed into daddyBuildPayload, where live TMDB enrichment
   happens at import time. HTML pages go through fetchSourceHtml so 403 bot
   walls fall back through the relay chain. ===== */

const KINYA_REST = "https://hunhqcyiabjnxbwpjlma.supabase.co/rest/v1";
/* KinyaFilms rotates their anon key occasionally — the previously hard-coded
   one started answering 401 "Invalid API key" ("KinyaFilms catalog request
   failed (401)"). The working key is seeded below and AUTO-REFRESHED from
   their public Next.js bundle on any 401, so the next rotation self-heals
   instead of breaking the KinyaFilms connector again. */
const KINYA_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh1bmhxY3lpYWJqbnhid3BqbG1hIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTU2OTIzMjYsImV4cCI6MjA3MTI2ODMyNn0._4YFn5NsZrzjQ2kS1b4lcchaTBmOHemid-l4JoE3d7E";
let _kinyaKey = KINYA_KEY;
const KINYA_KEY_RE = /eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh1bmhxY3lpYWJqbnhid3BqbG1hIiwicm9sZSI6ImFub24i[\w-]*\.[\w-]+/;

async function kinyaRefreshKey() {
  try {
    const hp = { "User-Agent": SOURCE_BROWSER_HEADERS["User-Agent"], Accept: "text/html" };
    const r = await fetch("https://kinyafilms.com/", { headers: hp, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return null;
    const html = await r.text();
    /* The anon key lives in one of their public _next chunks. */
    const chunks = Array.from(new Set((html.match(/\/_next\/static\/chunks\/[A-Za-z0-9._-]+\.js/g) || []))).slice(0, 25);
    for (const c of chunks) {
      const jr = await fetch("https://kinyafilms.com" + c, { headers: { "User-Agent": hp["User-Agent"] }, signal: AbortSignal.timeout(15000) });
      if (!jr.ok) continue;
      const m = (await jr.text()).match(KINYA_KEY_RE);
      if (m && m[0] && m[0] !== _kinyaKey) { _kinyaKey = m[0]; return _kinyaKey; }
    }
  } catch (eKi) { /* unreachable - fall back to the seeded key */ }
  return null;
}

async function kinyaFetch(path) {
  const attempt = (key) => fetch(KINYA_REST + path, {
    headers: { "apikey": key, "Authorization": "Bearer " + key },
    signal: AbortSignal.timeout(15000)
  });
  let r = await attempt(_kinyaKey);
  if (r.status === 401) {
    const fresh = await kinyaRefreshKey();
    if (fresh) r = await attempt(_kinyaKey);
  }
  return r;
}

/* KinyaFilms stores Bunny Stream player links on player.mediadelivery.net;
   the iframe.mediadelivery.net/embed form is the one that loads (200) and
   carries no x-frame-options / frame-ancestors, so it plays in our iframe. */
function kinyaNormalizeVideoUrl(u) {
  const url = cleanSrcUrl(u);
  const m = url.match(/mediadelivery\.net\/(?:play|embed)\/(\d+)\/([A-Za-z0-9-]+)/i);
  if (m) return "https://iframe.mediadelivery.net/embed/" + m[1] + "/" + m[2];
  return url;
}

function kinyaDocFromRow(row) {
  const doc = {
    slug: "kinyafilms-" + (row && row.id),
    _kinyaId: row && row.id,
    title: String((row && row.title) || "").replace(/\s+/g, " ").trim().slice(0, 200),
    dubber: String((row && row.umusobanuzi) || "").trim().slice(0, 60),
    category: String((row && row.genre) || "").trim(),
    type: (row && row.type) === "Series" ? "Season" : "Movie",
    poster: srcRealPoster(String((row && row.posterImageUrl) || "")),
    description: String((row && row.description) || "").replace(/\s+/g, " ").trim().slice(0, 900),
    year: parseInt(row && row.year, 10) || 0,
    parts: [],
    episodes: []
  };
  if (SRC_JUNK_TITLE.test(doc.title)) doc.title = "";
  const stream = kinyaNormalizeVideoUrl(row && row.video_url);
  const dl = cleanSrcUrl((row && row.download_link) || "");
  if (stream) doc.parts.push({ streamingLink: stream, downloadLink: dl || stream });
  else if (dl) doc.parts.push({ streamingLink: "", downloadLink: dl });
  return doc;
}

/* Scan href/src URLs in a source detail page into doc.parts + doc.trailer.
   Direct video files and Drive links stream; file-locker hosts download;
   YouTube becomes the trailer. The source site's own pages are ignored. */
function srcScanLinks(html, doc, srcHost) {
  const SOCIAL = /(^|\.)(whatsapp\.com|chat\.whatsapp\.com|t\.me|telegram\.me|facebook\.com|instagram\.com|x\.com|twitter\.com|tiktok\.com|vercel\.com|github\.com|themoviedb\.org|image\.tmdb\.org|imdb\.com)$/i;
  const VIDEO_FILE = /\.(mp4|mkv|mov|webm|avi|m4v|m3u8)(\?|$)/i;
  const LOCKER = /(mediafire\.com|mega\.nz|mega\.io|dropbox\.com|terabox|sendspace|pixeldrain|gofile|krakenfiles|4shared)/i;
  const ownRe = srcHost ? new RegExp("(^|\\.)" + srcHost.replace(/\./g, "\\.") + "$", "i") : null;
  const seen = new Set();
  const urlRe = /(?:href|src)=['"](https?:\/\/[^"'\s]+)['"]/gi;
  let m;
  while ((m = urlRe.exec(html))) {
    const href = cleanSrcUrl(m[1]);
    if (seen.has(href)) continue;
    const host = (href.match(/https?:\/\/([^\/?#"']+)/i) || [])[1] || "";
    if (!host) continue;
    seen.add(href);
    if (/(^|\.)youtube\.com$/i.test(host) || /(^|\.)youtu\.be$/i.test(host)) {
      if (!doc.trailer) doc.trailer = href;
      continue;
    }
    if (SOCIAL.test(host) || (ownRe && ownRe.test(host))) continue;
    /* File-locker pages download-only, even when the URL ends in .mp4. */
    if (LOCKER.test(href)) doc.parts.push({ streamingLink: "", downloadLink: href });
    else if (VIDEO_FILE.test(href)) doc.parts.push({ streamingLink: href, downloadLink: href });
    else if (/(drive|docs)\.google\.com/i.test(href)) doc.parts.push({ streamingLink: href, downloadLink: href });
    if (doc.parts.length >= 8) break;
  }
}

function srcPageDescription(html) {
  const og = html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:description["']/i)
    || html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i);
  if (og) return og[1].replace(/\s+/g, " ").trim().slice(0, 900);
  const body = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ");
  const paras = body.replace(/<[^>]+>/g, "\n").split(/\n+/).map(s => oshakurStripTags(s)).filter(p => p.length >= 60);
  return paras.length ? paras[0].slice(0, 900) : "";
}

function srcPageDubber(html, title) {
  const dubRe = /<a[^>]+href=["'][^"']*(?:abasobanuzi|umusobanuzi|dubber|interpreter)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
  let dm;
  while ((dm = dubRe.exec(html))) {
    const t = oshakurStripTags(dm[1]);
    if (t && t.length <= 60 && t.toLowerCase() !== String(title || "").toLowerCase()) return t;
  }
  const sp = html.match(/<(?:span|div|p)[^>]*class=["'][^"']*(?:dubber|umusobanuzi)[^"']*["'][^>]*>([\s\S]*?)<\/(?:span|div|p)>/i);
  return sp ? oshakurStripTags(sp[1]).slice(0, 60) : "";
}

/* Generic source detail page (agasobanuyefilms.com/watch/<id>/,
   ncdtv.net/title/<slug>): title from <h1>, poster/description from og meta,
   dubber from interpreter links, video/download/trailer links scanned. */
function srcPageDoc(html, slug, type, srcHost) {
  if (!/<h1/i.test(html)) {
    /* Relay answered in Markdown (jina free tier) — reuse the shared
       Markdown doc builder, which scans the same link shapes. */
    const md = srcMdDoc(html, slug, type || "Movie");
    md.year = md.year || yearFromSlugOrTitle(slug);
    return md;
  }
  const doc = { slug: slug, title: "", dubber: "", category: "", type: type || "Movie", poster: "", description: "", parts: [], trailer: "" };
  doc.year = yearFromSlugOrTitle(slug);
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  doc.title = oshakurStripTags(h1 ? h1[1] : "").slice(0, 200);
  if (SRC_JUNK_TITLE.test(doc.title)) doc.title = "";
  const ogImg = html.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  if (ogImg) doc.poster = srcRealPoster(ogImg[1]);
  doc.description = srcPageDescription(html);
  doc.dubber = srcPageDubber(html, doc.title);
  if (/>\s*Season\s*\d+/i.test(html) || /-s\d{1,2}(-|$)/.test(slug) || /\bS\d{1,2}\b/.test(doc.title)) doc.type = "Season";
  srcScanLinks(html, doc, srcHost);
  return doc;
}

/* Agasobanuye Live WordPress post (content.rendered HTML) -> doc. */
function agasliveParsePost(post) {
  const doc = { slug: "agaslive-" + (post && post.id), title: "", dubber: "", category: "", type: "Movie", poster: "", description: "", parts: [], trailer: "" };
  doc.title = oshakurStripTags((post && post.title && post.title.rendered) || "").slice(0, 200);
  if (SRC_JUNK_TITLE.test(doc.title)) doc.title = "";
  if (/\bS\d{1,2}\b/i.test(doc.title) || /season/i.test(doc.title)) doc.type = "Season";
  doc.year = yearFromSlugOrTitle(String((post && post.link) || "")) || yearFromSlugOrTitle(doc.title);
  const content = String((post && post.content && post.content.rendered) || "");
  const imgM = content.match(/<img[^>]+src=["']([^"']+)["']/i);
  if (imgM) doc.poster = srcRealPoster(imgM[1]);
  doc.description = srcPageDescription(content);
  doc.dubber = srcPageDubber(content, doc.title);
  srcScanLinks(content, doc, "agasobanuyelive.com");
  return doc;
}

/* Fetching source pages from a serverless function: some source sites
   (Cloudflare / BunnyCDN bot protection) block datacenter IPs, so the exact
   same fetch that works from a browser or the dev sandbox returns a challenge
   page (or 403) from the rendering platform. Strategy (fetchSourceHtml v2): try a
   browser-looking direct fetch first, then walk a chain of read-only relays
   until one returns real content. Every response is validated (must look like
   HTML/XML and must not be a bot-challenge page) and successful fetches are
   memoized for 2 minutes so one request flow never refetches the same URL. */
const SOURCE_BROWSER_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9"
};

const SOURCE_HTML_MEMO = new Map(); // url -> { at, html }
const SOURCE_HTML_TTL = 120000;    // 2 minutes

function sourceHtmlLooksReal(t) {
  if (!t || t.length < 200) return false;
  if (/<html|<!doctype|<loc>|<urlset|<sitemapindex|<rss|<body/i.test(t)) return true;
  if (/^<\?xml/i.test(t.trim())) return true;
  /* r.jina.ai's free tier now ignores the HTML format header and answers with
     plain Markdown. A link dump or a "Title:" header is still real page
     content — consumers have Markdown fallbacks — so accept it here instead of
     discarding the only relay that gets past Cloudflare. */
  if (/^Title:/m.test(t) && /\]\(https?:\/\//.test(t)) return true;
  return false;
}

/* Whitespace inside a captured URL (line wrapping in some relays) breaks every
   downstream regex — strip it as soon as a URL is captured. */
function cleanSrcUrl(s) {
  return String(s || "").replace(/\s+/g, "");
}

function sourceHtmlIsChallenge(t) {
  if (!t) return true;
  const head = t.slice(0, 4000);
  const marker = /just a moment|enable javascript and cookies|attention required|checking your browser|cf-browser-verification|_Incapsula_Resource|verify you are a human/i.test(head);
  return marker && !/<loc>|<urlset|<sitemapindex/i.test(t) && t.length < 60000;
}

function sourceHtmlMemoGet(url) {
  const hit = SOURCE_HTML_MEMO.get(url);
  if (hit && Date.now() - hit.at < SOURCE_HTML_TTL && hit.html) return hit.html;
  if (hit) SOURCE_HTML_MEMO.delete(url);
  return "";
}

function sourceHtmlMemoSet(url, html) {
  if (SOURCE_HTML_MEMO.size > 300) SOURCE_HTML_MEMO.clear();
  SOURCE_HTML_MEMO.set(url, { at: Date.now(), html: html });
}

/* Extract source-site sitemap slugs from ANY relay format: well-formed XML
   <loc> entries first, then a raw URL scan that also picks up jina's Markdown
   link dumps (only that relay survives some bot walls, and it never emits
   <loc>). Every captured URL is whitespace-cleaned before parsing. */
function extractSitemapUrls(text, pathRe) {
  const found = [];
  const seen = new Set();
  const push = (u) => {
    const url = cleanSrcUrl(u);
    const m = url.match(pathRe);
    if (m && m[1] && !seen.has(m[1])) {
      seen.add(m[1]);
      found.push(m[1]);
    }
  };
  const locRe = /<loc>\s*([\s\S]*?)\s*<\/loc>/gi;
  let lm;
  while ((lm = locRe.exec(text))) push(lm[1]);
  if (!found.length) {
    const urlRe = /https?:\/\/[^\s\)\]"'<>]+/gi;
    let um;
    while ((um = urlRe.exec(text))) push(um[0]);
  }
  return found;
}

const SOURCE_RELAYS = [
  { name: "direct", build: (u) => u, headers: () => SOURCE_BROWSER_HEADERS, timeout: 8000 },
  { name: "allorigins", build: (u) => "https://api.allorigins.win/raw?url=" + encodeURIComponent(u), headers: () => ({ ...SOURCE_BROWSER_HEADERS, "Accept": "*/*" }), timeout: 20000 },
  { name: "corsproxy", build: (u) => "https://corsproxy.io/?url=" + encodeURIComponent(u), headers: () => ({ ...SOURCE_BROWSER_HEADERS, "Accept": "*/*" }), timeout: 20000 },
  { name: "codetabs", build: (u) => "https://api.codetabs.com/v1/proxy?quest=" + encodeURIComponent(u), headers: () => ({ ...SOURCE_BROWSER_HEADERS, "Accept": "*/*" }), timeout: 20000 },
  { name: "jina", build: (u) => "https://r.jina.ai/" + u, headers: () => ({ ...SOURCE_BROWSER_HEADERS, "X-Return-Format": "html" }), timeout: 25000 }
];

function sourceHtmlSleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

async function fetchSourceHtml(url) {
  const memo = sourceHtmlMemoGet(url);
  if (memo) return memo;
  for (const relay of SOURCE_RELAYS) {
    /* Transient failures (network blip, 429, 5xx) get one backoff retry on
       the same relay before falling through to the next one. A real page
       that is still a bot-challenge breaks out to the next relay at once. */
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await fetch(relay.build(url), { headers: relay.headers(), redirect: "follow", signal: AbortSignal.timeout(relay.timeout) });
        if (r.status === 429 || r.status >= 500) {
          if (attempt === 0) { await sourceHtmlSleep(700); continue; }
          break;
        }
        if (!r.ok) break;
        const t = await r.text();
        if (sourceHtmlLooksReal(t) && !sourceHtmlIsChallenge(t)) {
          sourceHtmlMemoSet(url, t);
          return t;
        }
        break;
      } catch (eRelay) {
        if (attempt === 0) { await sourceHtmlSleep(500); continue; }
        break;
      }
    }
  }
  return "";
}

module.exports = async (req, res) => {
  if (require("../shield").blocked(req)) { res.statusCode = 403; res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.end("Forbidden"); return; }

  // Weekly TMDB poster refresh (see lib/refresh-posters.js). Reached directly
  // at /api/refresh-posters via the Cloudflare cron bridge
  // (scripts/patch-worker-cron.mjs), or as
  // /api/admin?action=refresh_posters. Accepts the CRON_SECRET Bearer token or
  // the Owner Portal's x-admin-pin header, on GET or POST.
  // action=convert_posters triggers the same handler's bulk AVIF sweep.
  const u = new URL(req.url || "/", "http://localhost");
  if (u.pathname === "/api/refresh-posters" || (u.pathname === "/api/admin" && (u.searchParams.get("action") === "refresh_posters" || u.searchParams.get("action") === "convert_posters"))) {
    if (u.searchParams.get("action") === "convert_posters") req.headers["x-convert-posters"] = "1";
    return handleRefreshPosters(req, res);
  }

  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });
  if (!SERVICE_KEY) return json(res, 500, { error: "SUPABASE_SERVICE_ROLE_KEY is not configured in environment variables." });

  const body = req.body || {};

  if (body.scope === "vip") return vipScope(res, body);

  if (!ADMIN_PIN) return json(res, 500, { error: "ADMIN_PIN is not configured in environment variables." });
  if (!verifyPin(req.headers["x-admin-pin"], ADMIN_PIN)) return json(res, 401, { error: "Invalid admin PIN" });

  const { action, table, payload, match, select, order, limit } = body;

  /* vip_tokens rows are stamped with the owner secret server-side (from the
     VIP_OWNER_KEY / OWNER_KEY deployment env). The portal never ships the secret. */
  const VIP_OWNER_KEY_ENV = process.env.VIP_OWNER_KEY || process.env.OWNER_KEY || "";
  if (table === "vip_tokens" && VIP_OWNER_KEY_ENV) {
    if (Array.isArray(payload)) payload.forEach(function (p) { if (p && typeof p === "object") p.owner_key = VIP_OWNER_KEY_ENV; });
    else if (payload && typeof payload === "object") payload.owner_key = VIP_OWNER_KEY_ENV;
  }

  if (action === "verify") return json(res, 200, { ok: true });

  /* OWNER PORTAL LIVE BAR: one tiny request for the whole dashboard — exact
     row counts (PostgREST count=exact probes, zero rows transferred) plus the
     newest catalog titles. Replaces the old 20,000-row paginated read that
     timed out whenever Supabase was cold and left the live bar empty. */
  if (action === "metrics") {
    async function quickCount(table) {
      for (const node of adminReadNodes(table)) {
        try {
          return await countRows(node, table);
        } catch (eC) {}
      }
      return -1;
    }
    const [movies, series, dubbers, vip, recent] = await Promise.all([
      quickCount("movies"),
      quickCount("series"),
      quickCount("dubbers"),
      quickCount("vip_tokens"),
      postgrest("GET", "movies", null, "select=id,title,created_at&order=created_at.desc&limit=8")
    ]);
    const recentRows = (recent && Array.isArray(recent.data)) ? recent.data : [];
    return json(res, 200, { data: { movies: movies, series: series, dubbers: dubbers, vip_tokens: vip, recent: recentRows } });
  }

  if (action === "audit") {
    /* CATALOG AUDIT ENGINE - the mandatory proofcheck pass for EVERY source
       before anything reaches Supabase. Source-agnostic: works for Daddy M,
       Oshakur, Agasobanuye Now/Live/Films, KinyaFilms, NCD TV and manual
       rows alike. One pass applies: news/promo rejection, movie/series
       reclassification + episode parenting, dubber standardization, title
       typo fixes, Erotic 18+ tagging, and split-part (a/b/c/d) merging.
         payload.rows          -> generic rows (rawTitle, year, genre, dubber,
                                  slug, section, videoUrl)
         payload.docs          -> source docs from any fetcher parser (the
                                  common {slug,title,dubber,category,type,
                                  year,parts,episodes} shape), normalized
                                  here via sourceDocsToRows(payload.source)
         payload.livenessResults -> proof_links verdicts (same order as the
                                  report's proofItems). "dead"/"mismatch"
                                  FALL BACK TO DELETION: the row moves to
                                  report.deadLinks instead of entering the DB.
       Read-only - returns the full audit report, nothing is written. */
    let rows = Array.isArray(payload && payload.rows) ? payload.rows : null;
    if (!rows && Array.isArray(payload && payload.docs)) {
      rows = sourceDocsToRows((payload && payload.source) || "manual", payload.docs);
    }
    if (!rows || !rows.length) return json(res, 400, { error: "Pass a non-empty payload.rows array or { source, docs }" });
    try {
      const report = auditCatalogRows(rows);
      report.proofItems = proofItemsFromReport(report, (payload && payload.proofLimit) || 200);
      if (Array.isArray(payload && payload.livenessResults)) {
        applyLivenessVerdicts(report, payload.livenessResults);
      }
      return json(res, 200, { data: report });
    } catch (eAu) {
      return json(res, 500, { error: "Audit failed: " + (eAu && eAu.message) });
    }
  }

  if (action === "daddym") {
    // Server-side proxy for Daddy M's public Sanity CMS. Their API CDN only
    // returns CORS headers for allow-listed origins (daddymfilms.com), so a
    // browser fetch from this app fails with a 403 ("Failed to fetch") — the
    // server has no Origin and gets a clean 200. Read-only: only GROQ queries
    // scoped to the public "movie" documents are accepted.
    const query = String((payload && payload.query) || "");
    if (!query || query.length > 4000 || query.indexOf('*[_type=="movie"') !== 0) {
      return json(res, 400, { error: "Invalid Daddy M query" });
    }
    try {
      const r = await fetch("https://69cl5341.apicdn.sanity.io/v1/data/query/production?query=" + encodeURIComponent(query));
      const text = await r.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
      if (!r.ok || !data) return json(res, 502, { error: "Daddy M catalog request failed (" + r.status + ")" });
      return json(res, 200, { data: data.result || [] });
    } catch (eDm) {
      return json(res, 502, { error: "Daddy M catalog unreachable" });
    }
  }

  if (action === "oshakur") {
    // Server-side proxy for Oshakur Films (Next.js site). Their server sends no
    // CORS headers for this origin, so the admin portal reaches it through
    // here. Read-only:
    //   op=sitemap -> every /watch/<slug> slug from their sitemap.xml
    //   op=pages   -> parse up to 6 /watch/<slug> pages into Daddy-M-shaped
    //                 docs (title, dubber from the header pill, real genre,
    //                 poster, full description, YouTube trailer, external
    //                 watch/download links with Part A/B / Episode N labels).
    const op = String((payload && payload.op) || "");
    try {
      if (op === "sitemap") {
        const xml = await fetchSourceHtml("https://www.oshakurfilms.com/sitemap.xml");
        if (!xml) return json(res, 502, { error: "Oshakur sitemap request failed (blocked or unreachable)" });
        const slugs = extractSitemapUrls(xml, /\/watch\/([A-Za-z0-9._~%-]+)$/i).map(s => s.toLowerCase());
        return json(res, 200, { data: { slugs: slugs } });
      }
      if (op === "pages") {
        const slugs = Array.isArray(payload.slugs) ? payload.slugs : [];
        if (!slugs.length || slugs.length > 6) return json(res, 400, { error: "Pass 1-6 Oshakur slugs" });
        const docs = [];
        for (const rawSlug of slugs) {
          const slug = String(rawSlug || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 200);
          if (!slug) continue;
          try {
            const html = await fetchSourceHtml("https://www.oshakurfilms.com/watch/" + encodeURIComponent(slug));
            if (html) docs.push(oshakurParsePage(html, slug));
            else docs.push({ slug: slug, error: "blocked or unreachable" });
          } catch (ePg) {
            docs.push({ slug: slug, error: "fetch failed" });
          }
        }
        return json(res, 200, { data: { docs: docs } });
      }
      return json(res, 400, { error: "Invalid Oshakur op" });
    } catch (eOs) {
      return json(res, 502, { error: "Oshakur unreachable" });
    }
  }

  if (action === "agasnow") {
    // Server-side proxy for Agasobanuye Now (agasobanuyenow.com). Their server
    // sends no CORS headers for this origin, so the admin portal reaches it
    // through here. Read-only:
    //   op=sitemap -> every /movies/<slug> + /tv/<slug> entry from their
    //                 sitemap-movies.xml / sitemap-tv.xml, type from the path
    //   op=pages   -> fetch up to 5 detail pages (movies also get their /watch
    //                 + /embed pages for stream + download links)
    //   op=eps     -> fetch up to 8 episode watch pages for one TV series
    const op = String((payload && payload.op) || "");
    const agGet = async (url) => {
      const html = await fetchSourceHtml(url);
      return { ok: !!html, status: html ? 200 : 0, html: html };
    };
    try {
      if (op === "sitemap") {
        const [mRes, tRes] = await Promise.all([
          agGet("https://agasobanuyenow.com/sitemap-movies.xml"),
          agGet("https://agasobanuyenow.com/sitemap-tv.xml")
        ]);
        if (!mRes.ok && !tRes.ok) return json(res, 502, { error: "Agasobanuye Now sitemap request failed (" + mRes.status + ")" });
        const entries = [];
        const seen = new Set();
        const collect = (xml, type) => {
          const slugPath = type === "tv" ? /\/tv\/([A-Za-z0-9._~%-]+)$/i : /\/movies\/([A-Za-z0-9._~%-]+)$/i;
          extractSitemapUrls(xml, slugPath).forEach(s => {
            const dec = agasnowDecode(s).toLowerCase();
            if (!dec || seen.has(type + ":" + dec)) return;
            seen.add(type + ":" + dec);
            entries.push({ slug: dec, type: type });
          });
        };
        if (mRes.ok) collect(mRes.html, "movie");
        if (tRes.ok) collect(tRes.html, "tv");
        return json(res, 200, { data: { entries: entries } });
      }
      if (op === "pages") {
        const items = Array.isArray(payload.slugs) ? payload.slugs : [];
        if (!items.length || items.length > 5) return json(res, 400, { error: "Pass 1-5 Agasobanuye Now entries" });
        const docs = [];
        for (const rawItem of items) {
          const item = (typeof rawItem === "string") ? { slug: rawItem, type: "movie" } : rawItem;
          const slug = agasnowDecode(item && item.slug).toLowerCase().slice(0, 200);
          const type = item && item.type === "tv" ? "tv" : "movie";
          if (!slug) continue;
          const base = "https://agasobanuyenow.com/" + (type === "tv" ? "tv/" : "movies/") + encodeURIComponent(slug);
          try {
            const detail = await agGet(base);
            if (!detail.ok || !detail.html) { docs.push({ slug: slug, type: type, error: "HTTP " + detail.status }); continue; }
            const doc = agasnowParseDetail(detail.html, slug, type);
            if (type === "movie") {
              /* Watch page has the /download/ mp4; the ArtPlayer embed page
                 has the real streaming mp4. Fetched in parallel. NOTE: the
                 media.* files are hotlink-protected (Cloudflare 403 without
                 an agasobanuyenow.com Referer), so the STREAMING link stored
                 is their embed page (frame-ancestors * \u2014 plays in an iframe
                 with their own referer); the direct file is only stored as
                 the download link (api/download.js retries with Referer). */
              /* 4 pages in parallel: Server 1 watch + embed, Server 2 watch
                 (direct mp4) and the VIP watch page (per-title vipRef). */
              const [wRes, eRes, s2Res, vipRes] = await Promise.all([
                agGet(base + "/watch").catch(() => ({ ok: false, html: "" })),
                agGet("https://agasobanuyenow.com/embed/movie/" + encodeURIComponent(slug)).catch(() => ({ ok: false, html: "" })),
                agGet(base + "/watch/server/2").catch(() => ({ ok: false, html: "" })),
                agGet(base + "/watch/server/vip").catch(() => ({ ok: false, html: "" }))
              ]);
              const wLinks = wRes.ok ? agasnowPickLinks(wRes.html) : { stream: "", download: "" };
              const stream = (eRes.ok ? agasnowEmbedStream(eRes.html) : "") || wLinks.stream;
              const download = wLinks.download || wLinks.stream || stream;
              /* The real media filename the embed plays ("Title - Dubber.mp4")
                 - the client verifies it against the title BEFORE inserting so
                 a mislabeled source video can never enter the DB. */
              doc.streamFile = stream ? decodeURIComponent(stream.split("/").pop()).replace(/\.mp4$/i, "") : "";
              doc.parts.push({ streamingLink: "https://agasobanuyenow.com/embed/movie/" + encodeURIComponent(slug), downloadLink: download, label: "", server2: agasnowServer2(s2Res.html) });
              doc.vipRef = agasnowVipRef(vipRes.html);
            }
            docs.push(doc);
          } catch (ePg) {
            docs.push({ slug: slug, type: type, error: "fetch failed" });
          }
        }
        return json(res, 200, { data: { docs: docs } });
      }
      if (op === "eps") {
        const slug = agasnowDecode(payload.slug).toLowerCase().slice(0, 200);
        const eps = Array.isArray(payload.eps) ? payload.eps : [];
        if (!slug || !eps.length || eps.length > 8) return json(res, 400, { error: "Pass a slug and 1-8 [season, ep] pairs" });
        const parts = [];
        for (const pair of eps.slice(0, 8)) {
          const s = parseInt(Array.isArray(pair) ? pair[0] : 1, 10) || 1;
          const e = parseInt(Array.isArray(pair) ? pair[1] : 0, 10) || 0;
          if (!e) continue;
          /* Streaming = their per-episode embed page (iframe-able, plays with
             their referer); download = the /download/ mp4 from the episode's
             watch page (fetched for the link only \u2014 proxied at download time
             by api/download.js with the right Referer). The part is kept even
             when the watch page fetch fails: the embed link always works. */
          const part = { streamingLink: "https://agasobanuyenow.com/embed/tv/" + encodeURIComponent(slug) + "/" + s + "/" + e, downloadLink: "", label: "Episode " + e, ep: e, season: s };
          try {
            /* Server 1 watch page (download link) + VIP watch page (vipRef)
               in parallel. TV has no per-episode Server 2 — that 404s. */
            const [wRes, vRes] = await Promise.all([
              agGet("https://agasobanuyenow.com/watch/tv/" + encodeURIComponent(slug) + "/" + s + "/" + e).catch(() => ({ ok: false, html: "" })),
              agGet("https://agasobanuyenow.com/watch/tv/" + encodeURIComponent(slug) + "/" + s + "/" + e + "/server/vip").catch(() => ({ ok: false, html: "" }))
            ]);
            if (wRes.ok) {
              const links = agasnowPickLinks(wRes.html);
              part.downloadLink = links.download || links.stream || "";
            }
            part.vipRef = agasnowVipRef(vRes.html);
          } catch (eEp) { /* embed stream still works without the download link */ }
          parts.push(part);
        }
        return json(res, 200, { data: { slug: slug, parts: parts } });
      }
      return json(res, 400, { error: "Invalid Agasobanuye Now op" });
    } catch (eAg) {
      return json(res, 502, { error: "Agasobanuye Now unreachable" });
    }
  }

  if (action === "kinyafilms") {
    // Server-side proxy for KinyaFilms (kinyafilms.com, Next.js on Supabase).
    // Their public anon key only reads from a browser origin, so the admin
    // portal reaches their REST through here. Read-only:
    //   op=rows -> Movies page (offset/limit <= 300) as Daddy-M-shaped docs
    //   op=eps  -> episodes for up to 100 series ids, grouped by series_id
    const op = String((payload && payload.op) || "");
    try {
      if (op === "rows") {
        const offset = Math.max(0, parseInt(payload.offset, 10) || 0);
        const limit = Math.min(300, Math.max(1, parseInt(payload.limit, 10) || 200));
        const sel = encodeURIComponent("id,title,type,year,umusobanuzi,posterImageUrl,description,genre,video_url,download_link");
        const ids = (Array.isArray(payload.ids) ? payload.ids : []).map(n => parseInt(n, 10)).filter(Boolean).slice(0, 100);
        /* ids: direct fetch for the unified auditor's per-item import buttons
           (works without a prior per-source scan); otherwise offset paging. */
        const q = ids.length
          ? "/Movies?select=" + sel + "&id=in.(" + ids.join(",") + ")&order=id"
          : "/Movies?select=" + sel + "&limit=" + limit + "&offset=" + offset + "&order=id";
        const r = await kinyaFetch(q);
        if (!r.ok) return json(res, 502, { error: "KinyaFilms catalog request failed (" + r.status + ")" });
        const rows = await r.json();
        return json(res, 200, { data: { docs: (Array.isArray(rows) ? rows : []).map(kinyaDocFromRow) } });
      }
      if (op === "eps") {
        const ids = (Array.isArray(payload.ids) ? payload.ids : []).map(n => parseInt(n, 10)).filter(Boolean).slice(0, 100);
        if (!ids.length) return json(res, 400, { error: "Pass 1-100 KinyaFilms series ids" });
        const sel = encodeURIComponent("series_id,episode_number,title,video_url");
        const r = await kinyaFetch("/episodes?select=" + sel + "&series_id=in.(" + ids.join(",") + ")&order=series_id.asc,episode_number.asc");
        if (!r.ok) return json(res, 502, { error: "KinyaFilms episodes request failed (" + r.status + ")" });
        const eps = await r.json();
        const byId = {};
        (Array.isArray(eps) ? eps : []).forEach(e => {
          const u = kinyaNormalizeVideoUrl(e && e.video_url);
          if (!u || !e.series_id) return;
          const num = parseInt(e.episode_number, 10) || 0;
          (byId[e.series_id] = byId[e.series_id] || []).push({ streamingLink: u, downloadLink: "", label: e.title ? String(e.title).slice(0, 80) : "Episode " + num, ep: num });
        });
        return json(res, 200, { data: { byId: byId } });
      }
      return json(res, 400, { error: "Invalid KinyaFilms op" });
    } catch (eKi) {
      return json(res, 502, { error: "KinyaFilms unreachable" });
    }
  }

  if (action === "agaslive") {
    // Server-side proxy for Agasobanuye Live (agasobanuyelive.com, WordPress
    // wp-json). Read-only:
    //   op=titles -> one page (100 posts) of id + title, junk posts skipped
    //   op=posts  -> full content of up to 6 posts, parsed into docs
    const op = String((payload && payload.op) || "");
    try {
      if (op === "titles") {
        const page = Math.max(1, Math.min(200, parseInt(payload.page, 10) || 1));
        const r = await fetch("https://www.agasobanuyelive.com/wp-json/wp/v2/posts?per_page=100&page=" + page + "&_fields=" + encodeURIComponent("id,title,date,link"), {
          headers: { ...SOURCE_BROWSER_HEADERS, "Accept": "application/json" },
          signal: AbortSignal.timeout(15000)
        });
        if (!r.ok) return json(res, 502, { error: "Agasobanuye Live posts request failed (" + r.status + ")" });
        const posts = await r.json();
        const titles = [];
        (Array.isArray(posts) ? posts : []).forEach(p => {
          const t = oshakurStripTags((p && p.title && p.title.rendered) || "");
          if (t && !SRC_JUNK_TITLE.test(t)) titles.push({ id: p.id, title: t.slice(0, 200), date: p.date });
        });
        return json(res, 200, { data: { titles: titles, hasMore: (Array.isArray(posts) ? posts.length : 0) >= 100 } });
      }
      if (op === "posts") {
        const ids = (Array.isArray(payload.ids) ? payload.ids : []).map(n => parseInt(n, 10)).filter(Boolean).slice(0, 6);
        if (!ids.length) return json(res, 400, { error: "Pass 1-6 Agasobanuye Live post ids" });
        const r = await fetch("https://www.agasobanuyelive.com/wp-json/wp/v2/posts?per_page=6&include=" + ids.join(",") + "&_fields=" + encodeURIComponent("id,title,content,link"), {
          headers: { ...SOURCE_BROWSER_HEADERS, "Accept": "application/json" },
          signal: AbortSignal.timeout(25000)
        });
        if (!r.ok) return json(res, 502, { error: "Agasobanuye Live post request failed (" + r.status + ")" });
        const posts = await r.json();
        return json(res, 200, { data: { docs: (Array.isArray(posts) ? posts : []).map(agasliveParsePost) } });
      }
      return json(res, 400, { error: "Invalid Agasobanuye Live op" });
    } catch (eAl) {
      return json(res, 502, { error: "Agasobanuye Live unreachable" });
    }
  }

  if (action === "agasfilms") {
    // Server-side proxy for Agasobanuye Films (agasobanuyefilms.com).
    // Read-only:
    //   op=sitemap -> every /watch/<id>/ id from sitemap-films.xml
    //   op=pages   -> parse up to 6 watch pages into docs (fetchSourceHtml
    //                 relay chain handles their bot wall)
    const op = String((payload && payload.op) || "");
    try {
      if (op === "sitemap") {
        const xml = await fetchSourceHtml("https://agasobanuyefilms.com/sitemap-films.xml");
        if (!xml) return json(res, 502, { error: "Agasobanuye Films sitemap request failed (blocked or unreachable)" });
        return json(res, 200, { data: { ids: extractSitemapUrls(xml, /\/watch\/([A-Za-z0-9._~%-]+?)\/?$/i) } });
      }
      if (op === "pages") {
        const ids = (Array.isArray(payload.slugs) ? payload.slugs : []).map(s => String(s || "").replace(/[^A-Za-z0-9._~%-]/g, "")).filter(Boolean).slice(0, 6);
        if (!ids.length) return json(res, 400, { error: "Pass 1-6 Agasobanuye Films ids" });
        const docs = [];
        for (const id of ids) {
          try {
            const html = await fetchSourceHtml("https://agasobanuyefilms.com/watch/" + encodeURIComponent(id) + "/");
            if (html) docs.push(srcPageDoc(html, id, "Movie", "agasobanuyefilms.com"));
            else docs.push({ slug: id, error: "blocked or unreachable" });
          } catch (ePg) {
            docs.push({ slug: id, error: "fetch failed" });
          }
        }
        return json(res, 200, { data: { docs: docs } });
      }
      return json(res, 400, { error: "Invalid Agasobanuye Films op" });
    } catch (eAf) {
      return json(res, 502, { error: "Agasobanuye Films unreachable" });
    }
  }

  if (action === "ncdtv") {
    // Server-side proxy for NCD TV (ncdtv.net). Their robots.txt only
    // disallows /watch/ and /api/ — sitemap.xml and /title/<slug> are fair
    // game. Read-only:
    //   op=sitemap -> every /title/<slug> from sitemap.xml
    //   op=pages   -> parse up to 6 title pages into docs
    const op = String((payload && payload.op) || "");
    try {
      if (op === "sitemap") {
        const xml = await fetchSourceHtml("https://ncdtv.net/sitemap.xml");
        if (!xml) return json(res, 502, { error: "NCD TV sitemap request failed (blocked or unreachable)" });
        return json(res, 200, { data: { slugs: extractSitemapUrls(xml, /\/title\/([A-Za-z0-9._~%-]+)$/i) } });
      }
      if (op === "pages") {
        const slugs = (Array.isArray(payload.slugs) ? payload.slugs : []).map(s => String(s || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 200)).filter(Boolean).slice(0, 6);
        if (!slugs.length) return json(res, 400, { error: "Pass 1-6 NCD TV slugs" });
        const docs = [];
        for (const slug of slugs) {
          try {
            const html = await fetchSourceHtml("https://ncdtv.net/title/" + encodeURIComponent(slug));
            if (html) docs.push(srcPageDoc(html, slug, "Movie", "ncdtv.net"));
            else docs.push({ slug: slug, error: "blocked or unreachable" });
          } catch (ePg) {
            docs.push({ slug: slug, error: "fetch failed" });
          }
        }
        return json(res, 200, { data: { docs: docs } });
      }
      return json(res, 400, { error: "Invalid NCD TV op" });
    } catch (eNc) {
      return json(res, 502, { error: "NCD TV unreachable" });
    }
  }

  if (action === "ai_check") {
    /* Live Google fact-check (Gemini with Search grounding) \u2014 the 5th
       opinion before any cleanup write. Uses the title, the source year/type
       AND the scraped synopsis to resolve same-name films to the real one.
       Set GEMINI_API_KEY in environment variables to enable. */
    const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY || "";
    if (!geminiKey) return json(res, 503, { error: "GEMINI_API_KEY is not configured in environment variables \u2014 add it to enable AI fact-check." });
    const t = String((payload && payload.title) || "").trim();
    if (!t || t.length > 300) return json(res, 400, { error: "Missing or invalid title" });
    const srcYear = String((payload && payload.year) || "").trim().slice(0, 6);
    const srcType = String((payload && payload.type) || "unknown").trim().slice(0, 20);
    const srcDesc = String((payload && payload.description) || "").trim().slice(0, 900);
    const prompt = "You are a film-database fact checker with web search. Identify the real film or series described below and answer ONLY with a JSON object, no other text.\n"
      + "TITLE: " + t + "\n"
      + "SOURCE YEAR: " + (srcYear || "unknown") + "\n"
      + "SOURCE TYPE: " + (srcType || "unknown") + "\n"
      + "SOURCE DESCRIPTION: " + (srcDesc || "none") + "\n"
      + "Several different films can share this title \u2014 use the year and the plot description to pick the RIGHT one, and set same_title_different_film to true when the described film is NOT the most famous one.\n"
      + 'Reply exactly as: {"real_title":"official title","type":"movie" or "series","year":number,"confidence":0-100,"same_title_different_film":true or false,"reason":"one short sentence"}';
    try {
      /* Model fallback list: Google retires Gemini models over time, so try
         newest-first and use the first one that still answers. */
      const MODELS = ["gemini-2.5-flash", "gemini-flash-latest", "gemini-flash-lite-latest", "gemini-3-flash-preview", "gemini-3.1-flash-lite"];
      let r = null, lastStatus = 0, lastBody = "";
      for (const model of MODELS) {
        const resp = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent?key=" + encodeURIComponent(geminiKey), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            tools: [{ google_search: {} }],
            generationConfig: { temperature: 0.1 }
          }),
          signal: AbortSignal.timeout(25000)
        });
        lastStatus = resp.status;
        if (resp.ok) { r = resp; break; }
        if (!lastBody) lastBody = (await resp.text().catch(() => "")).slice(0, 200);
        /* 429 (rate limit) also falls through to the next model so one
           exhausted quota never fails the whole fact-check. */
        if (resp.status === 400 || resp.status === 403 || resp.status === 404 || resp.status === 429) continue;
        return json(res, 502, { error: "Gemini request failed (HTTP " + resp.status + ")" });
      }
      if (!r) return json(res, 502, { error: "Gemini request failed (HTTP " + lastStatus + ") \u2014 no available model" + (lastBody ? ": " + lastBody : "") });
      const data = await r.json();
      const cand = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
      const text = cand.map(p => p.text || "").join("");
      const m = text.match(/\{[\s\S]*\}/);
      let verdict = null;
      if (m) { try { verdict = JSON.parse(m[0]); } catch (eParse) { verdict = null; } }
      if (!verdict || !verdict.real_title) return json(res, 502, { error: "Gemini returned no usable verdict" });
      return json(res, 200, { data: { verdict: verdict } });
    } catch (eAi) {
      return json(res, 502, { error: "Gemini unreachable" });
    }
  }

  if (action === "proof_links") {
    /* IMPORT-TIME PROOFCHECK (owner rule: nothing enters the DB unverified).
       Before an imported title is written, its streaming link(s) are fetched
       HERE server-side and the REAL media content is compared with the title
       we are about to store - the same standard as the linkscan below.
         ok       -> the link loads, and (when the source exposes the real
                     media filename) that filename matches the title
         mismatch -> the source itself plays a DIFFERENT film - the import
                     refuses it instead of storing wrong content
         dead     -> the link 404s or serves a not-found page - refuse
         unknown  -> fetch blocked (bot wall / network) - the import is ALLOWED
                     (an unverifiable source never blocks; the weekly linkscan
                     re-checks it once it is in the DB)
       Accepts up to 8 {title, url} pairs. Read-only - nothing is written. */
    const items = Array.isArray(payload && payload.items) ? payload.items.slice(0, 8) : [];
    const norm = (s) => String(s || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "").trim();
    const matchesTitle = (rowTitle, file) => {
      const a = norm(String(rowTitle || "").replace(/\s*by\s+[^-]*$/i, ""));
      const f = norm(String(file || "").replace(/^S\d+\s*-\s*EP\d+\s*-\s*/i, "").split(/\s+-\s+/)[0]);
      const ff = norm(file);
      if (!a || !f) return true;
      if (ff.includes(a) || a.includes(ff) || f.includes(a) || a.includes(f)) return true;
      return a.length > 5 && f.length > 5 && a.slice(0, 12) === f.slice(0, 12);
    };
    const results = await Promise.all(items.map(async (it) => {
      const url = String((it && it.url) || "").trim();
      const title = String((it && it.title) || "").trim();
      const short = url.slice(0, 90);
      if (!url) return { url: short, verdict: "unknown" };
      try {
        const resp = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36" }, signal: AbortSignal.timeout(10000) });
        if (resp.status !== 200) return { url: short, verdict: "dead", status: resp.status };
        const ctype = String(resp.headers.get("content-type") || "");
        /* Direct media files answer with the bytes themselves - liveness is
           the only meaningful check (there is no filename metadata to read). */
        if (/video\/|octet-stream|mpegurl|mp2t/i.test(ctype)) return { url: short, verdict: "ok", media: true };
        const html = await resp.text();
        /* NOTE: some CDNs (Bunny Stream denied embeds) answer HTTP 200 with an
           error page like <title> 403 </title> - treat ANY 4xx error page as
           dead, not just 404, or deleted videos pass the proofcheck. */
        if (resp.status !== 200 || /<title>\s*40\d\d\s*<\/title>|\bnot found\b/i.test(html.slice(0, 400))) return { url: short, verdict: "dead" };
        const um = html.match(/url:\s*"((?:[^"\\]|\\.)*)"/i);
        if (um) {
          const real = um[1].replace(/\\\//g, "/");
          let file = "";
          try { file = decodeURIComponent(real.split("/").pop()); } catch (eD) { file = real.split("/").pop(); }
          file = file.replace(/\.mp4$/i, "").trim();
          return { url: short, verdict: matchesTitle(title, file) ? "ok" : "mismatch", file: file.slice(0, 80) };
        }
        /* Page loads but exposes no media filename - accept as live. */
        return { url: short, verdict: "ok" };
      } catch (ePr) {
        return { url: short, verdict: "unknown", error: "fetch blocked" };
      }
    }));
    return json(res, 200, { data: { results: results } });
  }

  if (action === "linkscan") {
    /* Content-level live check of every Agasobanuye Now embed link in the DB:
       each embed page is fetched server-side and the REAL media filename it
       plays is compared with the row title. Catches "title says X, the video
       is Y" cases that slug or page-title checks cannot see. BOTH download
       fields are checked independently (downloadUrl = Server 1 and
       downloadOverride = Server 2): media.agasobanuyenow.com files carry the
       movie name in the filename and answer a ranged GET with their Referer,
       Drive links get a plain liveness probe; mediafire and other hosts 403
       datacenter IPs and are skipped. A wrong download filename lands in
       wrong_dl (only the download gets cleared, never the row). Read-only -
       nothing is written. Chunked: pass offset/limit (max 200) and loop
       until offset >= total. */
    const offset = Math.max(0, parseInt((payload && payload.offset) || 0, 10) || 0);
    const limit = Math.min(200, Math.max(1, parseInt((payload && payload.limit) || 120, 10) || 120));
    const r0 = await postgrest("GET", "movies", null, "select=id,title,type,watchUrl,downloadUrl,downloadOverride&order=id&limit=20000", "");
    if (!r0.ok) return json(res, 502, { error: r0.error });
    /* Bunny Stream embeds (mediadelivery.net) are scanned too: deleted
       videos answer HTTP 200 with an error page <title> 403 </title>, which
       the plain status check cannot see - the 4xx-page rule below catches
       them (Vishwanath-and-Sons case: 70 dead KinyaFilms embeds). */
    const agasRows = (r0.data || []).filter(x => /agasobanuyenow\.com\/embed\//i.test(x.watchUrl || "") || /mediadelivery\.net/i.test(x.watchUrl || ""));
    const slice = agasRows.slice(offset, offset + limit);
    const norm = (s) => String(s || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "").trim();
    const matchesTitle = (rowTitle, file) => {
      const a = norm(String(rowTitle || "").replace(/\s*by\s+[^-]*$/i, ""));
      const f = norm(String(file || "").replace(/^S\d+\s*-\s*EP\d+\s*-\s*/i, "").split(/\s+-\s+/)[0]);
      const ff = norm(file);
      if (!a || !f) return true;
      if (ff.includes(a) || a.includes(ff) || f.includes(a) || a.includes(f)) return true;
      return a.length > 5 && f.length > 5 && a.slice(0, 12) === f.slice(0, 12);
    };
    const okRows = [], wrong = [], dead = [], deadDl = [], wrongDl = [], unverified = [];
    const dlAlive = async (u) => {
      try {
        const headers = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36", Range: "bytes=0-1023" };
        if (/agasobanuyenow\.com/i.test(u)) headers.Referer = "https://agasobanuyenow.com/";
        const resp = await fetch(u, { headers: headers, signal: AbortSignal.timeout(12000) });
        return resp.status === 200 || resp.status === 206;
      } catch (eDl) { return false; }
    };
    let i = 0;
    const worker = async () => {
      while (i < slice.length) {
        const r = slice[i++];
        const d1 = String(r.downloadUrl || "").trim();
        const d2 = String(r.downloadOverride || "").trim();
        const dlLinks = [{ server: 1, url: d1 }].concat(d2 && d2 !== d1 ? [{ server: 2, url: d2 }] : []);
        for (let ci = 0; ci < dlLinks.length; ci++) {
          const cand = dlLinks[ci];
          if (/media\.agasobanuyenow\.com/i.test(cand.url)) {
            let dlFile = "";
            try { dlFile = decodeURIComponent(cand.url.split("/").pop()); } catch (eN) { dlFile = cand.url.split("/").pop(); }
            if (!matchesTitle(r.title, dlFile.replace(/\.mp4$/i, ""))) { wrongDl.push({ id: r.id, title: r.title, file: dlFile, server: cand.server }); continue; }
          } else if (!/drive\.google\.com/i.test(cand.url)) {
            continue;
          }
          if (!(await dlAlive(cand.url))) deadDl.push({ id: r.id, title: r.title, url: cand.url.slice(0, 90), server: cand.server });
        }
        try {
          const resp = await fetch(r.watchUrl, { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36" }, signal: AbortSignal.timeout(12000) });
          const html = await resp.text();
          /* 4xx error pages wrapped in HTTP 200 (Bunny denied embeds) count as dead. */
          if (resp.status !== 200 || /<title>\s*40\d\d\s*<\/title>|\bnot found\b/i.test(html.slice(0, 400))) { dead.push({ id: r.id, title: r.title }); continue; }
          const um = html.match(/url:\s*"((?:[^"\\]|\\.)*)"/i);
          if (!um) { unverified.push({ id: r.id, title: r.title, host: (html.match(/iframe src="([^"]*)"/) || ["", "wrapper player"])[1].slice(0, 60) }); continue; }
          const url = um[1].replace(/\\\//g, "/");
          let file = "";
          try { file = decodeURIComponent(url.split("/").pop()); } catch (eD) { file = url.split("/").pop(); }
          file = file.replace(/\.mp4$/i, "").trim();
          if (matchesTitle(r.title, file)) okRows.push(r.id);
          else if (!wrong.some(x => x.id === r.id)) wrong.push({ id: r.id, title: r.title, file: file });
        } catch (eScan) { unverified.push({ id: r.id, title: r.title, host: "fetch error" }); }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
    const badIds = wrong.concat(dead, wrongDl, deadDl).map(x => x.id);
    const backup = badIds.length ? ((await postgrest("GET", "movies", null, "select=*&id=in.(" + badIds.join(",") + ")", "")).data || []) : [];
    return json(res, 200, { data: { total: agasRows.length, offset: offset, scanned: slice.length, ok: okRows.length, wrong: wrong, dead: dead, dead_dl: deadDl, wrong_dl: wrongDl, unverified: unverified, backup: backup } });
  }

  if (action === "reset_broken") {
    /* Executes the reset confirmed by the owner: deletes the wrong-content
       rows outright, nulls the watchUrl of dead-stream rows (they stay as
       download-only) and clears broken download links. Download ids may be
       plain numbers (clear both download fields, legacy) or {id, server}
       objects - server 1 clears downloadUrl, server 2 clears downloadOverride
       (Server 2), so a good Server 2 link is never lost to a bad Server 1.
       Returns a full backup of every touched row. */
    const wrongIds = (Array.isArray(payload && payload.wrong_ids) ? payload.wrong_ids : []).map(n => parseInt(n, 10)).filter(n => n > 0).slice(0, 200);
    const deadIds = (Array.isArray(payload && payload.dead_ids) ? payload.dead_ids : []).map(n => parseInt(n, 10)).filter(n => n > 0).slice(0, 200);
    const toDlEntry = (v) => {
      if (v && typeof v === "object") { const id = parseInt(v.id, 10); return id > 0 ? { id: id, server: parseInt(v.server, 10) === 2 ? 2 : 0 } : null; }
      const id = parseInt(v, 10); return id > 0 ? { id: id, server: 0 } : null;
    };
    const dlEntries = ((Array.isArray(payload && payload.wrong_dl_ids) ? payload.wrong_dl_ids : []).concat(Array.isArray(payload && payload.dead_dl_ids) ? payload.dead_dl_ids : []))
      .map(toDlEntry).filter(Boolean).slice(0, 400);
    const seenDl = {};
    dlEntries.forEach(e => { const k = e.id + ":" + e.server; if (!seenDl[k]) seenDl[k] = e; });
    const uniqueDl = Object.keys(seenDl).map(k => seenDl[k]);
    const dl1Ids = uniqueDl.filter(e => e.server !== 2).map(e => e.id);
    const dl2Ids = uniqueDl.filter(e => e.server === 2).map(e => e.id);
    if (!wrongIds.length && !deadIds.length && !uniqueDl.length) return json(res, 400, { error: "Nothing to reset - pass wrong_ids and/or dead_ids" });
    const allIds = wrongIds.concat(deadIds, uniqueDl.map(e => e.id));
    const bRes = await postgrest("GET", "movies", null, "select=*&id=in.(" + allIds.join(",") + ")", "");
    const backup = bRes.ok ? (bRes.data || []) : [];
    let deleted = 0, nulled = 0;
    if (wrongIds.length) {
      const dRes = await postgrest("DELETE", "movies", null, "id=in.(" + wrongIds.join(",") + ")&select=id", "return=representation");
      if (!dRes.ok) return json(res, 400, { error: "Delete failed: " + dRes.error });
      deleted = (dRes.data || []).length;
    }
    if (deadIds.length) {
      const nRes = await postgrest("PATCH", "movies", { watchUrl: "" }, "id=in.(" + deadIds.join(",") + ")&select=id", "return=representation");
      if (!nRes.ok) return json(res, 400, { error: "Nulling watchUrl failed: " + nRes.error });
      nulled = (nRes.data || []).length;
    }
    let dlCleared = 0;
    if (dl1Ids.length) {
      const dRes = await postgrest("PATCH", "movies", { downloadUrl: "", downloadOverride: "" }, "id=in.(" + dl1Ids.join(",") + ")&select=id", "return=representation");
      if (!dRes.ok) return json(res, 400, { error: "Clearing dead download links failed: " + dRes.error });
      dlCleared += (dRes.data || []).length;
    }
    if (dl2Ids.length) {
      const dRes2 = await postgrest("PATCH", "movies", { downloadOverride: "" }, "id=in.(" + dl2Ids.join(",") + ")&select=id", "return=representation");
      if (!dRes2.ok) return json(res, 400, { error: "Clearing Server 2 download links failed: " + dRes2.error });
      dlCleared += (dRes2.data || []).length;
    }
    await Promise.all([
      wrongIds.length ? replicateCatalog("delete", "movies", backup.filter(function (r) { return wrongIds.indexOf(r.id) !== -1; })) : null,
      deadIds.length ? replicateCatalog("update", "movies", backup.filter(function (r) { return deadIds.indexOf(r.id) !== -1; }), { watchUrl: "" }) : null,
      dl1Ids.length ? replicateCatalog("update", "movies", backup.filter(function (r) { return dl1Ids.indexOf(r.id) !== -1; }), { downloadUrl: "", downloadOverride: "" }) : null,
      dl2Ids.length ? replicateCatalog("update", "movies", backup.filter(function (r) { return dl2Ids.indexOf(r.id) !== -1; }), { downloadOverride: "" }) : null
    ].filter(Boolean));
    return json(res, 200, { data: { deleted: deleted, nulled: nulled, dl_cleared: dlCleared, dl1_cleared: dl1Ids.length, dl2_cleared: dl2Ids.length, backup: backup } });
  }

  if (action === "trim_titles") {
    /* Bulk "Trim Titles" tool for the Owner Studio: strips embedded dubber
       names and price junk from catalog titles using the SAME rule as the
       display layer (lib/layout trimDubberFromTitle: "Beast by Gaheza" ->
       "Beast", "John Wick 4 Rocky 500 Frw" -> "John Wick 4"). Season numbers
       and Part letters ("Triada 2", "Mumbai Saga B") are KEPT in the DB —
       only the display layer parents those — so slugs, watch URLs and the
       sitemap all stay stable (URLs are derived from titles; titles keep
       their season/part markers).

       mode "preview": scans the movies table (server 1) and the series table
       (server 2 when configured) and returns every row whose title would
       change, no writes.
       mode "apply": re-scans (cheap, idempotent), renames at most perCall
       rows per call (client loops with offset until done), guards against
       creating duplicate titles, and propagates each rename to the catalog
       mirror nodes through the portal's own replicateCatalog update path
       (mirror rows are found by their OLD title + year). */
    const { trimDubberFromTitle } = require("../layout");
    const apply = body && body.mode === "apply";
    const offset = parseInt(body && body.offset, 10) || 0;
    const perCall = Math.min(parseInt(body && body.perCall, 10) || 100, 200);

    const targets = [{ table: "movies", node: { name: "movies-primary", url: SUPABASE_URL, key: SERVICE_KEY } }];
    if (SERIES2_URL && SERIES2_SERVICE_KEY) {
      targets.push({ table: "series", node: { name: "series-primary", url: SERIES2_URL, key: SERIES2_SERVICE_KEY } });
    }

    async function scanTrimTargets() {
      const found = [];
      for (const t of targets) {
        let from = 0;
        for (;;) {
          const r = await postgrestNode(t.node, "GET", t.table, null,
            "select=id,title,year,type&order=id.asc&limit=1000&offset=" + from);
          if (!r.ok) throw new Error(t.node.name + "/" + t.table + " scan failed: " + (r.error || r.status));
          const rows = Array.isArray(r.data) ? r.data : [];
          for (const row of rows) {
            const before = String(row.title || "").trim();
            const after = trimDubberFromTitle(before);
            if (after && after !== before) found.push({ table: t.table, node: t.node, row: row, before: before, after: after });
          }
          if (rows.length < 1000) break;
          from += 1000;
        }
      }
      return found;
    }

    let matches;
    try {
      matches = await scanTrimTargets();
    } catch (e) {
      return json(res, 500, { error: e.message });
    }

    if (!apply) {
      return json(res, 200, {
        data: {
          mode: "preview",
          total: matches.length,
          sample: matches.slice(0, 400).map(function (m) {
            return { table: m.table, type: m.row.type || m.table.replace(/s$/, ""), id: m.row.id, before: m.before, after: m.after };
          })
        }
      });
    }

    const batch = matches.slice(offset, offset + perCall);
    let applied = 0;
    const conflicts = [];
    const errors = [];
    const mirrorRows = { movies: [], series: [] };
    for (const m of batch) {
      try {
        /* Duplicate guard: never create a second row with the target title
           in the same table (compare case-insensitively on the node). */
        const dupQ = "select=id,title&title=eq." + encodeURIComponent(m.after) + "&limit=2";
        const dup = await postgrestNode(m.node, "GET", m.table, null, dupQ);
        const dupRows = dup.ok && Array.isArray(dup.data) ? dup.data : [];
        if (dupRows.some(function (r) { return String(r.id) !== String(m.row.id); })) {
          conflicts.push({ table: m.table, before: m.before, after: m.after, reason: "a row with this title already exists" });
          continue;
        }
        const w = await postgrestNode(m.node, "PATCH", m.table, { title: m.after },
          "id=eq." + encodeURIComponent(m.row.id) + "&select=id,title", "return=representation");
        if (w.ok && Array.isArray(w.data) && w.data.length) {
          applied++;
          /* Mirror rows still carry the OLD title: replicateCatalog finds
             them by title+year, so hand it the pre-rename row with a
             per-row __mirrorPatch carrying the new title. */
          mirrorRows[m.table].push({
            id: m.row.id, title: m.before, year: m.row.year, type: m.row.type,
            __mirrorPatch: { title: m.after }
          });
        } else {
          errors.push({ table: m.table, before: m.before, after: m.after, reason: w.ok ? "update matched 0 rows" : (w.error || "write failed") });
        }
      } catch (e) {
        errors.push({ table: m.table, before: m.before, after: m.after, reason: e.message });
      }
    }

    /* Awaited: serverless runtimes can freeze un-awaited promises after the
       response; replicateCatalog's internal 5s race caps the wait. */
    for (const t of targets) {
      if (mirrorRows[t.table].length) {
        try { await replicateCatalog("update", t.table, mirrorRows[t.table], null); }
        catch (e) { console.log("[trim-titles] mirror sync failed for " + t.table + ": " + e.message); }
      }
    }

    const nextOffset = offset + batch.length;
    return json(res, 200, {
      data: {
        mode: "apply",
        total: matches.length,
        applied: applied,
        conflicts: conflicts.slice(0, 20),
        conflictCount: conflicts.length,
        errors: errors.slice(0, 20),
        errorCount: errors.length,
        nextOffset: nextOffset,
        done: nextOffset >= matches.length
      }
    });
  }

  if (action === "dedup_scan" || action === "dedup_clean") {
    /* Duplicate-title cleanup for the catalog. Titles are normalized the same
       way the import dedup guard does (lowercase, (18+) and quality/release
       tags stripped, all punctuation/spaces removed) and grouped by
       normalized title + type. Inside a group, rows whose years match (or are
       within 1, or missing) are duplicates; rows whose years differ by 2+ are
       treated as DIFFERENT films and never deleted.

         dedup_scan  - read-only preview: groups + what would be removed
         dedup_clean - merges each loser's empty fields into the best row
                       (trailer > poster > longer synopsis > older id wins),
                       deletes the losers and returns a full backup.

       Deleting requires the service key (RLS blocks anon deletes), so both
       actions run server-side and the Owner Portal calls them by pin. */
    const dedupNorm = (t) => String(t || "").toLowerCase()
      .replace(/\(18\+\)/g, "")
      .replace(/\b(2160p|1080p|720p|480p|x264|x265|webrip|web-dl|hdrip|hdr|bluray|dvdscr|hdcam)\b/g, "")
      .replace(/[^a-z0-9]+/g, "").trim();
    let all = [];
    for (let off = 0; off < 20000; off += 1000) {
      const r = await postgrest("GET", "movies", null, 'select=id,title,type,year,genre,dubber,img,trailer,"desc"&order=id.asc&limit=1000&offset=' + off, "");
      if (!r.ok) return json(res, 400, { error: "Catalog read failed: " + r.error });
      const page = r.data || [];
      all = all.concat(page);
      if (page.length < 1000) break;
    }
    const groups = {};
    all.forEach(m => {
      const k = dedupNorm(m.title) + "|" + String(m.type || "movie").toLowerCase();
      (groups[k] = groups[k] || []).push(m);
    });
    const dupGroups = Object.values(groups).filter(g => g.length > 1);
    const plan = [];
    dupGroups.forEach(g => {
      // Cluster by year proximity: same-year (±1 or missing) = same film.
      const byYear = {};
      g.forEach(m => {
        const y = parseInt(m.year, 10);
        const slot = (!y || y < 1900) ? "unk" : Math.round(y / 2) * 2; // 2-year buckets absorb 2025/2026 typos
        (byYear[slot] = byYear[slot] || []).push(m);
      });
      Object.values(byYear).forEach(cl => {
        if (cl.length < 2) return;
        const unk = cl.some(m => m.year === "unk");
        // Only delete when years truly agree; mixed unknown years need eyes.
        const known = cl.filter(m => m.year !== "unk").map(m => parseInt(m.year, 10));
        if (known.length > 1 && Math.max.apply(null, known) - Math.min.apply(null, known) > 1) return;
        const score = (m) => (m.trailer ? 8 : 0) + (m.img ? 4 : 0) + Math.min(String(m.desc || "").length / 100, 3) + (/[':.\-]/.test(String(m.title || "")) ? 1 : 0) - m.id / 1e12;
        const sorted = cl.slice().sort((a, b) => score(b) - score(a));
        plan.push({ keep: sorted[0], remove: sorted.slice(1), certain: !(known.length === 1 && cl.length > 1) });
      });
    });
    if (action === "dedup_scan") {
      return json(res, 200, { data: {
        scanned: all.length,
        groups: plan.map(p => ({
          keep: { id: p.keep.id, title: p.keep.title, year: p.keep.year, type: p.keep.type },
          remove: p.remove.map(m => ({ id: m.id, title: m.title, year: m.year, type: m.type, has_trailer: !!m.trailer, has_poster: !!m.img })),
          needs_review: !p.certain
        })),
        to_remove: plan.reduce((n, p) => n + p.remove.length, 0)
      } });
    }
    // dedup_clean: merge empty fields from losers into the keeper, delete losers.
    const backup = [];
    const removedRows = [];
    const keeperPatches = [];
    let merged = 0, deleted = 0;
    for (const p of plan) {
      const loserIds = p.remove.map(m => m.id);
      const bRes = await postgrest("GET", "movies", null, "select=*&id=in.(" + loserIds.concat(p.keep.id).join(",") + ")", "");
      if (bRes.ok) backup.push.apply(backup, bRes.data || []);
      const k = p.keep, patch = {};
      p.remove.forEach(m => {
        ["img", "trailer", "desc", "genre", "dubber", "year", "country", "watchUrl", "downloadUrl"].forEach(f => {
          if ((!k[f] || k[f] === "") && m[f]) { patch[f] = m[f]; k[f] = m[f]; }
        });
      });
      if (Object.keys(patch).length) {
        const pRes = await postgrest("PATCH", "movies", patch, "id=eq." + k.id, "return=minimal");
        if (pRes.ok) {
          merged++;
          keeperPatches.push(Object.assign({}, p.keep, { __mirrorPatch: patch }));
        }
      }
      const dRes = await postgrest("DELETE", "movies", null, "id=in.(" + loserIds.join(",") + ")&select=id", "return=representation");
      if (!dRes.ok) return json(res, 400, { error: "Delete failed at id " + loserIds[0] + ": " + dRes.error, deleted: deleted, backup: backup });
      deleted += (dRes.data || []).length;
      removedRows.push.apply(removedRows, p.remove);
    }
    await Promise.all([
      removedRows.length ? replicateCatalog("delete", "movies", removedRows) : null,
      keeperPatches.length ? replicateCatalog("update", "movies", keeperPatches) : null
    ].filter(Boolean));
    return json(res, 200, { data: { deleted: deleted, merged: merged, kept: plan.length, backup: backup } });
  }

  if (!ALLOWED_TABLES.has(table)) return json(res, 400, { error: 'Table "' + table + '" is not permitted' });

  try {
    /* SPLIT TABLES: the portal still says table:"movies" everywhere. The
       proxy routes rows to the right physical table — inserts typed "series"
       land in `series`, and updates/deletes that miss `movies` retry on
       `series` — so no portal call site needs to know about the split. */
    if (action === "insert" && table === "movies") {
      const rows = Array.isArray(payload) ? payload : [payload];
      /* DUPLICATE GUARD (title + dubber + type): every fetcher import (Daddy
         M, Oshakur, Agasobanuye Now/Live/Films, KinyaFilms, NCD TV) and every
         manual add funnels through this branch. A row whose normalized title,
         dubber and type already exist is NOT inserted again — the existing
         row is returned instead — so a stale missing-list or a double click
         can never create a second copy on any server. Different-dubber
         versions of the same title stay separate (multi-dubber rule). */
      const insKey = function (r) {
        const t = String((r && r.title) || "").trim().toLowerCase().replace(/\s+/g, " ");
        const d = String((r && r.dubber) || "").trim().toLowerCase().replace(/\s+/g, " ");
        const ty = String((r && r.type) || "movie").trim().toLowerCase() === "series" ? "series" : "movie";
        return t + "::" + d + "::" + ty;
      };
      const existingByKey = new Map();
      const insTitles = Array.from(new Set(rows.map(function (r) { return String((r && r.title) || "").trim(); }).filter(Boolean)));
      if (insTitles.length && insTitles.length <= 50) {
        const orQ = "or=(" + insTitles.map(function (t) {
          return "title.ilike.\"" + t.replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/%/g, "\\%").replace(/_/g, "\\_") + "\"";
        }).join(",") + ")";
        const lookups = await Promise.all([
          postgrest("GET", "movies", null, "select=id,title,dubber,type&" + orQ),
          postgrest("GET", "series", null, "select=id,title,dubber,type&" + orQ)
        ]);
        lookups.forEach(function (lk) {
          (Array.isArray(lk.data) ? lk.data : []).forEach(function (r) {
            if (r) existingByKey.set(insKey(r), r);
          });
        });
      }
      const fresh = rows.filter(function (r) { return r && String((r && r.title) || "").trim() && !existingByKey.has(insKey(r)); });
      const dupes = rows.filter(function (r) { return r && existingByKey.has(insKey(r)); });
      const movieRows = fresh.filter(function (r) { return String((r && r.type) || "").toLowerCase() !== "series"; });
      const seriesRows = fresh.filter(function (r) { return r && String((r && r.type) || "").toLowerCase() === "series"; });
      const out = dupes.map(function (r) { return existingByKey.get(insKey(r)); });
      if (movieRows.length) {
        const r1 = await postgrestWrite("POST", "movies", movieRows, "select=" + (select || "*"), "return=representation");
        if (!r1.ok) return json(res, 400, { error: r1.error });
        (r1.data || []).forEach(function (row) { wmFireTrigger(row, "movies"); });
        out.push.apply(out, r1.data || []);
        await replicateCatalog("insert", "movies", r1.data);
      }
      if (seriesRows.length) {
        const r2 = await postgrestWrite("POST", "series", seriesRows, "select=" + (select || "*"), "return=representation");
        if (!r2.ok) {
          /* Pre-migration: no series table yet — keep everything in movies. */
          const fb = await postgrestWrite("POST", "movies", seriesRows, "select=" + (select || "*"), "return=representation");
          if (!fb.ok) return json(res, 400, { error: fb.error });
          (fb.data || []).forEach(function (row) { wmFireTrigger(row, "movies"); });
          out.push.apply(out, fb.data || []);
          await replicateCatalog("insert", "movies", fb.data);
        } else {
          (r2.data || []).forEach(function (row) { wmFireTrigger(row, "series"); });
          out.push.apply(out, r2.data || []);
          await replicateCatalog("insert", "series", r2.data);
        }
      }
      return json(res, 200, { data: out, duplicates: dupes.length, inserted: fresh.length });
    }

    if (action === "select") {
      /* PostgREST caps any single request at 1000 rows server-side, so a
         plain limit=5000 read silently returns 1000. Paginate with offset
         until the requested ceiling (default 1000, hard cap 20000) or a
         short page, so library-wide admin reads see every row. */
      const base = new URLSearchParams();
      base.set("select", select || "*");
      if (order) base.set("order", order);
      const max = Math.min(Math.max(parseInt(limit, 10) || 1000, 1000), 20000);
      const extra = matchToQuery(match);
      const extraQ = extra ? "&" + extra : "";
      let data = [];
      for (let off = 0; data.length < max && off < max; off += 1000) {
        const pageQ = base.toString() + "&limit=1000&offset=" + off + extraQ;
        const out = await postgrest("GET", table, null, pageQ);
        if (!out.ok) return json(res, out.status, { error: out.error });
        const rows = Array.isArray(out.data) ? out.data : [];
        data = data.concat(rows);
        if (rows.length < 1000) break;
      }
      /* Split tables: movies reads also return the rows that moved to the
         `series` table (and drop any pre-migration series leftovers from the
         movies result so nothing paints twice). */
      if (table === "movies") {
        const sOut = await postgrest("GET", "series", null, base.toString() + "&limit=1000" + extraQ);
        if (sOut.ok && Array.isArray(sOut.data) && sOut.data.length) {
          const ids = new Set(sOut.data.map(function (r) { return r && r.id; }));
          data = data
            .filter(function (r) { return r && String(r.type || "").toLowerCase() !== "series" && !ids.has(r.id); })
            .concat(sOut.data);
        }
      }
      return json(res, 200, { data: data });
    }

    if (action === "insert") {
      const out = await postgrestWrite("POST", table, payload, "select=" + (select || "*"), "return=representation");
      if (!out.ok) return json(res, 400, { error: out.error });
      (Array.isArray(out.data) ? out.data : []).forEach(function (row) { wmFireTrigger(row, table); });
      if (table === "vip_tokens") {
        /* Portal "Generate Token": replicate the new token to every VIP node. */
        await replicateVip("POST", "vip_tokens", payload, "select=*", null);
      }
      if (table === "movies" || table === "series") {
        await replicateCatalog("insert", table, out.data);
      }
      if (COMMUNITY_TABLES.has(table)) {
        await replicateCommunity("POST", table, payload);
      }
      return json(res, 200, { data: out.data });
    }

    if (action === "upsert") {
      const out = await postgrestWrite("POST", table, payload, "on_conflict=" + (body.on_conflict || "") + "&select=" + (select || "*"), "resolution=merge-duplicates,return=representation");
      if (!out.ok && /no unique or exclusion constraint|on[ _]conflict|PGRST/i.test(String(out.error || ""))) {
        /* The table has no unique constraint on the conflict target (e.g.
           slug) — PostgREST refuses ON CONFLICT. Fall back to a safe
           check-by-slug update-or-insert so imports still land, surfacing
           every per-row error instead of aborting the batch. */
        const rows = Array.isArray(payload) ? payload : [payload];
        const saved = [];
        const writeErrors = [];
        for (const row of rows) {
          if (!row || typeof row !== "object") continue;
          const key = String(row.slug || row.title || "").trim();
          if (!key) { writeErrors.push("Row has no slug or title to match on"); continue; }
          const matchField = row.slug ? "slug" : "title";
          const lookup = matchField + "=eq." + encodeURIComponent(key) + "&select=id";
          let hit = await postgrest("GET", table, null, lookup);
          let hitTable = table;
          if (table === "movies" && (!hit.ok || !Array.isArray(hit.data) || !hit.data.length)) {
            /* Split tables: the row may live in `series` after the migration. */
            const sHit = await postgrest("GET", "series", null, lookup);
            if (sHit.ok && Array.isArray(sHit.data) && sHit.data.length) { hit = sHit; hitTable = "series"; }
          }
          if (hit.ok && Array.isArray(hit.data) && hit.data.length) {
            const u = await postgrestWrite("PATCH", hitTable, row, "id=eq." + encodeURIComponent(hit.data[0].id) + "&select=" + (select || "id"), "return=representation");
            if (u.ok && Array.isArray(u.data) && u.data.length) { saved.push.apply(saved, u.data); u.data.forEach(function (wRow) { wmFireTrigger(wRow, hitTable); }); }
            else writeErrors.push((u && u.error) || "Update matched 0 rows for " + key);
          } else {
            const i = await postgrestWrite("POST", table, row, "select=" + (select || "*"), "return=representation");
            if (i.ok && Array.isArray(i.data) && i.data.length) { saved.push.apply(saved, i.data); i.data.forEach(function (wRow) { wmFireTrigger(wRow, table); }); }
            else writeErrors.push((i && i.error) || "Insert saved 0 rows for " + key);
          }
        }
        if (writeErrors.length) {
          if (table === "movies" || table === "series") await replicateCatalog("sync", table, saved);
          return json(res, saved.length ? 200 : 400, { data: saved, saved: saved.length, writeErrors: writeErrors });
        }
        if (table === "movies" || table === "series") await replicateCatalog("sync", table, saved);
        return json(res, 200, { data: saved, saved: saved.length });
      }
      if (!out.ok) return json(res, 400, { error: out.error });
      if (table === "movies" || table === "series") await replicateCatalog("sync", table, out.data);
      if (COMMUNITY_TABLES.has(table) && body.on_conflict && !/^id(\b|=)/.test(String(body.on_conflict))) {
        await replicateCommunity("POST", table, payload, null, "on_conflict=" + body.on_conflict + "&resolution=merge-duplicates");
      }
      return json(res, 200, { data: out.data });
    }

    if (action === "update") {
      if (!match || typeof match !== "object" || !Object.keys(match).length) {
        return json(res, 400, { error: "Update requires a match filter" });
      }
      const out = await postgrestWrite("PATCH", table, payload, matchToQuery(match) + "&select=" + (select || "*"), "return=representation");
      if (!out.ok) return json(res, 400, { error: out.error });
      (Array.isArray(out.data) ? out.data : []).forEach(function (row) { wmFireTrigger(row, table); });
      if (table === "vip_tokens") {
        /* Portal device approve / unbind: replicate the token patch everywhere,
           keyed by the row's code (auto-increment ids differ per server). */
        const codeHit = await postgrest("GET", "vip_tokens", null, matchToQuery(match) + "&select=code&limit=1");
        const code = codeHit.ok && Array.isArray(codeHit.data) && codeHit.data[0] ? codeHit.data[0].code : (payload && payload.code);
        if (code) await replicateVip("PATCH", "vip_tokens", payload, "code=" + safeEq(code), null);
      }
      if (table === "movies" || table === "series") {
        await replicateCatalog("update", table, out.data, payload);
      }
      if (COMMUNITY_TABLES.has(table)) {
        await replicateCommunity("PATCH", table, payload, match);
      }
      /* Split tables: a movies update that matched nothing retries on the
         `series` table so portal edits keep working after the migration. */
      if (table === "movies" && (!Array.isArray(out.data) || !out.data.length)) {
        const sOut = await postgrestWrite("PATCH", "series", payload, matchToQuery(match) + "&select=" + (select || "*"), "return=representation");
        if (sOut.ok && Array.isArray(sOut.data) && sOut.data.length) {
          sOut.data.forEach(function (row) { wmFireTrigger(row, "series"); });
          await replicateCatalog("update", "series", sOut.data, payload);
          return json(res, 200, { data: sOut.data });
        }
      }
      return json(res, 200, { data: out.data });
    }

    if (action === "delete") {
      if (!match || typeof match !== "object" || !Object.keys(match).length) {
        return json(res, 400, { error: "Delete requires a match filter" });
      }
      const out = await postgrest("DELETE", table, null, matchToQuery(match) + "&select=" + (select || "*"), "return=representation");
      if (!out.ok) return json(res, 400, { error: out.error });
      if (table === "vip_tokens") {
        const code = Array.isArray(out.data) && out.data[0] ? out.data[0].code : null;
        if (code) await replicateVip("DELETE", "vip_tokens", null, "code=" + safeEq(code), null);
      }
      if (table === "movies" || table === "series") {
        await replicateCatalog("delete", table, out.data);
      }
      if (COMMUNITY_TABLES.has(table)) {
        await replicateCommunity("DELETE", table, null, match);
      }
      if (table === "movies" && (!Array.isArray(out.data) || !out.data.length)) {
        const sOut = await postgrest("DELETE", "series", null, matchToQuery(match) + "&select=" + (select || "*"), "return=representation");
        if (sOut.ok && Array.isArray(sOut.data) && sOut.data.length) {
          await replicateCatalog("delete", "series", sOut.data);
          return json(res, 200, { data: sOut.data });
        }
      }
      return json(res, 200, { data: out.data });
    }

    return json(res, 400, { error: "Invalid action" });
  } catch (err) {
    return json(res, 500, { error: "Internal server error" });
  }
};

/* Non-breaking export of scraper internals so scripts (build-rich-fallback)
   can reuse the exact same source parsing logic as the admin API. */
module.exports._catalogSync = { replicateCatalog: replicateCatalog };
module.exports._scraperHelpers = {
  oshakurStripTags,
  oshakurParsePage,
  yearFromSlugOrTitle,
  SRC_JUNK_TITLE,
  srcRealPoster,
  kinyaRefreshKey,
  kinyaFetch,
  kinyaNormalizeVideoUrl,
  kinyaDocFromRow,
  srcPageDoc,
  agasliveParsePost,
  SOURCE_BROWSER_HEADERS,
  cleanSrcUrl,
  extractSitemapUrls,
  fetchSourceHtml
};
