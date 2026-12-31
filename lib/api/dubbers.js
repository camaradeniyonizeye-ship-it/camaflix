const { fetchDubbers, canonicalDubberName } = require("../layout");

const CACHE_CONTROL = "public, max-age=300, s-maxage=1800, stale-while-revalidate=3600";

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
    const merged = new Map();
    for (const row of rows) {
      const name = canonicalDubberName(row && row.name);
      if (!name || name.toLowerCase() === "unknown") continue;
      const key = name.toLowerCase().replace(/\s+/g, "");
      const current = merged.get(key);
      if (!current) merged.set(key, Object.assign({}, row, { name }));
      else {
        if (!current.img && row.img) current.img = row.img;
        if (!current.bio && row.bio) current.bio = row.bio;
      }
    }
    const items = Array.from(merged.values());
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", CACHE_CONTROL);
    res.end(JSON.stringify({ items, total: items.length }));
  } catch (e) {
    res.statusCode = 502;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify({ error: "Interpreters are temporarily unavailable." }));
  }
};
