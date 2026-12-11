import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

const before = JSON.parse(execSync("git show origin/main:data/catalog-fallback.json", { maxBuffer: 1024 * 1024 * 64 }).toString());
const after2 = JSON.parse(readFileSync(new URL("../data/catalog-fallback.json", import.meta.url)));

const KEY = m => m.type + ":" + m.slug + ":" + m.title;
const mapBefore = new Map([...before.movies.map(m => ["movie:" + m.title, m]), ...before.series.map(m => ["series:" + m.title, m])]);
const mapAfter = new Map([...after2.movies.map(m => ["movie:" + m.title, m]), ...after2.series.map(m => ["series:" + m.title, m])]);

let counts = { same: 0, missing: 0, added: 0, changedDl: 0, changedOther: [] };
const mismatchReport = [];

function norm(s) {
  return String(s || "").toLowerCase().replace(/\.(mp4|mkv)$/i, "").replace(/[_\-.()+,]+/g, " ").replace(/\b(19|20)\d{2}\b/g, " ").replace(/\s+/g, " ").trim();
}
function tokens(s) { return new Set(norm(s).split(" ").filter(Boolean)); }
function overlap(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let hit = 0; for (const t of A) if (B.has(t)) hit++;
  return hit / Math.min(A.size, B.size);
}
function mfFilename(u) {
  const m = String(u).match(/mediafire\.com\/file\/([^/]+)\/([^/]+)/i);
  if (!m) return "";
  let f = decodeURIComponent(m[2]);
  while (/%[0-9A-Fa-f]{2}/.test(f)) { try { f = decodeURIComponent(f); } catch (e) { break; } }
  return f;
}

for (const [k, b] of mapBefore) {
  const a = mapAfter.get(k);
  if (!a) { counts.missing++; continue; }
  const fields = Object.keys(b);
  let dlChanged = false, otherChanged = false;
  const diffs = [];
  for (const f of new Set([...fields, ...Object.keys(a)])) {
    const bv = JSON.stringify(b[f]), av = JSON.stringify(a[f]);
    if (bv === av) continue;
    if (f === "downloadUrl" || f === "downloadOverride" || f === "download_url") dlChanged = true;
    else if (f === "episodes") {
      const beps = b.episodes || [], aeps = a.episodes || [];
      if (beps.length !== aeps.length) { otherChanged = true; diffs.push("episodes.length"); continue; }
      let epDlOnly = true;
      for (let i = 0; i < beps.length; i++) {
        for (const ef of new Set([...Object.keys(beps[i] || {}), ...Object.keys(aeps[i] || {})])) {
          if (JSON.stringify(beps[i][ef]) !== JSON.stringify(aeps[i][ef])) {
            if (ef === "downloadUrl" || ef === "dl") continue;
            epDlOnly = false; diffs.push("episodes[" + i + "]." + ef);
          }
        }
      }
      if (epDlOnly && beps.length) dlChanged = true;
      else if (!epDlOnly) otherChanged = true;
    } else { otherChanged = true; diffs.push(f); }
  }
  if (otherChanged) counts.changedOther.push(k + " -> " + diffs.join(","));
  else if (dlChanged) {
    counts.changedDl++;
    const u = a.downloadOverride || a.downloadUrl || "";
    const fn = mfFilename(u);
    if (fn && overlap(fn, a.title) < 0.5) {
      mismatchReport.push("WEAK: " + k + " | file=" + fn.slice(0, 60) + " | title=" + a.title + " | year=" + (a.year || ""));
    }
    if (Array.isArray(a.episodes)) {
      a.episodes.forEach((ep, i) => {
        const efn = mfFilename(ep.downloadUrl || "");
        if (efn && overlap(efn, a.title) < 0.5) mismatchReport.push("EP-WEAK: " + k + " ep" + (ep.episode || i + 1) + " | file=" + efn.slice(0, 60));
      });
    }
  } else counts.same++;
}
for (const k of mapAfter.keys()) if (!mapBefore.has(k)) counts.added++;

console.log("rows compared:", mapBefore.size, "-> ", mapAfter.size);
console.log("untouched:", counts.same, "| download-fields-only changed:", counts.changedDl, "| missing:", counts.missing, "| added:", counts.added);
console.log("NON-DOWNLOAD fields changed:", counts.changedOther.length ? counts.changedOther.slice(0, 10) : "NONE");
console.log("title-vs-filename checks:", mismatchReport.length ? mismatchReport.slice(0, 12) : "ALL MATCH");
