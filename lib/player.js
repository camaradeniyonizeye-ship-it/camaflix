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
  if (MEDIA_RE.test(s) && !/media\.agasobanuyenow\.com/i.test(s)) return { content: s };
  return null;
}

function videoSource(row) {
  // watchUrl is the actual movie — always try it before the trailer so
  // titles with both fields play the full film (trailer is only a fallback).
  const w = String(row.watchUrl || "").trim();
  const resolved = sourceFor(w);
  if (resolved) return resolved;
  // Unknown embed hosts (hgcloud.to, vsembed.com, dhcplay.com, ...) iframe
  // fine — play the movie link rather than falling back to the trailer.
  // mediafire.com pages are downloads, not players, so they still fall
  // through to the trailer.
  if (/^https?:\/\//i.test(w) && !/mediafire\.com/i.test(w)) return { player: w };
  return sourceFor(row.trailer);
}

module.exports = { videoSource, youtubeId, driveId, megaEmbed, avcaptionEmbed, safelinkMedia };
