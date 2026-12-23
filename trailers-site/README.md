# Camaflix Trailers — the twin site

This folder is the **standalone Camaflix Trailers site** (`index.html` — one
self-contained file, no build step). It is a **separate site** from the main
platform; the two stay connected:

## How the two sites are connected

1. **Same Supabase database.** The trailer site reads the live `movies` table
   (rows where `trailer` is not empty) with the publishable key — the same
   posters, titles, metadata and playable trailers as the main site. Likes and
   comments are shared too (`likes` / `comments` tables).
2. **Coming Soon is auto-fed from the main repo.** The nightly cron
   `/api/trailers-fetch` (in the main camaflix repo, Cloudflare cron) fetches
   upcoming movies + on-the-air series from TMDB with their official YouTube
   trailers and upserts them into `public.upcoming_trailers`. This site merges
   that table into its Coming Soon row.
3. **Cross-links.** "🎬 Watch Full Movies" / "Watch Full Movie" buttons here
   deep-link to the exact title on `camaflixfilms.camaradeniyonizeye.workers.dev/watch/<slug>`;
   the main site footer links back to this site.

## Deploy

Host this folder as its own project (e.g. the existing
`camaflix-trailers.camaradeniyonizeye.workers.dev`):

- Cloudflare: deploy this folder as static assets to the existing
  `camaflix-trailers.camaradeniyonizeye.workers.dev` project (Wrangler/Cloudflare
dashboard static upload), **or**
- simply replace `index.html` in the existing trailers project with this file.

No environment variables needed — the Supabase URL and publishable key are
public anon credentials, same as the main site.

## One-time DB setup

Run `../supabase/trailers-setup.sql` once in **Supabase Dashboard → SQL
Editor** to create `public.upcoming_trailers`. Until then the site works
fully from the catalog alone and simply shows no fetched Coming Soon titles.
