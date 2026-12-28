-- Keep corrections from 104 consistent with the Manila work day and the
-- duration-based quantities in lib/backwash-volume.ts. Never rewrite history.
create or replace function public.validate_activity_work_time() returns trigger
language plpgsql security invoker set search_path = public as $$
declare
  d jsonb;
  minutes integer;
  volume numeric;
  mode text;
  correcting boolean := false;
begin
  if tg_op = 'UPDATE' then
    -- 104 records an admin correction with a new revision and no status change.
    correcting := new.revision_count > coalesce(old.revision_count, 0)
      and new.status = old.status;
    if not correcting and not (old.status = 'draft' and new.status <> 'draft')
       and (new.activity_date, new.completed_at, new.activity_type)
       is not distinct from (old.activity_date, old.completed_at, old.activity_type) then
      return new;
    end if;
  end if;

  if not coalesce(new.is_sample, false)
     and new.activity_date > (now() at time zone 'Asia/Manila')::date then
    raise exception 'The date cannot be in the future' using errcode = '22023';
  end if;
  if correcting or (new.activity_type = 'facility_outage' and new.status <> 'draft'
      and not coalesce(new.is_sample, false)) then
    if new.completed_at is null or new.activity_date is distinct from
       (new.completed_at at time zone 'Asia/Manila')::date then
      raise exception 'Completion time must fall on the activity date in Manila' using errcode = '22023';
    end if;
    if new.completed_at > now() + interval '5 minutes' then
      raise exception 'The event time cannot be in the future' using errcode = '22023';
    end if;
  end if;

  if not correcting or new.activity_type <> 'backwash' then return new; end if;
  minutes := round(extract(epoch from new.completed_at - new.started_at) / 60);
  if minutes is null or minutes <= 0 then
    raise exception 'Enter a backwash start time before completion' using errcode = '22023';
  end if;
  d := new.details;
  new.details := jsonb_set(d, '{backwashDurationMin}', to_jsonb(minutes));
  mode := d->>'backwashVolumeMode';
  -- Meter differences are independent of elapsed time.
  if mode = 'bucket_test' then
    volume := (d->>'backwashContainerLiters')::numeric * minutes * 0.06
              / nullif((d->>'backwashFillSeconds')::numeric, 0);
  elsif mode = 'flow_rate' then
    volume := (d->>'backwashFlowRate')::numeric * minutes *
      case d->>'backwashFlowUnit' when 'm3h' then 1.0/60 when 'gpm' then 0.003785411784 else 0.06 end;
  elsif mode = 'orifice' then
    volume := coalesce((d->>'backwashDischargeCoeff')::numeric, 0.6)
      * pi() * power((d->>'backwashPipeDiameterMm')::numeric / 2000, 2)
      * sqrt(2 * (d->>'backwashOrificePressurePsi')::numeric * 6894.757293 / 1000)
      * minutes * 60;
  else
    return new;
  end if;
  if volume is null or volume <= 0 then
    raise exception 'Check the backwash flow inputs before correcting the duration' using errcode = '22023';
  end if;
  new.details := jsonb_set(new.details, '{backwashVolumeM3}', to_jsonb(round(volume, 2)));
  return new;
end $$;

drop trigger if exists validate_activity_work_time on public.daily_activities;
create trigger validate_activity_work_time before insert or update of activity_date, completed_at, started_at, activity_type, status
on public.daily_activities for each row execute function public.validate_activity_work_time();

insert into public.setup_health_probes(migration_num, object_name, probe_kind, spec)
values (105, 'daily_activities.validate_activity_work_time', 'trigger_exists',
        '{"table":"daily_activities","trigger":"validate_activity_work_time"}')
on conflict (migration_num,object_name) do update set probe_kind=excluded.probe_kind, spec=excluded.spec;
