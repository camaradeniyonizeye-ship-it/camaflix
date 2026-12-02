const CANONICAL_HOST = "https://camaflixfilms.vercel.app";

module.exports = async (req, res) => {
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "s-maxage=3600, stale-while-revalidate=86400");
  res.end(
    "User-agent: *\n" +
    "Allow: /\n" +
    "Disallow: /api/\n" +
    "Disallow: /studio.html\n" +
    "Disallow: /search\n" +
    "\n" +
    "Sitemap: " + CANONICAL_HOST + "/sitemap.xml\n"
  );
};
