// Adult age-rating detection from TMDB certification data, used to mark
// explicit titles as "Erotic" so visitors instantly know they are not
// suitable for children. TMDB's boolean `adult` flag alone misses many
// explicit titles, so we also read official age ratings:
//   - movies: /movie/{id}/release_dates  -> certifications (NC-17, X, R18, 18, ...)
//   - series: /tv/{id}/content_ratings   -> ratings (TV-MA, Rx, ...)
const ADULT_CERTS = ["nc-17", "x", "x18", "r18", "18", "18+", "tv-ma", "rx"];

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

// Genre that should be stored/shown: "Erotic" when TMDB flags the title adult
// or any official age rating is adult, otherwise the given TMDB genre.
function eroticAwareGenre(mediaType, top, certData, fallbackGenre) {
  if ((top && top.adult) || isAdultCert(mediaType, certData)) return "Erotic";
  return fallbackGenre || "";
}

module.exports = { ADULT_CERTS, certPathFor, isAdultCert, eroticAwareGenre };
