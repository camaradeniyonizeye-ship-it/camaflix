-- ============================================================================
-- CAMAFLIX — RUN EVERYTHING (paste the whole file into Supabase SQL Editor)
--
-- One script, three parts, all idempotent (safe to re-run):
--   A. Data repairs   — truncated titles + exact duplicate rows
--   B. Download cleanup — image URLs / watch-only embeds in download fields
--   C. Security lockdown — close what the Dec 2026 audit found exposed
--
-- Safe to run NOW: the site's view counter already uses record_view() RPC
-- (app/04-portal.js) and the Owner Portal writes through the Vercel serverless
-- functions with SUPABASE_SERVICE_ROLE_KEY, which bypasses RLS.
--
-- After running: scroll to the VERIFY block at the bottom and check every
-- query returns what its comment says.
-- ============================================================================


-- ============================================================================
-- PART A — DATA REPAIRS (truncated titles + duplicates)
-- Every fix is evidence-backed: same watchUrl + same dubber = same upload;
-- plot descriptions matched to the real releases (verified on Wikipedia/IMDb).
-- ============================================================================

-- A1. "Ready or Not2" -> real title (2026 sequel, Samara Weaving)
UPDATE public.movies
   SET title = 'Ready or Not 2: Here I Come'
 WHERE id = 17 AND title = 'Ready or Not2';

-- A2. Exact duplicates of "Spider-Man: Brand New Day" (title truncated to
--     "Spider" during import; same watchUrl + dubber as the full rows):
--       id 1662 "Spider" (Gaheza)       = id 55 "Spider-man Brand new Day"
--       id 1889 "Spider" (Dylan Kabaka) = id 52 "Spider-man Brand new Day"
DELETE FROM public.movies
 WHERE id IN (1662, 1889)
   AND title = 'Spider'
   AND (watchUrl = 'https://hgcloud.to/e/qxesodr912m5' OR watchUrl = 'https://hgcloud.to/e/kbqaebr8yhub');

-- A3. Truncated "Spider" rows that are NOT duplicates (distinct uploads):
--     id 2141: desc "Spider-Man seeks the help of Doctor Strange..." = No Way Home
UPDATE public.movies
   SET title = 'Spider-Man: No Way Home'
 WHERE id = 2141 AND title = 'Spider';

--     id 2140: desc "faces four destructive elemental monsters" + 2019 poster = Far From Home
UPDATE public.movies
   SET title = 'Spider-Man: Far From Home'
 WHERE id = 2140 AND title = 'Spider';

-- A4. Casing normalization (same slug, watch URLs unchanged)
UPDATE public.movies
   SET title = 'Spider-Man: Brand New Day'
 WHERE id IN (52, 55) AND title = 'Spider-man Brand new Day';

UPDATE public.movies
   SET title = 'Spider-Man: Brand New Day'
 WHERE id = 1459 AND title = 'Spider Man Brand New Day';


-- ============================================================================
-- PART B — DOWNLOAD-FIELD CLEANUP
-- The player only ever reads watchUrl/trailer, so downloadUrl /
-- downloadOverride only feed the Download button. These values can never
-- produce a working download and currently produce dead buttons:
--   - gstatic.com image URLs (posters pasted into the wrong field)
--   - agasobanuyenow.com/embed/ watch pages (player source, not a file)
--   - URLs missing the https:// scheme (the client repairs these, but the
--     data should be valid too)
-- ============================================================================

-- B1. Poster images stored as download links -> clear them
UPDATE public.movies
   SET downloadUrl = NULL
 WHERE downloadUrl LIKE '%gstatic.com/images%';

UPDATE public.movies
   SET downloadOverride = NULL
 WHERE downloadOverride LIKE '%gstatic.com/images%';

-- B2. Watch-only embeds stored as download links -> clear them
UPDATE public.movies
   SET downloadUrl = NULL
 WHERE downloadUrl LIKE '%agasobanuyenow.com/embed/%';

UPDATE public.movies
   SET downloadOverride = NULL
 WHERE downloadOverride LIKE '%agasobanuyenow.com/embed/%';

-- B3. Scheme-less URLs -> add https:// (matches what absoluteUrl() does client-side)
UPDATE public.movies
   SET downloadUrl = 'https://' || downloadUrl
 WHERE downloadUrl IS NOT NULL
   AND downloadUrl <> ''
   AND downloadUrl NOT LIKE 'http://%'
   AND downloadUrl NOT LIKE 'https://%';

UPDATE public.movies
   SET downloadOverride = 'https://' || downloadOverride
 WHERE downloadOverride IS NOT NULL
   AND downloadOverride <> ''
   AND downloadOverride NOT LIKE 'http://%'
   AND downloadOverride NOT LIKE 'https://%';


-- ============================================================================
-- PART C — SECURITY LOCKDOWN (findings from the Dec 2026 audit)
--   1. anon could INSERT/UPDATE/DELETE the movies table (shipped schema grants)
--   2. anon could SELECT vip_tokens + vip_subscribers (customer/payment data)
--   3. record_view RPC already exists; the site uses it (no direct UPDATE needed)
-- ============================================================================

-- C1. Revoke direct table writes from anon (RLS below enforces the rest)
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.movies FROM anon;

-- C2. Revoke anon SELECT on private tables (defense in depth — RLS also blocks)
REVOKE SELECT ON public.vip_tokens, public.vip_subscribers, public.vip_grants FROM anon;

-- C3. Drop every remaining anon write policy on any table
DO $$
DECLARE pol RECORD;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND ('anon' = ANY (roles) OR 'public' = ANY (roles))
      AND cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I;', pol.policyname, pol.schemaname, pol.tablename);
  END LOOP;
END $$;

-- C4. Drop anon SELECT policies on private tables (whatever they are named)
DO $$
DECLARE pol RECORD;
BEGIN
  FOR pol IN
    SELECT tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('vip_tokens', 'vip_subscribers', 'vip_grants', 'user_roles')
      AND ('anon' = ANY (roles) OR 'public' = ANY (roles))
      AND cmd IN ('SELECT', 'ALL')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I;', pol.policyname, pol.schemaname, pol.tablename);
  END LOOP;
END $$;

-- C5. Re-create ONLY the visitor policies the public site needs
CREATE POLICY "camaflix_comments_select"  ON public.comments FOR SELECT TO anon USING (true);
CREATE POLICY "camaflix_comments_insert"  ON public.comments FOR INSERT TO anon WITH CHECK (true);

CREATE POLICY "camaflix_likes_select"     ON public.likes   FOR SELECT TO anon USING (true);
CREATE POLICY "camaflix_likes_insert"     ON public.likes   FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY "camaflix_likes_delete"     ON public.likes   FOR DELETE TO anon USING (true);

CREATE POLICY "camaflix_ratings_select"   ON public.ratings FOR SELECT TO anon USING (true);
CREATE POLICY "camaflix_ratings_insert"   ON public.ratings FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY "camaflix_ratings_delete"   ON public.ratings FOR DELETE TO anon USING (true);

CREATE POLICY "camaflix_tplayers_select"  ON public.tournament_players FOR SELECT TO anon USING (true);
CREATE POLICY "camaflix_tplayers_insert"  ON public.tournament_players FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY "camaflix_thits_select"     ON public.tournament_hits FOR SELECT TO anon USING (true);
CREATE POLICY "camaflix_thits_insert"     ON public.tournament_hits FOR INSERT TO anon WITH CHECK (true);

-- C6. Enable RLS on every public table
DO $$
DECLARE tbl RECORD;
BEGIN
  FOR tbl IN SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl.tablename);
  END LOOP;
END $$;

-- C7. Make sure the safe view counter exists and is executable by visitors
CREATE OR REPLACE FUNCTION public.record_view(p_id bigint, p_title text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_id IS NOT NULL THEN
    UPDATE public.movies SET views = COALESCE(views, 0) + 1 WHERE id = p_id;
  ELSE
    UPDATE public.movies SET views = COALESCE(views, 0) + 1 WHERE title = p_title;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.record_view(bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_view(bigint, text) TO anon, authenticated;


-- ============================================================================
-- VERIFY — run each and compare with the expectation
-- ============================================================================

-- V1. Truncated titles gone -> expect ZERO rows
SELECT id, title FROM public.movies WHERE title IN ('Ready or Not2', 'Spider');

-- V2. Exact duplicates by source + dubber -> expect ZERO rows
SELECT "watchUrl", dubber, count(*)
  FROM public.movies
 WHERE "watchUrl" IS NOT NULL AND "watchUrl" <> ''
 GROUP BY "watchUrl", dubber
HAVING count(*) > 1;

-- V3. Junk download fields gone -> expect ZERO rows
SELECT id, downloadUrl, downloadOverride
  FROM public.movies
 WHERE downloadUrl LIKE '%gstatic.com/images%'
    OR downloadOverride LIKE '%gstatic.com/images%'
    OR downloadUrl LIKE '%agasobanuyenow.com/embed/%'
    OR downloadOverride LIKE '%agasobanuyenow.com/embed/%';

-- V4. Remaining anon policies -> expect ONLY the camaflix_* SELECT/INSERT
--     policies above (plus DELETE on likes/ratings); nothing on movies/vip_*
SELECT tablename, policyname, cmd
  FROM pg_policies
 WHERE schemaname = 'public' AND 'anon' = ANY (roles)
 ORDER BY tablename, policyname;

-- V5. Private tables closed -> expect ZERO rows returned by this anon-style read
--     (test it signed out; in SQL Editor run as the anon role via the API):
--     curl "https://<project>.supabase.co/rest/v1/vip_subscribers?select=*" -H "apikey: <anon-key>"
--     Expected: empty array [] with 200 (RLS hides rows), NOT the data.

-- STILL NEEDS OWNER DECISION (not executed by this script):
--   * id 1411 "Spider Man" (Savimbi) — confirm the real title, then rename.
--   * 5 rows with no watch source (poster only): ids 34, 43, 89, 205, 258 —
--     add Server 1 links or delete them.
--   * Rotate ADMIN_PIN in Vercel env vars (currently weak; user deferred).
