-- 056: Wave 2 — Relational `location_id` FKs & `pm_task_locations`, location rename propagation,
--      temporal `genset_assignments` with deferrable overlap/capacity enforcement + atomic `swap_gensets`,
--      and event-time `genset_id` / `genset_assigned_at` on activities and PM completions.

-- ============================================================================
-- 1. Nullable location_id FKs, pm_task_locations junction & backfills
-- ============================================================================
alter table daily_activities
  add column if not exists location_id uuid references pm_locations(id) on delete set null,
  add column if not exists genset_id uuid references gensets(id) on delete set null,
  add column if not exists genset_assigned_at timestamptz;

alter table job_orders
  add column if not exists location_id uuid references pm_locations(id) on delete set null;

alter table consumable_movements
  add column if not exists location_id uuid references pm_locations(id) on delete set null;

alter table gensets
  add column if not exists location_id uuid references pm_locations(id) on delete set null;

alter table genset_transfers
  add column if not exists from_location_id uuid references pm_locations(id) on delete set null,
  add column if not exists to_location_id uuid references pm_locations(id) on delete set null;

alter table pm_tasks
  add column if not exists completed_genset_id uuid references gensets(id) on delete set null,
  add column if not exists completed_genset_assigned_at timestamptz;

create index if not exists idx_daily_activities_org_location_id
  on daily_activities (organization_id, location_id)
  where location_id is not null;

create index if not exists idx_daily_activities_org_genset_date
  on daily_activities (organization_id, genset_id, activity_date desc)
  where genset_id is not null;

create index if not exists idx_job_orders_org_location_id
  on job_orders (organization_id, location_id)
  where location_id is not null;

create index if not exists idx_consumable_movements_org_location_id
  on consumable_movements (organization_id, location_id)
  where location_id is not null;

create index if not exists idx_gensets_org_location_id
  on gensets (organization_id, location_id)
  where location_id is not null;

create index if not exists idx_pm_tasks_org_completed_genset
  on pm_tasks (organization_id, completed_genset_id)
  where completed_genset_id is not null;

create table if not exists pm_task_locations (
  organization_id uuid not null references organizations(id) on delete cascade,
  pm_task_id uuid not null references pm_tasks(id) on delete cascade,
  location_id uuid not null references pm_locations(id) on delete cascade,
  sort_order integer not null default 0,
  primary key (pm_task_id, location_id)
);

create index if not exists idx_pm_task_locations_org_loc
  on pm_task_locations (organization_id, location_id);

alter table pm_task_locations enable row level security;

drop policy if exists "pm_task_locations read" on pm_task_locations;
create policy "pm_task_locations read" on pm_task_locations
  for select
  using (organization_id = current_org());

drop policy if exists "pm_task_locations write" on pm_task_locations;
create policy "pm_task_locations write" on pm_task_locations
  for all
  using (
    organization_id = current_org()
    and (current_role_name() in ('admin', 'scheduler') or has_edit_grant())
  )
  with check (
    organization_id = current_org()
    and (current_role_name() in ('admin', 'scheduler') or has_edit_grant())
  );

grant select, insert, update, delete on pm_task_locations to authenticated;

-- Backfill location_id columns from canonical names (idempotent)
update daily_activities d
   set location_id = l.id
  from pm_locations l
 where d.location_id is null
   and d.site_or_well is not null
   and btrim(d.site_or_well) <> ''
   and l.organization_id = d.organization_id
   and lower(btrim(l.name)) = lower(btrim(d.site_or_well));

update job_orders j
   set location_id = l.id
  from pm_locations l
 where j.location_id is null
   and j.site_or_well is not null
   and btrim(j.site_or_well) <> ''
   and l.organization_id = j.organization_id
   and lower(btrim(l.name)) = lower(btrim(j.site_or_well));

update consumable_movements m
   set location_id = l.id
  from pm_locations l
 where m.location_id is null
   and btrim(m.site_name) <> ''
   and l.organization_id = m.organization_id
   and lower(btrim(l.name)) = lower(btrim(m.site_name));

update gensets g
   set location_id = l.id
  from pm_locations l
 where g.location_id is null
   and g.current_location is not null
   and btrim(g.current_location) <> ''
   and l.organization_id = g.organization_id
   and lower(btrim(l.name)) = lower(btrim(g.current_location));

update genset_transfers t
   set from_location_id = l.id
  from pm_locations l
 where t.from_location_id is null
   and t.from_location is not null
   and btrim(t.from_location) <> ''
   and l.organization_id = t.organization_id
   and lower(btrim(l.name)) = lower(btrim(t.from_location));

update genset_transfers t
   set to_location_id = l.id
  from pm_locations l
 where t.to_location_id is null
   and t.to_location is not null
   and btrim(t.to_location) <> ''
   and l.organization_id = t.organization_id
   and lower(btrim(l.name)) = lower(btrim(t.to_location));

insert into pm_task_locations (organization_id, pm_task_id, location_id, sort_order)
select
  pt.organization_id,
  pt.id,
  l.id,
  min(u.ord)::integer - 1
from pm_tasks pt
cross join lateral unnest(coalesce(pt.locations, '{}'::text[])) with ordinality as u(val, ord)
join pm_locations l
  on l.organization_id = pt.organization_id
 and lower(btrim(l.name)) = lower(btrim(u.val))
group by pt.organization_id, pt.id, l.id
on conflict (pm_task_id, location_id) do update
  set sort_order = excluded.sort_order;

-- ============================================================================
-- 2. Dual-write location_id <-> text triggers & rename propagation
-- ============================================================================
create or replace function sync_location_fk_and_name() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_text text;
  v_old_text text;
  v_old_loc_id uuid;
  v_loc pm_locations%rowtype;
begin
  if current_setting('app.merging_pm_location', true) = 'on' then
    return new;
  end if;

  if tg_table_name in ('daily_activities', 'job_orders') then
    v_text := nullif(btrim(coalesce(new.site_or_well, '')), '');
    v_old_text := case when tg_op = 'UPDATE' then nullif(btrim(coalesce(old.site_or_well, '')), '') else null end;
  elsif tg_table_name = 'consumable_movements' then
    v_text := nullif(btrim(coalesce(new.site_name, '')), '');
    v_old_text := case when tg_op = 'UPDATE' then nullif(btrim(coalesce(old.site_name, '')), '') else null end;
  elsif tg_table_name = 'gensets' then
    v_text := nullif(btrim(coalesce(new.current_location, '')), '');
    v_old_text := case when tg_op = 'UPDATE' then nullif(btrim(coalesce(old.current_location, '')), '') else null end;
  else
    return new;
  end if;

  v_old_loc_id := case when tg_op = 'UPDATE' then old.location_id else null end;

  if tg_op = 'UPDATE'
     and new.location_id is not distinct from v_old_loc_id
     and v_text is not distinct from v_old_text then
    return new;
  end if;

  -- Caller explicitly supplied location_id on INSERT without text, or explicitly changed location_id on UPDATE without changing text
  if new.location_id is not null
     and (
       (tg_op = 'INSERT' and v_text is null)
       or (tg_op = 'UPDATE' and new.location_id is distinct from v_old_loc_id and v_text is not distinct from v_old_text)
     ) then
    select *
      into v_loc
      from pm_locations
     where id = new.location_id
       and organization_id = new.organization_id
     limit 1;
    if not found then
      raise exception 'location_id does not belong to this organization.' using errcode = '22023';
    end if;
    if tg_table_name in ('daily_activities', 'job_orders') then
      new.site_or_well := v_loc.name;
    elsif tg_table_name = 'consumable_movements' then
      new.site_name := v_loc.name;
    elsif tg_table_name = 'gensets' then
      new.current_location := v_loc.name;
    end if;
    return new;
  end if;

  -- Preserve historical text when location_id is cleared or set null via FK ON DELETE SET NULL
  if tg_op = 'UPDATE'
     and v_old_loc_id is not null
     and new.location_id is null
     and v_text is not distinct from v_old_text then
    return new;
  end if;

  if v_text is null then
    new.location_id := null;
    return new;
  end if;

  -- Resolve text -> pm_locations.id (preserves legacy free text with NULL location_id)
  select *
    into v_loc
    from pm_locations
   where organization_id = new.organization_id
     and lower(btrim(name)) = lower(v_text)
   limit 1;

  if found then
    new.location_id := v_loc.id;
    if tg_table_name in ('daily_activities', 'job_orders') then
      new.site_or_well := v_loc.name;
    elsif tg_table_name = 'consumable_movements' then
      new.site_name := v_loc.name;
    elsif tg_table_name = 'gensets' then
      new.current_location := v_loc.name;
    end if;
  else
    new.location_id := null;
  end if;

  return new;
end $$;

drop trigger if exists a10_sync_daily_activity_location on daily_activities;
create trigger a10_sync_daily_activity_location
  before insert or update on daily_activities
  for each row execute function sync_location_fk_and_name();

drop trigger if exists a10_sync_job_order_location on job_orders;
create trigger a10_sync_job_order_location
  before insert or update on job_orders
  for each row execute function sync_location_fk_and_name();

drop trigger if exists a10_sync_consumable_movement_location on consumable_movements;
create trigger a10_sync_consumable_movement_location
  before insert or update on consumable_movements
  for each row execute function sync_location_fk_and_name();

drop trigger if exists a10_sync_genset_location on gensets;
create trigger a10_sync_genset_location
  before insert or update on gensets
  for each row execute function sync_location_fk_and_name();

create or replace function sync_pm_task_locations_from_array() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('app.merging_pm_location', true) = 'on' then
    return new;
  end if;

  delete from pm_task_locations
   where pm_task_id = new.id;

  insert into pm_task_locations (organization_id, pm_task_id, location_id, sort_order)
  select
    new.organization_id,
    new.id,
    l.id,
    min(u.ord)::integer - 1
  from unnest(coalesce(new.locations, '{}'::text[])) with ordinality as u(val, ord)
  join pm_locations l
    on l.organization_id = new.organization_id
   and lower(btrim(l.name)) = lower(btrim(u.val))
  group by l.id
  on conflict (pm_task_id, location_id) do update
    set sort_order = excluded.sort_order;

  return new;
end $$;

drop trigger if exists trg_sync_pm_task_locations on pm_tasks;
create trigger trg_sync_pm_task_locations
  after insert or update of locations on pm_tasks
  for each row execute function sync_pm_task_locations_from_array();

-- ============================================================================
-- 3. Temporal genset_assignments, deferrable integrity trigger & swap RPC
-- ============================================================================
create table if not exists genset_assignments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  genset_id uuid not null references gensets(id) on delete restrict,
  location_id uuid references pm_locations(id) on delete set null,
  location_name text,
  status text not null check (status in ('active', 'standby_yard', 'under_repair', 'retired')),
  effective_from timestamptz not null default now(),
  effective_to timestamptz,
  reason text,
  assigned_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint genset_assignments_period_chk
    check (effective_to is null or effective_to > effective_from),
  constraint genset_assignments_status_loc_chk check (
    (status = 'active' and location_name is not null and btrim(location_name) <> '')
    or
    (status <> 'active' and location_id is null and (location_name is null or btrim(location_name) = ''))
  )
);

create index if not exists idx_genset_assignments_org_genset_from
  on genset_assignments (organization_id, genset_id, effective_from desc);

create index if not exists idx_genset_assignments_org_active_window
  on genset_assignments (organization_id, effective_from, effective_to)
  where status = 'active';

create unique index if not exists genset_assignments_one_open_per_genset_uidx
  on genset_assignments (genset_id)
  where effective_to is null;

alter table genset_assignments enable row level security;

drop policy if exists "genset_assignments read" on genset_assignments;
create policy "genset_assignments read" on genset_assignments
  for select
  using (organization_id = current_org());

revoke insert, update, delete on genset_assignments from public, anon, authenticated;
grant select on genset_assignments to authenticated;

-- Resolve active genset(s) at a facility root at a point in time (used by activity/PM triggers)
create or replace function resolve_genset_at_location_at_time(
  p_org_id uuid,
  p_site_name text,
  p_at timestamptz
) returns table (
  genset_id uuid,
  control_no text,
  kva_rating text,
  effective_from timestamptz
)
language plpgsql security definer set search_path = public as $$
declare
  v_host record;
  v_at timestamptz := coalesce(p_at, now());
begin
  if p_org_id is null or nullif(btrim(coalesce(p_site_name, '')), '') is null then
    return;
  end if;

  select *
    into v_host
    from resolve_genset_host_root(p_org_id, p_site_name)
   limit 1;

  if not found or v_host.root_name is null then
    return;
  end if;

  return query
  select
    g.id,
    g.control_no,
    g.kva_rating,
    a.effective_from
  from genset_assignments a
  join gensets g on g.id = a.genset_id
  where a.organization_id = p_org_id
    and a.status = 'active'
    and a.location_name is not null
    and a.effective_from <= v_at
    and (a.effective_to is null or a.effective_to > v_at)
    and lower(btrim((select hr.root_name from resolve_genset_host_root(a.organization_id, a.location_name) hr limit 1))) =
        lower(btrim(v_host.root_name))
  order by a.effective_from desc, g.control_no;
end $$;

revoke all on function resolve_genset_at_location_at_time(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function resolve_genset_at_location_at_time(uuid, text, timestamptz) to service_role;

-- Backfill initial open assignment for every existing genset missing one
insert into genset_assignments (
  organization_id, genset_id, location_id, location_name, status, effective_from, effective_to, reason
)
select
  g.organization_id,
  g.id,
  case when g.status = 'active' then g.location_id else null end,
  case when g.status = 'active' then nullif(btrim(coalesce(g.current_location, '')), '') else null end,
  g.status,
  coalesce(
    (select max(tr.moved_at) from genset_transfers tr where tr.genset_id = g.id),
    g.created_at,
    now()
  ),
  null,
  'Initial assignment state'
from gensets g
where not exists (
  select 1 from genset_assignments a where a.genset_id = g.id
);

-- Deferrable constraint trigger enforcing non-overlap and temporal facility-root capacity (supports swaps)
create or replace function enforce_genset_assignment_integrity() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_cur genset_assignments%rowtype;
  v_host record;
  v_probe record;
  v_concurrent integer := 0;
begin
  -- Read the current end-of-transaction row state because multiple UPDATEs to the same row
  -- inside one transaction queue older NEW snapshots in deferred constraint triggers.
  select * into v_cur from genset_assignments where id = new.id;
  if not found then
    return null;
  end if;

  if current_setting('app.merging_pm_location', true) = 'on' then
    return null;
  end if;

  if exists (
    select 1
      from genset_assignments a
     where a.genset_id = v_cur.genset_id
       and a.id <> v_cur.id
       and tstzrange(a.effective_from, a.effective_to, '[)') && tstzrange(v_cur.effective_from, v_cur.effective_to, '[)')
  ) then
    raise exception 'Overlapping assignment periods are not allowed for the same genset.'
      using errcode = '23P01';
  end if;

  if v_cur.status <> 'active' then
    return null;
  end if;

  select *
    into v_host
    from resolve_genset_host_root(v_cur.organization_id, v_cur.location_name)
   limit 1;

  if not found then
    return null;
  end if;

  if not v_host.matched_is_active then
    raise exception 'Site "%" is inactive and cannot host an active genset.', v_cur.location_name
      using errcode = '22023';
  end if;

  if coalesce(v_host.matched_site_type, 'other') in ('zone', 'bulk_meter', 'sedimentation')
     or coalesce(v_host.root_site_type, 'other') in ('zone', 'bulk_meter', 'sedimentation')
     or coalesce(v_host.max_active_gensets, 1) <= 0 then
    raise exception 'Site "%" (%) cannot host a genset.',
      v_cur.location_name, coalesce(v_host.matched_site_type, 'non-hostable')
      using errcode = '22023';
  end if;

  for v_probe in
    select v_cur.effective_from as probe_at
    union
    select a.effective_from as probe_at
      from genset_assignments a
     where a.organization_id = v_cur.organization_id
       and a.status = 'active'
       and a.effective_from >= v_cur.effective_from
       and (v_cur.effective_to is null or a.effective_from < v_cur.effective_to)
  loop
    select count(distinct a.genset_id)
      into v_concurrent
      from genset_assignments a
     where a.organization_id = v_cur.organization_id
       and a.status = 'active'
       and a.location_name is not null
       and a.effective_from <= v_probe.probe_at
       and (a.effective_to is null or a.effective_to > v_probe.probe_at)
       and lower(btrim((select hr.root_name from resolve_genset_host_root(a.organization_id, a.location_name) hr limit 1))) =
           lower(btrim(v_host.root_name));

    if v_concurrent > v_host.max_active_gensets then
      raise exception 'Facility "%" already has % active genset(s) at % (max % allowed). Move or retire a unit first.',
        v_host.root_name, v_concurrent, v_probe.probe_at, v_host.max_active_gensets
        using errcode = '23505';
    end if;
  end loop;

  return null;
end $$;

drop trigger if exists trg_enforce_genset_assignment_integrity on genset_assignments;
create constraint trigger trg_enforce_genset_assignment_integrity
  after insert or update on genset_assignments
  deferrable initially deferred
  for each row execute function enforce_genset_assignment_integrity();

create or replace function seed_initial_genset_assignment() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('app.genset_transfer_rpc', true) = 'on' then
    return new;
  end if;

  insert into genset_assignments (
    organization_id, genset_id, location_id, location_name, status, effective_from, effective_to, reason, assigned_by
  )
  values (
    new.organization_id,
    new.id,
    case when new.status = 'active' then new.location_id else null end,
    case when new.status = 'active' then nullif(btrim(coalesce(new.current_location, '')), '') else null end,
    new.status,
    coalesce(new.created_at, now()),
    null,
    'Initial assignment',
    auth.uid()
  );
  return new;
end $$;

drop trigger if exists trg_seed_initial_genset_assignment on gensets;
create trigger trg_seed_initial_genset_assignment
  after insert on gensets
  for each row execute function seed_initial_genset_assignment();

-- Allow atomic swaps when app.swapping_gensets = 'on' (verified by deferred trg_enforce_genset_assignment_integrity)
create or replace function validate_genset_assignment() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_host record;
  v_active_count integer := 0;
begin
  new.control_no := btrim(coalesce(new.control_no, ''));
  new.current_location := nullif(btrim(coalesce(new.current_location, '')), '');

  if current_setting('app.merging_pm_location', true) = 'on'
     or current_setting('app.swapping_gensets', true) = 'on' then
    return new;
  end if;

  if new.status <> 'active' then
    return new;
  end if;

  if new.current_location is null then
    raise exception 'Active gensets must be assigned to a host site.'
      using errcode = '22023';
  end if;

  select *
    into v_host
    from resolve_genset_host_root(new.organization_id, new.current_location)
   limit 1;

  if not found then
    return new;
  end if;

  if not v_host.matched_is_active then
    raise exception 'Site "%" is inactive and cannot host an active genset.', new.current_location
      using errcode = '22023';
  end if;

  if coalesce(v_host.matched_site_type, 'other') in ('zone', 'bulk_meter', 'sedimentation')
     or coalesce(v_host.root_site_type, 'other') in ('zone', 'bulk_meter', 'sedimentation')
     or coalesce(v_host.max_active_gensets, 1) <= 0 then
    raise exception 'Site "%" (%) cannot host a genset.',
      new.current_location, coalesce(v_host.matched_site_type, 'non-hostable')
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(
    hashtext('genset_host:' || new.organization_id::text || ':' || lower(btrim(v_host.root_name)))
  );

  select count(*)
    into v_active_count
    from gensets g
   where g.organization_id = new.organization_id
     and g.id is distinct from new.id
     and g.status = 'active'
     and g.current_location is not null
     and btrim(g.current_location) <> ''
     and lower(btrim((select hr.root_name from resolve_genset_host_root(g.organization_id, g.current_location) hr limit 1))) =
         lower(btrim(v_host.root_name));

  if v_active_count >= v_host.max_active_gensets then
    raise exception 'Facility "%" already has % active genset(s) (max % allowed). Move or retire a unit first.',
      v_host.root_name, v_active_count, v_host.max_active_gensets
      using errcode = '23505';
  end if;

  return new;
end $$;

create or replace function log_genset_location_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_now timestamptz := now();
  v_open genset_assignments%rowtype;
  v_has_history boolean;
begin
  if current_setting('app.genset_transfer_rpc', true) = 'on'
     or current_setting('app.merging_pm_location', true) = 'on' then
    return new;
  end if;

  if coalesce(btrim(old.current_location), '') is distinct from coalesce(btrim(new.current_location), '')
     or old.status is distinct from new.status then
    insert into genset_transfers (
      organization_id,
      genset_id,
      from_location,
      to_location,
      from_location_id,
      to_location_id,
      from_status,
      to_status,
      moved_by,
      moved_at
    )
    values (
      new.organization_id,
      new.id,
      nullif(btrim(coalesce(old.current_location, '')), ''),
      nullif(btrim(coalesce(new.current_location, '')), ''),
      old.location_id,
      new.location_id,
      old.status,
      new.status,
      auth.uid(),
      v_now
    );

    select * into v_open from genset_assignments where genset_id = new.id and effective_to is null limit 1;
    if found then
      if v_open.effective_from >= v_now then
        select count(*) > 1 into v_has_history from genset_assignments where genset_id = new.id;
        if not v_has_history then
          update genset_assignments set effective_from = v_now - interval '1 second' where id = v_open.id;
        else
          v_now := v_open.effective_from + interval '1 millisecond';
        end if;
      end if;
      update genset_assignments set effective_to = v_now where id = v_open.id;
    end if;

    insert into genset_assignments (
      organization_id, genset_id, location_id, location_name, status, effective_from, effective_to, assigned_by
    )
    values (
      new.organization_id,
      new.id,
      case when new.status = 'active' then new.location_id else null end,
      case when new.status = 'active' then nullif(btrim(coalesce(new.current_location, '')), '') else null end,
      new.status,
      v_now,
      null,
      auth.uid()
    );
  end if;
  return new;
end $$;

create or replace function transfer_genset(
  p_genset_id uuid,
  p_to_location text default null,
  p_new_status text default null,
  p_effective_at timestamptz default now(),
  p_reason text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_cur gensets%rowtype;
  v_updated gensets%rowtype;
  v_next_status text;
  v_next_location text;
  v_next_location_id uuid := null;
  v_effective_at timestamptz;
  v_open genset_assignments%rowtype;
  v_has_prior boolean := false;
  v_tr_id uuid := null;
begin
  if auth.uid() is null or (current_role_name() not in ('admin', 'scheduler') and not has_edit_grant()) then
    raise exception 'Only admins, schedulers, or granted department heads can transfer gensets.'
      using errcode = '42501';
  end if;

  v_org := current_org();

  select *
    into v_cur
    from gensets
   where id = p_genset_id
     and organization_id = v_org
   for update;

  if not found then
    raise exception 'Genset not found in current organization.'
      using errcode = '22023';
  end if;

  v_next_status := coalesce(nullif(btrim(coalesce(p_new_status, '')), ''), v_cur.status);
  if v_next_status not in ('active', 'standby_yard', 'under_repair', 'retired') then
    raise exception 'Invalid genset status "%".', v_next_status
      using errcode = '22023';
  end if;

  if v_next_status = 'active' then
    v_next_location := nullif(btrim(coalesce(p_to_location, '')), '');
    if v_next_location is null then
      v_next_location := nullif(btrim(coalesce(v_cur.current_location, '')), '');
    end if;
    if v_next_location is null then
      raise exception 'Active gensets must be assigned to a host site.'
        using errcode = '22023';
    end if;
    select id, name
      into v_next_location_id, v_next_location
      from pm_locations
     where organization_id = v_org
       and lower(btrim(name)) = lower(v_next_location)
     limit 1;
    if not found then
      v_next_location_id := null;
      v_next_location := btrim(coalesce(p_to_location, v_cur.current_location));
    end if;
  else
    v_next_location := null;
    v_next_location_id := null;
  end if;

  v_effective_at := coalesce(p_effective_at, now());
  if v_effective_at > now() + interval '5 minutes' then
    raise exception 'Transfer effective timestamp cannot be in the future.'
      using errcode = '22023';
  end if;

  if v_next_status is not distinct from v_cur.status
     and coalesce(v_next_location, '') is not distinct from coalesce(v_cur.current_location, '') then
    return jsonb_build_object(
      'genset', to_jsonb(v_cur),
      'transfer_id', null,
      'changed', false
    );
  end if;

  select * into v_open from genset_assignments where genset_id = v_cur.id and effective_to is null limit 1;
  select (count(*) > 1) or exists (select 1 from genset_transfers where genset_id = v_cur.id)
    into v_has_prior
    from genset_assignments
   where genset_id = v_cur.id;

  if v_open.id is not null and v_effective_at <= v_open.effective_from then
    if not coalesce(v_has_prior, false) then
      update genset_assignments
         set effective_from = v_effective_at - interval '1 second'
       where id = v_open.id;
    else
      raise exception 'Transfer timestamp (%) must be after the current assignment start (%).',
        v_effective_at, v_open.effective_from
        using errcode = '22023';
    end if;
  end if;

  perform set_config('app.genset_transfer_rpc', 'on', true);

  update gensets
     set status = v_next_status,
         location_id = v_next_location_id,
         current_location = v_next_location,
         updated_at = now()
   where id = v_cur.id
     and organization_id = v_org
   returning * into v_updated;

  if v_open.id is not null then
    update genset_assignments
       set effective_to = v_effective_at
     where id = v_open.id;
  end if;

  insert into genset_assignments (
    organization_id, genset_id, location_id, location_name, status, effective_from, effective_to, reason, assigned_by
  )
  values (
    v_org,
    v_cur.id,
    case when v_updated.status = 'active' then v_updated.location_id else null end,
    case when v_updated.status = 'active' then v_updated.current_location else null end,
    v_updated.status,
    v_effective_at,
    null,
    nullif(btrim(coalesce(p_reason, '')), ''),
    auth.uid()
  );

  insert into genset_transfers (
    organization_id, genset_id, from_location, to_location, from_location_id, to_location_id,
    from_status, to_status, reason, moved_by, moved_at
  )
  values (
    v_org,
    v_cur.id,
    nullif(btrim(coalesce(v_cur.current_location, '')), ''),
    v_updated.current_location,
    v_cur.location_id,
    v_updated.location_id,
    v_cur.status,
    v_updated.status,
    nullif(btrim(coalesce(p_reason, '')), ''),
    auth.uid(),
    v_effective_at
  )
  returning id into v_tr_id;

  perform set_config('app.genset_transfer_rpc', 'off', true);

  return jsonb_build_object(
    'genset', to_jsonb(v_updated),
    'transfer_id', v_tr_id,
    'changed', true,
    'moved_at', v_effective_at
  );
end $$;

create or replace function swap_gensets(
  p_genset_a_id uuid,
  p_genset_b_id uuid,
  p_effective_at timestamptz default now(),
  p_reason text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_first_id uuid;
  v_second_id uuid;
  v_a gensets%rowtype;
  v_b gensets%rowtype;
  v_ua gensets%rowtype;
  v_ub gensets%rowtype;
  v_open_a genset_assignments%rowtype;
  v_open_b genset_assignments%rowtype;
  v_prior_a boolean := false;
  v_prior_b boolean := false;
  v_effective_at timestamptz;
  v_reason text := coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'Direct unit swap');
begin
  if auth.uid() is null or (current_role_name() not in ('admin', 'scheduler') and not has_edit_grant()) then
    raise exception 'Only admins, schedulers, or granted department heads can swap gensets.'
      using errcode = '42501';
  end if;

  if p_genset_a_id is null or p_genset_b_id is null or p_genset_a_id = p_genset_b_id then
    raise exception 'Select two distinct gensets to swap.'
      using errcode = '22023';
  end if;

  v_effective_at := coalesce(p_effective_at, now());
  if v_effective_at > now() + interval '5 minutes' then
    raise exception 'Swap effective timestamp cannot be in the future.'
      using errcode = '22023';
  end if;

  v_org := current_org();
  v_first_id := least(p_genset_a_id, p_genset_b_id);
  v_second_id := greatest(p_genset_a_id, p_genset_b_id);

  perform id from gensets where id = v_first_id and organization_id = v_org for update;
  perform id from gensets where id = v_second_id and organization_id = v_org for update;

  select * into v_a from gensets where id = p_genset_a_id and organization_id = v_org;
  if not found then
    raise exception 'First genset not found in current organization.' using errcode = '22023';
  end if;

  select * into v_b from gensets where id = p_genset_b_id and organization_id = v_org;
  if not found then
    raise exception 'Second genset not found in current organization.' using errcode = '22023';
  end if;

  if v_a.status <> 'active' or v_b.status <> 'active'
     or nullif(btrim(coalesce(v_a.current_location, '')), '') is null
     or nullif(btrim(coalesce(v_b.current_location, '')), '') is null then
    raise exception 'Both gensets must be Active on site to perform a direct swap.'
      using errcode = '22023';
  end if;

  if lower(btrim(v_a.current_location)) = lower(btrim(v_b.current_location)) then
    raise exception 'Both gensets are already assigned to "%".', v_a.current_location
      using errcode = '22023';
  end if;

  select * into v_open_a from genset_assignments where genset_id = v_a.id and effective_to is null limit 1;
  select (count(*) > 1) or exists (select 1 from genset_transfers where genset_id = v_a.id)
    into v_prior_a from genset_assignments where genset_id = v_a.id;
  if v_open_a.id is not null and v_effective_at <= v_open_a.effective_from then
    if not coalesce(v_prior_a, false) then
      update genset_assignments set effective_from = v_effective_at - interval '1 second' where id = v_open_a.id;
    else
      raise exception 'Swap timestamp (%) must be after current assignment start (%) for %.',
        v_effective_at, v_open_a.effective_from, v_a.control_no using errcode = '22023';
    end if;
  end if;

  select * into v_open_b from genset_assignments where genset_id = v_b.id and effective_to is null limit 1;
  select (count(*) > 1) or exists (select 1 from genset_transfers where genset_id = v_b.id)
    into v_prior_b from genset_assignments where genset_id = v_b.id;
  if v_open_b.id is not null and v_effective_at <= v_open_b.effective_from then
    if not coalesce(v_prior_b, false) then
      update genset_assignments set effective_from = v_effective_at - interval '1 second' where id = v_open_b.id;
    else
      raise exception 'Swap timestamp (%) must be after current assignment start (%) for %.',
        v_effective_at, v_open_b.effective_from, v_b.control_no using errcode = '22023';
    end if;
  end if;

  perform set_config('app.swapping_gensets', 'on', true);
  perform set_config('app.genset_transfer_rpc', 'on', true);

  update gensets
     set location_id = v_b.location_id,
         current_location = v_b.current_location,
         updated_at = now()
   where id = v_a.id
   returning * into v_ua;

  update gensets
     set location_id = v_a.location_id,
         current_location = v_a.current_location,
         updated_at = now()
   where id = v_b.id
   returning * into v_ub;

  if v_open_a.id is not null then
    update genset_assignments set effective_to = v_effective_at where id = v_open_a.id;
  end if;
  if v_open_b.id is not null then
    update genset_assignments set effective_to = v_effective_at where id = v_open_b.id;
  end if;

  insert into genset_assignments (
    organization_id, genset_id, location_id, location_name, status, effective_from, effective_to, reason, assigned_by
  ) values
    (v_org, v_a.id, v_ua.location_id, v_ua.current_location, 'active', v_effective_at, null, v_reason, auth.uid()),
    (v_org, v_b.id, v_ub.location_id, v_ub.current_location, 'active', v_effective_at, null, v_reason, auth.uid());

  insert into genset_transfers (
    organization_id, genset_id, from_location, to_location, from_location_id, to_location_id,
    from_status, to_status, reason, moved_by, moved_at
  ) values
    (v_org, v_a.id, v_a.current_location, v_ua.current_location, v_a.location_id, v_ua.location_id, 'active', 'active', v_reason, auth.uid(), v_effective_at),
    (v_org, v_b.id, v_b.current_location, v_ub.current_location, v_b.location_id, v_ub.location_id, 'active', 'active', v_reason, auth.uid(), v_effective_at);

  perform set_config('app.genset_transfer_rpc', 'off', true);
  perform set_config('app.swapping_gensets', 'off', true);

  return jsonb_build_object(
    'genset_a', to_jsonb(v_ua),
    'genset_b', to_jsonb(v_ub),
    'moved_at', v_effective_at
  );
end $$;

revoke all on function public.swap_gensets(uuid, uuid, timestamptz, text) from public, anon;
grant execute on function public.swap_gensets(uuid, uuid, timestamptz, text) to authenticated;

-- ============================================================================
-- 4. Location rename propagation & FK-aware merge_pm_location()
-- ============================================================================
create or replace function propagate_pm_location_rename() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.name is not distinct from old.name then
    return new;
  end if;

  perform set_config('app.merging_pm_location', 'on', true);

  update daily_activities
     set site_or_well = new.name
   where organization_id = new.organization_id
     and (location_id = new.id or (site_or_well is not null and lower(btrim(site_or_well)) = lower(btrim(old.name))));

  update job_orders
     set site_or_well = new.name
   where organization_id = new.organization_id
     and (location_id = new.id or (site_or_well is not null and lower(btrim(site_or_well)) = lower(btrim(old.name))));

  update consumable_movements
     set site_name = new.name
   where organization_id = new.organization_id
     and (location_id = new.id or lower(btrim(site_name)) = lower(btrim(old.name)));

  update gensets
     set current_location = new.name,
         updated_at = now()
   where organization_id = new.organization_id
     and (location_id = new.id or (current_location is not null and lower(btrim(current_location)) = lower(btrim(old.name))));

  update genset_transfers
     set from_location = new.name
   where organization_id = new.organization_id
     and (from_location_id = new.id or (from_location is not null and lower(btrim(from_location)) = lower(btrim(old.name))));

  update genset_transfers
     set to_location = new.name
   where organization_id = new.organization_id
     and (to_location_id = new.id or (to_location is not null and lower(btrim(to_location)) = lower(btrim(old.name))));

  update genset_assignments
     set location_name = new.name
   where organization_id = new.organization_id
     and (location_id = new.id or (location_name is not null and lower(btrim(location_name)) = lower(btrim(old.name))));

  update pm_tasks pm
     set locations = coalesce((
       select array_agg(elem order by first_ord)
       from (
         select
           case
             when lower(btrim(x.val)) = lower(btrim(old.name)) then new.name
             else x.val
           end as elem,
           min(x.ord) as first_ord
         from unnest(pm.locations) with ordinality as x(val, ord)
         group by 1
       ) dedup
     ), '{}'::text[])
   where pm.organization_id = new.organization_id
     and (
       exists (select 1 from pm_task_locations ptl where ptl.pm_task_id = pm.id and ptl.location_id = new.id)
       or exists (select 1 from unnest(pm.locations) as u(val) where lower(btrim(u.val)) = lower(btrim(old.name)))
     );

  perform set_config('app.merging_pm_location', 'off', true);
  return new;
end $$;

drop trigger if exists trg_propagate_pm_location_rename on pm_locations;
create trigger trg_propagate_pm_location_rename
  after update of name on pm_locations
  for each row execute function propagate_pm_location_rename();

create or replace function merge_pm_location(p_source_id uuid, p_target_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_src pm_locations%rowtype;
  v_tgt pm_locations%rowtype;
  v_tgt_host record;
  v_src_active_gensets integer := 0;
  v_tgt_active_gensets integer := 0;
  v_mov_cnt integer := 0;
  v_act_cnt integer := 0;
  v_jo_cnt integer := 0;
  v_pm_cnt integer := 0;
  v_gs_cnt integer := 0;
  v_tr_from_cnt integer := 0;
  v_tr_to_cnt integer := 0;
begin
  if auth.uid() is null or current_role_name() is distinct from 'admin' then
    raise exception 'Only admins can merge saved PM locations.'
      using errcode = '42501';
  end if;

  if p_source_id is null or p_target_id is null or p_source_id = p_target_id then
    raise exception 'Select two distinct saved locations to merge.'
      using errcode = '22023';
  end if;

  v_org := current_org();

  select * into v_src
    from pm_locations
   where id = p_source_id and organization_id = v_org;
  if not found then
    raise exception 'Source location not found in current organization.'
      using errcode = '22023';
  end if;

  select * into v_tgt
    from pm_locations
   where id = p_target_id and organization_id = v_org;
  if not found then
    raise exception 'Target location not found in current organization.'
      using errcode = '22023';
  end if;

  select count(*)
    into v_src_active_gensets
    from gensets g
   where g.organization_id = v_org
     and g.status = 'active'
     and (g.location_id = v_src.id or (g.current_location is not null and lower(btrim(g.current_location)) = lower(btrim(v_src.name))));

  if v_src_active_gensets > 0 then
    select *
      into v_tgt_host
      from resolve_genset_host_root(v_org, v_tgt.name)
     limit 1;

    if not coalesce(v_tgt_host.matched_is_active, true) then
      raise exception 'Cannot merge "%" into inactive site "%" while an active genset is assigned.',
        v_src.name, v_tgt.name
        using errcode = '22023';
    end if;

    if coalesce(v_tgt_host.matched_site_type, 'other') in ('zone', 'bulk_meter', 'sedimentation')
       or coalesce(v_tgt_host.root_site_type, 'other') in ('zone', 'bulk_meter', 'sedimentation')
       or coalesce(v_tgt_host.max_active_gensets, 1) <= 0 then
      raise exception 'Cannot merge "%" into non-hostable site "%" (%) while an active genset is assigned.',
        v_src.name, v_tgt.name, coalesce(v_tgt_host.matched_site_type, 'other')
        using errcode = '22023';
    end if;

    select count(*)
      into v_tgt_active_gensets
      from gensets g
     where g.organization_id = v_org
       and g.status = 'active'
       and g.current_location is not null
       and g.location_id is distinct from v_src.id
       and lower(btrim(g.current_location)) <> lower(btrim(v_src.name))
       and lower(btrim((select hr.root_name from resolve_genset_host_root(g.organization_id, g.current_location) hr limit 1))) =
           lower(btrim(v_tgt_host.root_name));

    if v_src_active_gensets + v_tgt_active_gensets > v_tgt_host.max_active_gensets then
      raise exception 'Cannot merge "%" into "%": combined active gensets (%) exceed target facility capacity (%). Relocate a genset first.',
        v_src.name, v_tgt.name, v_src_active_gensets + v_tgt_active_gensets, v_tgt_host.max_active_gensets
        using errcode = '23505';
    end if;
  end if;

  perform set_config('app.merging_pm_location', 'on', true);

  update consumable_movements
     set site_name = v_tgt.name,
         location_id = v_tgt.id
   where organization_id = v_org
     and (location_id = v_src.id or lower(btrim(site_name)) = lower(btrim(v_src.name)));
  get diagnostics v_mov_cnt = row_count;

  update daily_activities
     set site_or_well = v_tgt.name,
         location_id = v_tgt.id
   where organization_id = v_org
     and (location_id = v_src.id or (site_or_well is not null and lower(btrim(site_or_well)) = lower(btrim(v_src.name))));
  get diagnostics v_act_cnt = row_count;

  update job_orders
     set site_or_well = v_tgt.name,
         location_id = v_tgt.id
   where organization_id = v_org
     and (location_id = v_src.id or (site_or_well is not null and lower(btrim(site_or_well)) = lower(btrim(v_src.name))));
  get diagnostics v_jo_cnt = row_count;

  insert into pm_task_locations (organization_id, pm_task_id, location_id, sort_order)
  select organization_id, pm_task_id, v_tgt.id, sort_order
    from pm_task_locations
   where organization_id = v_org
     and location_id = v_src.id
  on conflict (pm_task_id, location_id) do nothing;

  delete from pm_task_locations
   where organization_id = v_org
     and location_id = v_src.id;

  update pm_tasks pm
     set locations = coalesce((
       select array_agg(elem order by first_ord)
       from (
         select
           case
             when lower(btrim(x.val)) = lower(btrim(v_src.name)) then v_tgt.name
             else x.val
           end as elem,
           min(x.ord) as first_ord
         from unnest(pm.locations) with ordinality as x(val, ord)
         group by 1
       ) dedup
     ), '{}'::text[])
   where pm.organization_id = v_org
     and exists (
       select 1 from unnest(pm.locations) as u(val)
       where lower(btrim(u.val)) = lower(btrim(v_src.name))
     );
  get diagnostics v_pm_cnt = row_count;

  update gensets
     set current_location = v_tgt.name,
         location_id = v_tgt.id,
         updated_at = now()
   where organization_id = v_org
     and (location_id = v_src.id or (current_location is not null and lower(btrim(current_location)) = lower(btrim(v_src.name))));
  get diagnostics v_gs_cnt = row_count;

  update genset_transfers
     set from_location = v_tgt.name,
         from_location_id = v_tgt.id
   where organization_id = v_org
     and (from_location_id = v_src.id or (from_location is not null and lower(btrim(from_location)) = lower(btrim(v_src.name))));
  get diagnostics v_tr_from_cnt = row_count;

  update genset_transfers
     set to_location = v_tgt.name,
         to_location_id = v_tgt.id
   where organization_id = v_org
     and (to_location_id = v_src.id or (to_location is not null and lower(btrim(to_location)) = lower(btrim(v_src.name))));
  get diagnostics v_tr_to_cnt = row_count;

  update genset_assignments
     set location_name = v_tgt.name,
         location_id = v_tgt.id
   where organization_id = v_org
     and (location_id = v_src.id or (location_name is not null and lower(btrim(location_name)) = lower(btrim(v_src.name))));

  update pm_locations
     set parent_id = v_tgt.id
   where organization_id = v_org
     and parent_id = p_source_id
     and id <> p_target_id;

  delete from pm_locations
   where id = p_source_id and organization_id = v_org;

  perform set_config('app.merging_pm_location', 'off', true);

  return jsonb_build_object(
    'source_name', v_src.name,
    'target_name', v_tgt.name,
    'movements_updated', v_mov_cnt,
    'activities_updated', v_act_cnt,
    'job_orders_updated', v_jo_cnt,
    'pm_tasks_updated', v_pm_cnt,
    'gensets_updated', v_gs_cnt,
    'genset_transfers_updated', v_tr_from_cnt + v_tr_to_cnt
  );
end $$;

-- ============================================================================
-- 5. Event-time genset_id + offline reconciliation on activities & PM closes
-- ============================================================================
create or replace function resolve_activity_genset_id() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_event_at timestamptz;
  v_rows_count integer := 0;
  v_resolved record;
begin
  if current_setting('app.merging_pm_location', true) = 'on' then
    return new;
  end if;

  if tg_op = 'UPDATE'
     and new.genset_id is not distinct from old.genset_id
     and new.genset_assigned_at is not distinct from old.genset_assigned_at
     and new.activity_type is not distinct from old.activity_type
     and new.site_or_well is not distinct from old.site_or_well
     and new.activity_date is not distinct from old.activity_date
     and new.started_at is not distinct from old.started_at
     and new.completed_at is not distinct from old.completed_at then
    return new;
  end if;

  v_event_at := coalesce(
    new.completed_at,
    new.started_at,
    ((coalesce(new.activity_date, current_date)::text) || ' 12:00:00+08')::timestamptz,
    now()
  );

  if new.genset_id is not null then
    perform 1 from gensets where id = new.genset_id and organization_id = new.organization_id;
    if not found then
      raise exception 'Selected genset does not belong to this organization.' using errcode = '22023';
    end if;

    -- Reconcile stale offline roster snapshots if the site switched units before event time
    if new.genset_assigned_at is not null
       and nullif(btrim(coalesce(new.site_or_well, '')), '') is not null then
      select count(*) into v_rows_count
        from resolve_genset_at_location_at_time(new.organization_id, new.site_or_well, v_event_at);
      if v_rows_count = 1 then
        select * into v_resolved
          from resolve_genset_at_location_at_time(new.organization_id, new.site_or_well, v_event_at)
         limit 1;
        if v_resolved.genset_id is not null
           and v_resolved.effective_from > new.genset_assigned_at then
          new.genset_id := v_resolved.genset_id;
          new.genset_assigned_at := v_resolved.effective_from;
        end if;
      end if;
    end if;
    return new;
  end if;

  if new.activity_type in ('genset_monitoring', 'genset_fuel_refill')
     and nullif(btrim(coalesce(new.site_or_well, '')), '') is not null then
    select count(*) into v_rows_count
      from resolve_genset_at_location_at_time(new.organization_id, new.site_or_well, v_event_at);
    if v_rows_count = 1 then
      select * into v_resolved
        from resolve_genset_at_location_at_time(new.organization_id, new.site_or_well, v_event_at)
       limit 1;
      new.genset_id := v_resolved.genset_id;
      new.genset_assigned_at := coalesce(new.genset_assigned_at, v_resolved.effective_from);
    end if;
  end if;

  return new;
end $$;

drop trigger if exists z10_resolve_activity_genset_id on daily_activities;
create trigger z10_resolve_activity_genset_id
  before insert or update on daily_activities
  for each row execute function resolve_activity_genset_id();

-- Note: named z90_* so it fires AFTER trg_enforce_operator_pm_update (025)
create or replace function resolve_pm_completion_genset() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_completed_at timestamptz;
  v_loc text;
  v_resolved record;
  v_explicit gensets%rowtype;
  v_found_count integer := 0;
begin
  if current_setting('app.merging_pm_location', true) = 'on' then
    return new;
  end if;

  if new.status <> 'done' then
    new.completed_genset_id := null;
    new.completed_genset_assigned_at := null;
    return new;
  end if;

  if new.activity_type <> 'GENSET' then
    return new;
  end if;

  if tg_op = 'UPDATE'
     and old.status = 'done'
     and new.completed_genset_id is not distinct from old.completed_genset_id
     and new.completed_at is not distinct from old.completed_at then
    return new;
  end if;

  if new.completed_genset_id is not null and current_role_name() <> 'operator' then
    select * into v_explicit
      from gensets
     where id = new.completed_genset_id
       and organization_id = new.organization_id;
    if not found then
      raise exception 'Completed genset does not belong to this organization.' using errcode = '22023';
    end if;
    new.asset := case
      when nullif(btrim(coalesce(v_explicit.kva_rating, '')), '') is not null
        then v_explicit.control_no || ' (' || btrim(v_explicit.kva_rating) || ')'
      else v_explicit.control_no
    end;
    return new;
  end if;

  v_completed_at := coalesce(
    ((coalesce(new.completed_at, current_date)::text) || ' 12:00:00+08')::timestamptz,
    now()
  );

  for v_loc in select unnest(coalesce(new.locations, '{}'::text[])) loop
    select count(*) into v_found_count
      from resolve_genset_at_location_at_time(new.organization_id, v_loc, v_completed_at);
    if v_found_count >= 1 then
      select * into v_resolved
        from resolve_genset_at_location_at_time(new.organization_id, v_loc, v_completed_at)
       limit 1;
      new.completed_genset_id := v_resolved.genset_id;
      new.completed_genset_assigned_at := v_resolved.effective_from;
      new.asset := case
        when nullif(btrim(coalesce(v_resolved.kva_rating, '')), '') is not null
          then v_resolved.control_no || ' (' || btrim(v_resolved.kva_rating) || ')'
        else v_resolved.control_no
      end;
      exit;
    end if;
  end loop;

  return new;
end $$;

drop trigger if exists z90_resolve_pm_completion_genset on pm_tasks;
create trigger z90_resolve_pm_completion_genset
  before insert or update on pm_tasks
  for each row execute function resolve_pm_completion_genset();

-- Update genset delete guard to check activities, PM completions, and assignment history too
create or replace function guard_genset_delete_with_history() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from genset_transfers where genset_id = old.id)
     or (select count(*) from genset_assignments where genset_id = old.id) > 1
     or exists (select 1 from daily_activities where genset_id = old.id)
     or exists (select 1 from pm_tasks where completed_genset_id = old.id) then
    raise exception 'Cannot delete genset "%" because it has relocation, assignment, activity, or PM history. Set its status to Retired instead.', old.control_no
      using errcode = '22023';
  end if;

  -- Remove single unmoved seed assignment so a mistakenly added unit can still be deleted
  delete from genset_assignments where genset_id = old.id;
  return old;
end $$;

-- Backfill event-time genset_id for existing genset activities & completed GENSET PMs
with matched as (
  select
    d.id as activity_id,
    res.genset_id,
    res.effective_from,
    count(*) over (partition by d.id) as match_cnt
  from daily_activities d
  cross join lateral resolve_genset_at_location_at_time(
    d.organization_id,
    d.site_or_well,
    coalesce(d.completed_at, d.started_at, ((d.activity_date::text) || ' 12:00:00+08')::timestamptz, d.created_at)
  ) res
  where d.genset_id is null
    and d.activity_type in ('genset_monitoring', 'genset_fuel_refill')
    and d.site_or_well is not null
)
update daily_activities d
   set genset_id = m.genset_id,
       genset_assigned_at = m.effective_from
  from matched m
 where d.id = m.activity_id
   and m.match_cnt = 1;

with matched_pm as (
  select distinct on (pt.id)
    pt.id as task_id,
    res.genset_id,
    res.control_no,
    res.kva_rating,
    res.effective_from
  from pm_tasks pt
  cross join lateral unnest(coalesce(pt.locations, '{}'::text[])) with ordinality as loc(val, ord)
  cross join lateral resolve_genset_at_location_at_time(
    pt.organization_id,
    loc.val,
    ((coalesce(pt.completed_at, current_date)::text) || ' 12:00:00+08')::timestamptz
  ) res
  where pt.status = 'done'
    and pt.activity_type = 'GENSET'
    and pt.completed_genset_id is null
  order by pt.id, loc.ord
)
update pm_tasks pt
   set completed_genset_id = m.genset_id,
       completed_genset_assigned_at = m.effective_from,
       asset = coalesce(
         pt.asset,
         case
           when nullif(btrim(coalesce(m.kva_rating, '')), '') is not null
             then m.control_no || ' (' || btrim(m.kva_rating) || ')'
           else m.control_no
         end
       )
  from matched_pm m
 where pt.id = m.task_id;
