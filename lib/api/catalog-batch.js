/* GET /api/catalog-batch — JSON cards for the /movies and /series
   "Load More" + filter button. Dispatched from the single catch-all
   serverless function, so no new serverless function is created.

   Query: type=movie|series, g, y, c, d, sort, offset
   Returns: { cards: "<card html>", total: n, shown: n, hasMore: bool }
   The client appends/replaces .cards inside #catalogGrid; the URL never
   changes (no ?page=, no ?g=... — clean URLs everywhere). */
const ssr = require("../ssr");
const C = require("../cards");

const ALLOWED_SORTS = { recent: 1, popular: 1, rated: 1, az: 1 };

module.exports = async function handler(req, res) {
  try {
    const q = req.query || {};
    const forceType = String(q.type) === "series" ? "series" : "movie";
    const cat = await ssr.catalog();
    const params = {
      g: String(q.g || "").trim(),
      y: String(q.y || "").trim(),
      c: String(q.c || "").trim(),
      d: String(q.d || "").trim(),
      sort: ALLOWED_SORTS[String(q.sort || "").trim()] ? String(q.sort).trim() : "recent",
      page: "1"
    };
    let offset = parseInt(q.offset, 10);
    if (!isFinite(offset) || offset < 0) offset = 0;
    if (offset > 100000) offset = 0;

    const pool = forceType === "series" ? cat.series : cat.movies;
    const list = ssr.filterSort(pool, params, forceType);
    const slice = list.slice(offset, offset + ssr.PAGE_SIZE);
    const cardsHtml = slice.map(function (m) { return C.cardFor(m, cat.dubberMap, "grid"); }).join("");
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=300, s-maxage=1800, stale-while-revalidate=3600");
    res.json({
      cards: cardsHtml,
      total: list.length,
      shown: offset + slice.length,
      hasMore: offset + slice.length < list.length
    });
  } catch (e) {
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.json({ cards: "", total: 0, shown: 0, hasMore: false, error: "batch failed" });
  }
};
