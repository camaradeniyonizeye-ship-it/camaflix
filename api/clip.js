const { spawn } = require("child_process");
const ffmpegPath = require("ffmpeg-static");
const { driveId } = require("../lib/player");

const ADMIN_PIN = "cama2026";
const MAX_DUR = 60;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const TRUSTED = [
  "drive.google.com",
  "drive.usercontent.google.com",
  "docs.google.com",
  "tawnugozqkjukpchjehd.supabase.co",
];
const MEDIA_RE = /\.(mp4|mkv|mov|webm|avi|m4v|ogv)([?#]|$)/i;

function hostOf(u) {
  try { return new URL(u).hostname; } catch (e) { return ""; }
}

function classify(raw) {
  let u = String(raw || "").trim();
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) u = "https://" + u.replace(/^\/+/, "");
  if (!/^https?:\/\/[^ ]+$/i.test(u)) return null;
  const id = driveId(u);
  if (id) return { url: "https://drive.usercontent.google.com/download?id=" + id + "&export=download&confirm=t", host: "drive.google.com" };
  const h = hostOf(u);
  if (/mediafire\.com$/.test(h.split(".").slice(-2).join(".")) || /(^|\.)mediafire\.com$/.test(h)) {
    return { url: u, host: h, kind: "mediafire" };
  }
  if (TRUSTED.some((t) => h === t || h.endsWith("." + t))) return { url: u, host: h };
  if (MEDIA_RE.test(u)) return { url: u, host: h };
  return { url: u, host: h, kind: "embed" };
}

async function resolveMediafire(u) {
  const file = (u.match(/mediafire\.com\/file\/([^/?#]+)/i) || [])[1];
  if (!file) return null;
  const page = "https://www.mediafire.com/file/" + file + "/";
  let html;
  try {
    const r = await fetch(page, { headers: { "User-Agent": UA } });
    html = await r.text();
  } catch (e) {
    return null;
  }
  const m = html.match(/href="(https?:\/\/download[^"]+\.(?:mp4|mkv|avi|mov|webm|gz|zip)[^"]*)"/i)
    || (html.match(/https?:\/\/download[^"'\\ ]+\.(mp4|mkv|avi|mov|webm)/i) || [])[0];
  return m ? (m[1] || m[0]) : null;
}

function probe(url, cb) {
  const p = spawn(ffmpegPath, ["-hide_banner", "-i", url], { stdio: ["ignore", "ignore", "pipe"] });
  let err = "";
  const kill = setTimeout(() => p.kill("SIGKILL"), 45000);
  p.stderr.on("data", (d) => (err += d));
  p.on("error", () => { clearTimeout(kill); cb(null, err.slice(-300)); });
  p.on("close", () => {
    clearTimeout(kill);
    const m = err.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    cb(m ? 3600 * (+m[1]) + 60 * (+m[2]) + +m[3] : null, err.slice(-300));
  });
}

function cutArgs(url, start, dur, re) {
  if (re) {
    return [
      "-hide_banner", "-loglevel", "error",
      "-ss", String(start), "-i", url, "-t", String(dur),
      "-vf", "scale=-2:min(640\\,ih)",
      "-c:v", "libx264", "-preset", "ultrafast", "-crf", "27",
      "-c:a", "aac", "-ac", "2", "-b:a", "96k",
      "-f", "mp4", "pipe:1",
    ];
  }
  return [
    "-hide_banner", "-loglevel", "error",
    "-ss", String(start), "-i", url, "-t", String(dur),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "25",
    "-vf", "scale=-2:min(720\\,ih)",
    "-c:a", "aac", "-b:a", "128k", "-ac", "2",
    "-f", "mp4", "pipe:1",
  ];
}

module.exports = async (req, res) => {
  const q = req.query || {};
  const json = (code, o) => { try { res.status(code).json(o); } catch (e) {} };
  if (q.pin !== ADMIN_PIN) return json(403, { ok: false, error: "Owner PIN required." });
  const dur = Math.min(Math.max(+q.dur || 30, 5), MAX_DUR);
  const c = classify(q.url);
  if (!c) return json(400, { ok: false, error: "That is not a valid link." });
  if (c.kind === "embed") {
    return json(400, {
      ok: false,
      error: "This movie plays from an embed/stream player (" + c.host + ") — those hosts hide the real file and cannot be cut. Add a Google Drive or MediaFire download link for this movie in the portal, then try again.",
    });
  }

  let url = c.url;
  if (c.kind === "mediafire") {
    const direct = await resolveMediafire(url);
    if (!direct) {
      return json(400, {
        ok: false,
        error: "Could not resolve the MediaFire download (the page may have changed or the file was deleted). Test the link in a browser; if it downloads fine, the studio should work.",
      });
    }
    url = direct;
  }

  probe(url, (duration, detail) => {
    let start = +q.start || 0;
    if (!q.start && duration) start = Math.max(0, Math.round(duration / 2 - dur / 2));
    if (duration) start = Math.min(start, Math.max(0, Math.round(duration - dur)));
    else if (!start) start = 60;

    if (q.info) {
      return res.setHeader("Cache-Control", "no-store").status(200).json({ ok: true, duration, start, dur, host: hostOf(url) });
    }

    const p = spawn(ffmpegPath, cutArgs(url, start, dur, q.re), { stdio: ["ignore", "pipe", "pipe"] });
    res.setHeader("Content-Type", "video/mp4");
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Disposition", 'inline; filename="camaflix-clip.mp4"');
    res.setHeader("X-Camaflix-Clip", JSON.stringify({ host: hostOf(url), re: !!q.re, start, dur, duration: duration || null }));
    let bytes = 0, err = "";
    const kill = setTimeout(() => p.kill("SIGKILL"), 55000);
    p.stdout.on("data", (d) => { bytes += d.length; res.write(d); });
    p.stderr.on("data", (d) => (err += d.toString()));
    req.on("close", () => p.kill("SIGKILL"));
    p.on("error", (e) => { clearTimeout(kill); json(500, { ok: false, error: "ffmpeg failed: " + e.message }); });
    p.on("close", (code) => {
      clearTimeout(kill);
      res.end();
      if (!bytes) {
        json(502, {
          ok: false,
          error: "Empty cut — this file could not be decoded by the server. It may not be a real video, or the link requires login.",
          detail: err.slice(-200),
        });
      }
    });
  });
};
