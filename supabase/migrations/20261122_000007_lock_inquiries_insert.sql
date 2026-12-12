-- HP INTERIORS — Lock down inquiries direct inserts (Phase 21 security remediation).
-- Closes the rate-limit bypass by revoking direct client INSERT from anon and authenticated.
-- All inquiry submissions must flow through the server-side Netlify function:
--   /.netlify/functions/submit-inquiry
-- which enforces atomic rate limiting (hp_rate_limit), identity verification,
-- input validation, and saved-design ownership before writing via service_role.
--
-- Applies on top of 20261106_000001 .. 20261122_000006.
-- Safe to re-run (idempotent).
-- DO NOT execute against production without authorized deployment procedure.

-- 1. Revoke direct INSERT on public.inquiries from public client roles
revoke insert on public.inquiries from anon, authenticated;

-- 2. Drop direct client insert RLS policy (service_role bypasses RLS; clients cannot insert)
drop policy if exists inquiries_insert_guest_or_self on public.inquiries;

-- 3. Ensure authenticated users retain SELECT access to own inquiries (for profile/history viewing)
grant select on public.inquiries to authenticated;

-- 4. Informational comment on table security posture
comment on table public.inquiries is
  'Customer inquiries table. Direct client inserts are locked; submissions are gated exclusively via Netlify function submit-inquiry with atomic rate limiting and service_role writes.';
