# Camaflix Films — Agent Rules

Multi-page Next.js streaming catalog deployed on **Cloudflare Workers ONLY** via
`@opennextjs/cloudflare` + `wrangler` (migrated off Vercel — never reintroduce
Vercel packages, configs, or `vercel.app` URLs).

## Hosting & Build (Cloudflare Workers ONLY)

- `wrangler.jsonc` must keep: `"name": "watch"`, `"main": ".open-next/worker.js"`,
  `"compatibility_flags": ["nodejs_compat", "global_fetch_strictly_public"]`,
  `"assets": { "directory": ".open-next/assets", "binding": "ASSETS" }`, and the
  `triggers.crons` schedule. The public URL is
  `https://watch.camaflixfilms.workers.dev`.
- `open-next.config.ts` exports `defineCloudflareConfig()`; `.open-next` stays gitignored.
- NEVER add `export const runtime = "edge"` to any page or API route.
- Keep `images: { unoptimized: true }` in `next.config.js`; no Next.js image optimization.
- Compressed Worker bundle must stay under 3 MiB (Free tier). No heavy server deps
  (sharp, puppeteer, large icon packs). `sharp` is devDependency-only for standalone
  scripts and the CI poster conversion. ffmpeg-based clipping (`/api/clip`) is
  intentionally disabled (501) — accepted gap, do not re-enable in the Worker.
- Poster AVIF self-hosting runs in **CI**, not the Worker:
  `scripts/convert-posters-avif.mjs` + `.github/workflows/posters-avif.yml`
  (Mondays 04:00 UTC, after the `/api/refresh-posters` cron). It needs
  `SUPABASE_SERVICE_ROLE_KEY` as a GitHub secret. `lib/poster-avif.js` in the
  Worker only throws/falls back — conversion must never be re-added there.
- After any config/routing/dependency change, run `npm run cloudflare-build`
  (OpenNext build + `scripts/patch-worker-cron.mjs`, which injects the cron
  `scheduled` handler into `.open-next/worker.js`) and confirm zero errors.
- `npm run deploy` = build + `wrangler deploy`.

## URLs & Env

- All canonical/OG/sitemap/robots/share URLs read from `process.env.NEXT_PUBLIC_SITE_URL`
  with fallback `https://watch.camaflixfilms.workers.dev`. Never hardcode another origin.
- Media proxy: `https://mp4-proxy.camaflixfilms.workers.dev` (separate Worker;
  its `ALLOWED_HOSTS` in `workers/mp4-proxy.js` must include the site origin).
- Cron routes `/api/refresh-posters` and `/api/trailers-fetch` authenticate with
  `Authorization: Bearer <CRON_SECRET>`; `lib/shield.js` accepts that bearer.

## Integrity

- Preserve the multi-page App Router structure; never collapse to a SPA.
- Do not delete Supabase client logic, admin auth (`ADMIN_PIN`, `X_ADMIN_SECRET`),
  or catalog fallback mechanisms without explicit approval.
- Lean Supabase queries; cache dynamic routes/sitemaps with
  `Cache-Control: public, s-maxage=3600, stale-while-revalidate=86400`.
