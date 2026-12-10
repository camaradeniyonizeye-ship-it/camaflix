/* /api/admin/passkeys — Owner Portal passkey sync, backed by Supabase.
   WebAuthn credentials and the passkeys_enabled toggle live in the
   admin_passkeys / admin_settings tables so every device (PC, phone, tablet)
   sees the same Owner Portal security state instead of per-browser
   localStorage. Reads need no PIN (a boolean + credential metadata only);
   every mutation requires the Owner PIN in the x-admin-pin header and runs
   with SUPABASE_SERVICE_ROLE_KEY (bypasses RLS). */
const crypto = require("crypto");

const SUPABASE_URL = process.env.SUPABASE_URL || "https://tawnugozqkjukpchjehd.supabase.co";
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
const ADMIN_PIN = process.env.ADMIN_PIN || "";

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
  return { ok: true, data: data };
}

async function readState(res) {
  const out = { enabled: false, passkeys: [] };
  const s = await postgrest("GET", "admin_settings", null, "select=key,value&key=eq.passkeys_enabled");
  if (!s.ok) return json(res, s.status, { error: s.error });
  if (Array.isArray(s.data) && s.data.length) out.enabled = String(s.data[0].value) === "true";
  const p = await postgrest("GET", "admin_passkeys", null, "select=credential_id,device_name,created_at&order=created_at.desc");
  if (!p.ok) return json(res, p.status, { error: p.error });
  out.passkeys = Array.isArray(p.data) ? p.data : [];
  return json(res, 200, out);
}

module.exports = async (req, res) => {
  if (require("../shield").blocked(req)) { res.statusCode = 403; res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.end("Forbidden"); return; }
  if (!SERVICE_KEY) return json(res, 500, { error: "SUPABASE_SERVICE_ROLE_KEY is not configured in Vercel environment variables." });

  if (req.method === "GET") return readState(res);
  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });

  if (!ADMIN_PIN) return json(res, 500, { error: "ADMIN_PIN is not configured in Vercel environment variables." });
  if (!verifyPin(req.headers["x-admin-pin"], ADMIN_PIN)) return json(res, 401, { error: "Invalid admin PIN" });

  const body = req.body || {};
  const action = String(body.action || "");

  if (action === "state") return readState(res);

  if (action === "set_enabled") {
    const enabled = !!body.enabled;
    const up = await postgrest("POST", "admin_settings", { key: "passkeys_enabled", value: enabled ? "true" : "false", updated_at: new Date().toISOString() }, "on_conflict=key", "resolution=merge-duplicates");
    if (!up.ok) return json(res, up.status, { error: up.error });
    if (!enabled) {
      const del = await postgrest("DELETE", "admin_passkeys", null, "credential_id=neq.");
      if (!del.ok) return json(res, del.status, { error: del.error });
    }
    return readState(res);
  }

  if (action === "register") {
    const credId = String(body.credential_id || "").trim();
    if (!credId) return json(res, 400, { error: "credential_id is required" });
    const row = {
      credential_id: credId,
      public_key: String(body.public_key || "").trim(),
      device_name: String(body.device_name || "Device").slice(0, 120),
      created_at: new Date().toISOString()
    };
    const up = await postgrest("POST", "admin_passkeys", row, "on_conflict=credential_id", "resolution=merge-duplicates");
    if (!up.ok) return json(res, up.status, { error: up.error });
    const en = await postgrest("POST", "admin_settings", { key: "passkeys_enabled", value: "true", updated_at: new Date().toISOString() }, "on_conflict=key", "resolution=merge-duplicates");
    if (!en.ok) return json(res, en.status, { error: en.error });
    return readState(res);
  }

  if (action === "remove") {
    const credId = String(body.credential_id || "").trim();
    if (!credId) return json(res, 400, { error: "credential_id is required" });
    const del = await postgrest("DELETE", "admin_passkeys", null, "credential_id=eq." + encodeURIComponent(credId));
    if (!del.ok) return json(res, del.status, { error: del.error });
    const left = await postgrest("GET", "admin_passkeys", null, "select=credential_id&limit=1");
    if (!left.ok) return json(res, left.status, { error: left.error });
    if (!Array.isArray(left.data) || !left.data.length) {
      const off = await postgrest("POST", "admin_settings", { key: "passkeys_enabled", value: "false", updated_at: new Date().toISOString() }, "on_conflict=key", "resolution=merge-duplicates");
      if (!off.ok) return json(res, off.status, { error: off.error });
    }
    return readState(res);
  }

  return json(res, 400, { error: "Invalid action" });
};
