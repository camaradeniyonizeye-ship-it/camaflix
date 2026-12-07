-- ============================================================================
-- CAMAFLIX SECURITY LOCKDOWN
-- Run this ONCE in Supabase Dashboard > SQL Editor, AFTER the lockdown code
-- is deployed to Vercel with ADMIN_PIN + SUPABASE_SERVICE_ROLE_KEY set.
-- (Deploy first, otherwise the Owner Portal loses write access.)
--
-- What this does:
--   1. Drops every anon INSERT / UPDATE / DELETE / ALL policy (all tables).
--   2. Drops anon SELECT on the private tables (vip_tokens, vip_subscribers,
--      vip_grants) so token codes, phone numbers and payments are not public.
--   3. Re-creates only the visitor policies the public site needs:
--        comments / likes / ratings  -> anon INSERT (+ DELETE on likes/ratings)
--        tournament_players / tournament_hits -> anon INSERT + SELECT
--   4. Enables RLS on every public table.
--   5. Adds record_view(p_id, p_title) SECURITY DEFINER so visitors can
--      bump the view counter without write access to movies.
-- ============================================================================

-- 1. Drop ALL anon write policies (INSERT / UPDATE / DELETE / ALL) ----------
DO $$
DECLARE pol RECORD;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname, cmd
    FROM pg_policies
    WHERE schemaname = 'public'
      AND ('anon' = ANY (roles) OR 'public' = ANY (roles))
      AND cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I;', pol.policyname, pol.schemaname, pol.tablename);
  END LOOP;
END $$;

-- 2. Drop anon SELECT on private tables --------------------------------------
DROP POLICY IF EXISTS "camaflix_vip_select"   ON public.vip_subscribers;
DROP POLICY IF EXISTS "camaflix_vip_select"   ON public.vip_tokens;
DROP POLICY IF EXISTS "camaflix_vgrants_sel"  ON public.vip_grants;
DROP POLICY IF EXISTS "camaflix_vip_select"   ON public.vip_grants;

-- Fallback sweep: drop ANY remaining anon SELECT policy on these tables,
-- whatever the policy is named.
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

-- 3. Re-create the visitor policies the public site still needs --------------

-- Comments: anyone can read and post; pinning/edits go through /api/admin.
CREATE POLICY "camaflix_comments_select" ON public.comments FOR SELECT TO anon USING (true);
CREATE POLICY "camaflix_comments_insert" ON public.comments FOR INSERT TO anon WITH CHECK (true);

-- Likes / ratings: read, react, and undo your own reaction (device-scoped in
-- the app layer; anon-auth-free devices cannot be scoped in SQL).
CREATE POLICY "camaflix_likes_select"  ON public.likes   FOR SELECT TO anon USING (true);
CREATE POLICY "camaflix_likes_insert"  ON public.likes   FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY "camaflix_likes_delete"  ON public.likes   FOR DELETE TO anon USING (true);
CREATE POLICY "camaflix_ratings_select" ON public.ratings FOR SELECT TO anon USING (true);
CREATE POLICY "camaflix_ratings_insert" ON public.ratings FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY "camaflix_ratings_delete" ON public.ratings FOR DELETE TO anon USING (true);

-- Tournament: join and read the leaderboard (writes via /api/admin for updates).
CREATE POLICY "camaflix_tplayers_select" ON public.tournament_players FOR SELECT TO anon USING (true);
CREATE POLICY "camaflix_tplayers_insert" ON public.tournament_players FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY "camaflix_thits_select" ON public.tournament_hits FOR SELECT TO anon USING (true);
CREATE POLICY "camaflix_thits_insert" ON public.tournament_hits FOR INSERT TO anon WITH CHECK (true);

-- 4. RLS on everywhere -------------------------------------------------------
DO $$
DECLARE tbl RECORD;
BEGIN
  FOR tbl IN SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl.tablename);
  END LOOP;
END $$;

-- 5. Safe view counter (replaces direct anon UPDATE on movies.views) ---------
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
-- VERIFY (run these after; each write query should now fail with an RLS error)
--   SELECT policyname, tablename, cmd FROM pg_policies
--     WHERE schemaname='public' AND 'anon' = ANY(roles) ORDER BY tablename;
--   Expected: only SELECT/INSERT (+DELETE on likes/ratings) on the tables above.
-- ============================================================================
