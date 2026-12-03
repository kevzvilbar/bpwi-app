-- 046: Pavia Plant Daily Operations, Production Costing, & Micron Bag Filters
--  1. Add `unit_cost` to `consumable_items` (admin/head maintained via RLS).
--  2. Seed Bag Filter SKUs (5 um for Pavia Plant; 50/100/150 um for Wells) in `seed_default_consumables(uuid)`.
--  3. Extend `sync_consumable_inventory_from_activity()` for `bag_filter_replacement` (deducts ONLY newCount; washedCount = 0 stock / ₱0).
--  4. Create `pavia_plant_daily_readings` (Power, Intake Raw, Pre-MMF, optional Post-BF Product, Distribution, Free Community Water).
--  5. Create `pavia_plant_cost_rates` (Head/Admin-only tariff & chemical rate history).

alter table consumable_items
  add column if not exists unit_cost numeric(12, 4) not null default 0 check (unit_cost >= 0);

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
    (p_org_id, 'DIESEL', 'Diesel', 'fuel', 'L', 40, 40),
    (p_org_id, 'BAG_FILTER_5UM', 'Bag Filter — 5 Microns', 'supplies', 'pcs', 12, 50),
    (p_org_id, 'BAG_FILTER_50UM', 'Bag Filter — 50 Microns', 'supplies', 'pcs', 6, 51),
    (p_org_id, 'BAG_FILTER_100UM', 'Bag Filter — 100 Microns', 'supplies', 'pcs', 6, 52),
    (p_org_id, 'BAG_FILTER_150UM', 'Bag Filter — 150 Microns', 'supplies', 'pcs', 6, 53)
  on conflict do nothing;
end $$;

revoke all on function seed_default_consumables(uuid) from public, anon, authenticated;
grant execute on function seed_default_consumables(uuid) to service_role;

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

-- 4. Pavia Plant Daily Meter Readings -------------------------------------------------------------
create table if not exists pavia_plant_daily_readings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  reading_date date not null,
  reading_time time,
  power_meter_kwh numeric(14, 3) not null check (power_meter_kwh >= 0),
  intake_raw_m3 numeric(14, 3) not null check (intake_raw_m3 >= 0),
  pre_mmf_m3 numeric(14, 3) not null check (pre_mmf_m3 >= 0),
  post_bf_product_m3 numeric(14, 3) check (post_bf_product_m3 is null or post_bf_product_m3 >= 0),
  distribution_m3 numeric(14, 3) not null check (distribution_m3 >= 0),
  free_water_m3 numeric(14, 3) not null check (free_water_m3 >= 0),
  meter_reset_flags jsonb not null default '{}'::jsonb,
  logged_by uuid references auth.users(id) on delete set null,
  logged_by_operator_id uuid references operators(id) on delete set null,
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists pavia_plant_daily_readings_org_date_uidx
  on pavia_plant_daily_readings (organization_id, reading_date);

create index if not exists idx_pavia_plant_daily_readings_org_desc
  on pavia_plant_daily_readings (organization_id, reading_date desc);

create or replace function guard_pavia_daily_reading_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and current_role_name() not in ('admin', 'manager') then
    if current_role_name() <> 'operator' then
      raise exception 'Only operators, department heads, or admins may log Pavia Plant readings' using errcode = '42501';
    end if;
    if tg_op = 'INSERT' then
      if new.verified_by is not null or new.verified_at is not null then
        raise exception 'Operators cannot verify Pavia Plant readings on insert' using errcode = '42501';
      end if;
      new.logged_by := auth.uid();
    elsif tg_op = 'UPDATE' then
      if old.verified_by is not null then
        raise exception 'Verified Pavia Plant readings can only be edited by heads or admins' using errcode = '42501';
      end if;
      if new.verified_by is distinct from old.verified_by or new.verified_at is distinct from old.verified_at then
        raise exception 'Only department heads or admins can verify Pavia Plant readings' using errcode = '42501';
      end if;
      if new.logged_by is distinct from old.logged_by then
        raise exception 'Pavia Plant reading author cannot be reassigned' using errcode = '42501';
      end if;
    end if;
  end if;

  if new.meter_reset_flags is null then
    new.meter_reset_flags := '{}'::jsonb;
  end if;

  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_pavia_daily_reading_row on pavia_plant_daily_readings;
create trigger trg_guard_pavia_daily_reading_row
  before insert or update on pavia_plant_daily_readings
  for each row execute function guard_pavia_daily_reading_row();

drop trigger if exists audit_pavia_plant_daily_readings on pavia_plant_daily_readings;
create trigger audit_pavia_plant_daily_readings
  after insert or update or delete on pavia_plant_daily_readings
  for each row execute function log_audit();

alter table pavia_plant_daily_readings enable row level security;
grant select, insert, update, delete on pavia_plant_daily_readings to authenticated;

drop policy if exists "pavia_plant_daily_readings read" on pavia_plant_daily_readings;
create policy "pavia_plant_daily_readings read" on pavia_plant_daily_readings
  for select using (organization_id = current_org());

drop policy if exists "pavia_plant_daily_readings insert" on pavia_plant_daily_readings;
create policy "pavia_plant_daily_readings insert" on pavia_plant_daily_readings
  for insert with check (
    organization_id = current_org()
    and (
      current_role_name() in ('admin', 'manager')
      or (
        current_role_name() = 'operator'
        and (logged_by is null or logged_by = auth.uid())
        and verified_by is null
      )
    )
  );

drop policy if exists "pavia_plant_daily_readings update" on pavia_plant_daily_readings;
create policy "pavia_plant_daily_readings update" on pavia_plant_daily_readings
  for update
  using (
    organization_id = current_org()
    and (
      current_role_name() in ('admin', 'manager')
      or (
        current_role_name() = 'operator'
        and verified_by is null
        and (logged_by = auth.uid() or logged_by is null)
      )
    )
  )
  with check (
    organization_id = current_org()
    and (
      current_role_name() in ('admin', 'manager')
      or (
        current_role_name() = 'operator'
        and verified_by is null
        and (logged_by = auth.uid() or logged_by is null)
      )
    )
  );

drop policy if exists "pavia_plant_daily_readings delete" on pavia_plant_daily_readings;
create policy "pavia_plant_daily_readings delete" on pavia_plant_daily_readings
  for delete using (
    organization_id = current_org()
    and current_role_name() in ('admin', 'manager')
  );

-- 5. Pavia Plant Cost & Tariff Rates (Strictly Heads & Admins only) ------------------------------
create table if not exists pavia_plant_cost_rates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  effective_date date not null,
  power_rate_per_kwh numeric(12, 4) not null default 0 check (power_rate_per_kwh >= 0),
  power_meter_multiplier numeric(10, 4) not null default 1 check (power_meter_multiplier > 0),
  pac_cost_per_kg numeric(12, 4) check (pac_cost_per_kg is null or pac_cost_per_kg >= 0),
  polymer_cost_per_kg numeric(12, 4) check (polymer_cost_per_kg is null or polymer_cost_per_kg >= 0),
  chlorine_gran_cost_per_kg numeric(12, 4) check (chlorine_gran_cost_per_kg is null or chlorine_gran_cost_per_kg >= 0),
  chlorine_liq_cost_per_l numeric(12, 4) check (chlorine_liq_cost_per_l is null or chlorine_liq_cost_per_l >= 0),
  bag_filter_5um_cost_per_pc numeric(12, 4) check (bag_filter_5um_cost_per_pc is null or bag_filter_5um_cost_per_pc >= 0),
  notes text,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists pavia_plant_cost_rates_org_date_uidx
  on pavia_plant_cost_rates (organization_id, effective_date);

create index if not exists idx_pavia_plant_cost_rates_org_desc
  on pavia_plant_cost_rates (organization_id, effective_date desc);

create or replace function touch_pavia_plant_cost_rates_updated_at() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    new.updated_by := auth.uid();
  end if;
  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  return new;
end $$;

drop trigger if exists trg_touch_pavia_plant_cost_rates on pavia_plant_cost_rates;
create trigger trg_touch_pavia_plant_cost_rates
  before insert or update on pavia_plant_cost_rates
  for each row execute function touch_pavia_plant_cost_rates_updated_at();

drop trigger if exists audit_pavia_plant_cost_rates on pavia_plant_cost_rates;
create trigger audit_pavia_plant_cost_rates
  after insert or update or delete on pavia_plant_cost_rates
  for each row execute function log_audit();

alter table pavia_plant_cost_rates enable row level security;
grant select, insert, update, delete on pavia_plant_cost_rates to authenticated;

drop policy if exists "pavia_plant_cost_rates read" on pavia_plant_cost_rates;
create policy "pavia_plant_cost_rates read" on pavia_plant_cost_rates
  for select using (
    organization_id = current_org()
    and current_role_name() in ('admin', 'manager')
  );

drop policy if exists "pavia_plant_cost_rates write" on pavia_plant_cost_rates;
create policy "pavia_plant_cost_rates write" on pavia_plant_cost_rates
  for all
  using (
    organization_id = current_org()
    and current_role_name() in ('admin', 'manager')
  )
  with check (
    organization_id = current_org()
    and current_role_name() in ('admin', 'manager')
  );
