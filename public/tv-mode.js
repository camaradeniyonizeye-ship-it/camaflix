/* Camaflix Films — Smart TV Mode engine.
   1) Universal TV detection (?tv=1 / ?tv=0 / UA / unbranded heuristic)
   2) Ad-free runtime flag + DOM ad purge
   3) Spatial D-Pad focus engine (weighted Euclidean)
   4) Universal TV remote keycodes (Enter / Back / media keys) */
(function () {
  "use strict";
  var LS_KEY = "camaflix_tv_mode";
  var UA_RE = /SmartTV|SMART-TV|Tizen|web0s|WebOS|NetCast|BRAVIA|Android TV|AFT[A-Z0-9]|MIBOX|Chromecast|CrKey|VIDAA|Hisense|Viera|Philips|Roku|HbbTV|Xbox|PlayStation|Nintendo|Kodi|AppleTV/i;

  /* ---- 1. Universal Smart TV detector ---- */
  function urlFlag() {
    try {
      var m = location.search.match(/[?&]tv=(1|0)/);
      if (m) {
        /* The PWA start_url is /?tv=1 for TV home-screen installs; ignore the
           flag on phones/small screens so mobile PWA launches stay in phone
           mode. TVs, sticks and desktop previews still honor it. */
        var small = window.innerWidth < 960 && !UA_RE.test(navigator.userAgent);
        if (small && m[1] === "1") return null;
        try { localStorage.setItem(LS_KEY, m[1]); } catch (e) {}
        return m[1] === "1";
      }
    } catch (e) {}
    return null;
  }
  function stored() { try { return localStorage.getItem(LS_KEY); } catch (e) { return null; } }
  function heuristic() {
    try {
      return window.matchMedia("(pointer: none)").matches ||
        (window.matchMedia("(hover: none)").matches && window.innerWidth >= 960);
    } catch (e) { return false; }
  }
  function detect() {
    var f = urlFlag();
    if (f !== null) return f;
    var s = stored();
    if (s === "0") return false;
    if (s === "1") return true;
    return UA_RE.test(navigator.userAgent) || heuristic();
  }
  function apply(on) {
    document.documentElement.classList.toggle("tv-mode", !!on);
    window.__IS_SMART_TV__ = !!on;
    if (on) window.__CAMAFLIX_AD_FREE__ = true;
  }
  var enabled = detect();
  apply(enabled);

  window.CamaflixTV = {
    get enabled() { return !!window.__IS_SMART_TV__; },
    toggle: function () {
      var next = !window.__IS_SMART_TV__;
      try { localStorage.setItem(LS_KEY, next ? "1" : "0"); } catch (e) {}
      apply(next);
      window.location.reload();
    }
  };

  /* ---- 2. Automatic ad-free runtime ---- */
  function purgeAds(root) {
    var nodes = (root || document).querySelectorAll(".ad-slot, [data-ad], ins.adsbygoogle, .popup-ad");
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n && n.parentNode) n.parentNode.removeChild(n);
    }
  }
  if (window.__IS_SMART_TV__) {
    var adBoot = function () {
      purgeAds(document);
      try {
        new MutationObserver(function () { purgeAds(document); })
          .observe(document.documentElement, { childList: true, subtree: true });
      } catch (e) {}
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", adBoot);
    else adBoot();
  }

  /* ---- 3. Spatial D-Pad & keyboard navigation engine ---- */
  var engineOn = false;
  var SEL = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [role="button"], .movie-card, .poster-card';
  function hidden(el) { return !el || el.offsetParent === null; }
  function centerOf(el) {
    var r = el.getBoundingClientRect();
    return { el: el, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
  }
  function scan() {
    var all = document.querySelectorAll(SEL);
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (hidden(el)) continue;
      el.setAttribute("tabindex", "0");
      el.setAttribute("data-tv-focusable", "1");
    }
    return Array.prototype.filter.call(all, function (el) { return !hidden(el); });
  }
  function markFocused(el) {
    var prev = document.querySelector(".tv-focused");
    if (prev && prev !== el) prev.classList.remove("tv-focused");
    el.classList.add("tv-focused");
    try { el.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" }); } catch (e) {}
  }
  function moveFocus(direction) {
    var active = document.activeElement;
    if (!active || hidden(active) || !active.hasAttribute("data-tv-focusable")) {
      var list = scan();
      if (list.length) { list[0].focus({ preventScroll: true }); markFocused(list[0]); }
      return;
    }
    var cur = centerOf(active);
    var cands = scan();
    var best = null, bestScore = Infinity;
    for (var i = 0; i < cands.length; i++) {
      var c = centerOf(cands[i]);
      if (c.el === active) continue;
      var dx = c.cx - cur.cx, dy = c.cy - cur.cy;
      if (direction === "ArrowRight" && !(c.cx > cur.cx + 8)) continue;
      if (direction === "ArrowLeft" && !(c.cx < cur.cx - 8)) continue;
      if (direction === "ArrowDown" && !(c.cy > cur.cy + 8)) continue;
      if (direction === "ArrowUp" && !(c.cy < cur.cy - 8)) continue;
      var horiz = direction === "ArrowLeft" || direction === "ArrowRight";
      var primary = horiz ? Math.abs(dx) : Math.abs(dy);
      var perp = horiz ? Math.abs(dy) : Math.abs(dx);
      var score = primary + perp * 2.4;
      if (score < bestScore) { bestScore = score; best = c.el; }
    }
    if (best) {
      best.focus({ preventScroll: true });
      markFocused(best);
    }
  }
  function startEngine() {
    if (engineOn) return;
    engineOn = true;
    scan();
  }
  function typing(el) {
    return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
  }

  /* ---- 4. Universal TV remote keycodes ---- */
  document.addEventListener("keydown", function (e) {
    var k = e.key || "";
    if (k === "ArrowUp" || k === "ArrowDown" || k === "ArrowLeft" || k === "ArrowRight") {
      if (typing(document.activeElement)) return;
      e.preventDefault();
      startEngine();
      moveFocus(k);
      return;
    }
    if (k === "Enter" || e.keyCode === 13) {
      var a = document.activeElement;
      if (!typing(a) && a && typeof a.click === "function") { e.preventDefault(); a.click(); }
      return;
    }
    if (k === "Escape" || k === "Backspace" || e.keyCode === 27 || e.keyCode === 8 || e.keyCode === 10009 || e.keyCode === 461) {
      if (typing(document.activeElement)) return;
      var open = document.querySelector("[data-modal-open], .ai-drawer.open, .more-drawer.open");
      if (open) {
        e.preventDefault();
        if (typeof open.close === "function") { open.close(); return; }
        var closer = open.querySelector("[data-modal-close], .ai-drawer-close, .more-drawer-close");
        if (closer && typeof closer.click === "function") { closer.click(); return; }
        open.classList.remove("open");
        return;
      }
      if (k === "Backspace" || e.keyCode === 8) { e.preventDefault(); window.history.back(); }
      return;
    }
    if (k === "MediaPlayPause" || e.keyCode === 179 || e.keyCode === 415 || e.keyCode === 19) {
      var v = document.querySelector("video");
      if (v) {
        e.preventDefault();
        if (v.paused) { try { v.play(); } catch (eP) {} }
        else v.pause();
      }
    }
  });
  document.addEventListener("focusin", function (e) {
    if (engineOn && e.target && e.target.classList) markFocused(e.target);
  });

  /* ---- 5. Download storage hint (TV) ----
     When a download link is D-pad focused, tell the visitor where the file
     will land: TV internal storage or an inserted USB flash drive. */
  var DL_SEL = "a.ep-dl, #wDownloadBtn, #heroDownloadBtn, a.btn-download, a[data-dl]";
  var hintEl = null;
  function showStorageHint() {
    try {
      if (!hintEl) {
        hintEl = document.createElement("div");
        hintEl.id = "cfTvStorageHint";
        document.body.appendChild(hintEl);
      }
      hintEl.textContent = "Press OK to save MP4 to TV Internal Storage or USB Flash Drive";
      hintEl.classList.add("show");
    } catch (e) {}
  }
  function hideStorageHint() { try { if (hintEl) hintEl.classList.remove("show"); } catch (e) {} }
  document.addEventListener("focusin", function (e) {
    if (!window.__IS_SMART_TV__ || !e.target || !e.target.closest) return;
    if (e.target.closest(DL_SEL)) showStorageHint();
  });
  document.addEventListener("focusout", function (e) {
    if (window.__IS_SMART_TV__) hideStorageHint();
  });

  /* ---- 6. Install TV App button (top bar) ----
     Uses beforeinstallprompt when the browser offers it; otherwise shows a
     one-step "Add to Home Screen" remote guide. */
  if (window.__IS_SMART_TV__) {
    var deferredPrompt = null;
    window.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault();
      deferredPrompt = e;
    });
    function installTvApp() {
      if (deferredPrompt) {
        try { deferredPrompt.prompt(); } catch (eI) {}
        deferredPrompt = null;
        return;
      }
      try {
        var g = document.getElementById("cfTvInstallGuide");
        if (!g) {
          g = document.createElement("div");
          g.id = "cfTvInstallGuide";
          g.innerHTML = '<b>Install Camaflix on this TV</b><span>Press the browser menu (⋮) on your remote, then choose <u>Add to Home Screen</u>. Camaflix will appear on your TV home screen.</span>';
          document.body.appendChild(g);
        }
        g.classList.add("show");
        clearTimeout(g._h);
        g._h = setTimeout(function () { g.classList.remove("show"); }, 7000);
      } catch (eG) {}
    }
    function addInstallBtn() {
      try {
        var host = document.querySelector("header .top-right") || document.querySelector("header");
        if (!host || document.getElementById("cfTvInstallBtn")) return;
        var b = document.createElement("button");
        b.id = "cfTvInstallBtn";
        b.type = "button";
        b.className = "menu-btn";
        b.setAttribute("aria-label", "Install Camaflix app");
        b.innerHTML = "📺 Install";
        b.addEventListener("click", installTvApp);
        host.insertBefore(b, host.firstChild);
      } catch (eB) {}
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addInstallBtn);
    else addInstallBtn();
  }

  if (window.__IS_SMART_TV__) startEngine();
})();
