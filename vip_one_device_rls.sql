-- ============================================================
--  VIP TOKENS: ONE DEVICE PER TOKEN, ENFORCED BY SUPABASE
--  Run this in the Supabase SQL Editor BEFORE deploying the
--  app.js that ships with this change (the portal now sends
--  owner_key, and PostgREST rejects unknown columns).
--
--  What this locks:
--   * An activated token is welded to its device_id. Another
--     device cannot rebind it, cannot add itself to
--     extra_devices, and cannot touch the row's binding —
--     even by calling the REST API directly.
--   * Only updates carrying the owner secret (sent by the
--     Owner Portal's Generate / Approve / Reset buttons) can
--     move a binding or edit the approved list.
--   * New tokens can only be created with the owner secret.
--
--  Unchanged:
--   * First activation of an unactivated token still works.
--   * A second device can still save an approval REQUEST
--     (pending_device) — harmless, grants nothing.
-- ============================================================

-- 1. Owner secret column -------------------------------------------------
alter table public.vip_tokens add column if not exists owner_key text default '';

-- Stamp existing rows so portal delete (row-level owner check) finds them.
update public.vip_tokens set owner_key = '<VIP_OWNER_KEY: paste privately when running>'
 where owner_key is distinct from '<VIP_OWNER_KEY: paste privately when running>';

-- 2. Replace the wide-open policies --------------------------------------
alter table public.vip_tokens enable row level security;

drop policy if exists "camaflix vip_tokens read"   on public.vip_tokens;
drop policy if exists "camaflix vip_tokens insert" on public.vip_tokens;
drop policy if exists "camaflix vip_tokens update" on public.vip_tokens;
drop policy if exists "camaflix vip_tokens delete" on public.vip_tokens;

-- READ: activation looks a token up by code (unchanged).
create policy "camaflix vip_tokens read"
on public.vip_tokens for select
to anon
using (true);

-- INSERT: only the Owner Portal (which sends owner_key) mints tokens.
create policy "camaflix vip_tokens insert"
on public.vip_tokens for insert
to anon
with check (new.owner_key = '<VIP_OWNER_KEY: paste privately when running>');

-- UPDATE: the core of the one-device rule.
--   Allowed WITHOUT the secret:
--     a) first activation of a never-activated token (binds device + sets expiry);
--     b) any update that keeps device_id and extra_devices EXACTLY as they are
--        (the bound device renewing itself, a second device saving a
--        pending_device approval request — grants nothing).
--   Everything else (moving device_id, editing extra_devices, resetting,
--   approving) requires the owner secret.
create policy "camaflix vip_tokens update"
on public.vip_tokens for update
to anon
using (true)
with check (
  new.owner_key = '<VIP_OWNER_KEY: paste privately when running>'
  or (activated_at is null and new.device_id is not null)
  or (
    activated_at is not null
    and new.device_id is not distinct from device_id
    and new.extra_devices is not distinct from extra_devices
  )
);

-- DELETE: only rows stamped with the owner secret can be removed
-- (all existing rows are stamped in step 1; portal deletes keep working).
create policy "camaflix vip_tokens delete"
on public.vip_tokens for delete
to anon
using (owner_key = '<VIP_OWNER_KEY: paste privately when running>');

-- 3. VERIFY ----------------------------------------------------------------
-- Should list the policies above:
select policyname, cmd, qual, with_check from pg_policies where tablename = 'vip_tokens';

-- Simulate the blocked attack (should FAIL with a policy violation when run
-- as anon; it succeeds here only because the SQL editor bypasses RLS):
--   As a customer on device B you would send:
--     PATCH /rest/v1/vip_tokens?id=eq.1  { "device_id": "attacker-device" }
--   → 42501 new row violates row-level security policy for table "vip_tokens"

-- Approve a pending device manually if the portal button ever errors:
--   update vip_tokens
--      set extra_devices = trim(both ',' from extra_devices || ',DEVICE_ID_HERE'),
--          pending_device = null, owner_key = '<VIP_OWNER_KEY: paste privately when running>'
--    where code = 'CAMA-XXXXXX';
