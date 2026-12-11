-- Migration 074: Pavia Plant meter remarks (confirmed Stuck / Damaged / Reading error / No flow)
--
-- The daily log flags meters that look stuck or unusual. A flag is only a suspicion; a person confirms it.
-- A confirmed remark is stored here, stays active on later days, and is resolved by one of three events:
--   1. a `plant_meter_repair` field activity is logged for that meter  (resolved_via = 'repair')
--   2. a daily reading is saved with "Meter replaced?" ticked for that meter (resolved_via = 'replacement')
--   3. a department head / admin resolves it by hand (resolved_via = 'manual', e.g. a reading error)
-- Resolution runs in database triggers so it also works for logs that were queued offline and synced later.
--
-- Coverage: a remark applies to operating days  remark_date <= day < resolved_on.
--   repair      -> resolved_on = repair activity date + 1  (the meter is trusted again from the next day)
--   replacement -> resolved_on = reading date              (the reading that closes the replaced meter's last day)
--   manual      -> resolved_on = the date the head resolved it (set by the client)
--
-- Roles: admin / manager / operator may confirm a remark; only admin / manager may edit or resolve one by hand.
-- Verifying meter readings stays admin / manager only (guard_pavia_daily_reading_row, migration 046).

create table if not exists public.pavia_meter_remarks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  meter_key text not null check (char_length(btrim(meter_key)) between 1 and 60),
  remark_date date not null,
  status text not null check (status in ('stuck', 'damaged', 'reading_error', 'no_flow')),
  note text check (note is null or char_length(note) <= 500),
  confirmed_by uuid references auth.users(id) on delete set null,
  confirmed_by_name text,
  confirmed_at timestamptz not null default now(),
  resolved_on date,
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null,
  resolved_by_name text,
  resolved_via text check (resolved_via in ('repair', 'replacement', 'manual')),
  resolved_activity_id uuid references public.daily_activities(id) on delete set null,
  resolved_reading_id uuid references public.pavia_plant_daily_readings(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pavia_meter_remarks_resolution_chk check (
    (resolved_at is null and resolved_on is null and resolved_via is null)
    or (resolved_at is not null and resolved_on is not null and resolved_via is not null and resolved_on >= remark_date)
  )
);

-- One open remark per meter: confirming an already-confirmed meter updates it instead of stacking duplicates.
create unique index if not exists pavia_meter_remarks_open_uidx
  on public.pavia_meter_remarks (organization_id, meter_key)
  where resolved_at is null;

create index if not exists idx_pavia_meter_remarks_org_date
  on public.pavia_meter_remarks (organization_id, remark_date desc);

create or replace function public.guard_pavia_meter_remark_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_role text := current_role_name();
  v_name text;
begin
  -- Updates made by the resolver triggers below run one trigger level deeper; clients can never get there.
  if auth.uid() is not null and pg_trigger_depth() <= 1 then
    select nullif(btrim(full_name), '') into v_name from public.user_profiles where id = auth.uid();

    if tg_op = 'INSERT' then
      if v_role not in ('admin', 'manager', 'operator') then
        raise exception 'Only operators, department heads, or admins can confirm a meter remark' using errcode = '42501';
      end if;
      if new.resolved_at is not null or new.resolved_on is not null or new.resolved_via is not null then
        raise exception 'A meter remark cannot be created already resolved' using errcode = '42501';
      end if;
      new.confirmed_by := auth.uid();
      new.confirmed_by_name := v_name;
      new.confirmed_at := now();
    elsif tg_op = 'UPDATE' then
      if v_role not in ('admin', 'manager') then
        raise exception 'Only department heads or admins can edit or resolve a meter remark' using errcode = '42501';
      end if;
      if old.resolved_at is not null then
        raise exception 'A resolved meter remark is read-only' using errcode = '42501';
      end if;
      if new.organization_id is distinct from old.organization_id
         or new.meter_key is distinct from old.meter_key
         or new.remark_date is distinct from old.remark_date
         or new.confirmed_by is distinct from old.confirmed_by
         or new.confirmed_at is distinct from old.confirmed_at then
        raise exception 'The meter, date and confirmer of a remark cannot be changed' using errcode = '42501';
      end if;
      if new.resolved_at is not null then
        if new.resolved_via is distinct from 'manual' then
          raise exception 'Repairs and meter replacements resolve a remark automatically; resolve by hand only as manual' using errcode = '42501';
        end if;
        new.resolved_by := auth.uid();
        new.resolved_by_name := v_name;
      end if;
    end if;
  end if;

  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_pavia_meter_remark_row on public.pavia_meter_remarks;
create trigger trg_guard_pavia_meter_remark_row
  before insert or update on public.pavia_meter_remarks
  for each row execute function public.guard_pavia_meter_remark_row();

drop trigger if exists audit_pavia_meter_remarks on public.pavia_meter_remarks;
create trigger audit_pavia_meter_remarks
  after insert or update or delete on public.pavia_meter_remarks
  for each row execute function public.log_audit();

alter table public.pavia_meter_remarks enable row level security;
grant select, insert, update on public.pavia_meter_remarks to authenticated;

drop policy if exists "pavia_meter_remarks read" on public.pavia_meter_remarks;
create policy "pavia_meter_remarks read" on public.pavia_meter_remarks
  for select using (organization_id = current_org());

drop policy if exists "pavia_meter_remarks insert" on public.pavia_meter_remarks;
create policy "pavia_meter_remarks insert" on public.pavia_meter_remarks
  for insert with check (
    organization_id = current_org()
    and current_role_name() in ('admin', 'manager', 'operator')
    and resolved_at is null
  );

drop policy if exists "pavia_meter_remarks update" on public.pavia_meter_remarks;
create policy "pavia_meter_remarks update" on public.pavia_meter_remarks
  for update
  using (organization_id = current_org() and current_role_name() in ('admin', 'manager'))
  with check (organization_id = current_org() and current_role_name() in ('admin', 'manager'));

-- Resolution 1: a plant meter repair log resolves the open remark on that meter ---------------------------
create or replace function public.resolve_pavia_meter_remarks_on_repair() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_key text := nullif(btrim(new.details ->> 'meterKey'), '');
  v_name text;
begin
  if new.activity_type <> 'plant_meter_repair' or coalesce(new.is_sample, false) or v_key is null
     or new.activity_date is null then
    return new;
  end if;

  select nullif(btrim(full_name), '') into v_name from public.user_profiles where id = new.logged_by;

  update public.pavia_meter_remarks r
     set resolved_on = new.activity_date + 1,
         resolved_at = now(),
         resolved_by = new.logged_by,
         resolved_by_name = v_name,
         resolved_via = 'repair',
         resolved_activity_id = new.id
   where r.organization_id = new.organization_id
     and r.meter_key = v_key
     and r.resolved_at is null
     and r.remark_date <= new.activity_date;
  return new;
end $$;

drop trigger if exists trg_resolve_pavia_meter_remarks_on_repair on public.daily_activities;
create trigger trg_resolve_pavia_meter_remarks_on_repair
  after insert on public.daily_activities
  for each row
  when (new.activity_type = 'plant_meter_repair')
  execute function public.resolve_pavia_meter_remarks_on_repair();

-- Resolution 2: saving a reading with "Meter replaced?" resolves the open remark on that meter ------------
create or replace function public.resolve_pavia_meter_remarks_on_replacement() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name text;
begin
  if new.meter_reset_flags is null or jsonb_typeof(new.meter_reset_flags) <> 'object' then
    return new;
  end if;

  select nullif(btrim(full_name), '') into v_name from public.user_profiles where id = auth.uid();

  update public.pavia_meter_remarks r
     set resolved_on = new.reading_date,
         resolved_at = now(),
         resolved_by = auth.uid(),
         resolved_by_name = v_name,
         resolved_via = 'replacement',
         resolved_reading_id = new.id
   where r.organization_id = new.organization_id
     and r.resolved_at is null
     and r.remark_date <= new.reading_date
     and exists (
       select 1
         from jsonb_each(new.meter_reset_flags) f
        where f.key = r.meter_key
          and jsonb_typeof(f.value) = 'object'
          and f.value ->> 'replaced' = 'true'
     );
  return new;
end $$;

drop trigger if exists trg_resolve_pavia_meter_remarks_on_replacement on public.pavia_plant_daily_readings;
create trigger trg_resolve_pavia_meter_remarks_on_replacement
  after insert or update of meter_reset_flags, reading_date on public.pavia_plant_daily_readings
  for each row
  when (new.meter_reset_flags is not null and new.meter_reset_flags <> '{}'::jsonb)
  execute function public.resolve_pavia_meter_remarks_on_replacement();

-- Trigger-only helpers: never callable as an RPC by API roles.
revoke all on function public.guard_pavia_meter_remark_row() from public, anon, authenticated;
revoke all on function public.resolve_pavia_meter_remarks_on_repair() from public, anon, authenticated;
revoke all on function public.resolve_pavia_meter_remarks_on_replacement() from public, anon, authenticated;
