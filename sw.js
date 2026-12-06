const VERSION = "v79";
const SHELL_CACHE = "camaflix-shell-" + VERSION;
const ASSET_CACHE = "camaflix-assets-" + VERSION;
const CORE = [
  "/", "/index.html", "/404.html",
  "/movies", "/series", "/abasobanuzi", "/about", "/favorites", "/vip", "/privacy", "/terms",
  "/app.js", "/captions.js", "/styles.css",
  "/app/00-config.js", "/app/01-data.js", "/app/02-cards.js", "/app/03-catalog.js",
  "/app/04-portal.js", "/app/05-vip.js", "/app/06-social.js", "/app/07-admin.js", "/app/08-boot.js",
  "/app/08-chat.js",
  "/app/09-admin-api.js",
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
  return res;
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
    return (await cache.match(req)) || (await cache.match(new URL(req.url).pathname));
  }
}

/* API data: fresh when possible, cache as backup */
function netThenCache(req, ms) {
  return new Promise((resolve) => {
    let done = false;
    const cachePromise = caches.open(ASSET_CACHE);
    fetch(req)
      .then((res) => {
        if (!done) { done = true; resolve(res); }
        if (res && res.ok) {
          cachePromise.then((c) => c.put(req, res.clone()));
        }
      })
      .catch(() => { if (!done) { done = true; resolve(undefined); } });
    setTimeout(() => {
      if (!done) {
        done = true;
        cachePromise.then((c) => c.match(req)).then((m) => resolve(m || undefined));
      }
    }, ms);
  });
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const isFont = FONT_HOST.test(req.url);
  if (!sameOrigin && !isFont) return;

  const accept = String(req.headers.get("accept") || "");

  if (req.mode === "navigate" || (sameOrigin && accept.indexOf("text/html") !== -1)) {
    e.respondWith(swr(req, SHELL_CACHE).then((res) => res || caches.match("/index.html")));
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
  if (isFont || (sameOrigin && ASSET_EXT.test(url.pathname))) {
    e.respondWith(swr(req, ASSET_CACHE));
    return;
  }
  if (sameOrigin && url.pathname.startsWith("/api/")) {
    e.respondWith(netThenCache(req, 2500));
  }
});
