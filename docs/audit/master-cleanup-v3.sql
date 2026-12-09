-- ============================================================================
-- master-cleanup-v3.sql — Movie-catalog pass (Part 1 + Part 2 + dubber
-- standardization), AMENDED after verifying every ID against the live
-- database (3,646 rows) and probing every keeper link (see
-- movie-cleanup-liveness-check.md).
--
-- Run AFTER master-cleanup-v2.sql (PR #186). Idempotent against v2:
--   * Eric Da Chief is repaired whichever order you run.
--   * PK (id 48) is deliberately NOT merged here — see the report §8 and
--     decide BEFORE running v2, whose PK->Master P merge is irreversible.
-- ============================================================================
BEGIN;

-- ============================================================================
-- 0. LINK-RESCUE MERGES — MUST RUN BEFORE ANY DELETE IN SECTION 2.
--    Keepers verified empty where links are copied; source links probed live.
-- ============================================================================
-- %26 rename rows hold NO links; their NULL-dubber twins hold the live ones:
UPDATE public.movies SET "watchUrl"    = (SELECT "watchUrl"    FROM public.movies WHERE id = 1796588063317) WHERE id = 2707; -- Deadpool & Wolverine
UPDATE public.movies SET "watchUrl"    = (SELECT "watchUrl"    FROM public.movies WHERE id = 1796587957248),
                            "downloadUrl" = (SELECT "downloadUrl" FROM public.movies WHERE id = 1796587957248) WHERE id = 2313; -- Lilo & Stitch
UPDATE public.movies SET "watchUrl"    = (SELECT "watchUrl"    FROM public.movies WHERE id = 1796587963556) WHERE id = 2615; -- Queen & Slim
UPDATE public.movies SET "watchUrl"    = (SELECT "watchUrl"    FROM public.movies WHERE id = 1796587955772),
                            "downloadUrl" = (SELECT "downloadUrl" FROM public.movies WHERE id = 1796587955772) WHERE id = 2212; -- Road to High & Low
UPDATE public.movies SET "watchUrl"    = (SELECT "watchUrl"    FROM public.movies WHERE id = 1796587949813),
                            "downloadUrl" = (SELECT "downloadUrl" FROM public.movies WHERE id = 1796587949813) WHERE id = 3396; -- Ruth & Boaz
-- Keeper-side dead/empty links repaired from the duplicate being deleted:
UPDATE public.movies SET "downloadUrl" = (SELECT "downloadUrl" FROM public.movies WHERE id = 100)  WHERE id = 359;  -- Mongoose: 359 download 404-dead
UPDATE public.movies SET "watchUrl"    = (SELECT "watchUrl"    FROM public.movies WHERE id = 1688) WHERE id = 89;   -- Burning Betrayal: watch empty
UPDATE public.movies SET "downloadUrl" = (SELECT "downloadUrl" FROM public.movies WHERE id = 2096) WHERE id = 144;  -- Man of War: download empty
UPDATE public.movies SET "watchUrl"    = (SELECT "watchUrl"    FROM public.movies WHERE id = 1859) WHERE id = 43;   -- Fast & Furious 3: watch empty
UPDATE public.movies SET "downloadUrl" = (SELECT "downloadUrl" FROM public.movies WHERE id = 478)  WHERE id = 146;  -- Mortal Kombat II: download empty
UPDATE public.movies SET "downloadUrl" = (SELECT "downloadUrl" FROM public.movies WHERE id = 3381) WHERE id = 1796588042873; -- Blade: download empty
UPDATE public.movies SET "downloadUrl" = (SELECT "downloadUrl" FROM public.movies WHERE id = 2610) WHERE id = 1796587968056; -- Leo: download empty
UPDATE public.movies SET "watchUrl"    = (SELECT "watchUrl"    FROM public.movies WHERE id = 1973) WHERE id = 34;   -- Beware Boiuna: watch empty

-- ============================================================================
-- 1. RENAMES (rows the audit wanted deleted but which are the ONLY copy)
-- ============================================================================
UPDATE public.movies SET title = 'Air Force One' WHERE id = 824;  -- unique; 827 "Air Force One Down" is a different film
UPDATE public.movies SET title = '2h22'          WHERE id = 611;  -- unique (kept, cleaned)
UPDATE public.movies SET title = 'Sniper'        WHERE id = 2291; -- uncertain dupe of 982; confirm content, delete manually if so
UPDATE public.movies SET title = '65'            WHERE id = 3546;
UPDATE public.movies SET title = 'Battle Royale' WHERE id = 3004;
UPDATE public.movies SET title = 'Case D Part'   WHERE id = 2943;
UPDATE public.movies SET title = 'Double World'  WHERE id = 2895;
UPDATE public.movies SET title = 'Emperor'       WHERE id = 2342;
UPDATE public.movies SET title = 'New World'     WHERE id = 2297;
UPDATE public.movies SET title = 'Next'          WHERE id = 2894;
UPDATE public.movies SET title = 'Noah'          WHERE id = 2405;
UPDATE public.movies SET title = 'Rings'         WHERE id = 2309;
UPDATE public.movies SET title = 'Second Life'   WHERE id = 3025;
UPDATE public.movies SET title = 'Sheriff'       WHERE id = 3018;
UPDATE public.movies SET title = 'The Comeback'  WHERE id = 2546;
UPDATE public.movies SET title = 'The Ruins'     WHERE id = 3285;

-- ============================================================================
-- 2. DELETES — duplicates only; keepers probe-verified live
--    (611, 824 removed from the audit list as unique; 14 junk rows renamed above)
-- ============================================================================
DELETE FROM public.movies
WHERE id IN (
  -- same-dubber duplicate movies (120 rows = audit's list minus unique 611/824)
  1575, 1796588028028, 1587, 608, 839, 866, 927, 885, 7, 2043, 819, 2029, 979,
  23, 1154, 831, 595, 600, 1812, 620, 1793, 618, 1190, 1218, 540, 812, 791,
  2165, 797, 1158, 1094, 1688, 1491, 550, 1796588063317, 1487, 1584, 1366, 759,
  2331, 741, 743,
  1973, 881, 1814, 340, 1883, 1859, 1876, 1877, 726, 269, 1879, 2007, 722, 721,
  1930, 579, 1063, 1893, 1000, 690, 2098, 686, 1649, 1706, 1702, 992, 1992,
  1759, 1535, 1150, 352, 621, 1400, 1660, 976, 385, 591, 2096, 94, 3601, 478,
  1162, 606, 86, 1921, 1005, 1163, 3588, 1327, 306, 1875, 955, 2075, 498, 559,
  1918, 446, 748, 2099, 1968, 100, 2912, 1382, 1559, 3586, 355, 2122, 416, 975,
  974, 1127, 897, 919, 1796587957248, 1796587963556, 1796587955772,
  1796587949813, 3602,
  -- junk "Movie ..." rows with a healthy titled counterpart (54 rows)
  3525, 2776, 3063, 3196, 2685, 2614, 3381, 2652, 2935, 2573, 2596, 3065, 2559,
  3213, 3370, 2882, 3106, 2629, 2758, 2576, 2610, 3028, 2623, 3314, 3550, 3217,
  3228, 2747, 3339, 3139, 3199, 3149, 2828, 2682, 2778, 3530, 3088, 2339,
  3148, 3080, 2197, 2379, 3144, 3280, 3433, 3321, 2567, 3392, 2594, 2723, 3181,
  2661, 2217, 2687,
  -- duplicate series rows (keepers 854 / 1220 / 1742 verified live)
  884, 1186, 1100
);

-- ============================================================================
-- 3. MISLABELED TV SERIES IN movie — convert type (all 17 verified type=movie)
-- ============================================================================
UPDATE public.movies SET type = 'series' WHERE id IN
  (858, 318, 2054, 1705, 1635, 1707, 1652, 1718, 1711, 1715, 1719, 2001, 1777, 1778, 1779, 1780, 1157);
UPDATE public.movies SET year  = 2026 WHERE id = 318;   -- Lupin Part 4 (was 2004)
UPDATE public.movies SET title = 'The Lord of the Rings: The Rings of Power' WHERE id = 2001;
UPDATE public.movies SET title = 'Vikings: Valhalla', year = 2022 WHERE id = 1157;

-- ============================================================================
-- 4. MOVIE TITLE FIXES (52 rows — every current title verified against the
--    audit's "from" side, including the MADAGASCAL misspelling)
-- ============================================================================
UPDATE public.movies SET title = '30 Days Max' WHERE id = 1551;
UPDATE public.movies SET title = 'Bullet Proof' WHERE id = 1051;
UPDATE public.movies SET title = 'Deadpool & Wolverine' WHERE id = 2707;
UPDATE public.movies SET title = 'Lilo & Stitch' WHERE id = 2313;
UPDATE public.movies SET title = 'Queen & Slim' WHERE id = 2615;
UPDATE public.movies SET title = 'Road to High & Low' WHERE id = 2212;
UPDATE public.movies SET title = 'Ruth & Boaz' WHERE id = 3396;
UPDATE public.movies SET title = 'Slash/Back' WHERE id = 3383;
UPDATE public.movies SET title = 'The Blacksheep Affair | Another Meltdown' WHERE id = 2832;
UPDATE public.movies SET title = 'Pelé: Birth of a Legend', year = 2016 WHERE id = 3401;
UPDATE public.movies SET title = 'Assassin''s Creed' WHERE id = 194;
UPDATE public.movies SET title = 'Abraham Lincoln: Vampire Hunter' WHERE id = 1664;
UPDATE public.movies SET title = 'Central Intelligence' WHERE id = 3559;
UPDATE public.movies SET title = 'Counter Strike' WHERE id = 1546;
UPDATE public.movies SET title = 'Daddy''s Head' WHERE id = 3332;
UPDATE public.movies SET title = 'Damsel', year = 2024 WHERE id = 1061;
UPDATE public.movies SET title = 'iHostage' WHERE id = 698;
UPDATE public.movies SET title = 'Knowing' WHERE id = 217;
UPDATE public.movies SET title = 'Kesong Puti' WHERE id = 476;
UPDATE public.movies SET title = 'Madagascar', year = 2005 WHERE id = 935;
UPDATE public.movies SET title = 'Madagascar: Escape 2 Africa', year = 2008 WHERE id = 922;
UPDATE public.movies SET title = 'Madagascar 3: Europe''s Most Wanted', year = 2012 WHERE id = 966;
UPDATE public.movies SET title = 'Journey 2: The Mysterious Island', year = 2012 WHERE id = 1035;
UPDATE public.movies SET title = 'The Gardener' WHERE id = 1594;
UPDATE public.movies SET title = 'Skyscraper', year = 2018 WHERE id = 458;
UPDATE public.movies SET title = 'Shaitaan', year = 2024 WHERE id = 1108;
UPDATE public.movies SET title = 'Raja Shivaji' WHERE id = 474;
UPDATE public.movies SET title = 'The Lord of the Rings: The Two Towers', year = 2002 WHERE id = 648;
UPDATE public.movies SET title = 'The Old Way' WHERE id = 1733;
UPDATE public.movies SET title = 'Private Valentine: Blonde & Dangerous', year = 2008 WHERE id = 865;
UPDATE public.movies SET title = 'Why Did I Get Married?', year = 2007 WHERE id = 365;
UPDATE public.movies SET title = 'Zombied', year = 2019 WHERE id = 2506;
UPDATE public.movies SET title = 'Hello! (Taqdeer)' WHERE id = 1335;
UPDATE public.movies SET title = 'Alpha' WHERE id = 369;
UPDATE public.movies SET title = 'A Woman Scorned' WHERE id = 1924;
UPDATE public.movies SET title = 'A Minecraft Movie' WHERE id = 2627;
UPDATE public.movies SET title = 'Desire' WHERE id = 1721;
UPDATE public.movies SET title = 'Fall 2: Deadpoint' WHERE id = 1932;
UPDATE public.movies SET title = 'Final Destination: Bloodlines' WHERE id = 2112;
UPDATE public.movies SET title = 'Knights of the Zodiac' WHERE id IN (1412, 1416);
UPDATE public.movies SET title = 'The Internship' WHERE id = 589;
UPDATE public.movies SET title = 'The Mongoose' WHERE id = 359;
UPDATE public.movies SET title = 'The Odyssey' WHERE id = 289;
UPDATE public.movies SET title = 'War Machine', dubber = 'Sikov' WHERE id = 1997;
UPDATE public.movies SET title = 'Upside-Down Magic', year = 2020 WHERE id = 1011;
UPDATE public.movies SET title = 'The Hidden Face' WHERE id = 1884;
UPDATE public.movies SET title = 'Blood Diamond', year = 2006 WHERE id = 883;
UPDATE public.movies SET title = 'Fast & Furious 8: The Fate of the Furious' WHERE id = 44;
UPDATE public.movies SET title = 'Fast & Furious 5: Fast Five' WHERE id = 1811;
UPDATE public.movies SET title = 'Ambulance' WHERE id = 3609;
UPDATE public.movies SET title = '26 Special' WHERE id = 530;
UPDATE public.movies SET title = 'Addicted' WHERE id = 90; -- badge pass below re-adds (18+)

-- ============================================================================
-- 5. FALSE GENRES ON NON-SEXUAL MOVIES FIRST (56 rows, all verified)
-- ============================================================================
UPDATE public.movies SET genre = 'Drama, War' WHERE id = 3007;
UPDATE public.movies SET genre = 'Horror, Thriller' WHERE id IN (2424, 2492, 1796587970552, 3554, 3447, 2282);
UPDATE public.movies SET genre = 'Action, Thriller' WHERE id IN (2338, 2991, 2855);
UPDATE public.movies SET genre = 'Action, Drama, War' WHERE id = 256;
UPDATE public.movies SET genre = 'Action, Crime, Thriller' WHERE id = 2472;
UPDATE public.movies SET genre = 'Horror, Mystery, Thriller' WHERE id IN (2787, 3032);
UPDATE public.movies SET genre = 'Horror, Fantasy' WHERE id = 2230;
UPDATE public.movies SET genre = 'Science Fiction, Horror, Thriller' WHERE id = 3090;
UPDATE public.movies SET genre = 'Drama, Music, Romance' WHERE id IN (65, 66);
UPDATE public.movies SET genre = 'Action, Comedy' WHERE id = 3225;
UPDATE public.movies SET genre = 'Science Fiction, Drama' WHERE id = 220;
UPDATE public.movies SET genre = 'Drama, Thriller' WHERE id = 3092;
UPDATE public.movies SET genre = 'Action, Drama' WHERE id IN (2044, 2136);
UPDATE public.movies SET genre = 'Action, Crime, Drama' WHERE id = 1799;
UPDATE public.movies SET genre = 'Action, Science Fiction, Adventure' WHERE id IN (3116, 910);
UPDATE public.movies SET genre = 'Action, Comedy, Thriller' WHERE id = 2971;
UPDATE public.movies SET genre = 'Action' WHERE id = 954;
UPDATE public.movies SET genre = 'Action, Thriller' WHERE id IN (1180, 1012, 2132, 1637, 904, 1070);
UPDATE public.movies SET genre = 'Action, Comedy, Crime' WHERE id IN (1102, 1227);
UPDATE public.movies SET genre = 'Action, Crime, Thriller' WHERE id IN (3259, 1134, 1818, 1536, 1350);
UPDATE public.movies SET genre = 'Horror, Thriller' WHERE id = 911;
UPDATE public.movies SET genre = 'Mystery, Thriller, History' WHERE id = 1369;
UPDATE public.movies SET genre = 'Action, Adventure' WHERE id = 2059;
UPDATE public.movies SET genre = 'Crime, Drama, Thriller' WHERE id = 915;
UPDATE public.movies SET genre = 'Action, Drama, History' WHERE id IN (1956, 1032);
UPDATE public.movies SET genre = 'Action, Science Fiction, Thriller' WHERE id = 1211;
UPDATE public.movies SET genre = 'Drama, History, War' WHERE id = 27;
UPDATE public.movies SET genre = 'Comedy' WHERE id = 1334;
UPDATE public.movies SET genre = 'Comedy, Crime' WHERE id = 1822;
UPDATE public.movies SET genre = 'Action, Comedy, Fantasy' WHERE id = 1235;
UPDATE public.movies SET genre = 'Drama, War' WHERE id = 2019;
UPDATE public.movies SET genre = 'Action, History' WHERE id = 1361;
UPDATE public.movies SET genre = 'Drama, Family' WHERE id = 1692;

-- ============================================================================
-- 6. TAG 18+ MATURE SEXUAL MOVIES AS 'Erotic' (15 adds, all verified)
-- ============================================================================
UPDATE public.movies SET genre = 'Erotic, Drama, Romance' WHERE id IN (902, 2174, 2175, 1418, 1419, 1241, 1427, 1796587998876);
UPDATE public.movies SET genre = 'Erotic, Drama, History' WHERE id = 434;
UPDATE public.movies SET genre = 'Erotic, Comedy, Drama' WHERE id = 1796588084153;
UPDATE public.movies SET genre = 'Erotic, Drama, Thriller' WHERE id = 1796587965920;
UPDATE public.movies SET genre = 'Erotic, Drama' WHERE id IN (2852, 3079, 2303);
UPDATE public.movies SET genre = 'Erotic, Romance' WHERE id = 3414;

-- Badge pass (runs after title + genre fixes; guarded so it never double-appends)
UPDATE public.movies
SET title = TRIM(title) || ' (18+)'
WHERE type = 'movie'
  AND genre ILIKE '%Erotic%'
  AND title !~* '\(18\+\)$';

-- ============================================================================
-- 7. DUBBER STANDARDIZATION — reconciled with public.dubbers (78 rows)
--    Includes v2's safe merges so this script also works standalone.
--    PK is deliberately NOT merged (see report §8).
-- ============================================================================
UPDATE public.movies SET dubber = 'Vj Kabosi'     WHERE LOWER(TRIM(dubber)) = 'kaboss';        -- 1 row (4033)
UPDATE public.movies SET dubber = 'Sikov'         WHERE LOWER(TRIM(dubber)) = 'skov';          -- 0 rows (no-op)
UPDATE public.movies SET dubber = 'Remmy Debande' WHERE LOWER(TRIM(dubber)) = 'remy';          -- 9 rows
UPDATE public.movies SET dubber = 'Dylan Kabaka'  WHERE LOWER(TRIM(dubber)) = 'dylan';         -- 1 row (945)
UPDATE public.movies SET dubber = NULL
  WHERE LOWER(TRIM(dubber)) IN ('camaflix', 'estimator');                                      -- 4 rows (2041, 2070, 2550, 3663)

-- Chappa -> Chapa: rename the actual dubbers row (id 87) too, so the 7 existing
-- 'Chapa' movie rows stop pointing at a ghost profile:
UPDATE public.dubbers SET name = 'Chapa' WHERE id = 87 AND name = 'Chappa';
UPDATE public.movies  SET dubber = 'Chapa' WHERE LOWER(TRIM(dubber)) = 'chappa';               -- 1 row (628)

-- Govener -> Governor: 'Govener' is a ghost (no dubbers row); create the profile:
UPDATE public.movies SET dubber = 'Governor' WHERE LOWER(TRIM(dubber)) = 'govener';            -- 1 row (228)
INSERT INTO public.dubbers (name, img)
SELECT 'Governor', '/icon-192.png'
WHERE NOT EXISTS (SELECT 1 FROM public.dubbers WHERE LOWER(TRIM(name)) = 'governor');

-- Eric da cheif -> Eric Da Chief: RENAME the dubbers row instead of deleting it
-- (v2 deletes id 93, which would orphan movie 4042). Works in either run order:
UPDATE public.dubbers SET name = 'Eric Da Chief' WHERE LOWER(TRIM(name)) = 'eric da cheif';
INSERT INTO public.dubbers (name, img)
SELECT 'Eric Da Chief', '/icon-192.png'
WHERE NOT EXISTS (SELECT 1 FROM public.dubbers WHERE LOWER(TRIM(name)) IN ('eric da chief', 'eric da cheif'));
UPDATE public.movies SET dubber = 'Eric Da Chief' WHERE LOWER(TRIM(dubber)) = 'eric da cheif'; -- 1 row (4042)

-- Junk profile rows (same as v2; no-ops if v2 already ran):
DELETE FROM public.dubbers WHERE id IN (84, 94, 101); -- CamaFlix, Estimator, Remy

-- Whitespace hygiene sweep (safe):
UPDATE public.movies SET dubber = TRIM(dubber)
WHERE dubber IS NOT NULL AND dubber <> TRIM(dubber);

COMMIT;
