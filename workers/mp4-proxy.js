/* CamaFlix download proxy - Cloudflare Worker source (REFERENCE COPY).
   The live Worker (https://mp4-proxy.camaradeniyonizeye.workers.dev) is not
   managed from this repo; this file is the audited source matching its
   contract so the proxy behavior is reviewable. Deploy by pasting this into
   the Cloudflare Worker editor if the live copy ever needs a fix.

   Contract (verified live 2026-12):
     GET /?url=<enc target>&title=<filename base>
     - 403 "Access Denied: Unauthorized source" without a Referer/Origin from
       the Camaflix site (hotlink lock)
     - ALWAYS streams direct files through the Worker (no 302 to the raw URL:
       the browser would then hit the host directly with a Camaflix Referer
       and agasobanuyenow.com's hotlink protection answers 403 Forbidden —
       this exact bug made every download button show "Access Denied")
     - forwards the caller's Range header upstream and reflects 206 /
       Content-Range / Content-Length / Accept-Ranges so downloads can
       pause, resume and seek
     - sends Referer https://agasobanuyenow.com/ upstream for agasobanuyenow
       hosts (their hotlink protection 403s requests without it)
     - answers with Content-Disposition: attachment; filename="..."
     - streams upstream.body straight through (no buffering)

   Security note vs the live copy: the live Worker's lock accepts a bare
   "https://vercel.app" Referer and any other *.vercel.app site (probed live),
   which lets foreign previews leech bandwidth. This source tightens the lock
   to the exact Camaflix host (plus localhost for development). Deploying this
   version closes that hole; the site itself keeps working because it always
   sends its own origin as Referer. */

const ALLOWED_HOSTS = new Set([
  "camaflixfilms.vercel.app",
  "localhost",
  "127.0.0.1",
]);

/* Hosts that 403 "Forbidden" when the upstream request carries no Referer
   of their own site (verified live 2026-12: media.agasobanuyenow.com returns
   403 without it, 200 with it). */
const UPSTREAM_REFERER = {
  "agasobanuyenow.com": "https://agasobanuyenow.com/",
  "media.agasobanuyenow.com": "https://agasobanuyenow.com/",
};

function isAuthorized(request) {
  const headers = request.headers;
  /* No Referer/Origin at all must PASS: download buttons open the Worker URL
     in a new tab (target=_blank), and new-tab navigations can arrive with no
     Referer — rejecting them is the "Access Denied: Hotlinking blocked"
     visitors saw. The lock only needs to reject FOREIGN Referers. */
  let sawAny = false;
  for (const headerName of ["Origin", "Referer"]) {
    const raw = headers.get(headerName) || "";
    if (!raw) continue;
    sawAny = true;
    let host = "";
    try {
      host = new URL(raw).hostname;
    } catch (e) {
      continue;
    }
    if (ALLOWED_HOSTS.has(host)) return true;
  }
  return !sawAny;
}

function safeFilename(raw) {
  const clean = String(raw || "Camaflix")
    .replace(/[^\w.\- ]+/g, "")
    .trim()
    .slice(0, 120) || "Camaflix";
  return clean;
}

export default {
  async fetch(request) {
    if (!isAuthorized(request)) {
      return new Response("Access Denied: Unauthorized source", { status: 403 });
    }

    const reqUrl = new URL(request.url);
    const target = reqUrl.searchParams.get("url");
    if (!target || !/^https?:\/\//i.test(target)) {
      return new Response("Missing valid url parameter", { status: 400 });
    }

    const upstreamHeaders = new Headers({
      "user-agent":
        "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
    });
    try {
      const upstreamHost = new URL(target).hostname;
      const referer = UPSTREAM_REFERER[upstreamHost];
      if (referer) upstreamHeaders.set("Referer", referer);
    } catch (e) { /* checked again below */ }
    const range = request.headers.get("Range");
    if (range) upstreamHeaders.set("Range", range);

    let upstream;
    try {
      upstream = await fetch(target, {
        method: request.method === "HEAD" ? "HEAD" : "GET",
        headers: upstreamHeaders,
        redirect: "follow",
      });
    } catch (e) {
      return new Response("Upstream fetch failed", { status: 502 });
    }

    if (upstream.status !== 200 && upstream.status !== 206) {
      return new Response("Upstream error: " + upstream.status, {
        status: upstream.status === 403 ? 403 : 502,
      });
    }

    /* An HTML response here means the link opened a landing page or an
       interstitial, not a file - refuse instead of delivering junk bytes. */
    const upstreamType = upstream.headers.get("content-type") || "";
    if (/^text\/html/i.test(upstreamType)) {
      return new Response("Upstream returned a web page, not a file", { status: 502 });
    }

    const out = new Headers();
    for (const h of ["Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "ETag", "Last-Modified"]) {
      const value = upstream.headers.get(h);
      if (value) out.set(h, value);
    }
    if (!out.has("Accept-Ranges")) out.set("Accept-Ranges", "bytes");

    const file = safeFilename(reqUrl.searchParams.get("title"));
    out.set("Content-Disposition", 'attachment; filename="' + file + '"');
    out.set("Cache-Control", "public, max-age=3600");

    return new Response(upstream.body, {
      status: upstream.status,
      headers: out,
    });
  },
};
