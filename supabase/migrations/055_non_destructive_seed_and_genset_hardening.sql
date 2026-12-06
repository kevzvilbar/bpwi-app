-- 055: Non-destructive site seeding, genset-safe location merge, configurable per-facility-root
--      active genset capacity, DB state/host-type guards, immutable genset_transfers history,
--      and atomic `transfer_genset` RPC.

-- 1. Configurable active genset capacity per site/facility (`max_active_gensets`)
do $$
begin
  if not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'pm_locations'
       and column_name = 'max_active_gensets'
  ) then
    alter table pm_locations
      add column max_active_gensets integer not null default 1
      check (max_active_gensets >= 0 and max_active_gensets <= 10);

    -- One-time backfill on initial migration only so future runs preserve admin overrides
    update pm_locations
       set max_active_gensets = 0
     where site_type in ('zone', 'bulk_meter', 'sedimentation');

    update pm_locations
       set max_active_gensets = 2
     where lower(btrim(name)) = 'pavia plant';
  end if;
end $$;

-- 2. Non-destructive seed_bpwi_site_topology(p_org_id uuid):
--    Uses ON CONFLICT DO NOTHING so admin edits (is_active, notes, parent_id, sort_order,
--    max_active_gensets, etc.) are never overwritten on future migrations or manual re-seeding,
--    and never loops across unrelated organizations.
create or replace function seed_bpwi_site_topology(p_org_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_org_id is null then
    return;
  end if;

  -- Pass 1: Top-level Treatment Plants, Network Facilities, and Customer Zones
  insert into pm_locations (
    organization_id, name, sort_order,
    area_code, site_type, tank_type, network_group, inventory_site_name, is_active, notes, parent_id, max_active_gensets
  ) values
    -- Treatment Plants (area_code = null, not a service area)
    (p_org_id, 'Pavia Plant',             1, null,  'plant',      'none',          'bar_pr2_prr_dhp', null, true,  'Balabag, Pavia, Iloilo · 3 Floc · 2 Clarifiers · 2 Settling · 4 MMF + BF1–12 · 4 Product Tanks', null, 2),
    (p_org_id, 'Wakeboard Plant',         2, null,  'plant',      'none',          'bar_pr2_prr_dhp', null, true,  'Deca Wakeboard, at PRR',                           null, 1),

    -- Network A: BAR — Sta. Barbara Resort and Residences
    (p_org_id, 'BAR Well 1',             10, 'BAR', 'well',       'ewt',           'bar_pr2_prr_dhp', null, true,  'Well + pumphouse (control room, dosing) + EWT',    null, 1),
    (p_org_id, 'BAR Well 2',             13, 'BAR', 'well',       'ewt',           'bar_pr2_prr_dhp', null, true,  'Well + pumphouse (control room, dosing) + EWT',    null, 1),
    (p_org_id, 'BAR Well 3',             16, 'BAR', 'well',       'ewt',           'bar_pr2_prr_dhp', null, true,  'Well + pumphouse (control room, dosing) + EWT',    null, 1),
    (p_org_id, 'BAR Well 4',             19, 'BAR', 'well',       'ewt',           'bar_pr2_prr_dhp', null, true,  'Well + pumphouse (control room, dosing) + EWT',    null, 1),
    (p_org_id, 'BAR Well 5',             22, 'BAR', 'well',       'ewt',           'bar_pr2_prr_dhp', null, true,  'Well + pumphouse (control room, dosing) + EWT',    null, 1),
    (p_org_id, 'BAR Phase 1',            26, 'BAR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null, 0),
    (p_org_id, 'BAR Phase 2',            27, 'BAR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null, 0),
    (p_org_id, 'BAR Phase 3',            28, 'BAR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null, 0),
    (p_org_id, 'BAR Phase 4',            29, 'BAR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null, 0),

    -- Network A: PRR — Pavia Resort and Residences
    (p_org_id, 'PRR Well 1',             30, 'PRR', 'well',       'ground',        'bar_pr2_prr_dhp', null, true,  'Well + pumphouse + ground tank + water tank',      null, 1),
    (p_org_id, 'PRR Well 2',             34, 'PRR', 'well',       'none',          'bar_pr2_prr_dhp', null, false, 'Inactive deep well',                               null, 1),
    (p_org_id, 'PRR Well 3',             35, 'PRR', 'well',       'none',          'bar_pr2_prr_dhp', null, false, 'Inactive deep well',                               null, 1),
    (p_org_id, 'PRR Well 4',             36, 'PRR', 'well',       'none',          'bar_pr2_prr_dhp', null, false, 'Inactive deep well',                               null, 1),
    (p_org_id, 'PRR Wells 2–4 Pumphouse',37, 'PRR', 'pumphouse',  'none',          'bar_pr2_prr_dhp', null, false, 'Inactive pumphouse serving PRR Wells 2–4',         null, 1),
    (p_org_id, 'PRR Village 1',          38, 'PRR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null, 0),
    (p_org_id, 'PRR Village 2',          39, 'PRR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null, 0),
    (p_org_id, 'PRR Village 3',          40, 'PRR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null, 0),
    (p_org_id, 'PRR Village 4',          41, 'PRR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null, 0),

    -- Network A: PR2 — Pavia Resort and Residences 2
    (p_org_id, 'PR2 Well 5',             50, 'PR2', 'well',       'ewt',           'bar_pr2_prr_dhp', null, true,  'Well + pumphouse + EWT',                           null, 1),
    (p_org_id, 'PR2 Well 6',             53, 'PR2', 'well',       'ewt',           'bar_pr2_prr_dhp', null, true,  'Well + pumphouse + EWT + water tank',              null, 1),
    (p_org_id, 'PR2 Phase 1',            57, 'PR2', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null, 0),
    (p_org_id, 'PR2 Phase 2',            58, 'PR2', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null, 0),
    (p_org_id, 'PR2 Phase 3',            59, 'PR2', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null, 0),

    -- Network A: DHP — Deca Homes Pavia
    (p_org_id, 'DHP Entrance',           60, 'DHP', 'pumphouse',  'ground',        'bar_pr2_prr_dhp', null, true,  'Entrance pumphouse + Ground Tank 1',               null, 1),
    (p_org_id, 'DHP Tank 2',             62, 'DHP', 'tank',       'ground',        'bar_pr2_prr_dhp', null, true,  'Ground tank only',                                 null, 1),
    (p_org_id, 'DHP Court',              63, 'DHP', 'yard',       'ground',        'bar_pr2_prr_dhp', null, true,  'Ground tank + inactive pumphouse (storage)',       null, 1),
    (p_org_id, 'DHP Bulk Meter',         66, 'DHP', 'bulk_meter', 'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null, 0),
    (p_org_id, 'DHP Phase 1',            67, 'DHP', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null, 0),
    (p_org_id, 'DHP Phase 2',            68, 'DHP', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null, 0),

    -- Network B: LEG — Deca Homes Leganes (Standalone, bulk-water supplied)
    (p_org_id, 'LEG Bulk Water Supply',  70, 'LEG', 'bulk_meter', 'none',          'leganes',         null, true,  'Bulk-water supply point',                          null, 0),
    (p_org_id, 'LEG Tank 1',             71, 'LEG', 'tank',       'ewt',           'leganes',         null, true,  'Elevated Water Tank (EWT)',                        null, 1),
    (p_org_id, 'LEG Tank 2',             72, 'LEG', 'tank',       'ewt',           'leganes',         null, true,  'Elevated Water Tank (EWT)',                        null, 1),
    (p_org_id, 'LEG Tank 3',             73, 'LEG', 'tank',       'ewt',           'leganes',         null, true,  'Elevated Water Tank (EWT)',                        null, 1),
    (p_org_id, 'LEG Well 2',             74, 'LEG', 'well',       'none',          'leganes',         null, false, 'Inactive well, nothing attached',                  null, 1),
    (p_org_id, 'LEG Site 1',             75, 'LEG', 'zone',       'none',          'leganes',         null, true,  null,                                               null, 0),
    (p_org_id, 'LEG Site 2',             76, 'LEG', 'zone',       'none',          'leganes',         null, true,  null,                                               null, 0),
    (p_org_id, 'LEG Site 3',             77, 'LEG', 'zone',       'none',          'leganes',         null, true,  null,                                               null, 0),
    (p_org_id, 'LEG Site 4',             78, 'LEG', 'zone',       'none',          'leganes',         null, true,  null,                                               null, 0),
    (p_org_id, 'LEG Site 5',             79, 'LEG', 'zone',       'none',          'leganes',         null, true,  null,                                               null, 0)
  on conflict (organization_id, lower(trim(name))) do nothing;

  -- Pass 2: Child Sub-Assets linked to Parent Facility via parent_id
  with children(child_name, parent_name, sort_order, area_code, site_type, tank_type, is_active, notes, max_active_gensets) as (
    values
      -- Pavia Plant PFD process tanks & basins (Sheet No. 1)
      ('Pavia Plant Floc Tank 1',      'Pavia Plant',      101, null,  'sedimentation', 'sedimentation', true,  'Flocculation tank 1 (raw intake + PAC/Polymer dosing)', 0),
      ('Pavia Plant Floc Tank 2',      'Pavia Plant',      102, null,  'sedimentation', 'sedimentation', true,  'Flocculation tank 2 (raw intake + PAC/Polymer dosing)', 0),
      ('Pavia Plant Floc Tank 3',      'Pavia Plant',      103, null,  'sedimentation', 'sedimentation', true,  'Flocculation tank 3 (raw intake + PAC/Polymer dosing)', 0),
      ('Pavia Plant Clarifier 1',      'Pavia Plant',      104, null,  'sedimentation', 'sedimentation', true,  'Clarifier 1 with bottom desludging valve',               0),
      ('Pavia Plant Clarifier 2',      'Pavia Plant',      105, null,  'sedimentation', 'sedimentation', true,  'Clarifier 2 with bottom desludging valve',               0),
      ('Pavia Plant Settling Tank 1',  'Pavia Plant',      106, null,  'sedimentation', 'sedimentation', true,  'Settling tank 1 upstream of Pre-MMF boosters',          0),
      ('Pavia Plant Settling Tank 2',  'Pavia Plant',      107, null,  'sedimentation', 'sedimentation', true,  'Settling tank 2 upstream of Pre-MMF boosters',          0),
      ('Pavia Plant Product Tank 1',   'Pavia Plant',      108, null,  'tank',          'water_tank',    true,  'Product water storage tank 1 (post-BF1–12)',             1),
      ('Pavia Plant Product Tank 2',   'Pavia Plant',      109, null,  'tank',          'water_tank',    true,  'Product water storage tank 2 (post-BF1–12)',             1),
      ('Pavia Plant Product Tank 3',   'Pavia Plant',      110, null,  'tank',          'water_tank',    true,  'Product water storage tank 3 (post-BF1–12)',             1),
      ('Pavia Plant Product Tank 4',   'Pavia Plant',      111, null,  'tank',          'water_tank',    true,  'Product water storage tank 4 (post-BF1–12)',             1),

      -- Wakeboard Plant child sub-assets
      ('Wakeboard Well 1',      'Wakeboard Plant',  3, null,  'well',          'none',          true,  'Sub-asset well; stock rolls up to Wakeboard Plant', 1),
      ('Wakeboard Well 2',      'Wakeboard Plant',  4, null,  'well',          'none',          true,  'Sub-asset well; stock rolls up to Wakeboard Plant', 1),
      ('Wakeboard Channel',     'Wakeboard Plant',  5, null,  'sedimentation', 'sedimentation', true,  'Sedimentation channel; stock rolls up to Wakeboard Plant', 0),

      -- BAR Well 1-5 Pumphouses & EWTs
      ('BAR Well 1 Pumphouse',  'BAR Well 1',      11, 'BAR', 'pumphouse',     'none',          true,  'Control room & dosing', 1),
      ('BAR Well 1 EWT',        'BAR Well 1',      12, 'BAR', 'tank',          'ewt',           true,  'Elevated Water Tank',     1),
      ('BAR Well 2 Pumphouse',  'BAR Well 2',      14, 'BAR', 'pumphouse',     'none',          true,  'Control room & dosing', 1),
      ('BAR Well 2 EWT',        'BAR Well 2',      15, 'BAR', 'tank',          'ewt',           true,  'Elevated Water Tank',     1),
      ('BAR Well 3 Pumphouse',  'BAR Well 3',      17, 'BAR', 'pumphouse',     'none',          true,  'Control room & dosing', 1),
      ('BAR Well 3 EWT',        'BAR Well 3',      18, 'BAR', 'tank',          'ewt',           true,  'Elevated Water Tank',     1),
      ('BAR Well 4 Pumphouse',  'BAR Well 4',      20, 'BAR', 'pumphouse',     'none',          true,  'Control room & dosing', 1),
      ('BAR Well 4 EWT',        'BAR Well 4',      21, 'BAR', 'tank',          'ewt',           true,  'Elevated Water Tank',     1),
      ('BAR Well 5 Pumphouse',  'BAR Well 5',      23, 'BAR', 'pumphouse',     'none',          true,  'Control room & dosing', 1),
      ('BAR Well 5 EWT',        'BAR Well 5',      24, 'BAR', 'tank',          'ewt',           true,  'Elevated Water Tank',     1),

      -- PRR Well 1 Pumphouse + Ground Tank + Water Tank
      ('PRR Well 1 Pumphouse',  'PRR Well 1',      31, 'PRR', 'pumphouse',     'none',          true,  'Control room & dosing', 1),
      ('PRR Well 1 Ground Tank','PRR Well 1',      32, 'PRR', 'tank',          'ground',        true,  'Ground tank',             1),
      ('PRR Well 1 Water Tank', 'PRR Well 1',      33, 'PRR', 'tank',          'water_tank',    true,  'Water tank',              1),

      -- PR2 Well 5 & Well 6 Pumphouses & Tanks
      ('PR2 Well 5 Pumphouse',  'PR2 Well 5',      51, 'PR2', 'pumphouse',     'none',          true,  'Control room & dosing', 1),
      ('PR2 Well 5 EWT',        'PR2 Well 5',      52, 'PR2', 'tank',          'ewt',           true,  'Elevated Water Tank',     1),
      ('PR2 Well 6 Pumphouse',  'PR2 Well 6',      54, 'PR2', 'pumphouse',     'none',          true,  'Control room & dosing', 1),
      ('PR2 Well 6 EWT',        'PR2 Well 6',      55, 'PR2', 'tank',          'ewt',           true,  'Elevated Water Tank',     1),
      ('PR2 Well 6 Water Tank', 'PR2 Well 6',      56, 'PR2', 'tank',          'water_tank',    true,  'Water tank',              1),

      -- DHP Entrance -> Ground Tank 1 (keeps existing name DHP Tank 1)
      ('DHP Tank 1',            'DHP Entrance',    61, 'DHP', 'tank',          'ground',        true,  'Ground Tank 1 at DHP Entrance', 1),

      -- DHP Court -> Ground Tank + Inactive Pumphouse (Storage)
      ('DHP Court Ground Tank', 'DHP Court',       64, 'DHP', 'tank',          'ground',        true,  'Ground tank',             1),
      ('DHP Court Pumphouse',   'DHP Court',       65, 'DHP', 'pumphouse',     'none',          false, 'Inactive pumphouse (used for storage)', 1)
  )
  insert into pm_locations (
    organization_id, name, sort_order,
    area_code, site_type, tank_type, network_group, inventory_site_name, is_active, notes, parent_id, max_active_gensets
  )
  select
    p_org_id,
    c.child_name,
    c.sort_order,
    c.area_code,
    c.site_type,
    c.tank_type,
    'bar_pr2_prr_dhp',
    null,
    c.is_active,
    c.notes,
    p.id,
    c.max_active_gensets
  from children c
  join pm_locations p
    on p.organization_id = p_org_id
   and lower(trim(p.name)) = lower(trim(c.parent_name))
  on conflict (organization_id, lower(trim(name))) do nothing;
end $$;

revoke all on function seed_bpwi_site_topology(uuid) from public, anon, authenticated;
grant execute on function seed_bpwi_site_topology(uuid) to service_role;

-- 3. Facility-root host resolver for genset assignments & capacity
create or replace function resolve_genset_host_root(p_org_id uuid, p_site_name text)
returns table (
  root_id uuid,
  root_name text,
  root_site_type text,
  max_active_gensets integer,
  matched_is_active boolean,
  matched_site_type text
)
language plpgsql security definer set search_path = public as $$
declare
  v_clean text;
  v_loc pm_locations%rowtype;
  v_root pm_locations%rowtype;
  v_hops integer := 0;
begin
  v_clean := nullif(btrim(coalesce(p_site_name, '')), '');
  if p_org_id is null or v_clean is null then
    return;
  end if;

  select *
    into v_loc
    from pm_locations
   where organization_id = p_org_id
     and lower(btrim(name)) = lower(v_clean)
   limit 1;

  if not found then
    return query select
      null::uuid,
      v_clean,
      'other'::text,
      1::integer,
      true,
      'other'::text;
    return;
  end if;

  v_root := v_loc;
  while v_root.parent_id is not null and v_hops < 10 loop
    select *
      into v_root
      from pm_locations
     where id = v_root.parent_id
       and organization_id = p_org_id
     limit 1;
    exit when not found;
    v_hops := v_hops + 1;
  end loop;

  return query select
    v_root.id,
    v_root.name,
    coalesce(v_root.site_type, 'other'),
    greatest(0, coalesce(v_root.max_active_gensets, 1)),
    coalesce(v_loc.is_active, true),
    coalesce(v_loc.site_type, 'other');
end $$;

revoke all on function resolve_genset_host_root(uuid, text) from public, anon, authenticated;
grant execute on function resolve_genset_host_root(uuid, text) to service_role;

-- 4. Genset state invariants, host-type check & facility-root capacity enforcement
do $$
begin
  -- Repair any impossible legacy state before enforcing the constraint
  update gensets
     set status = 'standby_yard',
         current_location = null,
         updated_at = now()
   where status = 'active'
     and nullif(btrim(coalesce(current_location, '')), '') is null;

  update gensets
     set current_location = null,
         updated_at = now()
   where status <> 'active'
     and current_location is not null;

  alter table gensets drop constraint if exists gensets_status_location_chk;
  alter table gensets
    add constraint gensets_status_location_chk check (
      (status = 'active' and current_location is not null and btrim(current_location) <> '')
      or
      (status <> 'active' and (current_location is null or btrim(current_location) = ''))
    );
end $$;

drop index if exists gensets_org_active_location_uidx;
create index if not exists idx_gensets_org_active_loc
  on gensets (organization_id, lower(btrim(current_location)))
  where status = 'active';

create or replace function validate_genset_assignment() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_host record;
  v_active_count integer := 0;
begin
  new.control_no := btrim(coalesce(new.control_no, ''));
  new.current_location := nullif(btrim(coalesce(new.current_location, '')), '');

  if current_setting('app.merging_pm_location', true) = 'on' then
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

drop trigger if exists trg_validate_genset_assignment on gensets;
create trigger trg_validate_genset_assignment
  before insert or update on gensets
  for each row execute function validate_genset_assignment();

-- 5. Immutable genset_transfers history, status transitions & hard-delete block
alter table genset_transfers
  add column if not exists from_status text,
  add column if not exists to_status text;

do $$
declare
  v_fk_name text;
begin
  for v_fk_name in
    select tc.constraint_name
      from information_schema.table_constraints tc
      join information_schema.key_column_usage kcu
        on kcu.constraint_name = tc.constraint_name
       and kcu.table_schema = tc.table_schema
      join information_schema.constraint_column_usage ccu
        on ccu.constraint_name = tc.constraint_name
       and ccu.table_schema = tc.table_schema
     where tc.table_schema = 'public'
       and tc.table_name = 'genset_transfers'
       and tc.constraint_type = 'FOREIGN KEY'
       and kcu.column_name = 'genset_id'
       and ccu.table_name = 'gensets'
  loop
    execute format('alter table genset_transfers drop constraint %I', v_fk_name);
  end loop;

  alter table genset_transfers
    add constraint genset_transfers_genset_id_fkey
    foreign key (genset_id) references gensets(id) on delete restrict;
end $$;

create or replace function guard_genset_delete_with_history() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from genset_transfers where genset_id = old.id) then
    raise exception 'Cannot delete genset "%" because it has relocation or status history. Set its status to Retired instead.', old.control_no
      using errcode = '22023';
  end if;
  return old;
end $$;

drop trigger if exists trg_guard_genset_delete_with_history on gensets;
create trigger trg_guard_genset_delete_with_history
  before delete on gensets
  for each row execute function guard_genset_delete_with_history();

-- Clients can only read genset_transfers; mutations happen via transfer_genset() or trigger
drop policy if exists "genset_transfers write" on genset_transfers;
revoke insert, update, delete on genset_transfers from public, anon, authenticated;
grant select on genset_transfers to authenticated;

create or replace function log_genset_location_change() returns trigger
language plpgsql security definer set search_path = public as $$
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
      from_status,
      to_status,
      moved_by
    )
    values (
      new.organization_id,
      new.id,
      nullif(btrim(coalesce(old.current_location, '')), ''),
      nullif(btrim(coalesce(new.current_location, '')), ''),
      old.status,
      new.status,
      auth.uid()
    );
  end if;
  return new;
end $$;

drop trigger if exists trg_genset_location_change on gensets;
create trigger trg_genset_location_change
  after update on gensets
  for each row execute function log_genset_location_change();

-- 6. Atomic transfer_genset RPC (status + location + effective timestamp + reason in one txn)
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
  v_matched_name text;
  v_effective_at timestamptz;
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
    select name
      into v_matched_name
      from pm_locations
     where organization_id = v_org
       and lower(btrim(name)) = lower(v_next_location)
     limit 1;
    if v_matched_name is not null then
      v_next_location := v_matched_name;
    end if;
  else
    v_next_location := null;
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

  perform set_config('app.genset_transfer_rpc', 'on', true);

  update gensets
     set status = v_next_status,
         current_location = v_next_location,
         updated_at = now()
   where id = v_cur.id
     and organization_id = v_org
   returning * into v_updated;

  insert into genset_transfers (
    organization_id,
    genset_id,
    from_location,
    to_location,
    from_status,
    to_status,
    reason,
    moved_by,
    moved_at
  )
  values (
    v_org,
    v_cur.id,
    nullif(btrim(coalesce(v_cur.current_location, '')), ''),
    v_updated.current_location,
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

revoke all on function public.transfer_genset(uuid, text, text, timestamptz, text) from public, anon;
grant execute on function public.transfer_genset(uuid, text, text, timestamptz, text) to authenticated;

-- 7. Genset-safe merge_pm_location(p_source_id, p_target_id)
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

  -- Validate genset host compatibility & facility-root capacity before rewriting any rows
  select count(*)
    into v_src_active_gensets
    from gensets g
   where g.organization_id = v_org
     and g.status = 'active'
     and g.current_location is not null
     and lower(btrim(g.current_location)) = lower(btrim(v_src.name));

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
     set site_name = v_tgt.name
   where organization_id = v_org
     and lower(btrim(site_name)) = lower(btrim(v_src.name));
  get diagnostics v_mov_cnt = row_count;

  update daily_activities
     set site_or_well = v_tgt.name
   where organization_id = v_org
     and site_or_well is not null
     and lower(btrim(site_or_well)) = lower(btrim(v_src.name));
  get diagnostics v_act_cnt = row_count;

  update job_orders
     set site_or_well = v_tgt.name
   where organization_id = v_org
     and site_or_well is not null
     and lower(btrim(site_or_well)) = lower(btrim(v_src.name));
  get diagnostics v_jo_cnt = row_count;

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
         updated_at = now()
   where organization_id = v_org
     and current_location is not null
     and lower(btrim(current_location)) = lower(btrim(v_src.name));
  get diagnostics v_gs_cnt = row_count;

  update genset_transfers
     set from_location = v_tgt.name
   where organization_id = v_org
     and from_location is not null
     and lower(btrim(from_location)) = lower(btrim(v_src.name));
  get diagnostics v_tr_from_cnt = row_count;

  update genset_transfers
     set to_location = v_tgt.name
   where organization_id = v_org
     and to_location is not null
     and lower(btrim(to_location)) = lower(btrim(v_src.name));
  get diagnostics v_tr_to_cnt = row_count;

  -- Preserve child hierarchy when consolidating a parent facility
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

revoke all on function public.merge_pm_location(uuid, uuid) from public, anon;
grant execute on function public.merge_pm_location(uuid, uuid) to authenticated;
