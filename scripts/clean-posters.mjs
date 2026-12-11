/* Remove junk posters from data/catalog-fallback.json:
   - shared generic assets (play buttons, no-image placeholders, plugin imgs)
   - any poster URL reused by 5+ rows (a real cover is never shared that widely)
   - player-thumbnail hosts and non-image junk
   Nulled posters render the site's own fallback card art. Idempotent. */
import { readFileSync, writeFileSync } from "node:fs";

const d = JSON.parse(readFileSync(new URL("../data/catalog-fallback.json", import.meta.url)));
const all = [...d.movies, ...d.series];

const JUNK_RE = /(?:play\d*[-_.]?|tsvg_no_img|no[-_]?img|no[-_]?poster|placeholder|gallery-videos|\.(?:svg|gif)(?:$|[?#]))/i;
const JUNK_HOSTS = /(?:^|\.)1a-1791\.com$|static\.wixstatic\.com$/i;

const counts = new Map();
for (const m of all) {
  const u = String(m.img || "").trim();
  if (u) counts.set(u, (counts.get(u) || 0) + 1);
}
const sharedJunk = new Set([...counts.entries()].filter(([u, n]) => n >= 5 && !/kinyafilms_movie_bucket/.test(u)).map(([u]) => u));

let removed = 0;
const removedSample = [];
for (const m of all) {
  const u = String(m.img || "").trim();
  if (!u) continue;
  const junk = JUNK_RE.test(u) || JUNK_HOSTS.test((() => { try { return new URL(u).hostname; } catch (e) { return ""; } })()) || sharedJunk.has(u);
  if (junk) {
    if (removedSample.length < 10) removedSample.push(u.slice(0, 80));
    m.img = "";
    removed++;
  }
}

writeFileSync(new URL("../data/catalog-fallback.json", import.meta.url), JSON.stringify(d));
console.log("rows:", all.length, "| junk posters removed:", removed, "| remaining with poster:", all.filter(m => m.img).length);
console.log(removedSample.join("\n"));
