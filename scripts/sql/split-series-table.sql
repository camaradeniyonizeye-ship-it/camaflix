-- ============================================================
-- CAMAFLIX: split series/seasons out of the `movies` table
-- Run this in the Supabase SQL editor (Dashboard > SQL Editor).
--
-- Order matters:
--   STEP 1 creates the `series` table,
--   STEP 2 copies every type='series' row into it,
--   STEP 3 (run ONLY after verifying the counts) removes them from `movies`.
--
-- The deployed code reads BOTH tables and falls back to the movies table
-- when `series` is missing or empty, so you can run Steps 1-2 at any time
-- with zero downtime. Only run STEP 3 when the counts match.
-- ============================================================

-- ---------- STEP 1: create the `series` table with identical columns ----------
create table if not exists series (
  like movies including defaults including generated including identity including storage including comments
);

-- Primary key (LIKE does not copy the PK constraint under a new table name).
do $$
begin
  if not exists (
    select 1 from pg_constraint c join pg_class t on t.oid = c.conrelid
    where t.relname = 'series' and c.contype = 'p'
  ) then
    execute 'alter table series add primary key (id)';
  end if;
end $$;

-- Hot-path indexes (mirrors the movies catalog reads).
create index if not exists series_dubber_idx on series (dubber);
create index if not exists series_created_idx on series (created_at desc);
create index if not exists series_year_idx on series (year);

-- Row Level Security: mirror movies (public read via anon key; writes go
-- through the server with the service role key which bypasses RLS).
alter table series enable row level security;
drop policy if exists "public read series" on series;
create policy "public read series" on series for select using (true);

-- ---------- STEP 2: copy every series/season row ----------
insert into series select * from movies where type = 'series'
on conflict (id) do nothing;

-- ---------- VERIFY (run these, they must return the same number) ----------
-- select count(*) from movies where type = 'series';
-- select count(*) from series;

-- ---------- STEP 3: ONLY after the counts match, empty movies of series ----------
-- delete from movies where type = 'series';
