/* SSR chrome + components. Every page ships complete HTML — data inlined,
   no client catalog boot (agasobanuyenow model). Pages are edge-cached via
   Cache-Control set by the dispatcher. */

function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function slugify(t) {
  return String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function toTitleCase(s) {
  return String(s || "").replace(/\w\S*/g, w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).trim();
}

function sameName(a, b) {
  return String(a || "").replace(/\s+/g, "").toLowerCase() === String(b || "").replace(/\s+/g, "").toLowerCase();
}

const PURGED_BUNNY_RE = /(?:player|iframe)\.mediadelivery\.net\/(?:embed|play)\/(539190|747755)\//i;

function absoluteUrl(u) {
  let str = (u || "").trim();
  str = str.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]+/g, "https");
  str = str.replace(/^(https?:\/\/)+/i, "https://");
  str = str.replace(/^(https?|ftp)\s*:/i, "$1:");
  if (!str || /^(https?|ftp):/i.test(str) || str.startsWith("//")) return str;
  return "https://" + str.replace(/^\/+/, "");
}

/* Ported from the old SPA (01-data.js): DB link -> canonical embed URL. */
function playerSrc(u) {
  const str = absoluteUrl(u);
  if (!str) return "";
  if (/^https?:\/\/(?:[^/]*\.)?(?:media\.cm|playmogo\.com|filemoon\.org)\//i.test(str) || /^https?:\/\/drive\.usercontent\.google\.com\/download/i.test(str) || PURGED_BUNNY_RE.test(str)) return "";
  const sw = str.match(/swishsrv\.com\/(?:e\/)?([a-zA-Z0-9]+)/i);
  if (sw) return "https://hgcloud.to/e/" + sw[1];
  const hg = str.match(/(?:hgcloud\.to|hqcloud\.to|hanerix\.com|vibuxer\.com|audinifer\.com|niramirus\.com|ghbrisk\.com|hglink\.to|iplayerhls\.com)\/(?!f\/)(?:e\/)?([a-zA-Z0-9]+)/i);
  if (hg) return "https://hgcloud.to/e/" + hg[1];
  const yt = str.match(/(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{6,})/);
  if (yt) return "https://www.youtube-nocookie.com/embed/" + yt[1];
  const driveId = str.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/) || str.match(/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/);
  if (driveId) return "https://drive.google.com/file/d/" + driveId[1] + "/preview";
  const dm = str.match(/dailymotion\.com\/video\/([a-zA-Z0-9]+)/i) || str.match(/dai\.ly\/([a-zA-Z0-9]+)/i);
  if (dm) return "https://www.dailymotion.com/embed/video/" + dm[1];
  const okr = str.match(/ok\.ru\/video\/([a-zA-Z0-9_-]+)/i);
  if (okr) return "https://ok.ru/videoembed/" + okr[1];
  const vs2 = str.match(/vsembed\.com\/(?!e\/|watch\/|embed\/|download\/)\??([a-zA-Z0-9_-]+)/i);
  if (vs2) return "https://vsembed.com/e/" + vs2[1];
  const uqSrc = str.match(/src=["'](https?:\/\/uqload\.[^"']+)["']/i);
  const uqm = (uqSrc ? uqSrc[1] : str).match(/((?:[a-z0-9-]+\.)?uqload\.[a-z]{2,4})\/(?:embed-)?([a-zA-Z0-9]+)\.html/i);
  if (uqm) return "https://" + uqm[1] + "/embed-" + uqm[2] + ".html";
  const vm = str.match(/vimeo\.com\/(?:video\/)?(\d{6,})/i);
  if (vm) return "https://player.vimeo.com/video/" + vm[1];
  const stb = str.match(/streamable\.com\/(?:[es]\/)?([a-z0-9]+)/i);
  if (stb) return "https://streamable.com/e/" + stb[1];
  const aga = str.match(/agasobanuyenow\.com\/(movie|movies|series|tv)\/([^/?#]+)(?:\/(\d{1,2})\/(\d{1,3}))?/i);
  if (aga) {
    const kind = aga[1].toLowerCase();
    if (kind === "tv") return "https://agasobanuyenow.com/embed/tv/" + aga[2] + (aga[3] ? "/" + aga[3] + "/" + aga[4] : "/1/1");
    if (kind === "series") return "https://agasobanuyenow.com/embed/tv/" + aga[2] + "/1/1";
    return "https://agasobanuyenow.com/embed/movie/" + aga[2];
  }
  const avc = str.match(/avcaption\.com\/(?:watch|embed)\/([a-f0-9]{16,64})/i);
  if (avc) return "https://avcaption.com/embed/" + avc[1];
  const sl = str.match(/agasobanuyestore\.com\/safelink\?url=([A-Za-z0-9_-]+)/i);
  if (sl) {
    try {
      let b64 = sl[1].replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      const dec = Buffer.from(b64, "base64").toString("utf8");
      if (/^https?:/i.test(dec)) return dec;
    } catch (e) {}
  }
  if (/mediafire\.com/i.test(str)) return "";
  return str;
}

/* Direct MP4 (plays in the in-page <video>) vs iframe embed. */
function isDirectMedia(u) {
  return /^https?:\/\/[^\s]+\.(mp4|m4v|webm|mov)(\?|$)/i.test(absoluteUrl(u)) || /^https?:\/\/[^\s]+\.(mp4|m4v|webm|mov)\//i.test(absoluteUrl(u));
}

function posterFor(img, w) {
  const s = String(img || "");
  if (!s) return "/icon-512.png";
  if (/image\.tmdb\.org/.test(s)) return s.replace(/\/original\//, "/" + (w || 400) + "/").replace(/w\d+\//, (w || 400) + "/");
  return s;
}

function watchHref(m, ep) {
  const slug = slugify(m.title);
  const base = "/watch/" + m.id + "/" + slug;
  return ep ? base + "/" + ep : base;
}

function dubberPill(dubber, large) {
  const name = String(dubber || "").trim() || "Camaflix";
  const inner = '<img class="dubber-pill-avatar" src="/icon-192.png" alt="' + esc(toTitleCase(name)) + '" loading="lazy" referrerpolicy="no-referrer"><span class="dubber-pill-name">' + esc(toTitleCase(name)) + "</span>";
  return '<a class="dubber-pill' + (large ? " large" : "") + '" href="/umusobanuzi/' + slugify(name) + '" onclick="event.stopPropagation()">' + inner + "</a>";
}

function card(m) {
  const meta = [m.year, m.country, m.genre].map(x => String(x || "").trim()).filter(Boolean).join(" • ");
  const soon = m.coming_soon;
  return '<a class="card' + (soon ? " soon" : "") + '" href="' + esc(watchHref(m)) + '">' +
    '<span class="card-poster"><img src="' + esc(posterFor(m.img, 400)) + '" alt="' + esc(m.title) + '" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=\'/icon-512.png\'">' +
    (soon ? '<span class="card-soon">Coming soon</span>' : "") +
    (m.rating ? '<span class="card-rating">⭐ ' + esc(m.rating) + "</span>" : "") +
    "</span>" +
    '<span class="card-title">' + esc(m.title) + "</span>" +
    '<span class="card-foot">' + dubberPill(m.dubber, false) + (meta ? '<span class="card-meta">' + esc(meta) + "</span>" : "") + "</span>" +
    "</a>";
}

function cardGrid(rows, emptyText) {
  if (!rows || !rows.length) return '<div class="empty">' + esc(emptyText || "Nothing here yet — check back soon.") + "</div>";
  return '<div class="grid">' + rows.map(card).join("") + "</div>";
}

function breadcrumb(items) {
  return '<nav class="crumbs" aria-label="Breadcrumb">' + items.map((it, i) =>
    (it.href ? '<a href="' + esc(it.href) + '">' + esc(it.label) + "</a>" : "<span>" + esc(it.label) + "</span>")
  ).join('<span class="crumb-sep">›</span>') + "</nav>";
}

function chatWidget() {
  return '<button id="aiFab" aria-label="Camaflix AI assistant">🤖</button>' +
    '<div id="aiPanel" hidden><div id="aiHead"><span>Camaflix AI</span><button id="aiClose" aria-label="Close">×</button></div>' +
    '<div id="aiLog"></div>' +
    '<form id="aiForm"><input id="aiInput" type="text" placeholder="Ask about any movie, series or dubber…" autocomplete="off"><button type="submit">➤</button></form></div>';
}

/* Full page shell. cache: null => no-store (dynamic), otherwise a Cache-Control value. */
function page(title, desc, body, opts) {
  const o = opts || {};
  const cache = o.cache || "public, s-maxage=60, stale-while-revalidate=86400";
  return {
    html: "<!DOCTYPE html>\n" +
    '<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    "<title>" + esc(title) + "</title>" +
    '<meta name="description" content="' + esc(desc || "") + '">' +
    '<meta name="theme-color" content="#0a0a0a">' +
    '<link rel="icon" type="image/png" href="/icon-192.png">' +
    '<link rel="stylesheet" href="/styles.css?v=reb1">' +
    (o.og ? o.og : "") +
    (o.ld ? '<script type="application/ld+json">' + o.ld.replace(/</g, "\\u003c") + "</script>" : "") +
    "</head><body>" +
    '<header class="head"><a class="logo" href="/">CAMA<span>FLIX</span></a>' +
    '<nav class="nav"><a href="/movies">Movies</a><a href="/series">Series</a><a href="/abasobanuzi">Abasobanuzi</a></nav>' +
    '<form class="search" action="/search" method="get"><input type="search" name="q" placeholder="Search titles…" value="' + esc(o.q || "") + '" aria-label="Search"></form>' +
    "</header>" +
    '<main class="main">' + body + "</main>" +
    '<footer class="foot"><div><a href="/about">About</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/abasobanuzi">Abasobanuzi</a></div>' +
    '<p>Camaflix Films — agasobanuye movies & series in Kinyarwanda.</p></footer>' +
    chatWidget() +
    '<script src="/app.js?v=reb1" defer></script>' +
    (o.inline ? "<script>" + o.inline.replace(/</g, "\\u003c") + "</script>" : "") +
    "</body></html>",
    cache
  };
}

function jsonRes(res, obj, cache) {
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", cache || "public, s-maxage=60, stale-while-revalidate=600");
  res.end(JSON.stringify(obj));
}

function sendHtml(res, built) {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", built.cache);
  res.end(built.html);
}

module.exports = { esc, slugify, toTitleCase, sameName, PURGED_BUNNY_RE, absoluteUrl, playerSrc, isDirectMedia, posterFor, watchHref, dubberPill, card, cardGrid, breadcrumb, page, jsonRes, sendHtml };
