-- HP INTERIORS customer account & enquiry schema
-- Apply in Supabase SQL editor or via migrations. Review before production.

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

create index if not exists favourites_user_idx on public.favourites(user_id);
create index if not exists saved_designs_user_idx on public.saved_designs(user_id);
create index if not exists inquiries_user_idx on public.inquiries(user_id);
create index if not exists inquiries_created_idx on public.inquiries(created_at desc);
create unique index if not exists inquiries_client_submission_unique on public.inquiries(client_submission_id) where client_submission_id is not null;

-- updated_at trigger
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;
drop trigger if exists profiles_updated_at on public.profiles;
create trigger profiles_updated_at before update on public.profiles for each row execute function public.set_updated_at();
drop trigger if exists saved_designs_updated_at on public.saved_designs;
create trigger saved_designs_updated_at before update on public.saved_designs for each row execute function public.set_updated_at();

-- create profile row on signup
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name) values (new.id, coalesce(new.raw_user_meta_data->>'full_name',''))
  on conflict (id) do nothing;
  return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Helper: is admin
create or replace function public.is_admin(uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.admin_users a where a.user_id = uid);
$$;

-- RLS: admin_users (no public read; admins can read via service role or explicit policy if desired)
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
-- Guests may INSERT only; cannot read. Registered users may read own inquiries. Admins may manage all (via service role or admin policy).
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
