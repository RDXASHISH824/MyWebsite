-- HP INTERIORS — Saved-design ownership enforcement (Task 1 / independent review fix).
-- Applies on top of 20261106_000001..000005.
-- Enforces at the DATABASE level that an inquiry may only reference a saved_design
-- owned by the same user (or, for guests, no saved design at all). This makes
-- ownership a DB-enforced invariant, not just application-layer validation.
-- Idempotent: safe to re-run.

-- Helper: returns true if the design exists AND is owned by p_user_id.
-- Returns false for non-existent OR not-owned (does not distinguish -> no existence leak).
create or replace function public.hp_owns_saved_design(p_design_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.saved_designs d
    where d.id = p_design_id
      and p_user_id is not null
      and d.user_id = p_user_id
  );
$$;

revoke all on function public.hp_owns_saved_design(uuid, uuid) from public, anon, authenticated;
grant execute on function public.hp_owns_saved_design(uuid, uuid) to authenticated, service_role;

-- BEFORE INSERT trigger on inquiries: enforce saved_design ownership.
-- A guest (user_id is null) must not reference any saved design.
-- An authenticated user must own the referenced saved design (if provided).
-- Non-existent or not-owned references are rejected (fail closed).
create or replace function public.hp_enforce_inquiry_saved_design()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.saved_design_id is not null then
    -- Guest (no user) cannot reference a saved design
    if new.user_id is null then
      raise exception 'saved_design_not_allowed_for_guest' using errcode = '42501';
    end if;
    -- Authenticated user must own the design (non-existent OR not-owned -> reject, no existence leak)
    if not public.hp_owns_saved_design(new.saved_design_id, new.user_id) then
      raise exception 'saved_design_unauthorized' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists inquiries_enforce_saved_design on public.inquiries;
create trigger inquiries_enforce_saved_design
  before insert on public.inquiries
  for each row execute function public.hp_enforce_inquiry_saved_design();

comment on function public.hp_enforce_inquiry_saved_design() is
  'BEFORE INSERT trigger: enforces saved_design ownership on inquiries (guest=no design; auth=must own).';