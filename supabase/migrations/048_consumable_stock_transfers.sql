-- 048: Chemical & Consumable Stock Transfers Between Sites
--  1. Add `transfer_group_id uuid` to `consumable_movements` to pair `transfer_out` and `transfer_in` rows.
--  2. Extend `sync_consumable_inventory_from_activity()` to handle `stock_transfer` field activities:
--     supports CHLORINE_GRAN, CHLORINE_LIQ, PAC, POLYMER_CATIONIC, and BAG_FILTER_{5,50,100,150}UM
--     with optional pack/container conversions (e.g. 45/50 kg drums, 20 L carboys, 25 kg sacks/pails),
--     inserting paired `transfer_out` (-qty at source) and `transfer_in` (+qty at destination) with
--     shared `activity_id` and `transfer_group_id`.

alter table consumable_movements
  add column if not exists transfer_group_id uuid;

create index if not exists idx_consumable_movements_transfer_group
  on consumable_movements (organization_id, transfer_group_id)
  where transfer_group_id is not null;

create or replace function sync_consumable_inventory_from_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_site text;
  v_dest text;
  v_group_id uuid;
  v_vehicle text;
  v_driver text;
  v_line jsonb;
  v_pack_unit text;
  v_pack_factor numeric;
  v_inserted_lines integer := 0;
  v_qty numeric;
  v_pac_kg numeric;
  v_poly_kg numeric;
  v_pac_unit text;
  v_poly_unit text;
  v_micron text;
  v_new_raw text;
  v_washed_raw text;
  v_new_count integer;
  v_washed_count integer;
  v_code text;
  v_item_id uuid;
  v_date date;
  v_chem text;
  v_unit text;
  v_fuel_type text;
  v_fuel_source text;
  v_receipt text;
  v_stop jsonb;
  v_stop_site text;
  v_stop_qty numeric;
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
  v_date := coalesce(new.activity_date, current_date);
  v_site := nullif(btrim(coalesce(new.site_or_well, '')), '');

  if new.activity_type = 'stock_transfer' then
    v_site := coalesce(v_site, nullif(btrim(coalesce(new.details->>'sourceSite', '')), ''));
    v_dest := nullif(btrim(coalesce(new.details->>'destinationSite', '')), '');
    if v_site is null or v_dest is null then
      raise exception 'Stock Transfer requires both a Source Site and a Destination Site'
        using errcode = '22023';
    end if;
    if lower(regexp_replace(v_site, '\s+', ' ', 'g')) = lower(regexp_replace(v_dest, '\s+', ' ', 'g')) then
      raise exception 'Stock Transfer source site ("%") and destination site ("%") must be different',
        v_site, v_dest
        using errcode = '22023';
    end if;

    v_group_id := gen_random_uuid();
    v_receipt := nullif(btrim(coalesce(new.details->>'referenceNo', '')), '');
    v_vehicle := nullif(btrim(coalesce(new.details->>'vehicleOrPlate', '')), '');
    v_driver := nullif(btrim(coalesce(new.details->>'driverOrCourier', '')), '');

    if jsonb_typeof(new.details->'items') = 'array' then
      for v_line in select * from jsonb_array_elements(new.details->'items') loop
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

        v_qty := parse_positive_consumable_qty(v_line->>'baseQty');
        if v_qty is null then
          v_qty := parse_positive_consumable_qty(v_line->>'quantity');
          if v_qty is not null then
            v_pack_unit := btrim(coalesce(v_line->>'packUnit', ''));
            v_pack_factor := case v_pack_unit
              when 'drum_45kg' then 45
              when 'drum_50kg' then 50
              when 'pail_25kg' then 25
              when 'sack_25kg' then 25
              when 'carboy_20l' then 20
              when 'drum_200l' then 200
              else 1
            end;
            v_qty := round(v_qty * v_pack_factor, 3);
          end if;
        end if;

        if v_qty is null or v_qty <= 0 then
          continue;
        end if;

        select id into v_item_id
          from consumable_items
          where organization_id = new.organization_id and code = v_code
          limit 1;
        if v_item_id is null then
          continue;
        end if;

        insert into consumable_movements (
          organization_id, item_id, site_name, movement_type, quantity_delta,
          movement_date, activity_id, transfer_group_id, reference_no, notes, created_by
        ) values
          (
            new.organization_id,
            v_item_id,
            v_site,
            'transfer_out',
            -v_qty,
            v_date,
            new.id,
            v_group_id,
            v_receipt,
            concat_ws(' · ', 'Auto from Stock Transfer to ' || v_dest, v_vehicle, v_driver),
            new.logged_by
          ),
          (
            new.organization_id,
            v_item_id,
            v_dest,
            'transfer_in',
            v_qty,
            v_date,
            new.id,
            v_group_id,
            v_receipt,
            concat_ws(' · ', 'Auto from Stock Transfer from ' || v_site, v_vehicle, v_driver),
            new.logged_by
          );

        v_inserted_lines := v_inserted_lines + 1;
      end loop;
    end if;

    if v_inserted_lines = 0 then
      raise exception 'Stock Transfer requires at least one valid item with a positive quantity'
        using errcode = '22023';
    end if;

    return new;
  end if;

  if new.activity_type = 'chlorine_refill' then
    if v_site is null then
      return new;
    end if;
    v_qty := parse_positive_consumable_qty(new.details->>'amountAdded');
    if v_qty is null then
      return new;
    end if;
    v_chem := lower(btrim(coalesce(new.details->>'chemicalType', '')));
    v_unit := lower(btrim(coalesce(new.details->>'amountUnit', '')));
    if v_chem ~ '(sodium|liquid|12\.5)' then
      if v_unit not in ('l', 'liter', 'liters', 'litre', 'litres') then
        raise exception 'Liquid chlorine (%) requires unit L, got "%"',
          coalesce(new.details->>'chemicalType', ''), coalesce(new.details->>'amountUnit', '')
          using errcode = '22023';
      end if;
      v_code := 'CHLORINE_LIQ';
    elsif v_chem ~ '(calcium|granul|powder|70%|tablet)' then
      if v_unit <> 'kg' then
        raise exception 'Granular chlorine (%) requires unit kg, got "%"',
          coalesce(new.details->>'chemicalType', ''), coalesce(new.details->>'amountUnit', '')
          using errcode = '22023';
      end if;
      v_code := 'CHLORINE_GRAN';
    else
      raise exception 'Unrecognized or missing chlorine chemicalType "%" (unit "%"): select Liquid (L) or Granules (kg)',
        coalesce(new.details->>'chemicalType', ''), coalesce(new.details->>'amountUnit', '')
        using errcode = '22023';
    end if;
    select id into v_item_id
      from consumable_items
      where organization_id = new.organization_id and code = v_code
      limit 1;
    if v_item_id is not null then
      insert into consumable_movements (
        organization_id, item_id, site_name, movement_type, quantity_delta,
        movement_date, activity_id, notes, created_by
      ) values (
        new.organization_id, v_item_id, v_site, 'activity_usage', -v_qty,
        v_date, new.id, 'Auto from Chlorine Refill log', new.logged_by
      );
    end if;
    return new;
  end if;

  if new.activity_type = 'chemical_dosing' then
    if v_site is null or lower(regexp_replace(v_site, '\s+', ' ', 'g')) <> 'pavia plant' then
      raise exception 'PAC & Polymer Dosing is applicable only at Pavia Plant (got "%")',
        coalesce(new.site_or_well, '')
        using errcode = '22023';
    end if;

    v_pac_kg := parse_positive_consumable_qty(new.details->>'pacKg');
    if v_pac_kg is null then
      v_qty := parse_positive_consumable_qty(new.details->>'pacAmount');
      if v_qty is not null then
        v_pac_unit := lower(btrim(coalesce(new.details->>'pacUnit', 'kg')));
        v_pac_kg := case
          when v_pac_unit in ('sack', 'sacks', 'bag', 'bags') then round(v_qty * 25, 3)
          else v_qty
        end;
      end if;
    end if;

    v_poly_kg := parse_positive_consumable_qty(new.details->>'polymerKg');
    if v_poly_kg is null then
      v_qty := parse_positive_consumable_qty(new.details->>'polymerAmount');
      if v_qty is not null then
        v_poly_unit := lower(btrim(coalesce(new.details->>'polymerUnit', 'kg')));
        v_poly_kg := case
          when v_poly_unit in ('sack', 'sacks', 'bag', 'bags') then round(v_qty * 25, 3)
          else v_qty
        end;
      end if;
    end if;

    if v_pac_kg is null and v_poly_kg is null then
      raise exception 'PAC & Polymer Dosing requires at least one positive quantity (PAC or Polymer)'
        using errcode = '22023';
    end if;

    if v_pac_kg is not null then
      select id into v_item_id
        from consumable_items
        where organization_id = new.organization_id and code = 'PAC'
        limit 1;
      if v_item_id is not null then
        insert into consumable_movements (
          organization_id, item_id, site_name, movement_type, quantity_delta,
          movement_date, activity_id, notes, created_by
        ) values (
          new.organization_id, v_item_id, v_site, 'activity_usage', -v_pac_kg,
          v_date, new.id, 'Auto from PAC & Polymer Dosing log', new.logged_by
        );
      end if;
    end if;

    if v_poly_kg is not null then
      select id into v_item_id
        from consumable_items
        where organization_id = new.organization_id and code = 'POLYMER_CATIONIC'
        limit 1;
      if v_item_id is not null then
        insert into consumable_movements (
          organization_id, item_id, site_name, movement_type, quantity_delta,
          movement_date, activity_id, notes, created_by
        ) values (
          new.organization_id, v_item_id, v_site, 'activity_usage', -v_poly_kg,
          v_date, new.id, 'Auto from PAC & Polymer Dosing log', new.logged_by
        );
      end if;
    end if;

    return new;
  end if;

  if new.activity_type = 'bag_filter_replacement' then
    if v_site is null then
      raise exception 'Bag Filter Replacement requires a site or well'
        using errcode = '22023';
    end if;

    v_micron := regexp_replace(btrim(coalesce(new.details->>'micronRating', '')), '[^0-9]', '', 'g');
    v_code := case v_micron
      when '5' then 'BAG_FILTER_5UM'
      when '50' then 'BAG_FILTER_50UM'
      when '100' then 'BAG_FILTER_100UM'
      when '150' then 'BAG_FILTER_150UM'
      else null
    end;
    if v_code is null then
      raise exception 'Unrecognized bag filter micronRating "%": expected 5, 50, 100, or 150',
        coalesce(new.details->>'micronRating', '')
        using errcode = '22023';
    end if;

    v_new_raw := btrim(coalesce(new.details->>'newCount', ''));
    if v_new_raw = '' then
      v_new_count := 0;
    elsif v_new_raw ~ '^[0-9]+$' then
      v_new_count := v_new_raw::integer;
    else
      raise exception 'Invalid bag filter newCount "%": expected non-negative whole number',
        v_new_raw
        using errcode = '22023';
    end if;

    v_washed_raw := btrim(coalesce(new.details->>'washedCount', ''));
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

    -- Deduct stock ONLY for new bag filters; washed/recycled bags carry 0 stock deduction & ₱0 cost.
    if v_new_count > 0 then
      select id into v_item_id
        from consumable_items
        where organization_id = new.organization_id and code = v_code
        limit 1;
      if v_item_id is not null then
        insert into consumable_movements (
          organization_id, item_id, site_name, movement_type, quantity_delta,
          movement_date, activity_id, notes, created_by
        ) values (
          new.organization_id, v_item_id, v_site, 'activity_usage', -(v_new_count::numeric),
          v_date, new.id,
          format('Auto from Bag Filter Replacement (%s um, New: %s, Washed: %s)', v_micron, v_new_count, v_washed_count),
          new.logged_by
        );
      end if;
    end if;

    return new;
  end if;

  v_fuel_type := lower(btrim(coalesce(new.details->>'fuelType', '')));
  if v_fuel_type = 'gasoline' then
    v_code := 'GASOLINE';
  elsif v_fuel_type = 'diesel' then
    v_code := 'DIESEL';
  else
    raise exception 'Unrecognized fuelType "%": expected Diesel or Gasoline',
      coalesce(new.details->>'fuelType', '')
      using errcode = '22023';
  end if;

  select id into v_item_id
    from consumable_items
    where organization_id = new.organization_id and code = v_code
    limit 1;
  if v_item_id is null then
    return new;
  end if;

  if new.activity_type = 'genset_fuel_refill' then
    v_fuel_source := coalesce(new.details->>'fuelSource', 'Stock Drum / Container');
    if v_site is null or v_fuel_source = 'Direct Purchase' then
      return new;
    end if;
    v_qty := parse_positive_consumable_qty(new.details->>'litersAdded');
    if v_qty is not null then
      insert into consumable_movements (
        organization_id, item_id, site_name, movement_type, quantity_delta,
        movement_date, activity_id, notes, created_by
      ) values (
        new.organization_id, v_item_id, v_site, 'activity_usage', -v_qty,
        v_date, new.id, 'Auto from Genset Fuel Refill log', new.logged_by
      );
    end if;
    return new;
  end if;

  if new.activity_type = 'genset_fuel_distribution' then
    if jsonb_typeof(new.details->'fuelDistributions') = 'array' then
      for v_stop in select * from jsonb_array_elements(new.details->'fuelDistributions') loop
        v_stop_site := nullif(btrim(coalesce(v_stop->>'destinationSite', '')), '');
        v_stop_qty := parse_positive_consumable_qty(v_stop->>'liters');
        if v_stop_site is not null and v_stop_qty is not null then
          insert into consumable_movements (
            organization_id, item_id, site_name, movement_type, quantity_delta,
            movement_date, activity_id, notes, created_by
          ) values (
            new.organization_id, v_item_id, v_stop_site, 'activity_delivery', v_stop_qty,
            v_date, new.id, 'Auto from Genset Fuel Distribution log', new.logged_by
          );
        end if;
      end loop;
    end if;
    return new;
  end if;

  if new.activity_type = 'genset_fuel_purchase' then
    if v_site is null then
      return new;
    end if;
    v_qty := parse_positive_consumable_qty(new.details->>'litersPurchased');
    if v_qty is not null then
      v_receipt := nullif(btrim(coalesce(new.details->>'receiptNumber', '')), '');
      insert into consumable_movements (
        organization_id, item_id, site_name, movement_type, quantity_delta,
        movement_date, activity_id, reference_no, notes, created_by
      ) values (
        new.organization_id, v_item_id, v_site, 'activity_delivery', v_qty,
        v_date, new.id, v_receipt, 'Auto from Genset Fuel Purchase log', new.logged_by
      );
    end if;
  end if;

  return new;
end $$;
