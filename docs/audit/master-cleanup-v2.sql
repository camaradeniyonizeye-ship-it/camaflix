-- ============================================================================
-- CAMAFLIX MASTER CLEANUP v2 — liveness-verified edition
-- Generated from the combined Series + Dubbers audit, AMENDED after verifying
-- every ID against the live database and probing every keeper link.
--
-- Verified before this script (see duplicate-liveness-check.md):
--   * All 51 delete IDs and all keeper IDs exist (no missing rows).
--   * All 49 straight-delete pairs: the KEPT row has a LIVE watch link AND
--     download link; the deleted copy contributes nothing unique.
--   * 2 pairs (1569, 1554 ASHOK duplicates) hold live download links the
--     keeper 3807 lacks — section 2 copies them over BEFORE deleting.
--   * There is NO public.interpreters table — profiles live in public.dubbers
--     and the image column is `img` (the original script would have aborted
--     the whole transaction on `DELETE FROM public.interpreters`).
--   * /assets/default-avatar.png does not exist in the repo; the site already
--     falls back automatically (dubberImgFor -> DEFAULT_DUBBER_PHOTOS ->
--     /icon-192.png), so no avatar-defaulting UPDATE is needed.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. MERGE DUPLICATE DUBBERS & REMOVE NON-INTERPRETER JUNK LABELS
-- ============================================================================
UPDATE public.movies SET dubber = 'Vj Kabosi'     WHERE TRIM(dubber) ILIKE 'kaboss';        -- verified: 0 rows, alias already gone (safe no-op)
UPDATE public.movies SET dubber = 'Sikov'         WHERE TRIM(dubber) ILIKE 'skov';          -- verified: 0 rows, id 2080 is already 'Sikov' (safe no-op)
UPDATE public.movies SET dubber = 'Eric Da Chief' WHERE TRIM(dubber) ILIKE 'eric da cheif'; -- verified: 1 row (4042)
UPDATE public.movies SET dubber = 'Remmy Debande' WHERE TRIM(dubber) ILIKE 'remy';          -- verified: 9 rows
UPDATE public.movies SET dubber = 'Dylan Kabaka'  WHERE TRIM(dubber) ILIKE 'dylan';         -- verified: 1 row (945)
-- PK (48) is KEPT: user confirmed PK and Master P are two distinct dubbers
-- (PK: Fast & Furious / Fifty Shades / Kingsman, 78 rows; Master P: Alvin /
-- Coco / Jumong). No merge, no delete of dubbers id 48.

UPDATE public.movies
SET dubber = NULL
WHERE TRIM(dubber) ILIKE 'camaflix'   -- verified: 2 rows (Kirikou Part 1 / Kirikou And The Wild Beasts)
   OR TRIM(dubber) ILIKE 'estimator'; -- verified: 2 rows (Black Storm / Endless Love)

-- Ambulance B: the dubber is ALREADY 'Junior Giti' (misattribution was fixed
-- earlier); only the title cleanup still applies here.
UPDATE public.movies
SET dubber = 'Junior Giti',
    title = 'Ambulance'
WHERE title ILIKE 'Ambulance B . Junior Giti%';

-- CORRECTED: the profiles table is public.dubbers (there is NO
-- public.interpreters table in this database) and the image column is `img`.
-- Verified present and deleted here: CamaFlix(84), Eric da cheif(93),
-- Estimator(94), Remy(101). kaboss / skov / dylan are already absent.
-- PK(48) deliberately NOT deleted — PK and Master P are distinct dubbers.
DELETE FROM public.dubbers
WHERE LOWER(TRIM(name)) IN ('kaboss', 'skov', 'eric da cheif', 'remy', 'dylan', 'camaflix', 'estimator');

-- OPTIONAL ghost profiles (0 active titles, verified): Oshakur(67),
-- Dj Danny Wamipango(83). Uncomment to remove them too:
-- DELETE FROM public.dubbers WHERE id IN (67, 83);

-- NOTE: deliberately NO avatar-defaulting UPDATE. The original script's
-- `UPDATE ... SET avatar_url = '/assets/default-avatar.png'` targeted a
-- non-existent table/column and a non-existent asset path. The frontend
-- already handles missing avatars.

-- ============================================================================
-- 2. DELETE VERIFIED SAME-DUBBER DUPLICATE SERIES & DUPLICATE MOVIES IN SERIES
--    (liveness check: every keeper below has a live watch link + download;
--     the 2 ASHOK duplicates first donate their live links to the keeper)
-- ============================================================================

-- Liveness merge for the ASHOK trio (only 2 non-safe deletes of 51):
-- keeper 3807 has a live watch embed but NO download; 1554 holds a live
-- MediaFire EP1 download, 1569 an EP11 download. Copy EP1 as the row's
-- download anchor (consistent with every other kept series), then delete.
UPDATE public.movies
SET "downloadUrl" = 'https://www.mediafire.com/file/fayyd5p0ajvv147/Ashok_Ep1.mp4/file'
WHERE id = 3807;

DELETE FROM public.movies
WHERE id IN (
  837, 1357, 433, 1569, 1554, 815, 814, 360, 376, 795, 2084, 587, 718, 694, 332,
  1501, 739, 320, 603, 2081, 692, 3979, 480, 640, 1602, 3942, 562, 936, 379,
  1532, 1374, 889, 867, 1939, 1873, 1998, 1928, 1829, 893, 2133, 993,
  1075, 1196, 2093, 1177, 1984, 1615, 1183, 878, 2052, 1537
);

-- ============================================================================
-- 3. MOVE UNIQUE FEATURE FILMS FROM 'series' TO 'movie' & FIX METADATA
--    (verified: all 24 rows are currently type='series')
-- ============================================================================
UPDATE public.movies
SET type = 'movie'
WHERE id IN (
  1161, 1703, 3968, 2113, 913, 1571, 1066, 909, 1585, 978, 1224,
  2134, 1219, 156, 5, 2034, 2095, 2149, 2020, 918, 2076, 3969, 928, 905
);

UPDATE public.movies SET year = 2013, genre = 'Science Fiction, Action' WHERE id = 1161;
UPDATE public.movies SET title = 'Fighter' WHERE id = 3968;
UPDATE public.movies SET title = 'Final Destination', year = 2000, genre = 'Horror' WHERE id = 2113;
UPDATE public.movies SET year = 2012, genre = 'Action, Horror, Western' WHERE id = 913;
UPDATE public.movies SET title = 'Jade' WHERE id = 1066;
UPDATE public.movies SET title = 'James Bond', genre = 'Action, Adventure' WHERE id = 909;
UPDATE public.movies SET genre = 'Drama, Romance' WHERE id = 1585;
UPDATE public.movies SET year = 1998, genre = 'Drama, Romance' WHERE id = 978;
UPDATE public.movies SET year = 2024, genre = 'Action, Comedy' WHERE id = 1224;
UPDATE public.movies SET title = 'Nobody 2' WHERE id = 2134;
UPDATE public.movies SET title = 'Nobody', year = 2021 WHERE id = 1219;
UPDATE public.movies SET genre = 'Comedy, Drama, Science Fiction' WHERE id = 5;
UPDATE public.movies SET year = 2020, genre = 'Action, History' WHERE id = 918;
UPDATE public.movies SET year = 1994, genre = 'Animation, Family, Drama' WHERE id = 2076;
UPDATE public.movies SET title = 'The Lost Land', genre = 'Action, Adventure' WHERE id = 3969;
UPDATE public.movies SET title = 'Venom', year = 2018, genre = 'Science Fiction, Action' WHERE id = 928;
UPDATE public.movies SET title = 'World War Z', year = 2013, genre = 'Action, Horror, Science Fiction' WHERE id = 905;

-- ============================================================================
-- 4. FIX SERIES TITLE TYPOS & REMOVE DUBBER SUFFIXES (PRESERVES MULTI-DUBBERS)
--    (verified: all IDs exist)
-- ============================================================================
UPDATE public.movies SET title = 'Ang Mutya ng Section E', year = 2025 WHERE id = 552;
UPDATE public.movies SET title = 'A.D. The Bible Continues' WHERE id = 1567;
UPDATE public.movies SET title = 'House of David' WHERE id = 1574;
UPDATE public.movies SET title = 'Spartacus: House of Ashur' WHERE id = 599;
UPDATE public.movies SET title = 'Locke & Key' WHERE id = 3901;
UPDATE public.movies SET title = 'Smallville Season 1' WHERE id = 2055;
UPDATE public.movies SET title = 'Strong Woman Do Bong-soon', year = 2017 WHERE id = 3715;
UPDATE public.movies SET title = 'Let''s Fight Ghost', year = 2016 WHERE id = 2115;
UPDATE public.movies SET title = 'Senior High', year = 2023 WHERE id = 283;
UPDATE public.movies SET title = 'The Polygamist' WHERE id IN (2078, 2077);
UPDATE public.movies SET title = 'Beauty in Black Season 3' WHERE id IN (1432, 934);
UPDATE public.movies SET title = 'I Will Find You' WHERE id = 2080;
UPDATE public.movies SET title = 'Friends Sex and Games' WHERE id = 1624;
UPDATE public.movies SET title = 'The Manipulated' WHERE id = 609;
UPDATE public.movies SET title = 'Deceitful Love' WHERE id = 1415;
UPDATE public.movies SET title = 'Pálpito (The Marked Heart)' WHERE id = 557;

-- ============================================================================
-- 5. TAG 18+ MATURE SEXUAL SERIES AS 'Erotic' + APPEND '(18+)' BADGE
--    (verified: 11 series currently match the append predicate; more qualify
--     after the genre updates below, and the append runs last)
-- ============================================================================
UPDATE public.movies SET genre = 'Erotic, Drama, Thriller' WHERE id IN (1464, 732, 731, 1518, 737, 1497, 658, 3753);
UPDATE public.movies SET genre = 'Erotic, Mystery, Thriller' WHERE id = 665;
UPDATE public.movies SET genre = 'Erotic, Drama, Romance' WHERE id = 1415;
UPDATE public.movies SET genre = 'Erotic, Crime, Drama' WHERE id = 3862;
UPDATE public.movies SET genre = 'Erotic, Action, Drama' WHERE id IN (1563, 599);
UPDATE public.movies SET genre = 'Erotic, Fantasy, Drama, Action' WHERE id IN (2102, 2103, 1406, 1391, 1851, 2100, 2101, 2107);
UPDATE public.movies SET genre = 'Erotic, Animation, Comedy' WHERE id = 3890;
UPDATE public.movies SET genre = 'Erotic, Drama' WHERE id IN (2082, 2083, 1432, 934, 1657, 1624, 170, 1848, 3661);

UPDATE public.movies
SET title = TRIM(title) || ' (18+)'
WHERE type = 'series'
  AND genre ILIKE '%Erotic%'
  AND title !~* '\(18\+\)$';

-- ============================================================================
-- 6. FIX FALSE GENRES ON NON-SEXUAL SERIES (verified: all IDs exist)
-- ============================================================================
UPDATE public.movies SET genre = 'Crime, Drama' WHERE id IN (247, 2067, 2156);
UPDATE public.movies SET genre = 'Drama' WHERE id IN (243, 3783, 1557);
UPDATE public.movies SET genre = 'Science Fiction, Horror, Mystery' WHERE id = 3800;
UPDATE public.movies SET genre = 'Drama, Thriller' WHERE id IN (3940, 3736);
UPDATE public.movies SET genre = 'Drama, Romance' WHERE id IN (3740, 3761, 3798, 3651);
UPDATE public.movies SET genre = 'Drama, Fantasy, Romance' WHERE id = 3801;
UPDATE public.movies SET genre = 'Action, Science Fiction, Drama', year = 2018 WHERE id = 3908;
UPDATE public.movies SET genre = 'Fantasy, Mystery, Drama' WHERE id = 3932;
UPDATE public.movies SET genre = 'Action, Drama, War' WHERE id = 1830;
UPDATE public.movies SET genre = 'Action, Crime, Thriller' WHERE id = 3823;
UPDATE public.movies SET genre = 'Action, Drama, Thriller' WHERE id = 3805;
UPDATE public.movies SET genre = 'Comedy, Drama' WHERE id = 3815;
UPDATE public.movies SET genre = 'Fantasy, Horror, Drama' WHERE id IN (3701, 1580, 3939);
UPDATE public.movies SET genre = 'Fantasy, Drama' WHERE id = 3922;
UPDATE public.movies SET genre = 'Fantasy, Action, Drama' WHERE id IN (3797, 3835);
UPDATE public.movies SET genre = 'Action, Fantasy, Crime' WHERE id = 3742;
UPDATE public.movies SET genre = 'Horror, Thriller, Drama' WHERE id = 3926;

COMMIT;
