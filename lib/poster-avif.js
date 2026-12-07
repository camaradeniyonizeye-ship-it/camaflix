// AVIF poster pipeline. Downloads any poster URL (TMDB original, oshakur,
// sanity, amazon, gstatic, an old Supabase PNG ...) and republishes it as a
// small 600x900 AVIF in the public Supabase Storage 'posters' bucket, then
// returns the permanent public URL. Used by:
//   - lib/refresh-posters.js  (weekly cron converts every refreshed poster)
//   - lib/refresh-posters.js  (?convert=1 / action=convert_posters bulk sweep)
// Posters served from the bucket cost ~15-40 KB instead of the multi-MB TMDB
// originals, and they keep working even when an external host blocks or dies.
const SUPABASE_URL = process.env.SUPABASE_URL || "https://tawnugozqkjukpchjehd.supabase.co";
const AVIF_WIDTH = 600;
const AVIF_HEIGHT = 900;
const AVIF_QUALITY = 65;
const AVIF_EFFORT = 4;
const FETCH_TIMEOUT_MS = 12000;

function storagePath(row) {
  return "avif/" + ((row && row.type) === "series" ? "series" : "movies") + "/" + (row && row.id) + ".avif";
}

function publicUrl(path) {
  return SUPABASE_URL + "/storage/v1/object/public/posters/" + path;
}

async function convertToAvif(inputBuffer) {
  const sharp = require("sharp");
  return sharp(inputBuffer)
    .rotate()
    .resize(AVIF_WIDTH, AVIF_HEIGHT, { fit: "cover", position: "centre" })
    .avif({ quality: AVIF_QUALITY, effort: AVIF_EFFORT })
    .toBuffer();
}

async function uploadAvif(serviceKey, path, avifBuffer) {
  const r = await fetch(SUPABASE_URL + "/storage/v1/object/posters/" + path, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: "Bearer " + serviceKey,
      "Content-Type": "image/avif",
      "x-upsert": "true",
      CacheControl: "31536000"
    },
    body: avifBuffer,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
  });
  if (!r.ok) {
    let msg = "HTTP " + r.status;
    try { const j = await r.json(); if (j && j.message) msg = j.message; } catch (e) {}
    throw new Error("Storage upload failed: " + msg);
  }
  return publicUrl(path);
}

// Download -> convert -> upload. Throws on any failure so the caller can fall
// back to keeping (or writing) the original URL.
async function selfHostPoster(serviceKey, row, sourceUrl) {
  const src = String(sourceUrl || (row && row.img) || "").trim();
  if (!src) throw new Error("No source poster URL");
  const dl = await fetch(src, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; CamaflixPosterBot/1.0)", Accept: "image/*,*/*;q=0.8" },
    redirect: "follow",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
  });
  if (!dl.ok) throw new Error("Poster download failed: HTTP " + dl.status);
  const buf = Buffer.from(await dl.arrayBuffer());
  if (buf.length < 512) throw new Error("Poster download too small (" + buf.length + " bytes)");
  const avif = await convertToAvif(buf);
  return uploadAvif(serviceKey, storagePath(row), avif);
}

module.exports = { selfHostPoster, convertToAvif, uploadAvif, storagePath, publicUrl };
