function slugify(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/* Canonical watch slug for a catalog row: the live /watch/<slug> routing
   (lib/api/watch.js) matches rows by slugify(title) — with numeric id as a
   fallback — so this is the exact slug every watch link must use. Custom
   row.slug values (upstream importer slugs) do NOT route live. */
function slugFor(row) {
  return slugify(row && row.title) || String((row && row.id) || "");
}

module.exports = { slugify, slugFor };
