const { fetchDubbers } = require("../layout");

const CACHE_CONTROL = "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400";

module.exports = async (req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.statusCode = 405;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify({ error: "Method not allowed" }));
    return;
  }

  try {
    const fresh = !!(req.query && (req.query.fresh === "1" || req.query.fresh === "true"));
    const rows = await fetchDubbers({ fresh });
    if (!Array.isArray(rows)) {
      res.statusCode = 502;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.end(JSON.stringify({ error: "Interpreters are temporarily unavailable." }));
      return;
    }
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", CACHE_CONTROL);
    res.end(JSON.stringify({ items: rows, total: rows.length }));
  } catch (e) {
    res.statusCode = 502;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify({ error: "Interpreters are temporarily unavailable." }));
  }
};
