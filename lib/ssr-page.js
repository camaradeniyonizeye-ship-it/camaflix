/* Shared SSR page builder for the /movies and /series catalogs: breadcrumb +
   header + filter form + grid + pagination links, all server-rendered.

   Every query param (genre, interpreter, year, country, q, sort, page) is
   applied server-side before render, so filtered URLs always show filtered
   results and pagination links preserve the active filters
   (?genre=Action&sort=popular&page=2). The filter form submits natively via
   GET and the sort chips are plain links — no client fetch round-trip.
   /api/catalog-batch stays available for legacy clients. */
const { SITE, esc, renderPage, posterFor } = require("./layout");
const C = require("./cards");
const ssr = require("./ssr");

const HOME_IC = '<svg class="ic" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9.5 12 3l9 6.5V21a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z"/></svg>';

function breadcrumb(here, genreQ, isSeries) {
  let inner = '<a href="/">' + HOME_IC + " Home</a>";
  inner += '<span class="crumb-sep">\u203A</span><a href="' + (isSeries ? "/series" : "/movies") + '">' + esc(here) + "</a>";
  if (genreQ) inner += '<span class="crumb-sep">\u203A</span><span class="crumb-here">' + esc(genreQ) + "</span>";
  return '<nav class="breadcrumb" aria-label="Breadcrumb" style="padding:0 0 12px">' + inner + "</nav>";
}

function select(name, label, values, allLabel, selected) {
  const sel = String(selected || "").trim().toLowerCase();
  const opts = ['<option value="">' + allLabel + "</option>"].concat((values || []).map(function (v) {
    const on = sel && String(v).toLowerCase() === sel ? " selected" : "";
    return '<option value="' + esc(v) + '"' + on + ">" + esc(v) + "</option>";
  })).join("");
  return '<select id="f-' + name + '" name="' + name + '" aria-label="' + label + '">' + opts + "</select>";
}

const SORTS = [["recent", "All (Newest)"], ["popular", "Most Popular"], ["rated", "Top Rated"], ["az", "A \u2013 Z"]];

async function catalogPage(req, forceType, copy) {
  const cat = await ssr.catalog();
  const counts = { movies: cat.movies.length, series: cat.series.length, total: cat.rows.length };

  const sp = req.nextUrl.searchParams;
  const barePath = forceType === "series" ? "/series" : "/movies";

  /* Active filters — read every accepted param name (new long forms and the
     legacy short forms the SPA chips and old links used). */
  const genreQ = String(sp.get("genre") || sp.get("g") || "").trim();
  const interpQ = String(sp.get("interpreter") || sp.get("dubber") || sp.get("d") || "").trim();
  const yearQ = String(sp.get("year") || sp.get("y") || "").trim();
  const countryQ = String(sp.get("country") || sp.get("c") || "").trim();
  const q = String(sp.get("q") || "").trim();
  const sortRaw = String(sp.get("sort") || "recent").trim();
  const sort = SORTS.some(function (s) { return s[0] === sortRaw; }) ? sortRaw : "recent";

  let pool = forceType === "series" ? cat.series : cat.movies;
  const opts = ssr.options(pool);

  /* Case-insensitive partial matches, mirroring Supabase ilike semantics:
     "Action" matches "Action, Sci-Fi", and interpreter names match on any
     substring so casing differences never drop a title. */
  if (genreQ) {
    const matches = ssr.genreMatchList(genreQ);
    pool = pool.filter(function (m) {
      return ssr.genreList(m).some(function (x) {
        const xl = String(x).toLowerCase();
        return matches.some(function (a) { return xl.indexOf(a) !== -1; });
      });
    });
  }
  if (interpQ) {
    const dl = interpQ.toLowerCase();
    pool = pool.filter(function (m) { return String(m.dubber || "").toLowerCase().indexOf(dl) !== -1; });
  }
  if (yearQ) pool = pool.filter(function (m) { return String(m.year) === yearQ; });
  if (countryQ) {
    pool = pool.filter(function (m) {
      return ssr.countryList(m).some(function (x) { return x.toLowerCase() === countryQ.toLowerCase(); });
    });
  }

  /* q + sort run through the shared engine (same semantics as /search). */
  const list = ssr.filterSort(pool, { q: q, sort: sort }, forceType);

  const pages = Math.max(1, Math.ceil(list.length / ssr.PAGE_SIZE));
  let page = parseInt(sp.get("page"), 10) || 1;
  if (page < 1) page = 1;
  if (page > pages) page = pages;
  const first = list.slice((page - 1) * ssr.PAGE_SIZE, page * ssr.PAGE_SIZE);
  const total = list.length;

  /* Param-preserving URL helpers: pagination and sort links keep every
     active filter (?genre=Action&sort=popular&page=2). */
  function baseParams() {
    const o = {};
    if (genreQ) o.genre = genreQ;
    if (interpQ) o.interpreter = interpQ;
    if (yearQ) o.year = yearQ;
    if (countryQ) o.country = countryQ;
    if (q) o.q = q;
    if (sort && sort !== "recent") o.sort = sort;
    return o;
  }
  function hrefWith(extra) {
    const o = baseParams();
    Object.keys(extra || {}).forEach(function (k) {
      if (extra[k]) o[k] = extra[k];
    });
    const s = new URLSearchParams(o).toString();
    return barePath + (s ? "?" + s : "");
  }

  const sortBtns = SORTS.map(function (s) {
    const active = s[0] === sort;
    const o = baseParams();
    if (s[0] !== "recent") o.sort = s[0];
    else delete o.sort;
    const os = new URLSearchParams(o).toString();
    return '<a class="filters-btn' + (active ? " active" : "") + '" data-sort="' + s[0] + '" href="' + esc(barePath + (os ? "?" + os : "")) + '">' + s[1] + "</a>";
  }).join("");

  const filterForm = '<form class="filters" id="filterForm" action="' + barePath + '" method="get">' +
    '<input type="hidden" id="f-sort" name="sort" value="' + esc(sort) + '">' +
    select("genre", "Genre", opts.genres, "All Genres", genreQ) +
    select("year", "Year", opts.years, "All Years", yearQ) +
    select("country", "Country", opts.countries, "All Countries", countryQ) +
    select("interpreter", "Interpreter", opts.dubbers, "All Interpreters", interpQ) +
    '<button type="submit">Apply</button>' +
    '<a class="filters-btn" id="clearFilters" href="' + barePath + '">Clear filters</a>' +
    "</form>";
  /* Sort chips sit outside the form so they never fight the selects. */
  const sortRow = '<div class="filters">' + sortBtns + "</div>";

  const grid = first.length
    ? '<div class="grid" id="catalogGrid">' + first.map(function (m) { return C.cardFor(m, cat.dubberMap, "grid"); }).join("") + "</div>"
    : '<div style="padding:40px 30px;color:#999">No titles match these filters yet.</div>';

  /* Load More: the React island (src/components/CatalogGridLoadMore.js) portals
     into #catalogLoadMore and appends further pages from /api/catalog. The
     noscript link keeps crawlers able to follow paginated URLs. Deep links to
     ?page=N (N > 1) keep the classic prev/next pager so they stay correct. */
  let pager = "";
  if (page === 1 && total > first.length) {
    const o = baseParams();
    o.page = "2";
    const nextHref = barePath + "?" + new URLSearchParams(o).toString();
    pager = '<div id="catalogLoadMore" data-total="' + total + '" data-initial="' + first.length + '">' +
      '<noscript><div class="filters" style="justify-content:center;padding:22px 0 8px">' +
      '<a class="filters-btn load-more" href="' + esc(nextHref) + '">Next Page \u2192</a></div></noscript></div>';
  } else if (page > 1 && pages > 1) {
    pager = '<div class="filters" style="justify-content:center;padding:22px 0 8px">' +
      (page > 1 ? '<a class="filters-btn" href="' + esc(hrefWith({ page: String(page - 1) })) + '">\u2039 Prev</a>' : "") +
      '<span style="color:#999;font-size:13px;font-weight:700;align-self:center">Page ' + page + " / " + pages + "</span>" +
      (page < pages ? '<a class="filters-btn load-more" href="' + esc(hrefWith({ page: String(page + 1) })) + '">Load More \u2193</a>' : "") +
      "</div>";
  }

  const filteredTag = genreQ || interpQ || yearQ || countryQ || q;
  const isSeries = forceType === "series";
  const body = '<div style="padding:25px 30px 0">' + breadcrumb(copy.here, genreQ, isSeries) +
    '<small style="color:#ff2d2d;letter-spacing:2px;font-weight:800">FULL CATALOG</small>' +
    "<h1 style=\"font-size:32px;margin:5px 0\">" + copy.h1 + (genreQ ? " \u00B7 " + esc(genreQ) : "") + (q ? " \u00B7 \u201C" + esc(q) + "\u201D" : "") + " (<span id=\"catalogCount\">" + total + "</span>)</h1>" +
    '<p style="color:#999;font-size:13px">' + copy.tagline + ' \u00B7 <a href="' + copy.crossLink + '" style="color:#ff4d4d;cursor:pointer;font-weight:800">' + copy.crossLabel + "</a>" + (filteredTag ? ' \u00B7 <a href="' + barePath + '" style="color:#ff4d4d;cursor:pointer;font-weight:800">Clear filters \u2715</a>' : "") + "</p></div>" +
    sortRow + filterForm + grid + pager;

  const headExtra = '<style>.filters a.filters-btn,.filters button.filters-btn{background:#181818;color:#ccc;border:1px solid #282828;padding:8px 16px;border-radius:20px;font-size:13px;font-weight:600;cursor:pointer;text-decoration:none;display:inline-block;min-height:36px;line-height:20px}.filters a.filters-btn.active,.filters button.filters-btn.active{background:#e50914;color:#fff;border-color:#e50914}.filters a.filters-btn:hover,.filters button.filters-btn:hover{border-color:#555;color:#fff}.filters a.filters-btn.active:hover{color:#fff}.filters button.load-more,.filters a.load-more{background:#ff2d2d;color:#fff;border:0;padding:11px 30px;border-radius:22px;font-size:14px;font-weight:800;cursor:pointer;text-decoration:none}.filters button.load-more:hover,.filters a.load-more:hover{background:#ff4d4d}</style>';

  const hubLabel = isSeries ? "Series" : "Movies";
  let pageTitle;
  if (genreQ) {
    pageTitle = genreQ + (isSeries ? " Series & Seasons | Camaflix Films" : " Movies | Watch Online | Camaflix Films");
  } else if (q) {
    const qTitle = String(q).replace(/\b\w/g, (c) => c.toUpperCase());
    pageTitle = "Search: " + qTitle + " | " + hubLabel + " | Camaflix Films";
  } else if (sort === "popular") {
    pageTitle = (isSeries ? "Most Popular Series & Seasons | Camaflix Films" : "Most Popular Movies | Watch Online | Camaflix Films");
  } else {
    pageTitle = copy.title + " | Camaflix Films";
  }
  const pageDesc = genreQ
    ? "Browse " + genreQ + (isSeries ? " series" : " movies") + " Agasobanuye on Camaflix Films — watch and download free in HD."
    : copy.desc;

  const html = renderPage({
    title: pageTitle,
    description: pageDesc,
    url: SITE + barePath,
    active: forceType === "series" ? "series" : "movies",
    body: body, counts: counts, headExtra: headExtra,
    bgImage: first.length && first[0].img ? posterFor(first[0].img, 400) : ""
  });
  return { html: html, cache: 0 };
}

module.exports = { catalogPage };
