/* Speculative prefetch: hover/tap intent fetches the next page from the edge cache's
   edge cache so the real click renders instantly. Zero dependencies. */
(() => {
  try {
    const conn = navigator.connection;
    if (conn && (conn.saveData || /2g/.test(conn.effectiveType || ""))) return;

    const ROUTE_RE = /^\/(watch|movies|series|abasobanuzi|umusobanuzi|genre)(\/|$)/;
    const prefetched = new Set();

    function prefetchUrl(href) {
      if (!href || prefetched.has(href)) return;
      let url;
      try { url = new URL(href, location.origin); } catch (e) { return; }
      if (url.origin !== location.origin) return;
      if (!ROUTE_RE.test(url.pathname)) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      prefetched.add(href);
      const link = document.createElement("link");
      link.rel = "prefetch";
      link.as = "document";
      link.href = url.href;
      document.head.appendChild(link);
    }

    let hoverTimer = null;
    document.addEventListener("pointerover", (e) => {
      const anchor = e.target && e.target.closest ? e.target.closest("a[href]") : null;
      if (!anchor) return;
      clearTimeout(hoverTimer);
      hoverTimer = setTimeout(() => prefetchUrl(anchor.href), 65);
    }, { passive: true });

    document.addEventListener("pointerout", () => clearTimeout(hoverTimer), { passive: true });

    document.addEventListener("touchstart", (e) => {
      const anchor = e.target && e.target.closest ? e.target.closest("a[href]") : null;
      if (!anchor) return;
      prefetchUrl(anchor.href);
    }, { passive: true });
  } catch (e) {}
})();
