/* Shared SSR page builder for the /movies and /series catalogs: breadcrumb +
   header + filter form + grid + Load More, all server-rendered.

   NO pagination and NO query-string URLs: /movies and /series are always
   clean. The first PAGE_SIZE titles are server-rendered; "Load More" appends
   the next batch in place via /api/catalog-batch; the filter form only fires
   on its Apply button (cleared by Clear filters) and replaces the grid via
   the same endpoint. Any legacy URL that still carries ?g=...&page=2 is
   301-redirected to the bare path so old links become clean too. */
const { SITE, esc, renderPage, posterFor } = require("./layout");
const C = require("./cards");
const ssr = require("./ssr");

const HOME_IC = '<svg class="ic" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9.5 12 3l9 6.5V21a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z"/></svg>';

function breadcrumb(here) {
  return '<nav class="breadcrumb" aria-label="Breadcrumb" style="padding:0 0 12px"><a href="/">' + HOME_IC + " Home</a><span class=\"crumb-sep\">\u203A</span><span class=\"crumb-here\">" + esc(here) + "</span></nav>";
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

  /* CLEAN URLS, ALWAYS: any legacy ?g=&page=2 style URL is redirected to the
     bare path. The page itself never renders from query state. */
  const sp = req.nextUrl.searchParams;
  let hasQuery = false;
  ["q", "g", "y", "c", "d", "sort", "page"].forEach(function (k) { if (String(sp.get(k) || "").trim()) hasQuery = true; });
  const barePath = forceType === "series" ? "/series" : "/movies";
  if (hasQuery) return { redirect: barePath };

  let pool = forceType === "series" ? cat.series : cat.movies;
  /* Genre chips and legacy links arrive as /movies?genre=Action (the SPA chip
     markup uses ?genre=). Honor it instead of dropping it: pre-filter the pool
   server-side AND pre-select the genre in the dropdown so every "Load More"
   and sort batch keeps the filter (the client reads it from the select). */
  const genreQ = String(sp.get("genre") || "").trim();
  if (genreQ) {
    pool = pool.filter(function (m) {
      return ssr.genreList(m).some(function (x) { return x.toLowerCase() === genreQ.toLowerCase(); });
    });
  }
  const first = ssr.filterSort(pool, { sort: "recent" }, forceType).slice(0, ssr.PAGE_SIZE);
  const total = pool.length;
  const opts = ssr.options(pool);

  const sortBtns = SORTS.map(function (s) {
    const active = s[0] === "recent" ? " active" : "";
    return '<button type="button" class="filters-btn' + active + '" data-sort="' + s[0] + '">' + s[1] + "</button>";
  }).join("");

  const filterForm = '<form class="filters" id="filterForm" action="' + barePath + '" method="get">' +
    '<input type="hidden" id="f-sort" name="sort" value="recent">' +
    select("g", "Genre", opts.genres, "All Genres", genreQ) +
    select("y", "Year", opts.years, "All Years") +
    select("c", "Country", opts.countries, "All Countries") +
    select("d", "Interpreter", opts.dubbers, "All Interpreters") +
    '<button type="submit">Apply</button>' +
    '<button type="button" id="clearFilters">Clear filters</button>' +
    "</form>";
  /* Sort chips sit outside the form so they never fight the selects. */
  const sortRow = '<div class="filters">' + sortBtns + "</div>";

  const grid = first.length
    ? '<div class="grid" id="catalogGrid">' + first.map(function (m) { return C.cardFor(m, cat.dubberMap, "grid"); }).join("") + "</div>"
    : '<div style="padding:40px 30px;color:#999">No titles available yet.</div>';

  const loadMore = total > first.length
    ? '<div style="display:flex;justify-content:center;padding:22px 0 8px"><button type="button" class="load-more" id="loadMoreBtn">Load More \u2193</button></div>'
    : "";

  const body = '<div style="padding:25px 30px 0">' + breadcrumb(copy.here) +
    '<small style="color:#ff2d2d;letter-spacing:2px;font-weight:800">FULL CATALOG</small>' +
    "<h1 style=\"font-size:32px;margin:5px 0\">" + copy.h1 + (genreQ ? " \u00B7 " + esc(genreQ) : "") + " (<span id=\"catalogCount\">" + total + "</span>)</h1>" +
    '<p style="color:#999;font-size:13px">' + copy.tagline + ' \u00B7 <a href="' + copy.crossLink + '" style="color:#ff4d4d;cursor:pointer;font-weight:800">' + copy.crossLabel + "</a></p></div>" +
    sortRow + filterForm + grid + loadMore;

  const clientJs = '<script>(function(){' +
    'var TYPE="' + (forceType === "series" ? "series" : "movie") + '";' +
    'var PAGE=' + ssr.PAGE_SIZE + ";" +
    'var grid=document.getElementById("catalogGrid");' +
    'var btn=document.getElementById("loadMoreBtn");' +
    'var countEl=document.getElementById("catalogCount");' +
    'var form=document.getElementById("filterForm");' +
    'var sortField=document.getElementById("f-sort");' +
    'var offset=' + first.length + ";" +
    'var busy=false;' +
    'function vals(){return{g:(document.getElementById("f-g")||{}).value||"",y:(document.getElementById("f-y")||{}).value||"",c:(document.getElementById("f-c")||{}).value||"",d:(document.getElementById("f-d")||{}).value||"",sort:sortField?sortField.value:"recent"};}' +
    'function fetchBatch(off,mode){' +
      'if(busy)return;busy=true;' +
      'var v=vals();' +
      'var label=btn?btn.textContent:"";' +
      'if(btn&&mode==="more"){btn.textContent="Loading \\u2026";btn.disabled=true;}' +
      'var q="/api/catalog-batch?type="+TYPE+"&offset="+off+"&g="+encodeURIComponent(v.g)+"&y="+encodeURIComponent(v.y)+"&c="+encodeURIComponent(v.c)+"&d="+encodeURIComponent(v.d)+"&sort="+encodeURIComponent(v.sort);' +
      'fetch(q).then(function(r){return r.json();}).then(function(d){' +
        'if(mode==="more"){if(d.cards)grid.insertAdjacentHTML("beforeend",d.cards);offset=d.shown;}else{grid.innerHTML=d.cards;offset=d.shown;}' +
        'if(countEl)countEl.textContent=d.total;' +
        'if(btn){btn.style.display=d.hasMore?"":"none";btn.textContent=label;btn.disabled=false;}' +
      '}).catch(function(){if(btn){btn.textContent=label;btn.disabled=false;}})' +
      '.finally(function(){busy=false;});' +
    '}' +
    'if(btn)btn.addEventListener("click",function(){fetchBatch(offset,"more");});' +
    'form.addEventListener("submit",function(e){e.preventDefault();offset=0;fetchBatch(0,"replace");});' +
    'document.getElementById("clearFilters").addEventListener("click",function(){' +
      '["f-g","f-y","f-c","f-d"].forEach(function(id){var el=document.getElementById(id);if(el)el.value="";});' +
      'if(sortField)sortField.value="recent";' +
      'document.querySelectorAll("[data-sort]").forEach(function(b){b.classList.toggle("active",b.getAttribute("data-sort")==="recent");});' +
      'offset=0;fetchBatch(0,"replace");' +
    '});' +
    'document.querySelectorAll("[data-sort]").forEach(function(b){b.addEventListener("click",function(){' +
      'document.querySelectorAll("[data-sort]").forEach(function(x){x.classList.remove("active");});' +
      'b.classList.add("active");if(sortField)sortField.value=b.getAttribute("data-sort");' +
      'offset=0;fetchBatch(0,"replace");' +
    '});});' +
    '})();</script>';

  const headExtra = '<style>.filters a.filters-btn,.filters button.filters-btn{background:#181818;color:#ccc;border:1px solid #282828;padding:8px 16px;border-radius:20px;font-size:13px;font-weight:600;cursor:pointer;text-decoration:none;display:inline-block;min-height:36px;line-height:20px}.filters button.filters-btn.active{background:#fff;color:#000;border-color:#fff}.filters button.filters-btn:hover{border-color:#555;color:#fff}.filters button.load-more{background:#ff2d2d;color:#fff;border:0;padding:11px 30px;border-radius:22px;font-size:14px;font-weight:800;cursor:pointer}.filters button.load-more:hover{background:#ff4d4d}.filters button.load-more:disabled{opacity:.6;cursor:default}</style>' + clientJs;
  const html = renderPage({
    title: (genreQ ? genreQ + " " : "") + copy.title + " (" + total + ") | Camaflix Films",
    description: copy.desc,
    url: SITE + barePath,
    active: forceType === "series" ? "series" : "movies",
    body: body, counts: counts, headExtra: headExtra,
    bgImage: first.length && first[0].img ? posterFor(first[0].img, 400) : ""
  });
  return { html: html, cache: 300 };
}

module.exports = { catalogPage };
