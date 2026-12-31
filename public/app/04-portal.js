const SPA_ROUTES = { home: "/", movies: "/movies", series: "/series", dubbers: "/abasobanuzi", about: "/about", privacy: "/privacy", terms: "/terms", vip: "/vip", vipDash: "/vip#vipDash", tournament: "/vip#tournament", favorites: "/favorites" };
function show(id, push = true) {
  if (id === "ownerPortal") { window.location.href = "/admin.html"; return; }
  if (!document.getElementById(id)) { window.location.href = SPA_ROUTES[id] || ("/#" + id); return; }
  const prevId = activePageId();
  const CATALOG_PAGES = ["movies", "series", "genrePage"];
  if (CATALOG_PAGES.includes(prevId) && !CATALOG_PAGES.includes(id) && id !== "watch") {
    currentGenrePageName = "";
    suspendedGenre = null;
    try { clearAllFilters(); } catch (e) {}
  }
  document.querySelectorAll(".page").forEach(p => p.classList.remove("active"));
  const target = document.getElementById(id) || document.getElementById("home");
  target.classList.add("active");
  
  document.querySelectorAll("nav a, .mobile-bottom-nav a").forEach(a => a.classList.remove("active"));
  const n = document.getElementById("nav-" + id);
  const mn = document.getElementById("mnav-" + id);
  if (n) n.classList.add("active");
  if (mn) mn.classList.add("active");
  
  if (id !== "watch") {
    const iframe = document.getElementById("drivePlayer");
    if (iframe) iframe.src = "";
    stopDirectVideo();
  }
  if (id === "ownerPortal" && typeof refreshAdminUI === "function") refreshAdminUI();
  if (id === "tournament") updateTournamentGate();
  if (id === "vipDash") loadVipDashboard();
  if (id === "movies") { mountCatalog("moviesCatalogMount", "movies"); renderMovies(); }
  if (id === "series") { mountCatalog("seriesCatalogMount", "series"); renderMovies(); }
  if (id === "genrePage") mountCatalog("genreCatalogMount", "genre");
  if (id === "favorites") renderFavorites();
  if (id !== "watch" && currentMovie) {
    currentMovie = null;
    document.title = DEFAULT_TITLE;
  }
  window.scrollTo({top: 0, behavior: "smooth"});
  if (push === false) return;
  try {
    if (id === "dubberProfile") { updateDubberUrl(); return; }
    if (id === "genrePage") { updateGenreUrl(); return; }
    if (document.getElementById(id)) {
      const h = "/#" + id;
      if (window.location.pathname + window.location.hash !== h) history.pushState(null, "", h);
    }
    if (id !== "watch") {
      document.title = PAGE_TITLES[id] || document.title;
      if (id === "movies") syncMoviesUrl();
    }
  } catch (e) {}
}

let heroIndex = 0;
let heroTimer = null;
function initHeroSlideshow() {
  if (!MOVIES.length) {
    const t0 = document.getElementById("heroTitle");
    const d0 = document.getElementById("heroDesc");
    if (t0) t0.innerText = "Camaflix Films";
    if (d0) d0.innerText = "New movies drop every day — reconnect or check back in a moment.";
    return;
  }
  const heroBgEl = document.getElementById("heroBg");
  const heroPosterEl = document.getElementById("heroPoster");
  if (!heroBgEl || !heroPosterEl) return;
  const heroMovies = MOVIES.slice(0, 5);
  function updateHero() {
    const m = heroMovies[heroIndex];
    const parts = getMovieParts(m);
    heroBgEl.src = posterUrl(m.img, 800);
    heroPosterEl.src = posterUrl(m.img, 600);
    /* Site-wide background follows the hero: swap the fixed .page-bg layer
       to the current slideshow poster so background and hero always match. */
    let pageBgImg = document.querySelector(".page-bg img");
    if (!pageBgImg && m.img) {
      /* Pages rendered without a server bg still get the layer, so the
         background follows the hero slideshow on every page. */
      const layer = document.createElement("div");
      layer.className = "page-bg";
      layer.setAttribute("aria-hidden", "true");
      layer.innerHTML = '<img alt="" decoding="async" referrerpolicy="no-referrer"><span class="page-bg-veil"></span>';
      document.body.insertBefore(layer, document.body.firstChild);
      pageBgImg = layer.querySelector("img");
    }
    if (pageBgImg) pageBgImg.src = posterUrl(m.img, 400);
    heroBgEl.fetchPriority = "high";
    heroPosterEl.fetchPriority = "high";
    const nextHero = heroMovies[(heroIndex + 1) % heroMovies.length];
    preloadPoster(nextHero.img, 800);
    preloadPoster(nextHero.img, 600);
    heroPosterEl.onclick = () => openMovie(m.title, true, {dubber:m.dubber});
    document.getElementById("heroTitle").innerText = toTitleCase(titleGroupOf(m.title, m.type).base);
    document.getElementById("heroGenreMeta").innerText = [m.year, m.country, m.genre || (Array.isArray(m.genres) ? m.genres.join(", ") : "")].map(x => String(x || "").trim()).filter(Boolean).join(" • ");
    const cleanDesc = (m.desc || "").replace(/\r?\n/g, " ");
    document.getElementById("heroDesc").innerHTML = `${renderDubberBadge(m.dubber, true)} ${escapeHtml(cleanDesc)}`;
    document.getElementById("heroTag").innerText = m.type === "series"
      ? "— FEATURED VIP SERIES • KINYARWANDA"
      : parts
        ? (parts.list.length === 2 ? "— FEATURED VIP PREMIERE • PART A & B" : `— FEATURED VIP PREMIERE • ${parts.list.length} PARTS`)
        : "— FEATURED VIP PREMIERE";
    document.getElementById("heroWatchBtn").onclick = function(){ try { pressCardExit(watchPathFor(m)); } catch (eHero0) { openMovie(m.title, true, {dubber:m.dubber}); } };
    const heroPart = parts ? parts.partA : null;
    const heroDlBase = heroPart
      ? (heroPart.downloadUrl || parseUniversalLink(heroPart.dl || partWatchableUrl(heroPart)).downloadUrl || "")
      : (m.downloadUrl || m.watchUrl || m.video_url || m.videoUrl || m.telegramUrl || parseUniversalLink(watchSrcFor(m) || parseUniversalLink((m.episodes && m.episodes[0] && (m.episodes[0].dl || m.episodes[0].url || m.episodes[0].watchUrl)) || "").watchUrl || "").downloadUrl || "");
    const heroDlRaw = m.downloadOverride || heroDlBase;
    const hdBtn = document.getElementById("heroDownloadBtn");
    markDl(hdBtn, heroDlRaw || "#", `${m.title}-Camaflix.mp4`);
    if (hdBtn) hdBtn.style.display = heroDlRaw ? "" : "none";
    const htBtn = document.getElementById("heroTrailerBtn");
    if (htBtn) htBtn.style.display = (m.trailer || m.trailerUrl || "").trim() ? "" : "none";
    document.getElementById("heroTrailerBtn").onclick = () => openHeroTrailer(m.title);
    heroIndex = (heroIndex + 1) % heroMovies.length;
  }
  updateHero();
  if (heroTimer) clearInterval(heroTimer);
  heroTimer = setInterval(updateHero, 5000);
}

function playTrailerHere() {
  if (!currentMovie) return;
  const t = (currentMovie.trailer || currentMovie.trailerUrl || "").trim();
  if (!t) { alert(`No trailer added yet for "${currentMovie.title}". Ask Camarade on WhatsApp for the trailer link.`); return; }
  setPlayerSrc(t);
}

function openHeroTrailer(title) {
  const m = MOVIES.find(x => x.title === title);
  if (!m) return;
  const t = (m.trailer || m.trailerUrl || "").trim();
  openMovie(title, false);
  if (t) {
    const tag = document.getElementById("soonTrailerTag");
    if (tag) tag.style.display = "inline-block";
    setPlayerSrc(t);
  } else {
    alert(`No trailer added yet for "${m.title}". Ask Camarade on WhatsApp for the trailer link.`);
  }
}
let currentMovie = null;
let activeServer = 1;
let activePart = "A";

async function openMovie(title, autoPlay = false, opts = null) {
  /* Multi-dubber titles share one title string — when the watch URL carried
     a "-by-<dubber>" slug, opts.dubber selects the exact dubbing row. */
  const wantDub = opts && opts.dubber ? String(opts.dubber) : "";
  const m = (wantDub ? MOVIES.find(x => x.title === title && String(x.dubber || "") === wantDub) : null)
    || MOVIES.find(x => x.title === title) || MOVIES[0];
  if (!m) return;
  currentMovie = m;
  try { window.cfSetTitle && cfSetTitle(["Playing: " + (m.title || ""), m.dubber || ""]); } catch (eT) {}
  activeServer = 1;
  activePart = "A";
  /* The automatic first stream mount while this watch page opens is deferred
     behind the poster facade; direct user taps (episodes, servers, trailer)
     mount immediately. */
  window.__facadeHold = true;
  if (!Array.isArray(m.episodes) && !m.__epTried && (m.id || m.slug || m.title)) {
    m.__epTried = true;
    try {
      const params = new URLSearchParams();
      if (m.id != null) params.set("item", String(m.id));
      params.set("slug", typeof watchSlugFor === "function" ? watchSlugFor(m) : (m.slug || ""));
      const r = await fetch("/api/catalog?" + params.toString(), { headers: { accept: "application/json" } });
      if (r.ok) {
        const j = await r.json();
        const row = j && Array.isArray(j.items) ? j.items[0] : null;
        if (row) {
          ["episodes", "watchUrl", "downloadUrl", "downloadOverride", "telegramUrl", "trailer", "desc", "vip_url"].forEach(k => {
            if (row[k] !== undefined) m[k] = row[k];
          });
        }
      }
    } catch (eHy) {}
  }
  try {
    const path = window.location.pathname || "";
    if (!path.startsWith("/watch/")) {
      const wUrl = (opts && opts.epNum > 1) ? watchEpPathFor(m, opts.epNum) : watchPathFor(m);
      if (wUrl && path !== wUrl) { window.location.href = wUrl; return; }
    }
    setWatchTitle(m, "");
  } catch (e) {}
  
  const parts = getMovieParts(m);
  if (parts) activePart = partLabel(parts.list[0], 0);
  const g0 = titleGroupOf(m.title, m.type);
  document.getElementById("wTitle").innerText = parts ? `${toTitleCase(g0.base)} (Part ${activePart})` : `${toTitleCase(g0.base)}${g0.badge ? " (" + g0.badge + ")" : ""}`;
  document.getElementById("wTitle2").innerText = toTitleCase(titleGroupOf(m.title, m.type).base);
  
  /* SSR already rendered this exact pill with the dubber's photo — re-building
     it here swaps in a different photo URL and the pill visibly "settles" late.
     Only rebuild when the name differs (SPA-opened / admin-edited movies). */
  const pillWrap = document.getElementById("wDubberPill");
  const pillName = pillWrap && pillWrap.querySelector(".dubber-pill-name");
  if (pillWrap && (!pillName || pillName.textContent !== toTitleCase(m.dubber || ""))) {
    pillWrap.innerHTML = renderDubberBadge(m.dubber, true);
  }
  
  const dr = displayRating(m);
  /* Meta tag pattern: YEAR • COUNTRY • GENRE (+ rating) — empty segments skipped, dots rebuilt; dubber pill preserved */
  const metaSub = document.getElementById("watchMetaSub");
  if (metaSub) {
    const pill = document.getElementById("wDubberPill");
    const mCountry = String(m.country || "").trim();
    const mGenre = String(m.genre || (Array.isArray(m.genres) ? m.genres.join(", ") : "")).trim();
    const segs = ['<span id="wYear">' + escapeHtml(String(m.year || "").trim() || "New") + "</span>"];
    if (mCountry) segs.push('<span id="wCountryBadge">' + escapeHtml(mCountry) + "</span>");
    if (mGenre) segs.push("<span>" + escapeHtml(mGenre) + "</span>");
    segs.push('<span id="wRating">' + icon("star", 12) + ' New</span>');
    metaSub.innerHTML = (pill ? pill.outerHTML + '<span>•</span>' : "") + segs.join('<span>•</span>');
  } else {
    document.getElementById("wYear").innerText = m.year;
    document.getElementById("wCountryBadge").innerText = m.country || "";
  }
  document.getElementById("wRating").innerText = `${dr.avg}${dr.count ? ` (${dr.count})` : ""}`;
  document.getElementById("wDesc").innerText = m.desc;
  renderRelated();

  const hasSeasonEps = m.type === "series" && Array.isArray(m.episodes) && m.episodes.length > 0;
  const soon = !!(m.comingSoon || m.coming_soon);
  const noStream = !soon && !watchSrcFor(m) && !parts && !hasSeasonEps;
  document.getElementById("comingSoonBox").style.display = soon ? "flex" : "none";
  document.getElementById("wDownloadBtn").style.display = "none";
  const trailerLink0 = (m.trailer || m.trailerUrl || "").trim();
  const wTB = document.getElementById("wTrailerBtn");
  if (wTB) wTB.style.display = trailerLink0 ? "" : "none";
  document.getElementById("wSoonBtn").style.display = soon ? "inline-flex" : "none";
  document.getElementById("serverBar").style.display = (soon || noStream) ? "none" : "";
  const soonPoster = document.getElementById("soonPoster");
  if (soonPoster) {
    if (soon) { soonPoster.src = posterUrl(m.img, 800); soonPoster.style.display = "block"; }
    else { soonPoster.removeAttribute("src"); soonPoster.style.display = "none"; }
  }

  m.views = (m.views || 0) + 1;
  if (_supabase) {
    Promise.resolve(_supabase.rpc('record_view', { p_id: m.id || null, p_title: m.title })).catch(() => {});
  }
  loadLikeState(m.title);
  renderRateWidget();

  const partBar = document.getElementById("moviePartBar");
  if (soon) {
    partBar.style.display = "none";
  } else if (parts) {
    partBar.style.display = "flex";
    const badge = document.getElementById("partBarBadge");
    if (badge) badge.innerText = `${parts.list.length} PARTS`;
    renderPartTabs(parts.list);
  } else {
    partBar.style.display = "none";
  }
  
  const sidebar = document.getElementById("episodesSidebar");
  if (m.type === "series" && m.episodes && m.episodes.length > 0 && !parts && !soon) {
    sidebar.style.display = "block";
    document.getElementById("epCountBadge").innerText = m.episodes.length + (m.episodes.length === 1 ? " Ep" : " Eps");
    currentEpIndex = 0;
    document.getElementById("episodesList").innerHTML = m.episodes.map(epRowHtml).join("");
    const epAddBtn = document.getElementById("epAddBtn");
    if (epAddBtn) epAddBtn.style.display = (typeof isAdminUnlocked !== "undefined" && isAdminUnlocked) ? "inline-block" : "none";
    playEpisode(0, document.querySelector(".ep-item"));
  } else {
    sidebar.style.display = "none";
    switchServer(1);
    /* The visitor tapped Server 2 while the catalog was still booting —
       apply their choice now that the movie is open (VIP taps just keep
       Server 1; no navigation away from the movie). */
    if (window.__pendingServer === 2 && !soon && !noStream) {
      window.__pendingServer = null;
      switchServer(2);
    }
  }
  
  if (soon) {
    const trailerLink = (m.trailer || m.trailerUrl || "").trim();
    const soonTag = document.getElementById("soonTrailerTag");
    const player = document.getElementById("drivePlayer");
    if (trailerLink) {
      document.getElementById("comingSoonBox").style.display = "none";
      if (soonTag) soonTag.style.display = "inline-block";
      if (soonPoster) { soonPoster.removeAttribute("src"); soonPoster.style.display = "none"; }
      if (player) setPlayerSrc(trailerLink);
    } else {
      if (soonTag) soonTag.style.display = "none";
      if (player) player.removeAttribute("src");
    }
  } else {
    const soonTag0 = document.getElementById("soonTrailerTag");
    if (soonTag0) soonTag0.style.display = "none";
  }

  document.getElementById("relatedGrid").innerHTML = MOVIES.filter(x => x.title !== m.title).slice(0, 12).map(card).join("");
  renderMovieComments();
  show("watch", false);
  if (opts && opts.epNum && m.type === "series" && Array.isArray(m.episodes) && m.episodes.length) {
    const eIdx = m.episodes.findIndex(e => (e.num || 0) === opts.epNum);
    const ePos = eIdx >= 0 ? eIdx : (opts.epNum - 1 >= 0 && opts.epNum - 1 < m.episodes.length ? opts.epNum - 1 : -1);
    if (ePos > 0) playEpisode(ePos, document.querySelectorAll(".ep-item")[ePos]);
  }
  window.__facadeHold = false;
  awardReferral();
}

function renderPartTabs(list) {
  const wrap = document.getElementById("partTabs");
  if (!wrap) return;
  wrap.innerHTML = (list || []).map((ep, i) => {
    const label = partLabel(ep, i).replace(/'/g, "\\'");
    return `<button class="part-tab${i === 0 ? " active" : ""}" id="partBtn_${i}" onclick="switchMoviePart('${label}')">Part ${escapeHtml(label)}</button>`;
  }).join("");
}
function switchMoviePart(part) {
  if (!currentMovie) return;
  const parts = getMovieParts(currentMovie);
  if (!parts) return;
  const pIdx = partIndexForList(parts.list, part);
  activePart = partLabel(parts.list[pIdx], pIdx);
  (parts.list || []).forEach((_, i) => {
    const btn = document.getElementById("partBtn_" + i);
    if (btn) btn.classList.toggle("active", i === pIdx);
  });
  document.getElementById("wTitle").innerText = `${toTitleCase(titleGroupOf(currentMovie.title, currentMovie.type).base)} (Part ${part})`;
  try { history.replaceState(null, "", watchPathFor(currentMovie, 0)); } catch (e) {}
  setWatchTitle(currentMovie, " (Part " + part + ")");
  const dlBtn = document.getElementById("wDownloadBtn");
  if (dlBtn) {
    if (window.CF_DL_WORKER) {
      /* Rebuild the download link from the selected part's own source URL
         (same builder as episode clicks). Filename "Title A.mp4" -> worker
         outputs "Camaflix-Title A.mp4". */
      const partLetter = String(part || "A").trim().toUpperCase() || "A";
      const partObj = (parts.list || [])[pIdx] || {};
      const raw = epDlRaw(partObj);
      markDl(dlBtn, raw, (currentMovie.title || "Camaflix") + " " + partLetter + ".mp4");
      dlBtn.style.display = raw ? "" : "none";
    }
  }
  switchServer(activeServer);
}

let currentEpIndex = 0;
function playEpisode(index, el) {
  if (!currentMovie || (currentMovie.comingSoon || currentMovie.coming_soon)) return;
  if (!currentMovie.episodes || !currentMovie.episodes[index]) return;
  currentEpIndex = index;
  const ep = currentMovie.episodes[index];
  try { window.cfSetTitle && cfSetTitle(["Playing: " + (currentMovie.title || "") + " - " + (ep.title || "Part " + (index + 1)), currentMovie.dubber || ""]); } catch (eT) {}
  document.querySelectorAll(".ep-item").forEach(item => item.classList.remove("active"));
  if (el) el.classList.add("active");
  const iframe = document.getElementById("drivePlayer");
  const episodeWatch = ep.url || ep.watchUrl || ep.video_url || ep.videoUrl || ep.streamingLink || ep.streaming_link || ep.stream_url || ep.embed_url || "";
  const grouped = Array.isArray(currentMovie.watchAliases) && currentMovie.watchAliases.length > 0;
  const episodeTelegram = ep.telegramUrl || ep.telegram_url || (!grouped ? currentMovie.telegramUrl || currentMovie.telegram_url || "" : "");
  let src = (activeServer === 2 && episodeTelegram && !episodeWatch) ? episodeTelegram : episodeWatch;
  if (!src) src = parseUniversalLink(ep.dl || ep.downloadUrl || ep.download_url || ep.mirror_url || ep.telegramUrl || ep.telegram_url || currentMovie.watchUrl || currentMovie.telegramUrl || "").watchUrl || "";
  if (activeServer === "vip") {
    const vips = getVipUrls(currentMovie);
    if (vips.length) src = vips[Math.min(index, vips.length - 1)];
  }
  const wdlBtn = document.getElementById("wDownloadBtn");
  if (wdlBtn) {
    const dlSrc = epDlRaw(ep);
    /* Worker filename convention: "Camaflix-<Title> S1-Ep01.mp4". No trailing
       "-Camaflix" - the worker prepends the single "Camaflix-" prefix. */
    const sNum = ep.season || currentMovie.season || 1;
    const eNum = ep.episode || ep.num || (index + 1);
    const paddedEp = String(eNum).padStart(2, "0");
    markDl(wdlBtn, dlSrc, `${currentMovie.title} S${sNum}-Ep${paddedEp}.mp4`);
    wdlBtn.style.display = (dlSrc && dlSrc !== "#") ? "" : "none";
    wdlBtn.innerHTML = `${icon("download", 14)} Download S${sNum}-Ep${paddedEp}`;
  }
  if (src) { hideNoWatchPlaceholder(); if (activeServer === "vip" && String(src).indexOf("/api/watch?vip=1") !== -1) playVipSrc(src); else setPlayerSrc(src); }
  else { showNoWatchPlaceholder(`Episode ${ep.num || index + 1} watch link is not available right now — Download it below.`); }
  updateEpNav();
  try { history.replaceState(null, "", watchPathFor(currentMovie, ep.num || index + 1)); } catch (e) {}
  setWatchTitle(currentMovie, " Episode " + (ep.num || index + 1));
}

/* Previous / Next episode navigation, agasobanuyenow-style
   buttons under the player; SSR renders the same ids and initial labels. */
function epNav(step) {
  if (!currentMovie || !Array.isArray(currentMovie.episodes) || !currentMovie.episodes.length) return;
  const i = currentEpIndex + step;
  if (i < 0 || i >= currentMovie.episodes.length) return;
  playEpisode(i, document.querySelectorAll(".ep-item")[i]);
  const box = document.getElementById("playerBox");
  if (box && box.scrollIntoView) { try { box.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (eS) {} }
}
function updateEpNav() {
  const eps = currentMovie && Array.isArray(currentMovie.episodes) ? currentMovie.episodes : null;
  const nav = document.getElementById("epNav");
  if (nav) nav.style.display = (eps && eps.length > 1) ? "flex" : "none";
  if (!eps || !eps.length) return;
  const prev = document.getElementById("epPrevBtn");
  const next = document.getElementById("epNextBtn");
  const epNumOf = e => (e && (e.num || e.episode)) || 0;
  if (prev) {
    if (currentEpIndex <= 0) { prev.disabled = true; prev.innerHTML = icon("arrow-left", 14) + " Previous"; }
    else {
      prev.disabled = false;
      const pv = eps[currentEpIndex - 1] || {};
      prev.innerHTML = icon("arrow-left", 14) + " Previous: EP " + (epNumOf(pv) || currentEpIndex);
    }
  }
  if (next) {
    if (currentEpIndex >= eps.length - 1) { next.disabled = true; next.innerHTML = "Next " + icon("arrow-right", 14); }
    else {
      next.disabled = false;
      next.style.display = "";
      const nx = eps[currentEpIndex + 1] || {};
      next.innerHTML = "Next: EP " + (epNumOf(nx) || currentEpIndex + 2) + " " + icon("arrow-right", 14);
    }
  }
}

