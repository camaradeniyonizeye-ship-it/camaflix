/* Null junk poster images in the live movies/series tables via the Owner
   Portal admin API. Same junk rules as scripts/clean-posters.mjs.
   Usage: ADMIN_PIN=xxxx node scripts/clean-posters-db.mjs [--dry] */
import { readFileSync } from "node:fs";

const SITE = (process.env.SITE || process.env.NEXT_PUBLIC_SITE_URL || "https://camaflixfilms.camaradeniyonizeye.workers.dev").replace(/\/+$/, "");
const PIN = process.env.ADMIN_PIN || "";
if (!PIN) { console.error("ERROR: set ADMIN_PIN"); process.exit(1); }
const DRY = process.argv.includes("--dry");
const H = { "Content-Type": "application/json", "x-admin-pin": PIN };

async function api(action, body) {
  const r = await fetch(SITE + "/api/admin", { method: "POST", headers: H, body: JSON.stringify({ action, ...(body || {}) }) });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(action + " HTTP " + r.status + " " + JSON.stringify(j).slice(0, 150));
  return j;
}

const JUNK_RE = /(?:play\d*[-_.]?|tsvg_no_img|no[-_]?img|no[-_]?poster|placeholder|gallery-videos|\.(?:svg|gif)(?:$|[?#]))/i;
const JUNK_HOSTS = /(?:^|\.)1a-1791\.com$|static\.wixstatic\.com$/i;

const rows = ((await api("select", { table: "movies", select: "id,title,img", limit: 20000 })).data || []);
const junk = rows.filter(r => r && r.img && (JUNK_RE.test(r.img) || JUNK_HOSTS.test((() => { try { return new URL(r.img).hostname; } catch (e) { return ""; } })())));
const byImg = new Map();
for (const r of junk) {
  if (!byImg.has(r.img)) byImg.set(r.img, []);
  byImg.get(r.img).push(r);
}
console.log("db rows:", rows.length, "| junk-poster rows:", junk.length, "| distinct junk urls:", byImg.size);

let patched = 0;
const errors = [];
for (const [img, rs] of byImg) {
  if (DRY) { console.log("[dry] would null", rs.length, "rows:", img.slice(0, 70)); patched += rs.length; continue; }
  try {
    const j = await api("update", { table: "movies", match: { img: img }, payload: { img: "" }, select: "id" });
    const n = (j && j.data && j.data.length) || 0;
    patched += n;
    console.log("nulled", n, "rows:", img.slice(0, 70));
  } catch (e) { errors.push(img.slice(0, 60) + ": " + e.message); }
}
console.log("patched:", patched, "errors:", errors.length);
for (const e of errors) console.log("  ERROR " + e);
if (errors.length) process.exit(2);
