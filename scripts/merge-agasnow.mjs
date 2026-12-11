/* Merge crawled agasnow rows (from /tmp/agasnow-state.json) into
   data/catalog-fallback.json. Duplicate titles (already in the catalog from
   another source) are merged field-by-field: existing data wins, the agasnow
   row only fills what is missing (poster, episodes, download, description). */
import { readFileSync, writeFileSync, existsSync } from "node:fs";

if (!existsSync("/tmp/agasnow-state.json")) { console.error("no crawl state"); process.exit(1); }
const state = JSON.parse(readFileSync("/tmp/agasnow-state.json", "utf8"));
const crawled = Object.values(state.done).filter(Boolean);
console.log("crawled rows:", crawled.length);

const d = JSON.parse(readFileSync(new URL("../data/catalog-fallback.json", import.meta.url)));
const norm = t => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const index = new Map();
for (const m of [...d.movies, ...d.series]) {
  const k = norm(m.title);
  if (k && !index.has(k)) index.set(k, m);
}

let added = 0, merged = 0, skipped = 0;
for (const row of crawled) {
  const existing = index.get(norm(row.title));
  if (!existing) {
    d[row.type === "series" ? "series" : "movies"].push(row);
    index.set(norm(row.title), row);
    added++;
    continue;
  }
  merged++;
  if (!String(existing.img || "").trim() && row.img) existing.img = row.img;
  if (!String(existing.desc || "").trim() && row.desc) existing.desc = row.desc;
  if (!String(existing.dubber || "").trim() && row.dubber) existing.dubber = row.dubber;
  if (!existing.year && row.year) existing.year = row.year;
  if (!String(existing.downloadOverride || "").trim() && row.downloadOverride) existing.downloadOverride = row.downloadOverride;
  if ((!Array.isArray(existing.episodes) || !existing.episodes.length) && row.episodes && row.episodes.length) existing.episodes = row.episodes;
}

d.generatedAt = new Date().toISOString();
d.totalMovies = d.movies.length;
d.totalSeries = d.series.length;
writeFileSync(new URL("../data/catalog-fallback.json", import.meta.url), JSON.stringify(d));
console.log("added:", added, "| merged into existing:", merged, "| skipped:", skipped);
console.log("catalog now:", d.movies.length, "movies +", d.series.length, "series =", d.movies.length + d.series.length);
const noPoster = [...d.movies, ...d.series].filter(m => m.source === "agasobanuyenow" && !m.img).length;
const agasnow = [...d.movies, ...d.series].filter(m => m.source === "agasobanuyenow");
console.log("agasnow rows:", agasnow.length, "| without poster:", noPoster);
