-- 045: Seed Poly Aluminum Chloride (PAC) & Polymer (Cationic) consumables (25 kg/sack, tracked in kg)
--      and automatically deduct Pavia Plant dosing logs (`chemical_dosing`) in sync_consumable_inventory_from_activity().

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
    (p_org_id, 'PAC', 'Poly Aluminum Chloride (PAC)', 'chemical', 'kg', 50, 25),
    (p_org_id, 'POLYMER_CATIONIC', 'Polymer (Cationic)', 'chemical', 'kg', 25, 26),
    (p_org_id, 'GASOLINE', 'Gasoline', 'fuel', 'L', 20, 30),
    (p_org_id, 'DIESEL', 'Diesel', 'fuel', 'L', 40, 40)
  on conflict do nothing;
end $$;

revoke all on function seed_default_consumables(uuid) from public, anon, authenticated;

do $$
declare
  v_org record;
begin
  for v_org in select id from organizations loop
    perform seed_default_consumables(v_org.id);
  end loop;
end $$;

create or replace function sync_consumable_inventory_from_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_site text;
  v_qty numeric;
  v_pac_kg numeric;
  v_poly_kg numeric;
  v_pac_unit text;
  v_poly_unit text;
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
    'genset_fuel_refill',
    'genset_fuel_distribution',
    'genset_fuel_purchase'
  ) then
    return new;
  end if;

  perform seed_default_consumables(new.organization_id);
  v_date := coalesce(new.activity_date, current_date);
  v_site := nullif(btrim(coalesce(new.site_or_well, '')), '');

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
