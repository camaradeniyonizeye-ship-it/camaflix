// Catalog audit engine (CommonJS — repo has no TypeScript). Runs BEFORE any
// source row is allowed near the Supabase `movies` table. One deterministic
// pass applies the five proofcheck rules the owner mandated for every fetcher
// feed (Oshakur, Daddy M, KinyaFilms, Agasobanuye Now):
//   1. Drop news / promo / clickbait rows (weekly roundups, "+ nizindi", ...).
//   2. Reclassify mislabeled series/episode rows that arrived as movies, and
//      parent every episode under one series row via
//      key = slugify(parentTitle) + "::" + slugify(canonicalDubber).
//   3. Standardize dubber spellings to the canonical Camaflix interpreter list
//      (sankra -> Sankara, skov -> Sikov, "rocky 500 frw" -> Rocky Kimomo...).
//   4. Fix title typos (Damsale -> Damsel, Madagascal -> Madagascar...) and
//      strip Kinyarwanda noise from display titles.
//   5. Tag Erotic 18+ rows (marker stripped from the title) and merge
//      split multi-part uploads (a/b/c/d) into one row with ordered parts.
// It is source-AGNOSTIC: feed it raw rows from any fetcher via the admin proxy
// (action=audit { rows }) or source docs via action=audit { source, docs } —
// docs from every fetcher (Daddy M, KinyaFilms, Agasobanuye Now/Live/Films,
// NCD TV, Oshakur) share the same shape and go through sourceDocsToRows().
"use strict";

// ---------------------------------------------------------------------------
// 1. News / promo / clickbait rejection
// ---------------------------------------------------------------------------
const DROP_PATTERNS = [
  /icyumweru\s*cya/i,                          // "icyumweru cya 214" weekly roundups
  /zaso?hotse/i,                               // "zasohotse week/icyumweru"
  /films?\s*\d+\s*zo\s*kureba/i,               // "films 10 zo kureba"
  /films?\s*\d+\s*warebana/i,
  /films?\s*\d+\s*za\s*action/i,
  /films?\s*\d+\s*za\s*week/i,
  /film\s*10\s*ureba/i,
  /film\s*zirenze/i,
  /reba\s*ubu\s*film/i,
  /oshakurfilms\s*yabaye\s*iki/i,
  /niba\s*ukunda\s*agasobanuye/i,
  /\+\s*nizindi/i,                             // "... Final + Nizindi" bundles
  /nizindi\s*(?:films|nyinshi|za)/i,
  /bamusabye\s*kurya\s*isazi/i,                // viral prank clip, not a movie
  /week\s*2\d\d/i,                             // week-214/221/227 sitemap slugs
  /-final-nizindi/i,
];

// ---------------------------------------------------------------------------
// 2. Canonical dubber list
// ---------------------------------------------------------------------------
const DUBBER_ALIASES = {
  "rocky": "Rocky Kimomo",
  "rocky kimomo": "Rocky Kimomo",
  "rocky 500 frw": "Rocky Kimomo",
  "rocky love story": "Rocky Kimomo",
  "rocky 500": "Rocky Kimomo",
  "junior": "Junior Giti",
  "junior giti": "Junior Giti",
  "junio giti": "Junior Giti",
  "junior free": "Junior Giti",
  "senior": "Senior Kwifarashi",
  "senior kwifarashi": "Senior Kwifarashi",
  "kwifarashi": "Senior Kwifarashi",
  "sankra": "Sankara",
  "sankra de premier": "Sankara",
  "sankra the premier": "Sankara",
  "sankara": "Sankara",
  "sankala": "Sankara",
  "gaheza": "Gaheza",
  "gaheza simba": "Gaheza",
  "gaheya": "Gaheza",
  "gaheya simba": "Gaheza",
  "skov": "Sikov",
  "sikov": "Sikov",
  "stepin": "Vj Steppin",
  "steppin": "Vj Steppin",
  "vj steppin": "Vj Steppin",
  "jeromy": "Mr. Jeromy",
  "mr jeromy": "Mr. Jeromy",
  "mr. jeromy": "Mr. Jeromy",
  "be great": "B the Great",
  "be the great": "B the Great",
  "b the great": "B the Great",
  "begreat": "B the Great",
  "yang": "Yanga",
  "yanga": "Yanga",
  "yanga hd": "Yanga",
  "dylan": "Dylan Kabaka",
  "dylan kabaka": "Dylan Kabaka",
  "savimbi": "Savimbi",
  "savimbi musa": "Savimbi",
  "kim": "Kim",
  "kim rwanda": "Kim",
  "master p": "Master P",
  "moses": "Moses",
  "genius": "Genius",
  "perfect": "Perfect",
  "didier": "Didier",
  "jovi": "Jovi",
  "habibu": "Habibu",
  "yakuza": "Yakuza",
  "nkuba": "Nkuba",
  "fey": "Fey",
  "pk": "PK",
  "pk the sound": "PK",
  "remy": "Remy",
  "hakim": "Hakim",
  "vj king": "Vj King",
  "vj king yanga": "Vj King",
};

// Tokens that look like a dubber but never are one — reject rather than
// inventing interpreter rows named "B", "500 Frw" or "Abakuru Gusa".
const DUBBER_INVALID = /^(?:b|c|d|master|kappo|free|500\s*frw|final|hd|saga|abakuru\s*gusa|agasobanuye.*|kinyarwanda.*)$/i;

// Slug fragments that carry a dubber even when the title/dubber field is empty.
const SLUG_DUBBER_TOKENS = [
  "rocky-kimomo", "junior-giti", "junio-giti", "senior-kwifarashi",
  "sankra-de-premier", "sankra-the-premier", "gaheza-simba", "gaheya-simba",
  "be-the-great", "vj-steppin", "mr-jeromy", "master-p", "dylan-kabaka",
  "savimbi-musa", "kim-rwanda", "vj-king",
  "rocky", "junior", "senior", "sankra", "sankala", "gaheza", "gaheya",
  "skov", "stepin", "steppin", "jeromy", "yanga", "yang", "dylan",
  "savimbi", "jovi", "fey", "yakuza", "nkuba", "pk", "remy", "hakim",
  "moses", "genius", "perfect", "didier", "habibu", "kim",
];

// ---------------------------------------------------------------------------
// 3. Title typo / canonical alias corrections (lookup via normKey)
// ---------------------------------------------------------------------------
const TITLE_CORRECTIONS = {
  "abraham linkon vampire hunter": "Abraham Lincoln: Vampire Hunter",
  "a jazzman s blues": "A Jazzman's Blues",
  "bon appetit your majesty": "Bon Appétit, Your Majesty",
  "bon app tit your majesty": "Bon Appétit, Your Majesty",
  "love don t cost a thing": "Love Don't Cost a Thing",
  "let s fight ghost bring it on ghost": "Bring It On, Ghost",
  "burning betray": "Burning Betrayal",
  "canary blacka": "Canary Black",
  "captain america brave": "Captain America: Brave New World",
  "couter strike": "Counter Strike",
  "damsale": "Damsel",
  "doctor stran": "Doctor Strange",
  "dominiqu": "Dominique",
  "eware boiuana": "Beware Boiúna",
  "eware boiuna": "Beware Boiúna",
  "goal dream beginn": "Goal! The Dream Begins",
  "immacule": "Immaculate",
  "journey to mystrey island": "Journey 2: The Mysterious Island",
  "kingdom planet apes": "Kingdom of the Planet of the Apes",
  "life in year urukundo": "Life in a Year",
  "light out": "Lights Out",
  "madagascal 1": "Madagascar",
  "madagascal 2 escape africa": "Madagascar: Escape 2 Africa",
  "madagascal 3": "Madagascar 3: Europe's Most Wanted",
  "no one live": "No One Lives",
  "operation valantine": "Operation Valentine",
  "private valantine": "Private Valentine: Blonde & Dangerous",
  "shaitana": "Shaitaan",
  "straw film ibabaje cyane": "Straw",
  "the old way way": "The Old Way",
  "the texas chain": "The Texas Chainsaw Massacre",
  "war on planet ape": "War for the Planet of the Apes",
  "xxx reteurn of xander cage": "xXx: Return of Xander Cage",
  "who wish me dead": "Those Who Wish Me Dead",
  "those wish me dead": "Those Who Wish Me Dead",
  "la casa": "La Casa de Papel",
  "nine bodie": "Nine Bodies",
  "fatal seductio": "Fatal Seduction",
  "fakeprofile": "Fake Profile",
  "house of davide": "House of David",
  "lady voye": "Lady Voyeur",
  "ashok": "Ashok Samrat",
  "ashok ep12": "Ashok Samrat",
  "unspeakable": "Unspeakable Sins",
  "avatar the last air bender": "Avatar: The Last Airbender",
  "river where moon rise": "River Where the Moon Rises",
  "seeker": "Legend of the Seeker",
  "sex life": "Sex/Life",
  "sisters feud": "The Sisters' Feud",
  "slave hunter": "The Slave Hunters",
  "strong woman bong soon": "Strong Girl Bong-soon",
  "viking valhalla": "Vikings: Valhalla",
  "master of house": "Master of the House",
  "master of the air": "Masters of the Air",
  "deceitful love inganno": "Deceitful Love",
  "fast and furious 5 fast five": "Fast Five",
  "fast and furious 7 furious 7": "Furious 7",
  "fast and furious 8 the fate of the furious": "The Fate of the Furious",
  "hobbs and shaw fast and furious 9": "Fast & Furious Presents: Hobbs & Shaw",
  "2 fast 2 furious fast and furious 2": "2 Fast 2 Furious",
};

// ---------------------------------------------------------------------------
// 4. Erotic 18+ tagging
// ---------------------------------------------------------------------------
const EROTIC_RE = /\+\s*18|18\s*\+|abakuru\s*gusa/i;
const EROTIC_TITLES = /^(?:addicted|threesome|maharot|salitan|sex\/life|fatal seduction|lady voyeur)\b/i;

// Title-case words that must keep their casing/acronym form.
const ACRONYMS = /^(?:ii|iii|iv|vi|vii|viii|ix|xi|xii|bc|ad|f1|f9|g20|pk|hd|xxx|xx|uspc|jjk|cg)$/i;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function slugify(str) {
  return String(str || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Diacritic-free, punctuation-free lowercase lookup key ("a Jazzman'S Blues" ->
// "a jazzman s blues").
function normKey(str) {
  return String(str || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Strip Oshakur page-title noise: "ROCKY Agasobanuye mu Kinyarwanda" -> "ROCKY",
// "Dylan Agasobanuye mu kinyarwanda dylan" -> "Dylan".
function stripAgasobanuyeNoise(str) {
  return String(str || "")
    .replace(/agasobanuye[\s\S]*$/i, "")
    .replace(/mu\s*m?kinyarwanda[\s\S]*$/i, "")
    .replace(/[\s.\-–—:|]+$/, "")
    .trim();
}

// Strip a trailing ". Dubber" / " - Dubber" tail when the tail itself resolves
// to a known alias ("the Young Master . Yanga" -> title "the Young Master",
// dubber candidate "Yanga").
function stripDubberSuffix(title) {
  let out = String(title || "");
  const m = out.match(/(?:[.\-–—|]\s*)([A-Za-z0-9 .'&]+)$/);
  if (m && m[1]) {
    const tail = stripAgasobanuyeNoise(m[1]).toLowerCase();
    if (tail && DUBBER_ALIASES[tail]) out = out.slice(0, m.index).trim();
  }
  return out;
}

// Resolve the canonical dubber from every place Oshakur hides it: the page
// dubber field, parentheticals in the title ("(Skov)"), trailing dash tails
// ("BEAST - SANKRA THE PREMIER"), and slug fragments ("jawan-rocky-500-frw").
function resolveDubber(rawDubber, rawTitle, slug) {
  const candidates = [];
  const push = (v) => {
    if (!v) return;
    const s = stripAgasobanuyeNoise(String(v));
    if (!s || DUBBER_INVALID.test(s)) return;
    if (/^(?:19|20)\d{2}$/.test(s)) return; // release year, never a dubber
    if (candidates.indexOf(s) === -1) candidates.push(s);
  };

  push(rawDubber);

  const title = String(rawTitle || "");
  const parens = title.match(/\(([^)]+)\)/g) || [];
  for (const p of parens) push(p.replace(/[()]/g, ""));

  const dash = title.split(/\s+[-–—]\s+/);
  if (dash.length > 1) push(dash[dash.length - 1]);

  if (/\b(?:skov|stepin|steppin)\b/i.test(title)) push(RegExp.lastMatch);
  if (/(?:^|-)(?:yanga|yang)(?:-|$)/i.test(String(slug || ""))) push("Yanga");

  const slugLower = String(slug || "").toLowerCase();
  for (const token of SLUG_DUBBER_TOKENS) {
    if (new RegExp("(?:^|-)" + token + "(?:-|$)").test(slugLower)) {
      push(token.replace(/-/g, " "));
      break;
    }
  }

  for (const c of candidates) {
    const alias = DUBBER_ALIASES[normKey(c)];
    if (alias) return alias;
  }
  // Last resort: an untouched candidate that is not obviously junk.
  for (const c of candidates) {
    if (c.length >= 3 && /^[A-Za-z0-9 .''&]+$/.test(c)) return c;
  }
  return null;
}

// Remove parentheticals that carry no display meaning: dubber aliases
// "(Skov)", "(Sankra)", junk "(Abakuru Gusa)", noise "(Agasobanuye ...)" —
// keeping meaningful ones like a release year "(2024)".
function stripJunkParentheticals(t) {
  return String(t || "").replace(/\(([^)]*)\)/g, (whole, inner) => {
    const key = normKey(inner);
    if (!key) return " ";
    if (/^(?:19|20)\d{2}$/.test(key)) return whole; // keep the year
    if (DUBBER_ALIASES[key]) return " ";
    if (/(?:agasobanuye|kinyarwanda|abakuru\s*gusa|free|500\s*frw|love\s*story|hd)/i.test(key)) return " ";
    return whole;
  });
}

// Remove Kinyarwanda noise / markers from a display title, apply the typo map,
// and return a clean title-cased string.
function cleanDisplayTitle(raw) {
  let t = stripJunkParentheticals(String(raw || ""))
    .replace(/⚠️[\s\S]*$/g, "")
    .replace(/\+\s*18|18\s*\+/gi, "")
    .replace(/\b(?:agasobanuye[\s\S]*$|mu\s*m?kinyarwanda[\s\S]*$)\b/gi, "")
    .replace(/\b(?:hd|abakuru\s*gusa)\b/gi, "")
    .replace(/\s+/g, " ")
    .replace(/\(\s*\)/g, "")
    .replace(/\s+([),;:])/g, "$1")
    .replace(/[(]\s+/g, "(")
    .replace(/[\s.\-–—:|]+$/, "")
    .trim();

  const key = normKey(t);
  if (TITLE_CORRECTIONS[key]) return TITLE_CORRECTIONS[key];

  return t.split(" ").map((w) => {
    if (ACRONYMS.test(w)) return w.toUpperCase();
    if (/^xXx$/i.test(w)) return "xXx";
    return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  }).join(" ");
}

// Detect episode / season markers: "S01EP05", "Continental 2A", "EP8",
// "E5B", "Homeland S2EP12 FINAL", "Beauty in Black Season 3", "the Cage Ep4 FINAL".
// Returns null when the title is a plain movie title.
function parseEpisodeMarker(title, slug) {
  const hay = String(title || "") + " " + String(slug || "");
  if (!/\b(?:s\d{1,2}\s*)?(?:ep|e|episode)\s*\d{1,3}[a-d]?\b/i.test(title) &&
      !/\bseason\s*\d+\b/i.test(title) &&
      !/\bs\d{1,2}\s*ep/i.test(title) &&
      !/\bcontinental\s+\d/i.test(title)) return null;

  // "S1EP5" / "S01 EP05" / "S2 E10 FINAL" / "EP8" / "E5B" / "EP16B Final" /
  // "EP8 FINAL b" (final flag BEFORE the part letter — an owner-confirmed
  // merge case: Avatar's EP8 FINAL + EP8 FINAL b are parts 1+2 of episode 8).
  let m = title.match(/\bs(?:eason)?\s*(\d{1,2})\s*[-. ]*\s*(?:ep(?:isode)?|e)\s*(\d{1,3})\s*(?:(final)\s*)?([a-d])?\b/i);
  if (m) {
    return {
      season: parseInt(m[1], 10),
      episode: parseInt(m[2], 10),
      part: m[4] ? m[4].toUpperCase() : null,
      isFinal: !!m[3],
      rest: (title.slice(0, m.index) + " " + title.slice(m.index + m[0].length)).trim(),
    };
  }
  // Bare "EP7" / "Episode 12" / "E5B" / "E3" / "Ep12 Final b" without a season
  m = title.match(/\b(?:ep(?:isode)?)\s*(\d{1,3})\s*(?:(final)\s*)?([a-d])?\b/i)
    || title.match(/\bE\s*(\d{1,3})\s*(?:(final)\s*)?([a-d])?\b/i);
  if (m) {
    return {
      season: null,
      episode: parseInt(m[1], 10),
      part: m[3] ? m[3].toUpperCase() : null,
      isFinal: !!m[2],
      rest: (title.slice(0, m.index) + " " + title.slice(m.index + m[0].length)).trim(),
    };
  }
  // "Continental 2A" / "Continental 3 Final" (The Continental numbering) —
  // keep the leading article in rest so the parent is "The Continental".
  m = title.match(/\bcontinental\s+(\d{1,3})\s*(?:(final)\s*)?([a-d])?\b/i);
  if (m) {
    return {
      season: null,
      episode: parseInt(m[1], 10),
      part: m[3] ? m[3].toUpperCase() : null,
      isFinal: !!m[2],
      rest: title.replace(/\bcontinental\s+\d{1,3}\s*[a-d]?\s*(final)?\b/i, "Continental").replace(/\s+/g, " ").trim(),
    };
  }
  // Season-only: "Beauty in Black Season 3", "BERLIN Season 1", "Squid Game S3"
  m = title.match(/\bseason\s*(\d{1,2})\b/i) || title.match(/\bS\s*(\d{1,2})\s*(?:final)?\s*$/i);
  if (m) {
    return {
      season: parseInt(m[1], 10),
      episode: null,
      part: null,
      isFinal: false,
      rest: title.slice(0, m.index).trim(),
      seasonOnly: true,
    };
  }
  return null;
}

// Detect movie split-part markers: trailing " a/b/c/d" ("Godzilla x Kong c",
// "YODHA PART b") or "Part B" before an optional "Final".
function parsePartMarker(title) {
  let t = String(title || "");
  let m = t.match(/\bpart\s*([a-d1-4])\b(?=\s*(?:final)?\s*$)/i);
  if (!m) m = t.match(/\s+([a-d])\s*(?:final)?\s*$/i);
  if (!m) return { title: t, partIndex: 1 };
  const tok = m[1].toLowerCase();
  const idx = tok >= "1" && tok <= "4" ? parseInt(tok, 10) : (tok.charCodeAt(0) - 96);
  if (idx < 1 || idx > 4) return { title: t, partIndex: 1 };
  return {
    title: (t.slice(0, m.index) + " " + t.slice(m.index + m[0].length)).replace(/\s+/g, " ").trim(),
    partIndex: idx,
  };
}

function isErotic(rawTitle, cleanTitle, slug) {
  const hay = String(rawTitle || "") + " " + String(cleanTitle || "") + " " + String(slug || "");
  return EROTIC_RE.test(hay) || EROTIC_TITLES.test(normKey(cleanTitle));
}

// ---------------------------------------------------------------------------
// Main audit pass
// ---------------------------------------------------------------------------
// rows: [{ rawTitle|title, year, genre, dubber, slug, section ("movie"|"series"), videoUrl }]
function auditCatalogRows(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const dropped = [];
  const movieGroups = new Map();
  const seriesGroups = new Map();
  let reclassifiedToSeries = 0;

  for (const row of list) {
    const rawTitle = String(row.rawTitle || row.title || "").trim();
    const slug = String(row.slug || "").trim();
    const section = String(row.section || row.kind || "movie").toLowerCase();

    // Rule 1 — news / promo rejection (title, slug and explicit flag).
    const flaggedNews = String(row.flag || row.news || "").match(/news/i);
    const dropHit = DROP_PATTERNS.find((rx) => rx.test(rawTitle) || rx.test(slug));
    if (flaggedNews || dropHit) {
      dropped.push({ row, reason: flaggedNews ? "flagged news" : "news/promo: " + String(dropHit) });
      continue;
    }

    const dubber = resolveDubber(row.dubber != null ? row.dubber : row.dubberPage, rawTitle, slug);

    // Rule 2 — episode / season detection (including rows mislabeled as movies).
    const ep = parseEpisodeMarker(rawTitle, slug);
    const looksSeries = section === "series" || !!ep || /^death note$/i.test(normKey(rawTitle));
    if (looksSeries) {
      if (section !== "series") reclassifiedToSeries++;
      let season = 1, episode = null, part = null, isFinal = /\bfinal\b/i.test(rawTitle) || /\bfinal\b/i.test(slug);
      let parentRaw = stripDubberSuffix(rawTitle);
      if (ep) {
        season = ep.season || 1;
        episode = ep.episode;
        part = ep.part;
        isFinal = isFinal || ep.isFinal;
        parentRaw = stripDubberSuffix(ep.rest || parentRaw);
      }
      const parentTitle = cleanDisplayTitle(parentRaw) || "Untitled Series";
      const erotic = isErotic(rawTitle, parentTitle, slug);
      const genre = erotic ? "EROTIC" : String(row.genre || "SERIES").toUpperCase();
      const key = slugify(parentTitle) + "::" + slugify(dubber || "unknown");
      if (!seriesGroups.has(key)) {
        seriesGroups.set(key, {
          parentTitle: parentTitle,
          canonicalSlug: slugify(dubber ? parentTitle + " " + dubber : parentTitle),
          genre: genre,
          dubber: dubber,
          year: row.year ? Number(row.year) || null : null,
          sources: row.source ? [row.source] : [],
          episodes: [],
          auditNotes: [],
        });
      }
      const parent = seriesGroups.get(key);
      if (erotic) parent.genre = "EROTIC";
      if (row.source && parent.sources.indexOf(row.source) === -1) parent.sources.push(row.source); // mirror source
      const dup = parent.episodes.some((e) => e.season === season && e.episode === episode && (e.part || "") === (part || ""));
      if (dup) {
        parent.auditNotes.push("Skipped duplicate S" + season + "E" + episode + (part || "") + " (" + slug + ")");
        continue;
      }
      parent.episodes.push({
        season: season,
        episode: episode,
        part: part,
        isFinal: isFinal,
        sourceSlug: slug,
        rawTitle: rawTitle,
        source: row.source || null,
        videoUrl: row.videoUrl || null,
      });
      continue;
    }

    // Rule 5 — movie split-part merging. Junk parentheticals come off FIRST
    // so a trailing part letter glued behind one ("Maharot (Abakuru Gusa) b")
    // is still seen by the part parser.
    const stripped = stripDubberSuffix(stripJunkParentheticals(rawTitle));
    const pm = parsePartMarker(stripped);
    const title = cleanDisplayTitle(pm.title) || "Untitled Movie";
    const erotic = isErotic(rawTitle, title, slug);
    const genre = erotic ? "EROTIC" : String(row.genre || "ACTION").toUpperCase();
    const yearNum = row.year && !isNaN(Number(row.year)) ? Number(row.year) : null;
    const key = slugify(title) + "::" + slugify(dubber || "unknown");
    if (!movieGroups.has(key)) {
      movieGroups.set(key, {
        title: title,
        canonicalSlug: slugify(dubber ? title + " " + dubber : title),
        year: yearNum,
        genre: genre,
        dubber: dubber,
        sources: row.source ? [row.source] : [],
        parts: [],
        auditNotes: [],
      });
    }
    const movie = movieGroups.get(key);
    if (yearNum && !movie.year) movie.year = yearNum;
    if (erotic) movie.genre = "EROTIC";
    if (row.source && movie.sources.indexOf(row.source) === -1) movie.sources.push(row.source); // mirror source
    const dupPart = movie.parts.some((p) => p.partIndex === pm.partIndex);
    if (dupPart) {
      movie.auditNotes.push("Merged duplicate part " + pm.partIndex + " (" + slug + ")");
      continue;
    }
    movie.parts.push({
      partLabel: "Part " + pm.partIndex,
      partIndex: pm.partIndex,
      sourceSlug: slug,
      source: row.source || null,
      videoUrl: row.videoUrl || null,
    });
  }

  const movies = Array.from(movieGroups.values()).map((m) => {
    m.parts.sort((a, b) => a.partIndex - b.partIndex);
    return m;
  }).sort((a, b) => a.title.localeCompare(b.title));

  const series = Array.from(seriesGroups.values()).map((s) => {
    s.episodes.sort((a, b) => (a.season - b.season) || ((a.episode || 0) - (b.episode || 0)) || String(a.part || "").localeCompare(String(b.part || "")));
    return s;
  }).sort((a, b) => a.parentTitle.localeCompare(b.parentTitle));

  return {
    summary: {
      input: list.length,
      dropped: dropped.length,
      movies: movies.length,
      movieParts: movies.reduce((n, m) => n + m.parts.length, 0),
      series: series.length,
      episodes: series.reduce((n, s) => n + s.episodes.length, 0),
      reclassifiedToSeries: reclassifiedToSeries,
      // Cross-source mirrors: same canonical (title + dubber) carried by more
      // than one source. Rows are fed in priority order, so sources[0] is the
      // PRIMARY host and the rest are backup mirrors for import.
      crossSourceTitles: movies.filter((m) => (m.sources || []).length > 1).length
        + series.filter((s) => (s.sources || []).length > 1).length,
    },
    dropped: dropped,
    movies: movies,
    series: series,
  };
}

// ---------------------------------------------------------------------------
// Source doc -> audit row normalization (works for EVERY fetcher)
// ---------------------------------------------------------------------------
// Every source parser in lib/api/admin.js emits docs shaped like
// { slug, title, dubber, category, type: "Movie"|"Season", year, parts,
//   episodes, poster, description }. Map one into the generic row the audit
//   pass consumes, keeping the source tag so the report names its origin.
function sourceDocToRow(source, doc) {
  const d = doc || {};
  const type = String(d.type || "").toLowerCase();
  const hasEpisodes = Array.isArray(d.episodes) && d.episodes.length > 0;
  const firstPart = (Array.isArray(d.parts) && d.parts[0]) || {};
  const episodeMarker = parseEpisodeMarker(String(d.title || ""), String(d.slug || ""));
  const section = (type === "season" || type === "series" || type === "tvepisode" || hasEpisodes || episodeMarker)
    ? "series" : "movie";
  return {
    source: String(source || "manual"),
    rawTitle: String(d.title || "").trim(),
    year: d.year || null,
    genre: String(d.category || "").trim(),
    dubber: String(d.dubber || "").trim() || null,
    slug: String(d.slug || "").trim(),
    section: section,
    videoUrl: firstPart.streamingLink || firstPart.downloadLink || firstPart.watchUrl || firstPart.downloadUrl || null,
  };
}

// Normalize a whole batch of docs from one source (or mixed rows) into rows.
function sourceDocsToRows(source, docs) {
  return (Array.isArray(docs) ? docs : []).map((d) => sourceDocToRow(source, d));
}

// ---------------------------------------------------------------------------
// Liveness fallback (proof_links integration)
// ---------------------------------------------------------------------------
// Every audited row that carries a video link gets a {title, url} pair here so
// the Owner Portal can run them through the server-side proof_links checker
// (max 8 per call there, so the portal batches). Rows without a link are
// skipped - they are verified downstream at import time instead.
function proofItemsFromReport(report, limit) {
  const cap = limit || 200;
  const items = [];
  const push = (title, url, ref) => {
    if (!url || items.length >= cap) return;
    items.push({ title: title, url: url, ref: ref });
  };
  for (const m of report.movies || []) {
    for (const p of m.parts || []) push(m.title, p.videoUrl, { kind: "movie", key: m.canonicalSlug, partIndex: p.partIndex });
  }
  for (const s of report.series || []) {
    for (const e of s.episodes || []) push(s.parentTitle + " S" + e.season + "E" + e.episode, e.videoUrl, { kind: "series", key: s.canonicalSlug, season: e.season, episode: e.episode, part: e.part });
  }
  report.proofItems = items; // kept on the report so applyLivenessVerdicts
  return items;              // can map verdicts back on its own
}

// Apply proof_links verdicts (same order as proofItemsFromReport) AFTER an
// audit pass: dead or mismatch links FALL BACK TO DELETION - the row is
// pulled out of movies/series into report.deadLinks so a dead source can
// never reach (or stay in) the DB. "unknown" never blocks (bot walls are
// not proof of death); the weekly linkscan re-checks it afterwards.
function applyLivenessVerdicts(report, results) {
  const list = Array.isArray(results) ? results : [];
  const dead = [];
  const isBad = (v) => v === "dead" || v === "mismatch";

  // Rebuild a verdict lookup by ref + url so portal results map back exactly.
  const byRef = new Map();
  (report.proofItems || []).forEach((it, i) => {
    if (!it.ref) return;
    byRef.set(JSON.stringify(it.ref), list[i]);
  });

  const dropFrom = (arr, refOf, describe) => {
    const kept = [];
    for (const entry of arr || []) {
      const ref = refOf(entry);
      const verdictEntry = ref ? byRef.get(JSON.stringify(ref)) : null;
      if (verdictEntry && isBad(verdictEntry.verdict)) {
        dead.push({ describe: describe(entry), verdict: verdictEntry.verdict, url: verdictEntry.url || "", file: verdictEntry.file || "" });
      } else {
        kept.push(entry);
      }
    }
    return kept;
  };

  for (const m of report.movies || []) {
    m.parts = dropFrom(m.parts, (p) => ({ kind: "movie", key: m.canonicalSlug, partIndex: p.partIndex }),
      (p) => m.title + " " + p.partLabel);
  }
  for (const s of report.series || []) {
    s.episodes = dropFrom(s.episodes, (e) => ({ kind: "series", key: s.canonicalSlug, season: e.season, episode: e.episode, part: e.part }),
      (e) => s.parentTitle + " S" + e.season + "E" + e.episode + (e.part || ""));
  }

  // Rows that lost every link fall back to deletion entirely.
  const emptyMovies = (report.movies || []).filter((m) => !(m.parts || []).length);
  const emptySeries = (report.series || []).filter((s) => !(s.episodes || []).length);
  for (const m of emptyMovies) dead.push({ describe: m.title + " (all parts dead)", verdict: "dead", url: "" });
  for (const s of emptySeries) dead.push({ describe: s.parentTitle + " (all episodes dead)", verdict: "dead", url: "" });
  report.movies = (report.movies || []).filter((m) => (m.parts || []).length);
  report.series = (report.series || []).filter((s) => (s.episodes || []).length);

  report.deadLinks = dead;
  report.summary.deadLinkDrops = dead.length;
  report.summary.movies = report.movies.length;
  report.summary.series = report.series.length;
  report.summary.movieParts = report.movies.reduce((n, m) => n + m.parts.length, 0);
  report.summary.episodes = report.series.reduce((n, s) => n + s.episodes.length, 0);
  return report;
}

module.exports = {
  auditCatalogRows: auditCatalogRows,
  sourceDocsToRows: sourceDocsToRows,
  sourceDocToRow: sourceDocToRow,
  proofItemsFromReport: proofItemsFromReport,
  applyLivenessVerdicts: applyLivenessVerdicts,
  slugify: slugify,
  normKey: normKey,
  resolveDubber: resolveDubber,
  cleanDisplayTitle: cleanDisplayTitle,
  parseEpisodeMarker: parseEpisodeMarker,
  parsePartMarker: parsePartMarker,
  DROP_PATTERNS: DROP_PATTERNS,
  DUBBER_ALIASES: DUBBER_ALIASES,
  TITLE_CORRECTIONS: TITLE_CORRECTIONS,
};
