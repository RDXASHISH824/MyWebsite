-- HP INTERIORS — Rate limiting support (Phase 11 / Task 6).
-- Applies on top of 20261106_000001, 000002, 000003.
-- Durable, cross-instance rate limiting for public endpoints (inquiry submission).
-- Idempotent: safe to re-run.

create table if not exists public.rate_limits (
  key text primary key,           -- e.g. 'inquiry:<ip>' or 'inquiry:<userid>'
  window_start timestamptz not null default now(),
  count integer not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.rate_limits enable row level security;

-- No public access. Only the service role (server-side) reads/writes this table.
drop policy if exists rate_limits_no_select on public.rate_limits;
create policy rate_limits_no_select on public.rate_limits for select using (false);
drop policy if exists rate_limits_no_insert on public.rate_limits;
create policy rate_limits_no_insert on public.rate_limits for insert with check (false);
drop policy if exists rate_limits_no_update on public.rate_limits;
create policy rate_limits_no_update on public.rate_limits for update using (false);
drop policy if exists rate_limits_no_delete on public.rate_limits;
create policy rate_limits_no_delete on public.rate_limits for delete using (false);

-- Service role bypasses RLS; no grants to anon/authenticated.
revoke all on public.rate_limits from anon, authenticated;

comment on table public.rate_limits is 'Durable server-side rate-limit counters (service-role only). Used by Netlify functions for abuse protection.';