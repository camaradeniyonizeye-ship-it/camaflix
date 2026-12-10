/* Camaflix Films - shared frontend entry.
   Loads the app modules in order (async=false keeps execution order).
   5G-fast boot: the Camaflix AI module (108KB, fully self-contained FAB) is
   the only module not needed for the first paint - it loads right after the
   page goes interactive instead of blocking it. */
(function () {
  var V = "mpa68";
  /* Smart TV / ad-free runtime guard: TV users never trigger ad scripts. */
  window.__cfAdsAllowed = function () {
    return !(window.__IS_SMART_TV__ || window.__CAMAFLIX_AD_FREE__);
  };
  /* Live action title sync: document.title always ends with "| Camaflix Films". */
  window.cfSetTitle = function (parts) {
    try {
      if (window.__cfTitleBase === undefined) window.__cfTitleBase = document.title;
      var list = [].concat(parts || []).filter(function (p) { return p !== null && p !== undefined && String(p).length; });
      document.title = list.length ? list.join(" | ") + " | Camaflix Films" : window.__cfTitleBase;
    } catch (e) {}
  };
  /* Modules below cover the public site only; private tooling lives on its
     own page and is never listed here. */
  var CORE = ["00-config", "01-data", "02-cards", "03-catalog", "04-portal", "05-vip", "06-social", "08-boot"];
  var HEAVY = ["08-chat"];
  function load(list) {
    for (var i = 0; i < list.length; i++) {
      var s = document.createElement("script");
      s.src = "/app/" + list[i] + ".js?v=" + V;
      s.async = false;
      document.head.appendChild(s);
    }
  }
  load(CORE);
  var kicked = false;
  var kick = function () { if (kicked) return; kicked = true; load(HEAVY); };
  var idleKick = function () {
    if (typeof requestIdleCallback === "function") { try { requestIdleCallback(kick, { timeout: 4000 }); return; } catch (eIdle) {} }
    setTimeout(kick, 2500);
  };
  if (document.readyState === "complete") idleKick();
  else window.addEventListener("load", idleKick);
})();
