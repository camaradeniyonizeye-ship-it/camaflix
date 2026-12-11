/* Classify agasnow covers by content-length (tiny files = their generated
   fallback art), then resolve flagged titles + poster-less titles from
   Shakur (oshakurfilms.com): sitemap slug match -> og:image.
   Resumable via /tmp/agasnow-posters.json. */
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const d = JSON.parse(readFileSync(new URL("../data/catalog-fallback.json", import.meta.url)));
const rows = [...d.movies, ...d.series].filter(m => m.source === "agasobanuyenow");
const UA = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36" };
const state = existsSync("/tmp/agasnow-posters.json") ? JSON.parse(readFileSync("/tmp/agasnow-posters.json", "utf8")) : { checked: {}, shakurMap: null, fixed: {} };

async function headSize(u) {
  try {
    const r = await fetch(u, { method: "HEAD", headers: UA, signal: AbortSignal.timeout(10000) });
    if (r.status !== 200) return -1;
    return parseInt(r.headers.get("content-length") || "0", 10);
  } catch (e) { return -1; }
}

/* Phase 1: classify covers not yet checked */
const pending = rows.filter(m => m.img && /img\.agasobanuyenow\.com/.test(m.img) && !(m.img in state.checked));
console.log("covers to classify:", pending.length);
for (let i = 0; i < pending.length; i += 24) {
  await Promise.all(pending.slice(i, i + 24).map(async m => {
    state.checked[m.img] = await headSize(m.img);
  }));
  if (i % 240 === 0) writeFileSync("/tmp/agasnow-posters.json", JSON.stringify(state));
}
writeFileSync("/tmp/agasnow-posters.json", JSON.stringify(state));

/* Phase 2: Shakur sitemap -> slug map */
if (!state.shakurMap) {
  const r = await fetch("https://www.oshakurfilms.com/sitemap.xml", { headers: UA, signal: AbortSignal.timeout(20000) });
  const xml = await r.text();
  const slugs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]).filter(u => /\/watch\/[A-Za-z0-9._~%-]+$/i.test(u));
  state.shakurMap = {};
  for (const u of slugs) {
    const s = decodeURIComponent(u.match(/\/watch\/([A-Za-z0-9._~%-]+)$/i)[1]).toLowerCase();
    state.shakurMap[s] = u;
  }
  writeFileSync("/tmp/agasnow-posters.json", JSON.stringify(state));
  console.log("shakur pages:", Object.keys(state.shakurMap).length);
}

const norm = t => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const bySlug = new Map(Object.entries(state.shakurMap).map(([s, u]) => [norm(s.replace(/-by-[a-z0-9-]+$/, "")), u]));

/* Phase 3: fix flagged + missing posters from Shakur */
const needs = rows.filter(m => !m.img || (m.img && state.checked[m.img] !== undefined && state.checked[m.img] >= 0 && state.checked[m.img] < 25000) || (m.img && state.checked[m.img] === -1));
console.log("titles needing a Shakur poster:", needs.length);
let fixed = 0, miss = 0;
for (const m of needs) {
  const key = norm(m.slug || m.title);
  const page = bySlug.get(key) || bySlug.get(norm(m.title));
  if (!page) { miss++; continue; }
  if (state.fixed[m.title]) { m.img = state.fixed[m.title]; fixed++; continue; }
  try {
    const r = await fetch(page, { headers: UA, signal: AbortSignal.timeout(15000) });
    const html = await r.text();
    const og = html.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i)
      || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
    const img = og ? og[1].trim() : "";
    if (img && !/cover|logo|placeholder/i.test(img)) {
      m.img = img;
      state.fixed[m.title] = img;
      fixed++;
    } else miss++;
  } catch (e) { miss++; }
  if (fixed % 50 === 0) writeFileSync("/tmp/agasnow-posters.json", JSON.stringify(state));
}
writeFileSync("/tmp/agasnow-posters.json", JSON.stringify(state));
writeFileSync(new URL("../data/catalog-fallback.json", import.meta.url), JSON.stringify(d));
const sizes = Object.values(state.checked);
console.log("classified:", sizes.length, "| tiny(<25KB fallback):", sizes.filter(s => s >= 0 && s < 25000).length, "| dead:", sizes.filter(s => s < 0).length);
console.log("shakur fixed:", fixed, "| no shakur match:", miss);
