-- HP INTERIORS — Final Database Setup Script
-- Consolidated migration: 20261106_000001_customer_account_system + 20261106_000002_admin_system
-- Safe to run multiple times. All statements are idempotent.
-- Apply this in Supabase SQL Editor.
-- Do not delete existing data.
--
-- ############################################################################
-- #  DEPRECATED — DO NOT USE AS THE AUTHORITATIVE MIGRATION PATH             #
-- #                                                                          #
-- #  This consolidated script was written BEFORE the Phase 10 security      #
-- #  hardening. It contains the OLD vulnerable inquiries INSERT policy      #
-- #  `(auth.uid() is null or user_id = auth.uid())`, which allows a guest   #
-- #  (anon key) to spoof an arbitrary user_id. It does NOT include the      #
-- #  Phase 10 fix in 20261121_000003.                                       #
-- #                                                                          #
-- #  AUTHORITATIVE PATH: apply the numbered migrations IN ORDER:            #
-- #    1) supabase/migrations/20261106_000001_customer_account_system.sql   #
-- #    2) supabase/migrations/20261106_000002_admin_system.sql              #
-- #    3) supabase/migrations/20261121_000003_inquiries_security_hardening  #
-- #                                                                          #
-- #  If you have already run this file, you MUST also apply migration       #
-- #  20261121_000003 to close the guest user_id spoofing hole.             #
-- ############################################################################

-- ============================================================
-- MIGRATION 1: Customer Account & Enquiry Schema
-- ============================================================

-- Enable pgcrypto extension for gen_random_uuid()
create extension if not exists pgcrypto;

-- Admin allowlist (checked by RLS; customers cannot self-promote)
create table if not exists public.admin_users (
    user_id uuid primary key references auth.users(id) on delete cascade,
    email text not null unique,
    created_at timestamptz not null default now()
);
alter table public.admin_users enable row level security;

-- Profiles (1:1 with auth.users)
create table if not exists public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    full_name text,
    phone text,
    preferred_contact text check (preferred_contact in ('email','whatsapp','phone')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

-- Favourites (customer wishlist)
create table if not exists public.favourites (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    product_id text not null,
    product_name text,
    product_image text,
    category text,
    created_at timestamptz not null default now(),
    unique (user_id, product_id)
);
alter table public.favourites enable row level security;

-- Saved designs (customer furniture configurations)
create table if not exists public.saved_designs (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    design_name text not null default 'Saved Design',
    furniture_model_id text not null,
    product_name text,
    selected_colours jsonb not null default '{}'::jsonb,
    selected_material_finishes jsonb not null default '{}'::jsonb,
    configuration_details jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
alter table public.saved_designs enable row level security;

-- Inquiries (customer enquiries and quote requests)
create table if not exists public.inquiries (
    id uuid primary key default gen_random_uuid(),
    user_id uuid references auth.users(id) on delete set null, -- null for guest
    customer_name text not null,
    contact text not null,
    preferred_contact text not null check (preferred_contact in ('email','whatsapp','phone')),
    product_category text,
    description text not null,
    saved_design_id uuid references public.saved_designs(id) on delete set null,
    source text,
    status text not null default 'new' check (status in ('new','in_review','quoted','closed','spam')),
    privacy_accepted boolean not null default false,
    privacy_accepted_at timestamptz,
    client_submission_id text, -- idempotency key from client
    created_at timestamptz not null default now()
);
alter table public.inquiries enable row level security;

-- Indexes (idempotent)
create index if not exists favourites_user_idx on public.favourites(user_id);
create index if not exists saved_designs_user_idx on public.saved_designs(user_id);
create index if not exists inquiries_user_idx on public.inquiries(user_id);
create index if not exists inquiries_created_idx on public.inquiries(created_at desc);
create unique index if not exists inquiries_client_submission_unique on public.inquiries(client_submission_id) where client_submission_id is not null;

-- updated_at trigger function
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;

-- updated_at triggers
drop trigger if exists profiles_updated_at on public.profiles;
create trigger profiles_updated_at before update on public.profiles for each row execute function public.set_updated_at();

drop trigger if exists saved_designs_updated_at on public.saved_designs;
create trigger saved_designs_updated_at before update on public.saved_designs for each row execute function public.set_updated_at();

-- Create profile row on signup
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
    insert into public.profiles (id, full_name) values (new.id, coalesce(new.raw_user_meta_data->>'full_name',''))
    on conflict (id) do nothing;
    return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Helper: is admin (secure, schema-qualified, execute restricted)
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

-- RLS: admin_users (no public read)
drop policy if exists admin_users_no_select on public.admin_users;
create policy admin_users_no_select on public.admin_users for select using (false);

-- RLS: profiles
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles for select using (auth.uid() = id);
drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles for insert with check (auth.uid() = id);
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);
drop policy if exists profiles_delete_none on public.profiles;
create policy profiles_delete_none on public.profiles for delete using (false);

-- RLS: favourites
drop policy if exists favourites_select_own on public.favourites;
create policy favourites_select_own on public.favourites for select using (auth.uid() = user_id);
drop policy if exists favourites_insert_own on public.favourites;
create policy favourites_insert_own on public.favourites for insert with check (auth.uid() = user_id);
drop policy if exists favourites_delete_own on public.favourites;
create policy favourites_delete_own on public.favourites for delete using (auth.uid() = user_id);
drop policy if exists favourites_update_none on public.favourites;
create policy favourites_update_none on public.favourites for update using (false);

-- RLS: saved_designs
drop policy if exists saved_designs_select_own on public.saved_designs;
create policy saved_designs_select_own on public.saved_designs for select using (auth.uid() = user_id);
drop policy if exists saved_designs_insert_own on public.saved_designs;
create policy saved_designs_insert_own on public.saved_designs for insert with check (auth.uid() = user_id);
drop policy if exists saved_designs_update_own on public.saved_designs;
create policy saved_designs_update_own on public.saved_designs for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists saved_designs_delete_own on public.saved_designs;
create policy saved_designs_delete_own on public.saved_designs for delete using (auth.uid() = user_id);

-- RLS: inquiries
drop policy if exists inquiries_insert_guest_or_self on public.inquiries;
create policy inquiries_insert_guest_or_self on public.inquiries for insert
  with check (
    privacy_accepted = true
    and length(trim(customer_name)) > 0
    and length(trim(contact)) > 0
    and length(trim(description)) > 0
    and (auth.uid() is null or user_id = auth.uid())
  );
drop policy if exists inquiries_select_own on public.inquiries;
create policy inquiries_select_own on public.inquiries for select using (auth.uid() = user_id);
drop policy if exists inquiries_admin_select on public.inquiries;
create policy inquiries_admin_select on public.inquiries for select using (public.is_admin(auth.uid()));
drop policy if exists inquiries_admin_update on public.inquiries;
create policy inquiries_admin_update on public.inquiries for update using (public.is_admin(auth.uid())) with check (public.is_admin(auth.uid()));
drop policy if exists inquiries_admin_delete on public.inquiries;
create policy inquiries_admin_delete on public.inquiries for delete using (public.is_admin(auth.uid()));

-- Explicit grants (RLS still applies). Revoke broad access.
revoke all on public.profiles, public.favourites, public.saved_designs, public.inquiries, public.admin_users from anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, delete on public.favourites to authenticated;
grant select, insert, update, delete on public.saved_designs to authenticated;
grant insert on public.inquiries to anon, authenticated;
grant select on public.inquiries to authenticated;
-- admins get broader inquiry access through policies; service_role bypasses RLS for admin ops.

-- ============================================================
-- MIGRATION 2: Admin System Schema
-- ============================================================

-- Expand inquiry statuses for business workflow (idempotent)
-- Drop and recreate with complete status list if constraint exists with old values
do $$
begin
    if exists (
        select 1 from pg_constraint con
        join pg_class rel on rel.oid = con.conrelid
        join pg_namespace ns on ns.oid = rel.relnamespace
        where rel.relname = 'inquiries'
          and ns.nspname = 'public'
          and con.conname = 'inquiries_status_check'
    ) then
        alter table public.inquiries drop constraint inquiries_status_check;
    end if;
end $$;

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

-- Indexes
create index if not exists inquiry_notes_inquiry_idx on public.inquiry_notes(inquiry_id);
create index if not exists admin_activity_admin_idx on public.admin_activity_log(admin_user_id);
create index if not exists admin_activity_created_idx on public.admin_activity_log(created_at desc);

-- Admin can read profiles for business management (least privilege)
drop policy if exists profiles_admin_select on public.profiles;
create policy profiles_admin_select on public.profiles for select
    using (public.is_admin(auth.uid()));

-- Admin can read saved designs/favourites in context of customer records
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

-- admin_activity_log: admin read; insert only by admin as self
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
-- select id, email from auth.users where email = 'OWNER_EMAIL@example.com'
-- on conflict (user_id) do update set email = excluded.email;

comment on table public.admin_users is 'Owner-managed admin allowlist. Never writable by public app roles via RLS.';

-- ============================================================
-- END OF MIGRATION
-- ============================================================
