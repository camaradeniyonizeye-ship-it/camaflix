const VERSION = "v103";
const SHELL_CACHE = "camaflix-shell-" + VERSION;
const ASSET_CACHE = "camaflix-assets-" + VERSION;
const CORE = [
  "/", "/offline.html",
  "/movies", "/series", "/abasobanuzi", "/about", "/favorites", "/vip", "/privacy", "/terms",
  "/app.js", "/captions.js", "/styles.css",
  "/app/00-config.js", "/app/01-data.js", "/app/02-cards.js", "/app/03-catalog.js",
  "/app/04-portal.js", "/app/05-vip.js", "/app/06-social.js", "/app/08-boot.js",
  "/app/08-chat.js",
  "/icon-192.png", "/icon-512.png", "/site.webmanifest", "/camaflix-watermark.png", "/whatsapp-icon.png"
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(SHELL_CACHE)
      .then((c) => Promise.all(CORE.map((u) => c.add(new Request(u, { cache: "reload" })).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL_CACHE && k !== ASSET_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const ASSET_EXT = /\.(png|jpe?g|webp|gif|svg|ico|css|js|mjs|woff2?|ttf)($|\?)/;
const FONT_HOST = /fonts\.(googleapis|gstatic)\.com/;

/* Stale-while-revalidate: answer instantly from cache, refresh in the background.
   Slow networks get the cached page immediately instead of waiting on the network. */
async function swr(req, cacheName) {
  const cache = await caches.open(cacheName);
  const url = new URL(req.url);
  const cached = await cache.match(req).then((m) => m || cache.match(url.pathname));
  const refresh = fetch(req)
    .then((res) => {
      if (res && (res.ok || res.type === "opaque")) cache.put(req, res.clone());
      return res;
    })
    .catch(() => undefined);
  if (cached) return cached;
  const res = await refresh;
  return res || new Response("", { status: 504, headers: { "content-type": "text/plain; charset=utf-8" } });
}

/* App modules and versioned assets (?v=) must ALWAYS come from the network:
   answering a new version's URL from the install cache served stale old code
   next to new code and broke pages. The cache is only the offline fallback. */
async function networkFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch (eNet) {
    return (await cache.match(req)) || (await cache.match(new URL(req.url).pathname)) || new Response("", { status: 504, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
}

/* API data: fresh when possible, cache as backup */
async function netThenCache(req, ms) {
  const cache = await caches.open(ASSET_CACHE);
  let timer = null;
  try {
    const res = await Promise.race([
      fetch(req).then((response) => {
        if (response && response.ok) cache.put(req, response.clone()).catch(() => {});
        return response;
      }),
      new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error("network timeout")), ms);
      })
    ]);
    return res || new Response("", { status: 504, headers: { "content-type": "text/plain; charset=utf-8" } });
  } catch (e) {
    const cached = await cache.match(req).catch(() => null);
    return cached || new Response("", { status: 504, headers: { "content-type": "text/plain; charset=utf-8" } });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/* HTML navigations: network-first with a short timeout, cache only as the
   fallback (slow network / offline). Stale-first serving here made every
   revisit show the OLD page under NEW code - watch pages crashed in
   openMovie, footer links died, layouts mixed - until a second visit. */
async function navFresh(req, ms) {
  let done = false;
  let slowRes;
  const cacheP = caches.open(SHELL_CACHE);
  const net = fetch(req).then((res) => {
    if (res && res.ok) {
      slowRes = res;
      cacheP.then((c) => c.put(req, res.clone()));
    }
    if (!done) { done = true; return res; }
    return undefined;
  }).catch(() => undefined);
  const timer = new Promise((r) => setTimeout(() => { if (!done) { done = true; r(undefined); } }, ms));
  const res = await Promise.race([net, timer]);
  if (res) return res;
  const cached = await cacheP.then((c) => c.match(req));
  if (cached) return cached;
  if (slowRes) return slowRes;
  return (await net) || (await caches.match("/offline.html")) || offlinePage();
}

/* Last-resort navigation answer. Never Response.error(): a service worker that
   fails a navigation shows Chrome's "This site can't be reached - ERR_FAILED",
   which looks like the whole site is down even when the origin is healthy. */
function offlinePage() {
  const html = "<!doctype html><html><head><meta charset=\"utf-8\">"
    + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
    + "<title>Camaflix Films</title></head>"
    + "<body style=\"margin:0;font-family:system-ui,sans-serif;background:#0b0b10;color:#f1f1f4;"
    + "min-height:100vh;display:flex;align-items:center;justify-content:center;text-align:center\">"
    + "<div style=\"padding:24px\"><div style=\"font-size:40px\">🎬</div>"
    + "<h1 style=\"font-size:20px;margin:12px 0 8px\">Slow connection</h1>"
    + "<p style=\"color:#9a9aa5;margin:0 0 20px\">Camaflix is taking too long to reach."
    + "<br>Check your data connection and try again.</p>"
    + "<button onclick=\"location.reload()\" style=\"background:#e50914;color:#fff;border:0;border-radius:8px;"
    + "padding:12px 28px;font-size:15px;font-weight:600\">Try again</button> "
    + "<a href=\"/\" style=\"color:#7cc4ff;margin-left:12px\">Home</a></div></body></html>";
  return new Response(html, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }
  });
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const isFont = FONT_HOST.test(req.url);
  if (!sameOrigin && !isFont) return;

  /* Speculative <link rel=prefetch> requests: let the browser and the CDN
     handle them natively. Routing them through navFresh would fill the shell
     cache with pages the visitor never actually opened. */
  if (req.headers.get("sec-purpose") === "prefetch" || req.headers.get("purpose") === "prefetch") return;

  const accept = String(req.headers.get("accept") || "");

  if (req.mode === "navigate" || (sameOrigin && accept.indexOf("text/html") !== -1)) {
    /* 8s: first-ever visits on slow Rwandan mobile networks regularly exceed
       3s; giving up that early showed the "Slow connection" page for pages
       that load fine. Repeat visits still answer instantly from SHELL_CACHE. */
    e.respondWith(navFresh(req, 8000));
    return;
  }
  if (sameOrigin && (url.pathname === "/app.js" || url.pathname.startsWith("/app/"))) {
    e.respondWith(networkFirst(req, ASSET_CACHE));
    return;
  }
  if (sameOrigin && url.search && ASSET_EXT.test(url.pathname)) {
    e.respondWith(networkFirst(req, ASSET_CACHE));
    return;
  }
  /* Code assets without a ?v= stamp (styles.css, sw-adjacent scripts) must be
     fresh too - stale-first CSS mixed old layout with new markup (the dubber
     pills "settling" complaint). Fonts/images stay stale-first (immutable). */
  if (sameOrigin && /\.(css|js|mjs)($|\?)/.test(url.pathname)) {
    e.respondWith(networkFirst(req, ASSET_CACHE));
    return;
  }
  if (isFont || (sameOrigin && ASSET_EXT.test(url.pathname))) {
    e.respondWith(swr(req, ASSET_CACHE));
    return;
  }
  if (sameOrigin && url.pathname.startsWith("/api/")) {
    e.respondWith(netThenCache(req, 2500));
  }
});
