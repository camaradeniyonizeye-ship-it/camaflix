/* Site-to-Worker download link builder (shared by the React download button
   and offline audit scripts). Direct file links go straight to the live
   Worker (?url=&title=); landing-page hosts and non-file links fall through
   to the caller's own routing. Zero dependencies, no serverless functions. */

const SITE_BASE =
  (String((typeof process !== "undefined" && process.env && process.env.NEXT_PUBLIC_SITE_URL) || "").trim().replace(/\/+$/, "")) ||
  "https://camaflixfilms.camaradeniyonizeye.workers.dev";

const WORKER_BASE =
  (typeof process !== "undefined" && process.env && process.env.NEXT_PUBLIC_DOWNLOAD_WORKER_URL) ||
  "https://mp4-proxy.camaradeniyonizeye.workers.dev";

/* Hosts whose links are download/stream PAGES, never raw files: sending them
   through the Worker would proxy an HTML page. Matches the page families the
   client already opens in a tab (02-cards.js dlHostPageFamily + landing list). */
const LANDING_HOST_RE = /(?:^|\.)(mega\.nz|mediafire\.com|youtube\.com|youtu\.be|isatafilez\.my|isatafilez\.com|anonsharing\.com|burstcloud\.co|vibuxer\.com)$/i;
const DIRECT_FILE_RE = /\.(mp4|mkv|webm|mov|m4v)(\?|$)/i;

function pickUrl(obj, keys) {
  for (const key of keys) {
    const val = obj ? obj[key] : null;
    if (typeof val === "string" && /^https?:\/\//i.test(val.trim())) {
      return val.trim();
    }
  }
  return "";
}

export function buildWorkerUrl(targetUrl, label, workerBase) {
  const out = new URL(workerBase || WORKER_BASE);
  out.searchParams.set("url", targetUrl);
  out.searchParams.set("title", String(label || "Camaflix").trim());
  return out.toString();
}

export function buildSiteDownloadAction(item, part) {
  const episodes = Array.isArray(item && item.episodes) ? item.episodes : [];
  const chosen =
    part != null
      ? episodes.find((e) => Number(e && (e.part ?? e.episode ?? e.num)) === Number(part)) || null
      : null;

  const target =
    (chosen &&
      pickUrl(chosen, ["dl", "downloadUrl", "downloadLink", "downloadOverride", "watchUrl", "url"])) ||
    pickUrl(item, ["dl", "downloadOverride", "downloadUrl", "downloadLink", "watchUrl", "telegramUrl"]);

  if (!target) return { mode: "none", url: "" };

  let hostname = "";
  try {
    hostname = new URL(target).hostname;
  } catch (e) {
    return { mode: "none", url: "" };
  }

  if (LANDING_HOST_RE.test(hostname)) return { mode: "external", url: target };
  if (hostname.endsWith("googleusercontent.com")) return { mode: "direct", url: target };

  const baseName = String((item && item.title) || "Camaflix").trim();
  const partNum = chosen ? Number(chosen.part ?? chosen.episode ?? chosen.num ?? part) : null;
  const label =
    chosen && Number.isFinite(partNum)
      ? baseName + "-Pt" + String(partNum).padStart(2, "0")
      : baseName;

  if (DIRECT_FILE_RE.test(target)) {
    return { mode: "worker", url: buildWorkerUrl(target, label) };
  }

  const slug = encodeURIComponent((item && (item.slug || item.id)) || "");
  const partQuery = part != null ? "&part=" + encodeURIComponent(part) : "";
  return { mode: "api", url: "/api/download?slug=" + slug + partQuery };
}

/* Race backup candidates in parallel with a 2-byte Range read (body cancelled
   immediately) and return the first healthy URL, or the first candidate if
   none answer. Used by audit tooling to rank dead vs live links cheaply. */
export async function pickFastestLink(urls, timeoutMs) {
  const timeout = timeoutMs || 2500;
  const valid = [...new Set((urls || []).filter((u) => typeof u === "string" && /^https?:\/\//i.test(u)))];
  if (valid.length === 0) return "";

  const checks = valid.map(async (url) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const res = await fetch(url, {
        method: "GET",
        headers: {
          Referer: SITE_BASE + "/",
          Range: "bytes=0-1",
        },
        redirect: "follow",
        signal: controller.signal,
      });
      if (res.body && res.body.cancel) await res.body.cancel();
      if (res.status === 200 || res.status === 206) return url;
      throw new Error("HTTP " + res.status);
    } finally {
      clearTimeout(timer);
    }
  });

  try {
    return await Promise.any(checks);
  } catch (e) {
    return valid[0];
  }
}
