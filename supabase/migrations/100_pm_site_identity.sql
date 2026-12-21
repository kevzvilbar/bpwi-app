-- Rehydrate the display label from the saved site before 056 resolves the
-- legacy text column. An offline device may still know yesterday's name.
create or replace function public.prefer_activity_site_id() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
declare canonical text;
begin
  if new.location_id is null then return new; end if;
  select name into canonical from public.pm_locations
    where id=new.location_id and organization_id=new.organization_id;
  if not found then
    raise exception 'Conflict: saved site is unavailable. Refresh Sites & Wells before syncing.';
  end if;
  new.site_or_well := canonical;
  return new;
end $$;
revoke all on function public.prefer_activity_site_id() from public,anon,authenticated;
drop trigger if exists a05_prefer_activity_site_id on public.daily_activities;
create trigger a05_prefer_activity_site_id before insert on public.daily_activities
for each row when (new.location_id is not null) execute function public.prefer_activity_site_id();

-- Recheck the matched rows under lock and roll back both changes on a denied
-- or stale link. Invoker rights preserve all existing RLS and review guards.
create or replace function public.complete_matched_pm(
  p_task uuid, p_log uuid, p_site uuid, p_day date, p_pm_type text, p_log_type text,
  p_performers uuid[], p_remarks text
) returns boolean
language plpgsql security invoker set search_path = public, pg_temp as $$
declare org uuid := public.current_org();
begin
  perform 1 from public.daily_activities a
    where a.id=p_log and a.organization_id=org and a.location_id=p_site
      and a.pm_task_id is null and not a.is_sample and a.status in ('submitted','verified')
      and a.activity_date=p_day and a.activity_type=p_log_type for update;
  if not found then return false; end if;
  perform 1 from public.pm_tasks t
    where t.id=p_task and t.organization_id=org and t.scheduled_date=p_day
      and t.status='planned' and t.activity_type=p_pm_type for update;
  if not found then return false; end if;
  if not exists(select 1 from public.pm_task_locations
      where organization_id=org and pm_task_id=p_task and location_id=p_site)
    or exists(select 1 from public.daily_activities where pm_task_id=p_task
      and not is_sample and status in ('submitted','verified')) then return false; end if;
  update public.pm_tasks set status='done', completed_at=p_day, remarks=p_remarks,
    completed_by_operator_ids=p_performers where id=p_task and status='planned';
  if not found then return false; end if;
  update public.daily_activities set pm_task_id=p_task where id=p_log and pm_task_id is null;
  if not found then raise exception 'Conflict: PM link could not be saved. No task was changed.'; end if;
  return true;
end $$;
revoke all on function public.complete_matched_pm(uuid,uuid,uuid,date,text,text,uuid[],text) from public,anon;
grant execute on function public.complete_matched_pm(uuid,uuid,uuid,date,text,text,uuid[],text) to authenticated;
insert into public.setup_health_probes(migration_num,object_name,probe_kind,spec) values
(100,'PM site identity','all','{"checks":[
  {"kind":"function_exists","spec":{"function":"prefer_activity_site_id"}},
  {"kind":"function_exists","spec":{"function":"complete_matched_pm"}}
]}') on conflict(migration_num,object_name) do update set spec=excluded.spec;
