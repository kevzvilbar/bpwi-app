-- 049: Data Integrity, Transfer Validation, Flagged Revisions & 14-Day Backdate Limit
--  1. Protect operator history: change schedule_assignments, standby_assignments, leave_records,
--     and change_request_items operator_id foreign keys from ON DELETE CASCADE to ON DELETE RESTRICT.
--  2. Add `consumable_pack_sizes` lookup table and split `sync_consumable_inventory_from_activity()`
--     into modular per-activity helper functions:
--       - `sync_consumable_chlorine_refill(daily_activities)`
--       - `sync_consumable_chemical_dosing(daily_activities)`
--       - `sync_consumable_bag_filter(daily_activities)`
--       - `sync_consumable_stock_transfer(daily_activities)` (validates canonical `pm_locations` sites,
--         computes quantities strictly on the server via `consumable_pack_sizes`, and blocks negative overdrafts)
--       - `sync_consumable_fuel_activity(daily_activities)`
--  3. Add `daily_activity_revisions` + `revision_count`/`resubmitted_at` on `daily_activities`,
--     capture snapshots whenever a `flagged` log is edited/resubmitted, and enforce a 14-day backdate
--     limit (and no future dates) on real activity INSERTs by non-admins.

-- 1. Operator History Foreign Key Protection (ON DELETE RESTRICT) -------------------------------
grant select, insert, update, delete on operators to authenticated;

do $$
declare
  v_table text;
  v_con text;
begin
  foreach v_table in array array[
    'schedule_assignments',
    'standby_assignments',
    'leave_records',
    'change_request_items'
  ] loop
    for v_con in
      select c.conname
      from pg_constraint c
      join pg_class rel on rel.oid = c.conrelid
      join pg_namespace n on n.oid = rel.relnamespace
      join pg_attribute att on att.attrelid = rel.oid and att.attnum = any(c.conkey)
      where n.nspname = 'public'
        and rel.relname = v_table
        and c.contype = 'f'
        and att.attname = 'operator_id'
    loop
      execute format('alter table public.%I drop constraint if exists %I', v_table, v_con);
    end loop;

    execute format(
      'alter table public.%I add constraint %I foreign key (operator_id) references public.operators(id) on delete restrict',
      v_table,
      v_table || '_operator_id_fkey'
    );
  end loop;
end $$;

-- 2. Consumable Pack Sizes Table & Modular Stock Sync Helpers -----------------------------------
create table if not exists consumable_pack_sizes (
  id uuid primary key default gen_random_uuid(),
  item_code text not null,
  pack_unit text not null,
  label text not null,
  factor numeric(12, 4) not null check (factor > 0),
  created_at timestamptz not null default now(),
  unique (item_code, pack_unit)
);

alter table consumable_pack_sizes enable row level security;
grant select, insert, update, delete on consumable_pack_sizes to authenticated;

drop policy if exists "consumable_pack_sizes read" on consumable_pack_sizes;
create policy "consumable_pack_sizes read" on consumable_pack_sizes
  for select using (auth.uid() is not null);

drop policy if exists "consumable_pack_sizes admin write" on consumable_pack_sizes;
create policy "consumable_pack_sizes admin write" on consumable_pack_sizes
  for all
  using (current_role_name() = 'admin')
  with check (current_role_name() = 'admin');

insert into consumable_pack_sizes (item_code, pack_unit, label, factor) values
  ('CHLORINE_GRAN', 'kg', 'Kilograms (kg)', 1),
  ('CHLORINE_GRAN', 'drum_45kg', 'Drums (45 kg)', 45),
  ('CHLORINE_GRAN', 'drum_50kg', 'Drums (50 kg)', 50),
  ('CHLORINE_GRAN', 'pail_25kg', 'Pails (25 kg)', 25),
  ('CHLORINE_LIQ', 'L', 'Liters (L)', 1),
  ('CHLORINE_LIQ', 'carboy_20l', 'Carboys (20 L)', 20),
  ('CHLORINE_LIQ', 'drum_200l', 'Drums (200 L)', 200),
  ('PAC', 'kg', 'Kilograms (kg)', 1),
  ('PAC', 'sack_25kg', 'Sacks / Bags (25 kg)', 25),
  ('POLYMER_CATIONIC', 'kg', 'Kilograms (kg)', 1),
  ('POLYMER_CATIONIC', 'sack_25kg', 'Sacks / Bags (25 kg)', 25),
  ('BAG_FILTER_5UM', 'pcs', 'Pieces (pcs)', 1),
  ('BAG_FILTER_50UM', 'pcs', 'Pieces (pcs)', 1),
  ('BAG_FILTER_100UM', 'pcs', 'Pieces (pcs)', 1),
  ('BAG_FILTER_150UM', 'pcs', 'Pieces (pcs)', 1)
on conflict (item_code, pack_unit) do update
  set label = excluded.label,
      factor = excluded.factor;

create or replace function sync_consumable_chlorine_refill(p_act daily_activities) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_site text;
  v_date date;
  v_qty numeric;
  v_chem text;
  v_unit text;
  v_code text;
  v_item_id uuid;
begin
  v_date := coalesce(p_act.activity_date, current_date);
  v_site := nullif(btrim(coalesce(p_act.site_or_well, '')), '');
  if v_site is null then
    return;
  end if;

  v_qty := parse_positive_consumable_qty(p_act.details->>'amountAdded');
  if v_qty is null then
    return;
  end if;

  v_chem := lower(btrim(coalesce(p_act.details->>'chemicalType', '')));
  v_unit := lower(btrim(coalesce(p_act.details->>'amountUnit', '')));
  if v_chem ~ '(sodium|liquid|12\.5)' then
    if v_unit not in ('l', 'liter', 'liters', 'litre', 'litres') then
      raise exception 'Liquid chlorine (%) requires unit L, got "%"',
        coalesce(p_act.details->>'chemicalType', ''), coalesce(p_act.details->>'amountUnit', '')
        using errcode = '22023';
    end if;
    v_code := 'CHLORINE_LIQ';
  elsif v_chem ~ '(calcium|granul|powder|70%|tablet)' then
    if v_unit <> 'kg' then
      raise exception 'Granular chlorine (%) requires unit kg, got "%"',
        coalesce(p_act.details->>'chemicalType', ''), coalesce(p_act.details->>'amountUnit', '')
        using errcode = '22023';
    end if;
    v_code := 'CHLORINE_GRAN';
  else
    raise exception 'Unrecognized or missing chlorine chemicalType "%" (unit "%"): select Liquid (L) or Granules (kg)',
      coalesce(p_act.details->>'chemicalType', ''), coalesce(p_act.details->>'amountUnit', '')
      using errcode = '22023';
  end if;

  select id into v_item_id
    from consumable_items
    where organization_id = p_act.organization_id and code = v_code
    limit 1;
  if v_item_id is not null then
    insert into consumable_movements (
      organization_id, item_id, site_name, movement_type, quantity_delta,
      movement_date, activity_id, notes, created_by
    ) values (
      p_act.organization_id, v_item_id, v_site, 'activity_usage', -v_qty,
      v_date, p_act.id, 'Auto from Chlorine Refill log', p_act.logged_by
    );
  end if;
end $$;

create or replace function sync_consumable_chemical_dosing(p_act daily_activities) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_site text;
  v_date date;
  v_qty numeric;
  v_pac_kg numeric;
  v_poly_kg numeric;
  v_pac_unit text;
  v_poly_unit text;
  v_item_id uuid;
begin
  v_date := coalesce(p_act.activity_date, current_date);
  v_site := nullif(btrim(coalesce(p_act.site_or_well, '')), '');
  if v_site is null or lower(regexp_replace(v_site, '\s+', ' ', 'g')) <> 'pavia plant' then
    raise exception 'PAC & Polymer Dosing is applicable only at Pavia Plant (got "%")',
      coalesce(p_act.site_or_well, '')
      using errcode = '22023';
  end if;

  v_qty := parse_positive_consumable_qty(p_act.details->>'pacAmount');
  if v_qty is not null then
    v_pac_unit := lower(btrim(coalesce(p_act.details->>'pacUnit', 'kg')));
    v_pac_kg := case
      when v_pac_unit in ('sack', 'sacks', 'bag', 'bags') then round(v_qty * 25, 3)
      else v_qty
    end;
  else
    v_pac_kg := parse_positive_consumable_qty(p_act.details->>'pacKg');
  end if;

  v_qty := parse_positive_consumable_qty(p_act.details->>'polymerAmount');
  if v_qty is not null then
    v_poly_unit := lower(btrim(coalesce(p_act.details->>'polymerUnit', 'kg')));
    v_poly_kg := case
      when v_poly_unit in ('sack', 'sacks', 'bag', 'bags') then round(v_qty * 25, 3)
      else v_qty
    end;
  else
    v_poly_kg := parse_positive_consumable_qty(p_act.details->>'polymerKg');
  end if;

  if v_pac_kg is null and v_poly_kg is null then
    raise exception 'PAC & Polymer Dosing requires at least one positive quantity (PAC or Polymer)'
      using errcode = '22023';
  end if;

  if v_pac_kg is not null then
    select id into v_item_id
      from consumable_items
      where organization_id = p_act.organization_id and code = 'PAC'
      limit 1;
    if v_item_id is not null then
      insert into consumable_movements (
        organization_id, item_id, site_name, movement_type, quantity_delta,
        movement_date, activity_id, notes, created_by
      ) values (
        p_act.organization_id, v_item_id, v_site, 'activity_usage', -v_pac_kg,
        v_date, p_act.id, 'Auto from PAC & Polymer Dosing log', p_act.logged_by
      );
    end if;
  end if;

  if v_poly_kg is not null then
    select id into v_item_id
      from consumable_items
      where organization_id = p_act.organization_id and code = 'POLYMER_CATIONIC'
      limit 1;
    if v_item_id is not null then
      insert into consumable_movements (
        organization_id, item_id, site_name, movement_type, quantity_delta,
        movement_date, activity_id, notes, created_by
      ) values (
        p_act.organization_id, v_item_id, v_site, 'activity_usage', -v_poly_kg,
        v_date, p_act.id, 'Auto from PAC & Polymer Dosing log', p_act.logged_by
      );
    end if;
  end if;
end $$;

create or replace function sync_consumable_bag_filter(p_act daily_activities) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_site text;
  v_date date;
  v_micron text;
  v_code text;
  v_new_raw text;
  v_washed_raw text;
  v_new_count integer;
  v_washed_count integer;
  v_item_id uuid;
begin
  v_date := coalesce(p_act.activity_date, current_date);
  v_site := nullif(btrim(coalesce(p_act.site_or_well, '')), '');
  if v_site is null then
    raise exception 'Bag Filter Replacement requires a site or well'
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

  if (v_new_count + v_washed_count) <= 0 then
    raise exception 'Bag Filter Replacement requires at least 1 new or washed/recycled bag filter'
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
        format('Auto from Bag Filter Replacement (%s um, New: %s, Washed: %s)', v_micron, v_new_count, v_washed_count),
        p_act.logged_by
      );
    end if;
  end if;
end $$;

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
        'PAC',
        'POLYMER_CATIONIC',
        'BAG_FILTER_5UM',
        'BAG_FILTER_50UM',
        'BAG_FILTER_100UM',
        'BAG_FILTER_150UM'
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
          when v_code like 'BAG_FILTER_%' then 'pcs'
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

create or replace function sync_consumable_fuel_activity(p_act daily_activities) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_site text;
  v_date date;
  v_fuel_type text;
  v_fuel_source text;
  v_code text;
  v_item_id uuid;
  v_qty numeric;
  v_receipt text;
  v_stop jsonb;
  v_stop_site text;
  v_stop_qty numeric;
begin
  v_date := coalesce(p_act.activity_date, current_date);
  v_site := nullif(btrim(coalesce(p_act.site_or_well, '')), '');

  v_fuel_type := lower(btrim(coalesce(p_act.details->>'fuelType', '')));
  if v_fuel_type = 'gasoline' then
    v_code := 'GASOLINE';
  elsif v_fuel_type = 'diesel' then
    v_code := 'DIESEL';
  else
    raise exception 'Unrecognized fuelType "%": expected Diesel or Gasoline',
      coalesce(p_act.details->>'fuelType', '')
      using errcode = '22023';
  end if;

  select id into v_item_id
    from consumable_items
    where organization_id = p_act.organization_id and code = v_code
    limit 1;
  if v_item_id is null then
    return;
  end if;

  if p_act.activity_type = 'genset_fuel_refill' then
    v_fuel_source := coalesce(p_act.details->>'fuelSource', 'Stock Drum / Container');
    if v_site is null or v_fuel_source = 'Direct Purchase' then
      return;
    end if;
    v_qty := parse_positive_consumable_qty(p_act.details->>'litersAdded');
    if v_qty is not null then
      insert into consumable_movements (
        organization_id, item_id, site_name, movement_type, quantity_delta,
        movement_date, activity_id, notes, created_by
      ) values (
        p_act.organization_id, v_item_id, v_site, 'activity_usage', -v_qty,
        v_date, p_act.id, 'Auto from Genset Fuel Refill log', p_act.logged_by
      );
    end if;
    return;
  end if;

  if p_act.activity_type = 'genset_fuel_distribution' then
    if jsonb_typeof(p_act.details->'fuelDistributions') = 'array' then
      for v_stop in select * from jsonb_array_elements(p_act.details->'fuelDistributions') loop
        v_stop_site := nullif(btrim(coalesce(v_stop->>'destinationSite', '')), '');
        v_stop_qty := parse_positive_consumable_qty(v_stop->>'liters');
        if v_stop_site is not null and v_stop_qty is not null then
          insert into consumable_movements (
            organization_id, item_id, site_name, movement_type, quantity_delta,
            movement_date, activity_id, notes, created_by
          ) values (
            p_act.organization_id, v_item_id, v_stop_site, 'activity_delivery', v_stop_qty,
            v_date, p_act.id, 'Auto from Genset Fuel Distribution log', p_act.logged_by
          );
        end if;
      end loop;
    end if;
    return;
  end if;

  if p_act.activity_type = 'genset_fuel_purchase' then
    if v_site is null then
      return;
    end if;
    v_qty := parse_positive_consumable_qty(p_act.details->>'litersPurchased');
    if v_qty is not null then
      v_receipt := nullif(btrim(coalesce(p_act.details->>'receiptNumber', '')), '');
      insert into consumable_movements (
        organization_id, item_id, site_name, movement_type, quantity_delta,
        movement_date, activity_id, reference_no, notes, created_by
      ) values (
        p_act.organization_id, v_item_id, v_site, 'activity_delivery', v_qty,
        v_date, p_act.id, v_receipt, 'Auto from Genset Fuel Purchase log', p_act.logged_by
      );
    end if;
  end if;
end $$;

revoke all on function sync_consumable_chlorine_refill(daily_activities) from public, anon, authenticated;
revoke all on function sync_consumable_chemical_dosing(daily_activities) from public, anon, authenticated;
revoke all on function sync_consumable_bag_filter(daily_activities) from public, anon, authenticated;
revoke all on function sync_consumable_stock_transfer(daily_activities) from public, anon, authenticated;
revoke all on function sync_consumable_fuel_activity(daily_activities) from public, anon, authenticated;
grant execute on function sync_consumable_chlorine_refill(daily_activities) to service_role;
grant execute on function sync_consumable_chemical_dosing(daily_activities) to service_role;
grant execute on function sync_consumable_bag_filter(daily_activities) to service_role;
grant execute on function sync_consumable_stock_transfer(daily_activities) to service_role;
grant execute on function sync_consumable_fuel_activity(daily_activities) to service_role;

create or replace function sync_consumable_inventory_from_activity() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if new.is_sample is not distinct from old.is_sample
       and new.activity_type is not distinct from old.activity_type
       and new.activity_date is not distinct from old.activity_date
       and new.site_or_well is not distinct from old.site_or_well
       and new.details is not distinct from old.details
       and new.logged_by is not distinct from old.logged_by then
      return new;
    end if;
  end if;

  delete from consumable_movements where activity_id = new.id;

  if coalesce(new.is_sample, false) then
    return new;
  end if;

  if new.activity_type not in (
    'chlorine_refill',
    'chemical_dosing',
    'bag_filter_replacement',
    'stock_transfer',
    'genset_fuel_refill',
    'genset_fuel_distribution',
    'genset_fuel_purchase'
  ) then
    return new;
  end if;

  perform seed_default_consumables(new.organization_id);

  case new.activity_type
    when 'chlorine_refill' then
      perform sync_consumable_chlorine_refill(new);
    when 'chemical_dosing' then
      perform sync_consumable_chemical_dosing(new);
    when 'bag_filter_replacement' then
      perform sync_consumable_bag_filter(new);
    when 'stock_transfer' then
      perform sync_consumable_stock_transfer(new);
    else
      perform sync_consumable_fuel_activity(new);
  end case;

  return new;
end $$;

-- 3. Flagged Log Revision History & 14-Day Backdate Limit ---------------------------------------
alter table daily_activities
  add column if not exists revision_count int not null default 0,
  add column if not exists resubmitted_at timestamptz;

create table if not exists daily_activity_revisions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  activity_id uuid not null references daily_activities(id) on delete cascade,
  revision_no int not null,
  edited_by uuid references auth.users(id) on delete set null,
  previous_status text not null,
  previous_review_note text,
  previous_site_or_well text,
  previous_notes text,
  previous_details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (activity_id, revision_no)
);

create index if not exists idx_daily_activity_revisions_act_rev
  on daily_activity_revisions (activity_id, revision_no desc);

alter table daily_activity_revisions enable row level security;
grant select on daily_activity_revisions to authenticated;

drop policy if exists "activity_revisions read" on daily_activity_revisions;
create policy "activity_revisions read" on daily_activity_revisions
  for select using (
    organization_id = current_org()
    and exists (
      select 1 from daily_activities a
      where a.id = daily_activity_revisions.activity_id
    )
  );

create or replace function touch_daily_activities_updated_at() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_manila_today date;
begin
  if auth.uid() is not null and current_role_name() not in ('admin', 'scheduler', 'manager') then
    if tg_op = 'INSERT' then
      if new.status not in ('draft', 'submitted') then
        raise exception 'Operators may only insert draft or submitted activity logs' using errcode = '42501';
      end if;
      if new.verified_by is not null or new.verified_at is not null or new.review_note is not null then
        raise exception 'Operators cannot set verification fields on insert' using errcode = '42501';
      end if;
      if new.logged_by is distinct from auth.uid() then
        raise exception 'Operators can only log activities under their own user ID' using errcode = '42501';
      end if;
      if coalesce(new.photo_hold, false) or new.photo_hold_by is not null or new.photo_hold_at is not null then
        raise exception 'Only supervisors can place an evidence photo hold' using errcode = '42501';
      end if;
    elsif tg_op = 'UPDATE' then
      if old.status = 'verified' then
        raise exception 'Verified activity logs cannot be modified by operators' using errcode = '42501';
      end if;
      if new.status in ('verified', 'flagged') and new.status is distinct from old.status then
        raise exception 'Only admins, schedulers, or department heads can verify or flag activities' using errcode = '42501';
      end if;
      if new.verified_by is distinct from old.verified_by
         or new.verified_at is distinct from old.verified_at
         or new.review_note is distinct from old.review_note then
        raise exception 'Only supervisors can modify verification fields' using errcode = '42501';
      end if;
      if new.logged_by is distinct from old.logged_by then
        raise exception 'Activity log creator cannot be reassigned' using errcode = '42501';
      end if;
      if new.photo_hold is distinct from old.photo_hold
         or new.photo_hold_by is distinct from old.photo_hold_by
         or new.photo_hold_at is distinct from old.photo_hold_at then
        raise exception 'Only supervisors can modify photo holds' using errcode = '42501';
      end if;
    end if;
  end if;

  if tg_op = 'INSERT' then
    new.received_at := now();
    if auth.uid() is not null
       and current_role_name() is distinct from 'admin'
       and not coalesce(new.is_sample, false) then
      v_manila_today := (now() at time zone 'Asia/Manila')::date;
      if new.activity_date < (v_manila_today - 14) or new.activity_date > v_manila_today then
        raise exception 'Activity date (%) must be within the last 14 days and not in the future (Manila date %)',
          new.activity_date, v_manila_today
          using errcode = '22023';
      end if;
    end if;
    if not coalesce(new.is_sample, false)
       and new.activity_type in ('meter_test', 'leak_repair')
       and (coalesce(array_length(new.photo_urls, 1), 0) > 0 or coalesce(array_length(new.photo_storage_paths, 1), 0) > 0)
       and new.photos_expires_at is null then
      new.photos_expires_at := now() + interval '180 days';
    end if;
  elsif tg_op = 'UPDATE' then
    new.received_at := old.received_at;
    new.created_at := old.created_at;
    if auth.uid() is not null
       and current_role_name() is distinct from 'admin'
       and new.activity_date is distinct from old.activity_date then
      raise exception 'Only admins can change activity_date after submission' using errcode = '42501';
    end if;

    -- Record an immutable revision snapshot when a flagged log is edited & resubmitted
    if old.status = 'flagged'
       and new.status = 'submitted'
       and (
         new.status is distinct from old.status
         or new.details is distinct from old.details
         or new.notes is distinct from old.notes
         or new.site_or_well is distinct from old.site_or_well
       ) then
      new.revision_count := coalesce(old.revision_count, 0) + 1;
      new.resubmitted_at := now();
      insert into daily_activity_revisions (
        organization_id,
        activity_id,
        revision_no,
        edited_by,
        previous_status,
        previous_review_note,
        previous_site_or_well,
        previous_notes,
        previous_details
      ) values (
        old.organization_id,
        old.id,
        new.revision_count,
        auth.uid(),
        old.status,
        old.review_note,
        old.site_or_well,
        old.notes,
        coalesce(old.details, '{}'::jsonb)
      ) on conflict (activity_id, revision_no) do nothing;
    else
      if auth.uid() is not null and current_role_name() is distinct from 'admin' then
        new.revision_count := coalesce(old.revision_count, 0);
        new.resubmitted_at := old.resubmitted_at;
      end if;
    end if;

    new.updated_at := now();
  end if;

  if not coalesce(new.is_sample, false) and new.photos_expires_at is not null then
    new.photos_expires_at := least(new.photos_expires_at, coalesce(new.created_at, now()) + interval '365 days');
  end if;

  return new;
end $$;
