// --- CLOUD LIKES & RATINGS (one per device per movie) ---
async function loadLikeState(title) {
  const btn = document.getElementById("wLikeBtn");
  if (!_supabase) { if (btn) btn.style.display = "none"; return; }
  if (btn) { btn.style.display = ""; btn.disabled = true; btn.innerHTML = icon("heart-o", 15) + " Like"; }
  try {
    const { count, error } = await _supabase.from('likes').select('id', { count: 'exact', head: true }).eq('movie', title);
    if (!error) LIKE_COUNTS[title] = count || 0;
    const { data: mine, error: e2 } = await _supabase.from('likes').select('id').eq('movie', title).eq('device', deviceId());
    if (!e2 && Array.isArray(mine)) {
      if (mine.length) LIKED_SET.add(title); else LIKED_SET.delete(title);
    }
  } catch (err) {}
  if (btn) { btn.disabled = false; updateLikeBtn(title); }
}

function updateLikeBtn(title) {
  const btn = document.getElementById("wLikeBtn");
  if (!btn) return;
  const liked = LIKED_SET.has(title);
  const n = LIKE_COUNTS[title] || 0;
  /* Heart icon on the Like button (filled red heart when liked). */
  btn.innerHTML = icon(liked ? "heart" : "heart-o", 15) + " " + (liked ? "Liked" : "Like") + (n ? ` • ${n}` : "");
  btn.classList.toggle("liked", liked);
}

async function toggleLike() {
  if (!currentMovie) return;
  const title = currentMovie.title;
  const turningOn = !LIKED_SET.has(title);
  try {
    /* Like toggles fan out to every server (primary + mirrors) in parallel
       by /api/tournament, keyed on the natural movie+device pair. */
    const r = await fetch("/api/tournament", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "like", movie: title, device: deviceId(), on: turningOn })
    });
    const j = await r.json().catch(() => null);
    if (!j || j.error || !j.ok) { alert("Like error: " + ((j && j.error) || "network - check your internet.")); return; }
    if (turningOn) {
      LIKED_SET.add(title);
      LIKE_COUNTS[title] = (LIKE_COUNTS[title] || 0) + 1;
    } else {
      LIKED_SET.delete(title);
      LIKE_COUNTS[title] = Math.max(0, (LIKE_COUNTS[title] || 1) - 1);
    }
  } catch (err) { alert("Like error: network - check your internet."); return; }
  updateLikeBtn(title);
}

async function loadEngagementFromCloud() {
  if (!_supabase) return;
  try {
    const { data, error } = await _supabase.from('ratings').select('movie,value,device').limit(2000);
    if (!error && Array.isArray(data) && data.length) {
      CLOUD_RATINGS = data;
      /* Guarded: renderAllCatalogs (07-admin) is absent on public pages;
         without the guard updateRatingDisplay() below never ran. */
      if (typeof renderAllCatalogs === "function") { try { renderAllCatalogs(); } catch (eRAC3) {} }
      updateRatingDisplay();
    }
  } catch (err) {}
  loadCommentsFromCloud();
  loadAdsFromCloud();
}

function myRatingFor(title) {
  const mine = CLOUD_RATINGS.find(r => r.movie === title && r.device === deviceId());
  return mine ? mine.value : 0;
}

function renderRateWidget() {
  const box = document.getElementById("rateBox");
  if (!box || !currentMovie) return;
  const mine = myRatingFor(currentMovie.title);
  const { avg, count } = displayRating(currentMovie);
  const stars = [1, 2, 3, 4, 5].map(s => `<button class="rate-star${mine && s <= Math.round(mine / 2) ? " on" : ""}" onclick="rateMovie(${s})" title="${s * 2}/10">${icon("star", 14)}</button>`).join("");
  box.innerHTML = `<span>Rate this:</span> ${stars} <span class="rate-info">${avg}${icon("star", 12)} from ${count} vote${count === 1 ? "" : "s"}${mine ? ` • you rated ${mine}/10` : ""}</span>`;
}

async function rateMovie(stars) {
  if (!currentMovie) return;
  if (!_supabase) { alert("Ratings need the cloud connection — check your internet."); return; }
  const title = currentMovie.title;
  const value = stars * 2;
  try {
    await _supabase.from('ratings').delete().eq('movie', title).eq('device', deviceId());
    const { error } = await _supabase.from('ratings').insert([{ movie: title, device: deviceId(), value }]);
    if (error) { alert("Supabase Save Error: " + error.message); return; }
  } catch (err) { alert("Supabase Save Error: " + err.message); return; }
  CLOUD_RATINGS = CLOUD_RATINGS.filter(r => !(r.movie === title && r.device === deviceId()));
  CLOUD_RATINGS.push({ movie: title, device: deviceId(), value });
  renderRateWidget();
  updateRatingDisplay();
}

function updateRatingDisplay() {
  if (!currentMovie) return;
  const { avg, count } = displayRating(currentMovie);
  const el = document.getElementById("wRating");
  if (el) el.innerText = `${avg}${count ? ` (${count})` : ""}`;
  renderRateWidget();
}

function searchMatchMovie(m, q) {
  const hay = [
    m.title, m.dubber, m.genre,
    ...(Array.isArray(m.genres) ? m.genres : []),
    ...(Array.isArray(m.countries) ? m.countries : []),
    m.country, m.year || "", m.desc
  ].join(" ").toLowerCase().replace(/\s+/g, "");
  const qq = q.replace(/\s+/g, "");
  if (hay.includes(qq)) return true;
  const words = hay.split(/[^a-z0-9]+/).filter(Boolean);
  const tokens = normTxt(q).split(" ").filter(t => t.length >= 2);
  if (!tokens.length) return false;
  return tokens.every(t => words.some(w => w.startsWith(t) || (t.length >= 4 && lev1(t, w))));
}

function globalFilter() {
  const q = document.getElementById("globalSearch").value.trim().toLowerCase();
  const box = document.getElementById("searchResults");
  if (searchUrlSnapshot !== null) {
    try {
      if (q) history.replaceState(null, "", "/?q=" + encodeURIComponent(q));
      else history.replaceState(null, "", searchUrlSnapshot.split("?")[0]);
      if (q) document.title = "Search: " + q + " | Camaflix Films";
    } catch (e) {}
  }
  if (!q) {
    const hist = searchHistory();
    box.innerHTML = hist.length
      ? `<div class="search-history"><span class="search-group-h">Recent searches</span>${hist.map(h => `<button data-q="${escapeHtml(h)}" onclick="useHistoryChip(this.dataset.q)">${escapeHtml(h)}</button>`).join("")}</div>`
      : `<div class="empty-state" style="grid-column:1/-1">Start typing a movie title, interpreter or genre...</div>`;
    return;
  }
  let matches;
  if (q.includes("agasobanuye")) matches = MOVIES.slice();
  else matches = MOVIES.filter(m => searchMatchMovie(m, q));
  matches.sort((a, b) => searchScore(a, q) - searchScore(b, q));
  const dubHits = DUBBERS.filter(d => {
    const n = normTxt(d.name).replace(/\s+/g, "");
    const nq = normTxt(q).replace(/\s+/g, "");
    return n.includes(nq) || (nq.length >= 4 && lev1(nq, n));
  }).slice(0, 4);
  if (!matches.length && !dubHits.length) { box.innerHTML = `<div class="empty-state" style="grid-column:1/-1">No content found for "<b>${escapeHtml(q)}</b>".</div>`; return; }
  const MAX_HITS = 40;
  const shown = matches.slice(0, MAX_HITS);
  box.innerHTML = (shown.length
    ? shown.map(m => {
        const safe = escapeHtml(m.title).replace(/'/g, "\\'");
        const uploadedAgo = timeAgo(m.created_at || m.added_at || null) || "";
        return `<a class="search-hit" href="${watchPathFor(m, 1)}" onclick="event.stopPropagation();rememberSearch();closeSearchBar()">
        <span class="hit-poster">
          <img src="${posterUrl(m.img, 300)}" alt="${m.title}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=fallbackPoster('${safe}')">
          <span class="hit-badge">${escapeHtml(partCountFor(m) ? partCountFor(m) + " PARTS" : (m.type === "series" ? "SERIES" : "MOVIE"))}</span>
        </span>
        <span class="fav-btn fav-btn-sm" role="button" aria-label="Shyira kuri My List" data-fav="${escapeHtml(m.title).replace(/"/g, "&quot;")}" onclick="event.preventDefault();event.stopPropagation();toggleFav('${safe}',event)">${icon("heart-o", 14)}</span>
        <span class="hit-info">
          <b>${titleGroupHtml(m)}</b>
          <small>${[m.year, m.country, m.genre || (Array.isArray(m.genres) ? m.genres.join(", ") : "")].map(x => String(x || "").trim()).filter(Boolean).map(escapeHtml).join(" • ")}</small>
          <small>${m.dubber ? `<b style="color:#ffcc00">${m.dubber}</b>` : ""}${m.dubber && uploadedAgo ? " • " : ""}${uploadedAgo}</small>
        </span>
      </a>`;
      }).join("") + (matches.length > MAX_HITS ? `<div class="search-more">Showing ${MAX_HITS} of ${matches.length} matches — keep typing to narrow down</div>` : "") : "")
    + (dubHits.length ? `<div class="search-group-h">${icon("mic", 14)} Interpreters</div>` + dubHits.map(d => {
        const safeD = escapeHtml(d.name).replace(/'/g, "\\'");
        return `<a class="search-hit" href="#" onclick="event.preventDefault();event.stopPropagation();rememberSearch();closeSearchBar();openDubber('${safeD}')">
        <span class="hit-poster"><img src="${dubPhotoUrl(d.img, 200)}" alt="${escapeHtml(d.name)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/icon-192.png'"></span>
        <span class="hit-info"><b>${escapeHtml(d.name)}</b><small>${icon("mic", 12)} Interpreter</small></span>
      </a>`;
      }).join("") : "");
}

/* Debounced live search: typing fast on mobile keyboards must not re-render
   the whole catalog on every keystroke */
let _searchDebounceT = null;
/* 280ms debounce + capped rendering in globalFilter: typing stays at 60fps
   because onChange only arms a timer and touches the title. */
function onSearchInput() {
  clearTimeout(_searchDebounceT);
  _searchDebounceT = setTimeout(globalFilter, 280);
  try {
    var qv = ((document.getElementById("globalSearch") || {}).value || "").trim();
    if (window.cfSetTitle) cfSetTitle(qv ? ["Search: " + qv, "Movies"] : null);
  } catch (eT) {}
}

let searchUrlSnapshot = null;
function toggleSearchBar() {
  const ov = document.getElementById("searchOverlay");
  if (!ov) return;
  const opening = ov.style.display === "none" || !ov.style.display;
  ov.style.display = opening ? "flex" : "none";
  if (opening) {
    if (typeof ensureFullCatalog === "function") { try { ensureFullCatalog(); } catch (eFC) {} }
    document.body.style.overflow = "hidden";
    if (activePageId() !== "watch") searchUrlSnapshot = window.location.pathname + window.location.search + (window.location.hash || "");
    setTimeout(() => document.getElementById("globalSearch").focus(), 50);
    globalFilter();
  } else {
    document.body.style.overflow = "";
    restoreAfterSearch();
  }
}

function closeSearchBar() {
  const ov = document.getElementById("searchOverlay");
  if (ov) ov.style.display = "none";
  document.body.style.overflow = "";
  restoreAfterSearch();
}
function restoreAfterSearch() {
  if (searchUrlSnapshot === null) return;
  try { history.replaceState(null, "", searchUrlSnapshot); } catch (e) {}
  const id = activePageId();
  if (id === "dubberProfile") updateDubberUrl();
  else if (id === "movies") document.title = moviesPageTitle();
  else document.title = PAGE_TITLES[id] || DEFAULT_TITLE;
  searchUrlSnapshot = null;
}

function escapeHtml(str) {
  return (str || "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
}

let replyToId = null;

function nameHue(name) {
  let h = 0;
  const s = name || "";
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
}

function avatarHtml(name) {
  const n = ((name || "").trim() || "Guest");
  if (n.toLowerCase() === ADMIN_COMMENT_NAME.toLowerCase()) {
    return `<span class="comment-avatar cf-avatar is-admin wm-avatar" title="${escapeHtml(n)}"><img src="/camaflix-watermark.png" alt="${escapeHtml(n)}" loading="lazy"></span>`;
  }
  const initial = n.charAt(0).toUpperCase();
  return `<span class="comment-avatar cf-avatar" style="background:#2b2929;font-size:15px" title="${escapeHtml(n)}">${escapeHtml(initial)}</span>`;
}

async function syncLocalCommentsToCloud() {
  if (!_supabase) { alert("Cloud not connected on this device — comments will sync once it connects."); return; }
  if (!COMMENTS.length) { alert("No local comments waiting — everything is already in the cloud."); return; }
  const before = COMMENTS.length;
  await migrateLocalCommentsToCloud();
  const remaining = COMMENTS.length;
  if (before - remaining > 0) {
    alert(`Synced ${before - remaining} local comment(s) to the cloud.`);
    logActivity(`Synced ${before - remaining} local comments to cloud.`);
  } else {
    alert(`Cloud did not accept the comments — check your connection and try again.`);
  }
  renderMovieComments();
}

function updateMeAvatar() {
  const el = document.getElementById("meAvatar");
  if (!el) return;
  const n = document.getElementById("cName").value.trim() || "Me";
  if (n.toLowerCase() === ADMIN_COMMENT_NAME.toLowerCase()) {
    el.innerHTML = `<img src="/camaflix-watermark.png" alt="${escapeHtml(n)}">`;
    el.style.background = "#000";
    return;
  }
  el.innerText = n.charAt(0).toUpperCase();
  el.style.background = `hsl(${nameHue(n)},45%,32%)`;
}

function timeAgo(ts) {
  const t = typeof ts === "number" ? ts : Date.parse(ts);
  if (!t || isNaN(t)) return "";
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return m + "m ago";
  const h = Math.floor(m / 60);
  if (h < 24) return h === 1 ? "1 hour ago" : h + " hours ago";
  const d = Math.floor(h / 24);
  if (d === 1) return "1 day ago";
  if (d < 7) return d + " days ago";
  const w = Math.floor(d / 7);
  if (d < 30) return w === 1 ? "1 week ago" : w + " weeks ago";
  const mo = Math.floor(d / 30);
  if (d < 365) return mo === 1 ? "1 month ago" : mo + " months ago";
  const y = Math.floor(d / 365);
  return y === 1 ? "1 year ago" : y + " years ago";
}

function startReply(id, name) {
  startInlineReply(id, name);
}

function cancelReply() {
  replyToId = null;
  const bar = document.getElementById("replyBar");
  if (bar) bar.style.display = "none";
}

function inlineReplyHtml(id, name) {
  return `<div class="cf-inline-reply">
    <textarea id="inlineReplyText_${id}" rows="2" maxlength="300" placeholder="Reply to ${escapeHtml(name)}..."></textarea>
    <div class="cf-inline-reply-actions">
      <button type="button" class="cf-reply-send" onclick="submitInlineReply(${id})">Reply</button>
      <button type="button" class="cf-reply-cancel" onclick="cancelInlineReply()">Cancel</button>
    </div>
  </div>`;
}

function startInlineReply(id, name) {
  replyToId = id;
  renderMovieComments();
  const box = document.getElementById("inlineReplyText_" + id);
  if (box) box.focus();
}

function cancelInlineReply() {
  replyToId = null;
  renderMovieComments();
}

async function persistComment(name, text, parent) {
  const localComment = { id: Date.now(), movie: currentMovie.title, name, text, ts: Date.now(), date: new Date().toLocaleString(), parent };
  if (_supabase) {
    try {
      const { data, error } = await _supabase.from('comments').insert([{ movie: currentMovie.title, name, text, parent }]).select();
      if (error) {
        alert("Supabase Save Error: " + error.message + " \u2014 comment saved on this device only.");
        COMMENTS.unshift(localComment);
        localStorage.setItem("camaflix_comments_v17", JSON.stringify(COMMENTS));
      } else if (data && data[0]) {
        const c = data[0];
        CLOUD_COMMENTS.unshift({ id: c.id, movie: c.movie, name: c.name, text: c.text, parent: c.parent || null, is_pinned: !!c.is_pinned, ts: Date.parse(c.created_at) || Date.now(), date: c.created_at ? new Date(c.created_at).toLocaleString() : localComment.date });
      }
    } catch (err) {
      alert("Supabase Save Error: " + err.message + " \u2014 comment saved on this device only.");
      COMMENTS.unshift(localComment);
      localStorage.setItem("camaflix_comments_v17", JSON.stringify(COMMENTS));
    }
  } else {
    COMMENTS.unshift(localComment);
    localStorage.setItem("camaflix_comments_v17", JSON.stringify(COMMENTS));
  }
}

async function submitComment(e) {
  e.preventDefault();
  const name = document.getElementById("cName").value.trim();
  const text = document.getElementById("cText").value.trim();
  if (!name || !text || !currentMovie) return;
  await persistComment(name, text, null);
  document.getElementById("cText").value = "";
  cancelReply();
  renderMovieComments();
}

async function submitInlineReply(id) {
  const box = document.getElementById("inlineReplyText_" + id);
  const text = box ? box.value.trim() : "";
  const nameEl = document.getElementById("cName");
  const name = (nameEl && nameEl.value.trim()) || "Guest";
  if (!text || !currentMovie) return;
  await persistComment(name, text, id);
  replyToId = null;
  renderMovieComments();
}

function commentKey(c) {
  return `${(c.movie || "").trim().toLowerCase()}|${(c.name || "").trim().toLowerCase()}|${(c.text || "").trim()}`;
}

async function loadCommentsFromCloud() {
  if (!_supabase) return;
  try {
    const { data, error } = await _supabase.from('comments').select('id,movie,name,text,parent,is_pinned,is_global_pinned,created_at').order('id', { ascending: false }).limit(500);
    if (error || !Array.isArray(data)) return;
    CLOUD_COMMENTS = data.map(c => ({ id: c.id, movie: c.movie, name: c.name, text: c.text, parent: c.parent || null, is_pinned: !!c.is_pinned, is_global_pinned: !!c.is_global_pinned, ts: Date.parse(c.created_at) || 0, date: c.created_at ? new Date(c.created_at).toLocaleString() : "" })).filter(c => !isGlobalPinnedRow(c));
    try {
      let gp = await _supabase.from('comments').select('id,movie,name,text,parent,is_global_pinned,created_at').eq('is_global_pinned', true).limit(1);
      if (gp.error || !gp.data || !gp.data[0]) {
        gp = await _supabase.from('comments').select('id,movie,name,text,parent,is_global_pinned,created_at').eq('movie', GLOBAL_PIN_MOVIE).limit(1);
      }
      if (!gp.error && gp.data && gp.data[0]) {
        const c = gp.data[0];
        GLOBAL_PIN_ROW = { id: c.id, movie: c.movie, name: c.name, text: c.text, parent: c.parent || null, is_global_pinned: true, ts: Date.parse(c.created_at) || 0, date: c.created_at ? new Date(c.created_at).toLocaleString() : "" };
      } else {
        GLOBAL_PIN_ROW = null;
      }
    } catch (e) { GLOBAL_PIN_ROW = null; }
    await migrateLocalCommentsToCloud();
    renderMovieComments();
  } catch (err) {}
}

async function migrateLocalCommentsToCloud() {
  if (!COMMENTS.length || !_supabase) return;
  const cloudKeys = new Set(CLOUD_COMMENTS.map(commentKey));
  const missing = COMMENTS.filter(c => !cloudKeys.has(commentKey(c)));
  if (!missing.length) {
    COMMENTS = [];
    localStorage.setItem("camaflix_comments_v17", "[]");
    return;
  }
  const rows = missing.map(c => ({ movie: c.movie, name: c.name, text: c.text, parent: c.parent || null }));
  try {
    const { data, error } = await _supabase.from('comments').insert(rows).select();
    if (error || !Array.isArray(data)) return;
    const savedKeys = new Set(data.map(commentKey));
    COMMENTS = COMMENTS.filter(c => !savedKeys.has(commentKey(c)) && !cloudKeys.has(commentKey(c)));
    localStorage.setItem("camaflix_comments_v17", JSON.stringify(COMMENTS));
    data.forEach(c => CLOUD_COMMENTS.unshift({ id: c.id, movie: c.movie, name: c.name, text: c.text, parent: c.parent || null, is_pinned: !!c.is_pinned, ts: Date.parse(c.created_at) || 0, date: c.created_at ? new Date(c.created_at).toLocaleString() : "" }));
  } catch (err) {}
}

const ADMIN_COMMENT_NAME = "CamaFlix Admin";
const GLOBAL_PIN_MOVIE = "*global*";
const MOMO_CODE = "1599372";
const MOMO_LEGACY_NUMBER = "0798373539";
const MOMO_USSD = "*182*8*1*1599372#";
const DEFAULT_PINNED_TEXT = "Abantu bashaka kudushyigikira (Agafanta) MoMo yacu ni 1599372 (Camarade)";
let GLOBAL_PIN_ROW = null;
function isAdminCommentRow(c) {
  return (c.name || "").trim().toLowerCase() === ADMIN_COMMENT_NAME.toLowerCase();
}
function isGlobalPinnedRow(c) {
  return !!c && (!!c.is_global_pinned || c.movie === GLOBAL_PIN_MOVIE);
}
function momoPayLink(label) {
  return `<a class="cf-admin-link" href="tel:${MOMO_USSD.replace(/#/g, "%23")}" target="_blank" rel="noopener">${label} (Camarade)</a>`;
}
function pinnedBodyHtml(text) {
  let esc = escapeHtml(text || DEFAULT_PINNED_TEXT);
  // Single pass so the inserted link href is never re-matched; a duplicated
  // " (Camarade)" suffix after the code is swallowed into the link label.
  const linkCode = (code) => {
    esc = esc.replace(new RegExp(code + "(\\s*\\(Camarade\\))?", "g"), momoPayLink(code));
  };
  linkCode(MOMO_CODE);
  linkCode(MOMO_LEGACY_NUMBER);
  return esc;
}
function adminVerifiedBadgeHtml() {
  return '<span class="cf-admin-verified">' + verifiedBadge() + 'Admin</span>';
}
async function removeGlobalPinnedRows() {
  try {
    await adminWrite({ action: "delete", table: "comments", match: { is_global_pinned: true } });
  } catch (err) {
    try { await adminWrite({ action: "delete", table: "comments", match: { movie: GLOBAL_PIN_MOVIE } }); } catch (e2) {}
  }
  try { await adminWrite({ action: "delete", table: "comments", match: { is_pinned: true } }); } catch (err) {}
}
async function saveGlobalPinnedComment() {
  const box = document.getElementById("globalPinnedText");
  const text = box ? box.value.trim() : "";
  if (!text) { alert("Write the pinned comment first."); return; }
  if (!_supabase) { alert("Cloud not connected on this device \u2014 the pinned comment cannot be saved."); return; }
  let saved = null;
  try {
    await removeGlobalPinnedRows();
    const { data, error } = await _supabase.from('comments').insert([{ movie: GLOBAL_PIN_MOVIE, name: ADMIN_COMMENT_NAME, text, parent: null, is_global_pinned: true }]).select();
    if (error) { alert("Save problem: " + error.message + "\nIf this mentions is_global_pinned, run docs/pinned-comment.sql in Supabase first."); return; }
    saved = (data || [])[0] || null;
  } catch (err) { alert("Save failed: " + err.message); return; }
  CLOUD_COMMENTS = CLOUD_COMMENTS.filter(c => !isGlobalPinnedRow(c));
  GLOBAL_PIN_ROW = saved ? { id: saved.id, movie: saved.movie, name: saved.name, text: saved.text, parent: saved.parent || null, is_global_pinned: true, ts: Date.parse(saved.created_at) || Date.now(), date: saved.created_at ? new Date(saved.created_at).toLocaleString() : "" } : null;
  if (box) box.value = text;
  logActivity("Global pinned comment saved \u2014 previous pinned comments deleted first.");
  renderCommentsDashboard();
  renderMovieComments();
}
async function renderCommentsDashboard() {
  if (_supabase) {
    try {
      const { data, error } = await _supabase.from('comments').select('id,movie,name,text,parent,is_pinned,created_at').order('id', { ascending: false }).limit(1000);
      if (!error && Array.isArray(data)) {
        CLOUD_COMMENTS = data.map(c => ({ id: c.id, movie: c.movie, name: c.name, text: c.text, parent: c.parent || null, is_pinned: !!c.is_pinned, ts: Date.parse(c.created_at) || 0, date: c.created_at ? new Date(c.created_at).toLocaleString() : "" }));
      }
    } catch (err) {}
  }
  const listEl = document.getElementById("cmDashList");
  if (!listEl) return;
  const searchEl = document.getElementById("cmDashSearch");
  const search = ((searchEl && searchEl.value) || "").trim().toLowerCase();
  const dashRows = CLOUD_COMMENTS.filter(c => !isGlobalPinnedRow(c));
  const byMovie = {};
  dashRows.forEach(c => { const k = c.movie || "(no movie)"; (byMovie[k] = byMovie[k] || []).push(c); });
  const movies = Object.keys(byMovie).sort((a, b) => byMovie[b].length - byMovie[a].length);
  const badge = document.getElementById("cmDashCount");
  if (badge) badge.innerText = dashRows.length;
  const sumEl = document.getElementById("cmDashSummary");
  if (sumEl) sumEl.innerHTML = `\U0001f4ac <b>${dashRows.length}</b> comment(s) across <b>${movies.length}</b> movie(s) \u2014 newest first.`;
  const filtered = movies.filter(m => !search || m.toLowerCase().includes(search) || byMovie[m].some(c => (c.name || "").toLowerCase().includes(search) || (c.text || "").toLowerCase().includes(search)));
  if (!filtered.length) { listEl.innerHTML = '<p style="color:#888;font-size:13px">No comments found.</p>'; return; }
  listEl.innerHTML = filtered.map(m => `
    <div class="cm-dash-movie">
      <div class="cm-dash-movhead" onclick="this.classList.toggle('closed')">${icon("film", 14)} ${escapeHtml(m)} <span class="cm-chip">${byMovie[m].length}</span></div>
      <div class="cm-dash-rows">${byMovie[m].map(cmRowHtml).join("")}</div>
    </div>`).join("");
}
let cmDashReplyTo = null;
function cmRowHtml(c) {
  const replying = cmDashReplyTo === c.id;
  return `<div class="admin-row" style="align-items:flex-start">
    <div style="min-width:0;flex:1">
      <div style="font-size:12px;font-weight:700;color:#FACC15">${escapeHtml(c.name || "Visitor")} <span style="color:#777;font-weight:400">• ${escapeHtml(c.date || timeAgo(c.ts))}${c.parent ? " • ↩ reply" : ""}</span></div>
      <div class="cm-dash-text">${escapeHtml(c.text || "")}</div>
      ${replying ? `<div class="quick-form" style="margin-top:10px;padding:12px">
        <textarea id="dashReplyText_${c.id}" rows="2" placeholder="Reply as CamaFlix Admin..." maxlength="400" style="width:100%;box-sizing:border-box;background:#0a0a0a;border:1px solid #333;color:#fff;padding:8px 10px;border-radius:8px;font-size:12px;outline:none"></textarea>
        <div style="display:flex;gap:8px">
          <button type="button" class="watch" onclick="cmDashSubmitReply(${c.id})" style="padding:8px 16px;font-size:12px">↩ Post reply</button>
          <button type="button" class="ghost" onclick="cmDashToggleReply(${c.id})" style="padding:8px 16px;font-size:12px">Cancel</button>
        </div>
      </div>` : ""}
    </div>
    <div style="display:flex;flex-direction:column;gap:8px;align-items:flex-end">
      <button class="watch" style="padding:6px 12px;font-size:12px" onclick="cmDashToggleReply(${c.id})">↩ Reply</button>
      <button class="btn-del" onclick="adminDeleteComment(${c.id})">${icon("trash", 13)} Delete</button>
    </div>
  </div>`;
}
function cmDashToggleReply(id) {
  cmDashReplyTo = cmDashReplyTo === id ? null : id;
  renderCommentsDashboard().then(() => {
    if (cmDashReplyTo !== null) {
      const box = document.getElementById("dashReplyText_" + cmDashReplyTo);
      if (box) box.focus();
    }
  });
}
async function cmDashSubmitReply(id) {
  const c = CLOUD_COMMENTS.find(x => x.id === id);
  if (!c) { alert("This comment is no longer in the list — refresh the dashboard."); return; }
  const box = document.getElementById("dashReplyText_" + id);
  const text = box ? box.value.trim() : "";
  if (!text) { alert("Write the reply first."); return; }
  if (!_supabase) { alert("Cloud not connected on this device — the reply cannot be saved."); return; }
  try {
    const reply = { movie: c.movie, name: ADMIN_COMMENT_NAME, text, parent: id };
    const { data, error } = await _supabase.from('comments').insert([reply]).select();
    if (error) { alert("Supabase blocked the reply: " + error.message + "\nAn insert policy for the comments table is needed in supabase_schema.sql."); return; }
    (data || []).forEach(r => CLOUD_COMMENTS.unshift({ id: r.id, movie: r.movie, name: r.name, text: r.text, parent: r.parent || null, ts: Date.parse(r.created_at) || Date.now(), date: r.created_at ? new Date(r.created_at).toLocaleString() : "" }));
  } catch (err) { alert("Reply failed: " + err.message); return; }
  cmDashReplyTo = null;
  logActivity(`Replied to comment ID ${id} on "${c.movie}" via Comments Dashboard.`);
  renderCommentsDashboard();
  if (currentMovie) renderMovieComments();
}
async function adminDeleteComment(id) {
  if (!confirm("Delete this comment permanently from the cloud?")) return;
  if (_supabase) {
    try {
      await adminWrite({ action: "delete", table: "comments", match: { id: id } });
    } catch (err) { alert("Delete failed: " + err.message); return; }
  }
  CLOUD_COMMENTS = CLOUD_COMMENTS.filter(c => c.id !== id);
  logActivity(`Deleted comment ID ${id} via Comments Dashboard.`);
  renderCommentsDashboard();
  if (currentMovie) renderMovieComments();
}
function renderMovieComments() {
  if (!currentMovie) return;
  const all = [...CLOUD_COMMENTS, ...COMMENTS].filter(c => !isGlobalPinnedRow(c));
  const list = all.filter(c => c.movie === currentMovie.title).sort((a, b) => (b.ts || 0) - (a.ts || 0));
  document.getElementById("movieCommentCount").innerText = list.length;
  const repliesOf = id => list.filter(c => c.parent === id);
  const renderOne = (c, nested) => {
    const admin = isAdminCommentRow(c);
    const replying = replyToId === c.id;
    const replies = repliesOf(c.id);
    return `
    <div class="comment-item cf-comment-row">
      ${avatarHtml(c.name)}
      <div class="comment-body">
        <div class="comment-head"><b class="cf-author">${escapeHtml(c.name)}</b>${admin ? adminVerifiedBadgeHtml() : ""}<span class="cf-time">${timeAgo(c.ts) || escapeHtml(c.date || "")}</span></div>
        <div class="comment-text cf-text">${escapeHtml(c.text)}</div>
        ${nested ? "" : `<div class="cf-actions-row"><button class="comment-reply-btn cf-reply-btn" onclick="startInlineReply(${c.id}, '${escapeHtml(c.name).replace(/'/g, "\\'")}')">\u21b3 Reply</button></div>`}
        ${replying ? inlineReplyHtml(c.id, c.name) : ""}
        ${replies.length ? `<div class="comment-replies cf-replies">${replies.map(r => renderOne(r, true)).join("")}</div>` : ""}
      </div>
    </div>`;
  };
  const pinnedHtml = `
    <div class="comment-item cf-comment-row cf-pinned-row">
      ${avatarHtml(ADMIN_COMMENT_NAME)}
      <div class="comment-body">
        <div class="cf-pinned-label"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 9V4h1a1 1 0 1 0 0-2H7a1 1 0 1 0 0 2h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z"/></svg>Pinned</div>
        <div class="comment-head"><b class="cf-author">${escapeHtml(ADMIN_COMMENT_NAME)}</b>${adminVerifiedBadgeHtml()}</div>
        <div class="comment-text cf-text">${pinnedBodyHtml(GLOBAL_PIN_ROW ? GLOBAL_PIN_ROW.text : DEFAULT_PINNED_TEXT)}</div>
      </div>
    </div>`;
  const top = list.filter(c => !c.parent || !list.some(p => p.id === c.parent));
  document.getElementById("movieCommentsList").innerHTML = pinnedHtml + (top.length ? top.map(c => renderOne(c, false)).join("") : `<p style="color:#777;font-size:13px">No comments yet. Be the first to comment!</p>`);
  updateMeAvatar();
}


/* Enter in the header search overlay jumps to the /search results page */
document.addEventListener("keydown", function camaflix_search_go(e){
  if (e.key !== "Enter") return;
  var inp = e.target;
  if (!inp || inp.id !== "globalSearch") return;
  var q = (inp.value || "").trim();
  if (!q) return;
  try { rememberSearch(); } catch (err) {}
  location.href = "/search?q=" + encodeURIComponent(q);
});

/* Moved from 07-admin (deferred module): home ad slots render during boot. */
function triggerAd(url) {
  try { if (window.camaflixAdFree && window.camaflixAdFree()) return; } catch (eAd0) {}
  const clean = String(url || "").trim();
  if (!clean) return;
  let w = null;
  try { w = window.open(window.location.href, "_blank"); } catch (e) {}
  if (!w) return;
  try { window.location.href = absoluteUrl(clean); } catch (e2) {}
}

function renderHomeAds() {
  const wrap = document.getElementById("homeAds");
  if (!wrap) return;
  try { if (window.camaflixAdFree && window.camaflixAdFree()) { wrap.style.display = "none"; return; } } catch (eAd1) {}
  const activeAds = ADS.filter(a => a.active !== false);
  if (!activeAds.length) {
    wrap.innerHTML = `<div class="ad">
      <div>
        <small style="font-weight:800;letter-spacing:1px">ADVERTISEMENT</small><br>
        <b style="font-size:16px">Your Ad Here — 10,000 RWF / Week</b><br>
        <span style="font-size:12px;opacity:.9">Reach Rwandan movie viewers daily on CamaFlix</span>
      </div>
      <button onclick="window.open('https://whatsapp.com/channel/0029Vb9BtmLHQbS4UHSUlu0b','_blank')"><img src="/whatsapp-icon.png" alt="WhatsApp" class="wa-icon"> Join WhatsApp Channel →</button>
    </div>`;
    return;
  }
  wrap.innerHTML = activeAds.map(a => `<div class="ad">
    <div>
      <small style="font-weight:800;letter-spacing:1px">ADVERTISEMENT</small><br>
      <b style="font-size:16px">${escapeHtml(a.title)}</b><br>
      ${a.text ? `<span style="font-size:12px;opacity:.9">${escapeHtml(a.text)}</span><br>` : ""}
    </div>
    ${a.btn_url ? `<button onclick="triggerAd('${(a.btn_url || "").replace(/'/g, "\\'")}')">${a.img ? `<img src="${a.img}" alt="" class="wa-icon" referrerpolicy="no-referrer" onerror="this.style.display='none'">` : ""}${escapeHtml(a.btn_label || "Learn more")} →</button>` : ""}
  </div>`).join("");
}
