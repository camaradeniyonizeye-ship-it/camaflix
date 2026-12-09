# Movie-Catalog Cleanup — Pre-Flight Liveness Check (v3)

Verified against the **live database on 3,646 rows** (2,934 movies + 712 series),
every ID resolved, every keeper's watch/download link probed over HTTP with a
browser user-agent (mediafire / drive.google / avcaption 403s are bot-blocking,
not dead — confirmed convention from the v2 pre-flight).

**Verdict: the audit's delete list is NOT safe as written.** It is safe after the
amendments below. `master-cleanup-v3.sql` is the corrected, runnable script.

---

## 1. Same-dubber duplicate movies (118 rows proposed)

| Verdict | Count | Detail |
|---|---|---|
| Straight delete (keeper has live W+D) | 114 | incl. all 3 ALVIN rows: 866→1895 *Alvin And The Chipmunks*, 927→24 *The Squeakquel*, 885→1897 *Chipwrecked*; 595→4050 *Bāhubali 2: The Conclusion*; 600→4046 *Bāhubali: The Beginning*; 1814→176 *F1: The Movie*; 1163 & 3588→209 *Peter Rabbit 2: The Runaway*; 726→1844 *Fast And Furious 10 Fast X*; 831→1407 *August Rush*; 791→2790 *Bachchhan Paandey*; 550→2056 *Dabangg 2*; 976→2813 *Lights Out*; 1000→260 *Immaculate*; 1005→4017 *Operation Valentine*; 1973→34 *Beware Boiuna* |
| Delete AFTER link merge | 6 | 1688→89 (copy watch), 2096→144 (copy download), 1859→43 (copy watch), 478→146 (copy download), 100→359 (copy download — 359's is 404-dead), 1973→34 (copy watch — 34's is empty) — see §3 |
| **DO NOT DELETE — only copy** | 2 | **611 "2h22"** and **824 "Airforce 1"** have no duplicate anywhere (827 is the *different* film *Air Force One Down*). v3 renames them instead: 611→`2h22` (kept), 824→`Air Force One` |

First-pass strict matching missed 9 keepers because the duplicate rows carry
misspelled titles (Augast/Bachchhan/Dabbang/LIGHT OUT/IMMACULE/VALANTINE/Eware).
All 9 keepers were then found by substring search and **probe-verified live**.

## 2. Junk "Movie …" placeholder rows (68 proposed)

The audit assumed each junk row was a redundant copy. Reality:

| Verdict | Count | Detail |
|---|---|---|
| Straight delete | 52 | properly-titled counterpart with live W+D exists |
| Delete AFTER link merge | 2 | 3381 *Movie Blade*→1796588042873 *Blade* (copy download), 2610 *Movie Leo*→1796587968056 *Leo* (copy download) — keepers have no download link |
| **DO NOT DELETE — only copy** | 13 | 3546 *Movie 65*, 3004 *Movie Battle Royale*, 2943 *Movie Case D Part*, 2895 *Movie Double World*, 2342 *Movie Emperor*, 2297 *Movie New World*, 2894 *Movie Next*, 2405 *Movie Noah*, 2309 *Movie Rings*, 3025 *Movie Second Life*, 3018 *Movie Sheriff*, 2546 *Movie the Comeback*, 3285 *Movie the Ruins* — **no properly-titled counterpart exists; deleting loses the film** |
| Uncertain — do not auto-delete | 1 | 2291 *Movie Sniper*: its live embed (`agasobanuyenow.com/embed/movie/movie-sniper`) is not obviously *American Sniper* (982). v3 renames it to `Sniper`; confirm content, then delete manually if it is a dupe |

v3 **renames the 13 only-copies** (strips the `Movie ` prefix) and deletes 54.
Junk rows all carry live W+D links — they were placeholders in name only.

## 3. Link-rescue merges (run BEFORE deletes)

| Delete | Keeper | Copy | Source link status |
|---|---|---|---|
| 1796588063317 Deadpool & Wolverine | 2707 | watchUrl | 200 OK |
| 1796587957248 Lilo & Stitch | 2313 | watchUrl + downloadUrl | 206 / 200 OK |
| 1796587963556 Queen & Slim | 2615 | watchUrl | 200 OK |
| 1796587955772 Road To High & Low | 2212 | watchUrl + downloadUrl | 206 / 200 OK |
| 1796587949813 Ruth & Boaz | 3396 | watchUrl + downloadUrl | 206 / 200 OK |
| 100 The Mangoose | 359 | downloadUrl | 200 OK (keeper's download is **404-dead**) |
| 1688 Burning Betray | 89 | watchUrl | mediafire (bot-block OK) |
| 2096 Man Of War Perfect | 144 | downloadUrl | mediafire (bot-block OK) |
| 1859 Tokyo Drift | 43 | watchUrl | mediafire (bot-block OK) |
| 478 Mortal Kombat 2 Gaheza | 146 | downloadUrl | mediafire (bot-block OK) |
| 3381 Movie Blade | 1796588042873 | downloadUrl | 200 OK |
| 2610 Movie Leo | 1796587968056 | downloadUrl | 200 OK |
| 1973 Eware Boïana | 34 | watchUrl | mediafire (bot-block OK) |

Critical catch: the five `%26`-encoding rows the audit renames (2707, 2313, 2615,
2212, 3396) currently have **no watch and no download** — their NULL-dubber twins
(the rows the audit deletes) hold the only live links. Without these merges the
rename pass would have left five dead cards.

## 4. Dead links found during probing

- 359 *The Mongoose_gaheza* downloadUrl → **404** (repaired from id 100)
- 1760 *Karate Kid 2 B The Legend* downloadUrl → **404** (its delete twin 1759's
  download is also 404 — nothing to rescue; watch link is live)
- 34 *Beware Boiuna* watchUrl empty (repaired from id 1973)

## 5. Series deletes (3 rows) — SAFE

884 *LA CASA*→854 (W 200 / D 200), 1186 *ITS LOVE*→1220 (W 200 / D 200),
1100 *SQUID GAME E5B*→1742 *Squid Game* (W 206 / D 200). Dubbers match.

## 6. Conversions (17 rows) — VERIFIED

All 17 are currently `type='movie'`; all carry live W+D. 318 *Lupin Part 4* gets
`year=2026` (currently 2004), 2001 and 1157 get title fixes.

## 7. Part 2 — false genres (56) and 18+ tags (51) — VERIFIED

- All 56 false-genre IDs exist; "from" side confirmed (35 currently
  Animation/Documentary, 21 currently Erotic).
- All 15 add-Erotic IDs exist with the audit's expected current genre.
- All 53 already-Erotic IDs contain `Erotic` today.
- Badge appends are guarded (`title !~* '\(18\+\)$'`); 0 rows currently badged.
- Note: id 90 *Addicted 18+* → title fix `Addicted` runs **before** the badge
  append, which correctly re-adds `(18+)`.

## 8. Dubber standardization — RECONCILED with v2

Verified against `public.dubbers` (78 rows):

| Audit says | Database reality | v3 action |
|---|---|---|
| Chappa → Chapa | dubbers id **87 is `Chappa`**; `Chapa` (7 movie rows) is not in the table | rename dubbers row **and** movie rows |
| Govener → Governor | `Govener` (1 movie row, 228) is a **ghost** — no dubbers row | rename movies + INSERT dubbers row |
| Eric da cheif → Eric da Chief | dubbers id 93 is `Eric da cheif` | **rename row 93** (v2 wrongly DELETEs it, orphaning movie 4042) + movies rename |
| kaboss / skov / dylan | already absent from dubbers (0/0/1 movie rows) | movies merge only |
| CamaFlix(84), Estimator(94) | present | movies → NULL + delete rows (same as v2) |
| Remy(101) → Remmy Debande(69) | present | same as v2 |
| **PK → Master P** | **CONFLICT**: new audit keeps PK(48) separate from Master P(49) — catalogs are genuinely distinct (PK: Fast & Furious, Fifty Shades, Kingsman… 78 rows; Master P: Alvin, Coco, Jumong… ). v2 merges them. | **v3 does NOT merge PK. Decide before running v2 — the merge is not reversible.** (I can amend v2 on PR #186 to drop that line.) |

## 9. How to run

1. **Decide the PK question first** (§8) — if you want PK merged, run v2 unchanged
   before v3; if not, tell me and I'll strip that line from PR #186.
2. Run `master-cleanup-v2.sql` (PR #186) — series/dubbers pass.
3. Run `master-cleanup-v3.sql` (this PR) — movie pass; it is idempotent against
   v2 and self-repairs the Eric row either way.

No site code changes in this PR; Vercel deploy is a no-op.
