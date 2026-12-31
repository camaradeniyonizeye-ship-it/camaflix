#!/usr/bin/env node
/* scripts/whatsapp-autopost.mjs — 100% free, zero-server WhatsApp Channel
   auto-publisher via @whiskeysockets/baileys + GitHub Actions.

   Modes:
     --pair                Interactive pairing (terminal QR, or a pairing code
                           with --phone=2507...). Saves session keys under
                           .wa-auth/ and prints the exact base64 string to
                           paste into the GitHub secret WA_CREDS_B64.
     --publish  (default)  Posts the newest not-yet-posted titles to the
                           Channel using env secrets WA_CREDS_B64 +
                           WA_CHANNEL_JID, then records them in
                           data/whatsapp-posted.json.

   Common flags:
     --phone=2507...       Phone number for pairing-code pairing (--pair).
     --jid=<@newsletter>   Optional: validate a specific Channel JID in
                           --pair mode.
     --batch=2             How many titles per publish run (default 2).
     --auth-dir=.wa-auth   Session key folder (gitignored, never committed).
     --secret-file=<path>  --pair: write WA_CREDS_B64 + WA_CHANNEL_JID into
                           this file (e.g. out/wa-pairing.txt) instead of
                           printing the raw base64 to stdout — for CI where
                           logs are public.
     --pair-timeout=<ms>   --pair: hard watchdog; exit 1 after this many ms
                           if the phone never links (e.g. 150000 in CI).

   Data discipline (strict): movies read ONLY from SUPABASE_URL (Server 1,
   public.movies); series read ONLY from SUPABASE_2_URL (Server 2,
   public.series). NO dual-reads/writes, and no files under api/ are touched.

   Post format mirrors scripts/export-whatsapp-posts.mjs: caption + the
   single canonical https://watch.camaflixfilms.workers.dev/watch/<slug> link —
   no download links, no raw image URLs, so WhatsApp renders one clean
   poster preview card. */

import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import sharp from "sharp";
import makeWASocket, {
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
} from "@whiskeysockets/baileys";
import QR from "qrcode-terminal";
import slugPkg from "../lib/slug.js";
const { slugFor } = slugPkg;
import {
  movieSources,
  seriesSources,
  readTableWithFailover,
} from "../lib/db-read-failover.mjs";

/* ------------------------------- flags ---------------------------------- */

function flag(name, def) {
  const hit = process.argv.find((a) => a.startsWith("--" + name + "="));
  return hit ? hit.split("=").slice(1).join("=") : def;
}
const HAS = (name) => process.argv.includes("--" + name);
const MODE = HAS("pair") ? "pair" : "publish";
const PHONE = flag("phone", "").replace(/[^0-9]/g, "");
const JID_HINT = flag("jid", "");
const BATCH = (() => {
  const n = parseInt(flag("batch", "10"), 10);
  return Number.isFinite(n) && n > 0 ? n : 2;
})();
const AUTH_DIR = path.resolve(flag("auth-dir", ".wa-auth"));
/* --loop=<seconds>: keep ONE WhatsApp connection and post a batch every
   30 min until the window ends, committing+pushing the tracker each round.
   0 (default) = legacy single-batch run. */
const LOOP = Math.max(0, parseInt(flag("loop", "0"), 10) || 0);
const LOOP_END = Date.now() + LOOP * 1000;
const POSTED_FILE = path.resolve("data/whatsapp-posted.json");
const SECRET_FILE = flag("secret-file", "");
const PAIR_TIMEOUT = (() => {
  const n = parseInt(flag("pair-timeout", "0"), 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
})();
/* Custom 8-char pairing code (Baileys requestPairingCode 2nd arg) — lets
   the owner KNOW the code in advance (e.g. CAMAFLIX) instead of racing to
   read a random one from CI logs. */
const PAIR_CODE = flag("pair-code", "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/* The Camaflix Channel. IMPORTANT: the code in the public channel link
   (https://whatsapp.com/channel/0029Vb9BtmLHQbS4UHSUlu0b) is an INVITE code,
   NOT a JID. Real newsletter JIDs are numeric
   (e.g. 120363413363487123@newsletter) and are resolved from the invite code
   via newsletterMetadata("invite", ...). Sending to "<invite>@newsletter"
   resolves without error but the posts NEVER appear in the channel. */
const KNOWN_CHANNEL_INVITE = "0029Vb9BtmLHQbS4UHSUlu0b";
const KNOWN_CHANNEL_JID = "120363413363487123@newsletter";

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://watch.camaflixfilms.workers.dev";
const WA_CHANNEL_JID = (process.env.WA_CHANNEL_JID || "").trim();

/* ------------------------------ helpers --------------------------------- */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* Real newsletter JIDs are numeric (<digits>@newsletter). Anything else
   (e.g. an invite code with "@newsletter" appended) is resolved through the
   invite-code GraphQL query so posts land in the REAL channel. */
const NEWSLETTER_JID_RE = /^\d+@newsletter$/;

async function resolveChannelJid(sock, jidOrCode) {
  const raw = String(jidOrCode || "").trim();
  if (NEWSLETTER_JID_RE.test(raw)) return raw;
  const invite = raw.replace(/@newsletter$/, "");
  const meta = await sock.newsletterMetadata("invite", invite);
  const resolved = String(meta?.id || "").trim();
  if (!NEWSLETTER_JID_RE.test(resolved)) {
    throw new Error(`could not resolve channel "${raw}" into a numeric @newsletter JID`);
  }
  const nm = meta?.thread_metadata?.name;
  const name = typeof nm === "string" ? nm : nm?.text || "";
  console.log(`[autopost] resolved channel invite ${invite} -> ${resolved}${name ? ` ("${name}")` : ""}`);
  return resolved;
}

function firstText(...vals) {
  for (const v of vals) {
    const s = String(v || "").trim();
    if (s) return s;
  }
  return "";
}

function shortDescription(desc, fallback) {
  let s = String(desc || "").replace(/\s+/g, " ").trim();
  if (!s) return fallback;
  if (s.length <= 220) return s;
  const cut = s.slice(0, 220);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 120 ? cut.slice(0, lastSpace) : cut).replace(/[,.;:]$/, "") + "…";
}

/* Posts use the SAME caption system as the admin portal's WhatsApp
   auto-share (public/captions.js — 660 genre-pooled Kinyarwanda hooks,
   waHookCaption). captions.js is a plain browser script with no DOM
   dependencies, so we evaluate it in Node and reuse it verbatim. */
const CAPTIONS_FILE = path.resolve("public/captions.js");
let _waHookCaption = null;
function captionBuilder() {
  if (_waHookCaption) return _waHookCaption;
  const src = fs.readFileSync(CAPTIONS_FILE, "utf8");
  const factory = new Function(`${src}\n;return { waHookCaption };`);
  ({ waHookCaption: _waHookCaption } = factory());
  return _waHookCaption;
}

/* Single canonical watch link only (lib/slug.js slugFor matches the live
   /watch/<slug> routing in lib/api/watch.js). Caption comes from the admin
   auto-share pool system — identical to what the admin portal publishes. */
function formatPost(e) {
  return captionBuilder()(
    {
      title: e.title,
      dubber: e.interpreter,
      genre: e.genre,
      country: e.country,
      type: e.type,
      se: e.se || "",
    },
    `${SITE}/watch/${encodeURIComponent(e.slug)}`
  );
}

/* ------------------ post format (OG link-preview card) -------------------- */

/* Channel posts send text + linkPreview so WhatsApp renders the same OG card
   a normal link share gets: title, description and the watch page's og:image
   poster as a compact thumbnail. Big media-image posts (full poster + caption)
   caused channel unfollows, so they are opt-in only: run with --media or set
   WA_POST_FORMAT=image. The thumbnail (jpegThumbnail) is a square 512x512
   crop of the same poster the watch page serves as og:image. */
const MEDIA_MODE =
  HAS("media") || String(process.env.WA_POST_FORMAT || "").toLowerCase() === "image";
const PREVIEW_THUMB_SIZE = 512;
const POSTER_MAX_WIDTH = 640;
/* Keep the posted poster SMALL IN BYTES: WhatsApp auto-downloads images on
   the viewer's phone (a per-phone setting no sender can disable), so the
   least we can do is make that download nearly free. Display size in the
   channel is independent of file size — a ~40-90 KB JPEG still renders as
   the big picture card. Two-pass: drop to a lower quality if the first
   encode is over ~90 KB. */
const POSTER_MAX_BYTES = 90000;

/* Convert a raw catalog image reference into a DIRECTLY fetchable URL — the
   same conversion the website's posterFor() does. Raw drive.google.com/file/d/
   links and relative paths return HTML or fail outright, which is why autoposts
   silently fell back to the small-thumbnail text format; lh3.googleusercontent
   serves the actual image bytes. */
function posterSourceUrl(img, size) {
  const sz = parseInt(size, 10) || 1000;
  const u = String(img || "").trim();
  if (!u) return "";
  if (/drive\.google\.com|googleusercontent\.com|^[-\w]{20,}$/.test(u)) {
    const id = u.match(/[-\w]{20,}/);
    if (id) return `https://lh3.googleusercontent.com/d/${id[0]}=w${sz}`;
  }
  if (/^https?:\/\//i.test(u)) {
    return u.replace(/(image\.tmdb\.org\/t\/p\/)original\//i, `$1w${Math.min(sz, 780)}/`);
  }
  return SITE + (u.charAt(0) === "/" ? u : "/" + u);
}

/* Never post the site logo / placeholder art as a channel poster. */
function isPlaceholderImg(img) {
  return /(^|\/)(icon-19[24]|icon-512|placeholder|no-poster)([.\-?#]|$)/i.test(String(img || ""));
}

/* Last-resort poster source when a title has no usable image: the trailer's
   YouTube thumbnail (always exists at hqdefault, renders as a big picture). */
function youtubeThumbFor(trailer) {
  const m = String(trailer || "").match(
    /(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/|embed\/))([-\w]{11})/
  );
  return m ? `https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg` : "";
}

async function fetchImageBuffer(imgUrl) {
  const raw = String(imgUrl || "").trim();
  if (!raw || isPlaceholderImg(raw)) return null;
  const candidates = [];
  const direct = posterSourceUrl(raw, 1000);
  if (direct && direct !== raw) candidates.push(direct);
  candidates.push(raw);
  const driveId = /drive\.google\.com|googleusercontent\.com|^[-\w]{20,}$/.test(raw)
    ? (raw.match(/[-\w]{20,}/) || [])[0]
    : null;
  if (driveId) candidates.push(`https://drive.google.com/thumbnail?id=${driveId}&sz=w1000`);
  for (const url of candidates) {
    const jpg = /\.avif([?#]|$)/i.test(url) ? url.replace(/\.avif(?=[?#]|$)/i, ".jpg") : url;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 15000);
      const res = await fetch(jpg, { signal: ctrl.signal, redirect: "follow" });
      clearTimeout(timer);
      if (!res.ok) continue;
      const type = String(res.headers.get("content-type") || "");
      if (!type.startsWith("image/")) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 1024) continue;
      return buf;
    } catch {}
  }
  return null;
}

async function fetchPostPoster(imgUrl) {
  const buf = await fetchImageBuffer(imgUrl);
  if (!buf) return null;
  try {
    const meta = await sharp(buf).metadata();
    const width = Math.min(meta.width || POSTER_MAX_WIDTH, POSTER_MAX_WIDTH);
    const encode = (quality) =>
      sharp(buf)
        .resize({ width, withoutEnlargement: true })
        .jpeg({ quality })
        .toBuffer();
    let poster = await encode(62);
    if (poster.length > POSTER_MAX_BYTES) poster = await encode(45);
    if (poster.length > POSTER_MAX_BYTES * 2 || poster.length < 512) return null;
    const scaled = await sharp(poster).metadata();
    return { buffer: poster, width: scaled.width || width, height: scaled.height || 0 };
  } catch {
    return null;
  }
}

async function fetchPreviewThumbnail(imgUrl) {
  const buf = await fetchImageBuffer(imgUrl);
  if (!buf) return null;
  try {
    const thumb = await sharp(buf)
      .resize(PREVIEW_THUMB_SIZE, PREVIEW_THUMB_SIZE, { fit: "cover", position: "attention" })
      .jpeg({ quality: 80 })
      .toBuffer();
    if (thumb.length > 1000000 || thumb.length < 512) return null;
    return thumb;
  } catch {
    return null;
  }
}

async function buildLinkPreview(e) {
  const url = `${SITE}/watch/${encodeURIComponent(e.slug)}`;
  const title = String(e.title || "").trim();
  if (!title) return undefined;
  const preview = {
    "matched-text": url,
    title,
    description: String(e.description || "").trim() || undefined,
    previewType: 0,
  };
  const thumb = await fetchPreviewThumbnail(e.img);
  if (thumb) preview.jpegThumbnail = thumb;
  return preview;
}

/* --------------------- session-key folder (base64) ----------------------- */

/* The whole .wa-auth/ folder travels as ONE base64 string (a JSON map of
   relative path -> base64 content) so it fits in the WA_CREDS_B64 secret. */
function encodeAuthDir(dir) {
  /* Baileys may leave the latest creds write as creds.json.tmp — promote it
     so the session identity is never lost. Pre-key files are dropped: they
     are 800+ small files (blows past GitHub's 48 KB secret limit) and are
     only needed to DECRYPT old queued messages, not to send. */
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

function decodeAuthDir(dir, b64) {
  const map = JSON.parse(Buffer.from(String(b64).trim(), "base64").toString("utf8"));
  fs.rmSync(dir, { recursive: true, force: true });
  for (const [rel, contentB64] of Object.entries(map)) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(contentB64, "base64"));
  }
}

/* -------------------------- catalog (strict) ----------------------------- */

function fallbackRows(kind) {
  try {
    const j = JSON.parse(fs.readFileSync(path.resolve("data/catalog-fallback.json"), "utf8"));
    const arr = kind === "movie" ? j.movies : j.series;
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

async function loadCatalog() {
  /* Read-only mirror failover: primary first (Server 1 movies / Server 2
     series), mirrors only if the primary fails or is unconfigured. */
  const jobs = [];
  jobs.push(
    readTableWithFailover(movieSources(), "movies", console.log, { select: 'id,title,type,year,genre,genres,dubber,rating,views,country,countries,img,created_at,coming_soon,episodes,"desc","watchUrl","downloadUrl"', order: "created_at.desc", limit: 40 }).then((r) => ({ ...r, kind: "movie" }))
  );
  jobs.push(
    readTableWithFailover(seriesSources(), "series", console.log, { select: 'id,title,type,year,genre,genres,dubber,rating,views,country,countries,img,created_at,coming_soon,episodes,"desc","watchUrl","downloadUrl"', order: "created_at.desc", limit: 40 }).then((r) => ({ ...r, kind: "series" }))
  );
  const buckets = (await Promise.all(jobs)).filter((b) => b.rows.length > 0);
  for (const b of buckets) {
    if (b.source === "none" && b.errors.length) {
      console.error(`WARN: ${b.kind} catalog unavailable (${b.errors.join(" | ")}) — skipping ${b.kind} this run.`);
    }
  }
  /* Zero-DB fail-safe: when a whole kind has no usable source (mirrors
     unconfigured AND Server 1 excluded as a read source), fall back to the
     static snapshot in data/catalog-fallback.json so channel posting
     continues instead of dying. */
  for (const kind of ["movie", "series"]) {
    if (buckets.some((b) => b.kind === kind)) continue;
    const rows = fallbackRows(kind);
    if (rows.length) {
      console.log(`[autopost] ${kind} DB unavailable — using data/catalog-fallback.json (${rows.length} rows)`);
      buckets.push({ kind, rows, source: "fallback", errors: [] });
    }
  }
  const entries = [];
  for (const bucket of buckets) {
    for (const row of bucket.rows) {
      const title = String(row.title || "").trim();
      if (!title) continue;
      const slug = slugFor(row);
      if (!slug) continue;
      entries.push({
        title,
        slug,
        type: bucket.kind,
        interpreter: /^(|unknown|unkown|unknow|n\/?a|none|null|undefined)$/i.test(String(row.dubber || "").trim())
          ? "CamaFlix"
          : String(row.dubber).trim(),
        se: firstText(row.se, row.season, row.season_number, ""),
        genre: firstText(row.genre, Array.isArray(row.genres) ? row.genres.join(", ") : "") || "—",
        country: firstText(row.country, Array.isArray(row.countries) ? row.countries.join(", ") : "") || "—",
        year: row.year ? String(row.year) : "",
        description: shortDescription(
          row.desc,
          `Reba "${title}" yisobanuye mu Kinyarwanda kuri Camaflix Films.`
        ),
        createdRaw: String(row.created_at || ""),
        img: firstText(row.img, row.poster_url, row.poster, ""),
        trailer: firstText(row.trailer, row.youtube_url, row.video, ""),
      });
    }
  }
  return entries;
}

function loadPosted() {
  try {
    const parsed = JSON.parse(fs.readFileSync(POSTED_FILE, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePosted(slugs) {
  fs.mkdirSync(path.dirname(POSTED_FILE), { recursive: true });
  fs.writeFileSync(POSTED_FILE, JSON.stringify(slugs, null, 2) + "\n");
}

/* ------------------------------ sockets ---------------------------------- */

function waitForOpen(sock, timeoutMs = 90000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("WhatsApp connection timed out")), timeoutMs);
    sock.ev.on("connection.update", (u) => {
      if (u.connection === "open") { clearTimeout(timer); resolve(); }
      if (u.connection === "close") {
        const code = u.lastDisconnect?.error?.output?.statusCode;
        if (code === DisconnectReason.loggedOut) {
          clearTimeout(timer);
          reject(new Error("LOGGED_OUT"));
        }
      }
    });
  });
}

async function connect(version) {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const sock = makeWASocket({ ...(version ? { version } : {}), auth: state });
  sock.ev.on("creds.update", saveCreds);
  return sock;
}

/* ------------------------------ pair mode -------------------------------- */

function printPairSecret(channelJid) {
  const b64 = encodeAuthDir(AUTH_DIR);
  const jid = channelJid || KNOWN_CHANNEL_JID;
  if (SECRET_FILE) {
    /* CI mode: write the secrets to a file (uploaded as a private
       artifact) — NEVER print the raw base64 into public logs. */
    fs.mkdirSync(path.dirname(path.resolve(SECRET_FILE)), { recursive: true });
    const lines = [
      "# WhatsApp Channel pairing secrets — paste each value into the", 
      "# matching GitHub secret (Settings > Secrets and variables > Actions),", 
      "# then DELETE this workflow run and the downloaded artifact.",
      `WA_CHANNEL_JID=${jid}`,
      `WA_CREDS_B64=${b64}`,
      "",
    ];
    fs.writeFileSync(path.resolve(SECRET_FILE), lines.join("\n"));
    console.log(`\n================ PAIRING COMPLETE ================`);
    console.log(`Secrets written to ${SECRET_FILE} (not printed to logs):`);
    console.log(`  WA_CREDS_B64  : ${b64.slice(0, 8)}...(${b64.length} chars)`);
    console.log(`  WA_CHANNEL_JID: ${jid}`);
    console.log(`Download the artifact wa-pairing-credentials from this run,`);
    console.log(`copy the values into your repo secrets, then delete the run.`);
    return;
  }
  console.log("\n================ PAIRING COMPLETE ================");
  console.log("Copy this ENTIRE string into the GitHub secret WA_CREDS_B64");
  console.log("(repo Settings > Secrets and variables > Actions > New secret):\n");
  console.log(b64);
  console.log("\nThen add the secret WA_CHANNEL_JID — a NUMERIC @newsletter JID");
  console.log("(an invite code + @newsletter does NOT work; this script auto-resolves");
  console.log(`invite codes). Known Camaflix Channel: ${KNOWN_CHANNEL_JID}`);
}

async function listOwnedChannels(sock, version) {
  /* Baileys 7 has no single "list all newsletters" API — best effort:
     validate a hinted JID (or the known Camaflix Channel), else guide
     the URL->JID conversion. Returns the validated JID (or null). */
  const candidates = [JID_HINT, KNOWN_CHANNEL_JID, KNOWN_CHANNEL_INVITE].filter(Boolean);
  for (const candidate of candidates) {
    try {
      const jid = await resolveChannelJid(sock, candidate);
      console.log("Validated Channel:", jid);
      return jid;
    } catch (e) {
      console.log(`Could not validate ${candidate} (` + e.message + ") — trying next candidate.");
    }
  }
  console.log("\nChannel JID rule: https://whatsapp.com/channel/<CODE>  ->  <CODE>@newsletter");
  return null;
}

async function pair() {
  fs.mkdirSync(AUTH_DIR, { recursive: true });
  /* fetchLatestBaileysVersion() returns { version: [x,y,z], isLatest } —
     Baileys' config.version expects the ARRAY (config.version.join), so
     unwrap .version; passing the object crashes connection validation. */
  const version = (await fetchLatestBaileysVersion().catch(() => undefined))?.version;
  let attempts = 0;
  const start = async () => {
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const sock = makeWASocket({ ...(version ? { version } : {}), auth: state });
    sock.ev.on("creds.update", saveCreds);
    let pairingCodeRequested = false;
    const requestPairingCode = async () => {
      if (pairingCodeRequested || !PHONE || state.creds?.registered) return;
      pairingCodeRequested = true;
      /* requestPairingCode must be called AFTER the WhatsApp session is
         fully ready (it 504s/"Connection Closed" if fired too early at
         socket creation). The QR event signals readiness — wait a beat,
         then request, retrying on the next QR emission if it fails. */
      await sleep(2000);
      for (let tries = 1; tries <= 2; tries++) {
        try {
          const custom = PAIR_CODE.length === 8 ? PAIR_CODE : undefined;
          const code = await (custom
            ? sock.requestPairingCode(PHONE, custom).catch(() => sock.requestPairingCode(PHONE))
            : sock.requestPairingCode(PHONE));
          const formatted = code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
          console.log(`\nEnter this code in WhatsApp > Linked Devices > Link with phone number (+${PHONE}):`);
          console.log(`=== PAIRING CODE: ${formatted} ===`);
          console.log(`\n(You have ~2 minutes to enter it before it expires.)\n`);
          /* Make the code impossible to miss in CI: GitHub run-annotation
             banner (top of the run summary) + the job summary page. */
          console.log(`::notice title=Pairing Code::Enter ${formatted} on the phone now (expires in ~2 minutes)`);
          if (process.env.GITHUB_STEP_SUMMARY) {
            fs.appendFileSync(
              process.env.GITHUB_STEP_SUMMARY,
              "# \ud83d\udcf1 Pairing Code\n\n# `" + formatted + "`\n\nEnter it on the phone: WhatsApp \u2192 Linked Devices \u2192 Link with phone number (expires ~2 min).\n"
            );
          }
          return;
        } catch (e) {
          console.error(`Pairing-code request failed (try ${tries}/2):`, e.message);
          if (tries < 2) await sleep(4000);
        }
      }
      console.error("Could not get a pairing code — scan the QR above instead.");
    };
    sock.ev.on("connection.update", async (u) => {
      if (u.qr && attempts <= 3) {
        if (!pairingCodeRequested && PHONE) {
          console.log("Requesting a pairing code for +" + PHONE + "...");
          await requestPairingCode();
        } else if (!PHONE) {
          console.log("Scan this QR in WhatsApp: Settings > Linked Devices > Link a Device\n");
          QR.generate(u.qr, { small: true });
          console.log("(or re-run with  --phone=2507...  for a pairing code)");
        }
      }
      if (u.connection === "open") {
        console.log("Connected as", state.creds?.me?.name || state.creds?.me?.wid || "(unknown)");
        let jid = null;
        try { jid = await listOwnedChannels(sock, version); } catch (e) { console.log("channel listing skipped:", e.message); }
        printPairSecret(jid);
        try { sock.end(undefined); } catch { /* already closed */ }
        process.exit(0);
      }
      if (u.connection === "close") {
        const code = u.lastDisconnect?.error?.output?.statusCode;
        if (code === DisconnectReason.loggedOut) {
          console.error("Session was logged out — delete .wa-auth/ and re-run --pair.");
          process.exit(1);
        }
        if (attempts++ < 3) {
          console.log(`reconnecting (${attempts}/3)...`);
          setTimeout(start, 3000);
        } else {
          console.error("Could not connect after 3 attempts — check your internet and re-run --pair.");
          process.exit(1);
        }
      }
    });
  };
  if (PAIR_TIMEOUT) {
    setTimeout(() => {
      console.error(`\nPairing window timed out after ${Math.round(PAIR_TIMEOUT / 1000)}s — the phone never linked.`);
      console.error("Re-run the workflow and enter the NEW pairing code within 2 minutes.");
      process.exit(1);
    }, PAIR_TIMEOUT).unref();
  }
  await start();
}

/* ---------------------------- publish mode ------------------------------- */

async function publish() {
  if (!process.env.WA_CREDS_B64) {
    console.error(
      "WA_CREDS_B64 is not set yet.\n\n" +
      "1. Run locally:  node scripts/whatsapp-autopost.mjs --pair   (scan QR / use --phone=2507...)\n" +
      "2. Copy the printed base64 string into the GitHub secret WA_CREDS_B64\n" +
      "   (Settings > Secrets and variables > Actions).\n" +
      "3. Add the secret WA_CHANNEL_JID (numeric @newsletter JID, e.g. 120363413363487123@newsletter).\n" +
      "4. Re-run this workflow (or this script with --publish)."
    );
    process.exit(1);
  }
  if (!WA_CHANNEL_JID || !WA_CHANNEL_JID.endsWith("@newsletter")) {
    console.error(
      "WA_CHANNEL_JID must be set to your Channel's NUMERIC JID, e.g. 120363413363487123@newsletter\n" +
      "(the invite code from whatsapp.com/channel/<code> + @newsletter does NOT work)."
    );
    process.exit(1);
  }
  const moviesConfigured = movieSources().some((s) => s.url && s.key);
  const seriesConfigured = seriesSources().some((s) => s.url && s.key);
  if (!moviesConfigured || !seriesConfigured) {
    /* Not fatal anymore: loadCatalog() falls back to data/catalog-fallback.json
       for any kind without a usable source. Live DB sources still win when
       present (set SUPABASE_MOVIES_2_KEY etc. for fresh titles). */
    console.log(
      `WARN: catalog sources incomplete (movies=${moviesConfigured}, series=${seriesConfigured}) — missing kinds fall back to data/catalog-fallback.json. Add SUPABASE_MOVIES_2_KEY / SUPABASE_SERIES_2_KEY secrets for fresh titles.`
    );
  }

  decodeAuthDir(AUTH_DIR, process.env.WA_CREDS_B64);

  const version = (await fetchLatestBaileysVersion().catch(() => undefined))?.version;
  const sock = await connect(version);
  try {
    await waitForOpen(sock);
  } catch (e) {
    if (e.message === "LOGGED_OUT") {
      console.error("WA session expired/logged out — re-run --pair locally and update the WA_CREDS_B64 secret.");
    } else {
      console.error("Could not connect to WhatsApp:", e.message);
    }
    process.exit(1);
  }
  console.log("connected to WhatsApp — posting...");

  /* resolve invite-code style JIDs to the real numeric @newsletter JID
     before sending a single post */
  const channelJid = await resolveChannelJid(sock, WA_CHANNEL_JID).catch((e) => {
    console.error("Could not resolve the WhatsApp Channel:", e.message);
    process.exit(1);
  });

  let total = 0;
  let firstRound = true;
  while (true) {
    if (!firstRound) {
      /* WhatsApp throttles rapid reconnects, so in loop mode the SAME
         connection is reused for every round instead of re-invoking the
         script per batch. One round every 30 minutes (= 2 posts/hour at
         the default batch of 1). */
      await sleep(1800000);
    }
    const sent = await postPending(sock, channelJid, BATCH, firstRound);
    total += sent;
    commitAndPushTracker();
    firstRound = false;
    if (LOOP <= 0 || Date.now() >= LOOP_END) break;
    if (sent === 0) {
      /* nothing new this round — still keep the lease alive */
      console.log(`[loop] idle round; loop window ends at ${new Date(LOOP_END).toISOString()}`);
    }
  }

  try { sock.end(undefined); } catch { /* already closed */ }
  console.log(`\ndone: ${total} posted this run; data/whatsapp-posted.json now tracks ${loadPosted().length} slugs.`);
  process.exit(total > 0 ? 0 : 1);
}

/* Batch of pending titles over an ALREADY-OPEN socket. Returns how many
   were posted. `announce` prints the pending list (first round only). */
async function postPending(sock, channelJid, batch, announce) {
  const posted = loadPosted();
  const postedSet = new Set(posted);
  const all = await loadCatalog();
  const pending = all
    .filter((e) => !postedSet.has(e.slug))
    .sort((a, b) => String(b.createdRaw || "").localeCompare(String(a.createdRaw || "")))
    .slice(0, batch);

  if (!pending.length) {
    console.log("Nothing new to post — all catalog titles are already recorded in data/whatsapp-posted.json.");
    return 0;
  }
  console.log(`publishing ${pending.length} title(s) to ${WA_CHANNEL_JID}:`);
  if (announce) for (const e of pending) console.log(`  - ${e.title} (${e.slug})`);

  let sent = 0;
  for (const e of pending) {
    try {
      const caption = formatPost(e);
      if (MEDIA_MODE) {
        let poster = await fetchPostPoster(e.img);
        if (!poster && e.trailer) {
          poster = await fetchPostPoster(youtubeThumbFor(e.trailer));
          if (poster) console.log(`[post-format] using trailer thumbnail as poster: ${e.slug}`);
        }
        if (poster) {
          await sock.sendMessage(channelJid, { image: poster.buffer, caption });
          console.log(`[post-format] image message (big poster): ${e.slug}`);
          posted.push(e.slug);
          postedSet.add(e.slug);
          savePosted(posted);
          sent += 1;
          console.log(`posted: ${e.title} (${sent}/${pending.length})`);
          if (sent < pending.length) await sleep(4000);
          continue;
        }
      }
      const linkPreview = await buildLinkPreview(e);
      await sock.sendMessage(channelJid, { text: caption, linkPreview });
      console.log(`[post-format] og link-preview card: ${e.slug}`);
      posted.push(e.slug);
      postedSet.add(e.slug);
      savePosted(posted);
      sent += 1;
      console.log(`posted: ${e.title} (${sent}/${pending.length})`);
    } catch (eSend) {
      console.error(`FAILED to post ${e.title}:`, eSend.message);
      break; /* keep already-posted markers; retry remaining next round */
    }
    if (sent < pending.length) await sleep(4000); /* rate-limit between posts */
  }
  return sent;
}

/* Commit + push the posted-title tracker from INSIDE the loop (loop mode
   owns the git side; the workflow's bash no longer does it per round).
   Push goes through WA_PUSH_TOKEN (PAT) when set so the push event can
   re-trigger the workflow — and the outcome is LOUD, never silent. */
function commitAndPushTracker() {
  if (!LOOP) return; /* single-run mode: workflow bash handles git */
  try {
    execSync("git add data/whatsapp-posted.json", { stdio: "pipe" });
    let changed = false;
    try {
      execSync("git diff --cached --quiet", { stdio: "pipe" });
    } catch {
      changed = true;
    }
    if (!changed) {
      console.log("[tracker] no new slugs to commit");
      return;
    }
    execSync(
      'git -c user.name="camaradeniyonizeye-ship-it" -c user.email="camaradeniyonizeye@gmail.com" commit -m "WhatsApp auto-post: update posted-title tracker"',
      { stdio: "pipe" }
    );
    const viaPat = Boolean(process.env.WA_PUSH_TOKEN);
    const remote = viaPat
      ? `https://x-access-token:${process.env.WA_PUSH_TOKEN}@github.com/${process.env.GITHUB_REPOSITORY || "camaradeniyonizeye-ship-it/camaflix"}.git`
      : "origin";
    try {
      execSync("git pull --rebase origin main", { stdio: "pipe" });
      execSync(`git push ${remote} HEAD:main`, { stdio: "pipe" });
      console.log(`[tracker] pushed via ${viaPat ? "PAT (will self-trigger next run)" : "GITHUB_TOKEN (will NOT self-trigger)"}`);
    } catch (ePush) {
      console.error(`[tracker] PUSH FAILED: ${String(ePush.stderr || ePush.message).slice(0, 500)}`);
    }
  } catch (eGit) {
    console.error(`[tracker] git error: ${String(eGit.stderr || eGit.message).slice(0, 300)}`);
  }
}

/* -------------------------------- main ----------------------------------- */

(MODE === "pair" ? pair() : publish()).catch((err) => {
  console.error(err);
  process.exit(1);
});
