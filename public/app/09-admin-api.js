/* ADMIN API PROXY CLIENT
   All owner/admin writes go through /api/admin with the PIN held only in
   sessionStorage. No admin PIN or service key ever ships in the page source. */

/* ===== ID CONVENTION (M# / S#) =====
   Movies and series live in separate tables with OVERLAPPING id numbers, so
   a bare id is ambiguous and a movies-table PATCH with a series id can hit
   the wrong row. Every catalog reference is therefore prefixed:
     M12 = movies table, id 12      S12 = series table, id 12
   adminWrite resolves a prefixed match.id to the correct table automatically;
   bare numeric ids keep the explicit table as before. */
function isSeriesRow(r) {
  return !!r && String(r.type || "").toLowerCase() === "series";
}
function refIdOf(row) {
  return (isSeriesRow(row) ? "S" : "M") + String((row && row.id) != null ? row.id : "");
}
function parseRefId(ref) {
  const m = /^([SM])(\d+)$/i.exec(String(ref == null ? "" : ref).trim());
  return m ? { table: m[1].toUpperCase() === "S" ? "series" : "movies", id: Number(m[2]) } : null;
}

function _adminPin() {
  try { return sessionStorage.getItem("cama_admin_pin") || ""; } catch (e) { return ""; }
}

async function adminWrite(opts) {
  const o = opts || {};
  const ref = o.match && o.match.id != null ? parseRefId(o.match.id) : null;
  if (ref) {
    o.table = ref.table;
    o.match = Object.assign({}, o.match, { id: ref.id });
  }
  const res = await fetch("/api/admin", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-admin-pin": _adminPin() },
    body: JSON.stringify({ action: o.action, table: o.table, payload: o.payload, match: o.match, select: o.select, order: o.order, limit: o.limit, on_conflict: o.on_conflict })
  });
  let json = {};
  try { json = await res.json(); } catch (e) {}
  if (!res.ok) throw new Error(json.error || "Admin request failed (" + res.status + ")");
  const out = json.data;
  /* Insert dedupe: /api/admin returns { data, duplicates } — attach the
     duplicate count to the returned array so importers can tell the owner
     "already in the library" instead of a false "imported". */
  if (Array.isArray(out) && json.duplicates != null) {
    try { Object.defineProperty(out, "duplicates", { value: json.duplicates, enumerable: false }); } catch (eDup) {}
  }
  return out;
}

async function adminRead(table, opts) {
  const o = opts || {};
  return adminWrite({ action: "select", table: table, match: o.match, select: o.select, order: o.order, limit: o.limit });
}

async function verifyAdminPin(pin) {
  try {
    const res = await fetch("/api/admin", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-admin-pin": String(pin || "") },
      body: JSON.stringify({ action: "verify" })
    });
    return res.ok;
  } catch (e) { return false; }
}

/* ===== Owner Portal passkey sync (/api/admin/passkeys) =====
   Passkeys and the passkeys_enabled toggle live in Supabase (admin_passkeys /
   admin_settings), so a PC and a phone share the same security state. Reads
   need no PIN; mutations carry the Owner PIN in the x-admin-pin header. */

async function adminPasskeysGet() {
  try {
    const res = await fetch("/api/admin/passkeys", { method: "GET" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return { error: json.error || "HTTP " + res.status };
    return json;
  } catch (e) { return { error: e && e.message }; }
}

async function adminPasskeysPost(payload) {
  try {
    const res = await fetch("/api/admin/passkeys", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-admin-pin": _adminPin() },
      body: JSON.stringify(payload || {})
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return { error: json.error || "HTTP " + res.status };
    return json;
  } catch (e) { return { error: e && e.message }; }
}
