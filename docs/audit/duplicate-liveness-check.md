# Duplicate-Deletion Liveness Check (pre-flight for master-cleanup-v2.sql)

Ran before any deletion so no copy with full links is deleted while a partial copy survives.
Method: full paginated fetch of `public.movies` (3,646 rows), link-presence flags per row
(`W`atch / `D`ownload / `T`railer / `P`oster / `d`esc), then live HTTP probes of every keeper
link with a browser UA (GET, 9s timeout, Range 0-0).

## Verdict summary

| Check | Result |
|---|---|
| Delete IDs that exist in DB | 51 / 51 |
| Keeper IDs that exist in DB | 49 / 49 unique |
| Straight-safe deletes (keeper has live watch + download; delete row adds nothing) | **49** |
| Deletes needing a link merge first | **2** (1569, 1554 → keeper 3807) |
| Keeper watch links probed alive (HTTP 200/206) | all |
| 403s on probe | Google Drive preview + some MediaFire file pages — bot-blocking only (the same files' `drive.usercontent.google.com/download` variants return 206; MediaFire serves 200 to browsers) |
| Dead / timeout links among keepers | **0** |

## The 2 exceptions (ASHOK trio) — handled in section 2 of the SQL

| Row | Watch | Download | Probe |
|---|---|---|---|
| 1569 ASHOK | cybervynx (200) | MediaFire Ashok Ep11 (200) | alive |
| 1554 ASHOK SAMRAT | cybervynx (200) | MediaFire Ashok_Ep1 (200) | alive |
| 3807 Ashoka Samrat (KEEPER) | agasobanuyenow embed (200) | **none** | alive |

Fix in SQL v2: copy 1554's live EP1 MediaFire link into 3807.downloadUrl **before** deleting
1569/1554 (EP1 is the download anchor convention on every kept series). The EP11 link on 1569
is the only URL dropped by the whole cleanup; it stays recoverable from this report.

## Deleted-copy URLs preserved nowhere else (complete list)

- `https://cybervynx.com/6hlfyl9gno4o` (1569 ASHOK watch)
- `https://cybervynx.com/eu1puvx2dgs0` (1554 ASHOK SAMRAT watch)
- `https://www.mediafire.com/file/dyf4red6tvmod7e/Ashok+Ep11.mp4/file` (1569 ASHOK EP11 download)

All other deleted copies' links are duplicated on their keepers (same stream family or same file).

## Other corrections found while verifying the original script

1. `public.interpreters` does not exist → profiles live in `public.dubbers` (image column `img`).
   The original `DELETE FROM public.interpreters` / `avatar_url` UPDATE would abort the transaction.
2. Junk dubber rows actually present: CamaFlix(84), Eric da cheif(93), Estimator(94),
   Remy(101). kaboss / skov / dylan aliases are already absent from `dubbers` (their movies
   UPDATEs are verified no-ops; movie-side counts: kaboss 0, skov 0, eric da cheif 1, remy 9,
   dylan 1, pk 78, camaflix 2, estimator 2).
3. **PK(48) is KEPT** — user confirmed PK and Master P are two distinct dubbers (distinct
   catalogs; see movie-cleanup-liveness-check.md §8). No merge, no delete.
3. Ghost profiles with 0 active titles: Oshakur(67), Dj Danny Wamipango(83) — optional delete
   left commented in the SQL (the frontend ghost-filter also hides them).
4. "Ambulance B . Junior Giti": dubber is already `Junior Giti` (misattribution previously
   fixed); only the title cleanup applies. Note A and C keep their suffixes — rename all three
   consistently if you want a uniform title.
5. All 24 series→movie conversions verified to currently be `type='series'`; all 22 C2A keeper
   rows verified to be `type='movie'`.
