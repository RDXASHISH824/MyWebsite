-- HP INTERIORS Phase 10 security hardening.
-- Applies on top of 20261106_000001 and 20261106_000002. Review before production.
-- Idempotent: safe to re-run.

-- HARDEN inquiries insert policy against guest user_id spoofing.
-- The original policy from 20261106_000001 used:
--   (auth.uid() is null or user_id = auth.uid())
-- For an anon/guest request auth.uid() is null, so the `is null` branch is
-- unconditionally true and a client using the public anon key could set user_id
-- to an arbitrary uuid (impersonation). Replace it so:
--   - guests (unauthenticated) MUST submit user_id = null
--   - authenticated users MUST submit their own auth.uid() as user_id
drop policy if exists inquiries_insert_guest_or_self on public.inquiries;
create policy inquiries_insert_guest_or_self on public.inquiries for insert
  with check (
    privacy_accepted = true
    and length(trim(customer_name)) > 0
    and length(trim(contact)) > 0
    and length(trim(description)) > 0
    and (
      (auth.uid() is null and user_id is null)
      or (auth.uid() is not null and user_id = auth.uid())
    )
  );

-- Defense in depth: prevent non-null guest-attributed rows from being readable
-- by anyone other than the owner/admin. The select policies already require
-- auth.uid() = user_id or is_admin(), so no change needed there.

-- Ensure inquiries.client_submission_id idempotency unique index exists
-- (created in 20261106_000001; re-assert for safety on existing databases).
create unique index if not exists inquiries_client_submission_unique
  on public.inquiries(client_submission_id) where client_submission_id is not null;

comment on policy inquiries_insert_guest_or_self on public.inquiries is
  'Phase 10 hardening: guests must submit user_id null; authenticated users must submit own id. Prevents anon-key user_id spoofing.';