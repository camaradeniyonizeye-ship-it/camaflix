/* ADMIN API PROXY CLIENT
   All owner/admin writes go through /api/admin with the PIN held only in
   sessionStorage. No admin PIN or service key ever ships in the page source. */

function _adminPin() {
  try { return sessionStorage.getItem("cama_admin_pin") || ""; } catch (e) { return ""; }
}

async function adminWrite(opts) {
  const o = opts || {};
  const res = await fetch("/api/admin", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-admin-pin": _adminPin() },
    body: JSON.stringify({ action: o.action, table: o.table, payload: o.payload, match: o.match, select: o.select, order: o.order, limit: o.limit, on_conflict: o.on_conflict })
  });
  let json = {};
  try { json = await res.json(); } catch (e) {}
  if (!res.ok) throw new Error(json.error || "Admin request failed (" + res.status + ")");
  return json.data;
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
