// Server-side admin write proxy. The Owner Portal / studio UI send their PIN in
// the x-admin-pin header; verified here with a constant-time comparison, then
// the write runs against Supabase using the service role key (bypasses RLS).
// The service key and PIN never reach the browser.
const crypto = require("crypto");

const SUPABASE_URL = process.env.SUPABASE_URL || "https://tawnugozqkjukpchjehd.supabase.co";
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
const ADMIN_PIN = process.env.ADMIN_PIN || "";

const ALLOWED_TABLES = new Set([
  "movies", "dubbers", "ads", "notifications", "comments", "likes", "ratings",
  "vip_tokens", "vip_subscribers", "vip_grants", "tournament_players", "tournament_hits"
]);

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

async function postgrest(method, table, body, query, prefer) {
  const headers = {
    apikey: SERVICE_KEY,
    Authorization: "Bearer " + SERVICE_KEY,
    "Content-Type": "application/json"
  };
  if (prefer) headers.Prefer = prefer;
  const url = SUPABASE_URL + "/rest/v1/" + table + (query ? "?" + query : "");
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

module.exports = async (req, res) => {
  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });
  if (!SERVICE_KEY) return json(res, 500, { error: "SUPABASE_SERVICE_ROLE_KEY is not configured in Vercel environment variables." });
  if (!ADMIN_PIN) return json(res, 500, { error: "ADMIN_PIN is not configured in Vercel environment variables." });
  if (!verifyPin(req.headers["x-admin-pin"], ADMIN_PIN)) return json(res, 401, { error: "Invalid admin PIN" });

  const { action, table, payload, match, select, order, limit } = req.body || {};

  if (action === "verify") return json(res, 200, { ok: true });
  if (!ALLOWED_TABLES.has(table)) return json(res, 400, { error: 'Table "' + table + '" is not permitted' });

  try {
    if (action === "select") {
      const p = new URLSearchParams();
      p.set("select", select || "*");
      if (order) p.set("order", order);
      if (limit) p.set("limit", String(parseInt(limit, 10) || 1000));
      const extra = matchToQuery(match);
      const qs = extra ? p.toString() + "&" + extra : p.toString();
      const out = await postgrest("GET", table, null, qs);
      if (!out.ok) return json(res, out.status, { error: out.error });
      return json(res, 200, { data: out.data || [] });
    }

    if (action === "insert") {
      const out = await postgrest("POST", table, payload, "select=" + (select || "*"), "return=representation");
      if (!out.ok) return json(res, 400, { error: out.error });
      return json(res, 200, { data: out.data });
    }

    if (action === "upsert") {
      const out = await postgrest("POST", table, payload, "on_conflict=" + (req.body.on_conflict || "") + "&select=" + (select || "*"), "resolution=merge-duplicates,return=representation");
      if (!out.ok) return json(res, 400, { error: out.error });
      return json(res, 200, { data: out.data });
    }

    if (action === "update") {
      if (!match || typeof match !== "object" || !Object.keys(match).length) {
        return json(res, 400, { error: "Update requires a match filter" });
      }
      const out = await postgrest("PATCH", table, payload, matchToQuery(match) + "&select=" + (select || "*"), "return=representation");
      if (!out.ok) return json(res, 400, { error: out.error });
      return json(res, 200, { data: out.data });
    }

    if (action === "delete") {
      if (!match || typeof match !== "object" || !Object.keys(match).length) {
        return json(res, 400, { error: "Delete requires a match filter" });
      }
      const out = await postgrest("DELETE", table, null, matchToQuery(match) + "&select=" + (select || "*"), "return=representation");
      if (!out.ok) return json(res, 400, { error: out.error });
      return json(res, 200, { data: out.data });
    }

    return json(res, 400, { error: "Invalid action" });
  } catch (err) {
    return json(res, 500, { error: "Internal server error" });
  }
};
