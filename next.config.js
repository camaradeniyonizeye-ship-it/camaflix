/** @type {import('next').NextConfig} */

/* Public pages are true App Router page.js files (ISR + CDN edge caching);
   every /api/* endpoint is served by the single catch-all dispatcher at
   src/app/api/[...path]/route.js. The three legacy URLs without a page of
   their own (/sitemap.xml, /boot-catalog, /genre/<slug>) fall through to the
   low-priority src/app/[...legacy]/route.js dispatcher.

   Deploy target: Cloudflare Workers via @opennextjs/cloudflare
   (see wrangler.jsonc / open-next.config.ts). Images stay unoptimized because
   the Workers free tier cannot run the Next.js server image optimizer. */
module.exports = {
  reactStrictMode: true,
  images: {
    unoptimized: true
  },
  async redirects() {
    return [
      { source: "/index.html", destination: "/", permanent: true },
      { source: "/favicon.ico", destination: "/icon-192.png", permanent: false },
      { source: "/m/:slug", destination: "/watch/:slug", permanent: true },
      { source: "/interpreters", destination: "/abasobanuzi", permanent: true },
      { source: "/interpreters.html", destination: "/abasobanuzi", permanent: true },
      { source: "/interpreter/:path*", destination: "/umusobanuzi/:path*", permanent: true },
      { source: "/dubber/:path*", destination: "/umusobanuzi/:path*", permanent: true },
      { source: "/studio", destination: "/studio.html", permanent: false },
      { source: "/Admin", destination: "/admin.html", permanent: false },
      { source: "/admin", destination: "/admin.html", permanent: false },
      /* Legacy static VIP page removed — old /vip.html links keep working. */
      { source: "/vip.html", destination: "/vip", permanent: false },
      /* Legacy static favorites page removed — old /favorites.html links keep working. */
      { source: "/favorites.html", destination: "/favorites", permanent: false }
    ];
  },
  async headers() {
    return [
      {
        source: "/app/(.*)",
        headers: [{ key: "Cache-Control", value: "public, max-age=300, stale-while-revalidate=60" }]
      },
      {
        source: "/(styles.css|app.js|captions.js)",
        headers: [{ key: "Cache-Control", value: "public, max-age=300, stale-while-revalidate=60" }]
      },
      {
        source: "/(icon-192.png|icon-512.png|favicon.svg|camaflix-watermark.png|whatsapp-icon.png)",
        headers: [{ key: "Cache-Control", value: "public, max-age=604800" }]
      },
      {
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache" }]
      },
      {
        source: "/sitemap.xml",
        headers: [{ key: "Cache-Control", value: "public, s-maxage=86400, stale-while-revalidate=86400" }]
      },
      {
        source: "/movies",
        headers: [{ key: "Cache-Control", value: "public, s-maxage=86400, stale-while-revalidate=86400" }]
      },
      {
        source: "/series",
        headers: [{ key: "Cache-Control", value: "public, s-maxage=86400, stale-while-revalidate=86400" }]
      },
      {
        source: "/abasobanuzi",
        headers: [{ key: "Cache-Control", value: "public, s-maxage=86400, stale-while-revalidate=86400" }]
      },
      {
        source: "/watch/:path*",
        headers: [{ key: "Cache-Control", value: "public, s-maxage=86400, stale-while-revalidate=86400" }]
      },
      {
        source: "/api/catalog",
        headers: [{ key: "Cache-Control", value: "public, max-age=300, s-maxage=1800, stale-while-revalidate=3600" }]
      },
      {
        source: "/api/catalog-stats",
        headers: [{ key: "Cache-Control", value: "public, max-age=300, s-maxage=1800, stale-while-revalidate=3600" }]
      }
    ];
  }
};
