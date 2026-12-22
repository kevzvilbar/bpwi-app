-- 101: mark pressure monitoring points at the far end of the pipe network.
-- Far-end points are listed first in the Pressure Monitor and are checked daily on the Today page.
alter table public.pm_locations
  add column if not exists pressure_far_end boolean not null default false;

insert into public.setup_health_probes(migration_num, object_name, probe_kind, spec)
values (101, 'pm_locations.pressure_far_end','column_exists','{"table":"pm_locations","column":"pressure_far_end"}')
on conflict (migration_num,object_name) do update set probe_kind=excluded.probe_kind, spec=excluded.spec;

-- Renaming or merging a site rewrites site_or_well on its logs. That must not restamp
-- old readings with the point's current minimum, so keep the minimum pinned at submission.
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
  if tg_op = 'UPDATE' and old.activity_type = new.activity_type and old.organization_id = new.organization_id
     and old.details ? 'minimumPsi' and current_setting('app.merging_pm_location', true) = 'on' then
    new.details := new.details || jsonb_build_object(
      'pressurePointId', coalesce(to_jsonb(point.id), old.details->'pressurePointId'),
      'pressureArea', coalesce(to_jsonb(point.area_code), old.details->'pressureArea'),
      'minimumPsi', old.details->'minimumPsi');
    return new;
  end if;
  if not found then raise exception 'Select an active pressure monitoring point'; end if;
  new.details := new.details || jsonb_build_object('pressurePointId', point.id,
    'pressureArea', point.area_code, 'minimumPsi', point.pressure_min_psi);
  return new;
end $$;
