/* GET /api/catalog-stats — lightweight exact counts for navigation badges.
   PostgREST count=exact with Range 0-0 returns no catalog rows, so this endpoint
   does not download the movies, series, or interpreter tables. */
const { moviesReadNodes, seriesReadNodes, countRows } = require("../read-nodes");

const FALLBACKS = { movies: 2934, series: 712, interpreters: 91 };
const CACHE_CONTROL = "public, max-age=300, s-maxage=1800, stale-while-revalidate=3600";

async function firstCount(nodes, table) {
  for (const node of nodes) {
    if (!node || !node.url || !node.key) continue;
    try {
      const count = await countRows(node, table);
      if (Number.isFinite(count)) return count;
    } catch (e) {}
  }
  return null;
}

module.exports = async function handler(req, res) {
  try {
    const movieNodes = moviesReadNodes();
    const seriesNodes = seriesReadNodes();
    const [movies, series, interpreters] = await Promise.all([
      firstCount(movieNodes, "movies"),
      firstCount(seriesNodes, "series"),
      firstCount(movieNodes.concat(seriesNodes), "dubbers")
    ]);
    const movieCount = movies == null ? FALLBACKS.movies : movies;
    const seriesCount = series == null ? FALLBACKS.series : series;
    const interpreterCount = interpreters == null ? FALLBACKS.interpreters : interpreters;
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", CACHE_CONTROL);
    return res.json({
      movies: movieCount,
      series: seriesCount,
      interpreters: interpreterCount,
      total: movieCount + seriesCount
    });
  } catch (e) {
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=300, s-maxage=1800, stale-while-revalidate=3600");
    return res.json({
      movies: FALLBACKS.movies,
      series: FALLBACKS.series,
      interpreters: FALLBACKS.interpreters,
      total: FALLBACKS.movies + FALLBACKS.series,
      fallback: true
    });
  }
};
