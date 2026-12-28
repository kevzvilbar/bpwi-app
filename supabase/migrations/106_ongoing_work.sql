-- Same facility identity as the outage timeline. Keep crew and customer data behind activity RLS.
create or replace function public.facility_site_key(site text) returns text
language sql immutable strict security invoker set search_path = public as $$
  select lower(trim(regexp_replace(site, '[[:space:]]+', ' ', 'g')))
$$;

create index if not exists facility_event_history on public.daily_activities
  (organization_id, public.facility_site_key(site_or_well), completed_at)
  where activity_type='facility_outage' and not is_sample and status <> 'draft';

create or replace function public.facility_status_at(p_day date)
returns table ("activityId" uuid, site text, state text, since timestamptz, cause text)
language sql stable security definer set search_path = public as $$
  select distinct on (public.facility_site_key(a.site_or_well))
    a.id, a.site_or_well,
    case when a.details->>'outageEvent'='shutdown' then 'shutdown'
         when a.details->>'outageCause'='on_genset' then 'on_genset'
         when a.details->>'outageCause'='back_to_grid' then 'on_grid' else 'restored' end,
    coalesce(a.completed_at,a.started_at,a.created_at),
    case when a.details->>'outageCause'='grid_outage' then 'Grid power outage'
         when a.details->>'outageCause'='on_genset' then 'Online under genset'
         when current_role_name() in ('admin','manager','scheduler') then coalesce(a.details->>'outageCauseOther','')
         else '' end
  from public.daily_activities a
  where auth.uid() is not null and current_role_name() in ('admin','manager','scheduler','operator')
    and a.organization_id=current_org() and not a.is_sample and a.status <> 'draft'
    and a.activity_type='facility_outage' and a.details->>'outageEvent' in ('shutdown','restoration')
    and public.facility_site_key(a.site_or_well) <> '' and a.activity_date <= p_day
  order by public.facility_site_key(a.site_or_well), coalesce(a.completed_at,a.started_at,a.created_at) desc,
    a.created_at desc, a.id desc
$$;
revoke all on function public.facility_status_at(date) from public, anon;
grant execute on function public.facility_status_at(date) to authenticated;

-- Serialize even across offline replays and different crews. Check both neighbours for late entries.
create or replace function public.guard_shutdown_sequence() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  k text := public.facility_site_key(new.site_or_well);
  prior_id uuid;
  prior_event text;
  next_event text;
begin
  if new.activity_type <> 'facility_outage' or new.is_sample or new.status='draft'
    or coalesce(k,'')='' then return new; end if;
  if new.details->>'outageEvent' is distinct from 'shutdown' and
     (new.details->>'outageEvent' is distinct from 'restoration' or new.details->>'shutdownActivityId' is null)
    then return new; end if;
  if tg_op='UPDATE' and old.status <> 'draft' and not old.is_sample and old.activity_type=new.activity_type
     and old.details->>'outageEvent'=new.details->>'outageEvent' and public.facility_site_key(old.site_or_well)=k
     and old.completed_at is not distinct from new.completed_at then return new; end if;

  perform pg_advisory_xact_lock(hashtextextended(new.organization_id::text || ':' || k, 0));
  with events as (
    select id, details->>'outageEvent' as kind, coalesce(completed_at,started_at,created_at) as at_time
    from public.daily_activities where organization_id=new.organization_id and id <> new.id
      and activity_type='facility_outage' and not is_sample and status <> 'draft'
      and public.facility_site_key(site_or_well)=k and details->>'outageEvent' in ('shutdown','restoration')
  )
  select (select id from events where at_time < new.completed_at order by at_time desc limit 1),
         (select kind from events where at_time <= new.completed_at order by at_time desc limit 1),
         (select kind from events where at_time >= new.completed_at order by at_time limit 1)
    into prior_id, prior_event, next_event;
  if new.details->>'outageEvent'='restoration' then
    if prior_event is distinct from 'shutdown' or prior_id::text is distinct from new.details->>'shutdownActivityId' then
      raise exception 'This shutdown is no longer active at the selected time. Refresh facility status.' using errcode='23514';
    end if;
    return new;
  end if;
  if prior_event='shutdown' or next_event='shutdown' then
    raise exception 'A shutdown already exists for this period. Log the missing restoration or correct the existing shutdown.' using errcode='23514';
  end if;
  return new;
end $$;
revoke all on function public.guard_shutdown_sequence() from public, anon, authenticated;
drop trigger if exists guard_shutdown_sequence on public.daily_activities;
create trigger guard_shutdown_sequence after insert or update on public.daily_activities
for each row when (new.activity_type='facility_outage') execute function public.guard_shutdown_sequence();

insert into public.setup_health_probes(migration_num, object_name, probe_kind, spec)
values (106, 'daily_activities.guard_shutdown_sequence','trigger_exists',
        '{"table":"daily_activities","trigger":"guard_shutdown_sequence"}')
on conflict (migration_num,object_name) do update set probe_kind=excluded.probe_kind, spec=excluded.spec;

-- Only activities and orders already visible through RLS. Cancellation returns work to dispatch.
create or replace function public.work_needing_follow_up()
returns table (id uuid, activity_date date, site_or_well text, activity_type text)
language sql stable security invoker set search_path=public as $$
  select a.id, a.activity_date, a.site_or_well, a.activity_type
  from public.daily_activities a
  where a.organization_id=current_org() and not a.is_sample and a.status <> 'draft'
    and a.job_order_id is null and a.pm_task_id is null and a.details->>'workOngoing'='true'
    and not exists (select 1 from public.job_orders j where j.organization_id=a.organization_id
      and j.source_activity_id=a.id and not j.is_sample and j.status <> 'cancelled')
  order by a.activity_date, a.id
$$;
revoke all on function public.work_needing_follow_up() from public, anon;
grant execute on function public.work_needing_follow_up() to authenticated;
