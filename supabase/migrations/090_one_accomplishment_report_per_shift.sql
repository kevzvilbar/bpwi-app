-- One accomplishment report per person, per date, per shift.
--
-- The app already reuses an existing report on the same device, but a stale list, a second device or a queued
-- offline copy could still insert a second row for the same shift, and an admin had to delete the duplicates.
-- This trigger makes the database the source of truth: a new report (or a report moved to another date/shift)
-- is rejected when the same person already has one for that date + shift, whatever its status (a returned
-- report is edited, not re-created). Sample reports only collide with other sample reports.
--
-- It is a trigger rather than a unique index on purpose: duplicates that already exist stay untouched (admins
-- keep deleting them), and applying this migration cannot fail on them.
--
-- SQLSTATE P0409 + message prefix DUPLICATE_SHIFT_REPORT is what the app and the offline sync look for.

create or replace function public.guard_accomplishment_report_one_per_shift() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  dup record;
begin
  if tg_op = 'UPDATE'
     and new.report_date = old.report_date
     and new.shift_type_id is not distinct from old.shift_type_id
     and new.submitted_by = old.submitted_by
     and new.operator_id is not distinct from old.operator_id
     and coalesce(new.is_sample, false) = coalesce(old.is_sample, false) then
    return new;
  end if;

  select r.id, r.status into dup
  from public.accomplishment_reports r
  where r.organization_id = new.organization_id
    and r.report_date = new.report_date
    and r.shift_type_id is not distinct from new.shift_type_id
    and coalesce(r.is_sample, false) = coalesce(new.is_sample, false)
    and r.id <> new.id
    and (r.submitted_by = new.submitted_by or (new.operator_id is not null and r.operator_id = new.operator_id))
  order by r.created_at
  limit 1;

  if found then
    raise exception 'DUPLICATE_SHIFT_REPORT: a report for this date and shift already exists (%).', dup.status
      using errcode = 'P0409', detail = dup.id::text;
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_accomplishment_report_one_per_shift on public.accomplishment_reports;
create trigger trg_guard_accomplishment_report_one_per_shift
  before insert or update on public.accomplishment_reports
  for each row execute function public.guard_accomplishment_report_one_per_shift();

insert into public.setup_health_probes (migration_num, object_name, probe_kind, spec)
values
  (90, 'one accomplishment report per shift guard', 'trigger_exists',
    '{"trigger":"trg_guard_accomplishment_report_one_per_shift"}'::jsonb)
on conflict (migration_num, object_name) do update
set probe_kind = excluded.probe_kind,
    spec = excluded.spec;
