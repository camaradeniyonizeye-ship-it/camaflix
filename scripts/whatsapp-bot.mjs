#!/usr/bin/env node
/* scripts/whatsapp-bot.mjs — 24/7 Camaflix WhatsApp auto-reply bot.

   Runs anywhere free (Render free tier, local, Actions) and:
     1. Serves a tiny node:http health endpoint on PORT (default 3000)
        returning 200 "OK" so Render + UptimeRobot keep the service awake.
     2. Connects to WhatsApp with Baileys using WA_CREDS_B64 (the SAME
        base64 session secret produced by scripts/whatsapp-autopost.mjs
        --pair). Reconnects automatically on transient drops.
     3. Runs as a THIN BRIDGE: every inbound PRIVATE message (text, image or
        voice note) is forwarded to the Camaflix Care Worker
        (WA_WORKER_URL, auth BRIDGE_SECRET) which owns the AI reply,
        payment-receipt verification and escalation state. Only when the
        worker is unreachable does it fall back to the built-in local
        responder (VIP info / menu / catalog search) so viewers are never
        left hanging.

   Data: uses its OWN linked-device secret WA_BOT_CREDS_B64 — never
   WA_CREDS_B64 (that session belongs to whatsapp-autopost.mjs; two
   sockets on one linked device kick each other off).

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
  downloadMediaMessage,
} from "@whiskeysockets/baileys";
import QR from "qrcode-terminal";
import CFG from "../lib/camaflix-config.js";
import { movieSources, seriesSources, readTableWithFailover } from "../lib/db-read-failover.mjs";
import slugPkg from "../lib/slug.js";
const { slugFor } = slugPkg;

/* ------------------------------ config ----------------------------------- */

const PORT = parseInt(process.env.PORT || "3000", 10) || 3000;
const SITE = CFG.SITE;
const SUPPORT_PHONE = CFG.SUPPORT_PHONE;
const WA_WORKER_URL = (process.env.WA_WORKER_URL || "").replace(/\/+$/, "");
const BRIDGE_SECRET = process.env.BRIDGE_SECRET || "";
const MEDIA_MAX_B64 = 4000000; /* ~4MB base64 cap for forwarded media */
const AUTH_DIR = path.resolve(process.env.WA_AUTH_DIR || ".wa-auth");
const CATALOG_TTL_MS = 10 * 60 * 1000; /* re-read catalog every 10 min max */
const REPLY_COOLDOWN_MS = 3000; /* per-sender anti-loop cooldown */

/* ------------------------- CLI flags (--pair mode) ------------------------ */

const argv = process.argv.slice(2);
const HAS_PAIR = argv.includes("--pair");
const PAIR_PHONE = (
  (argv.find((a) => a.startsWith("--phone=")) || "").split("=")[1] || ""
).replace(/[^0-9]/g, "");
const PAIR_TIMEOUT_MS =
  parseInt(((argv.find((a) => a.startsWith("--pair-timeout=")) || "").split("=")[1] || "0"), 10) || 0;

/* ------------------------- keep-alive HTTP server ------------------------- */

/* UptimeRobot / Render pings: "/" ALWAYS answers 200 fast (a monitor must
   never flap during a WhatsApp reconnect); "/health" reports real state. */
const BOT_STATE = {
  startedAt: Date.now(),
  connected: false,
  connectedSince: 0,
  lastDisconnect: "",
};

http
  .createServer((req, res) => {
    const url = (req.url || "/").split("?")[0];
    if (url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          connected: BOT_STATE.connected,
          connectedSince: BOT_STATE.connectedSince
            ? new Date(BOT_STATE.connectedSince).toISOString()
            : null,
          lastDisconnect: BOT_STATE.lastDisconnect,
          uptimeSec: Math.floor((Date.now() - BOT_STATE.startedAt) / 1000),
        })
      );
      return;
    }
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("OK");
  })
  .listen(PORT, () => console.log(`[bot] keep-alive server listening on :${PORT}`));

/* Never let a stray async error kill the container: a crash means a Render
   restart, which means WhatsApp offline for minutes (red bars). */
process.on("unhandledRejection", (r) =>
  console.error("[bot] unhandledRejection:", (r && r.message) || r)
);
process.on("uncaughtException", (e) =>
  console.error("[bot] uncaughtException:", (e && e.message) || e)
);

/* Bounded Map for Baileys retry counters — keeps RAM flat on the 512MB tier. */
class BoundedMap extends Map {
  constructor(max = 200) {
    super();
    this.max = max;
  }
  set(k, v) {
    super.set(k, v);
    if (this.size > this.max) {
      const oldest = this.keys().next().value;
      if (oldest !== undefined) super.delete(oldest);
    }
    return this;
  }
}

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

/* Inverse of decodeAuthDir: the whole .wa-auth/ folder as ONE base64 string
   (JSON map of relative path -> base64 content) to copy into WA_BOT_CREDS_B64. */
function encodeAuthDir(dir) {
  const tmpPath = path.join(dir, "creds.json.tmp");
  const credsPath = path.join(dir, "creds.json");
  if (!fs.existsSync(credsPath) && fs.existsSync(tmpPath)) {
    fs.copyFileSync(tmpPath, credsPath);
  }
  const map = {};
  const walk = (rel) => {
    for (const name of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel ? `${rel}/${name.name}` : name.name;
      if (name.isDirectory()) walk(child);
      else if (!/^pre-key-/.test(name.name) && !name.name.endsWith(".tmp") && !name.name.endsWith(".bak"))
        map[child] = fs.readFileSync(path.join(dir, child)).toString("base64");
    }
  };
  walk("");
  return Buffer.from(JSON.stringify(map)).toString("base64");
}

/* ------------------------------ pair mode -------------------------------- */

/* Pair from ANYWHERE (restricted PC, phone browser): run this script with
   --pair on the bot host (Render start command or one-off job) and read the
   service LOGS. With --phone=2507... an 8-character pairing code is printed
   — type it on the phone (WhatsApp > Linked Devices > Link with phone
   number). On success the full WA_BOT_CREDS_B64 bundle is printed to the
   (private) service logs to copy into the environment variables. */
async function pairMode() {
  fs.mkdirSync(AUTH_DIR, { recursive: true });
  const version = (await fetchLatestBaileysVersion().catch(() => undefined))?.version;
  let attempts = 0;

  const start = async () => {
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const sock = makeWASocket({ ...(version ? { version } : {}), auth: state });
    sock.ev.on("creds.update", saveCreds);

    let pairingCodeRequested = false;
    const requestPairingCode = async () => {
      if (pairingCodeRequested || !PAIR_PHONE || state.creds?.registered) return;
      pairingCodeRequested = true;
      await new Promise((r) => setTimeout(r, 2000));
      for (let tries = 1; tries <= 2; tries++) {
        try {
          const code = await sock.requestPairingCode(PAIR_PHONE);
          const formatted = code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
          console.log(`\n=========================================================`);
          console.log(`  PHONE: open WhatsApp > Settings > Linked Devices >`);
          console.log(`  Link a Device > Link with phone number (+${PAIR_PHONE})`);
          console.log(`  and enter this code NOW (expires in ~2 minutes):`);
          console.log(`\n  === PAIRING CODE: ${formatted} ===\n`);
          console.log(`=========================================================\n`);
          return;
        } catch (e) {
          console.error(`[pair] pairing-code request failed (try ${tries}/2):`, e.message);
          if (tries < 2) await new Promise((r) => setTimeout(r, 4000));
        }
      }
      console.error("[pair] could not get a pairing code — scan the QR printed above instead.");
    };

    sock.ev.on("connection.update", async (u) => {
      if (u.qr && attempts <= 3) {
        if (PAIR_PHONE && !pairingCodeRequested) {
          console.log(`[pair] requesting a pairing code for +${PAIR_PHONE}...`);
          await requestPairingCode();
        } else if (!PAIR_PHONE) {
          console.log("[pair] scan this QR: WhatsApp > Settings > Linked Devices > Link a Device");
          QR.generate(u.qr, { small: true });
          console.log("(or re-run with --phone=2507... for a typeable pairing code)");
        }
      }
      if (u.connection === "open") {
        console.log(`[pair] connected as ${state.creds?.me?.name || state.creds?.me?.id || "(unknown)"}`);
        await new Promise((r) => setTimeout(r, 1500)); /* let final creds flush */
        let b64;
        try {
          b64 = encodeAuthDir(AUTH_DIR);
        } catch (e) {
          console.error("[pair] failed to encode session:", e.message);
          process.exit(1);
        }
        console.log(`\n================ PAIRING COMPLETE =================`);
        console.log(`Copy this ENTIRE string into the environment variable`);
        console.log(`WA_BOT_CREDS_B64 (Render > Environment):\n`);
        console.log(b64);
        console.log(`\nThen: set WA_WORKER_URL + BRIDGE_SECRET, remove --pair`);
        console.log(`from the Start Command, and redeploy.`);
        console.log(`===================================================\n`);
        try { sock.end(undefined); } catch { /* already closed */ }
        setTimeout(() => process.exit(0), 1000);
      }
      if (u.connection === "close") {
        const code = u.lastDisconnect?.error?.output?.statusCode;
        if (code === DisconnectReason.loggedOut) {
          console.error("[pair] session logged out — clear the auth dir and re-run --pair.");
          process.exit(1);
        }
        if (attempts++ < 3) {
          console.log(`[pair] reconnecting (${attempts}/3)...`);
          setTimeout(start, 3000);
        } else {
          console.error("[pair] could not connect after 3 attempts — re-run --pair.");
          process.exit(1);
        }
      }
    });
  };

  if (PAIR_TIMEOUT_MS) {
    setTimeout(() => {
      console.error(`[pair] timed out after ${Math.round(PAIR_TIMEOUT_MS / 1000)}s — the phone never linked.`);
      console.error("[pair] re-deploy with --pair and enter the NEW pairing code within 2 minutes.");
      process.exit(1);
    }, PAIR_TIMEOUT_MS).unref();
  }
  await start();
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

/* Periodic TTL cleanup so the cooldown map never grows unbounded on long
   uptimes (Render/Actions run this process for days). */
const COOLDOWN_TTL_MS = 60 * 60 * 1000; /* entries older than 1h are stale */
setInterval(() => {
  const cutoff = Date.now() - COOLDOWN_TTL_MS;
  for (const [jid, ts] of lastReplyAt) {
    if (ts < cutoff) lastReplyAt.delete(jid);
  }
}, 10 * 60 * 1000).unref();

/* Forward one inbound message to the Camaflix Care Worker.
   Returns { reply, paused } or null when the worker is not configured. */
async function askWorker({ from, userText, profileName, mediaBase64, mediaMimeType }) {
  if (!WA_WORKER_URL || !BRIDGE_SECRET) return null;
  try {
    const res = await fetch(WA_WORKER_URL + "/", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + BRIDGE_SECRET,
      },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({ from, userText, profileName, mediaBase64, mediaMimeType }),
    });
    if (!res.ok) {
      console.error(`[bot] worker HTTP ${res.status} — using local responder`);
      return null;
    }
    const j = await res.json().catch(() => null);
    if (!j || typeof j !== "object") return null;
    return { reply: typeof j.reply === "string" ? j.reply : "", paused: !!j.paused };
  } catch (e) {
    console.error("[bot] worker unreachable:", e.message, "— using local responder");
    return null;
  }
}

const RECONNECT_BASE_MS = 5000;
const RECONNECT_MAX_MS = 60000;
let reconnectAttempts = 0;
let reconnectTimer = null;

async function startSock() {
  const version = (await fetchLatestBaileysVersion().catch(() => undefined))?.version;
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const sock = makeWASocket({
    ...(version ? { version } : {}),
    auth: state,
    syncFullHistory: false, /* no full history dump — keeps RAM low */
    markOnlineOnConnect: false, /* fewer surprise backlog pushes on boot */
    keepAliveIntervalMs: 25000, /* stay warm behind Render's proxy */
    connectTimeoutMs: 60000,
    defaultQueryTimeoutMs: 60000,
    msgRetryCounterCache: new BoundedMap(100),
  });
  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async (u) => {
    if (u.connection === "open") {
      reconnectAttempts = 0;
      BOT_STATE.connected = true;
      BOT_STATE.connectedSince = Date.now();
      console.log(`[bot] connected as ${state.creds?.me?.id || "(unknown)"} — listening for DMs`);
    }
    if (u.connection === "close") {
      BOT_STATE.connected = false;
      BOT_STATE.lastDisconnect = `${u.lastDisconnect?.error?.message || "unknown"} (code ${
        u.lastDisconnect?.error?.output?.statusCode
      }) at ${new Date().toISOString()}`;
      const code = u.lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        console.error("[bot] session logged out — re-run --pair and refresh the WA_CREDS_B64 secret.");
        process.exit(1);
      }
      if (reconnectTimer) return; /* one reconnect timer at a time */
      const waitMs = Math.min(RECONNECT_BASE_MS * Math.pow(2, reconnectAttempts++), RECONNECT_MAX_MS);
      console.log(`[bot] disconnected (code ${code}) — reconnecting in ${Math.round(waitMs / 1000)}s...`);
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        startSock().catch((e) => console.error("[bot] reconnect failed:", e.message));
      }, waitMs);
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
        const text = String(
          inner?.conversation ||
          inner?.extendedTextMessage?.text ||
          ""
        );

        /* Multimodal inbound: payment-receipt screenshots, posters and voice
           notes ride to the worker as base64 (capped). */
        let mediaBase64 = "";
        let mediaMimeType = "";
        const mediaNode = inner?.imageMessage || inner?.audioMessage || null;
        if (mediaNode) {
          try {
            const buf = await downloadMediaMessage(
              m,
              { reuploadRequest: sock.updateMediaMessage },
              {}
            );
            if (buf && buf.length) {
              const b64 = buf.toString("base64");
              if (b64.length <= MEDIA_MAX_B64) {
                mediaBase64 = b64;
                mediaMimeType = String(mediaNode.mimeType || (inner?.imageMessage ? "image/jpeg" : "audio/ogg"));
              } else {
                console.log(`[bot] media too large from ${jid} (${b64.length} b64) — dropping media, keeping text`);
              }
            }
          } catch (eMedia) {
            console.error("[bot] media download failed:", eMedia.message);
          }
        }

        if (!text.trim() && !mediaBase64) continue;

        const now = Date.now();
        const last = lastReplyAt.get(jid) || 0;
        if (now - last < REPLY_COOLDOWN_MS) continue; /* anti-loop */
        lastReplyAt.set(jid, now);

        console.log(`[bot] DM from ${jid}: "${(text.trim() || mediaMimeType).slice(0, 80)}"`);

        /* 1) The Care Worker owns the real answer (AI, receipts, pause state). */
        const out = await askWorker({
          from: jid,
          userText: text.trim(),
          profileName: String(m.pushName || "").slice(0, 80),
          mediaBase64,
          mediaMimeType,
        });

        /* 2) Human handoff (or any paused state): stay completely silent. */
        if (out && out.paused) {
          console.log(`[bot] ${jid} is paused (human handoff) — staying silent`);
          continue;
        }

        /* 3) Otherwise reply with the worker's answer, or the built-in
              responder when the worker is unreachable/misconfigured. */
        const reply = (out && out.reply) || (out ? "" : await replyTo(text || ""));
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
  if (HAS_PAIR) {
    console.log("[bot] PAIR MODE — watch these logs for the pairing code / session bundle.");
    await pairMode();
    return;
  }
  if (!process.env.WA_BOT_CREDS_B64) {
    console.error(
      "WA_BOT_CREDS_B64 is not set.\n" +
        "Pair from anywhere (no local PC needed):\n" +
        "  1. Set the service Start Command to:\n" +
        "       node scripts/whatsapp-bot.mjs --pair --phone=250798373539 --pair-timeout=180000\n" +
        "     (or run locally: node scripts/whatsapp-bot.mjs --pair --phone=250798373539)\n" +
        "  2. Open the service LOGS, type the 8-character pairing code on the phone\n" +
        "     (WhatsApp > Linked Devices > Link with phone number) within ~2 minutes.\n" +
        "  3. Copy the printed WA_BOT_CREDS_B64 base64 into the environment variables.\n" +
        "  4. Restore the Start Command to: node scripts/whatsapp-bot.mjs\n" +
        "     and add WA_WORKER_URL + BRIDGE_SECRET.\n" +
        "NEVER reuse WA_CREDS_B64 here: that session belongs to the autopost, and two\n" +
        "sockets on one linked device kick each other off."
    );
    process.exit(1);
  }
  {
    const raw = String(process.env.WA_BOT_CREDS_B64 || "").trim();
    console.log(
      `[bot] WA_CREDS_B64 fingerprint: length=${raw.length} sha256=${crypto.createHash("sha256").update(raw).digest("hex").slice(0, 16)} starts="${raw.slice(0, 24)}" ends="${raw.slice(-24)}"`
    );
  }
  decodeAuthDir(AUTH_DIR, process.env.WA_BOT_CREDS_B64);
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
