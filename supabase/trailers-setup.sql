-- Camaflix Trailers — ONE-TIME SETUP (run in Supabase Dashboard > SQL Editor)
--
-- The trailer twin site (camaflixfilms.camaradeniyonizeye.workers.dev/trailers.html) does NOT need
-- a copy of the catalog: it plays the SAME trailers, posters, titles and
-- metadata the main site already has, read live from the existing `movies`
-- table (rows where trailer is not empty) with the publishable key.
--
-- The ONLY new table is `upcoming_trailers`: titles the daily TMDB fetcher
-- (/api/trailers-fetch) adds automatically — films/series releasing soon that
-- are NOT in the catalog yet, shown in the "Coming Soon" row of the site.
--
-- Safe to re-run: it only creates what does not exist yet.

create table if not exists public.upcoming_trailers (
  id bigint generated always as identity primary key,
  tmdb_id integer not null unique,        -- TMDB id, for idempotent daily upserts
  title text not null,
  type text not null default 'movie',     -- 'movie' | 'series'
  year integer,
  genre text default '',
  overview text default '',
  poster text default '',                 -- TMDB w342 poster URL
  backdrop text default '',               -- TMDB w780 backdrop URL
  trailer_url text default '',            -- YouTube watch URL of the trailer
  release_date date,                      -- TMDB release / first-air date
  popularity numeric default 0,           -- TMDB popularity, to pick the featured hero
  created_at timestamptz not null default now()
);

create index if not exists idx_upcoming_release on public.upcoming_trailers (release_date desc nulls last);
create index if not exists idx_upcoming_type on public.upcoming_trailers (type);

-- Visitors read anonymously (publishable key); the cron fetcher and the Owner
-- Portal write with the service role key, which bypasses RLS entirely.
alter table public.upcoming_trailers enable row level security;

drop policy if exists "upcoming_public_read" on public.upcoming_trailers;
create policy "upcoming_public_read"
  on public.upcoming_trailers for select
  to anon, authenticated
  using (true);
