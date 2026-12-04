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

function videoSource(row) {
  const t = row.trailer, w = row.watchUrl;
  const y = youtubeId(t) || youtubeId(w);
  if (y) return { player: "https://www.youtube.com/embed/" + y };
  const d = driveId(t) || driveId(w);
  if (d) return { player: "https://drive.google.com/file/d/" + d + "/preview" };
  const mg = megaEmbed(t) || megaEmbed(w);
  if (mg) return { player: mg };
  const av = avcaptionEmbed(t) || avcaptionEmbed(w);
  if (av) return { player: av };
  // Agasobanuyestore safelink wraps a direct file in a base64 param — decode
  // it before the plain media check since the wrapper URL ends in &stage=... .
  const sm = safelinkMedia(t) || safelinkMedia(w);
  if (sm) return { content: sm };
  const media = [t, w].find(u => MEDIA_RE.test(String(u || "")));
  if (media) return { content: media };
  return null;
}

module.exports = { videoSource, youtubeId, driveId, megaEmbed, avcaptionEmbed, safelinkMedia };
