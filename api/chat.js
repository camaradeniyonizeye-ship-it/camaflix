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

// The chat widget renders plain text (XSS-safe), so strip the Markdown the
// model may still emit. Only double asterisks are removed, so USSD codes
// like *182*1*1*0798373539# (single stars) stay intact.
function plainReply(t) {
  return String(t || "")
    .replace(/\*\*/g, "")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/^\s*-\s+/gm, "\u2022 ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function catalogLine(m) {
  const kind = m.type === "series" ? "Series" : "Movie";
  const bits = [m.title + " (" + kind + (m.year ? ", " + m.year : "") + ")"];
  if (m.genre) bits.push("genre: " + m.genre);
  if (m.dubber) bits.push("interpreter: " + m.dubber);
  return "- " + bits.join(" | ");
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });

  const raw = req.body && typeof req.body.message === "string" ? req.body.message : "";
  const message = raw.trim();
  if (!message) return json(res, 400, { error: "Missing message" });
  if (message.length > 500) return json(res, 400, { error: "Message too long (max 500 characters)" });
  if (!GEMINI_API_KEY) return json(res, 500, { error: "GEMINI_API_KEY is not configured in Vercel environment variables." });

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
      "You are the Camaflix AI Assistant for Camaflix Films, a streaming site of movies and series interpreted (Agasobanuye) into Kinyarwanda.",
      "Help users find movies/series by genre, by interpreter (e.g. Rocky Kimomo, Junior Giti, Sankara, Savimbi, Gaheza, PK), or by mood.",
      "VIP passes: Daily 500 RWF, Weekly 1,500 RWF, Monthly 2,000 RWF - paid via MTN MoMo to 0798373539 or USSD *182*1*1*0798373539#, then confirmed on WhatsApp +250 798 373 539.",
      "Keep answers concise (a few sentences or a short list).",
      "Formatting: plain text only. Never use Markdown symbols such as ** asterisks, hashes, underscores or backticks. Use a dash (-) at the start of a line for list items.",
      "ONLY recommend titles present in the catalog below. If nothing matches, say so and suggest the closest alternative from the catalog. Never invent titles.",
      "Reply in the language the user writes in (Kinyarwanda, English, or French).",
      "",
      "Current catalog:",
      catalogText
    ].join("\n");

    const aiRes = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + GEMINI_MODEL + ":generateContent", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": GEMINI_API_KEY
      },
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM }] },
        contents: [{ role: "user", parts: [{ text: message }] }],
        generationConfig: { temperature: 0.6, maxOutputTokens: 400 }
      })
    });

    if (!aiRes.ok) {
      const detail = await aiRes.text().catch(function () { return ""; });
      console.error("Gemini error", aiRes.status, detail.slice(0, 300));
      return json(res, 502, { error: "The assistant is unavailable right now. Please try again later." });
    }

    const data = JSON.parse(await aiRes.text());
    const parts = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
    const raw = parts ? parts.map(function (p) { return p.text || ""; }).join("").trim() : "";
    if (!raw) return json(res, 502, { error: "The assistant returned an empty response. Please try again." });
    return json(res, 200, { reply: plainReply(raw) });
  } catch (err) {
    return json(res, 500, { error: "Network error. Please check your connection and try again." });
  }
};
