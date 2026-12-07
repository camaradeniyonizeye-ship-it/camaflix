/** @type {import('next').NextConfig} */

/* The site keeps its proven Vercel serverless API (api/*.js) next to the
   Next.js app; these rewrites mirror the old vercel.json routing so every
   public URL stays exactly the same. */
module.exports = {
  reactStrictMode: true,
  async rewrites() {
    return [
      { source: "/api/refresh-posters", destination: "/api/admin?action=refresh_posters" },
      { source: "/boot-catalog", destination: "/api/page/home?format=json" },
      { source: "/sitemap.xml", destination: "/api/sitemap" },
      { source: "/watch/:path*", destination: "/api/watch" },
      { source: "/umusobanuzi/:path*", destination: "/api/interpreter" },
      { source: "/genre/:slug", destination: "/api/genre/:slug" },
      { source: "/about", destination: "/api/page/about" },
      { source: "/privacy", destination: "/api/page/privacy" },
      { source: "/terms", destination: "/api/page/terms" }
    ];
  },
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "camaflix.vercel.app" }],
        destination: "https://camaflixfilms.vercel.app/:path*",
        permanent: true
      },
      { source: "/index.html", destination: "/", permanent: true },
      { source: "/m/:slug", destination: "/watch/:slug", permanent: true },
      { source: "/interpreters", destination: "/abasobanuzi", permanent: true },
      { source: "/interpreters.html", destination: "/abasobanuzi", permanent: true },
      { source: "/interpreter/:path*", destination: "/umusobanuzi/:path*", permanent: true },
      { source: "/dubber/:path*", destination: "/umusobanuzi/:path*", permanent: true },
      { source: "/favorites", destination: "/favorites.html", permanent: false },
      { source: "/vip", destination: "/vip.html", permanent: false },
      { source: "/studio", destination: "/studio.html", permanent: false },
      { source: "/abasobanuzi", destination: "/abasobanuzi.html", permanent: false }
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
        headers: [{ key: "Cache-Control", value: "public, max-age=300" }]
      }
    ];
  }
};
