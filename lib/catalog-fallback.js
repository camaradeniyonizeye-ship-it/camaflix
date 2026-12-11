/* Offline catalog snapshot (data/catalog-fallback.json) served whenever the
   Supabase read path fails, times out, throttles (402/429/5xx) or comes back
   empty. Loaded lazily from disk on first miss and cached in module memory;
   a missing file simply yields an empty list so callers never throw. */

let _cache = null;

function loadFallbackData() {
  if (_cache) return _cache;
  try {
    const fs = require("fs");
    const path = require("path");
    const file = path.join(process.cwd(), "data", "catalog-fallback.json");
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    if (parsed && typeof parsed === "object") _cache = parsed;
  } catch (e) {
    _cache = null;
  }
  return _cache;
}

function loadFallbackRows() {
  const data = loadFallbackData();
  if (!data) return [];
  return [].concat(
    Array.isArray(data.movies) ? data.movies : [],
    Array.isArray(data.series) ? data.series : []
  );
}

module.exports = { loadFallbackData, loadFallbackRows };
