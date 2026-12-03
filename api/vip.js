// Visitor VIP endpoints. Token activation and payment history used to run as
// anonymous writes/reads on the vip_tokens and vip_subscribers tables, which
// also let anyone list every token code and reset device bindings. Now the
// visitor sends only their code/device and this function performs the lookup
// and binding server-side with the service role key.
const crypto = require("crypto");

const SUPABASE_URL = process.env.SUPABASE_URL || "https://tawnugozqkjukpchjehd.supabase.co";
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";

const TOKEN_PLANS = { 1: { label: "Daily Pass", amount: "500 RWF" }, 7: { label: "Weekly Pass", amount: "1,500 RWF" }, 30: { label: "Monthly Pass", amount: "2,000 RWF" }, 365: { label: "Annual Pass", amount: "10,000 RWF" } };

function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(obj));
}

async function rest(method, table, query, body, prefer) {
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
  return { ok: r.ok, status: r.status, data: data };
}

function safeEq(v) {
  return "eq." + encodeURIComponent(String(v));
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });
  if (!SERVICE_KEY) return json(res, 500, { error: "SUPABASE_SERVICE_ROLE_KEY is not configured in Vercel environment variables." });

  const { action, code, device } = req.body || {};
  const cleanCode = String(code || "").trim();
  const cleanDevice = String(device || "").trim();
  if (!cleanCode || !cleanDevice) return json(res, 400, { error: "Missing code or device" });

  try {
    if (action === "payments") {
      // A visitor sees only the payment rows recorded for their own device id.
      const prefix = "Device " + cleanDevice.slice(0, 10);
      const q = "select=created_at,pass,amount,expires&name=eq." + encodeURIComponent(prefix) + "&order=id.desc&limit=100";
      const out = await rest("GET", "vip_subscribers", q);
      if (!out.ok) return json(res, 500, { error: "Lookup failed" });
      return json(res, 200, { data: out.data || [] });
    }

    const out = await rest("GET", "vip_tokens", "select=id,code,customer,days,activated_at,expires_at,device_id,extra_devices,pending_device&code=" + safeEq(cleanCode));
    const tok = Array.isArray(out.data) && out.data[0];
    if (!out.ok || !tok) return json(res, 200, { status: "not_found" });

    const approved = String(tok.extra_devices || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean);
    const expMs = tok.expires_at ? Date.parse(tok.expires_at) : 0;

    if (tok.activated_at && tok.device_id && tok.device_id !== cleanDevice && !approved.includes(cleanDevice)) {
      if (tok.pending_device !== cleanDevice) {
        await rest("PATCH", "vip_tokens", "id=" + safeEq(tok.id), { pending_device: cleanDevice });
      }
      return json(res, 200, { status: "bound", expires_at: tok.expires_at || null });
    }

    if (!tok.activated_at || !expMs) {
      const newExp = new Date(Date.now() + (tok.days || 1) * 86400000);
      const plan = TOKEN_PLANS[tok.days] || { label: (tok.days || 1) + " Days", amount: "" };
      const upd = await rest("PATCH", "vip_tokens", "id=" + safeEq(tok.id), {
        activated_at: new Date().toISOString(),
        expires_at: newExp.toISOString(),
        device_id: cleanDevice
      });
      if (!upd.ok) return json(res, 500, { error: "Activation failed" });
      await rest("POST", "vip_subscribers", [{
        name: tok.customer || ("Device " + cleanDevice.slice(0, 10)),
        pass: "\uD83D\uDC51 " + plan.label + " (Token " + tok.code + ")",
        amount: plan.amount,
        expires: newExp.toISOString().split("T")[0]
      }]);
      return json(res, 200, { status: "activated", expires_at: newExp.toISOString(), plan: plan });
    }

    return json(res, 200, { status: "ok", expires_at: tok.expires_at, plan: TOKEN_PLANS[tok.days] || { label: (tok.days || 1) + " Days", amount: "" } });
  } catch (err) {
    return json(res, 500, { error: "Internal server error" });
  }
};
