/* Shared catalog filter engine used by /movies, /series, the homepage genre
   rows and GET /api/catalog. One strict, token-safe matching semantic so a
   dropdown option or homepage "View More" link always returns exactly the
   same rows:

   - Genre: whole comma/slash-delimited token match — never a loose substring,
     so "Art" can never match "Martial Arts" and "War" can never match
     "Star Wars". Alias groups expand both ways (Animation<->Cartoon,
     Science Fiction<->Sci-Fi<->SciFi) and Indian/Korean also fall back to
     the row's country (India / Korea) when the genre string omits them.
   - Interpreter/dubber: exact trimmed, case-insensitive name equality.
   - Year: strict integer equality.
   - Country: whole-token match on the country list.
   - q: every word must appear in the title or interpreter name. */

function tokNorm(s) {
  return String(s || "").toLowerCase().replace(/[\s_\-]+/g, "");
}

function splitList(v) {
  return String(v || "").split(/[,\/|]/).map(function (t) { return t.trim(); }).filter(Boolean);
}

function genreTokens(m) {
  /* Merge both possible sources so rows are matched identically no matter
     which columns the caller selected (some fetchers include the `genres`
     array, others only the raw `genre` string). */
  const toks = splitList(m && m.genre);
  if (Array.isArray(m && m.genres) && m.genres.length) toks.push(...m.genres.map(function (g) { return String(g).trim(); }));
  return toks.map(tokNorm).filter(Boolean);
}

function countryTokens(m) {
  const toks = splitList(m && m.country);
  if (Array.isArray(m && m.countries) && m.countries.length) toks.push(...m.countries.map(function (c) { return String(c).trim(); }));
  return toks.map(tokNorm).filter(Boolean);
}

/* Alias groups live in tokNorm space ("Science Fiction", "Sci-Fi" and
   "SciFi" all normalize to two distinct keys, "sciencefiction" / "scifi"). */
const GENRE_ALIASES = {
  animation: ["animation", "cartoon"],
  cartoon: ["animation", "cartoon"],
  sciencefiction: ["sciencefiction", "scifi"],
  scifi: ["sciencefiction", "scifi"],
  indian: ["indian"],
  korean: ["korean"]
};

function matchesGenre(m, genre) {
  const g = tokNorm(genre);
  if (!g) return true;
  const toks = GENRE_ALIASES[g] || [g];
  if (genreTokens(m).some(function (t) { return toks.indexOf(t) !== -1; })) return true;
  if (g === "indian") return countryTokens(m).some(function (t) { return t === "india"; });
  if (g === "korean") return countryTokens(m).some(function (t) { return t === "korea"; });
  return false;
}

/* PostgREST superset terms for GET /api/catalog: every row that could pass
   the strict token match contains at least one of these substrings, so the
   server-side ilike pre-filter never drops a true match and the exact
   post-filter below removes the false positives. */
function genreSuperset(genre) {
  const g = tokNorm(genre);
  if (g === "animation" || g === "cartoon") return { genres: ["Animation", "Cartoon"], country: "" };
  if (g === "sciencefiction" || g === "scifi") return { genres: ["Science Fiction", "Sci-Fi", "SciFi"], country: "" };
  if (g === "indian") return { genres: ["Indian"], country: "India" };
  if (g === "korean") return { genres: ["Korean"], country: "Korea" };
  return { genres: [String(genre || "").trim()], country: "" };
}

/* One filter pass over already-fetched rows. params: { genre, interpreter,
   year, country, q } — every field optional, every match strict. */
function applyCatalogFilters(rows, params) {
  const f = params || {};
  let list = (rows || []).slice();

  if (f.genre) list = list.filter(function (m) { return matchesGenre(m, f.genre); });

  if (f.interpreter) {
    const d = String(f.interpreter).trim().toLowerCase();
    if (d) list = list.filter(function (m) { return String(m.dubber || "").trim().toLowerCase() === d; });
  }

  if (f.year) {
    const y = String(parseInt(f.year, 10) || "");
    if (y) list = list.filter(function (m) { return String(m.year) === y; });
  }

  if (f.country) {
    const c = tokNorm(f.country);
    if (c) list = list.filter(function (m) { return countryTokens(m).some(function (t) { return t === c; }); });
  }

  const q = String(f.q || "").trim().toLowerCase();
  if (q) {
    const words = q.split(/\s+/).filter(Boolean);
    list = list.filter(function (m) {
      const hay = String(m.title || "").toLowerCase() + " " + String(m.dubber || "").trim().toLowerCase();
      return words.every(function (w) { return hay.indexOf(w) !== -1; });
    });
  }

  return list;
}

module.exports = { applyCatalogFilters, matchesGenre, genreSuperset, GENRE_ALIASES, tokNorm };
