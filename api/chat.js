// Camaflix AI assistant endpoint. The Gemini key stays server-side, and the
// model may only recommend titles that really exist in the Supabase catalog.
const SUPABASE_URL = process.env.SUPABASE_URL || "https://tawnugozqkjukpchjehd.supabase.co";
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || "sb_publishable_yVYvE080G-suCy5cmjFPkw_iWxaKrGD";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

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
  bits.push("link: " + watchLink(m));
  return "- " + bits.join(" | ");
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });

  const raw = req.body && typeof req.body.message === "string" ? req.body.message : "";
  const message = raw.trim();
  if (!message) return json(res, 400, { error: "Missing message" });
  if (message.length > 500) return json(res, 400, { error: "Message too long (max 500 characters)" });
  if (!GEMINI_API_KEY) return json(res, 500, { error: "GEMINI_API_KEY is not configured in Vercel environment variables." });

  // Multi-turn memory: last 12 turns of { role: 'user' | 'model', text }.
  const history = Array.isArray(req.body && req.body.history) ? req.body.history : [];
  const turns = [];
  for (const h of history.slice(-12)) {
    if (!h || typeof h.text !== "string") continue;
    const role = h.role === "model" ? "model" : "user";
    const text = h.text.trim().slice(0, 2000);
    if (text) turns.push({ role: role, parts: [{ text: text }] });
  }
  if (turns.length && turns[turns.length - 1].role === "model") turns.pop();

  try {
    const catRes = await fetch(SUPABASE_URL + "/rest/v1/movies?select=title,dubber,genre,year,type&order=created_at.desc&limit=80", {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + SUPABASE_ANON_KEY }
    });
    let catalog = [];
    if (catRes.ok) {
      try { catalog = JSON.parse(await catRes.text()) || []; } catch (e) { catalog = []; }
    }
    const catalogText = catalog.length
      ? catalog.map(catalogLine).join("\n")
      : "(catalog temporarily unavailable - answer general questions only)";

    const SYSTEM = [
      "You are Camaflix AI, a smart, helpful assistant built into Camaflix Films, a streaming site of movies and series interpreted (Agasobanuye) into Kinyarwanda.",
      "You answer BOTH site-related questions (finding movies/series, interpreters like Rocky Kimomo, Junior Giti, Sankara, Savimbi, Gaheza, PK, VIP passes) AND any general-knowledge or off-topic question (coding, schoolwork, advice, news, general chat) thoughtfully and accurately.",
      "When the user asks about movies, series or interpreters on Camaflix, recommend ONLY real titles from the catalog below and format each as a clickable Markdown link using the link given in its catalog row, like [Title](/watch/slug) - never a bare title or an invented link.",
      "If nothing in the catalog matches, say so and suggest the closest alternative. Never invent titles.",
      "VIP passes: Daily 500 RWF, Weekly 1,500 RWF, Monthly 2,000 RWF - paid via MTN MoMo to Camarade code 1599372 or USSD *182*8*1*1599372#, then confirmed on WhatsApp +250 798 373 539.",
      "You remember the earlier turns of this conversation and use them as context.",
      "Format every response cleanly like a modern AI assistant:",
      "- Open with a crisp direct answer, using **bold** for the key title, interpreter, price or term.",
      "- Organize multi-part answers with '### Heading' lines and '- ' bullet points, each bullet starting with a **bolded lead-in** followed by 1-2 short sentences.",
      "- Keep sentences short, friendly and scannable on a small mobile screen. Never use code blocks or tables.",
      "Reply in the language the user writes in (Kinyarwanda, English, or French).",
      "",
      "Current catalog:",
      catalogText
    ].join("\n");

    const contents = [];
    for (const c of turns.concat([{ role: "user", parts: [{ text: message }] }])) {
      const last = contents[contents.length - 1];
      if (last && last.role === c.role) last.parts[0].text += "\n" + c.parts[0].text;
      else contents.push(c);
    }
    const callGemini = async (withThinking) => {
      const generationConfig = { temperature: 0.6, maxOutputTokens: 1200 };
      if (withThinking) generationConfig.thinkingConfig = { thinkingBudget: 1024 };
      return fetch("https://generativelanguage.googleapis.com/v1beta/models/" + GEMINI_MODEL + ":generateContent", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": GEMINI_API_KEY
        },
        signal: AbortSignal.timeout(25000),
        body: JSON.stringify({
          system_instruction: { parts: [{ text: SYSTEM }] },
          contents: contents,
          generationConfig: generationConfig
        })
      });
    };

    let aiRes = await callGemini(true);
    if (!aiRes.ok && aiRes.status === 400) {
      // Some model versions reject thinkingConfig - retry once without it.
      aiRes = await callGemini(false);
    }

    if (!aiRes.ok) {
      const detail = await aiRes.text().catch(function () { return ""; });
      console.error("Gemini error", aiRes.status, detail.slice(0, 300));
      return json(res, 502, { error: "The assistant is unavailable right now. Please try again later." });
    }

    const data = JSON.parse(await aiRes.text());
    const parts = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
    const clean = parts ? parts.filter(function (p) { return p && !p.thought && typeof p.text === "string"; }) : [];
    const raw = clean.map(function (p) { return p.text; }).join("").trim();
    if (!raw) return json(res, 502, { error: "The assistant returned an empty response. Please try again." });
    return json(res, 200, { reply: raw });
  } catch (err) {
    return json(res, 500, { error: "Network error. Please check your connection and try again." });
  }
};
