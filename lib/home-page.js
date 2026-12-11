/* Home page document builder. Moved verbatim from the old src/app/route.js
   GET handler so the App Router page (src/app/page.js) and any legacy caller
   render the exact same markup through lib/layout + lib/cards. Section order
   mirrors oshakurfilms.com: hero fan, Trending, Recent, Top 10, Seasons,
   Abasobanuzi, then one row per genre. */
const L = require("./layout");
const C = require("./cards");
const ssr = require("./ssr");
const data = require("./data");

const { SITE, esc, slugify, toTitleCase, posterFor, renderPage, episodeCountFor, hasMoviePartsRow, dubAvatarFor } = L;

const HEAD_IC = {
  fire: '<svg class="ic" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.6-4.1 1.5-6 .5 2.5 2 4.5 4 6.5 1.4 1.4 2 3 2 4.5a5.5 5.5 0 1 1-11 0c0-1.2.4-2.3 1-3.5z"/></svg>',
  mic: '<svg class="ic" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4"/></svg>',
  tv: '<svg class="ic" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><rect x="2" y="7" width="20" height="14" rx="2"/><polyline points="17 2 12 7 7 2"/></svg>',
  star: '<svg class="ic" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><polygon points="12 2 15 9 22 9.3 16.5 14 18.5 21 12 17 5.5 21 7.5 14 2 9.3 9 9" fill="currentColor" stroke="none"/></svg>',
  crown: '<svg class="ic" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-1.5 11h-15z"/></svg>'
};

/* Genre rows on the homepage, in oshakurfilms.com order. Matching is done on
   normalized keys so "Sci-Fi" matches the "Scifi" row; rows with zero items
   are hidden automatically. */
const GENRE_ROWS = ["Action", "Romance", "Horror", "Indian", "Cartoon", "Scifi", "Drama", "Comedy"];

function genreKey(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function rowsForGenre(rows, g) {
  /* Same strict token-safe matcher as /movies?genre=..., so every homepage
     genre row's "View More" link returns exactly the titles shown in the
     row (aliases and Indian/Korean country fallback included). */
  return rows.filter(function (m) { return data.matchesGenre(m, g); });
}

function rowHead(iconHtml, label, viewAllHref) {
  return '<div class="section row-head"><h2>' + iconHtml + " " + label + '</h2>' +
    (viewAllHref ? '<a class="view-all" href="' + viewAllHref + '">View all \u2192</a>' : "") +
    "</div>";
}

/* seasonCountFor: distinct season numbers across a series' episode rows. */
function seasonCountFor(m) {
  const eps = Array.isArray(m && m.episodes) ? m.episodes : [];
  const seen = {};
  eps.forEach(function (e) {
    const s = (e && e.season) != null ? String(e.season) : "1";
    seen[s] = 1;
  });
  return Object.keys(seen).length;
}

/* Muted episode/parts sub-line under the hero title. */
function heroSubFor(f) {
  const isSeries = String(f.type || "").toLowerCase() === "series";
  if (isSeries) {
    const seasons = seasonCountFor(f) || 1;
    const eps = episodeCountFor(f);
    const parts = [seasons === 1 ? "1 Season" : seasons + " Seasons"];
    if (eps) parts.push(eps === 1 ? "1 Episode" : eps + " Episodes");
    return parts.join(" \u2022 ");
  }
  if (hasMoviePartsRow(f)) {
    const n = f.episodes.length;
    return n === 1 ? "1 Part" : n + " Parts";
  }
  return [f.year, String(f.country || "").trim()].map(function (x) { return String(x || "").trim(); }).filter(Boolean).join(" \u2022 ");
}

async function homeDoc() {
  const cat = await ssr.catalog();
  const counts = { movies: cat.movies.length, series: cat.series.length, total: cat.rows.length, dubbers: Object.keys(cat.dubberMap).length };

  const featuredPool = cat.rows.filter(function (m) { return !m.coming_soon && m.img; });
  const featured5 = featuredPool.slice(0, 5);
  let hero = "";
  if (featured5.length) {
    const N = featured5.length;
    const HERO_IC = {
      play: '<svg class="ic" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true" style="vertical-align:-2px"><path d="M8 5.5v13l11-6.5z"/></svg>',
      film: '<svg class="ic" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M7 4v16M17 4v16M2 9h5M2 15h5M17 9h5M17 15h5"/></svg>',
      chevL: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="14.5 5 8 12 14.5 19"/></svg>',
      chevR: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9.5 5 16 12 9.5 19"/></svg>'
    };
    hero = '<div class="hero-slideshow" id="heroSlideshow">';
    featured5.forEach(function (f, i) {
      const first = i === 0;
      const id = function (name) { return first ? ' id="' + name + '"' : ""; };
      const prev = featured5[(i - 1 + N) % N];
      const next = featured5[(i + 1) % N];
      const href = C.watchPathFor(f);
      const dub = String(f.dubber || "").trim();
      const isSeries = String(f.type || "").toLowerCase() === "series";
      const firstGenre = String(f.genre || "").split(",")[0].trim();
      const seasonPill = isSeries ? '<span class="hero-pill hero-pill-season">' + (seasonCountFor(f) || 1) + (seasonCountFor(f) === 1 ? " Season" : " Seasons") + "</span>" : "";
      const sub = heroSubFor(f);
      const desc = String(f.desc || "").replace(/\r?\n/g, " ").slice(0, 320);
      const trailerBtn = '<button class="trailer-btn" id="heroTrailerBtn" onclick="openHeroTrailer(\'' + esc(f.title).replace(/'/g, "\\'") + '\')"' + (first || f.trailer ? "" : ' style="display:none"') + ">" + HERO_IC.film + " Trailer</button>";
      hero += '<div class="hero-slide' + (first ? " is-active" : "") + '" data-idx="' + i + '">' +
        '<img class="hero-bg"' + id("heroBg") + ' src="' + esc(posterFor(f.img, 1280)) + '" alt="" aria-hidden="true" decoding="async"' + (first ? ' fetchpriority="high"' : ' loading="lazy"') + ' referrerpolicy="no-referrer">' +
        '<div class="hero-scrim"></div>' +
        '<div class="hero-inner">' +
        '<div class="hero-fan">' +
        '<img class="fan-side fan-prev" src="' + esc(posterFor(prev.img, 300)) + '" alt="" aria-hidden="true" loading="lazy" decoding="async" referrerpolicy="no-referrer">' +
        '<a class="fan-center" href="' + esc(href) + '" aria-label="Watch ' + esc(toTitleCase(f.title)) + '"><img src="' + esc(posterFor(f.img, 400)) + '" alt="' + esc(toTitleCase(f.title)) + ' poster" decoding="async"' + (first ? ' fetchpriority="high"' : ' loading="lazy"') + ' referrerpolicy="no-referrer"></a>' +
        '<img class="fan-side fan-next" src="' + esc(posterFor(next.img, 300)) + '" alt="" aria-hidden="true" loading="lazy" decoding="async" referrerpolicy="no-referrer">' +
        "</div>" +
        '<div class="hero-content">' +
        '<div class="hero-pills"><span class="hero-pill hero-pill-featured"' + id("heroTag") + ">" + HEAD_IC.crown + " Featured</span>" +
        (firstGenre ? '<span class="hero-pill hero-pill-genre"' + id("heroGenreMeta") + ">" + esc(firstGenre.toUpperCase()) + "</span>" : "") +
        seasonPill + "</div>" +
        (first ? '<h1 id="heroTitle">' : '<h2 class="hero-slide-title">') + esc(toTitleCase(f.title)) + (first ? "</h1>" : "</h2>") +
        (sub ? '<p class="hero-sub"' + id("heroSub") + ">" + esc(sub) + "</p>" : "") +
        (dub ? '<a class="hero-dub" href="/umusobanuzi/' + esc(slugify(dub)) + '">' + dubAvatarFor(dub, cat.dubberMap[dub.toLowerCase()]) + "<span>" + esc(toTitleCase(dub)) + "</span></a>" : "") +
        '<p class="hero-desc"' + id("heroDesc") + ">" + esc(desc) + "</p>" +
        '<div class="btn-row">' +
        '<a class="watch" id="heroWatchBtn" href="' + esc(href) + '">' + HERO_IC.play + " Watch Now</a>" +
        trailerBtn +
        "</div></div></div></div>";
    });
    hero += '<button class="hero-arrow hero-prev" id="heroPrev" aria-label="Previous slide">' + HERO_IC.chevL + "</button>" +
      '<button class="hero-arrow hero-next" id="heroNext" aria-label="Next slide">' + HERO_IC.chevR + "</button>" +
      '<div class="hero-thumbs">' +
      featured5.map(function (f, i) {
        return '<button type="button" class="hero-dot' + (i === 0 ? " is-active" : "") + '" data-idx="' + i + '" aria-label="Slide ' + (i + 1) + '"></button>';
      }).join("") +
      "</div>" +
      '<script>(function(){var root=document.getElementById("heroSlideshow");if(!root)return;var slides=root.querySelectorAll(".hero-slide");var thumbs=root.querySelectorAll(".hero-dot");if(slides.length<2)return;var idx=0,timer=null,DUR=6000;function show(n){idx=(n+slides.length)%slides.length;for(var i=0;i<slides.length;i++){slides[i].classList.toggle("is-active",i===idx);if(thumbs[i])thumbs[i].classList.toggle("is-active",i===idx);}}function stop(){if(timer){clearInterval(timer);timer=null;}}function play(){stop();timer=setInterval(function(){show(idx+1);},DUR);}var prev=document.getElementById("heroPrev"),next=document.getElementById("heroNext");if(prev)prev.onclick=function(){show(idx-1);play();};if(next)next.onclick=function(){show(idx+1);play();};Array.prototype.forEach.call(thumbs,function(t,i){t.onclick=function(){show(i);play();};});root.addEventListener("mouseenter",stop);root.addEventListener("mouseleave",play);var tx=null;root.addEventListener("touchstart",function(e){tx=e.touches[0].clientX;stop();},{passive:true});root.addEventListener("touchend",function(e){if(tx==null)return;var dx=e.changedTouches[0].clientX-tx;if(Math.abs(dx)>40)show(idx+(dx<0?1:-1));tx=null;play();},{passive:true});play();})();<\\/script>';
    hero += "</div>";
  }

  const notSoon = cat.movies.filter(function (m) { return !m.coming_soon; });
  const byViews = notSoon.slice().sort(function (a, b) { return (b.views || 0) - (a.views || 0); });
  const trending = notSoon.slice().sort(function (a, b) {
    return (Date.parse(b.created_at || "") || 0) - (Date.parse(a.created_at || "") || 0);
  }).slice(0, 40).sort(function (a, b) { return (b.views || 0) - (a.views || 0); }).slice(0, 18);
  const byYearNewest = function (a, b) {
    const ya = parseInt(a.year, 10) || 0, yb = parseInt(b.year, 10) || 0;
    if (yb !== ya) return yb - ya;
    return (Date.parse(b.created_at || "") || 0) - (Date.parse(a.created_at || "") || 0);
  };
  const recent = notSoon.slice().sort(byYearNewest).slice(0, 18);
  const top10 = byViews.slice(0, 10);
  const seriesRows = cat.series.slice().sort(byYearNewest).slice(0, 18);
  const dubCount = {};
  cat.rows.forEach(function (m) {
    const d = String(m.dubber || "").trim().toLowerCase();
    if (d) dubCount[d] = (dubCount[d] || 0) + 1;
  });
  const dubbers = Object.keys(cat.dubberMap).map(function (n) { return { name: n }; })
    .sort(function (a, b) { return (dubCount[a.name] || 0) - (dubCount[b.name] || 0); }).reverse().slice(0, 12);

  let body = hero;
  body += rowHead(HEAD_IC.fire, "Trending", "") + C.gridFor(trending, cat.dubberMap, "row");
  body += rowHead(HEAD_IC.star, "Recent", "/movies?sort=recent") + C.gridFor(recent, cat.dubberMap, "row");
  if (top10.length) body += rowHead(HEAD_IC.fire, "Top 10 Movies Everyone Is Watching This Week", "") + C.rankRowFor(top10, cat.dubberMap);
  body += rowHead(HEAD_IC.tv, "Seasons", "/series") + C.gridFor(seriesRows, cat.dubberMap, "row");
  body += rowHead(HEAD_IC.mic, "Abasobanuzi", "/abasobanuzi") + C.dubberStrip(dubbers, cat.dubberMap, dubCount);

  const genreKeys = GENRE_ROWS.map(genreKey);
  GENRE_ROWS.forEach(function (g) {
    const list = rowsForGenre(notSoon, g).slice(0, 18);
    if (!list.length) return;
    /* Link with the genre name as the DB spells it (e.g. "Sci-Fi"), so the
       /movies partial-match filter returns the same rows the card shows. */
    const k = genreKey(g);
    const actual = ssr.genreList(list[0]).find(function (x) { return genreKey(x) === k; }) || g;
    body += rowHead(HEAD_IC.fire, g, "/movies?genre=" + encodeURIComponent(actual)) + C.gridFor(list, cat.dubberMap, "row");
  });
  const others = notSoon.filter(function (m) {
    return !ssr.genreList(m).some(function (x) { return genreKeys.indexOf(genreKey(x)) !== -1; });
  }).slice(0, 18);
  if (others.length) body += rowHead(HEAD_IC.fire, "Others", "/movies") + C.gridFor(others, cat.dubberMap, "row");

  const jsonLd = {
    "@context": "https://schema.org", "@type": "WebSite", name: "Camaflix Films",
    alternateName: ["CamaFlix", "Camaflix Agasobanuye"], url: SITE + "/",
    description: "Watch and download the best movies and series interpreted in Kinyarwanda. Stream on Camaflix Films.",
    inLanguage: ["rw", "en"], publisher: { "@id": SITE + "/#organization" },
    potentialAction: { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: SITE + "/search?q={search_term_string}" }, "query-input": "required name=search_term_string" }
  };

  return renderPage({
    title: "Camaflix Films | Watch Agasobanuye Movies & Series Online",
    description: "CamaFlix is Rwanda's #1 entertainment platform. Watch and download the best movies & series in Kinyarwanda, interpreted by Rocky, Giti, Sankara, Savimbi, Gaheza Simba and more. New movies every day. Watch anywhere, anytime.",
    url: SITE + "/", active: "home", body: body, counts: counts, jsonLd: [jsonLd],
    bgImage: featured5.length && featured5[0].img ? posterFor(featured5[0].img, 400) : ""
  });
}

module.exports = { homeDoc };
