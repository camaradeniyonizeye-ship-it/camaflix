const SITE = (String(process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "")) || "https://camaflixfilms.camaradeniyonizeye.workers.dev";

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
