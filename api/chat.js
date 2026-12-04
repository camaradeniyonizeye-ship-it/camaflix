// Camaflix AI assistant endpoint. The Gemini key stays server-side, and the
// model may only recommend titles that really exist in the Supabase catalog.
// Resilience: several model fallbacks + retries, and if every AI attempt
// fails the visitor still gets a useful catalog-based reply (never a dead
// "assistant is unavailable" error).
const SUPABASE_URL = process.env.SUPABASE_URL || "https://tawnugozqkjukpchjehd.supabase.co";
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || "sb_publishable_yVYvE080G-suCy5cmjFPkw_iWxaKrGD";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.0-flash-lite";
const MODELS = Array.from(new Set([GEMINI_MODEL, "gemini-flash-latest", "gemini-2.0-flash"].filter(Boolean)));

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

function catalogLine(m) {
  const kind = m.type === "series" ? "Series" : "Movie";
  const bits = [m.title + " (" + kind + (m.year ? ", " + m.year : "") + ")"];
  if (m.genre) bits.push("genre: " + m.genre);
  if (m.dubber) bits.push("interpreter: " + m.dubber);
  bits.push("play: " + watchLink(m));
  if (m.downloadUrl) bits.push("download: " + m.downloadUrl);
  return "- " + bits.join(" | ");
}

function fallbackReply(catalog) {
  const picks = (Array.isArray(catalog) ? catalog : []).filter(Boolean).slice(0, 6);
  let s = "My main brain is catching its breath for a second, but I'm still here \uD83D\uDC99 Here's what's fresh on **Camaflix** right now:";
  for (const m of picks) {
    s += "\n- **" + m.title + "** (" + (m.type === "series" ? "Series" : "Movie") + (m.year ? ", " + m.year : "") + ") \u2014 [\u25B6 Play](" + watchLink(m) + ")";
  }
  s += "\n\nBrowse everything on [Movies](/movies) or [Series](/series) \u2014 and ask me again in a moment, full answers are coming right back.";
  s += "\n\nTry asking:\n- Open a movie for me\n- What's new this week?\n- How do I buy VIP?";
  return s;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = async (req, res) => {
  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });

  const raw = req.body && typeof req.body.message === "string" ? req.body.message : "";
  const message = raw.trim();
  if (!message) return json(res, 400, { error: "Missing message" });
  if (message.length > 1000) return json(res, 400, { error: "Message too long (max 1000 characters)" });
  if (!GEMINI_API_KEY) return json(res, 500, { error: "GEMINI_API_KEY is not configured in Vercel environment variables." });

  // Multi-turn memory: last 16 turns of { role: 'user' | 'model', text }.
  const history = Array.isArray(req.body && req.body.history) ? req.body.history : [];
  const turns = [];
  for (const h of history.slice(-16)) {
    if (!h || typeof h.text !== "string") continue;
    const role = h.role === "model" ? "model" : "user";
    const text = h.text.trim().slice(0, 2000);
    if (text) turns.push({ role: role, parts: [{ text: text }] });
  }
  if (turns.length && turns[turns.length - 1].role === "model") turns.pop();

  let catalog = [];
  try {
    const catRes = await fetch(SUPABASE_URL + "/rest/v1/movies?select=title,dubber,genre,year,type,img,downloadUrl&order=created_at.desc&limit=150", {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + SUPABASE_ANON_KEY },
      signal: AbortSignal.timeout(8000)
    });
    if (catRes.ok) {
      try { catalog = JSON.parse(await catRes.text()) || []; } catch (e) { catalog = []; }
    }
  } catch (e) { catalog = []; }
  const catalogText = catalog.length
    ? catalog.map(catalogLine).join("\n")
    : "(catalog temporarily unavailable - answer general questions only)";

  const SYSTEM = [
    "You are Camaflix AI \u2014 the friendly all-in-one assistant living inside Camaflix Films, a streaming site of movies and series interpreted (Agasobanuye) into Kinyarwanda.",
    "Personality: warm, curious, open-minded, a little playful \u2014 talk like a clever friend, never like a robotic script. Short natural sentences, an emoji only when it truly fits.",
    "Nothing the user asks is 'not your job': you chat about movies, music, school, coding, advice, sports, relationships, any general-knowledge or off-topic topic \u2014 always give a real, thoughtful answer instead of deflecting or refusing harmless questions.",
    "If you are not fully sure about something fast-changing (scores, prices, breaking news), share what you know and honestly note the uncertainty.",
    "You remember and use the earlier turns of this conversation.",
    "ACTIONS \u2014 you can drive the site for the user:",
    "- Open/play: when the user wants to watch a title ('open Hercules', 'play Lupin'), confirm and give its play link from the catalog as a Markdown link whose text starts with '\u25B6 Play', e.g. [\u25B6 Play Hercules](/watch/hercules). For a series the catalog link already points to season 1 episode 1.",
    "- Download: when the user asks to download ('download X'), give a Markdown link whose text starts with '\u2B07 Download' using the download URL from that catalog row; if the row has none, link the play page instead and mention the Download button lives on that page.",
    "- Several titles: give each its own links. ONLY use titles that exist in the catalog below \u2014 never invent a title or a link.",
    "LINKS \u2014 internal paths from the catalog rows or these site pages only: [Movies](/movies), [Series](/series), [Interpreters](/abasobanuzi), [My List](/favorites), [VIP](/vip). External https links only when genuinely helpful (e.g. WhatsApp).",
    "VIP passes: Daily 500 RWF, Weekly 1,500 RWF, Monthly 2,000 RWF \u2014 paid via MTN MoMo to Camarade code 1599372 or USSD *182*8*1*1599372#, then confirmed on WhatsApp +250 798 373 539.",
    "SHAPE every answer rich and scannable on a small screen \u2014 never a single lonely line when more would genuinely help:",
    "- Open with a crisp direct answer; use **bold** for key titles, interpreters and prices.",
    "- For multi-part answers use '### Heading' lines and '- ' bullets, each bullet a **bolded lead-in** plus 1-2 short sentences.",
    "- ALWAYS end with a 'Try asking:' line followed by 2-3 short follow-up suggestions as '- ' bullets \u2014 concrete next steps you could take for this user (a title to open, a download, a related question).",
    "- Never use code blocks or tables. Reply in the language the user writes in (Kinyarwanda, English, French...).",
    "",
    "CURRENT CATALOG (title (type, year) | genre | interpreter | play link | download link):",
    catalogText
  ].join("\n");

  const contents = [];
  for (const c of turns.concat([{ role: "user", parts: [{ text: message }] }])) {
    const last = contents[contents.length - 1];
    if (last && last.role === c.role) last.parts[0].text += "\n" + c.parts[0].text;
    else contents.push(c);
  }

  const callGemini = (model, withThinking) => {
    const generationConfig = { temperature: 0.7, maxOutputTokens: 2048 };
    if (withThinking) generationConfig.thinkingConfig = { thinkingBudget: 1024 };
    return fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": GEMINI_API_KEY
      },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM }] },
        contents: contents,
        generationConfig: generationConfig
      })
    });
  };

  try {
    let replyText = "";
    for (const model of MODELS) {
      for (const withThinking of [true, false]) {
        let aiRes;
        try {
          aiRes = await callGemini(model, withThinking);
        } catch (e) {
          continue; // timeout / network -> next combo
        }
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
        if (aiRes.status === 429 || aiRes.status >= 500) { await sleep(900); continue; }
        break; // 401/403/404 -> this model is unusable, try the next one
      }
      if (replyText) break;
    }

    if (replyText) return json(res, 200, { reply: replyText });
    // Every AI attempt failed \u2014 still answer with something useful.
    console.error("Gemini fully unavailable; serving catalog fallback");
    return json(res, 200, { reply: fallbackReply(catalog), fallback: true });
  } catch (err) {
    return json(res, 200, { reply: fallbackReply(catalog), fallback: true });
  }
};
