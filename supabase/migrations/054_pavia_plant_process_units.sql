-- 054: Pavia Plant Process Flow Diagram (Sheet No. 1) Process Units & Hierarchy
--  1. Update `seed_bpwi_site_topology(p_org_id uuid)` so `Pavia Plant` carries its
--     complete PFD child process tanks/basins via `parent_id`:
--     - Flocculation: `Pavia Plant Floc Tank 1`, `Floc Tank 2`, `Floc Tank 3`
--     - Clarification: `Pavia Plant Clarifier 1`, `Clarifier 2`
--     - Settling: `Pavia Plant Settling Tank 1`, `Settling Tank 2`
--     - Product Storage (post-MMF 1-4 & BF1-12): `Pavia Plant Product Tank 1`..`4`
--  2. Keep all 11 child assets with `area_code = null`, `network_group = 'bar_pr2_prr_dhp'`,
--     and `inventory_site_name = null` so stock/chlorine/dosing/backwash roll up to `Pavia Plant`.
--  3. Idempotently re-seed all existing organizations.

create or replace function seed_bpwi_site_topology(p_org_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_org_id is null then
    return;
  end if;

  -- Pass 1: Top-level Treatment Plants, Network Facilities, and Customer Zones
  insert into pm_locations (
    organization_id, name, sort_order,
    area_code, site_type, tank_type, network_group, inventory_site_name, is_active, notes, parent_id
  ) values
    -- Treatment Plants (area_code = null, not a service area)
    (p_org_id, 'Pavia Plant',             1, null,  'plant',      'none',          'bar_pr2_prr_dhp', null, true,  'Balabag, Pavia, Iloilo · 3 Floc · 2 Clarifiers · 2 Settling · 4 MMF + BF1–12 · 4 Product Tanks', null),
    (p_org_id, 'Wakeboard Plant',         2, null,  'plant',      'none',          'bar_pr2_prr_dhp', null, true,  'Deca Wakeboard, at PRR',                           null),

    -- Network A: BAR — Sta. Barbara Resort and Residences
    (p_org_id, 'BAR Well 1',             10, 'BAR', 'well',       'ewt',           'bar_pr2_prr_dhp', null, true,  'Well + pumphouse (control room, dosing) + EWT',    null),
    (p_org_id, 'BAR Well 2',             13, 'BAR', 'well',       'ewt',           'bar_pr2_prr_dhp', null, true,  'Well + pumphouse (control room, dosing) + EWT',    null),
    (p_org_id, 'BAR Well 3',             16, 'BAR', 'well',       'ewt',           'bar_pr2_prr_dhp', null, true,  'Well + pumphouse (control room, dosing) + EWT',    null),
    (p_org_id, 'BAR Well 4',             19, 'BAR', 'well',       'ewt',           'bar_pr2_prr_dhp', null, true,  'Well + pumphouse (control room, dosing) + EWT',    null),
    (p_org_id, 'BAR Well 5',             22, 'BAR', 'well',       'ewt',           'bar_pr2_prr_dhp', null, true,  'Well + pumphouse (control room, dosing) + EWT',    null),
    (p_org_id, 'BAR Phase 1',            26, 'BAR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),
    (p_org_id, 'BAR Phase 2',            27, 'BAR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),
    (p_org_id, 'BAR Phase 3',            28, 'BAR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),
    (p_org_id, 'BAR Phase 4',            29, 'BAR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),

    -- Network A: PRR — Pavia Resort and Residences
    (p_org_id, 'PRR Well 1',             30, 'PRR', 'well',       'ground',        'bar_pr2_prr_dhp', null, true,  'Well + pumphouse + ground tank + water tank',      null),
    (p_org_id, 'PRR Well 2',             34, 'PRR', 'well',       'none',          'bar_pr2_prr_dhp', null, false, 'Inactive deep well',                               null),
    (p_org_id, 'PRR Well 3',             35, 'PRR', 'well',       'none',          'bar_pr2_prr_dhp', null, false, 'Inactive deep well',                               null),
    (p_org_id, 'PRR Well 4',             36, 'PRR', 'well',       'none',          'bar_pr2_prr_dhp', null, false, 'Inactive deep well',                               null),
    (p_org_id, 'PRR Wells 2–4 Pumphouse',37, 'PRR', 'pumphouse',  'none',          'bar_pr2_prr_dhp', null, false, 'Inactive pumphouse serving PRR Wells 2–4',         null),
    (p_org_id, 'PRR Village 1',          38, 'PRR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),
    (p_org_id, 'PRR Village 2',          39, 'PRR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),
    (p_org_id, 'PRR Village 3',          40, 'PRR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),
    (p_org_id, 'PRR Village 4',          41, 'PRR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),

    -- Network A: PR2 — Pavia Resort and Residences 2
    (p_org_id, 'PR2 Well 5',             50, 'PR2', 'well',       'ewt',           'bar_pr2_prr_dhp', null, true,  'Well + pumphouse + EWT',                           null),
    (p_org_id, 'PR2 Well 6',             53, 'PR2', 'well',       'ewt',           'bar_pr2_prr_dhp', null, true,  'Well + pumphouse + EWT + water tank',              null),
    (p_org_id, 'PR2 Phase 1',            57, 'PR2', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),
    (p_org_id, 'PR2 Phase 2',            58, 'PR2', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),
    (p_org_id, 'PR2 Phase 3',            59, 'PR2', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),

    -- Network A: DHP — Deca Homes Pavia
    (p_org_id, 'DHP Entrance',           60, 'DHP', 'pumphouse',  'ground',        'bar_pr2_prr_dhp', null, true,  'Entrance pumphouse + Ground Tank 1',               null),
    (p_org_id, 'DHP Tank 2',             62, 'DHP', 'tank',       'ground',        'bar_pr2_prr_dhp', null, true,  'Ground tank only',                                 null),
    (p_org_id, 'DHP Court',              63, 'DHP', 'yard',       'ground',        'bar_pr2_prr_dhp', null, true,  'Ground tank + inactive pumphouse (storage)',       null),
    (p_org_id, 'DHP Bulk Meter',         66, 'DHP', 'bulk_meter', 'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),
    (p_org_id, 'DHP Phase 1',            67, 'DHP', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),
    (p_org_id, 'DHP Phase 2',            68, 'DHP', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),

    -- Network B: LEG — Deca Homes Leganes (Standalone, bulk-water supplied)
    (p_org_id, 'LEG Bulk Water Supply',  70, 'LEG', 'bulk_meter', 'none',          'leganes',         null, true,  'Bulk-water supply point',                          null),
    (p_org_id, 'LEG Tank 1',             71, 'LEG', 'tank',       'ewt',           'leganes',         null, true,  'Elevated Water Tank (EWT)',                        null),
    (p_org_id, 'LEG Tank 2',             72, 'LEG', 'tank',       'ewt',           'leganes',         null, true,  'Elevated Water Tank (EWT)',                        null),
    (p_org_id, 'LEG Tank 3',             73, 'LEG', 'tank',       'ewt',           'leganes',         null, true,  'Elevated Water Tank (EWT)',                        null),
    (p_org_id, 'LEG Well 2',             74, 'LEG', 'well',       'none',          'leganes',         null, false, 'Inactive well, nothing attached',                  null),
    (p_org_id, 'LEG Site 1',             75, 'LEG', 'zone',       'none',          'leganes',         null, true,  null,                                               null),
    (p_org_id, 'LEG Site 2',             76, 'LEG', 'zone',       'none',          'leganes',         null, true,  null,                                               null),
    (p_org_id, 'LEG Site 3',             77, 'LEG', 'zone',       'none',          'leganes',         null, true,  null,                                               null),
    (p_org_id, 'LEG Site 4',             78, 'LEG', 'zone',       'none',          'leganes',         null, true,  null,                                               null),
    (p_org_id, 'LEG Site 5',             79, 'LEG', 'zone',       'none',          'leganes',         null, true,  null,                                               null)
  on conflict (organization_id, lower(trim(name))) do update
    set sort_order = excluded.sort_order,
        area_code = excluded.area_code,
        site_type = excluded.site_type,
        tank_type = excluded.tank_type,
        network_group = excluded.network_group,
        inventory_site_name = excluded.inventory_site_name,
        is_active = excluded.is_active,
        notes = excluded.notes,
        parent_id = excluded.parent_id;

  -- Pass 2: Child Sub-Assets linked to Parent Facility via parent_id (stock rolls up to parent)
  with children(child_name, parent_name, sort_order, area_code, site_type, tank_type, is_active, notes) as (
    values
      -- Pavia Plant PFD process tanks & basins (Sheet No. 1)
      ('Pavia Plant Floc Tank 1',      'Pavia Plant',      101, null,  'sedimentation', 'sedimentation', true,  'Flocculation tank 1 (raw intake + PAC/Polymer dosing)'),
      ('Pavia Plant Floc Tank 2',      'Pavia Plant',      102, null,  'sedimentation', 'sedimentation', true,  'Flocculation tank 2 (raw intake + PAC/Polymer dosing)'),
      ('Pavia Plant Floc Tank 3',      'Pavia Plant',      103, null,  'sedimentation', 'sedimentation', true,  'Flocculation tank 3 (raw intake + PAC/Polymer dosing)'),
      ('Pavia Plant Clarifier 1',      'Pavia Plant',      104, null,  'sedimentation', 'sedimentation', true,  'Clarifier 1 with bottom desludging valve'),
      ('Pavia Plant Clarifier 2',      'Pavia Plant',      105, null,  'sedimentation', 'sedimentation', true,  'Clarifier 2 with bottom desludging valve'),
      ('Pavia Plant Settling Tank 1',  'Pavia Plant',      106, null,  'sedimentation', 'sedimentation', true,  'Settling tank 1 upstream of Pre-MMF boosters'),
      ('Pavia Plant Settling Tank 2',  'Pavia Plant',      107, null,  'sedimentation', 'sedimentation', true,  'Settling tank 2 upstream of Pre-MMF boosters'),
      ('Pavia Plant Product Tank 1',   'Pavia Plant',      108, null,  'tank',          'water_tank',    true,  'Product water storage tank 1 (post-BF1–12)'),
      ('Pavia Plant Product Tank 2',   'Pavia Plant',      109, null,  'tank',          'water_tank',    true,  'Product water storage tank 2 (post-BF1–12)'),
      ('Pavia Plant Product Tank 3',   'Pavia Plant',      110, null,  'tank',          'water_tank',    true,  'Product water storage tank 3 (post-BF1–12)'),
      ('Pavia Plant Product Tank 4',   'Pavia Plant',      111, null,  'tank',          'water_tank',    true,  'Product water storage tank 4 (post-BF1–12)'),

      -- Wakeboard Plant child sub-assets
      ('Wakeboard Well 1',      'Wakeboard Plant',  3, null,  'well',          'none',          true,  'Sub-asset well; stock rolls up to Wakeboard Plant'),
      ('Wakeboard Well 2',      'Wakeboard Plant',  4, null,  'well',          'none',          true,  'Sub-asset well; stock rolls up to Wakeboard Plant'),
      ('Wakeboard Channel',     'Wakeboard Plant',  5, null,  'sedimentation', 'sedimentation', true,  'Sedimentation channel; stock rolls up to Wakeboard Plant'),

      -- BAR Well 1-5 Pumphouses & EWTs
      ('BAR Well 1 Pumphouse',  'BAR Well 1',      11, 'BAR', 'pumphouse',     'none',          true,  'Control room & dosing'),
      ('BAR Well 1 EWT',        'BAR Well 1',      12, 'BAR', 'tank',          'ewt',           true,  'Elevated Water Tank'),
      ('BAR Well 2 Pumphouse',  'BAR Well 2',      14, 'BAR', 'pumphouse',     'none',          true,  'Control room & dosing'),
      ('BAR Well 2 EWT',        'BAR Well 2',      15, 'BAR', 'tank',          'ewt',           true,  'Elevated Water Tank'),
      ('BAR Well 3 Pumphouse',  'BAR Well 3',      17, 'BAR', 'pumphouse',     'none',          true,  'Control room & dosing'),
      ('BAR Well 3 EWT',        'BAR Well 3',      18, 'BAR', 'tank',          'ewt',           true,  'Elevated Water Tank'),
      ('BAR Well 4 Pumphouse',  'BAR Well 4',      20, 'BAR', 'pumphouse',     'none',          true,  'Control room & dosing'),
      ('BAR Well 4 EWT',        'BAR Well 4',      21, 'BAR', 'tank',          'ewt',           true,  'Elevated Water Tank'),
      ('BAR Well 5 Pumphouse',  'BAR Well 5',      23, 'BAR', 'pumphouse',     'none',          true,  'Control room & dosing'),
      ('BAR Well 5 EWT',        'BAR Well 5',      24, 'BAR', 'tank',          'ewt',           true,  'Elevated Water Tank'),

      -- PRR Well 1 Pumphouse + Ground Tank + Water Tank
      ('PRR Well 1 Pumphouse',  'PRR Well 1',      31, 'PRR', 'pumphouse',     'none',          true,  'Control room & dosing'),
      ('PRR Well 1 Ground Tank','PRR Well 1',      32, 'PRR', 'tank',          'ground',        true,  'Ground tank'),
      ('PRR Well 1 Water Tank', 'PRR Well 1',      33, 'PRR', 'tank',          'water_tank',    true,  'Water tank'),

      -- PR2 Well 5 & Well 6 Pumphouses & Tanks
      ('PR2 Well 5 Pumphouse',  'PR2 Well 5',      51, 'PR2', 'pumphouse',     'none',          true,  'Control room & dosing'),
      ('PR2 Well 5 EWT',        'PR2 Well 5',      52, 'PR2', 'tank',          'ewt',           true,  'Elevated Water Tank'),
      ('PR2 Well 6 Pumphouse',  'PR2 Well 6',      54, 'PR2', 'pumphouse',     'none',          true,  'Control room & dosing'),
      ('PR2 Well 6 EWT',        'PR2 Well 6',      55, 'PR2', 'tank',          'ewt',           true,  'Elevated Water Tank'),
      ('PR2 Well 6 Water Tank', 'PR2 Well 6',      56, 'PR2', 'tank',          'water_tank',    true,  'Water tank'),

      -- DHP Entrance -> Ground Tank 1 (keeps existing name DHP Tank 1)
      ('DHP Tank 1',            'DHP Entrance',    61, 'DHP', 'tank',          'ground',        true,  'Ground Tank 1 at DHP Entrance'),

      -- DHP Court -> Ground Tank + Inactive Pumphouse (Storage)
      ('DHP Court Ground Tank', 'DHP Court',       64, 'DHP', 'tank',          'ground',        true,  'Ground tank'),
      ('DHP Court Pumphouse',   'DHP Court',       65, 'DHP', 'pumphouse',     'none',          false, 'Inactive pumphouse (used for storage)')
  )
  insert into pm_locations (
    organization_id, name, sort_order,
    area_code, site_type, tank_type, network_group, inventory_site_name, is_active, notes, parent_id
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
    p.id
  from children c
  join pm_locations p
    on p.organization_id = p_org_id
   and lower(trim(p.name)) = lower(trim(c.parent_name))
  on conflict (organization_id, lower(trim(name))) do update
    set sort_order = excluded.sort_order,
        area_code = excluded.area_code,
        site_type = excluded.site_type,
        tank_type = excluded.tank_type,
        network_group = excluded.network_group,
        inventory_site_name = excluded.inventory_site_name,
        is_active = excluded.is_active,
        notes = excluded.notes,
        parent_id = excluded.parent_id;
end $$;

revoke all on function seed_bpwi_site_topology(uuid) from public, anon, authenticated;
grant execute on function seed_bpwi_site_topology(uuid) to service_role;

do $$
declare
  v_org record;
begin
  for v_org in select id from organizations loop
    perform seed_bpwi_site_topology(v_org.id);
  end loop;
end $$;
