let currentMovieSort = "recent";
function renderMovies() {
  const gEl = document.getElementById("mGenre");
  if (!gEl) return;
  const g = gEl.value;
  const yEl = document.getElementById("mYear");
  const cEl = document.getElementById("mCountry");
  const dEl = document.getElementById("mDubber");
  const y = yEl ? yEl.value : "";
  const c = cEl ? cEl.value : "";
  const d = dEl ? dEl.value : "";
  
  let list = MOVIES.filter(m => 
    (!g || movieGenreList(m).some(x => x.toLowerCase() === g.toLowerCase())) && 
    (!y || String(m.year) === y) && 
    (!c || movieCountryList(m).some(x => countryKey(x) === countryKey(c))) && 
    (!d || (m.dubber && sameName(m.dubber, d)))
  );
  if (activePageId() === "genrePage" && currentGenrePageName) {
    const gName = currentGenrePageName.toLowerCase();
    list = list.filter(m => movieGenreList(m).some(x => x.toLowerCase() === gName));
  }
  
  const pageId = activePageId();
  if (pageId === "series") list = list.filter(m => m.type === "series");
  else if (pageId === "movies") list = list.filter(m => m.type !== "series");
  if (currentMovieSort === "recent") list.sort((a, b) => {
    /* "Recent" = newest release year first (2026, 2025, ...), upload time only breaks ties. */
    const ya = parseInt(a.year, 10) || 0;
    const yb = parseInt(b.year, 10) || 0;
    if (yb !== ya) return yb - ya;
    return (Date.parse(b.created_at || b.added_at || "") || 0) - (Date.parse(a.created_at || a.added_at || "") || 0);
  });
  if (currentMovieSort === "popular") list.sort((a, b) => (b.views || 0) - (a.views || 0));
  if (currentMovieSort === "rated") list.sort((a, b) => displayRating(b).avg - displayRating(a).avg);
  
  moviesFiltered = list;
  moviesShown = MOVIES_PAGE_SIZE;
  paintMovies();
  syncMoviesUrl();
}

const MOVIES_PAGE_SIZE = 24;
let moviesFiltered = [];
let moviesShown = MOVIES_PAGE_SIZE;

function paintMovies() {
  const grid = document.getElementById("moviesGrid");
  if (!grid) return;
  const shown = moviesFiltered.slice(0, moviesShown);
  grid.innerHTML = moviesFiltered.length
    ? shown.map(card).join("") + (moviesFiltered.length > moviesShown ? `<button class="load-more" onclick="loadMoreMovies()">Load more ↓</button>` : "")
    : `<div class="empty-state">No movies found for this filter combination.<br><small style="color:#999">The catalog has ${MOVIES.length} titles — some filters don't match together (e.g. Series + a country that has no series yet).</small><br><button class="load-more" style="margin-top:14px" onclick="clearAllFilters()">${icon("x", 12)} Clear all filters</button></div>`;
}

function loadMoreMovies() {
  moviesShown += MOVIES_PAGE_SIZE;
  paintMovies();
}

function viewAllMovies(sort) {
  if (sort === "series") { show("series"); return; }
  show("movies");
  const buttons = document.querySelectorAll("#moviesFilters button");
  let target = null;
  buttons.forEach(b => { const oc = (b.getAttribute && b.getAttribute("onclick")) || ""; if (oc.indexOf("sortMovies('" + sort + "'") !== -1) target = b; });
  sortMovies(sort, target);
}

function clearAllFilters() {
  ["mGenre","mYear","mCountry","mDubber"].forEach(id => {
    const sel = document.getElementById(id);
    if (sel) sel.value = "";
  });
  document.querySelectorAll("#moviesFilters button").forEach((b, i) => {
    b.classList.toggle("active", i === 0);
  });
  currentMovieSort = "recent";
  renderMovies();
}

function sortMovies(type, btn) {
  document.querySelectorAll("#moviesFilters button").forEach(b => b.classList.remove("active"));
  if(btn) btn.classList.add("active");
  currentMovieSort = type;
  renderMovies();
}

function filterSeriesTab() {
  show("series");
}

let currentGenrePageName = "";
let suspendedGenre = null;
function mountCatalog(mountId, mode) {
  if (typeof ensureFullCatalog === "function") { try { ensureFullCatalog(); } catch (eFC) {} }
  const bar = document.getElementById("moviesFilters");
  const grid = document.getElementById("moviesGrid");
  const mount = document.getElementById(mountId);
  if (!mount || !bar || !grid) return;
  mount.appendChild(bar);
  mount.appendChild(grid);
  const gSel = document.getElementById("mGenre");
  const gWrap = document.getElementById("mGenreWrap");
  if (gSel && gWrap) {
    if (mode === "genre") {
      if (suspendedGenre === null) suspendedGenre = gSel.value;
      if (currentGenrePageName) {
        const opt = [...gSel.options].find(o => o.value.toLowerCase() === currentGenrePageName.toLowerCase());
        if (opt) gSel.value = opt.value;
      }
      gWrap.style.display = "none";
    } else {
      gWrap.style.display = "";
      if (suspendedGenre !== null) {
        const opt = [...gSel.options].find(o => o.value.toLowerCase() === String(suspendedGenre).toLowerCase());
        gSel.value = opt ? opt.value : "";
        suspendedGenre = null;
      }
    }
  }
  paintGenreChips();
}
function paintGenreChips() {
  const cur = activePageId() === "genrePage" ? String(currentGenrePageName || "").toLowerCase() : "";
  document.querySelectorAll(".gchipStrip").forEach(el => {
    el.innerHTML = allGenres().map(g => {
      const n = MOVIES.filter(m => movieGenreList(m).some(x => x.toLowerCase() === g.toLowerCase())).length;
      const safe = String(g).replace(/'/g, "\'");
      return `<a class="gchip${String(g).toLowerCase() === cur ? " active" : ""}" href="/movies?genre=${encodeURIComponent(g)}">${escapeHtml(g)}<span>${n}</span></a>`;
    }).join("");
  });
}
function closeGenreMenu() {
  const menu = document.getElementById("genreMenu");
  if (menu) menu.classList.remove("open");
  const btn = document.getElementById("genreMenuBtn");
  if (btn) btn.classList.remove("active");
}
function toggleGenreMenu(e) {
  if (e) e.stopPropagation();
  const menu = document.getElementById("genreMenu");
  if (!menu) return;
  const open = menu.classList.toggle("open");
  const btn = document.getElementById("genreMenuBtn");
  if (btn) btn.classList.toggle("active", open);
  if (open) paintGenreChips();
}
document.addEventListener("click", e => {
  const menu = document.getElementById("genreMenu");
  if (!menu || !menu.classList.contains("open")) return;
  if (menu.contains(e.target)) return;
  if (e.target && e.target.closest && e.target.closest("#genreMenuBtn")) return;
  closeGenreMenu();
});
document.addEventListener("keydown", e => {
  if (e.key === "Escape") {
    const menu = document.getElementById("genreMenu");
    closeGenreMenu();
  }
});
function openGenrePage(name) {
  const menu = document.getElementById("genreMenu");
  closeGenreMenu();
  const clean = String(name || "").trim();
  if (!clean) return;
  window.location.href = "/movies?genre=" + encodeURIComponent(clean);
}
function openGenrePageLegacy(name) {
  const menu = document.getElementById("genreMenu");
  closeGenreMenu();
  const clean = String(name || "").trim();
  if (!clean) return;
  currentGenrePageName = clean;
  show("genrePage");
  const head = document.getElementById("genrePageHead");
  const sub = document.getElementById("genrePageSub");
  const n = MOVIES.filter(m => movieGenreList(m).some(x => x.toLowerCase() === clean.toLowerCase())).length;
  if (head) head.innerText = clean;
  if (sub) sub.innerHTML = n + " title" + (n === 1 ? "" : "s") + " \u2022 <a href=\"/movies\" onclick=\"event.preventDefault();show('movies')\" style=\"color:#ff4d4d;cursor:pointer;font-weight:800\">" + icon("film", 13) + " All Movies \u2192</a> \u2022 <a href=\"/series\" onclick=\"event.preventDefault();show('series')\" style=\"color:#ff4d4d;cursor:pointer;font-weight:800\">" + icon("tv", 13) + " Series \u2192</a>";
  renderMovies();
  paintGenreChips();
}
function updateGenreUrl() {
  /* On real pages (/genre/<slug>, /movies, ...) keep the clean path — only
     swap the query so filters stay shareable; never rewrite to a /#hash. */
  const pathNow = window.location.pathname || "/";
  const u = new URL(moviesUrlForFilters(), window.location.origin);
  const target = pathNow === "/" ? (u.pathname + u.search + u.hash) : (pathNow + (u.search || ""));
  if (window.location.pathname + window.location.search + (window.location.hash || "") !== target) history.pushState(null, "", target);
  document.title = moviesPageTitle();
}
function openGenreFromSlug(slug) {
  const clean = String(slug || "").replace(/^-+|-+$/g, "").toLowerCase();
  if (!clean) return false;
  const g = allGenres().find(x => movieSlugFor(x) === clean);
  if (!g) {
    let tries = 0;
    const iv = setInterval(() => {
      const gg = allGenres().find(x => movieSlugFor(x) === clean);
      if (gg || ++tries >= 5) { clearInterval(iv); if (gg) openGenrePage(gg); }
    }, 700);
    return false;
  }
  openGenrePage(g);
  return true;
}
const PAGE_TITLES={home:"Camaflix Films | Watch Movies & Series in Kinyarwanda",movies:"Movies — Watch & Download Free | Camaflix Films",series:"Series & Episodes — Watch Free | Camaflix Films",dubbers:"Interpreters — Kinyarwanda Voice Artists | Camaflix Films",about:"About Us | Camaflix Films",privacy:"Privacy Policy | Camaflix Films",terms:"Terms & Conditions | Camaflix Films",vip:"VIP Subscription | Camaflix Films",vipDash:"My VIP Dashboard | Camaflix Films",tournament:"\ud83c\udfc6 Weekend Tournament | Camaflix Films",watch:"Camaflix Films",favorites:"My List | Camaflix Films"};
function activePageId() { const el = document.querySelector(".page.active"); return el ? el.id : "home"; }
function moviesPageTitle() {
  const val = id => { const el = document.getElementById(id); return el ? (el.value || "").trim() : ""; };
  const g = val("mGenre"), y = val("mYear"), c = val("mCountry"), d = val("mDubber");
  const mid = activePageId();
  const onGenre = mid === "genrePage" && currentGenrePageName;
  const kind = mid === "series" ? "Series" : "Movies";
  const base = mid === "series" ? (PAGE_TITLES.series || "Series & Episodes &mdash; Watch Free | Camaflix Films") : PAGE_TITLES.movies;
  const sortLabel = currentMovieSort === "popular" ? "Most Popular " : currentMovieSort === "rated" ? "Top Rated " : "";
  const bits = [];
  if (onGenre) bits.push(currentGenrePageName + " Movies");
  else if (g) bits.push(g + " " + kind);
  if (y) bits.push(y);
  if (c) bits.push(c);
  if (d) bits.push(d);
  if (!bits.length) return sortLabel ? sortLabel + kind + " | Camaflix Films" : base;
  return sortLabel + bits.join(" | ") + " | Camaflix Films";
}
function moviesUrlForFilters() {
  const val = id => { const el = document.getElementById(id); return el ? (el.value || "").trim() : ""; };
  const p = new URLSearchParams();
  if (val("mGenre") && activePageId() !== "genrePage") p.set("genre", val("mGenre"));
  if (val("mYear")) p.set("year", val("mYear"));
  if (val("mCountry")) p.set("country", val("mCountry"));
  if (val("mDubber")) p.set("dubber", val("mDubber"));
  if (currentMovieSort && currentMovieSort !== "recent") p.set("sort", currentMovieSort);
  const qs = p.toString();
  const mid = activePageId();
  const hash = mid === "series" ? "#series" : mid === "genrePage" ? "#genre-" + (movieSlugFor(currentGenrePageName) || "page") : "#movies";
  return "/" + (qs ? "?" + qs : "") + hash;
}
function syncMoviesUrl() {
  try {
    const midNow = activePageId();
    if (midNow !== "movies" && midNow !== "series" && midNow !== "genrePage") return;
    /* Real pages (/movies, /series, /genre/...) keep their clean URL — a
       refresh must reload the same page, never a /#hash SPA link that bounces
       through the homepage. Only the SPA index uses hash URLs. */
    const pathNow = window.location.pathname || "/";
    if (pathNow !== "/") {
      const u = new URL(moviesUrlForFilters(), window.location.origin);
      const target = pathNow + (u.search || "");
      if (window.location.pathname + window.location.search !== target) history.replaceState(null, "", target);
      return;
    }
    const h = moviesUrlForFilters();
    if (window.location.pathname + window.location.search + (window.location.hash || "") !== h) history.replaceState(null, "", h);
    document.title = moviesPageTitle();
  } catch (e) {}
}
function applyFiltersFromUrl() {
  const p = new URLSearchParams(window.location.search || "");
  const map = { genre: "mGenre", year: "mYear", country: "mCountry", dubber: "mDubber" };
  let touched = false;
  Object.keys(map).forEach(k => {
    const v = (p.get(k) || "").trim();
    if (!v) return;
    const el = document.getElementById(map[k]);
    if (el) {
      const opt = [...el.options].find(o => (o.value || "").toLowerCase() === v.toLowerCase() || (o.text || "").toLowerCase() === v.toLowerCase());
      if (opt) { el.value = opt.value; touched = true; }
    }
  });
  const sort = (p.get("sort") || "").trim();
  if (["popular", "rated"].includes(sort)) {
    currentMovieSort = sort;
    const idx = { popular: 1, rated: 2 }[sort];
    document.querySelectorAll("#moviesFilters button").forEach((b, i) => b.classList.toggle("active", i === idx));
    touched = true;
  }
  if (touched) { renderMovies(); return true; }
  const q = (p.get("q") || "").trim();
  if (q) {
    const inp = document.getElementById("globalSearch");
    if (inp) { inp.value = q; toggleSearchBar(); }
    return true;
  }
  return false;
}
function updateDubberUrl() {
  const el = document.getElementById("dpName");
  const name = el ? el.innerText : "";
  /* Real interpreter pages (/umusobanuzi/<slug>) keep their clean URL — only
     the SPA index uses /#dubber-<slug> links. */
  const pathNow = window.location.pathname || "/";
  const h = pathNow === "/" ? "/#dubber-" + (movieSlugFor(name) || "profile") : pathNow;
  if (window.location.pathname + window.location.hash !== h) history.pushState(null, "", h);
  document.title = name ? name + " | Abasobanuzi | Camaflix Films" : "Interpreter | Camaflix Films";
  try {
    const md = document.querySelector('meta[name="description"]');
    if (md && name) md.setAttribute("content", name + " \u2014 umusobanuzi w'amafilime mu Kinyarwanda kuri Camaflix Films. Reba filime ze zose kubuntu.");
    let canonical = document.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.appendChild(canonical);
    }
    canonical.href = (window.CF_SITE_URL || "https://camaflixfilms.camaradeniyonizeye.workers.dev") + "/dubber/" + (movieSlugFor(name) || "profile");
  } catch (eSeoDub) {}
}
function openDubberFromSlug(slug) {
  const clean = String(slug || "").replace(/^-+|-+$/g, "").toLowerCase();
  const d = DUBBERS.find(x => movieSlugFor(x.name) === clean);
  if (!d) {
    let t = 0;
    const iv = setInterval(() => {
      const dd = DUBBERS.find(x => movieSlugFor(x.name) === clean);
      if (dd || ++t >= 5) { clearInterval(iv); if (dd) openDubber(dd.name); }
    }, 700);
    return false;
  }
  openDubber(d.name);
  return true;
}
