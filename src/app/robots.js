const SITE = "https://camaflixfilms.vercel.app";

export default function robots() {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/admin", "/admin.html", "/api/"],
      },
    ],
    sitemap: SITE + "/sitemap.xml",
  };
}
