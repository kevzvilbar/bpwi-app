-- Shift handover summary. Operators cannot read another crew's raw activity rows.
-- Only fixed equipment keys and the latest recorded dates leave this function.
create index if not exists daily_activities_pavia_history_idx
  on public.daily_activities (organization_id, activity_type, activity_date desc)
  where not is_sample and status in ('submitted', 'verified')
    and lower(btrim(site_or_well)) like 'pavia plant%';

create or replace function public.pavia_shift_history()
returns table (task text, unit_name text, log_date date, finished_at timestamptz)
language sql stable security definer set search_path = pg_catalog, public as $$
  with logs as (
    select a.activity_type, a.activity_date, a.details,
      case when (a.completed_at at time zone 'Asia/Manila')::date = a.activity_date
        then a.completed_at end as finished
    from public.daily_activities a
    where (public.can_log_activity() or public.can_verify_activity())
      and a.organization_id = public.current_org()
      and not a.is_sample and a.status in ('submitted', 'verified')
      and a.activity_date <= (now() at time zone 'Asia/Manila')::date
      and (a.completed_at is null or a.completed_at <= now())
      and lower(btrim(a.site_or_well)) like 'pavia plant%'
      and (lower(btrim(a.site_or_well)) = 'pavia plant'
        or (a.activity_type = 'desludging' and lower(btrim(a.site_or_well)) ~ '^pavia plant (floc tank [123]|clarifier [12])$'))
      and a.activity_type in ('bag_filter_replacement','backwash','chemical_dosing',
        'chlorine_refill','water_sampling','desludging','pump_monitoring')
  ), events as (
    select l.activity_type, l.activity_date, l.finished, equipment.label
    from logs l
    cross join lateral (
      -- Return an unassigned entry only if the installation has no recognized housing.
      select unnest(coalesce(array_agg(distinct upper(trim(h))) filter
        (where trim(h) ~* '^BF([1-9]|1[0-2])$'), array[''])) as label
      from jsonb_array_elements_text(case when jsonb_typeof(l.details->'housings') = 'array'
        then l.details->'housings' else '[]'::jsonb end) as housing(h)
      having l.activity_type = 'bag_filter_replacement'
        and (l.details->>'newCount' ~ '^0*[1-9][0-9]*$' or l.details->>'washedCount' ~ '^0*[1-9][0-9]*$')
      union all
      select case when token ~ '^mmf[-_#]?[1-4]$' then 'MMF ' || right(token, 1) else '' end
      from (
        select regexp_replace(lower(value), '[[:space:]]', '', 'g') as token
        from regexp_split_to_table(
          case when jsonb_typeof(l.details->'filterUnits') = 'array' and l.details->'filterUnits' <> '[]'::jsonb
            then array_to_string(array(select jsonb_array_elements_text(l.details->'filterUnits')), ',')
            else coalesce(nullif(nullif(trim(l.details->>'filterUnits'), ''), '[]'), l.details->>'filterUnit', '') end,
          '(?i)[,;/&]|[[:space:]]+and[[:space:]]+'
        ) as tokens(value)
      ) t
      where l.activity_type = 'backwash' and (token ~ '^mmf[-_#]?[1-4]$'
        or token ~ '^mmf[1-4]-[1-4]$' or token in ('', 'paviaplant', 'mmf', 'multimediafilter', 'mediafilter', 'sandfilter'))
      union all
      select '' where l.activity_type not in ('bag_filter_replacement','backwash')
    ) equipment
  )
  select distinct on (activity_type, label) activity_type, label, activity_date, finished
  from events
  order by activity_type, label, activity_date desc, finished desc nulls last
$$;

revoke all on function public.pavia_shift_history() from public, anon;
grant execute on function public.pavia_shift_history() to authenticated;

insert into public.setup_health_probes (migration_num, object_name, probe_kind, spec)
values (95, 'pavia_shift_history()', 'function_exists', '{"function":"pavia_shift_history"}'::jsonb)
on conflict (migration_num, object_name) do update
set probe_kind = excluded.probe_kind, spec = excluded.spec;
