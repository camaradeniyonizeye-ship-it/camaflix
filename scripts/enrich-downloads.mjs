/* One-time enrichment: harvest download links for catalog rows that have none.
   Agasobanuye Live wraps its MediaFire download pages in /welcome/?url= links
   inside the post content — the WP REST API serves all posts in ~6 batches.
   Progress is checkpointed so an interrupted run resumes where it stopped. */
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const DATA = new URL("../data/catalog-fallback.json", import.meta.url);
const CHECKPOINT = "/tmp/enrich-progress.json";

const d = JSON.parse(readFileSync(DATA, "utf8"));
const all = [...d.movies, ...d.series];
const targets = all.filter(m =>
  m.source === "agasobanuyelive" &&
  !String(m.download_url || m.downloadUrl || m.downloadOverride || "").trim()
);
console.log("target rows:", targets.length);
const bySlug = new Map(targets.map(m => [m.slug, m]));
const byLink = new Map(targets.map(m => [String(m.detail_url || "").replace(/\/$/, ""), m]));

const done = existsSync(CHECKPOINT) ? JSON.parse(readFileSync(CHECKPOINT, "utf8")) : { pages: {} };
const UA = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  "Accept": "application/json"
};

function decodeWelcome(u) {
  try {
    let v = decodeURIComponent(u);
    if (/^https?:%2F%2F/i.test(v) || /%2F/i.test(v)) v = decodeURIComponent(v);
    return /^https?:\/\//i.test(v) ? v : "";
  } catch (e) { return ""; }
}

let updated = 0, stillNone = 0;
for (let page = 1; page <= 40; page++) {
  if (done.pages[page]) { console.log("page", page, "already done"); continue; }
  let posts;
  try {
    const r = await fetch("https://www.agasobanuyelive.com/wp-json/wp/v2/posts?per_page=100&page=" + page + "&_fields=id,link,content", { headers: UA, signal: AbortSignal.timeout(120000) });
    if (r.status === 400) { console.log("page", page, "past end (400)"); break; }
    if (!r.ok) { console.log("page", page, "HTTP", r.status); break; }
    posts = await r.json();
  } catch (e) { console.log("page", page, "ERR", e.message); break; }
  let pageHits = 0;
  for (const post of posts) {
    const content = String((post.content && post.content.rendered) || "");
    const links = new Set();
    for (const m of content.matchAll(/welcome\/\?url=([^"'\s<>]+)/g)) {
      const dec = decodeWelcome(m[1]);
      if (dec) links.add(dec);
    }
    for (const m of content.matchAll(/https:\/\/(?:www\.)?mediafire\.com\/file\/[^"'\s<>"']+/g)) links.add(m[0].replace(/&amp;/g, "&"));
    for (const m of content.matchAll(/https?:\/\/[^"'\s<>"']+\.(?:mp4|mkv)(?:\?[^"'\s<>"']*)?/gi)) links.add(m[0].replace(/&amp;/g, "&"));
    if (!links.size) continue;
    const row = bySlug.get("agaslive-" + post.id) || byLink.get(String(post.link || "").replace(/\/$/, ""));
    if (!row) continue;
    const list = [...links];
    row.downloadOverride = list[0];
    if (list.length > 1 && Array.isArray(row.episodes) && row.episodes.length) {
      row.episodes.forEach((ep, i) => { if (list[i]) ep.downloadUrl = list[i]; });
    }
    updated++;
    pageHits++;
  }
  done.pages[page] = { hits: pageHits, total: posts.length };
  writeFileSync(CHECKPOINT, JSON.stringify(done));
  console.log("page", page, "posts:", posts.length, "hits:", pageHits);
  if (posts.length < 100) break;
}

for (const m of targets) {
  if (!String(m.download_url || m.downloadUrl || m.downloadOverride || "").trim()) stillNone++;
}
console.log("updated rows:", updated, "| still without link:", stillNone);
if (updated > 0) {
  d.generatedAt = new Date().toISOString();
  writeFileSync(DATA, JSON.stringify(d));
  console.log("saved catalog-fallback.json");
}
