-- 060: Washed Bag Filter Ready Stock & Washing Restock Wiring
--  1. Seed 4 Washed / Ready-Stock Bag Filter SKUs (`BAG_FILTER_{5,50,100,150}UM_WASHED`, unit_cost = 0)
--     in `seed_default_consumables(uuid)` + `consumable_pack_sizes`, and backfill existing organizations.
--  2. Extend `sync_consumable_bag_filter(daily_activities)` so:
--     - `newCount`            -> `activity_usage`    (-qty) on `BAG_FILTER_<M>UM`
--     - `washedCount`         -> `activity_usage`    (-qty) on `BAG_FILTER_<M>UM_WASHED`
--     - `washedReturnedCount` -> `activity_delivery` (+qty) on `BAG_FILTER_<M>UM_WASHED`
--     Supports washing-only logs (`newCount: 0, washedCount: 0, washedReturnedCount > 0`) as well as
--     combined replacement + washing logs.
--  3. Extend `sync_consumable_stock_transfer(daily_activities)` to allow `CHLORINE_REAGENT` and
--     `BAG_FILTER_{5,50,100,150}UM_WASHED` transfers between sites.

-- 1. Seed washed bag filter SKUs & pack sizes ----------------------------------------------------
create or replace function seed_default_consumables(p_org_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_org_id is null then
    return;
  end if;

  insert into consumable_items (organization_id, code, name, category, unit, low_stock_threshold, sort_order)
  values
    (p_org_id, 'CHLORINE_GRAN', 'Chlorine — Calcium Hypochlorite 70% (Granules)', 'chlorine', 'kg', 25, 10),
    (p_org_id, 'CHLORINE_LIQ', 'Chlorine — Sodium Hypochlorite 12.5% (Liquid)', 'chlorine', 'L', 20, 20),
    (p_org_id, 'CHLORINE_REAGENT', 'Chlorine DPD Reagent (Residual Checking)', 'chlorine', 'pcs', 50, 22),
    (p_org_id, 'PAC', 'Poly Aluminum Chloride (PAC)', 'chemical', 'kg', 50, 25),
    (p_org_id, 'POLYMER_CATIONIC', 'Polymer (Cationic)', 'chemical', 'kg', 25, 26),
    (p_org_id, 'GASOLINE', 'Gasoline', 'fuel', 'L', 20, 30),
    (p_org_id, 'DIESEL', 'Diesel', 'fuel', 'L', 40, 40),
    (p_org_id, 'BAG_FILTER_5UM', 'Bag Filter — 5 Microns', 'supplies', 'pcs', 12, 50),
    (p_org_id, 'BAG_FILTER_50UM', 'Bag Filter — 50 Microns', 'supplies', 'pcs', 6, 51),
    (p_org_id, 'BAG_FILTER_100UM', 'Bag Filter — 100 Microns', 'supplies', 'pcs', 6, 52),
    (p_org_id, 'BAG_FILTER_150UM', 'Bag Filter — 150 Microns', 'supplies', 'pcs', 6, 53),
    (p_org_id, 'BAG_FILTER_5UM_WASHED', 'Bag Filter — 5 Microns (Washed)', 'supplies', 'pcs', 6, 54),
    (p_org_id, 'BAG_FILTER_50UM_WASHED', 'Bag Filter — 50 Microns (Washed)', 'supplies', 'pcs', 0, 55),
    (p_org_id, 'BAG_FILTER_100UM_WASHED', 'Bag Filter — 100 Microns (Washed)', 'supplies', 'pcs', 0, 56),
    (p_org_id, 'BAG_FILTER_150UM_WASHED', 'Bag Filter — 150 Microns (Washed)', 'supplies', 'pcs', 0, 57)
  on conflict do nothing;
end $$;

revoke all on function seed_default_consumables(uuid) from public, anon, authenticated;
grant execute on function seed_default_consumables(uuid) to service_role;

insert into consumable_pack_sizes (item_code, pack_unit, label, factor) values
  ('BAG_FILTER_5UM_WASHED', 'pcs', 'Pieces (pcs)', 1),
  ('BAG_FILTER_50UM_WASHED', 'pcs', 'Pieces (pcs)', 1),
  ('BAG_FILTER_100UM_WASHED', 'pcs', 'Pieces (pcs)', 1),
  ('BAG_FILTER_150UM_WASHED', 'pcs', 'Pieces (pcs)', 1)
on conflict (item_code, pack_unit) do update
  set label = excluded.label,
      factor = excluded.factor;

do $$
declare
  v_org record;
begin
  for v_org in select id from organizations loop
    perform seed_default_consumables(v_org.id);
  end loop;
end $$;

-- 2. Wire New, Washed-Installed, and Washed-Restocked movements in `sync_consumable_bag_filter` ----
create or replace function sync_consumable_bag_filter(p_act daily_activities) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_site text;
  v_date date;
  v_micron text;
  v_code text;
  v_washed_code text;
  v_new_raw text;
  v_washed_raw text;
  v_washed_returned_raw text;
  v_new_count integer;
  v_washed_count integer;
  v_washed_returned_count integer;
  v_item_id uuid;
  v_washed_item_id uuid;
begin
  v_date := coalesce(p_act.activity_date, current_date);
  v_site := resolve_inventory_site_name(p_act.organization_id, p_act.site_or_well);
  if v_site is null then
    raise exception 'Bag Filter Replacement / Washing requires a site or well'
      using errcode = '22023';
  end if;

  v_micron := regexp_replace(btrim(coalesce(p_act.details->>'micronRating', '')), '[^0-9]', '', 'g');
  v_code := case v_micron
    when '5' then 'BAG_FILTER_5UM'
    when '50' then 'BAG_FILTER_50UM'
    when '100' then 'BAG_FILTER_100UM'
    when '150' then 'BAG_FILTER_150UM'
    else null
  end;
  if v_code is null then
    raise exception 'Unrecognized bag filter micronRating "%": expected 5, 50, 100, or 150',
      coalesce(p_act.details->>'micronRating', '')
      using errcode = '22023';
  end if;
  v_washed_code := v_code || '_WASHED';

  v_new_raw := btrim(coalesce(p_act.details->>'newCount', ''));
  if v_new_raw = '' then
    v_new_count := 0;
  elsif v_new_raw ~ '^[0-9]+$' then
    v_new_count := v_new_raw::integer;
  else
    raise exception 'Invalid bag filter newCount "%": expected non-negative whole number',
      v_new_raw
      using errcode = '22023';
  end if;

  v_washed_raw := btrim(coalesce(p_act.details->>'washedCount', ''));
  if v_washed_raw = '' then
    v_washed_count := 0;
  elsif v_washed_raw ~ '^[0-9]+$' then
    v_washed_count := v_washed_raw::integer;
  else
    raise exception 'Invalid bag filter washedCount "%": expected non-negative whole number',
      v_washed_raw
      using errcode = '22023';
  end if;

  v_washed_returned_raw := btrim(coalesce(p_act.details->>'washedReturnedCount', ''));
  if v_washed_returned_raw = '' then
    v_washed_returned_count := 0;
  elsif v_washed_returned_raw ~ '^[0-9]+$' then
    v_washed_returned_count := v_washed_returned_raw::integer;
  else
    raise exception 'Invalid bag filter washedReturnedCount "%": expected non-negative whole number',
      v_washed_returned_raw
      using errcode = '22023';
  end if;

  if (v_new_count + v_washed_count + v_washed_returned_count) <= 0 then
    raise exception 'Bag Filter Replacement / Washing requires at least 1 new, washed-installed, or washed-restocked bag filter'
      using errcode = '22023';
  end if;

  if v_new_count > 0 then
    select id into v_item_id
      from consumable_items
      where organization_id = p_act.organization_id and code = v_code
      limit 1;
    if v_item_id is not null then
      insert into consumable_movements (
        organization_id, item_id, site_name, movement_type, quantity_delta,
        movement_date, activity_id, notes, created_by
      ) values (
        p_act.organization_id, v_item_id, v_site, 'activity_usage', -(v_new_count::numeric),
        v_date, p_act.id,
        format(
          'Auto from Bag Filter Replacement (%s um, New: %s, Washed Installed: %s, Washed Restocked: %s)',
          v_micron, v_new_count, v_washed_count, v_washed_returned_count
        ),
        p_act.logged_by
      );
    end if;
  end if;

  if v_washed_count > 0 or v_washed_returned_count > 0 then
    select id into v_washed_item_id
      from consumable_items
      where organization_id = p_act.organization_id and code = v_washed_code
      limit 1;
  end if;

  if v_washed_count > 0 and v_washed_item_id is not null then
    insert into consumable_movements (
      organization_id, item_id, site_name, movement_type, quantity_delta,
      movement_date, activity_id, notes, created_by
    ) values (
      p_act.organization_id, v_washed_item_id, v_site, 'activity_usage', -(v_washed_count::numeric),
      v_date, p_act.id,
      format('Auto from Bag Filter Replacement (%s um, Washed Installed: %s)', v_micron, v_washed_count),
      p_act.logged_by
    );
  end if;

  if v_washed_returned_count > 0 and v_washed_item_id is not null then
    insert into consumable_movements (
      organization_id, item_id, site_name, movement_type, quantity_delta,
      movement_date, activity_id, notes, created_by
    ) values (
      p_act.organization_id, v_washed_item_id, v_site, 'activity_delivery', (v_washed_returned_count::numeric),
      v_date, p_act.id,
      format('Auto from Bag Filter Washing (%s um, +%s washed & restocked)', v_micron, v_washed_returned_count),
      p_act.logged_by
    );
  end if;
end $$;

revoke all on function sync_consumable_bag_filter(daily_activities) from public, anon, authenticated;
grant execute on function sync_consumable_bag_filter(daily_activities) to service_role;

-- 3. Allow transfers of washed bag filter SKUs & chlorine DPD reagent ----------------------------
create or replace function sync_consumable_stock_transfer(p_act daily_activities) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_site text;
  v_dest text;
  v_canonical_src text;
  v_canonical_dest text;
  v_has_locations boolean;
  v_date date;
  v_group_id uuid;
  v_receipt text;
  v_vehicle text;
  v_driver text;
  v_line jsonb;
  v_code text;
  v_raw_qty numeric;
  v_pack_unit text;
  v_pack_factor numeric;
  v_qty numeric;
  v_item_id uuid;
  v_item_unit text;
  v_available numeric;
  v_inserted_lines integer := 0;
begin
  v_date := coalesce(p_act.activity_date, current_date);
  v_site := nullif(btrim(coalesce(p_act.site_or_well, p_act.details->>'sourceSite', '')), '');
  v_dest := nullif(btrim(coalesce(p_act.details->>'destinationSite', '')), '');
  if v_site is null or v_dest is null then
    raise exception 'Stock Transfer requires both a Source Site and a Destination Site'
      using errcode = '22023';
  end if;

  select exists(
    select 1 from pm_locations where organization_id = p_act.organization_id
  ) into v_has_locations;

  if v_has_locations then
    select l.name into v_canonical_src
      from pm_locations l
      where l.organization_id = p_act.organization_id
        and lower(regexp_replace(btrim(l.name), '\s+', ' ', 'g')) = lower(regexp_replace(v_site, '\s+', ' ', 'g'))
      limit 1;
    if v_canonical_src is null then
      raise exception 'Unknown transfer source site "%": select an existing saved location', v_site
        using errcode = '22023';
    end if;

    select l.name into v_canonical_dest
      from pm_locations l
      where l.organization_id = p_act.organization_id
        and lower(regexp_replace(btrim(l.name), '\s+', ' ', 'g')) = lower(regexp_replace(v_dest, '\s+', ' ', 'g'))
      limit 1;
    if v_canonical_dest is null then
      raise exception 'Unknown transfer destination site "%": select an existing saved location', v_dest
        using errcode = '22023';
    end if;

    v_site := v_canonical_src;
    v_dest := v_canonical_dest;
  end if;

  if lower(regexp_replace(v_site, '\s+', ' ', 'g')) = lower(regexp_replace(v_dest, '\s+', ' ', 'g')) then
    raise exception 'Stock Transfer source site ("%") and destination site ("%") must be different',
      v_site, v_dest
      using errcode = '22023';
  end if;

  v_group_id := gen_random_uuid();
  v_receipt := nullif(btrim(coalesce(p_act.details->>'referenceNo', '')), '');
  v_vehicle := nullif(btrim(coalesce(p_act.details->>'vehicleOrPlate', '')), '');
  v_driver := nullif(btrim(coalesce(p_act.details->>'driverOrCourier', '')), '');

  if jsonb_typeof(p_act.details->'items') = 'array' then
    for v_line in select * from jsonb_array_elements(p_act.details->'items') loop
      v_code := upper(btrim(coalesce(v_line->>'itemCode', '')));
      if v_code not in (
        'CHLORINE_GRAN',
        'CHLORINE_LIQ',
        'CHLORINE_REAGENT',
        'PAC',
        'POLYMER_CATIONIC',
        'BAG_FILTER_5UM',
        'BAG_FILTER_50UM',
        'BAG_FILTER_100UM',
        'BAG_FILTER_150UM',
        'BAG_FILTER_5UM_WASHED',
        'BAG_FILTER_50UM_WASHED',
        'BAG_FILTER_100UM_WASHED',
        'BAG_FILTER_150UM_WASHED'
      ) then
        raise exception 'Unsupported consumable code "%" for stock transfer', v_code
          using errcode = '22023';
      end if;

      -- Server computes base quantity strictly from `quantity` + `consumable_pack_sizes.factor`
      -- (client-supplied `baseQty` is intentionally ignored).
      v_raw_qty := parse_positive_consumable_qty(v_line->>'quantity');
      if v_raw_qty is null then
        continue;
      end if;

      v_pack_unit := nullif(btrim(coalesce(v_line->>'packUnit', '')), '');
      if v_pack_unit is null then
        v_pack_unit := case
          when v_code = 'CHLORINE_LIQ' then 'L'
          when v_code like 'BAG_FILTER_%' or v_code = 'CHLORINE_REAGENT' then 'pcs'
          else 'kg'
        end;
      end if;

      select factor into v_pack_factor
        from consumable_pack_sizes
        where item_code = v_code and pack_unit = v_pack_unit
        limit 1;
      if v_pack_factor is null then
        raise exception 'Unsupported pack unit "%" for consumable "%"', v_pack_unit, v_code
          using errcode = '22023';
      end if;

      v_qty := round(v_raw_qty * v_pack_factor, 3);
      if v_qty <= 0 then
        continue;
      end if;

      select id, unit into v_item_id, v_item_unit
        from consumable_items
        where organization_id = p_act.organization_id and code = v_code
        limit 1;
      if v_item_id is null then
        continue;
      end if;

      select coalesce(sum(cm.quantity_delta), 0) into v_available
        from consumable_movements cm
        where cm.organization_id = p_act.organization_id
          and cm.item_id = v_item_id
          and lower(regexp_replace(btrim(cm.site_name), '\s+', ' ', 'g')) = lower(regexp_replace(v_site, '\s+', ' ', 'g'));

      if v_available < v_qty then
        raise exception 'Insufficient stock at "%": available % %, cannot transfer % %',
          v_site, v_available, coalesce(v_item_unit, ''), v_qty, coalesce(v_item_unit, '')
          using errcode = '22023';
      end if;

      insert into consumable_movements (
        organization_id, item_id, site_name, movement_type, quantity_delta,
        movement_date, activity_id, transfer_group_id, reference_no, notes, created_by
      ) values
        (
          p_act.organization_id,
          v_item_id,
          v_site,
          'transfer_out',
          -v_qty,
          v_date,
          p_act.id,
          v_group_id,
          v_receipt,
          concat_ws(' · ', 'Auto from Stock Transfer to ' || v_dest, v_vehicle, v_driver),
          p_act.logged_by
        ),
        (
          p_act.organization_id,
          v_item_id,
          v_dest,
          'transfer_in',
          v_qty,
          v_date,
          p_act.id,
          v_group_id,
          v_receipt,
          concat_ws(' · ', 'Auto from Stock Transfer from ' || v_site, v_vehicle, v_driver),
          p_act.logged_by
        );

      v_inserted_lines := v_inserted_lines + 1;
    end loop;
  end if;

  if v_inserted_lines = 0 then
    raise exception 'Stock Transfer requires at least one valid item with a positive quantity'
      using errcode = '22023';
  end if;
end $$;

revoke all on function sync_consumable_stock_transfer(daily_activities) from public, anon, authenticated;
grant execute on function sync_consumable_stock_transfer(daily_activities) to service_role;
