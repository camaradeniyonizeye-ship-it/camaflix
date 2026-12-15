#!/usr/bin/env node
/* scripts/whatsapp-bot.mjs — 24/7 Camaflix WhatsApp auto-reply bot.

   Runs anywhere free (Render free tier, local, Actions) and:
     1. Serves a tiny node:http health endpoint on PORT (default 3000)
        returning 200 "OK" so Render + UptimeRobot keep the service awake.
     2. Connects to WhatsApp with Baileys using WA_CREDS_B64 (the SAME
        base64 session secret produced by scripts/whatsapp-autopost.mjs
        --pair). Reconnects automatically on transient drops.
     3. Auto-replies to incoming PRIVATE messages (groups + own messages
        ignored) in Kinyarwanda + English:
          - "vip" / "gura" / "pay"  -> VIP info + support number
          - "help" / "menu" / "muraho" -> welcome menu
          - anything else           -> top 5 matching titles (movies +
             series) via lib/db-read-failover.mjs (primary first, mirror
             failover), each with umusobanuzi + direct watch link.

   Strict data discipline: READ-ONLY catalog queries (one source wins,
   zero dual-writes), and no files under api/ are touched. */

import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import makeWASocket, {
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
} from "@whiskeysockets/baileys";
import { movieSources, seriesSources, readTableWithFailover } from "../lib/db-read-failover.mjs";
import slugPkg from "../lib/slug.js";
const { slugFor } = slugPkg;

/* ------------------------------ config ----------------------------------- */

const PORT = parseInt(process.env.PORT || "3000", 10) || 3000;
const SITE = "https://camaflixfilms.vercel.app";
const SUPPORT_PHONE = "+250 798 373 539";
const AUTH_DIR = path.resolve(process.env.WA_AUTH_DIR || ".wa-auth");
const CATALOG_TTL_MS = 10 * 60 * 1000; /* re-read catalog every 10 min max */
const REPLY_COOLDOWN_MS = 3000; /* per-sender anti-loop cooldown */

/* ------------------------- keep-alive HTTP server ------------------------- */

http
  .createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("OK");
  })
  .listen(PORT, () => console.log(`[bot] keep-alive server listening on :${PORT}`));

/* --------------------- session (WA_CREDS_B64 -> files) -------------------- */

function decodeAuthDir(dir, b64) {
  /* WA_CREDS_B64 accepts BOTH shapes:
     1. a Base64-encoded JSON bundle  (what whatsapp-autopost.mjs --pair prints)
     2. a raw JSON object mapping filenames -> Base64 file contents
     Every entry is Base64-decoded to UTF-8, validated with JSON.parse
     (Baileys auth files are all JSON), and only then written. A corrupt
     .wa-auth/ folder is always deleted first so stale files can never
     poison the session. */
  fs.rmSync(dir, { recursive: true, force: true }); /* wipe corrupt/stale state */
  const raw = String(b64 || "").trim();
  let map;
  const asJson = (s) => {
    const parsed = JSON.parse(s);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not a JSON object");
    return parsed;
  };
  try {
    map = asJson(Buffer.from(raw, "base64").toString("utf8")); /* shape 1 */
  } catch {
    map = asJson(raw); /* shape 2 (raw JSON object) */
  }
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, contentB64] of Object.entries(map)) {
    const flat = path.basename(name.replace(/\\/g, "/")); /* always flat: .wa-auth/<filename> */
    let content;
    try {
      content = Buffer.from(String(contentB64).trim(), "base64").toString("utf8");
      JSON.parse(content); /* validate — reject corrupt/truncated entries */
    } catch (e) {
      console.warn(`[bot] skipping corrupt auth entry "${name}": ${e.message}`);
      continue;
    }
    fs.writeFileSync(path.join(dir, flat), content);
  }
  /* Baileys may leave the newest creds write as creds.json.tmp — promote it
     so the session identity is never lost. */
  const credsPath = path.join(dir, "creds.json");
  const tmpPath = path.join(dir, "creds.json.tmp");
  if (!fs.existsSync(credsPath) && fs.existsSync(tmpPath)) {
    fs.copyFileSync(tmpPath, credsPath);
  }
  if (!fs.existsSync(credsPath)) {
    /* Fingerprint diagnostics: compare these against the known-good
       secret (logged at startup) — if they differ, the WA_CREDS_B64
       value was mangled during copy-paste into the env settings. */
    console.error(
      `[bot] WA_CREDS_B64 fingerprint: length=${raw.length} sha256=${crypto.createHash("sha256").update(raw).digest("hex").slice(0, 16)} starts="${raw.slice(0, 24)}" ends="${raw.slice(-24)}"`
    );
    throw new Error(
      "decoded .wa-auth/ has no valid creds.json — the WA_CREDS_B64 secret is wrong or corrupted (copied with a typo/omission). Re-copy the EXACT value (verify the fingerprint above matches: length=3560 sha256=7bfde38dca6d16ed) or re-pair and update it."
    );
  }
}

/* ----------------------------- catalog cache ------------------------------ */

let catalogCache = { entries: [], at: 0 };

async function loadCatalog() {
  if (Date.now() - catalogCache.at < CATALOG_TTL_MS) return catalogCache.entries;
  const buckets = await Promise.all([
    readTableWithFailover(movieSources(), "movies", () => {}),
    readTableWithFailover(seriesSources(), "series", () => {}),
  ]);
  const entries = [];
  for (const bucket of buckets) {
    for (const row of bucket.rows) {
      const title = String(row.title || "").trim();
      const slug = slugFor(row);
      if (!title || !slug) continue;
      entries.push({
        title,
        slug,
        type: bucket.kind === "series" ? "Series" : "Movie",
        interpreter: String(row.dubber || "").trim() || "CamaFlix Team",
        year: row.year ? String(row.year) : "",
      });
    }
  }
  if (entries.length) catalogCache = { entries, at: Date.now() };
  return entries;
}

function normalize(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/* ------------------------------ replies ----------------------------------- */

function vipReply() {
  return [
    "⭐ *CAMAFLIX VIP* ⭐",
    "",
    "Saba amakuru y'ubufasha bw'VIP (VIP details):",
    `${SITE}/vip`,
    "",
    "Ubufashwa / Support (WhatsApp):",
    SUPPORT_PHONE,
    "",
    "— Camaflix Films 🎬",
  ].join("\n");
}

function menuReply() {
  return [
    "Muraho neza! 👋 Urukundo rwo kuri *Camaflix Films* 🎬",
    "",
    "Andika izina ry'ikinamico cyangwa urwenya ushaka (type any movie or series name) — nzakugarukisha ibyiza byose!",
    "",
    "Amabwiriza (quick commands):",
    "• *help* / *menu* — iyi menu (this menu)",
    "• *vip* / *gura* / *pay* — amakuru y'ubufasha bw'VIP (VIP info)",
    "",
    `${SITE}`,
  ].join("\n");
}

async function searchReply(query) {
  const q = normalize(query);
  if (!q) return menuReply();
  const catalog = await loadCatalog();
  if (!catalog.length) {
    return "Mbabaze, ubu ntago nshobora kwegera urutonde (catalog is unreachable). Gerageza mukanya 🙏\n" + `${SITE}`;
  }
  const scored = [];
  for (const e of catalog) {
    const t = normalize(e.title);
    let score = 0;
    if (t === q) score = 100;
    else if (t.startsWith(q)) score = 80;
    else if (t.includes(q)) score = 60;
    else {
      /* all words present anywhere in the title */
      const words = q.split(" ").filter((w) => w.length > 1);
      if (words.length && words.every((w) => t.includes(w))) score = 40;
    }
    if (score) scored.push({ e, score });
  }
  scored.sort((a, b) => b.score - a.score || a.e.title.localeCompare(b.e.title));
  const top = scored.slice(0, 5);
  if (!top.length) {
    return [
      `Mbabaze, sinabonye "${query.trim()}" 😔 (no match found).`,
      "",
      "Gerageza izina rindi, cyangwa andika *menu* ubone uko twihishira.",
      `${SITE}`,
    ].join("\n");
  }
  const lines = [`Nasanze ibi ${top.length} (top matches):`, ""];
  for (const { e } of top) {
    lines.push(
      `🎬 *${e.title}${e.year ? ` (${e.year})` : ""}* — ${e.type} — umusobanuzi: *${e.interpreter}*`,
      `${SITE}/watch/${encodeURIComponent(e.slug)}`,
      ""
    );
  }
  lines.push("Fyonda kuri link urebe (click to watch) 🍿");
  return lines.join("\n");
}

async function replyTo(text) {
  const t = normalize(text);
  if (!t) return null;
  if (/\b(vip|gura|pay)\b/.test(t)) return vipReply();
  if (/\b(help|menu|muraho)\b/.test(t)) return menuReply();
  return searchReply(t);
}

/* ------------------------------- socket ----------------------------------- */

let lastReplyAt = new Map(); /* jid -> ts */

async function startSock() {
  const version = (await fetchLatestBaileysVersion().catch(() => undefined))?.version;
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const sock = makeWASocket({ ...(version ? { version } : {}), auth: state });
  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async (u) => {
    if (u.connection === "open") {
      console.log(`[bot] connected as ${state.creds?.me?.id || "(unknown)"} — listening for DMs`);
    }
    if (u.connection === "close") {
      const code = u.lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        console.error("[bot] session logged out — re-run --pair and refresh the WA_CREDS_B64 secret.");
        process.exit(1);
      }
      console.log(`[bot] disconnected (code ${code}) — reconnecting in 5s...`);
      setTimeout(() => startSock().catch((e) => console.error("[bot] reconnect failed:", e.message)), 5000);
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return; /* ignore historical/sent backups */
    for (const m of messages) {
      try {
        if (!m || !m.key || m.key.fromMe) continue;
        const jid = m.key.remoteJid || "";
        /* DMs only — accept classic @s.whatsapp.net JIDs AND new-style @lid JIDs
           (WhatsApp now delivers many private chats as <number>@lid; without this
           the bot silently ignores them and never replies) */
        if (!jid.endsWith("@s.whatsapp.net") && !jid.endsWith("@lid")) continue; /* ignore groups/newsletters/status */
        const inner = m.message?.ephemeralMessage?.message || m.message; /* unwrap view-once/ephemeral */
        const text =
          inner?.conversation ||
          inner?.extendedTextMessage?.text ||
          "";
        if (!text.trim()) continue;

        const now = Date.now();
        const last = lastReplyAt.get(jid) || 0;
        if (now - last < REPLY_COOLDOWN_MS) continue; /* anti-loop */
        lastReplyAt.set(jid, now);

        console.log(`[bot] DM from ${jid}: "${text.trim().slice(0, 80)}"`);
        const reply = await replyTo(text);
        if (!reply) continue;
        await sock.sendPresenceUpdate("composing", jid).catch(() => {});
        await new Promise((r) => setTimeout(r, 800)); /* feels human */
        await sock.sendMessage(jid, { text: reply });
        console.log(`[bot] replied to ${jid}`);
      } catch (e) {
        console.error("[bot] message handling error:", e.message);
      }
    }
  });

  return sock;
}

/* -------------------------------- main ------------------------------------ */

(async () => {
  if (!process.env.WA_CREDS_B64) {
    console.error(
      "WA_CREDS_B64 is not set.\n" +
        "1. Pair: node scripts/whatsapp-autopost.mjs --pair (or the WhatsApp Channel Pairing workflow)\n" +
        "2. Copy the printed base64 into the WA_CREDS_B64 environment variable / Render env.\n" +
        "3. Re-run this bot."
    );
    process.exit(1);
  }
  {
    const raw = String(process.env.WA_CREDS_B64 || "").trim();
    console.log(
      `[bot] WA_CREDS_B64 fingerprint: length=${raw.length} sha256=${crypto.createHash("sha256").update(raw).digest("hex").slice(0, 16)} starts="${raw.slice(0, 24)}" ends="${raw.slice(-24)}"`
    );
  }
  decodeAuthDir(AUTH_DIR, process.env.WA_CREDS_B64);
  /* warm the catalog cache so the first DM answers fast */
  loadCatalog()
    .then((n) => console.log(`[bot] catalog warmed: ${n.length} titles`))
    .catch((e) => console.error("[bot] catalog warm-up failed (will retry on first DM):", e.message));
  await startSock();
  console.log("[bot] running — Ctrl+C to stop");
})().catch((err) => {
  console.error("[bot] fatal:", err);
  process.exit(1);
});
