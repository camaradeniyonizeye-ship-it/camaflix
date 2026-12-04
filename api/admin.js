// Server-side endpoints in a single function (Vercel Hobby caps deployments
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
const handleRefreshPosters = require("../lib/refresh-posters");

const SUPABASE_URL = process.env.SUPABASE_URL || "https://tawnugozqkjukpchjehd.supabase.co";
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
const ADMIN_PIN = process.env.ADMIN_PIN || "";

const ALLOWED_TABLES = new Set([
  "movies", "dubbers", "ads", "notifications", "comments", "likes", "ratings",
  "vip_tokens", "vip_subscribers", "vip_grants", "tournament_players", "tournament_hits"
]);

const TOKEN_PLANS = { 1: { label: "Daily Pass", amount: "500 RWF" }, 7: { label: "Weekly Pass", amount: "1,500 RWF" }, 30: { label: "Monthly Pass", amount: "2,000 RWF" }, 365: { label: "Annual Pass", amount: "10,000 RWF" } };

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

function safeEq(v) {
  return "eq." + encodeURIComponent(String(v));
}

async function vipScope(res, reqBody) {
  const { action, code, device } = reqBody || {};
  const cleanCode = String(code || "").trim();
  const cleanDevice = String(device || "").trim();
  if (!cleanCode || !cleanDevice) return json(res, 400, { error: "Missing code or device" });

  try {
    if (action === "payments") {
      // A visitor sees only the payment rows recorded for their own device id.
      const prefix = "Device " + cleanDevice.slice(0, 10);
      const q = "select=created_at,pass,amount,expires&name=eq." + encodeURIComponent(prefix) + "&order=id.desc&limit=100";
      const out = await postgrest("GET", "vip_subscribers", null, q);
      if (!out.ok) return json(res, 500, { error: "Lookup failed" });
      return json(res, 200, { data: out.data || [] });
    }

    const out = await postgrest("GET", "vip_tokens", null, "select=id,code,customer,days,activated_at,expires_at,device_id,extra_devices,pending_device&code=" + safeEq(cleanCode));
    const tok = Array.isArray(out.data) && out.data[0];
    if (!out.ok || !tok) return json(res, 200, { status: "not_found" });

    const approved = String(tok.extra_devices || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean);
    const expMs = tok.expires_at ? Date.parse(tok.expires_at) : 0;

    if (tok.activated_at && tok.device_id && tok.device_id !== cleanDevice && !approved.includes(cleanDevice)) {
      if (tok.pending_device !== cleanDevice) {
        await postgrest("PATCH", "vip_tokens", { pending_device: cleanDevice }, "id=" + safeEq(tok.id));
      }
      return json(res, 200, { status: "bound", expires_at: tok.expires_at || null });
    }

    if (!tok.activated_at || !expMs) {
      const newExp = new Date(Date.now() + (tok.days || 1) * 86400000);
      const plan = TOKEN_PLANS[tok.days] || { label: (tok.days || 1) + " Days", amount: "" };
      const upd = await postgrest("PATCH", "vip_tokens", {
        activated_at: new Date().toISOString(),
        expires_at: newExp.toISOString(),
        device_id: cleanDevice
      }, "id=" + safeEq(tok.id));
      if (!upd.ok) return json(res, 500, { error: "Activation failed" });
      await postgrest("POST", "vip_subscribers", [{
        name: tok.customer || ("Device " + cleanDevice.slice(0, 10)),
        pass: "\uD83D\uDC51 " + plan.label + " (Token " + tok.code + ")",
        amount: plan.amount,
        expires: newExp.toISOString().split("T")[0]
      }], "select=*", "return=representation");
      return json(res, 200, { status: "activated", expires_at: newExp.toISOString(), plan: plan });
    }

    return json(res, 200, { status: "ok", expires_at: tok.expires_at, plan: TOKEN_PLANS[tok.days] || { label: (tok.days || 1) + " Days", amount: "" } });
  } catch (err) {
    return json(res, 500, { error: "Internal server error" });
  }
}

module.exports = async (req, res) => {
  // Weekly TMDB poster refresh (see lib/refresh-posters.js). Reached directly
  // at /api/refresh-posters through a vercel.json rewrite, or as
  // /api/admin?action=refresh_posters. Accepts Vercel Cron's Bearer secret or
  // the Owner Portal's x-admin-pin header, on GET or POST.
  const u = new URL(req.url || "/", "http://localhost");
  if (u.pathname === "/api/refresh-posters" || (u.pathname === "/api/admin" && u.searchParams.get("action") === "refresh_posters")) {
    return handleRefreshPosters(req, res);
  }

  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });
  if (!SERVICE_KEY) return json(res, 500, { error: "SUPABASE_SERVICE_ROLE_KEY is not configured in Vercel environment variables." });

  const body = req.body || {};

  if (body.scope === "vip") return vipScope(res, body);

  if (!ADMIN_PIN) return json(res, 500, { error: "ADMIN_PIN is not configured in Vercel environment variables." });
  if (!verifyPin(req.headers["x-admin-pin"], ADMIN_PIN)) return json(res, 401, { error: "Invalid admin PIN" });

  const { action, table, payload, match, select, order, limit } = body;

  if (action === "verify") return json(res, 200, { ok: true });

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
      const out = await postgrest("POST", table, payload, "on_conflict=" + (body.on_conflict || "") + "&select=" + (select || "*"), "resolution=merge-duplicates,return=representation");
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
