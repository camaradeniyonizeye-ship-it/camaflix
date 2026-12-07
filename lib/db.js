/* Supabase REST access + short in-memory cache. Every page is server-rendered
   from here and edge-cached (s-maxage=60), so the DB is hit at most once per
   minute per instance per query — the agasobanuyenow pattern of serving
   everyone from cache instead of querying per visitor. */

const SUPABASE_URL = process.env.SUPABASE_URL || "https://tawnugozqkjukpchjehd.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || "sb_publishable_yVYvE080G-suCy5cmjFPkw_iWxaKrGD";

const UA = { apikey: SUPABASE_KEY, Authorization: "Bearer " + SUPABASE_KEY, "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36" };

const CACHE = new Map();
const CACHE_MS = 60 * 1000;

function cacheGet(key) {
  const hit = CACHE.get(key);
  if (hit && Date.now() - hit.t < CACHE_MS) return hit.v;
  if (hit) CACHE.delete(key);
  return null;
}

async function rest(table, params) {
  const qs = new URLSearchParams(params).toString().replace(/\+/g, "%20");
  const key = table + "?" + qs;
  const hit = cacheGet(key);
  if (hit) return hit;
  const r = await fetch(SUPABASE_URL + "/rest/v1/" + key, { headers: UA });
  if (!r.ok) throw new Error("Supabase " + r.status);
  const rows = await r.json();
  if (CACHE.size > 200) CACHE.clear();
  CACHE.set(key, { t: Date.now(), v: rows });
  return rows;
}

const COLS = "id,title,type,year,genre,country,dubber,rating,views,img,desc,watchUrl,downloadUrl,downloadOverride,telegramUrl,trailer,coming_soon,episodes,created_at";

function byNewest(a, b) {
  return String(b.created_at || "").localeCompare(String(a.created_at || "")) || (b.id || 0) - (a.id || 0);
}

async function latest(limit, type) {
  const params = { select: COLS, order: "created_at.desc", limit: String(limit || 24) };
  if (type) params.type = "eq." + type;
  return rest("movies", params);
}

/* Catalog page: optional type / genre / year / dubber-slug / search, with
   offset pagination. Supabase does the filtering server-side. */
async function catalog(opts) {
  const o = opts || {};
  const limit = Math.min(Math.max(parseInt(o.limit, 10) || 24, 1), 48);
  const page = Math.max(parseInt(o.page, 10) || 1, 1);
  const offset = (page - 1) * limit;
  const params = { select: COLS, order: "created_at.desc", limit: String(limit + 1), offset: String(offset) };
  if (o.type) params.type = "eq." + o.type;
  if (o.genre) params.genre = "ilike.*" + o.genre + "*";
  if (o.year) params.year = "eq." + o.year;
  if (o.q) params.title = "ilike.*" + o.q + "*";
  let rows = await rest("movies", params);
  const more = rows.length > limit;
  if (more) rows = rows.slice(0, limit);
  return { rows, page, limit, more };
}

/* All rows sharing a normalized title — these are the dubber variants that
   become the pills on the watch page. */
async function titleGroup(title) {
  const rows = await rest("movies", { select: COLS, title: "ilike." + title, order: "created_at.desc", limit: "50" });
  return rows;
}

async function byId(id) {
  const rows = await rest("movies", { select: COLS, id: "eq." + id, limit: "1" });
  return rows[0] || null;
}

async function bySlugTitle(slugTitle) {
  const rows = await rest("movies", { select: COLS, title: "ilike." + slugTitle, order: "created_at.desc", limit: "50" });
  return rows;
}

async function byDubber(dubber) {
  return rest("movies", { select: COLS, dubber: "ilike." + dubber, order: "created_at.desc", limit: "200" });
}

/* Hero slideshow rows: recent titles that actually have a poster + playable stream. */
async function heroRows() {
  const rows = await latest(60);
  return rows.filter(m => m.img && (m.watchUrl || m.downloadUrl) && !m.coming_soon).slice(0, 6);
}

/* Dubber roster for the abasobanuzi page: distinct dubbers with a title count. */
async function dubberRoster() {
  const rows = await rest("movies", { select: "dubber,title", limit: "2000" });
  const map = new Map();
  for (const r of rows) {
    const name = String(r.dubber || "").trim();
    if (!name) continue;
    const k = name.replace(/\s+/g, "").toLowerCase();
    if (!map.has(k)) map.set(k, { name, count: 0 });
    map.get(k).count++;
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}

module.exports = { rest, latest, catalog, titleGroup, byId, bySlugTitle, byDubber, heroRows, dubberRoster, byNewest };
