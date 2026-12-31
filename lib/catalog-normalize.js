function text(value) {
  return value == null ? "" : String(value).trim();
}

function normKey(value) {
  return text(value).toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

function lowerMap(row) {
  const map = {};
  Object.keys(row || {}).forEach(function (key) { map[key.toLowerCase()] = row[key]; });
  return map;
}

function firstText(row, keys, lower) {
  if (!row) return "";
  for (let i = 0; i < keys.length; i += 1) {
    const value = text(row[keys[i]]);
    if (value) return value;
  }
  const map = lower || lowerMap(row);
  for (let i = 0; i < keys.length; i += 1) {
    const value = text(map[keys[i].toLowerCase()]);
    if (value) return value;
  }
  return "";
}

function partNumber(value, fallback) {
  if (typeof value === "number" && isFinite(value) && value > 0) return value;
  const raw = text(value);
  if (/^\d+$/.test(raw)) return parseInt(raw, 10) > 0 ? parseInt(raw, 10) : null;
  if (/^[a-z]$/i.test(raw)) return raw.toUpperCase().charCodeAt(0) - 64;
  return fallback || null;
}

function episodePart(episode, fallback) {
  if (!episode) return fallback || 1;
  const raw = episode.part != null ? episode.part :
    (episode.part_number != null ? episode.part_number :
      (episode.partNumber != null ? episode.partNumber :
        (episode.episode != null ? episode.episode : episode.num)));
  return partNumber(raw, partNumber(episode.partNumber, fallback || 1));
}

function episodeSeason(episode) {
  const value = parseInt(episode && episode.season, 10);
  return value > 0 ? value : 1;
}

function compareEpisodes(a, b) {
  return episodeSeason(a) - episodeSeason(b) || episodePart(a, 0) - episodePart(b, 0);
}

function normalizeEpisode(episode, index) {
  if (!episode || typeof episode !== "object") return episode;
  const out = Object.assign({}, episode);
  const lower = lowerMap(episode);
  const url = firstText(episode, ["url", "watchUrl", "watchurl", "video_url", "videoUrl", "streamingLink", "streaming_link", "stream_url", "embed_url", "embedUrl"], lower);
  const download = firstText(episode, ["dl", "downloadUrl", "downloadurl", "download_url", "downloadLink", "download_link", "downloadOverride", "downloadoverride", "mirror_url", "mirrorUrl"], lower) || url;
  if (url) {
    out.url = url;
    if (!out.watchUrl) out.watchUrl = url;
  }
  if (download) {
    out.dl = download;
    if (!out.downloadUrl) out.downloadUrl = download;
    if (!out.downloadLink) out.downloadLink = download;
  }
  const explicitPart = episode.part != null ? episode.part :
    (episode.part_number != null ? episode.part_number : episode.partNumber);
  if (explicitPart != null) {
    const numericPart = partNumber(explicitPart, index + 1);
    if (numericPart != null) out.partNumber = numericPart;
    if (typeof explicitPart === "number" || /^\d+$/.test(text(explicitPart))) out.part = numericPart;
  }
  return out;
}

function normalizeRow(row) {
  if (!row || typeof row !== "object") return row;
  const out = Object.assign({}, row);
  const lower = lowerMap(row);
  const watch = firstText(row, ["watchUrl", "watchurl", "video_url", "videoUrl", "streamingLink", "streaming_link", "stream_url", "embed_url", "embedUrl"], lower);
  const download = firstText(row, ["downloadUrl", "downloadurl", "download_url", "downloadLink", "download_link", "dl"], lower);
  const override = firstText(row, ["downloadOverride", "downloadoverride", "mirror_url", "mirrorUrl", "server2_url", "server2Url"], lower);
  const telegram = firstText(row, ["telegramUrl", "telegramurl", "telegram_url"], lower);
  if (watch) out.watchUrl = watch;
  if (download || override) out.downloadUrl = download || override;
  if (override) out.downloadOverride = override;
  if (telegram) out.telegramUrl = telegram;
  const parent = firstText(row, ["parent_id", "parentId", "parentid"], lower);
  if (parent) {
    out.parent_id = parent;
    out.parentId = parent;
  }
  const rawPart = firstText(row, ["part_number", "partNumber", "part"], lower);
  if (rawPart) {
    const numeric = partNumber(rawPart, null);
    if (numeric != null) out.part_number = numeric;
  }
  if (Array.isArray(row.episodes)) {
    out.episodes = row.episodes.map(normalizeEpisode).sort(compareEpisodes);
    const first = out.episodes[0];
    if (first && !out.watchUrl) out.watchUrl = firstText(first, ["url", "watchUrl", "watchurl", "video_url", "videoUrl", "streamingLink", "streaming_link", "stream_url", "embed_url"], lowerMap(first));
    if (first && !out.downloadUrl) out.downloadUrl = firstText(first, ["dl", "downloadUrl", "download_url", "downloadLink", "mirror_url"], lowerMap(first)) || out.watchUrl;
  }
  if (!out.watchUrl && out.downloadUrl) out.watchUrl = out.downloadUrl;
  return out;
}

function normalizeRows(rows) {
  return Array.isArray(rows) ? rows.map(normalizeRow) : rows;
}

const INFIX_PART_RE = /^(.*?)(?:\s*[-:–—]\s*|\s+)(?:season\s*0*(\d{1,2})|s0*(\d{1,2}))(?:\s*[-:–—]\s*|\s+)[\(\[]?(?:pt\.?|part)\s*0*(\d{1,2})[\)\]]?\s*$/i;
const TRAILING_PART_RE = /^(.*?)(?:\s*[-:–—]\s*|\s+)[\(\[]?(?:pt\.?|part)\s*0*(\d{1,2})[\)\]]?\s*$/i;
const TRAILING_LETTER_RE = /^(.*?\d)\s*([a-d])$/i;
const TRAILING_LETTER_PART_RE = /^(.*?)(?:\s*[-:–—]\s*|\s+)(?:part\s*)?([a-d])$/i;
const SEASON_ONLY_RE = /^(.*?)(?:\s*[-:–—]\s*|\s+)(?:season\s*0*(\d{1,2})|s0*(\d{1,2}))\s*$/i;
const SEASON_IN_BASE_RE = /(?:^|\s|[-:–—])(?:season\s*0*(\d{1,2})|s0*(\d{1,2}))(?=\s|[-:–—]|$)/i;
const NUMERIC_EPISODE_RE = /^(.*?)(?:\s*[-:–—]\s*|\s+)(\d{1,2})$/;

function seasonInBase(base) {
  const match = text(base).match(SEASON_IN_BASE_RE);
  return match ? parseInt(match[1] || match[2], 10) : null;
}

function stripSeasonSuffix(base) {
  return text(base).replace(/\s*[-:–—]?\s*(?:season\s*0*\d{1,2}|s0*\d{1,2})\s*$/i, "").replace(/[\s\-:–—]+$/, "").trim();
}

function usableBase(base) {
  const value = text(base);
  if (!value || !/[a-z]/i.test(value)) return false;
  if (/^(?:the|a|an|plan|super)$/i.test(value)) return false;
  return true;
}

function parseTitle(rawTitle, type) {
  const title = text(rawTitle).replace(/\s+/g, " ");
  const kind = String(type || "").toLowerCase() === "series" ? "series" : "movie";
  let match = title.match(INFIX_PART_RE);
  if (match && usableBase(match[1])) {
    return { base: match[1].trim(), season: parseInt(match[2] || match[3], 10), part: parseInt(match[4], 10), matched: true, explicitPart: true };
  }
  match = title.match(TRAILING_PART_RE);
  if (match && usableBase(match[1])) {
    const base = match[1].trim();
    return { base: stripSeasonSuffix(base), season: seasonInBase(base), part: parseInt(match[2], 10), matched: true, explicitPart: true };
  }
  match = title.match(TRAILING_LETTER_RE);
  if (match && usableBase(match[1])) {
    const base = match[1].trim();
    return { base: stripSeasonSuffix(base), season: seasonInBase(base), part: match[2].toUpperCase().charCodeAt(0) - 64, matched: true, explicitPart: false, ambiguousLetter: true, numberedBase: /\d+$/.test(base) };
  }
  match = title.match(TRAILING_LETTER_PART_RE);
  if (match && usableBase(match[1])) {
    const base = match[1].trim();
    const explicit = /\bpart\s*[a-d]$/i.test(title);
    return { base: stripSeasonSuffix(base), season: seasonInBase(base), part: match[2].toUpperCase().charCodeAt(0) - 64, matched: true, explicitPart: explicit, ambiguousLetter: !explicit, numberedBase: /\d+$/.test(base) };
  }
  match = title.match(SEASON_ONLY_RE);
  if (match && usableBase(match[1]) && (kind === "series" || /season|s\d/i.test(match[0]))) {
    return { base: match[1].trim(), season: parseInt(match[2] || match[3], 10), part: null, matched: true, seasonOnly: true };
  }
  return { base: title, season: null, part: null, matched: false };
}

function rowKind(row) {
  return String(row && row.type || "").toLowerCase() === "series" ? "series" : "movie";
}

function rowDubber(row) {
  return normKey(row && (row.dubber || row.interpreter));
}

function hasNumberedReleaseFamily(rows, base, kind) {
  const baseKey = normKey(base);
  if (!baseKey) return false;
  return (rows || []).some(function (row) {
    if (rowKind(row) !== kind) return false;
    const titleKey = normKey(row && row.title);
    if (!titleKey || titleKey.indexOf(baseKey + " ") !== 0) return false;
    return /^\d+$/.test(titleKey.slice(baseKey.length).trim());
  });
}

function isBlankParentShell(row) {
  return Boolean(row && !rowDubber(row) &&
    (!Array.isArray(row.episodes) || row.episodes.length === 0) &&
    !rowLink(row, ["watchUrl", "video_url", "downloadUrl", "download_url", "downloadOverride", "mirror_url"]));
}

function parentIdOf(row) {
  return firstText(row, ["parent_id", "parentId", "parentid"]);
}

function rowLink(row, keys) {
  return firstText(row, keys);
}

function episodeFromRow(row, parsed, index) {
  const parsedPart = parsed && parsed.part != null ? parsed.part : null;
  const part = parsedPart || partNumber(row.part_number || row.partNumber || row.part || row.episode || row.num, index + 1);
  const season = parsed && parsed.part != null && parsed.season != null ? parsed.season : (parseInt(row.season, 10) || 1);
  const url = rowLink(row, ["watchUrl", "watchurl", "video_url", "videoUrl", "streamingLink", "streaming_link", "stream_url", "embed_url", "url"]);
  const download = rowLink(row, ["downloadUrl", "downloadurl", "download_url", "downloadLink", "dl", "downloadOverride", "downloadoverride", "mirror_url"]) || url;
  const override = rowLink(row, ["downloadOverride", "mirror_url", "mirrorUrl", "server2_url", "server2Url"]);
  return {
    part: part,
    partNumber: part,
    num: part,
    episode: part,
    season: season,
    title: row.title || "Part " + part,
    url: url,
    watchUrl: url,
    dl: download,
    downloadUrl: download,
    downloadLink: download,
    downloadOverride: override,
    mirror_url: override,
    server2Url: rowLink(row, ["server2Url", "server2_url"]),
    telegramUrl: rowLink(row, ["telegramUrl", "telegram_url"])
  };
}

function addEpisode(list, episode, kind) {
  const part = episodePart(episode, list.length + 1);
  const season = kind === "series" ? episodeSeason(episode) : 1;
  const key = season + ":" + part;
  const existingIndex = list.findIndex(function (item) {
    return (kind === "series" ? episodeSeason(item) : 1) + ":" + episodePart(item, 0) === key;
  });
  if (existingIndex < 0) {
    list.push(episode);
    return;
  }
  const existing = list[existingIndex];
  ["url", "watchUrl", "watchurl", "video_url", "videoUrl", "streamingLink", "streaming_link", "stream_url", "dl", "downloadUrl", "downloadLink", "downloadOverride", "mirror_url", "server2Url", "telegramUrl"].forEach(function (keyName) {
    if (!existing[keyName] && episode[keyName]) existing[keyName] = episode[keyName];
  });
  if (!existing.url && episode.url) existing.url = episode.url;
  if (!existing.dl && episode.dl) existing.dl = episode.dl;
}

function mergeGroup(parent, members, info) {
  const kind = info.kind || rowKind(parent);
  const out = Object.assign({}, parent);
  const parentHadEpisodes = Array.isArray(parent.episodes) && parent.episodes.length > 0;
  let episodes = Array.isArray(parent.episodes) ? parent.episodes.map(normalizeEpisode) : [];
  if (!episodes.length && info.numericParts) {
    const parentParsed = parseTitle(parent.title, parent.type);
    if (parentParsed.part != null) addEpisode(episodes, episodeFromRow(parent, parentParsed, 0), kind);
  }
  (members || []).forEach(function (member, memberIndex) {
    const parsed = parseTitle(member.title, member.type);
    const sourceEpisodes = Array.isArray(member.episodes) && member.episodes.length ? member.episodes : [episodeFromRow(member, parsed, memberIndex)];
    sourceEpisodes.forEach(function (source, index) {
      const episode = normalizeEpisode(source, index);
      if (info.numericParts && parsed.part != null) {
        const part = parsed.part + index;
        episode.part = part;
        episode.partNumber = part;
        if (episode.num == null) episode.num = part;
        if (episode.episode == null) episode.episode = part;
        if (kind !== "series") episode.title = "Part " + part;
      }
      if (!episode.url && !episode.watchUrl) {
        const url = rowLink(member, ["watchUrl", "watchurl", "video_url", "videoUrl", "streamingLink", "streaming_link", "stream_url", "embed_url"]);
        if (url) {
          episode.url = url;
          episode.watchUrl = url;
        }
      }
      if (!episode.dl && !episode.downloadUrl) {
        const download = rowLink(member, ["downloadUrl", "downloadurl", "download_url", "downloadLink", "downloadOverride", "downloadoverride", "mirror_url"]);
        if (download) {
          episode.dl = download;
          episode.downloadUrl = download;
        }
      }
      if (!episode.downloadOverride && !episode.mirror_url) {
        const override = rowLink(member, ["downloadOverride", "mirror_url", "mirrorUrl", "server2_url", "server2Url"]);
        if (override) {
          episode.downloadOverride = override;
          episode.mirror_url = override;
        }
      }
      if (!episode.telegramUrl) {
        const telegram = rowLink(member, ["telegramUrl", "telegram_url"]);
        if (telegram) episode.telegramUrl = telegram;
      }
      addEpisode(episodes, episode, kind);
    });
  });
  episodes.sort(compareEpisodes);
  if (info.numericParts) {
    episodes = episodes.map(function (episode) {
      const copy = Object.assign({}, episode);
      const part = episodePart(copy, 1);
      copy.part = part;
      copy.partNumber = part;
      if (copy.num == null) copy.num = part;
      return copy;
    });
  }
  ["dubber", "img", "year", "genre", "genres", "country", "countries", "rating", "views", "desc", "created_at", "trailer", "vip_url"].forEach(function (field) {
    const missing = out[field] == null || out[field] === "" || (Array.isArray(out[field]) && out[field].length === 0);
    if (!missing) return;
    const donor = (members || []).find(function (member) {
      return member && member[field] != null && member[field] !== "" && (!Array.isArray(member[field]) || member[field].length > 0);
    });
    if (donor) out[field] = donor[field];
  });
  out.episodes = episodes;
  if (!out.watchUrl && out.downloadUrl) out.watchUrl = out.downloadUrl;
  if (info.numericParts && !parentHadEpisodes && episodes.length) {
    const first = episodes[0];
    const watch = first && (first.url || first.watchUrl || first.watchurl || first.video_url || first.videoUrl || first.streamingLink || first.streaming_link || first.stream_url || first.embed_url);
    const download = first && (first.dl || first.downloadUrl || first.downloadurl || first.download_url || first.downloadLink || first.downloadOverride || first.downloadoverride || first.mirror_url || watch);
    const override = first && (first.downloadOverride || first.mirror_url || first.server2Url);
    if (watch) out.watchUrl = watch;
    if (download) out.downloadUrl = download;
    out.downloadOverride = override || "";
    out.mirror_url = override || "";
    out.download_url = out.downloadUrl || "";
    out.telegramUrl = first && first.telegramUrl ? first.telegramUrl : "";
    if (Object.prototype.hasOwnProperty.call(out, "server2Url")) out.server2Url = first && first.server2Url ? first.server2Url : "";
  }
  const aliases = [];
  [parent].concat(members || []).forEach(function (row) {
    if (row && row.title && aliases.indexOf(row.title) === -1) aliases.push(row.title);
    if (row && Array.isArray(row.watchAliases)) row.watchAliases.forEach(function (alias) {
      if (alias && aliases.indexOf(alias) === -1) aliases.push(alias);
    });
  });
  if (info.cleanTitle !== false) {
    out.title = info.base + (kind === "series" && info.season != null ? " Season " + info.season : "");
  }
  if (aliases.length) out.watchAliases = aliases;
  return out;
}

function explicitChildOrder(a, b) {
  const ap = a.part_number || a.partNumber || a.part;
  const bp = b.part_number || b.partNumber || b.part;
  if (ap != null && bp != null && String(ap) !== String(bp)) return partNumber(ap, 0) - partNumber(bp, 0);
  return (parseInt(a.id, 10) || 0) - (parseInt(b.id, 10) || 0) || String(a.title || "").localeCompare(String(b.title || ""));
}

function applyExplicitGroups(rows) {
  const groups = new Map();
  rows.forEach(function (child) {
    const parentId = parentIdOf(child);
    if (!parentId) return;
    const parent = rows.find(function (row) {
      return row !== child && !parentIdOf(row) && String(row.id) === String(parentId) && rowKind(row) === rowKind(child);
    }) || rows.find(function (row) {
      return row !== child && !parentIdOf(row) && String(row.id) === String(parentId);
    });
    if (!parent) return;
    if (!groups.has(parent)) groups.set(parent, []);
    groups.get(parent).push(child);
  });
  const replacements = new Map();
  const consumed = new Set();
  groups.forEach(function (children, parent) {
    const ordered = children.slice().sort(explicitChildOrder);
    replacements.set(parent, mergeGroup(parent, ordered, { kind: rowKind(parent), cleanTitle: false, numericParts: false }));
    children.forEach(function (child) { consumed.add(child); });
  });
  return rows.filter(function (row) { return !consumed.has(row); }).map(function (row) { return replacements.get(row) || row; });
}

function groupTitleRows(rows) {
  const entries = rows.map(function (row) { return { row: row, parsed: parseTitle(row.title, row.type) }; });
  const groups = new Map();
  entries.forEach(function (entry) {
    const parsed = entry.parsed;
    if (!parsed.matched || (parsed.part == null && parsed.season == null)) return;
    const key = [rowKind(entry.row), normKey(parsed.base), parsed.season == null ? "" : parsed.season, rowDubber(entry.row)].join("|");
    if (!groups.has(key)) groups.set(key, { key: key, base: parsed.base, season: parsed.season, kind: rowKind(entry.row), entries: [] });
    groups.get(key).entries.push(entry);
  });
  const seasonCounts = new Map();
  groups.forEach(function (group) {
    if (!group.entries.some(function (entry) { return entry.parsed.part != null; })) return;
    const baseKey = [group.kind, normKey(group.base), rowDubber(group.entries[0].row)].join("|");
    if (!seasonCounts.has(baseKey)) seasonCounts.set(baseKey, new Set());
    seasonCounts.get(baseKey).add(group.season);
  });
  const consumed = new Set();
  const replacements = new Map();
  groups.forEach(function (group) {
    const partEntries = group.entries.filter(function (entry) { return entry.parsed.part != null; });
    if (group.entries.length < 2 && partEntries.length === 0) return;
    const members = group.entries.slice();
    const ambiguousOnly = group.entries.every(function (entry) {
      return entry.parsed.ambiguousLetter && !entry.parsed.explicitPart;
    });
    const baseKey = [group.kind, normKey(group.base), rowDubber(group.entries[0].row)].join("|");
    const parentEntry = entries.find(function (entry) {
      if (consumed.has(entry.row) || members.some(function (member) { return member.row === entry.row; })) return false;
      if (rowKind(entry.row) !== group.kind) return false;
      const sameDubber = rowDubber(entry.row) === rowDubber(group.entries[0].row);
      if (!sameDubber && !(ambiguousOnly && isBlankParentShell(entry.row))) return false;
      const parsed = entry.parsed;
      if (parsed.part != null || normKey(parsed.base) !== normKey(group.base)) return false;
      if (parsed.season != null) return parsed.season === group.season;
      const rowSeason = parseInt(entry.row.season, 10);
      if (rowSeason > 0) return rowSeason === group.season;
      const seasons = seasonCounts.get(baseKey);
      return !seasons || seasons.size <= 1;
    });
    const hasExplicitPart = group.entries.some(function (entry) { return entry.parsed.explicitPart === true; });
    const explicitParentLink = parentEntry && group.entries.some(function (entry) {
      const parentId = parentIdOf(entry.row);
      return parentId && String(parentId) === String(parentEntry.row.id);
    });
    const parentRows = entries.filter(function (entry) {
      const parsed = entry.parsed;
      return rowKind(entry.row) === group.kind && parsed.part == null && parsed.season == null && normKey(parsed.base) === normKey(group.base);
    });
    const parentHasEpisodes = parentRows.some(function (entry) {
      return Array.isArray(entry.row.episodes) && entry.row.episodes.length > 0;
    });
    const distinctAmbiguousParts = new Set(partEntries.filter(function (entry) {
      return entry.parsed.ambiguousLetter;
    }).map(function (entry) { return entry.parsed.part; }));
    const canGroupAmbiguous = ambiguousOnly && group.kind === "movie" &&
      !hasNumberedReleaseFamily(rows, group.base, group.kind) &&
      !partEntries.some(function (entry) { return entry.parsed.numberedBase; }) &&
      distinctAmbiguousParts.size >= 2 && parentEntry && !parentHasEpisodes;
    const hasParentEvidence = parentEntry && (explicitParentLink || (!ambiguousOnly &&
      Array.isArray(parentEntry.row.episodes) && parentEntry.row.episodes.length > 0));
    if (ambiguousOnly) {
      if (!canGroupAmbiguous) return;
    } else if (!hasExplicitPart && !hasParentEvidence) return;
    if (parentEntry) members.unshift(parentEntry);
    if (members.length < 2) return;
    let parent = parentEntry || members.find(function (entry) { return !entry.parsed.matched && entry.parsed.part == null; }) ||
      members.find(function (entry) { return entry.parsed.part === 1; }) || members[0];
    const info = {
      base: group.base,
      season: group.season,
      kind: group.kind,
      numericParts: partEntries.length > 0
    };
    const merged = mergeGroup(parent.row, members.filter(function (entry) { return entry.row !== parent.row; }).map(function (entry) { return entry.row; }), info);
    members.forEach(function (entry) { consumed.add(entry.row); });
    replacements.set(parent.row, merged);
  });
  return rows.filter(function (row) { return replacements.has(row) || !consumed.has(row); }).map(function (row) { return replacements.get(row) || row; });
}

function numericEpisodeTitle(row) {
  if (rowKind(row) !== "series") return null;
  const title = text(row.title).replace(/\s+/g, " ");
  if (parseTitle(title, row.type).matched) return null;
  const match = title.match(NUMERIC_EPISODE_RE);
  if (!match) return null;
  const base = match[1].replace(/[\s\-:–—]+$/, "").trim();
  if (!usableBase(base) || seasonInBase(base) != null) return null;
  const number = parseInt(match[2], 10);
  return number > 0 ? { base: base, number: number } : null;
}

function episodeList(row) {
  return row && Array.isArray(row.episodes) ? row.episodes : [];
}

function rowHasPlayback(row) {
  if (!row) return false;
  if (rowLink(row, ["watchUrl", "video_url", "videoUrl", "downloadUrl", "download_url", "downloadOverride", "mirror_url", "telegramUrl", "telegram_url", "server2Url", "server2_url"])) return true;
  return episodeList(row).some(function (episode) {
    return rowLink(episode, ["url", "watchUrl", "video_url", "dl", "downloadUrl", "download_url", "downloadOverride", "mirror_url", "telegramUrl", "server2Url"]);
  });
}

function singleSeasonEpisodes(row) {
  const episodes = episodeList(row);
  if (!episodes.length) return false;
  const seasons = new Set(episodes.map(function (episode) { return episodeSeason(episode); }));
  return seasons.size === 1 ? episodes[0] : null;
}

function fillDerivedEpisodeFields(target, source) {
  if (!target || !source) return;
  const downloadKeys = ["dl", "downloadUrl", "downloadurl", "downloadLink", "download_url", "downloadOverride", "downloadoverride", "mirror_url", "server2Url", "telegramUrl"];
  ["url", "watchUrl", "watchurl", "video_url", "videoUrl", "streamingLink", "streaming_link", "stream_url"].forEach(function (key) {
    if (!target[key] && source[key]) target[key] = source[key];
  });
  downloadKeys.forEach(function (key) {
    if (!source[key]) return;
    if (!target[key] || target[key] === target.url || target[key] === target.watchUrl) target[key] = source[key];
  });
}

function groupNumericEpisodeRows(rows) {
  const entries = [];
  rows.forEach(function (row) {
    const parsed = numericEpisodeTitle(row);
    if (parsed) entries.push({ row: row, base: parsed.base, number: parsed.number });
  });
  if (!entries.length) return rows;

  const families = new Map();
  entries.forEach(function (entry) {
    const key = [normKey(entry.base), rowDubber(entry.row)].join("|");
    if (!families.has(key)) families.set(key, { base: entry.base, entries: [] });
    families.get(key).entries.push(entry);
  });

  const consumed = new Set();
  const replacements = new Map();
  families.forEach(function (family) {
    if (family.entries.length < 2) return;
    const baseKey = normKey(family.base);
    const dubber = rowDubber(family.entries[0].row);
    const isNumericEntry = function (row) {
      return family.entries.some(function (entry) { return entry.row === row; });
    };
    const exactRows = rows.filter(function (row) {
      return !isNumericEntry(row) && !consumed.has(row) && normKey(row.title) === baseKey && rowDubber(row) === dubber;
    });
    const seasonRows = rows.filter(function (row) {
      if (isNumericEntry(row) || consumed.has(row)) return false;
      const parsed = parseTitle(row.title, row.type);
      return parsed.seasonOnly && normKey(parsed.base) === baseKey &&
        (rowDubber(row) === dubber || !rowDubber(row));
    });
    const candidates = exactRows.concat(seasonRows).filter(function (row) {
      return singleSeasonEpisodes(row);
    });
    if (!candidates.length) return;
    const parent = candidates.slice().sort(function (a, b) {
      const aSeries = rowKind(a) === "series" ? 0 : 1;
      const bSeries = rowKind(b) === "series" ? 0 : 1;
      if (aSeries !== bSeries) return aSeries - bSeries;
      const byCount = episodeList(b).length - episodeList(a).length;
      if (byCount) return byCount;
      const aExact = exactRows.indexOf(a) >= 0 ? 0 : 1;
      const bExact = exactRows.indexOf(b) >= 0 ? 0 : 1;
      return aExact - bExact;
    })[0];
    const firstParentEpisode = singleSeasonEpisodes(parent);
    const season = episodeSeason(firstParentEpisode);
    const familySeasonRows = seasonRows.filter(function (row) {
      return parseInt(parseTitle(row.title, row.type).season, 10) === season;
    });
    const familyBaseRows = exactRows.concat(familySeasonRows);
    if (family.entries.some(function (entry) {
      if (episodeList(entry.row).length > 1 || !rowHasPlayback(entry.row)) return true;
      const episodes = episodeList(entry.row);
      if (!episodes.length) return false;
      const episodeSeasonNumber = parseInt(episodes[0].season, 10);
      return episodeSeasonNumber > 0 && episodeSeasonNumber !== season;
    })) return;
    if (new Set(family.entries.map(function (entry) { return entry.number; })).size < 2) return;

    const members = [];
    familyBaseRows.forEach(function (row) {
      if (row === parent) return;
      if (episodeList(row).length) {
        members.push(row);
        return;
      }
      if (!rowHasPlayback(row)) return;
      const parsed = parseTitle(row.title, row.type);
      const episode = episodeFromRow(row, parsed, 0);
      episode.season = season;
      if (parsed.seasonOnly) {
        episode.num = 1;
        episode.episode = 1;
        episode.title = "Episode 1";
      }
      members.push(Object.assign({}, row, { episodes: [episode] }));
    });

    family.entries.slice().sort(function (a, b) { return a.number - b.number; }).forEach(function (entry) {
      const source = episodeList(entry.row)[0] || {};
      const episode = Object.assign({}, source);
      const fallback = episodeFromRow(entry.row, parseTitle(entry.row.title, entry.row.type), 0);
      ["url", "watchUrl", "watchurl", "video_url", "videoUrl", "streamingLink", "streaming_link", "stream_url", "dl", "downloadUrl", "downloadLink", "downloadOverride", "mirror_url", "server2Url", "telegramUrl"].forEach(function (key) {
        if (!episode[key] && fallback[key]) episode[key] = fallback[key];
      });
      episode.season = season;
      episode.num = entry.number;
      episode.episode = entry.number;
      episode.title = "Episode " + entry.number;
      delete episode.part;
      delete episode.part_number;
      delete episode.partNumber;
      members.push(Object.assign({}, entry.row, { episodes: [episode] }));
    });

    const merged = mergeGroup(parent, members, { kind: "series", cleanTitle: false, numericParts: false });
    merged.type = "series";
    merged.title = family.base;
    merged.episodes = merged.episodes.map(function (episode) {
      const copy = Object.assign({}, episode);
      if (!copy.season) copy.season = season;
      return copy;
    }).sort(compareEpisodes);
    members.forEach(function (member) {
      episodeList(member).forEach(function (source) {
        const target = merged.episodes.find(function (episode) {
          return episodeSeason(episode) === episodeSeason(source) && episodePart(episode, 0) === episodePart(source, 0);
        });
        fillDerivedEpisodeFields(target, source);
      });
    });
    const first = merged.episodes[0] || {};
    const watch = first.url || first.watchUrl || first.watchurl || first.video_url || first.videoUrl || first.streamingLink || first.streaming_link || first.stream_url || first.embed_url || "";
    const download = first.dl || first.downloadUrl || first.downloadurl || first.download_url || first.downloadLink || first.downloadOverride || first.mirror_url || watch;
    const override = first.downloadOverride || first.mirror_url || first.server2Url || "";
    merged.watchUrl = watch || download;
    merged.downloadUrl = download || watch;
    merged.download_url = download;
    merged.downloadOverride = override;
    merged.mirror_url = override;
    merged.telegramUrl = first.telegramUrl || first.telegram_url || "";
    if (Object.prototype.hasOwnProperty.call(merged, "server2Url")) merged.server2Url = first.server2Url || first.server2_url || "";

    const familyRows = familyBaseRows.concat(family.entries.map(function (entry) { return entry.row; }));
    const aliases = [];
    familyRows.forEach(function (row) {
      if (row.title && aliases.indexOf(row.title) === -1) aliases.push(row.title);
      if (Array.isArray(row.watchAliases)) row.watchAliases.forEach(function (alias) {
        if (alias && aliases.indexOf(alias) === -1) aliases.push(alias);
      });
    });
    if (aliases.length) merged.watchAliases = aliases;
    familyRows.forEach(function (row) { consumed.add(row); });
    replacements.set(parent, merged);
  });

  return rows.filter(function (row) { return replacements.has(row) || !consumed.has(row); }).map(function (row) {
    return replacements.get(row) || row;
  });
}

function groupCatalogRows(rows) {
  if (!Array.isArray(rows) || !rows.length) return rows || [];
  return groupTitleRows(groupNumericEpisodeRows(applyExplicitGroups(normalizeRows(rows))));
}

module.exports = {
  normalizeRow: normalizeRow,
  normalizeRows: normalizeRows,
  groupCatalogRows: groupCatalogRows,
  parseTitle: parseTitle,
  episodePart: episodePart,
  episodeSeason: episodeSeason,
  parentIdOf: parentIdOf
};
