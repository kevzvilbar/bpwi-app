-- One active production register per linked well. Configuration is explicit:
-- no legacy spot checks are silently promoted to official readings.
create table if not exists public.well_meters (
  source_id uuid primary key references public.nwrb_sources(id) on delete restrict,
  organization_id uuid not null references public.organizations(id),
  location_id uuid not null unique references public.pm_locations(id),
  multiplier numeric(14,6) not null default 1 check (multiplier > 0 and multiplier < 'Infinity'::numeric),
  target_time time not null
);
create table if not exists public.well_daily_readings (
  activity_id uuid primary key references public.daily_activities(id) on delete cascade,
  source_id uuid not null references public.well_meters(source_id),
  organization_id uuid not null references public.organizations(id),
  reading_date date not null,
  register_value numeric(16,3) not null check (register_value >= 0 and register_value < 'Infinity'::numeric),
  multiplier numeric(14,6) not null,
  serial_no text not null,
  observed_at timestamptz,
  operator_name text,
  status text not null,
  reset_note text,
  correction_reason text,
  history jsonb not null default '[]',
  unique(source_id,reading_date)
);
create table if not exists public.genset_tank_events (
  activity_id uuid primary key references public.daily_activities(id) on delete cascade,
  organization_id uuid not null references public.organizations(id),
  genset_id uuid not null references public.gensets(id),
  event_at timestamptz not null,
  created_at timestamptz not null,
  unit text check (unit in ('L','%')),
  closing numeric,
  added_l numeric not null default 0,
  consumed_l numeric
);
create index if not exists tank_event_order on public.genset_tank_events(genset_id,event_at,created_at);
alter table public.well_meters enable row level security;
alter table public.well_daily_readings enable row level security;
alter table public.genset_tank_events enable row level security;
revoke all on public.well_meters, public.well_daily_readings, public.genset_tank_events from public,anon,authenticated;
grant select on public.well_meters, public.well_daily_readings, public.genset_tank_events to authenticated;
grant insert, update(multiplier,target_time) on public.well_meters to authenticated;
grant update(register_value,correction_reason) on public.well_daily_readings to authenticated;
drop policy if exists meter_read on public.well_meters;
create policy meter_read on public.well_meters for select to authenticated using(organization_id=current_org());
drop policy if exists meter_config on public.well_meters;
create policy meter_config on public.well_meters for all to authenticated
using(organization_id=current_org() and can_manage_nwrb_sources())
with check(organization_id=current_org() and can_manage_nwrb_sources() and exists(
  select 1 from public.nwrb_sources s join public.pm_locations l on l.id=s.location_id
  where s.id=well_meters.source_id and l.id=well_meters.location_id
  and s.organization_id=current_org() and l.organization_id=current_org()
  and s.source_kind='groundwater' and s.is_active and l.is_active));
drop policy if exists daily_read on public.well_daily_readings;
create policy daily_read on public.well_daily_readings for select to authenticated
using(organization_id=current_org() and (can_log_activity() or can_verify_activity()));
drop policy if exists daily_correct on public.well_daily_readings;
create policy daily_correct on public.well_daily_readings for update to authenticated
using(organization_id=current_org() and status='verified' and can_manage_nwrb_sources())
with check(organization_id=current_org() and status='verified' and can_manage_nwrb_sources());
drop policy if exists tank_read on public.genset_tank_events;
create policy tank_read on public.genset_tank_events for select to authenticated
using(organization_id=current_org() and (can_log_activity() or can_verify_activity() or can_manage_gensets()));

-- Corrections preserve the original signed activity and append a revision to the official register.
create or replace function public.review_well_reading() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if pg_trigger_depth()=1 and (not can_manage_nwrb_sources() or old.status <> 'verified'
    or nullif(trim(new.correction_reason),'') is null or new.register_value=old.register_value) then
    raise exception 'A verified reading, changed value and correction reason are required';
  end if;
  if new.register_value is distinct from old.register_value then
    new.history := old.history || jsonb_build_array(jsonb_build_object(
      'from',old.register_value,'to',new.register_value,'by',auth.uid(),'at',now(),
      'reason',coalesce(new.correction_reason,'Original log revised')));
  end if;
  return new;
end $$;
revoke all on function public.review_well_reading() from public,anon,authenticated;
drop trigger if exists review_well_reading on public.well_daily_readings;
create trigger review_well_reading before update on public.well_daily_readings
for each row execute function public.review_well_reading();

-- Never overwrite manual entries or a submitted return. Recompute both sides of a month boundary.
alter table public.nwrb_monthly_readings drop constraint if exists nwrb_monthly_readings_data_source_check;
alter table public.nwrb_monthly_readings add constraint nwrb_monthly_readings_data_source_check
  check(data_source in ('manual','pavia_auto','activity_log','well_auto'));

create or replace function public.compute_well_month(p_source uuid, p_day date) returns void
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  a public.well_daily_readings%rowtype;
  b public.well_daily_readings%rowtype;
  first_day date := date_trunc('month',p_day)::date;
  last_day date; y integer; m integer; n integer;
begin
    perform 1 from public.well_meters where source_id=p_source
      and (auth.uid() is null or organization_id=current_org()) for update;
    if not found then return; end if;
    last_day := (first_day+interval '1 month')::date-1;
    y:=extract(year from first_day); m:=extract(month from first_day);
    if public.nwrb_reading_period_locked(p_source,y,m) then return; end if;
    select * into a from public.well_daily_readings where source_id=p_source and reading_date=first_day-1 and status='verified';
    select * into b from public.well_daily_readings where source_id=p_source and reading_date=last_day and status='verified';
    select count(*) into n from public.well_daily_readings where source_id=p_source
      and reading_date between first_day and last_day and status='verified';
    if a.activity_id is null or b.activity_id is null or exists (
      select 1 from (
        select *, lag(register_value) over(order by reading_date) as prior
        from public.well_daily_readings where source_id=p_source and reading_date between first_day-1 and last_day
      ) d where d.status <> 'verified' or d.serial_no<>a.serial_no or d.multiplier<>a.multiplier
        or d.register_value<d.prior or (d.reading_date>=first_day and d.reset_note is not null)
    ) or exists (select 1 from public.nwrb_meter_replacements where source_id=p_source and date_replaced between first_day and last_day)
    then
      delete from public.nwrb_monthly_readings where source_id=p_source and reading_year=y and reading_month=m and data_source='well_auto';
      return;
    end if;
    insert into public.nwrb_monthly_readings as dest
      (organization_id,source_id,reading_year,reading_month,reading_date,initial_m3,final_m3,consumption_m3,data_source,notes)
    values (a.organization_id,p_source,y,m,last_day,a.register_value*a.multiplier,b.register_value*b.multiplier,
      (b.register_value-a.register_value)*a.multiplier,'well_auto',format('Verified daily register · %s of %s days',n,last_day-first_day+1))
    on conflict (source_id,reading_year,reading_month) do update
      set initial_m3=excluded.initial_m3, final_m3=excluded.final_m3, consumption_m3=excluded.consumption_m3,
          notes=excluded.notes, verified_by=null, verified_at=null, updated_at=now()
      where dest.data_source='well_auto' and (dest.initial_m3,dest.final_m3,dest.notes)
        is distinct from (excluded.initial_m3,excluded.final_m3,excluded.notes);
end $$;
revoke all on function public.compute_well_month(uuid,date) from public,anon,authenticated;

create or replace function public.refresh_well_month() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r public.well_daily_readings%rowtype;
  d date;
begin
  if tg_table_name='nwrb_meter_replacements' then
    if tg_op<>'INSERT' then perform public.compute_well_month(old.source_id,old.date_replaced); end if;
    if tg_op<>'DELETE' then perform public.compute_well_month(new.source_id,new.date_replaced); end if;
  elsif tg_table_name='nwrb_quarterly_submissions' then
    if old.status='submitted' then
      for d in select distinct date_trunc('month',reading_date)::date from public.well_daily_readings
        where source_id=old.source_id and reading_date between old.period_start and old.period_end
      loop
        perform public.compute_well_month(old.source_id,d);
      end loop;
    end if;
  else
    if tg_op='DELETE' then r:=old; else r:=new; end if;
    perform public.compute_well_month(r.source_id,r.reading_date);
    if r.reading_date+1=date_trunc('month',r.reading_date+1)::date then
      perform public.compute_well_month(r.source_id,r.reading_date+1);
    end if;
  end if;
  return null;
end $$;
revoke all on function public.refresh_well_month() from public,anon,authenticated;
drop trigger if exists refresh_well_month on public.well_daily_readings;
create trigger refresh_well_month after insert or update or delete on public.well_daily_readings
for each row execute function public.refresh_well_month();

drop trigger if exists refresh_replaced_month on public.nwrb_meter_replacements;
create trigger refresh_replaced_month after insert or update or delete on public.nwrb_meter_replacements
for each row execute function public.refresh_well_month();
drop trigger if exists refresh_reopened_months on public.nwrb_quarterly_submissions;
create trigger refresh_reopened_months after update or delete on public.nwrb_quarterly_submissions
for each row execute function public.refresh_well_month();

create or replace function public.guard_auto_month() returns trigger
language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  if tg_op='DELETE' then
    if pg_trigger_depth()=1 and old.data_source='well_auto' then
      raise exception 'Use the daily well register to correct an automatic month';
    end if;
    return old;
  end if;
  if pg_trigger_depth()=1 and (new.data_source='well_auto' or (tg_op='UPDATE' and old.data_source='well_auto')) then
    if tg_op='INSERT' or (new.source_id,new.reading_date,new.initial_m3,new.final_m3,new.consumption_m3,new.data_source,new.reading_year,new.reading_month)
      is distinct from (old.source_id,old.reading_date,old.initial_m3,old.final_m3,old.consumption_m3,old.data_source,old.reading_year,old.reading_month) then
      raise exception 'Use the daily well register to correct an automatic month';
    end if;
  elsif tg_op='UPDATE' and old.data_source='well_auto' and new.data_source='activity_log' then
    raise exception 'This month is already generated from daily well readings';
  end if;
  return new;
end $$;
drop trigger if exists guard_auto_month on public.nwrb_monthly_readings;
create trigger guard_auto_month before insert or update or delete on public.nwrb_monthly_readings
for each row execute function public.guard_auto_month();

create or replace function public.sync_field_registers() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  w public.well_meters%rowtype; prior public.well_daily_readings%rowtype; saved public.well_daily_readings%rowtype;
  raw numeric; serial text; reason text; stamp timestamptz; unit_name text; fuel_start numeric; fuel_end numeric; added numeric:=0;
begin
  if new.activity_type not in ('pump_monitoring','genset_monitoring','genset_fuel_refill')
     and (tg_op='INSERT' or old.activity_type not in ('pump_monitoring','genset_monitoring','genset_fuel_refill')) then return null; end if;
  if auth.uid() is not null and new.organization_id is distinct from current_org() then raise exception 'Wrong organization'; end if;
  if tg_op='UPDATE' then
    select * into saved from public.well_daily_readings where activity_id=old.id;
    if saved.activity_id is not null then
      if new.activity_type<>'pump_monitoring' or new.is_sample or new.activity_date<>old.activity_date
        or new.site_or_well is distinct from old.site_or_well or new.details->>'totalizerReading' is null then
        raise exception 'A daily reading cannot be removed or moved by editing a monitoring log';
      end if;
      if (new.details->>'totalizerReading',new.details->>'meterResetNote') is distinct from
         (old.details->>'totalizerReading',old.details->>'meterResetNote') then
        if saved.status='verified' or saved.correction_reason is not null or auth.uid() is distinct from old.logged_by then
          raise exception 'Only the original operator may edit before verification. Correct verified readings in the daily well register';
        end if;
      else
        update public.well_daily_readings set status=new.status, observed_at=new.completed_at
          where activity_id=new.id and (status,observed_at) is distinct from (new.status::text,new.completed_at);
        return null;
      end if;
    end if;
    if old.activity_type in ('genset_monitoring','genset_fuel_refill') then
      delete from public.genset_tank_events where activity_id=old.id;
    end if;
  end if;
  if new.is_sample or new.status='draft' then return null; end if;
  if new.activity_type='pump_monitoring' and new.details->>'totalizerReading' is not null then
    select wm.* into w from public.well_meters wm join public.pm_locations l on l.id=wm.location_id
      join public.nwrb_sources s on s.id=wm.source_id
      where wm.organization_id=new.organization_id and s.organization_id=wm.organization_id and l.organization_id=wm.organization_id
        and s.location_id=l.id and s.is_active and l.is_active
        and lower(trim(l.name))=lower(trim(new.site_or_well)) for update of wm;
    if not found then
      if new.details->>'wellSourceId' is not null then raise exception 'Well meter setup changed. Refresh before saving.'; end if;
      return null;
    end if;
    if saved.activity_id is null and exists(select 1 from public.well_daily_readings
      where source_id=w.source_id and reading_date=new.activity_date and activity_id<>new.id) then
      raise exception 'Conflict: daily meter reading already recorded. Keep the other checks and remove the duplicate reading.';
    end if;
    if new.details->>'wellSourceId' is not null and (new.details->>'wellSourceId')::uuid<>w.source_id then
      raise exception 'Conflict: the well meter changed. Refresh before saving.';
    end if;
    if saved.activity_id is not null then w.multiplier:=saved.multiplier; end if;
    if coalesce((new.details->>'meterMultiplier')::numeric,1)<>w.multiplier then
      raise exception 'Conflict: meter multiplier changed. Refresh before saving.';
    end if;
    select meter_serial_no into serial from public.nwrb_sources where id=w.source_id;
    serial:=coalesce(saved.serial_no,serial,'');
    raw:=(new.details->>'totalizerReading')::numeric;
    reason:=nullif(trim(new.details->>'meterResetNote'),'');
    select * into prior from public.well_daily_readings where source_id=w.source_id
      and reading_date<new.activity_date and status in ('submitted','verified') order by reading_date desc limit 1;
    if raw<prior.register_value and reason is null then raise exception 'Explain the lower register reading or meter replacement'; end if;
    insert into public.well_daily_readings(activity_id,source_id,organization_id,reading_date,register_value,multiplier,serial_no,
      observed_at,operator_name,status,reset_note)
    values(new.id,w.source_id,new.organization_id,new.activity_date,raw,w.multiplier,serial,new.completed_at,
      (select full_name from public.user_profiles where id=new.logged_by),new.status,reason)
    on conflict(activity_id) do update set register_value=excluded.register_value,reset_note=excluded.reset_note,
      observed_at=excluded.observed_at,status=excluded.status;
  elsif new.activity_type in ('genset_monitoring','genset_fuel_refill') and new.status in ('submitted','verified') and new.genset_id is not null then
    if not exists(select 1 from public.gensets where id=new.genset_id and organization_id=new.organization_id) then
      raise exception 'Invalid genset';
    end if;
    stamp:=coalesce(new.completed_at,new.started_at,new.created_at);
    if new.activity_type='genset_fuel_refill' then
      added:=coalesce(public.parse_positive_consumable_qty(new.details->>'litersAdded'),0);
      if added<=0 then return null; end if;
    else
      unit_name:=new.details->>'gensetFuelUnit';
      if unit_name is null or new.details->>'gensetRunMode'='skipped_ran_outage' then return null; end if;
      fuel_start:=(new.details->>'gensetInitialFuel')::numeric;
      fuel_end:=(new.details->>'gensetFinalFuel')::numeric;
      if fuel_end is null and fuel_start is null then return null; end if;
      if fuel_start is null or fuel_end is null or fuel_start<fuel_end or fuel_end<0 or (unit_name='%' and fuel_start>100)
        or fuel_start>='Infinity'::numeric then raise exception 'Check the starting and ending fuel levels. Record refills separately.'; end if;
    end if;
    insert into public.genset_tank_events(activity_id,organization_id,genset_id,event_at,created_at,unit,closing,added_l,consumed_l)
      values(new.id,new.organization_id,new.genset_id,stamp,new.created_at,unit_name,fuel_end,added,
        case when unit_name='L' then fuel_start-fuel_end end);
  end if;
  return null;
end $$;
revoke all on function public.sync_field_registers() from public,anon,authenticated;
drop trigger if exists sync_field_registers on public.daily_activities;
create trigger sync_field_registers after insert or update on public.daily_activities
for each row execute function public.sync_field_registers();

-- Attribute only intervals fully inside the reporting period. A reset, changed meter
-- or missing verification is a gap, never a negative or invented production value.
create or replace view public.well_production_intervals with (security_invoker=true) as
with readings as (
  select d.*,lag(reading_date) over w as prior_date,lag(register_value) over w as prior,
    lag(multiplier) over w as factor,lag(serial_no) over w as serial,lag(status) over w as prior_status
  from public.well_daily_readings d window w as (partition by source_id order by reading_date)
)
select r.organization_id,r.source_id,l.name as site,r.reading_date,r.prior_date,
  case when r.status='verified' and r.prior_status='verified' and r.register_value>=r.prior
    and r.reset_note is null and r.multiplier=r.factor and r.serial_no=r.serial
    and not exists(select 1 from public.nwrb_meter_replacements x where x.source_id=r.source_id
      and x.date_replaced>r.prior_date and x.date_replaced<=r.reading_date)
    then round((r.register_value-r.prior)*r.multiplier,3) end as volume_m3
from readings r join public.well_meters w on w.source_id=r.source_id join public.pm_locations l on l.id=w.location_id;
grant select on public.well_production_intervals to authenticated;

-- A percentage observation cannot be added to a litre refill. Show both until the next measurement.
create or replace view public.genset_tank_balances with (security_invoker=true) as
with levels as (
  select distinct on (genset_id) * from public.genset_tank_events where closing is not null
  order by genset_id,event_at desc,created_at desc,activity_id desc
)
select e.genset_id,l.unit,l.closing,l.event_at as measured_at,
  coalesce(sum(e.added_l) filter(where l.activity_id is null or
    (e.event_at,e.created_at,e.activity_id)>(l.event_at,l.created_at,l.activity_id)),0) as additions_l
from public.genset_tank_events e left join levels l using(genset_id)
group by e.genset_id,l.unit,l.closing,l.event_at,l.created_at,l.activity_id;
grant select on public.genset_tank_balances to authenticated;
insert into public.setup_health_probes(migration_num,object_name,probe_kind,spec) values
(98,'well and tank registers','all','{"checks":[
 {"kind":"column_exists","spec":{"table":"well_daily_readings","column":"register_value"}},
 {"kind":"column_exists","spec":{"table":"genset_tank_events","column":"closing"}},
 {"kind":"function_exists","spec":{"function":"sync_field_registers"}}
]}')
on conflict(migration_num,object_name) do update set spec=excluded.spec;
