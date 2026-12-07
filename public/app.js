/* Camaflix Films - shared frontend entry.
   Loads the app modules in order (async=false keeps execution order).
   5G-fast boot: the Camaflix AI module (108KB, fully self-contained FAB) is
   the only module not needed for the first paint - it loads right after the
   page goes interactive instead of blocking it. */
(function () {
  var V = "mpa56";
  /* 07-admin (211KB, owner-portal only) is the heaviest module and no visitor
     needs it — it loads after the page goes interactive, like the chat FAB. */
  var CORE = ["00-config", "09-admin-api", "01-data", "02-cards", "03-catalog", "04-portal", "05-vip", "06-social", "08-boot"];
  var HEAVY = ["07-admin", "08-chat"];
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
