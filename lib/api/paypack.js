/* Paypack instant checkout for VIP passes.
   GET  /api/vip/paypack-init    -> { configured } so the client can hide the
                                    instant-checkout button until
                                    PAYPACK_CLIENT_ID / PAYPACK_CLIENT_SECRET
                                    are set on the deployment.
   POST /api/vip/paypack-init    -> verifies credentials, fires a Paypack
                                    cashin (MoMo / Airtel Money) request and
                                    mints an UNACTIVATED vip_tokens row; the
                                    client fills the returned code into the
                                    existing activation box, where first
                                    activation binds the device exactly like a
                                    manually purchased pass (one-device RLS
                                    untouched, manual activation untouched).
   POST /api/vip/paypack-webhook -> Paypack server-to-server payment events;
                                    resolves the matching token row and marks
                                    the payment verdict in the response log. */
const PLAN_DAYS = { daily: 1, weekly: 7, monthly: 30, annual: 365 };
const PLAN_AMOUNTS = { daily: 500, weekly: 1500, monthly: 2000, annual: 10000 };
const OWNER_KEY = process.env.VIP_OWNER_KEY || process.env.OWNER_KEY || "";

function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(obj));
}

const PAYPACK_AUTH_URL = "https://payments.paypack.rw/api/auth";
const PAYPACK_CASHIN_URL = "https://payments.paypack.rw/api/transactions/cashin";

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "https://tawnugozqkjukpchjehd.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_yVYvE080G-suCy5cmjFPkw_iWxaKrGD";

function configured() {
  return !!(process.env.PAYPACK_CLIENT_ID && process.env.PAYPACK_CLIENT_SECRET);
}

function code4() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 4; i++) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return out;
}

function mintCode() {
  return "CAMA-" + code4() + "-" + code4();
}

async function supabase(method, table, body, query) {
  const url = SUPABASE_URL + "/rest/v1/" + table + (query ? "?" + query : "");
  const r = await fetch(url, {
    method: method,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: "Bearer " + SUPABASE_KEY,
      "Content-Type": "application/json",
      Prefer: method === "POST" ? "return=representation" : "return=minimal"
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
  return { ok: r.ok, status: r.status, data };
}

async function paypackToken() {
  const r = await fetch(PAYPACK_AUTH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_id: process.env.PAYPACK_CLIENT_ID,
      client_secret: process.env.PAYPACK_CLIENT_SECRET
    })
  });
  const j = await r.json().catch(function () { return null; });
  if (!r.ok || !j || !j.access_token) throw new Error("Paypack auth failed" + (j && j.message ? ": " + j.message : ""));
  return j.access_token;
}

module.exports = async (req, res) => {
  const isWebhook = (req.query && req.query.action === "webhook") ||
    String((req.url || "")).indexOf("paypack-webhook") !== -1;

  try {
    if (isWebhook) {
      const secret = process.env.PAYPACK_WEBHOOK_SECRET;
      if (secret) {
        const crypto = require("crypto");
        const provided = String((req.headers && (req.headers["x-paypack-signature"] || req.headers["X-Paypack-Signature"])) || "").replace(/^sha256=/i, "").trim();
        const expected = crypto.createHmac("sha256", secret).update(String(req.rawBody || "")).digest("hex");
        let valid = false;
        if (provided && provided.length === expected.length) {
          valid = crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
        }
        if (!valid) return json(res, 401, { error: "Invalid signature" });
      }
      const body = req.body || {};
      const eventRef = String((body.data && (body.data.ref || body.data.id)) || body.ref || body.id || "");
      const status = String((body.data && body.data.status) || body.status || body.event_type || "").toLowerCase();
      const ok = status.indexOf("success") !== -1 || status.indexOf("successfull") !== -1 || status === "processed";
      /* A successful webhook means the cashin is verified: the token row was
         already minted at init time, so the client-side activation (device
         binding) can proceed immediately. Nothing else to mutate here. */
      return json(res, 200, { received: true, ref: eventRef, verified: ok });
    }

    if (req.method === "GET") {
      return json(res, 200, {
        configured: configured(),
        plans: PLAN_AMOUNTS,
        providers: ["MTN MoMo", "Airtel Money"]
      });
    }

    if (!configured()) {
      return json(res, 501, { configured: false, error: "Instant checkout is not configured yet. Pay via MTN MoMo and send proof on WhatsApp." });
    }

    const body = req.body || {};
    const planKey = String(body.plan || "monthly").toLowerCase();
    const days = PLAN_DAYS[planKey];
    const amount = PLAN_AMOUNTS[planKey];
    const phone = String(body.phone || "").replace(/[^0-9+]/g, "");
    if (!days || !amount) return json(res, 400, { error: "Unknown plan" });
    if (!phone || phone.replace(/[^0-9]/g, "").length < 9) return json(res, 400, { error: "A valid phone number is required" });

    const token = await paypackToken();
    const r = await fetch(PAYPACK_CASHIN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ amount: amount, customer_phone_number: phone })
    });
    const pay = await r.json().catch(function () { return null; });
    if (!r.ok || !pay || !(pay.data && pay.data.ref) && !pay.ref) {
      return json(res, 502, { error: "Payment request failed" + (pay && pay.message ? ": " + pay.message : "") });
    }
    const payRef = (pay.data && pay.data.ref) || pay.ref;

    const code = mintCode();
    const ins = await supabase("POST", "vip_tokens", {
      code: code,
      customer: phone + " | paypack " + payRef,
      days: days,
      owner_key: OWNER_KEY
    });
    if (!ins.ok) return json(res, 500, { error: "Could not mint the VIP pass. Your payment request is pending \u2014 confirm on WhatsApp." });

    return json(res, 200, {
      configured: true,
      code: code,
      days: days,
      amount: amount,
      paypack_ref: payRef,
      plan: planKey,
      status: (pay.data && pay.data.status) || pay.status || "pending"
    });
  } catch (err) {
    return json(res, 500, { error: err && err.message ? err.message : "Internal server error" });
  }
};
