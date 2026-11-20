const { spawn } = require("child_process");
const ffmpegPath = require("ffmpeg-static");
const { driveId } = require("../lib/player");

const ADMIN_PIN = "cama2026";
const MAX_DUR = 60;
const TRUSTED_HOSTS = [
  "drive.google.com",
  "drive.usercontent.google.com",
  "docs.google.com",
  "tawnugozqkjukpchjehd.supabase.co",
];

function within(u, i, meta) {
  if (!u || typeof u !== "string") return null;
  if (!/^https?:\/\//i.test(u)) return null;
  const id = driveId(u);
  if (id) return "https://drive.usercontent.google.com/download?id=" + id + "&export=download&confirm=t";
  try {
    const h = new URL(u).hostname.split(".").slice(-2).join(".");
    const media = /\.(mp4|mkv|mov|webm|avi|m4v|ogv|m3u8|mpd)([?#]|$)/i.test(u);
    const trusted = TRUSTED_HOSTS.some((t) => h === t || u.endsWith("." + t));
    return trusted || media ? u : null;
  } catch (e) {
    meta && (meta.bad = u);
    return null;
  }
}

function probe(url, meta, cb) {
  const p = spawn(ffmpegPath, ["-hide_banner", "-i", url], { stdio: ["ignore", "ignore", "pipe"] });
  let err = "";
  const kill = setTimeout(() => p.kill("SIGKILL"), 45000);
  p.stderr.on("data", (d) => (err += d));
  p.on("error", () => { clearTimeout(kill); cb(null); });
  p.on("close", () => {
    clearTimeout(kill);
    const m = err.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    meta.stderr = err.slice(-300);
    if (!m) return cb(null);
    cb(3600 * (+m[1]) + 60 * (+m[2]) + +m[3]);
  });
}

module.exports = async (req, res) => {
  const q = req.query || {};
  if (q.pin !== ADMIN_PIN) {
    return res.status(403).json({ ok: false, error: "Owner PIN required." });
  }
  const dur = Math.min(Math.max(+q.dur || 30, 5), MAX_DUR);
  const meta = {};
  const url = within(q.url, 0, meta);
  if (!url) {
    return res.status(400).json({
      ok: false,
      error: "This link is not a usable movie file (only Google Drive links, Supabase storage, or direct MP4/MKV/MPD-style links). Telegram-page links and Mega links cannot be cut by the server.",
    });
  }

  probe(url, meta, (duration) => {
    let start = +q.start || 0;
    if (!q.start && duration) start = Math.max(0, Math.round(duration / 2 - dur / 2));
    if (duration) start = Math.min(start, Math.max(0, Math.round(duration - dur)));
    else if (!start) start = duration ? 0 : 60;

    if (q.info) {
      return res.setHeader("Cache-Control", "no-store").status(200).json({
        ok: true,
        duration: duration || null,
        start,
        dur,
        host: new URL(url).hostname,
      });
    }

    const args = [
      "-hide_banner", "-loglevel", "error",
      "-ss", String(start),
      "-i", url,
      "-t", String(dur),
      "-c:v", "libx264",
      "-preset", "veryfast",
      "-crf", "25",
      "-vf", "scale=-2:min(720\\,ih)",
      "-c:a", "aac",
      "-b:a", "128k",
      "-ac", "2",
      "-f", "mp4",
      "pipe:1",
    ];
    const p = spawn(ffmpegPath, args, { stdio: ["ignore", "pipe", "pipe"] });
    res.setHeader("Content-Type", "video/mp4");
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Disposition", 'inline; filename="camaflix-clip.mp4"');
    let bytes = 0, err = "";
    const kill = setTimeout(() => p.kill("SIGKILL"), 55000);
    p.stdout.on("data", (d) => { bytes += d.length; res.write(d); });
    p.stderr.on("data", (d) => (err += d.toString()));
    req.on("close", () => p.kill("SIGKILL"));
    p.on("error", (e) => { clearTimeout(kill); try { res.status(500).json({ ok: false, error: "ffmpeg failed: " + e.message }); } catch (_) {} });
    p.on("close", (code) => {
      clearTimeout(kill);
      res.end();
      if (!bytes && !res.writableEnded) {
        try { res.status(code === 0 ? 200 : 502).json({ ok: false, error: "Empty cut. This file format cannot be cut directly — try a different minute, or the file may not be a real video download link.", detail: err.slice(-200) }); } catch (_) {}
      }
    });
  });
};
