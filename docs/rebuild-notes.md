# Camaflix reset — what was kept, where it lives

The repo was reset to a minimal Next.js shell on the way to a full rebuild
modeled on agasobanuyenow.com (100% server-rendered pages, edge-cached HTML,
owned media delivery, per-page data inlined in the HTML instead of client API
bootstrapping). Only three Camaflix features survive the reset.

## The keep-set (still live in the reset build)

| Feature | Server | Client (to port) |
|---|---|---|
| Owner portal | `lib/api/admin.js` (`/api/admin`, PIN-gated CRUD, episodes, VIP, AI cover fallback) | `legacy/old-build/public/app/07-admin.js` (admin UI), `09-admin-api.js`, `04-portal.js` (portal screens) |
| AI assistant | `lib/api/chat.js` (`/api/chat`, Gemini multimodal + catalog grounding + user memory) | `legacy/old-build/public/app/08-chat.js` (chat UI) |
| Dubber pills | server helpers in `legacy/old-build/lib/api/interpreter.js` (`dubberSlugOf`, `sameDubber`, dubber row lookup) | pill rendering + server switching in `legacy/old-build/public/app/05-vip.js` and `04-portal.js` |

Shared server deps kept for the keep-set: `lib/shield.js` (anti-bot), 
`lib/refresh-posters.js` + `lib/adult-rating.js` (poster refresh cron,
`/api/refresh-posters`, wired in `vercel.json`).

## The rebuild targets (from the agasobanuyenow teardown)

1. Full SSR pages with data inlined in the HTML — no client catalog boot.
2. Edge-cached HTML (`Cache-Control: s-maxage=60, stale-while-revalidate=86400`).
3. Owned media delivery (self-hosted MP4/HLS on own CDN host, signed URLs) —
   ends dead hotlinked-player churn and in-embed ads.
4. ID-keyed watch URLs with cosmetic slugs (renames never break links).
5. Video sitemap + lean robots.
6. Port of dubber pills into the new player, AI chat into the new shell,
   owner portal onto the kept `/api/admin`.

## Database

Unchanged: Supabase table `movies` (3,681 rows), schema in
`supabase_schema.sql`, VIP one-device policy in `vip_one_device_rls.sql`.

## Pending DB decisions (carried over, untouched by the reset)

- 146 rows with no playable stream; 380 rows with "Camaflix"/empty dubber.
- ~43 exact + ~30 near-duplicate title groups.
- 383 TMDB-verified staged titles (95 agasobanuyetimes + 288 firime) ready to insert.
