/* Read-only audit of the live download Worker's contract and real catalog
   direct-file links. Zero serverless functions, zero DB writes, no npm packages.

   What it does:
     1. Lock check - probes the Worker with (a) no Referer, (b) the real site
        Referer, (c) a foreign site Referer, and records which pass.
        Expected for a correctly locked Worker: (a) 403, (b) non-403,
        (c) 403 (the live copy currently fails (c) - this audit documents it).
     2. Link check - takes a sample of direct-file (.mp4/.mkv/...) download
        links from Server 1 (movies/series) plus the fallback catalog, sends
        each through the Worker with the site Referer and Range: bytes=0-1
        (2-byte read, body cancelled immediately), and records status,
        Range support and Content-Disposition.

   Usage: node scripts/audit-worker-probe.mjs [--sample N] [--url <file-url>]
   Output: reports/worker-probe-audit.json  */

import fs from "node:fs";
import path from "node:path";

const WORKER = (process.env.DOWNLOAD_WORKER_URL || "https://mp4-proxy.camaradeniyonizeye.workers.dev").replace(/\/+$/, "");
const SITE_REFERER = process.env.AUDIT_REFERER || process.env.NEXT_PUBLIC_SITE_URL || "https://camaflixfilms.camaradeniyonizeye.workers.dev";
const S1_URL = process.env.SUPABASE_URL || "https://tawnugozqkjukpchjehd.supabase.co";
const S1_KEY = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "sb_publishable_yVYvE080G-suCy5cmjFPkw_iWxaKrGD";
const REPORT = path.resolve("reports/worker-probe-audit.json");

const argv = process.argv.slice(2);
function argValue(flag, fallback) {
  const i = argv.indexOf(flag);
  return i !== -1 && argv[i + 1] ? argv[i + 1] : fallback;
}
const SAMPLE = Math.max(1, Math.min(60, parseInt(argValue("--sample", "12"), 10) || 12));
const ONE_URL = argValue("--url", "");

const DIRECT_FILE_RE = /\.(mp4|mkv|webm|mov|m4v)(\?|$)/i;

function pickUrl(obj, keys) {
  for (const k of keys) {
    const v = obj && obj[k];
    if (typeof v === "string" && DIRECT_FILE_RE.test(v.trim())) return v.trim();
  }
  return "";
}

async function probeWorker(targetUrl, title, headers) {
  const probeUrl = new URL(WORKER + "/");
  probeUrl.searchParams.set("url", targetUrl);
  probeUrl.searchParams.set("title", title);
  const res = await fetch(probeUrl, {
    headers: Object.assign({ Range: "bytes=0-1" }, headers || {}),
    redirect: "follow",
  });
  const out = {
    status: res.status,
    ok: res.status === 200 || res.status === 206,
    authorized: res.status !== 403,
    supportsRange: res.status === 206 || res.headers.get("accept-ranges") === "bytes",
    contentLength: res.headers.get("content-length"),
    contentRange: res.headers.get("content-range"),
    disposition: res.headers.get("content-disposition"),
  };
  try { await res.body.cancel(); } catch (e) {}
  return out;
}

async function s1Fetch(pathAndQuery) {
  const res = await fetch(S1_URL + "/rest/v1/" + pathAndQuery, {
    headers: { apikey: S1_KEY, Authorization: "Bearer " + S1_KEY },
  });
  if (!res.ok) throw new Error("Server 1 " + res.status + ": " + (await res.text()).slice(0, 200));
  return res.json();
}

function collectDirectFiles(rows, source) {
  const found = [];
  for (const row of rows || []) {
    const u = pickUrl(row, ["downloadUrl", "downloadOverride", "watchUrl", "url", "dl"]);
    if (u) found.push({ id: row.id ?? null, title: row.title ?? "", url: u, source });
    const eps = Array.isArray(row.episodes) ? row.episodes : [];
    for (const ep of eps) {
      const e = pickUrl(ep, ["dl", "downloadUrl", "downloadLink", "downloadOverride", "url", "watchUrl"]);
      if (e && found.length < 4000) found.push({ id: row.id ?? null, title: (row.title || "") + " (ep)", url: e, source });
    }
  }
  return found;
}

(async () => {
  const report = {
    generatedAt: new Date().toISOString(),
    worker: WORKER,
    siteReferer: SITE_REFERER,
    serverlessFunctionsAdded: 0,
    dbWrites: false,
    lock: {},
    links: { sampled: 0, ok: 0, dead: 0, noRange: 0, results: [] },
  };

  /* 1. Lock behavior */
  const canary = "https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/360/Big_Buck_Bunny_360_10s_1MB.mp4";
  report.lock = {
    noReferer: await probeWorker(canary, "Camaflix-LockTest", {}),
    siteReferer: await probeWorker(canary, "Camaflix-LockTest", { Referer: SITE_REFERER }),
    foreignReferer: await probeWorker(canary, "Camaflix-LockTest", { Referer: "https://example.com/" }),
  };
  report.lock.foreignRefererPasses = !!report.lock.foreignReferer.authorized;
  if (report.lock.foreignRefererPasses) {
    report.lock.note = "Live Worker admits foreign *.workers.dev Referers - any hosted site can proxy through it. Audited replacement source: workers/mp4-proxy.js (exact-host lock).";
  }

  /* 2. Real link sample */
  let candidates = [];
  if (ONE_URL) {
    candidates = [{ id: null, title: "manual", url: ONE_URL, source: "cli" }];
  } else {
    try {
      const movies = await s1Fetch("movies?select=id,title,type,downloadUrl,downloadOverride,watchUrl,url&limit=2000&order=id.desc");
      const series = await s1Fetch("series?select=id,title,type,downloadUrl,downloadOverride,watchUrl,url,episodes&limit=2000&order=id.desc");
      candidates = collectDirectFiles(movies, "server1-movies").concat(collectDirectFiles(series, "server1-series"));
    } catch (e) {
      report.links.error = String(e.message || e);
    }
    try {
      const fb = JSON.parse(fs.readFileSync(path.resolve("data/catalog-fallback.json"), "utf8"));
      candidates = candidates.concat(collectDirectFiles(fb.movies, "fallback-movies"), collectDirectFiles(fb.series, "fallback-series"));
    } catch (e) { /* fallback optional */ }

    /* Dedupe by URL, prefer live-DB rows, spread across distinct hosts. */
    const seen = new Set();
    candidates = candidates.filter((c) => { const k = c.url; if (seen.has(k)) return false; seen.add(k); return true; });
    const byHost = new Map();
    for (const c of candidates) {
      let host = "";
      try { host = new URL(c.url).hostname; } catch (e) { continue; }
      if (!byHost.has(host)) byHost.set(host, []);
      byHost.get(host).push(c);
    }
    candidates = [];
    let more = true;
    while (candidates.length < SAMPLE * 3 && more) {
      more = false;
      for (const list of byHost.values()) {
        if (list.length) { candidates.push(list.shift()); more = true; if (candidates.length >= SAMPLE * 3) break; }
      }
    }
    candidates = candidates.slice(0, SAMPLE);
  }

  for (const c of candidates) {
    const r = await probeWorker(c.url, String(c.title || "Camaflix").slice(0, 80), { Referer: SITE_REFERER });
    report.links.sampled += 1;
    if (r.ok) report.links.ok += 1; else report.links.dead += 1;
    if (r.ok && !r.supportsRange) report.links.noRange += 1;
    report.links.results.push({ id: c.id, title: c.title, source: c.source, url: c.url.slice(0, 140), ...r });
  }

  fs.mkdirSync(path.dirname(REPORT), { recursive: true });
  fs.writeFileSync(REPORT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    lock: {
      noRefererStatus: report.lock.noReferer && report.lock.noReferer.status,
      siteRefererStatus: report.lock.siteReferer && report.lock.siteReferer.status,
      foreignRefererPasses: report.lock.foreignRefererPasses,
    },
    links: { sampled: report.links.sampled, ok: report.links.ok, dead: report.links.dead, noRange: report.links.noRange },
    report: REPORT,
  }, null, 2));
})().catch((e) => { console.error("AUDIT FAILED:", e && e.message); process.exit(1); });
