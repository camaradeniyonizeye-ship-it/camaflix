-- ============================================================================
-- CAMAFLIX UPGRADE SQL (PR #104: card badges, TMDB 4K)
-- Run in Supabase Dashboard > SQL Editor.
-- Safe to re-run: every statement is idempotent.
-- ============================================================================

-- 1. Upgrade any stored TMDB poster URLs to ultra-4K (/original/) -----------
-- The Owner Portal now always saves /original/, but rows saved before this
-- PR may still point at /w342/ or /w500/ sizes. This upgrades them all.
-- NOTE: the poster column on movies is named "img" (not poster_url).
UPDATE public.movies
SET img = regexp_replace(
      img,
      'https://image\.tmdb\.org/t/p/w[0-9]+/',
      'https://image.tmdb.org/t/p/original/'
    )
WHERE img ~ 'https://image\.tmdb\.org/t/p/w[0-9]+/';

-- 2. Security lockdown (SKIP if you already ran docs/lockdown.sql) -----------
-- Deploy PR #101/#104 code + set ADMIN_PIN and SUPABASE_SERVICE_ROLE_KEY in
-- Vercel BEFORE running this section, or the Owner Portal loses write access.

-- 2a. Drop ALL anon write policies (INSERT / UPDATE / DELETE / ALL)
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

-- 2b. Ensure RLS is enabled on every public table
DO $$
DECLARE tbl RECORD;
BEGIN
  FOR tbl IN
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl.tablename);
  END LOOP;
END $$;

-- 2c. Visitor view counter without write access to movies
CREATE OR REPLACE FUNCTION public.record_view(p_id bigint, p_title text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_id IS NOT NULL THEN
    UPDATE public.movies SET views = COALESCE(views, 0) + 1 WHERE id = p_id;
  ELSIF p_title IS NOT NULL THEN
    UPDATE public.movies SET views = COALESCE(views, 0) + 1 WHERE title = p_title;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.record_view(bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_view(bigint, text) TO anon, authenticated;
