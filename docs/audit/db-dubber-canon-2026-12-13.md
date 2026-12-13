# DB cleanup — dubber canonicalization (2026-12-13)

**Approved by owner** ("Use admin portal pin to put changes live i approved everything").

## What was applied
34 rows updated via `/api/admin` (PIN-authenticated, service key server-side):

| From | To | Count | Table |
|---|---|---|---|
| Rocky | Rocky Kimomo | 10 | movies + series |
| B The Great | B the Great | 17 | movies + series |
| Dylan | Dylan Kabaka | 3 | movies + series |
| Remy | Remmy Debande | 1 | movies + series |
| Camaflix | CamaFlix | 2 | movies + series |
| Doctor | Dr David | 1 | movies + series |

## Safety
- **Full-row backup before mutation**: `docs/audit/db-dubber-canon-backup-2026-12-13.json` (34 complete rows, all columns, both tables).
- Every update verified by re-read (`return=representation`); final re-fetch scan: **0 rows** still needing canonicalization.
- Only EXACT normalized alias matches from the owner-approved canonical list were applied. Fuzzy typo suggestions (e.g. `B the Greater`) remain report-only in `reports/catalog-clean-audit.json`.
- Census before apply confirmed: no `Australlia`/`cambodia` country values and no `Sankara Da Premier` variants exist live (fallback-only) — nothing to change there.
- Restores: re-apply `dubber` from the backup JSON per `id` (movies → Server 1 `movies`, series → Server 2 `series`).
