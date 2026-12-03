-- 047: Pavia Plant Overhaul
--  1. Decouple `pavia_plant_config` (org-readable power meter multiplier, serials, reading cutoff, alert thresholds)
--     from Head/Admin-only `pavia_plant_cost_rates`.
--  2. Extend `pavia_plant_cost_rates` with optional `diesel_cost_per_l` override for outage genset costing.
--  3. Extend `pavia_plant_daily_readings` with meter proof photos, Product Tanks 1-4 levels,
--     Booster/Spare pump alternation tracking, and Clarifier 1-2 desludging runs.
--  4. Extend `activity_media_is_referenced` and `storage.objects` policies to cover Pavia meter proof photos.

-- 1. Technical Pavia Plant Configuration (all org members read; Heads & Admin write) ----------------
create table if not exists pavia_plant_config (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references organizations(id) on delete cascade,
  power_meter_multiplier numeric(10, 4) not null default 1 check (power_meter_multiplier > 0),
  target_reading_time time not null default '08:00:00',
  power_meter_serial text,
  intake_meter_serial text,
  pre_mmf_meter_serial text,
  post_bf_meter_serial text,
  distribution_meter_serial text,
  free_water_meter_serial text,
  min_recovery_pct numeric(5, 2) not null default 75 check (min_recovery_pct >= 0 and min_recovery_pct <= 100),
  max_specific_energy_kwh_m3 numeric(8, 3) not null default 1.0 check (max_specific_energy_kwh_m3 > 0),
  max_product_turbidity_ntu numeric(8, 3) not null default 1.0 check (max_product_turbidity_ntu > 0),
  max_clarifier_loss_pct numeric(5, 2) not null default 15 check (max_clarifier_loss_pct >= 0 and max_clarifier_loss_pct <= 100),
  max_pac_dose_mg_l numeric(8, 2) not null default 60 check (max_pac_dose_mg_l > 0),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function touch_pavia_plant_config_updated_at() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    new.updated_by := auth.uid();
  end if;
  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  return new;
end $$;

drop trigger if exists trg_touch_pavia_plant_config on pavia_plant_config;
create trigger trg_touch_pavia_plant_config
  before insert or update on pavia_plant_config
  for each row execute function touch_pavia_plant_config_updated_at();

drop trigger if exists audit_pavia_plant_config on pavia_plant_config;
create trigger audit_pavia_plant_config
  after insert or update or delete on pavia_plant_config
  for each row execute function log_audit();

alter table pavia_plant_config enable row level security;
grant select, insert, update, delete on pavia_plant_config to authenticated;

drop policy if exists "pavia_plant_config read" on pavia_plant_config;
create policy "pavia_plant_config read" on pavia_plant_config
  for select using (organization_id = current_org());

drop policy if exists "pavia_plant_config write" on pavia_plant_config;
create policy "pavia_plant_config write" on pavia_plant_config
  for all
  using (
    organization_id = current_org()
    and current_role_name() in ('admin', 'manager')
  )
  with check (
    organization_id = current_org()
    and current_role_name() in ('admin', 'manager')
  );

-- Seed/backfill config row per existing organization using latest rate multiplier (if set)
insert into pavia_plant_config (organization_id, power_meter_multiplier)
select
  o.id,
  coalesce(
    (
      select r.power_meter_multiplier
      from pavia_plant_cost_rates r
      where r.organization_id = o.id
      order by r.effective_date desc
      limit 1
    ),
    1
  )
from organizations o
on conflict (organization_id) do nothing;

-- Auto-seed config for newly created organizations
create or replace function trg_seed_org_pavia_config() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into pavia_plant_config (organization_id)
  values (new.id)
  on conflict (organization_id) do nothing;
  return new;
end $$;

drop trigger if exists seed_org_pavia_config on organizations;
create trigger seed_org_pavia_config
  after insert on organizations
  for each row execute function trg_seed_org_pavia_config();

-- 2. Extend cost rates with optional diesel price override ----------------------------------------
alter table pavia_plant_cost_rates
  add column if not exists diesel_cost_per_l numeric(12, 4)
  check (diesel_cost_per_l is null or diesel_cost_per_l >= 0);

-- 3. Extend daily readings with meter photos, Product Tanks 1-4, Boosters, and Clarifiers ----------
alter table pavia_plant_daily_readings
  add column if not exists meter_photo_urls text[] not null default '{}',
  add column if not exists meter_photo_storage_paths text[] not null default '{}',
  add column if not exists product_tank_levels jsonb not null default '{}'::jsonb,
  add column if not exists active_pumps jsonb not null default '{}'::jsonb,
  add column if not exists clarifier_desludging jsonb not null default '{}'::jsonb;

create index if not exists idx_pavia_daily_readings_photo_paths
  on pavia_plant_daily_readings using gin (meter_photo_storage_paths);

-- 4. Update activity_media_is_referenced + Storage policies for Pavia meter proof photos -----------
create or replace function public.activity_media_is_referenced(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.daily_activities da
    where da.organization_id = public.current_org()
      and (
        da.photo_storage_paths @> array[p_name]
        or exists (
          select 1
          from unnest(da.photo_urls) u
          where regexp_replace(substring(u from 'path=([^&#]+)'), '%2[Ff]', '/', 'g') = p_name
             or regexp_replace(substring(u from '/activity-media/([^?#]+)'), '%2[Ff]', '/', 'g') = p_name
        )
      )
  )
  or exists (
    select 1
    from public.pavia_plant_daily_readings pr
    where pr.organization_id = public.current_org()
      and pr.meter_photo_storage_paths @> array[p_name]
  );
$$;

revoke all on function public.activity_media_is_referenced(text) from public, anon;
grant execute on function public.activity_media_is_referenced(text) to authenticated;

do $$
declare
  v_has_owner boolean;
  v_unattached_expr text;
begin
  if to_regclass('storage.objects') is not null then
    select exists (
      select 1
      from information_schema.columns
      where table_schema = 'storage'
        and table_name = 'objects'
        and column_name = 'owner'
    ) into v_has_owner;

    v_unattached_expr := case
      when v_has_owner then
        $expr$owner = auth.uid() or public.current_role_name() in ('admin', 'scheduler')$expr$
      else
        $expr$public.current_role_name() in ('admin', 'scheduler')$expr$
    end;

    execute 'drop policy if exists "activity-media org read" on storage.objects';
    execute format(
      $policy$
      create policy "activity-media org read" on storage.objects
        for select to authenticated
        using (
          bucket_id = 'activity-media'
          and split_part(name, '/', 1) = public.current_org()::text
          and (
            exists (
              select 1
              from public.daily_activities da
              where da.organization_id = public.current_org()
                and (
                  da.photo_storage_paths @> array[name]
                  or exists (
                    select 1
                    from unnest(da.photo_urls) u
                    where regexp_replace(substring(u from 'path=([^&#]+)'), '%%2[Ff]', '/', 'g') = name
                       or regexp_replace(substring(u from '/activity-media/([^?#]+)'), '%%2[Ff]', '/', 'g') = name
                  )
                )
            )
            or exists (
              select 1
              from public.pavia_plant_daily_readings pr
              where pr.organization_id = public.current_org()
                and pr.meter_photo_storage_paths @> array[name]
            )
            or (
              not public.activity_media_is_referenced(name)
              and (%s)
            )
          )
        )
      $policy$,
      v_unattached_expr
    );

    -- Allow managers to upload both sample-* activity photos and pavia-meter-* meter proof photos
    drop policy if exists "activity-media operator admin insert" on storage.objects;
    create policy "activity-media operator admin insert" on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'activity-media'
        and split_part(name, '/', 1) = public.current_org()::text
        and exists (
          select 1 from public.user_profiles
          where id = auth.uid() and is_active
            and (
              role in ('operator', 'admin')
              or (
                role = 'manager'
                and (
                  split_part(name, '/', 3) like 'sample-%'
                  or split_part(name, '/', 3) like 'pavia-meter-%'
                )
              )
            )
        )
      );
  end if;
end $$;
