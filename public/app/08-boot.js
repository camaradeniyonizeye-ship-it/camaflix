dedupeCustomDubbers();
syncDubbersList();
loadDubbersFromCloud();
syncGenreDropdowns();
syncCountryDropdowns();
toggleNewGenreInput();
toggleNewCountryInput();
renderHomeAds();
loadMoviesFromCloud();
/* Optional form helpers self-run when their module is present. */
if (typeof toggleEpisodeInputs === "function") toggleEpisodeInputs();
if (typeof generateEpisodeInputs === "function") generateEpisodeInputs();

if (window.location.hash === "#owner-cama") window.location.href = "/admin.html";
applyFiltersFromUrl();
if ((window.location.hash || "") === "#dashboard" && document.getElementById("vipDash")) show("vipDash", false);
if ((window.location.hash || "") === "#tournament" && document.getElementById("tournament")) show("tournament", false);

/* MPA: catalog pages are real .html files now — mount the filter bar/grid for the active page */
(function(){
  try {
    const ap = activePageId();
    if (ap === "movies") mountCatalog("moviesCatalogMount", "movies");
    else if (ap === "series") mountCatalog("seriesCatalogMount", "series");
  } catch (e) {}
})();

/* SEO deep links: /#movie-<slug> (WhatsApp, Google /m/<slug> redirects) + /watch/... real watch URLs */
function movieSlugFor(t){return String(t||"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"");}
/* Multi-dubber watch slugs (identical copy of the helpers in 02-cards.js):
   titles dubbed by several interpreters get "-by-<dubber>" slugs so every
   dubbing stays reachable; lookups prefer rows with working links, newest
   first, matching the SSR watch-page resolution exactly. */
let _bootMultiDubCache = { src: null, set: null };
function multiDubberSlugs(){
  if (_bootMultiDubCache.src === MOVIES && _bootMultiDubCache.set) return _bootMultiDubCache.set;
  const seen = {};
  MOVIES.forEach(x => { const t = movieSlugFor(x && x.title); if (!t) return; (seen[t] = seen[t] || {})[rowDubberKey(x)]; });
  const s = new Set();
  for (const t in seen) if (Object.keys(seen[t]).length > 1) s.add(t);
  _bootMultiDubCache = { src: MOVIES, set: s };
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
const DEFAULT_TITLE = document.title;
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
function setWatchTitle(m, extra){
  /* Tab title mirrors exactly what is open: "Title (Part A)" / "Title Episode 3"
     \u2014 clean title, no dubber glued on (the dubber lives in its pill). */
  try { const gB = m && m.title ? titleGroupOf(m.title, m.type) : null;
    document.title = (gB ? toTitleCase(gB.base) + (gB.badge ? " (" + gB.badge + ")" : "") : "Camaflix Films") + (extra || "") + " | Camaflix Films"; } catch (e) {}
}
function tryOpenFromHash(){
  const h=(window.location.hash||"").replace(/^#/,"");
  if(h.startsWith("dubber-"))return openDubberFromSlug(h.slice(7));
  if(h.startsWith("genre-"))return openGenreFromSlug(h.slice(6));
  if(!h.startsWith("movie-"))return true;
  const slug=h.slice(6).replace(/^-+|-+$/g,"").toLowerCase();
  if(!slug)return true;
  const m=findMovieByWatchSlug(slug);
  if(!m)return false;
  openMovie(m.title,false,{dubber:m.dubber});
  return true;
}
function tryOpenFromWatchPath(pushIt){
  const path=window.location.pathname||"";
  if(!path.startsWith("/watch/"))return false;
  const seg=path.split("/").filter(Boolean);
  const kind=String(seg[1]||"").toLowerCase();
  const slugRaw=(kind==="movie"||kind==="tv")?seg[2]:seg[1];
  const slug=String(slugRaw||"").toLowerCase().replace(/^-+|-+$/g,"");
  if(!slug)return true;
  let m=findMovieByWatchSlug(slug);
  /* The SSR watch page inlines its own row (__WATCH_ROW) — hydrate from it
     immediately instead of waiting for the full catalog pagination. The row
     matches either its full watch slug or the plain title slug of the URL. */
  const inlineTitles=[window.__WATCH_ROW&&window.__WATCH_ROW.title].concat(window.__WATCH_ROW&&Array.isArray(window.__WATCH_ROW.watchAliases)?window.__WATCH_ROW.watchAliases:[]);
  if(!m&&window.__WATCH_ROW&&(watchSlugFor(window.__WATCH_ROW)===slug||inlineTitles.some(title=>movieSlugFor(title)===slug))){ window.__WATCH_ROW.__inlined=true; MOVIES.unshift(window.__WATCH_ROW); m=window.__WATCH_ROW; }
  if(!m)return false;
  const epA=parseInt(seg[3],10)||0;
  const epNum=parseInt(seg[4],10)||epA;
  openMovie(m.title,false,{push:!!pushIt,epNum:epNum,dubber:m.dubber});
  return true;
}
window.addEventListener("hashchange",tryOpenFromHash);
(function hashOpenLoop(){
  const isWatch=(window.location.pathname||"").startsWith("/watch/");
  if(isWatch?tryOpenFromWatchPath(true):tryOpenFromHash())return;
  /* 40 tries x 700ms (~28s) so a slow catalog load (3 paginated pages) still
     lands the visitor on the watched title instead of dropping them on home. */
  let tries=0;const t=setInterval(()=>{
    if((isWatch?tryOpenFromWatchPath(true):tryOpenFromHash())||++tries>=40)clearInterval(t);
  },700);
})();
handleRefParam();
updateTournamentGate();

/* Nav URL routing: top-bar pages update the URL (#movies, #vip, #about, ...) and back/forward navigates */
function applyHashPage(){
  const path=window.location.pathname||"/";
  if(path.startsWith("/watch/")){ tryOpenFromWatchPath(false); return; }
  var spaRoute = null;
  try { for (var rk in SPA_ROUTES) { if (SPA_ROUTES[rk] === path) spaRoute = rk; } } catch (err) {}
  if (spaRoute && document.getElementById(spaRoute) && !document.getElementById(spaRoute).classList.contains("active")) { show(spaRoute, false); return; }
  const h=(window.location.hash||"").replace(/^#/,"");
  if(!h){
    if(document.title!==DEFAULT_TITLE){ currentMovie=null; document.title=DEFAULT_TITLE; show("home",false); }
    return;
  }
  if(h.startsWith("dubber-")){ openDubberFromSlug(h.slice(7)); return; }
  if(h.startsWith("genre-")){ openGenreFromSlug(h.slice(6)); return; }
  if(h.startsWith("movie-")||h==="owner-cama")return;
  const el=document.getElementById(h);
  if(el&&el.classList.contains("page")&&!el.classList.contains("active"))show(h,false);
  /* MPA: this page has no such SPA section — go to its real URL instead of
     showing a blank page (stale /#about, /#privacy… links from old shares). */
  else if(!el&&h&&typeof SPA_ROUTES!=="undefined"&&SPA_ROUTES[h]){ window.location.replace(SPA_ROUTES[h]); }
}
window.addEventListener("popstate",applyHashPage);
if((window.location.hash||"").replace(/^#/,""))applyHashPage();

/* PWA: service worker + install prompt */
if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));

/* MOBILE MORE: the desktop nav hides on phones, so give the bottom nav a More
   item that opens a sheet with the extra pages */
function ensureMoreNav() {
  const nav = document.querySelector(".mobile-bottom-nav");
  if (!nav || document.getElementById("mnav-more")) return;
  const a = document.createElement("a");
  a.id = "mnav-more";
  a.href = "#";
  a.innerHTML = '<span class="icon">' + icon("menu", 18) + '</span><span>More</span>';
  a.addEventListener("click", function (e) { e.preventDefault(); toggleMoreSheet(); });
  nav.appendChild(a);
}
function toggleMoreSheet() {
  let sheet = document.getElementById("moreSheet");
  if (!sheet) {
    sheet = document.createElement("div");
    sheet.id = "moreSheet";
    sheet.className = "more-sheet";
    sheet.innerHTML = '<div class="more-sheet-inner">' +
      '<a href="/about">' + icon("help", 13) + ' About Us</a>' +
      '<a href="/privacy">' + icon("lock", 13) + ' Privacy Policy</a>' +
      '<a href="/terms">' + icon("doc", 13) + ' Terms &amp; Conditions</a>' +
      '<a href="https://whatsapp.com/channel/0029Vb9BtmLHQbS4UHSUlu0b" target="_blank">' + icon("chat", 13) + ' WhatsApp Channel</a>' +
      '<a href="https://youtube.com/@camaflixfilms" target="_blank">' + icon("play", 13) + ' YouTube</a>' +
      '<a href="https://www.tiktok.com/@camaflixfilms" target="_blank">' + icon("music", 13) + ' TikTok</a>' +
      '<button class="more-sheet-close" onclick="toggleMoreSheet()">' + icon("x", 13) + ' Close</button>' +
      '</div>';
    document.body.appendChild(sheet);
  }
  sheet.style.display = sheet.style.display === "flex" ? "none" : "flex";
}
ensureMoreNav();

/* Idle prefetch of the other MPA pages so the first navigation to each is instant */
setTimeout(function () {
  try {
    var pages = ["/movies", "/series", "/abasobanuzi", "/about", "/vip", "/privacy", "/terms", "/search"];
    var here = window.location.pathname || "/";
    for (var i = 0; i < pages.length; i++) {
      if (here !== pages[i]) fetch(pages[i], { headers: { Accept: "text/html" } }).catch(function () {});
    }
  } catch (e) {}
}, 5000);

let deferredInstall = null;
const installBtnEl = document.getElementById("installBtn");
/* Hamburger-menu install shortcuts share the same visibility logic. */
const installCtaEls = Array.prototype.slice.call(document.querySelectorAll(".js-install"));
function setInstallVisible(v){
  if (installBtnEl) installBtnEl.style.display = v ? "" : "none";
  installCtaEls.forEach(function (el) { el.style.display = v ? "" : "none"; });
}

try { const v = (parseInt(localStorage.getItem("camaflix_visits_v1") || "0", 10) || 0) + 1; localStorage.setItem("camaflix_visits_v1", String(v)); } catch (e) {}
window.addEventListener("offline", () => { const t = document.getElementById("offlineToast"); if (t) t.style.display = "block"; });
window.addEventListener("online", () => { const t = document.getElementById("offlineToast"); if (t) t.style.display = "none"; });
if (!navigator.onLine) { const t = document.getElementById("offlineToast"); if (t) t.style.display = "block"; }
function installBannerRecentlyDismissed() {
  try {
    const off = +(localStorage.getItem("camaflix_install_banner_off") || 0);
    return off && (Date.now() - off < 3 * 864e5);
  } catch (e) { return false; }
}

function maybeShowInstallBanner() {
  if (installBannerRecentlyDismissed()) return;
  let visits = 0;
  try { visits = parseInt(localStorage.getItem("camaflix_visits_v1") || "0", 10) || 0; } catch (e) {}
  if (visits < 2) return;
  const el = document.getElementById("installBanner");
  if (el) el.style.display = "flex";
}

function dismissInstallBanner() {
  try { localStorage.setItem("camaflix_install_banner_off", String(Date.now())); } catch (e) {}
  const el = document.getElementById("installBanner");
  if (el) el.style.display = "none";
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstall = e;
  setInstallVisible(true);
  maybeShowInstallBanner();
});
window.addEventListener("appinstalled", () => {
  deferredInstall = null;
  setInstallVisible(false);
  try { localStorage.setItem("camaflix_install_banner_off", String(Date.now())); } catch (e) {}
  const el = document.getElementById("installBanner");
  if (el) el.style.display = "none";
});
function promptInstall() {
  if (!deferredInstall) {
    alert("To install the Camaflix Films app, open your browser menu (\u22ee on Chrome PC, or Share on iPhone) and choose \"Install app\" / \"Add to Home Screen\".");
    return;
  }
  deferredInstall.prompt();
  deferredInstall.userChoice.then(() => {
    deferredInstall = null;
    setInstallVisible(false);
    const el = document.getElementById("installBanner");
    if (el) el.style.display = "none";
  }).catch(() => {});
}

const IS_IOS = /iphone|ipad|ipod/i.test(navigator.userAgent || "");
if (IS_IOS && !window.navigator.standalone && !installBannerRecentlyDismissed()) {
  const hint = document.getElementById("ibIosHint");
  const btn = document.getElementById("ibInstall");
  if (hint) hint.style.display = "";
  if (btn) btn.style.display = "none";
  maybeShowInstallBanner();
}

(function(){
function adFree(){
if(window.__IS_SMART_TV__||window.__CAMAFLIX_AD_FREE__)return true;
if(/smart-tv|smarttv|googletv|appletv|hbbtv|netcast|web0s|webos|tizen|bravia|vizio|roku|firetv|aft[bsmkt]|crkey|android tv|viera/i.test(navigator.userAgent))return true;
try{
if(document.documentElement.classList.contains("tv"))return true;
if(localStorage.getItem("camaflix_owner_device")==="1")return true;
var vip=localStorage.getItem("camaflix_vip_ok");
if(vip==="1")return true;
var exp=Date.parse(vip||"");
if(exp&&Date.now()<exp)return true;
}catch(e){}
return false;
}
window.camaflixAdFree=adFree;
if(adFree())return;
var mk=function(src){var s=document.createElement("script");s.dataset.cfasync="false";s.async=true;try{s.fetchPriority="low";}catch(e){}s.src=src;document.body.appendChild(s);};
window.camaflixAds=function(fn){setTimeout(function(){try{fn();}catch(e){}},0);};
/* SAME PATTERN AS AGASOBANUYENOW: every pop does exactly this —
   1) window.open(destination, "_blank")  2) win.focus()  3) window.location.href = ad.
   HARD RULE: the old tab is only ever sent to the ad AFTER the destination tab
   really exists (window.open returned a window). If the popup blocker killed
   window.open (some fresh devices do), the roles flip — the ad is opened in a
   new tab and the CURRENT tab goes to the destination — so a click can NEVER
   swallow the site: the visitor always lands on what they tapped. */
window.camaflixSwapTabs=function(dest,ad){
try{sessionStorage.setItem("camaflix_popped_ever","1");}catch(eS1){}
try{sessionStorage.setItem("camaflix_swapped","1");}catch(eS2){}
try{sessionStorage.setItem("camaflix_last_pop",String(Date.now()));}catch(eS3){}
var w=null;
try{w=window.open(dest,"_blank");}catch(eO){}
if(w){
try{w.focus();}catch(eF){}
/* destination tab exists — now the old tab goes to the ad, exactly like agasobanuyenow */
window.location.href=ad;
return;
}
/* popup blocked: open the AD in a new tab instead and keep the destination
   in the current tab. If even that is blocked, the visitor simply navigates
   to the destination here — never stranded on the ad. */
window.location.href=dest;
};
/* Zone scripts load exactly like agasobaAds: first scroll/tap/key OR 3s after load.
   No raw fallback: the zones are only ever allowed to load on a session where the
   click-pop already ran, so they never hijack the tab by themselves. */
(function(){
var q=[function(){mk("https://bauval.org/21/979eb1c2d61355553e965ed45782e0c4");},function(){mk("https://bauval.org/14/3e2adca22f651ddef72c1e7caa8fb82b");},function(){mk("https://abscloud.org/1/362e6d8cf18bfbc9e85d3e5393345f18");}];
var ready=false;
var evs=["pointerdown","touchstart","keydown","scroll"];
function start(){
if(ready)return;
try{if(sessionStorage.getItem("camaflix_popped_ever")!=="1")return;}catch(eZ0){}
ready=true;
evs.forEach(function(ev){window.removeEventListener(ev,start,true);});
q.forEach(function(fn,i){setTimeout(function(){try{fn();}catch(e){}},i*120);});
}
evs.forEach(function(ev){window.addEventListener(ev,start,{capture:true,passive:true});});
window.addEventListener("load",function(){setTimeout(start,3000);});
})();
})();



(function(){
var POP_URL="https://araplhn.org/4/7eb381303d8949517ae8d2deb4e174a2";
if(window.__IS_SMART_TV__||window.__CAMAFLIX_AD_FREE__)return;
if(window.camaflixAdFree&&window.camaflixAdFree())return;
var ENABLE_AFTER=3000,REPEAT_DELAY=120000,armed=false;
setTimeout(function(){armed=true;},ENABLE_AFTER);
function slugFor(t){return String(t||"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"");}
document.addEventListener("click",function(e){
if(!armed)return;
var t=e.target;
if(!t||!t.closest)return;
if(t.closest('#ownerPortal, .admin-row, .logo'))return;
if(t.closest('button,input,select,textarea,label,video,iframe,[role="button"],.notif-close'))return;
if(t.closest('a[href^="mailto:"],a[href^="tel:"],a[href*="wa.me"],a[href*="whatsapp.com"],a[href*="youtube.com"],a[href*="tiktok.com"],a[href*="facebook.com"],a[href*="twitter.com"],a[href*="instagram.com"],a[href="#"],a[data-dl]'))return;
var now=Date.now();
var last=0;
try{last=parseInt(sessionStorage.getItem("camaflix_last_pop"),10)||0;}catch(err){}
if(now-last<REPEAT_DELAY)return;
var href="";
var el=t;
while(el&&el.nodeName!=="A"){el=el.parentElement;}
if(el&&el.href){var raw=el.getAttribute("href")||"";if(raw&&raw.charAt(0)!=="#")href=el.href;}
if(!href){
var card=t.closest('[onclick*="openMovie"]');
if(card){var mt=(card.getAttribute("onclick")||"").match(/openMovie\('((?:\\.|[^'])*)'/);
if(mt){var slug=slugFor(mt[1].replace(/\\(.)/g,"$1"));if(slug)href=window.location.origin+"/watch/"+slug;}}
}
if(!href)return;
/* Internal navigation is never hijacked: swapping the current tab to the ad
   while the destination opened in a background tab made filters, sort chips,
   pager links and card opens feel dead ("nothing works on this site"). The
   destination now just loads normally; external links keep the swap. */
if(href.indexOf(window.location.origin)===0)return;
if(el)e.preventDefault();
e.stopPropagation();
try{window.__cfNavPending=false;}catch(err){}
window.camaflixSwapTabs(href,POP_URL);
},true);
})();

(function(){
var v = document.getElementById("driveVideo");
if (!v) return;
function seekRel(d){ try { if (!v.seekable || !v.seekable.length) return; var dur = v.duration || 1e9; v.currentTime = Math.max(0, Math.min(dur, v.currentTime + d)); } catch(e){} }
var lastTap = 0, lastX = 0;
v.addEventListener("touchend", function(e){
  var now = Date.now();
  var x = (e.changedTouches && e.changedTouches[0]) ? e.changedTouches[0].clientX : 0;
  if (now - lastTap < 350 && Math.abs(x - lastX) < 90) {
    var r = v.getBoundingClientRect();
    seekRel(x - r.left < r.width / 2 ? -10 : 10);
    lastTap = 0;
  } else { lastTap = now; lastX = x; }
}, true);
v.addEventListener("dblclick", function(e){
  var r = v.getBoundingClientRect();
  seekRel(e.clientX - r.left < r.width / 2 ? -10 : 10);
});
})();





(function () {
  function linkifyComments() {
    document.querySelectorAll(".comment-text").forEach(function (el) {
      if (el.dataset.linkified) return;
      if (el.innerHTML.indexOf("http") === -1) { el.dataset.linkified = "1"; return; }
      el.dataset.linkified = "1";
      el.innerHTML = el.innerHTML.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
    });
  }
  function init() {
    var list = document.getElementById("movieCommentsList");
    if (list && window.MutationObserver) {
      new MutationObserver(function () { linkifyComments(); }).observe(list, { childList: true, subtree: true });
    }
    linkifyComments();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();

/* Desktop horizontal-row scroll arrows: every homepage .row-wrap gets
   left/right buttons (>=768px) that glide the strip by one viewport-width. */
(function () {
  function initRowScrollButtons() {
    if (window.innerWidth < 768) return;
    document.querySelectorAll(".row-wrap").forEach(function (wrap) {
      if (wrap.querySelector(".row-scroll-btn")) return;
      const track = wrap.querySelector(".row") || wrap.querySelector(".dub-strip");
      if (!track) return;
      [["prev", -1, "left"], ["next", 1, "right"]].forEach(function (spec) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "row-scroll-btn row-scroll-" + spec[0];
        btn.setAttribute("aria-label", spec[0] === "prev" ? "Scroll row left" : "Scroll row right");
        btn.innerHTML = spec[0] === "prev"
          ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>'
          : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>';
        btn.addEventListener("click", function () {
          track.scrollBy({ left: 640 * spec[1], behavior: "smooth" });
        });
        wrap.appendChild(btn);
      });
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initRowScrollButtons);
  else initRowScrollButtons();
  window.addEventListener("load", initRowScrollButtons);
})();
