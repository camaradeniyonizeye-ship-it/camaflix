// Adult age-rating detection from TMDB certification data, used to mark
// explicit titles as "Erotic" so visitors instantly know they are not
// suitable for children. TMDB's boolean `adult` flag alone misses many
// explicit titles, so we also read official age ratings:
//   - movies: /movie/{id}/release_dates  -> certifications (NC-17, X, R18, ...)
//   - series: /tv/{id}/content_ratings   -> ratings (Rx is the explicit one;
//     TV-MA is deliberately NOT adult — nearly every mainstream series carries it)
// Bare "18" / "18+" country maturity ratings (UK, AU, FR, ...) are NOT in the
// list on purpose: ordinary horror, action and thriller titles carry them, and
// forcing those into "Erotic" hid real genres (Diablero, Mortal Kombat, ...).
// Only explicitly pornographic certifications (Rx, X, NC-17, x18, r18) count.
const ADULT_CERTS = ["nc-17", "x", "x18", "r18", "rx"];

// Erotic thrillers and similar titles are usually rated only "R" (not NC-17),
// so certifications alone miss them. TMDB keywords catch them instead.
const EROTIC_KEYWORDS = ["erotic", "erotica", "softcore", "sexploitation", "porn", "xxx"];

// Certification endpoint for a TMDB match (pass its id from the search result).
function certPathFor(mediaType, id) {
  return mediaType === "tv"
    ? "/tv/" + id + "/content_ratings"
    : "/movie/" + id + "/release_dates";
}

// data = parsed response of certPathFor(mediaType, id). Returns true when any
// country's rating is in the adult list.
function isAdultCert(mediaType, data) {
  if (!data || !Array.isArray(data.results)) return false;
  const certs = [];
  if (mediaType === "tv") {
    data.results.forEach(function (r) { if (r && r.rating) certs.push(r.rating); });
  } else {
    data.results.forEach(function (c) {
      (c && Array.isArray(c.release_dates) ? c.release_dates : []).forEach(function (rd) {
        if (rd && rd.certification) certs.push(rd.certification);
      });
    });
  }
  return certs.some(function (c) { return ADULT_CERTS.includes(String(c).toLowerCase()); });
}

// data = parsed response of /movie/{id}/keywords or /tv/{id}/keywords.
function isEroticKeyword(keywordData) {
  if (!keywordData) return false;
  const list = Array.isArray(keywordData.keywords)
    ? keywordData.keywords
    : (Array.isArray(keywordData.results) ? keywordData.results : []);
  return list.some(function (k) {
    const n = String((k && (k.name || k.text)) || "").toLowerCase();
    return EROTIC_KEYWORDS.some(function (e) { return n.includes(e); });
  });
}

// True when the title must be stored/shown as "Erotic": TMDB adult flag, an
// adult age rating, or erotic keywords (erotic thrillers, softcore, ...).
function isAdultTitle(mediaType, top, certData, keywordData) {
  return !!(top && top.adult) || isAdultCert(mediaType, certData) || isEroticKeyword(keywordData);
}

// Genre that should be stored/shown: "Erotic" for adult-rated or erotic-themed
// titles, otherwise the given TMDB genre.
function eroticAwareGenre(mediaType, top, certData, keywordData, fallbackGenre) {
  return isAdultTitle(mediaType, top, certData, keywordData) ? "Erotic" : (fallbackGenre || "");
}

// Animated titles are shown as "Animation" alone — never "Family", "Comedy"
// or whatever else TMDB lists alongside it (TMDB often puts Animation second).
// Adult titles still win first via eroticAwareGenre's Erotic override.
function pickDisplayGenre(genres, fallbackGenre) {
  const list = Array.isArray(genres) ? genres : [];
  const anim = list.find(g => g && (g.id === 16 || String(g.name || "").toLowerCase() === "animation"));
  if (anim && anim.name) return anim.name;
  return (list[0] && list[0].name) || fallbackGenre || "";
}

module.exports = { ADULT_CERTS, EROTIC_KEYWORDS, certPathFor, isAdultCert, isEroticKeyword, isAdultTitle, eroticAwareGenre, pickDisplayGenre };
