const { slugify } = require("../../slug");
const { fetchCatalogRows, renderPage, fetchDubbers, dubberImgFor, posterFor, toTitleCase } = require("../../layout");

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

const KNOWN_SECTIONS = ["movies", "series", "interpreters", "abasobanuzi", "vip", "about", "privacy", "terms"];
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
   /about, /privacy and /terms look like a completely different site. */
function shell(req, section, title, desc, mainHtml, ldArray, bgImage) {
  const SITE = originFor(req);
  const url = SITE + "/" + (section === "movies" ? "movies" : section);
  return renderPage({
    title: title,
    description: desc,
    url: url,
    active: section === "abasobanuzi" ? "dubbers" : section,
    jsonLd: ldArray || [],
    body: '<div class="page active">' + mainHtml + "</div>",
    bgImage: bgImage || ""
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

/* Real interpreters index: one card per dubber in the dubbers table, with
   live title counts from the catalog, linking to /umusobanuzi/<slug>. */
async function abasobanuziPage(SITE) {
  const title = "Abasobanuzi \u2014 Interpreters & Voice Artists | Camaflix Films";
  const desc = "Meet the interpreters behind Camaflix Films \u2014 Rocky Kimomo, Junior Giti, Sankara, Savimbi, Gaheza Simba and more. Browse every title by your favorite voice.";
  let dubbers = [];
  try { dubbers = (await fetchDubbers()) || []; } catch (e) { dubbers = []; }
  let rows = [];
  try { rows = await fetchCatalogRows(); } catch (e) { rows = []; }
  const counts = {};
  for (const r of rows) {
    const d = String((r && r.dubber) || "").trim();
    if (d) counts[d.toLowerCase()] = (counts[d.toLowerCase()] || 0) + 1;
  }
  const cards = (dubbers || []).map(function (d) {
    const name = String((d && d.name) || "").trim();
    if (!name) return "";
    const img = dubberImgFor(d, 300) || "/icon-192.png";
    const n = counts[name.toLowerCase()] || 0;
    return '<a class="dub-strip-item" href="/umusobanuzi/' + esc(slugify(name)) + '">' +
      '<img src="' + esc(img) + '" alt="' + esc(name) + '" width="104" height="104" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=\'/icon-192.png\'">' +
      "<b>" + esc(toTitleCase(name)) + "</b>" +
      (n ? "<small>" + n + (n === 1 ? " title" : " titles") + "</small>" : "") +
      "</a>";
  }).filter(Boolean).join("");
  const names = (dubbers || []).map(function (d) { return String((d && d.name) || "").trim(); }).filter(Boolean);
  const main =
    '<div class="section"><h1>Abasobanuzi \u2014 Interpreters &amp; Voice Artists</h1></div>' +
    '<p style="color:#999;padding:0 30px">' + esc(names.length) + " interpreters bring Camaflix Films to life in Kinyarwanda. Tap a voice to see all their movies and series.</p>" +
    '<div style="display:flex;flex-wrap:wrap;gap:22px;padding:18px 30px 30px">' + (cards || '<p style="color:#999">Interpreters are being loaded \u2014 please refresh in a moment.</p>') + "</div>" +
    '<p style="padding:0 30px"><a class="btn" href="/">&#9654; Browse the full catalog</a></p>';
  const ld = [{
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Abasobanuzi",
    numberOfItems: names.length,
    itemListElement: names.slice(0, 200).map(function (d, i) {
      return { "@type": "ListItem", position: i + 1, item: { "@type": "Person", name: toTitleCase(d), jobTitle: "Umusobanuzi (voice-over interpreter)", url: SITE + "/umusobanuzi/" + slugify(d) } };
    })
  }, breadcrumb("abasobanuzi", SITE)];
  return { title: title, desc: desc, main: main, ld: ld };
}

function aboutPage(SITE, counts) {
  const title = "About Us | Camaflix Films";
  const desc = "Camaflix Films is Rwanda's home of entertainment \u2014 movies and series interpreted in Kinyarwanda, updated daily, free to watch and download.";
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
  if (!BOT_RE.test(ua) && ["about", "privacy", "terms", "abasobanuzi"].indexOf(section) === -1) {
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
  res.end(shell(req, section, data.title, data.desc, data.main, data.ld, bgImage));
};
