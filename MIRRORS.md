# Camaflix Multi-Server Setup — Mirrors, Load Balancing & VIP Sync

## Server inventory

| Name | Role | Project ref | URL | Catalog schema | VIP tables |
|---|---|---|---|---|---|
| Server 1 | MOVIES primary (only catalog writer) | `tawnugozqkjukpchjehd` | `https://tawnugozqkjukpchjehd.supabase.co` | camelCase (`watchUrl`, `downloadUrl`, …) | ✅ has them |
| Server 2 | SERIES primary (only series writer) | `psvtplkgzmkqgpwbatkw` | `https://psvtplkgzmkqgpwbatkw.supabase.co` | camelCase | ❌ run SQL below |
| movies-mirror-2 | Read-only movies failover → now active LB node | `vuprnpmiskhaxamzacyy` | `https://vuprnpmiskhaxamzacyy.supabase.co` | lowercase (`watchurl`, `downloadoverride`, …) | ❌ run SQL below |
| series-mirror-2 | Read-only series failover → now active LB node | `ulsptkmaswjdszxxhsla` | `https://ulsptkmaswjdszxxhsla.supabase.co` | lowercase | ❌ run SQL below |
| mirrors-3 | Not created yet | — | — | — | — |

## Environment variables (Vercel / Render / Cloudflare Worker)

| Env name | Value |
|---|---|
| `SUPABASE_URL` | Server 1 URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server 1 service key |
| `SUPABASE_ANON_KEY` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Server 1 publishable key (`sb_publishable_…`, already in the public bundle) |
| `SUPABASE_2_URL` | Server 2 URL |
| `SUPABASE_2_SERVICE_ROLE_KEY` | Server 2 service key |
| `SUPABASE_MOVIES_2_URL` | movies-mirror-2 URL |
| `SUPABASE_MOVIES_2_SERVICE_ROLE_KEY` (or `SUPABASE_MOVIES_2_KEY`) | movies-mirror-2 service key |
| `SUPABASE_SERIES_2_URL` | series-mirror-2 URL |
| `SUPABASE_SERIES_2_SERVICE_ROLE_KEY` (or `SUPABASE_SERIES_2_KEY`) | series-mirror-2 service key |
| `NEXT_PUBLIC_READ_NODES` | JSON array of **publishable-key** frontend nodes (see below) |
| `CAMAFLIX_MIRROR_ROTATE` | `auto` (default) \| `force` (ignore parity gate — testing only) \| `off` |

All key VALUES live in GitHub → Settings → Secrets and variables → Actions, and
in the Vercel / Render dashboards. Never commit keys to this repo, and never
put a service key into `NEXT_PUBLIC_READ_NODES` (it is injected into the public
page HTML).

## One-time setup

1. **Run `supabase/vip-multi-server-sync.sql`** in the SQL Editor of Server 2,
   movies-mirror-2 and series-mirror-2 (idempotent, seeds the existing tokens).
   Until this runs, VIP replication to that node fails silently and visitors
   simply keep activating via Server 1.
2. **Fill the mirrors to 100%** (Actions → Catalog clean audit → `apply=true`,
   or any full mirror fill). The read balancer's parity gate only rotates
   sessions to a mirror once its row count matches its family primary, so a
   partial mirror never serves catalog reads. The moment it fills up, rotation
   starts with zero redeploy.
3. **Optional — frontend rotation:** create a publishable key in each mirror
   dashboard, then set:
   ```json
   NEXT_PUBLIC_READ_NODES=[{"name":"server1","url":"https://tawnugozqkjukpchjehd.supabase.co","key":"sb_publishable_...","schema":"camel","primary":true,"weight":2},{"name":"movies-mirror-2","url":"https://vuprnpmiskhaxamzacyy.supabase.co","key":"sb_publishable_...","schema":"lower","weight":1}]
   ```
   Without this, the frontend reads Server 1 directly (unchanged) while all
   SSR/API reads are already balanced server-side.

## How balancing works

- **Sticky:** each device hashes to ONE read node (FNV-1a over the device id,
  weighted), remembered per session. It only moves if its node errors — the
  failed node is benched for 10 minutes and the next node takes over.
- **Parity gate:** a mirror enters rotation only when its row count ≥ its
  family primary (checked every 30 min, cached). Partial mirrors are skipped.
- **Shaping:** mirror rows use lowercase link columns; `lib/read-nodes.js`
  shapes them back to camelCase so the whole app sees one schema.
- **VIP sync:** every token create / activation / device approve / unbind is
  written to its node, then replicated to ALL other VIP nodes in parallel
  (`Promise.allSettled`, keyed by `code` because auto-increment ids differ per
  server). Replication failures are logged and swallowed — they never fail a
  visitor activation.
- **Edge cache:** `/api/catalog`, `/boot-catalog` and `/api/genre/[slug]` now
  send `Cache-Control: public, s-maxage=300, stale-while-revalidate=600`, so
  repeat loads hit the Vercel edge and consume zero Supabase egress.
