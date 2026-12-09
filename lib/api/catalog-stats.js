/* GET /api/catalog-stats — tiny JSON totals for the top-nav count badges,
   the About page power bar, and any other client that must never flash 0:
     { movies: 2934, series: 712, interpreters: 91, total: 3646 }

   Server-side numbers with edge caching (s-maxage=300), so the counts are
   correct even before the client-side catalog finishes loading, and they
   survive a Supabase cold start / client fetch race via fallback totals.

   Dispatched from the single catch-all serverless function (no new function). */
const ssr = require("../ssr");

const FALLBACKS = { movies: 2934, series: 712, interpreters: 91 };

module.exports = async function handler(req, res) {
  try {
    const cat = await ssr.catalog();
    const movies = cat.movies.length;
    const series = cat.series.length;
    const interpreters = new Set(
      (cat.rows || [])
        .map(function (r) { return String(r.dubber || "").trim().toLowerCase(); })
        .filter(Boolean)
    ).size;
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600");
    return res.json({
      movies: movies > 0 ? movies : FALLBACKS.movies,
      series: series > 0 ? series : FALLBACKS.series,
      interpreters: interpreters > 0 ? interpreters : FALLBACKS.interpreters,
      total: movies + series
    });
  } catch (e) {
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "public, s-maxage=60");
    return res.json({
      movies: FALLBACKS.movies,
      series: FALLBACKS.series,
      interpreters: FALLBACKS.interpreters,
      total: FALLBACKS.movies + FALLBACKS.series,
      fallback: true
    });
  }
};
