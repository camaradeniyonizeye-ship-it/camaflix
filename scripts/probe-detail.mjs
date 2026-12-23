const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://camaflixfilms.camaradeniyonizeye.workers.dev";
const PIN = process.env.ADMIN_PIN;
const H = { "Content-Type": "application/json", "x-admin-pin": PIN };
async function api(action, body) {
  const r = await fetch(SITE + "/api/admin", { method: "POST", headers: H, body: JSON.stringify({ action, ...(body || {}) }) });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(action + " HTTP " + r.status + " " + JSON.stringify(j).slice(0, 150));
  return j;
}
const rows = (await api("select", { table: "movies", select: "id,title,img,type,year,trailer,dubber", limit: 20000 })).data || [];
console.log("db rows:", rows.length);
const hosts = {};
const byHost = {};
for (const r of rows) {
  const u = String(r.img || "").trim();
  if (!u) continue;
  let h = "(invalid)";
  try { h = new URL(u).hostname; } catch (e) {}
  hosts[h] = (hosts[h] || 0) + 1;
  (byHost[h] = byHost[h] || []).push({ id: r.id, t: r.title, u });
}
console.log("poster hosts:", JSON.stringify(hosts, null, 1));
for (const [h, list] of Object.entries(byHost)) {
  if (list.length > 40) continue;
  console.log("--- " + h + " (" + list.length + ") sample:");
  list.slice(0, 5).forEach(x => console.log("   ", x.t.slice(0, 30), "->", x.u.slice(0, 95)));
}
const srcs = {};
for (const r of rows) { const s = r.source || "(none)"; srcs[s] = (srcs[s] || 0) + 1; }
console.log("sources:", JSON.stringify(srcs));
