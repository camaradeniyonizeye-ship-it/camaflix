-- ============================================================================
-- CAMAFLIX URL REPAIR — fixes download/watch links corrupted by invisible
-- control characters (a control char \u0001 replaced the "https" scheme), e.g.:
--   "\u0001://www.mediafire.com/file/..."
--   "\u0001://\u0001://hgcloud.to/..."
-- Symptom: the Download button does nothing on click (browser gets a URL
-- with no valid scheme). Run once in Supabase SQL Editor. Safe to re-run.
-- ============================================================================

DO $$
DECLARE
  col TEXT;
  cols TEXT[] := ARRAY['watchUrl', 'downloadUrl', 'downloadOverride', 'telegramUrl', 'trailer', 'trailerUrl'];
BEGIN
  FOREACH col IN ARRAY cols LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'movies' AND column_name = col
    ) THEN
      EXECUTE format(
        'UPDATE public.movies
         SET %I = regexp_replace(regexp_replace(%I, chr(1), ''https'', ''g''), ''(https://){2,}'', ''https://'')
         WHERE %I LIKE ''%%'' || chr(1) || ''%%'';',
        col, col, col
      );
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'movies' AND column_name = 'episodes'
  ) THEN
    UPDATE public.movies
    SET episodes = (regexp_replace(regexp_replace(episodes::text, chr(1), 'https', 'g'), '(https://){2,}', 'https://'))::jsonb
    WHERE episodes::text LIKE '%' || chr(1) || '%';
  END IF;
END $$;

-- Verify: this should return ZERO rows
-- NOTE: camelCase column names must be double-quoted (Postgres folds
-- unquoted identifiers to lowercase, which fails with ERROR 42703).
SELECT title, "downloadUrl", "watchUrl" FROM public.movies
WHERE "downloadUrl" LIKE '%' || chr(1) || '%'
   OR "downloadOverride" LIKE '%' || chr(1) || '%'
   OR "watchUrl" LIKE '%' || chr(1) || '%'
   OR "telegramUrl" LIKE '%' || chr(1) || '%'
   OR episodes::text LIKE '%' || chr(1) || '%';
