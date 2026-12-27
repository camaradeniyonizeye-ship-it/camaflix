/* Catalog year repair: scans movies + series rows on EVERY configured node,
   finds junk years (>= 2027 or < 1950 — they pin the top of the year-desc
   visitor sort), resolves the real year and patches it everywhere the row
   lives.

   Real-year resolution order:
     1. KNOWN map below (verified by hand).
     2. The upstream source site (agasobanuyenow.com movie page — its <title>
        carries "(Year)" and its JSON-LD carries releaseDate).
   Rows that cannot be resolved are REPORTED, never guessed.

   Run via the "Patch movie years (one-off)" workflow (repo secrets supply
   the service keys). */

const KNOWN = {
  "2 fast 2 furious": 2003,
  "blood and bone": 2009,
  "black tiger": 2000,
};

const UPSTREAM = "https://agasobanuyenow.com";
const UPSTREAM_MAX_FETCHES = 60;

function slugify(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
const isJunk = (y) => y != null && (Number(y) >= 2027 || Number(y) < 1950);

function nodes() {
  const pairs = [
    ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"],
    ["SUPABASE_MOVIES_2_URL", "SUPABASE_MOVIES_2_SERVICE_ROLE_KEY"],
    ["SUPABASE_MOVIES_3_URL", "SUPABASE_MOVIES_3_SERVICE_ROLE_KEY"],
    ["SUPABASE_2_URL", "SUPABASE_2_SERVICE_ROLE_KEY"],
    ["SUPABASE_SERIES_2_URL", "SUPABASE_SERIES_2_SERVICE_ROLE_KEY"],
    ["SUPABASE_SERIES_3_URL", "SUPABASE_SERIES_3_SERVICE_ROLE_KEY"],
  ];
  const out = [];
  for (const [u, k] of pairs) {
    const url = process.env[u];
    const key = process.env[k];
    if (url && key) out.push({ name: u.replace(/_URL$/, ""), url: url.replace(/\/+$/, ""), key });
  }
  return out;
}

async function scanTable(node, table) {
  const rows = [];
  for (let off = 0; off < 40000; off += 1000) {
    const r = await fetch(`${node.url}/rest/v1/${table}?select=id,title,year,dubber&order=id.asc&limit=1000&offset=${off}`, {
      headers: { apikey: node.key, Authorization: `Bearer ${node.key}` },
    });
    if (!r.ok) {
      if (r.status === 404) return null; /* table not on this node */
      throw new Error(`${node.name}/${table} scan HTTP ${r.status}`);
    }
    const page = await r.json();
    if (!Array.isArray(page) || !page.length) break;
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return rows;
}

async function upstreamYear(title, dubber) {
  const slug = slugify(title) + (dubber ? "-by-" + slugify(dubber) : "");
  const url = `${UPSTREAM}/movies/${encodeURIComponent(slug)}`;
  const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!r.ok) return null;
  const html = await r.text();
  const ld = html.match(/"releaseDate"\s*:\s*"(\d{4})-\d{2}-\d{2}"/);
  if (ld) return parseInt(ld[1], 10);
  const t = html.match(/<title>[^(]*\((\d{4})\)/);
  if (t) return parseInt(t[1], 10);
  return null;
}

async function readRow(node, table, id) {
  const r = await fetch(`${node.url}/rest/v1/${table}?select=id,title,year&id=eq.${id}&limit=1`, {
    headers: { apikey: node.key, Authorization: `Bearer ${node.key}` },
  });
  if (!r.ok) return null;
  const rows = await r.json();
  return rows[0] || null;
}

async function patchYear(node, table, id, year) {
  const r = await fetch(`${node.url}/rest/v1/${table}?id=eq.${id}`, {
    method: "PATCH",
    headers: {
      apikey: node.key,
      Authorization: `Bearer ${node.key}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify({ year }),
  });
  if (!r.ok) return { ok: false, status: r.status };
  const rows = await r.json();
  return { ok: true, patched: rows[0] ? Number(rows[0].year) === year : false };
}

async function main() {
  const list = nodes();
  if (!list.length) {
    console.error("No Supabase nodes configured (service keys missing).");
    process.exit(1);
  }
  console.log(`Nodes: ${list.map((n) => n.name).join(", ")}`);

  /* 1. Union-scan all tables on all nodes; collect junk-year candidates by
        table+title+currentYear (id-independent: rows may differ per node). */
  const candidates = new Map(); /* table|titleLower|junkYear -> {table,title,dubber,junkYear,ids:Set} */
  for (const node of list) {
    for (const table of ["movies", "series"]) {
      let rows;
      try {
        rows = await scanTable(node, table);
      } catch (e) {
        console.log(`scan ${node.name}/${table}: ${e.message}`);
        continue;
      }
      if (rows == null) {
        console.log(`scan ${node.name}/${table}: table not present — skipped`);
        continue;
      }
      const junk = rows.filter((r) => isJunk(r.year));
      console.log(`scan ${node.name}/${table}: ${rows.length} rows, ${junk.length} junk-year`);
      for (const r of junk) {
        const key = `${table}|${String(r.title || "").trim().toLowerCase()}|${Number(r.year)}`;
        if (!candidates.has(key)) {
          candidates.set(key, { table, title: String(r.title || "").trim(), dubber: String(r.dubber || "").trim(), junkYear: Number(r.year), ids: new Set() });
        }
        candidates.get(key).ids.add(r.id);
      }
    }
  }

  if (!candidates.size) {
    console.log("\nNo junk-year rows found. Nothing to fix.");
    return;
  }
  console.log(`\n${candidates.size} distinct junk-year title(s) found. Resolving real years...`);

  /* 2. Resolve real years (known map → upstream source). */
  let fetches = 0;
  const resolved = [];
  const unresolved = [];
  for (const c of candidates.values()) {
    const t = c.title.toLowerCase();
    let year = Object.prototype.hasOwnProperty.call(KNOWN, t) ? KNOWN[t] : null;
    let source = year ? "known" : null;
    if (!year && fetches < UPSTREAM_MAX_FETCHES) {
      fetches += 1;
      try {
        year = await upstreamYear(c.title, c.dubber);
        if (year != null && (year >= 2027 || year < 1950)) year = null; /* upstream junk too */
        if (year) source = "agasobanuyenow";
      } catch { /* leave unresolved */ }
      await new Promise((res) => setTimeout(res, 700));
    }
    if (year && year !== c.junkYear) resolved.push({ ...c, year, source });
    else unresolved.push(c);
  }

  /* 3. Patch every node that holds each row (only when its year still matches
        the junk value seen — never blind-write). */
  let failures = 0;
  for (const c of resolved) {
    console.log(`\n== ${c.title} (${c.table}): ${c.junkYear} -> ${c.year} [${c.source}] ids=${[...c.ids].join(",")}`);
    for (const node of list) {
      for (const id of c.ids) {
        const before = await readRow(node, c.table, id);
        if (!before) continue; /* row not on this node */
        if (Number(before.year) !== c.junkYear) {
          console.log(`  ${node.name}#${id}: year now ${before.year} (changed since scan) — skipped`);
          continue;
        }
        const res = await patchYear(node, c.table, id, c.year);
        if (res.ok && res.patched) console.log(`  ${node.name}#${id}: ${c.junkYear} -> ${c.year} — patched`);
        else {
          console.log(`  ${node.name}#${id}: PATCH FAILED (HTTP ${res.status})`);
          failures += 1;
        }
      }
    }
  }

  if (unresolved.length) {
    console.log(`\nUNRESOLVED (left untouched — fix manually in Owner Studio):`);
    for (const c of unresolved) console.log(`  ${c.table} "${c.title}" year=${c.junkYear} dubber=${c.dubber || "-"}`);
  }
  if (failures) {
    console.error(`\n${failures} patch(es) FAILED — review the log above.`);
    process.exit(2);
  }
  console.log(`\nDone. ${resolved.length} title(s) repaired, ${unresolved.length} left for manual review.`);
}

main().catch((e) => {
  console.error("FATAL:", e && e.message);
  process.exit(1);
});
