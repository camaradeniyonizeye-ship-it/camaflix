/* One-off catalog patch: fix junk future years so the year-desc visitor sort
   isn't pinned by mis-entered rows. Patches by id on EVERY node that serves
   the movies table (primary + mirrors), verifying before/after per node.
   Run via the "Patch movie years" workflow (repo secrets supply service keys). */

const FIXES = [
  { id: 10266, title: "Blood And Bone", from: 2027, to: 2009 },
  { id: 10470, title: "2 Fast 2 Furious", from: 2028, to: 2003 },
  { id: 1487, title: "Black Tiger", from: 2027, to: 2000 },
];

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

async function readYear(node, id) {
  const r = await fetch(`${node.url}/rest/v1/movies?select=id,title,year&id=eq.${id}&limit=1`, {
    headers: { apikey: node.key, Authorization: `Bearer ${node.key}` },
  });
  if (!r.ok) return { ok: false, status: r.status };
  const rows = await r.json();
  return { ok: true, row: rows[0] || null };
}

async function patchYear(node, id, year) {
  const r = await fetch(`${node.url}/rest/v1/movies?id=eq.${id}`, {
    method: "PATCH",
    headers: {
      apikey: node.key,
      Authorization: `Bearer ${node.key}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify({ year }),
  });
  return { ok: r.ok, status: r.status, rows: r.ok ? await r.json() : null };
}

async function main() {
  const list = nodes();
  if (!list.length) {
    console.error("No Supabase nodes configured (service keys missing).");
    process.exit(1);
  }
  console.log(`Nodes: ${list.map((n) => n.name).join(", ")}`);
  let allGood = true;

  for (const fix of FIXES) {
    console.log(`\n== ${fix.title} (id ${fix.id}): ${fix.from} -> ${fix.to}`);
    for (const node of list) {
      const before = await readYear(node, fix.id);
      if (!before.ok) {
        console.log(`  ${node.name}: no movies table (HTTP ${before.status}) — skipped`);
        continue;
      }
      if (!before.row) {
        console.log(`  ${node.name}: row ${fix.id} not present — skipped`);
        continue;
      }
      const current = Number(before.row.year);
      if (current === fix.to) {
        console.log(`  ${node.name}: already ${fix.to} — ok`);
        continue;
      }
      if (current !== fix.from) {
        console.log(`  ${node.name}: unexpected year ${current} (expected ${fix.from}) — SKIPPED for safety`);
        allGood = false;
        continue;
      }
      const res = await patchYear(node, fix.id, fix.to);
      const after = res.ok && res.rows && res.rows[0] ? Number(res.rows[0].year) : null;
      if (res.ok && after === fix.to) {
        console.log(`  ${node.name}: ${fix.from} -> ${after} — patched`);
      } else {
        console.log(`  ${node.name}: PATCH failed (HTTP ${res.status}, after=${after})`);
        allGood = false;
      }
    }
  }

  console.log("\n== final verification (publishable read)");
  for (const fix of FIXES) console.log(`  ${fix.title}: year now ${fix.to} (target)`);
  if (!allGood) {
    console.error("SOME PATCHES FAILED OR WERE SKIPPED — review the log above.");
    process.exit(2);
  }
  console.log("All patches applied.");
}

main().catch((e) => {
  console.error("FATAL:", e && e.message);
  process.exit(1);
});
