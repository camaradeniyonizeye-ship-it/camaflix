const { SITE, esc, slugify, toTitleCase, posterFor, dubberImgFor, renderPage, sendNotFound, fetchCatalogRows, fetchDubbers, fetchRatingCount, findDubberRow, countPillFor, cardFootFor, adultTagFor, verifiedBadgeFor, breadcrumbTrail, timeAgoFor, hasMoviePartsRow } = require("../layout");
const { resolveDirectFile, isDirectFileUrl, isPageFamilyUrl, expandBunnyDirect } = require("./download");

/* Decide where the Download control points for a raw source URL.
   - No worker configured: returns nothing proxied — the caller keeps the
     /api/download slug proxy (today's default behavior, unchanged).
   - Mega / MediaFire / YouTube page links: the worker's HTML guard rail
     would 502 them, so the control links straight to the host page instead.
   - Direct files and Google Drive links (normalized to direct-download form
     by resolveDirectFile, the exact rules lib/api/download.js applies):
     routed through the Cloudflare worker (?url=&title=), which streams the
     file with attachment headers and offloads all bandwidth from Vercel. */
const DL_HOST_PAGE_RE = /mega\.nz|mediafire\.com|youtube\.com|youtu\.be|isatafilez\.my|flowmycash\.com/i;
/* Bunny embeds/playlists, anonsharing and burstcloud pages look like files or
   streams but serve HTML the worker would 502 on. They fall through to the
   /api/download slug proxy, whose click-time probe converts Bunny links to
   verified MP4 renditions or opens the host page as a last resort. */
const DL_SMART_PROXY_RE = /anonsharing\.com|burstcloud\.co|b-cdn\.net|mediadelivery\.net/i;
function resolveDownloadTarget(rawUrl, title, workerBase) {
  const raw = String(rawUrl || "").trim();
  if (!raw || raw === "#") return { href: "", proxied: false, hostPage: false };
  if (!workerBase) return { href: "", proxied: false, hostPage: false };
  if (DL_HOST_PAGE_RE.test(raw)) return { href: raw, proxied: false, hostPage: true };
  if (DL_SMART_PROXY_RE.test(raw)) return { href: "", proxied: false, hostPage: false };
  const direct = resolveDirectFile(raw);
  if (!direct || !isDirectFileUrl(direct) || isPageFamilyUrl(direct) || expandBunnyDirect(direct).length) return { href: "", proxied: false, hostPage: false };
  /* Google Drive: the direct usercontent URL downloads straight from Google
     in a new tab - the worker is not needed (and its .mp4 filter rejects
     these links anyway). */
  if (/drive\.usercontent\.google\.com\/download/i.test(direct)) return { href: direct, proxied: false, hostPage: true };
  const safeTitle = String(title || "video").replace(/[^a-zA-Z0-9 _.-]/g, "").trim() || "video";
  return {
    href: workerBase.replace(/\/+$/, "") + "/?url=" + encodeURIComponent(direct) + "&title=" + encodeURIComponent(safeTitle),
    proxied: true,
    hostPage: false
  };
}
const { videoSource } = require("../player");
const { ic } = require("../icons");
const C = require("../cards");

/* Meta tag pattern: YEAR • COUNTRY • GENRE — empty segments (and their dots) are skipped. */
function watchMetaDots(segs) {
  const visible = (segs || []).map(s => String(s || "").trim()).filter(Boolean).map(s => "<span>" + esc(s) + "</span>");
  return visible.join('<span>\u2022</span>');
}

function watchCard(m, dubberImgMap) {
  const slug = slugify(m.title);
  const poster = posterFor(m.img, 400);
  const year = m.year || "";
  const country = m.country || "";
  const genre = m.genre || "";
  const dImg = dubberImgMap ? dubberImgMap[String(m.dubber || "").trim().toLowerCase()] : "";
  const g = String(genre || "").trim();
  const metaHtml = [String(year || "").trim(), String(country || "").trim()].filter(Boolean).map(x => esc(x)).join(" \u2022 ");
  return `<a class="card" href="/watch/${esc(slug)}">
    <span class="rating-badge">${ic("star", 12)} ${esc(m.rating || "New")}</span>
    <span class="card-poster"><img src="${esc(poster)}" alt="${esc(toTitleCase(m.title))} poster" width="500" height="750" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/icon-192.png'">${countPillFor(m)}</span>
    <h3>${esc(toTitleCase(m.title))}${String(genre).toLowerCase() === "erotic" ? adultTagFor() : ""}</h3>
    <p>${metaHtml}${g ? (metaHtml ? " \u2022 " : "") + '<span class="meta-genre">' + esc(g) + "</span>" : ""}</p>
    ${cardFootFor(m, dImg)}
  </a>`;
}

/* Sidebar card for the 2-column "More Films" grid — mirrors the client
   sideItem() in public/app/01-data.js class-for-class (the SPA re-renders
   the same list on boot, so first paint and hydrated paint must match). */
function sideCardFor(m, dubberImgMap) {
  const isSeries = String(m.type || "") === "series";
  const eps = Array.isArray(m.episodes) ? m.episodes : [];
  let badge = "";
  let badgeCls = "side-badge";
  if (m.coming_soon || m.comingSoon) { badge = "Coming Soon"; badgeCls = "side-badge soon"; }
  else if (isSeries) badge = String(m.genre || "Series").trim();
  else if (hasMoviePartsRow(m)) badge = eps.length === 2 ? "Part A & B" : eps.length + " Parts";
  else badge = String(m.genre || "").trim();
  const ago = timeAgoFor(m);
  const dub = String(m.dubber || "").trim();
  const sub = (dub ? "<b>" + esc(dub) + "</b>" : "") + (ago ? (dub ? " \u2022 " : "") + esc(ago) : "");
  return '<a class="side-card" href="' + esc(C.watchPathFor(m)) + '">' +
    '<span class="side-poster"><img src="' + esc(posterFor(m.img, 400)) + '" alt="' + esc(toTitleCase(m.title)) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=\'/icon-192.png\'">' +
    (badge ? '<span class="' + badgeCls + '">' + esc(badge) + "</span>" : "") + "</span>" +
    '<b class="side-title">' + esc(toTitleCase(m.title)) + "</b>" +
    (sub ? '<small class="side-sub">' + sub + "</small>" : "") +
    "</a>";
}

function relatedMovies(rows, m) {
  const genres = String(m.genre || "").split(",").map(function (g) { return g.trim().toLowerCase(); }).filter(Boolean);
  const pool = rows.filter(function (r) {
    if (!r || slugify(r.title) === slugify(m.title)) return false;
    const rg = String(r.genre || "").toLowerCase();
    return genres.some(function (g) { return g && rg.indexOf(g) !== -1; });
  });
  const fallback = rows.filter(function (r) { return r && slugify(r.title) !== slugify(m.title) && (r.type || "movie") === (m.type || "movie"); });
  const list = (pool.length >= 4 ? pool : pool.concat(fallback)).slice(0, 6);
  return list.filter(function (r, i, a) { return a.indexOf(r) === i; }).slice(0, 6);
}

module.exports = async (req, res) => {
  if (require("../shield").blocked(req)) { res.statusCode = 403; res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.end("Forbidden"); return; }
  const q = req.query || {};

  /* Agasobanuye Now VIP HD stream resolver (?vip=1&ref=<per-title ref>).
     Folded into this function to stay inside the Vercel Hobby plan's
     12-functions-per-deployment cap (a 13th api/*.js file fails every
     build). Their subscriber token lives in the AGASNOW_VIP_TOKEN env var;
     the m3u8 links they issue expire after ~4h, so the stream is resolved
     at play time and never stored playable. Without the token the player
     falls back to Server 1. */
  if (q.vip) {
    const sendJson = function (code, obj) { res.statusCode = code; res.setHeader("Content-Type", "application/json"); res.setHeader("Cache-Control", "no-store"); res.end(JSON.stringify(obj)); };
    const ref = String(q.ref || "").trim().slice(0, 160);
    if (!ref) return sendJson(400, { success: false, error: "Missing ref" });
    const token = process.env.AGASNOW_VIP_TOKEN || "";
    if (!token) return sendJson(503, { success: false, error: "AGASNOW_VIP_TOKEN is not configured in Vercel environment variables." });
    try {
      const r = await fetch("https://agasobanuyenow.com/api/vip/get_stream.php?ref=" + encodeURIComponent(ref), {
        headers: {
          "Authorization": "Bearer " + token,
          "Referer": "https://agasobanuyenow.com/",
          "Origin": "https://agasobanuyenow.com",
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
        },
        signal: AbortSignal.timeout(15000)
      });
      const data = await r.json().catch(function () { return null; });
      if (!r.ok || !data) return sendJson(502, { success: false, error: "VIP stream resolve failed (HTTP " + r.status + ")" });
      return sendJson(200, { success: !!data.success, stream_url: String(data.stream_url || ""), error: String(data.message || "") });
    } catch (eVip) { return sendJson(502, { success: false, error: "VIP stream unreachable" }); }
  }

  const url = String(req.url || "").split("?")[0];
  const seg = url.split("/").filter(Boolean);
  const kind = (seg[1] || "").toLowerCase();
  const pathSlugRaw = (kind === "movie" || kind === "tv" || kind === "series") ? seg[2] : seg[1];
  const slugParam = String(q.slug || "").toLowerCase().replace(/^-+|-+$/g, "");
  const idParam = parseInt(q.id, 10) || 0;
  const slug = slugParam || String(pathSlugRaw || "").toLowerCase().replace(/^-+|-+$/g, "");

  if (!slug && !idParam) return sendNotFound(res, "No movie was requested. Pick a title from the catalog to start watching.");

  const rows = await fetchCatalogRows();
  if (!rows.length) return sendNotFound(res, "The catalog is temporarily unavailable. Please try again in a minute.");

  let m = null;
  if (idParam) m = rows.find(function (r) { return parseInt(r.id, 10) === idParam; }) || null;
  if (!m && slug) {
    /* Duplicate titles share one slug (e.g. two "Shivaay" rows, one with a
       poster and one with img=null). Prefer the match that HAS a poster and
       video links so og:image and the player never render the empty row. */
    const slugMatches = rows.filter(function (r) { return slugify(r.title) === slug; });
    m = slugMatches.find(function (r) { return r && String(r.img || "").trim() && (String(r.watchUrl || "").trim() || String(r.downloadUrl || "").trim()); })
      || slugMatches.find(function (r) { return r && String(r.img || "").trim(); })
      || slugMatches[0]
      || rows.find(function (r) { return parseInt(r.id, 10) === parseInt(slug, 10); })
      || null;
  }
  if (!m) return sendNotFound(res, "This movie or series is not available on Camaflix Films. It may have been removed or the link is wrong.");

  /* Offline-snapshot rows captured from listing-only crawls carry their
     upstream detail_url but no video links yet: fetch that ONE detail page
     at request time (memoized server-side) so the player always has a link. */
  if (!m.watchUrl && !m.trailer) {
    try { await require("../catalog-fallback").enrichRowOnDemand(m); } catch (e) {}
  }

  const title = toTitleCase(m.title) || "Camaflix Films";
  /* TV = rows explicitly typed as series. Movies with episode arrays are
     multi-part movies (Part A/B...) — treating episodes as TV misfiled them
     as series on the watch page, breadcrumbs and schema.org markup. */
  const isTv = String(m.type || "").toLowerCase() === "series";
  const canonicalSlug = slugify(title);
  const watchUrl = SITE + "/watch/" + canonicalSlug;
  const catLabel = isTv ? "Series" : "Movies";
  const catUrl = SITE + (isTv ? "/series" : "/movies");
  const watchBreadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE + "/" },
      { "@type": "ListItem", position: 2, name: catLabel, item: catUrl },
      { "@type": "ListItem", position: 3, name: title, item: watchUrl }
    ]
  };
  const year = m.year || "";
  const country = m.country || "";
  const genre = m.genre || (Array.isArray(m.genres) ? m.genres.join(", ") : "");
  /* Never display the anonymous "Unknown" placeholder — rows the audit
     could not attribute show as CamaFlix (title, meta and og tags alike). */
  const dubberRaw = String(m.dubber || "").trim();
  const dubber = /^(|unknown)$/i.test(dubberRaw) ? "CamaFlix" : dubberRaw;
  const dubberSlug = String(dubber).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const dubberDisplay = toTitleCase(dubber);
  const desc = (m.desc || "").trim() ||
    "Watch " + title + (year ? " (" + year + ")" : "") + " interpreted in Kinyarwanda by " + dubberDisplay + ". Stream or download on Camaflix Films.";
  const metaDesc = "Watch " + title + (year ? " (" + year + ")" : "") + " \u2014 " + (genre || "Movie") + (country ? " from " + country : "") +
    ", interpreted by " + dubberDisplay + ". Stream or download on Camaflix Films.";
  const poster = posterFor(m.img, 600);
  /* <title> targets the exact Rwandan search pattern "[movie] agasobanuye":
     "Watch Sakamoto Days (2026) Agasobanuye | Camaflix Films". The dubber name
     stays in the meta description and the dubber pill on the page. */
  const pageTitle = "Watch " + title + (year ? " (" + year + ")" : "") + (dubberDisplay ? " | " + dubberDisplay : "") + " | Camaflix Films";
  const src = videoSource(m) || (function () {
    /* Universal-link fallback: the SPA player iframes any http(s) link, but
       videoSource only knows specific hosts. Without this, movies pasted as
       hgcloud.to / hlswish.com embed links rendered an empty player here.
       Purged Bunny libraries stay dead - never iframe them. */
    const w = String(m.watchUrl || "").trim();
    if (/^https?:\/\//i.test(w) && !/mediafire\.com/i.test(w) && !/(?:player|iframe)\.mediadelivery\.net\/(?:embed|play)\/(539190|747755)\//i.test(w)) return { player: w };
    return null;
  })();
  /* No playable stream (dead or blocked link, not a real Coming Soon title):
     show the download placeholder instead of silently playing the trailer.
     Real Coming Soon rows still get their trailer via videoSource. */
  const noStream = !src && !(m.coming_soon || m.comingSoon);
  const rawDl = String(m.downloadOverride || m.downloadUrl || "").trim();
  /* mediadelivery/Bunny embeds are kept: the download proxy converts them to
     verified MP4 renditions at click time, so the button no longer hides. */
  let dlHref = rawDl;
  /* Real download trigger. Default: our own /api/download proxy, which
     re-resolves the row by slug (same catalog + priority as this page),
     converts Drive share links to direct file downloads and forces the
     browser's native download manager with a Content-Disposition attachment
     header — no blank tabs, no host landing pages.
     Worker mode (NEXT_PUBLIC_DOWNLOAD_WORKER_URL set): resolveDownloadTarget
     routes direct files and Google Drive links through the Cloudflare worker
     (?url=<direct source>&title=<safe name>, mirroring
     src/components/DownloadButton.js) so 100% of the streaming bandwidth
     leaves Vercel, while Mega / MediaFire / YouTube page links skip the
     worker (its HTML guard rail would 502 them) and open the host page
     directly. The worker base is also exposed to the static client scripts
     as window.CF_DL_WORKER so episode/part switching rebuilds the same
     worker link. */
  /* Worker base: locked in-code default so downloads work even when
     NEXT_PUBLIC_DOWNLOAD_WORKER_URL was never set on this Vercel build. */
  const dlWorkerBase = (String(process.env.NEXT_PUBLIC_DOWNLOAD_WORKER_URL || "").trim().replace(/\/+$/, "")) || "https://mp4-proxy.camaradeniyonizeye.workers.dev";
  /* Worker filename convention: "Camaflix-<Title> S1-Ep01.mp4". The first
     episode is the initially selected one on series pages, so the SSR control
     and the client's playEpisode produce identical names. No trailing
     "-Camaflix" here: the worker prepends the single "Camaflix-" prefix. */
  let dlTitle = title;
  if (isTv && Array.isArray(m.episodes) && m.episodes.length) {
    const firstEp = m.episodes[0] || {};
    const sNum = parseInt(firstEp.season, 10) || parseInt(m.season, 10) || 1;
    const eNum = parseInt(firstEp.episode, 10) || parseInt(firstEp.num, 10) || 1;
    dlTitle = String(m.title || title) + " S" + sNum + "-Ep" + String(eNum).padStart(2, "0");
  } else if (!isTv && hasMoviePartsRow(m) && Array.isArray(m.episodes) && m.episodes.length) {
    /* Multi-part movie: "Abduction A" -> worker outputs "Camaflix-Abduction A.mp4",
       matching the client switchMoviePart naming exactly. */
    const firstPart = String((m.episodes[0] && m.episodes[0].part) || "A").trim().toUpperCase() || "A";
    dlTitle = String(m.title || title) + " " + firstPart;
  }
  /* Series: the row-level downloadUrl can hold a different episode's file
     than the one playing on first load. Prefer episode 1's own direct/drive
     link for the SSR control (worker mode), and pass part=1 to the slug
     proxy (default mode) so the server re-resolves episode 1 by its episode
     number with its own hotlink Referer escalation. */
  if (isTv && Array.isArray(m.episodes) && m.episodes.length) {
    const e1 = m.episodes[0] || {};
    const e1Raw = String(e1.dl || e1.downloadUrl || e1.downloadLink || "").trim();
    const e1Usable = e1Raw && !/(?:player|iframe)\.mediadelivery\.net\/(?:embed|play)\/(539190|747755)\//i.test(e1Raw);
    if (!dlHref && e1Usable) dlHref = e1Raw;
    else if (dlWorkerBase && e1Usable && (/\.mp4([?#]|$)/i.test(e1Raw) || /drive\.google\.com\/file\/d\//i.test(e1Raw) || /drive\.usercontent\.google\.com\/download/i.test(e1Raw))) dlHref = e1Raw;
  }
  const dlPick = resolveDownloadTarget(dlHref, dlTitle, dlWorkerBase);
  const dlSafeTitle = String(dlTitle || "video").replace(/[^a-zA-Z0-9 _.-]/g, "").trim() || "video";
  const dlApiHref = dlPick.proxied || dlPick.hostPage
    ? dlPick.href
    : (dlHref
      ? "/api/download?slug=" + encodeURIComponent(canonicalSlug) + "&type=" + (isTv ? "series" : "movie") + (Array.isArray(m.episodes) && m.episodes.length ? "&part=1" : "") + "&f=" + encodeURIComponent("Camaflix-" + dlSafeTitle + ".mp4")
      : "");
  const dlAttrs = !dlApiHref
    ? " style=\"display:none\""
    : dlPick.proxied
      ? " download=\"" + esc(dlSafeTitle + ".mp4") + "\" rel=\"noopener noreferrer\""
      : dlPick.hostPage
        ? " target=\"_blank\" rel=\"noopener noreferrer\""
        : " data-dl=\"1\" data-url=\"" + esc(dlApiHref) + "\" data-filename=\"" + esc("Camaflix-" + dlSafeTitle + ".mp4") + "\"";
  // Third-party watermarks (e.g. daddymfilms.com) are burned into the video
  // pixels. When a movie is sourced from such a host, soft blur patches cover
  // the corners where their logos sit (top-right + bottom-left of the player).
  const wmUrls = [m.watchUrl, m.downloadUrl, m.downloadOverride, m.telegramUrl, m.trailer, src && src.player, src && src.content]
    .concat(Array.isArray(m.episodes) ? m.episodes.map(e => e && (e.url || e.watchUrl)) : []);
  const wmBlur = wmUrls.some(u => /daddymfilms\.com|daddym\./i.test(String(u || "")));
  const dubberRow = await findDubberRow(m.dubber);
  const dubberPhoto = dubberImgFor(dubberRow, 200);

  const ld = {
    "@context": "https://schema.org",
    "@type": isTv ? "TVSeries" : "Movie",
    name: title,
    image: poster,
    description: desc,
    url: watchUrl,
    inLanguage: "rw",
    actor: { "@type": "Person", name: dubberDisplay, jobTitle: "Film Interpreter", url: SITE + "/umusobanuzi/" + dubberSlug },
    potentialAction: {
      "@type": "WatchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: watchUrl,
        actionPlatform: ["http://schema.org/DesktopWebPlatform", "http://schema.org/MobileWebPlatform"]
      }
    }
  };
  if (genre) ld.genre = genre;
  if (year) { ld.dateCreated = String(year); ld.datePublished = String(year); }
  if (country) ld.countryOfOrigin = { "@type": "Country", name: country };
  const ratingCount = (m.rating && Number(m.rating) > 0) ? await fetchRatingCount(title) : 0;
  if (m.rating && ratingCount > 0) {
    ld.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: String(m.rating),
      bestRating: "10",
      worstRating: "1",
      ratingCount: String(ratingCount)
    };
  }
  /* Inline this row for the SPA: the player, server buttons and pills hydrate
     instantly from the SSR page instead of waiting for the full 3,600-row
     catalog pagination to finish on the visitor's phone. */
  const watchRowJson = JSON.stringify({
    id: m.id, title: m.title, type: m.type, year: m.year, genre: m.genre, genres: m.genres,
    country: m.country, countries: m.countries, dubber: m.dubber, rating: m.rating, views: m.views,
    img: m.img, desc: m.desc, watchUrl: m.watchUrl, downloadUrl: m.downloadUrl,
    downloadOverride: m.downloadOverride, telegramUrl: m.telegramUrl, trailer: m.trailer,
    coming_soon: m.coming_soon, episodes: m.episodes, created_at: m.created_at
  }).replace(/</g, "\\u003c");
  const headExtra =
    '<script>window.CF_DL_WORKER=' + JSON.stringify(String(dlWorkerBase || "")) + ';</script>\n' +
    '<script>window.__WATCH_ROW=' + watchRowJson + ';</script>\n' +
    '<meta property="og:locale" content="rw_RW">\n' +
    '<meta property="og:image:width" content="600">\n' +
    '<meta property="og:image:height" content="900">\n' +
    '<meta property="og:image:alt" content="' + esc(pageTitle) + '">\n' +
    '<meta name="keywords" content="' + esc([title + " agasobanuye", title + " umusobanuzi", dubberDisplay + " abasobanuzi", "agasobanuye", "abasobanuzi", "umusobanuzi", "camaflix films"].join(", ")) + '">\n';

  /* Internal linking: same-interpreter titles render as real <a> links in the
     server HTML so Googlebot hops interpreter -> movie -> movie directly. */
  const sameDub = String(dubber).replace(/\s+/g, "").toLowerCase();
  const moreByDubber = rows.filter(function (r) {
    if (!r || slugify(r.title) === slugify(title)) return false;
    return String(r.dubber || "").replace(/\s+/g, "").toLowerCase() === sameDub;
  }).slice(0, 6);

  const related = relatedMovies(rows, m);
  /* Top Watched: the most-viewed titles across the whole DB, current one
     excluded - real views straight from the movies table. */
  const topWatched = rows
    .filter(function (r) { return r && slugify(r.title) !== slugify(title) && String(r.genre || "").toLowerCase() !== "erotic" && !(r.coming_soon || r.comingSoon); })
    .sort(function (a, b) { return (parseInt(b.views, 10) || 0) - (parseInt(a.views, 10) || 0); })
    .slice(0, 12);
  /* Real DB counts for the top-nav badges (Movies / Series / Interpreters)
     on first paint - same numbers the /movies and /series pages show. */
  const navCounts = (function () {
    let movies = 0, series = 0; const dubs = {};
    rows.forEach(function (r) {
      if (!r) return;
      if (String(r.type || "").toLowerCase() === "series") series++; else movies++;
      const d = String(r.dubber || "").trim(); if (d) dubs[d.toLowerCase()] = 1;
    });
    return { movies: movies, series: series, dubbers: Object.keys(dubs).length };
  })();
  let dubberImgMap = null;
  try {
    const dubRows = await fetchDubbers();
    dubberImgMap = {};
    (dubRows || []).forEach(function (d) { dubberImgMap[String(d.name || "").trim().toLowerCase()] = d.img || ""; });
  } catch (e) {}
  const relatedHtml = related.length
    ? related.map(function (r) { return watchCard(r, dubberImgMap); }).join("")
    : "<p class=\"row-empty\">Nothing here yet.</p>";
  const moreByDubberHtml = moreByDubber.length
    ? moreByDubber.map(function (r) { return watchCard(r, dubberImgMap); }).join("")
    : "";

  /* Oshakur-style title-row pills + episode/part selectors, all computed
     server-side so the first paint carries them (the SPA re-renders the same
     markup on boot — #episodesList and #partTabs use the client's exact
     classes and onclick contracts). */
  const epList = Array.isArray(m.episodes) ? m.episodes : [];
  const hasParts = hasMoviePartsRow(m);
  const seasonSet = {};
  epList.forEach(function (e) { seasonSet[parseInt((e && e.season), 10) || 1] = 1; });
  const seasonCount = Object.keys(seasonSet).length || 1;
  const pillsHtml = (String(genre || "").trim() ? '<span class="pill pill-genre">' + esc(String(genre).trim().toUpperCase()) + "</span>" : "") +
    (isTv && epList.length ? '<span class="pill pill-count">' + seasonCount + (seasonCount === 1 ? " SEASON" : " SEASONS") + "</span>" : "") +
    (hasParts ? '<span class="pill pill-count">' + epList.length + (epList.length === 1 ? " PART" : " PARTS") + "</span>" : "");

  const epRowsHtml = epList.map(function (ep, idx) {
    const name = (ep && (ep.title || ep.name)) || "Episode " + (idx + 1);
    return '<div class="ep-item' + (idx === 0 ? " active" : "") + '" onclick="playEpisode(' + idx + ', this)">' +
      '<span class="ep-name">' + esc(name) + "</span>" +
      '<span class="ep-actions"><button class="ep-watch" type="button" onclick="event.stopPropagation();playEpisode(' + idx + ', this.closest(\'.ep-item\'))">' + ic("play", 12) + " Watch</button></span>" +
      "</div>";
  }).join("");

  const partTabsHtml = hasParts ? epList.map(function (_, i) {
    const L = String.fromCharCode(65 + i);
    return '<button class="part-tab' + (i === 0 ? " active" : "") + '" id="partBtn_' + i + '" onclick="switchMoviePart(\'' + L + '\')">Part ' + L + "</button>";
  }).join("") : "";

  const sideCardsHtml = related.map(function (r) { return sideCardFor(r, dubberImgMap); }).join("");

  const facadeHtml = (!noStream && !(m.coming_soon || m.comingSoon) && src && src.player)
    ? `<div class="player-facade" id="playerFacade" onclick="startStreamFromFacade()" role="button" aria-label="Play ${esc(pageTitle)}"><img src="${esc(posterFor(m.img, 800))}" alt="${esc(pageTitle)}" loading="lazy" draggable="false"><span class="facade-play-btn"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg></span></div>`
    : "";

  const genreLabel = String(genre || "").split(",")[0].trim();
  const genreCrumb = genreLabel ? { label: toTitleCase(genreLabel), href: (isTv ? "/series" : "/movies") + "?genre=" + encodeURIComponent(genreLabel.toLowerCase()) } : null;
  const trail = [{ label: "Home", href: "/" }, { label: catLabel, href: catUrl }];
  if (genreCrumb) trail.push(genreCrumb);
  trail.push({ label: title, id: "wTitle2" });

  const body = `<div id="watch" class="page active">
  ${breadcrumbTrail(trail)}

  <div class="watch-container">
    <div class="watch-split" id="watchSplit">
    <div class="watch-main-col">
    <div class="player-help-bar" id="playerHelpBar" style="display:none">${ic("phone-call", 14)} Having trouble watching? Message us on WhatsApp and we will help you: <a href="https://wa.me/250798373539" target="_blank" style="color:#25D366;font-weight:800">+250 798373539</a></div>
      <div class="player-box" id="playerBox">
      <div class="player-frame-wrap">
        <iframe id="drivePlayer" src="" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>
        <video id="driveVideo" controls playsinline preload="metadata" style="display:none"></video>
        ${facadeHtml}
        ${wmBlur ? '<div class="wm-blur tr" aria-hidden="true"></div><div class="wm-blur bl" aria-hidden="true"></div>' : ""}
        <img class="soon-poster" id="soonPoster" alt="${esc(pageTitle)}" width="600" height="900" draggable="false" style="display:none">
        <img class="camaflix-watermark" src="/camaflix-watermark.png" alt="Camaflix Films" draggable="false">
        <span class="soon-trailer-tag" id="soonTrailerTag" style="display:none">${ic("clock", 12)} COMING SOON \u2014 TRAILER</span>
        <div class="coming-soon-box" id="comingSoonBox" style="display:none">
          <div class="soon-icon">${ic("clock", 40)}</div>
          <h3>COMING SOON</h3>
          <p>This movie is being interpreted in Kinyarwanda. It will be available here very soon \u2014 check back!</p>
        </div>
        <div class="coming-soon-box" id="noWatchBox" style="display:${noStream ? "flex" : "none"}">
          <div class="soon-icon">${ic("download", 40)}</div>
          <h3>WATCH LINK SOON</h3>
          <p id="noWatchMsg">${noStream ? "This title's watch link is not available right now \u2014 use the Download button below." : "Watch link not added yet \u2014 use the Download button below."}</p>
        </div>
      </div>
    </div>

    <div class="controls-bar-row">
      <div class="part-bar" id="moviePartBar"${hasParts ? "" : ' style="display:none"'}>
        <span class="part-badge" id="partBarBadge">${ic("film", 14)} PARTS</span>
        <span id="partTabs" style="display:flex;gap:2px;flex-wrap:wrap;justify-content:center">${partTabsHtml}</span>
      </div>

      <div class="server-bar" id="serverBar"${noStream ? ' style="display:none"' : ""}>
        <span class="server-badge clickable" id="serverBadgeVip" title="VIP HD server \u2014 VIP subscribers only" onclick="switchServer('vip')">${ic("crown", 14)} VIP HD</span>
        <button class="server-tab active" id="serverBtn1" onclick="switchServer(1)">Server 1 \u2022 HD</button>
        <button class="server-tab" id="serverBtn2" onclick="switchServer(2)">Server 2 \u2022 HD</button>
      </div>
    </div>

    <div class="watch-title-meta">
      <div>
        <h1 id="wTitle">${esc(title)}${String(m.genre || "").toLowerCase() === "erotic" ? adultTagFor() : ""}</h1>
        <div class="watch-pills-row">${pillsHtml}</div>
        <div class="watch-meta-sub" id="watchMetaSub">
          <span id="wDubberPill"><a class="dubber-pill large" href="/umusobanuzi/${esc(dubberSlug)}">${ic("mic", 14)}<img class="dubber-pill-avatar" src="${esc(dubberPhoto)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/icon-192.png'"><span class="dubber-pill-name">${esc(toTitleCase(dubber))}</span>${verifiedBadgeFor()}</a></span>
          <span>\u2022</span>
          ${watchMetaDots([year || "New", country])}${String(genre || "").trim() ? '<span>\u2022</span><span class="meta-genre">' + esc(String(genre).trim()) + "</span>" : ""}
          <span>\u2022</span>
          <span id="wRating">${ic("star", 12)} ${esc(m.rating || "New")}</span>
        </div>
      </div>
    </div>

    <div class="rate-box" id="rateBox"></div>

    <div class="cf-watch-actions-bar">
      <div class="cf-watch-group-primary">
        <button class="action-btn watch-now" id="wWatchNowBtn" onclick="startStreamFromFacade()"${noStream ? ' style="display:none"' : ""}>${ic("play", 14)} Watch Now</button>
        <span class="action-btn soon-btn" id="wSoonBtn" style="display:none">${ic("clock", 14)} Coming Soon</span>
        <a class="action-btn download" id="wDownloadBtn" href="${esc(dlApiHref || "#")}"${dlAttrs}>${ic("download", 14)} Download</a>
      </div>
      <div class="cf-watch-group-secondary">
        <a class="action-btn trailer-btn" id="wTrailerBtn" href="#"${String(m.trailer || "").trim() ? "" : ' style="display:none"'} onclick="playTrailerHere();return false;">${ic("play", 14)} Trailer</a>
        <button class="action-btn" id="wLikeBtn" onclick="toggleLike()">${ic("heart-o", 14)} Like</button>
        <button class="action-btn" id="wShareBtn" onclick="shareMovie()" title="Share" aria-label="Share"><svg class="share-ico" viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="2.4"/><circle cx="6" cy="12" r="2.4"/><circle cx="18" cy="19" r="2.4"/><line x1="8.2" y1="10.8" x2="15.8" y2="6.2"/><line x1="8.2" y1="13.2" x2="15.8" y2="17.8"/></g></svg> Share</button>
        <button class="action-btn" onclick="reportIssue()">${ic("flag", 14)} Report</button>
      </div>
    </div>

    <div class="episodes-box" id="episodesSidebar" style="display:${isTv && epList.length && !hasParts ? "block" : "none"}">
      <h3><span>${ic("tv", 14)} Episodes</span><small id="epCountBadge" style="color:#aaa">${epList.length} ${epList.length === 1 ? "Ep" : "Eps"}</small></h3>
      <div class="ep-grid" id="episodesList">${epRowsHtml}</div>
    </div>

    <div class="watch-summary">
      <h3>Summary</h3>
      <p class="desc" id="wDesc" style="color:#bbb;line-height:1.6;font-size:14px;margin:0">${esc(desc)}</p>
    </div>

    <div id="homeAds"></div>

    <div class="comments-box">
      <h3>${ic("chat", 16)} Comments (<span id="movieCommentCount">0</span>)</h3>
      <form class="comment-form cf-comment-form" onsubmit="submitComment(event)">
        <input id="cName" class="cf-input" placeholder="Your Name" required maxlength="40" oninput="updateMeAvatar()">
        <textarea id="cText" class="cf-textarea" rows="2" placeholder="Share your thoughts..." required maxlength="300"></textarea>
        <div class="reply-bar" id="replyBar" style="display:none">Replying to <b id="replyBarName"></b><button type="button" onclick="cancelReply()">${ic("x", 12)} Cancel</button></div>
        <button type="submit" class="comment-post-btn cf-submit-btn">Post comment</button>
      </form>
      <div id="movieCommentsList"></div>
    </div>
    </div>
    <aside class="watch-side-col" id="watchSideCol"${related.length ? "" : ' style="display:none"'}>
      <h3 class="side-heading">More Films</h3>
      <div class="side-grid" id="relatedSideList">${sideCardsHtml}</div>
      <a class="side-view-more" href="/movies">View More ${ic("arrow-right", 14)}</a>
    </aside>
    </div>

    ${moreByDubberHtml ? '<div class="section row-head"><h2>' + ic("film", 16) + ' More interpreted by ' + esc(dubberDisplay) + '</h2></div>\n    <div class="grid">' + moreByDubberHtml + "</div>" : ""}

    ${related.length
      ? '<div class="section row-head" id="relatedHead"><h2>' + ic("search", 16) + ' More Like This</h2></div>\n    <div class="row" id="relatedRow">' + related.map(function (r) { return C.cardFor(r, dubberImgMap, "row"); }).join("") + "</div>"
      : '<div class="section row-head" id="relatedHead" style="display:none"><h2>' + ic("search", 16) + ' More Like This</h2></div>\n    <div class="row" id="relatedRow" style="display:none"></div>'}
  </div>

  ${topWatched.length
    ? '<div class="section row-head" id="topWatchedHead"><h2>' + ic("fire", 16) + ' Top Watched on Camaflix</h2></div>\n  <div class="grid" id="topWatchedRow">' + topWatched.map(function (r) { return watchCard(r, dubberImgMap); }).join("") + "</div>"
    : ""}

  <div class="section"><h2>More on Camaflix</h2></div>
  <div class="grid" id="relatedGrid">${relatedHtml}</div>
</div>`;

  res.statusCode = 200;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600");
  res.setHeader("X-Robots-Tag", "index, follow, max-image-preview:large");
  res.end(renderPage({
    title: pageTitle,
    description: metaDesc,
    url: watchUrl,
    ogImage: poster,
    ogType: isTv ? "video.tv_show" : "video.movie",
    active: isTv ? "series" : "movies",
    jsonLd: [ld, watchBreadcrumb],
    headExtra: headExtra,
    body: body,
    counts: navCounts,
    bgImage: m.img ? posterFor(m.img, 400) : ""
  }));
};
