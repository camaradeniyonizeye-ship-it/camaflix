const CACHE = "camaflix-shell-v6";
const IMG_CACHE = "camaflix-media-v6";
const CORE = ["/", "/index.html", "/icon-192.png", "/icon-512.png", "/site.webmanifest", "/camaflix-watermark.png", "/whatsapp-icon.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== IMG_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(null), ms))
  ]);
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = req.url;
  const sameOrigin = url.startsWith(self.location.origin);
  if (req.destination === "image" || req.destination === "font" || /fonts\.(googleapis|gstatic)\.com/.test(url)) {
    e.respondWith(
      caches.open(IMG_CACHE).then((cache) =>
        cache.match(req).then((m) => m || fetch(req).then((res) => {
          if (res && (res.ok || res.type === "opaque")) cache.put(req, res.clone());
          return res;
        }))
      )
    );
    return;
  }
  if (!sameOrigin) return;
  e.respondWith(
    withTimeout(fetch(req), 3500)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((m) => m || (req.mode === "navigate" ? caches.match("/index.html") : undefined)))
  );
});