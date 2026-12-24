/* Offline catalog snapshot (data/catalog-fallback.json) served whenever the
   Supabase read path fails, times out, throttles (402/429/5xx) or comes back
   empty. The JSON is pulled in with a static require() so the OpenNext bundler
   traces and ships it inside the Worker — a runtime fs.readFileSync of an
   untraced path cannot see the file on Cloudflare and silently yielded an
   empty catalog. Cached in module memory after first load. */

let _cache = null;
let _failed = false;

function loadFallbackData() {
  if (_cache) return _cache;
  if (_failed) return null;
  try {
    const parsed = require("../data/catalog-fallback.json");
    if (parsed && typeof parsed === "object") _cache = parsed;
    else _failed = true;
  } catch (e) {
    _failed = true;
  }
  return _cache;
}

function loadFallbackRows() {
  const data = loadFallbackData();
  if (!data) return [];
  return [].concat(
    Array.isArray(data.movies) ? data.movies : [],
    Array.isArray(data.series) ? data.series : []
  );
}

/* ------------------------------------------------------------------ */
/* On-demand detail enrichment (server-side, per request)              */
/*                                                                     */
/* Fallback rows captured from listing-only crawls carry their upstream */
/* detail_url but no video links yet. When /watch/[slug] serves such a  */
/* row, this fetches that ONE detail page (8s timeout, bot-wall relay   */
/* chain, memoized 10 minutes per URL) and fills the row's player and   */
/* download links, poster, description and trailer.                     */
/* ------------------------------------------------------------------ */

const _detailMemo = new Map();
const DETAIL_TTL = 600000;

function applyDocToRow(row, doc) {
  if (!doc) return row;
  const isSeries = String(row.type || "") === "series";
  if (!row.img && doc.poster) row.img = doc.poster;
  if (!row.desc && doc.description) row.desc = String(doc.description).replace(/\s+/g, " ").trim().slice(0, 900);
  if (!row.trailer && doc.trailer) row.trailer = doc.trailer;
  if (!row.year && doc.year) row.year = parseInt(doc.year, 10) || null;
  if (!row.dubber && doc.dubber) row.dubber = String(doc.dubber).trim().slice(0, 60);
  const parts = Array.isArray(doc.parts) ? doc.parts : [];
  const hasLink = (Array.isArray(row.episodes) && row.episodes.some(function (e) { return e && (e.url || e.videoUrl); })) || row.watchUrl;
  if (parts.length && !hasLink) {
    row.episodes = parts.map(function (p, i) {
      const url = String(p.streamingLink || "");
      const dl = String(p.downloadLink || "");
      return {
        num: i + 1,
        season: 1,
        episode: i + 1,
        part: isSeries ? i + 1 : i === 0 ? "A" : "B",
        title: isSeries ? "Episode " + (i + 1) : "Part " + (i === 0 ? "A" : "B"),
        url: url || dl,
        videoUrl: url || dl,
        downloadLink: dl
      };
    });
    row.watchUrl = row.episodes[0].url;
    row.downloadUrl = row.episodes[0].downloadLink || row.episodes[0].url;
  }
  return row;
}

async function enrichRowOnDemand(row) {
  if (!row) return row;
  const hasLink = (Array.isArray(row.episodes) && row.episodes.some(function (e) { return e && (e.url || e.videoUrl); })) || row.watchUrl;
  if (hasLink) return row;
  const url = String(row.detail_url || "");
  if (!/^https?:\/\//i.test(url)) return row;

  let doc = null;
  const hit = _detailMemo.get(url);
  if (hit && Date.now() - hit.at < DETAIL_TTL) doc = hit.doc;

  if (!doc) {
    const H = require("./api/admin")._scraperHelpers;
    let html = "";
    try {
      html = await H.fetchSourceHtml(url);
    } catch (e) {
      return row;
    }
    if (!html) return row;
    const slugPart = decodeURIComponent(String(url.split("/").filter(Boolean).pop() || "")).replace(/\/$/, "");
    let host = "";
    try { host = new URL(url).hostname.replace(/^www\./, ""); } catch (e) {}
    doc = H.srcPageDoc(html, slugPart, String(row.type || "") === "series" ? "Season" : "Movie", host);
    _detailMemo.set(url, { at: Date.now(), doc: doc });
  }
  return applyDocToRow(row, doc);
}

module.exports = { loadFallbackData, loadFallbackRows, enrichRowOnDemand };
