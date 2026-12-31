/* --- VIP DASHBOARD --- */
function vipStatusInfo() {
  const st = vipExpiry();
  if (st === null) return { emoji: "\u2b50", color: "#ffcc00", label: "VIP Active \u2014 Forever", note: "VIP yawe ntiyapfa \u2014 urakoze CamaFlix!" };
  if (st === "none") return { emoji: "\u26a0\ufe0f", color: "#ff9999", label: "Not active yet", note: "Buy a VIP pass to unlock HD, zero ads and direct downloads." };
  if (st === "expired") return { emoji: "\u23f3", color: "#ff9999", label: "Expired", note: "Renew your pass to bring VIP HD back." };
  const d = new Date(st);
  const days = Math.max(1, Math.ceil((d - Date.now()) / 86400000));
  return { emoji: "\u2705", color: "#7CFC9A", label: "VIP Active", note: "Until " + d.toLocaleDateString() + " (" + days + " day" + (days > 1 ? "s" : "") + " left)" };
}
async function loadVipDashboard() {
  const box = document.getElementById("vipDashStatus");
  if (box) {
    const i = vipStatusInfo();
    box.innerHTML = '<div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">' +
      '<div style="font-size:30px">' + i.emoji + '</div>' +
      '<div style="flex:1;min-width:200px">' +
      '<div style="font-weight:800;font-size:16px;color:' + i.color + '">' + i.label + '</div>' +
      '<div style="color:#999;font-size:13px;margin-top:3px">' + i.note + '</div></div>' +
      '<button class="watch" style="padding:10px 16px" onclick="show(\u0027vip\u0027)">Upgrade \ud83d\udc8e</button></div>';
  }
  const dev = document.getElementById("vipDashDevice");
  if (dev) dev.innerText = deviceId();
  const momo = document.getElementById("vipDashMomo");
  if (momo && !momo.value) momo.value = localStorage.getItem("camaflix_vip_momo") || "";
  const tBody = document.getElementById("vipDashPayments");
  if (tBody) {
    try {
      const mine = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "vip", action: "payments", device: deviceId() })
      }).then(r => r.json()).then(j => j.data || []).catch(() => []);
      {
        tBody.innerHTML = mine.length ? mine.map(s =>
          '<tr><td>' + escapeHtml(s.created_at ? String(s.created_at).slice(0, 10) : "\u2014") + '</td>' +
          '<td>' + escapeHtml(s.pass || "\u2014") + '</td>' +
          '<td>' + escapeHtml(s.amount || "\u2014") + '</td>' +
          '<td>' + escapeHtml(s.expires || "\u2014") + '</td></tr>').join("")
          : '<tr><td colspan="4" style="color:#777">No payments found on this device yet. Buy a pass and activate your token \u2014 it shows here.</td></tr>';
      }
    } catch (e) {}
  }
}
function saveVipProfile() {
  const inp = document.getElementById("vipDashMomo");
  if (!inp) return;
  localStorage.setItem("camaflix_vip_momo", inp.value.trim());
  alert("Profile saved \u2705");
}

/* --- WEEKEND TOURNAMENT --- */
function tournamentActive() {
  try {
    if (new URLSearchParams(window.location.search || "").get("tour") === "force") return true;
    const now = new Date(Date.now() + (new Date().getTimezoneOffset() + 120) * 60000);
    const d = now.getDay();
    return d === 5 || d === 6 || d === 0;
  } catch (e) { return true; }
}
function updateTournamentGate() {
  const b = document.getElementById("tourHomeBanner");
  if (b) b.style.display = "none";
  const n = document.getElementById("navTournament");
  if (n) n.style.display = "";
  const live = document.getElementById("tournamentLive");
  const locked = document.getElementById("tournamentLocked");
  if (live) live.style.display = "";
  if (locked) locked.style.display = "none";
  if (live) loadTournament();
}
function myRefCode() {
  let c = localStorage.getItem("camaflix_ref_code");
  if (!c) {
    c = "CF" + String(deviceId()).replace(/[^a-zA-Z0-9]/g, "").slice(-6).toUpperCase();
    localStorage.setItem("camaflix_ref_code", c);
  }
  return c;
}
function myReferralLink() { return window.location.origin + "/?ref=" + myRefCode(); }
function handleRefParam() {
  try {
    const r = new URLSearchParams(window.location.search || "").get("ref");
    if (r && r !== myRefCode()) localStorage.setItem("camaflix_ref_by", r);
  } catch (e) {}
}
/* Hardened referral credit (Irushanwa rya Weekend): the server credits at
   most 1 hit per visitor hash (IP + UA + device) per 24h and requires proof
   of at least 60s of real playback (watch heartbeat) before counting a
   referral — incognito/VPN farming no longer scores. */
let _vipxWatchSeconds = 0;
let _vipxWatchBound = false;
function bindWatchHeartbeat() {
  if (_vipxWatchBound) return;
  _vipxWatchBound = true;
  document.addEventListener("timeupdate", function (e) {
    try {
      const v = e.target;
      if (!v || v.tagName !== "VIDEO" || v.paused) return;
      _vipxWatchSeconds += 0.25;
      if (_vipxWatchSeconds >= 60) awardReferral();
    } catch (eH) {}
  }, true);
}
bindWatchHeartbeat();
async function awardReferral() {
  try {
    const by = localStorage.getItem("camaflix_ref_by");
    if (!by || localStorage.getItem("camaflix_ref_awarded") === "1") return;
    if (_vipxWatchSeconds < 60) { bindWatchHeartbeat(); return; }
    const r = await fetch("/api/tournament/credit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref: by, device_id: deviceId(), watch_seconds: Math.round(_vipxWatchSeconds) })
    });
    const j = await r.json().catch(() => null);
    if (j && j.credited) localStorage.setItem("camaflix_ref_awarded", "1");
  } catch (e) {}
}
async function joinTournament() {
  const nameEl = document.getElementById("tourName");
  const momoEl = document.getElementById("tourMomo");
  const name = ((nameEl && nameEl.value) || "").trim();
  const momo = ((momoEl && momoEl.value) || "").trim();
  if (!name || !momo) { alert("Andika izina ryawe na numero ya MoMo ubanza \ud83d\udcb8"); return; }
  localStorage.setItem("camaflix_vip_momo", momo);
  try {
    /* Registration fans out to every server (primary + mirrors) in parallel
       by /api/tournament — the browser never writes to a single node. */
    const r = await fetch("/api/tournament", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "join", code: myRefCode(), name: name, momo: momo })
    });
    const j = await r.json().catch(() => null);
    if (!j || j.error) { alert("Tournament join error: " + ((j && j.error) || "network \u2014 check your connection.")); return; }
    alert("\ud83c\udfc6 Wariyandikishije! Sangiza link yawe kuri WhatsApp \u2014 buri muntu areba filme ibara ku izina ryawe!");
    loadTournament();
  } catch (e) { alert("Tournament join error: " + e.message); }
}
async function loadTournament() {
  const code = myRefCode();
  const linkBox = document.getElementById("tourLink");
  if (linkBox) linkBox.innerText = myReferralLink();
  if (!_supabase) return;
  const nameBox = document.getElementById("tourMyName");
  const ptsBox = document.getElementById("tourMyPoints");
  const lbBox = document.getElementById("tourLeaderboard");
  try {
    const { data: meRows } = await _supabase.from('tournament_players').select('code,name,momo').eq('code', code);
    const me = Array.isArray(meRows) && meRows[0];
    if (me) {
      const mEl = document.getElementById("tourMomo");
      if (mEl && !mEl.value) mEl.value = me.momo || "";
    }
    if (nameBox) nameBox.innerText = me ? ("Izina: " + me.name) : "Ntabwo wariyandikishije \u2014 andika hano hejuru \ud83d\udc46";
    const { data: hitsAll, error: e2 } = await _supabase.from('tournament_hits').select('ref, device').order('id', { ascending: false }).limit(1000);
    if (e2) {
      if (lbBox) lbBox.innerHTML = '<tr><td colspan="3" style="color:#777">Owner: run the tournament SQL from supabase_schema.sql in Supabase to activate the leaderboard.</td></tr>';
      if (ptsBox) ptsBox.innerText = "0";
      return;
    }
    const counts = {};
    (hitsAll || []).forEach(h => { counts[h.ref] = (counts[h.ref] || 0) + 1; });
    if (ptsBox) ptsBox.innerText = String(counts[code] || 0);
    const { data: players } = await _supabase.from('tournament_players').select('code,name').limit(500);
    const nameOf = {};
    (players || []).forEach(p => { nameOf[p.code] = p.name; });
    const medals = ["\ud83e\udd47", "\ud83e\udd48", "\ud83e\udd49"];
    const board = Object.keys(counts).map(c => ({ code: c, n: counts[c], name: nameOf[c] || ("Player " + c.slice(-4)) }))
      .sort((a, b) => b.n - a.n).slice(0, 10);
    if (lbBox) lbBox.innerHTML = board.length ? board.map((r, i) =>
      '<tr><td>' + (medals[i] || ("#" + (i + 1))) + '</td><td>' + escapeHtml(r.name) + '</td>' +
      '<td><b style="color:#ffcc00">' + r.n + '</b></td></tr>').join("")
      : '<tr><td colspan="3" style="color:#777">Nta nyarwanda yariyandikishije akiriya \u2014 aha ibara igihe abantu bafungura link zawe.</td></tr>';
  } catch (e) {}
}
function shareTournament() {
  const text = "\ud83c\udfc6 IRUSHANWA RYA WEEKEND kuri CamaFlix Films!\nSangiza link yawe, abantu barebe filme \u2014 ubaha amafaranga kuri MoMo \ud83d\udcb8\n" + myReferralLink();
  window.open("https://api.whatsapp.com/send?text=" + encodeURIComponent(text), "_blank");
}
function copyTourLink() {
  const l = myReferralLink();
  if (navigator.clipboard) navigator.clipboard.writeText(l).then(() => alert("Link copied \u2705")).catch(() => {});
  else alert("Link yawe: " + l);
}

const VIP_CODES = { "CAMA-VIP": 365 };

function vipExpiry() {
  try {
    const v = localStorage.getItem("camaflix_vip_ok");
    if (v === "1") return null;
    if (!v) return "none";
    const exp = Date.parse(v);
    if (isNaN(exp) || exp <= Date.now()) { localStorage.removeItem("camaflix_vip_ok"); return "expired"; }
    return exp;
  } catch (e) { return "none"; }
}

function deviceVip() {
  const st = vipExpiry();
  return st === null || typeof st === "number";
}

async function activateVipDevice() {
  const code = (document.getElementById("vipCodeInput") || {value: ""}).value.trim().toUpperCase();
  if (!code) return;
  const ownerDays = VIP_CODES[code];
  if (ownerDays) {
    const exp = new Date(Date.now() + ownerDays * 86400000);
    localStorage.setItem("camaflix_vip_ok", exp.toISOString());
    alert(`VIP activated on this device until ${exp.toLocaleDateString()} (${ownerDays} days). When the pass ends, VIP HD locks automatically.`);
    if (currentMovie) switchServer("vip"); else show("home");
    return;
  }
  try {
    /* Activation runs server-side via the admin endpoint's vip scope: the
       visitor only ever sends their code and device id, so token codes and
       device bindings are not readable or writable from the browser. */
    const r = await fetch("/api/admin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope: "vip", action: "activate", code: code, device: deviceId() })
    });
    const j = await r.json();
    if (j.error) { alert("VIP Activation Error: " + j.error); return; }
    if (j.status === "not_found") { alert("Wrong VIP code. Pay via MTN MoMo to 1599372 (Camarade) — dial *182*8*1*1599372# — or Airtel Money to 881599372 (Camarade) — dial *182*8*1*881599372# — and confirm on WhatsApp to receive your token from Camarade."); return; }
    if (j.status === "bound") {
      alert("\ud83d\udd12 This VIP token is already active on another device.\n\nTo use it here too (or move it here), WhatsApp Camarade (0798373539) \u2014 this device's approval request is saved on the token.\n\nAfter Camarade approves it, enter the token here again.");
      return;
    }
    const expMs = j.expires_at ? Date.parse(j.expires_at) : 0;
    if (j.status === "activated" && j.plan) {
      logActivity(`VIP token ${code} activated \u2014 ${j.plan.label} until ${new Date(expMs).toLocaleDateString()}.`);
    }
    if (!expMs || expMs <= Date.now()) { alert("\u23f3 This VIP token has expired. WhatsApp Camarade (0798373539) to renew."); return; }
    localStorage.setItem("camaflix_vip_ok", new Date(expMs).toISOString());
    alert(`VIP activated on this device until ${new Date(expMs).toLocaleDateString()}. When the pass ends, VIP HD locks automatically.`);
    if (currentMovie) switchServer("vip"); else show("home");
  } catch (err) { alert("VIP Activation Error: " + err.message); }
}

/* Agasobanuye Now VIP refs resolve at play time through /api/watch?vip=1
   (their m3u8 links expire after ~4h, so they are never stored playable).
   Every other vip url plays as stored. */
let _vipResolving = false;
async function playVipSrc(raw) {
  const s = String(raw || "");
  if (s.indexOf("/api/watch?vip=1") === -1) { setPlayerSrc(s); return; }
  if (_vipResolving) return;
  _vipResolving = true;
  try {
    const r = await fetch(s, { headers: { "x-admin-pin": (typeof _adminPin === "function" && typeof isAdminUnlocked !== "undefined" && isAdminUnlocked) ? _adminPin() : "" } });
    const data = await r.json().catch(() => null);
    if (data && data.success && data.stream_url) setPlayerSrc(data.stream_url);
    else {
      alert("VIP HD stream could not be resolved right now" + (data && data.error ? " (" + data.error + ")" : "") + ". Server 1 keeps playing \u2014 enjoy!");
      switchServer(1);
    }
  } catch (eVip) {
    alert("VIP HD stream could not be resolved right now. Server 1 keeps playing \u2014 enjoy!");
    switchServer(1);
  } finally { _vipResolving = false; }
}

/* SERVER 2 SOURCE RESOLVER: the row's second stream. The part's own
   server2Url first, then the legacy telegramUrl, then the backfilled
   Server 2 file (downloadOverride) played through the same Cloudflare
   worker the download button uses — it sends the Referer hotlink-protected
   hosts (media.agasobanuyenow.com) demand. Landing-page hosts (MediaFire,
   Mega, Telegram, dead anonsharing) are download-only, never a video src. */
function server2SrvPlayUrl(row, partObj) {
  if (!row) return "";
  const part2 = partObj ? String(partObj.server2Url || partObj.server2_url || partObj.mirror_url || partObj.downloadOverride || "").trim() : "";
  if (part2) return part2;
  const grouped = Array.isArray(row.watchAliases) && row.watchAliases.length > 0;
  const partTelegram = partObj ? String(partObj.telegramUrl || partObj.telegram_url || "").trim() : "";
  const tg = String(partTelegram || (!grouped ? row.telegramUrl || row.telegram_url || "" : "")).trim();
  if (tg) return absoluteUrl(tg);
  const rowOverride = grouped ? "" : row.downloadOverride || row.mirror_url || "";
  const raw = absoluteUrl(String((partObj && (partObj.downloadOverride || partObj.mirror_url)) || rowOverride || "").trim());
  if (!raw || !/^https?:\/\//i.test(raw)) return "";
  if (/mediafire\.com|mega\.nz|t\.me\/|telegram\.org|youtube\.com|youtu\.be|anonsharing\.com|burstcloud\.co/i.test(raw)) return "";
  const dl = parseUniversalLink(raw).downloadUrl || "";
  const cand = (dl && isDirectFileUrl(dl)) ? dl : (isDirectFileUrl(raw) ? raw : "");
  if (!cand) return "";
  return buildDownloadUrl(cand, (row.title || "Camaflix") + "-Server2-Camaflix.mp4");
}

function switchServer(serverNum) {
  if (currentMovie && (currentMovie.comingSoon || currentMovie.coming_soon)) return;
  if (!currentMovie) {
    /* Catalog still booting — recover the row from the SSR watch page (or the
       loaded catalog) instead of failing silently; remember which server the
       visitor asked for and apply it once the movie is open. */
    window.__pendingServer = serverNum;
    try { if (tryOpenFromWatchPath(false)) return; } catch (eW) {}
    return;
  }
  if (serverNum === "vip") {
    if (!deviceVip()) { show("vip"); return; }
    const vips = currentMovie ? getVipUrls(currentMovie) : [];
    if (!currentMovie || !vips.length) {
      alert("VIP HD is not available for this title yet. Server 1 keeps playing — enjoy!");
      return;
    }
    activeServer = "vip";
    hideNoWatchPlaceholder();
    const badge = document.getElementById("serverBadgeVip");
    if (badge) badge.classList.add("vip-active");
    document.getElementById("serverBtn1").classList.remove("active");
    document.getElementById("serverBtn2").classList.remove("active");
    if (currentMovie.type === "series" && currentMovie.episodes && currentMovie.episodes.length > 0) {
      playEpisode(currentEpIndex, document.querySelectorAll(".ep-item")[currentEpIndex]);
      return;
    }
    const parts = getMovieParts(currentMovie);
    const vIdx = parts ? partIndexForList(parts.list, activePart) : 0;
    playVipSrc(vips[Math.min(vIdx, vips.length - 1)]);
    return;
  }
  activeServer = serverNum;
  const badge0 = document.getElementById("serverBadgeVip");
  if (badge0) badge0.classList.remove("vip-active");
  document.getElementById("serverBtn1").classList.toggle("active", serverNum === 1);
  document.getElementById("serverBtn2").classList.toggle("active", serverNum === 2);
  const iframe = document.getElementById("drivePlayer");
  const dlBtn = document.getElementById("wDownloadBtn");
  const parts = getMovieParts(currentMovie);

  // DOWNLOAD WATERMARK HOOK: downloads stream directly from the third-party
  // host (Google Drive / Mega / Telegram), so the browser cannot re-encode
  // the MP4 to burn the "Camaflix films" watermark. buildDownloadUrl() keeps
  // the direct links working as-is; if you later deploy an FFmpeg proxy,
  // just set WATERMARK_WORKER_URL (top of this script) and every
  // wDownloadBtn.href below is automatically routed through
  // <WATERMARK_WORKER_URL>?url=<source>&filename=<name> for server-side
  // watermark burning. No other change needed.

  if (parts) {
    const selectedPart = parts.list[partIndexForList(parts.list, activePart)] || parts.partA;
    const pw = partWatchableUrl(selectedPart);
    const partDl = parseUniversalLink(selectedPart.dl || selectedPart.url || selectedPart.watchUrl || pw || "").downloadUrl || "";
    const grouped = Array.isArray(currentMovie.watchAliases) && currentMovie.watchAliases.length > 0;
    const rowDownload = grouped ? "" : currentMovie.downloadOverride || currentMovie.downloadUrl || currentMovie.download_url || currentMovie.mirror_url || currentMovie.watchUrl || currentMovie.video_url || currentMovie.videoUrl || currentMovie.telegramUrl || "";
    const dlRaw = selectedPart.downloadOverride || selectedPart.mirror_url || selectedPart.downloadUrl || selectedPart.download_url || selectedPart.url || selectedPart.watchUrl || partDl || rowDownload;
    markDl(dlBtn, dlRaw || "#", `${currentMovie.title}-Part-${activePart}-Camaflix.mp4`);
    dlBtn.style.display = dlRaw ? "" : "none";
    dlBtn.innerText = `Download Part ${activePart}`;
    const s1 = document.getElementById("serverBtn1");
    const s2 = document.getElementById("serverBtn2");
    const srv2 = server2SrvPlayUrl(currentMovie, selectedPart);
    if (s1) s1.style.display = pw ? "" : "none";
    if (s2) s2.style.display = srv2 ? "" : "none";
    if (serverNum === 2) {
      if (!srv2) { switchServer(1); try { dlToast("Server 2 is not available for this title — Server 1 keeps playing."); } catch (eT2) {} return; }
      hideNoWatchPlaceholder();
      setPlayerSrc(srv2);
      return;
    }
    if (pw) { hideNoWatchPlaceholder(); setPlayerSrc(pw); }
    else { showNoWatchPlaceholder(dlRaw ? `Watch link not added for Part ${activePart} yet — Download Part ${activePart} below.` : `Part ${activePart} links not added yet — coming soon.`); }
    return;
  }

  const hasEpisodes = currentMovie.type === "series" && currentMovie.episodes && currentMovie.episodes.length > 0;
  const activeEpisode = hasEpisodes ? currentMovie.episodes[currentEpIndex] : null;
  const groupedRow = Array.isArray(currentMovie.watchAliases) && currentMovie.watchAliases.length > 0;
  const rowDownload2 = currentMovie.downloadOverride || currentMovie.downloadUrl || currentMovie.download_url || currentMovie.mirror_url || currentMovie.watchUrl || currentMovie.video_url || currentMovie.videoUrl || currentMovie.telegramUrl || parseUniversalLink(watchSrcFor(currentMovie) || "").downloadUrl || "";
  const rawDl2 = activeEpisode ? epDlRaw(activeEpisode) || (!groupedRow ? rowDownload2 : "") : rowDownload2;
  const dlRaw2 = deadStreamUrl(rawDl2) ? "" : rawDl2;
  markDl(dlBtn, dlRaw2 || "#", `${currentMovie.title}-Camaflix.mp4`);
  dlBtn.style.display = dlRaw2 ? "" : "none";
  dlBtn.innerText = "Download";

  const s1b = document.getElementById("serverBtn1");
  const s2b = document.getElementById("serverBtn2");
  const srv2 = server2SrvPlayUrl(currentMovie, activeEpisode);
  if (s1b) s1b.style.display = (hasEpisodes || watchSrcFor(currentMovie)) ? "" : "none";
  if (s2b) s2b.style.display = srv2 ? "" : "none";
  if (serverNum === 2) {
    if (!srv2) {
      if (s2b) s2b.style.display = "none";
      switchServer(1);
      try { dlToast("Server 2 is not available for this title — Server 1 keeps playing."); } catch (eT3) {}
      return;
    }
    hideNoWatchPlaceholder();
    setPlayerSrc(srv2);
    return;
  }
  if (currentMovie.type === "series" && currentMovie.episodes && currentMovie.episodes.length > 0) {
    playEpisode(currentEpIndex, document.querySelectorAll(".ep-item")[currentEpIndex]);
    return;
  }
  const wSrc = watchSrcFor(currentMovie);
  if (wSrc) { hideNoWatchPlaceholder(); setPlayerSrc(wSrc); }
  else { showNoWatchPlaceholder(dlRaw2 ? "This title's watch link is not available right now — Download it below." : "The watch link for this title is not available right now — check back soon."); }
}

function expandPic(src, name) {
  const v = document.getElementById("picViewer");
  if (!v || !src) return;
  const img = v.querySelector("img");
  img.style.display = "";
  img.src = dubPhotoUrl(src, 800);
  img.alt = name || "Photo";
  v.style.display = "flex";
}

function openDubber(name) {
  const target = "/umusobanuzi/" + dubberSlugFor(name);
  if (window.location.pathname !== target) { window.location.href = target; return; }
  const d = findDubber(name) || {name, bio: `Titles interpreted by ${name} on CamaFlix.`, img: "/icon-192.png"};
  const dn = toTitleCase(d.name);
  document.getElementById("dpName").innerText = dn;
  document.getElementById("dpName2").innerText = dn;
  document.getElementById("dpBio").innerText = d.bio;
  document.getElementById("dpImg").src = dubPhotoUrl(d.img, 400);
  document.getElementById("dpTitle").innerText = `Titles by ${dn}`;
  const works = MOVIES.filter(m => sameName(m.dubber, d.name));
  document.getElementById("dpCount").innerText = works.length;
  document.getElementById("dpGrid").innerHTML = works.length ? works.map(card).join("") : `<div class="empty-state">No titles uploaded yet for ${escapeHtml(dn)}.</div>`;
  document.getElementById("dpLatestBtn").onclick = () => openMovie((works[0] || MOVIES[0]).title, true, {dubber:(works[0] || MOVIES[0]).dubber});
  show("dubberProfile");
}

function toggleFollow(btn) {
  btn.classList.toggle("following");
  btn.innerText = btn.classList.contains("following") ? "Following" : "+ Follow";
}

function watchShareText() {
  const title = document.getElementById("wTitle") ? document.getElementById("wTitle").innerText : (currentMovie ? currentMovie.title : "");
  const dub = currentMovie ? currentMovie.dubber : "";
  return `${dub} • Watch ${title} on Camaflix Films ${window.location.href}`;
}

function shareOnWhatsApp() {
  window.open("https://api.whatsapp.com/send?text=" + encodeURIComponent(watchShareText()), "_blank");
}

function copyWatchLink() {
  const text = watchShareText();
  if (navigator.clipboard) {
    navigator.clipboard.writeText(text).then(() => alert("Link copied to clipboard!")).catch(() => {
      if (navigator.share) navigator.share({title: "Camaflix Films", text}).catch(() => {});
    });
  } else {
    alert("Link copied to clipboard!\n" + text);
  }
}

/* WhatsApp auto-share prompt (Owner Portal): the native share sheet only opens
   inside a real user tap, so after publishing we show this prompt — tapping the
   green button gives the fresh gesture mobile browsers require. */
function showWhatsAppSharePrompt(waCaption) {
  const prev = document.getElementById("waSharePromptOverlay");
  if (prev) prev.remove();
  const ov = document.createElement("div");
  ov.id = "waSharePromptOverlay";
  ov.style.cssText = "position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.78);display:flex;align-items:center;justify-content:center;padding:18px";
  const box = document.createElement("div");
  box.style.cssText = "background:#101410;border:1px solid #25D366;border-radius:16px;max-width:430px;width:100%;padding:20px 18px;text-align:center;font-family:inherit;box-shadow:0 18px 60px rgba(0,0,0,.7);position:relative";
  const h = document.createElement("div");
  h.textContent = "Movie is live! Share it now";
  h.style.cssText = "color:#25D366;font-weight:800;font-size:17px;margin-bottom:10px";
  const p = document.createElement("div");
  p.textContent = waCaption;
  p.style.cssText = "background:#0a0d0a;border:1px solid #2c3a2c;border-radius:10px;color:#ddd;font-size:12.5px;line-height:1.5;text-align:left;max-height:130px;overflow:auto;padding:10px 12px;white-space:pre-wrap;word-break:break-word;margin-bottom:14px";
  const btnRow = document.createElement("div");
  btnRow.style.cssText = "display:flex;gap:8px;justify-content:center;flex-wrap:wrap";
  const shareBtn = document.createElement("button");
  shareBtn.textContent = "Share on WhatsApp";
  shareBtn.style.cssText = "background:#25D366;color:#000;border:none;border-radius:22px;padding:12px 22px;font-weight:800;font-size:15px;cursor:pointer;min-height:44px";
  const copyBtn = document.createElement("button");
  copyBtn.textContent = "Copy caption";
  copyBtn.style.cssText = "background:#1c1f1c;color:#eee;border:1px solid #3a4a3a;border-radius:22px;padding:12px 18px;font-weight:700;font-size:14px;cursor:pointer;min-height:44px";
  const closeBtn = document.createElement("button");
  closeBtn.innerHTML = icon("x", 14);
  closeBtn.setAttribute("aria-label", "Close");
  closeBtn.style.cssText = "background:transparent;color:#888;border:none;font-size:18px;cursor:pointer;padding:6px 10px;position:absolute;top:8px;right:12px";
  const openWa = function () {
    const u = "https://api.whatsapp.com/send?text=" + encodeURIComponent(waCaption);
    try { window.open(u, "_blank"); } catch (e) { location.href = u; }
  };
  shareBtn.onclick = async function () {
    try {
      if (navigator.share) {
        await navigator.share({ title: "Camaflix Films", text: waCaption });
      } else {
        openWa();
      }
    } catch (err) {
      if (!err || err.name !== "AbortError") {
        if (navigator.clipboard && navigator.clipboard.writeText) { try { navigator.clipboard.writeText(waCaption); } catch (e2) {} }
        openWa();
      }
    }
    ov.remove();
  };
  copyBtn.onclick = function () {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(waCaption).then(function () { copyBtn.textContent = "Copied!"; setTimeout(function () { copyBtn.textContent = "Copy caption"; }, 1800); }).catch(function () { openWa(); });
    } else { openWa(); }
  };
  closeBtn.onclick = function () { ov.remove(); };
  ov.onclick = function (e) { if (e.target === ov) ov.remove(); };
  box.appendChild(closeBtn);
  box.appendChild(h);
  box.appendChild(p);
  btnRow.appendChild(shareBtn);
  btnRow.appendChild(copyBtn);
  box.appendChild(btnRow);
  ov.appendChild(box);
  document.body.appendChild(ov);
}

function shareMovie() {
  const text = watchShareText();
  if (navigator.share) navigator.share({title: "Camaflix Films", text}).catch(() => {});
  else if (navigator.clipboard) {
    navigator.clipboard.writeText(text);
    alert("Link copied to clipboard!");
  }
}

function reportIssue() {
  window.open("https://whatsapp.com/channel/0029Vb9BtmLHQbS4UHSUlu0b", "_blank");
}

/* Heavy hidden modal builds its inner HTML only on first open so it never
   slows the initial DOM render. */
function ensureVipModal() {
  const el = document.getElementById("vipModal");
  if (!el || el.firstElementChild) return;
  el.innerHTML = `
  <div class="modal">
    <h3 id="modalPlanTitle"><svg class="ic" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-1.5 11h-15z"/></svg> Weekly VIP Pass — 2,000 RWF</h3>
    <p>Tap a button below to open your phone dialer with the exact <b>MTN MoMo</b> code and amount prefilled, then confirm on WhatsApp for instant <svg class="ic" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-1.5 11h-15z"/></svg> VIP activation:</p>
    <div class="momo-code" id="modalMomoCode">MoMo: 1599372 (Camarade) — dial *182*8*1*1599372#</div>
    <div id="modalUssdBox" style="display:flex;flex-direction:column;gap:8px;margin:10px 0"></div>
    <div id="modalUssdHelper" style="display:none;margin:10px 0;padding:12px;border-radius:10px;background:#141416;border:1px solid #ffcc00;color:#fff;font-size:13px;text-align:left"></div>
    <div style="display:flex;gap:10px;justify-content:center">
      <button class="watch" style="background:#25D366;color:#000" id="modalWaBtn"><img src="/whatsapp-icon.png" alt="WhatsApp" class="wa-icon"> Confirm on WhatsApp</button>
      <button class="ghost" onclick="closeVipModal()">Close</button>
    </div>
  </div>`;
}
/* ONE-TAP MOBILE MONEY helpers: parse the plan price ("Weekly Pass — 2,000 RWF"
   -> "2000") and build a tel: USSD link where '#' is URL-encoded as %23 so
   mobile browsers hand the FULL USSD string to the phone dialer instead of
   stripping it as a fragment. */
function vipPlanAmount(plan) {
  const m = String(plan || "").replace(/,/g, "").match(/(\d{3,6})\s*RWF/i);
  return m ? m[1] : "";
}
function vipUssdTel(ussd) { return "tel:" + ussd.replace(/#/g, "%23"); }
function openVipModal(plan) {
  ensureVipModal();
  document.getElementById("modalPlanTitle").innerText = plan;
  /* Prefilled USSD dialer: MTN MoMo Pay merchant 1599372 (Camarade) with the
     plan amount baked in, plus a direct-transfer fallback to 0798373539 for
     any MTN line. Desktop visitors (no dialer) get the exact code to dial on
     their phone instead. */
  const amount = vipPlanAmount(plan);
  const ussdBox = document.getElementById("modalUssdBox");
  const ussdHelper = document.getElementById("modalUssdHelper");
  const momoCodeEl = document.getElementById("modalMomoCode");
  if (momoCodeEl) momoCodeEl.innerText = amount
    ? "MoMo: 1599372 (Camarade) — dial *182*8*1*1599372*" + amount + "#  •  Airtel: 881599372 (Camarade) — dial *182*8*1*881599372*" + amount + "#"
    : "MoMo: 1599372 (Camarade) — dial *182*8*1*1599372#  •  Airtel: 881599372 (Camarade) — dial *182*8*1*881599372#";
  if (ussdBox && amount) {
    const ussdMomo = "*182*8*1*1599372*" + amount + "#";
    const ussdAirtel = "*182*8*1*881599372*" + amount + "#";
    const ussdDirect = "*182*1*1*0798373539*" + amount + "#";
    ussdBox.innerHTML =
      '<a class="watch" style="background:#ffcc00;color:#000;text-decoration:none;display:block" data-ussd="' + ussdMomo + '" href="' + vipUssdTel(ussdMomo) + '">'+ icon("phone-call", 14) +' Pay ' + amount + " RWF — Dial MTN MoMo (one tap)</a>" +
      '<a class="watch" style="background:#e40000;color:#fff;text-decoration:none;display:block" data-ussd="' + ussdAirtel + '" href="' + vipUssdTel(ussdAirtel) + '">'+ icon("phone-call", 14) +' Pay ' + amount + " RWF — Dial Airtel Money (one tap)</a>" +
      '<a class="ghost" style="text-decoration:none;display:block" data-ussd="' + ussdDirect + '" href="' + vipUssdTel(ussdDirect) + '">'+ icon("phone-call", 14) +' Pay from any MTN line to 0798373539</a>';
    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
    if (!isMobile && ussdHelper) {
      /* Desktop fallback: no dialer — show the exact USSD code to dial manually. */
      ussdBox.querySelectorAll("a[data-ussd]").forEach(function (a) {
        a.addEventListener("click", function (e) {
          e.preventDefault();
          ussdHelper.style.display = "block";
          ussdHelper.innerHTML = "<strong>" + amount + " RWF:</strong> Dial <code style=\"background:#262629;padding:2px 8px;border-radius:6px;color:#ffcc00;font-weight:700\">" + a.getAttribute("data-ussd") + "</code> on your phone, then enter your Mobile Money PIN to confirm.";
        });
      });
    } else if (ussdHelper) { ussdHelper.style.display = "none"; }
  }
  document.getElementById("modalWaBtn").onclick = () => {
    window.open("https://wa.me/250798373539?text=" + encodeURIComponent("Hi, I paid for VIP: " + plan + ". Here is my MoMo confirmation to 1599372 (Camarade):"), "_blank");
  };
  document.getElementById("vipModal").classList.add("open");
}
function closeVipModal() { document.getElementById("vipModal").classList.remove("open"); }

