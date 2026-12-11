import { readFileSync } from "node:fs";
const d = JSON.parse(readFileSync(new URL("../data/catalog-fallback.json", import.meta.url)));
const all = [...d.movies, ...d.series];
const counts = new Map();
for (const m of all) {
  const u = String(m.img || "").trim();
  if (!u) continue;
  counts.set(u, (counts.get(u) || 0) + 1);
}
const dupes = [...counts.entries()].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 15);
console.log("total rows:", all.length, "| distinct posters:", counts.size);
console.log("reused 3+ times:");
for (const [u, n] of dupes) console.log("  " + n + "x " + u.slice(0, 90));

const hosts = {};
for (const [u] of counts) { try { const h = new URL(u).hostname; hosts[h] = (hosts[h] || 0) + 1; } catch (e) {} }
console.log("poster hosts:", JSON.stringify(hosts));

const junkName = /(?:logo|placeholder|no[-_]?image|no[-_]?poster|default|cover\.|banner|\.svg$|\.gif$)/i;
const junkNamed = [...counts.keys()].filter(u => junkName.test(u));
console.log("junk-pattern filenames:", junkNamed.length, junkNamed.slice(0, 8).map(u => u.slice(0, 80)));

const agasnowRows = all.filter(m => m.source === "agasnow" || m.source === "agasobanuyenow");
console.log("agasnow rows in catalog:", agasnowRows.length);
