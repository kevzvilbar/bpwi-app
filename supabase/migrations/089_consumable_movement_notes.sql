-- ============================================================
-- 089: Enriched, non-redundant consumable movement notes + backfill
-- ============================================================
-- Replaces repetitive "Auto from <Activity> log" notes across all six
-- automatic inventory sync handlers with concise, scannable context
-- pulled from `daily_activities.details` (since `movement_type` already
-- identifies auto-synced rows):
--
--   1. Bag Filter Replacement / Washing (`sync_consumable_bag_filter`):
--      Includes housing IDs (e.g. BF1, BF2) & optional housing note, uses
--      `µm`, and omits zero counts:
--        "Bag Filter Replacement · BF1, BF2 (5 µm · 2 new)"
--        "Bag Filter Replacement · BF3 (5 µm · 1 washed)"
--        "Bag Filter Washing · BF1, BF2 (5 µm · +2 restocked)"
--   2. Chlorine Refill / Direct Chlorination (`sync_consumable_chlorine_refill`):
--      Distinguishes Raw Water, Product Water, Both (with split amounts),
--      and Direct Chlorination (with target tank/channel & reason):
--        "Chlorine Refill · Raw Water"
--        "Chlorine Refill · Product Water"
--        "Chlorine Refill · Raw & Product (Raw: 1 kg, Product: 1 kg)"
--        "Direct Chlorination · Channel Tank · Shock chlorination"
--   3. PAC & Polymer Dosing (`sync_consumable_chemical_dosing`):
--      Identifies each chemical separately and preserves entered unit (e.g.
--      grams for polymer, sacks for PAC):
--        "PAC Dosing · 2 sacks"
--        "Polymer Dosing · 500 g"
--   4. Chlorine DPD Reagent (`sync_consumable_chlorine_reagent`):
--      Names the source activity, sample point/chlorination point/tank,
--      and recorded Free Cl₂ reading(s):
--        "DPD Test · Water Sampling · Product Tap (Cl₂: 0.6 mg/L)"
--        "DPD Test · Chlorine Refill · Product Water (Cl₂: 0.5 mg/L)"
--        "DPD Test · Tank Cleaning · Product Tank 1 (Pre: 0.2, Post: 0.6 mg/L)"
--   5. Genset Fuel (`sync_consumable_fuel_activity`):
--      Includes genset control number & hour meter on refills, container /
--      plate / driver on distributions, and supplier / container on purchases:
--        "Genset Fuel Refill · GS-01 · 1420 hrs"
--        "Fuel Distribution · 2 × 20L jerrycans · ABC-123 · Juan"
--        "Fuel Purchase · Petron Pavia · 2 drums"
--   6. Stock Transfers (`sync_consumable_stock_transfer`):
--      Removes "Auto from " and adds directional arrow + pack summary:
--        "Transfer → Wakeboard Plant · 2 × 45 kg drum · ABC-123 · Juan"
--        "Transfer ← Pavia Plant · 2 × 45 kg drum · ABC-123 · Juan"
--
-- Also backfills existing auto-synced `consumable_movements` rows whose
-- notes are NULL or start with "Auto from " (leaving any manually edited
-- or non-auto notes untouched) and registers migration 089 in
-- `public.setup_health_probes`. Idempotent.

create or replace function public.format_consumable_qty_text(p_val numeric) returns text
language sql immutable set search_path = public as $$
  select case
    when p_val is null then null
    else regexp_replace(
      regexp_replace(round(p_val, 3)::text, '(\.[0-9]*[1-9])0+$', '\1'),
      '\.0+$',
      ''
    )
  end;
$$;

create or replace function public.format_bag_filter_housing_label(p_details jsonb) returns text
language plpgsql immutable set search_path = public as $$
declare
  v_housings text;
  v_note text;
begin
  if jsonb_typeof(p_details->'housings') = 'array' then
    select string_agg(val, ', ' order by ord)
      into v_housings
      from (
        select distinct on (upper(btrim(elem)))
          upper(btrim(elem)) as val,
          ord
        from jsonb_array_elements_text(p_details->'housings') with ordinality as t(elem, ord)
        where nullif(btrim(elem), '') is not null
        order by upper(btrim(elem)), ord
      ) dedup;
  end if;

  v_note := nullif(btrim(coalesce(p_details->>'housingNote', '')), '');
  return nullif(concat_ws(' · ', v_housings, v_note), '');
end $$;

create or replace function public.format_transfer_pack_label(
  p_raw_qty numeric,
  p_pack_unit text,
  p_pack_factor numeric
) returns text
language plpgsql immutable set search_path = public as $$
declare
  v_unit_label text;
begin
  if p_raw_qty is null or p_pack_factor is null or p_pack_factor <= 1 then
    return null;
  end if;
  v_unit_label := case p_pack_unit
    when 'drum_45kg' then '45 kg drum'
    when 'drum_50kg' then '50 kg drum'
    when 'pail_25kg' then '25 kg pail'
    when 'carboy_20l' then '20 L carboy'
    when 'drum_200l' then '200 L drum'
    when 'box_100' then '100-pc box'
    when 'sack_25kg' then '25 kg sack'
    else replace(p_pack_unit, '_', ' ')
  end;
  return format_consumable_qty_text(p_raw_qty) || ' × ' || v_unit_label;
end $$;

create or replace function public.build_chlorine_refill_note(
  p_details jsonb,
  p_site_or_well text,
  p_resolved_site text
) returns text
language plpgsql immutable set search_path = public as $$
declare
  v_method text := lower(btrim(coalesce(p_details->>'dosingMethod', '')));
  v_direct_target text := nullif(btrim(coalesce(p_details->>'directTarget', '')), '');
  v_reason text := nullif(btrim(coalesce(p_details->>'manualDosingReason', '')), '');
  v_point text := lower(btrim(coalesce(p_details->>'chlorinationPoint', '')));
  v_unit text := coalesce(nullif(btrim(coalesce(p_details->>'amountUnit', '')), ''), 'kg');
  v_raw_qty numeric := parse_positive_consumable_qty(p_details->>'rawAmountAdded');
  v_prod_qty numeric := parse_positive_consumable_qty(p_details->>'productAmountAdded');
  v_subsite text := nullif(btrim(coalesce(p_site_or_well, '')), '');
  v_split text;
begin
  if v_subsite is not null
     and p_resolved_site is not null
     and lower(regexp_replace(v_subsite, '\s+', ' ', 'g')) = lower(regexp_replace(p_resolved_site, '\s+', ' ', 'g')) then
    v_subsite := null;
  end if;

  if v_method = 'direct_manual' then
    return concat_ws(' · ', 'Direct Chlorination', coalesce(v_direct_target, v_subsite), v_reason);
  end if;

  if v_point = 'both' then
    if v_raw_qty is not null and v_prod_qty is not null then
      v_split := format(
        'Raw: %s %s, Product: %s %s',
        format_consumable_qty_text(v_raw_qty), v_unit,
        format_consumable_qty_text(v_prod_qty), v_unit
      );
      return concat_ws(' · ', 'Chlorine Refill', 'Raw & Product (' || v_split || ')', v_subsite);
    end if;
    return concat_ws(' · ', 'Chlorine Refill', 'Raw & Product', v_subsite);
  end if;

  if v_point = 'raw_water' then
    return concat_ws(' · ', 'Chlorine Refill', 'Raw Water', v_subsite);
  end if;

  if v_point = 'product_water' then
    return concat_ws(' · ', 'Chlorine Refill', 'Product Water', v_subsite);
  end if;

  return concat_ws(' · ', 'Chlorine Refill', coalesce(v_subsite, 'Dosing Drum'));
end $$;

create or replace function public.build_bag_filter_note(
  p_kind text,
  p_micron text,
  p_new_count integer,
  p_washed_count integer,
  p_washed_returned_count integer,
  p_details jsonb
) returns text
language plpgsql immutable set search_path = public as $$
declare
  v_loc text := format_bag_filter_housing_label(p_details);
  v_title text;
  v_counts text;
begin
  if p_kind = 'washed_restocked' then
    v_title := concat_ws(' · ', 'Bag Filter Washing', v_loc);
    return format('%s (%s µm · +%s restocked)', v_title, p_micron, p_washed_returned_count);
  end if;

  v_title := concat_ws(' · ', 'Bag Filter Replacement', v_loc);
  if p_kind = 'washed_installed' then
    v_counts := p_washed_count || ' washed';
    if coalesce(p_new_count, 0) > 0 then
      v_counts := v_counts || ', ' || p_new_count || ' new';
    end if;
  else
    v_counts := p_new_count || ' new';
    if coalesce(p_washed_count, 0) > 0 then
      v_counts := v_counts || ', ' || p_washed_count || ' washed';
    end if;
  end if;

  return format('%s (%s µm · %s)', v_title, p_micron, v_counts);
end $$;

create or replace function public.build_chemical_dosing_note(
  p_code text,
  p_raw_amount numeric,
  p_raw_unit text,
  p_kg numeric
) returns text
language plpgsql immutable set search_path = public as $$
declare
  v_unit text := lower(btrim(coalesce(p_raw_unit, '')));
  v_qty_text text;
  v_label text := case when p_code = 'POLYMER_CATIONIC' then 'Polymer Dosing' else 'PAC Dosing' end;
begin
  if p_raw_amount is not null then
    v_qty_text := format_consumable_qty_text(p_raw_amount);
    if v_unit in ('sack', 'sacks', 'bag', 'bags') then
      return v_label || ' · ' || v_qty_text || case when p_raw_amount = 1 then ' sack' else ' sacks' end;
    end if;
    if p_code = 'POLYMER_CATIONIC' and v_unit in ('g', 'gram', 'grams', 'gm') then
      return v_label || ' · ' || v_qty_text || ' g';
    end if;
  end if;
  return v_label || ' · ' || format_consumable_qty_text(p_kg) || ' kg';
end $$;

create or replace function public.build_chlorine_reagent_note(
  p_activity_type text,
  p_details jsonb,
  p_site_or_well text,
  p_resolved_site text
) returns text
language plpgsql immutable set search_path = public as $$
declare
  v_source text;
  v_context text;
  v_subsite text := nullif(btrim(coalesce(p_site_or_well, '')), '');
  v_sample_point text := nullif(btrim(coalesce(p_details->>'samplePoint', '')), '');
  v_cl2 text := nullif(btrim(coalesce(p_details->>'chlorineResidual', '')), '');
  v_tc jsonb := case when jsonb_typeof(p_details->'tankCleaning') = 'object' then p_details->'tankCleaning' else '{}'::jsonb end;
  v_tank_id text := nullif(btrim(coalesce(v_tc->>'tankId', '')), '');
  v_cl2_pre text := nullif(btrim(coalesce(v_tc->>'chlorinePre', '')), '');
  v_cl2_post text := nullif(btrim(coalesce(v_tc->>'chlorinePost', '')), '');
  v_point text := lower(btrim(coalesce(p_details->>'chlorinationPoint', '')));
  v_method text := lower(btrim(coalesce(p_details->>'dosingMethod', '')));
  v_reading text;
  v_base text;
begin
  if v_subsite is not null
     and p_resolved_site is not null
     and lower(regexp_replace(v_subsite, '\s+', ' ', 'g')) = lower(regexp_replace(p_resolved_site, '\s+', ' ', 'g')) then
    v_subsite := null;
  end if;

  if v_sample_point is not null
     and p_resolved_site is not null
     and lower(regexp_replace(v_sample_point, '\s+', ' ', 'g')) = lower(regexp_replace(p_resolved_site, '\s+', ' ', 'g')) then
    v_sample_point := null;
  end if;

  case p_activity_type
    when 'water_sampling' then
      v_source := 'Water Sampling';
      v_context := coalesce(v_sample_point, v_subsite);
      if v_cl2 is not null then
        v_reading := 'Cl₂: ' || v_cl2 || ' mg/L';
      end if;
    when 'pump_monitoring' then
      v_source := 'Pump Monitoring';
      v_context := v_subsite;
      if v_cl2 is not null then
        v_reading := 'Cl₂: ' || v_cl2 || ' mg/L';
      end if;
    when 'chlorine_refill' then
      v_source := case when v_method = 'direct_manual' then 'Direct Chlorination' else 'Chlorine Refill' end;
      v_context := case
        when v_method = 'direct_manual' then nullif(btrim(coalesce(p_details->>'directTarget', '')), '')
        when v_point = 'raw_water' then 'Raw Water'
        when v_point = 'product_water' then 'Product Water'
        when v_point = 'both' then 'Raw & Product'
        else v_subsite
      end;
      if v_cl2 is not null then
        v_reading := 'Cl₂: ' || v_cl2 || ' mg/L';
      end if;
    when 'tank_cleaning' then
      v_source := 'Tank Cleaning';
      v_context := coalesce(v_tank_id, v_subsite);
      if v_cl2_pre is not null and v_cl2_post is not null then
        v_reading := 'Pre: ' || v_cl2_pre || ', Post: ' || v_cl2_post || ' mg/L';
      elsif v_cl2_post is not null then
        v_reading := 'Post Cl₂: ' || v_cl2_post || ' mg/L';
      elsif v_cl2_pre is not null then
        v_reading := 'Pre Cl₂: ' || v_cl2_pre || ' mg/L';
      end if;
    else
      v_source := 'Chlorine Residual Check';
      v_context := v_subsite;
      if v_cl2 is not null then
        v_reading := 'Cl₂: ' || v_cl2 || ' mg/L';
      end if;
  end case;

  v_base := concat_ws(' · ', 'DPD Test', v_source, v_context);
  if v_reading is not null then
    return v_base || ' (' || v_reading || ')';
  end if;
  return v_base;
end $$;

-- 1. Update sync_consumable_chlorine_refill() -----------------------------------------------------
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
  v_note text;
begin
  v_date := coalesce(p_act.activity_date, current_date);
  v_site := resolve_inventory_site_name(p_act.organization_id, p_act.site_or_well);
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
    v_note := build_chlorine_refill_note(p_act.details, p_act.site_or_well, v_site);
    insert into consumable_movements (
      organization_id, item_id, site_name, movement_type, quantity_delta,
      movement_date, activity_id, notes, created_by
    ) values (
      p_act.organization_id, v_item_id, v_site, 'activity_usage', -v_qty,
      v_date, p_act.id, v_note, p_act.logged_by
    );
  end if;
end $$;

revoke all on function sync_consumable_chlorine_refill(daily_activities) from public, anon, authenticated;
grant execute on function sync_consumable_chlorine_refill(daily_activities) to service_role;

-- 2. Update sync_consumable_bag_filter() ----------------------------------------------------------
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
        build_bag_filter_note('new_installed', v_micron, v_new_count, v_washed_count, v_washed_returned_count, p_act.details),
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
      build_bag_filter_note('washed_installed', v_micron, v_new_count, v_washed_count, v_washed_returned_count, p_act.details),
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
      build_bag_filter_note('washed_restocked', v_micron, v_new_count, v_washed_count, v_washed_returned_count, p_act.details),
      p_act.logged_by
    );
  end if;
end $$;

revoke all on function sync_consumable_bag_filter(daily_activities) from public, anon, authenticated;
grant execute on function sync_consumable_bag_filter(daily_activities) to service_role;

-- 3. Update sync_consumable_chemical_dosing() -----------------------------------------------------
create or replace function sync_consumable_chemical_dosing(p_act daily_activities) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_site text;
  v_date date;
  v_pac_raw numeric;
  v_poly_raw numeric;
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

  v_pac_raw := parse_positive_consumable_qty(p_act.details->>'pacAmount');
  if v_pac_raw is not null then
    v_pac_unit := lower(btrim(coalesce(p_act.details->>'pacUnit', 'kg')));
    v_pac_kg := case
      when v_pac_unit in ('sack', 'sacks', 'bag', 'bags') then round(v_pac_raw * 25, 3)
      else v_pac_raw
    end;
  else
    v_pac_kg := parse_positive_consumable_qty(p_act.details->>'pacKg');
  end if;

  v_poly_raw := parse_positive_consumable_qty(p_act.details->>'polymerAmount');
  if v_poly_raw is not null then
    v_poly_unit := lower(btrim(coalesce(p_act.details->>'polymerUnit', 'kg')));
    v_poly_kg := case
      when v_poly_unit in ('sack', 'sacks', 'bag', 'bags') then round(v_poly_raw * 25, 3)
      when v_poly_unit in ('g', 'gram', 'grams', 'gm') then round(v_poly_raw / 1000, 3)
      when v_poly_unit in ('kg', 'kgs', 'kilogram', 'kilograms') then v_poly_raw
      else null
    end;
    if v_poly_kg is null then
      raise exception 'Unsupported polymer unit "%": use kg, g, or sacks/bags', v_poly_unit
        using errcode = '22023';
    end if;
    if v_poly_kg <= 0 then
      raise exception 'Polymer (Cationic) quantity must be at least 1 g'
        using errcode = '22023';
    end if;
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
        v_date, p_act.id,
        build_chemical_dosing_note('PAC', v_pac_raw, v_pac_unit, v_pac_kg),
        p_act.logged_by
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
        v_date, p_act.id,
        build_chemical_dosing_note('POLYMER_CATIONIC', v_poly_raw, v_poly_unit, v_poly_kg),
        p_act.logged_by
      );
    end if;
  end if;
end $$;

revoke all on function sync_consumable_chemical_dosing(daily_activities) from public, anon, authenticated;
grant execute on function sync_consumable_chemical_dosing(daily_activities) to service_role;

-- 4. Update sync_consumable_chlorine_reagent() ----------------------------------------------------
create or replace function sync_consumable_chlorine_reagent(p_act daily_activities) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_site text;
  v_date date;
  v_sachets_raw text;
  v_sachets int;
  v_item_id uuid;
  v_note text;
begin
  v_sachets_raw := nullif(btrim(coalesce(
    p_act.details->>'chlorineReagentSachets',
    p_act.details->'tankCleaning'->>'chlorineReagentSachets',
    ''
  )), '');

  if v_sachets_raw is null or v_sachets_raw !~ '^\d+$' then
    return;
  end if;

  v_sachets := v_sachets_raw::int;
  if v_sachets <= 0 then
    return;
  end if;

  v_date := coalesce(p_act.activity_date, current_date);
  v_site := resolve_inventory_site_name(p_act.organization_id, p_act.site_or_well);
  if v_site is null then
    raise warning 'CHLORINE_REAGENT deduction skipped for activity %: site "%" does not resolve to an inventory site',
      p_act.id, coalesce(p_act.site_or_well, '');
    return;
  end if;

  select id into v_item_id
    from consumable_items
    where organization_id = p_act.organization_id and code = 'CHLORINE_REAGENT'
    limit 1;

  if v_item_id is null then
    raise warning 'CHLORINE_REAGENT deduction skipped for activity %: item is not set up for the organization', p_act.id;
    return;
  end if;

  v_note := build_chlorine_reagent_note(p_act.activity_type, p_act.details, p_act.site_or_well, v_site);

  insert into consumable_movements (
    organization_id, item_id, site_name, movement_type, quantity_delta,
    movement_date, activity_id, notes, created_by
  ) values (
    p_act.organization_id, v_item_id, v_site, 'activity_usage', -v_sachets,
    v_date, p_act.id, v_note, p_act.logged_by
  );
end $$;

revoke all on function sync_consumable_chlorine_reagent(daily_activities) from public, anon, authenticated;
grant execute on function sync_consumable_chlorine_reagent(daily_activities) to service_role;

-- 5. Update sync_consumable_fuel_activity() -------------------------------------------------------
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
  v_stop_raw_site text;
  v_stop_site text;
  v_stop_subsite text;
  v_stop_qty numeric;
  v_stop_container text;
  v_genset_no text;
  v_subsite text;
  v_hrs text;
  v_container text;
  v_plate text;
  v_driver text;
  v_supplier text;
begin
  v_date := coalesce(p_act.activity_date, current_date);
  v_site := resolve_inventory_site_name(p_act.organization_id, p_act.site_or_well);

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
      if p_act.genset_id is not null then
        select nullif(btrim(g.control_no), '') into v_genset_no
          from gensets g
          where g.id = p_act.genset_id;
      end if;
      v_subsite := nullif(btrim(coalesce(p_act.site_or_well, '')), '');
      if v_subsite is not null
         and lower(regexp_replace(v_subsite, '\s+', ' ', 'g')) = lower(regexp_replace(v_site, '\s+', ' ', 'g')) then
        v_subsite := null;
      end if;
      v_hrs := nullif(btrim(coalesce(p_act.details->>'hourMeterReading', '')), '');
      insert into consumable_movements (
        organization_id, item_id, site_name, movement_type, quantity_delta,
        movement_date, activity_id, notes, created_by
      ) values (
        p_act.organization_id, v_item_id, v_site, 'activity_usage', -v_qty,
        v_date, p_act.id,
        concat_ws(
          ' · ',
          'Genset Fuel Refill',
          v_genset_no,
          v_subsite,
          case when v_hrs is not null then v_hrs || ' hrs' end
        ),
        p_act.logged_by
      );
    end if;
    return;
  end if;

  if p_act.activity_type = 'genset_fuel_distribution' then
    v_container := nullif(btrim(coalesce(p_act.details->>'containerDescription', '')), '');
    v_plate := nullif(btrim(coalesce(p_act.details->>'plateNumber', '')), '');
    v_driver := nullif(btrim(coalesce(p_act.details->>'driverName', '')), '');
    if jsonb_typeof(p_act.details->'fuelDistributions') = 'array' then
      for v_stop in select * from jsonb_array_elements(p_act.details->'fuelDistributions') loop
        v_stop_raw_site := nullif(btrim(coalesce(v_stop->>'destinationSite', '')), '');
        v_stop_site := resolve_inventory_site_name(p_act.organization_id, v_stop_raw_site);
        v_stop_qty := parse_positive_consumable_qty(v_stop->>'liters');
        if v_stop_site is not null and v_stop_qty is not null then
          v_stop_subsite := case
            when v_stop_raw_site is not null
                 and lower(regexp_replace(v_stop_raw_site, '\s+', ' ', 'g')) <> lower(regexp_replace(v_stop_site, '\s+', ' ', 'g'))
              then v_stop_raw_site
            else null
          end;
          v_stop_container := coalesce(nullif(btrim(coalesce(v_stop->>'containerNote', '')), ''), v_container);
          insert into consumable_movements (
            organization_id, item_id, site_name, movement_type, quantity_delta,
            movement_date, activity_id, notes, created_by
          ) values (
            p_act.organization_id, v_item_id, v_stop_site, 'activity_delivery', v_stop_qty,
            v_date, p_act.id,
            concat_ws(' · ', 'Fuel Distribution', v_stop_subsite, v_stop_container, v_plate, v_driver),
            p_act.logged_by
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
      v_supplier := nullif(btrim(coalesce(p_act.details->>'supplierStation', '')), '');
      v_container := nullif(btrim(coalesce(p_act.details->>'containerDescription', '')), '');
      insert into consumable_movements (
        organization_id, item_id, site_name, movement_type, quantity_delta,
        movement_date, activity_id, reference_no, notes, created_by
      ) values (
        p_act.organization_id, v_item_id, v_site, 'activity_delivery', v_qty,
        v_date, p_act.id, v_receipt,
        concat_ws(' · ', 'Fuel Purchase', v_supplier, v_container),
        p_act.logged_by
      );
    end if;
  end if;
end $$;

revoke all on function sync_consumable_fuel_activity(daily_activities) from public, anon, authenticated;
grant execute on function sync_consumable_fuel_activity(daily_activities) to service_role;

-- 6. Update sync_consumable_stock_transfer() ------------------------------------------------------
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
  v_pack_desc text;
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

      v_pack_desc := format_transfer_pack_label(v_raw_qty, v_pack_unit, v_pack_factor);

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
          concat_ws(' · ', 'Transfer → ' || v_dest, v_pack_desc, v_vehicle, v_driver),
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
          concat_ws(' · ', 'Transfer ← ' || v_site, v_pack_desc, v_vehicle, v_driver),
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

-- 7. Keep genset_id updates in sync for fuel refill notes -----------------------------------------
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
       and new.genset_id is not distinct from old.genset_id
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
    'genset_fuel_purchase',
    'water_sampling',
    'pump_monitoring',
    'tank_cleaning'
  ) then
    return new;
  end if;

  perform seed_default_consumables(new.organization_id);

  case new.activity_type
    when 'chlorine_refill' then
      perform sync_consumable_chlorine_refill(new);
      perform sync_consumable_chlorine_reagent(new);
    when 'chemical_dosing' then
      perform sync_consumable_chemical_dosing(new);
    when 'bag_filter_replacement' then
      perform sync_consumable_bag_filter(new);
    when 'stock_transfer' then
      perform sync_consumable_stock_transfer(new);
    when 'water_sampling', 'pump_monitoring', 'tank_cleaning' then
      perform sync_consumable_chlorine_reagent(new);
    else
      perform sync_consumable_fuel_activity(new);
  end case;

  return new;
end $$;

-- 8. Idempotent backfill for existing historical auto-synced rows ---------------------------------
do $$
declare
  v_row record;
  v_new_note text;
  v_micron text;
  v_new_cnt integer;
  v_washed_cnt integer;
  v_washed_ret_cnt integer;
  v_raw_amt numeric;
  v_genset_no text;
  v_subsite text;
  v_hrs text;
  v_stop jsonb;
  v_stop_raw_site text;
  v_stop_site text;
  v_stop_subsite text;
  v_stop_container text;
  v_container text;
  v_plate text;
  v_driver text;
  v_supplier text;
  v_line jsonb;
  v_pack_unit text;
  v_pack_factor numeric;
  v_pack_desc text;
  v_peer_site text;
begin
  for v_row in
    select
      cm.id as movement_id,
      cm.site_name,
      cm.movement_type,
      cm.quantity_delta,
      cm.transfer_group_id,
      ci.code as item_code,
      a.organization_id,
      a.activity_type,
      a.site_or_well,
      a.genset_id,
      coalesce(a.details, '{}'::jsonb) as details
    from consumable_movements cm
    join daily_activities a on a.id = cm.activity_id
    join consumable_items ci on ci.id = cm.item_id
    where cm.activity_id is not null
      and (cm.notes is null or cm.notes like 'Auto from %')
  loop
    v_new_note := null;

    if v_row.item_code = 'CHLORINE_REAGENT'
       and v_row.activity_type in ('water_sampling', 'pump_monitoring', 'chlorine_refill', 'tank_cleaning') then
      v_new_note := build_chlorine_reagent_note(
        v_row.activity_type, v_row.details, v_row.site_or_well, v_row.site_name
      );

    elsif v_row.activity_type = 'chlorine_refill'
          and v_row.item_code in ('CHLORINE_GRAN', 'CHLORINE_LIQ') then
      v_new_note := build_chlorine_refill_note(
        v_row.details, v_row.site_or_well, v_row.site_name
      );

    elsif v_row.activity_type = 'bag_filter_replacement' then
      v_micron := coalesce(
        nullif(regexp_replace(btrim(coalesce(v_row.details->>'micronRating', '')), '[^0-9]', '', 'g'), ''),
        case
          when v_row.item_code like 'BAG_FILTER_5UM%' then '5'
          when v_row.item_code like 'BAG_FILTER_50UM%' then '50'
          when v_row.item_code like 'BAG_FILTER_100UM%' then '100'
          when v_row.item_code like 'BAG_FILTER_150UM%' then '150'
          else '5'
        end
      );
      v_new_cnt := case
        when btrim(coalesce(v_row.details->>'newCount', '')) ~ '^[0-9]+$' then (v_row.details->>'newCount')::integer
        else 0
      end;
      v_washed_cnt := case
        when btrim(coalesce(v_row.details->>'washedCount', '')) ~ '^[0-9]+$' then (v_row.details->>'washedCount')::integer
        else 0
      end;
      v_washed_ret_cnt := case
        when btrim(coalesce(v_row.details->>'washedReturnedCount', '')) ~ '^[0-9]+$' then (v_row.details->>'washedReturnedCount')::integer
        else 0
      end;

      if v_row.item_code like '%_WASHED' and v_row.movement_type = 'activity_delivery' then
        v_new_note := build_bag_filter_note(
          'washed_restocked', v_micron, v_new_cnt, v_washed_cnt,
          greatest(v_washed_ret_cnt, abs(v_row.quantity_delta)::integer), v_row.details
        );
      elsif v_row.item_code like '%_WASHED' then
        v_new_note := build_bag_filter_note(
          'washed_installed', v_micron, v_new_cnt,
          greatest(v_washed_cnt, abs(v_row.quantity_delta)::integer), v_washed_ret_cnt, v_row.details
        );
      else
        v_new_note := build_bag_filter_note(
          'new_installed', v_micron,
          greatest(v_new_cnt, abs(v_row.quantity_delta)::integer), v_washed_cnt, v_washed_ret_cnt, v_row.details
        );
      end if;

    elsif v_row.activity_type = 'chemical_dosing'
          and v_row.item_code in ('PAC', 'POLYMER_CATIONIC') then
      if v_row.item_code = 'PAC' then
        v_raw_amt := parse_positive_consumable_qty(v_row.details->>'pacAmount');
        v_new_note := build_chemical_dosing_note(
          'PAC', v_raw_amt, v_row.details->>'pacUnit', abs(v_row.quantity_delta)
        );
      else
        v_raw_amt := parse_positive_consumable_qty(v_row.details->>'polymerAmount');
        v_new_note := build_chemical_dosing_note(
          'POLYMER_CATIONIC', v_raw_amt, v_row.details->>'polymerUnit', abs(v_row.quantity_delta)
        );
      end if;

    elsif v_row.activity_type = 'genset_fuel_refill' then
      v_genset_no := null;
      if v_row.genset_id is not null then
        select nullif(btrim(g.control_no), '') into v_genset_no
          from gensets g
          where g.id = v_row.genset_id;
      end if;
      v_subsite := nullif(btrim(coalesce(v_row.site_or_well, '')), '');
      if v_subsite is not null
         and lower(regexp_replace(v_subsite, '\s+', ' ', 'g')) = lower(regexp_replace(v_row.site_name, '\s+', ' ', 'g')) then
        v_subsite := null;
      end if;
      v_hrs := nullif(btrim(coalesce(v_row.details->>'hourMeterReading', '')), '');
      v_new_note := concat_ws(
        ' · ',
        'Genset Fuel Refill',
        v_genset_no,
        v_subsite,
        case when v_hrs is not null then v_hrs || ' hrs' end
      );

    elsif v_row.activity_type = 'genset_fuel_distribution' then
      v_container := nullif(btrim(coalesce(v_row.details->>'containerDescription', '')), '');
      v_plate := nullif(btrim(coalesce(v_row.details->>'plateNumber', '')), '');
      v_driver := nullif(btrim(coalesce(v_row.details->>'driverName', '')), '');
      v_stop_subsite := null;
      v_stop_container := v_container;
      if jsonb_typeof(v_row.details->'fuelDistributions') = 'array' then
        for v_stop in select * from jsonb_array_elements(v_row.details->'fuelDistributions') loop
          v_stop_raw_site := nullif(btrim(coalesce(v_stop->>'destinationSite', '')), '');
          v_stop_site := resolve_inventory_site_name(v_row.organization_id, v_stop_raw_site);
          if v_stop_site is not null
             and lower(regexp_replace(v_stop_site, '\s+', ' ', 'g')) = lower(regexp_replace(v_row.site_name, '\s+', ' ', 'g'))
             and parse_positive_consumable_qty(v_stop->>'liters') = v_row.quantity_delta then
            if v_stop_raw_site is not null
               and lower(regexp_replace(v_stop_raw_site, '\s+', ' ', 'g')) <> lower(regexp_replace(v_stop_site, '\s+', ' ', 'g')) then
              v_stop_subsite := v_stop_raw_site;
            end if;
            v_stop_container := coalesce(nullif(btrim(coalesce(v_stop->>'containerNote', '')), ''), v_container);
            exit;
          end if;
        end loop;
      end if;
      v_new_note := concat_ws(' · ', 'Fuel Distribution', v_stop_subsite, v_stop_container, v_plate, v_driver);

    elsif v_row.activity_type = 'genset_fuel_purchase' then
      v_supplier := nullif(btrim(coalesce(v_row.details->>'supplierStation', '')), '');
      v_container := nullif(btrim(coalesce(v_row.details->>'containerDescription', '')), '');
      v_new_note := concat_ws(' · ', 'Fuel Purchase', v_supplier, v_container);

    elsif v_row.activity_type = 'stock_transfer'
          and v_row.movement_type in ('transfer_out', 'transfer_in') then
      v_plate := nullif(btrim(coalesce(v_row.details->>'vehicleOrPlate', '')), '');
      v_driver := nullif(btrim(coalesce(v_row.details->>'driverOrCourier', '')), '');
      v_pack_desc := null;
      if jsonb_typeof(v_row.details->'items') = 'array' then
        for v_line in select * from jsonb_array_elements(v_row.details->'items') loop
          if upper(btrim(coalesce(v_line->>'itemCode', ''))) = v_row.item_code then
            v_raw_amt := parse_positive_consumable_qty(v_line->>'quantity');
            v_pack_unit := nullif(btrim(coalesce(v_line->>'packUnit', '')), '');
            if v_raw_amt is not null and v_pack_unit is not null then
              select factor into v_pack_factor
                from consumable_pack_sizes
                where item_code = v_row.item_code and pack_unit = v_pack_unit
                limit 1;
              if v_pack_factor is not null and round(v_raw_amt * v_pack_factor, 3) = abs(v_row.quantity_delta) then
                v_pack_desc := format_transfer_pack_label(v_raw_amt, v_pack_unit, v_pack_factor);
                exit;
              end if;
            end if;
          end if;
        end loop;
      end if;

      v_peer_site := null;
      if v_row.transfer_group_id is not null then
        select cm2.site_name into v_peer_site
          from consumable_movements cm2
          where cm2.transfer_group_id = v_row.transfer_group_id
            and cm2.id <> v_row.movement_id
            and cm2.movement_type <> v_row.movement_type
          limit 1;
      end if;

      if v_row.movement_type = 'transfer_out' then
        v_peer_site := coalesce(v_peer_site, nullif(btrim(coalesce(v_row.details->>'destinationSite', '')), ''));
        if v_peer_site is not null then
          v_new_note := concat_ws(' · ', 'Transfer → ' || v_peer_site, v_pack_desc, v_plate, v_driver);
        end if;
      else
        v_peer_site := coalesce(v_peer_site, nullif(btrim(coalesce(v_row.site_or_well, v_row.details->>'sourceSite', '')), ''));
        if v_peer_site is not null then
          v_new_note := concat_ws(' · ', 'Transfer ← ' || v_peer_site, v_pack_desc, v_plate, v_driver);
        end if;
      end if;
    end if;

    if v_new_note is not null then
      update consumable_movements
        set notes = v_new_note
        where id = v_row.movement_id;
    end if;
  end loop;
end $$;

-- 9. Register migration 089 probes in setup_health_probes -----------------------------------------
insert into public.setup_health_probes (migration_num, object_name, probe_kind, spec)
values
  (89, 'enriched consumable movement notes', 'all',
    '{"checks":[
      {"kind":"function_exists","spec":{"function":"build_bag_filter_note"}},
      {"kind":"function_exists","spec":{"function":"build_chlorine_refill_note"}},
      {"kind":"function_def_ilike","spec":{"function":"sync_consumable_bag_filter","pattern":"%build_bag_filter_note%"}},
      {"kind":"function_def_ilike","spec":{"function":"sync_consumable_chlorine_refill","pattern":"%build_chlorine_refill_note%"}}
    ]}'::jsonb)
on conflict (migration_num, object_name) do update
set probe_kind = excluded.probe_kind,
    spec = excluded.spec;
