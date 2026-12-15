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
  return (ep.dl ? parseUniversalLink(ep.dl).downloadUrl : "") || ep.downloadUrl || parseUniversalLink(ep.url || "").downloadUrl || "";
}
function epDownloadUrl(idx) {
  const ep = currentMovie && Array.isArray(currentMovie.episodes) ? currentMovie.episodes[idx] : null;
  if (!ep) return "#";
  return buildDownloadUrl(epDlRaw(ep), `${currentMovie.title}-Ep${ep.num || idx + 1}-Camaflix.mp4`);
}
function epRowHtml(ep, idx) {
  const isNew = epIsNew(ep);
  const hasDl = !!epDlRaw(ep);
  return `<div class="ep-item ${idx === currentEpIndex ? 'active' : ''}" onclick="playEpisode(${idx}, this)">
    <span class="ep-name">${escapeHtml(ep.title || ("Episode " + (idx + 1)))}${isNew ? ' <span class="ep-new">NEW</span>' : ""}</span>
    <span class="ep-actions">
      <button class="ep-watch" type="button" onclick="event.stopPropagation();playEpisode(${idx}, this.closest('.ep-item'))">▶ Watch</button>
      ${hasDl ? `<button class="ep-dl" type="button" onclick="event.stopPropagation();downloadEpisode(${idx})">${icon("download", 13)} Download</button>` : ""}
    </span>
  </div>`;
}
let NOTIFS = [];
async function loadNotificationsFromCloud() {
  let rows = [];
  if (_supabase) {
    try {
      const { data, error } = await _supabase.from('notifications').select('*').order('id', { ascending: false }).limit(6);
      if (!error && Array.isArray(data)) rows = data;
    } catch (e) {}
  }
  if (!rows.length) {
    try { rows = JSON.parse(localStorage.getItem("camaflix_notifs_v1")) || []; } catch (e) {}
  }
  const weekAgo = Date.now() - 7 * 86400000;
  NOTIFS = rows.filter(n => { const t = n.created_at ? Date.parse(n.created_at) : 0; return !!t && t > weekAgo; });
  renderHomeNotifs();
  updateBellBadge();
}
function renderHomeNotifs() {
  const wrap = document.getElementById("homeNotifs");
  if (!wrap) return;
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem("camaflix_notifs_seen_v1")) || []; } catch (e) {}
  const items = NOTIFS.filter(n => !seen.includes(n.id));
  if (!items.length) { wrap.innerHTML = ""; return; }
  wrap.innerHTML = items.slice(0, 2).map(n => {
    const mov = MOVIES.find(x => x.title === n.movie);
    const pic = (mov && mov.img)
      ? `<div class="notif-poster-wrap"><img class="notif-poster" src="${posterUrl(mov.img, 300)}" alt="${escapeHtml(n.movie || "New movie")}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/icon-192.png'"></div>`
      : ``;
    const title = /trailer/i.test(n.text || "") ? "Trailer Added!" : /new episode|📺/i.test(n.text || "") ? "Episode Added!" : "Movie Added!";
    return `
    <div class="notif-banner">
      ${pic}
      <div class="notif-content">
        <div class="notif-txt">
          <small class="notif-kicker">New — Camaflix</small>
          <b class="notif-title">${title}</b>
          <span class="notif-desc"><strong>${escapeHtml(n.movie || "New on Camaflix")}</strong> — ${escapeHtml(n.text || "")}</span>
        </div>
        ${n.movie ? (mov ? `<a class="notif-watch" href="${watchPathFor(mov, 1)}" onclick="event.preventDefault();openMovie('${(n.movie || "").replace(/'/g, "\\'")}')">▶ Watch Now</a>` : `<button class="notif-watch" onclick="openMovie('${(n.movie || "").replace(/'/g, "\\'")}')">▶ Watch Now</button>`) : ""}
      </div>
      <button class="notif-close" title="Dismiss" aria-label="Close notification" onclick="dismissNotification(${n.id})">${icon("x", 13)}</button>
    </div>`;
  }).join("");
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
const TRAILERS_SITE_URL = "https://camaflixtraillers.vercel.app";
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
    panel.innerHTML = `<div class="bell-empty">${icon("bell", 16)} No new notifications yet.<small>New movie and episode alerts will appear here.</small></div>`;
    return;
  }
  panel.innerHTML = `<div class="bell-head"><b>${icon("bell", 15)} Notifications</b><button type="button" class="bell-mark" onclick="markAllNotifsSeen()">Mark all seen</button></div>` +
    NOTIFS.slice(0, 6).map(n => {
      const mov = MOVIES.find(x => x.title === n.movie);
      const pic = (mov && mov.img)
        ? `<span class="bell-poster"><img src="${posterUrl(mov.img, 200)}" alt="${escapeHtml(n.movie || "New movie")}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/icon-192.png'"></span>`
        : '<span class="bell-poster"><img src="/icon-192.png" alt=""></span>';
      const title = /trailer/i.test(n.text || "") ? "Trailer Added!" : /new episode|📺/i.test(n.text || "") ? "Episode Added!" : "Movie Added!";
      const open = n.movie ? `onclick="closeNotifBell();openMovie('${(n.movie || "").replace(/'/g, "\\'")}')"` : "";
      return `<div class="bell-item" ${open}>${pic}<span class="bell-txt"><b>${escapeHtml(title)}</b><span><strong>${escapeHtml(n.movie || "New on Camaflix")}</strong> — ${escapeHtml(n.text || "")}</span></span></div>`;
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
function partCountFor(m) {
  const l = getMoviePartsList(m);
  return l ? l.length : 0;
}
function getMoviePartsList(m) {
  if (!m || m.type !== "movie") return null;
  if (Array.isArray(m.partList) && m.partList.length >= 2) return m.partList;
  if (Array.isArray(m.episodes) && m.episodes.length >= 2 && (String(m.episodes[0].part || "") === "A" || String(m.episodes[0].part || "") === "1" || m.episodes[0].part === 1)) {
    return m.episodes;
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
    labels = parts.list.map((_, i) => `Part ${partLetter(i)}`);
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
function watchPathFor(m, epNum){
  if (epNum && epNum > 1) return watchEpPathFor(m, epNum);
  return "/watch/" + movieSlugFor(m && m.title);
}
function watchEpPathFor(m, epNum){
  const slug = movieSlugFor(m && m.title);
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
/* STRONG DOWNLOAD BUTTON: direct MP4 links download automatically (no new tab) */
function markDl(btn,rawUrl,fname){
  if(!btn)return;
  const u=buildDownloadUrl(absoluteUrl(rawUrl||""),fname);
  btn.setAttribute("href",u||"#");
  /* Worker-proxied link (window.CF_DL_WORKER): navigate natively - the worker
     answers with attachment headers. NO data-dl, or the click interceptor
     would re-route the worker URL back through /api/download. */
  if(u && u.indexOf("#")!==0 && typeof window!=="undefined" && window.CF_DL_WORKER && u.indexOf(window.CF_DL_WORKER)===0){
    btn.removeAttribute("data-dl");
    btn.setAttribute("data-url",u);
    btn.setAttribute("data-filename",String(fname||"Camaflix-Download.mp4").replace(/\.[a-z0-9]+$/i,"")+".mp4");
    btn.setAttribute("download",String(fname||"Camaflix-Download.mp4").replace(/\.[a-z0-9]+$/i,"")+".mp4");
    btn.setAttribute("rel","noopener noreferrer");
    return;
  }
  btn.setAttribute("data-dl","1");
  btn.setAttribute("data-url",u||"#");
  btn.setAttribute("data-filename",fname||"Camaflix-Download.mp4");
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
function isDirectFileUrl(u){
  const s=String(u||"").toLowerCase();
  if(/\.(mp4|mkv|webm|mov|avi|m4v|mp3|m4a|aac|ogg|wav|3gp|ts)(\?|#|$)/.test(s))return true;
  return s.indexOf("drive.usercontent.google.com/download")!==-1;
}
function downloadAnchor(href,filename){
  const a=document.createElement("a");
  a.href=href;
  if(filename)a.setAttribute("download",filename);
  a.rel="noopener";a.style.display="none";
  document.body.appendChild(a);a.click();
  setTimeout(function(){try{a.remove();}catch(e){}},20000);
}
/* Hidden-iframe download: the browser's download manager picks the file up
   from any response carrying a Content-Disposition attachment header, while
   the page itself never navigates away. */
function iframeDownload(href){
  try{
    const fr=document.createElement("iframe");
    fr.style.display="none";
    fr.src=href;
    document.body.appendChild(fr);
    setTimeout(function(){try{fr.remove();}catch(e){}},600000);
  }catch(e){try{window.open(href,"_blank");}catch(e2){}}
}
function proxyDownload(u,fname){
  try{
    const fr=document.createElement("iframe");
    fr.style.display="none";
    fr.src="/api/download?u="+encodeURIComponent(u)+"&f="+encodeURIComponent(fname||"Camaflix-Download.mp4");
    document.body.appendChild(fr);
    setTimeout(function(){try{fr.remove();}catch(e){}},600000);
  }catch(e){try{window.open(u,"_blank");}catch(e2){}}
}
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
function dlHostPageFamily(u){
  try{return /(^|\.)anonsharing\.com$|(^|\.)burstcloud\.co$/i.test(new URL(u,window.location.href).hostname);}catch(e){return false;}
}
/* Smart download: ask the server first (tiny JSON probe, no streaming).
   file -> hidden-iframe the proxy; page -> open the host page in a tab;
   none -> tell the visitor instead of blinking silently. */
function proxySmartDownload(href){
  try{
    fetch(href+(href.indexOf("?")===-1?"?":"&")+"probe=1",{headers:{accept:"application/json"}})
      .then(function(r){return r.json();})
      .then(function(j){
        if(j&&j.mode==="file"){iframeDownload(href);return;}
        if(j&&j.mode==="page"&&j.url){window.open(j.url,"_blank");return;}
        dlToast("No downloadable file for this title yet");
      })
      .catch(function(){iframeDownload(href);});
  }catch(e){iframeDownload(href);}
}
function downloadFile(url,fname){
  const u=absoluteUrl(String(url||"").trim());
  if(!u||u==="#")return;
  /* Worker links already carry ?url=&title= and answer with attachment
     headers - load them straight into the hidden iframe. Wrapping them in
     /api/download?u= made our own server fetch the worker, whose domain lock
     rejected the request and the download silently died. */
  const wb=(typeof window!=="undefined"&&window.CF_DL_WORKER)||"";
  if(wb&&u.indexOf(wb)===0){iframeDownload(u);return;}
  /* FILE-HOST FAMILY: vibuxer.com/f/<id> is the host's streaming page and
     never starts a download on its own - its real "Download File" page lives
     at /f/<id>_n (one recaptcha tap). Send the visitor straight there so the
     download button actually leads to a download instead of a video page. */
  const fam=u.match(/^(https?:\/\/(?:www\.)?vibuxer\.com\/f\/([a-zA-Z0-9]+))\/?(?:[?#].*)?$/i);
  const openUrl=(fam&&!/_n$/i.test(fam[2]))?fam[1]+"_n":u;
  if(fam){window.open(openUrl,"_blank");return;}
  /* INSTANT CLICK: a direct .mp4 straight from the DB streams through the
     Worker in a hidden iframe with ZERO ?probe=1 round-trip. /api/download
     stays as the fallback when no Worker is configured. Google Drive
     usercontent links stay raw (the Worker 502s Google's interstitial). */
  if(wb&&isDirectFileUrl(openUrl)&&!dlHostPageFamily(openUrl)&&!/drive\.usercontent\.google\.com/i.test(openUrl)){
    const sep=wb.indexOf("?")===-1?"?":"&";
    const t=String(fname||"Camaflix-Download.mp4").replace(/\.mp4$/i,"").replace(/[^a-zA-Z0-9 ._-]/g,"").trim()||"Camaflix-Download";
    iframeDownload(wb+sep+"url="+encodeURIComponent(openUrl)+"&title="+encodeURIComponent(t));
    return;
  }
  if(!isDirectFileUrl(openUrl)||dlHostPageFamily(openUrl)){
    /* Embeds, playlists, Drive shares and page-family hosts: the server
       resolves and verifies the real file (Bunny embeds/playlists convert to
       direct MP4 renditions), or reports a host page to open in a tab. */
    proxySmartDownload("/api/download?u="+encodeURIComponent(openUrl)+"&f="+encodeURIComponent(fname||"Camaflix-Download.mp4"));
    return;
  }
  let so=false;
  try{so=new URL(u,window.location.href).origin===window.location.origin;}catch(e){}
  if(so)downloadAnchor(u,fname||"Camaflix-Download.mp4");
  else proxyDownload(u,fname||"Camaflix-Download.mp4");
}
function downloadEpisode(idx){
  const ep=currentMovie&&Array.isArray(currentMovie.episodes)?currentMovie.episodes[idx]:null;
  if(!currentMovie||!ep)return;
  const raw=epDownloadUrl(idx);
  if(!raw||raw==="#")return;
  const epNo=parseInt(ep.episode,10)||parseInt(ep.num,10)||idx+1;
  const sNum=parseInt(ep.season,10)||parseInt(currentMovie.season,10)||1;
  const fname="Camaflix-"+currentMovie.title+" S"+sNum+"-Ep"+String(epNo).padStart(2,"0")+".mp4";
  /* Worker mode (now the locked default): the raw link is already a
     <worker>/?url=&title= link for direct files - iframe it directly. */
  const wb=(typeof window!=="undefined"&&window.CF_DL_WORKER)||"";
  if(wb&&raw.indexOf(wb)===0){iframeDownload(raw);return;}
  const direct=(function(){if(isDirectFileUrl(raw))return raw;const d=cfDriveDirect(raw);return d&&isDirectFileUrl(d)?d:"";})();
  if(!direct){window.open(raw,"_blank");return;}
  /* INSTANT CLICK: direct episode files go straight to the Worker iframe —
     no probe round-trip; the slug probe below stays as the fallback. */
  if(wb&&isDirectFileUrl(direct)&&!/drive\.usercontent\.google\.com/i.test(direct)){
    const sep=wb.indexOf("?")===-1?"?":"&";
    iframeDownload(wb+sep+"url="+encodeURIComponent(direct)+"&title="+encodeURIComponent(fname.replace(/\.mp4$/i,"")));
    return;
  }
  /* No worker configured: the slug probe re-resolves THIS episode by its
     episode number, verifies the real file (Bunny conversion included) and
     applies the hotlink Referer escalation a raw link cannot survive. */
  const slug=String(currentMovie.title||"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"");
  proxySmartDownload("/api/download?slug="+encodeURIComponent(slug)+"&type=series&part="+epNo+"&f="+encodeURIComponent(fname));
}
document.addEventListener("click",function(e){
  const el=e.target&&e.target.closest?e.target.closest("[data-dl]"):null;
  if(!el)return;
  const ownHref=el.getAttribute("href")||"";
  if(ownHref.indexOf("/api/download")===0){
    /* Server proxy link (slug or ?u= form): probe it first so a verified
       file downloads in a hidden iframe while a host page opens in a tab —
       loading it blind made page links 302 invisibly (button only blinked). */
    e.preventDefault();e.stopImmediatePropagation();
    proxySmartDownload(ownHref);
    return;
  }
  e.preventDefault();e.stopImmediatePropagation();
  downloadFile(el.getAttribute("data-url")||ownHref,el.getAttribute("data-filename")||"");
},true);

/* ---------------- MY LIST (FAVORITES) ---------------- */
const FAV_KEY = "camaflix_favorites_v1";
let favSet = (function(){try{const raw=JSON.parse(localStorage.getItem(FAV_KEY)||"[]");return new Set(Array.isArray(raw)?raw.map(String):[]);}catch(e){return new Set();}})();
function saveFavs(){try{localStorage.setItem(FAV_KEY,JSON.stringify([...favSet]));}catch(e){}}
function toggleFav(title,ev){
  if(ev){try{ev.preventDefault();ev.stopPropagation();}catch(e0){}}
  const t=String(title||"");if(!t)return false;
  if(favSet.has(t))favSet.delete(t);else favSet.add(t);
  saveFavs();syncFavMarks();paintFavBadge();
  const el=ev&&ev.currentTarget;
  if(el&&el.classList){el.classList.add("pop");setTimeout(function(){el.classList.remove("pop");},340);}
  return favSet.has(t);
}
function syncFavMarks(){
  try{
    document.querySelectorAll("[data-fav]").forEach(function(el){
      const on=favSet.has(el.getAttribute("data-fav"));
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
  const list=MOVIES.filter(m=>favSet.has(m.title));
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
function cardFoot(m){
  const time = cardAgo(m);
  return `<span class="card-foot">${renderDubberBadge(m.dubber, false, false)}${time ? `<span class="card-time">${time}</span>` : ""}</span>`;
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
  const favAttr = escapeHtml(m.title).replace(/"/g, "&quot;");
  const fav = opts && opts.fav ? '<span class="fav-btn" role="button" aria-label="Shyira kuri My List" data-fav="' + favAttr + '" onclick="event.preventDefault();event.stopPropagation();toggleFav(\'' + safeTitle + '\',event)">' + icon("heart-o", 15) + "</span>" : "";
  let meta = "";
  if (m.comingSoon || m.coming_soon) {
    meta = metaLine(m, '<span class="meta-red">Coming Soon</span>');
  } else {
    meta = metaLine(m);
  }
  if (m.comingSoon || m.coming_soon) {
    return `<a class="row-card" href="${watchPathFor(m, 1)}">
    <span class="row-tag soon">${icon("clock", 12)} COMING SOON</span>
    ${fav}
        <span class="card-poster">${genreTag(m)}<img src="${posterUrl(m.img, 400)}" alt="${escapeHtml(m.title)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=fallbackPoster('${safeTitle}')">${countPill(m)}</span>
    <h4>${escapeHtml(toTitleCase(m.title))}${isErotic ? adultTag() : ""}</h4>
    <p>${meta}</p>
    ${cardFoot(m)}
  </a>`;
  }
  return `<a class="row-card" href="${watchPathFor(m, 1)}">
    ${fav}
        <span class="card-poster">${genreTag(m)}<img src="${posterUrl(m.img, 400)}" alt="${escapeHtml(m.title)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=fallbackPoster('${safeTitle}')">${countPill(m)}</span>
    <h4>${escapeHtml(toTitleCase(m.title))}${isErotic ? adultTag() : ""}</h4>
    <p>${meta}</p>
    ${cardFoot(m)}
  </a>`;
}

function card(m, opts) {
  const safeTitle = (m.title || "").replace(/'/g, "\\'");
  const isErotic = String(m.genre || "").toLowerCase() === "erotic";
  const parts = getMovieParts(m);
  const favAttr = escapeHtml(m.title).replace(/"/g, "&quot;");
  const fav = opts && opts.fav ? '<span class="fav-btn" role="button" aria-label="Shyira kuri My List" data-fav="' + favAttr + '" onclick="event.preventDefault();event.stopPropagation();toggleFav(\'' + safeTitle + '\',event)">' + icon("heart-o", 15) + "</span>" : "";
  if (m.comingSoon || m.coming_soon) {
    return `<a class="card" href="${watchPathFor(m, 1)}">
    <span class="${m.type === "series" ? "series-tag" : "part-tag"} soon">${icon("clock", 12)} COMING SOON</span>
    ${fav}
        <span class="card-poster">${genreTag(m)}<img src="${posterUrl(m.img, 400)}" alt="${m.title}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=fallbackPoster('${safeTitle}')">${countPill(m)}</span>
    <h3>${toTitleCase(m.title)}${isErotic ? adultTag() : ""}</h3>
    <p>${metaLine(m, '<span class="meta-red">Coming Soon</span>')}</p>
    ${cardFoot(m)}
  </a>`;
  }
  return `<a class="card" href="${watchPathFor(m, 1)}">
    ${fav}
        <span class="card-poster">${genreTag(m)}<img src="${posterUrl(m.img, 400)}" alt="${m.title}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=fallbackPoster('${safeTitle}')">${countPill(m)}</span>
    <h3>${toTitleCase(m.title)}${isErotic ? adultTag() : ""}</h3>
    <p>${metaLine(m)}</p>
    ${cardFoot(m)}
  </a>`;
}

