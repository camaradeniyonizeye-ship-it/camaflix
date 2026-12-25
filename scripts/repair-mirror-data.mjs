/* One-time mirror data repair (read-then-write on the two mirrors only).
   Fixes three classes of live DB mistakes found in the 2026-12-25 audit:

     1. FOREIGN EPISODES IN MOVIE ROWS — a handful of movies rows carry
        hundreds of episodes whose embed URLs belong to other TV shows
        (e.g. "Shotgun Wedding" holding 555 episodes of another series).
        Any episode whose URL slug does not match the row's own watchUrl
        slug is dropped; rows left with nothing become episodes = null.

     2. ANONYMOUS DUBBERS — dubber values that are empty or "Unknown"
        become "CamaFlix" (same rule the site already applies at display
        time), so the placeholder never reaches feeds or APIs.

     3. DUPLICATE (title, dubber) ROWS — exact duplicates in the movies
        table keep the strongest row (poster + playback + most episodes)
        and the weaker twins are deleted.

   Dry run by default; pass --apply to write. Mirrors only — the primary
   servers are never touched (server discipline: mirrors are the read side). */

const MOVIES = {
  name: "movies-mirror-2",
  url: process.env.SUPABASE_MOVIES_2_URL || "https://vuprnpmiskhaxamzacyy.supabase.co",
  key: process.env.SUPABASE_MOVIES_2_KEY || process.env.SUPABASE_MOVIES_2_SERVICE_ROLE_KEY || ""
};
const SERIES = {
  name: "series-mirror-2",
  url: process.env.SUPABASE_SERIES_2_URL || "https://ulsptkmaswjdszxxhsla.supabase.co",
  key: process.env.SUPABASE_SERIES_2_KEY || process.env.SUPABASE_SERIES_2_SERVICE_ROLE_KEY || ""
};

const APPLY = process.argv.includes("--apply");

function headers(key) {
  return { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" };
}

async function fetchAll(server, table) {
  const rows = [];
  let from = 0;
  const range = 1000;
  for (;;) {
    const res = await fetch(server.url + "/rest/v1/" + table + "?select=*&order=id.asc", {
      headers: Object.assign(headers(server.key), { Range: from + "-" + (from + range - 1) })
    });
    if (!res.ok) throw new Error(server.name + " HTTP " + res.status + " " + (await res.text()).slice(0, 200));
    const page = await res.json();
    rows.push(...page);
    if (!page.length || page.length < range) break;
    from += range;
  }
  return rows;
}

async function patch(server, table, id, body) {
  const res = await fetch(server.url + "/rest/v1/" + table + "?id=eq." + encodeURIComponent(id), {
    method: "PATCH", headers: headers(server.key), body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error("PATCH " + table + " id=" + id + " HTTP " + res.status + " " + (await res.text()).slice(0, 200));
  return true;
}

async function del(server, table, id) {
  const res = await fetch(server.url + "/rest/v1/" + table + "?id=eq." + encodeURIComponent(id), {
    method: "DELETE", headers: headers(server.key)
  });
  if (!res.ok) throw new Error("DELETE " + table + " id=" + id + " HTTP " + res.status);
  return true;
}

function urlSlug(u) {
  const m = String(u || "").match(/\/(?:tv|movie)\/([a-z0-9][a-z0-9-]*)/i);
  return m ? m[1].toLowerCase() : null;
}

function strength(r) {
  const img = r.img ? 1 : 0;
  const watch = (r.watchurl || r.watchUrl) ? 1 : 0;
  const dl = (r.downloadurl || r.downloadUrl) ? 1 : 0;
  const eps = Array.isArray(r.episodes) ? r.episodes.length : 0;
  return img * 100 + watch * 10 + dl * 5 + eps;
}

let totalForeign = 0, totalDubber = 0, totalDeleted = 0, errors = 0;

async function repairDubbers(server, table, rows) {
  const targets = rows.filter(function (r) {
    const d = String(r.dubber || "").trim().toLowerCase();
    return d === "" || d === "unknown";
  });
  console.log("[" + server.name + "/" + table + "] dubber fixes (empty|Unknown -> CamaFlix): " + targets.length);
  for (const r of targets) {
    totalDubber += 1;
    if (APPLY) { try { await patch(server, table, r.id, { dubber: "CamaFlix" }); } catch (e) { errors++; console.log("  ERR id=" + r.id + " " + e.message); } }
  }
}

async function repairForeignEpisodes(server, rows) {
  const contaminated = [];
  rows.forEach(function (r) {
    if (!Array.isArray(r.episodes) || !r.episodes.length) return;
    const own = urlSlug(r.watchurl || r.watchUrl);
    if (!own) return;
    const foreign = r.episodes.filter(function (e) {
      const s = urlSlug(e.url || e.watchUrl || e.watchurl || "");
      return s && s !== own;
    });
    if (foreign.length) contaminated.push({ row: r, own: own, foreign: foreign });
  });
  console.log("[" + server.name + "/movies] rows with foreign episodes: " + contaminated.length);
  contaminated.sort(function (a, b) { return b.foreign.length - a.foreign.length; });
  contaminated.slice(0, 12).forEach(function (c) {
    console.log("  id=" + c.row.id + " \"" + c.row.title + "\" eps=" + c.row.episodes.length + " foreign=" + c.foreign.length + " own=" + c.own);
  });
  for (const c of contaminated) {
    const kept = c.row.episodes.filter(function (e) {
      const s = urlSlug(e.url || e.watchUrl || e.watchurl || "");
      return !s || s === c.own;
    });
    const body = kept.length ? { episodes: kept } : { episodes: null };
    totalForeign += c.foreign.length;
    if (APPLY) { try { await patch(server, "movies", c.row.id, body); } catch (e) { errors++; console.log("  ERR id=" + c.row.id + " " + e.message); } }
  }
  console.log("[" + server.name + "/movies] foreign episodes " + (APPLY ? "removed" : "to remove") + ": " + totalForeign);
}

async function repairDuplicates(server, table, rows) {
  const seen = new Map();
  rows.forEach(function (r) {
    const key = (String(r.title || "").trim().toLowerCase() + "|" + String(r.dubber || "").trim().toLowerCase());
    if (!seen.has(key)) seen.set(key, []);
    seen.get(key).push(r);
  });
  const dups = [...seen.entries()].filter(function (e) { return e[1].length > 1; });
  console.log("[" + server.name + "/" + table + "] duplicate (title|dubber) groups: " + dups.length);
  for (const [, group] of dups) {
    const sorted = group.slice().sort(function (a, b) { return strength(b) - strength(a); });
    const keep = sorted[0];
    const losers = sorted.slice(1);
    if (!losers.length) continue;
    console.log("  keep id=" + keep.id + " \"" + keep.title + "\" (strength " + strength(keep) + "); delete " +
      losers.map(function (l) { return "id=" + l.id + " (s" + strength(l) + ")"; }).join(", "));
    for (const l of losers) {
      totalDeleted += 1;
      if (APPLY) { try { await del(server, table, l.id); } catch (e) { errors++; console.log("  ERR delete id=" + l.id + " " + e.message); } }
    }
  }
}

const movieRows = await fetchAll(MOVIES, "movies");
const seriesRows = await fetchAll(SERIES, "series");
console.log("loaded: movies=" + movieRows.length + " series=" + seriesRows.length + " mode=" + (APPLY ? "APPLY" : "DRY-RUN"));

await repairForeignEpisodes(MOVIES, movieRows);
await repairDubbers(MOVIES, "movies", movieRows);
await repairDubbers(SERIES, "series", seriesRows);
await repairDuplicates(MOVIES, "movies", movieRows);

console.log("\nSUMMARY: foreignEpisodes=" + totalForeign + " dubberFixes=" + totalDubber + " duplicateRowsDeleted=" + totalDeleted + " errors=" + errors);
console.log(APPLY ? "APPLIED." : "DRY RUN ONLY — rerun with --apply to write.");
if (errors) process.exit(1);
