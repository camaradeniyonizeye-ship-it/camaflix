// --- SUPABASE CONFIGURATION ---
// Public catalog reads use /api/catalog. Direct Supabase access is enabled only
// when a page explicitly provides runtime credentials.
const SUPABASE_URL = (typeof window !== "undefined" && (window.__SUPABASE_URL__ || (window.__CF_SUPABASE__ && window.__CF_SUPABASE__.url))) || "";
const SUPABASE_KEY = (typeof window !== "undefined" && (window.__SUPABASE_KEY__ || (window.__CF_SUPABASE__ && window.__CF_SUPABASE__.key))) || "";

function isOwnerPortalPage() {
  return typeof window !== "undefined" && (window.__OWNER_PORTAL__ === true || /\/admin(?:\.html)?$/.test(window.location.pathname));
}

let _supabase = null;
try {
  if (SUPABASE_URL && SUPABASE_KEY && typeof supabase !== "undefined") {
    _supabase = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  }
} catch (e) {
  console.warn("Supabase init failed, using default catalog.");
}

/* Zero-dependency fallback client: if the supabase-js CDN script ever fails,
   is slow, or is blocked, the site STILL talks to the database directly over
   PostgREST - so the catalog always matches the DB and never degrades to the
   offline sample. Implements exactly the subset the app uses: from(), rpc(),
   select/eq/neq/in/order/range/limit, insert/upsert/update/delete chains. */
function camaflixRestFallback() {
  const REST = SUPABASE_URL + "/rest/v1/";
  const enc = (v) => encodeURIComponent(String(v));
  function inList(v) {
    const arr = Array.isArray(v) ? v : [v];
    return "(" + arr.map(x => '"' + String(x).replace(/"/g, '\\"') + '"').join(",") + ")";
  }
  function from(table) {
    const st = { select: "*", filters: [], order: "", rangeStart: null, rangeEnd: null, limitN: null, count: null, head: false };
    function buildUrl() {
      let url = REST + table + "?select=" + encodeURIComponent(st.select);
      st.filters.forEach(f => { url += "&" + f; });
      if (st.order) url += "&order=" + encodeURIComponent(st.order);
      if (st.limitN != null) url += "&limit=" + st.limitN;
      return url;
    }
    async function run(method, body, preferExtra) {
      try {
        const headers = { apikey: SUPABASE_KEY, Authorization: "Bearer " + SUPABASE_KEY, "Content-Type": "application/json" };
        const prefer = [];
        if (st.count) prefer.push("count=" + st.count);
        if (preferExtra) prefer.push(preferExtra);
        if (prefer.length) headers.Prefer = prefer.join(",");
        if (st.rangeStart != null) {
          headers.Range = st.rangeStart + "-" + (st.rangeEnd == null ? "" : st.rangeEnd);
          headers["Range-Unit"] = "items";
        }
        const r = await fetch(buildUrl(), {
          method: method || "GET",
          headers,
          body: body != null ? JSON.stringify(body) : undefined
        });
        const text = await r.text();
        let data = [];
        try { data = text ? JSON.parse(text) : []; } catch (eP) { data = []; }
        const out = { data, error: r.ok ? null : { message: String(text).slice(0, 300), status: r.status }, status: r.status };
        if (st.count) {
          const cr = r.headers.get("content-range") || "";
          const tot = parseInt((cr.split("/")[1] || "0"), 10);
          out.count = isNaN(tot) ? 0 : tot;
          if (st.head) out.data = [];
        }
        return out;
      } catch (eNet) {
        return { data: null, error: { message: String(eNet.message || eNet) } };
      }
    }
    const q = {
      select(cols, opts) {
        st.select = cols || "*";
        if (opts) { st.count = opts.count || null; st.head = !!opts.head; }
        return q;
      },
      eq(c, v) { st.filters.push(c + "=eq." + enc(v)); return q; },
      neq(c, v) { st.filters.push(c + "=neq." + enc(v)); return q; },
      gt(c, v) { st.filters.push(c + "=gt." + enc(v)); return q; },
      lt(c, v) { st.filters.push(c + "=lt." + enc(v)); return q; },
      gte(c, v) { st.filters.push(c + "=gte." + enc(v)); return q; },
      lte(c, v) { st.filters.push(c + "=lte." + enc(v)); return q; },
      in(c, v) { st.filters.push(c + "=in." + inList(v)); return q; },
      contains(c, v) { st.filters.push(c + "=cs." + (Array.isArray(v) ? inList(v) : enc(v))); return q; },
      order(c, o) { st.order = c + "." + (o && o.ascending === false ? "desc" : "asc"); return q; },
      range(a, b) { st.rangeStart = a; st.rangeEnd = b; return q; },
      limit(n) { st.limitN = n; return q; },
      insert(rows, opts) { return writer("POST", rows, opts && opts.onConflict ? "resolution=merge-duplicates" : null); },
      upsert(rows) { return writer("POST", rows, "resolution=merge-duplicates"); },
      update(patch) { return writer("PATCH", patch, null); },
      delete() { return writer("DELETE", null, null); },
      then(onF, onR) { return run("GET", null).then(onF, onR); },
      catch(onR) { return run("GET", null).then(x => x, onR); }
    };
    function writer(method, rows, preferExtra) {
      const w = {
        select(cols) { st.select = cols || "*"; return w; },
        eq(c, v) { st.filters.push(c + "=eq." + enc(v)); return w; },
        then(onF, onR) { return run(method, rows, preferExtra).then(onF, onR); },
        catch(onR) { return run(method, rows, preferExtra).then(x => x, onR); }
      };
      return w;
    }
    return q;
  }
  return {
    from,
    rpc() { return Promise.resolve({ data: null, error: null }); },
    storage: {
      from() {
        return { upload() { return Promise.resolve({ data: null, error: { message: "Storage needs the full Supabase client - reload to enable." } }); } };
      }
    }
  };
}
if (!_supabase && SUPABASE_URL && SUPABASE_KEY) {
  try { _supabase = camaflixRestFallback(); } catch (eRF) { _supabase = null; }
}

/* ===== ACTIVE READ LOAD-BALANCING (sticky per session) =====
   Each visitor session gets ONE deterministic primary read server across all
   configured Supabase nodes (Server 1 + mirrors) instead of defaulting 100%
   of traffic to Server 1. Selection is weighted-random but stable: hashed
   from the device id, remembered in sessionStorage, re-picked only when the
   assigned node errors (it is benched for 10 minutes and the next node takes
   over). Node list comes from window.__CF_SUPABASE__.readNodes (injected
   server-side from NEXT_PUBLIC_READ_NODES — publishable keys ONLY, never
   service keys); until mirror publishable keys are configured the list holds
   Server 1 alone and behavior is unchanged. Mirror nodes carry schema:"lower"
   (their link columns are lowercase) and rows are shaped back to camelCase. */
const CF_CANONICAL_FIELDS = ["id","title","type","year","genre","genres","country","countries","dubber","rating","views","img","trailer","coming_soon","created_at","desc","watchUrl","downloadUrl","downloadOverride","telegramUrl","vipUrl","episodes"];
const CF_LOWER_FIELDS = "id,title,type,year,genre,genres,country,countries,dubber,rating,views,img,trailer,coming_soon,created_at,\"desc\",watchurl,downloadurl,downloadoverride,telegramurl,vip_url,episodes";
const CF_NODE_DOWN_MS = 10 * 60 * 1000;

function cfReadNodes() {
  const injected = (typeof window !== "undefined" && window.__CF_SUPABASE__ && window.__CF_SUPABASE__.readNodes) || [];
  const nodes = (Array.isArray(injected) ? injected : []).filter(n => n && n.url && n.key);
  const hasPrimary = nodes.some(n => n.primary);
  if (!hasPrimary && SUPABASE_URL && SUPABASE_KEY) nodes.unshift({ name: "server1", url: SUPABASE_URL, key: SUPABASE_KEY, schema: "camel", primary: true, weight: 2 });
  return nodes;
}

function cfNodeDownMap() {
  try { return JSON.parse(sessionStorage.getItem("camaflix_read_node_down") || "{}") || {}; } catch (e) { return {}; }
}

function cfIsDown(name, downMap) {
  const until = Number((downMap || {})[name]) || 0;
  return until > Date.now();
}

function cfOrderedReadNodes() {
  const nodes = cfReadNodes().filter(n => !cfIsDown(n.name, cfNodeDownMap()));
  if (!nodes.length) return cfReadNodes();
  const total = nodes.reduce((s, n) => s + Math.max(1, Number(n.weight) || 1), 0);
  let h = 2166136261;
  const seed = (typeof deviceId === "function" ? deviceId() : "anon");
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  let tick = total ? (h % total) : 0;
  const ordered = [];
  for (const n of nodes) { tick -= Math.max(1, Number(n.weight) || 1); if (tick < 0) { ordered.push(n); break; } }
  for (const n of nodes) if (ordered.indexOf(n) === -1) ordered.push(n);
  return ordered;
}

function cfShapeRows(rows) {
  if (!Array.isArray(rows) || !rows.length) return rows || [];
  const lower = ["watchurl", "downloadurl", "downloadoverride", "telegramurl", "vip_url"];
  if (!lower.some(k => Object.prototype.hasOwnProperty.call(rows[0], k))) return rows;
  return rows.map(row => {
    const lk = {};
    for (const k of Object.keys(row)) lk[k.toLowerCase()] = k;
    const out = {};
    for (const f of CF_CANONICAL_FIELDS) { const src = lk[f.toLowerCase()]; if (src !== undefined) out[f] = row[src]; }
    for (const k of Object.keys(row)) if (out[k] === undefined && lk[k] === k) out[k] = row[k];
    return out;
  });
}

/* Balanced single-page read: returns { rows, node } from the session's
   assigned node, falling over to the next node on error (failed nodes are
   benched for 10 minutes). table, fields (camelCase select string), order
   ("id.desc.nullslast"), from/to (Range window), filters ({col: value}). */
async function cfBalancedPage(table, fields, order, from, to, filters) {
  const down = cfNodeDownMap();
  const ordered = cfOrderedReadNodes();
  const errors = [];
  for (const n of ordered) {
    try {
      const p = new URLSearchParams();
      /* Lowercase-schema mirrors use lowercase column names and are shaped
         back to the primary's field names. */
      p.set("select", n.schema === "lower" ? CF_LOWER_FIELDS : (fields || CF_CANONICAL_FIELDS.join(",")));
      if (order) p.set("order", order);
      for (const c in (filters || {})) p.set(c + "=eq", String(filters[c]));
      const r = await fetch(n.url + "/rest/v1/" + table + "?" + p.toString(), {
        headers: {
          apikey: n.key,
          Authorization: "Bearer " + n.key,
          Range: from + "-" + to,
          Prefer: "count=exact"
        },
        signal: AbortSignal.timeout(15000)
      });
      if (!r.ok) throw new Error(n.name + " HTTP " + r.status);
      const rows = await r.json();
      if (!Array.isArray(rows)) throw new Error(n.name + " bad payload");
      try { sessionStorage.setItem("camaflix_read_node", n.name); } catch (e) {}
      return { rows: cfShapeRows(rows), node: n.name };
    } catch (e) {
      errors.push(e.message);
      down[n.name] = Date.now() + CF_NODE_DOWN_MS;
      try { sessionStorage.setItem("camaflix_read_node_down", JSON.stringify(down)); } catch (e2) {}
    }
  }
  throw new Error("All read nodes failed: " + errors.join(" | "));
}

/* Self-heal when the supabase-js CDN script failed to load (slow/blocked CDN on
   a first visit): without it the whole pageview falls back to the local-only
   catalog and the cloud movies appear only after a manual refresh. Retry from
   pinned/fallback CDNs, then re-run the cloud loads on the same pageview. */
(function ensureSupabaseJs() {
  if (_supabase || !SUPABASE_URL || !SUPABASE_KEY) return;
  var SOURCES = [
    "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/dist/umd/supabase.min.js",
    "https://unpkg.com/@supabase/supabase-js@2/dist/umd/supabase.min.js"
  ];
  var idx = 0;
  function ready() {
    if (_supabase || typeof supabase === "undefined") return;
    try { _supabase = supabase.createClient(SUPABASE_URL, SUPABASE_KEY); } catch (e) { return; }
    try { if (typeof loadMoviesFromCloud === "function") loadMoviesFromCloud(); } catch (e1) {}
    try { if (typeof loadDubbersFromCloud === "function") loadDubbersFromCloud(); } catch (e2) {}
    try { if (typeof loadEngagementFromCloud === "function") loadEngagementFromCloud(); } catch (e3) {}
  }
  function next() {
    if (_supabase || typeof supabase !== "undefined") return ready();
    if (idx >= SOURCES.length) return;
    var s = document.createElement("script");
    s.src = SOURCES[idx++];
    s.onload = ready;
    s.onerror = next;
    document.head.appendChild(s);
  }
  setTimeout(function () { if (!_supabase) next(); }, 2500);
})();

let MOVIES = [];
let COMMENTS = JSON.parse(localStorage.getItem("camaflix_comments_v17")) || [];
let CLOUD_COMMENTS = [];
let CLOUD_RATINGS = [];
let LIKE_COUNTS = {};
let LIKED_SET = new Set();

function deviceId() {
  let d = localStorage.getItem("camaflix_device_id");
  if (!d) {
    d = "dev_" + Date.now() + "_" + Math.random().toString(36).slice(2, 10);
    localStorage.setItem("camaflix_device_id", d);
  }
  return d;
}

function displayRating(m) {
  const list = CLOUD_RATINGS.filter(r => r.movie === (m.title || ""));
  if (!list.length) return { avg: Math.round((m.rating || 8.9) * 10) / 10, count: 0 };
  const avg = list.reduce((s, r) => s + (r.value || 0), 0) / list.length;
  return { avg: Math.round(avg * 10) / 10, count: list.length };
}
let VIP_SUBSCRIBERS = JSON.parse(localStorage.getItem("camaflix_vip_subs_v4")) || [
  {id: 1, name: "Jean Bosco (0781234567)", pass: "Weekly Pass (2,000 RWF)", amount: "2,000 RWF", expires: "2026-11-21"},
  {id: 2, name: "Aline Uwase (0798765432)", pass: "Monthly Pass (4,000 RWF)", amount: "4,000 RWF", expires: "2026-12-14"}
];
let GRANTS = JSON.parse(localStorage.getItem("camaflix_grants_v4")) || [
  {id: 1, user: "Camarade (Owner)", role: "Full Admin Publisher", date: "2026-02-01", status: "Active"}
];
let TOKENS = JSON.parse(localStorage.getItem("camaflix_tokens_v1")) || [];
const TOKEN_PLANS = { 1: {label: "Daily Pass", amount: "500 RWF"}, 7: {label: "Weekly Pass", amount: "1,500 RWF"}, 30: {label: "Monthly VIP", amount: "3,000 RWF"}, 90: {label: "Quarterly Pro", amount: "8,000 RWF"}, 365: {label: "Annual Ultra", amount: "12,000 RWF"} };
let ADS = JSON.parse(localStorage.getItem("camaflix_ads_v1")) || [];
let editingAdId = null;
let ADMIN_LOGS = [{text: "System initialized with Edit/Download, Universal Links, & Updatable Interpreters.", date: new Date().toLocaleString()}];

const DEFAULT_DUBBERS = [
  {name: "Rocky Kimomo", rank: 1, bio: "Rwanda's celebrated movie interpreter.", img: "https://lh3.googleusercontent.com/d/1FaE8qdxkbUSJi7-1v6PQi3JT8diYbE5N=s800", isDefault: true},
  {name: "Junior Giti", rank: 2, bio: "Legendary voice interpreter.", img: "https://lh3.googleusercontent.com/d/1VeWnvHWG8fjwPeRv91hrRRKVCIYmfQkU=s800", isDefault: true},
  {name: "Sankara", rank: 3, bio: "Premier interpreter since 2012.", img: "https://lh3.googleusercontent.com/d/1dekvBZdEcAkJqJ6wKZ4J2KXBtw3kYnjk=s800", isDefault: true},
  {name: "Gaheza", rank: 4, bio: "Renowned voice interpreter.", img: "https://lh3.googleusercontent.com/d/1-wQQmWdqUqxyqiBEIfeRvh3SG4xl1e28=s800", isDefault: true},
  {name: "Savimbi", rank: 5, bio: "Iconic comedy and drama interpreter.", img: "https://lh3.googleusercontent.com/d/1AoBXF7MOGM7FjAx8N-AInzFGfDNJsIxL=s800", isDefault: true}
];

let CUSTOM_DUBBERS = JSON.parse(localStorage.getItem("camaflix_custom_dubbers_v1")) || [];
let DUBBERS = isOwnerPortalPage() ? [] : [...DEFAULT_DUBBERS, ...CUSTOM_DUBBERS];
let CLOUD_DUBBERS = [];
let DUBBER_OVERRIDES = JSON.parse(localStorage.getItem("camaflix_dubber_overrides_v1")) || {};
let editingDubberKey = null;

function dubKey(n) {
  return String(n || "").replace(/[^a-z0-9]/gi, "").toLowerCase();
}

function findDubber(name) {
  const k = dubKey(name);
  if (!k) return null;
  return DUBBERS.find(d => dubKey(d.name) === k || dubKey(d._baseName || "") === k) || null;
}

function dedupeCustomDubbers() {
  const seen = new Set();
  CUSTOM_DUBBERS = CUSTOM_DUBBERS.filter(d => {
    const k = dubKey(d.name);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  CUSTOM_DUBBERS = CUSTOM_DUBBERS.filter(d => {
    const k = dubKey(d.name);
    return ![...DEFAULT_DUBBERS, ...CLOUD_DUBBERS].some(x => dubKey(x.name) === k);
  });
  localStorage.setItem("camaflix_custom_dubbers_v1", JSON.stringify(CUSTOM_DUBBERS));
}

function isPlaceholderImg(u) {
  const v = String(u || "").trim();
  return !v || v.indexOf("icon-192") !== -1 || v.indexOf("icon-512") !== -1;
}

// Request right-sized Google CDN photos: full-size =s800 sources are heavy on
// mobile networks, so small avatars load =s96/=s200 variants instead.
function dubPhotoUrl(u, size) {
  const v = String(u || "").trim();
  const sz = parseInt(size, 10) || 400;
  if (v.indexOf("googleusercontent.com") === -1) return v;
  if (/=[shw]\d+(-[a-z0-9-]+)*$/.test(v)) return v.replace(/=[shw]\d+/, "=s" + sz);
  return v + "=s" + sz;
}
function syncDubbersList() {
  const combined = [];
  const dbOnly = isOwnerPortalPage();
  const cloudFor = k => CLOUD_DUBBERS.find(x => dubKey(x.name) === k || dubKey(x._baseName || "") === k) || null;
  const push = (entry, baseName) => {
    if (!entry || !entry.name) return;
    entry.name = canonicalDubberName(entry.name);
    const key = dubKey(canonicalDubberName(baseName || entry.name));
    if (!key) return;
    const ov = dbOnly ? null : (DUBBER_OVERRIDES[key] || DUBBER_OVERRIDES[dubKey(baseName || "")] || DUBBER_OVERRIDES[dubKey(entry.name)]);
    if (ov) {
      if (ov.name) entry.name = ov.name;
      if (ov.img) entry.img = ov.img;
      if (ov.bio) entry.bio = ov.bio;
    }
    /* Alias variants land on the same canonical entry: keep the first, but
       steal a real photo/bio from the duplicate instead of dropping it. */
    const existing = combined.find(x => dubKey(x.name) === key);
    if (existing) {
      if (isPlaceholderImg(existing.img) && !isPlaceholderImg(entry.img)) existing.img = entry.img;
      if (!String(existing.bio || "").trim() && String(entry.bio || "").trim()) existing.bio = entry.bio;
      return;
    }
    entry._baseName = canonicalDubberName(baseName || entry.name);
    entry.rank = combined.length + 1;
    combined.push(entry);
  };
  if (!dbOnly) {
    DEFAULT_DUBBERS.forEach(d => {
      const c = cloudFor(dubKey(d.name));
      if (c && c.name) {
        const merged = { ...c };
        if (isPlaceholderImg(merged.img) && !isPlaceholderImg(d.img)) merged.img = d.img;
        if (!String(merged.bio || "").trim() && d.bio) merged.bio = d.bio;
        push(merged, c._baseName || d.name);
      }
      else push({ ...d }, d.name);
    });
  }
  const source = dbOnly ? CLOUD_DUBBERS : [...CLOUD_DUBBERS, ...CUSTOM_DUBBERS];
  source.forEach(d => push({ ...d }, d._baseName || d.name));
  if (!dbOnly) localStorage.setItem("camaflix_custom_dubbers_v1", JSON.stringify(CUSTOM_DUBBERS));
  DUBBERS = combined;
  populateDubberDropdown();
  try { if (typeof syncDubberMergeSelects === "function") syncDubberMergeSelects(); } catch (eSyncMerge) {}
}

async function loadDubbersFromCloud(options) {
  const opts = options || {};
  const fresh = opts.fresh === true || isOwnerPortalPage();
  try {
    const url = "/api/dubbers" + (fresh ? "?fresh=1&refresh=" + Date.now() : "");
    const r = await fetch(url, { headers: { accept: "application/json" }, cache: fresh ? "no-store" : "default" });
    if (!r.ok) throw new Error("dubbers HTTP " + r.status);
    const payload = await r.json();
    const data = Array.isArray(payload) ? payload : (payload.items || []);
    if (!Array.isArray(data)) throw new Error("Invalid dubbers response");
    CLOUD_DUBBERS = data
      .map(r => ({ id: r.id, name: cleanCatalogName(r.name), img: r.img || "", bio: r.bio || "", rank: (typeof r.rank === "number" ? r.rank : 999), _baseName: r.base_name || "", isDefault: false }))
      .filter(d => d.name || d._baseName);
    if (!isOwnerPortalPage()) dedupeCustomDubbers();
    syncDubbersList();
    return true;
  } catch (err) {
    if (isOwnerPortalPage()) {
      CLOUD_DUBBERS = [];
      syncDubbersList();
    }
    return false;
  }
}

function populateDubberDropdown() {
  const sel = document.getElementById("mDubber");
  if (!sel) return;
  const currentVal = sel.value;
  const names = [];
  const seen = new Set();
  const add = n => {
    const c = canonicalDubberName(n);
    const k = dubKey(c);
    if (c && k && !seen.has(k)) { seen.add(k); names.push(c); }
  };
  (isOwnerPortalPage() ? DUBBERS : (CLOUD_DUBBERS || [])).forEach(d => add(d.name));
  if (!isOwnerPortalPage()) {
    MOVIES.forEach(m => {
      add(m.dubber);
      (Array.isArray(m.dubbers) ? m.dubbers : []).forEach(add);
    });
  }
  names.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  sel.innerHTML = `<option value="">All Interpreters</option>` + names.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join("");
  if (currentVal) sel.value = currentVal;
}

// --- CUSTOM GENRES & COUNTRIES (Owner Portal + Public Catalog Filters) ---
const BASE_GENRES = ["Action", "Horror", "Sci-Fi", "Comedy", "Drama", "Fantasy", "Romance", "Thriller", "Animation", "Documentary"];
let CUSTOM_GENRES = JSON.parse(localStorage.getItem("camaflix_custom_genres_v1")) || [];
const BASE_COUNTRIES = [
  {v: "Afghanistan", l: "Afghanistan"}, {v: "Albania", l: "Albania"}, {v: "Algeria", l: "Algeria"}, {v: "Andorra", l: "Andorra"}, {v: "Antigua and Barbuda", l: "Antigua and Barbuda"}, {v: "Argentina", l: "Argentina"}, {v: "Armenia", l: "Armenia"}, {v: "Australia", l: "Australia"}, {v: "Austria", l: "Austria"}, {v: "Azerbaijan", l: "Azerbaijan"}, {v: "Bahamas", l: "Bahamas"}, {v: "Bahrain", l: "Bahrain"}, {v: "Bangladesh", l: "Bangladesh"}, {v: "Barbados", l: "Barbados"}, {v: "Belarus", l: "Belarus"}, {v: "Belgium", l: "Belgium"}, {v: "Belize", l: "Belize"}, {v: "Bhutan", l: "Bhutan"}, {v: "Bolivia", l: "Bolivia"}, {v: "Bosnia and Herzegovina", l: "Bosnia and Herzegovina"}, {v: "Brazil", l: "Brazil"}, {v: "Brunei", l: "Brunei"}, {v: "Bulgaria", l: "Bulgaria"}, {v: "Burkina Faso", l: "Burkina Faso"}, {v: "Cambodia", l: "Cambodia"}, {v: "Cameroon", l: "Cameroon"}, {v: "Canada", l: "Canada"}, {v: "Chile", l: "Chile"}, {v: "China", l: "China"}, {v: "Colombia", l: "Colombia"}, {v: "Congo (Democratic Republic)", l: "Congo (Democratic Republic)"}, {v: "Costa Rica", l: "Costa Rica"}, {v: "Cote d'Ivoire (Ivory Coast)", l: "Cote d'Ivoire (Ivory Coast)"}, {v: "Croatia", l: "Croatia"}, {v: "Cuba", l: "Cuba"}, {v: "Cyprus", l: "Cyprus"}, {v: "Czech Republic (Czechia)", l: "Czech Republic (Czechia)"}, {v: "Denmark", l: "Denmark"}, {v: "Dominica", l: "Dominica"}, {v: "Dominican Republic", l: "Dominican Republic"}, {v: "Ecuador", l: "Ecuador"}, {v: "Egypt", l: "Egypt"}, {v: "El Salvador", l: "El Salvador"}, {v: "Estonia", l: "Estonia"}, {v: "Ethiopia", l: "Ethiopia"}, {v: "Fiji", l: "Fiji"}, {v: "Finland", l: "Finland"}, {v: "France", l: "France"}, {v: "Georgia", l: "Georgia"}, {v: "Germany", l: "Germany"}, {v: "Ghana", l: "Ghana"}, {v: "Greece", l: "Greece"}, {v: "Grenada", l: "Grenada"}, {v: "Guatemala", l: "Guatemala"}, {v: "Guyana", l: "Guyana"}, {v: "Haiti", l: "Haiti"}, {v: "Honduras", l: "Honduras"}, {v: "Hungary", l: "Hungary"}, {v: "Iceland", l: "Iceland"}, {v: "India", l: "India"}, {v: "Indonesia", l: "Indonesia"}, {v: "Iran", l: "Iran"}, {v: "Iraq", l: "Iraq"}, {v: "Ireland", l: "Ireland"}, {v: "Israel", l: "Israel"}, {v: "Italy", l: "Italy"}, {v: "Jamaica", l: "Jamaica"}, {v: "Japan", l: "Japan"}, {v: "Jordan", l: "Jordan"}, {v: "Kazakhstan", l: "Kazakhstan"}, {v: "Kenya", l: "Kenya"}, {v: "Kiribati", l: "Kiribati"}, {v: "Kuwait", l: "Kuwait"}, {v: "Kyrgyzstan", l: "Kyrgyzstan"}, {v: "Laos", l: "Laos"}, {v: "Latvia", l: "Latvia"}, {v: "Lebanon", l: "Lebanon"}, {v: "Liechtenstein", l: "Liechtenstein"}, {v: "Lithuania", l: "Lithuania"}, {v: "Luxembourg", l: "Luxembourg"}, {v: "Malaysia", l: "Malaysia"}, {v: "Maldives", l: "Maldives"}, {v: "Mali", l: "Mali"}, {v: "Malta", l: "Malta"}, {v: "Marshall Islands", l: "Marshall Islands"}, {v: "Mexico", l: "Mexico"}, {v: "Micronesia", l: "Micronesia"}, {v: "Moldova", l: "Moldova"}, {v: "Monaco", l: "Monaco"}, {v: "Mongolia", l: "Mongolia"}, {v: "Montenegro", l: "Montenegro"}, {v: "Morocco", l: "Morocco"}, {v: "Mozambique", l: "Mozambique"}, {v: "Myanmar (Burma)", l: "Myanmar (Burma)"}, {v: "Nauru", l: "Nauru"}, {v: "Nepal", l: "Nepal"}, {v: "Netherlands", l: "Netherlands"}, {v: "New Zealand", l: "New Zealand"}, {v: "Nicaragua", l: "Nicaragua"}, {v: "Nigeria", l: "Nigeria"}, {v: "North Korea", l: "North Korea"}, {v: "North Macedonia", l: "North Macedonia"}, {v: "Norway", l: "Norway"}, {v: "Oman", l: "Oman"}, {v: "Pakistan", l: "Pakistan"}, {v: "Palau", l: "Palau"}, {v: "Palestine", l: "Palestine"}, {v: "Panama", l: "Panama"}, {v: "Papua New Guinea", l: "Papua New Guinea"}, {v: "Paraguay", l: "Paraguay"}, {v: "Peru", l: "Peru"}, {v: "Philippines", l: "Philippines"}, {v: "Poland", l: "Poland"}, {v: "Portugal", l: "Portugal"}, {v: "Qatar", l: "Qatar"}, {v: "Romania", l: "Romania"}, {v: "Russia", l: "Russia"}, {v: "Rwanda", l: "Rwanda"}, {v: "Saint Kitts and Nevis", l: "Saint Kitts and Nevis"}, {v: "Saint Lucia", l: "Saint Lucia"}, {v: "Saint Vincent and the Grenadines", l: "Saint Vincent and the Grenadines"}, {v: "Samoa", l: "Samoa"}, {v: "San Marino", l: "San Marino"}, {v: "Saudi Arabia", l: "Saudi Arabia"}, {v: "Senegal", l: "Senegal"}, {v: "Serbia", l: "Serbia"}, {v: "Singapore", l: "Singapore"}, {v: "Slovakia", l: "Slovakia"}, {v: "Slovenia", l: "Slovenia"}, {v: "Solomon Islands", l: "Solomon Islands"}, {v: "South Africa", l: "South Africa"}, {v: "South Korea", l: "South Korea"}, {v: "Spain", l: "Spain"}, {v: "Sri Lanka", l: "Sri Lanka"}, {v: "Suriname", l: "Suriname"}, {v: "Sweden", l: "Sweden"}, {v: "Switzerland", l: "Switzerland"}, {v: "Syria", l: "Syria"}, {v: "Taiwan", l: "Taiwan"}, {v: "Tajikistan", l: "Tajikistan"}, {v: "Tanzania", l: "Tanzania"}, {v: "Thailand", l: "Thailand"}, {v: "Timor-Leste", l: "Timor-Leste"}, {v: "Tonga", l: "Tonga"}, {v: "Trinidad and Tobago", l: "Trinidad and Tobago"}, {v: "Tunisia", l: "Tunisia"}, {v: "Turkey", l: "Turkey"}, {v: "Turkmenistan", l: "Turkmenistan"}, {v: "Tuvalu", l: "Tuvalu"}, {v: "Uganda", l: "Uganda"}, {v: "Ukraine", l: "Ukraine"}, {v: "United Arab Emirates", l: "United Arab Emirates"}, {v: "UK", l: "United Kingdom (UK)"}, {v: "USA", l: "United States (USA)"}, {v: "Uruguay", l: "Uruguay"}, {v: "Uzbekistan", l: "Uzbekistan"}, {v: "Vanuatu", l: "Vanuatu"}, {v: "Vatican City", l: "Vatican City"}, {v: "Venezuela", l: "Venezuela"}, {v: "Vietnam", l: "Vietnam"}, {v: "Yemen", l: "Yemen"}, {v: "Zimbabwe", l: "Zimbabwe"}, {v: "Kosovo", l: "Kosovo"}
];
let CUSTOM_COUNTRIES = JSON.parse(localStorage.getItem("camaflix_custom_countries_v1")) || [];

function cleanCatalogName(v) {
  return String(v || "").replace(/\s+/g, " ").trim();
}

/* CANONICAL DUBBER ALIASES: spelling variants that all mean the same
   interpreter. The roster, counts, filters and cards treat every alias as
   its canonical name; movie rows stay untouched (use Merge in the portal
   for a permanent DB rewrite). Add new families here as they appear. */
const DUBBER_ALIAS_GROUPS = [
  { canonical: "Remmy Debande", aliases: ["Remy", "Remmy", "Remmy Debande", "Remy Debande"] },
  { canonical: "Rocky Kimomo", aliases: ["Rocky", "Rock Kimomo", "Rocky Kimono", "Rocky Kimomo"] },
  { canonical: "Junior Giti", aliases: ["Junior", "Junior Giti"] },
  { canonical: "Sankara The Premier", aliases: ["Sankara", "Sankara The Premier"] },
  { canonical: "Siniya", aliases: ["Siniya", "Seniya", "Senior Siniya", "Siniya Kwifarashi", "Senior Kwifarashi", "Siniya Saga"] },
  { canonical: "Saga Mwiza", aliases: ["Saga", "Saga Mwiza"] },
  { canonical: "Dylan Kabaka", aliases: ["Dylan", "Dylan Kabaka"] },
  { canonical: "Didier", aliases: ["Di", "Didier"] },
  { canonical: "Mussa Savimbi", aliases: ["Savimbi", "Mussa Savimbi"] },
  { canonical: "B The Great", aliases: ["B The Great", "B.The Great"] }
];

function canonicalDubberName(name) {
  const raw = String(name || "").replace(/\s+/g, " ").trim();
  const k = raw.toLowerCase().replace(/[^a-z0-9]+/g, "");
  if (!k) return raw;
  for (const g of DUBBER_ALIAS_GROUPS) {
    if (g.aliases.some(a => a.toLowerCase().replace(/[^a-z0-9]+/g, "") === k)) return g.canonical;
  }
  return raw;
}

/* "Auto word caps": capitalize each word except minor English connectors
   (unless first or last word). Shared with the server helper in lib/layout.js
   so Owner-Portal saves and rendered titles display identically. */
const TITLE_MINOR_WORDS = ["of", "the", "and", "in", "to", "a", "an", "for", "on", "at", "by"];
function toTitleCase(str) {
  const words = String(str == null ? "" : str).replace(/\s+/g, " ").trim().split(" ");
  let prevEndsColon = false;
  return words.map((w, i) => {
    const lower = w.toLowerCase();
    const first = i === 0 || prevEndsColon;
    prevEndsColon = /:\s*$/.test(w);
    if (!first && i !== words.length - 1 && TITLE_MINOR_WORDS.includes(lower)) return lower;
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  }).join(" ");
}

/* DISPLAY-ONLY title cleaner: some catalog rows carry the interpreter's name
   or a price/season tag inside the title ("Triada 2 - Junior", "Beast by
   Gaheza", "John Wick 4 Rocky 500 Frw", "The Continental 3 Final"). The
   dubber already has its own pill everywhere, so trim these suffixes for
   display. NEVER use for slugs/URLs: movieSlugFor keeps the raw title so
   existing links and SEO keep working. Permanent DB renames happen via the
   Owner Studio edit form. Shared with the server helper in lib/layout.js. */
const DUBBER_TITLE_PHRASES = ["rocky kimomo", "junior giti", "dylan kabaka", "mussa savimbi", "vj tcr", "b the great", "lee creator", "b.man"];
const DUBBER_TITLE_WORDS = ["rocky", "kimomo", "junior", "giti", "siniya", "seniya", "gaheza", "savimbi", "mussa", "sankara", "yanga", "nkuba", "hakim", "kappo", "fazzo", "caleb", "mungeli", "dylan", "kabaka", "didier", "sikov", "skov", "tcr"];
const DUBBER_TITLE_BY_EXTRA = ["perfect", "pk", "kim", "senior", "bruce", "saga", "rock"];
const DUBBER_TITLE_ANY = DUBBER_TITLE_PHRASES.concat(DUBBER_TITLE_WORDS, DUBBER_TITLE_BY_EXTRA).join("|");
const DUBBER_TITLE_BARE = DUBBER_TITLE_PHRASES.concat(DUBBER_TITLE_WORDS).join("|");

function trimDubberFromTitle(raw) {
  let t = String(raw == null ? "" : raw).replace(/\s+/g, " ").trim();
  if (!t) return t;
  for (let i = 0; i < 5; i++) {
    const before = t;
    t = t.replace(new RegExp("\\s*[-\\u2013\\u2014:]*\\s*\\d{2,6}\\s*frw\\s*$", "i"), "");
    t = t.replace(new RegExp("\\s+by\\s+(" + DUBBER_TITLE_ANY + ")\\s*$", "i"), "");
    t = t.replace(new RegExp("\\s*[-\\u2013\\u2014:]\\s*(" + DUBBER_TITLE_BARE + ")\\s*$", "i"), "");
    t = t.replace(new RegExp("\\s+(" + DUBBER_TITLE_BARE + ")\\s*$", "i"), "");
    t = t.replace(/\s*[-\u2013\u2014]*\s*(\d+)\s*(?:final|finale)\s*$/i, " $1");
    t = t.replace(/\s+[-\u2013\u2014:]\s*$/, "").trim();
    if (t === before) break;
  }
  return t || String(raw == null ? "" : raw).trim();
}

/* SEASON / PART GROUPING (display-only): episode-numbered series rows
   ("Triada 2 - Junior" -> "Triada" + "Episode 2") and letter-part movie rows
   ("Mumbai Saga B" -> "Mumbai Saga" + "Part B") parent under their base
   title with a badge instead of posing as standalone titles. Conservative
   on purpose so real titles stay intact: the numeric marker must follow a
   separator (so "Blade Runner 2099" and "The 100" never match), the series
   base must contain a letter, and a bare part letter needs a 2+ word base
   (so "Plan B" and "Super 8" never match). Shared with lib/layout.js. */
function titleGroupOf(raw, type) {
  const t = trimDubberFromTitle(raw);
  const isSeries = String(type || "").toLowerCase() === "series";
  let m = t.match(/^(.+?)(?:\s*[-:–—]\s*|\s+)(?:season\s*0*(\d{1,2})|s0*(\d{1,2}))(?:\s*[-:–—]\s*|\s+)[\(\[]?(?:pt\.?|part)\s*0*(\d{1,2})[\)\]]?\s*$/i);
  if (m && /[a-z]/i.test(m[1])) return { base: m[1].trim(), badge: "Part " + parseInt(m[4], 10) };
  m = t.match(/^(.+?)(?:\s*[-:–—]\s*|\s+)(?:season\s*0*(\d{1,2})|s0*(\d{1,2}))\s*$/i);
  if (isSeries && m && /[a-z]/i.test(m[1]) && !/^(?:the|a|an)$/i.test(m[1].trim())) {
    return { base: m[1].replace(/[\s\-\u2013\u2014:]+$/, ""), badge: "Season " + parseInt(m[2] || m[3], 10) };
  }
  m = t.match(/^(.+?)[\s\-\u2013\u2014:]+(\d{1,2})$/);
  if (isSeries && m && /[a-z]/i.test(m[1]) && !/^(?:the|a|an)$/i.test(m[1].trim())) {
    return { base: m[1].replace(/[\s\-\u2013\u2014:]+$/, ""), badge: "Episode " + parseInt(m[2], 10) };
  }
  m = t.match(/^(.+?)[\s\-\u2013\u2014:]+(?:part\s*)?([abcd])$/i);
  if (!isSeries && m && /[a-z]/i.test(m[1]) && m[1].trim().split(/\s+/).length >= 2 && /\bpart\s*[a-d]$/i.test(t)) {
    return { base: m[1].replace(/[\s\-\u2013\u2014:]+$/, ""), badge: "Part " + m[2].toUpperCase() };
  }
  return { base: t, badge: "" };
}

function sameName(a, b) {
  return canonicalDubberName(a).toLowerCase().replace(/\s+/g, "") === canonicalDubberName(b).toLowerCase().replace(/\s+/g, "");
}

function dubberSlugFor(name) {
  return String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function movieGenreList(m) {
  const raw = [...(Array.isArray(m.genres) ? m.genres : []), m.genre];
  const out = [];
  raw.forEach(v => String(v || "").split(",").forEach(p => {
    const g = p.trim();
    if (g && g.toLowerCase() !== "kinyarwanda" && !out.some(x => x.toLowerCase() === g.toLowerCase())) out.push(g);
  }));
  return out;
}

function movieCountryList(m) {
  const raw = [...(Array.isArray(m.countries) ? m.countries : []), m.country];
  const out = [];
  raw.forEach(v => {
    const c = cleanCatalogName(v);
    if (c && !out.some(x => x.toLowerCase() === c.toLowerCase())) out.push(c);
  });
  return out;
}

function allGenres() {
  const list = [...BASE_GENRES, ...CUSTOM_GENRES];
  MOVIES.forEach(m => movieGenreList(m).forEach(g => {
    if (g && !list.some(x => x.toLowerCase() === g.toLowerCase())) list.push(g);
  }));
  return list.sort((a, b) => String(a).localeCompare(String(b), undefined, { sensitivity: "base" }));
}
/* Countries known by many paste styles ("USA", "United States", "United States (USA)"...)
   all map to one canonical value so the portal never creates duplicate countries. */
const COUNTRY_ALIASES = {
  "usa": "USA", "us": "USA", "u s a": "USA", "america": "USA",
  "united states": "USA", "united states of america": "USA", "usa (united states)": "USA",
  "uk": "UK", "britain": "UK", "great britain": "UK", "england": "UK",
  "united kingdom": "UK", "uk (united kingdom)": "UK",
  "uae": "United Arab Emirates", "united arab emirates (uae)": "United Arab Emirates",
  "congo": "Congo (Democratic Republic)", "drc": "Congo (Democratic Republic)", "dr congo": "Congo (Democratic Republic)", "democratic republic of the congo": "Congo (Democratic Republic)", "congo kinshasa": "Congo (Democratic Republic)",
  "czechia": "Czech Republic (Czechia)", "czech republic": "Czech Republic (Czechia)",
  "burma": "Myanmar (Burma)", "myanmar": "Myanmar (Burma)",
  "ivory coast": "Cote d'Ivoire (Ivory Coast)", "cote d ivoire": "Cote d'Ivoire (Ivory Coast)",
  "korea": "South Korea", "republic of korea": "South Korea", "south korea": "South Korea",
  "holland": "Netherlands", "the netherlands": "Netherlands", "netherlands": "Netherlands",
  "russian federation": "Russia", "russia": "Russia",
  "viet nam": "Vietnam", "vietnam": "Vietnam",
  "united republic of tanzania": "Tanzania", "tanzania": "Tanzania",
  "türkiye": "Turkey", "turkiye": "Turkey", "turkey": "Turkey",
  "cape verde": "Cabo Verde", "cabo verde": "Cabo Verde",
  "swaziland": "Eswatini", "eswatini": "Eswatini"
};
function countryKey(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/[\.\u2019']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
function canonicalCountry(name) {
  const clean = String(name || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const key = countryKey(clean);
  if (COUNTRY_ALIASES[key]) return COUNTRY_ALIASES[key];
  const inBase = BASE_COUNTRIES.find(c => countryKey(c.v) === key || countryKey(c.l) === key);
  if (inBase) return inBase.v;
  const inCustom = CUSTOM_COUNTRIES.find(c => countryKey(c) === key);
  if (inCustom) return inCustom;
  return clean;
}

function allCountries() {
  const list = [...BASE_COUNTRIES];
  const seen = k => list.some(x => countryKey(x.v) === k || countryKey(x.l) === k);
  CUSTOM_COUNTRIES.forEach(c => {
    const canon = canonicalCountry(c);
    if (canon && !seen(countryKey(canon))) list.push({v: canon, l: canon});
  });
  MOVIES.forEach(m => movieCountryList(m).forEach(c => {
    const canon = canonicalCountry(c);
    if (canon && !seen(countryKey(canon))) list.push({v: canon, l: canon});
  }));
  return list.sort((a, b) => String(a.l).localeCompare(String(b.l), undefined, { sensitivity: "base" }));
}

function syncGenreDropdowns() {
  const genres = allGenres();
  const qSel = document.getElementById("qGenre");
  if (qSel) {
    const cur = qSel.value;
    qSel.innerHTML = genres.map(g => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join("") +
      `<option value="__NEW__">+ Add New Genre...</option>`;
    if (cur && cur !== "__NEW__" && genres.some(g => g === cur)) qSel.value = cur;
  }
  const mSel = document.getElementById("mGenre");
  if (mSel) {
    const cur = mSel.value;
    mSel.innerHTML = `<option value="">All Genres</option>` +
      genres.map(g => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join("");
    if (cur && genres.some(g => g === cur)) mSel.value = cur;
  }
  syncExtraGenreChips();
  paintGenreChips();
}

function syncYearDropdown() {
  const sel = document.getElementById("mYear");
  if (!sel) return;
  const cur = sel.value;
  const nowYear = new Date().getFullYear();
  const years = [];
  for (let y = nowYear; y >= 1874; y--) years.push(String(y));
  sel.innerHTML = `<option value="">All Years</option>` + years.map(y => `<option value="${y}">${y}</option>`).join("");
  if (cur && years.includes(cur)) sel.value = cur;
}

function syncCountryDropdowns() {
  const countries = allCountries();
  const qSel = document.getElementById("qCountry");
  if (qSel) {
    const cur = qSel.value;
    qSel.innerHTML = `<option value="">Country of origin…</option>` +
      countries.map(c => `<option value="${escapeHtml(c.v)}">${escapeHtml(c.l)}</option>`).join("") +
      `<option value="__NEW__">New</option>`;
    if (cur && cur !== "__NEW__" && countries.some(c => c.v === cur || countryKey(c.v) === countryKey(cur))) qSel.value = countries.find(c => c.v === cur || countryKey(c.v) === countryKey(cur)).v;
  }
  const mSel = document.getElementById("mCountry");
  if (mSel) {
    const cur = mSel.value;
    mSel.innerHTML = `<option value="">All Countries</option>` +
      countries.map(c => `<option value="${escapeHtml(c.v)}">${escapeHtml(c.l)}</option>`).join("");
    if (cur) {
      const match = countries.find(c => c.v === cur || countryKey(c.v) === countryKey(cur));
      if (match) mSel.value = match.v;
    }
  }
  syncExtraCountryChips();
}

function addCustomGenre(name) {
  const clean = (name || "").trim();
  if (!clean) return false;
  if (allGenres().some(g => g.toLowerCase() === clean.toLowerCase())) return false;
  CUSTOM_GENRES.push(clean);
  localStorage.setItem("camaflix_custom_genres_v1", JSON.stringify(CUSTOM_GENRES));
  syncGenreDropdowns();
  return true;
}

function addCustomCountry(name) {
  const canon = canonicalCountry(name);
  if (!canon) return false;
  const key = countryKey(canon);
  const exists = allCountries().some(c => countryKey(c.v) === key || countryKey(c.l) === key);
  if (!exists) {
    CUSTOM_COUNTRIES.push(canon);
    localStorage.setItem("camaflix_custom_countries_v1", JSON.stringify(CUSTOM_COUNTRIES));
  }
  syncCountryDropdowns();
  return canon;
}

function toggleTrailerInput() {
  const wrap = document.getElementById("qTrailerWrap");
  if (wrap) wrap.style.display = "block";
}

function toggleNewGenreInput() {
  const wrap = document.getElementById("newGenreWrap");
  const sel = document.getElementById("qGenre");
  if (wrap && sel) wrap.style.display = sel.value === "__NEW__" ? "block" : "none";
  syncExtraGenreChips();
}

/* --- MULTI-SELECT DROPDOWN (4C additional countries / 5C additional genres) ---
   A compact dropdown with checkboxes instead of a tall <select multiple> list.
   State lives on the container so re-populating keeps the current selection. */
const MULTI_DD = {};
function multiDdState(id) {
  if (!MULTI_DD[id]) MULTI_DD[id] = { items: [], selected: [], placeholder: "Select…" };
  return MULTI_DD[id];
}
function multiDdRender(id) {
  const el = document.getElementById(id);
  if (!el) return;
  const st = multiDdState(id);
  const label = el.querySelector(".multi-dd-label");
  if (label) label.textContent = st.selected.length ? st.selected.length + " selected" : (st.placeholder || "Select…");
  const panel = el.querySelector(".multi-dd-panel");
  if (!panel) return;
  panel.innerHTML = st.items.length ? st.items.map(function (i) {
    return '<label class="multi-dd-item"><input type="checkbox" data-v="' + escapeHtml(String(i.v)) + '"' + (st.selected.indexOf(i.v) !== -1 ? " checked" : "") + '><span>' + escapeHtml(i.l) + '</span></label>';
  }).join("") : '<div class="multi-dd-empty">Nothing to add</div>';
}
function multiDdSetOptions(id, items, placeholder) {
  const st = multiDdState(id);
  st.items = items || [];
  if (placeholder) st.placeholder = placeholder;
  st.selected = st.selected.filter(function (v) { return st.items.some(function (i) { return i.v === v; }); });
  multiDdRender(id);
}
function multiDdSetSelected(id, values) {
  const st = multiDdState(id);
  st.selected = (values || []).filter(function (v) { return st.items.some(function (i) { return i.v === v; }); });
  multiDdRender(id);
}
function multiDdClear(id) { multiDdSetSelected(id, []); }
function multiDdSelected(id) { return multiDdState(id).selected.slice(); }
function multiDdToggle(id, v, checked) {
  const st = multiDdState(id);
  if (checked) { if (st.selected.indexOf(v) === -1) st.selected.push(v); }
  else st.selected = st.selected.filter(function (x) { return x !== v; });
  multiDdRender(id);
}
function toggleMultiDd(e, id) {
  if (e) e.stopPropagation();
  document.querySelectorAll(".multi-dd.open").forEach(function (el) { if (el.id !== id) el.classList.remove("open"); });
  const el = document.getElementById(id);
  if (el) el.classList.toggle("open");
}
document.addEventListener("click", function (e) {
  document.querySelectorAll(".multi-dd.open").forEach(function (el) {
    if (!el.contains(e.target)) el.classList.remove("open");
  });
});
document.addEventListener("change", function (e) {
  const cb = e.target && e.target.closest ? e.target.closest(".multi-dd-panel input[type=checkbox]") : null;
  if (!cb) return;
  const dd = cb.closest(".multi-dd");
  if (dd) multiDdToggle(dd.id, cb.dataset.v, cb.checked);
});

function syncExtraGenreChips() {
  if (!document.getElementById("qExtraGenres")) return;
  const primary = document.getElementById("qGenre").value;
  multiDdSetOptions("qExtraGenres", allGenres().filter(g => g !== primary).map(g => ({ v: g, l: g })), "Select additional genres…");
}

function selectedExtraGenres() {
  return multiDdSelected("qExtraGenres");
}

function syncExtraCountryChips() {
  if (!document.getElementById("qExtraCountries")) return;
  const primary = document.getElementById("qCountry").value;
  multiDdSetOptions("qExtraCountries", allCountries().filter(c => c.v !== primary).map(c => ({ v: c.v, l: c.l })), "Select additional countries…");
}

function selectedExtraCountries() {
  return multiDdSelected("qExtraCountries");
}

function toggleNewCountryInput() {
  const wrap = document.getElementById("newCountryWrap");
  const sel = document.getElementById("qCountry");
  if (wrap && sel) wrap.style.display = sel.value === "__NEW__" ? "block" : "none";
  syncExtraCountryChips();
}

async function ensureDubberSaved(name, img = "", bio = "") {
  const cleanName = toTitleCase(String(name || "").trim());
  if (!cleanName || cleanName.toLowerCase() === "camaflix") return false;
  const cleanImg = String(img || "").trim();
  const cleanBio = String(bio || "").trim();
  const dubberFuzzy = (typeof daddyDubberMatch === "function")
    ? (a, b) => daddyDubberMatch(String(a || "").toLowerCase(), [String(b || "").toLowerCase()])
    : (a, b) => dubKey(a) === dubKey(b);
  const existing = (CLOUD_DUBBERS || []).find(d =>
    dubKey(d.name) === dubKey(cleanName) ||
    dubKey(d._baseName || "") === dubKey(cleanName) ||
    dubberFuzzy(d.name, cleanName) || dubberFuzzy(d._baseName || "", cleanName)
  );
  if (existing) {
    const patch = {};
    if (cleanImg && cleanImg !== existing.img) patch.img = cleanImg;
    if (cleanBio && cleanBio !== existing.bio) patch.bio = cleanBio;
    if (Object.keys(patch).length) {
      await adminWrite({
        action: "update",
        table: "dubbers",
        payload: patch,
        match: existing.id != null ? { id: existing.id } : { name: existing.name }
      });
      await loadDubbersFromCloud({ fresh: true });
    }
    return true;
  }
  if (typeof _adminPin !== "function" || !_adminPin()) throw new Error("Owner PIN required to add an interpreter");
  await adminWrite({
    action: "insert",
    table: "dubbers",
    payload: [{ name: cleanName, img: cleanImg || "/icon-192.png", bio: cleanBio || "Kinyarwanda movie interpreter on CamaFlix.", rank: 999 }]
  });
  await loadDubbersFromCloud({ fresh: true });
  return true;
}


/* Inline SVG icon set — emojis are banned across the site; use icon("name") everywhere.
   Shares the same path data as lib/icons.js (SSR). */
const ICON_PATHS = {"film":"<rect x=\"2\" y=\"4\" width=\"20\" height=\"16\" rx=\"2\"/><path d=\"M7 4v16M17 4v16M2 9h5M2 15h5M17 9h5M17 15h5\"/>","tv":"<rect x=\"2\" y=\"7\" width=\"20\" height=\"14\" rx=\"2\"/><polyline points=\"17 2 12 7 7 2\"/>","gem":"<path d=\"M6 3h12l4 6-10 12L2 9z\"/><path d=\"M2 9h20M12 21 8 9l4-6 4 6-4 12\"/>","crown":"<path d=\"M3 8l4.5 4L12 5l4.5 7L21 8l-1.5 11h-15z\"/>","trophy":"<path d=\"M8 21h8M12 17v4M7 4h10v6a5 5 0 0 1-10 0z\"/><path d=\"M7 6H4a2 2 0 0 0 2 5M17 6h3a2 2 0 0 1-2 5\"/>","star":"<polygon points=\"12 2 15 9 22 9.3 16.5 14 18.5 21 12 17 5.5 21 7.5 14 2 9.3 9 9\" fill=\"currentColor\" stroke=\"none\"/>","heart":"<path d=\"M12 21C7 16.5 2 13 2 8.5 2 5.4 4.4 3 7.5 3c1.8 0 3.4.9 4.5 2.3C13.1 3.9 14.7 3 16.5 3 19.6 3 22 5.4 22 8.5c0 4.5-5 8-10 12.5z\" fill=\"currentColor\" stroke=\"none\"/>","heart-o":"<path d=\"M12 21C7 16.5 2 13 2 8.5 2 5.4 4.4 3 7.5 3c1.8 0 3.4.9 4.5 2.3C13.1 3.9 14.7 3 16.5 3 19.6 3 22 5.4 22 8.5c0 4.5-5 8-10 12.5z\"/>","phone":"<rect x=\"7\" y=\"2\" width=\"10\" height=\"20\" rx=\"2\"/><path d=\"M11 18h2\"/>","phone-call":"<path d=\"M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3-8.7A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.8a2 2 0 0 1-.5 2.1L8 10a16 16 0 0 0 6 6l1.4-1.3a2 2 0 0 1 2.1-.5c.9.3 1.9.6 2.8.7a2 2 0 0 1 1.7 2z\"/>","fire":"<path d=\"M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.6-4.1 1.5-6 .5 2.5 2 4.5 4 6.5 1.4 1.4 2 3 2 4.5a5.5 5.5 0 1 1-11 0c0-1.2.4-2.3 1-3.5z\"/>","mic":"<path d=\"M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z\"/><path d=\"M19 10v1a7 7 0 0 1-14 0v-1M12 18v4\"/>","home":"<path d=\"M3 9.5 12 3l9 6.5V21a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z\"/>","chat":"<path d=\"M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z\"/>","doc":"<path d=\"M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z\"/><polyline points=\"14 2 14 8 20 8\"/>","lock":"<rect x=\"4\" y=\"11\" width=\"16\" height=\"10\" rx=\"2\"/><path d=\"M8 11V7a4 4 0 0 1 8 0v4\"/>","unlock":"<rect x=\"4\" y=\"11\" width=\"16\" height=\"10\" rx=\"2\"/><path d=\"M8 11V7a4 4 0 0 1 7.8-1\"/>","key":"<circle cx=\"8\" cy=\"15\" r=\"4\"/><path d=\"M10.8 12.2 20 3l1 3-2 2 1 1-2 2-1-1-2 2\"/>","card":"<rect x=\"2\" y=\"5\" width=\"20\" height=\"14\" rx=\"2\"/><path d=\"M2 10h20\"/>","music":"<path d=\"M9 18V5l12-2v13\"/><circle cx=\"6\" cy=\"18\" r=\"3\"/><circle cx=\"18\" cy=\"16\" r=\"3\"/>","cash":"<rect x=\"2\" y=\"6\" width=\"20\" height=\"12\" rx=\"2\"/><circle cx=\"12\" cy=\"12\" r=\"2.5\"/><path d=\"M6 12h.01M18 12h.01\"/>","warning":"<path d=\"M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z\"/><path d=\"M12 9v4M12 17h.01\"/>","check":"<polyline points=\"20 6 9 17 4 12\"/>","x":"<path d=\"M18 6 6 18M6 6l12 12\"/>","download":"<path d=\"M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3\"/>","upload":"<path d=\"M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12\"/>","zap":"<polygon points=\"13 2 3 14 12 14 11 22 21 10 12 10 13 2\"/>","cloud":"<path d=\"M17.5 19a4.5 4.5 0 0 0 0-9 6 6 0 0 0-11.7 1.5A4 4 0 0 0 6 19z\"/>","refresh":"<polyline points=\"23 4 23 10 17 10\"/><path d=\"M20.5 15a9 9 0 1 1-2.1-9.4L23 10\"/>","trash":"<polyline points=\"3 6 5 6 21 6\"/><path d=\"M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2\"/>","sparkles":"<path d=\"M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z\"/><path d=\"M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z\"/>","dna":"<path d=\"M5 2c0 5 14 5 14 10S5 17 5 22M19 2c0 5-14 5-14 10s14 5 14 10\"/>","bug":"<circle cx=\"12\" cy=\"13\" r=\"5\"/><path d=\"M12 8V6M8.5 9.5 6 7M15.5 9.5 18 7M7 13H4M20 13h-3M8.5 16.5 6 19M15.5 16.5 18 19\"/>","globe":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z\"/>","folder":"<path d=\"M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z\"/>","chart":"<path d=\"M18 20V10M12 20V4M6 20v-6\"/>","megaphone":"<path d=\"M3 11 21 4v14L3 14v-3z\"/><path d=\"M11.6 16.8a3 3 0 1 1-5.8-1.6\"/>","shield":"<path d=\"M12 22s8-3.5 8-10V5l-8-3-8 3v7c0 6.5 8 10 8 10z\"/>","plus":"<path d=\"M12 5v14M5 12h14\"/>","arrow-right":"<path d=\"M5 12h14M12 5l7 7-7 7\"/>","clock":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 3\"/>","search":"<circle cx=\"11\" cy=\"11\" r=\"7\"/><path d=\"m21 21-4.3-4.3\"/>","menu":"<path d=\"M4 6h16M4 12h16M4 18h16\"/>","tags":"<path d=\"M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z\"/><circle cx=\"7\" cy=\"7\" r=\"1\" fill=\"currentColor\"/>","flag":"<path d=\"M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z\"/><path d=\"M4 22v-7\"/>","bell":"<path d=\"M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9\"/><path d=\"M13.7 21a2 2 0 0 1-3.4 0\"/>","link":"<path d=\"M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7\"/><path d=\"M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7\"/>","edit":"<path d=\"M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z\"/>","activity":"<path d=\"M22 12h-4l-3 9L9 3l-3 9H2\"/>","play":"<polygon points=\"6 3 20 12 6 21 6 3\"/>","user":"<path d=\"M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2\"/><circle cx=\"12\" cy=\"7\" r=\"4\"/>","help":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3\"/><path d=\"M12 17h.01\"/>","target":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><circle cx=\"12\" cy=\"12\" r=\"6\"/><circle cx=\"12\" cy=\"12\" r=\"2\"/>","fingerprint":"<path d=\"M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4\"/><path d=\"M14 13.12c0 2.38 0 6.38-1 8.88\"/><path d=\"M17.29 21.02c.12-.6.43-2.3.5-3.02\"/><path d=\"M2 12a10 10 0 0 1 18-6\"/><path d=\"M2 16h.01\"/><path d=\"M21.8 16c.2-2 .131-5.354 0-6\"/><path d=\"M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2\"/><path d=\"M8.65 22c.21-.66.45-1.32.57-2\"/><path d=\"M9 6.8a6 6 0 0 1 9 5.2v2\"/>","scanface":"<path d=\"M3 7V5a2 2 0 0 1 2-2h2\"/><path d=\"M17 3h2a2 2 0 0 1 2 2v2\"/><path d=\"M21 17v2a2 2 0 0 1-2 2h-2\"/><path d=\"M7 21H5a2 2 0 0 1-2-2v-2\"/><path d=\"M8 14s1.5 2 4 2 4-2 4-2\"/><path d=\"M9 9h.01\"/><path d=\"M15 9h.01\"/>"};
function icon(name, size, cls) {
  const s = size || 14;
  const c = cls ? " " + cls : "";
  return '<svg class="ic' + c + '" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px">' + (ICON_PATHS[name] || "") + "</svg>";
}
