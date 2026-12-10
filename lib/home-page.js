/* Home page document builder. Moved verbatim from the old src/app/route.js
   GET handler so the App Router page (src/app/page.js) and any legacy caller
   render the exact same markup through lib/layout + lib/cards. */
const L = require("./layout");
const C = require("./cards");
const ssr = require("./ssr");

const { SITE, esc, slugify, toTitleCase, posterFor, renderPage } = L;

const HEAD_IC = {
  fire: '<svg class="ic" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.6-4.1 1.5-6 .5 2.5 2 4.5 4 6.5 1.4 1.4 2 3 2 4.5a5.5 5.5 0 1 1-11 0c0-1.2.4-2.3 1-3.5z"/></svg>',
  mic: '<svg class="ic" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4"/></svg>',
  tv: '<svg class="ic" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><rect x="2" y="7" width="20" height="14" rx="2"/><polyline points="17 2 12 7 7 2"/></svg>',
  star: '<svg class="ic" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><polygon points="12 2 15 9 22 9.3 16.5 14 18.5 21 12 17 5.5 21 7.5 14 2 9.3 9 9" fill="currentColor" stroke="none"/></svg>',
  crown: '<svg class="ic" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-1.5 11h-15z"/></svg>',
  dl: '<svg class="ic" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>'
};

function rowHead(iconHtml, label, viewAllHref) {
  return '<div class="section row-head"><h2>' + iconHtml + " " + label + '</h2><a class="view-all" href="' + viewAllHref + '">View all \u2192</a></div>';
}

async function homeDoc() {
  const cat = await ssr.catalog();
  const counts = { movies: cat.movies.length, series: cat.series.length, total: cat.rows.length, dubbers: Object.keys(cat.dubberMap).length };

  const featuredPool = cat.rows.filter(function (m) { return !m.coming_soon && m.img; });
  const featured5 = featuredPool.slice(0, 5);
  let hero = "";
  if (featured5.length) {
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
      const meta = [f.year, f.country, f.genre].map(function (x) { return String(x || "").trim(); }).filter(Boolean).join(" \u2022 ");
      const desc = String(f.desc || "").replace(/\r?\n/g, " ").slice(0, 320);
      const href = C.watchPathFor(f);
      const dub = String(f.dubber || "").trim();
      const isSeries = String(f.type || "").toLowerCase() === "series";
      const seasons = isSeries && Array.isArray(f.episodes) ? Object.keys(f.episodes.reduce(function (acc, e) { const s = (e && e.season) != null ? String(e.season) : "1"; acc[s] = 1; return acc; }, {})).length : 0;
      const seasonPill = isSeries ? '<span class="hero-pill">' + (seasons || 1) + (seasons === 1 ? " Season" : " Seasons") + "</span>" : "";
      const trailerBtn = '<button class="trailer-btn" id="heroTrailerBtn" onclick="openHeroTrailer(\'' + esc(f.title).replace(/'/g, "\\'") + '\')"' + (first || f.trailer ? "" : ' style="display:none"') + ">" + HERO_IC.film + " Trailer</button>";
      hero += '<div class="hero-slide' + (first ? " is-active" : "") + '" data-idx="' + i + '">' +
        '<img class="hero-bg"' + id("heroBg") + ' src="' + esc(posterFor(f.img, 1280)) + '" alt="' + esc(toTitleCase(f.title)) + ' backdrop" decoding="async"' + (first ? ' fetchpriority="high"' : ' loading="lazy"') + ' referrerpolicy="no-referrer">' +
        '<div class="hero-scrim"></div>' +
        '<div class="hero-inner"><div class="hero-content">' +
        '<div class="hero-pills"><span class="hero-pill hero-pill-featured"' + id("heroTag") + ">" + HEAD_IC.crown + " Featured</span>" +
        '<span class="hero-pill"' + id("heroGenreMeta") + ">" + esc(meta) + "</span>" + seasonPill + "</div>" +
        (first ? '<h1 id="heroTitle">' : '<h2 class="hero-slide-title">') + esc(toTitleCase(f.title)) + (first ? "</h1>" : "</h2>") +
        (dub ? '<a class="hero-dub" href="/umusobanuzi/' + esc(slugify(dub)) + '">' + HEAD_IC.mic + " " + esc(toTitleCase(dub)) + "</a>" : "") +
        '<p class="hero-desc"' + id("heroDesc") + ">" + esc(desc) + "</p>" +
        '<div class="btn-row">' +
        '<a class="watch" id="heroWatchBtn" href="' + esc(href) + '">' + HERO_IC.play + " Watch Now</a>" +
        trailerBtn +
        '<a class="ghost" id="heroDownloadBtn" href="' + esc(href) + '" target="_blank">' + HEAD_IC.dl + " Download</a>" +
        '<a class="vip" href="/vip">' + HEAD_IC.crown + " Buy VIP</a>" +
        "</div></div></div></div>";
    });
    hero += '<button class="hero-arrow hero-prev" id="heroPrev" aria-label="Previous slide">' + HERO_IC.chevL + "</button>" +
      '<button class="hero-arrow hero-next" id="heroNext" aria-label="Next slide">' + HERO_IC.chevR + "</button>" +
      '<div class="hero-thumbs">' +
      featured5.map(function (f, i) {
        return '<img class="hero-thumb' + (i === 0 ? " is-active" : "") + '"' + (i === 0 ? ' id="heroPoster"' : "") + ' data-idx="' + i + '" src="' + esc(posterFor(f.img, 300)) + '" alt="' + esc(toTitleCase(f.title)) + ' poster" decoding="async"' + (i === 0 ? ' fetchpriority="high"' : ' loading="lazy"') + ' referrerpolicy="no-referrer">';
      }).join("") +
      "</div>" +
      '<script>(function(){var root=document.getElementById("heroSlideshow");if(!root)return;var slides=root.querySelectorAll(".hero-slide");var thumbs=root.querySelectorAll(".hero-thumb");if(slides.length<2)return;var idx=0,timer=null,DUR=6000;function show(n){idx=(n+slides.length)%slides.length;for(var i=0;i<slides.length;i++){slides[i].classList.toggle("is-active",i===idx);if(thumbs[i])thumbs[i].classList.toggle("is-active",i===idx);}}function stop(){if(timer){clearInterval(timer);timer=null;}}function play(){stop();timer=setInterval(function(){show(idx+1);},DUR);}var prev=document.getElementById("heroPrev"),next=document.getElementById("heroNext");if(prev)prev.onclick=function(){show(idx-1);play();};if(next)next.onclick=function(){show(idx+1);play();};Array.prototype.forEach.call(thumbs,function(t,i){t.onclick=function(){show(i);play();};});root.addEventListener("mouseenter",stop);root.addEventListener("mouseleave",play);var tx=null;root.addEventListener("touchstart",function(e){tx=e.touches[0].clientX;stop();},{passive:true});root.addEventListener("touchend",function(e){if(tx==null)return;var dx=e.changedTouches[0].clientX-tx;if(Math.abs(dx)>40)show(idx+(dx<0?1:-1));tx=null;play();},{passive:true});play();})();<\/script>';
    hero += "</div>";
  }

  const newRows = cat.movies.filter(function (m) { return !m.coming_soon; }).slice(0, 18);
  const topRows = cat.movies.filter(function (m) { return !m.coming_soon; }).slice().sort(function (a, b) { return (b.rating || 8.9) - (a.rating || 8.9); }).slice(0, 18);
  const popularRows = cat.movies.filter(function (m) { return !m.coming_soon; }).slice().sort(function (a, b) { return (b.views || 0) - (a.views || 0); }).slice(0, 18);
  const seriesRows = cat.series.slice(0, 18);
  const dubCount = {};
  cat.rows.forEach(function (m) {
    const d = String(m.dubber || "").trim().toLowerCase();
    if (d) dubCount[d] = (dubCount[d] || 0) + 1;
  });
  const dubbers = Object.keys(cat.dubberMap).map(function (n) { return { name: n }; })
    .sort(function (a, b) { return (dubCount[a.name] || 0) - (dubCount[b.name] || 0); }).reverse().slice(0, 12);

  const body = hero +
    rowHead(HEAD_IC.fire, "New on Camaflix", "/movies") + C.gridFor(newRows, cat.dubberMap, "row") +
    rowHead(HEAD_IC.mic, "Interpreters", "/abasobanuzi") + C.dubberStrip(dubbers, cat.dubberMap, dubCount) +
    rowHead(HEAD_IC.tv, "Series &amp; Episodes", "/series") + C.gridFor(seriesRows, cat.dubberMap, "row") +
    rowHead(HEAD_IC.star, "Top Rated", "/movies?sort=rated") + C.gridFor(topRows, cat.dubberMap, "row") +
    rowHead(HEAD_IC.fire, "Top Watched", "/movies?sort=popular") + C.gridFor(popularRows, cat.dubberMap, "row");

  const jsonLd = {
    "@context": "https://schema.org", "@type": "WebSite", name: "Camaflix Films",
    alternateName: ["CamaFlix", "Camaflix Agasobanuye"], url: SITE + "/",
    description: "Watch and download the best movies and series interpreted in Kinyarwanda. Stream on Camaflix Films.",
    inLanguage: ["rw", "en"], publisher: { "@id": SITE + "/#organization" },
    potentialAction: { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: SITE + "/search?q={search_term_string}" }, "query-input": "required name=search_term_string" }
  };

  return renderPage({
    title: "Watch Movies & Series Agasobanuye | Camaflix Films",
    description: "CamaFlix is Rwanda's #1 entertainment platform. Watch and download the best movies & series in Kinyarwanda, interpreted by Rocky, Giti, Sankara, Savimbi, Gaheza Simba and more. New movies every day. Watch anywhere, anytime.",
    url: SITE + "/", active: "home", body: body, counts: counts, jsonLd: [jsonLd],
    bgImage: featured5.length && featured5[0].img ? posterFor(featured5[0].img, 400) : ""
  });
}

module.exports = { homeDoc };
