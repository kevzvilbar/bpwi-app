-- 057: Pavia Plant Configurable Meter Names, Custom Metering Points & Belcy Bldg. Meter (1" Commercial)
--  1. Allow Admins & Department Heads to rename any built-in Pavia Plant meter (`meter_labels`) and
--     define additional cumulative metering points (`custom_meters`) inside `pavia_plant_config`.
--  2. Add `belcy_meter_serial` on `pavia_plant_config` and optional `belcy_commercial_m3` +
--     `custom_meter_readings` JSONB on `pavia_plant_daily_readings` (located after Product Tanks 1-4
--     and before the 10-in Distribution / Mother Water Meter).
--  3. Harden `guard_pavia_daily_reading_row()` to validate non-negative numeric custom meter readings.

-- 1. Extend pavia_plant_config with editable meter labels, Belcy serial & custom metering points ---
alter table pavia_plant_config
  add column if not exists belcy_meter_serial text,
  add column if not exists meter_labels jsonb not null default '{}'::jsonb,
  add column if not exists custom_meters jsonb not null default '[]'::jsonb;

alter table pavia_plant_config drop constraint if exists pavia_plant_config_meter_labels_obj_chk;
alter table pavia_plant_config
  add constraint pavia_plant_config_meter_labels_obj_chk
  check (jsonb_typeof(meter_labels) = 'object');

alter table pavia_plant_config drop constraint if exists pavia_plant_config_custom_meters_arr_chk;
alter table pavia_plant_config
  add constraint pavia_plant_config_custom_meters_arr_chk
  check (jsonb_typeof(custom_meters) = 'array');

-- 2. Extend pavia_plant_daily_readings with optional Belcy Commercial Meter & custom meter values ---
alter table pavia_plant_daily_readings
  add column if not exists belcy_commercial_m3 numeric(14, 3),
  add column if not exists custom_meter_readings jsonb not null default '{}'::jsonb;

alter table pavia_plant_daily_readings drop constraint if exists pavia_plant_daily_readings_belcy_chk;
alter table pavia_plant_daily_readings
  add constraint pavia_plant_daily_readings_belcy_chk
  check (belcy_commercial_m3 is null or belcy_commercial_m3 >= 0);

alter table pavia_plant_daily_readings drop constraint if exists pavia_plant_daily_readings_custom_obj_chk;
alter table pavia_plant_daily_readings
  add constraint pavia_plant_daily_readings_custom_obj_chk
  check (jsonb_typeof(custom_meter_readings) = 'object');

-- 3. Update guard_pavia_daily_reading_row() preserving role guards & search_path -------------------
create or replace function guard_pavia_daily_reading_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_entry record;
  v_num numeric;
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

  if new.custom_meter_readings is null then
    new.custom_meter_readings := '{}'::jsonb;
  end if;

  if jsonb_typeof(new.custom_meter_readings) <> 'object' then
    raise exception 'custom_meter_readings must be a JSON object.' using errcode = '22023';
  end if;

  for v_entry in select key, value from jsonb_each(new.custom_meter_readings) loop
    if jsonb_typeof(v_entry.value) = 'null' then
      continue;
    end if;
    if jsonb_typeof(v_entry.value) <> 'number' then
      raise exception 'Custom meter reading "%" must be a non-negative number.', v_entry.key using errcode = '22023';
    end if;
    v_num := (v_entry.value::text)::numeric;
    if v_num < 0 then
      raise exception 'Custom meter reading "%" must be 0 or greater.', v_entry.key using errcode = '22023';
    end if;
  end loop;

  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  return new;
end $$;
