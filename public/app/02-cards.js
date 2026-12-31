/* --- SERIES EPISODE LAYOUT + NEW TAGS + HOME NOTIFICATION BANNER --- */
function movieIsFresh(m) {
  const t = Date.parse(m && (m.created_at || m.added_at) || "");
  return !!t && Date.now() - t < 7 * 86400000;
}
function epIsNew(ep) {
  const t = ep && ep.added_at ? Date.parse(ep.added_at) : 0;
  return !!t && Date.now() - t < 7 * 86400000;
}
function epDlRaw(ep) {
  return (ep.dl ? parseUniversalLink(ep.dl).downloadUrl : "") || ep.downloadOverride || ep.downloadUrl || ep.download_url || ep.mirror_url || parseUniversalLink(ep.url || ep.watchUrl || ep.video_url || ep.videoUrl || ep.streamingLink || ep.streaming_link || ep.stream_url || "").downloadUrl || ep.telegramUrl || ep.telegram_url || "";
}
function epDownloadUrl(idx) {
  const ep = currentMovie && Array.isArray(currentMovie.episodes) ? currentMovie.episodes[idx] : null;
  if (!ep) return "";
  return buildDownloadUrl(epDlRaw(ep), `${currentMovie.title}-Ep${ep.num || idx + 1}-Camaflix.mp4`);
}
function epDownloadTarget() {
  return document.documentElement.classList.contains("tv-mode") ? "_self" : "_blank";
}
function epRowHtml(ep, idx) {
  const isNew = epIsNew(ep);
  const dlHref = epDownloadUrl(idx);
  const dlName = `${currentMovie ? currentMovie.title : "Camaflix"}-Ep${ep.num || idx + 1}-Camaflix.mp4`.replace(/[^a-zA-Z0-9 ._-]/g, "");
  return `<div class="ep-item ${idx === currentEpIndex ? 'active' : ''}" onclick="playEpisode(${idx}, this)">
    <span class="ep-name">${escapeHtml(ep.title || ("Episode " + (idx + 1)))}${isNew ? ' <span class="ep-new">NEW</span>' : ""}</span>
    <span class="ep-actions">
      <button class="ep-watch" type="button" onclick="event.stopPropagation();playEpisode(${idx}, this.closest('.ep-item'))">▶ Watch</button>
      ${dlHref ? `<a class="ep-dl" href="${dlHref}" download="${dlName}" target="${epDownloadTarget()}" rel="noopener" referrerpolicy="origin" data-dl="1" onclick="event.stopPropagation()">${icon("download", 13)} Download</a>` : ""}
    </span>
  </div>`;
}
let NOTIFS = [];
async function loadNotificationsFromCloud() {
  let rows = [];
  if (_supabase) {
    try {
      const { data, error } = await _supabase.from('notifications').select('id,movie,text,created_at').order('id', { ascending: false }).limit(6);
      if (!error && Array.isArray(data)) rows = data;
    } catch (e) {}
  }
  if (!rows.length) {
    try { rows = JSON.parse(localStorage.getItem("camaflix_notifs_v1")) || []; } catch (e) {}
  }
  /* No notifications table rows (or table missing): seed the bell from the
     newest catalog releases so new titles always land in the bell. */
  if (!rows.length && Array.isArray(MOVIES) && MOVIES.length) {
    rows = MOVIES.filter(m => m && m.title)
      .map(m => ({ id: "movie-" + m.id, movie: m.title, created_at: m.created_at || "" }))
      .sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0))
      .slice(0, 6);
  }
  const weekAgo = Date.now() - 7 * 86400000;
  NOTIFS = rows.filter(n => { const t = n.created_at ? Date.parse(n.created_at) : 0; return !!t && t > weekAgo; });
  renderHomeNotifs();
  updateBellBadge();
}
function renderHomeNotifs() {
  /* Floating new-movie banners are retired — new releases now surface only
     through the header notification bell so the player stays unobstructed. */
  const wrap = document.getElementById("homeNotifs");
  if (wrap) wrap.innerHTML = "";
}

function dismissNotification(id) {
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem("camaflix_notifs_seen_v1")) || []; } catch (e) {}
  seen.push(id);
  try { localStorage.setItem("camaflix_notifs_seen_v1", JSON.stringify(seen)); } catch (e) {}
  NOTIFS = NOTIFS.filter(n => n.id !== id);
  renderHomeNotifs();
  updateBellBadge();
}
const TRAILERS_SITE_URL = window.CF_TRAILERS_SITE_URL || "https://camaflix-trailers.camaflixfilms.workers.dev";
function visitTrailersPromo() {
  window.open(TRAILERS_SITE_URL, "_blank");
}
function dismissTrailersPromo(e) {
  e.stopPropagation();
  try { localStorage.setItem("camaflix_promo_hidden_v1", "1"); } catch (e) {}
  const p = document.getElementById("trailersPromo");
  if (p) p.style.display = "none";
}
async function pushNotification(text, movieTitle) {
  const note = { text, movie: movieTitle || "", created_at: new Date().toISOString() };
  try {
    const loc = JSON.parse(localStorage.getItem("camaflix_notifs_v1")) || [];
    loc.unshift({ id: Date.now(), ...note });
    localStorage.setItem("camaflix_notifs_v1", JSON.stringify(loc.slice(0, 10)));
  } catch (e) {}
  if (_supabase) {
    try {
      await adminWrite({ action: "insert", table: "notifications", payload: [note] });
    } catch (e) {
      console.warn("Notification save skipped:", e.message);
    }
  }
  loadNotificationsFromCloud();
}

/* --- HEADER NOTIFICATION BELL (ringing icon + unread badge + dropdown) --- */
function bellSeenList() {
  try { return JSON.parse(localStorage.getItem("camaflix_notifs_seen_v1")) || []; } catch (e) { return []; }
}
function bellUnreadCount() {
  const seen = bellSeenList();
  return NOTIFS.filter(n => !seen.includes(n.id)).length;
}
function updateBellBadge() {
  const badge = document.getElementById("bellBadge");
  if (!badge) return;
  const n = bellUnreadCount();
  badge.innerText = n > 9 ? "9+" : String(n);
  badge.style.display = n ? "flex" : "none";
}
function closeNotifBell() {
  const panel = document.getElementById("notifBellPanel");
  if (panel) panel.style.display = "none";
}
function toggleNotifBell(e) {
  if (e) e.stopPropagation();
  const panel = document.getElementById("notifBellPanel");
  if (!panel) return;
  const willOpen = panel.style.display === "none";
  panel.style.display = willOpen ? "block" : "none";
  if (willOpen) renderNotifBellPanel();
}
function markAllNotifsSeen() {
  try { localStorage.setItem("camaflix_notifs_seen_v1", JSON.stringify(NOTIFS.map(n => n.id))); } catch (e) {}
  updateBellBadge();
}
function renderNotifBellPanel() {
  const panel = document.getElementById("notifBellPanel");
  if (!panel) return;
  if (!NOTIFS.length) {
    panel.innerHTML = `<div class="bell-empty">${icon("bell", 16)} No new releases yet.<small>New movie and episode alerts will appear here.</small></div>`;
    return;
  }
  panel.innerHTML = `<div class="bell-head"><b>${icon("bell", 15)} New Releases</b><button type="button" class="bell-mark" onclick="markAllNotifsSeen()">Mark all read</button></div>` +
    NOTIFS.slice(0, 6).map(n => {
      const mov = MOVIES.find(x => x.title === n.movie);
      const pic = (mov && mov.img)
        ? `<span class="bell-poster"><img src="${posterUrl(mov.img, 200)}" alt="${escapeHtml(n.movie || "New movie")}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/icon-192.png'"></span>`
        : '<span class="bell-poster"><img src="/icon-192.png" alt=""></span>';
      const meta = mov
        ? [mov.dubber, [mov.year, mov.country || (mov.countries || ""), mov.genre || (mov.genres || [])[0]].filter(Boolean).join(" \u2022 ")].filter(Boolean).join(" \u2014 ")
        : (n.text || "");
      const inner = `${pic}<span class="bell-txt"><b>${escapeHtml(n.movie || "New on Camaflix")}</b><span>${escapeHtml(meta)}</span></span>`;
      if (mov) return `<a class="bell-item" tabindex="0" href="${watchPathFor(mov, 1)}" onclick="closeNotifBell()">${inner}</a>`;
      return `<div class="bell-item" tabindex="0">${inner}</div>`;
    }).join("");
}

document.addEventListener("click", e => {
  const panel = document.getElementById("notifBellPanel");
  if (!panel || panel.style.display === "none") return;
  if (panel.contains(e.target)) return;
  if (e.target && e.target.closest && e.target.closest("#notifBellBtn")) return;
  closeNotifBell();
});

function partLetter(i) {
  return "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[i] || String(i + 1);
}
function partIndex(letter) {
  return "ABCDEFGHIJKLMNOPQRSTUVWXYZ".indexOf(String(letter || "").toUpperCase());
}
function episodePartValue(ep, index) {
  const raw = ep && (ep.part ?? ep.part_number ?? ep.partNumber ?? ep.episode ?? ep.num);
  if (typeof raw === "number" && isFinite(raw) && raw > 0) return raw;
  const value = String(raw == null ? "" : raw).trim();
  if (/^\d+$/.test(value)) return parseInt(value, 10);
  if (/^[a-z]$/i.test(value)) return value.toUpperCase().charCodeAt(0) - 64;
  return index + 1;
}
function partLabel(ep, index) {
  const raw = ep && (ep.part ?? ep.part_number ?? ep.partNumber ?? ep.num ?? ep.episode);
  return String(raw == null || raw === "" ? index + 1 : raw);
}
function partIndexForList(list, part) {
  const wanted = String(part == null ? "" : part).trim().toUpperCase();
  const direct = (list || []).findIndex((ep, i) => partLabel(ep, i).toUpperCase() === wanted || String(ep && ep.part || "").toUpperCase() === wanted);
  if (direct >= 0) return direct;
  const numeric = parseInt(wanted, 10);
  if (isFinite(numeric)) {
    const byNumber = (list || []).findIndex((ep, i) => episodePartValue(ep, i) === numeric);
    if (byNumber >= 0) return byNumber;
  }
  const letter = partIndex(wanted);
  return letter >= 0 ? letter : 0;
}
function partCountFor(m) {
  const l = getMoviePartsList(m);
  return l ? l.length : 0;
}
function titleGroupHtml(m) {
  const g = titleGroupOf(m.title, m.type);
  const t = escapeHtml(toTitleCase(g.base));
  return g.badge ? t + ' <span class="cf-title-badge">' + escapeHtml(g.badge) + "</span>" : t;
}

function hasMoviePartMarkers(m) {
  if (!m || !Array.isArray(m.episodes) || m.episodes.length < 2) return false;
  return m.episodes.some(ep => {
    if (!ep) return false;
    if (ep.part != null || ep.part_number != null) return true;
    if (ep.partNumber != null && ep.num == null && ep.episode == null) return true;
    return /^part\s+[a-d0-9]+$/i.test(String(ep.title || "").trim());
  });
}
function getMoviePartsList(m) {
  if (!m || m.type !== "movie") return null;
  if (Array.isArray(m.partList) && m.partList.length >= 2) return m.partList;
  if (hasMoviePartMarkers(m)) {
    return m.episodes.slice().sort((a, b) => episodePartValue(a, 0) - episodePartValue(b, 0));
  }
  if (m.partA && m.partB) {
    return [m.partA, m.partB];
  }
  return null;
}
function getMovieParts(m) {
  const list = getMoviePartsList(m);
  return list ? { partA: list[0], partB: list[1], list } : null;
}

function getVipUrls(m) {
  if (!m) return [];
  const raw = String(m.vipUrl || m.vip_url || "");
  return raw.split(/\n+|\s*\|\s*/).map(s => s.trim()).filter(Boolean);
}

function vipSplitHtml(m) {
  const vips = getVipUrls(m);
  if (!vips.length) return "";
  let labels = [];
  const parts = getMovieParts(m);
  if (parts) {
    labels = parts.list.map((ep, i) => `Part ${partLabel(ep, i)}`);
  } else if (m.type === "series" && Array.isArray(m.episodes) && m.episodes.length) {
    labels = m.episodes.map((_, i) => `Ep ${i + 1}`);
  } else {
    labels = ["Full"];
  }
  const shown = labels.map((lb, i) => {
    const ok = i < vips.length;
    return ok
      ? `<span style="white-space:nowrap"><a href="${escapeHtml(absoluteUrl(vips[i]))}" target="_blank" style="color:#25D366;text-decoration:none">${lb} ${icon("check", 12)}</a></span>`
      : `<span style="white-space:nowrap;color:#ff5555">${lb} ${icon("x", 12)}</span>`;
  }).join(" · ");
  const missing = labels.length - vips.length;
  const warn = missing > 0 ? ` <b style="color:#ff5555">${missing} missing</b>` : ` <span style="color:#25D366">${icon("check", 12)} complete</span>`;
  return `<div style="font-size:11px;color:#999;margin-top:2px">${icon("gem", 12)} VIP ${vips.length}/${labels.length}${warn}: ${shown}</div>`;
}

function logActivity(text) {
  ADMIN_LOGS.unshift({text, date: new Date().toLocaleString()});
  if(ADMIN_LOGS.length > 50) ADMIN_LOGS.pop();
}

async function uploadPosterFile(file) {
  if (!file) return;
  if (!file.type || file.type.indexOf("image/") !== 0) { alert("Please choose an image file (jpg, png, webp...)."); return; }
  const status = document.getElementById("qPosterUploadStatus");
  try {
    if (status) status.innerText = "Processing image...";
    const blob = await compressPoster(file);
    if (!_supabase) { alert("Cloud is not connected. Please paste a poster image link instead."); if (status) status.innerText = ""; return; }
    if (status) status.innerText = "↑ Uploading...";
    const ext = ((file.name || "").split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
    const path = "poster-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8) + "." + ext;
    const { error } = await _supabase.storage.from("posters").upload(path, blob, { contentType: "image/jpeg", upsert: true });
    if (error) { alert("Poster Upload Error: " + error.message); if (status) status.innerText = ""; return; }
    const { data } = _supabase.storage.from("posters").getPublicUrl(path);
    if (!data || !data.publicUrl) { alert("Poster uploaded but the public URL could not be generated. Paste a link instead."); if (status) status.innerText = ""; return; }
    document.getElementById("qPoster").value = data.publicUrl;
    if (status) status.innerText = "Poster uploaded!";
  } catch (e) {
    alert("Poster Upload Error: " + ((e && e.message) || "Could not process the image."));
    if (status) status.innerText = "";
  }
}

function compressPoster(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const maxW = 480;
      const scale = Math.min(1, maxW / img.width);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(b => b ? resolve(b) : reject(new Error("Could not process image.")), "image/jpeg", 0.82);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Could not read that image.")); };
    img.src = url;
  });
}

function handlePosterPaste(e) {
  const items = ((e.clipboardData || window.clipboardData) && (e.clipboardData || window.clipboardData).items) || [];
  for (const it of items) {
    if (it.type && it.type.indexOf("image/") === 0) {
      e.preventDefault();
      uploadPosterFile(it.getAsFile());
      return;
    }
  }
}

/* CARD PRESS TRANSITION + REAL WATCH LINKS (shows in Chrome history) */
function movieSlugFor(t){return String(t||"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"");}
/* Multi-dubber watch slugs: when one title exists with DIFFERENT dubbers,
   every version's watch URL carries "-by-<dubber>" (e.g. /watch/the-beast-by-sikov)
   so no dubbing is unreachable; single-dubber titles keep the plain slug.
   Cached on the MOVIES array identity so the scan runs once per catalog load. */
let _multiDubCache = { src: null, set: null };
function multiDubberSlugs(){
  if (_multiDubCache.src === MOVIES && _multiDubCache.set) return _multiDubCache.set;
  const seen = {};
  MOVIES.forEach(x => { const t = movieSlugFor(x && x.title); if (!t) return; (seen[t] = seen[t] || {})[rowDubberKey(x)]; });
  const s = new Set();
  for (const t in seen) if (Object.keys(seen[t]).length > 1) s.add(t);
  _multiDubCache = { src: MOVIES, set: s };
  return s;
}
function watchSlugFor(m){
  const t = movieSlugFor(m && m.title);
  if (t && multiDubberSlugs().has(t)) {
    const d = rowDubberSlug(m);
    if (d) return t + "-by-" + d;
  }
  return t || String((m && m.id) || "");
}
function rowDubberSlug(x){const raw=String((x&&x.dubber)||"").trim();if(!raw||raw.toLowerCase()==="unknown")return "";return movieSlugFor(raw);}
function rowDubberKey(x){return rowDubberSlug(x)||"-";}
function findMovieByWatchSlug(slug){
  const s = String(slug || "").toLowerCase().replace(/^-+|-+$/g, "");
  if (!s) return null;
  const titlesFor = x => [x && x.title].concat(x && Array.isArray(x.watchAliases) ? x.watchAliases : []);
  const matches = (x, slug) => titlesFor(x).some(title => movieSlugFor(title) === slug);
  const mm = /^(.+?)-by-([a-z0-9-]+)$/.exec(s);
  if (mm) {
    const hit = MOVIES.find(x => matches(x, mm[1]) && rowDubberSlug(x) === mm[2]);
    if (hit) return hit;
  }
  const list = MOVIES.filter(x => matches(x, s)).slice()
    .sort((a, b) => (parseInt(b && b.id, 10) || 0) - (parseInt(a && a.id, 10) || 0));
  const ok = x => x && (String(x.watchUrl || x.video_url || "").trim() || String(x.downloadUrl || x.download_url || "").trim() || String(x.downloadOverride || x.mirror_url || "").trim());
  const hasImg = x => x && String(x.img || x.poster || "").trim();
  return list.find(ok) || list.find(hasImg) || list[0] || null;
}
function watchPathFor(m, epNum){
  if (epNum && epNum > 1) return watchEpPathFor(m, epNum);
  return "/watch/" + watchSlugFor(m);
}
function watchEpPathFor(m, epNum){
  const slug = watchSlugFor(m);
  const hasParts = !!getMovieParts(m);
  /* TV = rows explicitly typed as series; movies with episode arrays are
     multi-part movies (Part A/B...) and must not become /watch/tv/ URLs. */
  const isTv = !hasParts && String(m && m.type || "").toLowerCase() === "series";
  if (isTv) {
    const n = (epNum && epNum > 0) ? epNum : (m.episodes && m.episodes[0] ? (m.episodes[0].num || 1) : 1);
    return "/watch/tv/" + slug + "/1/" + n;
  }
  return "/watch/movie/" + slug;
}
function pressCardExit(href){
  try{
    if(!href)return;
    if(window.__cfNavPending)return;
    window.__cfNavPending=true;
    try{window.location.href=href;}catch(e){}
    setTimeout(function(){ window.__cfNavPending=false; },400);
  }catch(e){try{window.location.href=href;}catch(e2){}}
}

document.addEventListener("click",function(e){
  if(e.target&&e.target.closest&&e.target.closest("[data-fav]"))return;
  const card=e.target&&e.target.closest?e.target.closest("a.card,a.row-card,a.search-hit"):null;
  if(!card)return;
  const href=card.getAttribute("href")||"";
  if(!href||href.charAt(0)==="#")return;
  card.classList.add("is-pressed");
  pressCardExit(card.href);
},true);
window.addEventListener("pageshow",function(){
  try{
    document.querySelectorAll(".is-pressed").forEach(function(el){el.classList.remove("is-pressed");});
    window.__cfNavPending=false;
  }catch(e){}
});
/* STRONG DOWNLOAD BUTTON: plain native <a href> to the Cloudflare Worker.
   No JS interception, no iframe tricks, no serverless function — the browser/OS
   download manager handles the click the instant it lands. */
function markDl(btn, rawUrl, fname) {
  if (!btn) return;
  const u = buildDownloadUrl(absoluteUrl(rawUrl || ""), fname);
  btn.setAttribute("data-dl", "1");
  if (!u) { btn.removeAttribute("href"); btn.style.display = "none"; return; }
  btn.setAttribute("href", u);
  btn.setAttribute("download", String(fname || "Camaflix-Download.mp4"));
  btn.setAttribute("referrerpolicy", "origin");
  /* rel="noopener" WITHOUT noreferrer: the Worker's hotlink lock rejects
     requests with no Referer, and noreferrer strips it — new-tab opens then
     hit "Access Denied: Hotlinking blocked". referrerpolicy="origin" keeps
     the leak minimal (origin only, never the full page URL). */
  btn.setAttribute("rel", "noopener");
  btn.setAttribute("referrerpolicy", "origin");
  btn.setAttribute("target", epDownloadTarget());
}
/* CLICK FEEDBACK: every download button (cards + hero) blinks twice when
   tapped so the tap always visibly registers, even before navigation. */
document.addEventListener("click",function(eDL){
  try{
    const t=eDL.target;
    const btn=t&&t.closest?t.closest("a[data-dl],#heroDownloadBtn"):null;
    if(!btn)return;
    btn.classList.remove("dl-blink");
    void btn.offsetWidth;
    btn.classList.add("dl-blink");
  }catch(eDL2){}
},true);
document.addEventListener("animationend",function(eAE){
  try{
    if(eAE.animationName==="dlBlink"&&eAE.target&&eAE.target.classList)eAE.target.classList.remove("dl-blink");
  }catch(eAE2){}
},true);
function dlToast(msg){
  try{
    let t=document.getElementById("cfDlToast");
    if(!t){
      t=document.createElement("div");
      t.id="cfDlToast";
      t.style.cssText="position:fixed;left:50%;bottom:96px;transform:translateX(-50%);background:#141418;color:#f4f4f6;border:1px solid #26262e;border-radius:9px;padding:9px 14px;font-size:12.5px;font-weight:600;z-index:9999;box-shadow:0 10px 26px rgba(0,0,0,0.6)";
      document.body.appendChild(t);
    }
    t.textContent=msg;
    t.style.display="block";
    clearTimeout(t._h);
    t._h=setTimeout(function(){t.style.display="none";},2600);
  }catch(e){}
}
/* CHROME-STYLE TOP PROGRESS BAR: 3px glowing bar pinned to the very top
   (0% -> 75% -> 100% -> clean fade). Purely cosmetic and pointer-events:none,
   so browsing and playback continue while the file downloads natively. */
function triggerTopDownloadBar(autoDoneMs){
  try{
    /* Load-synced loader owns the bar when present (injected into every
       page): start() trickles and auto-completes after autoDoneMs for
       non-navigation actions; real page loads finish on the load event. */
    if(window.CFLoader&&window.CFLoader.start){window.CFLoader.start(autoDoneMs||0);return;}
    let bar=document.getElementById("camaflix-top-loader");
    if(!bar){
      bar=document.createElement("div");
      bar.id="camaflix-top-loader";
      bar.innerHTML='<div class="camaflix-top-loader-fill"></div>';
      (document.body||document.documentElement).appendChild(bar);
    }
    const fill=bar.firstChild;
    bar.classList.add("active");
    fill.style.transition="none";
    fill.style.width="0%";
    fill.style.opacity="1";
    void fill.offsetWidth;
    fill.style.transition="width 1.6s cubic-bezier(.1,.7,.3,1)";
    fill.style.width="75%";
    clearTimeout(bar._h1);clearTimeout(bar._h2);clearTimeout(bar._h3);
    bar._h1=setTimeout(function(){fill.style.transition="width .5s ease-out";fill.style.width="100%";},1500);
    bar._h2=setTimeout(function(){fill.style.opacity="0";},2100);
    bar._h3=setTimeout(function(){bar.classList.remove("active");},2700);
  }catch(e){}
}
/* Download click feedback only — never preventDefault(): the <a> tag is
   handled natively by the browser/OS (download manager, new tab, or the TV
   browser's storage prompt). */
document.addEventListener("click",function(e){
  const el=e.target&&e.target.closest?e.target.closest("a[data-dl],#heroDownloadBtn"):null;
  if(!el)return;
  const href=el.getAttribute("href")||"";
  const wb=(typeof window!=="undefined"&&window.CF_DL_WORKER)||"https://mp4-proxy.camaflixfilms.workers.dev";
  if(href.indexOf(wb)!==0)return;
  triggerTopDownloadBar(2400);
  dlToast("Starting download: "+(el.getAttribute("download")||"Camaflix-Download.mp4"));
},true);

/* CHROME-MOBILE-STYLE LOADING LINE ON EVERY CONTENT-LOADING CLICK: internal
   navigations, movie cards, Watch Now, section switches — anything that
   loads new content gets the same 3px top bar. External links, the bell,
   open panels and plain toggles never fire it. */
document.addEventListener("click",function(e){
  try{
    if(e.defaultPrevented)return;
    const t=e.target&&e.target.closest?e.target:null;
    if(!t)return;
    if(t.closest("#notifBellBtn,#notifBellPanel,#moreSheet,.modal-bg,.search-overlay,.bell-mark"))return;
    const el=t.closest("a[href],[onclick]");
    if(!el||el.closest("a[data-dl]"))return;
    const href=el.getAttribute("href")||"";
    if(/^(https?:)?\/\//i.test(href)&&href.indexOf(location.origin)!==0)return;
    const oc=el.getAttribute("onclick")||"";
    const internal=href.indexOf("/")===0||href.indexOf(location.origin)===0||href.indexOf("#")===0;
    if(internal||/\b(openMovie|openDubberFromSlug|openGenreFromSlug|show|mountCatalog|toggleFav)\s*\(/.test(oc))triggerTopDownloadBar(3200);
  }catch(eL){}
},true);

/* ---------------- MY LIST (FAVORITES) ---------------- */
const FAV_KEY = "camaflix_favorites_v1";
let favSet = (function(){try{const raw=JSON.parse(localStorage.getItem(FAV_KEY)||"[]");return new Set(Array.isArray(raw)?raw.map(String):[]);}catch(e){return new Set();}})();
function saveFavs(){try{localStorage.setItem(FAV_KEY,JSON.stringify([...favSet]));}catch(e){}}
function favTitles(title) {
  const row = MOVIES.find(m => m && (m.title === title || (Array.isArray(m.watchAliases) && m.watchAliases.includes(title))));
  return row ? [row.title].concat(Array.isArray(row.watchAliases) ? row.watchAliases : []) : [title];
}
function favActive(title) {
  return favTitles(title).some(t => favSet.has(t));
}
function toggleFav(title,ev){
  if(ev){try{ev.preventDefault();ev.stopPropagation();}catch(e0){}}
  const t=String(title||"");if(!t)return false;
  const titles=favTitles(t);const wasActive=titles.some(x=>favSet.has(x));
  titles.forEach(x=>{if(wasActive)favSet.delete(x);});
  if(!wasActive)favSet.add(titles[0]);
  saveFavs();syncFavMarks();paintFavBadge();
  const el=ev&&ev.currentTarget;
  if(el&&el.classList){el.classList.add("pop");setTimeout(function(){el.classList.remove("pop");},340);}
  return !wasActive;
}
function syncFavMarks(){
  try{
    document.querySelectorAll("[data-fav]").forEach(function(el){
      const on=favActive(el.getAttribute("data-fav"));
      el.classList.toggle("on",on);
      el.textContent=on?"\u2665":"\u2661";
      el.setAttribute("aria-pressed",on?"true":"false");
    });
  }catch(e){}
}
function paintFavBadge(){
  document.querySelectorAll(".favCountBadge").forEach(function(el){el.innerText=favSet.size;});
}
function renderFavorites(){
  const grid=document.getElementById("favGrid");if(!grid)return;
  const list=MOVIES.filter(m=>favActive(m.title));
  grid.innerHTML=list.length?list.map(m=>card(m,{fav:true})).join(""):`<div class="empty-state" style="grid-column:1/-1">${icon("heart-o", 15)} No favourites yet. Tap the heart on a movie you love to add it here.</div>`;
  paintFavBadge();syncFavMarks();
}
/* keep hearts in sync across every re-render (mutation-safe, debounced) */
(function(){
  if(window.__cfFavSync)return;window.__cfFavSync=true;
  let favT=null;
  try{new MutationObserver(function(){clearTimeout(favT);favT=setTimeout(syncFavMarks,50);}).observe(document.body,{childList:true,subtree:true});}catch(e){}
  document.addEventListener("DOMContentLoaded",syncFavMarks);
})();
/* Bottom-center parts/episodes pill + relative upload timestamp for cards */
function filmIcon(){
  return '<svg viewBox="0 0 24 24" width="12" height="12" fill="#e50914" aria-hidden="true"><path d="M18 3v2h-2V3H8v2H6V3H4v18h2v-2h2v2h8v-2h2v2h2V3h-2zM8 17H6v-2h2v2zm0-4H6v-2h2v2zm0-4H6V7h2v2zm10 8h-2v-2h2v2zm0-4h-2v-2h2v2zm0-4h-2V7h2v2z"/></svg>';
}
function adultTag(){
  return '<svg class="badge-18-plus" width="20" height="20" viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="18 Plus" style="display:inline-block;vertical-align:-3px;margin-left:6px;flex-shrink:0"><circle cx="100" cy="100" r="82" fill="none" stroke="#E60000" stroke-width="18" stroke-dasharray="402 115" stroke-dashoffset="-12"/><path d="M152 24 H168 V44 H188 V60 H168 V80 H152 V60 H132 V44 H152 Z" fill="#FFFFFF"/><text x="96" y="134" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="96" font-weight="800" fill="#FFFFFF">18</text></svg>';
}
function episodeCountOf(m){
  if (Array.isArray(m.episodes)) return m.episodes.length;
  const n = parseInt(m.episodes, 10);
  return isNaN(n) ? 0 : n;
}
function countPill(m){
  let label = "";
  if (m.type === "series") {
    const n = episodeCountOf(m);
    label = n ? (n === 1 ? "1 Episode" : n + " Episodes") : "";
    if (!label) return "";
  } else {
    const parts = getMovieParts(m);
    if (!parts) return "";
    const n = partCountFor(m) || parts.list.length || 2;
    label = n === 1 ? "1 Part" : n + " Parts";
  }
  return `<span class="cf-count-pill">${filmIcon()}${label}</span>`;
}
/* Red genre pill over the poster's top-left corner — mirrors lib/cards.js. */
function genreTag(m){
  const g = String((m && m.genre) || "").split(",")[0].trim();
  if (!g) return "";
  return `<span class="genre-tag">${escapeHtml(g.toUpperCase())}</span>`;
}
function cardAgo(m){
  const t = Date.parse(m && (m.updated_at || m.created_at) || "");
  if (!t || isNaN(t)) return "";
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  const mins = Math.floor(s / 60);
  if (mins < 60) return mins === 1 ? "1 minute ago" : mins + " minutes ago";
  const h = Math.floor(mins / 60);
  if (h < 24) return h === 1 ? "1 hour ago" : h + " hours ago";
  const d = Math.floor(h / 24);
  if (d === 1) return "1 day ago";
  if (d < 7) return d + " days ago";
  const w = Math.floor(d / 7);
  if (d < 30) return w === 1 ? "last week" : w + " weeks ago";
  const mo = Math.floor(d / 30);
  if (mo === 1) return "last month";
  if (mo < 12) return mo + " months ago";
  const y = Math.floor(d / 365);
  return y === 1 ? "last year" : y + " years ago";
}
function cardFavButton(m){
  const safeTitle = (m.title || "").replace(/'/g, "\\'");
  const favAttr = escapeHtml(m.title).replace(/"/g, "&quot;");
  return `<span class="fav-btn fav-btn-sm" role="button" aria-label="Shyira kuri My List" aria-pressed="false" data-fav="${favAttr}" onclick="event.preventDefault();event.stopPropagation();toggleFav('${safeTitle}',event)">${icon("heart-o", 14)}</span>`;
}
function cardDubberBadge(m){
  const badge = renderDubberBadge(m.dubber, false, false);
  const name = String(m.dubber || "").trim();
  if (!name || name.toLowerCase() === "unknown") return badge;
  const href = "/umusobanuzi/" + dubberSlugFor(name);
  return badge.replace('<span class="dubber-pill"', `<span class="dubber-pill" role="link" tabindex="0" data-href="${href}" onclick="event.preventDefault();event.stopPropagation();location.href=this.dataset.href" onkeydown="if(event.key==='Enter'){event.preventDefault();location.href=this.dataset.href}"`);
}
function cardFoot(m){
  const time = cardAgo(m);
  const rating = Number(m.rating) > 0 ? `<span class="card-rating">${icon("star", 11)} ${escapeHtml(m.rating)}</span>` : "";
  const fresh = movieIsFresh(m) ? `<span class="card-new">NEW</span>` : "";
  return `<span class="card-foot card-footer">${cardDubberBadge(m)}${rating}${fresh}${time ? `<span class="card-time">${time}</span>` : ""}${cardFavButton(m)}</span>`;
}

/* Meta line under a title: YEAR • COUNTRY • GENRE — nothing else.
   Year/country stay muted gray; genre is wrapped in .meta-genre (brand red).
   Returns HTML — every segment is escaped here. Multi-part / episode counts
   live in the poster badge (countPill). */
function metaLine(m, extraHtml) {
  const segs = [];
  if (m.year) segs.push(escapeHtml(String(m.year)));
  const ctry = String(m.country || "").trim();
  if (ctry) segs.push(escapeHtml(ctry));
  if (m.genre) segs.push('<span class="meta-genre">' + escapeHtml(String(m.genre).trim()) + "</span>");
  let out = segs.join(" • ");
  if (extraHtml) out += (out ? " • " : "") + extraHtml;
  return out;
}

function rowCard(m, opts) {
  const safeTitle = (m.title || "").replace(/'/g, "\\'");
  const isErotic = String(m.genre || "").toLowerCase() === "erotic";
  let meta = "";
  if (m.comingSoon || m.coming_soon) {
    meta = metaLine(m, '<span class="meta-red">Coming Soon</span>');
  } else {
    meta = metaLine(m);
  }
  if (m.comingSoon || m.coming_soon) {
    return `<a class="row-card" href="${watchPathFor(m, 1)}">
    <span class="row-tag soon">${icon("clock", 12)} COMING SOON</span>
        <span class="card-poster">${genreTag(m)}<img src="${posterUrl(m.img, 400)}" alt="${escapeHtml(trimDubberFromTitle(m.title))}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=fallbackPoster('${safeTitle}')">${countPill(m)}</span>
    <h4>${titleGroupHtml(m)}${isErotic ? adultTag() : ""}</h4>
    <p>${meta}</p>
    ${cardFoot(m)}
  </a>`;
  }
  return `<a class="row-card" href="${watchPathFor(m, 1)}">
        <span class="card-poster">${genreTag(m)}<img src="${posterUrl(m.img, 400)}" alt="${escapeHtml(trimDubberFromTitle(m.title))}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=fallbackPoster('${safeTitle}')">${countPill(m)}</span>
    <h4>${titleGroupHtml(m)}${isErotic ? adultTag() : ""}</h4>
    <p>${meta}</p>
    ${cardFoot(m)}
  </a>`;
}

function card(m, opts) {
  const safeTitle = (m.title || "").replace(/'/g, "\\'");
  const isErotic = String(m.genre || "").toLowerCase() === "erotic";
  const parts = getMovieParts(m);
  if (m.comingSoon || m.coming_soon) {
    return `<a class="card" href="${watchPathFor(m, 1)}">
    <span class="${m.type === "series" ? "series-tag" : "part-tag"} soon">${icon("clock", 12)} COMING SOON</span>
        <span class="card-poster">${genreTag(m)}<img src="${posterUrl(m.img, 400)}" alt="${escapeHtml(trimDubberFromTitle(m.title))}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=fallbackPoster('${safeTitle}')">${countPill(m)}</span>
    <h3>${titleGroupHtml(m)}${isErotic ? adultTag() : ""}</h3>
    <p>${metaLine(m, '<span class="meta-red">Coming Soon</span>')}</p>
    ${cardFoot(m)}
  </a>`;
  }
  return `<a class="card" href="${watchPathFor(m, 1)}">
        <span class="card-poster">${genreTag(m)}<img src="${posterUrl(m.img, 400)}" alt="${escapeHtml(trimDubberFromTitle(m.title))}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=fallbackPoster('${safeTitle}')">${countPill(m)}</span>
    <h3>${titleGroupHtml(m)}${isErotic ? adultTag() : ""}</h3>
    <p>${metaLine(m)}</p>
    ${cardFoot(m)}
  </a>`;
}

