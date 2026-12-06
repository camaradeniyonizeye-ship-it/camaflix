const { spawn } = require("child_process");
const crypto = require("crypto");
const ffmpegPath = require("ffmpeg-static");
const { driveId } = require("../lib/player");

const ADMIN_PIN = process.env.ADMIN_PIN || "";
function pinOk(provided) {
  if (!provided || !ADMIN_PIN) return false;
  const a = Buffer.from(String(provided));
  const b = Buffer.from(ADMIN_PIN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const MAX_DUR = 180;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const MOVCOPY = "+frag_keyframe+empty_moov";
const TRUSTED = [
  "drive.google.com",
  "drive.usercontent.google.com",
  "docs.google.com",
  "tawnugozqkjukpchjehd.supabase.co",
];
const MEDIA_RE = /\.(mp4|mkv|mov|webm|avi|m4v|ogv)([?#]|$)/i;

function copiedSecs(err) {
  let best = 0, mm;
  const re = /out_time_us=(\d+(?:\.\d+)?)/g;
  while ((mm = re.exec(err))) best = +mm[1] / 1e6;
  if (!best) {
    const re2 = /out_time_ms=(\d+(?:\.\d+)?)/g;
    while ((mm = re2.exec(err))) best = Math.max(best, +mm[1] / 1e6);
  }
  return best;
}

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

function fetchText(u, referer, ms) {
  const ctl = new AbortController();
  const kill = setTimeout(() => ctl.abort(), ms || 15000);
  return fetch(u, { headers: { "User-Agent": UA, "Referer": referer }, redirect: "follow", signal: ctl.signal })
    .then((r) => { clearTimeout(kill); return r.ok ? r.text() : null; })
    .catch(() => { clearTimeout(kill); return null; });
}

function unpackPacked(src) {
  let out = src;
  for (let i = 0; i < 3; i++) {
    const m = out.match(/eval\(function\(p,a,c,k,e,[dr]?[^]{0,1500}?\}\('([\s\S]*?)',(\d+),(\d+),'([\s\S]*?)'\.split\('\|'\)/);
    if (!m) break;
    const radix = parseInt(m[2], 10) || 36;
    const words = m[4].split("|");
    out = m[1].replace(/\b[0-9a-zA-Z]+\b/g, (tok) => {
      const idx = parseInt(tok, radix);
      if (!isFinite(idx) || idx.toString(radix) !== tok || idx >= words.length) return tok;
      return words[idx] || tok;
    });
  }
  return out;
}

function directCandidates(texts) {
  const out = [];
  texts.forEach((t) => {
    if (!t) return;
    const s = String(t).replace(/\\u002f/gi, "/").replace(/\\\//g, "/").replace(/&amp;/g, "&");
    const re = /(https?:\/\/[^\s"'<>\\]+?\.(?:mp4|mkv|webm|mov|m4v)(?:\?[^\s"'<>\\]*)?)/gi;
    let mm;
    while ((mm = re.exec(s))) {
      if (/---/i.test(mm[1]) || /\/api\//i.test(mm[1])) continue;
      if (out.indexOf(mm[1]) < 0) out.push(mm[1]);
    }
  });
  return out;
}

function variantPages(pageUrl) {
  const out = [pageUrl];
  try {
    const u = new URL(pageUrl);
    const id = u.pathname.split("/").filter(Boolean).pop();
    if (id && /(^|\.)hgcloud\.to$/.test(u.hostname)) {
      ["hanerix.com", "audinifer.com", "vibuxer.com"].forEach((h) => out.push("https://" + h + "/" + id));
    }
  } catch (e) {}
  return out;
}

async function probeDirect(u, ref) {
  const ctl = new AbortController();
  const kill = setTimeout(() => ctl.abort(), 10000);
  try {
    const r = await fetch(u, { headers: { "User-Agent": UA, Range: "bytes=0-2047", Referer: ref || "https://" + (new URL(u).host) + "/" }, redirect: "follow", signal: ctl.signal });
    clearTimeout(kill);
    if (!r.ok) return false;
    const ct = (r.headers.get("content-type") || "").toLowerCase();
    return !/text\/html|application\/json/.test(ct);
  } catch (e) {
    clearTimeout(kill);
    return false;
  }
}

function streamCandidates(pageUrl, texts) {
  let origin = "";
  try { origin = new URL(pageUrl).origin; } catch (e) {}
  const out = [];
  texts.forEach((t) => {
    if (!t) return;
    const s = String(t).replace(/\\u002f/gi, "/").replace(/\\\//g, "/").replace(/&amp;/g, "&");
    const grab = (re) => {
      let mm;
      while ((mm = re.exec(s))) {
        let u = mm[1];
        if (u.startsWith("//")) u = "https:" + u;
        else if (u.startsWith("/")) u = origin + u;
        if (/^https?:\/\//i.test(u) && out.indexOf(u) < 0) out.push(u);
      }
    };
    grab(/(https?:\/\/[^\s"'<>\\]+?\.(?:m3u8|txt)(?:\?[^\s"'<>\\]*)?)/gi);
    grab(/["'=\s](\/[^\s"'<>\\]+?\.(?:m3u8|txt)(?:\?[^\s"'<>\\]*)?)/gi);
  });
  return out;
}

async function resolveEmbed(pageUrl) {
  let packed;
  try { packed = unpackPacked(await fetchText(pageUrl, pageUrl)); } catch (e) { packed = null; }
  const pages = variantPages(pageUrl);
  for (const pUrl of pages) {
    const page = await fetchText(pUrl, pUrl);
    if (!page) continue;
    const cands = streamCandidates(pUrl, [page, packed, unpackPacked(page)].filter(Boolean)).slice(0, 8);
    let origin = "";
    try { origin = new URL(pUrl).origin; } catch (e) {}
    const refs = [pUrl, origin];
    for (const u of cands) {
      for (const ref of refs) {
        const body = await fetchText(u, ref, 12000);
        if (body && body.slice(0, 7) === "#EXTM3U") {
          return { url: u, header: "Referer: " + ref + "\r\nUser-Agent: " + UA + "\r\n" };
        }
      }
    }
    for (const u of directCandidates([page, packed])) {
      if (await probeDirect(u, origin)) {
        return { url: u, header: "Referer: " + origin + "\r\nUser-Agent: " + UA + "\r\n" };
      }
    }
  }
  return null;
}

function probe(url, headers, cb) {
  const args = [];
  if (headers) args.push("-headers", headers);
  args.push("-hide_banner", "-i", url);
  const p = spawn(ffmpegPath, args, { stdio: ["ignore", "ignore", "pipe"] });
  let err = "";
  const kill = setTimeout(() => p.kill("SIGKILL"), 45000);
  p.stderr.on("data", (d) => (err += d));
  p.on("error", () => { clearTimeout(kill); cb(null, err.slice(-300)); });
  p.on("close", () => {
    clearTimeout(kill);
    const m = err.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    const bm = err.match(/bitrate:\s*(\d+)\s*kb\/s/i);
    cb(m ? 3600 * (+m[1]) + 60 * (+m[2]) + +m[3] : null, err.slice(-300), bm ? +bm[1] : null);
  });
}

function cutArgs(mode, url, start, dur, re, headers) {
  const args = ["-hide_banner", "-loglevel", "error", "-nostats", "-progress", "pipe:2"];
  if (/^https?:/.test(url)) args.push("-rw_timeout", "30000000", "-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "5");
  if (headers) args.push("-headers", headers);
  args.push("-ss", String(start), "-i", url, "-t", String(dur));
  if (mode === "copy") {
    args.push("-c", "copy", "-movflags", MOVCOPY, "-f", "mp4", "pipe:1");
    return args;
  }
  const long = dur > 60;
  const preset = (re || long) ? "ultrafast" : "veryfast";
  const crf = (re || long) ? "26" : "25";
  const h = re ? 640 : 720;
  args.push(
    "-vf", "scale=-2:'min(" + h + ",ih)'",
    "-c:v", "libx264", "-preset", preset, "-crf", crf,
    "-c:a", "aac", "-ac", "2", "-b:a", long ? "96k" : "128k",
    "-movflags", MOVCOPY,
    "-f", "mp4", "pipe:1",
  );
  return args;
}

module.exports = async (req, res) => {
  if (require("../lib/shield").blocked(req)) { res.statusCode = 403; res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.end("Forbidden"); return; }
  const q = req.query || {};
  const json = (code, o) => { try { res.status(code).json(o); } catch (e) {} };
  if (!pinOk(q.pin)) return json(403, { ok: false, error: "Owner PIN required." });
  const dur = Math.min(Math.max(+q.dur || 30, 5), MAX_DUR);
  const c = classify(q.url);
  if (!c) return json(400, { ok: false, error: "That is not a valid link." });

  let url = c.url;
  let hlsHeader = null;
  if (c.kind === "embed") {
    const r2 = await resolveEmbed(c.url);
    if (!r2) {
      return json(400, {
        ok: false,
        error: "Could not find a downloadable stream behind this embed link (" + c.host + "). If the movie still plays on its site, the host may have changed its player \u2014 add a Google Drive download link for this movie in the portal, then try again.",
      });
    }
    url = r2.url;
    hlsHeader = r2.header;
  }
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

  probe(url, hlsHeader, (duration, detail, bpsK) => {
    let start = +q.start || 0;
    if (!q.start && duration) start = Math.max(0, Math.round(duration / 2 - dur / 2));
    if (duration) start = Math.min(start, Math.max(0, Math.round(duration - dur)));
    else if (!start) start = 60;

    if (q.info) {
      return res.setHeader("Cache-Control", "no-store").status(200).json({ ok: true, duration, start, dur, host: hostOf(url), bps: bpsK || null });
    }

    res.setHeader("Content-Type", "video/mp4");
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Disposition", 'inline; filename="camaflix-clip.mp4"');
    res.setHeader("X-Camaflix-Clip", JSON.stringify({ host: hostOf(url), re: !!q.re, start, dur, duration: duration || null }));

    let reqClosed = false;
    req.on("close", () => { reqClosed = true; });

    const runCut = (mode, done) => {
      const p = spawn(ffmpegPath, cutArgs(mode, url, start, dur, q.re, hlsHeader), { stdio: ["ignore", "pipe", "pipe"] });
      let bytes = 0, err = "";
      const kill = setTimeout(() => p.kill("SIGKILL"), 290000);
      p.stdout.on("data", (d) => { bytes += d.length; res.write(d); });
      p.stderr.on("data", (d) => (err += d.toString()));
      req.on("close", () => p.kill("SIGKILL"));
      p.on("error", (e) => { clearTimeout(kill); done(0, "ffmpeg failed: " + e.message, true); });
      p.on("close", (code) => { clearTimeout(kill); done(bytes, err.slice(-300), false, code); });
    };

    const runCopy = (done) => {
      const p = spawn(ffmpegPath, cutArgs("copy", url, start, dur, q.re, hlsHeader), { stdio: ["ignore", "pipe", "pipe"] });
      let bytes = 0, err = "";
      const chunks = [];
      const CAP = 240 * 1024 * 1024;
      let capped = false;
      const kill = setTimeout(() => p.kill("SIGKILL"), 290000);
      p.stdout.on("data", (d) => {
        bytes += d.length;
        if (bytes <= CAP) chunks.push(d);
        else capped = true;
      });
      p.stderr.on("data", (d) => (err += d.toString()));
      req.on("close", () => p.kill("SIGKILL"));
      p.on("error", (e) => { clearTimeout(kill); done([], 0, "ffmpeg failed: " + e.message, true, 0); });
      p.on("close", (code) => {
        clearTimeout(kill);
        const secs = copiedSecs(err);
        const full = !capped && code === 0 && bytes > 0 && secs >= Math.max(1, dur * 0.8);
        done(chunks, bytes, err.slice(-300) + (bytes && !full ? " [copy incomplete: " + Math.round(secs) + "s/" + dur + "s]" : ""), false, full ? 0 : 1);
      });
    };

    runCopy((chunks, bytes, err, spawnErr, code) => {
      if (reqClosed) return;
      if (!spawnErr && code === 0 && bytes) { chunks.forEach((c) => res.write(c)); res.end(); return; }
      if (spawnErr && !bytes) return json(500, { ok: false, error: err });
      runCut("encode", (b2, err2, spawnErr2) => {
        if (reqClosed) return;
        if (b2) { res.end(); return; }
        if (spawnErr2) return json(500, { ok: false, error: err2 });
        json(502, {
          ok: false,
          error: "Empty cut \u2014 this file could not be decoded by the server. It may not be a real video, or the link requires login.",
          detail: err2,
        });
      });
    });
  });
};
