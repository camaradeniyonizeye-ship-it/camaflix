-- ============================================================
-- CAMAFLIX mirror setup: run this ONCE in each NEW mirror project's
-- SQL editor (Dashboard > SQL Editor).
--
--   movies2 (vuprnpmiskhaxamzacyy) -> run the `movies` block
--   series2 (ulsptkmaswjdszxxhsla) -> run the `series` block
--
-- Columns are an exact match of the live Server 1 `movies` /
-- Server 2 `series` tables (fetched 2026-12-14), so rows sync 1:1.
-- After running this, the audit script (--apply) will create/update
-- rows and delete duplicates on these mirrors automatically.
-- ============================================================

-- ---------- shared shape (used by both movies and series) ----------
-- movies-mirror block:
create table if not exists movies (
  id bigserial primary key,
  title text,
  type text,
  year int,
  genre text,
  genres jsonb,
  dubber text,
  rating double precision,
  views bigint default 0,
  "desc" text,
  img text,
  watchUrl text,
  downloadUrl text,
  telegramUrl text,
  episodes jsonb,
  created_at timestamptz default now(),
  country text,
  downloadOverride text,
  countries jsonb,
  coming_soon boolean default false,
  vip_url text,
  trailer text
);

create index if not exists movies_dubber_idx on movies (dubber);
create index if not exists movies_created_idx on movies (created_at desc);
create index if not exists movies_year_idx on movies (year);

alter table movies enable row level security;
drop policy if exists "public read movies" on movies;
create policy "public read movies" on movies for select using (true);

-- ---------- series-mirror block (run INSTEAD on series2) ----------
create table if not exists series (
  id bigserial primary key,
  title text,
  type text,
  year int,
  genre text,
  genres jsonb,
  dubber text,
  rating double precision,
  views bigint default 0,
  "desc" text,
  img text,
  watchUrl text,
  downloadUrl text,
  telegramUrl text,
  episodes jsonb,
  created_at timestamptz default now(),
  country text,
  downloadOverride text,
  countries jsonb,
  coming_soon boolean default false,
  vip_url text,
  trailer text
);

create index if not exists series_dubber_idx on series (dubber);
create index if not exists series_created_idx on series (created_at desc);
create index if not exists series_year_idx on series (year);

alter table series enable row level security;
drop policy if exists "public read series" on series;
create policy "public read series" on series for select using (true);
