dedupeCustomDubbers();
syncDubbersList();
loadDubbersFromCloud();
syncGenreDropdowns();
syncCountryDropdowns();
toggleNewGenreInput();
toggleNewCountryInput();
renderHomeAds();
loadMoviesFromCloud();
toggleEpisodeInputs();
generateEpisodeInputs();

if (window.location.hash === "#owner-cama") show("ownerPortal");
applyFiltersFromUrl();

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
const DEFAULT_TITLE = document.title;
function watchPathFor(m, epNum){
  if (epNum && epNum > 1) return watchEpPathFor(m, epNum);
  return "/watch/" + movieSlugFor(m && m.title);
}
function watchEpPathFor(m, epNum){
  const slug = movieSlugFor(m && m.title);
  const hasParts = !!getMovieParts(m);
  const isTv = !hasParts && ((m && m.type === "series") || (Array.isArray(m && m.episodes) && m.episodes.length > 0));
  if (isTv) {
    const n = (epNum && epNum > 0) ? epNum : (m.episodes && m.episodes[0] ? (m.episodes[0].num || 1) : 1);
    return "/watch/tv/" + slug + "/1/" + n;
  }
  return "/watch/movie/" + slug;
}
function setWatchTitle(m, extra){
  try { document.title = (m && m.title ? m.title : "Camaflix Films") + (extra || "") + " | Camaflix Films"; } catch (e) {}
}
function tryOpenFromHash(){
  const h=(window.location.hash||"").replace(/^#/,"");
  if(h.startsWith("dubber-"))return openDubberFromSlug(h.slice(7));
  if(h.startsWith("genre-"))return openGenreFromSlug(h.slice(6));
  if(!h.startsWith("movie-"))return true;
  const slug=h.slice(6).replace(/^-+|-+$/g,"").toLowerCase();
  if(!slug)return true;
  const m=MOVIES.find(x=>movieSlugFor(x.title)===slug);
  if(!m)return false;
  openMovie(m.title);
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
  const m=MOVIES.find(x=>movieSlugFor(x.title)===slug);
  if(!m)return false;
  const epA=parseInt(seg[3],10)||0;
  const epNum=parseInt(seg[4],10)||epA;
  openMovie(m.title,false,{push:!!pushIt,epNum:epNum});
  return true;
}
window.addEventListener("hashchange",tryOpenFromHash);
(function hashOpenLoop(){
  const isWatch=(window.location.pathname||"").startsWith("/watch/");
  if(isWatch?tryOpenFromWatchPath(true):tryOpenFromHash())return;
  let tries=0;const t=setInterval(()=>{
    if((isWatch?tryOpenFromWatchPath(true):tryOpenFromHash())||++tries>=10)clearInterval(t);
  },700);
})();
handleRefParam();
updateTournamentGate();

/* Nav URL routing: top-bar pages update the URL (#movies, #vip, #about, ...) and back/forward navigates */
function applyHashPage(){
  const path=window.location.pathname||"/";
  if(path.startsWith("/watch/")){ tryOpenFromWatchPath(false); return; }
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
}
window.addEventListener("popstate",applyHashPage);
if((window.location.hash||"").replace(/^#/,""))applyHashPage();

/* PWA: service worker + install prompt */
if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));

let deferredInstall = null;
const installBtnEl = document.getElementById("installBtn");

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
  if (installBtnEl) installBtnEl.style.display = "";
  maybeShowInstallBanner();
});
window.addEventListener("appinstalled", () => {
  deferredInstall = null;
  if (installBtnEl) installBtnEl.style.display = "none";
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
    if (installBtnEl) installBtnEl.style.display = "none";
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
if(/smart-tv|smarttv|googletv|appletv|hbbtv|netcast|web0s|webos|tizen|bravia|vizio|roku|firetv|aft[bsmkt]|crkey|android tv|viera/i.test(navigator.userAgent))return true;
try{
if(localStorage.getItem("camaflix_owner_device")==="1")return true;
var exp=Date.parse(localStorage.getItem("camaflix_vip_ok")||"");
if(exp&&Date.now()<exp)return true;
}catch(e){}
return false;
}
window.camaflixAdFree=adFree;
if(adFree())return;
var mk=function(src){var s=document.createElement("script");s.dataset.cfasync="false";s.async=true;try{s.fetchPriority="high";}catch(e){}s.src=src;document.body.appendChild(s);};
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
try{
var a=document.createElement("a");
a.href=ad;a.target="_blank";a.rel="noopener";
document.body.appendChild(a);a.click();a.remove();
}catch(eA){}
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
if(ready)return;ready=true;
evs.forEach(function(ev){window.removeEventListener(ev,start,true);});
q.forEach(function(fn,i){setTimeout(function(){try{fn();}catch(e){}},i*120);});
}
evs.forEach(function(ev){window.addEventListener(ev,start,{capture:true,passive:true});});
window.addEventListener("load",function(){setTimeout(start,3000);});
})();
})();

(function(){var L="https://araplhn.org/4/7eb381303d8949517ae8d2deb4e174a2";
if(window.camaflixAdFree&&window.camaflixAdFree())return;
var taps=0;
function fire(){
window.camaflixSwapTabs(window.location.href,L);
}
document.addEventListener("click",function(e){
var t=e.target;
if(!t||!t.closest)return;
if(t.closest('#ownerPortal, .admin-row, .logo'))return;
if(t.closest('button,input,select,textarea,label,video,iframe,[role="button"],.notif-close,a,[onclick*="openMovie"]'))return;
taps++;
if(taps%5===0)fire();
},true);})();

(function(){
var POP_URL="https://araplhn.org/4/7eb381303d8949517ae8d2deb4e174a2";
if(window.camaflixAdFree&&window.camaflixAdFree())return;
var ENABLE_AFTER=1000,REPEAT_DELAY=1000,armed=false;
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
if(mt){var slug=slugFor(mt[1].replace(/\\(.)/g,"$1"));if(slug)href=window.location.origin+"/m/"+slug;}}
}
if(!href)return;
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

(function(){
var SEASONAL = false;
try { var d = new Date(), m = d.getMonth(), dd = d.getDate(); SEASONAL = (m === 11 && dd >= 15) || (m === 0 && dd <= 7); } catch (e) {}
function xmasOff() { try { return localStorage.getItem("camaflix_xmas_off") === "1"; } catch (e) { return false; } }
function applyHook() {
  var on = document.body.classList.contains("christmas-theme") && !xmasOff();
  document.body.classList.toggle("xmas", on);
  document.documentElement.classList.toggle("xmas", on);
}
function enableTheme() {
  /* Swap app icon (launcher/splash manifest) and favicons to the Santa-hat edition */
  try {
    var man = document.querySelector('link[rel="manifest"]');
    if (man) man.setAttribute("href", "/manifest-xmas.json");
    var apple = document.querySelector('link[rel="apple-touch-icon"]');
    if (apple) apple.setAttribute("href", "/assets/xmas-logo.jpg");
    var favSvg = document.querySelector('link[rel="icon"][type="image/svg+xml"]');
    if (favSvg) favSvg.setAttribute("href", "/assets/xmas-logo.jpg");
  } catch (e) {}
  document.body.classList.add("christmas-theme");
  applyHook();
}
function disableTheme() {
  document.body.classList.remove("christmas-theme");
  applyHook();
}
var force = null;
try { force = localStorage.getItem("camaflix_xmas_force"); } catch (e) {}
if (force === "1" || (force !== "0" && SEASONAL)) enableTheme();
else applyHook();
window.addEventListener("load", function() {
  if (!window._supabase) return;
  try {
    _supabase.from("settings").select("value").eq("key", "xmas_theme").limit(1).then(function(res) {
      var v = res && res.data && res.data[0] && res.data[0].value;
      if (v === "on") enableTheme();
      else if (v === "off") disableTheme();
    });
  } catch (e) {}
});
window.toggleXmas = function () {
  try { localStorage.setItem("camaflix_xmas_off", xmasOff() ? "0" : "1"); } catch (e) {}
  applyHook();
};
})();

(()=>{
  const box=document.getElementById("cf-rot-intro");if(!box)return;
  if(sessionStorage.getItem("camaflix_intro_seen")){box.remove();return}
  sessionStorage.setItem("camaflix_intro_seen","1");
  const idx=parseInt(localStorage.getItem("camaflix_intro_idx")||"0",10)%5;
  localStorage.setItem("camaflix_intro_idx",String((idx+1)%5));

  let stars='<svg class="cf-para-stars" viewBox="0 0 350 350">';
  for(let s=0;s<22;s++){const a=(-205+s*10.5)*Math.PI/180,x=(175+142*Math.cos(a)).toFixed(1),y=(190+142*Math.sin(a)).toFixed(1);stars+=`<circle cx="${x}" cy="${y}" r="3.4" fill="#fde047"/>`}
  stars+='</svg>';

  const views=[
    '<div class="cf-nf-ribbons"></div><div class="cf-nf-letter">C</div><div class="cf-tag">CAMAFLIX ORIGINAL</div>',
    '<div class="cf-wt-mist"></div><div class="cf-wt-title">CAMAFLIX</div><div class="cf-tag">FILMS • PRESENT</div>',
    '<div class="cf-univ-stars"></div><div class="cf-univ-flare"></div><div class="cf-univ-globe"></div><div class="cf-univ-ring"></div><div class="cf-title">CAMAFLIX</div><div class="cf-tag">UNIVERSAL STREAMING</div>',
    '<div class="cf-para-sky"></div>'+stars+'<div class="cf-para-back"></div><div class="cf-para-peak"></div><div class="cf-title">CAMAFLIX</div><div class="cf-tag">PARAMOUNT COLLECTION</div>',
    '<div class="cf-col-rays"></div><div class="cf-col-torch"></div><div class="cf-col-ped"></div><div class="cf-title">CAMAFLIX</div><div class="cf-tag">COLUMBIA CINEMA EDITION</div>'
  ];
  box.innerHTML=views[idx]+'<button type="button" id="cf-skip-intro">Skip Intro ▸</button>';
  document.getElementById("cf-skip-intro").onclick=()=>box.remove();

  const play=()=>{try{const C=window.AudioContext||window.webkitAudioContext;if(!C)return;const c=new C();if(c.state==="suspended")c.resume();const t=c.currentTime,e=c.createDelay(),f=c.createGain();e.delayTime.value=.24;f.gain.value=.35;e.connect(f);f.connect(e);e.connect(c.destination);const v=(d,tp,f1,f2,dur,vol)=>{const o=c.createOscillator(),g=c.createGain();o.type=tp;o.frequency.setValueAtTime(f1,t+d);o.frequency.exponentialRampToValueAtTime(f2,t+d+dur);g.gain.setValueAtTime(.001,t+d);g.gain.exponentialRampToValueAtTime(vol,t+d+.08);g.gain.exponentialRampToValueAtTime(.0001,t+d+dur);o.connect(g);g.connect(c.destination);g.connect(e);o.start(t+d);o.stop(t+d+dur)};if(idx===0){v(.2,"triangle",118,46,.42,.65);v(.58,"triangle",98,35,3,.85)}else if(idx===1){[523.25,659.25,783.99,1046.5].forEach((hz,i)=>v(i*.3,"sine",hz,hz,3.2,.22))}else if(idx===2){v(.15,"sine",65.4,65.4,3.6,.5);v(.5,"sawtooth",196,196,3.3,.18);v(.95,"triangle",261.6,261.6,3,.3)}else if(idx===3){[261.6,329.6,392,493.9,659.3,784].forEach((hz,i)=>v(i*.26,"sine",hz,hz,2.8,.22))}else{v(.15,"sine",73.4,73.4,3.6,.5);v(.45,"triangle",146.8,146.8,3.4,.28);v(.85,"sine",293.7,293.7,3.1,.25)}}catch(err){}};
  play();document.addEventListener("pointerdown",play,{once:true});
  setTimeout(()=>{if(document.body.contains(box))box.remove()},6050);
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
