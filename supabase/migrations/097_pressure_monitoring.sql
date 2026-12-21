-- Null means an ordinary site. Point management inherits the catalog's RLS.
alter table public.pm_locations add column if not exists pressure_min_psi numeric
  check (pressure_min_psi between 1 and 60 and area_code is not null
         and area_code in ('BAR','LEG','DHP','PRR','PR2') or pressure_min_psi is null);

-- Pin the minimum and area at submission. Rechecking or verifying a reading must
-- never reclassify it against a later configuration.
create or replace function public.stamp_pressure_reading()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
declare point public.pm_locations%rowtype;
begin
  if new.activity_type <> 'pressure_monitoring' then return new; end if;
  if jsonb_typeof(new.details->'pressurePsi') is distinct from 'number'
     or (new.details->>'pressurePsi')::numeric < 0 then
    raise exception 'Enter a pressure of zero or more PSI';
  end if;
  if tg_op = 'UPDATE' and old.activity_type = new.activity_type
     and old.site_or_well = new.site_or_well and old.organization_id = new.organization_id then
    new.details := new.details || jsonb_build_object('pressurePointId', old.details->'pressurePointId',
      'pressureArea', old.details->'pressureArea', 'minimumPsi', old.details->'minimumPsi');
    return new;
  end if;
  select * into point from public.pm_locations
    where organization_id = new.organization_id and is_active and pressure_min_psi is not null
      and lower(trim(name)) = lower(trim(new.site_or_well));
  if not found then raise exception 'Select an active pressure monitoring point'; end if;
  new.details := new.details || jsonb_build_object('pressurePointId', point.id,
    'pressureArea', point.area_code, 'minimumPsi', point.pressure_min_psi);
  return new;
end $$;

drop trigger if exists stamp_pressure_reading on public.daily_activities;
create trigger stamp_pressure_reading before insert or update on public.daily_activities
for each row when (new.activity_type = 'pressure_monitoring') execute function public.stamp_pressure_reading();

insert into public.setup_health_probes(migration_num, object_name, probe_kind, spec)
values (97, 'pm_locations.pressure_min_psi','column_exists','{"table":"pm_locations","column":"pressure_min_psi"}')
on conflict (migration_num,object_name) do update set probe_kind=excluded.probe_kind, spec=excluded.spec;
