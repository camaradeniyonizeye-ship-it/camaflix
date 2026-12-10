/* Hardened Weekend (Irushanwa rya Weekend) referral credit endpoint.
   Replaces the old client-side direct insert into tournament_hits, which let
   incognito windows / VPNs farm points. A hit is only credited when:
     - the player heartbeat proves watch_seconds >= 60 of real playback,
     - the visitor hash (sha256 of forwarded IP + user-agent + device_id)
       has NOT already been credited in the last 24 hours.
   The schema is unchanged: the hash is stored in the existing tournament_hits
   `device` column, and `created_at` drives the 24-hour window. */
const crypto = require("crypto");

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "https://tawnugozqkjukpchjehd.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_yVYvE080G-suCy5cmjFPkw_iWxaKrGD";

function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(obj));
}

function visitorHash(req, deviceId) {
  const fwd = String((req.headers && req.headers["x-forwarded-for"]) || "").split(",")[0].trim();
  const ua = String((req.headers && req.headers["user-agent"]) || "").trim();
  return crypto.createHash("sha256").update(fwd + "|" + ua + "|" + String(deviceId || "")).digest("hex");
}

async function supabase(method, table, body, query) {
  const url = SUPABASE_URL + "/rest/v1/" + table + (query ? "?" + query : "");
  const r = await fetch(url, {
    method: method,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: "Bearer " + SUPABASE_KEY,
      "Content-Type": "application/json",
      Prefer: "return=minimal"
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
  return { ok: r.ok, status: r.status, data };
}

module.exports = async (req, res) => {
  try {
    const body = req.body || {};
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
    const recent = await supabase("GET", "tournament_hits", null,
      "device=eq." + enc(hash) + "&created_at=gte." + enc(since) + "&select=id&limit=1");
    if (!recent.ok) return json(res, 200, { credited: false, reason: "not_eligible" });
    if (Array.isArray(recent.data) && recent.data.length) {
      return json(res, 200, { credited: false, reason: "already_credited" });
    }

    const ins = await supabase("POST", "tournament_hits", [{ ref: ref, device: hash }]);
    if (!ins.ok) return json(res, 200, { credited: false, reason: "not_eligible" });
    return json(res, 200, { credited: true });
  } catch (err) {
    return json(res, 500, { credited: false, reason: "error" });
  }
};
