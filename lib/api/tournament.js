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
    { name: "server1", url: e.SUPABASE_URL || e.NEXT_PUBLIC_SUPABASE_URL || "", key: e.SUPABASE_SERVICE_ROLE_KEY || e.SUPABASE_ANON_KEY || e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "" },
    { name: "server2", url: e.SUPABASE_2_URL, key: e.SUPABASE_2_SERVICE_ROLE_KEY || e.SUPABASE_2_KEY || e.SUPABASE_2_ANON_KEY },
    { name: "movies-mirror-2", url: e.SUPABASE_MOVIES_2_URL, key: e.SUPABASE_MOVIES_2_SERVICE_ROLE_KEY || e.SUPABASE_MOVIES_2_KEY },
    { name: "series-mirror-2", url: e.SUPABASE_SERIES_2_URL, key: e.SUPABASE_SERIES_2_SERVICE_ROLE_KEY || e.SUPABASE_SERIES_2_KEY }
  ].filter(function (n) { return n.url && n.key; }).map(function (n) {
    return { name: n.name, url: String(n.url).replace(/\/+$/, ""), key: n.key };
  });
}

function primary() {
  return nodeList()[0];
}

async function nodeFetch(node, method, table, body, query, prefer) {
  const url = node.url + "/rest/v1/" + table + (query ? "?" + query : "");
  const r = await fetch(url, {
    method: method,
    headers: {
      apikey: node.key,
      Authorization: "Bearer " + node.key,
      "Content-Type": "application/json",
      Prefer: prefer || (method === "GET" ? undefined : "return=minimal")
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000)
  });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
  const contentRange = r.headers.get("content-range") || "";
  const counted = parseInt(contentRange.split("/")[1], 10);
  return { ok: r.ok, status: r.status, data: data, count: Number.isFinite(counted) ? counted : null };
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

const commentRate = new Map();
const socialRatingsCache = new Map();

function cleanSocialText(value, max) {
  return String(value == null ? "" : value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);
}

async function handleRate(req, res, body) {
  const movie = cleanSocialText(body.movie, 300);
  const device = cleanSocialText(body.device, 80);
  const value = Number(body.value);
  if (!movie || !device || !Number.isInteger(value) || value < 2 || value > 10 || value % 2 !== 0) {
    return json(res, 400, { ok: false, error: "A valid movie, device, and rating are required." });
  }
  const natural = "movie=eq." + encodeURIComponent(movie) + "&device=eq." + encodeURIComponent(device);
  const removed = await replicateAll("DELETE", "ratings", null, natural);
  if (!removed.ok) return json(res, 502, { ok: false, error: "Could not update your rating." });
  const saved = await replicateAll("POST", "ratings", [{ movie, device, value }]);
  if (!saved.ok) return json(res, 502, { ok: false, error: "Could not save your rating." });
  return json(res, 200, { ok: true, value });
}

async function handleComment(req, res, body) {
  const movie = cleanSocialText(body.movie, 300);
  const name = cleanSocialText(body.name, 80) || "Guest";
  const text = cleanSocialText(body.text, 1000);
  const device = cleanSocialText(body.device, 80);
  const parent = body.parent == null || body.parent === "" ? null : Number(body.parent);
  if (!movie || !text || (parent != null && (!Number.isInteger(parent) || parent <= 0))) {
    return json(res, 400, { ok: false, error: "A movie and non-empty comment are required." });
  }
  const hash = visitorHash(req, device);
  const now = Date.now();
  const previous = commentRate.get(hash) || 0;
  if (now - previous < 10000) return json(res, 429, { ok: false, error: "Please wait a few seconds before commenting again." });
  commentRate.set(hash, now);
  if (commentRate.size > 1000) commentRate.clear();
  const saved = await replicateAll("POST", "comments", [{ movie, name, text, parent }]);
  if (!saved.ok) return json(res, 502, { ok: false, error: "Could not save your comment." });
  return json(res, 200, { ok: true });
}

async function handleSocialRead(req, res, body) {
  const action = String(body.action || "");
  const movie = cleanSocialText(body.movie, 300);
  const device = cleanSocialText(body.device, 80);
  const enc = encodeURIComponent;
  if (action === "ratings") {
    const cacheKey = movie || "*all*";
    const cached = socialRatingsCache.get(cacheKey);
    let rows = cached && Date.now() - cached.at < 1800000 ? cached.rows : null;
    if (!rows) {
      const query = movie
        ? "movie=eq." + enc(movie) + "&select=movie,value,device&order=id.desc&limit=500"
        : "select=movie,value,device&order=id.desc&limit=2000";
      const result = await nodeFetch(primary(), "GET", "ratings", null, query);
      if (!result.ok) return json(res, 502, { error: "Ratings service unavailable." });
      rows = Array.isArray(result.data) ? result.data : [];
      socialRatingsCache.set(cacheKey, { rows, at: Date.now() });
      if (socialRatingsCache.size > 20) socialRatingsCache.clear();
    }
    const items = rows.map(function (row) {
      return { movie: row.movie, value: row.value, device: row.device === device ? device : "" };
    });
    return json(res, 200, { items });
  }
  if (!movie) return json(res, 400, { error: "Missing movie." });
  if (action === "like-state") {
    if (!device) return json(res, 400, { error: "Missing device." });
    const movieQuery = "movie=eq." + enc(movie) + "&select=id&limit=1";
    const [countResult, mine] = await Promise.all([
      nodeFetch(primary(), "GET", "likes", null, movieQuery, "count=exact"),
      nodeFetch(primary(), "GET", "likes", null, movieQuery + "&device=eq." + enc(device))
    ]);
    if (!countResult.ok || !mine.ok) return json(res, 502, { error: "Like service unavailable." });
    return json(res, 200, { count: countResult.count == null ? (countResult.data || []).length : countResult.count, liked: !!(mine.data && mine.data.length) });
  }
  if (action === "comments") {
    const baseFields = "id,movie,name,text,parent,is_pinned,created_at";
    const fields = baseFields + ",is_global_pinned";
    let result = await nodeFetch(primary(), "GET", "comments", null, "movie=eq." + enc(movie) + "&select=" + fields + "&order=id.desc&limit=200");
    if (!result.ok && result.status === 400) {
      result = await nodeFetch(primary(), "GET", "comments", null, "movie=eq." + enc(movie) + "&select=" + baseFields + "&order=id.desc&limit=200");
    }
    if (!result.ok) return json(res, 502, { error: "Comments service unavailable." });
    let globalResult = await nodeFetch(primary(), "GET", "comments", null, "is_global_pinned=eq.true&select=" + fields + "&order=id.desc&limit=1");
    let globalPin = globalResult.ok && globalResult.data && globalResult.data[0] ? globalResult.data[0] : null;
    if (!globalPin) {
      const fallback = await nodeFetch(primary(), "GET", "comments", null, "movie=eq." + enc("*global*") + "&select=" + baseFields + "&order=id.desc&limit=1");
      globalPin = fallback.ok && fallback.data && fallback.data[0] ? fallback.data[0] : null;
    }
    return json(res, 200, { items: result.data || [], globalPin });
  }
  return json(res, 400, { error: "Unknown social action" });
}

module.exports = async (req, res) => {
  try {
    if (req.method !== "POST") return json(res, 405, { error: "POST only" });
    const body = req.body || {};
    const action = String(body.action || "credit");
    if (action === "credit") return handleCredit(req, res, body);
    if (action === "join") return handleJoin(res, body);
    if (action === "like") return handleLike(res, body);
    if (action === "rate") return handleRate(req, res, body);
    if (action === "comment") return handleComment(req, res, body);
    if (action === "like-state" || action === "ratings" || action === "comments") return handleSocialRead(req, res, body);
    return json(res, 400, { error: "Unknown action" });
  } catch (err) {
    return json(res, 500, { credited: false, reason: "error" });
  }
};
