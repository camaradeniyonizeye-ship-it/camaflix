function youtubeId(u) {
  if (!u) return null;
  const m = String(u).match(/(?:youtu\.be\/|[?&]v=|shorts\/|embed\/|live\/)([\w-]{11})/);
  return m ? m[1] : null;
}

function driveId(u) {
  if (!u) return null;
  const m = String(u).match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?[^ ]*?id=|embed\?[^ ]*?id=)([\w-]{10,})/);
  return m ? m[1] : null;
}

function megaEmbed(u) {
  if (!u || !/mega\.(nz|io)/.test(String(u))) return null;
  const m = String(u).match(/mega\.(?:nz|io)\/(?:embed\/|#!|file\/)([A-Za-z0-9!#_-]+)/);
  if (!m) return null;
  const parts = m[1].split(/[#!]/);
  const id = parts[0], key = parts[1] || "";
  return "https://mega.nz/embed/" + id + (key ? "#" + key : "");
}

function avcaptionEmbed(u) {
  if (!u) return null;
  const m = String(u).match(/avcaption\.com\/(?:watch|embed)\/([a-f0-9]{16,64})/i);
  return m ? "https://avcaption.com/embed/" + m[1] : null;
}

function safelinkMedia(u) {
  if (!u) return null;
  const m = String(u).match(/agasobanuyestore\.com\/safelink\?url=([A-Za-z0-9_-]+)/i);
  if (!m) return null;
  try {
    let b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    const dec = Buffer.from(b64, "base64").toString("utf8");
    if (/^https?:/i.test(dec)) return dec;
  } catch (e) {}
  return null;
}

const MEDIA_RE = /\.(mp4|webm|ogg|ogv|mov|m3u8|mpd)([?#]|$)/i;

/* Stream-host family that serves the same id through hgcloud's embed player
   (audinifer/vibuxer/niramirus/hanerix/ghbrisk pages are full websites —
   iframing them raw shows the whole webpage inside the player). Mirrors
   app/01-data.js STREAM_HOST_EMBED. */
const STREAM_HOST_EMBED = /(?:hgcloud\.to|hqcloud\.to|hanerix\.com|vibuxer\.com|audinifer\.com|niramirus\.com|ghbrisk\.com|hglink\.to|iplayerhls\.com)\/(?!f\/)(?:e\/)?([a-zA-Z0-9]+)/i;

// Resolve one URL through every known host pattern. Trying the whole chain
// per-URL (instead of per-host across both fields) is what keeps a title's
// watchUrl playable even when its trailer is a YouTube link.
function sourceFor(u) {
  const s = String(u || "").trim();
  if (!s) return null;
  const y = youtubeId(s);
  if (y) return { player: "https://www.youtube.com/embed/" + y };
  const d = driveId(s);
  if (d) return { player: "https://drive.google.com/file/d/" + d + "/preview" };
  const mg = megaEmbed(s);
  if (mg) return { player: mg };
  const av = avcaptionEmbed(s);
  if (av) return { player: av };
  // Agasobanuyestore safelink wraps a direct file in a base64 param — decode
  // it before the plain media check since the wrapper URL ends in &stage=... .
  const sm = safelinkMedia(s);
  if (sm) return { content: sm };
  // Agasobanuye Now — /embed/ pages iframe straight into the player (their
  // Cloudflare only serves media.* files with an agasobanuyenow.com Referer,
  // so a visitor's <video> on this site would 403). Page URLs map to their
  // embed form; raw media.* files are download-only, never a video src.
  if (/agasobanuyenow\.com\/embed\/(?:movie|tv)\//i.test(s)) return { player: s };
  const agaS = s.match(/agasobanuyenow\.com\/(movies|tv)\/([^/?#\s]+)(?:\/(\d{1,2})\/(\d{1,3}))?/i);
  if (agaS) {
    if (agaS[1].toLowerCase() === "tv") return { player: "https://agasobanuyenow.com/embed/tv/" + agaS[2] + (agaS[3] ? "/" + agaS[3] + "/" + agaS[4] : "/1/1") };
    return { player: "https://agasobanuyenow.com/embed/movie/" + agaS[2] };
  }
  /* swishsrv.com/<id> is a full site page wrapping the same id on hgcloud */
  const sw = s.match(/swishsrv\.com\/(?:e\/)?([a-zA-Z0-9]+)/i);
  if (sw) return { player: "https://hgcloud.to/e/" + sw[1] };
  const hg = s.match(STREAM_HOST_EMBED);
  if (hg) return { player: "https://hgcloud.to/e/" + hg[1] };
  const dm = s.match(/dailymotion\.com\/video\/([a-zA-Z0-9]+)/i) || s.match(/dai\.ly\/([a-zA-Z0-9]+)/i);
  if (dm) return { player: "https://www.dailymotion.com/embed/video/" + dm[1] };
  const okr = s.match(/ok\.ru\/video\/([a-zA-Z0-9_-]+)/i);
  if (okr) return { player: "https://ok.ru/videoembed/" + okr[1] };
  const vs2 = s.match(/vsembed\.com\/(?!e\/|watch\/|embed\/|download\/)\??([a-zA-Z0-9_-]+)/i);
  if (vs2) return { player: "https://vsembed.com/e/" + vs2[1] };
  const uqm = s.match(/((?:[a-z0-9-]+\.)?uqload\.[a-z]{2,4})\/(?:embed-)?([a-zA-Z0-9]+)\.html/i);
  if (uqm) return { player: "https://" + uqm[1] + "/embed-" + uqm[2] + ".html" };
  const sp = s.match(/((?:[a-z0-9-]+\.)?strp2p\.com\/#[a-zA-Z0-9_-]+)/i);
  if (sp) return { player: "https://" + sp[1] };
  /* mediafire page URLs often end in the real filename (.mp4) but serve an
     HTML download page, never a playable file - same rule as the SPA. */
  if (MEDIA_RE.test(s) && !/media\.agasobanuyenow\.com|mediafire\.com/i.test(s)) return { content: s };
  return null;
}

function videoSource(row) {
  // watchUrl is the actual movie — always try it before the trailer so
  // titles with both fields play the full film (trailer is only a fallback).
  const firstEpisode = Array.isArray(row.episodes) && row.episodes.length ? row.episodes[0] : null;
  const episodeUrl = firstEpisode ? String(firstEpisode.url || firstEpisode.watchUrl || firstEpisode.video_url || firstEpisode.embed_url || "").trim() : "";
  const w = String(row.watchUrl || row.video_url || row.videoUrl || row.streamingLink || row.embed_url || row.embedUrl || episodeUrl || "").trim();
  const download = String(row.downloadOverride || row.downloadUrl || row.download_url || row.mirror_url || "").trim();
  const resolved = sourceFor(w) || sourceFor(download);
  if (resolved) return resolved;
  // Unknown embed hosts (cybervynx.to, dhcplay.com, playerwish.com, ...) iframe
  // fine — play the movie link rather than falling back to the trailer.
  // Everything else here refuses framing or is a full webpage, never a player:
  // mediafire/drive-usercontent are download pages, media.cm/playmogo/filemoon
  // send X-Frame-Options SAMEORIGIN (browser shows "refused to connect").
  /* Bunny streaming libraries 539190 and 747755 were purged provider-side -
     every link on them was verified dead. Never iframe them; fall through to
     the Coming Soon trailer or the download placeholder. */
  const candidate = w || download;
  const purgedBunny = /(?:player|iframe)\.mediadelivery\.net\/(?:embed|play)\/(539190|747755)\//i.test(candidate);
  if (!purgedBunny && /^https?:\/\//i.test(candidate) && !/mediafire\.com|media\.cm|playmogo\.com|filemoon\.org|drive\.usercontent\.google\.com/i.test(candidate)) return { player: candidate };
  /* Only real Coming Soon titles autoplay the trailer. A dead or blocked
     stream gets no player at all - the watch page shows the download
     placeholder instead of silently playing the trailer. */
  if (row.coming_soon || row.comingSoon) return sourceFor(row.trailer);
  return null;
}

module.exports = { videoSource, youtubeId, driveId, megaEmbed, avcaptionEmbed, safelinkMedia };
