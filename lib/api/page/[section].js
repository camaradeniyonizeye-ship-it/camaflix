const { slugify } = require("../../slug");
const { fetchCatalogRows } = require("../../layout");

const SUPABASE_URL = "https://tawnugozqkjukpchjehd.supabase.co";
const SUPABASE_KEY = "sb_publishable_yVYvE080G-suCy5cmjFPkw_iWxaKrGD";
const CANONICAL_HOST = "https://camaflixfilms.vercel.app";
const FIELDS = 'select=title,img,"desc",dubber,genre,year,country,rating,type,created_at,coming_soon&limit=1000';

/* PostgREST caps a single request at 1000 rows; paginate until a short page. */
async function fetchMovies(qs) {
  let all = [];
  for (let off = 0; off < 20000; off += 1000) {
    const r = await fetch(SUPABASE_URL + "/rest/v1/movies?" + qs + "&offset=" + off, {
      headers: { apikey: SUPABASE_KEY, Authorization: "Bearer " + SUPABASE_KEY }
    });
    if (!r.ok) break;
    const rows = await r.json();
    if (!Array.isArray(rows) || !rows.length) break;
    all = all.concat(rows);
    if (rows.length < 1000) break;
  }
  return all;
}

/* OSHAKUR-STYLE FIRST PAINT: oshakurfilms.com feels faster because the first
   screen's data comes from a CDN edge instead of a client-side database wait.
   This endpoint (/boot-catalog, edge-cached) hands the SPA the newest catalog
   rows in ONE request; the SPA paints the grid and hero from it instantly and
   then still fetches the full catalog in the background exactly as before.
   No new serverless function. BOOT_FIELDS must mirror app/01-data.js
   CATALOG_FIELDS (minus episodes) so boot rows have exactly the SPA's shape. */
const BOOT_FIELDS = 'id,title,type,year,genre,genres,country,countries,dubber,rating,views,img,desc,watchUrl,downloadUrl,downloadOverride,telegramUrl,trailer,coming_soon,created_at,vip_url';
const BOOT_LIMIT = 250;
let _bootRows = null;
let _bootAt = 0;
async function bootRows() {
  if (_bootRows && Date.now() - _bootAt < 30000) return _bootRows;
  try {
    const r = await fetch(SUPABASE_URL + "/rest/v1/movies?select=" + BOOT_FIELDS + "&order=id.desc&limit=" + BOOT_LIMIT, {
      headers: { apikey: SUPABASE_KEY, Authorization: "Bearer " + SUPABASE_KEY }
    });
    if (r.ok) {
      const rows = await r.json();
      if (Array.isArray(rows) && rows.length) { _bootRows = rows; _bootAt = Date.now(); }
    }
  } catch (e) {}
  return _bootRows;
}

const KNOWN_SECTIONS = ["movies", "series", "interpreters", "vip", "about", "privacy", "terms"];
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

function shell(req, section, title, desc, mainHtml, ldArray) {
  const SITE = originFor(req);
  const url = SITE + "/" + (section === "movies" ? "movies" : section);
  const ld = (ldArray || []).map(o =>
    '<script type="application/ld+json">' + JSON.stringify(o).split("<").join("\\u003c") + "</script>"
  ).join("\n");
  const nav =
    '<nav class="topnav">' +
    '<a href="/">Home</a>' +
    '<a href="/movies">Filime</a>' +
    '<a href="/series">Series</a>' +
    '<a href="/abasobanuzi">Abasobanuzi</a>' +
    '<a href="/vip">VIP</a>' +
    "</nav>";
  const footer =
    '<footer>' +
    '<p><b>CamaFlix &mdash; Watch. Download. Enjoy.</b></p>' +
    '<p>' +
    '<a href="/">Home</a> &middot; ' +
    '<a href="/movies">Filime</a> &middot; ' +
    '<a href="/series">Series</a> &middot; ' +
    '<a href="/abasobanuzi">Abasobanuzi</a> &middot; ' +
    '<a href="/vip">VIP</a> &middot; ' +
    '<a href="/about">About</a> &middot; ' +
    '<a href="/privacy">Privacy</a> &middot; ' +
    '<a href="/terms">Terms</a>' +
    "</p>" +
    '<p><a href="https://whatsapp.com/channel/0029Vb9BtmLHQbS4UHSUlu0b" rel="noopener">WhatsApp Channel</a> &middot; ' +
    '<a href="https://wa.me/250798373539" rel="noopener">WhatsApp +250 798 373 539</a></p>' +
    '<p>&copy; 2026 Camaflix Films</p>' +
    "</footer>";
  return '<!DOCTYPE html>\n<html lang="rw">\n<head>\n' +
    '<meta charset="UTF-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<title>' + esc(title) + '</title>\n' +
    '<meta name="description" content="' + esc(desc.slice(0, 300)) + '">\n' +
    '<meta name="robots" content="index, follow">\n' +
    '<link rel="canonical" href="' + esc(url) + '">\n' +
    '<link rel="icon" href="/icon-512.png">\n' +
    '<meta property="og:type" content="website">\n' +
    '<meta property="og:title" content="' + esc(title) + '">\n' +
    '<meta property="og:description" content="' + esc(desc.slice(0, 300)) + '">\n' +
    '<meta property="og:url" content="' + esc(url) + '">\n' +
    '<meta property="og:image" content="' + esc(SITE + "/icon-512.png") + '">\n' +
    '<meta name="twitter:card" content="summary">\n' +
    '<meta name="twitter:title" content="' + esc(title) + '">\n' +
    '<meta name="twitter:description" content="' + esc(desc.slice(0, 300)) + '">\n' +
    '<style>' +
    'body{background:#0a0a0a;color:#fff;font-family:system-ui,Arial,sans-serif;margin:0;padding:0 16px 40px}' +
    'header{padding:18px 0 4px}header a.brand{color:#FACC15;font-size:22px;font-weight:900;text-decoration:none}' +
    '.topnav{display:flex;flex-wrap:wrap;gap:14px;padding:8px 0 14px;border-bottom:1px solid #222}' +
    '.topnav a{color:#eee;text-decoration:none;font-weight:700;font-size:14px}' +
    'h1{font-size:26px;margin:20px 0 4px}h2{font-size:18px;margin:22px 0 8px;color:#FACC15}' +
    'p{color:#bbb;line-height:1.6;max-width:760px}' +
    'a.btn{display:inline-block;background:#FACC15;color:#000;font-weight:900;padding:12px 20px;border-radius:12px;text-decoration:none;margin:14px 0}' +
    '.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:16px;margin-top:16px}' +
    '.mcard{color:#fff;text-decoration:none;background:#141414;border-radius:12px;overflow:hidden;display:block}' +
    '.mcard img{width:100%;aspect-ratio:2/3;object-fit:cover;display:block;background:#1c1c1c}' +
    '.mcard h3{font-size:14px;margin:8px 10px 2px}.mcard p{font-size:12px;margin:0 10px 4px;color:#999}' +
    '.mcard .dub{display:block;color:#FACC15;font-size:12px;font-weight:800;margin:0 10px 10px}' +
    '.dub-block{margin:14px 0;padding:12px;background:#111;border-radius:12px}' +
    '.chip{display:inline-block;background:#1c1c1c;color:#eee;border-radius:20px;padding:6px 12px;font-size:13px;text-decoration:none;margin:4px 6px 4px 0}' +
    'footer{border-top:1px solid #222;margin-top:30px;padding-top:14px;color:#777;font-size:13px}' +
    'footer a{color:#FACC15;text-decoration:none;margin:0 6px}' +
    "</style>\n" +
    ld + "\n" +
    "</head>\n<body>\n" +
    '<header><a class="brand" href="/">&#127916; Camaflix Films</a>' + nav + "</header>\n" +
    mainHtml + "\n" +
    footer + "\n" +
    "</body>\n</html>";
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
      name: m.title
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
  const title = "Abasobanuzi bose | Agasobanuye mu Kinyarwanda | Camaflix Films";
  const desc = "Abasobanuzi bose ba Camaflix Films — filime zose nidini nyinshi yasobanuwe na " + names.slice(0, 5).join(", ") + " n'abandi. Reba kubuntu.";
  const blocks = names.map(d => {
    const ms = groups[d];
    const chips = ms.slice(0, 40).map(m => {
      const slug = slugify(m.title);
      return slug ? '<a class="chip" href="/m/' + esc(slug) + '">' + esc(m.title) + "</a>" : "";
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
  const desc = "Gura VIP kuri Camaflix Films: Daily 500 RWF, Weekly 1,500 RWF, Monthly 2,000 RWF — HD, nta matangazo, download. MTN MoMo to 1599372 (Camarade) — USSD *182*8*1*1599372#.";
  const main =
    "<h1>&#128081; Upgrade to CamaFlix VIP</h1>" +
    "<p>Stream in HD, zero ads, and request new Kinyarwanda interpreted content via MTN MoMo to <b>Camarade (1599372)</b>, USSD *182*8*1*1599372#.</p>" +
    "<h2>&#128081; Daily VIP Pass &mdash; 500 RWF</h2><p>24 Hours &bull; HD &bull; No Ads</p>" +
    "<h2>&#128081; Weekly VIP Pass &mdash; 1,500 RWF</h2><p>7 Days &bull; HD &bull; Direct Downloads</p>" +
    "<h2>&#128081; Monthly VIP Pass &mdash; 2,000 RWF</h2><p>30 Days &bull; HD &bull; Movie Requests</p>" +
    "<p>&#128273; Enter the VIP token Camarade sent you on WhatsApp inside the app. It starts counting the moment you activate it and auto-expires when the pass ends.</p>" +
    '<a class="btn" href="/#vip">&#128179; ACTIVATE VIP kuri app</a>';
  const ld = [{
    "@context": "https://schema.org",
    "@type": "OfferCatalog",
    name: "CamaFlix VIP Passes",
    itemListElement: [
      { "@type": "Offer", name: "Daily VIP Pass", price: "500", priceCurrency: "RWF" },
      { "@type": "Offer", name: "Weekly VIP Pass", price: "1500", priceCurrency: "RWF" },
      { "@type": "Offer", name: "Monthly VIP Pass", price: "2000", priceCurrency: "RWF" }
    ]
  }, breadcrumb("vip", SITE)];
  return { title: title, desc: desc, main: main, ld: ld };
}

function aboutPage(SITE, counts) {
  const title = "About Us | Camaflix Films";
  const desc = "Camaflix Films is Rwanda's home of entertainment — movies and series interpreted in Kinyarwanda, updated daily, free to watch and download.";
  const main =
    '<small style="color:#ff2d2d;letter-spacing:2px;font-weight:800">ABOUT US</small>' +
    "<h1>ABOUT US - CamaFlix</h1>" +
    "<p><b>Welcome to CamaFlix</b></p>" +
    "<p>CamaFlix is Rwanda's #1 Home of Entertainment! Your movies, your series, your language, your vibe - all in one place.</p>" +
    "<p>We started CamaFlix with one simple dream: Every Rwandan should watch the best movies in the world, in Kinyarwanda, without stress, without expensive subscriptions.</p>" +
    "<p>And today, that dream is REAL!</p>" +
    "<h2>WHAT WE DO</h2>" +
    "<p><b>MOVIES</b> - Hollywood, Bollywood, Nollywood, Indian, Korean, Action, Horror, Comedy, Drama...</p>" +
    "<p><b>SERIES</b> - Complete seasons, all episodes, no waiting!</p>" +
    "<p><b>KINYARWANDA INTERPRETATION</b> - By the BEST voices you love:</p>" +
    "<p style=\"padding-left:15px\">• Rocky Kimomo<br>• Junior Giti<br>• Sankara Da Premier<br>• Savimbi<br>• Gaheza Simba<br>• And many more...</p>" +
    "<p><b>DOWNLOAD &amp; WATCH OFFLINE</b> - No internet? No problem!</p>" +
    "<p><b>WATCH ANYWHERE</b> - On your phone, tablet, or TV.</p>" +
    "<p><b>AFFORDABLE</b> - Made for everyone.</p>" +
    "<h2>WHY CAMAFLIX?</h2>" +
    "<p>We love movies like you do.</p>" +
    "<p>We are 100% Rwandan.</p>" +
    "<p>We interpret in a way you UNDERSTAND and ENJOY.</p>" +
    "<p>We update EVERY DAY with new movies and series.</p>" +
    "<p>We listen to YOU - request a movie, we bring it!</p>" +
    '<div class="about-stats">' +
    '<div class="about-stat-box"><b>' + esc(String((counts && counts.movies) || "")) + ' movies</b><p>Interpreted in Kinyarwanda, with more added daily.</p></div>' +
    '<div class="about-stat-box"><b>' + esc(String((counts && counts.series) || "")) + ' series</b><p>New episodes added frequently.</p></div>' +
    '<div class="about-stat-box"><b>' + esc(String((counts && counts.dubbers) || "")) + ' interpreters</b><p>Each interpreter has their own movies page.</p></div>' +
    "</div>" +
    "<h2>OUR MISSION</h2>" +
    "<p>To make entertainment EASY, FUN, and ACCESSIBLE for every Rwandan, in Kinyarwanda, with love.</p>" +
    "<h2>OUR VISION</h2>" +
    "<p>To become Africa's biggest entertainment platform - made in Rwanda, for the world.</p>" +
    "<h2>JOIN THE FAMILY</h2>" +
    "<p>Follow us, share CamaFlix to your friends, and let's grow together! One family. One platform. Endless entertainment.</p>" +
    "<p><b>CamaFlix - Watch. Download. Enjoy.</b></p>" +
    "<h2>Contact Us</h2>" +
    '<p>Have questions, feedback, or a movie you want us to add? Contact us via <a href="https://wa.me/250798373539" target="_blank" rel="noopener">WhatsApp +250 798 373 539</a> (Camarade), or <a href="/vip">VIP page</a>.</p>' +
    '<p>Follow our <a href="https://whatsapp.com/channel/0029Vb9BtmLHQbS4UHSUlu0b" target="_blank" rel="noopener">WhatsApp Channel</a> to get new movies as soon as they drop on the platform.</p>' +
    '<p><a class="btn" href="/">&#9654; Watch on Camaflix Films</a></p>';
  return { title: title, desc: desc, main: main, ld: [breadcrumb("about", SITE)] };
}

function privacyPage() {
  const title = "Privacy Policy | Camaflix Films";
  const desc = "Camaflix Films respects your privacy — what we store and why: no accounts, device ID only, comments you post, VIP tokens.";
  const main =
    "<h1>PRIVACY POLICY</h1><p><b>Last updated: 2026</b></p>" +
    "<p>Camaflix Films respects your privacy. This policy explains what we store and why.</p>" +
    "<h2>WHAT WE COLLECT</h2>" +
    "<p>&bull; <b>No accounts, no personal sign-up.</b> You never give us your name, email or password to watch.</p>" +
    "<p>&bull; <b>Device ID</b> &mdash; a random code stored in your browser so we can remember your likes, ratings, comments name and VIP status on your device.</p>" +
    "<p>&bull; <b>Content you post</b> &mdash; comments, likes and ratings you choose to publish are stored in our cloud database so everyone can see them.</p>" +
    "<p>&bull; <b>VIP subscriptions</b> &mdash; if you subscribe, the name you gave us, your token and expiry date are stored to manage your access.</p>" +
    "<h2>WHAT WE DON'T DO</h2>" +
    "<p>&bull; We do not sell or share your data with anyone.</p>" +
    "<p>&bull; We do not track you across other websites.</p>" +
    "<p>&bull; We do not ask for payment details &mdash; VIP payments are made via MTN MoMo directly.</p>" +
    "<h2>REMOVE MY DATA</h2>" +
    "<p>Want your comments or data removed? Message us on WhatsApp +250 798 373 539 and we will delete them as soon as possible.</p>";
  return { title: title, desc: desc, main: main, ld: [breadcrumb("privacy", null)] };
}

function termsPage() {
  const title = "Terms & Conditions | Camaflix Films";
  const desc = "Terms of using Camaflix Films: content is hosted by third parties, personal use only, VIP passes expire automatically.";
  const main =
    "<h1>TERMS &amp; CONDITIONS</h1><p><b>Last updated: 2026</b></p>" +
    "<p>By using Camaflix Films you agree to these simple terms.</p>" +
    "<h2>1. CONTENT</h2><p>All movies and series on Camaflix Films are hosted by third-party servers, not by us. We provide Kinyarwanda interpretation and convenient access only. If you own content listed here and want it removed, contact us on WhatsApp +250 798 373 539 and we will remove it quickly.</p>" +
    "<h2>2. FAIR USE</h2><p>Enjoy unlimited watching and downloading for personal use only. Don't re-upload, resell or automate access to Camaflix Films.</p>" +
    "<h2>3. VIP PASSES</h2><p>VIP passes are activated by token and expire automatically at the end of the paid period. Payments via MTN MoMo are final; a pass can be renewed any time.</p>" +
    "<h2>4. COMMENTS</h2><p>Be respectful. Comments that are abusive, illegal or spam can be removed without notice.</p>" +
    "<h2>5. CHANGES</h2><p>We may update these terms at any time. Continued use of the site means you accept the current version.</p>";
  return { title: title, desc: desc, main: main, ld: [breadcrumb("terms", null)] };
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
    res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=600");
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
  if (!BOT_RE.test(ua) && ["about", "privacy", "terms"].indexOf(section) === -1) {
    res.statusCode = 302;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Location", SITE + "/#" + (section === "interpreters" ? "dubbers" : section));
    return res.end();
  }

  let data;
  if (section === "movies" || section === "series") {
    let rows = [];
    try { rows = await fetchMovies(FIELDS); } catch (e) { rows = []; }
    data = moviesPage(Array.isArray(rows) ? rows : [], SITE, section === "series");
  } else if (section === "interpreters") {
    let rows = [];
    try { rows = await fetchMovies("select=title,dubber&limit=1000"); } catch (e) { rows = []; }
    data = interpretersPage(Array.isArray(rows) ? rows : [], SITE);
  } else if (section === "vip") {
    data = vipPage(SITE);
  } else if (section === "about") {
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
    data = aboutPage(SITE, counts);
  } else if (section === "privacy") {
    data = privacyPage();
  } else if (section === "terms") {
    data = termsPage();
  } else {
    res.statusCode = 404;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("Not found");
    return;
  }
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=600");
  res.setHeader("X-Robots-Tag", "index, follow, max-image-preview:large");
  res.end(shell(req, section, data.title, data.desc, data.main, data.ld));
};
