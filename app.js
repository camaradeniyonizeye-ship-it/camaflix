/* Camaflix Films - shared frontend entry.
   Loads the app modules in order on every page (async=false keeps execution order).
   Supabase client, routing, search/filter and rendering all live in /app/*.js. */
(function () {
  var MODULES = ["00-config", "09-admin-api", "01-data", "02-cards", "03-catalog", "04-portal", "05-vip", "06-social", "07-admin", "08-chat", "08-boot"];
  for (var i = 0; i < MODULES.length; i++) {
    var s = document.createElement("script");
    s.src = "/app/" + MODULES[i] + ".js?v=mpa14";
    s.async = false;
    document.head.appendChild(s);
  }
})();
