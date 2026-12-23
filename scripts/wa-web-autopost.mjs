#!/usr/bin/env node
/* scripts/wa-web-autopost.mjs — official-client WhatsApp Web poster.

   Playwright drives the REAL WhatsApp Web app (web.whatsapp.com) with a
   pre-logged session from ./wa-session (built once by scripts/wa-login.mjs,
   shipped to CI through a private Release asset + Actions cache). Because
   the paste happens inside the official client, WhatsApp Web builds its own
   native OG preview card — the one rendering no bot API can reproduce.

   Data discipline (same as scripts/whatsapp-autopost.mjs): movies read ONLY
   from SUPABASE_URL (Server 1), series ONLY from SUPABASE_2_URL (Server 2),
   via lib/db-read-failover.mjs. Captions come from public/captions.js.
   Posted titles are tracked in data/whatsapp-posted.json — THE SAME tracker
   the Baileys autopost uses, so the two never double-post a title.

   Flags:
     --batch=<n>          How many titles per run (default 5)
     --channel-name=<s>   Channel display name to click (default from env
                          WA_CHANNEL_NAME, else "Camaflix Films")
     --session-dir=<p>    Chromium profile folder (default ./wa-session)
     --dry-run            Print pending titles without opening a browser
*/

import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import slugPkg from "../lib/slug.js";
const { slugFor } = slugPkg;
import {
  movieSources,
  seriesSources,
  readTableWithFailover,
} from "../lib/db-read-failover.mjs";

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://camaflixfilms.camaradeniyonizeye.workers.dev";
const POSTED_FILE = path.resolve("data/whatsapp-posted.json");
const CAPTIONS_FILE = path.resolve("public/captions.js");

/* ------------------------------- flags ----------------------------------- */

function flag(name, def) {
  const hit = process.argv.find((a) => a.startsWith("--" + name + "="));
  return hit ? hit.split("=").slice(1).join("=") : def;
}
const HAS = (name) => process.argv.includes("--" + name);

const BATCH = Math.max(1, parseInt(flag("batch", "5"), 10) || 5);
const CHANNEL_NAME = flag("channel-name", process.env.WA_CHANNEL_NAME || "Camaflix Films");
const SESSION_DIR = path.resolve(flag("session-dir", "./wa-session"));
const DRY = HAS("dry-run");

/* ------------------------------- captions -------------------------------- */

let _waHookCaption = null;
function captionBuilder() {
  if (_waHookCaption) return _waHookCaption;
  const src = fs.readFileSync(CAPTIONS_FILE, "utf8");
  const factory = new Function(`${src}\n;return { waHookCaption };`);
  ({ waHookCaption: _waHookCaption } = factory());
  return _waHookCaption;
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

/* -------------------------- catalog (strict) ----------------------------- */

async function loadCatalog() {
  const jobs = [
    readTableWithFailover(movieSources(), "movies").then((r) => ({ ...r, kind: "movie" })),
    readTableWithFailover(seriesSources(), "series").then((r) => ({ ...r, kind: "series" })),
  ];
  const buckets = (await Promise.all(jobs)).filter((b) => b.rows.length > 0);
  for (const b of buckets) {
    if (b.source === "none" && b.errors.length) {
      console.error(`WARN: ${b.kind} catalog unavailable (${b.errors.join(" | ")}) — skipping ${b.kind} this run.`);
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

/* ------------------------------ WhatsApp Web ------------------------------ */

async function openChannelPage(page) {
  await page.goto("https://web.whatsapp.com", { waitUntil: "domcontentloaded", timeout: 90000 });

  /* Wait for a logged-in UI: the message composer exists once the session
     loads; a QR canvas means the session is dead and we must fail loudly. */
  try {
    await page.waitForSelector("div[contenteditable=\"true\"]", { timeout: 90000 });
  } catch {
    const qr = await page.locator("canvas").count();
    if (qr > 0) {
      await page.screenshot({ path: "wa-web-error-qr.png", fullPage: true });
      throw new Error("WhatsApp Web shows a QR code — the session in ./wa-session expired. Re-run scripts/wa-login.mjs and refresh the wa-session release/cache.");
    }
    await page.screenshot({ path: "wa-web-error-load.png", fullPage: true });
    throw new Error("WhatsApp Web never reached a logged-in state (see wa-web-error-load.png).");
  }

  /* Open the Channels tab. */
  const channelsTab = page
    .getByRole("button", { name: /channels/i })
    .or(page.locator(`[title*="Channels" i]`))
    .or(page.getByText("Channels", { exact: false }).first());
  await channelsTab.first().click({ timeout: 30000 });
  await page.waitForTimeout(4000);

  /* Click the channel by name (sidebar list). */
  const channel = page.getByText(CHANNEL_NAME, { exact: false }).first();
  await channel.click({ timeout: 30000 });
  await page.waitForTimeout(4000);

  const composer = page.locator('footer div[contenteditable="true"]').first();
  await composer.waitFor({ state: "visible", timeout: 45000 });
  return composer;
}

async function main() {
  const posted = loadPosted();
  const postedSet = new Set(posted);
  const all = await loadCatalog();
  const pending = all
    .filter((e) => !postedSet.has(e.slug))
    .sort((a, b) => String(b.createdRaw || "").localeCompare(String(a.createdRaw || "")))
    .slice(0, BATCH);

  if (!pending.length) {
    console.log("Nothing new to post — all catalog titles are already recorded in data/whatsapp-posted.json.");
    process.exit(0);
  }
  console.log(`publishing ${pending.length} title(s) via WhatsApp Web to "${CHANNEL_NAME}":`);
  for (const e of pending) console.log(`  - ${e.title} (${e.slug})`);

  if (DRY) {
    console.log("dry-run: not opening a browser.");
    process.exit(0);
  }

  if (!fs.existsSync(SESSION_DIR) || fs.readdirSync(SESSION_DIR).length === 0) {
    console.error(`No WhatsApp Web session found at ${SESSION_DIR}.`);
    console.error("One-time setup: run `node scripts/wa-login.mjs`, then upload wa-session.zip");
    console.error("to a private release tagged `wa-session` so CI can bootstrap from it.");
    process.exit(1);
  }

  const context = await chromium.launchPersistentContext(SESSION_DIR, {
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const page = await context.newPage();

  let sent = 0;
  try {
    const composer = await openChannelPage(page);
    for (const e of pending) {
      const url = `${SITE}/watch/${encodeURIComponent(e.slug)}`;
      try {
        await composer.click();
        /* insertText types the caption + URL in one input event — WhatsApp
           Web then scrapes the link and renders its native big OG card. */
        await page.keyboard.insertText(`${formatPost(e)}`);
        await page.keyboard.press("End");
        await page.keyboard.insertText(`\n${url}`);
        /* Give WhatsApp Web's own preview builder time to attach the card. */
        await page.waitForTimeout(4500);
        await page.keyboard.press("Enter");
        sent += 1;
        posted.push(e.slug);
        postedSet.add(e.slug);
        savePosted(posted);
        console.log(`[post-format] official-web-big-og -> ${url} (${e.title})`);
      } catch (eSend) {
        await page.screenshot({ path: `wa-web-error-${e.slug}.png`, fullPage: true }).catch(() => {});
        console.error(`FAILED to post ${e.title}:`, eSend.message);
        break;
      }
      if (sent < pending.length) await page.waitForTimeout(4000);
    }
  } finally {
    await context.close().catch(() => {});
  }

  console.log(`\ndone: ${sent}/${pending.length} posted via WhatsApp Web; data/whatsapp-posted.json now tracks ${posted.length} slugs.`);
  process.exit(sent > 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
