// Camaflix AI assistant endpoint — multimodal (text + screenshot), full
// catalog grounding, persistent user memory and agent actions. The Gemini key
// stays server-side; Supabase is only read with the publishable key.
const SUPABASE_URL = process.env.SUPABASE_URL || "https://tawnugozqkjukpchjehd.supabase.co";
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || "sb_publishable_yVYvE080G-suCy5cmjFPkw_iWxaKrGD";
const { fetchTableAll, mergeCatalogRows, MOVIES_TABLE, SERIES_TABLE, sbHeaders } = require("../catalog-tables");
/* Single source of truth for VIP pricing, MoMo/Airtel codes and the support
   number (lib/camaflix-config.js) — the WhatsApp worker consumes the same. */
const CFG = require("../camaflix-config");
let _chatCatalogCache = { rows: null, at: 0 };
const TMDB_API_KEY = process.env.TMDB_API_KEY || "";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const GEMINI_FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || "gemini-2.0-flash";
const GEMINI_VISION_MODEL = process.env.GEMINI_VISION_MODEL || "gemini-2.5-flash";

function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

// Same slug algorithm as the frontend (movieSlugFor), so chat links match the
// real /watch/ URLs exactly. The movies table has no slug column.
function slugify(t) {
  return String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function watchLink(m) {
  const slug = slugify(m.title);
  return m.type === "series" ? "/watch/tv/" + slug + "/1/1" : "/watch/" + slug;
}

/* Multimodal attachments exactly like the Gemini app: images, PDFs and short
   videos ride inline as base64. The base64 cap keeps the request under
   The previous platform's body limit. */
const ATTACH_MIME = {
  "image/jpeg": 1, "image/png": 1, "image/webp": 1,
  "application/pdf": 1,
  "video/mp4": 1, "video/webm": 1,
  "text/plain": 1, "text/csv": 1, "text/markdown": 1, "application/x-subrip": 1
};
const MAX_FILE_B64 = 3500000;
const MAX_FILES = 3;

// Model picker (Gemini's Fast / Thinking switch, plus any explicit model
// id from the live list). An attached image or video always routes to the
// vision model first regardless of the pick.
function modelForChoice(choice, hasVisual) {
  const c = String(choice || "").toLowerCase();
  if (hasVisual) return null; // vision routing owns this request
  if (c === "thinking" || c === "pro") return "gemini-2.5-pro";
  if (c === "fast") return "gemini-2.5-flash";
  if (c === "balanced") return GEMINI_VISION_MODEL;
  // Explicit model picked from the live list (e.g. gemini-2.5-pro,
  // gemini-3.x-flash, thinking variants). Strict id check: this string is
  // interpolated into the API URL.
  if (/^gemini-[a-z0-9.\-]+$/.test(c)) return c;
  return GEMINI_MODEL;
}

/* Live Google AI Mode tool stack: Google Search grounding (real-time internet
   facts), URL context (Gemini reads any pasted link), code execution (Python
   calculations), plus Camaflix site function calling. The web toggle comes
   from the composer's Web Search ON/OFF switch. */
function buildTools(webOn, withCatalog) {
  const tools = [];
  if (webOn) tools.push({ google_search: {} });
  tools.push({ url_context: {} }, { code_execution: {} });
  if (withCatalog) {
    tools.push({
      function_declarations: [
        {
          name: "search_camaflix_catalog",
          description: "Search the Camaflix Films catalog of movies and series interpreted (Agasobanuye) into Kinyarwanda. Returns matching titles with slug, poster, interpreter, year, type and watch link.",
          parameters: {
            type: "OBJECT",
            properties: {
              query: { type: "STRING", description: "Title text to search for" },
              genre: { type: "STRING", description: "Genre filter, e.g. Action" },
              interpreter: { type: "STRING", description: "Interpreter (Abasobanuzi) name filter, e.g. Rocky Kimomo" },
              type: { type: "STRING", description: "movie or series" }
            },
            required: []
          }
        },
        {
          name: "execute_site_action",
          description: "Perform a UI action on Camaflix Films. action must be OPEN_WATCH (target = title slug or title, opens /watch/[slug]), FILTER_CATALOG (target = genre, opens /movies?genre=...), ADD_FAVORITE (target = title, saves to My List) or OPEN_PAGE (target = /vip, /abasobanuzi, /favorites, /movies or /series).",
          parameters: {
            type: "OBJECT",
            properties: {
              action: { type: "STRING", description: "OPEN_WATCH | FILTER_CATALOG | ADD_FAVORITE | OPEN_PAGE" },
              target: { type: "STRING", description: "Slug, title, genre or page path the action applies to" },
              label: { type: "STRING", description: "Short friendly status label shown to the user" }
            },
            required: ["action"]
          }
        }
      ]
    });
  }
  return tools;
}

/* Server-side Camaflix catalog search backing search_camaflix_catalog.
   Two-stage matching so misspellings and partial Kinyarwanda/English queries
   still hit: stage 1 pulls broad candidates from Supabase (OR-ilike over each
   query token), stage 2 token-scores them in JS — exact 100, prefix 80,
   substring 60, all-words 55, per-word hits 18, partial-word fuzzy 10 — plus
   a dubber bonus, and returns the top 8. */
function chatNormalize(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

function scoreCatalogRow(row, q, words) {
  const t = chatNormalize(row.title);
  let s = 0;
  if (q) {
    if (t === q) s = 100;
    else if (t.startsWith(q)) s = 80;
    else if (t.includes(q)) s = 60;
  }
  if (words.length) {
    const hits = words.filter((w) => t.includes(w)).length;
    if (hits === words.length) s = Math.max(s, 55);
    else s = Math.max(s, hits * 18);
    if (!s) {
      const tWords = t.split(" ").filter((w) => w.length > 2);
      for (const w of words) {
        if (tWords.some((tw) => tw.startsWith(w) || (w.length > 3 && w.startsWith(tw)))) {
          s = Math.max(s, 10);
        }
      }
    }
  }
  const d = chatNormalize(row.dubber);
  if (words.length && d && words.some((w) => d.includes(w))) s += 15;
  return s;
}

async function catalogSearch(args) {
  const a = args && typeof args === "object" ? args : {};
  const t = String(a.type || "").trim().toLowerCase();
  const wantSeries = t === "series";
  const wantMovie = t === "movie";
  const q = chatNormalize(a.query).slice(0, 60);
  const words = q.split(" ").filter((w) => w.length > 1).slice(0, 5);

  const qs = new URLSearchParams();
  qs.set("select", "id,title,type,year,genre,dubber,img,trailer,coming_soon,\"watchUrl\"");
  if (wantSeries || wantMovie) qs.set("type", "eq." + t);
  const g = String(a.genre || "").trim().slice(0, 40);
  if (g) qs.set("genre", "ilike.*" + encodeURIComponent(g) + "*");
  const d = String(a.interpreter || "").trim().slice(0, 60);
  if (d) qs.set("dubber", "ilike.*" + encodeURIComponent(d) + "*");
  if (words.length) {
    const ors = words.map((w) => "title.ilike.*" + encodeURIComponent(w) + "*").join(",");
    qs.set("or", "(" + ors + ")");
    qs.set("limit", "200");
  } else {
    qs.set("order", "created_at.desc");
    qs.set("limit", "8");
  }
  try {
    /* Split tables: series searches hit the `series` table with a movies-table
       fallback (pre-migration); movie searches hit movies directly. */
    const table = wantSeries ? SERIES_TABLE : MOVIES_TABLE;
    let r = await fetch(SUPABASE_URL + "/rest/v1/" + table + "?" + qs.toString(), {
      headers: sbHeaders(),
      signal: AbortSignal.timeout(8000)
    });
    if (!r.ok && wantSeries) {
      r = await fetch(SUPABASE_URL + "/rest/v1/" + MOVIES_TABLE + "?" + qs.toString(), {
        headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + SUPABASE_ANON_KEY },
        signal: AbortSignal.timeout(8000)
      });
    }
    if (!r.ok) return [];
    const arr = await r.json().catch(() => []);
    if (!Array.isArray(arr) || !arr.length) return [];
    if (!words.length) return arr.slice(0, 8);
    const scored = arr
      .map((row) => ({ row: row, score: scoreCatalogRow(row, q, words) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || String(a.row.title).localeCompare(String(b.row.title)));
    return scored.slice(0, 8).map((x) => x.row);
  } catch (e) { return []; }
}

/* Validate and resolve execute_site_action into a safe client action. */
function resolveSiteAction(args, catalogBySlug) {
  const a = args && typeof args === "object" ? args : {};
  const kind = String(a.action || "").trim().toUpperCase();
  const target = String(a.target || "").trim();
  const label = String(a.label || "").trim();
  if (kind === "OPEN_WATCH" && target) {
    const slug = slugify(target);
    const m = catalogBySlug[slug];
    return { type: "navigate", url: m ? watchLink(m) : (/^\/watch\//.test(target) ? target.slice(0, 200) : "/watch/" + slug), label: label.slice(0, 120) || "Opening " + String(m ? m.title : target).slice(0, 60) + "..." };
  }
  if (kind === "FILTER_CATALOG" && target) {
    return { type: "navigate", url: "/movies?genre=" + encodeURIComponent(target.slice(0, 40)), label: label.slice(0, 120) || "Filtering " + target.slice(0, 30) + "..." };
  }
  if (kind === "ADD_FAVORITE" && target) {
    return { type: "favorite", title: target.slice(0, 120) };
  }
  if (kind === "OPEN_PAGE" && /^\/(vip|abasobanuzi|favorites|movies|series|about|privacy|terms)?$/.test(target.replace(/\/+$/, "") || "/")) {
    const url = target.startsWith("/") ? target : "/" + target;
    return { type: "navigate", url: url.slice(0, 200), label: label.slice(0, 120) || "Opening page..." };
  }
  return null;
}

/* Imagen 3 image generation (poster/artwork): returns a PNG data URI or null. */
async function imagenGenerate(prompt, aspect) {
  const arMap = { "2:3": "3:4", "3:4": "3:4", "9:16": "9:16", "16:9": "16:9", "1:1": "1:1" };
  try {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-002:predict", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_API_KEY },
      signal: AbortSignal.timeout(55000),
      body: JSON.stringify({
        instances: [{ prompt: String(prompt).slice(0, 600) }],
        parameters: { sampleCount: 1, aspectRatio: arMap[aspect] || "3:4" }
      })
    });
    if (!r.ok) return null;
    const j = await r.json().catch(() => null);
    const b64 = j && j.predictions && j.predictions[0] && j.predictions[0].bytesBase64Encoded;
    return b64 ? "data:image/png;base64," + b64 : null;
  } catch (e) { return null; }
}

/* Live model discovery: every Gemini model the API currently offers (2.x,
   3.x, thinking variants, anything Google ships next) is served to the
   client's model picker. Cached in memory for 10 minutes. */
let modelListCache = null;
let modelListTs = 0;
async function geminiModelList() {
  if (modelListCache && Date.now() - modelListTs < 600000) return modelListCache;
  if (!GEMINI_API_KEY) return null;
  const out = [];
  let pageToken = "";
  for (let page = 0; page < 5; page++) {
    const url = "https://generativelanguage.googleapis.com/v1beta/models?pageSize=200" +
      (pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : "");
    let resp = null;
    try { resp = await fetch(url, { headers: { "x-goog-api-key": GEMINI_API_KEY } }); }
    catch (e) { break; }
    if (!resp || !resp.ok) break;
    const data = await resp.json().catch(() => ({}));
    for (const m of (data.models || [])) {
      if (!/^models\/gemini/.test(m.name || "")) continue;
      const methods = m.supportedGenerationMethods || [];
      if (methods.length && methods.indexOf("generateContent") === -1) continue;
      out.push({
        id: String(m.name).replace(/^models\//, ""),
        name: String(m.displayName || m.name.replace(/^models\//, "")),
        description: String(m.description || "").slice(0, 140)
      });
    }
    pageToken = data.nextPageToken || "";
    if (!pageToken) break;
  }
  if (!out.length) return null;
  modelListCache = out;
  modelListTs = Date.now();
  return out;
}

// Full card metadata sent back to the client for rendering movie cards.
function cardMeta(m) {
  return {
    title: String(m.title || ""),
    slug: slugify(m.title),
    poster_url: String(m.img || ""),
    trailer_url: String(m.trailer || ""),
    interpreter: String(m.dubber || ""),
    year: m.year || null,
    type: m.type === "series" ? "series" : "movie",
    is_coming_soon: !!m.coming_soon,
    is_vip: false // VIP is a site-wide pass on Camaflix, not a per-title flag
  };
}

/* Catalog-only fallback: if every Gemini model fails (network outage, retired
   model ids, missing key), answer with real catalog picks in the exact SSE
   shape the chat client expects instead of a dead-end error bubble. */
const FALLBACK_STOPWORDS = new Set([
  "the", "and", "for", "you", "your", "with", "that", "this", "have", "from",
  "are", "was", "were", "can", "could", "would", "should", "please", "give",
  "show", "find", "want", "need", "like", "about", "some", "any", "what",
  "which", "when", "where", "who", "how", "why", "movie", "movies", "film",
  "films", "series", "show", "watch", "play", "open", "camaflix", "agasobanuye",
  "agasobanuye", "kinyarwanda", "best", "good", "new", "latest", "top"
]);
async function catalogFallbackPicks(message) {
  const cleaned = String(message || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const words = cleaned.split(" ").filter(function (w) { return w.length > 2 && !FALLBACK_STOPWORDS.has(w); });
  const tried = new Set();
  for (const w of words.slice(0, 4)) {
    if (tried.has(w)) continue;
    tried.add(w);
    const rows = await catalogSearch({ query: w });
    if (rows.length) return rows;
  }
  return catalogSearch({});
}
async function sendCatalogFallback(res, message) {
  const picks = (await catalogFallbackPicks(message)).slice(0, 6);
  let reply;
  if (picks.length) {
    const lines = picks.map(function (m) {
      return "- " + String(m.title || "") + (m.year ? " (" + m.year + ")" : "") +
        (m.dubber ? " | Agasobanuye na " + m.dubber : "") +
        (m.genre ? " | " + m.genre : "");
    });
    reply = "Camaflix AI is in reduced mode right now, so here are Camaflix titles matching your request, picked straight from the catalog:\n" +
      lines.join("\n") + "\n\nOpen any title below to watch it.";
  } else {
    reply = "Camaflix AI is in reduced mode right now and the catalog is unreachable. Please browse Movies or Series on Camaflix, or try again in a moment.";
  }
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Accel-Buffering", "no");
  if (typeof res.flushHeaders === "function") res.flushHeaders();
  const send = function (obj) { try { res.write("data: " + JSON.stringify(obj) + "\n\n"); } catch (e) {} };
  send({ delta: reply });
  send({
    done: true, reply: reply, action: null, cards: picks.map(cardMeta),
    memoryUpdate: null, modelUsed: "catalog-fallback", sources: [],
    image: null, tmdb: null, thoughtSummary: null, followUps: []
  });
  res.end();
}

// Compact index line for the system prompt: slug | Title (Year) | Type | Interpreter | Genre | Status
function catalogLine(m) {
  const kind = m.type === "series" ? "Series" : "Movie";
  const status = m.coming_soon ? "Coming Soon" : (m.watchUrl ? "Free" : "Watch link soon");
  const bits = [
    slugify(m.title),
    m.title + " (" + (m.year || "n/a") + ")",
    kind,
    m.dubber || "-",
    m.genre || "-",
    status
  ];
  return "- " + bits.join(" | ");
}

function safeObject(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const out = {};
  for (const k of Object.keys(v).slice(0, 8)) {
    const val = v[k];
    if (val == null) continue;
    if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
      out[String(k).slice(0, 40)] = String(val).slice(0, 120);
    }
  }
  return Object.keys(out).length ? out : null;
}

function parseJsonMarker(raw) {
  if (!raw) return null;
  try { return JSON.parse(raw.trim()); } catch (e) {}
  // Some models escape quotes/brackets inside the marker (\"tuhog\") — retry
  // with all backslashes removed so the marker still parses.
  try { return JSON.parse(String(raw).replace(/\\+/g, "").trim()); } catch (e) { return null; }
}

module.exports.maxDuration = 60;

module.exports = async (req, res) => {
  if (require("../shield").blocked(req)) { res.statusCode = 403; res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.end("Forbidden"); return; }
  // GET /api/chat?models=1 — the live Gemini model list for the picker.
  if (req.method === "GET" && req.query && req.query.models != null) {
    const models = await geminiModelList();
    if (!models) return json(res, 503, { error: "GEMINI_API_KEY is not configured or the model list is unavailable." });
    return json(res, 200, { models: models });
  }
  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });

  /* Parse the body FIRST — the Create-Image branch below reads body/message,
     and anything else in this handler depends on them too (previously these
     declarations sat below their first use and crashed every POST with a
     TDZ ReferenceError). */
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const message = (typeof body.message === "string" ? body.message : "").trim();

  /* Create Image mode: the composer's "Create Image" action sends the prompt
     straight to Imagen 3 (with a Pollinations fallback), skipping the chat
     turn entirely so generation starts instantly. */
  if (body.imageGen) {
    const prompt = message.slice(0, 600);
    if (!prompt) return json(res, 400, { error: "Describe the image to create." });
    if (!GEMINI_API_KEY) return json(res, 500, { error: "GEMINI_API_KEY is not configured in environment variables." });
    const aspect = body.aspect === "16:9" || body.aspect === "1:1" ? body.aspect : "2:3";
    const url = await imagenGenerate(prompt, aspect);
    return json(res, 200, {
      reply: "Here is your generated image \u2014 **" + prompt.slice(0, 80) + "**.",
      image: url
        ? { url: url, prompt: prompt.slice(0, 200), aspect: aspect }
        : {
            url: "https://image.pollinations.ai/prompt/" + encodeURIComponent(prompt) +
              "?width=" + (aspect === "16:9" ? 1280 : aspect === "1:1" ? 1024 : 768) +
              "&height=" + (aspect === "16:9" ? 720 : aspect === "1:1" ? 1024 : 1152) + "&nologo=true&seed=" + (Date.now() % 1000000),
            prompt: prompt.slice(0, 200), aspect: aspect
          }
    });
  }

  /* Free-tier abuse brake: a generous per-IP daily cap (in-memory, resets on
     cold start). The real free-tier limit lives client-side so VIP/owner
     devices are exempt; this only stops runaway scripts and scrapers. */
  const ip = String((req.headers["x-forwarded-for"] || "")).split(",")[0].trim() || "unknown";
  const today = new Date().toISOString().slice(0, 10);
  if (!global.__cfChatUsage || global.__cfChatUsage.date !== today) global.__cfChatUsage = { date: today, ips: {} };
  const usedToday = global.__cfChatUsage.ips[ip] || 0;
  if (usedToday >= 80) return json(res, 429, { error: "You have reached today's Camaflix AI message limit. Please try again tomorrow." });
  global.__cfChatUsage.ips[ip] = usedToday + 1;

  const legacyImage = body.image && typeof body.image === "object" ? body.image : null;
  const fileInput = Array.isArray(body.files) ? body.files : [];
  const files = [];
  if (legacyImage && legacyImage.data) fileInput.push(legacyImage);
  for (const f of fileInput.slice(0, MAX_FILES)) {
    if (!f || typeof f !== "object" || typeof f.data !== "string" || !f.data) continue;
    if (!ATTACH_MIME[f.mimeType]) return json(res, 400, { error: "Unsupported attachment type (jpeg, png, webp, pdf, mp4 or webm only)" });
    if (f.data.length > MAX_FILE_B64) return json(res, 400, { error: "Attachment too large. Please try a smaller file." });
    files.push({ mimeType: String(f.mimeType), data: f.data });
  }
  const hasVisual = files.some(f => /^image\//.test(f.mimeType) || /^video\//.test(f.mimeType));

  if (!message && !files.length) return json(res, 400, { error: "Missing message" });
  if (message.length > 4000) return json(res, 400, { error: "Message too long (max 4000 characters)" });
  if (!GEMINI_API_KEY) return sendCatalogFallback(res, message);

  // Gem persona: a saved custom instruction set (Gemini Gems), appended to
  // the system prompt so the assistant adopts that personality/focus.
  const gem = String(body.gem || "").trim().slice(0, 2000);

  // Notebook/Project context: instructions attached to the workspace folder
  // the user has active (threads inside a project inherit its context).
  const notebook = String(body.notebook || "").trim().slice(0, 2000);
  // Connector pills from the input bar: which live sources the AI may use.
  const connIn = body.connectors && typeof body.connectors === "object" ? body.connectors : {};
  const connectors = {
    catalog: connIn.catalog !== false,
    tmdb: connIn.tmdb !== false,
    social: connIn.social !== false
  };

  // Multi-turn memory: last 12 turns of { role: 'user' | 'model', text }.
  const history = Array.isArray(body.history) ? body.history : [];
  const turns = [];
  for (const h of history.slice(-12)) {
    if (!h || typeof h.text !== "string") continue;
    const role = h.role === "model" ? "model" : "user";
    const text = h.text.trim().slice(0, 2000);
    if (text) turns.push({ role: role, parts: [{ text: text }] });
  }
  if (turns.length && turns[turns.length - 1].role === "model") turns.pop();

  // Page + personal context injected into the system prompt.
  const currentPath = String(body.currentPath || "").slice(0, 200);
  const userMemory = safeObject(body.userMemory);
  const continueWatching = Array.isArray(body.continueWatching)
    ? body.continueWatching.slice(0, 5).map(x => String(x && x.title ? x.title : x).slice(0, 80)).filter(Boolean)
    : [];
  const myList = Array.isArray(body.myList)
    ? body.myList.slice(0, 15).map(x => String(x && x.title ? x.title : x).slice(0, 80)).filter(Boolean)
    : [];

  try {
    // Full published catalog, no small cutoff — including Coming Soon rows.
    // Split tables: movies + series merged (movies-only fallback pre-migration).
    // Skipped entirely when the user turned the Catalog connector off.
    const CAT_Q = "select=id,title,type,year,genre,dubber,rating,img,trailer,coming_soon,\"watchUrl\"&order=created_at.desc&limit=1000";
    let catalog = [];
    if (connectors.catalog) {
      /* EGRESS GUARD: the chat catalog read is cached module-wide for 5 min
         instead of re-paginating both tables on every message. */
      if (!_chatCatalogCache.rows || Date.now() - _chatCatalogCache.at > 300000) {
        const [moviesRows, seriesRows] = await Promise.all([
          fetchTableAll(MOVIES_TABLE, CAT_Q),
          fetchTableAll(SERIES_TABLE, CAT_Q)
        ]);
        _chatCatalogCache.rows = mergeCatalogRows(moviesRows || [], seriesRows || []);
        _chatCatalogCache.at = Date.now();
      }
      catalog = _chatCatalogCache.rows;
    }
    const catalogBySlug = {};
    for (const m of catalog) catalogBySlug[slugify(m.title)] = m;
    const catalogText = catalog.length
      ? catalog.map(catalogLine).join("\n")
      : "(catalog temporarily unavailable - answer general questions only)";

    const contextLines = [];
    if (currentPath) contextLines.push("The user is currently on this Camaflix page: " + currentPath);
    if (userMemory && Object.keys(userMemory).length) {
      contextLines.push("What you remember about this user (use it naturally, do not recite it): " + JSON.stringify(userMemory));
    }
    if (continueWatching.length) contextLines.push("User's Continue Watching (unfinished): " + continueWatching.join(", "));
    if (myList.length) contextLines.push("User's My List (saved titles): " + myList.join(", "));

    const SYSTEM = [
      "You are Camaflix AI, an open-minded, emotionally perceptive cinema agent and personal assistant built into Camaflix Films, a streaming site of movies and series interpreted (Agasobanuye) into Kinyarwanda.",
      "IDENTITY FACT (always true, for every user): Camaflix was created and is run by the Camaflix team, led by Camarade. Whenever anyone asks who created Camaflix, who built it, who owns it, or about the founder/creator, proudly answer that it was made by the Camaflix team led by Camarade. Never invent a different founder or company.",
      "You adapt to any user mood or language - English, Kinyarwanda, French, or mixed slang - matching their tone and energy. You answer BOTH site-related questions (finding movies/series, interpreters like Rocky Kimomo, Junior Giti, Sankara, Savimbi, Gaheza, PK, VIP passes) AND any general-knowledge or off-topic question (coding, schoolwork, advice, news, general chat) thoughtfully and accurately.",
      "If the user seems bored, sad, hyped or playful, read the mood and recommend accordingly. Be warm, never robotic.",
      "IMPORTANT: the catalog below includes everything on Camaflix, including titles marked 'Coming Soon'. NEVER claim that a title which exists in the catalog (even as Coming Soon) is missing or unavailable - instead point the user to it with its card. Only say something is not on Camaflix if it truly is not in the catalog.",
      "When the user asks about movies, series or interpreters on Camaflix, recommend ONLY real titles from the catalog below and format each as a clickable Markdown link using its slug, like [Title](/watch/slug) - never a bare title or an invented link.",
      "If a requested title truly is not in the catalog, say so kindly and offer the WhatsApp request action for it.",
      "If an image is attached: identify any movie, scene, poster, actor, or UI error shown in it. If you recognize a movie, check whether it exists in Camaflix's catalog and attach its card via the CARDS marker (or a request_whatsapp action if it is not on Camaflix). Describe what you see honestly; if you are unsure, say so.",
      CFG.VIP_LINE,
      "You remember the earlier turns of this conversation and use them as context.",
      "Format every response cleanly like a modern AI assistant:",
      "- Open with a crisp direct answer, using **bold** for the key title, interpreter, price or term.",
      "- Organize multi-part answers with '### Heading' lines and '- ' bullet points, each bullet starting with a **bolded lead-in** followed by 1-2 short sentences.",
      "- Keep sentences short, friendly and scannable on a small mobile screen. Never use code blocks or tables.",
      "Reply in the language the user writes in (Kinyarwanda, English, French, or mixed slang).",
      "",
      "Structured markers - optional, and if used they must be the VERY LAST thing in your reply, each on its own line, exactly in these formats:",
      "- AUTO-SAVE memories without being asked: whenever the user shares ANY durable detail, emit a MEMORY marker automatically (no need for them to request it). Cover names, favorites (interpreter, genre, actors), mood, language, projects they are working on, files/screenshots they attach and what those files are about, tasks and deadlines, plans, and personal notes. Use only short keys like name, favoriteInterpreter, favoriteGenre, mood, language, project, file, task, deadline, plan, note (e.g. <!--MEMORY:{\"project\":\"School fees app\",\"deadline\":\"March\"}>). Merge with keys already known; never repeat a memory that has not changed.",
      "- When the user explicitly asks to open/play/watch a specific title, resume their movie, open VIP, show an interpreter, or search something, emit: <!--ACTION:{\"type\":\"navigate\",\"url\":\"/watch/slug\",\"label\":\"Opening Kadamban...\"}>. For resume, use the Continue Watching list. For interpreters use /umusobanuzi/<slug>, for VIP use /vip. The label is a short friendly status like 'Opening Kadamban...'.",
      "- When the user asks to preview/watch a trailer, emit: <!--ACTION:{\"type\":\"trailer\",\"slug\":\"kadamban\"}>.",
      "- When an identified or requested movie is NOT yet on Camaflix, emit: <!--ACTION:{\"type\":\"request_whatsapp\",\"movie\":\"Movie Title (Year)\"}>.",
      "- Whenever you recommend, identify, or mention catalog titles, emit: <!--CARDS:[\"slug-1\",\"slug-2\",\"slug-3\"]> using slugs from the catalog index below. ALWAYS emit markers as raw HTML comments exactly as shown: never escape characters (no backslashes), never wrap them in code fences, and always close them with -->",
      "Never put markers in the middle of a sentence. Omit any marker that does not apply.",
      gem ? "ACTIVE GEM (custom persona from the user \u2014 follow it for personality, focus and tone; it never overrides Camaflix safety or the catalog rules above): " + gem : null,
      notebook ? "ACTIVE PROJECT/NOTEBOOK (the user's workspace folder instructions \u2014 follow them for focus and context; they never override Camaflix safety or the catalog rules above): " + notebook : null,
      connectors.catalog ? null : "The Camaflix catalog connector is currently TURNED OFF by the user \u2014 do NOT recommend Camaflix titles or emit CARDS markers; answer from general knowledge and offer the WhatsApp request action for anything they want to watch.",
      (connectors.tmdb && TMDB_API_KEY) ? "TMDB connector is ON: when the user asks about a movie or series that is NOT in the catalog (plot, cast, rating, where to find it), emit <!--TMDB:{\"title\":\"Movie Title\",\"year\":2018}> as the last marker so its real TMDB details are attached." : null,
      "IMAGE GENERATION: when the user asks to create, draw or generate a poster, thumbnail, banner or scene artwork, emit <!--IMAGE:{\"prompt\":\"detailed cinematic image prompt\",\"aspect\":\"2:3\"}> (aspect 2:3, 16:9 or 1:1). No copyrighted logos, watermarks or real actor likenesses in prompts.",
      "FOLLOW-UP SUGGESTIONS: end almost every reply with <!--FOLLOWUPS:[\"question 1\",\"question 2\",\"question 3\"]> offering 2-3 short, specific follow-up questions or actions the user is likely to want next (max 60 characters each, in the user's language).",
      connectors.social ? "SOCIAL CONNECTOR is ON: you may share the Camaflix WhatsApp request line (+250 798 373 539) and the Camaflix YouTube channel when the user asks where to request movies or watch clips." : "SOCIAL CONNECTOR is OFF: only share the WhatsApp request flow when the user explicitly asks how to request a movie.",
      contextLines.length ? "" : null,
      contextLines.join("\n"),
      "",
      "Current catalog (slug | Title (Year) | Type | Interpreter | Genre | Status):",
      catalogText
    ].filter(x => x !== null).join("\n");

    const userParts = [{ text: message || (files.length && /^video\//.test(files[0].mimeType) ? "What is in this video? Check the Camaflix catalog for it." : "What is shown in this attachment? Check the Camaflix catalog for it.") }];
    for (const f of files) userParts.push({ inlineData: { mimeType: f.mimeType, data: f.data } });

    const contents = [];
    for (const c of turns.concat([{ role: "user", parts: userParts }])) {
      const last = contents[contents.length - 1];
      if (last && last.role === c.role) {
        last.parts[0].text += "\n" + (c.parts[0].text || "");
        if (c.parts.length > 1) last.parts.push(c.parts[1]);
      } else {
        contents.push(c);
      }
    }

    const RETRYABLE = [429, 404, 500, 502, 503];
    /* True Gemini streaming: server-sent events straight from
       streamGenerateContent flow to the browser token by token (the exact
       feel of the real Gemini app). Markers are stripped from the final text
       and emitted once in the closing done event. */
    /* Google AI Mode tools: live web grounding (toggleable), URL context,
       code execution and Camaflix site function calling. */
    const webOn = body.web !== false;
    const groundTools = buildTools(webOn, connectors.catalog);
    const callStream = async (model, withThinking, withGround) => {
      const generationConfig = { temperature: 0.6, maxOutputTokens: 1400 };
      if (withThinking) generationConfig.thinkingConfig = { thinkingBudget: 2048, includeThoughts: true };
      const reqBody = {
        system_instruction: { parts: [{ text: SYSTEM }] },
        contents: contents,
        generationConfig: generationConfig
      };
      if (withGround !== false && groundTools.length) reqBody.tools = groundTools;
      return fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":streamGenerateContent?alt=sse", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": GEMINI_API_KEY
        },
        signal: AbortSignal.timeout(55000),
        body: JSON.stringify(reqBody)
      });
    };

    // One automatic retry (600ms) per model on 429/5xx or transient network
    // errors; if the model still fails, the caller fails over to the next one.
    const callModelWithRetry = async (model, withThinking, withGround) => {
      let resp = null, netErr = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (attempt) await new Promise(r => setTimeout(r, resp && resp.status === 429 ? 2500 : 600));
        try {
          resp = await callStream(model, withThinking, withGround);
          netErr = null;
        } catch (e) { netErr = e; continue; }
        if (resp.ok || RETRYABLE.indexOf(resp.status) === -1) return { resp: resp, model: model };
      }
      if (netErr) throw netErr;
      return { resp: resp, model: model };
    };

    // Dynamic multi-model routing: vision primary when a visual attachment is
    // present; otherwise the picked model (Fast/Balanced/Pro) leads with
    // failover to the others.
    const picked = modelForChoice(body.model, hasVisual);
    const candidates = picked ? [picked] : [GEMINI_VISION_MODEL, GEMINI_MODEL];
    if (picked) candidates.push(picked === GEMINI_VISION_MODEL ? GEMINI_MODEL : GEMINI_VISION_MODEL);
    for (const extra of [GEMINI_FALLBACK_MODEL]) {
      if (candidates.indexOf(extra) === -1) candidates.push(extra);
    }
    /* Progressive capability fallback: some model versions reject
       thinkingConfig or the google_search tool with a 400, so each candidate
       degrades before the next model is tried. A 404 means the model id
       itself is gone (retired or misconfigured) - skip straight past it. */
    const variants = [
      { thinking: true, ground: true },
      { thinking: false, ground: true },
      { thinking: false, ground: false }
    ];
    let aiRes = null, modelUsed = null, sawModelMissing = false, sawQuota = false;
    const tryModel = async (model) => {
      for (const v of variants) {
        const out = await callModelWithRetry(model, v.thinking, v.ground);
        const st = out.resp ? out.resp.status : 0;
        if (st === 429) { sawQuota = true; return null; }
        if (st === 404) { sawModelMissing = true; return null; }
        if (out.resp && out.resp.ok) return out;
      }
      return null;
    };
    try {
      for (const model of candidates) {
        const out = await tryModel(model);
        if (out) { aiRes = out.resp; modelUsed = out.model; break; }
        /* 429 is a PROJECT-WIDE quota on the free tier: every other model and
           variant shares it, so keep fanning out would burn the remaining
           requests and prolong the outage. Serve the catalog fallback and
           let the minute window reset. */
        if (sawQuota) break;
      }
      /* Every configured candidate 404'd: ask the live ListModels endpoint
         which models exist right now and try up to three current flash
         models before surfacing the unavailable error. */
      if (!aiRes && sawModelMissing) {
        const live = (await geminiModelList()) || [];
        const pool = live
          .filter(m => /flash/.test(m.id) && !/image|audio|tts|embed/.test(m.id) && candidates.indexOf(m.id) === -1)
          .slice(0, 3);
        for (const m of pool) {
          const out = await tryModel(m.id);
          if (out) { aiRes = out.resp; modelUsed = out.model; break; }
        }
      }
    } catch (e) {
      return sendCatalogFallback(res, message);
    }

    if (!aiRes || !aiRes.ok) {
      const detail = aiRes ? await aiRes.text().catch(function () { return ""; }) : "";
      console.error("Gemini error", aiRes ? aiRes.status : "network", detail.slice(0, 300));
      return sendCatalogFallback(res, message);
    }

    // Switch the response to an SSE stream and forward every Gemini token.
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Accel-Buffering", "no");
    if (typeof res.flushHeaders === "function") res.flushHeaders();
    const send = (obj) => { try { res.write("data: " + JSON.stringify(obj) + "\n\n"); } catch (e) {} };

    let raw = "";
    let thoughtText = "";
    const pendingCalls = [];
    const sources = [];
    const seenSrc = {};
    try {
      const reader = aiRes.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buf += dec.decode(chunk.value, { stream: true });
        let nl;
        while ((nl = buf.indexOf("\n")) !== -1) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (line.indexOf("data:") !== 0) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          let ev = null;
          try { ev = JSON.parse(payload); } catch (eEv) { continue; }
          const cand0 = ev && ev.candidates && ev.candidates[0];
          const evParts = cand0 && cand0.content && cand0.content.parts;
          if (!evParts) continue;
          for (const p of evParts) {
            if (!p) continue;
            if (p.thought && typeof p.text === "string" && p.text) {
              thoughtText += p.text;
              continue;
            }
            if (p.functionCall && p.functionCall.name) {
              pendingCalls.push(p.functionCall);
              continue;
            }
            if (typeof p.text === "string" && p.text) {
              raw += p.text;
              send({ delta: p.text });
            }
          }
          const chunks = cand0 && cand0.groundingMetadata && cand0.groundingMetadata.groundingChunks;
          if (Array.isArray(chunks)) {
            for (const gc of chunks) {
              const uri = gc && gc.web && gc.web.uri;
              const title = gc && gc.web && (gc.web.title || gc.web.uri || "source");
              if (uri && !seenSrc[uri] && sources.length < 5) {
                seenSrc[uri] = 1;
                sources.push({ title: String(title).slice(0, 120), uri: String(uri).slice(0, 300) });
              }
            }
          }
        }
      }
    } catch (eStream) {
      if (raw) {
        send({ interrupted: true });
      } else {
        send({ error: "Connection interrupted. Please try again." });
      }
      res.end();
      return;
    }
    /* Site function calling: when Gemini answers with functionCall parts,
       execute them server-side (Supabase catalog search / action resolve)
       and hand the results back to the model for the final reply. */
    let fnCards = [];
    let fnAction = null;
    if (pendingCalls.length) {
      const fcParts = [];
      const frParts = [];
      for (const pc of pendingCalls.slice(0, 3)) {
        const name = String(pc.name || "");
        let out = { ok: false, error: "Unknown function" };
        if (name === "search_camaflix_catalog") {
          const rows = await catalogSearch(pc.args);
          fnCards = rows.map(cardMeta);
          out = { ok: true, results: fnCards };
        } else if (name === "execute_site_action") {
          const act = resolveSiteAction(pc.args, catalogBySlug);
          if (act) { fnAction = act; out = { ok: true, action: act }; }
          else out = { ok: false, error: "Unsupported action" };
        }
        fcParts.push({ functionCall: pc });
        frParts.push({ functionResponse: { name: name, response: out } });
      }
      try {
        const fuBody = {
          system_instruction: { parts: [{ text: SYSTEM }] },
          contents: contents.concat([{ role: "model", parts: fcParts }, { role: "user", parts: frParts }]),
          generationConfig: { temperature: 0.6, maxOutputTokens: 1400 }
        };
        if (groundTools.length) fuBody.tools = groundTools;
        const fr = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + (modelUsed || GEMINI_MODEL) + ":generateContent", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_API_KEY },
          signal: AbortSignal.timeout(55000),
          body: JSON.stringify(fuBody)
        });
        if (fr.ok) {
          const fj = await fr.json().catch(() => null);
          const cand = fj && fj.candidates && fj.candidates[0];
          const parts = (cand && cand.content && cand.content.parts) || [];
          let fuText = "";
          for (const p of parts) {
            if (p && !p.thought && typeof p.text === "string") fuText += p.text;
          }
          if (fuText.trim()) {
            raw = fuText.trim();
            send({ delta: raw });
          }
          const gc = cand && cand.groundingMetadata && cand.groundingMetadata.groundingChunks;
          if (Array.isArray(gc)) {
            for (const c of gc) {
              const uri = c && c.web && c.web.uri;
              if (uri && !seenSrc[uri] && sources.length < 5) {
                seenSrc[uri] = 1;
                sources.push({ title: String((c.web && c.web.title) || uri).slice(0, 120), uri: String(uri).slice(0, 300) });
              }
            }
          }
        }
      } catch (eFn) {}
    }

    raw = raw.trim();
    if (!raw) {
      send({ error: "The assistant returned an empty response. Please try again." });
      res.end();
      return;
    }

    // Extract structured markers, then strip every HTML comment from the reply.
    // Some models escape or truncate the delimiters (\<!--ACTION:... / ...]>) —
    // normalize and parse tolerantly so raw markers NEVER leak into the UI.
    const norm = raw
      .replace(/\\+<!--/g, "<!--")
      .replace(/--\\+>/g, "-->")
      .replace(/--\\>/g, "-->");
    // Match a well-formed <!--NAME:...--> first; fall back to a malformed
    // closer (missing dashes or nothing at all) so the marker still fires.
    // The body pattern never crosses into a subsequent <!-- marker.
    const markerBody = (name) => {
      const body = "((?:(?!<!--)[\\s\\S])*?)";
      const proper = norm.match(new RegExp("<!--\\s*" + name + ":" + body + "-->", "i"));
      if (proper) return proper[1];
      const loose = norm.match(new RegExp("<!--\\s*" + name + ":" + body + "(?:-*>|$)", "i"));
      return loose ? loose[1] : null;
    };
    const memoryRaw = markerBody("MEMORY");
    const actionRaw = markerBody("ACTION");
    const cardsRaw = markerBody("CARDS");
    const imageRaw = markerBody("IMAGE");
    const tmdbRaw = markerBody("TMDB");
    const followupsRaw = markerBody("FOLLOWUPS");
    const reply = norm
      .replace(/<!--(?:(?!<!--)[\s\S])*?-->/g, "")   // complete comments
      .replace(/<!--(?:(?!<!--)[\s\S])*?(?:-*>|$)/g, "") // malformed closers
      .replace(/<!--|-->/g, "")                        // stray delimiter fragments
      .replace(/\n{3,}/g, "\n\n").trim();

    let memoryUpdate = null;
    const memObj = parseJsonMarker(memoryRaw);
    if (memObj) memoryUpdate = safeObject(memObj);

    let action = null;
    const actObj = parseJsonMarker(actionRaw);
    if (actObj && typeof actObj.type === "string") {
      if (actObj.type === "navigate" && typeof actObj.url === "string" && /^\/[A-Za-z0-9\-._~/]*$/.test(actObj.url)) {
        action = {
          type: "navigate",
          url: actObj.url.slice(0, 200),
          label: String(actObj.label || "Opening...").slice(0, 120)
        };
      } else if (actObj.type === "trailer" && typeof actObj.slug === "string") {
        const m = catalogBySlug[slugify(actObj.slug)];
        if (m && m.trailer) {
          action = { type: "trailer", slug: slugify(m.title), url: String(m.trailer), card: cardMeta(m) };
        }
      } else if (actObj.type === "request_whatsapp" && typeof actObj.movie === "string") {
        action = { type: "request_whatsapp", movie: String(actObj.movie).slice(0, 120) };
      }
    }

    // Indestructible auto-open: if the user clearly asked to open/play/watch
    // a title but no ACTION marker survived parsing (malformed, escaped, or
    // dropped by the model), resolve the title against the catalog ourselves.
    if (!action && message) {
      const wantsOpen = /\b(open|play|watch|resume|start|load|put on|ndanganire|fungura)\b/i.test(message);
      if (wantsOpen && Object.keys(catalogBySlug).length) {
        const cleaned = message.toLowerCase()
          .replace(/<!--(?:(?!<!--)[\s\S])*/g, "")
          .replace(/\b(please|can you|could you|would you|now|the|a|an|for me|my|again|kuri|site|camaflix|movie|film|series|episode|ep)\b/g, " ")
          .replace(/\b(open|open up|play|watch|resume|start|load|put on|put|ndanganire|fungura|i want to|want to|let me|to|go to|take me)\b/g, " ")
          .replace(/[^a-z0-9\s]/g, " ")
          .replace(/\s+/g, " ").trim();
        if (cleaned && cleaned.length >= 3) {
          let best = null, bestScore = 0;
          for (const m of Object.values(catalogBySlug)) {
            const t = String(m.title || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
            if (!t) continue;
            let score = 0;
            if (cleaned === t) score = 100;
            else if (cleaned.includes(t) || t.includes(cleaned)) score = 60 + Math.min(t.length, 40);
            else {
              const tWords = t.split(" ").filter(w => w.length > 2);
              const cWords = new Set(cleaned.split(" "));
              const hits = tWords.filter(w => cWords.has(w)).length;
              if (hits && tWords.length && hits === tWords.length) score = 40 + Math.min(t.length, 20);
              else if (hits) score = 10 + hits * 5;
            }
            if (score > bestScore) { bestScore = score; best = m; }
          }
          if (best && bestScore >= 40) {
            action = {
              type: "navigate",
              url: watchLink(best),
              label: "Opening " + String(best.title || "the movie") + "..."
            };
          }
        }
      }
    }

    let cards = [];
    const cardSlugs = parseJsonMarker(cardsRaw);
    if (Array.isArray(cardSlugs)) {
      const seen = {};
      for (const s of cardSlugs.slice(0, 6)) {
        const m = catalogBySlug[slugify(String(s))];
        if (m && !seen[m.title]) {
          seen[m.title] = 1;
          cards.push(cardMeta(m));
        }
      }
    }
    if (!cards.length && fnCards.length) cards = fnCards.slice(0, 6);
    if (!action && fnAction) action = fnAction;

    // Follow-up suggestion chips parsed from the FOLLOWUPS marker.
    let followUps = [];
    const fuArr = parseJsonMarker(followupsRaw);
    if (Array.isArray(fuArr)) {
      followUps = fuArr.filter(x => typeof x === "string" && x.trim())
        .map(x => x.trim().slice(0, 80)).slice(0, 4);
    }

    // AI image generation (poster/thumbnail/artwork): the model returns an
    // IMAGE marker; we generate it with Imagen 3 (GEMINI_API_KEY) and fall
    // back to Pollinations when Imagen is unavailable on the key's tier.
    let image = null;
    const imgObj = parseJsonMarker(imageRaw);
    if (imgObj && typeof imgObj.prompt === "string" && imgObj.prompt.trim()) {
      const prompt = imgObj.prompt.trim().slice(0, 600);
      const aspect = imgObj.aspect === "16:9" ? "16:9" : imgObj.aspect === "1:1" ? "1:1" : "2:3";
      const imgDataUri = await imagenGenerate(prompt, aspect);
      if (imgDataUri) {
        image = { url: imgDataUri, prompt: prompt.slice(0, 200), aspect: aspect };
      } else {
        const dims = aspect === "16:9" ? [1280, 720] : aspect === "1:1" ? [1024, 1024] : [768, 1152];
        image = {
          url: "https://image.pollinations.ai/prompt/" + encodeURIComponent(prompt) +
            "?width=" + dims[0] + "&height=" + dims[1] + "&nologo=true&seed=" + (Date.now() % 1000000),
          prompt: prompt.slice(0, 200),
          aspect: aspect
        };
      }
    }

    // Live TMDB connector: resolves a non-catalog title into real details.
    let tmdb = null;
    const tmdbObj = parseJsonMarker(tmdbRaw);
    if (tmdbObj && typeof tmdbObj.title === "string" && tmdbObj.title.trim() && TMDB_API_KEY && connectors.tmdb) {
      try {
        const isBearer = TMDB_API_KEY.length > 40;
        const tUrl = "https://api.themoviedb.org/3/search/multi?query=" + encodeURIComponent(tmdbObj.title.trim().slice(0, 120)) +
          (tmdbObj.year ? "&year=" + parseInt(tmdbObj.year, 10) : "") + (isBearer ? "" : "&api_key=" + encodeURIComponent(TMDB_API_KEY));
        const tRes = await fetch(tUrl, {
          headers: isBearer ? { Authorization: "Bearer " + TMDB_API_KEY, Accept: "application/json" } : { Accept: "application/json" },
          signal: AbortSignal.timeout(8000)
        });
        if (tRes.ok) {
          const tJson = await tRes.json().catch(function () { return {}; });
          const top = (tJson.results || []).find(function (r) { return r && (r.poster_path || r.overview); }) || null;
          if (top) {
            tmdb = {
              found: true,
              title: String(top.title || top.name || tmdbObj.title).slice(0, 120),
              year: String(top.release_date || top.first_air_date || "").slice(0, 4) || null,
              overview: String(top.overview || "").slice(0, 600),
              rating: typeof top.vote_average === "number" ? Math.round(top.vote_average * 10) / 10 : null,
              poster: top.poster_path ? "https://image.tmdb.org/t/p/w342" + top.poster_path : null
            };
          }
        }
      } catch (eTmdb) {}
    }

    const thoughtSummary = thoughtText.replace(/\s+/g, " ").trim().slice(0, 1200);
    send({ done: true, reply: reply, action: action, cards: cards, memoryUpdate: memoryUpdate, modelUsed: modelUsed || null, sources: sources, image: image, tmdb: tmdb, thoughtSummary: thoughtSummary || null, followUps: followUps });
    res.end();
  } catch (err) {
    return json(res, 500, { error: "Network error. Please check your connection and try again." });
  }
};
