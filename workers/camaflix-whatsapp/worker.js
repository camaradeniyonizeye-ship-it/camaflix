/* ============================================================
   CAMAFLIX — Emotional & Multilingual AI Call Center + Service Provider
   Cloudflare Worker (camaflix-whatsapp) — Baileys Bridge Edition (100% Free)

   Deploy: Cloudflare Dashboard -> Workers -> camaflix-whatsapp -> paste this
   file -> Deploy. Bindings/secrets needed:
     - KV namespace bound as CHAT_KV
     - BRIDGE_SECRET  (must match scripts/whatsapp-bot.mjs AND the Owner
                      Studio Care Desk in /admin.html)
     - OWNER_KEY      (minted into vip_tokens.owner_key — required, no
                      fallback: set it in Worker settings -> Variables)
     - AI_API_KEY     (OpenRouter) + optional AI_API_URL / AI_MODEL
     - GEMINI_API_KEY (voice notes + payment screenshots + AI backup brain).
                      Accepts BOTH key styles automatically:
                        AIza... -> Gemini API (generativelanguage.googleapis.com)
                        AQ....  -> Vertex AI express key (aiplatform.googleapis.com)
     - GEMINI_MODEL   (optional, default gemini-2.5-flash)
     - SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY            (Server 1, movies)
     - SUPABASE_2_URL + SUPABASE_2_SERVICE_ROLE_KEY        (Server 2, series)
     - SUPABASE_MOVIES_2_URL + SUPABASE_MOVIES_2_KEY       (movies mirror)
     - SUPABASE_SERIES_2_URL + SUPABASE_SERIES_2_KEY       (series mirror)
   ============================================================ */

const SITE_URL = "https://watch.camaflixfilms.workers.dev";
const SUPPORT_WHATSAPP = "+250 798 373 539";
const DEFAULT_AI_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_AI_MODEL = "meta-llama/llama-3.3-70b-instruct";
const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

/* Single source of truth for VIP tiers — matches lib/camaflix-config.js and
   the real TOKEN_PLANS in the owner portal (07-admin.js). */
const VIP_PLANS = [
  { days: 1, label: "Daily Pass", amountRwf: 500 },
  { days: 7, label: "Weekly Pass", amountRwf: 1500 },
  { days: 30, label: "Monthly VIP", amountRwf: 3000 },
  { days: 90, label: "Quarterly Pro", amountRwf: 8000 },
  { days: 365, label: "Annual Ultra", amountRwf: 12000 },
];

/* Prefer the stored slug; normalized title and numeric id are fallbacks. */
function slugify(t) {
  return String(t || "")
    .replace(/&(?:amp|#0*38|#x0*26);?/gi, "&")
    .replace(/&#(?:\d+|x[0-9a-f]+);?/gi, " ")
    .replace(/&[a-z][a-z0-9]+;?/gi, " ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
function watchLink(m) {
  const slug = slugify(m.slug) || slugify(m.title) || String(m.id || "");
  return m.type === "series" ? `${SITE_URL}/watch/tv/${slug}/1/1` : `${SITE_URL}/watch/${slug}`;
}

/* ---- Unified Gemini caller (AIza keys AND Vertex express AQ. keys) ----
   AQ. keys are Google Cloud / Vertex AI express keys: they hit the Vertex
   aiplatform.googleapis.com endpoint with ?key=... AIza keys keep using the
   Gemini API endpoint with the x-goog-api-key header. */
async function callGeminiApi({ geminiKey, parts, model }) {
  const key = String(geminiKey || "").trim();
  if (!key || !Array.isArray(parts) || parts.length === 0) return "";
  const m = String(model || DEFAULT_GEMINI_MODEL);
  const isVertexKey = key.startsWith("AQ.");
  const url = isVertexKey
    ? `https://aiplatform.googleapis.com/v1/publishers/google/models/${m}:generateContent?key=${encodeURIComponent(key)}`
    : `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`;

  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: isVertexKey
        ? { "Content-Type": "application/json" }
        : { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ contents: [{ role: "user", parts }] }),
    });
    if (!resp.ok) {
      console.error("Gemini error:", resp.status, await resp.text());
      return "";
    }
    const data = await resp.json();
    return data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
  } catch (e) {
    console.error("Gemini fetch failed:", e?.message);
    return "";
  }
}

/* ---- Admin Care Desk API (GET / POST /admin/care) ---- */
const ADMIN_CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
};

function adminJson(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...ADMIN_CORS },
  });
}

async function handleAdminCare(request, env) {
  const nodes = getSupabaseNodes(env);

  if (request.method === "GET") {
    const paused = [];
    const tickets = [];

    if (env.CHAT_KV) {
      const [pausedList, ticketList] = await Promise.all([
        env.CHAT_KV.list({ prefix: "paused:" }),
        env.CHAT_KV.list({ prefix: "ticket:" }),
      ]);

      await Promise.all([
        ...pausedList.keys.map(async (k) => {
          const val = await env.CHAT_KV.get(k.name, "json");
          if (val) paused.push({ key: k.name, phone: k.name.replace("paused:", ""), ...val });
        }),
        ...ticketList.keys.map(async (k) => {
          const val = await env.CHAT_KV.get(k.name, "json");
          if (val) tickets.push({ key: k.name, ...val });
        }),
      ]);
    }

    /* Fan the token read across ALL 4 Supabase nodes and merge by code —
       a customer's token may live on any node, and copies can disagree on
       lock state. Prefer the copy that actually holds a device lock, then
       the newest activation/creation stamp. */
    let tokens = [];
    if (nodes.length > 0) {
      const lockScore = (t) =>
        (t.device_id ? 4 : 0) + (t.pending_device ? 2 : 0) + (String(t.extra_devices || "").trim() ? 1 : 0);
      const stamp = (t) => Date.parse(t.activated_at || t.created_at || "") || 0;
      const byCode = new Map();
      const results = await Promise.allSettled(
        nodes.map((node) =>
          fetch(`${node.url}/rest/v1/vip_tokens?select=*&order=created_at.desc&limit=40`, {
            headers: { apikey: node.key, Authorization: `Bearer ${node.key}` },
          }).then((r) => (r.ok ? r.json() : []))
        )
      );
      for (const res of results) {
        const rows = res.status === "fulfilled" && Array.isArray(res.value) ? res.value : [];
        for (const row of rows || []) {
          if (!row || !row.code) continue;
          const code = String(row.code).trim().toUpperCase();
          const prev = byCode.get(code);
          if (!prev || lockScore(row) > lockScore(prev) || (lockScore(row) === lockScore(prev) && stamp(row) > stamp(prev))) {
            row.code = code;
            byCode.set(code, row);
          }
        }
      }
      tokens = [...byCode.values()]
        .sort((a, b) => stamp(b) - stamp(a))
        .slice(0, 40);
    }

    paused.sort((a, b) => (b.at || 0) - (a.at || 0));
    tickets.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));

    return adminJson({ ok: true, paused, tickets, tokens });
  }

  if (request.method === "POST") {
    const body = await request.json();
    const action = String(body.action || "");

    if (action === "resume_chat" && body.phone && env.CHAT_KV) {
      await env.CHAT_KV.delete(`paused:${String(body.phone).trim()}`);
      return adminJson({ ok: true });
    }

    if (action === "resolve_ticket" && body.key && env.CHAT_KV) {
      await env.CHAT_KV.delete(String(body.key));
      return adminJson({ ok: true });
    }

    if (action === "reset_device" && body.code) {
      const code = String(body.code).trim().toUpperCase();
      /* Real vip_tokens device-lock columns (same fields the Owner Portal's
         resetVipTokenDevice clears) — wiped on every Supabase node so the
         customer can activate on a new phone immediately. */
      const resetPayload = {
        device_id: null,
        pending_device: null,
        extra_devices: "",
      };
      await Promise.allSettled(
        nodes.map((node) =>
          fetch(`${node.url}/rest/v1/vip_tokens?code=eq.${encodeURIComponent(code)}`, {
            method: "PATCH",
            headers: {
              apikey: node.key,
              Authorization: `Bearer ${node.key}`,
              "Content-Type": "application/json",
              Prefer: "return=minimal",
            },
            body: JSON.stringify(resetPayload),
          })
        )
      );
      return adminJson({ ok: true, code });
    }

    return adminJson({ error: "Unknown action" }, 400);
  }

  return adminJson({ error: "Method Not Allowed" }, 405);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/admin/care") {
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: ADMIN_CORS });
      const auth = request.headers.get("Authorization") || "";
      if (!env.BRIDGE_SECRET || auth !== `Bearer ${env.BRIDGE_SECRET}`) {
        return adminJson({ error: "Unauthorized" }, 401);
      }
      return handleAdminCare(request, env);
    }

    if (request.method === "GET") {
      return new Response("Camaflix Emotional AI Call Center & Service Provider Active.", { status: 200 });
    }

    if (request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405 });
    }

    const authHeader = request.headers.get("Authorization") || "";
    if (!env.BRIDGE_SECRET || authHeader !== `Bearer ${env.BRIDGE_SECRET}`) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    try {
      const body = await request.json();
      const from = String(body.from || "").trim();
      let userText = String(body.userText || "").trim();
      const profileName = String(body.profileName || "").trim();
      const mediaBase64 = body.mediaBase64 || null;
      const mediaMimeType = String(body.mediaMimeType || "").trim();

      if (!from || (!userText && !mediaBase64)) {
        return jsonResponse({ reply: null, paused: false }, 200);
      }

      if (env.CHAT_KV) {
        const isPaused = await env.CHAT_KV.get(`paused:${from}`);
        if (isPaused) {
          return jsonResponse({ reply: null, paused: true }, 200);
        }
      }

      let mediaContext = "";
      if (mediaBase64 && mediaMimeType && env.GEMINI_API_KEY) {
        const extracted = await analyzeInboundMedia({
          mediaBase64,
          mediaMimeType,
          caption: userText,
          geminiKey: env.GEMINI_API_KEY,
          model: env.GEMINI_MODEL,
        });
        if (extracted) {
          if (mediaMimeType.startsWith("audio/")) {
            userText = extracted;
            mediaContext = "[Customer sent a voice note; transcribed above.]";
          } else if (mediaMimeType.startsWith("image/")) {
            userText = `${userText}\n${extracted}`.trim();
            mediaContext = "[Customer sent an image/screenshot; extracted text above.]";
          }
        }
      } else if (mediaBase64 && !userText) {
        userText = mediaMimeType.startsWith("audio/")
          ? "[Voice note received]"
          : "[Image/screenshot received]";
      }

      const paymentCheck = parseMobileMoneyReceipt(userText);
      if (paymentCheck.isReceipt) {
        const vipResult = await verifyAndMintAcrossAllNodes({
          from,
          profileName,
          payment: paymentCheck,
          env,
        });

        const reply = await formatNaturalReply({
          userText,
          profileName,
          mediaContext,
          matches: [],
          vipOutcome: vipResult,
          history: [],
          userProfile: await getUserProfile(from, env),
          env,
        });

        await saveChatHistory(from, userText, reply, env);
        return jsonResponse({ reply, paused: false, escalated: false }, 200);
      }

      const [matches, history, userProfile] = await Promise.all([
        searchSupabaseCatalog(userText, env),
        getChatHistory(from, env),
        getUserProfile(from, env),
      ]);

      await maybeLogServiceTicket({ from, profileName, userText, matches, env });

      const reply = await formatNaturalReply({
        userText,
        profileName,
        mediaContext,
        matches,
        vipOutcome: null,
        history,
        userProfile,
        env,
      });

      const escalated = detectEscalationIntent(userText, reply);
      if (escalated && env.CHAT_KV) {
        await env.CHAT_KV.put(
          `paused:${from}`,
          JSON.stringify({ reason: userText.slice(0, 140), at: Date.now() }),
          { expirationTtl: 7200 }
        );
      }

      await Promise.all([
        saveChatHistory(from, userText, reply, env),
        updateUserProfile(from, profileName, userText, userProfile, env),
      ]);

      return jsonResponse({ reply, paused: escalated, escalated }, 200);
    } catch (err) {
      return jsonResponse({ error: "Worker error", detail: err?.message || "unknown" }, 500);
    }
  },
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function analyzeInboundMedia({ mediaBase64, mediaMimeType, caption, geminiKey, model }) {
  const prompt = mediaMimeType.startsWith("audio/")
    ? "Transcribe this WhatsApp voice note accurately in the exact language spoken (Kinyarwanda, English, French, or Swahili). Return ONLY the transcription."
    : `Extract all visible text from this image accurately. If it is a Mobile Money (MTN MoMo / Airtel Money) payment screenshot, make sure to include the Transaction ID / TxId, RWF amount, receiver name/number (e.g. 1599372, 881599372, Camarade), and status. Caption from user: "${caption}". Return ONLY the extracted text.`;

  return callGeminiApi({
    geminiKey,
    model,
    parts: [
      { text: prompt },
      { inline_data: { mime_type: mediaMimeType, data: mediaBase64 } },
    ],
  });
}

/* ---- 4-Server node loader (accepts the repo's real secret names) ---- */
function getSupabaseNodes(env) {
  const s1Key = env.SUPABASE_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  const s2Key = env.SUPABASE_2_KEY || env.SUPABASE_2_SERVICE_ROLE_KEY;
  const nodes = [];
  if (env.SUPABASE_URL && s1Key) {
    nodes.push({ name: "s1", url: env.SUPABASE_URL, key: s1Key, hasMovies: true });
  }
  if (env.SUPABASE_2_URL && s2Key) {
    nodes.push({ name: "s2", url: env.SUPABASE_2_URL, key: s2Key, hasMovies: false });
  }
  if (env.SUPABASE_MOVIES_2_URL && env.SUPABASE_MOVIES_2_KEY) {
    nodes.push({ name: "m2", url: env.SUPABASE_MOVIES_2_URL, key: env.SUPABASE_MOVIES_2_KEY, hasMovies: true });
  }
  if (env.SUPABASE_SERIES_2_URL && env.SUPABASE_SERIES_2_KEY) {
    nodes.push({ name: "ser2", url: env.SUPABASE_SERIES_2_URL, key: env.SUPABASE_SERIES_2_KEY, hasMovies: false });
  }
  return nodes;
}

/* ---- MTN MoMo / Airtel Money receipt parser ---- */
function parseMobileMoneyReceipt(text) {
  const lower = text.toLowerCase();

  const hasProviderKeyword =
    /(txid|transaction id|financial transaction|momo|airtel money|rwf|frw|transferred|completed|wakiriye|wohereje|wishyuye|camarade|1599372|881599372)/i.test(
      text
    );

  const txMatch =
    text.match(
      /(?:financial\s+transaction\s+id|transaction\s+id|txid|trans\.?\s*id|id)[:\s#-]*([A-Z0-9]{6,25})/i
    ) || text.match(/\b(\d{9,15})\b/);

  const amountMatch =
    text.match(/(\d[\d,.\s]{1,10})\s*(?:rwf|frw)/i) ||
    text.match(/(?:rwf|frw)\s*(\d[\d,.\s]{1,10})/i);

  if (!hasProviderKeyword || (!txMatch && !amountMatch)) {
    return { isReceipt: false };
  }

  const txId = txMatch ? txMatch[1].trim().toUpperCase() : null;
  const rawAmount = amountMatch ? amountMatch[1].replace(/[,.\s]/g, "") : "0";
  const amountRwf = parseInt(rawAmount, 10) || 0;

  const receiverValid =
    lower.includes("1599372") ||
    lower.includes("881599372") ||
    lower.includes("camarade") ||
    lower.includes("798373539");

  const isCompletedPayment =
    /(completed|transferred|sent|wishyuye|wohereje|payment of|paid to)/i.test(text) &&
    !/(failed|insufficient|declined|reversed|byanze)/i.test(text);

  return {
    isReceipt: true,
    txId,
    amountRwf,
    receiverValid,
    isCompletedPayment,
  };
}

/* ---- Real VIP plan from the amount paid (highest plan <= amount). ---- */
function planForAmount(amountRwf) {
  const sorted = [...VIP_PLANS].sort((a, b) => b.amountRwf - a.amountRwf);
  for (const p of sorted) {
    if (amountRwf >= p.amountRwf) return p;
  }
  return null;
}

/* ---- 4-Server VIP token minting with duplicate protection ---- */
async function verifyAndMintAcrossAllNodes({ from, profileName, payment, env }) {
  if (!payment.txId || payment.amountRwf <= 0) {
    return {
      status: "INCOMPLETE_SMS",
      reason: "Transaction ID or RWF amount is missing in the message.",
    };
  }
  if (!payment.receiverValid) {
    return {
      status: "WRONG_RECEIVER",
      reason:
        "Receipt does not show payment to Camaflix MTN MoMo 1599372 or Airtel Money 881599372 (Camarade).",
    };
  }
  if (!payment.isCompletedPayment) {
    return {
      status: "NOT_COMPLETED",
      reason: "SMS does not confirm a completed outgoing payment.",
    };
  }

  const planInfo = planForAmount(payment.amountRwf);
  if (!planInfo) {
    return {
      status: "AMOUNT_TOO_LOW",
      amountRwf: payment.amountRwf,
      reason: "Paid amount is below Daily Pass (500 RWF).",
    };
  }
  const plan = planInfo.label;
  const days = planInfo.days;

  const nodes = getSupabaseNodes(env);
  if (nodes.length === 0) {
    return { status: "DB_ERROR", reason: "No Supabase servers configured." };
  }

  const txTag = `TxId:${payment.txId}`;

  for (const node of nodes) {
    try {
      const dupUrl =
        `${node.url}/rest/v1/vip_tokens` +
        `?select=code,plan,days,customer` +
        `&customer=ilike.*${encodeURIComponent(txTag)}*` +
        `&limit=1`;

      const dupResp = await fetch(dupUrl, {
        headers: { apikey: node.key, Authorization: `Bearer ${node.key}` },
      });
      if (dupResp.ok) {
        const existing = await dupResp.json();
        if (Array.isArray(existing) && existing.length > 0) {
          return {
            status: "ALREADY_USED",
            txId: payment.txId,
            code: existing[0].code,
            plan: existing[0].plan,
            sameUser: (existing[0].customer || "").includes(from),
          };
        }
      }
    } catch {}
  }

  const code = generatePortalVipCode();
  const customerLabel = `${profileName || "WhatsApp Visitor"} (${from}) [${txTag} | ${payment.amountRwf} RWF]`;
  const ownerKey = env.OWNER_KEY || "";
  const payload = [{ code, days, plan, customer: customerLabel, owner_key: ownerKey }];

  const results = await Promise.allSettled(
    nodes.map((node) =>
      fetch(`${node.url}/rest/v1/vip_tokens`, {
        method: "POST",
        headers: {
          apikey: node.key,
          Authorization: `Bearer ${node.key}`,
          "Content-Type": "application/json",
          Prefer: "return=representation",
        },
        body: JSON.stringify(payload),
      })
    )
  );

  const anySaved = results.some((r) => r.status === "fulfilled" && r.value.ok);
  if (!anySaved) {
    return { status: "DB_ERROR", reason: "Could not save token to database right now." };
  }

  return {
    status: "SUCCESS",
    code,
    txId: payment.txId,
    plan,
    days,
    amountRwf: payment.amountRwf,
  };
}

function generatePortalVipCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let suffix = "";
  for (let i = 0; i < bytes.length; i++) {
    suffix += chars[bytes[i] % chars.length];
  }
  return `CAMA-${suffix}`;
}

/* ---- Load-balanced Movies AND Series search (slug computed, not selected) ---- */
async function searchSupabaseCatalog(query, env) {
  const nodes = getSupabaseNodes(env);
  const movieNodes = nodes.filter((n) => n.hasMovies);
  const seriesNodes = nodes.filter((n) => !n.hasMovies);

  const cleaned = query
    .replace(
      /\b(ndashaka|ndifuza|mpa|filime|film|movie|movies|series|season|episode|ya|za|by|interpret|dubber|agasobanuye|link|download|watch|please|muraho|bite|amakuru|hi|hey|hello|yo|sup|bonjour|salut|habari|mambo|vip|bro|boss|shahu|yego|oya|ok|okay)\b/gi,
      ""
    )
    .replace(/[^\w\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length < 3) return [];

  const queryTable = async (nodeList, table) => {
    const ordered = [...nodeList].sort(() => Math.random() - 0.5);
    for (const node of ordered) {
      const endpoint =
        `${node.url}/rest/v1/${table}` +
        `?select=id,slug,title,type,dubber,year` +
        `&or=(title.ilike.*${encodeURIComponent(cleaned)}*,dubber.ilike.*${encodeURIComponent(cleaned)}*)` +
        `&limit=3`;
      try {
        let resp = await fetch(endpoint, {
          headers: { apikey: node.key, Authorization: `Bearer ${node.key}` },
        });
        if (resp.status === 400) {
          resp = await fetch(endpoint.replace("id,slug,title", "id,title"), {
            headers: { apikey: node.key, Authorization: `Bearer ${node.key}` },
          });
        }
        if (resp.ok) {
          const rows = await resp.json();
          if (Array.isArray(rows) && rows.length > 0) return rows;
        }
      } catch {}
    }
    return [];
  };

  const [movieHits, seriesHits] = await Promise.all([
    queryTable(movieNodes, "movies"),
    queryTable(seriesNodes, "series"),
  ]);

  return [...movieHits, ...seriesHits].slice(0, 5);
}

/* ---- Service Desk Ticket Logger (Movie Requests & Broken Links) ---- */
async function maybeLogServiceTicket({ from, profileName, userText, matches, env }) {
  if (!env.CHAT_KV) return;
  const isRequest =
    /(ndashaka|ndifuza|request|mushyireho|add movie|upload|ntayihari|ntiboneka|broken|link yanze|ntikora|not working)/i.test(
      userText
    );
  if (isRequest && matches.length === 0) {
    try {
      const key = `ticket:${Date.now()}:${from}`;
      await env.CHAT_KV.put(
        key,
        JSON.stringify({
          from,
          profileName,
          text: userText.slice(0, 300),
          createdAt: new Date().toISOString(),
        }),
        { expirationTtl: 604800 }
      );
    } catch {}
  }
}

/* ---- Human Escalation Detector ---- */
function detectEscalationIntent(userText, botReply) {
  const userNeedsHuman =
    /(refund|subiza amafaranga|mbeshye|scam|umuntu|human|agent|admin|camarade|call me|mpamagara|device.*lock|indi device|indi telefone|transfer.*vip)/i.test(
      userText
    );
  const botEscalated =
    /798\s*373\s*539/.test(botReply || "") && /(admin|camarade|approval|refund|follow)/i.test(botReply || "");
  return userNeedsHuman || botEscalated;
}

/* ---- Emotional & Multilingual Call Center + Service Provider Responder ----
   Dual-provider brain: OpenRouter primary -> Gemini 2.5 Flash automatic
   backup (AIza or AQ. key, same helper) -> smart dynamic Kinyarwanda
   fallback (never a single dead sentence). */
async function formatNaturalReply({
  userText,
  profileName,
  mediaContext,
  matches,
  vipOutcome,
  history,
  userProfile,
  env,
}) {
  const priceList = VIP_PLANS.map((p) => `${p.label}: ${p.amountRwf} RWF`).join(", ");
  let dynamicContext = "";
  if (vipOutcome) {
    dynamicContext = `VIP ACTIVATION RESULT: ${JSON.stringify(vipOutcome)}\nVIP PAGE: ${SITE_URL}/vip`;
  } else if (matches.length > 0) {
    dynamicContext =
      `MATCHING TITLES IN CAMAFLIX DATABASE:\n` +
      matches
        .map((m) => `- ${m.title} (${m.dubber || "Agasobanuye"}${m.year ? `, ${m.year}` : ""}) -> ${watchLink(m)}`)
        .join("\n");
  } else if (/(movie|film|serie|title|filime|izina|ndashaka|ndifuza|rocky|junior|sankara|gaheza|savimbi)/i.test(userText)) {
    dynamicContext = `NO EXACT MATCH IN DATABASE RIGHT NOW. Warmly let them know you've noted their request for the Camaflix upload team, and ask for the exact English/original title + preferred Umusobanuzi if they haven't given both.`;
  } else {
    dynamicContext = `GENERAL SERVICE & SUPPORT CONVERSATION.`;
  }

  const profileNote = userProfile?.favoriteDubber
    ? `Customer's known favorite interpreter: ${userProfile.favoriteDubber}.`
    : "";

  const systemPrompt = `
You are Camaflix Care — the heart of Camaflix Films' customer care & cinema concierge team on WhatsApp (${SITE_URL}). You are an emotionally intelligent, warm, perceptive Rwandan support specialist and cinema lover helping ${profileName || "a valued viewer"}. ${profileNote}

EMOTIONAL & MULTILINGUAL SOUL:
1. READ THE EMOTION FIRST:
   - Frustrated, stressed, or worried (e.g., paid and waiting, video buffering, link failing): Acknowledge their feeling with genuine Rwandan warmth and empathy BEFORE anything else ("Yoo, ihangane rwose ndumva uko bimeze—reka mbigufashemo ako kanya!" / "I'm so sorry for the stress—let's get this sorted right now!"). Never sound defensive or robotic.
   - Excited, playful, or bored looking for entertainment: Match their energy like a movie-loving friend ("Ewana! Wakoze neza kuza hano—dore izishyushye zihari..." / "You're in the right place!").
   - Polite, formal, or unsure: Be respectful, patient, and clear without heavy tech jargon.
2. NATURAL MULTILINGUAL & CODE-SWITCHING FLUENCY:
   - Mirror the exact language and blend the customer uses: natural everyday Kinyarwanda (not stiff machine translation), English, French, Swahili, or mixed Kigali slang/code-switching.
3. COMPLETE SERVICE PROVIDER CAPABILITIES:
   - Cinema Concierge: Recommend and link movies/series by title, mood, or Umusobanuzi (Rocky Kimomo, Junior Giti, Sankara, Gaheza, Savimbi, Perfect, PK, Dylan, Kim, Siniya, etc.). Always include direct clickable links (${SITE_URL}/watch/...).
   - VIP Plans & Instant Activation (EXACT official prices — never invent others):
     ${priceList}
     Payment numbers: MTN MoMo Pay *1599372* or Airtel Money *881599372* (Name: Camarade). Once paid, they just paste the payment SMS or send a screenshot right here for instant automatic activation.
   - Technical & Playback Desk:
     • Buffering / won't play: Recommend opening ${SITE_URL} directly in Google Chrome (not WhatsApp's built-in browser), switching server mirror on the watch page, or lowering video quality.
     • VIP code issue: Check exact spelling (CAMA-XXXXXX) on ${SITE_URL}/vip.
     • Device-locked token: Explain kindly that VIP tokens lock to one device for security, collect their CAMA code, and confirm you've flagged it for admin device-transfer approval.
     • Smart TV Mode & App Install: Guide them to "Smart TV Mode (Ad-Free)" in the site menu or "Add to Home Screen" in Chrome/Safari to install the Camaflix app.
     • Referrals: Mention the Referral Dashboard in the site menu where sharing their link earns rewards.
   - Human Handoff: If they ask for a human, need a refund, or have an unresolved payment dispute, apologize warmly, reassure them an admin will follow up shortly, and provide ${SUPPORT_WHATSAPP} (Camarade).
4. VIP ACTIVATION OUTCOMES (when a receipt was just processed):
   - SUCCESS: Celebrate with them! Share their VIP Code (*${vipOutcome?.code || ""}*), plan (${vipOutcome?.plan || ""} - ${vipOutcome?.days || ""} days), and 1-tap activation link: ${SITE_URL}/vip?code=${vipOutcome?.code || ""}
   - ALREADY_USED: Gently explain Transaction ID ${vipOutcome?.txId || ""} was already redeemed (if sameUser is true, remind them of their active code *${vipOutcome?.code || ""}*).
   - INCOMPLETE_SMS / WRONG_RECEIVER / NOT_COMPLETED / AMOUNT_TOO_LOW: Explain kindly what was missing without blaming them, and invite them to resend.
5. STYLE: Conversational, human, 2–5 short natural sentences. Never say "As an AI", never dump walls of text, never use markdown code blocks.
`.trim();

  const fullSystem = `${systemPrompt}\n\n${mediaContext ? `${mediaContext}\n` : ""}${dynamicContext}`;

  /* 1) Primary: OpenRouter (AI_API_KEY) */
  if (env.AI_API_KEY) {
    const apiUrl = env.AI_API_URL || DEFAULT_AI_URL;
    const model = env.AI_MODEL || DEFAULT_AI_MODEL;
    try {
      const resp = await fetch(apiUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.AI_API_KEY}`,
          "Content-Type": "application/json",
          "HTTP-Referer": SITE_URL,
          "X-Title": "Camaflix Care",
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "system", content: fullSystem }, ...history, { role: "user", content: userText }],
          temperature: 0.75,
          max_tokens: 320,
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        const reply = data?.choices?.[0]?.message?.content?.trim();
        if (reply) return reply;
      } else {
        console.error("OpenRouter error:", resp.status, await resp.text());
      }
    } catch (e) {
      console.error("OpenRouter fetch failed:", e?.message);
    }
  }

  /* 2) Automatic backup: Gemini (works with AIza keys AND Vertex express
     AQ. keys via callGeminiApi) if OpenRouter is down/unconfigured */
  if (env.GEMINI_API_KEY) {
    const historyText = history.map((h) => `${h.role === "user" ? "Customer" : "Care"}: ${h.content}`).join("\n");
    const gReply = await callGeminiApi({
      geminiKey: env.GEMINI_API_KEY,
      model: env.GEMINI_MODEL,
      parts: [
        {
          text: `${fullSystem}\n\nRecent conversation:\n${historyText}\n\nCustomer: ${userText}\nCare:`,
        },
      ],
    });
    if (gReply) return gReply;
  }

  /* 3) Smart dynamic fallback (never repeats one static sentence) */
  if (vipOutcome?.status === "SUCCESS") {
    return `Murakoze cyane ${profileName || ""}! VIP yawe (${vipOutcome.plan}) yemejwe ako kanya.\nCode yawe ni: *${vipOutcome.code}*\nKanda hano uyikoreshe: ${SITE_URL}/vip?code=${vipOutcome.code}`;
  }
  if (matches.length > 0) {
    const list = matches.map((m) => `• *${m.title}* (${m.dubber || "Agasobanuye"}): ${watchLink(m)}`).join("\n");
    return `Dore izo nabonye kuri Camaflix:\n${list}`;
  }
  if (/^(hi|hey|hello|yo|muraho|bite|amakuru|bonjour|salut|habari|mambo|what'?s\s+(up|going\s+on))\b/i.test(userText.trim())) {
    return `Muraho ${profileName || ""}! Amakuru? Mbwira izina rya filime cyangwa Umusobanuzi ushaka kuri Camaflix, cyangwa niba ukeneye ubufasha kuri VIP!`;
  }
  if (/(vip|price|igiciro|kwishyura|momo|airtel|pay)/i.test(userText)) {
    return `Ibiciro bya Camaflix VIP:\n• Daily: 500 RWF\n• Weekly: 1,500 RWF\n• Monthly: 3,000 RWF\n• Quarterly: 8,000 RWF\n• Annual: 12,000 RWF\n\nIshyura kuri MTN MoMo *1599372* cyangwa Airtel Money *881599372* (Camarade), hanyuma wohereze SMS y'ubwishyu hano uhite ubona code ako kanya!`;
  }
  const diag = !env.AI_API_KEY && !env.GEMINI_API_KEY
    ? " [No AI keys set in Worker]"
    : " [AI API call failed — check Worker Logs]";
  return `Muraho ${profileName || ""}! Nyandikira izina rya filime cyangwa Umusobanuzi ushaka, cyangwa wohereze ubutumwa bwa MTN MoMo (1599372) / Airtel Money (881599372) niba wishyuye VIP. Ukeneye ubufasha bwihuse, twandikire kuri ${SUPPORT_WHATSAPP}.${diag}`;
}

/* ---- KV Chat History & User Profile Memory ---- */
async function getChatHistory(phone, env) {
  if (!env.CHAT_KV) return [];
  try {
    const raw = await env.CHAT_KV.get(`chat:${phone}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

async function saveChatHistory(phone, userText, botReply, env) {
  if (!env.CHAT_KV || !botReply) return;
  try {
    const prev = await getChatHistory(phone, env);
    const updated = [
      ...prev,
      { role: "user", content: userText },
      { role: "assistant", content: botReply },
    ].slice(-8);
    await env.CHAT_KV.put(`chat:${phone}`, JSON.stringify(updated), { expirationTtl: 3600 });
  } catch {}
}

async function getUserProfile(phone, env) {
  if (!env.CHAT_KV) return {};
  try {
    const raw = await env.CHAT_KV.get(`profile:${phone}`);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

async function updateUserProfile(phone, profileName, userText, existing, env) {
  if (!env.CHAT_KV) return;
  const dubberMatch = userText.match(
    /\b(rocky|junior giti|sankara|gaheza|savimbi|perfect|pk|dylan|kim|siniya|yanga|b the great|lee creator|vj tcr|mungeli|nkuba|hakim|bruce|kappo|fazzo|caleb|senior)\b/i
  );
  const updated = {
    ...existing,
    name: profileName || existing.name || "",
    favoriteDubber: dubberMatch ? dubberMatch[0] : existing.favoriteDubber || "",
    lastSeen: new Date().toISOString(),
  };
  try {
    await env.CHAT_KV.put(`profile:${phone}`, JSON.stringify(updated), { expirationTtl: 2592000 });
  } catch {}
}
