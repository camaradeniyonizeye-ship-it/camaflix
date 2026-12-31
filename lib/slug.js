function slugify(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/* Canonical watch slug for catalog exports: prefer the stored slug, then a
   normalized title, with numeric id as the final fallback. */
function slugFor(row) {
  const stored = normalizeSlug(row && row.slug);
  if (stored) return stored;
  return normalizeSlug(row && row.title) || String((row && row.id) || "");
}

/* Multi-dubber disambiguation: when one title exists as several rows with
   DIFFERENT dubbers (e.g. "The Beast" by Sikov and by Perfect), every one of
   those rows gets "-by-<dubber>" appended to its watch slug so each dubbing
   is reachable (agasnow convention: /watch/the-beast-by-sikov). Titles with
   a single dubber keep the plain /watch/<title> slug. Memoized on the rows
   array identity — fetchCatalogRows returns the same cached array between
   TTL refreshes, so the scan runs once per catalog load, not per card. */
/* A missing dubber AND a literal "Unknown" both count as "no dubber" — they
   never produce "-by-unknown" slugs (agasnow convention keeps real names
   only). */
function dubberSlugFor(row) {
  const raw = String((row && row.dubber) || "").trim();
  if (!raw || raw.toLowerCase() === "unknown") return "";
  return slugify(raw);
}
function dubberKeyFor(row) { return dubberSlugFor(row) || "-"; }

let _multiDubCache = { rows: null, set: null };
function multiDubberSetFor(rows) {
  if (_multiDubCache.rows === rows && _multiDubCache.set) return _multiDubCache.set;
  const seen = {};
  (rows || []).forEach(function (r) {
    const t = slugify(r && r.title);
    if (!t) return;
    (seen[t] = seen[t] || {})[dubberKeyFor(r)] = 1;
  });
  const multi = new Set();
  Object.keys(seen).forEach(function (t) {
    if (Object.keys(seen[t]).length > 1) multi.add(t);
  });
  _multiDubCache = { rows: rows, set: multi };
  return multi;
}

/* Watch slug for one row: plain title slug, plus "-by-<dubber>" when that
   title carries more than one dubber across the catalog. */
function watchSlugFor(row, multi) {
  const t = slugify(row && row.title) || String((row && row.id) || "");
  if (multi && multi.has(slugify(row && row.title))) {
    const d = dubberSlugFor(row);
    if (d) return t + "-by-" + d;
  }
  return t;
}

/* Resolve a /watch/<slug> URL to candidate rows (always an array, empty when
   nothing matches). "-by-<dubber>" slugs match the exact title+dubber pair;
   a plain slug matches every row of that title so legacy links keep working
   (caller picks the best row). Titles that merely END in "-by-..." (e.g.
   "Killed By My Mother") fall through to the plain match because no row
   carries that dubber. */
function rowMatchesSlug(row, slug) {
  const titles = [row && row.title].concat(row && Array.isArray(row.watchAliases) ? row.watchAliases : []);
  return normalizeSlug(row && row.slug) === slug ||
    titles.some(function (title) { return slugify(title) === slug; });
}

function findRowByWatchSlug(rows, slug) {
  const s = normalizeSlug(slug);
  if (!s) return [];
  const m = /^(.+?)-by-([a-z0-9-]+)$/.exec(s);
  if (m) {
    const hit = (rows || []).find(function (r) {
      return rowMatchesSlug(r, m[1]) && dubberSlugFor(r) === m[2];
    });
    if (hit) return [hit];
  }
  return (rows || []).filter(function (r) { return rowMatchesSlug(r, s); });
}

function normalizedTitleSlugs(row) {
  const titles = [row && row.title].concat(row && Array.isArray(row.watchAliases) ? row.watchAliases : []);
  const dubber = normalizeSlug(row && (row.dubber || row.interpreter));
  const year = String(row && row.year || "");
  const queue = titles.map(normalizeSlug).concat([normalizeSlug(row && row.slug)]);
  titles.forEach(function (title) {
    const base = normalizeSlug(title);
    if (!base) return;
    if (dubber) {
      queue.push(base + "-by-" + dubber);
      queue.push(base + "-" + dubber);
    }
    if (/^\d{4}$/.test(year)) queue.push(base + "-" + year);
  });
  const slugs = new Set();
  while (queue.length) {
    const current = queue.shift();
    if (!current || slugs.has(current)) continue;
    slugs.add(current);
    const withoutYear = current.replace(/-(?:19|20)\d{2}$/, "");
    if (withoutYear !== current) queue.push(withoutYear);
    if (dubber) {
      ["-by-" + dubber, "-" + dubber].forEach(function (suffix) {
        if (current.endsWith(suffix)) queue.push(current.slice(0, -suffix.length));
      });
    }
  }
  return Array.from(slugs);
}

function findRowByNormalizedSlug(rows, slug) {
  const s = normalizeSlug(slug);
  if (!s) return [];
  return (rows || []).filter(function (row) {
    if (/^\d+$/.test(s) && String(row && row.id) === s) return true;
    return normalizedTitleSlugs(row).indexOf(s) !== -1;
  });
}

function normalizeSlug(value) {
  return String(value || "")
    .replace(/&(?:amp|#0*38|#x0*26);?/gi, "&")
    .replace(/&#(?:\d+|x[0-9a-f]+);?/gi, " ")
    .replace(/&[a-z][a-z0-9]+;?/gi, " ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

module.exports = { slugify, slugFor, multiDubberSetFor, watchSlugFor, findRowByWatchSlug, findRowByNormalizedSlug, normalizeSlug };
