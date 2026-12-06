/* Shared SSR page builder for the /movies and /series catalogs: breadcrumb +
   header + filter form + grid + pagination, all server-rendered. */
const { SITE, esc, renderPage } = require("./layout");
const C = require("./cards");
const ssr = require("./ssr");

const HOME_IC = '<svg class="ic" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9.5 12 3l9 6.5V21a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z"/></svg>';

function breadcrumb(here) {
  return '<nav class="breadcrumb" aria-label="Breadcrumb" style="padding:0 0 12px"><a href="/">' + HOME_IC + " Home</a><span class=\"crumb-sep\">\u203A</span><span class=\"crumb-here\">" + esc(here) + "</span></nav>";
}

function qs(params, overrides) {
  const p = Object.assign({}, params, overrides || {});
  const out = [];
  ["q", "g", "y", "c", "d", "sort", "page"].forEach(function (k) {
    const v = String(p[k] || "").trim();
    if (v && !(k === "page" && Number(v) === 1) && !(k === "sort" && v === "recent")) out.push(encodeURIComponent(k) + "=" + encodeURIComponent(v));
  });
  return out.length ? "?" + out.join("&") : "";
}

function select(name, label, values, current, allLabel) {
  const opts = ['<option value="">' + allLabel + "</option>"].concat((values || []).map(function (v) {
    return '<option value="' + esc(v) + '"' + (String(v) === String(current) ? " selected" : "") + ">" + esc(v) + "</option>";
  })).join("");
  return '<select name="' + name + '" aria-label="' + label + '" onchange="this.form.submit()">' + opts + "</select>";
}

const SORTS = [["recent", "All (Newest)"], ["popular", "Most Popular"], ["rated", "Top Rated"], ["az", "A \u2013 Z"]];

async function catalogPage(req, forceType, copy) {
  const cat = await ssr.catalog();
  const counts = { movies: cat.movies.length, series: cat.series.length, total: cat.rows.length };
  const sp = req.nextUrl.searchParams;
  const params = {
    g: sp.get("g") || "", y: sp.get("y") || "", c: sp.get("c") || "", d: sp.get("d") || "",
    sort: sp.get("sort") || "recent", page: sp.get("page") || "1"
  };
  const pool = forceType === "series" ? cat.series : cat.movies;
  const list = ssr.filterSort(pool, params, forceType);
  const pg = ssr.paginate(list, params);
  const opts = ssr.options(pool);

  const sortBtns = SORTS.map(function (s) {
    const active = params.sort === s[0] ? " active" : "";
    return '<a class="filters-btn' + active + '" href="' + esc(qs(params, { sort: s[0], page: "" })) + '">' + s[1] + "</a>";
  }).join("");

  const filterForm = '<form class="filters" method="get" action="' + (forceType === "series" ? "/series" : "/movies") + '">' +
    ["g", "y", "c", "d", "sort", "page"].map(function (k) { return params[k] ? '<input type="hidden" name="' + k + '" value="' + esc(params[k]) + '">' : ""; }).join("") +
    select("g", "Genre", opts.genres, params.g, "All Genres") +
    select("y", "Year", opts.years, params.y, "All Years") +
    select("c", "Country", opts.countries, params.c, "All Countries") +
    select("d", "Interpreter", opts.dubbers, params.d, "All Interpreters") +
    '<button type="submit">Apply</button>' +
    '<a class="filters-btn" href="' + (forceType === "series" ? "/series" : "/movies") + '">Reset</a>' +
    "</form>";
  /* Sort chips sit outside the GET form so they never fight the selects. */
  const sortRow = '<div class="filters">' + sortBtns + "</div>";

  const grid = pg.total
    ? C.gridFor(pg.slice, cat.dubberMap, "grid")
    : '<div style="padding:40px 30px;color:#999">No titles match these filters yet. <a href="' + (forceType === "series" ? "/series" : "/movies") + '" style="color:#ff4d4d;font-weight:800">Clear filters</a></div>';

  let pager = "";
  if (pg.pages > 1) {
    const parts = [];
    if (pg.page > 1) parts.push('<a class="load-more" href="' + esc(qs(params, { page: String(pg.page - 1) })) + '">\u2190 Prev</a>');
    parts.push('<span style="color:#999;font-weight:700;align-self:center">Page ' + pg.page + " of " + pg.pages + "</span>");
    if (pg.page < pg.pages) parts.push('<a class="load-more" href="' + esc(qs(params, { page: String(pg.page + 1) })) + '">Next \u2192</a>');
    pager = '<div class="filters" style="justify-content:center">' + parts.join("") + "</div>";
  }

  const body = '<div style="padding:25px 30px 0">' + breadcrumb(copy.here) +
    '<small style="color:#ff2d2d;letter-spacing:2px;font-weight:800">FULL CATALOG</small>' +
    "<h1 style=\"font-size:32px;margin:5px 0\">" + copy.h1 + " (" + pg.total + ")</h1>" +
    '<p style="color:#999;font-size:13px">' + copy.tagline + ' \u00B7 <a href="' + copy.crossLink + '" style="color:#ff4d4d;cursor:pointer;font-weight:800">' + copy.crossLabel + "</a></p></div>" +
    sortRow + filterForm + grid + pager;

  const headExtra = '<style>.filters a.filters-btn{background:#181818;color:#ccc;border:1px solid #282828;padding:8px 16px;border-radius:20px;font-size:13px;font-weight:600;cursor:pointer;text-decoration:none;display:inline-block;min-height:36px;line-height:20px}.filters a.filters-btn.active{background:#fff;color:#000;border-color:#fff}.filters a.filters-btn:hover{border-color:#555;color:#fff}.filters a.load-more{text-decoration:none;display:inline-block}</style>';
  const html = renderPage({
    title: copy.title + " (" + pg.total + ") | Camaflix Films",
    description: copy.desc,
    url: SITE + (forceType === "series" ? "/series" : "/movies"),
    active: forceType === "series" ? "series" : "movies",
    body: body, counts: counts, headExtra: headExtra
  });
  return { html: html, cache: 300 };
}

module.exports = { catalogPage, qs };
