-- HP INTERIORS admin system (Task 2). Builds on 20261106_000001. Review before production.
-- Do NOT duplicate customer tables. Uses same Supabase project/auth/RLS model.

-- Expand inquiry statuses for business workflow (idempotent: drop narrow constraint, add widened one).
-- 000001 creates an inline check on inquiries.status auto-named 'inquiries_status_check' with the
-- NARROW set ('new','in_review','quoted','closed','spam'). A plain "add if not exists" would skip because
-- that name already exists, leaving the narrow constraint in place. So DROP first, then ADD the widened set.
alter table public.inquiries drop constraint if exists inquiries_status_check;
alter table public.inquiries add constraint inquiries_status_check
  check (status in ('new','reviewing','in_review','contacted','quotation_sent','quoted','completed','closed','spam'));

-- Private internal notes (admin-only)
create table if not exists public.inquiry_notes (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references public.inquiries(id) on delete cascade,
  admin_user_id uuid not null references auth.users(id) on delete restrict,
  note text not null check (length(trim(note)) > 0),
  created_at timestamptz not null default now() 
);
alter table public.inquiry_notes enable row level security;

-- Protected admin activity log
create table if not exists public.admin_activity_log (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null,
  entity_type text,
  entity_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.admin_activity_log enable row level security;

create index if not exists inquiry_notes_inquiry_idx on public.inquiry_notes(inquiry_id);
create index if not exists admin_activity_admin_idx on public.admin_activity_log(admin_user_id);
create index if not exists admin_activity_created_idx on public.admin_activity_log(created_at desc);

-- Secure helper: checks admin_users; SECURITY DEFINER limited, empty search_path not used for pg_catalog but schema-qualified; execute restricted
create or replace function public.is_admin(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists(select 1 from public.admin_users a where a.user_id = uid);
$$;
revoke all on function public.is_admin(uuid) from public, anon, authenticated;
grant execute on function public.is_admin(uuid) to authenticated;

-- Admin can read profiles for business management (least privilege; no passwords/tokens stored here)
drop policy if exists profiles_admin_select on public.profiles;
create policy profiles_admin_select on public.profiles for select
  using (public.is_admin(auth.uid()));

-- Admin can read saved designs/favourites in context of customer records (business management)
drop policy if exists saved_designs_admin_select on public.saved_designs;
create policy saved_designs_admin_select on public.saved_designs for select
  using (public.is_admin(auth.uid()));
drop policy if exists favourites_admin_select on public.favourites;
create policy favourites_admin_select on public.favourites for select
  using (public.is_admin(auth.uid()));

-- inquiry_notes: admin only
drop policy if exists inquiry_notes_admin_select on public.inquiry_notes;
create policy inquiry_notes_admin_select on public.inquiry_notes for select using (public.is_admin(auth.uid()));
drop policy if exists inquiry_notes_admin_insert on public.inquiry_notes;
create policy inquiry_notes_admin_insert on public.inquiry_notes for insert with check (public.is_admin(auth.uid()) and admin_user_id = auth.uid());
drop policy if exists inquiry_notes_admin_update on public.inquiry_notes;
create policy inquiry_notes_admin_update on public.inquiry_notes for update using (false);
drop policy if exists inquiry_notes_admin_delete on public.inquiry_notes;
create policy inquiry_notes_admin_delete on public.inquiry_notes for delete using (false);

-- admin_activity_log: admin read; insert only by admin as self (server/service role preferred for trusted writes)
drop policy if exists admin_activity_admin_select on public.admin_activity_log;
create policy admin_activity_admin_select on public.admin_activity_log for select using (public.is_admin(auth.uid()));
drop policy if exists admin_activity_admin_insert on public.admin_activity_log;
create policy admin_activity_admin_insert on public.admin_activity_log for insert with check (public.is_admin(auth.uid()) and admin_user_id = auth.uid());
drop policy if exists admin_activity_no_update on public.admin_activity_log;
create policy admin_activity_no_update on public.admin_activity_log for update using (false);
drop policy if exists admin_activity_no_delete on public.admin_activity_log;
create policy admin_activity_no_delete on public.admin_activity_log for delete using (false); 

-- Grants (RLS applies). No anon access to admin tables.
revoke all on public.inquiry_notes, public.admin_activity_log from anon, authenticated;
grant select, insert on public.inquiry_notes to authenticated;
grant select, insert on public.admin_activity_log to authenticated;

-- First administrator setup (owner-controlled SQL; run as privileged DB owner/service role, NOT from app):
-- insert into public.admin_users (user_id, email)
-- select id, email from auth.users where email = 'owner@example.com'
-- on conflict (user_id) do update set email = excluded.email;

comment on table public.admin_users is 'Owner-managed admin allowlist. Never writable by public app roles via RLS.';
