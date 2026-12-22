-- 101: mark pressure monitoring points at the far end of the pipe network.
-- Far-end points are listed first in the Pressure Monitor and are checked daily on the Today page.
alter table public.pm_locations
  add column if not exists pressure_far_end boolean not null default false;

insert into public.setup_health_probes(migration_num, object_name, probe_kind, spec)
values (101, 'pm_locations.pressure_far_end','column_exists','{"table":"pm_locations","column":"pressure_far_end"}')
on conflict (migration_num,object_name) do update set probe_kind=excluded.probe_kind, spec=excluded.spec;
