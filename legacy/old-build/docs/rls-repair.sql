-- ============================================================================
-- CAMAFLIX RLS REPAIR — restores the visitor policies the public site needs.
-- Run once in Supabase Dashboard > SQL Editor.
--
-- Safe to run at any time, safe to re-run, and it never removes anything:
--   * The lockdown drop-loop removed ALL anon INSERT/UPDATE/DELETE policies.
--   * On databases where the re-creation half of docs/lockdown.sql did not
--     land (partial run / older version), likes + ratings (and comments /
--     tournament) INSERTs now fail with:
--       "new row violates row-level security policy"
--   * This script re-creates exactly those policies. Nothing else is touched.
-- ============================================================================

-- Comments: anyone can read and post; pinning/edits go through /api/admin.
DROP POLICY IF EXISTS "camaflix_comments_select" ON public.comments;
CREATE POLICY "camaflix_comments_select" ON public.comments FOR SELECT TO anon USING (true);
DROP POLICY IF EXISTS "camaflix_comments_insert" ON public.comments;
CREATE POLICY "camaflix_comments_insert" ON public.comments FOR INSERT TO anon WITH CHECK (true);

-- Likes: read, react, and undo your own reaction (device-scoped in the app).
DROP POLICY IF EXISTS "camaflix_likes_select"  ON public.likes;
CREATE POLICY "camaflix_likes_select"  ON public.likes   FOR SELECT TO anon USING (true);
DROP POLICY IF EXISTS "camaflix_likes_insert"  ON public.likes;
CREATE POLICY "camaflix_likes_insert"  ON public.likes   FOR INSERT TO anon WITH CHECK (true);
DROP POLICY IF EXISTS "camaflix_likes_delete"  ON public.likes;
CREATE POLICY "camaflix_likes_delete"  ON public.likes   FOR DELETE TO anon USING (true);

-- Ratings: read, rate, and re-rate (delete + insert) your own device's vote.
DROP POLICY IF EXISTS "camaflix_ratings_select" ON public.ratings;
CREATE POLICY "camaflix_ratings_select" ON public.ratings FOR SELECT TO anon USING (true);
DROP POLICY IF EXISTS "camaflix_ratings_insert" ON public.ratings;
CREATE POLICY "camaflix_ratings_insert" ON public.ratings FOR INSERT TO anon WITH CHECK (true);
DROP POLICY IF EXISTS "camaflix_ratings_delete" ON public.ratings;
CREATE POLICY "camaflix_ratings_delete" ON public.ratings FOR DELETE TO anon USING (true);

-- Tournament: join and read the leaderboard (updates go through /api/admin).
DROP POLICY IF EXISTS "camaflix_tplayers_select" ON public.tournament_players;
CREATE POLICY "camaflix_tplayers_select" ON public.tournament_players FOR SELECT TO anon USING (true);
DROP POLICY IF EXISTS "camaflix_tplayers_insert" ON public.tournament_players;
CREATE POLICY "camaflix_tplayers_insert" ON public.tournament_players FOR INSERT TO anon WITH CHECK (true);
DROP POLICY IF EXISTS "camaflix_thits_select" ON public.tournament_hits;
CREATE POLICY "camaflix_thits_select" ON public.tournament_hits FOR SELECT TO anon USING (true);
DROP POLICY IF EXISTS "camaflix_thits_insert" ON public.tournament_hits;
CREATE POLICY "camaflix_thits_insert" ON public.tournament_hits FOR INSERT TO anon WITH CHECK (true);

-- Ensure RLS stays enabled everywhere (idempotent).
DO $$
DECLARE tbl RECORD;
BEGIN
  FOR tbl IN SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl.tablename);
  END LOOP;
END $$;

-- ============================================================================
-- VERIFY: this should list exactly the policies above (SELECT/INSERT, plus
-- DELETE on likes/ratings). If likes INSERT shows up here, the site works.
--   SELECT tablename, policyname, cmd FROM pg_policies
--     WHERE schemaname='public' AND 'anon' = ANY(roles)
--     ORDER BY tablename, policyname;
-- ============================================================================
