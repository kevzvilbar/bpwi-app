-- One catalogue. Existing NWRB sources and Pavia configuration retain their own identities.
create table if not exists public.network_meters (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  location_id uuid not null references public.pm_locations(id) on delete cascade,
  name text not null check(length(trim(name)) between 1 and 100),
  purpose text not null check(purpose in ('Bulk','Distribution','Interconnection','Plant','Other')),
  serial_no text, multiplier numeric(14,6) not null default 1 check(multiplier>0 and multiplier<'Infinity'::numeric),
  target_time time, is_active boolean not null default true
);
create unique index if not exists network_meter_name on public.network_meters(location_id,lower(trim(name)));
create unique index if not exists network_meter_serial on public.network_meters(organization_id,lower(trim(serial_no)))
  where nullif(trim(serial_no),'') is not null and is_active;
alter table public.network_meters enable row level security;
revoke all on public.network_meters from public,anon,authenticated;
grant select,insert,update(serial_no,multiplier,target_time,is_active) on public.network_meters to authenticated;
drop policy if exists network_read on public.network_meters;
create policy network_read on public.network_meters for select to authenticated using(organization_id=current_org());
drop policy if exists network_manage on public.network_meters;
create policy network_manage on public.network_meters for all to authenticated
using(organization_id=current_org() and can_manage_nwrb_sources())
with check(organization_id=current_org() and can_manage_nwrb_sources() and exists(
  select 1 from public.pm_locations l where l.id=network_meters.location_id and l.organization_id=current_org() and l.is_active));

insert into public.network_meters(organization_id,location_id,name,purpose)
select l.organization_id,l.id,m.name,m.purpose from public.pm_locations l cross join
(values ('Distribution','Distribution'),('Network A','Interconnection')) m(name,purpose)
where lower(trim(l.name))='wakeboard plant' on conflict do nothing;

create or replace function public.seed_wakeboard_meters() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if lower(trim(new.name))='wakeboard plant' and (auth.uid() is null or new.organization_id=current_org()) then
    insert into network_meters(organization_id,location_id,name,purpose)
    values(new.organization_id,new.id,'Distribution','Distribution'),(new.organization_id,new.id,'Network A','Interconnection')
    on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function public.seed_wakeboard_meters() from public,anon,authenticated;
drop trigger if exists seed_wakeboard_meters on public.pm_locations;
create trigger seed_wakeboard_meters after insert or update of name on public.pm_locations
for each row execute function public.seed_wakeboard_meters();

create or replace view public.meter_registry with (security_invoker=true) as
select w.organization_id,w.location_id,l.name site,'well:'||w.source_id meter_id,'Production'::text name,
  'Production'::text purpose,'m³'::text unit,s.meter_serial_no serial_no,w.multiplier,w.target_time,
  l.is_active and s.is_active and s.location_id=l.id as is_active
from public.well_meters w join public.pm_locations l on l.id=w.location_id
join public.nwrb_sources s on s.id=w.source_id
union all
select n.organization_id,l.id,l.name,'point:'||n.id,n.name,n.purpose,'m³',n.serial_no,n.multiplier,n.target_time,l.is_active and n.is_active
from public.network_meters n join public.pm_locations l on l.id=n.location_id
union all
select l.organization_id,l.id,l.name,'pavia:'||m.key,coalesce(nullif(c.meter_labels->>m.key,''),m.label),
  'Plant',m.unit,m.serial,case when m.key='power_meter_kwh' then coalesce(c.power_meter_multiplier,1) else 1 end,
  coalesce(c.target_reading_time,'08:00'::time),l.is_active
from public.pm_locations l left join public.pavia_plant_config c on c.organization_id=l.organization_id
cross join lateral (
  values ('power_meter_kwh','Power','kWh',c.power_meter_serial),
    ('intake_raw_m3','Intake raw water','m³',c.intake_meter_serial),
    ('pre_mmf_m3','Pre-MMF','m³',c.pre_mmf_meter_serial),
    ('post_bf_product_m3','Post-BF product','m³',c.post_bf_meter_serial),
    ('distribution_m3','Distribution','m³',c.distribution_meter_serial),
    ('belcy_commercial_m3','Belcy commercial','m³',c.belcy_meter_serial),
    ('free_water_m3','Free community water','m³',c.free_water_meter_serial)
  union all
  select x->>'key',x->>'name',coalesce(x->>'unit','m³'),x->>'serial'
  from jsonb_array_elements(c.custom_meters) x where coalesce(x->>'isActive','true')='true' and x->>'key' is not null
) m(key,label,unit,serial)
where lower(trim(l.name))='pavia plant';
grant select on public.meter_registry to authenticated;

-- Stop the standalone editor from creating a second identity for a configured plant or well meter.
create or replace function public.check_meter_identity() returns trigger
language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  if new.is_active and exists (
    select 1 from meter_registry m where m.organization_id=new.organization_id and m.is_active
      and m.meter_id not like 'point:%' and (
        (m.location_id=new.location_id and lower(trim(m.name))=lower(trim(new.name)))
        or lower(trim(m.serial_no))=nullif(lower(trim(new.serial_no)),'')
      )
  ) then raise exception 'A meter with this serial or site name already exists. Use the existing meter.'; end if;
  return new;
end $$;
drop trigger if exists check_meter_identity on public.network_meters;
create trigger check_meter_identity before insert or update on public.network_meters
for each row execute function public.check_meter_identity();

-- Both forms can refer to one day. Never create a second activity for a plant form.
create table if not exists public.meter_days (
  organization_id uuid not null references public.organizations(id),
  meter_id text not null, reading_date date not null,
  register_value numeric(16,3) not null check(register_value>=0 and register_value<'Infinity'::numeric),
  multiplier numeric not null, serial_no text, activity_id uuid unique references public.daily_activities(id) on delete restrict,
  network_id uuid generated always as (case when meter_id like 'point:%' then substr(meter_id,7)::uuid end) stored references public.network_meters(id),
  plant_id uuid references public.pavia_plant_daily_readings(id) on delete restrict,
  status text not null, observed_at timestamptz, operator_name text, reset_note text,
  primary key(organization_id,meter_id,reading_date),
  check(activity_id is not null or plant_id is not null)
);
create index if not exists meter_plant_link on public.meter_days(plant_id);
alter table public.meter_days enable row level security;
revoke all on public.meter_days from public,anon,authenticated;
grant select on public.meter_days to authenticated;
drop policy if exists meter_days_read on public.meter_days;
create policy meter_days_read on public.meter_days for select to authenticated
 using(organization_id=current_org() and (can_log_activity() or can_verify_activity() or can_manage_nwrb_sources()));

create or replace function public.pavia_meter_values(r public.pavia_plant_daily_readings)
returns table(k text,v numeric) language sql stable security invoker set search_path=public,pg_temp as $$
  select key,value::numeric from jsonb_each_text(
    coalesce(r.custom_meter_readings,'{}') || jsonb_build_object(
      'power_meter_kwh',r.power_meter_kwh,'intake_raw_m3',r.intake_raw_m3,'pre_mmf_m3',r.pre_mmf_m3,
      'post_bf_product_m3',r.post_bf_product_m3,'distribution_m3',r.distribution_m3,
      'free_water_m3',r.free_water_m3,'belcy_commercial_m3',r.belcy_commercial_m3))
  where value ~ '^[0-9]+([.][0-9]+)?$';
$$;

insert into public.meter_days(organization_id,meter_id,reading_date,register_value,multiplier,serial_no,plant_id,status,observed_at,operator_name,reset_note)
select r.organization_id,'pavia:'||k,r.reading_date,v,coalesce(m.multiplier,1),m.serial_no,r.id,
  case when r.verified_at is null then 'submitted' else 'verified' end,
  (r.reading_date+r.reading_time) at time zone 'Asia/Manila',u.full_name,
  case when r.meter_reset_flags->k->>'replaced'='true' then 'Replacement' end
from public.pavia_plant_daily_readings r cross join lateral public.pavia_meter_values(r) f
left join public.meter_registry m on m.organization_id=r.organization_id and m.meter_id='pavia:'||k
left join public.user_profiles u on u.id=r.logged_by on conflict do nothing;

create or replace function public.share_pavia_day() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare f record;
begin
  if tg_op<>'INSERT' then
    if auth.uid() is not null and old.organization_id is distinct from current_org() then raise exception 'Wrong organization'; end if;
    if tg_op='DELETE' then
      delete from meter_days where plant_id=old.id and activity_id is null;
      update meter_days set plant_id=null where plant_id=old.id;
      return old;
    end if;
    if (new.organization_id,new.reading_date) is distinct from (old.organization_id,old.reading_date) then
      raise exception 'Cannot move a daily plant reading';
    end if;
  end if;
  if auth.uid() is not null and new.organization_id is distinct from current_org() then raise exception 'Wrong organization'; end if;
  for f in select * from pavia_meter_values(new) order by k loop
    insert into meter_days as d(organization_id,meter_id,reading_date,register_value,multiplier,serial_no,plant_id,status,observed_at,operator_name,reset_note)
    select new.organization_id,'pavia:'||f.k,new.reading_date,f.v,coalesce(m.multiplier,1),m.serial_no,new.id,
      case when new.verified_at is null then 'submitted' else 'verified' end,
      (new.reading_date+new.reading_time) at time zone 'Asia/Manila',(select full_name from user_profiles where id=new.logged_by),
      case when new.meter_reset_flags->f.k->>'replaced'='true' then 'Replacement' end
    from (select 1) a left join meter_registry m on m.organization_id=new.organization_id and m.meter_id='pavia:'||f.k
    on conflict(organization_id,meter_id,reading_date) do update set
      plant_id=new.id,register_value=excluded.register_value,
      status=case when d.activity_id is null then excluded.status else d.status end,
      reset_note=coalesce(excluded.reset_note,case when d.activity_id is not null then d.reset_note end),
      observed_at=case when d.activity_id is null then excluded.observed_at else d.observed_at end
    where (d.activity_id is null and d.plant_id=new.id)
       or (d.activity_id is not null and d.register_value=excluded.register_value and d.status in ('submitted','verified'));
    if not found then raise exception 'Conflict: % already recorded. Reload the plant form to reuse the shared reading.',f.k; end if;
  end loop;
  delete from meter_days d where d.plant_id=new.id and d.activity_id is null
    and not exists(select 1 from pavia_meter_values(new) x where d.meter_id='pavia:'||x.k);
  if exists(select 1 from meter_days d where d.plant_id=new.id and d.activity_id is not null
    and not exists(select 1 from pavia_meter_values(new) x where d.meter_id='pavia:'||x.k)) then
    raise exception 'Conflict: linked plant readings cannot be removed';
  end if;
  return new;
end $$;
revoke all on function public.share_pavia_day() from public,anon,authenticated;
drop trigger if exists share_pavia_day on public.pavia_plant_daily_readings;
create trigger share_pavia_day after insert or update on public.pavia_plant_daily_readings for each row execute function public.share_pavia_day();
drop trigger if exists release_pavia_day on public.pavia_plant_daily_readings;
create trigger release_pavia_day before delete on public.pavia_plant_daily_readings for each row execute function public.share_pavia_day();

-- Standalone well readings feed 098's existing unique key, correction audit and NWRB rollup.
create or replace function public.share_meter_activity() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  m meter_registry%rowtype; d meter_days%rowtype; w well_daily_readings%rowtype;
  point text; raw numeric; previous numeric; note text; source uuid; author text;
begin
  if tg_op<>'INSERT' then
    if old.activity_type not in ('meter_reading','pump_monitoring') and tg_op='DELETE' then return old; end if;
    if old.activity_type='meter_reading' or (old.activity_type='pump_monitoring' and old.details->>'registerValue' is not null) then
      if auth.uid() is not null and old.organization_id is distinct from current_org() then raise exception 'Wrong organization'; end if;
      select * into d from meter_days where activity_id=old.id for update;
      if tg_op='DELETE' then
        if d.plant_id is not null then raise exception 'Reading is linked to a plant form'; end if;
        delete from meter_days where activity_id=old.id;
        return old;
      end if;
      select * into w from well_daily_readings where activity_id=old.id;
      if w.activity_id is not null or d.activity_id is not null then
        if (new.activity_type,new.organization_id,new.activity_date,new.site_or_well,new.is_sample,new.details->>'meterId',
          new.details->>'readingKind',new.details->>'meterMultiplier') is distinct from
           (old.activity_type,old.organization_id,old.activity_date,old.site_or_well,old.is_sample,old.details->>'meterId',
          old.details->>'readingKind',old.details->>'meterMultiplier') or new.status='draft' then
          raise exception 'Cannot move an official reading or change it to a spot reading';
        end if;
        if (new.details->>'registerValue',new.details->>'meterResetNote') is not distinct from
           (old.details->>'registerValue',old.details->>'meterResetNote') then
          if d.plant_id is not null and new.status='flagged' then raise exception 'Review the linked Pavia form before flagging'; end if;
          update meter_days set status=new.status,observed_at=new.completed_at where activity_id=new.id;
          update well_daily_readings set status=new.status,observed_at=new.completed_at where activity_id=new.id;
          return new;
        end if;
        if old.status='verified' or w.correction_reason is not null or auth.uid() is distinct from old.logged_by
           or d.plant_id is not null or new.details->>'registerValue' is null then raise exception 'Official reading is locked'; end if;
      end if;
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  if new.is_sample or new.status='draft' or new.activity_type not in ('meter_reading','pump_monitoring','meter_repair') then return new; end if;
  if auth.uid() is not null and new.organization_id is distinct from current_org() then raise exception 'Wrong organization'; end if;
  if new.activity_type='pump_monitoring' and new.details->>'registerValue' is null then return new; end if;
  if new.activity_type='meter_repair' then
    if coalesce(new.details->>'meterClass','') not in ('Plant','Bulk','Individual')
      or coalesce(new.details->>'workPerformed','') not in ('Checking','Repair','Both')
      or coalesce(new.details->>'repairResult','') not in ('Operational','For Replacement','For Follow-up')
      or nullif(trim(new.details->>'repairAction'),'') is null then raise exception 'Complete the meter service details'; end if;
    if new.details->>'meterClass'='Individual' then
      if coalesce(nullif(trim(new.details->>'accountNumber'),''),nullif(trim(new.details->>'meterSerialNumber'),'')) is null
        then raise exception 'Identify the individual meter'; end if;
      return new;
    end if;
  end if;
  point:=new.details->>'meterId';
  select * into m from meter_registry where organization_id=new.organization_id and meter_id=point
    and lower(trim(site))=lower(trim(new.site_or_well)) and is_active;
  if not found then raise exception 'Select an active registered meter at this site'; end if;
  if new.activity_type='meter_repair' then
    if point like 'pavia:%' and new.details->>'meterKey' is distinct from substr(point,7) then raise exception 'Wrong plant meter'; end if;
    return new;
  end if;
  raw:=(new.details->>'registerValue')::numeric;
  if raw is null or raw<0 or raw>='Infinity'::numeric or raw<>round(raw,3) then raise exception 'Enter a valid register reading'; end if;
  if (new.details->>'meterMultiplier')::numeric is distinct from m.multiplier then raise exception 'Conflict: meter multiplier changed'; end if;
  if new.details->>'readingKind'='spot' then return new; end if;
  note:=nullif(trim(new.details->>'meterResetNote'),'');
  select full_name into author from user_profiles where id=new.logged_by;
  if point like 'well:%' then
    source:=substr(point,6)::uuid;
    perform 1 from well_meters where source_id=source for update;
    select register_value into previous from well_daily_readings where source_id=source and reading_date<new.activity_date
      and status in ('submitted','verified') order by reading_date desc limit 1;
    if raw<previous and note is null then raise exception 'Explain the lower register reading'; end if;
    insert into well_daily_readings(activity_id,source_id,organization_id,reading_date,register_value,multiplier,serial_no,
      observed_at,operator_name,status,reset_note)
    values(new.id,source,new.organization_id,new.activity_date,raw,m.multiplier,coalesce(m.serial_no,''),new.completed_at,author,new.status,note)
    on conflict(activity_id) do update set register_value=excluded.register_value,status=excluded.status,reset_note=excluded.reset_note;
  else
    select register_value into previous from meter_days where organization_id=new.organization_id and meter_id=point
      and reading_date<new.activity_date and status in ('submitted','verified') order by reading_date desc limit 1;
    if raw<previous and note is null then raise exception 'Explain the lower register reading'; end if;
    insert into meter_days(organization_id,meter_id,reading_date,register_value,multiplier,serial_no,activity_id,status,observed_at,operator_name,reset_note)
    values(new.organization_id,point,new.activity_date,raw,m.multiplier,m.serial_no,new.id,new.status,new.completed_at,author,note)
    on conflict(activity_id) do update set register_value=excluded.register_value,status=excluded.status,reset_note=excluded.reset_note;
  end if;
  return new;
exception when unique_violation then
  raise exception 'Conflict: this meter already has an official reading for this day. Reload to see it.';
end $$;
revoke all on function public.share_meter_activity() from public,anon,authenticated;
drop trigger if exists share_meter_activity on public.daily_activities;
create trigger share_meter_activity after insert or update on public.daily_activities for each row execute function public.share_meter_activity();
drop trigger if exists release_meter_activity on public.daily_activities;
create trigger release_meter_activity before delete on public.daily_activities for each row execute function public.share_meter_activity();

create or replace function public.pavia_repair_log_resolves(a public.daily_activities) returns boolean
language sql stable set search_path=public,pg_temp as $$
  select (a.activity_type='plant_meter_repair' or
    (a.activity_type='meter_repair' and lower(trim(a.site_or_well))='pavia plant' and a.details->>'meterClass'='Plant'
     and a.details->>'meterId'= 'pavia:'||(a.details->>'meterKey') and a.details->>'repairResult'='Operational'))
    and not coalesce(a.is_sample,false) and a.status::text not in ('draft','flagged')
    and coalesce(a.details->>'returnedToService','Yes')<>'No' and nullif(trim(a.details->>'meterKey'),'') is not null;
$$;

create or replace view public.meter_history with (security_invoker=true) as
select organization_id,meter_id,reading_date,register_value,multiplier,serial_no,activity_id,plant_id,status,observed_at,operator_name,reset_note
from public.meter_days
union all
select organization_id,'well:'||source_id,reading_date,register_value,multiplier,serial_no,activity_id,null::uuid,status,observed_at,operator_name,reset_note
from public.well_daily_readings;
grant select on public.meter_history to authenticated;
insert into public.setup_health_probes(migration_num,object_name,probe_kind,spec) values
(99,'shared meter register','all','{"checks":[
 {"kind":"column_exists","spec":{"table":"meter_days","column":"meter_id"}},
 {"kind":"function_exists","spec":{"function":"share_meter_activity"}},
 {"kind":"function_exists","spec":{"function":"share_pavia_day"}}
]}') on conflict(migration_num,object_name) do update set spec=excluded.spec;
