-- Shared multi-base starting points for Daily Field Footprints & Travel Distance.
-- Lets admins/schedulers/authorized managers define named starting points (e.g. Pavia Plant, Wakeboard Plant)
-- with per-base employee group assignments (`operator_ids`) and one optional org default base (`is_default`).

create table if not exists route_bases (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations on delete cascade,
  name text not null check (length(trim(name)) > 0),
  lat double precision not null check (lat >= -90 and lat <= 90),
  lng double precision not null check (lng >= -180 and lng <= 180),
  is_default boolean not null default false,
  operator_ids uuid[] not null default '{}',
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists route_bases_org_name_lower_uidx
  on route_bases (organization_id, lower(trim(name)));

create unique index if not exists route_bases_org_default_uidx
  on route_bases (organization_id)
  where is_default;

create index if not exists route_bases_org_sort_idx
  on route_bases (organization_id, sort_order, name);

create or replace function validate_route_base_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_op_id uuid;
begin
  new.name := trim(regexp_replace(coalesce(new.name, ''), '\s+', ' ', 'g'));
  if length(new.name) = 0 then
    raise exception 'Base name cannot be empty';
  end if;

  if new.lat = 0 and new.lng = 0 then
    raise exception 'Coordinates cannot be (0, 0)';
  end if;

  if new.operator_ids is null then
    new.operator_ids := '{}';
  end if;

  -- Verify every assigned operator belongs to the same organization.
  if coalesce(array_length(new.operator_ids, 1), 0) > 0 then
    for v_op_id in select distinct unnest(new.operator_ids) loop
      if not exists (
        select 1 from operators o
        where o.id = v_op_id and o.organization_id = new.organization_id
      ) then
        raise exception 'Assigned operator % does not belong to this organization', v_op_id;
      end if;
    end loop;
  end if;

  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_validate_route_base_row on route_bases;
create trigger trg_validate_route_base_row
  before insert or update on route_bases
  for each row execute function validate_route_base_row();

drop trigger if exists audit_route_bases on route_bases;
create trigger audit_route_bases
  after insert or update or delete on route_bases
  for each row execute function log_audit();

alter table route_bases enable row level security;
grant select, insert, update, delete on route_bases to authenticated;

drop policy if exists "route_bases read" on route_bases;
create policy "route_bases read" on route_bases
  for select using (organization_id = current_org());

drop policy if exists "route_bases write" on route_bases;
create policy "route_bases write" on route_bases
  for all
  using (
    organization_id = current_org()
    and (current_role_name() in ('admin', 'scheduler') or has_edit_grant())
  )
  with check (
    organization_id = current_org()
    and (current_role_name() in ('admin', 'scheduler') or has_edit_grant())
  );
