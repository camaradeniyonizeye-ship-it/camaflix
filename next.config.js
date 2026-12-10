/** @type {import('next').NextConfig} */

/* All dynamic endpoints (public pages + /api/*) are served by the single
   catch-all dispatcher at src/app/[...slug]/route.js, which keeps the
   deployment under the Vercel Hobby 12-serverless-function cap. */
module.exports = {
  reactStrictMode: true,
  serverExternalPackages: ["ffmpeg-static", "googleapis", "sharp"],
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
      { source: "/vip.html", destination: "/vip", permanent: true },
      { source: "/about.html", destination: "/about", permanent: true },
      { source: "/privacy.html", destination: "/privacy", permanent: true },
      { source: "/terms.html", destination: "/terms", permanent: true },
      { source: "/favorites.html", destination: "/favorites", permanent: true },
      { source: "/abasobanuzi.html", destination: "/abasobanuzi", permanent: true },
      { source: "/studio", destination: "/studio.html", permanent: false },
      { source: "/Admin", destination: "/admin.html", permanent: false },
      { source: "/admin", destination: "/admin.html", permanent: false },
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
        headers: [{ key: "Cache-Control", value: "no-cache" }]
      }
    ];
  }
};
