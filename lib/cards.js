/* Server-side catalog card builder for the Next.js SSR pages (/, /movies,
   /series, /search). Mirrors the client card markup in public/app/02-cards.js
   class-for-class so styles.css renders both identically. Reuses the shared
   primitives from lib/layout (posterFor, countPillFor, cardFootFor...). */
const { SITE, esc, slugify, toTitleCase, posterFor, countPillFor, adultTagFor, episodeCountFor, hasMoviePartsRow, dubAvatarFor, timeAgoFor, dubberPillFor, watchPathForRow } = require("./layout");

const ICON_PATHS = {
  star: '<polygon points="12 2 15 9 22 9.3 16.5 14 18.5 21 12 17 5.5 21 7.5 14 2 9.3 9 9" fill="currentColor" stroke="none"/>',
  hearto: '<path d="M12 21C7 16.5 2 13 2 8.5 2 5.4 4.4 3 7.5 3c1.8 0 3.4.9 4.5 2.3C13.1 3.9 14.7 3 16.5 3 19.6 3 22 5.4 22 8.5c0 4.5-5 8-10 12.5z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>'
};
function icon(name, size) {
  const s = size || 14;
  return '<svg class="ic" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px">' + (ICON_PATHS[name] || "") + "</svg>";
}
function filmIcon() {
  return '<svg viewBox="0 0 24 24" width="12" height="12" fill="#e50914" aria-hidden="true"><path d="M18 3v2h-2V3H8v2H6V3H4v18h2v-2h2v2h8v-2h2v2h2V3h-2zM8 17H6v-2h2v2zm0-4H6v-2h2v2zm0-4H6V7h2v2zm10 8h-2v-2h2v2zm0-4h-2v-2h2v2zm0-4h-2V7h2v2z"/></svg>';
}

/* Watch URL for a catalog row: series link into their first episode, movies
   (including multi-part movies) into the plain watch page. Titles dubbed by
   more than one interpreter carry "-by-<dubber>" in the slug (watchPathForRow
   in lib/layout.js) so every dubbing of the same title stays reachable. The
   slug always falls back to the row id so a title-less row can never produce
   an empty, "undefined" or unencoded link. */
function watchPathFor(m, multiSet) {
  return watchPathForRow(m, multiSet);
}

/* Returns HTML: year + country stay muted (inherited .card p gray), the genre
   is wrapped in .meta-genre so it renders in Camaflix brand red. Callers must
   NOT escape the result. */
function metaLineFor(m, extraHtml) {
  const segs = [];
  if (m.year) segs.push(esc(String(m.year)));
  const ctry = String(m.country || "").trim();
  if (ctry) segs.push(esc(ctry));
  if (m.genre) segs.push('<span class="meta-genre">' + esc(String(m.genre).trim()) + "</span>");
  let out = segs.join(" \u2022 ");
  if (extraHtml) out += (out ? " \u2022 " : "") + extraHtml;
  return out;
}

function isFresh(m) {
  const t = Date.parse((m && (m.created_at || m.added_at)) || "");
  return !!t && Date.now() - t < 7 * 86400000;
}

/* Red genre pill over the poster's top-left corner (oshakurfilms.com style).
   Shows the first genre only so comma lists never overflow the pill. */
function genreTagFor(m) {
  const g = String((m && m.genre) || "").split(",")[0].trim();
  if (!g) return "";
  return '<span class="genre-tag">' + esc(g.toUpperCase()) + "</span>";
}

/* Same shape as the client displayRating(): DB rating, fallback 8.9. */
function ratingFor(m) {
  return Math.round((m.rating || 8.9) * 10) / 10;
}

function countPill(m) {
  if ((m.type || "") === "series") {
    const n = episodeCountFor(m);
    if (!n) return "";
    return '<span class="cf-count-pill">' + filmIcon() + esc(n === 1 ? "1 Episode" : n + " Episodes") + "</span>";
  }
  if (hasMoviePartsRow(m)) {
    const n = m.episodes.length;
    return '<span class="cf-count-pill">' + filmIcon() + esc(n === 1 ? "1 Part" : n + " Parts") + "</span>";
  }
  return "";
}

/* dubberImgMap: { "<lowercase dubber name>": photoUrl } from fetchDubbers().
   variant "row" renders the horizontal-strip card (.row-card/h4) used on the
   home rows; "grid" (default) renders the catalog grid card (.card/h3). */
function favButtonFor(m) {
  const raw = String((m && m.title) || "");
  const safe = raw.replace(/'/g, "\\'");
  return '<span class="fav-btn fav-btn-sm" role="button" aria-label="Shyira kuri My List" aria-pressed="false" data-fav="' + esc(raw) + '" onclick="event.preventDefault();event.stopPropagation();toggleFav(\'' + safe + '\',event)">' + icon("heart-o", 14) + "</span>";
}

function cardSubFor(m, dubberImgMap) {
  const dName = String((m && m.dubber) || "").trim();
  const time = timeAgoFor(m);
  const pill = dName
    ? dubberPillFor(dName, dubberImgMap ? dubberImgMap[dName.toLowerCase()] : "")
    : "";
  const rating = Number(m && m.rating) > 0 ? '<span class="card-rating">' + icon("star", 11) + " " + esc(m.rating) + "</span>" : "";
  const fresh = isFresh(m) ? '<span class="card-new">NEW</span>' : "";
  const parts = [pill, rating, fresh, time ? '<span class="card-time">' + esc(time) + "</span>" : "", favButtonFor(m)].filter(Boolean).join("");
  return '<span class="card-foot card-footer card-sub">' + parts + "</span>";
}

function cardFor(m, dubberImgMap, variant, multiSet) {
  const row = variant === "row";
  const title = (m && m.title) || "";
  const isErotic = String(m.genre || "").toLowerCase() === "erotic";
  const poster = posterFor(m.img, 400);
  const posterHtml = '<span class="card-poster">' + genreTagFor(m) + '<img src="' + esc(poster) + '" alt="' + esc(toTitleCase(title)) + ' poster" width="500" height="750" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=\'/icon-192.png\'">' + countPill(m) + "</span>";
  const h = (row ? "<h4>" : "<h3>") + esc(toTitleCase(title)) + (isErotic ? adultTagFor() : "") + (row ? "</h4>" : "</h3>");
  const href = watchPathFor(m, multiSet);
  const cls = row ? "row-card" : "card";

  if (m.coming_soon) {
    const meta = metaLineFor(m, '<span class="meta-red">Coming Soon</span>');
    return '<a class="' + cls + '" href="' + esc(href) + '">\n' +
      '<span class="' + (m.type === "series" ? "series-tag" : "part-tag") + ' soon">' + icon("clock", 12) + " COMING SOON</span>\n" +
      posterHtml + "\n" + h + "\n<p>" + meta + "</p>\n" + cardSubFor(m, dubberImgMap) + "\n</a>";
  }
  const meta = metaLineFor(m);
  return '<a class="' + cls + '" href="' + esc(href) + '">\n' +
    posterHtml + "\n" + h + "\n<p>" + meta + "</p>\n" + cardSubFor(m, dubberImgMap) + "\n</a>";
}

function gridFor(list, dubberImgMap, variant) {
  const cls = variant === "row" ? "row" : "grid";
  return '<div class="' + cls + '">' + (list || []).map(function (m) { return cardFor(m, dubberImgMap, variant); }).join("") + "</div>";
}

/* Interpreters strip for the home page (same classes as the client strip). */
function dubberStrip(dubbers, dubberImgMap, countMap) {
  return '<div class="dub-strip">' + (dubbers || []).map(function (d) {
    const name = String(d.name || "").trim();
    if (!name) return "";
    const img = dubberImgMap[String(name).toLowerCase()] || d.img || "";
    const n = countMap ? (countMap[name.toLowerCase()] || 0) : 0;
    return '<a class="dub-strip-item" href="/umusobanuzi/' + esc(slugify(name)) + '">' +
      dubAvatarFor(name, img) +
      "<b>" + esc(toTitleCase(name)) + "</b>" + (n ? "<small>" + n + (n === 1 ? " title" : " titles") + "</small>" : "") + "</a>";
  }).join("") + "</div>";
}

/* Top 10 ranked row: horizontal strip of 2:3 cards, each carrying a big
   outlined rank number over the poster's bottom-left corner. */
function rankRowFor(list, dubberImgMap) {
  return '<div class="row">' + (list || []).map(function (m, i) {
    return '<div class="rank-card"><span class="rank-num" aria-hidden="true">' + (i + 1) + "</span>" + cardFor(m, dubberImgMap, "row") + "</div>";
  }).join("") + "</div>";
}

module.exports = { cardFor, gridFor, dubberStrip, rankRowFor, watchPathFor, metaLineFor, filmIcon, genreTagFor };
