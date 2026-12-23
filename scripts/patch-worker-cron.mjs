/* Post-build patch for .open-next/worker.js (OpenNext template has no
   `scheduled` export). Wires the wrangler.jsonc cron triggers
   (triggers.crons) to the existing API routes, authenticating with the
   CRON_SECRET bearer token that /api/refresh-posters and
   /api/trailers-fetch already accept.

   Runs automatically as part of `npm run cloudflare-build`. */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const workerPath = join(root, ".open-next", "worker.js");

if (!existsSync(workerPath)) {
  console.error("[cron-patch] .open-next/worker.js not found - run opennextjs-cloudflare build first");
  process.exit(1);
}

let src = readFileSync(workerPath, "utf8");

if (src.includes("__camaflixCronBridge")) {
  console.log("[cron-patch] already applied");
  process.exit(0);
}

const marker = "export default {";
const idx = src.indexOf(marker);
if (idx === -1) {
  console.error("[cron-patch] could not find 'export default {' in .open-next/worker.js - OpenNext template changed?");
  process.exit(1);
}

src = src.slice(0, idx) + "const __camaflixCronBridge = {" + src.slice(idx + marker.length);

src += `
// ---- Camaflix cron bridge (added by scripts/patch-worker-cron.mjs) ----
const __camaflixCrons = {
  "0 3 * * 1": "/api/refresh-posters",
  "0 5 * * *": "/api/trailers-fetch",
};
const __camaflixSiteFallback = "https://camaflixfilms.camaradeniyonizeye.workers.dev";

export default {
  fetch: __camaflixCronBridge.fetch,
  scheduled(event, env, ctx) {
    const path = __camaflixCrons[event && event.cron];
    if (!path) return;
    const base = String((env && env.NEXT_PUBLIC_SITE_URL) || __camaflixSiteFallback).replace(/\\/+$/, "");
    const secret = String((env && env.CRON_SECRET) || "");
    ctx.waitUntil(
      fetch(base + path, {
        headers: {
          Authorization: "Bearer " + secret,
          "User-Agent": "Mozilla/5.0 (compatible; CamaflixCron/1.0; +" + base + ")",
        },
      }).then(async (res) => {
        const text = await res.text();
        console.log("[cron] " + event.cron + " -> " + path + " : HTTP " + res.status + (text ? " " + text.slice(0, 200) : ""));
        if (!res.ok) throw new Error("Cron " + path + " failed with HTTP " + res.status);
      }),
    );
  },
};
`;

writeFileSync(workerPath, src);
console.log("[cron-patch] scheduled handler added to .open-next/worker.js");
