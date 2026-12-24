/* CI image AVIF conversion — the Node/CI replacement for the sharp-based
   conversion that used to run inside the Vercel function (lib/poster-avif.js).
   sharp cannot run on Cloudflare Workers, so conversion now happens here in
   CI where sharp is available (devDependency), and the converted AVIFs are
   uploaded to the same public Supabase Storage 'posters' bucket with the same
   avif/<table>/<id>.avif paths the site already uses.

   Covers three tables:
     movies  — poster images (600x900, 2:3)
     series  — poster images (600x900, 2:3)
     dubbers — interpreter avatars (400x400, square)

   Idempotent: only rows whose img is NOT already a *.avif URL are processed,
   so repeated runs walk the catalog to completion and self-heal any poster
   the Cloudflare refresh cron resets to a TMDB URL.

   Usage:
     SUPABASE_SERVICE_ROLE_KEY=... node scripts/convert-posters-avif.mjs
     ... --dry        preview without uploading or writing
     ... --limit 50   process at most 50 rows per table per round

   Required env: SUPABASE_SERVICE_ROLE_KEY (service role — server only).
   Optional env: SUPABASE_URL (defaults to the production project). */

import sharp from "sharp";

const SUPABASE_URL = (process.env.SUPABASE_URL || "https://tawnugozqkjukpchjehd.supabase.co").replace(/\/+$/, "");
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const DRY = process.argv.includes("--dry");
const ROUND_LIMIT = (() => {
  const i = process.argv.indexOf("--limit");
  const n = i !== -1 ? parseInt(process.argv[i + 1], 10) : NaN;
  return Number.isFinite(n) && n > 0 ? n : 150;
})();
const CONCURRENCY = 6;
const TIME_BUDGET_MS = 45 * 60 * 1000;
const MAX_ROUNDS = 40;
const FETCH_TIMEOUT_MS = 15000;
const AVIF_QUALITY = 65;
const AVIF_EFFORT = 4;

const TABLES = {
  movies: {
    select: "id,title,type,img,backup_img",
    nameField: "title",
    path: (id) => `avif/movies/${id}.avif`,
    width: 600,
    height: 900,
    hasBackup: true,
  },
  series: {
    select: "id,title,type,img,backup_img",
    nameField: "title",
    path: (id) => `avif/series/${id}.avif`,
    width: 600,
    height: 900,
    hasBackup: true,
  },
  dubbers: {
    select: "id,name,img",
    nameField: "name",
    path: (id) => `avif/dubbers/${id}.avif`,
    width: 400,
    height: 400,
    hasBackup: false,
  },
};

if (!SERVICE_KEY) {
  console.error("SUPABASE_SERVICE_ROLE_KEY is required (service role key — never commit it)");
  process.exit(1);
}

const sbHeaders = () => ({ apikey: SERVICE_KEY, Authorization: "Bearer " + SERVICE_KEY, Accept: "application/json" });
const isMissingColumn = (status, bodyText) => status === 400 && /42703|backup_img/i.test(String(bodyText || ""));

// Per-table flag: whether backup_img column exists (movies/series yes, dubbers no)
const tableHasBackup = { movies: true, series: true, dubbers: false };

async function fetchRows(table) {
  const cfg = TABLES[table];
  const useBackup = tableHasBackup[table];
  const sel = useBackup ? cfg.select : cfg.select.replace(",backup_img", "");
  const filter = "&img=not.is.null&img=not.ilike." + encodeURIComponent("%.avif");
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}?select=${sel}${filter}&order=id.asc&limit=${ROUND_LIMIT}`, {
    headers: sbHeaders(),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!r.ok) {
    const bodyText = await r.text().catch(() => "");
    if (useBackup && tableHasBackup[table] && isMissingColumn(r.status, bodyText)) {
      tableHasBackup[table] = false;
      return fetchRows(table);
    }
    throw new Error(`${table} fetch failed: HTTP ${r.status} ${bodyText.slice(0, 200)}`);
  }
  const rows = await r.json();
  if (!Array.isArray(rows)) return [];
  return rows.filter((r2) => r2 && r2.id).map((r2) => ({ ...r2, __table: table }));
}

async function patchRow(row, patch) {
  const url = `${SUPABASE_URL}/rest/v1/${row.__table}?id=eq.${encodeURIComponent(row.id)}`;
  const headers = { ...sbHeaders(), "Content-Type": "application/json", Prefer: "return=minimal" };
  let res = await fetch(url, { method: "PATCH", headers, body: JSON.stringify(patch), signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok && patch.backup_img !== undefined) {
    const bodyText = await res.text().catch(() => "");
    if (isMissingColumn(res.status, bodyText)) {
      tableHasBackup[row.__table] = false;
      delete patch.backup_img;
      res = await fetch(url, { method: "PATCH", headers, body: JSON.stringify(patch), signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    }
  }
  if (!res.ok) {
    const bodyText = await res.text().catch(() => "");
    throw new Error(`DB update failed: HTTP ${res.status} ${bodyText.slice(0, 200)}`);
  }
}

async function convertRow(row) {
  const cfg = TABLES[row.__table];
  const src = String(row.img || "").trim();
  if (!src) return { skipped: true, id: row.id };
  const dl = await fetch(src, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; CamaflixPosterBot/1.0)", Accept: "image/*,*/*;q=0.8" },
    redirect: "follow",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!dl.ok) throw new Error(`image download HTTP ${dl.status}`);
  const buf = Buffer.from(await dl.arrayBuffer());
  if (buf.length < 512) throw new Error(`image too small (${buf.length} bytes)`);
  const avif = await sharp(buf)
    .rotate()
    .resize(cfg.width, cfg.height, { fit: "cover", position: "centre" })
    .avif({ quality: AVIF_QUALITY, effort: AVIF_EFFORT })
    .toBuffer();
  const path = cfg.path(row.id);
  const name = row[cfg.nameField] || `id:${row.id}`;
  if (DRY) return { dry: true, id: row.id, title: name, path, bytes: avif.length };
  const up = await fetch(`${SUPABASE_URL}/storage/v1/object/posters/${path}`, {
    method: "POST",
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "image/avif",
      "x-upsert": "true",
      CacheControl: "31536000",
    },
    body: avif,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!up.ok) {
    let msg = `HTTP ${up.status}`;
    try { const j = await up.json(); if (j && j.message) msg = j.message; } catch (e) {}
    throw new Error(`storage upload failed: ${msg}`);
  }
  const publicUrl = `${SUPABASE_URL}/storage/v1/object/public/posters/${path}`;
  const patch = { img: publicUrl };
  if (cfg.hasBackup && tableHasBackup[row.__table] && !String(row.backup_img || "").trim() && src) patch.backup_img = src;
  await patchRow(row, patch);
  return { converted: true, id: row.id, title: name, url: publicUrl };
}

async function main() {
  const started = Date.now();
  const summary = { converted: 0, dry: 0, skipped: 0, errors: [], rounds: 0 };
  console.log(`[avif] start ${DRY ? "(DRY RUN)" : ""} — limit ${ROUND_LIMIT}/table/round, budget ${TIME_BUDGET_MS / 60000} min`);
  console.log(`[avif] tables: ${Object.keys(TABLES).join(", ")}`);

  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (Date.now() - started > TIME_BUDGET_MS) {
      console.log(`[avif] time budget reached after round ${round}`);
      break;
    }
    const queue = [];
    for (const table of Object.keys(TABLES)) {
      queue.push(...(await fetchRows(table)));
    }
    if (!queue.length) {
      console.log(`[avif] all tables fully converted after ${round} round(s)`);
      break;
    }
    summary.rounds = round + 1;
    console.log(`[avif] round ${round + 1}: ${queue.length} row(s) queued`);
    const workers = Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
      while (queue.length) {
        if (Date.now() - started > TIME_BUDGET_MS) return;
        const row = queue.shift();
        try {
          const result = await convertRow(row);
          if (result.converted) summary.converted++;
          else if (result.dry) summary.dry++;
          else summary.skipped++;
        } catch (err) {
          if (summary.errors.length < 50) summary.errors.push({ id: row.id, table: row.__table, title: row[TABLES[row.__table].nameField], error: err.message });
        }
      }
    });
    await Promise.all(workers);
  }

  console.log(`[avif] done: ${JSON.stringify({ converted: summary.converted, dry: summary.dry, skipped: summary.skipped, rounds: summary.rounds, errors: summary.errors.length })}`);
  if (summary.errors.length) console.log(`[avif] error sample: ${JSON.stringify(summary.errors.slice(0, 10), null, 2)}`);
  if (summary.errors.length >= 50) console.log("[avif] further errors omitted (capped at 50)");
}

main().catch((err) => {
  console.error("[avif] fatal:", err);
  process.exit(1);
});
