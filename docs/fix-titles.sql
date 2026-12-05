-- ============================================================================
-- CAMAFLIX DATA REPAIR — truncated titles + exact duplicates (Dec 2026 audit)
--
-- Found by auditing all 2,162 rows in the movies table. Every fix below is
-- evidence-backed (same watchUrl + same dubber = same upload; plot desc +
-- poster match the real release). Titles were verified live against
-- Wikipedia/IMDb before being written here.
--
-- Run in Supabase Dashboard > SQL Editor. Re-run the VERIFY block afterwards.
-- Rows are matched by id + current title so re-running is a no-op.
-- ============================================================================

-- 1. "Ready or Not2" -> verified real title (2026 sequel, Samara Weaving) ----
--    Evidence: desc "Moments after surviving her deadly wedding night against
--    the Le Domas family, Grace (Samar..." = Ready or Not 2: Here I Come.
UPDATE public.movies
   SET title = 'Ready or Not 2: Here I Come'
 WHERE id = 17 AND title = 'Ready or Not2';

-- 2. Exact duplicates of "Spider-Man: Brand New Day" — title was truncated to
--    "Spider" during an import. Same watchUrl + same dubber as the full row:
--      id 1662 "Spider" (Gaheza)   = id 55 "Spider-man Brand new Day" (Gaheza)   -> hgcloud.to/e/qxesodr912m5
--      id 1889 "Spider" (Dylan Kabaka) = id 52 "Spider-man Brand new Day" (Dylan Kabaka) -> hgcloud.to/e/kbqaebr8yhub
DELETE FROM public.movies
 WHERE id IN (1662, 1889)
   AND title = 'Spider'
   AND (watchUrl = 'https://hgcloud.to/e/qxesodr912m5' OR watchUrl = 'https://hgcloud.to/e/kbqaebr8yhub');

-- 3. Truncated "Spider" rows that are NOT duplicates (distinct video sources,
--    their own upload) — restore the real titles from plot evidence:
--    id 2141 desc "Spider-Man seeks the help of Doctor Strange to forget his
--    exposed secret identity" = No Way Home (Didier's version, distinct from id 54).
UPDATE public.movies
   SET title = 'Spider-Man: No Way Home'
 WHERE id = 2141 AND title = 'Spider';

--    id 2140 desc "faces four destructive elemental monsters" + 2019 poster =
--    Far From Home (Didier's version).
UPDATE public.movies
   SET title = 'Spider-Man: Far From Home'
 WHERE id = 2140 AND title = 'Spider';

-- 4. Optional casing normalization (same slug, so watch URLs do not change) --
UPDATE public.movies
   SET title = 'Spider-Man: Brand New Day'
 WHERE id IN (52, 55) AND title = 'Spider-man Brand new Day';

UPDATE public.movies
   SET title = 'Spider-Man: Brand New Day'
 WHERE id = 1459 AND title = 'Spider Man Brand New Day';

-- 5. NEEDS OWNER DECISION (not executed here) --------------------------------
--    id 1411 "Spider Man" (Savimbi, 2 parts, mediafire SPIDERMAN_1_A.mp4):
--    real title unclear from the filename alone — confirm which Spider-Man
--    film this upload is and rename in the Owner Portal or with an UPDATE.
--
--    5 rows have NO watch source at all (poster only) — add Server 1 links in
--    the Owner Portal or delete them if unwanted:
--      id 34  "Beware Boïana"
--      id 43  "Fast And Furious 3"
--      id 89  "Burning Betrayal"
--      id 205 "Peter Pan"
--      id 258 "In the Tall Grass"

-- VERIFY ---------------------------------------------------------------------
-- Should return zero rows after steps 1-4:
SELECT id, title FROM public.movies WHERE title IN ('Ready or Not2', 'Spider');
-- Duplicate check (same source + dubber more than once): should stay empty
-- for the Brand New Day pair:
SELECT watch_url, dubber, count(*) FROM (
  SELECT "watchUrl" AS watch_url, dubber FROM public.movies WHERE "watchUrl" IS NOT NULL AND "watchUrl" <> ''
) t GROUP BY watch_url, dubber HAVING count(*) > 1 ORDER BY count(*) DESC LIMIT 20;
