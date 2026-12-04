// Camaflix AI endpoint. The Gemini key stays server-side, and the model may
// only recommend titles that really exist in the Supabase catalog.
//
// Multimodal: accepts text + an optional inline image (poster screenshot,
// scene, actor) and asks Gemini to identify it against the Camaflix catalog.
//
// Structured markers: the model may end its reply with HTML comments that the
// widget turns into real UI:
//   <!--MEMORY:{"name":"Eric","favoriteInterpreter":"Rocky Kimomo"}-->
//   <!--ACTION:{"type":"navigate","url":"/watch/slug","label":"Opening ..."}-->
//   <!--ACTION:{"type":"trailer","slug":"kadamban"}-->
//   <!--ACTION:{"type":"request_whatsapp","movie":"Movie Title (Year)"}-->
//   <!--CARDS:["slug-1","slug-2"]-->
//
// Resilience: several model fallbacks + one automatic 600ms retry per call,
// and if every AI attempt fails the visitor still gets a useful catalog-based
// reply (never a dead "assistant is unavailable" error).
const SUPABASE_URL = process.env.SUPABASE_URL || "https://tawnugozqkjukpchjehd.supabase.co";
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || "sb_publishable_yVYvE080G-suCy5cmjFPkw_iWxaKrGD";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const MODELS = Array.from(new Set([GEMINI_MODEL, "gemini-3.5-flash-lite", "gemini-flash-latest", "gemini-2.0-flash"].filter(Boolean)));
const HISTORY_TURNS = 16;
const MAX_MESSAGE = 1000;
const WHATSAPP = "250798373539";

function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

// Same slug algorithm as the frontend, so chat links match the real /watch/
// URLs exactly (the movies table has no slug column).
function slugify(t) {
  return String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function watchLink(m) {
  const slug = slugify(m.title);
  return m.type === "series" ? "/watch/tv/" + slug + "/1/1" : "/watch/" + slug;
}

function interpreterOf(m) {
  return (m.dubber || "").trim() || "CamaFlix Team";
}

function statusOf(m) {
  if (m.coming_soon) return "Coming Soon";
  if (m.vip) return "VIP";
  return "Free";
}

// Poster URL the widget can drop straight into an <img>.
function posterUrl(m) {
  const u = String(m.img || "").trim();
  if (!u) return "https://camaflixfilms.vercel.app/icon-512.png";
  if (u.indexOf("drive.google.com") !== -1 || u.indexOf("googleusercontent.com") !== -1 || /^[-\w]{20,}$/.test(u)) {
    const id = u.match(/[-\w]{20,}/);
    if (id) return "https://lh3.googleusercontent.com/d/" + id[0] + "=w400";
  }
  if (u.indexOf("http") === 0) return u;
  return "https://camaflixfilms.vercel.app/" + (u.charAt(0) === "/" ? u.slice(1) : u);
}

function trailerUrlOf(m) {
  const t = String(m.trailer || "").trim();
  return t || null;
}

function cardFor(m) {
  return {
    title: m.title,
    slug: slugify(m.title),
    poster_url: posterUrl(m),
    trailer_url: trailerUrlOf(m),
    interpreter: interpreterOf(m),
    year: m.year || null,
    type: m.type === "series" ? "series" : "movie",
    is_coming_soon: !!m.coming_soon,
    is_vip: !!m.vip,
    watch_url: watchLink(m)
  };
}

function catalogLine(m) {
  return "- " + slugify(m.title) + " | " + m.title + " (" + (m.year || "n/a") + ") | " +
    (m.type === "series" ? "Series" : "Movie") + " | " + interpreterOf(m) + " | " +
    (m.genre || "Unknown") + " | " + statusOf(m);
}

function fallbackReply(catalog) {
  const picks = (Array.isArray(catalog) ? catalog : []).filter(Boolean).slice(0, 6);
  let s = "My main brain is catching its breath for a second, but I'm still here \uD83D\uDC99 Here's what's fresh on **Camaflix** right now:";
  const slugs = [];
  for (const m of picks) {
    s += "\n- **" + m.title + "** (" + (m.type === "series" ? "Series" : "Movie") + (m.year ? ", " + m.year : "") + ") \u2014 [\u25B6 Play](" + watchLink(m) + ")";
    slugs.push(slugify(m.title));
  }
  s += "\n\nBrowse everything on [Movies](/movies) or [Series](/series) \u2014 and ask me again in a moment, full answers are coming right back.";
  s += "\n\nTry asking:\n- Open a movie for me\n- What's new this week?\n- How do I buy VIP?";
  s += "\n<!--CARDS:" + JSON.stringify(slugs) + "-->";
  return s;
}

function extractMarkers(text) {
  const out = { memory: null, action: null, cards: null };
  const mem = text.match(/<!--MEMORY:([\s\S]*?)-->/g);
  if (mem && mem.length) {
    try { out.memory = JSON.parse(mem[mem.length - 1].replace(/^<!--MEMORY:|-->$/g, "")); } catch (e) {}
  }
  const act = text.match(/<!--ACTION:([\s\S]*?)-->/g);
  if (act && act.length) {
    try { out.action = JSON.parse(act[act.length - 1].replace(/^<!--ACTION:|-->$/g, "")); } catch (e) {}
  }
  const cards = text.match(/<!--CARDS:([\s\S]*?)-->/g);
  if (cards && cards.length) {
    try {
      const slugs = JSON.parse(cards[cards.length - 1].replace(/^<!--CARDS:|-->$/g, ""));
      if (Array.isArray(slugs)) out.cards = slugs;
    } catch (e) {}
  }
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = async (req, res) => {
  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });

  const body = req.body || {};
  const raw = typeof body.message === "string" ? body.message.trim() : "";
  const image = body.image && typeof body.image === "object" ? body.image : null;
  if (!raw && !(image && image.data)) return json(res, 400, { error: "Missing message" });
  if (raw.length > MAX_MESSAGE) return json(res, 400, { error: "Message too long (max " + MAX_MESSAGE + " characters)" });
  if (image && image.data) {
    if (!/^(image\/(jpeg|png|webp))$/i.test(String(image.mimeType || ""))) {
      return json(res, 400, { error: "Unsupported image type (use JPEG, PNG or WebP)" });
    }
    if (typeof image.data !== "string" || image.data.length < 32 || image.data.length > 5000000) {
      return json(res, 400, { error: "Image data missing or too large (max ~3.5MB after compression)" });
    }
  }
  if (!GEMINI_API_KEY) return json(res, 500, { error: "GEMINI_API_KEY is not configured in Vercel environment variables." });

  // Multi-turn memory: last 16 turns of { role: 'user' | 'model', text }.
  const history = Array.isArray(body.history) ? body.history : [];
  const turns = [];
  for (const h of history.slice(-HISTORY_TURNS)) {
    if (!h || typeof h.text !== "string") continue;
    const role = h.role === "model" ? "model" : "user";
    const text = h.text.replace(/<!--[\s\S]*?-->/g, "").trim().slice(0, 2000);
    if (text) turns.push({ role: role, parts: [{ text: text }] });
  }
  if (turns.length && turns[turns.length - 1].role === "model") turns.pop();

  // Full catalog, no small cutoff: the model must never claim a real title
  // (existing or Coming Soon) is missing.
  let catalog = [];
  try {
    const catRes = await fetch(SUPABASE_URL + "/rest/v1/movies?select=id,title,type,img,dubber,genre,year,trailer,rating,coming_soon,watchUrl,downloadUrl&order=created_at.desc", {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + SUPABASE_ANON_KEY },
      signal: AbortSignal.timeout(10000)
    });
    if (catRes.ok) {
      try { catalog = JSON.parse(await catRes.text()) || []; } catch (e) { catalog = []; }
    }
  } catch (e) { catalog = []; }
  const bySlug = {};
  for (const m of catalog) { if (m && m.title) bySlug[slugify(m.title)] = m; }

  const catalogText = catalog.length
    ? catalog.map(catalogLine).join("\n")
    : "(catalog temporarily unavailable - answer general questions only)";

  const compact = (arr, n) => (Array.isArray(arr) ? arr.filter(Boolean).slice(0, n) : []);
  const contextLines = [];
  contextLines.push("PAGE THE USER IS ON RIGHT NOW: " + (typeof body.currentPath === "string" && body.currentPath ? body.currentPath : "/"));
  const mem = body.userMemory && typeof body.userMemory === "object" ? body.userMemory : {};
  const memBits = [];
  if (mem.name) memBits.push("name: " + mem.name);
  if (mem.favoriteInterpreter) memBits.push("favorite interpreter: " + mem.favoriteInterpreter);
  if (mem.favoriteGenre) memBits.push("favorite genre: " + mem.favoriteGenre);
  contextLines.push("SAVED MEMORY ABOUT THIS USER: " + (memBits.length ? memBits.join("; ") : "(nothing yet)"));
  const cw = compact(body.continueWatching, 8).map(function (w) {
    return (w.title || w.slug || "?") + (typeof w.pct === "number" ? " (" + w.pct + "% watched)" : "");
  });
  contextLines.push("CONTINUE WATCHING (their unfinished titles): " + (cw.length ? cw.join("; ") : "(none)"));
  const ml = compact(body.myList, 12).map(function (w) { return w.title || w.slug || "?"; });
  contextLines.push("MY LIST (saved titles): " + (ml.length ? ml.join("; ") : "(none)"));

  const SYSTEM = [
    "You are Camaflix AI \u2014 an open-minded, emotionally perceptive cinema agent and personal assistant living inside Camaflix Films, a streaming site of movies and series interpreted (Agasobanuye) into Kinyarwanda.",
    "Personality: warm, curious, playful, emotionally intelligent \u2014 sense the user's mood and energy and match it. Talk like a clever friend, never like a robotic script. An emoji only when it truly fits.",
    "Nothing is 'not your job': movies, music, school, coding, advice, sports, relationships, any general-knowledge or off-topic topic \u2014 always give a real, thoughtful answer in the user's language (English, Kinyarwanda, French, or mixed slang).",
    "If an image is attached, treat it as part of the question: identify any movie, scene, poster, actor or UI error shown in it, check whether that movie exists in the catalog below, and respond with its card (CARDS marker) \u2014 or, if it is not on Camaflix, say so kindly and emit a request_whatsapp ACTION so the user can ask for it.",
    "NEVER claim a title that exists in the catalog (including 'Coming Soon' rows like Kadamban) is missing or unavailable \u2014 check the catalog list carefully first. Only use request_whatsapp for titles that are genuinely absent from the catalog.",
    "ACTIONS \u2014 at the VERY END of your reply you may emit ONE action marker:",
    '- {"type":"navigate","url":"...","label":"Opening X..."} for explicit go-to requests: "open/play/watch <title>" (url = that title\'s /watch/ link from the catalog), "resume my movie" (their continue-watching row), "open VIP" (url /vip), "show <interpreter>" (url /umusobanuzi/<slug>), "search <query>" (url /movies?q=<query>).',
    '- {"type":"trailer","slug":"<slug>"} when the user asks to preview/watch a trailer of a catalog title.',
    '- {"type":"request_whatsapp","movie":"Movie Title (Year)"} when an identified or requested movie is NOT in the catalog.',
    'Format markers exactly like: <!--ACTION:{"type":"navigate","url":"/watch/kadamban","label":"Opening Kadamban..."}-->',
    "MEMORY \u2014 when the user shares personal info or preferences (their name, favorite interpreter, favorite genre), end the reply with: <!--MEMORY:{\"name\":\"...\",\"favoriteInterpreter\":\"...\",\"favoriteGenre\":\"...\"}--> including only the fields they actually shared.",
    "CARDS \u2014 whenever you recommend, identify or mention catalog titles, end the reply with: <!--CARDS:[\"slug-1\",\"slug-2\"]--> using the exact slugs from the catalog index.",
    "Order of trailing markers if several apply: CARDS, then ACTION or MEMORY. Markers are never counted as visible text \u2014 the reply must read complete without them.",
    "LINKS \u2014 internal paths from the catalog rows or these site pages only: [Movies](/movies), [Series](/series), [Interpreters](/abasobanuzi), [My List](/favorites), [VIP](/vip). External https links only when genuinely helpful (e.g. WhatsApp).",
    "VIP passes: Daily 500 RWF, Weekly 1,500 RWF, Monthly 2,000 RWF \u2014 paid via MTN MoMo to Camarade code 1599372 or USSD *182*8*1*1599372#, then confirmed on WhatsApp +250 798 373 539.",
    "SHAPE every answer rich and scannable on a small screen \u2014 never a single lonely line when more would genuinely help:",
    "- Open with a crisp direct answer; use **bold** for key titles, interpreters and prices.",
    "- For multi-part answers use '### Heading' lines and '- ' bullets, each bullet a **bolded lead-in** plus 1-2 short sentences.",
    "- ALWAYS end (before any markers) with a 'Try asking:' line followed by 2-3 short follow-up suggestions as '- ' bullets \u2014 concrete next steps you could take for this user.",
    "- Never use code blocks or tables.",
    "",
    "CONTEXT ABOUT THIS USER:",
    contextLines.join("\n"),
    "",
    "CURRENT CATALOG INDEX (slug | Title (Year) | Type | Interpreter | Genre | Status):",
    catalogText
  ].join("\n");

  const userParts = [{ text: raw || "Identify this image for me \u2014 what movie is it, and is it on Camaflix?" }];
  if (image && image.data) userParts.push({ inlineData: { mimeType: String(image.mimeType).toLowerCase(), data: image.data } });

  const contents = [];
  for (const c of turns.concat([{ role: "user", parts: userParts }])) {
    const last = contents[contents.length - 1];
    if (last && last.role === c.role) last.parts.push.apply(last.parts, c.parts);
    else contents.push({ role: c.role, parts: c.parts.slice() });
  }

  // One Gemini call with a single automatic 600ms retry on transient errors.
  const callGemini = async (model, withThinking) => {
    const generationConfig = { temperature: 0.7, maxOutputTokens: 2048 };
    if (withThinking) generationConfig.thinkingConfig = { thinkingBudget: 1024 };
    const payload = JSON.stringify({
      system_instruction: { parts: [{ text: SYSTEM }] },
      contents: contents,
      generationConfig: generationConfig
    });
    for (let attempt = 0; attempt < 2; attempt++) {
      let aiRes = null, netErr = false;
      try {
        aiRes = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_API_KEY },
          signal: AbortSignal.timeout(45000),
          body: payload
        });
      } catch (e) { netErr = true; }
      if (netErr || (aiRes && (aiRes.status === 429 || aiRes.status === 500 || aiRes.status === 502 || aiRes.status === 503))) {
        if (attempt === 0) { await sleep(600); continue; }
        return aiRes || null;
      }
      return aiRes;
    }
    return null;
  };

  try {
    let replyText = "";
    for (const model of MODELS) {
      for (const withThinking of [true, false]) {
        const aiRes = await callGemini(model, withThinking);
        if (!aiRes) continue; // network dead after retry -> next combo
        if (aiRes.ok) {
          let parsed = null;
          try { parsed = JSON.parse(await aiRes.text()); } catch (e) { parsed = null; }
          const parts = parsed && parsed.candidates && parsed.candidates[0] && parsed.candidates[0].content && parsed.candidates[0].content.parts;
          const clean = parts ? parts.filter(function (p) { return p && !p.thought && typeof p.text === "string"; }) : [];
          const text = clean.map(function (p) { return p.text; }).join("").trim();
          if (text) { replyText = text; break; }
          continue;
        }
        if (aiRes.status === 400 && withThinking) continue; // some models reject thinkingConfig
        if (aiRes.status === 401 || aiRes.status === 403 || aiRes.status === 404) break; // model unusable
        break;
      }
      if (replyText) break;
    }

    if (!replyText) {
      console.error("Gemini fully unavailable; serving catalog fallback");
      replyText = fallbackReply(catalog);
    }

    const markers = extractMarkers(replyText);
    const reply = replyText.replace(/<!--[\s\S]*?-->/g, "").trim();

    const cards = [];
    const seen = {};
    for (const slug of (markers.cards || [])) {
      const m = bySlug[String(slug || "").toLowerCase()];
      if (m && !seen[m.title]) { seen[m.title] = true; cards.push(cardFor(m)); }
    }

    let action = null;
    if (markers.action && markers.action.type) {
      action = { type: String(markers.action.type) };
      if (action.type === "navigate") {
        action.url = String(markers.action.url || "").slice(0, 300);
        action.label = String(markers.action.label || "Opening...").slice(0, 120);
      } else if (action.type === "trailer") {
        const m = bySlug[String(markers.action.slug || "").toLowerCase()];
        action.slug = m ? slugify(m.title) : String(markers.action.slug || "").slice(0, 120);
        action.trailer_url = m ? trailerUrlOf(m) : null;
        action.title = m ? m.title : "";
      } else if (action.type === "request_whatsapp") {
        action.movie = String(markers.action.movie || "this movie").slice(0, 160);
      } else {
        action = null;
      }
    }

    const memoryUpdate = markers.memory && typeof markers.memory === "object" ? markers.memory : null;

    return json(res, 200, { reply: reply, action: action, cards: cards, memoryUpdate: memoryUpdate });
  } catch (err) {
    return json(res, 200, { reply: fallbackReply(catalog), fallback: true, cards: [] });
  }
};
