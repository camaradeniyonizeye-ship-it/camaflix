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

  const fresh = cat.movies.filter(function (m) { return !m.coming_soon && m.img; });
  const featured = fresh[0] || cat.movies[0] || null;
  let hero = "";
  if (featured) {
    const f = featured;
    const meta = [f.year, f.country, f.genre].map(function (x) { return String(x || "").trim(); }).filter(Boolean).join(" \u2022 ");
    const desc = String(f.desc || "").replace(/\r?\n/g, " ").slice(0, 320);
    const href = C.watchPathFor(f);
    hero = '<div class="hero">' +
      '<img class="hero-bg" id="heroBg" src="' + esc(posterFor(f.img, 800)) + '" alt="" decoding="async" fetchpriority="high" referrerpolicy="no-referrer">' +
      '<div class="hero-inner"><div class="hero-content">' +
      '<small id="heroTag">\u2014 ' + HEAD_IC.crown + " FEATURED VIP PREMIERE \u2022 KINYARWANDA</small>" +
      '<h1 id="heroTitle">' + esc(toTitleCase(f.title)) + "</h1>" +
      '<div class="hero-meta"><span id="heroGenreMeta">' + esc(meta) + "</span></div>" +
      '<p id="heroDesc">' + esc(desc) + "</p>" +
      '<div class="btn-row">' +
      '<a class="watch" id="heroWatchBtn" href="' + esc(href) + '">\u25B6 Watch Now</a>' +
      '<button class="trailer-btn" id="heroTrailerBtn" onclick="openHeroTrailer(document.getElementById(\'heroTitle\').innerText)" style="display:none">\u25B6 Trailer</button>' +
      '<a class="ghost" id="heroDownloadBtn" href="' + esc(href) + '" target="_blank">' + HEAD_IC.dl + " Download</a>" +
      '<a class="vip" href="/vip">' + HEAD_IC.crown + " Buy VIP</a>" +
      "</div></div>" +
      '<span class="hero-poster-wrap"><img class="hero-poster" id="heroPoster" src="' + esc(posterFor(f.img, 600)) + '" alt="' + esc(toTitleCase(f.title)) + ' poster" decoding="async" fetchpriority="high" referrerpolicy="no-referrer"></span>' +
      "</div></div>";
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
    bgImage: featured && featured.img ? posterFor(featured.img, 400) : ""
  });
}

module.exports = { homeDoc };
