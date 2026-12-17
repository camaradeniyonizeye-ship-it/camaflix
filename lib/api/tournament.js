/* Multi-node community endpoint (Weekend referral tournament + cloud likes).
   Replaces the old single-server writes: every registration, referral credit
   and like toggle is committed to Server 1 and replicated to ALL other
   configured nodes (Server 2 + both mirrors) in parallel (Promise.allSettled,
   awaited, 5s race), so mirrors serve the same community data as the
   primaries. Nodes missing a table (sync SQL not run there yet) fail
   silently without affecting the primary write.
   POST body: { action: "credit" (default) | "join" | "like", ... }
     credit: { ref, device_id, watch_seconds }  -> { credited }
     join:   { code, name, momo }               -> { joined, existing }
     like:   { movie, device, on }              -> { ok, liked, count }
   The referral-credit anti-farm rules are unchanged: >= 60s of real playback
   and one credit per visitor hash per 24 hours. */
const crypto = require("crypto");

function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(obj));
}

function nodeList() {
  const e = process.env;
  return [
    { name: "server1", url: e.SUPABASE_URL || e.NEXT_PUBLIC_SUPABASE_URL || "https://tawnugozqkjukpchjehd.supabase.co", key: e.SUPABASE_SERVICE_ROLE_KEY || e.SUPABASE_ANON_KEY || e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_yVYvE080G-suCy5cmjFPkw_iWxaKrGD" },
    { name: "server2", url: e.SUPABASE_2_URL, key: e.SUPABASE_2_SERVICE_ROLE_KEY || e.SUPABASE_2_ANON_KEY },
    { name: "movies-mirror-2", url: e.SUPABASE_MOVIES_2_URL, key: e.SUPABASE_MOVIES_2_SERVICE_ROLE_KEY || e.SUPABASE_MOVIES_2_KEY },
    { name: "series-mirror-2", url: e.SUPABASE_SERIES_2_URL, key: e.SUPABASE_SERIES_2_SERVICE_ROLE_KEY || e.SUPABASE_SERIES_2_KEY }
  ].filter(function (n) { return n.url && n.key; }).map(function (n) {
    return { name: n.name, url: String(n.url).replace(/\/+$/, ""), key: n.key };
  });
}

function primary() {
  return nodeList()[0];
}

async function nodeFetch(node, method, table, body, query) {
  const url = node.url + "/rest/v1/" + table + (query ? "?" + query : "");
  const r = await fetch(url, {
    method: method,
    headers: {
      apikey: node.key,
      Authorization: "Bearer " + node.key,
      "Content-Type": "application/json",
      Prefer: method === "GET" ? undefined : "return=minimal"
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000)
  });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
  return { ok: r.ok, status: r.status, data: data };
}

/* One write fanned out to every node in parallel; the primary's result wins. */
async function replicateAll(method, table, body, query) {
  const nodes = nodeList();
  const settled = await Promise.race([
    Promise.allSettled(nodes.map(function (n) { return nodeFetch(n, method, table, body, query); })),
    new Promise(function (res) { setTimeout(res, 5000); })
  ]);
  let ok = false;
  let failed = 0;
  if (Array.isArray(settled)) {
    settled.forEach(function (s, i) {
      const val = s.status === "fulfilled" ? s.value : null;
      if (i === 0) ok = !!(val && val.ok);
      else if (!val || !val.ok) failed++;
    });
  }
  if (failed) console.log("[community-sync] " + method + " " + table + " replicated to " + (nodes.length - failed) + "/" + nodes.length + " nodes (" + failed + " failed)");
  return { ok: ok };
}

function visitorHash(req, deviceId) {
  const fwd = String((req.headers && req.headers["x-forwarded-for"]) || "").split(",")[0].trim();
  const ua = String((req.headers && req.headers["user-agent"]) || "").trim();
  return crypto.createHash("sha256").update(fwd + "|" + ua + "|" + String(deviceId || "")).digest("hex");
}

async function handleCredit(req, res, body) {
  const ref = String(body.ref || "").trim().slice(0, 64);
  const deviceId = String(body.device_id || "").trim().slice(0, 80);
  const watchSeconds = Number(body.watch_seconds || 0);

  if (!ref || !deviceId) return json(res, 400, { credited: false, reason: "missing" });
  if (!isFinite(watchSeconds) || watchSeconds < 60) {
    /* Deliberately generic: farmers learn nothing about which check failed. */
    return json(res, 200, { credited: false, reason: "not_eligible" });
  }

  const hash = visitorHash(req, deviceId);
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const enc = encodeURIComponent;
  const recent = await nodeFetch(primary(), "GET", "tournament_hits", null,
    "device=eq." + enc(hash) + "&created_at=gte." + enc(since) + "&select=id&limit=1");
  if (!recent.ok) return json(res, 200, { credited: false, reason: "not_eligible" });
  if (Array.isArray(recent.data) && recent.data.length) {
    return json(res, 200, { credited: false, reason: "already_credited" });
  }

  const ins = await replicateAll("POST", "tournament_hits", [{ ref: ref, device: hash }]);
  if (!ins.ok) return json(res, 200, { credited: false, reason: "not_eligible" });
  return json(res, 200, { credited: true });
}

async function handleJoin(res, body) {
  const code = String(body.code || "").trim().slice(0, 64);
  const name = String(body.name || "").trim().slice(0, 80);
  const momo = String(body.momo || "").trim().slice(0, 40);
  if (!code || !name || !momo) return json(res, 400, { joined: false, error: "Name and MoMo number are required." });

  const existing = await nodeFetch(primary(), "GET", "tournament_players", null,
    "code=eq." + encodeURIComponent(code) + "&select=code&limit=1");
  if (!existing.ok) return json(res, 502, { joined: false, error: "Tournament service unavailable, try again." });
  if (Array.isArray(existing.data) && existing.data.length) {
    return json(res, 200, { joined: true, existing: true });
  }
  const ins = await replicateAll("POST", "tournament_players", [{ code: code, name: name, momo: momo }]);
  if (!ins.ok) return json(res, 502, { joined: false, error: "Could not save your registration, try again." });
  return json(res, 200, { joined: true, existing: false });
}

async function handleLike(res, body) {
  const movie = String(body.movie || "").trim().slice(0, 300);
  const device = String(body.device || "").trim().slice(0, 80);
  const on = !!body.on;
  if (!movie || !device) return json(res, 400, { ok: false, error: "Missing movie or device." });

  const enc = encodeURIComponent;
  const natural = "movie=eq." + enc(movie) + "&device=eq." + enc(device);
  if (on) {
    const existing = await nodeFetch(primary(), "GET", "likes", null, natural + "&select=id&limit=1");
    if (!existing.ok) return json(res, 502, { ok: false, error: "Like service unavailable, try again." });
    if (!(Array.isArray(existing.data) && existing.data.length)) {
      const ins = await replicateAll("POST", "likes", [{ movie: movie, device: device }]);
      if (!ins.ok) return json(res, 502, { ok: false, error: "Could not save your like, try again." });
    }
  } else {
    /* Natural key (movie+device), so the delete lands on every node —
       auto-increment ids differ per server and are never used here. */
    await replicateAll("DELETE", "likes", null, natural);
  }
  return json(res, 200, { ok: true, liked: on });
}

module.exports = async (req, res) => {
  try {
    if (req.method !== "POST") return json(res, 405, { error: "POST only" });
    const body = req.body || {};
    const action = String(body.action || "credit");
    if (action === "credit") return handleCredit(req, res, body);
    if (action === "join") return handleJoin(res, body);
    if (action === "like") return handleLike(res, body);
    return json(res, 400, { error: "Unknown action" });
  } catch (err) {
    return json(res, 500, { credited: false, reason: "error" });
  }
};
