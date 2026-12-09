-- 068: Allow grams for Polymer (Cationic) dosing logs
--
-- The Pavia Plant PAC & Polymer Dosing form now lets operators enter polymer in grams as well as kg and
-- sacks/bags (small doses are awkward in kg). `sync_consumable_chemical_dosing()` converts the logged amount
-- to kg before deducting inventory. Before this migration any unit other than sacks/bags was read as kg, so a
-- "g" log would have deducted 1000x too much stock.
--
-- Changes (polymer only; PAC remains kg or sacks/bags):
--   * 'g' / 'gram' / 'grams' / 'gm'  -> amount / 1000 kg
--   * unrecognised polymer units now raise (22023) instead of being silently read as kg
--   * a converted dose below 0.001 kg (under 1 g) raises instead of recording a zero movement
-- The rest of the function body is unchanged from 049. Idempotent (create or replace).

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
      when v_poly_unit in ('g', 'gram', 'grams', 'gm') then round(v_qty / 1000, 3)
      when v_poly_unit in ('kg', 'kgs', 'kilogram', 'kilograms') then v_qty
      else null
    end;
    -- An unrecognised unit must never be silently read as kg (500 "g" would otherwise deduct 500 kg).
    if v_poly_kg is null then
      raise exception 'Unsupported polymer unit "%": use kg, g, or sacks/bags', v_poly_unit
        using errcode = '22023';
    end if;
    -- Stock is tracked to 0.001 kg, so a dose under 1 g would round to zero and record nothing.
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

revoke all on function sync_consumable_chemical_dosing(daily_activities) from public, anon, authenticated;
grant execute on function sync_consumable_chemical_dosing(daily_activities) to service_role;
