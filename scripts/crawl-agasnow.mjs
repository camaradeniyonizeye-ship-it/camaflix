/* Full agasobanuyenow.com catalog crawler -> data/catalog-fallback.json
   Resumable: progress lives in /tmp/agasnow-state.json, so interrupted runs
   continue where they stopped. Per movie: detail + watch + server2 + embed
   (Server 1 stream/download, Server 2, VIP ref). Per series: detail (full
   episode list) + every episode watch page (download link; the episode embed
   URL is constructed, no fetch needed). Posters: agasnow og:image when real
   (placeholder covers dropped); otherwise resolved from Shakur
   (oshakurfilms.com sitemap match) in the poster phase.
   Run: node scripts/crawl-agasnow.mjs [limit]   (limit = max new items this run)
*/
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const STATE = "/tmp/agasnow-state.json";
const POSTERS = "/tmp/agasnow-posters.json";
const UA = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Referer": "https://agasobanuyenow.com/"
};

const LIMIT = parseInt(process.argv[2], 10) || 0;

function strip(s) {
  return String(s || "").replace(/<[^>]*>/g, " ").replace(/&apos;|&#0?39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}
function decode(s) {
  return String(s || "").replace(/&apos;|&#0?39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").trim();
}
function slugParts(slug) {
  const s = decode(slug).toLowerCase().replace(/^agasobanuye-/, "").replace(/^movie-/, "");
  const i = s.lastIndexOf("-by-");
  if (i > 0) return { title: s.slice(0, i).replace(/-+/g, " ").trim(), dubber: s.slice(i + 4).replace(/-+/g, " ").trim() };
  return { title: s.replace(/-+/g, " ").trim(), dubber: "" };
}
function yearFrom(text) {
  const m = String(text || "").match(/\b(19|20)\d{2}\b/);
  return m ? m[0] : "";
}
function realPoster(u) {
  const s = String(u || "").trim();
  if (!s) return "";
  if (/(?:agasobanuye|oshakur|daddym?)[-_]?(?:cover|logo|placeholder)\.(?:png|jpe?g|webp|gif)(?:$|[?#])/i.test(s)) return "";
  return s;
}
function episodesFromText(text, slug) {
  const esc = String(slug).replace(/[.*+?^${}()[\]\\]/g, "\\$&");
  const re = new RegExp("/watch/tv/" + esc + "/(\\d{1,2})/(\\d{1,3})", "gi");
  const seen = new Set(), eps = [];
  let m;
  while ((m = re.exec(text))) {
    const key = m[1] + "-" + m[2];
    if (seen.has(key)) continue;
    seen.add(key);
    eps.push([parseInt(m[1], 10) || 1, parseInt(m[2], 10) || 0]);
  }
  eps.sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
  return eps;
}
function pickLinks(html) {
  const urls = [];
  const re = /https?:\\?\/\\?\/[^"'\s<>\\]+\.mp4[^"'\s<>\\]*/gi;
  let m;
  while ((m = re.exec(html))) urls.push(m[0].replace(/\\\//g, "/").replace(/&amp;/g, "&"));
  return {
    stream: urls.find(u => u.indexOf("/download/") === -1) || "",
    download: urls.find(u => u.indexOf("/download/") !== -1) || ""
  };
}
function embedStream(html) {
  const m = String(html || "").match(/url:\s*["']([^"']+)["']/i);
  return m ? m[1].replace(/\\\//g, "/").trim() : "";
}
function server2(html) {
  const s = String(html || "");
  const m = s.match(/const\s+downloadId\s*=\s*"([^"]+)"/i);
  if (m) {
    const u = m[1].replace(/\\\//g, "/").trim();
    if (/\.mp4([?#]|$)/i.test(u)) return u;
  }
  const ifr = s.match(/<div class="player-container">\s*<iframe[^>]*src="(https?:\/\/[^"\s]+)"/i)
    || s.match(/<iframe[^>]*class="[^"]*player[^"]*"[^>]*src="(https?:\/\/[^"\s]+)"/i)
    || s.match(/<iframe[^>]*src="(https?:\/\/[^"\s]+)"[^>]*>\s*<\/iframe>\s*<\/div>\s*<div[^>]*class="[^"]*player-actions/i);
  if (ifr && !/agasobanuyenow\.com\/(?:movies|movie|tv|series)\//i.test(ifr[1])) return ifr[1].replace(/&amp;/g, "&").trim();
  return "";
}
function vipRef(html) {
  const m = String(html || "").match(/const\s+vipRef\s*=\s*"([^"]+)"/i);
  return m ? m[1].trim() : "";
}

async function get(url) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(18000) });
      if (r.status === 403 || r.status === 429) { await new Promise(res => setTimeout(res, 1500)); continue; }
      return await r.text();
    } catch (e) { await new Promise(res => setTimeout(res, 800)); }
  }
  return "";
}

async function loadSitemaps() {
  const out = [];
  for (const [file, type] of [["sitemap-movies.xml", "movie"], ["sitemap-tv.xml", "tv"]]) {
    const xml = await get("https://agasobanuyenow.com/" + file);
    const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
    for (const u of urls) {
      const m = u.match(/\/(movies|tv)\/([A-Za-z0-9._~%-]+)$/i);
      if (m) out.push({ slug: decode(m[2]).toLowerCase(), type: type });
    }
  }
  return out;
}

async function crawlMovie(slug) {
  const base = "https://agasobanuyenow.com/movies/" + encodeURIComponent(slug);
  const detail = await get(base);
  if (!detail || !/<h1/i.test(detail)) return null;
  const h1 = detail.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  let title = strip(h1 ? h1[1] : "");
  title = title.replace(/\s*\((?:19|20)\d{2}\)\s*/g, " ").replace(/\s*Agasobanuye\s+by\s+[\s\S]*$/i, " ").replace(/\s*[-|]\s*Agasobanuye Now\s*$/i, " ").trim();
  const guess = slugParts(slug);
  const finalTitle = title || (guess.title.charAt(0).toUpperCase() + guess.title.slice(1));
  const ogImg = detail.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i)
    || detail.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  const ogDesc = detail.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)
    || detail.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i);
  const [wHtml, s2Html, eHtml] = await Promise.all([
    get(base + "/watch"),
    get(base + "/watch/server/2"),
    get("https://agasobanuyenow.com/embed/movie/" + encodeURIComponent(slug))
  ]);
  const wLinks = pickLinks(wHtml);
  const stream = embedStream(eHtml) || wLinks.stream;
  const download = wLinks.download || wLinks.stream || stream;
  return {
    title: finalTitle, type: "movie", slug: slug, source: "agasobanuyenow",
    detail_url: base, dubber: guess.dubber ? guess.dubber.replace(/\b\w/g, c => c.toUpperCase()) : "",
    year: yearFrom(slug) || yearFrom(title), genre: "", country: "Rwanda",
    img: realPoster(ogImg && ogImg[1]), desc: strip(ogDesc && ogDesc[1]).slice(0, 900),
    watchUrl: "https://agasobanuyenow.com/embed/movie/" + encodeURIComponent(slug),
    downloadOverride: download || "", downloadUrl: stream || "",
    server2Url: server2(s2Html), vipRef: vipRef(s2Html) || "",
    episodes: []
  };
}

async function crawlTv(slug) {
  const base = "https://agasobanuyenow.com/tv/" + encodeURIComponent(slug);
  const detail = await get(base);
  if (!detail || !/<h1/i.test(detail)) return null;
  const h1 = detail.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  let title = strip(h1 ? h1[1] : "");
  title = title.replace(/\s*\((?:19|20)\d{2}\)\s*/g, " ").replace(/\s*Agasobanuye\s+by\s+[\s\S]*$/i, " ").replace(/\s*[-|]\s*Agasobanuye Now\s*$/i, " ").trim();
  const guess = slugParts(slug);
  const finalTitle = title || (guess.title.charAt(0).toUpperCase() + guess.title.slice(1));
  const ogImg = detail.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i)
    || detail.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  const ogDesc = detail.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)
    || detail.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i);
  const pairs = episodesFromText(detail, slug);
  const episodes = [];
  for (const [s, e] of pairs) {
    const wUrl = "https://agasobanuyenow.com/watch/tv/" + encodeURIComponent(slug) + "/" + s + "/" + e;
    const wHtml = await get(wUrl);
    const links = wHtml ? pickLinks(wHtml) : { stream: "", download: "" };
    episodes.push({
      num: e, season: s, title: "Episode " + e,
      url: "https://agasobanuyenow.com/embed/tv/" + encodeURIComponent(slug) + "/" + s + "/" + e,
      downloadUrl: links.download || links.stream || ""
    });
  }
  return {
    title: finalTitle, type: "series", slug: slug, source: "agasobanuyenow",
    detail_url: base, dubber: guess.dubber ? guess.dubber.replace(/\b\w/g, c => c.toUpperCase()) : "",
    year: yearFrom(slug) || yearFrom(title), genre: "", country: "Rwanda",
    img: realPoster(ogImg && ogImg[1]), desc: strip(ogDesc && ogDesc[1]).slice(0, 900),
    watchUrl: "", downloadOverride: "", downloadUrl: "",
    server2Url: "", vipRef: "", episodes: episodes
  };
}

async function main() {
  const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : { done: {} };
  const all = await loadSitemaps();
  console.log("sitemap entries:", all.length, "| already crawled:", Object.keys(state.done).length);
  const pending = all.filter(it => !state.done[it.type + ":" + it.slug]);
  const batch = LIMIT > 0 ? pending.slice(0, LIMIT) : pending;
  console.log("pending:", pending.length, "| this run:", batch.length);

  let ok = 0, fail = 0, epsTotal = 0;
  const workers = Array.from({ length: 6 }, async () => {
    while (batch.length) {
      const it = batch.shift();
      if (!it) break;
      const key = it.type + ":" + it.slug;
      try {
        const row = it.type === "movie" ? await crawlMovie(it.slug) : await crawlTv(it.slug);
        if (row) {
          state.done[key] = row;
          ok++;
          if (row.episodes) epsTotal += row.episodes.length;
        } else { state.done[key] = null; fail++; }
      } catch (e) { fail++; }
      if (ok % 25 === 0) writeFileSync(STATE, JSON.stringify(state));
    }
  });
  await Promise.all(workers);
  writeFileSync(STATE, JSON.stringify(state));
  console.log("crawled ok=" + ok + " fail=" + fail + " totalDone=" + Object.keys(state.done).length + " episodes=" + epsTotal);
}
main();
