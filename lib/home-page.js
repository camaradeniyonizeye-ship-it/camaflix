/* Home page document builder. Moved verbatim from the old src/app/route.js
   GET handler so the App Router page (src/app/page.js) and any legacy caller
   render the exact same markup through lib/layout + lib/cards. Section order
   mirrors oshakurfilms.com: hero fan, Trending, Recent, Top 10, Seasons,
   Abasobanuzi, then one row per genre. */
const L = require("./layout");
const C = require("./cards");
const ssr = require("./ssr");
const data = require("./data");
const player = require("./player");
const { fetchCatalogDual } = require("./catalog-tables");
const { multiDubberSetFor, watchSlugFor } = require("./slug");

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
    (viewAllHref ? '<a class="view-all row-view-more" href="' + viewAllHref + '">View More</a>' : "") +
    "</div>";
}

/* Desktop scroll arrows target the .row / .dub-strip inside this wrapper
   (public/app/08-boot.js injects the buttons; styles.css positions them). */
function rowWrap(headHtml, bodyHtml) {
  return '<div class="row-wrap">' + headHtml + bodyHtml + "</div>";
}

const RELEASE_QUERY = 'select=id,title,type,year,genre,dubber,img,created_at,coming_soon,episodes&order=created_at.desc&limit=24';

function episodeTime(ep) {
  return Math.max(
    Date.parse(ep && ep.added_at) || 0,
    Date.parse(ep && ep.created_at) || 0,
    Date.parse(ep && ep.updated_at) || 0
  );
}

function releaseTime(m) {
  const episodes = Array.isArray(m && m.episodes) ? m.episodes : [];
  return Math.max(
    Date.parse(m && m.created_at) || 0,
    Date.parse(m && m.updated_at) || 0,
    episodes.reduce(function (latest, ep) { return Math.max(latest, episodeTime(ep)); }, 0)
  );
}

function latestEpisodeFor(m) {
  if (!m || String(m.type || "").toLowerCase() !== "series" || !Array.isArray(m.episodes) || !m.episodes.length) return null;
  return m.episodes.slice().sort(function (a, b) {
    return episodeTime(b) - episodeTime(a) ||
      (parseInt(b && (b.num || b.episode), 10) || 0) - (parseInt(a && (a.num || a.episode), 10) || 0) ||
      (parseInt(b && b.season, 10) || 0) - (parseInt(a && a.season, 10) || 0);
  })[0];
}

async function fetchReleaseRows() {
  try {
    const rows = await fetchCatalogDual(RELEASE_QUERY);
    return Array.isArray(rows) ? rows : [];
  } catch (e) {
    return [];
  }
}

function releaseHref(m, multi) {
  const slug = watchSlugFor(m, multi) || slugify(m && m.title) || String((m && m.id) || "");
  if (String(m && m.type || "").toLowerCase() === "series") {
    const ep = latestEpisodeFor(m);
    const season = parseInt(ep && ep.season, 10) || 1;
    const num = parseInt(ep && (ep.num || ep.episode), 10) || 1;
    return "/watch/tv/" + slug + "/" + season + "/" + num;
  }
  return C.watchPathFor(m, multi);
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
  const [cat, releaseRows] = await Promise.all([ssr.catalog(), fetchReleaseRows()]);
  const counts = { movies: cat.movies.length, series: cat.series.length, total: cat.rows.length, dubbers: Object.keys(cat.dubberMap).length };

  const featuredPool = cat.rows.filter(function (m) { return !m.coming_soon && m.img; });
  const byYearDesc = function (a, b) {
    const ya = parseInt(a.year, 10) || 0, yb = parseInt(b.year, 10) || 0;
    if (yb !== ya) return yb - ya;
    return (Date.parse(b.created_at || "") || 0) - (Date.parse(a.created_at || "") || 0);
  };
  const featured = featuredPool.slice().sort(byYearDesc).slice(0, 8);
  const N = featured.length;
  /* Serializable slide objects for src/components/HeroSlider.js (year-desc
     sorted). trailerEmbed is resolved server-side with the same youtubeId()
     logic as the player; the hero Trailer button opens an in-page modal
     instead of the old never-defined openHeroTrailer(). */
  const slides = featured.map(function (f, i) {
    const dub = String(f.dubber || "").trim();
    const isSeries = String(f.type || "").toLowerCase() === "series";
    const seasons = seasonCountFor(f) || 1;
    const y = player.youtubeId(f.trailer);
    const dubImg = cat.dubberMap[dub.toLowerCase()];
    return {
      title: toTitleCase(f.title),
      genre: String(f.genre || "").split(",")[0].trim().toUpperCase(),
      season: isSeries ? seasons + (seasons === 1 ? " Season" : " Seasons") : "",
      sub: heroSubFor(f),
      desc: String(f.desc || "").replace(/\r?\n/g, " ").slice(0, 320),
      href: C.watchPathFor(f),
      poster: posterFor(f.img, 400),
      prevPoster: posterFor(featured[(i - 1 + N) % N].img, 400),
      nextPoster: posterFor(featured[(i + 1) % N].img, 400),
      dub: dub ? {
        name: toTitleCase(dub),
        slug: slugify(dub),
        href: "/umusobanuzi/" + slugify(dub),
        img: (dubImg && !L.isPlaceholderImg(dubImg)) ? posterFor(dubImg, 300) : ""
      } : null,
      trailerEmbed: y ? "https://www.youtube-nocookie.com/embed/" + y + "?autoplay=1&rel=0" : ""
    };
  });
  /* The hero renders as the src/components/HeroSlider.js client component;
     the document body only carries a marker that src/app/doc-page.js splits
     on to inject it right below the sticky header. */
  const heroSlot = N ? "<!--CF_HERO_SLOT-->" : "";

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

  let body = "";
  body += rowWrap(rowHead(HEAD_IC.fire, "Trending", ""), C.gridFor(trending, cat.dubberMap, "row"));
  body += rowWrap(rowHead(HEAD_IC.star, "Recent", "/movies?sort=recent"), C.gridFor(recent, cat.dubberMap, "row"));
  if (top10.length) body += rowWrap(rowHead(HEAD_IC.fire, "Top 10 Movies Everyone Is Watching This Week", ""), C.rankRowFor(top10, cat.dubberMap));
  body += rowWrap(rowHead(HEAD_IC.tv, "Seasons", "/series"), C.gridFor(seriesRows, cat.dubberMap, "row"));
  body += rowWrap(rowHead(HEAD_IC.mic, "Abasobanuzi", "/abasobanuzi"), C.dubberStrip(dubbers, cat.dubberMap, dubCount));

  const genreKeys = GENRE_ROWS.map(genreKey);
  GENRE_ROWS.forEach(function (g) {
    const list = rowsForGenre(notSoon, g).slice(0, 18);
    if (!list.length) return;
    /* Link with the genre name as the DB spells it (e.g. "Sci-Fi"), so the
       /movies partial-match filter returns the same rows the card shows. */
    const k = genreKey(g);
    const actual = ssr.genreList(list[0]).find(function (x) { return genreKey(x) === k; }) || g;
    body += rowWrap(rowHead(HEAD_IC.fire, g, "/movies?genre=" + encodeURIComponent(actual)), C.gridFor(list, cat.dubberMap, "row"));
  });
  const others = notSoon.filter(function (m) {
    return !ssr.genreList(m).some(function (x) { return genreKeys.indexOf(genreKey(x)) !== -1; });
  }).slice(0, 18);
  if (others.length) body += rowWrap(rowHead(HEAD_IC.fire, "Others", "/movies"), C.gridFor(others, cat.dubberMap, "row"));

  const multi = multiDubberSetFor(cat.rows);
  const releaseSource = releaseRows.length ? releaseRows : cat.rows;
  const latestReleases = releaseSource.filter(function (m) {
    return m && !m.coming_soon && m.title;
  }).slice().sort(function (a, b) {
    return releaseTime(b) - releaseTime(a);
  }).slice(0, 5).map(function (m) {
    const isSeries = String(m.type || "").toLowerCase() === "series";
    const ep = latestEpisodeFor(m);
    return {
      title: toTitleCase(m.title),
      interpreter: toTitleCase(String(m.dubber || "").trim()),
      year: parseInt(m.year, 10) || null,
      img: posterFor(m.img, 200),
      href: releaseHref(m, multi),
      kind: isSeries ? "episode" : "movie",
      episode: ep ? "S" + String(parseInt(ep.season, 10) || 1).padStart(2, "0") + " E" + String(parseInt(ep.num || ep.episode, 10) || 1).padStart(2, "0") : ""
    };
  });

  const jsonLd = {
    "@context": "https://schema.org", "@type": "WebSite", name: "Camaflix Films",
    alternateName: ["CamaFlix", "Camaflix Agasobanuye"], url: SITE + "/",
    description: "Watch and download the best movies and series interpreted in Kinyarwanda. Stream on Camaflix Films.",
    inLanguage: ["rw", "en"], publisher: { "@id": SITE + "/#organization" },
    potentialAction: { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: SITE + "/search?q={search_term_string}" }, "query-input": "required name=search_term_string" }
  };

  const doc = renderPage({
    title: "Camaflix Films | Watch Agasobanuye Movies & Series Online",
    description: "CamaFlix is Rwanda's #1 entertainment platform. Watch and download the best movies & series in Kinyarwanda, interpreted by Rocky, Giti, Sankara, Savimbi, Gaheza Simba and more. New movies every day. Watch anywhere, anytime.",
    url: SITE + "/", active: "home", body: body, bodyBeforeContent: heroSlot, counts: counts, jsonLd: [jsonLd],
    bgImage: featured.length && featured[0].img ? posterFor(featured[0].img, 400) : ""
  });
  return { doc: doc, slides: slides, latestReleases: latestReleases };
}

/* Top featured poster for the global ambient backdrop (src/app/layout.js).
   Same year-desc featured pick as homeDoc's first hero slide, but without
   building the whole document — the root layout calls this on every route. */
async function defaultHeroPoster() {
  try {
    const cat = await ssr.catalog();
    const top = cat.rows
      .filter(function (m) { return !m.coming_soon && m.img; })
      .sort(function (a, b) {
        const ya = parseInt(a.year, 10) || 0, yb = parseInt(b.year, 10) || 0;
        if (yb !== ya) return yb - ya;
        return (Date.parse(b.created_at || "") || 0) - (Date.parse(a.created_at || "") || 0);
      })[0];
    return top ? posterFor(top.img, 400) : "";
  } catch (e) {
    return "";
  }
}

module.exports = { homeDoc, defaultHeroPoster };
