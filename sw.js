const CACHE = "camaflix-shell-v24";
const ASSET_CACHE = "camaflix-assets-v1";
const CORE = ["/", "/index.html", "/app/00-config.js", "/app/01-data.js", "/app/02-cards.js", "/app/03-catalog.js", "/app/04-portal.js", "/app/05-vip.js", "/app/06-social.js", "/app/07-admin.js", "/app/08-boot.js", "/styles.css", "/icon-192.png", "/icon-512.png", "/site.webmanifest", "/camaflix-watermark.png", "/whatsapp-icon.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== ASSET_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* Network with 4s timeout, then cache; cache-first never blocks the UI */
function netThenCache(req, ms) {
  return new Promise((resolve) => {
    let done = false;
    fetch(req).then((res) => {
      if (!done) { done = true; resolve(res); }
      if (res && res.ok && (req.url.startsWith(self.location.origin) || /fonts\\.(googleapis|gstatic)\\.com/.test(req.url))) {
        const store = /\\.(png|jpe?g|webp|gif|svg|ico|woff2?)($|\\?)/.test(new URL(req.url).pathname) || /fonts\\.(googleapis|gstatic)\\.com/.test(req.url) ? ASSET_CACHE : CACHE;
        const copy = res.clone();
        caches.open(store).then((c) => c.put(req, copy));
      }
    }).catch(() => { if (!done) { done = true; resolve(undefined); } });
    setTimeout(() => {
      if (!done) {
        done = true;
        caches.match(req).then((m) => resolve(m || undefined));
      }
    }, ms);
  });
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const sameOrigin = req.url.startsWith(self.location.origin);
  const isFont = /fonts\\.(googleapis|gstatic)\\.com/.test(req.url);
  if (!sameOrigin && !isFont) return;
  e.respondWith(
    netThenCache(req, 4000).then((res) => {
      if (res) return res;
      return caches.match(req).then((m) => m || caches.match("/index.html"));
    })
  );
});