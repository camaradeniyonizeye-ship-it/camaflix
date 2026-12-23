const DEFAULT_MOVIES = [
  {
    id: 1001,
    title: "Let's Fight Ghost",
    type: "series",
    year: 2021,
    genre: "Fantasy",
    genres: ["Fantasy", "Horror", "Comedy", "Kinyarwanda"],
    country: "South Korea",
    dubber: "Rocky Kimomo",
    rating: 9.3,
    views: 0,
    desc: "Bong Pal can see ghosts. He makes money by fighting them and sending them away. One day he meets Hyun Ji — a beautiful ghost girl who died at 19 and lost all her memories.",
    img: "https://www.themoviedb.org/t/p/w600_and_h900_face/wopA6Vy6cxsgj3Pvnxh6jZ7NZXS.jpg",
    telegramUrl: "https://t.me/camaflixmovie/3?embed=1&dark=1",
    episodes: [{num: 1, title: "Episode 1", url: "https://t.me/camaflixmovie/3?embed=1&dark=1"}],
    watchUrl: "https://t.me/camaflixmovie/3?embed=1&dark=1",
    downloadUrl: "https://t.me/camaflixmovie/3"
  },
  {
    id: 1002,
    title: "Back on Society",
    type: "movie",
    year: 2025,
    genre: "Action",
    genres: ["Action", "Crime", "Drama"],
    country: "Rwanda",
    dubber: "Junior Giti",
    rating: 8.5,
    views: 0,
    watchUrl: "https://drive.google.com/file/d/1Z-jhIqly_a_Q2zJi0rkRW04TqLizi5As/preview",
    downloadUrl: "https://drive.google.com/uc?export=download&id=1Z-jhIqly_a_Q2zJi0rkRW04TqLizi5As",
    img: "https://www.themoviedb.org/t/p/w600_and_h900_face/wNWiCtt6ELBz9y1W0xTwCEavBrX.jpg",
    desc: "Back on Society — Full movie in Kinyarwanda. Junior Giti"
  }
];

/* Known catalog totals: painted into the nav badges and About stats the
   instant any page boots — even before the full catalog finishes loading —
   so visitors never see a tiny "1 title" catalog. Seeded from the last full
   load (localStorage), then refreshed with a fast Supabase exact-count probe
   that returns totals without downloading rows. */
window.KNOWN_COUNTS = (function () {
  try {
    const c = JSON.parse(localStorage.getItem("camaflix_counts_cache_v1"));
    if (c && (c.total || 0) > 0) return { movies: c.movies || 0, series: c.series || 0, dubbers: c.dubbers || 0, total: c.total || 0, final: false };
  } catch (eKC) {}
  return { movies: 0, series: 0, dubbers: 0, total: 0, final: false };
})();
window.CATALOG_FINAL = false;
/* Watch pages (server-rendered /watch/... hydrated by the SPA) carry no home
   grids — the heavy catalog rendering is skipped there so taps respond fast. */
function isWatchPath() {
  try { return (window.location.pathname || "").indexOf("/watch/") === 0; } catch (eWP) { return false; }
}
function countsSave() {
  const k = window.KNOWN_COUNTS;
  try { localStorage.setItem("camaflix_counts_cache_v1", JSON.stringify({ movies: k.movies, series: k.series, dubbers: k.dubbers, total: k.total, ts: Date.now() })); } catch (eKC) {}
}
/* SERVER-SEEDED COUNTS: the top-nav badges (Movies / Series / Interpreters)
   must never render 0 or flash while the full catalog is still paginating.
   /api/catalog-stats answers with edge-cached server-side totals (s-maxage=300)
   and built-in fallbacks, so even a Supabase cold start cannot blank the nav. */
function countsFromServer() {
  if (window.CATALOG_FINAL || (window.KNOWN_COUNTS && window.KNOWN_COUNTS.total > 0)) return;
  (async () => {
    try {
      const r = await fetch("/api/catalog-stats", { headers: { accept: "application/json" } });
      if (!r.ok) return;
      const s = await r.json();
      if (!s || !(s.total > 0) || window.CATALOG_FINAL) return;
      const k = window.KNOWN_COUNTS;
      k.movies = Math.max(k.movies || 0, s.movies || 0);
      k.series = Math.max(k.series || 0, s.series || 0);
      k.dubbers = Math.max(k.dubbers || 0, s.interpreters || 0);
      k.total = Math.max(k.total || 0, s.total || 0);
      countsSave();
      if (typeof renderAllCatalogs === "function") { try { renderAllCatalogs(); } catch (eRAC) {} }
    } catch (eStats) {}
  })();
}

function countsRefresh() {
  if (!_supabase || window.CATALOG_FINAL) { if (!_supabase) countsFromServer(); return; }
  countsFromServer();
  (async () => {
    let total = 0, series = 0, moviesOnly = 0;
    try {
      const r1 = await _supabase.from("movies").select("id", { count: "exact", head: true });
      total = r1.count || 0;
      moviesOnly = total;
      /* Split tables: count series from the dedicated `series` table, falling
         back to the movies type filter while the table does not exist yet. */
      const r2 = await _supabase.from("series").select("id", { count: "exact", head: true });
      if (!r2.error) series = r2.count || 0;
      else {
        const r3 = await _supabase.from("movies").select("id", { count: "exact", head: true }).eq("type", "series");
        series = r3.count || 0;
        moviesOnly = Math.max(0, total - series);
      }
    } catch (eKC) { return; }
    if (!total) { countsFromServer(); return; }
    const k = window.KNOWN_COUNTS;
    k.movies = Math.max(k.movies, moviesOnly);
    k.series = Math.max(k.series, series);
    k.total = Math.max(k.total, total);
    countsSave();
    if (!window.CATALOG_FINAL && typeof renderAllCatalogs === "function") { try { renderAllCatalogs(); } catch (eKC) {} }
  })();
}

/* HARD RESET: the site always matches the database. Every boot paginates the
   whole movies table (no row caps, no time windows, no stale-cache paints);
   the localStorage copy is a last-resort OFFLINE fallback only, under a new
   cache key so a poisoned old cache can never paint a shrunken catalog.
   5G-fast: the boot download carries every card/watch field EXCEPT episodes,
   which are 57% of the raw catalog JSON — they arrive in a background pass
   (loadEpisodesInBackground) and watch pages hydrate the one row they need. */
const CATALOG_FIELDS = "id,title,type,year,genre,genres,country,countries,dubber,rating,views,img,desc,watchUrl,downloadUrl,downloadOverride,telegramUrl,trailer,coming_soon,created_at,vip_url";
/* Rows inserted while a paginated load is running shift every id-desc page
   offset, so the newest titles can come back on several pages (the "same
   card 20x" bug). Dedupe by id everywhere rows are merged or painted. */
function dedupeById(rows) {
  if (!Array.isArray(rows)) return rows || [];
  const seen = new Set();
  const out = [];
  for (const r of rows) {
    if (r && r.id != null) {
      const k = "id:" + r.id;
      if (seen.has(k)) continue;
      seen.add(k);
    }
    out.push(r);
  }
  return out;
}
async function loadMoviesFromCloud() {
  const localExtras = JSON.parse(localStorage.getItem("camaflix_local_movies_v1")) || [];
  countsRefresh();
  const paint = (rows0, isFinal) => {
    const rows = dedupeById(rows0);
    MOVIES = [...localExtras, ...rows].map(m => ({
      ...m,
      dubber: canonicalDubberName(m.dubber),
      dubbers: Array.isArray(m.dubbers) ? m.dubbers.map(canonicalDubberName) : m.dubbers
    }));
    if (isFinal) {
      window.CATALOG_FINAL = true;
      window.KNOWN_COUNTS.movies = rows.filter(r => String(r.type || "").toLowerCase() !== "series").length;
      window.KNOWN_COUNTS.series = rows.length - window.KNOWN_COUNTS.movies;
      window.KNOWN_COUNTS.total = rows.length;
      countsSave();
    }
    syncDubbersList();
    syncGenreDropdowns();
    syncCountryDropdowns();
    syncYearDropdown();
    applyFiltersFromUrl();
    /* renderAllCatalogs lives in 07-admin (owner tooling, NOT in the public
       CORE loader list) - guard it so a missing owner module can never throw
       a ReferenceError that kills paint() before the hero slideshow starts. */
    if (typeof renderAllCatalogs === "function") { try { renderAllCatalogs(); } catch (eRAC) {} }
    if (!isWatchPath()) initHeroSlideshow();
    if (typeof refreshAdminUI === "function") refreshAdminUI();
  };
  /* OSHAKUR-STYLE FIRST PAINT: pull the newest rows from the edge-cached
     /boot-catalog endpoint in ONE request (see api/page/[section].js home)
     and paint the grid + hero immediately — instead of waiting for the full
     4-page Supabase pagination below. The full load still runs exactly as
     always and repaints when it lands (same rendering, fresher data). */
  (async function bootFromServer() {
    try {
      const r = await fetch("/boot-catalog", { headers: { accept: "application/json" } });
      if (!r.ok) return;
      const bootRows = await r.json();
      if (!Array.isArray(bootRows) || !bootRows.length || window.__bootRowsPainted || window.CATALOG_FINAL) return;
      window.__bootRowsPainted = true;
      paint(bootRows, false);
    } catch (eBoot) {}
  })();
  if (!_supabase) {
    window.CATALOG_FINAL = true;
    paint(DEFAULT_MOVIES, false);
    loadEngagementFromCloud();
    return;
  }
  /* EGRESS GUARD: Supabase free tier allows only 5 GB/month of egress and a
     full catalog read (plus the episodes backfill) costs ~5 MB per session.
     When this browser already holds a fresh catalog snapshot (under 6 hours
     old) paint it as final and skip the cloud pagination entirely; the next
     refresh happens on a later visit, exactly like a native app. */
  try {
    const cachedAt = Number(localStorage.getItem("camaflix_movies_cache_v4_ts")) || 0;
    const cachedRows = JSON.parse(localStorage.getItem("camaflix_movies_cache_v4")) || [];
    if (cachedRows.length > 100 && Date.now() - cachedAt < 6 * 60 * 60 * 1000) {
      paint(cachedRows, true);
      return;
    }
  } catch (eFresh) {}
  let fellBack = false;
  try {
    const PAGE = 1000;
    let all = [];
    /* STICKY LOAD-BALANCED READ: pages come from this session's assigned read
       node (Server 1 or a mirror, picked once per device in 00-config.js) with
       automatic failover to the other nodes. Falls back to the classic
       supabase-js path if every node fails. */
    let balancedOk = false;
    try {
      for (let off = 0; ; off += PAGE) {
        const res = await cfBalancedPage("movies", CATALOG_FIELDS, "year.desc.nullslast,created_at.desc.nullslast,id.desc", off, off + PAGE - 1);
        if (!res.rows || !res.rows.length) break;
        all = all.concat(res.rows);
        if (res.rows.length < PAGE) break;
      }
      balancedOk = all.length > 0;
    } catch (eBal) { balancedOk = false; }
    if (!balancedOk) {
      all = [];
      for (let off = 0; ; off += PAGE) {
        const { data: page, error: pageErr } = await _supabase.from('movies')
          .select(CATALOG_FIELDS)
          .order('year', { ascending: false, nullsFirst: false })
          .order('created_at', { ascending: false, nullsFirst: false })
          .order('id', { ascending: false })
          .range(off, off + PAGE - 1);
        if (pageErr || !Array.isArray(page) || !page.length) break;
        all = all.concat(page);
        if (page.length < PAGE) break;
      }
    }
    /* Split tables: merge the rows living in the dedicated `series` table
       (silently skipped while that table does not exist yet). Same balanced
       path — series sessions route to Server 2 / its mirrors. */
    try {
      let seriesRows = [];
      let sBalancedOk = false;
      try {
        for (let off = 0; ; off += PAGE) {
          const res = await cfBalancedPage("series", CATALOG_FIELDS, "year.desc.nullslast,created_at.desc.nullslast,id.desc", off, off + PAGE - 1);
          if (!res.rows || !res.rows.length) break;
          seriesRows = seriesRows.concat(res.rows);
          if (res.rows.length < PAGE) break;
        }
        sBalancedOk = true;
      } catch (eSBal) { sBalancedOk = false; }
      if (!sBalancedOk) {
        seriesRows = [];
        for (let off = 0; ; off += PAGE) {
          const { data: page, error: pageErr } = await _supabase.from('series')
            .select(CATALOG_FIELDS)
            .order('year', { ascending: false, nullsFirst: false })
            .order('created_at', { ascending: false, nullsFirst: false })
            .order('id', { ascending: false })
            .range(off, off + PAGE - 1);
          if (pageErr || !Array.isArray(page) || !page.length) break;
          seriesRows = seriesRows.concat(page);
          if (page.length < PAGE) break;
        }
      }
      if (seriesRows.length) {
        const ids = new Set(seriesRows.map(r => r.id));
        all = all.filter(r => String(r.type || "").toLowerCase() !== "series" && !ids.has(r.id)).concat(seriesRows);
      }
    } catch (eSeries) {}
    if (all.length) {
      all = dedupeById(all);
      try {
        localStorage.setItem("camaflix_movies_cache_v4", JSON.stringify(all));
        localStorage.setItem("camaflix_movies_cache_v4_ts", String(Date.now()));
        localStorage.removeItem("camaflix_movies_cache_v2");
        localStorage.removeItem("camaflix_movies_cache_v1");
      } catch (eQuota) {}
      paint(all, true);
      loadEpisodesInBackground();
    } else {
      fellBack = true;
      const offline = JSON.parse(localStorage.getItem("camaflix_movies_cache_v4")) || [];
      paint(offline.length ? offline : DEFAULT_MOVIES, false);
      window.CATALOG_FINAL = true;
    }
  } catch (err) {
    fellBack = true;
    const offline = JSON.parse(localStorage.getItem("camaflix_movies_cache_v4")) || [];
    paint(offline.length ? offline : DEFAULT_MOVIES, false);
    window.CATALOG_FINAL = true;
  }
  loadEngagementFromCloud();
  if (fellBack && !window.camaflix_cloud_retry) {
    window.camaflix_cloud_retry = true;
    setTimeout(function () { try { loadMoviesFromCloud(); } catch (eRetry) {} }, 6000);
  }
}

/* Episodes are 57% of the raw catalog JSON — too heavy for the boot download.
   They arrive here, right after the grid is already on screen, and restore the
   episode pills, part tabs and card labels; watch pages additionally hydrate
   their own row the moment they open. */
let _episodesLoaded = false;
async function loadEpisodesInBackground() {
  if (_episodesLoaded || !_supabase) return;
  _episodesLoaded = true;
  const run = async () => {
    try {
      const PAGE = 1000;
      let merged = false;
      /* Split tables: episode backfill walks movies AND the dedicated series
         table (the series walk is skipped while the table does not exist). */
      const tables = ["movies", "series"];
      for (const tbl of tables) {
        for (let off = 0; ; off += PAGE) {
          const { data, error } = await _supabase.from(tbl)
            .select("id,episodes").not("episodes", "is", null)
            .order("id", { ascending: false }).range(off, off + PAGE - 1);
          if (error || !Array.isArray(data) || !data.length) break;
          for (const row of data) {
            const m = MOVIES.find(x => x.id === row.id);
            if (m && !Array.isArray(m.episodes) && Array.isArray(row.episodes) && row.episodes.length) m.episodes = row.episodes;
          }
          merged = true;
          if (data.length < PAGE) break;
        }
      }
      /* EGRESS GUARD: persist the episodes-merged catalog back into the
         snapshot so cache-fresh sessions (which skip the cloud pagination)
         still get episode pills, part tabs and card labels offline. Only the
         cloud rows are stored — the localExtras rows are prepended at paint
         time and must never land in the snapshot twice. */
      if (merged) {
        try {
          const extras = (JSON.parse(localStorage.getItem("camaflix_local_movies_v1")) || [])
            .map(m => String(m.title || "").trim().toLowerCase()).filter(Boolean);
          const core = MOVIES.filter(m => m && extras.indexOf(String(m.title || "").trim().toLowerCase()) === -1);
          localStorage.setItem("camaflix_movies_cache_v4", JSON.stringify(core));
          localStorage.setItem("camaflix_movies_cache_v4_ts", String(Date.now()));
        } catch (eQ2) {}
      }
      /* Guarded repaint: renderAllCatalogs lives in 07-admin (owner tooling,
         not in the public CORE loader). Without the guard this silently
         threw and the grid never repainted after episodes landed in the
         background - so the "N Episodes" / "N Parts" poster pills vanished
         on every client-rendered card. */
      if (merged && typeof renderAllCatalogs === "function") { try { renderAllCatalogs(); } catch (eRAC2) {} }
    } catch (eEps) {}
  };
  if (typeof requestIdleCallback === "function") { try { requestIdleCallback(run, { timeout: 12000 }); return; } catch (eIdle) {} }
  setTimeout(run, 3500);
}

// One-time rescue tool: movies published before the Supabase schema fix were
// only saved in this browser's localStorage (camaflix_local_movies_v1) and
// never reached the cloud. This pushes them up, dedupes by title against the
// cloud rows, and clears the local cache on success so nothing duplicates.
async function syncLocalMoviesToCloud(btn) {
  if (!_supabase) {
    alert("Supabase is not connected — cannot sync.");
    return;
  }
  const localExtras = JSON.parse(localStorage.getItem("camaflix_local_movies_v1")) || [];
  if (!localExtras.length) {
    alert("No local-only movies found on this device. Everything is already in the cloud.");
    return;
  }
  const originalText = btn ? btn.innerText : "";
  if (btn) { btn.disabled = true; btn.innerText = "Syncing..."; }
  try {
    const { data: cloudRows, error: selErr } = await _supabase.from('movies').select('id, title');
    let cloudTitles = new Set((cloudRows || []).map(r => (r.title || "").trim().toLowerCase()));
    /* Split tables: series rows live in the dedicated `series` table after the
       migration — include their titles in the dedupe set. */
    try {
      const { data: seriesRows } = await _supabase.from('series').select('id, title');
      (seriesRows || []).forEach(r => cloudTitles.add((r.title || "").trim().toLowerCase()));
    } catch (eSeries) {}
    if (selErr) {
      alert("Supabase Save Error: " + selErr.message);
      return;
    }
    const missing = localExtras.filter(m => !cloudTitles.has((m.title || "").trim().toLowerCase()));
    if (!missing.length) {
      localStorage.setItem("camaflix_local_movies_v1", "[]");
      alert("All local movies already exist in the cloud. Local cache cleared.");
      await loadMoviesFromCloud();
      return;
    }
    const rows = missing.map(m => ({
      title: m.title || "Untitled",
      type: m.type || "movie",
      year: m.year || 2026,
      country: m.country || "",
      genre: m.genre || "Action",
      genres: m.genres || [m.genre || "Action", "Kinyarwanda"],
      dubber: m.dubber || "CamaFlix",
      rating: m.rating || 8.9,
      views: m.views || 0,
      watchUrl: m.watchUrl || "",
      downloadUrl: m.downloadUrl || "",
      downloadOverride: m.downloadOverride || "",
      telegramUrl: m.telegramUrl || "",
      episodes: m.episodes || [],
      img: m.img || "",
      desc: m.desc || ""
    }));
    try {
      await adminWrite({ action: "insert", table: "movies", payload: rows });
    } catch (err) {
      alert("Supabase Save Error: " + err.message);
      return;
    }
    localStorage.setItem("camaflix_local_movies_v1", "[]");
    logActivity(`Synced ${rows.length} local movie(s) to the cloud.`);
    await loadMoviesFromCloud();
    alert(`Synced ${rows.length} movie(s) to the cloud. They are now visible on every device.`);
  } finally {
    if (btn) { btn.disabled = false; btn.innerText = originalText; }
  }
}

let logoTapCount = 0;
let logoTapTimer = null;
function handleLogoTap() {
  logoTapCount++;
  clearTimeout(logoTapTimer);
  if (logoTapCount >= 5) {
    logoTapCount = 0;
    window.location.href = "/admin.html";
    return;
  }
  logoTapTimer = setTimeout(() => { logoTapCount = 0; show("home"); }, 450);
}

// Posters pasted as Google Drive links are multi-MB full-size images;
// rendering them through Drive's thumbnail endpoint serves the exact width
// the UI shows at a fraction of the weight. Other URLs pass through untouched.
function posterUrl(url, size = 400) {
  const u = (url || "").trim();
  if (!u) return u;
  /* TMDB posters stored as /original/ (4K) are multi-MB; small card thumbnails
     get the /w500/ variant instead while hero and watch pages keep /original/. */
  if (size <= 500 && /image\.tmdb\.org\/t\/p\/original\//i.test(u)) {
    return u.replace(/(image\.tmdb\.org\/t\/p\/)original\//i, "$1w500/");
  }
  if (u.includes("drive.google.com") || u.includes("googleusercontent.com")) {
    const idMatch = u.match(/[-\w]{20,}/);
    if (idMatch) return `https://lh3.googleusercontent.com/d/${idMatch[0]}=w${size}`;
  }
  return u;
}

function preloadPoster(url, size = 400) {
  if (typeof Image === "undefined") return;
  const img = new Image();
  img.src = posterUrl(url, size);
}

function fallbackPoster(title) {
  const safe = (title || "Movie").replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600" viewBox="0 0 400 600"><rect width="400" height="600" fill="#181818"/><text x="200" y="290" fill="#fff" font-family="Arial" font-size="26" font-weight="900" text-anchor="middle">${safe}</text><text x="200" y="330" fill="#ff2d2d" font-family="Arial" font-size="14" font-weight="bold" text-anchor="middle">CAMAFLIX</text></svg>`);
}

// POSTER RESILIENCE (agasobanuyenow-style): global capture-phase <img> error
// retry. Slow Rwandan networks drop poster requests mid-flight; give every
// foreign-host poster ONE cache-busted second chance before the per-image
// onerror handler stamps the SVG placeholder. Runs before inline onerror, so
// all existing fallbacks stay intact.
(function () {
  if (window.__cfImgRetry) return;
  window.__cfImgRetry = true;
  var SKIP = /^(data:|blob:|about:|javascript:)/;
  document.addEventListener("error", function (ev) {
    var el = ev.target;
    if (!el || el.tagName !== "IMG" || !el.isConnected || el.dataset.cfImgTried) return;
    var orig = el.getAttribute("src") || "";
    if (!orig || SKIP.test(orig) || orig.indexOf("/favicon") === 0 || orig.indexOf("/icon-") === 0) return;
    el.dataset.cfImgTried = "1";
    setTimeout(function () {
      if (!el.isConnected || (el.complete && el.naturalWidth > 0)) return;
      var fallbackNow = el.getAttribute("src") || "";
      var retry = orig + (orig.indexOf("?") > -1 ? "&" : "?") + "cftry=1";
      el.addEventListener("error", function () {
        if (fallbackNow) el.src = fallbackNow;
      }, { once: true });
      el.src = retry;
      if (window.CF_DEBUG_IMG_RETRY) console.log("[cf-img-retry] retrying", orig);
    }, 1500);
  }, true);
})();

/* Google Drive share links never serve bytes directly; normalize them to the
   drive.usercontent.google.com direct-download form so worker links carry a
   URL the worker can stream. */
function cfDriveDirect(u) {
  const drive = u.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i)
    || u.match(/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/i)
    || u.match(/drive\.usercontent\.google\.com\/download\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/i);
  return drive ? "https://drive.usercontent.google.com/download?id=" + drive[1] + "&export=download&confirm=t" : u;
}

/* 100% edge download builder: every downloadable URL — direct MP4 hosts,
   Drive shares, and locker/small-host pages — routes through the Cloudflare
   Worker (?url=&title=), which streams direct files with attachment headers
   and 302-redirects locker pages to their download instructions. Zero
   serverless functions, zero JS buffering: the <a> tag is handled natively by the
   browser/OS. Only YouTube trailer links are excluded (never downloads). */
const WORKER_BASE = (typeof window !== "undefined" && window.CF_DL_WORKER) || "https://mp4-proxy.camaradeniyonizeye.workers.dev";

function buildDownloadUrl(rawUrl, filename) {
  const url = (rawUrl || "").trim();
  if (!url || url === "#") return "";
  if (/youtube\.com|youtu\.be/i.test(url)) return "";
  const direct = cfDriveDirect(url);
  const t = String(filename || "Camaflix-Download.mp4").replace(/\.mp4$/i, "").replace(/[^a-zA-Z0-9 ._-]/g, "").trim() || "Camaflix-Download";
  const sep = WORKER_BASE.includes("?") ? "&" : "?";
  return `${WORKER_BASE}${sep}url=${encodeURIComponent(direct)}&title=${encodeURIComponent(t)}`;
}

// Reusable clickable interpreter profile badge (avatar + name only).
// Looks up the interpreter's photo in DUBBERS; falls back to /icon-192.png.
// Pass large=true on the Watch page and Hero slideshow (26px avatar).
function verifiedBadge() {
  return '<svg class="verified-badge" width="16" height="16" viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Verified" style="display:inline-block;vertical-align:-2px;margin-left:5px;flex-shrink:0"><path fill="#E60000" d="M100 12 C112 12 118 22 128 22 C138 22 146 14 156 20 C166 26 164 38 172 46 C180 54 190 54 190 66 C190 78 180 86 180 100 C180 114 190 122 190 134 C190 146 180 146 172 154 C164 162 166 174 156 180 C146 186 138 178 128 178 C118 178 112 188 100 188 C88 188 82 178 72 178 C62 178 54 186 44 180 C34 174 36 162 28 154 C20 146 10 146 10 134 C10 122 20 114 20 100 C20 86 10 78 10 66 C10 54 20 54 28 46 C36 38 34 26 44 20 C54 14 62 22 72 22 C82 22 88 12 100 12 Z"/><path fill="#FFFFFF" d="M54 91 L78 90 L94 109 C110 86 122 72 135 62 L154 62 C134 81 118 105 104 132 L80 132 Z"/></svg>';
}
function renderDubberBadge(dubberName, large = false, link = true) {
  const raw = ((dubberName || "") + "").trim();
  const realDub = raw && raw.toLowerCase() !== "unknown";
  const name = raw || "CamaFlix";
  const profile = findDubber(name);
  const img = profile ? profile.img : "/icon-192.png";
  const inner = `<img class="dubber-pill-avatar" src="${dubPhotoUrl(img, 96)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/icon-192.png'"><span class="dubber-pill-name">${escapeHtml(toTitleCase(name))}</span>${verifiedBadge()}`;
  /* Rows with no real dubber (empty/NULL/"Unknown") must never link to a fake
     /umusobanuzi/camaflix profile — render a plain attribution badge. */
  if (link && realDub) return `<a class="dubber-pill${large ? " large" : ""}" href="/umusobanuzi/${dubberSlugFor(raw)}" onclick="event.stopPropagation()">${inner}</a>`;
  return `<span class="dubber-pill${large ? " large" : ""}">${inner}</span>`;
}

function absoluteUrl(u) {
  let str = (u || "").trim();
  /* repair corrupted pastes where "https" was replaced by invisible control chars (e.g. \u0001://) */
  str = str.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]+/g, "https");
  str = str.replace(/^(https?:\/\/)+/i, "https://");
  /* URLs pasted from chat/docs often get a newline right after "https" — repair the scheme
     (browsers strip CR/LF/TAB from URLs, so only the colon break matters here) */
  str = str.replace(/^(https?|ftp)\s*:/i, "$1:");
  if (!str || /^(https?|ftp):/i.test(str) || str.startsWith("//")) return str;
  return "https://" + str.replace(/^\/+/, "");
}

const STREAM_HOST_EMBED = /(?:hgcloud\.to|hqcloud\.to|hanerix\.com|vibuxer\.com|audinifer\.com|niramirus\.com|ghbrisk\.com|hglink\.to|iplayerhls\.com)\/(?!f\/)(?:e\/)?([a-zA-Z0-9]+)/i;
const STREAM_HOST_HELP = /(?:hgcloud|hanerix|hqcloud|vibuxer|audinifer|niramirus|ghbrisk|iplayerhls)\.(?:to|com)|hglink\.to|vsembed\.com|uqload\.[a-z]{2,4}|strp2p\.com|mediadelivery\.net/i;
const UQLOAD_EMBED = /((?:[a-z0-9-]+\.)?uqload\.[a-z]{2,4})\/(?:embed-)?([a-zA-Z0-9]+)\.html/i;

/* True when the URL streams an actual media file (the <video> element plays
   it directly); everything else goes through the iframe embed path. Mirrors
   isDirectFileUrl in lib/api/download.js — without it setPlayerSrc throws
   and the player stays black while the download button still updates. */
function isDirectFileUrl(u) {
  const s = String(u || "").toLowerCase();
  if (/\.(mp4|mkv|webm|mov|m4v|mp3|m4a|aac|ogg|wav|3gp|ts|m3u8|mpd)(\?|#|$)/.test(s)) return true;
  return s.indexOf("drive.usercontent.google.com/download") !== -1;
}

function playerSrc(u) {
  const str = absoluteUrl(u);
  /* Hosts serving X-Frame-Options: SAMEORIGIN render the browser's "refused
     to connect" error page inside the player - refuse them up front so the
     no-watch placeholder (or download button) takes over instead. */
  if (/^https?:\/\/(?:[^\/]*\.)?(?:media\.cm|playmogo\.com|filemoon\.org)\//i.test(str) || /^https?:\/\/drive\.usercontent\.google\.com\/download/i.test(str) || PURGED_BUNNY_RE.test(str)) return "";
  /* swishsrv.com/<id> is a full site page wrapping the same id on hgcloud */
  const sw = str.match(/swishsrv\.com\/(?:e\/)?([a-zA-Z0-9]+)/i);
  if (sw) return `https://hgcloud.to/e/${sw[1]}`;
  const hg = str.match(STREAM_HOST_EMBED);
  if (hg) return `https://hgcloud.to/e/${hg[1]}`;
  const yt = str.match(/(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{6,})/);
  if (yt) return `https://www.youtube-nocookie.com/embed/${yt[1]}`;
  const driveId = str.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/) || str.match(/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/);
  if (driveId) return `https://drive.google.com/file/d/${driveId[1]}/preview`;
  const dm = str.match(/dailymotion\.com\/video\/([a-zA-Z0-9]+)/i) || str.match(/dai\.ly\/([a-zA-Z0-9]+)/i);
  if (dm) return `https://www.dailymotion.com/embed/video/${dm[1]}`;
  const okr = str.match(/ok\.ru\/video\/([a-zA-Z0-9_-]+)/i);
  if (okr) return `https://ok.ru/videoembed/${okr[1]}`;
  const vs2 = str.match(/vsembed\.com\/(?!e\/|watch\/|embed\/|download\/)\??([a-zA-Z0-9_-]+)/i);
  if (vs2) return `https://vsembed.com/e/${vs2[1]}`;
  // Uqload — normalize page/embed URL (or iframe code) to the canonical embed form
  const uqSrc = str.match(/src=["'](https?:\/\/uqload\.[^"']+)["']/i);
  const uqm = (uqSrc ? uqSrc[1] : str).match(UQLOAD_EMBED);
  if (uqm) return `https://${uqm[1]}/embed-${uqm[2]}.html`;
  // Vimeo
  const vm = str.match(/vimeo\.com\/(?:video\/)?(\d{6,})/i);
  if (vm) return `https://player.vimeo.com/video/${vm[1]}`;
  // Streamable
  const stb = str.match(/streamable\.com\/(?:[es]\/)?([a-z0-9]+)/i);
  if (stb) return `https://streamable.com/e/${stb[1]}`;
  // DaddyM Films / strp2p — keep the #id fragment exactly as pasted
  const spSrc = str.match(/src=["'](https?:\/\/[a-z0-9-]+\.strp2p\.com\/[^"']+)["']/i);
  const sp = (spSrc ? spSrc[1] : str).match(/((?:[a-z0-9-]+\.)?strp2p\.com\/#[a-zA-Z0-9_-]+)/i);
  if (sp) return "https://" + sp[1];
  // Facebook video
  if (/facebook\.com|fb\.watch/i.test(str)) return `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(str)}&show_text=false`;
  // TikTok video
  const tt = str.match(/tiktok\.com\/.*\/video\/(\d+)/i);
  if (tt) return `https://www.tiktok.com/embed/v2/${tt[1]}`;
  // Twitter / X post
  const tw = str.match(/(?:twitter\.com|x\.com)\/\w+\/status\/(\d+)/i);
  if (tw) return `https://platform.twitter.com/embed/Tweet.html?id=${tw[1]}`;
  // Instagram post/reel
  const ig = str.match(/instagram\.com\/(?:p|reel)\/([a-zA-Z0-9_-]+)/i);
  if (ig) return `https://www.instagram.com/p/${ig[1]}/embed`;
  // Google Photos share links -> embedded player form
  const gp = str.match(/photos\.app\.goo\.gl\/([a-zA-Z0-9]+)/i) || str.match(/photos\.google\.com\/share\/([a-zA-Z0-9_-]+)/i);
  if (gp) return `https://photos.google.com/share/${gp[1]}/embed`;
  // OneDrive / 1drv (page link -> embed player)
  if (/(?:1drv\.ms|onedrive\.live\.com)\//i.test(str)) return str.replace(/\/redir/i, "/embed").replace(/\/view/i, "/embed");
  // Mega.nz file links -> embed player (same transform the publisher applies)
  if (/mega\.nz\//i.test(str) && !/mega\.nz\/embed\//i.test(str)) {
    let megaEmbed = str;
    if (str.includes("mega.nz/file/")) megaEmbed = str.replace("mega.nz/file/", "mega.nz/embed/");
    else if (str.includes("mega.nz/#!")) megaEmbed = str.replace("mega.nz/#!", "mega.nz/embed/#!");
    return megaEmbed;
  }
  // Dropbox share link -> direct-playable file link (stays in the page player)
  if (/dropbox\.com/i.test(str)) return str.replace(/([?&])dl=0/, "$1dl=1").replace(/([?&])raw=0/, "$1raw=1").replace("www.dropbox.com", "dl.dropboxusercontent.com");
  // Agasobanuyenow page URL -> embedded player form (never iframe the full site page)
  // /tv/<slug> page URLs have no series-root embed - their embed needs the
  // episode path, so fall back to the first episode. ("series" embeds 404 -
  // route them to the tv embed too.)
  const aga = str.match(/agasobanuyenow\.com\/(movie|movies|series|tv)\/([^/?#]+)(?:\/(\d{1,2})\/(\d{1,3}))?/i);
  if (aga) {
    const kind = aga[1].toLowerCase();
    if (kind === "tv") return `https://agasobanuyenow.com/embed/tv/${aga[2]}${aga[3] ? "/" + aga[3] + "/" + aga[4] : "/1/1"}`;
    if (kind === "series") return `https://agasobanuyenow.com/embed/tv/${aga[2]}/1/1`;
    return `https://agasobanuyenow.com/embed/movie/${aga[2]}`;
  }
  // AVCaption watch page -> embed player (never iframe the site page, it blocks framing)
  const avc = str.match(/avcaption\.com\/(?:watch|embed)\/([a-f0-9]{16,64})/i);
  if (avc) return `https://avcaption.com/embed/${avc[1]}`;
  // Agasobanuyestore safelink -> base64 payload is the direct MP4 (plays in the page player)
  const sl = str.match(/agasobanuyestore\.com\/safelink\?url=([A-Za-z0-9_-]+)/i);
  if (sl) {
    try {
      let b64 = sl[1].replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      const dec = atob(b64);
      if (/^https?:/i.test(dec)) return dec;
    } catch (e) {}
  }
  // MediaFire is a download host, not a player — never iframe its landing page
  if (/mediafire\.com/i.test(str)) return "";
  return str;
}

/* Bunny streaming libraries 539190 and 747755 were purged provider-side -
   every link on them was verified dead, so they never count as a watch src. */
/* Purged Bunny libraries: dead on both embed host forms (parseUniversalLink
   rewrites them to player.mediadelivery.net, so both must match). */
const PURGED_BUNNY_RE = /(?:player|iframe)\.mediadelivery\.net\/(?:embed|play)\/(539190|747755)\//i;

function deadStreamUrl(u) { return PURGED_BUNNY_RE.test(String(u || "")); }

function watchSrcFor(m) {
  if (!m) return "";
  const w = (m.watchUrl || "").trim();
  if (w && !PURGED_BUNNY_RE.test(w)) return w;
  const dl = parseUniversalLink(m.downloadOverride || m.downloadUrl || "");
  /* A purged-Bunny download link re-embedded by parseUniversalLink is still a
     purged library — dead player, never a watch source. */
  const dlu = dl.watchUrl || "";
  return dlu && !PURGED_BUNNY_RE.test(dlu) ? dlu : "";
}

function setPlayerBoxAspect(ratio) {
  const wrap = document.querySelector(".player-frame-wrap");
  if (!wrap) return;
  if (ratio && ratio > 0 && isFinite(ratio)) {
    wrap.style.paddingTop = "0";
    wrap.style.aspectRatio = String(Math.min(6, Math.max(0.25, ratio)));
  } else {
    wrap.style.removeProperty("aspect-ratio");
    wrap.style.removeProperty("padding-top");
  }
}
/* --- CONTINUE WATCHING + PLAYER UX + FUZZY SEARCH HELPERS --- */
function normTxt(s) { return String(s || "").toLowerCase().replace(/\s+/g, " ").trim(); }
function lev1(a, b) {
  if (a === b) return true;
  if (a.length < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, diff = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    diff++; if (diff > 1) return false;
    if (a.length > b.length) i++; else if (a.length < b.length) j++; else { i++; j++; }
  }
  if (i < a.length || j < b.length) diff++;
  return diff <= 1;
}
const PROGRESS_KEY = "camaflix_progress_v1";
let __lastSave = 0;
function loadProgressMap() { try { return JSON.parse(localStorage.getItem(PROGRESS_KEY)) || {}; } catch (e) { return {}; } }
function saveProgress(title, pos, dur) {
  if (!title || !pos || !dur || dur < 60) return;
  const ratio = pos / dur;
  if (ratio < 0.02 || ratio > 0.95) return;
  const now = Date.now();
  if (now - __lastSave < 5000) return;
  __lastSave = now;
  try {
    const map = loadProgressMap();
    map[title] = { p: Math.floor(pos), d: Math.floor(dur), ts: now };
    const keys = Object.keys(map);
    if (keys.length > 40) keys.sort((a, b) => (map[a].ts || 0) - (map[b].ts || 0)).slice(0, keys.length - 40).forEach(k => delete map[k]);
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(map));
  } catch (e) {}
}
function getProgress(title) { if (!title) return null; const e = loadProgressMap()[title]; return e || null; }
function clearProgress(title) { try { const map = loadProgressMap(); delete map[title]; localStorage.setItem(PROGRESS_KEY, JSON.stringify(map)); } catch (e) {} }
function armPlayerExtras(video) {
  if (!video || video.__extrasArmed) return;
  video.__extrasArmed = true;
  video.addEventListener("loadedmetadata", () => {
    try {
      const t = currentMovie && currentMovie.title;
      const e = getProgress(t);
      if (e && e.d && e.p > 15 && e.p / e.d < 0.95 && video.duration && Math.abs(video.duration - e.d) / e.d < 0.2) video.currentTime = Math.max(0, e.p - 5);
    } catch (err) {}
  });
  video.addEventListener("timeupdate", () => { try { saveProgress(currentMovie && currentMovie.title, video.currentTime, video.duration); } catch (err) {} });
  video.addEventListener("ended", () => { try { clearProgress(currentMovie && currentMovie.title); } catch (err) {} });
  let lastTap = 0, lastX = 0, pulse = null;
  const seekBy = (s) => {
    if (!isFinite(video.duration)) return;
    video.currentTime = Math.min(Math.max(0, video.currentTime + s), video.duration || 0);
    if (pulse) pulse.remove();
    pulse = document.createElement("span");
    pulse.className = "seek-pulse";
    pulse.style[s < 0 ? "left" : "right"] = "12%";
    pulse.textContent = s > 0 ? "+10s" : "-10s";
    if (video.parentElement) video.parentElement.appendChild(pulse);
    setTimeout(() => { if (pulse) { pulse.remove(); pulse = null; } }, 600);
  };
  video.addEventListener("touchend", (ev) => {
    const now = Date.now();
    const x = (ev.changedTouches && ev.changedTouches[0] && ev.changedTouches[0].clientX) || 0;
    const rect = video.getBoundingClientRect();
    if (now - lastTap < 350 && Math.abs(x - lastX) < 80) {
      const third = rect.width / 3;
      if (x - rect.left < third) seekBy(-10);
      else if (x - rect.left > third * 2) seekBy(10);
      lastTap = 0;
    } else { lastTap = now; lastX = x; }
  }, { passive: true });
  video.addEventListener("dblclick", (ev) => {
    const rect = video.getBoundingClientRect();
    const third = rect.width / 3;
    if (ev.clientX - rect.left < third) seekBy(-10);
    else if (ev.clientX - rect.left > third * 2) seekBy(10);
  });
  let stallTimer = null, stallPos = -1;
  const clearStall = () => { clearTimeout(stallTimer); stallTimer = null; };
  video.addEventListener("waiting", () => {
    clearStall();
    stallPos = video.currentTime;
    stallTimer = setTimeout(() => {
      if (video.paused || video.ended || video.seeking) return;
      if (Math.abs(video.currentTime - stallPos) > 0.5) return;
      if ((video.__stallFixes || 0) >= 2) return;
      video.__stallFixes = (video.__stallFixes || 0) + 1;
      const base = String(video.currentSrc || "").split("#")[0];
      if (!base || !isDirectFileUrl(base)) return;
      const t = Math.max(0, Math.floor(video.currentTime));
      video.src = base + "#t=" + t;
      try { video.play(); } catch (e) {}
    }, 9000);
  });
  ["playing", "pause", "ended", "seeking"].forEach(evName => video.addEventListener(evName, clearStall));
  video.addEventListener("playing", () => { video.__stallFixes = 0; });
}
function renderResumeRow() {
  const head = document.getElementById("resumeHead");
  const row = document.getElementById("homeRowResume");
  if (!head || !row) return;
  const map = loadProgressMap();
  const entries = Object.keys(map)
    .map(t => ({ t, e: map[t], m: MOVIES.find(x => x.title === t) }))
    .filter(x => x.m && x.e && x.e.d && x.e.p > 15 && x.e.p / x.e.d < 0.95)
    .sort((a, b) => (b.e.ts || 0) - (a.e.ts || 0))
    .slice(0, 12);
  if (!entries.length) { head.style.display = "none"; row.style.display = "none"; row.innerHTML = ""; return; }
  head.style.display = ""; row.style.display = "";
  row.innerHTML = entries.map(x => {
    const pct = Math.min(100, Math.round((x.e.p / x.e.d) * 100));
    const mins = Math.max(1, Math.round((x.e.d - x.e.p) / 60));
    return `<div class="resume-wrap">${rowCard(x.m)}<div class="resume-bar"><i style="width:${pct}%"></i></div><small style="color:#888;font-size:11px">${pct}% • ${mins} min left</small></div>`;
  }).join("");
}
function renderRelated() {
  const head = document.getElementById("relatedHead");
  const row = document.getElementById("relatedRow");
  if (!head || !row || !currentMovie) return;
  /* The SSR watch page pre-renders "More Like This" from the full DB. While
     the SPA catalog is still paginating in the background (MOVIES only holds
     the inlined watch row), scoring would find nothing here and HIDE the
     already-visible server-rendered sections \u2014 that was exactly why
     "More Like This" kept disappearing on /watch pages. Keep the SSR cards
     until the real catalog (or at least a meaningful slice of it) is loaded. */
  if (MOVIES.length < 20) return;
  const cur = currentMovie;
  const genres = movieGenreList(cur).map(g => String(g).toLowerCase());
  const score = m => {
    if (m.title === cur.title) return -1;
    let s = 0;
    movieGenreList(m).forEach(g => { if (genres.includes(String(g).toLowerCase())) s += 2; });
    if (sameName(m.dubber, cur.dubber)) s += 1;
    if (normTxt(m.country) && normTxt(m.country) === normTxt(cur.country)) s += 1;
    return s;
  };
  const rel = MOVIES.map(m => ({ m, s: score(m) })).filter(x => x.s >= 2).sort((a, b) => b.s - a.s).slice(0, 12).map(x => x.m);
  const side = document.getElementById("relatedSideList");
  const sideCol = document.getElementById("watchSideCol");
  if (!rel.length) {
    head.style.display = "none"; row.style.display = "none"; row.innerHTML = "";
    if (side) side.innerHTML = "";
    if (sideCol) sideCol.style.display = "none";
    return;
  }
  head.style.display = ""; row.style.display = "";
  row.innerHTML = rel.map(m => rowCard(m)).join("");
  if (side) side.innerHTML = rel.map(m => sideItem(m)).join("");
  if (sideCol) sideCol.style.display = "";
}
function sideItem(m) {
  const safeTitle = (m.title || "").replace(/'/g, "\\'");
  let redInfo = "";
  if (m.comingSoon || m.coming_soon) redInfo = "Coming Soon";
  else if (m.type === "series") redInfo = m.genre || "Series";
  else if (getMovieParts(m)) redInfo = partCountFor(m) === 2 ? "Part A & B" : partCountFor(m) + " Parts";
  else redInfo = m.genre || "";
  const badgeCls = (m.comingSoon || m.coming_soon) ? "side-badge soon" : "side-badge";
  const ago = m.created_at ? timeAgo(m.created_at) : "";
  const sub = (m.dubber ? "<b>" + escapeHtml(m.dubber) + "</b>" : "") + (ago ? (m.dubber ? " • " : "") + ago : "");
  return '<a class="side-card" href="' + watchPathFor(m, 1) + '">' +
    '<span class="side-poster"><img src="' + posterUrl(m.img, 400) + '" alt="' + escapeHtml(m.title) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=fallbackPoster(\'' + safeTitle + '\')">' +
    (redInfo ? '<span class="' + badgeCls + '">' + escapeHtml(redInfo) + "</span>" : "") + "</span>" +
    '<b class="side-title">' + titleGroupHtml(m) + "</b>" +
    (sub ? '<small class="side-sub">' + sub + "</small>" : "") +
  "</a>";
}
const SEARCH_HIST_KEY = "camaflix_search_history_v1";
function searchHistory() { try { return JSON.parse(localStorage.getItem(SEARCH_HIST_KEY)) || []; } catch (e) { return []; } }
function rememberSearch() {
  try {
    const el = document.getElementById("globalSearch");
    const q = normTxt(el ? el.value : "");
    if (!q || q.length < 2) return;
    let h = searchHistory();
    h = [q].concat(h.filter(x => x !== q)).slice(0, 8);
    localStorage.setItem(SEARCH_HIST_KEY, JSON.stringify(h));
  } catch (e) {}
}
function useHistoryChip(q) {
  const inp = document.getElementById("globalSearch");
  if (inp) { inp.value = q; globalFilter(); try { inp.focus(); } catch (e) {} }
}
function searchScore(m, q) {
  const t = normTxt(m.title), qq = normTxt(q);
  if (t === qq) return 0;
  if (t.startsWith(qq)) return 1;
  if (t.includes(qq)) return 2;
  return 3;
}
function armSeekRecovery(video, srcBase) {
  const base = String(srcBase || "").split("#")[0];
  video.onseeking = function() {
    clearTimeout(video.__seekTimer);
    video.__seekTarget = video.currentTime;
    video.__seekTimer = setTimeout(function() {
      if (!video || !video.seeking) return;
      const t = video.__seekTarget || 0;
      if ((video.__seekFixes || 0) >= 2) {
        clearTimeout(video.__seekTimer);
        try { video.pause(); } catch (e) {}
        return;
      }
      video.__seekFixes = (video.__seekFixes || 0) + 1;
      video.src = base + "#t=" + Math.max(0, Math.floor(t));
      try { video.play(); } catch (e) {}
    }, 4000);
  };
  video.onseeked = function() { clearTimeout(video.__seekTimer); };
  /* Mid-playback buffer watchdog: if waiting too long without progress, reload at same position (max 2 fixes) */
  video.__stallSince = 0;
  video.addEventListener("playing", function() { video.__stallSince = 0; });
  video.addEventListener("timeupdate", function() { video.__stallSince = 0; });
  video.addEventListener("waiting", function() {
    if (video.__stallSince) return;
    video.__stallSince = Date.now();
    setTimeout(function() {
      if (!video || video.seeking || !video.__stallSince) return;
      if (Date.now() - video.__stallSince < 12000) return;
      if ((video.__stallFixes || 0) >= 2) return;
      video.__stallFixes = (video.__stallFixes || 0) + 1;
      video.__stallSince = 0;
      const t = video.currentTime;
      video.src = base + "#t=" + Math.max(0, Math.floor(t));
      try { video.play(); } catch (e) {}
    }, 12500);
  });
}
function stopDirectVideo() {
  const v = document.getElementById("driveVideo");
  if (v) { if (v.__hls) { try { v.__hls.destroy(); } catch (eHls) {} v.__hls = null; } v.onloadedmetadata = null; v.onerror = null; v.onseeking = null; v.onseeked = null; clearTimeout(v.__seekTimer); v.__seekFixes = 0; try { v.pause(); } catch (e) {} v.removeAttribute("src"); try { v.load(); } catch (e) {} v.style.display = "none"; }
  setPlayerBoxAspect(0);
}
/* HLS (m3u8) playback for browsers without native support (Chrome, Firefox):
   hls.js is loaded from CDN only when an m3u8 actually needs playing. */
let _hlsLoadPromise = null;
function ensureHlsSrc(video, src) {
  const attach = function() {
    if (window.Hls && window.Hls.isSupported()) {
      if (video.__hls) { try { video.__hls.destroy(); } catch (eD) {} }
      const hls = new window.Hls();
      hls.loadSource(src);
      hls.attachMedia(video);
      video.__hls = hls;
    } else {
      video.src = src;
    }
  };
  if (window.Hls) { attach(); return; }
  if (!_hlsLoadPromise) {
    _hlsLoadPromise = new Promise(function(resolve) {
      const s = document.createElement("script");
      s.src = "https://cdn.jsdelivr.net/npm/hls.js@1.5.13/dist/hls.min.js";
      s.onload = function() { resolve(); };
      s.onerror = function() { resolve(); };
      document.head.appendChild(s);
    });
  }
  _hlsLoadPromise.then(attach);
}
/* PLAYER FACADE (agasobanuyenow-style): watch pages ship an empty player plus
   a poster facade — no third-party embed loads until the visitor taps play.
   __facadeHold marks the automatic first mount attempt while a watch page
   opens (deferred behind the facade); any direct user tap mounts instantly. */
window.__facadeDone = false;
window.__facadePending = null;
window.__facadeHold = false;
function showPlayerFacade() {
  const f = document.getElementById("playerFacade");
  if (!f) { window.__facadeDone = true; return; }
  const m = (typeof currentMovie !== "undefined" && currentMovie) || window.__WATCH_ROW;
  if (m) {
    const img = f.querySelector("img");
    if (img && !img.getAttribute("src")) img.src = posterUrl(m.img, 800);
  }
  f.style.display = "flex";
}
function hidePlayerFacade() {
  window.__facadeDone = true;
  const f = document.getElementById("playerFacade");
  if (f) f.style.display = "none";
}
function startStreamFromFacade() {
  hidePlayerFacade();
  const pending = window.__facadePending;
  window.__facadePending = null;
  if (pending) { setPlayerSrc(pending); return; }
  if (typeof currentMovie !== "undefined" && currentMovie && currentMovie.type === "series" && Array.isArray(currentMovie.episodes) && currentMovie.episodes.length) {
    const i = Math.max(currentEpIndex || 0, 0);
    playEpisode(i, document.querySelectorAll(".ep-item")[i]);
  } else {
    switchServer(1);
  }
}
function setPlayerSrc(u) {
  const final = playerSrc(u);
  const iframe = document.getElementById("drivePlayer");
  const video = document.getElementById("driveVideo");
  const bar = document.getElementById("playerHelpBar");
  if (bar) bar.style.display = STREAM_HOST_HELP.test(final) ? "flex" : "none";
  if (!iframe) return;
  if (!window.__facadeDone && document.getElementById("playerFacade")) {
    if (window.__facadeHold) { window.__facadePending = final || u; showPlayerFacade(); return; }
    hidePlayerFacade();
  }
  if (final && video && isDirectFileUrl(final)) {
    if (/\.m3u8([?#]|$)/i.test(final) && !(video.canPlayType && video.canPlayType("application/vnd.apple.mpegurl"))) {
      video.style.display = "block";
      iframe.removeAttribute("src");
      ensureHlsSrc(video, final);
      return;
    }
    video.style.display = "block";
    video.onloadedmetadata = function() {
      const w = video.videoWidth || 0, h = video.videoHeight || 0;
      setPlayerBoxAspect(w && h ? w / h : 0);
      video.__seekFixes = 0;
    };
    video.onerror = function() {
      video.onloadedmetadata = null; video.onerror = null;
      video.removeAttribute("src"); video.style.display = "none";
      setPlayerBoxAspect(0);
      iframe.src = final;
    };
    setPlayerBoxAspect(0);
    armSeekRecovery(video, final);
    armPlayerExtras(video);
    video.src = final;
    iframe.removeAttribute("src");
  } else if (final && /^https?:/i.test(final)) {
    /* UNIVERSAL LINK RESPONDER: EVERY link is transformed into its embedded form
       and played right here in the page player — no "open in new tab" fallback. */
    /* Same embed already in the iframe (late catalog hydration re-runs this on
       SSR watch pages) — keep it, re-assigning src restarts the movie. */
    if (iframe.src && iframe.src === absoluteUrl(final) && (!video || video.style.display !== "block")) return;
    stopDirectVideo();
    iframe.src = final;
  } else {
    stopDirectVideo();
    iframe.removeAttribute("src");
    /* A non-empty link that no transform could embed (blocked host) gets the
       placeholder instead of a silent dead player. Server buttons stay
       visible so Server 2 / VIP remain reachable. */
    if (u && /^https?:/i.test(absoluteUrl(u))) {
      const msg = document.getElementById("noWatchMsg");
      const box = document.getElementById("noWatchBox");
      if (msg) msg.innerText = "This video host blocks embedded playback \u2014 use the Download button below or switch servers.";
      if (box) box.style.display = "flex";
    }
  }
}

/* Filename hint from a direct-file or safelink URL. Agasobanuyestore/AgTimes
   files are named "Title - Dubber.mp4", so the portal can auto-detect the
   interpreter from the pasted link and the user only types the movie title. */
function linkFileHint(u) {
  const str = String(u || "");
  if (!str) return "";
  let file = "";
  const sl = str.match(/agasobanuyestore\.com\/safelink\?url=([A-Za-z0-9_-]+)/i);
  if (sl) {
    try {
      let b64 = sl[1].replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      const dec = atob(b64);
      if (/^https?:/i.test(dec)) file = dec.split("?")[0].split("#")[0];
    } catch (e) {}
  }
  if (!file) file = str.split("?")[0].split("#")[0];
  const m = file.match(/([^\/#]+)\.(mp4|webm|mkv|mov|avi|m4v|ogv)$/i);
  if (!m) return "";
  let name = m[1];
  try { name = decodeURIComponent(name); } catch (e) {}
  // Strip the S3 uploader prefix (e.g. "1796215630304_3o24gi91kgw_Title...")
  name = name.replace(/^\d{10,}_[A-Za-z0-9]+_(?=[A-Za-z])/, "");
  return name.replace(/[\s_.]+$/, "").trim();
}

function parseUniversalLink(rawInput) {
  const input = absoluteUrl((rawInput || "").trim());
  if (!input) return { watchUrl: "", downloadUrl: "" };
  
  // Google Drive
  const driveMatch = input.match(/\/d\/([a-zA-Z0-9_-]+)/) || input.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (driveMatch) {
    const fileId = driveMatch[1];
    return { 
      watchUrl: `https://drive.google.com/file/d/${fileId}/preview`, 
      downloadUrl: `https://drive.usercontent.google.com/download?id=${fileId}&export=download&confirm=t` 
    };
  }

  // Agasobanuyestore safelink — the base64 payload IS the direct MP4; decode
  // and save the real file URL so both the client player and the server watch
  // pages (lib/player.js) can play/download it without touching the countdown page.
  const sl = input.match(/agasobanuyestore\.com\/safelink\?url=([A-Za-z0-9_-]+)/i);
  if (sl) {
    try {
      let b64 = sl[1].replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      const dec = atob(b64);
      if (/^https?:/i.test(dec)) return { watchUrl: dec, downloadUrl: dec };
    } catch (e) {}
  }

  // Mega.nz
  if (input.includes("mega.nz")) {
    let embedUrl = input;
    if (input.includes("/file/")) {
      embedUrl = input.replace("mega.nz/file/", "mega.nz/embed/");
    } else if (input.includes("mega.nz/#!")) {
      embedUrl = input.replace("mega.nz/#!", "mega.nz/embed/#!");
    }
    return { watchUrl: embedUrl, downloadUrl: input };
  }

  // MediaFire — download host only; a landing page must never go into the player
  if (input.includes("mediafire.com")) {
    return { watchUrl: "", downloadUrl: input };
  }

  // Telegram
  if (input.includes("t.me/") || input.includes("telegram.org")) {
    const clean = input.split("?")[0];
    return { watchUrl: `${clean}?embed=1&userpic=false&dark=1`, downloadUrl: input };
  }

  // AVCaption — iframe embed code pasted whole, or the watch page URL; watch-only, no direct file
  const avcSrc = input.match(/src=["'](https?:\/\/[^"']+)["']/i);
  const avcInput = avcSrc ? avcSrc[1] : input;
  const avc = avcInput.match(/avcaption\.com\/(?:watch|embed)\/([a-f0-9]{16,64})/i);
  if (avc) {
    return { watchUrl: `https://avcaption.com/embed/${avc[1]}`, downloadUrl: "" };
  }

  // Uqload — embed code paste or page/embed URL -> canonical /embed- form; watch-only host
  const uqSrc = input.match(/src=["'](https?:\/\/uqload\.[^"']+)["']/i);
  const uq = (uqSrc ? uqSrc[1] : input).match(UQLOAD_EMBED);
  if (uq) {
    return { watchUrl: `https://${uq[1]}/embed-${uq[2]}.html`, downloadUrl: "" };
  }

  // DaddyM Films / strp2p — channel embeds use a #id fragment; watch-only host
  const spSrc = input.match(/src=["'](https?:\/\/[a-z0-9-]+\.strp2p\.com\/[^"']+)["']/i);
  const sp = (spSrc ? spSrc[1] : input).match(/((?:[a-z0-9-]+\.)?strp2p\.com\/#[a-zA-Z0-9_-]+)/i);
  if (sp) {
    return { watchUrl: "https://" + sp[1], downloadUrl: "" };
  }

  // Bunny Stream (mediadelivery.net) — /play/ page, /embed/ URL or iframe
  // paste -> canonical player /embed/ form; watch-only host (no derivable
  // direct file URL without a signed token)
  const bdSrc = input.match(/src=["'](https?:\/\/(?:player|iframe)\.mediadelivery\.net\/[^"']+)["']/i);
  const bd = (bdSrc ? bdSrc[1] : input).match(/(?:player|iframe)\.mediadelivery\.net\/(?:play|embed)\/(\d+)\/([a-zA-Z0-9-]+)/i);
  if (bd) {
    return { watchUrl: `https://player.mediadelivery.net/embed/${bd[1]}/${bd[2]}`, downloadUrl: "" };
  }

  // hgcloud.to / hanerix.com / hqcloud.to (same host; page URL -> /e/ embed for the player)
  const hg = input.match(STREAM_HOST_EMBED);
  if (hg) {
    // Same host family shares the file id: watch lives on /e/<id>, the
    // download page on vibuxer.com/f/<id>.
    return { watchUrl: `https://hgcloud.to/e/${hg[1]}`, downloadUrl: `https://vibuxer.com/f/${hg[1]}` };
  }

  // Family download page pasted directly (/f/<id>) -> same canonical pair
  const famDl = input.match(/vibuxer\.com\/f\/([a-zA-Z0-9]+)/i);
  if (famDl) {
    return { watchUrl: `https://hgcloud.to/e/${famDl[1]}`, downloadUrl: `https://vibuxer.com/f/${famDl[1]}` };
  }

  // VSEmbed — watch: /e/{id} or /watch/{id}; download: /download/{id}
  const vs = input.match(/vsembed\.com\/(?:e|watch|embed|download)\/([a-zA-Z0-9_-]+)/i);
  if (vs) {
    return {
      watchUrl: `https://vsembed.com/e/${vs[1]}`,
      downloadUrl: `https://vsembed.com/download/${vs[1]}`
    };
  }

  // Agasobanuye Now — their /embed/ pages play in an iframe (frame-ancestors *),
  // while direct media.agasobanuyenow.com files are hotlink-protected: a
  // visitor's browser gets 403 without an agasobanuyenow.com Referer, so raw
  // files must never go into the player — they are download-only (the download
  // worker sets the right Referer when streaming them).
  const agEmb = input.match(/https?:\/\/agasobanuyenow\.com\/embed\/(?:movie|tv)\/[^\s?#]+(?:\/\d{1,2}\/\d{1,3})?/i);
  if (agEmb) return { watchUrl: agEmb[0], downloadUrl: "" };
  if (/^https?:\/\/media\.agasobanuyenow\.com\//i.test(input)) return { watchUrl: "", downloadUrl: input };
  // Any other direct video URL (mp4, m3u8, embed iframe) — only direct video
  // files count as downloadable; watch-only embeds get no Download button
  return { watchUrl: input, downloadUrl: isDirectFileUrl(input) ? input : "" };
}

function partWatchableUrl(p) {
  if (!p) return "";
  const direct = (p.watchUrl || p.url || "").trim();
  if (direct) return direct;
  return parseUniversalLink((p.downloadUrl || p.dl || "")).watchUrl || "";
}
function showNoWatchPlaceholder(context) {
  stopDirectVideo();
  const iframe = document.getElementById("drivePlayer");
  if (iframe) iframe.removeAttribute("src");
  const msg = document.getElementById("noWatchMsg");
  if (msg) msg.innerText = context || "Watch link not added yet — use the Download button below.";
  const box = document.getElementById("noWatchBox");
  if (box) box.style.display = "flex";
  const s2 = document.getElementById("serverBtn2");
  if (s2) s2.style.display = "none";
  const s1 = document.getElementById("serverBtn1");
  if (s1) s1.style.display = "none";
}
function hideNoWatchPlaceholder() {
  const box = document.getElementById("noWatchBox");
  if (box) box.style.display = "none";
}
function trailerFallbackUrl(m) {
  return ((m && (m.trailer || m.trailerUrl)) || "").trim();
}

