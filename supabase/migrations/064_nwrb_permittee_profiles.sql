-- 064: NWRB multiple permittee profiles (well groups)
--
-- 061 stored ONE permittee profile per organization (`nwrb_permittee_profile`, the "default profile"). Some
-- wells are permitted under a different grantee name, mailing address, contact details or signatories. This
-- migration lets an organization define extra named profiles and assign each source (well / plant) to one:
--
--   1. `nwrb_permittee_profiles` holds the extra profiles (same Box 1 fields + its own Prepared by /
--      Submitted by signatories). Signatories left blank fall back to the default profile in the app.
--   2. `nwrb_sources.permittee_profile_id` links a source to a profile. NULL = the default profile.
--      Deleting a profile sets its sources back to NULL (they never disappear from the matrix).
--   3. `guard_nwrb_source_profile_org()` rejects a source that points at another organization's profile
--      (RLS on `nwrb_sources` only checks the source's own organization_id).
--
-- The per-source `permittee_override` text from 061 is kept as an optional name-only override.

-- 1. Extra permittee profiles ----------------------------------------------------------------------
create table if not exists public.nwrb_permittee_profiles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  profile_name text not null check (length(btrim(profile_name)) > 0),
  permittee_name text not null default '',
  mailing_address text not null default '',
  contact_person text not null default '',
  email text not null default '',
  tel_nos text not null default '',
  mobile_nos text not null default '',
  fax_nos text not null default '',
  default_prepared_by_name text not null default '',
  default_prepared_by_title text not null default '',
  default_submitted_by_name text not null default '',
  default_submitted_by_title text not null default '',
  sort_order integer not null default 100,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists uidx_nwrb_permittee_profiles_org_name
  on public.nwrb_permittee_profiles (organization_id, lower(btrim(profile_name)));

create index if not exists idx_nwrb_permittee_profiles_org_sort
  on public.nwrb_permittee_profiles (organization_id, sort_order, profile_name);

alter table public.nwrb_permittee_profiles enable row level security;

revoke all on public.nwrb_permittee_profiles from public, anon;
grant select, insert, update, delete on public.nwrb_permittee_profiles to authenticated;

drop policy if exists "nwrb_permittee_profiles org read" on public.nwrb_permittee_profiles;
create policy "nwrb_permittee_profiles org read" on public.nwrb_permittee_profiles
  for select to authenticated
  using (organization_id = current_org());

drop policy if exists "nwrb_permittee_profiles head write" on public.nwrb_permittee_profiles;
create policy "nwrb_permittee_profiles head write" on public.nwrb_permittee_profiles
  for all to authenticated
  using (organization_id = current_org() and current_role_name() in ('admin', 'manager'))
  with check (organization_id = current_org() and current_role_name() in ('admin', 'manager'));

-- 2. Source -> profile link ------------------------------------------------------------------------
alter table public.nwrb_sources
  add column if not exists permittee_profile_id uuid
  references public.nwrb_permittee_profiles(id) on delete set null;

create index if not exists idx_nwrb_sources_profile
  on public.nwrb_sources (organization_id, permittee_profile_id);

-- 3. Cross-organization guard ----------------------------------------------------------------------
create or replace function public.guard_nwrb_source_profile_org() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.permittee_profile_id is not null
     and not exists (
       select 1
         from public.nwrb_permittee_profiles p
        where p.id = new.permittee_profile_id
          and p.organization_id = new.organization_id
     ) then
    raise exception 'NWRB permittee profile does not belong to this organization'
      using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_nwrb_source_profile_org on public.nwrb_sources;
create trigger trg_guard_nwrb_source_profile_org
  before insert or update of permittee_profile_id, organization_id on public.nwrb_sources
  for each row execute function public.guard_nwrb_source_profile_org();
