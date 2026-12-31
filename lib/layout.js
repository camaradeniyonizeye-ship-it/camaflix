const { slugify, multiDubberSetFor, watchSlugFor } = require("./slug");
const { fetchCatalogDual, fetchTableAll } = require("./catalog-tables");
const { ADNET_HEAD, ADNET_BANNER } = require("./adnet");
const { ic } = require("./icons");
const { groupCatalogRows, normalizeRows, parseTitle } = require("./catalog-normalize");

const SITE = (String(process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "")) || "https://watch.camaflixfilms.workers.dev";

const TRAILERS_SITE = (String(process.env.NEXT_PUBLIC_TRAILERS_SITE_URL || "").trim().replace(/\/+$/, "")) || "https://camaflix-trailers.camaflixfilms.workers.dev";

/* Cloudflare download worker base: locked in-code default so edge download
   links work even when NEXT_PUBLIC_DOWNLOAD_WORKER_URL was never set on the
   Workers deployment. Injected into every page head as window.CF_DL_WORKER and
   preconnected so TLS is already warm when a download is tapped. */
const DL_WORKER_BASE = (String(process.env.NEXT_PUBLIC_DOWNLOAD_WORKER_URL || "").trim().replace(/\/+$/, "")) || "https://mp4-proxy.camaflixfilms.workers.dev";
/* Fast keys first: NEXT_PUBLIC_* is inlined for server and client; the
   plain SUPABASE_* names remain as a fallback for existing environments. */
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || "";

const DUBBER_ALIAS_GROUPS = [
  { canonical: "Remmy Debande", aliases: ["Remy", "Remmy", "Remmy Debande", "Remy Debande"] },
  { canonical: "Rocky Kimomo", aliases: ["Rocky", "Rock Kimomo", "Rocky Kimono", "Rocky Kimomo"] },
  { canonical: "Junior Giti", aliases: ["Junior", "Junior Giti"] },
  { canonical: "Sankara The Premier", aliases: ["Sankara", "Sankara The Premier"] },
  { canonical: "Siniya", aliases: ["Siniya", "Seniya", "Senior Siniya", "Siniya Kwifarashi", "Senior Kwifarashi", "Siniya Saga"] },
  { canonical: "Saga Mwiza", aliases: ["Saga", "Saga Mwiza"] },
  { canonical: "Dylan Kabaka", aliases: ["Dylan", "Dylan Kabaka"] },
  { canonical: "Didier", aliases: ["Di", "Didier"] },
  { canonical: "Mussa Savimbi", aliases: ["Savimbi", "Mussa Savimbi"] },
  { canonical: "B The Great", aliases: ["B The Great", "B.The Great"] }
];

function canonicalDubberName(name) {
  const raw = String(name || "").replace(/\s+/g, " ").trim();
  const k = raw.toLowerCase().replace(/[^a-z0-9]+/g, "");
  if (!k) return raw;
  for (const g of DUBBER_ALIAS_GROUPS) {
    if (g.aliases.some(a => a.toLowerCase().replace(/[^a-z0-9]+/g, "") === k)) return g.canonical;
  }
  return raw;
}

/* Site-wide top loading bar boot script, injected into every full HTML
document rendered here (direct-HTML responses such as the catch-all 404 and
   genre bot pages bypass the App Router root layout). The bar self-creates
   with inline critical styles, trickles while the document loads and completes
   exactly on the window load event (20s safety valve, bfcache aware). On App
   Router pages doc-page.js re-emits this script next to the root layout's
   own copy — the window.CFLoader guard makes the second run a no-op. */
const LOADER_BOOT = `(function(){try{if(window.CFLoader)return;var bar=document.getElementById('camaflix-top-loader');var cssBar='display:block;position:fixed;top:0;left:0;width:100%;height:3px;z-index:99999;pointer-events:none;background:rgba(255,255,255,.08)';var cssFill='height:100%;width:12%;background:linear-gradient(90deg,#e50914,#ff5a76);box-shadow:0 0 10px rgba(229,9,20,.85),0 0 3px rgba(255,90,118,.9);border-radius:0 2px 2px 0;';if(!bar){bar=document.createElement('div');bar.id='camaflix-top-loader';bar.style.cssText=cssBar;bar.innerHTML='<div class="camaflix-top-loader-fill"></div>';(document.body||document.documentElement).appendChild(bar);}var fill=bar.firstElementChild||bar.firstChild;if(!fill)return;fill.style.cssText=cssFill;var timer=null,finished=false,pos=12;function setWidth(w,ms){fill.style.transition='width '+ms+'ms cubic-bezier(.1,.7,.3,1)';fill.style.width=w+'%';}function trickle(){pos+=Math.max(0.5,(86-pos)*0.07);setWidth(pos.toFixed(1),240);if(pos<85){timer=setTimeout(trickle,240);}}function finish(){if(finished)return;finished=true;if(timer){clearTimeout(timer);timer=null;}setWidth(100,280);setTimeout(function(){fill.style.transition='opacity .45s ease';fill.style.opacity='0';},320);setTimeout(function(){bar.style.display='none';},850);}trickle();if(document.readyState==='complete'){finish();}else{window.addEventListener('load',finish);setTimeout(function(){if(!finished)finish();},20000);}window.addEventListener('pageshow',function(e){if(e.persisted)finish();});window.CFLoader={start:function(autoDoneMs){finished=false;if(timer){clearTimeout(timer);timer=null;}bar.style.display='block';fill.style.opacity='1';pos=12;setWidth(12,0);trickle();setTimeout(function(){if(!finished)finish();},autoDoneMs>0?autoDoneMs:10000);},finish:finish};}catch(e){}})();`;

/* Frontend read-node rotation list (sticky per visitor session in 00-config.js).
   NEXT_PUBLIC_READ_NODES is a JSON array of PUBLISHABLE-key nodes only:
   [{"name":"movies-mirror-2","url":"https://...","key":"sb_publishable_...","schema":"lower","weight":1}]
   Service keys must NEVER go here — this is injected into the public page. */
function frontendReadNodes() {
  try {
    const raw = String(process.env.NEXT_PUBLIC_READ_NODES || "[]").trim();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(function (n) {
      return n && typeof n.url === "string" && typeof n.key === "string"
        && /^https:\/\//i.test(n.url) && /^sb_publishable_|^eyJ/.test(n.key);
    }).map(function (n) {
      return { name: String(n.name || "node"), url: n.url.replace(/\/+$/, ""), key: n.key, schema: n.schema === "lower" ? "lower" : "camel", weight: Math.max(1, Number(n.weight) || 1), primary: !!n.primary };
    });
  } catch (e) { return []; }
}

function esc(s) {
  return String(s == null ? "" : s)
    .split("&").join("&amp;").split("<").join("&lt;").split(">").join("&gt;")
    .split('"').join("&quot;").split("'").join("&#39;");
}

// "Auto word caps": capitalize each word except minor connectors (unless first/last).
// Shared with the client helper in app/00-config.js so server-rendered titles match.
const TITLE_MINOR_WORDS = ["of", "the", "and", "in", "to", "a", "an", "for", "on", "at", "by"];
function toTitleCase(str) {
  const words = String(str == null ? "" : str).replace(/\s+/g, " ").trim().split(" ");
  let prevEndsColon = false;
  return words.map(function (w, i) {
    const lower = w.toLowerCase();
    const first = i === 0 || prevEndsColon;
    prevEndsColon = /:\s*$/.test(w);
    if (!first && i !== words.length - 1 && TITLE_MINOR_WORDS.indexOf(lower) !== -1) return lower;
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  }).join(" ");
}

/* DISPLAY-ONLY title cleaner: some catalog rows carry the interpreter's name
   or a price/season tag inside the title ("Triada 2 - Junior", "Beast by
   Gaheza", "John Wick 4 Rocky 500 Frw", "The Continental 3 Final"). The
   dubber already has its own pill everywhere, so trim these suffixes for
   display. NEVER use for slugs/URLs: slugify keeps the raw title so existing
   links, sitemaps and SEO keep working. Permanent DB renames happen via the
   Owner Studio edit form. Shared with app/00-config.js (same lists). */
const DUBBER_TITLE_PHRASES = ["rocky kimomo", "junior giti", "dylan kabaka", "mussa savimbi", "vj tcr", "b the great", "lee creator", "b.man"];
const DUBBER_TITLE_WORDS = ["rocky", "kimomo", "junior", "giti", "siniya", "seniya", "gaheza", "savimbi", "mussa", "sankara", "yanga", "nkuba", "hakim", "kappo", "fazzo", "caleb", "mungeli", "dylan", "kabaka", "didier", "sikov", "skov", "tcr"];
const DUBBER_TITLE_BY_EXTRA = ["perfect", "pk", "kim", "senior", "bruce", "saga", "rock"];
const DUBBER_TITLE_ANY = DUBBER_TITLE_PHRASES.concat(DUBBER_TITLE_WORDS, DUBBER_TITLE_BY_EXTRA).join("|");
const DUBBER_TITLE_BARE = DUBBER_TITLE_PHRASES.concat(DUBBER_TITLE_WORDS).join("|");

function trimDubberFromTitle(raw) {
  let t = String(raw == null ? "" : raw).replace(/\s+/g, " ").trim();
  if (!t) return t;
  for (let i = 0; i < 5; i++) {
    const before = t;
    t = t.replace(new RegExp("\\s*[-\\u2013\\u2014:]*\\s*\\d{2,6}\\s*frw\\s*$", "i"), "");
    t = t.replace(new RegExp("\\s+by\\s+(" + DUBBER_TITLE_ANY + ")\\s*$", "i"), "");
    t = t.replace(new RegExp("\\s*[-\\u2013\\u2014:]\\s*(" + DUBBER_TITLE_BARE + ")\\s*$", "i"), "");
    t = t.replace(new RegExp("\\s+(" + DUBBER_TITLE_BARE + ")\\s*$", "i"), "");
    t = t.replace(/\s*[-\u2013\u2014]*\s*(\d+)\s*(?:final|finale)\s*$/i, " $1");
    t = t.replace(/\s+[-\u2013\u2014:]\s*$/, "").trim();
    if (t === before) break;
  }
  return t || String(raw == null ? "" : raw).trim();
}

/* SEASON / PART GROUPING (display-only): episode-numbered series rows
   ("Triada 2 - Junior" -> "Triada" + "Episode 2") and letter-part movie rows
   ("Mumbai Saga B" -> "Mumbai Saga" + "Part B") parent under their base
   title with a badge instead of posing as standalone titles. Conservative
   on purpose so real titles stay intact: the numeric marker must follow a
   separator (so "Blade Runner 2099" and "The 100" never match), the series
   base must contain a letter, and a bare part letter needs a 2+ word base
   (so "Plan B" and "Super 8" never match). Shared with app/00-config.js. */
function titleGroupOf(raw, type) {
  const t = trimDubberFromTitle(raw);
  const parsed = parseTitle(t, type);
  if (parsed.ambiguousLetter) return { base: t, badge: "" };
  if (parsed.matched && parsed.part != null) return { base: parsed.base, badge: "Part " + parsed.part };
  if (parsed.matched && parsed.season != null) return { base: parsed.base, badge: "Season " + parsed.season };
  const isSeries = String(type || "").toLowerCase() === "series";
  let m = t.match(/^(.+?)[\s\-\u2013\u2014:]+(\d{1,2})$/);
  if (isSeries && m && /[a-z]/i.test(m[1]) && !/^(?:the|a|an)$/i.test(m[1].trim())) {
    return { base: m[1].replace(/[\s\-\u2013\u2014:]+$/, ""), badge: "Episode " + parseInt(m[2], 10) };
  }
  m = t.match(/^(.+?)[\s\-\u2013\u2014:]+(?:part\s*)?([abcd])$/i);
  if (!isSeries && m && /[a-z]/i.test(m[1]) && m[1].trim().split(/\s+/).length >= 2) {
    return { base: m[1].replace(/[\s\-\u2013\u2014:]+$/, ""), badge: "Part " + m[2].toUpperCase() };
  }
  return { base: t, badge: "" };
}

/* Escaped "<base title> + badge" HTML for server-rendered card titles. */
function titleGroupHtml(m) {
  const g = titleGroupOf(m && m.title, m && m.type);
  return esc(toTitleCase(g.base)) + (g.badge ? ' <span class="cf-title-badge">' + esc(g.badge) + "</span>" : "");
}

// WhatsApp/Facebook link previews fetch og:image directly; raw Drive file URLs are HTML
// pages, so convert them to Drive's thumbnail endpoint (public raw image bytes).
// TMDB /original/ posters are multi-MB 4K; small server-rendered cards get /w500/.
function posterFor(img, size) {
  const tmdbOriginal = /(image\.tmdb\.org\/t\/p\/)original\//i;
  const sz = parseInt(size, 10) || 600;
  const u = String(img || "").trim();
  if (!u) return SITE + "/icon-512.png";
  if (u.indexOf("drive.google.com") !== -1 || u.indexOf("googleusercontent.com") !== -1 || /^[-\w]{20,}$/.test(u)) {
    const id = u.match(/[-\w]{20,}/);
    if (id) return "https://lh3.googleusercontent.com/d/" + id[0] + "=w" + sz;
  }
  if (sz <= 500 && tmdbOriginal.test(u)) return u.replace(tmdbOriginal, "$1w500/");
  if (u.indexOf("http") === 0) return u;
  return SITE + (u.charAt(0) === "/" ? u : "/" + u);
}

// Built-in photos for the top interpreters; the DB still holds a placeholder
// icon for most of them, so render these instead of the logo.
const DEFAULT_DUBBER_PHOTOS = {
  "rocky kimomo": "https://lh3.googleusercontent.com/d/1FaE8qdxkbUSJi7-1v6PQi3JT8diYbE5N=s800",
  "junior giti": "https://lh3.googleusercontent.com/d/1VeWnvHWG8fjwPeRv91hrRRKVCIYmfQkU=s800",
  "sankara": "https://lh3.googleusercontent.com/d/1dekvBZdEcAkJqJ6wKZ4J2KXBtw3kYnjk=s800",
  "gaheza": "https://lh3.googleusercontent.com/d/1-wQQmWdqUqxyqiBEIfeRvh3SG4xl1e28=s800",
  "savimbi": "https://lh3.googleusercontent.com/d/1AoBXF7MOGM7FjAx8N-AInzFGfDNJsIxL=s800"
};

function isPlaceholderImg(u) {
  const v = String(u || "").trim();
  return !v || v.indexOf("icon-192") !== -1 || v.indexOf("icon-512") !== -1;
}

function dubberImgFor(row, size) {
  const u = row && row.img ? String(row.img).trim() : "";
  if (isPlaceholderImg(u) && row && row.name) {
    const hit = DEFAULT_DUBBER_PHOTOS[canonicalDubberName(row.name).trim().toLowerCase()];
    if (hit) return posterFor(hit, size).replace(/^http:\/\//i, "https://");
  }
  return posterFor(u, size).replace(/^http:\/\//i, "https://");
}

/* Circular interpreter avatar: the dubbers-table profile photo when one
   exists, otherwise a dark-gradient circle with the interpreter's initials
   and a mic icon — never a movie poster or the site logo. */
function dubAvatarFor(name, imgUrl, cls) {
  const n = String(name || "").trim() || "CamaFlix";
  const u = String(imgUrl || "").trim();
  if (u && !isPlaceholderImg(u)) {
    return '<img class="dub-avatar ' + (cls || "") + '" src="' + esc(posterFor(u, 300)) + '" alt="' + esc(toTitleCase(n)) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer">';
  }
  const initials = n.split(/\s+/).slice(0, 2).map(function (w) { return (w[0] || "").toUpperCase(); }).join("") || "C";
  return '<span class="dub-avatar dub-avatar-fb ' + (cls || "") + '" role="img" aria-label="' + esc(toTitleCase(n)) + '">' +
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4"/></svg>' +
    "<i>" + esc(initials) + "</i></span>";
}

/* Icons mirror movies.html so the watch/interpreter pages carry the exact same
   header design as every other page. */
const NAV_IC = {
  movies: '<svg class="ic" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M7 4v16M17 4v16M2 9h5M2 15h5M17 9h5M17 15h5"/></svg>',
  series: '<svg class="ic" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><rect x="2" y="7" width="20" height="14" rx="2"/><polyline points="17 2 12 7 7 2"/></svg>',
  favorites: '<svg class="ic" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><path d="M12 21C7 16.5 2 13 2 8.5 2 5.4 4.4 3 7.5 3c1.8 0 3.4.9 4.5 2.3C13.1 3.9 14.7 3 16.5 3 19.6 3 22 5.4 22 8.5c0 4.5-5 8-10 12.5z" fill="currentColor" stroke="none"/></svg>',
  tournament: '<svg class="ic" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><path d="M8 21h8M12 17v4M7 4h10v6a5 5 0 0 1-10 0z"/><path d="M7 6H4a2 2 0 0 0 2 5M17 6h3a2 2 0 0 1-2 5"/></svg>',
  install: '<svg class="ic" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/></svg>'
};
const NAV_ITEMS = [
  { id: "home", href: "/", label: "Home" },
  { id: "movies", badge: "movieCountBadge", href: "/movies", label: "Movies", ic: NAV_IC.movies },
  { id: "series", badge: "seriesCountBadge", href: "/series", label: "Series", ic: NAV_IC.series },
  { id: "dubbers", href: "/abasobanuzi", label: "Abasobanuzi", ic: NAV_IC.mic },
  { id: "favorites", href: "/favorites", label: "My List", ic: NAV_IC.favorites },
  { id: "vip", href: "/vip", label: "VIP", ic: '<svg class="ic" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-1.5 11h-15z"/></svg>' }
];

/* SSR pages pass real DB counts so badges are correct in the first paint
   (the SPA still refreshes them client-side on every page). */
function navBlock(active, counts) {
  const C = counts || {};
  const items = NAV_ITEMS.map(function (n) {
    if (!n.badge) return n;
    const v = n.id === "movies" ? (C.movies || 0) : (C.series || 0);
    /* Zero-hide: never render "( 0 )" when a page has no counts yet. The SPA
       badge updater uses querySelectorAll so absent badges are a safe no-op,
       and it re-adds real counts client-side on every page. */
    if (!v) return n;
    return Object.assign({}, n, { label: n.label + ' (<span class="' + n.badge + '">' + v + "</span>)" });
  });
  const mHome = active === "home" ? ' class="active"' : "";
  const mMovies = active === "movies" ? ' class="active"' : "";
  const mSeries = active === "series" ? ' class="active"' : "";
  const mDubbers = active === "dubbers" ? ' class="active"' : "";
  const links = items.map(function (n) {
    const cls = n.id === active ? ' class="active"' : "";
    return '    <a id="nav-' + n.id + '" href="' + n.href + '"' + cls + ">" + (n.ic || "") + " " + n.label + "</a>";
  }).join("\n");
  return `<header>
  <div class="logo" onclick="handleLogoTap()">
    <img src="/icon-192.png" alt="CamaFlix Logo" onerror="this.onerror=null;this.src='/favicon.svg'">
    <b>Camaflix</b><span>Films</span>
  </div>
  <nav>
${links}
    <span class="more">
      <a>More &#9662;</a>
      <div class="dropdown">
        <div class="dropdown-inner">
          <a href="/">Home</a>
          <a href="/movies">All Movies</a>
          <a href="/abasobanuzi">Abasobanuzi</a>
          <a href="/about">About Us</a>
          <a href="/vip#vipDash">My VIP Dashboard</a>
          <a href="/vip#tournament">Referral Dashboard</a>
          <a href="/dmca">DMCA Policy</a>
          <a href="/privacy">Privacy Policy</a>
          <a href="/terms">Terms &amp; Conditions</a>
          <button type="button" onclick="window.CamaflixTV&amp;&amp;window.CamaflixTV.toggle()" style="background:none;border:0;color:inherit;font:inherit;padding:0;cursor:pointer;text-align:left;display:flex;align-items:center;gap:6px"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="7" width="20" height="14" rx="2"/><polyline points="17 2 12 7 7 2"/></svg> Smart TV Mode (Ad-Free)</button>
          <a id="navTournament" href="/vip#tournament" style="display:none">${NAV_IC.tournament} Tournament</a>
          <a href="https://whatsapp.com/channel/0029Vb9BtmLHQbS4UHSUlu0b" target="_blank"><img src="/whatsapp-icon.png" alt="WhatsApp" class="wa-icon"> WhatsApp Channel</a>
          <button type="button" id="installBtn" onclick="promptInstall()" style="display:none;background:none;border:0;color:inherit;font:inherit;padding:0;cursor:pointer;text-align:left">${NAV_IC.install} Install App</button>
        </div>
      </div>
    </span>
  </nav>
  <div class="top-right">
    <button type="button" class="bell-btn" id="notifBellBtn" onclick="toggleNotifBell(event)" title="Notifications" aria-label="Notifications">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2zm6-6v-5c0-3.07-1.63-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.64 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z"/></svg>
      <span class="bell-badge" id="bellBadge" style="display:none">0</span>
    </button>
    <div id="notifBellPanel" class="notif-bell-panel" style="display:none"></div>
    <button class="menu-btn" id="genreMenuBtn" onclick="toggleGenreMenu(event)" title="Browse by genre"><svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button>
    <button class="search-btn" onclick="toggleSearchBar()" title="Search movies or interpreters"><svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg></button>
    <a class="vip" href="/vip"><svg class="ic" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-1.5 11h-15z"/></svg> Buy VIP</a>
  </div>
</header>

<div id="genreMenu" class="genre-menu">
  <div class="gm-links">
    <button type="button" onclick="toggleSearchBar()" aria-label="Search">
      <svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
      Search
    </button>
    <button type="button" onclick="toggleNotifBell(event)" aria-label="Notifications">
      <svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 22c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2zm6-6v-5c0-3.07-1.63-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.64 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z"/></svg>
      Notifications
    </button>
    <a href="/vip">
      <svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-1.5 11h-15z"/></svg>
      Buy VIP
    </a>
    <button type="button" class="js-install" style="display:none" onclick="promptInstall()" aria-label="Install App">
      <svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/></svg>
      Install App
    </button>
    <a href="/about">
      <svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.09 9a3.03 3.03 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/></svg>
      About Us
    </a>
    <a href="/dmca">
      <svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6z"/><path d="M9.5 12l2 2 3.5-4"/></svg>
      DMCA Policy
    </a>
    <a href="/privacy">
      <svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>
      Privacy Policy
    </a>
    <a href="/terms">
      <svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h9l4 4v14H6z"/><path d="M9 11h6M9 15h6"/></svg>
      Terms &amp; Conditions
    </a>
    <a href="https://whatsapp.com/channel/0029Vb9BtmLHQbS4UHSUlu0b" target="_blank" rel="noopener">
      <svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
      WhatsApp Channel
    </a>
  </div>
  <h3>${ic("masks", 18)} Genres</h3>
  <button class="genre-menu-close" aria-label="Close genres menu" onclick="toggleGenreMenu()">\u2715</button>
  <div class="gchip-strip gchipStrip"></div>
</div>

<div id="searchOverlay" class="search-overlay" style="display:none" onclick="if(event.target===this)toggleSearchBar()">
  <div class="search-panel">
    <div class="search-row">
      <input id="globalSearch" placeholder="Search movies, series or interpreters..." oninput="onSearchInput()" autocomplete="off">
      <button class="ghost" onclick="toggleSearchBar()">\u2715 Close</button>
    </div>
    <div class="search-results" id="searchResults"></div>
  </div>
</div>

<div id="installBanner" class="install-banner" style="display:none">
  <div class="ib-icon">${ic("download", 18)}</div>
  <div class="ib-text">
    <b>Install the Camaflix Films app</b>
    <small>Full screen, faster, and always one tap away.</small>
    <small id="ibIosHint" style="display:none">On iPhone: tap <b>Share</b> <span style="font-style:normal">\u2B06\uFE0F</span> at the bottom, then <b>Add to Home Screen</b>.</small>
  </div>
  <button class="ib-btn" id="ibInstall" onclick="promptInstall()">Install</button>
  <button class="ib-close" onclick="dismissInstallBanner()" title="Dismiss">\u2715</button>
</div>

<div class="mobile-bottom-nav">
  <a id="mnav-home"${mHome} href="/">
    <span class="icon">${ic("home", 18)}</span>
    <span>Home</span>
  </a>
  <a id="mnav-movies"${mMovies} href="/movies">
    <span class="icon">${ic("film", 18)}</span>
    <span>Movies</span>
  </a>
  <a id="mnav-series"${mSeries} href="/series">
    <span class="icon">${ic("tv", 18)}</span>
    <span>Series</span>
  </a>
  <a id="mnav-dubbers"${mDubbers} href="/abasobanuzi">
    <span class="icon">${ic("mic", 18)}</span>
    <span>Interpreters</span>
  </a>
  <a id="mnav-favorites" href="/favorites">
    <span class="icon">${ic("heart-o", 18)}</span>
    <span>My List</span>
  </a>
</div>`;
}

const FOOTER = `<footer>
  <div class="f-grid site-footer-grid">
    <div class="f-col">
      <div class="logo" onclick="handleLogoTap()" style="cursor:pointer"><img src="/icon-192.png" alt="Camaflix Films"><b>Camaflix</b><span>Films</span></div>
      <p>Watch and download interpreted movies anywhere for free. Professional interpreters: Rocky Kimomo, Junior Giti, Sankara, Savimbi, Gaheza and more.</p>
    </div>
    <div class="f-col">
      <h4>QUICK LINKS</h4>
      <a href="/about">About Us</a>
      <a href="${TRAILERS_SITE}" target="_blank">Trailers</a>
      <a href="/privacy">Privacy Policy</a>
      <a href="/terms">Terms &amp; Conditions</a>
      <a href="/dmca">DMCA Policy</a>
      <a href="/vip">VIP Subscription</a>
    </div>
    <div class="f-col">
      <h4>FOLLOW US</h4>
      <a href="https://whatsapp.com/channel/0029Vb9BtmLHQbS4UHSUlu0b" target="_blank"><img src="/whatsapp-icon.png" alt="WhatsApp" class="wa-icon"> WhatsApp Channel</a>
      <a href="https://youtube.com/@camaflixfilms" target="_blank"><svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="#ff2d2d" d="M23 12s0-3.8-.5-5.6c-.3-1-1-1.7-2-2C18.7 4 12 4 12 4s-6.7 0-8.5.4c-1 .3-1.7 1-2 2C1 8.2 1 12 1 12s0 3.8.5 5.6c.3 1 1 1.7 2 2 1.8.4 8.5.4 8.5.4s6.7 0 8.5-.4c1-.3 1.7-1 2-2 .5-1.8.5-5.6.5-5.6zM9.8 15.5v-7l6 3.5-6 3.5z"/></svg> YouTube</a>
      <a href="https://www.tiktok.com/@camaflixfilms" target="_blank"><svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M16.6 3c.4 2.1 1.8 3.6 3.9 3.8v3c-1.5.1-2.9-.4-3.9-1.2v6.6c0 3.7-2.6 6.3-6.1 6.3-3.4 0-6-2.5-6-5.9 0-3.3 2.6-5.9 6-5.9.3 0 .7 0 1 .1v3.1c-.3-.1-.7-.2-1-.2-1.6 0-2.9 1.3-2.9 2.9s1.3 2.9 2.9 2.9c1.7 0 3.1-1.3 3.1-3.4V3h3z"/></svg> TikTok</a>
    </div>
    <div class="f-col">
      <h4>CONTACT</h4>
      <a href="tel:+250798373539">${ic("phone-call", 18)} +250 798 373 539</a>
      <a href="https://wa.me/250798373539" target="_blank"><img src="/whatsapp-icon.png" alt="WhatsApp" class="wa-icon"> WhatsApp Us</a>
    </div>
  </div>
  <div class="f-copy">Copyright &copy; 2026 Camaflix Films. All Rights Reserved.</div>
</footer>`;

const SOCIAL_SAME_AS = [
  "https://www.youtube.com/@camaflixfilms",
  "https://www.tiktok.com/@camaflixfilms",
  "https://www.instagram.com/camaflixfilms",
  "https://whatsapp.com/channel/0029Vb9BtmLHQbS4UHSUlu0b"
];

// Global Organization schema shipped on every server-rendered page so Google
// links the brand entity (logo, phone, official profiles) across the site.
const ORG_LD = {
  "@context": "https://schema.org",
  "@type": "Organization",
  "@id": SITE + "/#organization",
  name: "Camaflix Films",
  url: SITE + "/",
  logo: { "@type": "ImageObject", url: SITE + "/icon-512.png" },
  telephone: "+250 798 373 539",
  sameAs: SOCIAL_SAME_AS,
  contactPoint: { "@type": "ContactPoint", telephone: "+250798373539", contactType: "customer support", availableLanguage: ["Kinyarwanda", "English"] }
};

// WebSite schema is the strongest signal Google uses for the site-name it
// shows in search results (otherwise it falls back to the hosting provider
// name on a default domain). See developers.google.com/search/docs/appearance/site-names
const WEB_SITE_LD = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  "@id": SITE + "/#website",
  name: "Camaflix Films",
  alternateName: ["CamaFlix", "Camaflix", "Camaflix Films"],
  url: SITE + "/"
};

/* SITE-WIDE POSTER BACKGROUND: same blurred/dimmed current-poster treatment
   the hero uses, emitted as a fixed layer right after <body>. Content sits
   above it via the .page-content wrapper (z-index 1); the layer itself is
   pointer-events:none so it can never disturb clicks or scrolling. */
function pageBgFor(imgUrl) {
  const src = String(imgUrl || "").trim();
  if (!src) return "";
  return '<div class="page-bg" aria-hidden="true"><img src="' + esc(src) + '" alt="" decoding="async" referrerpolicy="no-referrer"><span class="page-bg-veil"></span></div>\n';
}

function renderPage(opts) {
  const o = opts || {};
  const title = o.title || "Camaflix Films";
  const desc = o.description || "Watch and download the best movies and series interpreted in Kinyarwanda on Camaflix Films.";
  const url = o.url || SITE + "/";
  const image = o.ogImage || SITE + "/icon-512.png";
  /* WhatsApp/Facebook/Telegram link previews cannot render AVIF — swap any
     .avif poster to its .jpg sibling (agasobanuye CDNs serve both) so the
     WhatsApp Channel autopost shows the poster card. Page <img> tags keep
     the fast AVIF files. */
  const previewImage = /\.avif([?#]|$)/i.test(image) ? image.replace(/\.avif(?=[?#]|$)/i, ".jpg") : image;
  const ogType = o.ogType || "website";
  const active = o.active || "";
  const headExtra = o.headExtra || "";
  const jsonLdList = o.jsonLd ? (Array.isArray(o.jsonLd) ? o.jsonLd : [o.jsonLd]) : [];
  const allLd = [ORG_LD, WEB_SITE_LD].concat(jsonLdList);
  const jsonLdScript = allLd.length
    ? allLd.map(function (obj) {
        return '<script type="application/ld+json">' + JSON.stringify(obj).split("<").join("\\u003c") + "</script>";
      }).join("\n") + "\n"
    : "";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="${esc(ogType)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc.slice(0, 300))}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:site_name" content="Camaflix Films">
<meta property="og:image" content="${esc(previewImage)}">
<meta name="application-name" content="Camaflix Films">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc.slice(0, 300))}">
<meta name="twitter:image" content="${esc(previewImage)}">
<meta name="theme-color" content="#0a0a0a">
<link rel="icon" type="image/png" href="/icon-512.png">
<link rel="apple-touch-icon" href="/icon-192.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="preconnect" href="https://drive.google.com">
<link rel="preconnect" href="https://lh3.googleusercontent.com">
<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>
<link rel="preconnect" href="${DL_WORKER_BASE}" crossorigin>
<link rel="dns-prefetch" href="${DL_WORKER_BASE}">
<script>window.CF_DL_WORKER=${JSON.stringify(DL_WORKER_BASE)};window.CF_SITE_URL=${JSON.stringify(SITE)};window.CF_TRAILERS_SITE_URL=${JSON.stringify(TRAILERS_SITE)};</script>
<link rel="stylesheet" href="/styles.css?v=oshk10">
${headExtra}${jsonLdScript}${ADNET_HEAD}</head>
<body>
<script>${LOADER_BOOT}</script><noscript><style>#camaflix-top-loader{display:none!important}</style></noscript>
${pageBgFor(o.bgImage)}${navBlock(active, o.counts)}${o.bodyBeforeContent || ""}
<div class="page-content">
${o.body || ""}
${ADNET_BANNER}
${FOOTER}
</div>
<a class="wa-fab" href="https://wa.me/250798373539?text=Muraho%20CamaFlix%20Films" target="_blank" rel="noopener" aria-label="Chat on WhatsApp">
  <svg viewBox="0 0 448 512" aria-hidden="true"><path d="M380.9 97.1C339 55.1 283.2 32 223.9 32c-122.4 0-222 99.6-222 222 0 39.1 10.2 77.3 29.6 111L0 480l117.7-30.9c32.4 17.7 68.9 27 106.1 27h.1c122.3 0 224.1-99.6 224.1-222 0-59.3-25.2-115-67.1-157zm-157 341.6c-33.2 0-65.7-8.9-94-25.7l-6.7-4-69.8 18.3L72 359.2l-4.4-7c-18.5-29.4-28.2-63.3-28.2-98.2 0-101.7 82.8-184.5 184.6-184.5 49.3 0 95.6 19.2 130.4 54.1 34.8 34.9 56.2 81.2 56.1 130.5 0 101.8-84.9 184.6-186.6 184.6zm101.2-138.2c-5.5-2.8-32.8-16.2-37.9-18-5.1-1.9-8.8-2.8-12.5 2.8-3.7 5.6-14.3 18-17.6 21.8-3.2 3.7-6.5 4.2-12 1.4-32.6-16.3-54-29.1-75.5-66-5.7-9.8 5.7-9.1 16.3-30.3 1.8-3.7.9-6.9-.5-9.7-1.4-2.8-12.5-30.1-17.1-41.2-4.5-10.8-9.1-9.3-12.5-9.5-3.2-.2-6.9-.2-10.6-.2-3.7 0-9.7 1.4-14.8 6.9-5.1 5.6-19.4 19-19.4 46.3 0 27.3 19.9 53.7 22.6 57.4 2.8 3.7 39.1 59.7 94.8 83.8 35.2 15.2 49 16.5 66.6 13.9 10.7-1.6 32.8-13.4 37.4-26.4 4.6-13 4.6-24.1 3.2-26.4-1.3-2.5-5-3.9-10.5-6.6z"/></svg>
</a>
<script defer src="/captions.js"></script>
<script>
/* SMART-TV / 10-FOOT MODE: big UI on televisions and TV sticks */
(function(){try{if(/SMART-TV|SmartTV|Tizen|Web0S|webOS|NetCast|HbbTV|BRAVIA|AFT[BSMKT]|CrKey|GoogleTV|Android TV|Roku|Viera|AppleTV/i.test(navigator.userAgent)||/[?&]tv=1/.test(location.search)){document.documentElement.classList.add("tv");}}catch(e){}})();
</script>
<script defer src="/app.js"></script>
<script defer src="/prefetch.js"></script>
</body>
</html>`;
}

function notFoundHtml(message) {
  return renderPage({
    title: "Page Not Found | Camaflix Films",
    description: "The page you are looking for does not exist on Camaflix Films.",
    url: SITE + "/404",
    active: "",
    body: `<div class="page active" style="text-align:center;padding:80px 20px 120px">
  <div style="margin-bottom:10px">${ic("film", 64)}</div>
  <h1 style="font-size:34px;margin:0 0 10px">Page Not Found</h1>
  <p style="color:#999;max-width:420px;margin:0 auto 24px">${esc(message || "The movie or page you are looking for is not available. It may have been removed or the link is wrong.")}</p>
  <a class="watch" href="/" style="display:inline-block;padding:12px 26px;border-radius:10px;background:#ff2d2d;color:#fff;font-weight:800;text-decoration:none">Back to Home</a>
</div>`
  });
}

function sendNotFound(res, message) {
  res.statusCode = 404;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=300");
  res.end(notFoundHtml(message));
}

// Catalog rows are shared across warm invocations so crawlers always get a fast
// response; one retry guards transient errors. PostgREST caps a single request
// at 1000 rows server-side, so pages are fetched with offset until a short page
// ends the loop - no hard row cap: the rendered site always matches the DB.
let _rowsCache = { rows: null, at: 0 };
let _detailRowsCache = { rows: null, at: 0 };
const ROWS_CACHE_TTL = 1800000; /* 30 min: slim catalog snapshots keep Supabase egress low. */
const CATALOG_LIST_FIELDS = 'select=id,title,type,year,genre,genres,dubber,rating,views,country,countries,img,created_at,coming_soon,episodes,"watchUrl","downloadUrl","downloadOverride","telegramUrl"&limit=1000';
const CATALOG_DETAIL_FIELDS = 'select=id,title,type,year,genre,genres,dubber,rating,views,country,countries,img,"desc",created_at,coming_soon,episodes,"watchUrl","downloadUrl","downloadOverride","telegramUrl",trailer&limit=1000';
async function fetchCatalogRows(includeDetails) {
  const cache = includeDetails ? _detailRowsCache : _rowsCache;
  if (cache.rows && Date.now() - cache.at < ROWS_CACHE_TTL) return cache.rows;
  const FIELDS = includeDetails ? CATALOG_DETAIL_FIELDS : CATALOG_LIST_FIELDS;
  /* Dual-table read: series rows live in the dedicated `series` table after
     the split migration; before it runs that read fails and every series row
     still comes from the movies table (fetchCatalogDual keeps both working). */
  let all = null;
  for (let attempt = 0; attempt < 2 && !all; attempt++) {
    all = await fetchCatalogDual(FIELDS);
    if (all && !all.length) all = null;
    if (!all && attempt === 0) { await new Promise(function (res) { setTimeout(res, 400); }); }
  }
  if (all && all.length) {
    cache.rows = all;
    cache.at = Date.now();
    return all;
  }
  /* Supabase read failed twice (throttle, timeout, quota or outage): serve the
     committed offline snapshot so every SSR page, watch page and boot-catalog
     response still renders the full catalog with zero errors. */
  if (!cache.rows) {
    try {
      const fb = require("./catalog-fallback").loadFallbackRows();
      if (fb && fb.length) {
        cache.rows = groupCatalogRows(normalizeRows(fb));
        cache.at = Date.now();
        return cache.rows;
      }
    } catch (e) {}
  }
  return cache.rows || [];
}

// Interpreter photos/bios come from the `dubbers` table; cached for warm invocations.
let _dubbersCache = { rows: null, at: 0 };
// Number of user ratings (1-10) recorded for a title in the ratings table.
async function fetchRatingCount(title) {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return 0;
  try {
    const r = await fetch(SUPABASE_URL + "/rest/v1/ratings?movie=eq." + encodeURIComponent(title) + "&select=value", {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + SUPABASE_ANON_KEY, Prefer: "count=exact", Range: "0-0" }
    });
    const cr = r.headers.get("content-range");
    if (r.ok && cr) {
      const n = parseInt(String(cr).split("/")[1], 10);
      if (n > 0) return n;
    }
  } catch (e) {}
  return 0;
}

async function fetchDubbers(options) {
  const fresh = !!(options && options.fresh);
  if (!fresh && _dubbersCache.rows && Date.now() - _dubbersCache.at < 1800000) return _dubbersCache.rows;
  try {
    const rows = await fetchTableAll("dubbers", "select=id,name,img,bio,rank,base_name&order=id.asc");
    if (Array.isArray(rows)) {
      if (!fresh || rows.length) {
        _dubbersCache.rows = rows;
        _dubbersCache.at = Date.now();
      }
      return rows;
    }
  } catch (e) {}
  if (fresh) return null;
  return _dubbersCache.rows || [];
}

function sameDubberName(a, b) {
  return canonicalDubberName(a).toLowerCase().replace(/\s+/g, "") === canonicalDubberName(b).toLowerCase().replace(/\s+/g, "");
}

async function findDubberRow(name) {
  const rows = await fetchDubbers();
  return rows.find(function (d) { return sameDubberName(d.name, name) || sameDubberName(d.base_name, name); }) || null;
}

/* Card extras shared by server-rendered grids (watch page "More Like This",
   interpreter works grid) so they match the client-side rowCard/card markup. */
function filmIconSvg() {
  return '<svg viewBox="0 0 24 24" width="12" height="12" fill="#e50914" aria-hidden="true"><path d="M18 3v2h-2V3H8v2H6V3H4v18h2v-2h2v2h8v-2h2v2h2V3h-2zM8 17H6v-2h2v2zm0-4H6v-2h2v2zm0-4H6V7h2v2zm10 8h-2v-2h2v2zm0-4h-2v-2h2v2zm0-4h-2V7h2v2z"/></svg>';
}

function hasMoviePartsRow(m) {
  if (!m || String(m.type || "movie").toLowerCase() === "series" || !Array.isArray(m.episodes) || m.episodes.length < 2) return false;
  return m.episodes.some(function (episode) {
    if (!episode) return false;
    if (episode.part != null || episode.part_number != null) return true;
    if (episode.partNumber != null && episode.num == null && episode.episode == null) return true;
    return /^part\s+[a-d0-9]+$/i.test(String(episode.title || "").trim());
  });
}

// 18+ age-restriction marker appended at the end of adult/erotic titles.
// Exact geometry: the ring's dasharray gap frames the white plus; no ids so
// repeated cards never collide.
function adultTagFor() {
  return '<svg class="badge-18-plus" width="20" height="20" viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="18 Plus" style="display:inline-block;vertical-align:-3px;margin-left:6px;flex-shrink:0"><circle cx="100" cy="100" r="82" fill="none" stroke="#E60000" stroke-width="18" stroke-dasharray="402 115" stroke-dashoffset="-12"/><path d="M152 24 H168 V44 H188 V60 H168 V80 H152 V60 H132 V44 H152 Z" fill="#FFFFFF"/><text x="96" y="134" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="96" font-weight="800" fill="#FFFFFF">18</text></svg>';
}

// Red verified rosette appended after dubber/interpreter names and admin
// comment labels.
function verifiedBadgeFor() {
  return '<svg class="verified-badge" width="16" height="16" viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Verified" style="display:inline-block;vertical-align:-2px;margin-left:5px;flex-shrink:0"><path fill="#E60000" d="M100 12 C112 12 118 22 128 22 C138 22 146 14 156 20 C166 26 164 38 172 46 C180 54 190 54 190 66 C190 78 180 86 180 100 C180 114 190 122 190 134 C190 146 180 146 172 154 C164 162 166 174 156 180 C146 186 138 178 128 178 C118 178 112 188 100 188 C88 188 82 178 72 178 C62 178 54 186 44 180 C34 174 36 162 28 154 C20 146 10 146 10 134 C10 122 20 114 20 100 C20 86 10 78 10 66 C10 54 20 54 28 46 C36 38 34 26 44 20 C54 14 62 22 72 22 C82 22 88 12 100 12 Z"/><path fill="#FFFFFF" d="M54 91 L78 90 L94 109 C110 86 122 72 135 62 L154 62 C134 81 118 105 104 132 L80 132 Z"/></svg>';
}

// Episode count for series: array length, or a plain number / numeric string.
function episodeCountFor(m) {
  if (!m) return 0;
  if (Array.isArray(m.episodes)) return m.episodes.length;
  const n = parseInt(m.episodes, 10);
  return isNaN(n) ? 0 : n;
}

function countPillFor(m) {
  if (!m) return "";
  let label = "";
  if (String(m.type || "").toLowerCase() === "series") {
    const n = episodeCountFor(m);
    label = n ? (n === 1 ? "1 Episode" : n + " Episodes") : "";
    if (!label) return "";
  } else if (hasMoviePartsRow(m)) {
    const n = m.episodes.length;
    label = n === 1 ? "1 Part" : n + " Parts";
  } else {
    return "";
  }
  return '<span class="cf-count-pill">' + filmIconSvg() + esc(label) + "</span>";
}

function timeAgoFor(m) {
  const t = Date.parse((m && (m.updated_at || m.created_at)) || "");
  if (!t || isNaN(t)) return "";
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  const mins = Math.floor(s / 60);
  if (mins < 60) return mins === 1 ? "1 minute ago" : mins + " minutes ago";
  const h = Math.floor(mins / 60);
  if (h < 24) return h === 1 ? "1 hour ago" : h + " hours ago";
  const d = Math.floor(h / 24);
  if (d === 1) return "1 day ago";
  if (d < 7) return d + " days ago";
  const w = Math.floor(d / 7);
  if (d < 30) return w === 1 ? "last week" : w + " weeks ago";
  const mo = Math.floor(d / 30);
  if (mo === 1) return "last month";
  if (mo < 12) return mo + " months ago";
  const y = Math.floor(d / 365);
  return y === 1 ? "last year" : y + " years ago";
}

function dubberPillFor(name, imgUrl) {
  const raw = canonicalDubberName(String(name || "").trim());
  const realDub = raw && raw.toLowerCase() !== "unknown";
  const n = raw || "CamaFlix";
  let img = String(imgUrl || "").trim();
  if (isPlaceholderImg(img)) {
    const hit = DEFAULT_DUBBER_PHOTOS[n.toLowerCase()];
    if (hit) img = hit;
  }
  /* Rows with no real dubber (empty/NULL/"Unknown") must never route to a
     fake /umusobanuzi/camaflix or /umusobanuzi/unknown profile — render a
     plain attribution pill with no navigation. */
  const href = realDub ? "/umusobanuzi/" + esc(slugify(n)) : "";
  /* Cards are whole-card anchors; a nested <a> here is invalid HTML and the
     browser rips the pill OUT of the card (adoption agency) — it lands beside
     the poster as a stray narrow grid/flex item. Emit a span that navigates
     like a link instead: visually identical, structurally safe. Non-dubber
     rows emit a plain span with no data-href at all. */
  if (!href) {
    return '<span class="dubber-pill">' + dubAvatarFor(n, img) +
      '<span class="dubber-pill-name">' + esc(toTitleCase(n)) + "</span>" + verifiedBadgeFor() + "</span>";
  }
  return '<span class="dubber-pill" role="link" tabindex="0" data-href="' + href + '"' +
    ' onclick="event.preventDefault();event.stopPropagation();location.href=this.dataset.href"' +
    ' onkeydown="if(event.key===&apos;Enter&apos;){event.preventDefault();location.href=this.dataset.href}">' +
    dubAvatarFor(n, img) +
    '<span class="dubber-pill-name">' + esc(toTitleCase(n)) + "</span>" + verifiedBadgeFor() + "</span>";
}

function cardFootFor(m, dubberImg) {
  const time = timeAgoFor(m);
  const hasDub = !!((m.dubber || "").trim());
  const rawTitle = String((m && m.title) || "");
  const safeTitle = rawTitle.replace(/'/g, "\\'");
  const created = Date.parse((m && (m.created_at || m.added_at)) || "");
  const fresh = !!created && Date.now() - created < 7 * 86400000;
  const rating = Number(m && m.rating) > 0 ? '<span class="card-rating">' + ic("star", 11) + " " + esc(m.rating) + "</span>" : "";
  const fav = '<span class="fav-btn fav-btn-sm" role="button" aria-label="Shyira kuri My List" aria-pressed="false" data-fav="' + esc(rawTitle) + '" onclick="event.preventDefault();event.stopPropagation();toggleFav(\'' + safeTitle + '\',event)">' + ic("heart-o", 14) + "</span>";
  return '<span class="card-foot card-footer">' + (hasDub ? dubberPillFor(m.dubber, dubberImg) : "") + rating +
    (fresh ? '<span class="card-new">NEW</span>' : "") +
    (time ? '<span class="card-time">' + esc(time) + "</span>" : "") + fav + "</span>";
}

/* Shared visible breadcrumb trail. items: [{label, href?, id?}] — entries with
   an href are links; the LAST entry renders as the bold white current page
   (with an optional element id the SPA can update, e.g. watch pages). */
const CRUMB_HOME_IC = '<svg class="ic" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9.5 12 3l9 6.5V21a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z"/></svg>';
function breadcrumbTrail(items) {
  const parts = (items || []).map(function (it, i) {
    const sep = i ? '<span class="crumb-sep">\u203A</span>' : "";
    if (it.href) return sep + '<a href="' + esc(it.href) + '">' + (i === 0 ? CRUMB_HOME_IC : "") + esc(it.label) + "</a>";
    return sep + '<span class="crumb-here"' + (it.id ? ' id="' + esc(it.id) + '"' : "") + ">" + esc(it.label) + "</span>";
  }).join("");
  return '<nav class="breadcrumb" aria-label="Breadcrumb">' + parts + "</nav>";
}

/* Canonical watch URL for a catalog row, with multi-dubber disambiguation
   (titles dubbed by several interpreters carry "-by-<dubber>" in the slug so
   every version is reachable). Uses the cached catalog rows to decide; when
   the cache is cold (rows not fetched yet in this render) it falls back to
   the plain title slug, which still routes to the first row. */
function watchPathForRow(m, multiSet) {
  const rows = _rowsCache.rows || null;
  const multi = multiSet || (rows ? multiDubberSetFor(rows) : null);
  const slug = watchSlugFor(m, multi) || String((m && m.id) || "");
  if ((m && m.type || "") === "series") {
    const eps = Array.isArray(m && m.episodes) ? m.episodes : [];
    const first = eps.length ? (eps[0].num || 1) : 1;
    return "/watch/tv/" + slug + "/1/" + first;
  }
  return "/watch/" + slug;
}

module.exports = {
  SITE, TRAILERS_SITE, SUPABASE_URL, SUPABASE_ANON_KEY,
  esc, slugify, toTitleCase, trimDubberFromTitle, titleGroupOf, titleGroupHtml, posterFor, dubberImgFor, dubAvatarFor, renderPage, notFoundHtml, sendNotFound, fetchCatalogRows, fetchDubbers, fetchRatingCount, findDubberRow, pageBgFor, isPlaceholderImg, canonicalDubberName,
  countPillFor, timeAgoFor, dubberPillFor, cardFootFor, adultTagFor, verifiedBadgeFor, breadcrumbTrail,
  episodeCountFor, hasMoviePartsRow, watchPathForRow
};
