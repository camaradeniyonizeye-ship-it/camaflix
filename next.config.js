/** @type {import('next').NextConfig} */

/* Single catch-all dispatcher (src/app/[...slug]/route.js) serves the kept
   endpoints (/api/admin, /api/chat, /api/refresh-posters) so the deployment
   stays under the Vercel Hobby 12-serverless-function cap. The agasobanuyenow-
   style rebuild will serve its pages through the same pattern. */
module.exports = {
  reactStrictMode: true,
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "camaflix.vercel.app" }],
        destination: "https://camaflixfilms.vercel.app/:path*",
        permanent: true
      },
      { source: "/index.html", destination: "/", permanent: true }
    ];
  },
  async headers() {
    return [
      {
        source: "/(icon-192.png|icon-512.png|favicon.svg|camaflix-watermark.png|whatsapp-icon.png)",
        headers: [{ key: "Cache-Control", value: "public, max-age=604800" }]
      }
    ];
  }
};
