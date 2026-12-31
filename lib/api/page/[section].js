const { slugify } = require("../../slug");
const { fetchCatalogDual, fetchTableAll, mergeCatalogRows, MOVIES_TABLE, SERIES_TABLE } = require("../../catalog-tables");
const { fetchCatalogRows, renderPage, fetchDubbers, dubberImgFor, posterFor, toTitleCase, trimDubberFromTitle, titleGroupOf, titleGroupHtml, dubAvatarFor, isPlaceholderImg, canonicalDubberName } = require("../../layout");

const CANONICAL_HOST = (String(process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "")) || "https://watch.camaflixfilms.workers.dev";
const SITE_HOST = new URL(CANONICAL_HOST).host;
const FIELDS = 'select=id,title,img,"desc",dubber,genre,year,country,rating,type,created_at,coming_soon,episodes,"watchUrl","downloadUrl","downloadOverride","telegramUrl"&limit=1000&order=year.desc.nullslast,created_at.desc.nullslast,id.desc';

/* PostgREST caps a single request at 1000 rows; paginate until a short page.
   Dual-table: movies + series merged, movies-only fallback pre-migration. */
async function fetchMovies(qs) {
  const merged = await fetchCatalogDual(qs);
  if (merged && merged.length) return merged;
  return require("../../catalog-fallback").loadFallbackRows();
}

/* OSHAKUR-STYLE FIRST PAINT: oshakurfilms.com feels faster because the first
   screen's data comes from a CDN edge instead of a client-side database wait.
   This endpoint (/boot-catalog, edge-cached) hands the SPA the newest catalog
   rows in ONE request; the SPA paints the grid and hero from it instantly and
   then still fetches the full catalog in the background exactly as before.
   No new serverless function. BOOT_FIELDS must mirror app/01-data.js
   CATALOG_FIELDS (including episodes) so boot rows have exactly the SPA's shape. */
const BOOT_FIELDS = 'id,title,type,year,genre,genres,country,countries,dubber,rating,views,img,coming_soon,created_at,episodes,"watchUrl","downloadUrl","downloadOverride","telegramUrl"';
const BOOT_LIMIT = 250;
let _bootRows = null;
let _bootAt = 0;
async function bootRows() {
  if (_bootRows && Date.now() - _bootAt < 30000) return _bootRows;
  try {
    const baseQ = "select=" + BOOT_FIELDS + "&order=year.desc.nullslast,created_at.desc.nullslast,id.desc&limit=" + BOOT_LIMIT;
    const [moviesRows, seriesRows] = await Promise.all([
      fetchTableAll(MOVIES_TABLE, baseQ),
      fetchTableAll(SERIES_TABLE, baseQ)
    ]);
    if (Array.isArray(moviesRows) && moviesRows.length) {
      /* Series table may not exist yet (pre-migration): fetchTableAll returns
         null then, and mergeCatalogRows keeps the movies rows as-is. */
      const merged = mergeCatalogRows(moviesRows, seriesRows || [])
        .sort(function (a, b) { return (b.id || 0) - (a.id || 0); })
        .slice(0, BOOT_LIMIT);
      if (merged.length) { _bootRows = merged; _bootAt = Date.now(); }
    }
  } catch (e) {}
  return _bootRows;
}

const KNOWN_SECTIONS = ["movies", "series", "interpreters", "abasobanuzi", "vip", "about", "privacy", "terms", "dmca"];
const BOT_RE = /(bot|crawl|slurp|spider|facebookexternalhit|embedly|lighthouse|headless|preview|whatsapp|twitterbot|slackbot|discordapp|google|bing|yandex|duckduck|baidu)/;

function originFor(req) {
  const host = req.headers && (req.headers["x-forwarded-host"] || req.headers.host);
  return CANONICAL_HOST;
}

function esc(s) {
  return String(s == null ? "" : s)
    .split("&").join("&amp;").split("<").join("&lt;").split(">").join("&gt;")
    .split('"').join("&quot;").split("'").join("&#39;");
}

/* Render through the site's REAL shell (lib/layout renderPage): same header,
   nav, footer, styles.css, ad-net head and JSON-LD as every other SSR page.
   The previous inline bare-bones shell (own <style>, tiny topnav) made
   /about, /privacy and /terms look like a completely different site.
   `counts` (movies/series/dubbers) is forwarded to renderPage so the top-nav
   badges show REAL DB numbers on first paint instead of "( 0 )" — and
   navBlock() now zero-hides badges entirely when a count is 0. */
function shell(req, section, title, desc, mainHtml, ldArray, bgImage, counts) {
  const SITE = originFor(req);
  const url = SITE + "/" + (section === "movies" ? "movies" : section);
  return renderPage({
    title: title,
    description: desc,
    url: url,
    active: section === "abasobanuzi" ? "dubbers" : section,
    jsonLd: ldArray || [],
    body: '<div class="page active">' + mainHtml + "</div>",
    bgImage: bgImage || "",
    counts: counts || null
  });
}

function movieCard(m, SITE) {
  const slug = slugify(m.title);
  if (!slug) return "";
  const title = m.title || "";
  const poster = m.img ? esc(m.img) : esc(SITE + "/icon-512.png");
  const soon = !!(m.comingSoon || m.coming_soon);
  const metaSegs = [m.year, m.country, m.genre || (Array.isArray(m.genres) ? m.genres.join(", ") : "")].map(x => String(x || "").trim()).filter(Boolean).map(x => esc(x)).join(" \u2022 ");
  return '<a class="mcard" href="/m/' + esc(slug) + '">' +
    '<img src="' + poster + '" alt="' + esc(title) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.style.visibility=\'hidden\'">' +
    "<h3>" + esc(title) + (soon ? " &#9203;" : "") + "</h3>" +
    "<p>" + (metaSegs || "Yasobanuwe mu Kinyarwanda") + "</p>" +
    '<span class="dub">&#127908; ' + esc(m.dubber || "CamaFlix") + "</span>" +
    "</a>";
}

function itemList(name, rows, SITE) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: name,
    numberOfItems: rows.length,
    itemListElement: rows.slice(0, 500).map((m, i) => ({
      "@type": "ListItem",
      position: i + 1,
      url: SITE + "/m/" + slugify(m.title),
      name: titleGroupOf(m.title, m.type).base
    }))
  };
}

function breadcrumb(section, SITE) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE + "/" },
      { "@type": "ListItem", position: 2, name: section, item: SITE + "/" + section }
    ]
  };
}

function ctas() {
  return '<a class="btn" href="/">&#9654; REBA NONAHA kuri Camaflix app</a>';
}

function genreChips(rows, SITE) {
  const gSeen = new Set();
  const chips = [];
  for (const m of rows) {
    const g = String(m.genre || "").trim();
    if (!g) continue;
    for (const part of g.split(",")) {
      const name = part.trim();
      if (!name) continue;
      const gs = slugify(name);
      if (!gs || gSeen.has(gs)) continue;
      gSeen.add(gs);
      chips.push('<a class="chip" href="/genre/' + esc(gs) + '">' + esc(name) + "</a>");
    }
  }
  return chips.length
    ? "<h2>Ibyiciro (Genres)</h2>" + chips.join("") + ""
    : "";
}

function moviesPage(rows, SITE, onlySeries) {
  const list = rows.filter(m => onlySeries ? (m.type === "series") : (m.type !== "series"));
  const kindLabel = onlySeries ? "Amaseries yose" : "Filime zose";
  const title = kindLabel + " | Agasobanuye mu Kinyarwanda | Camaflix Films";
  const desc = (onlySeries
    ? "Reba amaseries yose yasobanuwe mu Kinyarwanda kuri Camaflix Films. "
    : "Reba filime zose nidini nyinshi yasobanuwe mu Kinyarwanda kuri Camaflix Films. ") +
    list.length + " " + (onlySeries ? "series" : "filime") + " — reba cyangwa download kubuntu.";
  const cards = list.map(m => movieCard(m, SITE)).filter(Boolean).join("\n");
  const main =
    "<h1>" + esc(kindLabel) + "</h1>" +
    "<p>" + esc(list.length) + (onlySeries ? " series" : " filime") + " yasobanuwe mu Kinyarwanda. Kanda kuri filime ubone yose — kubuntu, nta konti.</p>" +
    ctas() +
    genreChips(list, SITE) +
    '<div class="grid">' + cards + "</div>";
  return { title: title, desc: desc, main: main, ld: [itemList(kindLabel, list, SITE), breadcrumb(onlySeries ? "Series" : "Movies", SITE)] };
}

function interpretersPage(rows, SITE) {
  const groups = {};
  for (const m of rows) {
    const d = String(m.dubber || "").trim() || "CamaFlix";
    if (!groups[d]) groups[d] = [];
    groups[d].push(m);
  }
  const names = Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length);
  const title = "Abasobanuzi | All Interpreters | Camaflix Films";
  const desc = "Abasobanuzi bose ba Camaflix Films — filime zose nidini nyinshi yasobanuwe na " + names.slice(0, 5).join(", ") + " n'abandi. Reba kubuntu.";
  const blocks = names.map(d => {
    const ms = groups[d];
    const chips = ms.slice(0, 40).map(m => {
      const slug = slugify(m.title);
      return slug ? '<a class="chip" href="/m/' + esc(slug) + '">' + esc(trimDubberFromTitle(m.title)) + "</a>" : "";
    }).filter(Boolean).join("");
    return '<div class="dub-block" id="' + esc(slugify(d)) + '">' +
      "<h2>&#127908; <a href=\"/dubber/" + esc(slugify(d)) + "\" style=\"color:#FACC15;text-decoration:none\">" + esc(d) + "</a> (" + ms.length + ')</h2>' + chips +
      (ms.length > 40 ? '<p style="font-size:12px">N\'izindi ' + (ms.length - 40) + " filime kuri app.</p>" : "") +
      "</div>";
  }).join("\n");
  const main =
    "<h1>Abasobanuzi bose</h1>" +
    "<p>" + esc(names.length) + " abasobanuzi bakora Camaflix Films — buri musobanuzi afite filime ze zose hasi.</p>" +
    ctas() + blocks;
  const ld = [{
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Abasobanuzi",
    numberOfItems: names.length,
    itemListElement: names.slice(0, 200).map((d, i) => ({
      "@type": "ListItem",
      position: i + 1,
      item: { "@type": "Person", name: d, jobTitle: "Umusobanuzi (voice-over interpreter)", url: SITE + "/dubber/" + slugify(d) }
    }))
  }, breadcrumb("Abasobanuzi", SITE)];
  return { title: title, desc: desc, main: main, ld: ld };
}

function vipPage(SITE) {
  const title = "VIP | HD,zero ads, direct downloads | Camaflix Films";
  const desc = "Gura VIP kuri Camaflix Films: Daily 500 RWF, Weekly 1,500 RWF, Monthly 3,000 RWF — HD, nta matangazo, download. MTN MoMo 1599372 cyangwa Airtel Money 881599372 (Camarade).";
  const main =
    "<h1>&#128081; Upgrade to CamaFlix VIP</h1>" +
    "<p>Stream in HD, zero ads, and request new Kinyarwanda interpreted content via MTN MoMo to <b>Camarade (1599372)</b> or Airtel Money to <b>Camarade (881599372)</b>.</p>" +
    "<h2>&#128081; Daily VIP Pass &mdash; 500 RWF</h2><p>24 Hours &bull; HD &bull; No Ads</p>" +
    "<h2>&#128081; Weekly VIP Pass &mdash; 1,500 RWF</h2><p>7 Days &bull; HD &bull; Direct Downloads</p>" +
    "<h2>&#128081; Monthly VIP Pass &mdash; 3,000 RWF</h2><p>30 Days &bull; HD &bull; Movie Requests</p>" +
    "<h2>&#128081; Quarterly Pro &mdash; 8,000 RWF</h2><p>90 Days &bull; HD &bull; Everything in Monthly</p>" +
    "<h2>&#128081; Annual Ultra &mdash; 12,000 RWF</h2><p>365 Days &bull; HD &bull; Everything + Early Premieres</p>" +
    "<p>&#128273; Enter the VIP token Camarade sent you on WhatsApp inside the app. It starts counting the moment you activate it and auto-expires when the pass ends.</p>" +
    '<a class="btn" href="/#vip">&#128179; ACTIVATE VIP kuri app</a>';
  const ld = [{
    "@context": "https://schema.org",
    "@type": "OfferCatalog",
    name: "CamaFlix VIP Passes",
    itemListElement: [
      { "@type": "Offer", name: "Daily VIP Pass", price: "500", priceCurrency: "RWF" },
      { "@type": "Offer", name: "Weekly VIP Pass", price: "1500", priceCurrency: "RWF" },
      { "@type": "Offer", name: "Monthly VIP Pass", price: "3000", priceCurrency: "RWF" },
      { "@type": "Offer", name: "Quarterly Pro", price: "8000", priceCurrency: "RWF" },
      { "@type": "Offer", name: "Annual Ultra", price: "12000", priceCurrency: "RWF" }
    ]
  }, breadcrumb("vip", SITE)];
  return { title: title, desc: desc, main: main, ld: ld };
}

async function fetchInterpreterCatalogRows() {
  const fields = "select=id,dubber,type&limit=1000";
  const [moviesRows, seriesRows] = await Promise.all([
    fetchTableAll(MOVIES_TABLE, fields).catch(function () { return null; }),
    fetchTableAll(SERIES_TABLE, fields).catch(function () { return null; })
  ]);
  if (!Array.isArray(moviesRows) && !Array.isArray(seriesRows)) return null;
  const rows = mergeCatalogRows(moviesRows || [], seriesRows || []);
  return rows.length ? rows : null;
}

/* Real interpreters index: one poster card per interpreter, built LIVE from
   the catalog rows themselves (never depends on the dubbers table being in
   sync) \u2014 same card shape as the /movies grid, with the real title count on
   every card and a real poster from that interpreter's own titles. */
async function abasobanuziPage(SITE) {
  const title = "Abasobanuzi | All Interpreters | Camaflix Films";
  const desc = "Meet the interpreters behind Camaflix Films \u2014 Rocky Kimomo, Junior Giti, Sankara, Savimbi, Gaheza Simba and more. Browse every title by your favorite voice.";
  let rows = await fetchInterpreterCatalogRows().catch(function () { return null; });
  if (!rows) {
    try { rows = await fetchCatalogRows(); } catch (e) { rows = []; }
  }
  const totalRows = rows.length;
  let dubbers = [];
  try { dubbers = (await fetchDubbers()) || []; } catch (e) { dubbers = []; }
  /* LIVE counts from the catalog + the interpreter's own profile photo from
     the dubbers table. Movie posters are never used as avatars. */
  const groups = new Map();
  for (const r of rows) {
    const d = canonicalDubberName(String((r && r.dubber) || "").trim());
    if (!d || d.toLowerCase() === "unknown") continue;
    const k = d.toLowerCase();
    if (!groups.has(k)) groups.set(k, { name: d, n: 0 });
    groups.get(k).n++;
  }
  /* Interpreter profile photos, matched on normalized lowercase trimmed
     names so casing differences never miss a match. */
  const imgByDub = {};
  (dubbers || []).forEach(function (d) {
    if (d && d.name) imgByDub[canonicalDubberName(d.name).trim().toLowerCase()] = d.img || "";
  });
  const list = Array.from(groups.values())
    .sort(function (a, b) { return b.n - a.n || a.name.localeCompare(b.name); });
  /* Poster-style interpreter cards: the exact 2:3 movie-card shape. The
     interpreter's own dubbers-table profile photo fills the 2:3 frame
     (object-position top center); interpreters without a photo get a dark
     gradient fallback with their initials and a mic icon, so every card
     keeps the same height and proportions. Never a movie poster. */
  const DUB_MIC_IC = '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4"/></svg>';
  const cards = list.map(function (g) {
    const k = canonicalDubberName(g.name).toLowerCase();
    const raw = String(imgByDub[k] || "").trim();
    const hasPhoto = raw && !isPlaceholderImg(raw);
    const initials = g.name.split(/\s+/).slice(0, 2).map(function (w) { return (w[0] || "").toUpperCase(); }).join("") || "C";
    const fallback = '<span class="dub-poster-fb" style="aspect-ratio:1/1;object-fit:cover" role="img" aria-label="' + esc(toTitleCase(g.name)) + '">' + DUB_MIC_IC + "<i>" + esc(initials) + "</i></span>";
    const posterInner = fallback + (hasPhoto
      ? '<img src="' + esc(posterFor(raw, 400)) + '" alt="' + esc(toTitleCase(g.name)) + ' \u2014 Umusobanuzi" width="500" height="500" loading="lazy" decoding="async" referrerpolicy="no-referrer" style="aspect-ratio:1/1;object-fit:cover" onerror="this.onerror=null;this.src=&apos;/icon-192.png&apos;">'
      : "");
    return '<a class="card dub-card" href="/umusobanuzi/' + esc(slugify(g.name)) + '">' +
      '<span class="card-poster dub-poster dubber-poster-wrap">' + posterInner + "</span>" +
      '<span class="dubber-info">' +
      '<h3 class="dubber-name">' + esc(toTitleCase(g.name)) + "</h3>" +
      '<span class="dubber-count"><svg class="ic" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M7 4v16M17 4v16M2 9h5M2 15h5M17 9h5M17 15h5"/></svg> ' + g.n + (g.n === 1 ? " Title" : " Titles") + "</span>" +
      "</span>" +
      "</a>";
  }).join("");
  const names = list.map(function (g) { return g.name; });
  const main =
    '<div class="section"><h1>Abasobanuzi \u2014 Interpreters &amp; Voice Artists</h1></div>' +
    '<p style="color:#999;padding:0 30px">' + esc(names.length) + " interpreters bring Camaflix Films to life in Kinyarwanda \u2014 " + esc(String(totalRows).replace(/\B(?=(\d{3})+(?!\d))/g, ",")) + " movies and series interpreted. Tap a voice to see all their titles.</p>" +
    '<div class="grid" style="padding:18px 30px 30px">' + (cards || '<p style="color:#999">Interpreters are being loaded \u2014 please refresh in a moment.</p>') + "</div>" +
    '<p style="padding:0 30px"><a class="btn" href="/movies">&#9654; Browse the full catalog</a></p>';
  const ld = [{
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Abasobanuzi",
    numberOfItems: names.length,
    itemListElement: names.slice(0, 200).map(function (d, i) {
      return { "@type": "ListItem", position: i + 1, item: { "@type": "Person", name: toTitleCase(d), jobTitle: "Umusobanuzi (voice-over interpreter)", url: SITE + "/umusobanuzi/" + slugify(d) } };
    })
  }, breadcrumb("abasobanuzi", SITE)];
  const navCounts = {
    movies: rows.filter(function (r) { return String((r && r.type) || "").toLowerCase() !== "series"; }).length,
    series: rows.filter(function (r) { return String((r && r.type) || "").toLowerCase() === "series"; }).length,
    dubbers: names.length
  };
  return { title: title, desc: desc, main: main, ld: ld, counts: navCounts };
}

function aboutPage(SITE, counts) {
  const title = "About Us | Camaflix Films";
  const desc = "Camaflix Films is Rwanda's home of Agasobanuye streaming \u2014 thousands of movies and series interpreted in Kinyarwanda by Rocky Kimomo, Junior Giti, Sankara, Savimbi, Gaheza and 80+ interpreters. Free to watch, ad-free with VIP.";
  const nMovies = esc(String((counts && counts.movies) || "2,900+"));
  const nSeries = esc(String((counts && counts.series) || "700+"));
  const nVoices = esc(String((counts && counts.dubbers) || "90+"));
  const ic = function (d) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + "</svg>";
  };
  const faqs = [
    ["Are movies and series free to watch on Camaflix?", "Yes. You can browse, stream, and download thousands of interpreted titles for free, or upgrade to VIP for ad-free instant access and early releases."],
    ["How do I download a movie to watch offline?", "Open any movie or episode page and tap the Download button below the video player to save the file directly to your phone or computer."],
    ["How fast are requested movies added?", "Most requested movies and series are uploaded within 24 to 48 hours and announced immediately on our WhatsApp Channel."],
    ["Can I install Camaflix on my phone home screen?", "Yes. Tap Install App in the top menu \u2014 or tap Share and Add to Home Screen on iPhone \u2014 for a full-screen mobile app experience."]
  ];
  const faqHtml = faqs.map(function (f, i) {
    return '<div class="about2-faq">' +
      '<button type="button" class="about2-faq-btn" onclick="about2Faq(' + i + ')" aria-expanded="false" id="about2-faq-btn-' + i + '">' +
      "<span>" + esc(f[0]) + "</span><span class=\"chev\">&#9662;</span></button>" +
      '<div class="about2-faq-body" id="about2-faq-body-' + i + '"><p>' + esc(f[1]) + "</p></div>" +
      "</div>";
  }).join("");
  const main =
    '<div class="about2">' +
    /* 1. HERO */
    '<section class="about2-hero">' +
    '<div class="about2-glow" aria-hidden="true"></div>' +
    '<span class="about2-badge">\u2726 Welcome to Camaflix Films</span>' +
    "<h1>Big-Screen Cinema. <span class=\"grad\">Your Language. Zero Limits.</span></h1>" +
    "<p>Stream and download thousands of blockbuster movies and full binge-ready series interpreted in Kinyarwanda \u2014 built for instant playback on every screen.</p>" +
    '<div class="about2-cta">' +
    '<a class="about2-btn primary" href="/movies">Start Watching Free \u2192</a>' +
    '<a class="about2-btn ghost" href="/abasobanuzi">Meet Our Interpreters</a>' +
    "</div></section>" +
    /* 2. LIVE CATALOG POWER BAR */
    '<section class="about2-stats">' +
    '<div class="about2-stat"><b>' + nMovies + "</b><span>Interpreted Movies</span><small>Fresh blockbusters added every single day</small></div>" +
    '<div class="about2-stat"><b>' + nSeries + "</b><span>Complete Series</span><small>Full seasons ready to binge without waiting</small></div>" +
    '<div class="about2-stat"><b>' + nVoices + "</b><span>Master Storytellers</span><small>Dedicated catalog pages for every voice</small></div>" +
    "</section>" +
    /* 3. WHY VIEWERS CHOOSE CAMAFLIX */
    '<section class="about2-feats-sec">' +
    '<div class="about2-hgroup"><span class="about2-kicker">\uD83D\uDD25 Built for Real Movie Lovers</span>' +
    '<h2 class="about2-h2">Everything You Need in One Place</h2></div>' +
    '<div class="about2-feats">' +
    '<div class="about2-card about2-feat">' + ic('<rect x="3" y="4" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/>') + "<h3>Every Genre, Every Continent</h3><p>From Hollywood action and Korean thrillers to Indian drama, animation, and horror \u2014 curated and updated around the clock.</p></div>" +
    '<div class="about2-card about2-feat">' + ic('<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>') + "<h3>Full Seasons, Zero Cliffhangers</h3><p>Jump straight into complete multi-season shows with neatly organized episodes and instant playback.</p></div>" +
    '<div class="about2-card about2-feat">' + ic('<path d="M12 3v12m0 0-4-4m4 4 4-4M4 21h16"/>') + "<h3>One-Tap Offline Downloads</h3><p>Save movies straight to your phone or laptop and enjoy crystal-clear playback even with zero internet.</p></div>" +
    '<div class="about2-card about2-feat">' + ic('<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>') + "<h3>Data-Smart Mobile Streaming</h3><p>Engineered to load fast on mobile networks so you spend less on data and more time watching.</p></div>" +
    "</div></section>" +
    /* 4. MISSION & PROMISE */
    '<section class="about2-duo">' +
    '<div class="about2-card about2-half">' +
    '<div class="about2-sec-head amber">' + ic('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6"/>') + '<span class="about2-kicker">The Team Behind the Screen</span></div>' +
    '<h2 class="about2-h3">Crafted in Rwanda by Camaflix Media</h2>' +
    "<p>Founded by Camarade and the Camaflix editorial team, we built this platform so film fans never have to hunt across broken links again \u2014 every movie, series, and storyteller lives in one clean home.</p>" +
    "</div>" +
    '<div class="about2-card about2-half">' +
    '<div class="about2-sec-head green">' + ic('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>') + '<span class="about2-kicker green">Our Promise to You</span></div>' +
    '<h2 class="about2-h3">You Ask. We Upload.</h2>' +
    "<p>Our vision is to become Africa's most loved digital cinema hub. Missing a title? Request it below and our team gets it online fast.</p>" +
    "</div>" +
    "</section>" +
    /* 5. CONTENT AGGREGATION + DMCA + TOP INTERPRETER PILLS */
    '<section class="about2-card">' +
    '<div class="about2-sec-head amber">' + ic('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>') + '<span class="about2-kicker">Content Aggregation &amp; DMCA Takedown Policy</span></div>' +
    '<h2 class="about2-h3">Agasobanuye by Top Interpreters</h2>' +
    "<p>Camaflix Films operates as a digital index and streaming catalog: we organize Kinyarwanda-interpreted (<b>Agasobanuye</b>) movies and series for educational and entertainment access, with releases voiced by interpreters such as <b>Rocky Kimomo</b>, <b>Junior Giti</b>, <b>Sankara</b>, <b>Savimbi</b> and <b>Gaheza</b>. We do not claim original studio ownership over third-party titles, and we respect copyright law: valid rights-holder requests are honored and the reported content is removed or disabled within <b>24 to 48 hours</b> under our <a href=\"/dmca\">DMCA &amp; Copyright Takedown Policy</a> \u2014 contact our team any time at <b>+250 798 373 539</b> (call or WhatsApp). Browse the catalog voice by voice:</p>" +
    '<p class="about2-upd">Last Updated: December 2026 \u2022 Camaflix Films Rwanda</p>' +
    '<div class="cf-pill-row">' +
    '<a class="cf-btn-ghost" href="/umusobanuzi/rocky-kimomo">Agasobanuye by Rocky Kimomo</a>' +
    '<a class="cf-btn-ghost" href="/umusobanuzi/junior-giti">Agasobanuye by Junior Giti</a>' +
    '<a class="cf-btn-ghost" href="/umusobanuzi/sankara">Agasobanuye by Sankara</a>' +
    '<a class="cf-btn-ghost" href="/umusobanuzi/savimbi">Agasobanuye by Savimbi</a>' +
    '<a class="cf-btn-ghost" href="/umusobanuzi/gaheza">Agasobanuye by Gaheza</a>' +
    '<a class="cf-btn-gold" href="/abasobanuzi">View All 80+ Interpreters</a>' +
    "</div></section>" +
    /* 6. REQUEST + FAQ */
    '<div class="about2-grid">' +
    '<section class="about2-card">' +
    '<div class="about2-sec-head">' + ic('<path d="m22 2-7 20-4-9-9-4z"/>') + "<h2>Request a Movie or Series</h2></div>" +
    "<p class=\"about2-sub\">Can't find a title in our catalog? Send a direct request to our upload team.</p>" +
    '<form class="about2-form" onsubmit="return about2Request(event)">' +
    '<div class="about2-type">' +
    '<button type="button" class="on" data-type="Movie" onclick="about2Type(this)">Movie</button>' +
    '<button type="button" data-type="Series" onclick="about2Type(this)">Series</button>' +
    "</div>" +
    '<input type="text" id="about2-title" required placeholder="Movie or series title (e.g., Ready or Not 2)"> ' +
    '<input type="text" id="about2-dubber" placeholder="Preferred interpreter (optional)"> ' +
    '<button type="submit" class="about2-send">Send Request via WhatsApp</button>' +
    "</form>" +
    '<p class="about2-alt">Prefer to chat? <a href="https://wa.me/250798373539" target="_blank" rel="noopener">WhatsApp +250 798 373 539</a> (Camarade).</p>' +
    "</section>" +
    '<section class="about2-card">' +
    '<div class="about2-sec-head">' + ic('<circle cx="12" cy="12" r="9"/><path d="M9.09 9a3.03 3.03 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>') + "<h2>Frequently Asked Questions</h2></div>" +
    '<p class="about2-sub">Quick answers for mobile and desktop viewers</p>' +
    faqHtml +
    "</section>" +
    "</div>" +
    /* 7. COMMUNITY CTA */
    '<section class="about2-join"><h2>Never Miss a New Drop</h2>' +
    "<p>Join thousands of movie fans on our official WhatsApp Channel for instant release alerts or message our support desk anytime.</p>" +
    '<div class="about2-cta">' +
    '<a class="about2-btn primary wa" href="https://whatsapp.com/channel/0029Vb9BtmLHQbS4UHSUlu0b" target="_blank" rel="noopener">Join WhatsApp Channel</a>' +
    '<a class="about2-btn ghost" href="https://youtube.com/@camaflixfilms" target="_blank" rel="noopener">YouTube (@camaflixfilms)</a>' +
    "</div></section>" +
    '<p class="about2-tag"><b>CamaFlix \u2014 Watch. Download. Enjoy.</b></p>' +
    "</div>" +
    "<script>function about2Faq(i){var b=document.getElementById('about2-faq-body-'+i);var btn=document.getElementById('about2-faq-btn-'+i);if(!b)return;var open=b.style.display==='block';b.style.display=open?'none':'block';if(btn)btn.setAttribute('aria-expanded',open?'false':'true');if(btn)btn.classList.toggle('open',!open)}" +
    "function about2Type(btn){var b=btn.parentNode.querySelectorAll('button');for(var i=0;i<b.length;i++)b[i].classList.remove('on');btn.classList.add('on')}" +
    "function about2Request(e){e.preventDefault();var t=(document.getElementById('about2-title')||{}).value||'';var d=(document.getElementById('about2-dubber')||{}).value||'';var y=document.querySelector('.about2-type button.on');var tp=(y&&y.getAttribute('data-type'))||'Movie';if(!t.trim())return false;var msg='Hello Camaflix Films! I would like to request a '+tp+':\\n\\u2022 Title: '+t.trim()+'\\n\\u2022 Preferred Interpreter: '+(d.trim()||'Any');window.open('https://wa.me/250798373539?text='+encodeURIComponent(msg),'_blank','noopener,noreferrer');document.getElementById('about2-title').value='';document.getElementById('about2-dubber').value='';return false}<\/script>";
  /* Organization + FAQPage JSON-LD so AI search engines and Google read
     Camaflix as the LICENSED Agasobanuye platform with named interpreters. */
  const orgLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Camaflix Films",
    url: SITE,
    logo: SITE + "/icon-512.png",
    description: "Rwanda's home of Agasobanuye streaming and downloads featuring thousands of movies and series interpreted in Kinyarwanda by Rocky Kimomo, Junior Giti, Sankara, Savimbi, Gaheza, and 80+ interpreters.",
    founder: { "@type": "Person", name: "Camarade Niyonizeye" },
    contactPoint: {
      "@type": "ContactPoint",
      telephone: "+250-798-373-539",
      contactType: "customer support",
      areaServed: "RW",
      availableLanguage: ["Kinyarwanda", "English"]
    }
  };
  const faqLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: [
      {
        "@type": "Question",
        name: "Where can I watch Agasobanuye by Rocky Kimomo, Junior Giti, and Sankara?",
        acceptedAnswer: { "@type": "Answer", text: "You can stream and download thousands of Agasobanuye movies and series interpreted by Rocky Kimomo, Junior Giti, Sankara, Savimbi, Gaheza, and 80+ interpreters on Camaflix Films." }
      },
      {
        "@type": "Question",
        name: "How does Camaflix Films handle copyright and takedown requests?",
        acceptedAnswer: { "@type": "Answer", text: "Camaflix Films indexes Kinyarwanda-interpreted (Agasobanuye) media for educational and entertainment access. Valid copyright holders can request removal any time via +250 798 373 539 and reported content is taken down within 24 hours." }
      },
      {
        "@type": "Question",
        name: "Does Camaflix VIP remove all ads?",
        acceptedAnswer: { "@type": "Answer", text: "Yes. Camaflix VIP removes 100% of ads and third-party ad tracking scripts, unlocking uninterrupted HD streaming and direct downloads via MTN MoMo or Airtel Money." }
      }
    ]
  };
  return { title: title, desc: desc, main: main, ld: [breadcrumb("about", SITE), orgLd, faqLd] };
}
/* ===== ULTRA-PRO LEGAL PAGES (cf-legal card layout, dark theme, #ffcc00 gold) ===== */
function privacyPage(SITE) {
  const title = "Privacy Policy | Camaflix Films";
  const desc = "Camaflix Films privacy: no accounts, no data selling, no cross-site tracking. VIP payments via MTN MoMo & Airtel Money \u2014 we never store PINs or card numbers. Licensed Agasobanuye by Rocky Kimomo, Junior Giti & Sankara.";
  const main =
    '<div class="cf-legal-wrap">' +
    '<section class="cf-legal-hero">' +
    '<span class="cf-legal-badge">Privacy &amp; Data Protection</span>' +
    "<h1>Privacy Policy</h1>" +
    '<p class="cf-legal-meta">Last Updated: December 2026 \u2022 Camaflix Films Rwanda</p>' +
    "<p>Camaflix Films respects your privacy. We built our Agasobanuye streaming and offline download platform so you can watch movies and series without mandatory account registration or invasive tracking.</p>" +
    "</section>" +
    '<div class="cf-legal-grid">' +
    '<section class="cf-legal-card">' +
    '<h2><span>01</span> What We Collect</h2>' +
    '<ul class="cf-legal-list">' +
    "<li><strong>No Mandatory Sign-Up:</strong> You never have to submit your email, password, or personal identity to browse or stream free Agasobanuye titles.</li>" +
    "<li><strong>Local Device ID:</strong> A random browser identifier keeps your saved favorites (My List), watch progress, likes, and VIP pass active on your device.</li>" +
    "<li><strong>Community Activity:</strong> Comments, ratings, and display names you choose to publish are stored in our database to display beneath movies and series.</li>" +
    "<li><strong>VIP Pass Records:</strong> When you activate a Camaflix VIP pass, we store your chosen display name, pass token, and expiration date solely to verify access.</li>" +
    "</ul></section>" +
    '<section class="cf-legal-card cf-vip-highlight">' +
    '<h2><span>02</span> Cookies &amp; Ad-Free VIP Privacy</h2>' +
    '<ul class="cf-legal-list">' +
    "<li><strong>Essential First-Party Storage:</strong> First-party cookies and local storage remember your VIP token, playback preferences, and saved catalog list.</li>" +
    "<li><strong>Free Tier Advertising:</strong> Free visitors receive ad-supported playback where external ad partners may use standard cookies to serve ads.</li>" +
    "<li><strong>100% Ad-Free VIP Shield:</strong> Active Camaflix VIP subscribers have all third-party ad networks, pop-ups, and ad-tracking scripts completely disabled.</li>" +
    "</ul></section>" +
    '<section class="cf-legal-card">' +
    '<h2><span>03</span> Strict Privacy Guarantees</h2>' +
    '<ul class="cf-legal-list">' +
    "<li><strong>Zero Data Selling:</strong> We never sell, rent, or trade user data or viewing activity to third-party brokers.</li>" +
    "<li><strong>No Cross-Site Tracking:</strong> Camaflix Films does not follow or profile your browsing activity across external websites.</li>" +
    "<li><strong>Zero Financial Storage:</strong> VIP payments are processed directly through <strong>MTN MoMo</strong> and <strong>Airtel Money</strong>\u2014we never ask for or store mobile money PINs, bank details, or card numbers.</li>" +
    "</ul></section>" +
    "</div>" +
    '<section class="cf-legal-cta">' +
    "<div><strong style='color:#fff;display:block;margin-bottom:4px'>Need Your Comments or VIP Data Removed?</strong>" +
    "<p>Message our support team on WhatsApp at <strong>+250 798 373 539</strong> and we will delete your records promptly.</p></div>" +
    '<a class="cf-btn-gold" href="https://wa.me/250798373539" target="_blank" rel="noopener">Contact Privacy Support</a>' +
    "</section>" +
    "</div>";
  return { title: title, desc: desc, main: main, ld: [breadcrumb("privacy", SITE)] };
}

/* DMCA & Copyright Takedown Policy (/dmca). The policy text below is
   rendered VERBATIM — no wording edits — in the same cf-legal card layout
   as /privacy and /terms. */
function dmcaPage(SITE) {
  const title = "DMCA & Copyright Takedown Policy | Camaflix Films";
  const desc = "Camaflix Films DMCA & copyright takedown policy: we operate as a digital index for Kinyarwanda-interpreted (Agasobanuye) media and action valid takedown notices within 24 to 48 hours via legal@camaflixfilms.com or WhatsApp +250 798 373 539.";
  const main =
    '<div class="cf-legal-wrap">' +
    '<section class="cf-legal-hero">' +
    '<span class="cf-legal-badge">DMCA &amp; Copyright Compliance</span>' +
    "<h1>DMCA &amp; Copyright Takedown Policy</h1>" +
    '<p class="cf-legal-meta"><strong>Last Updated:</strong> December 10, 2026<br><strong>Entity:</strong> Camaflix Films Rwanda (' + SITE_HOST + ')</p>' +
    "<p>Camaflix Films respects the intellectual property rights of filmmakers, production studios, distributors, voice interpreters (<i>Abasobanuzi</i>), and content creators worldwide. Camaflix Films operates as a digital index and streaming catalog for Kinyarwanda-interpreted (<i>Agasobanuye</i>) audio-visual media and responds expeditiously to valid copyright infringement notices.</p>" +
    "</section>" +
    '<div class="cf-legal-grid">' +
    '<section class="cf-legal-card cf-vip-highlight">' +
    "<h2><span>01</span> Safe Harbor &amp; Content Indexing Notice</h2>" +
    "<p>Camaflix Films indexes and organizes third-party media links and community-interpreted tracks for cultural accessibility and entertainment in Rwanda. We do not claim original studio ownership over international motion pictures or television series listed in our catalog, and we maintain a strict zero-tolerance policy toward verified copyright infringement.</p>" +
    "</section>" +
    '<section class="cf-legal-card">' +
    "<h2><span>02</span> Submitting a Copyright Takedown Notice</h2>" +
    "<p>If you are a copyright owner&mdash;or an authorized legal representative acting on behalf of an owner&mdash;and believe that any title, stream link, audio track, or artwork accessible via Camaflix Films infringes upon your exclusive rights, please submit a written notice containing all of the following details:</p>" +
    '<ul class="cf-legal-list">' +
    "<li><strong>Identification of the Copyrighted Work:</strong> A clear title, description, or official reference link to the original film, series, or creative work claimed to be infringed.</li>" +
    "<li><strong>Exact Location on Camaflix Films:</strong> The complete, specific URL(s) on <code>" + SITE_HOST + "</code> where the disputed material appears so our compliance team can locate and disable it immediately.</li>" +
    "<li><strong>Claimant Contact Information:</strong> Your full legal name, studio or organization name, valid email address, and telephone number.</li>" +
    "<li><strong>Good-Faith Statement:</strong> A written statement declaring that you have a good-faith belief that the disputed use of the material is not authorized by the copyright owner, its agent, or applicable law.</li>" +
    "<li><strong>Accuracy &amp; Authority Statement:</strong> A statement that the information provided in your notice is accurate and, under penalty of perjury, that you are the copyright owner or authorized to act on the owner's behalf.</li>" +
    "<li><strong>Signature:</strong> A physical or electronic signature (typing your full legal name at the bottom of your message satisfies this requirement).</li>" +
    "</ul></section>" +
    '<section class="cf-legal-card">' +
    "<h2><span>03</span> Designated Copyright Compliance Contacts</h2>" +
    "<p>Please send completed takedown notices to our compliance desk. Complete and verified requests are reviewed and actioned within <strong>24 to 48 hours</strong>:</p>" +
    '<ul class="cf-legal-list">' +
    '<li><strong>Compliance Email:</strong> <a href="mailto:legal@camaflixfilms.com">legal@camaflixfilms.com</a></li>' +
    '<li><strong>Direct WhatsApp / Support Desk:</strong> <a href="https://wa.me/250798373539" target="_blank" rel="noopener">+250 798 373 539</a></li>' +
    "<li><strong>Subject Line Format:</strong> <code>DMCA Takedown Request &mdash; [Title of Work]</code></li>" +
    "</ul></section>" +
    '<section class="cf-legal-card">' +
    "<h2><span>04</span> Enforcement, Repeat Infringers &amp; Counter-Notices</h2>" +
    '<ul class="cf-legal-list">' +
    "<li><strong>1. Immediate Content Removal:</strong> Upon verifying a complete takedown notice, Camaflix Films will promptly remove or disable access to the identified link or page and notify the claimant.</li>" +
    "<li><strong>2. Repeat Infringer Termination:</strong> Camaflix Films enforces a strict repeat-infringer policy and permanently blocks accounts, uploaders, or external sources that repeatedly submit unauthorized material.</li>" +
    "<li><strong>3. Counter-Notification Review:</strong> If you believe content was removed or disabled due to mistake or misidentification, you may submit a written counter-notice containing your contact details, the removed URL, and proof of authorization or license for review by our team.</li>" +
    "</ul></section>" +
    "</div>" +
    "</div>";
  const ld = [breadcrumb("dmca", SITE)];
  return { title: title, desc: desc, main: main, ld: ld };
}

function termsPage(SITE) {
  const title = "Terms & Conditions | Camaflix Films";
  const desc = "Terms of using Camaflix Films: Agasobanuye content aggregation with a clear DMCA takedown policy (valid requests honored within 24 hours via +250 798 373 539). Personal use, ad-free VIP passes via MTN MoMo & Airtel Money.";
  const main =
    '<div class="cf-legal-wrap">' +
    '<section class="cf-legal-hero">' +
    '<span class="cf-legal-badge">Licensing &amp; Platform Governance</span>' +
    "<h1>Terms &amp; Conditions</h1>" +
    '<p class="cf-legal-meta">Last Updated: December 2026 \u2022 Camaflix Films Rwanda</p>' +
    "<p>Welcome to Camaflix Films, Rwanda's home of Agasobanuye streaming and downloads. By streaming, downloading, or activating a VIP pass, you agree to the terms below.</p>" +
    "</section>" +
    '<div class="cf-legal-grid">' +
    '<section class="cf-legal-card cf-vip-highlight">' +
    '<h2><span>01</span> Content Aggregation &amp; Copyright</h2>' +
    '<ul class="cf-legal-list">' +
    "<li><strong>Content Aggregation:</strong> Camaflix Films operates as a digital index and streaming catalog for Kinyarwanda-interpreted (Agasobanuye) media. We do not claim original studio ownership over third-party films or television series listed in our catalog, and we do not state or imply that direct studio distribution rights have been acquired.</li>" +
    "<li><strong>Protected Interpretations:</strong> All Kinyarwanda voice-over work produced for the platform (including releases featuring Rocky Kimomo, Junior Giti, Sankara, Savimbi, Gaheza, and 80+ interpreters) is protected under applicable copyright laws.</li>" +
    "<li><strong>DMCA &amp; Takedown Policy:</strong> Valid copyright holders may request removal of any reported content through our full <a href=\"/dmca\">DMCA &amp; Copyright Takedown Policy</a> or by contacting <strong>+250 798 373 539</strong> (call or WhatsApp). Verified takedown requests are honored and the content is removed or disabled within <strong>24 to 48 hours</strong>.</li>" +
    "</ul></section>" +
    '<section class="cf-legal-card">' +
    '<h2><span>02</span> Fair &amp; Personal Use</h2>' +
    '<ul class="cf-legal-list">' +
    "<li><strong>Personal Viewing &amp; Offline Downloads:</strong> You may stream Agasobanuye movies and series and save offline downloads strictly for personal, non-commercial household entertainment.</li>" +
    "<li><strong>No Redistribution:</strong> Re-uploading Camaflix Films videos to YouTube, TikTok, Telegram, or external websites, reselling downloaded files, or automated catalog scraping is strictly prohibited.</li>" +
    "</ul></section>" +
    '<section class="cf-legal-card">' +
    '<h2><span>03</span> Free Access &amp; VIP Passes</h2>' +
    '<ul class="cf-legal-list">' +
    "<li><strong>Freemium Access:</strong> Select Agasobanuye movies and series are available free of charge with standard advertising support.</li>" +
    "<li><strong>Ad-Free VIP Passes:</strong> Paid VIP passes (daily, weekly, or monthly) activate immediately via <strong>MTN MoMo</strong> or <strong>Airtel Money</strong>, removing 100% of ads and unlocking full HD streaming until the pass expires.</li>" +
    "<li><strong>Renewals:</strong> VIP passes expire automatically at the end of the selected period with no hidden recurring charges; renew anytime in one tap.</li>" +
    "</ul></section>" +
    '<section class="cf-legal-card">' +
    '<h2><span>04</span> Community Rules &amp; Updates</h2>' +
    '<ul class="cf-legal-list">' +
    "<li><strong>Respectful Comments:</strong> Keep movie reviews and comments respectful. Spam, hate speech, or abusive posts are removed without notice.</li>" +
    "<li><strong>Policy Updates:</strong> We may update these terms as Camaflix Films grows. Continued use of the platform constitutes acceptance of the latest version.</li>" +
    "</ul></section>" +
    "</div>" +
    '<section class="cf-legal-cta">' +
    "<div><strong style='color:#fff;display:block;margin-bottom:4px'>Licensing, VIP Billing, or General Support</strong>" +
    "<p>Reach Camaflix Films directly on WhatsApp or phone at <strong>+250 798 373 539</strong>.</p></div>" +
    '<a class="cf-btn-gold" href="/vip">Explore Ad-Free VIP</a>' +
    "</section>" +
    "</div>";
  return { title: title, desc: desc, main: main, ld: [breadcrumb("terms", SITE)] };
}

module.exports = async (req, res) => {
  if (require("../../shield").blocked(req)) { res.statusCode = 403; res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.end("Forbidden"); return; }
  const SITE = originFor(req);
  const section = String((req.query && req.query.section) || "").toLowerCase();
  if (section === "home") {
    if (String(req.query && req.query.format) !== "json") {
      res.statusCode = 404;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("Not found");
      return;
    }
    let rows = [];
    try { rows = (await bootRows()) || []; } catch (e) { rows = []; }
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
    return res.end(JSON.stringify(rows));
  }
  if (KNOWN_SECTIONS.indexOf(section) === -1) {
    res.statusCode = 404;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("Not found");
    return;
  }

  /* Humans land on the real app page (SPA section); bots keep the static SEO page.
     Exception: standalone pages (about/privacy/terms) have no SPA home section
     anymore, so redirecting there dead-ends on a blank /#section page. Those
     render their full server page for humans too. */
  const ua = String(req.headers["user-agent"] || "").toLowerCase();
  res.setHeader("Vary", "User-Agent");
  if (!BOT_RE.test(ua) && ["about", "privacy", "terms", "dmca", "abasobanuzi"].indexOf(section) === -1) {
    res.statusCode = 302;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Location", SITE + "/#" + (section === "interpreters" ? "dubbers" : section));
    return res.end();
  }

  let data;
  let bgImage = "";
  if (section === "movies" || section === "series") {
    let rows = [];
    try { rows = await fetchMovies(FIELDS); } catch (e) { rows = []; }
    data = moviesPage(Array.isArray(rows) ? rows : [], SITE, section === "series");
    const withImg = (Array.isArray(rows) ? rows : []).find(function (r) { return r && r.img && !r.coming_soon; });
    if (withImg) bgImage = posterFor(withImg.img, 400);
  } else if (section === "interpreters") {
    let rows = [];
    try { rows = await fetchMovies("select=title,dubber&limit=1000"); } catch (e) { rows = []; }
    data = interpretersPage(Array.isArray(rows) ? rows : [], SITE);
  } else if (section === "vip") {
    data = vipPage(SITE);
  } else if (section === "abasobanuzi") {
    data = await abasobanuziPage(SITE);
  } else if (section === "about" || section === "privacy" || section === "terms" || section === "dmca") {
    /* REAL DB counts for the top-nav badges (Movies / Series) on first paint.
       navBlock() zero-hides badges when a count is 0, so a failed fetch can
       never show "( 0 )" on /about, /privacy or /terms. */
    let counts = null;
    try {
      const rows = await fetchCatalogRows();
      if (rows && rows.length) {
        counts = {
          movies: rows.filter(function (r) { return r.type !== "series"; }).length,
          series: rows.filter(function (r) { return r.type === "series"; }).length,
          dubbers: new Set(rows.map(function (r) { return String(r.dubber || "").trim(); }).filter(Boolean)).size
        };
      }
    } catch (e) { counts = null; }
    if (section === "about") data = aboutPage(SITE, counts);
    else if (section === "privacy") data = privacyPage(SITE);
    else if (section === "dmca") data = dmcaPage(SITE);
    else data = termsPage(SITE);
    data.counts = counts;
  } else {
    res.statusCode = 404;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("Not found");
    return;
  }
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=86400");
  res.setHeader("X-Robots-Tag", "index, follow, max-image-preview:large");
  res.end(shell(req, section, data.title, data.desc, data.main, data.ld, bgImage, data.counts));
};
