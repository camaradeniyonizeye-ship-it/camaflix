/* Clip studio (/api/clip).

   The previous implementation spawned a server-side ffmpeg binary
   (ffmpeg-static) to probe and cut videos. Cloudflare Workers have no
   child_process and ffmpeg-static was removed to stay under the 3 MiB
   Worker bundle limit, so server-side clipping is not possible on this
   deployment. The endpoint stays registered (owner-PIN gated) and answers
   with a clear 501 message instead of crashing. The full ffmpeg
   implementation is preserved in git history for reference. */

const crypto = require("crypto");

const ADMIN_PIN = process.env.ADMIN_PIN || "";
function pinOk(provided) {
  if (!provided || !ADMIN_PIN) return false;
  const a = Buffer.from(String(provided));
  const b = Buffer.from(ADMIN_PIN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = async (req, res) => {
  if (require("../shield").blocked(req)) { res.statusCode = 403; res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.end("Forbidden"); return; }
  const q = req.query || {};
  const json = (code, o) => { try { res.status(code).json(o); } catch (e) {} };
  if (!pinOk(q.pin)) return json(403, { ok: false, error: "Owner PIN required." });
  return json(501, {
    ok: false,
    error: "Clip studio is unavailable on Cloudflare Workers: server-side ffmpeg (child_process) is not supported and ffmpeg-static was removed for the 3 MiB bundle limit. Use the movie's direct download link instead.",
  });
};
