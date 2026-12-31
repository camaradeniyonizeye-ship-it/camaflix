// AVIF poster pipeline. Downloads any poster URL (TMDB original, oshakur,
// sanity, amazon, gstatic, an old Supabase PNG ...) and republishes it as a
// small 600x900 AVIF in the public Supabase Storage 'posters' bucket, then
// returns the permanent public URL. Used by:
//   - lib/refresh-posters.js  (weekly cron converts every refreshed poster)
//   - lib/refresh-posters.js  (?convert=1 / action=convert_posters bulk sweep)
//
// Cloudflare Workers note: sharp (native module) cannot run on Workers and was
// removed to stay under the 3 MiB bundle limit, so convertToAvif() now throws.
// Every caller (lib/refresh-posters.js) already catches that error and keeps
// the original poster URL as fallback. Conversion now runs in CI instead:
// scripts/convert-posters-avif.mjs (sharp in Node) uploads AVIFs to the same
// bucket/paths via .github/workflows/posters-avif.yml (Mondays 04:00 UTC,
// after the /api/refresh-posters cron).
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const AVIF_WIDTH = 600;
const AVIF_HEIGHT = 900;
const AVIF_QUALITY = 65;
const AVIF_EFFORT = 4;
const FETCH_TIMEOUT_MS = 12000;
const WORKER_AVIF_DISABLED = true;

function storagePath(row) {
  return "avif/" + ((row && row.type) === "series" ? "series" : "movies") + "/" + (row && row.id) + ".avif";
}

function publicUrl(path) {
  return SUPABASE_URL + "/storage/v1/object/public/posters/" + path;
}

async function convertToAvif(inputBuffer) {
  throw new Error("AVIF conversion unavailable on Cloudflare Workers (sharp removed for the 3 MiB bundle limit); keeping the original poster URL");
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
  if (WORKER_AVIF_DISABLED) throw new Error("AVIF conversion is disabled on Cloudflare Workers; run the CI conversion pipeline instead");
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
