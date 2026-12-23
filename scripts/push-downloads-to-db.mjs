/* Usage: ADMIN_PIN=xxxx [SITE=https://camaflixfilms.camaradeniyonizeye.workers.dev] node scripts/push-downloads-to-db.mjs [--dry]
   Failed writes (e.g. Supabase plan limit reached) are queued in
   data/db-push-backup.json and retried automatically on every later run —
   run this again after the limit resets and the queue drains itself. */
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const SITE = (process.env.SITE || process.env.NEXT_PUBLIC_SITE_URL || "https://camaflixfilms.camaradeniyonizeye.workers.dev").replace(/\/+$/, "");
const PIN = process.env.ADMIN_PIN || "";
if (!PIN) { console.error("ERROR: set ADMIN_PIN in the environment."); process.exit(1); }
const DRY = process.argv.includes("--dry");
const BACKUP = new URL("../data/db-push-backup.json", import.meta.url);
const H = { "Content-Type": "application/json", "x-admin-pin": PIN };

function loadBackup() {
  try { return existsSync(BACKUP) ? JSON.parse(readFileSync(BACKUP, "utf8")) : []; } catch (e) { return []; }
}
function saveBackup(list) {
  writeFileSync(BACKUP, JSON.stringify(list, null, 2) + "\n");
}

async function api(action, body) {
  const r = await fetch(SITE + "/api/admin", { method: "POST", headers: H, body: JSON.stringify({ action: action, ...(body || {}) }) });
  const text = await r.text();
  let j = null;
  try { j = JSON.parse(text); } catch (e) {}
  if (!r.ok) throw new Error(action + " HTTP " + r.status + ": " + text.slice(0, 200));
  return j;
}

const d = JSON.parse(readFileSync(new URL("../data/catalog-fallback.json", import.meta.url)));
const norm = t => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

async function fetchTable(table) {
  const out = [];
  for (let off = 0; off < 20000; off += 1000) {
    const j = await api("select", { table: table, select: "id,title,type,episodes,downloadUrl,downloadOverride", limit: 20000 });
    const rows = (j && j.data) || [];
    /* The select action already paginates and merges series rows into movies reads. */
    out.push(...rows);
    break;
  }
  return out;
}

function mergeEpisodes(dbEps, fbEps) {
  if (!Array.isArray(fbEps) || !fbEps.length) return null;
  const eps = Array.isArray(dbEps) ? dbEps.map(e => ({ ...(e || {}) })) : [];
  let changed = false;
  for (let i = 0; i < fbEps.length; i++) {
    const fe = fbEps[i];
    const link = String(fe && (fe.downloadUrl || fe.dl) || "").trim();
    if (!link) continue;
    const fNum = parseInt(fe.episode, 10) || parseInt(fe.num, 10) || 0;
    let idx = eps.findIndex(e => e && ((parseInt(e.episode, 10) || parseInt(e.num, 10)) === fNum));
    if (idx === -1 && i < eps.length) idx = i;
    if (idx === -1) continue;
    if (!String(eps[idx].downloadUrl || "").trim() && !String(eps[idx].dl || "").trim()) {
      eps[idx].downloadUrl = link;
      changed = true;
    }
  }
  return changed ? eps : null;
}

const rows = await fetchTable("movies");
const seriesRows = await fetchTable("series");
const byTitle = new Map();
for (const r of rows.concat(seriesRows)) {
  const k = norm(r && r.title);
  if (k && !byTitle.has(k)) byTitle.set(k, r);
}
console.log("db rows loaded:", rows.length + seriesRows.length);

const stats = { matched: 0, updated: 0, alreadyFilled: 0, notFound: 0, errors: [] };
let backup = loadBackup();

/* 1. Retry previously failed (limit-blocked) writes first. */
const stillQueued = [];
if (backup.length) console.log("retry queue:", backup.length, "pending write(s) from earlier runs");
for (const item of backup) {
  const db = byTitle.get(norm(item.title));
  if (!db) { stillQueued.push(item); continue; }
  if (DRY) { console.log("[dry] would retry:", item.title); stats.updated++; continue; }
  try {
    const j = await api("update", { table: "movies", match: { id: db.id }, payload: item.payload, select: "id" });
    if (j && Array.isArray(j.data) && j.data.length) stats.updated++;
    else stillQueued.push(item);
  } catch (e) {
    stillQueued.push(item);
    stats.errors.push("retry " + item.title + ": " + e.message);
  }
}
backup = stillQueued;

/* 2. Push fresh links; failures join the retry queue for the next run. */
for (const fb of [...(d.movies || []), ...(d.series || [])]) {
  const link = String(fb.downloadOverride || fb.downloadUrl || "").trim();
  if (!link) continue;
  const db = byTitle.get(norm(fb.title));
  if (!db) { stats.notFound++; continue; }
  stats.matched++;
  const payload = {};
  if (!String(db.downloadOverride || "").trim()) payload.downloadOverride = link;
  if (!String(db.downloadUrl || "").trim() && !String(db.downloadOverride || "").trim()) payload.downloadUrl = link;
  const mergedEps = mergeEpisodes(db.episodes, fb.episodes);
  if (mergedEps) payload.episodes = mergedEps;
  if (!Object.keys(payload).length) { stats.alreadyFilled++; continue; }
  if (DRY) { console.log("[dry] would update:", fb.title, "->", Object.keys(payload).join(",")); stats.updated++; continue; }
  try {
    const j = await api("update", { table: "movies", match: { id: db.id }, payload: payload, select: "id" });
    if (j && Array.isArray(j.data) && j.data.length) stats.updated++;
    else {
      stats.errors.push(fb.title + " (" + db.id + "): update matched 0 rows");
      backup.push({ title: fb.title, queuedAt: new Date().toISOString(), payload: payload });
    }
  } catch (e) {
    stats.errors.push(fb.title + " (" + db.id + "): " + e.message);
    backup.push({ title: fb.title, queuedAt: new Date().toISOString(), payload: payload });
  }
}
saveBackup(backup);

console.log("matched=" + stats.matched + " updated=" + stats.updated + " alreadyFilled=" + stats.alreadyFilled + " notFoundInDb=" + stats.notFound + " errors=" + stats.errors.length + " queuedForRetry=" + backup.length);
for (const e of stats.errors.slice(0, 15)) console.log("  ERROR " + e);
if (stats.errors.length) process.exit(2);
