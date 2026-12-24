-- Web Push subscriptions: one row per browser/device a user enabled alerts on.
-- Delivery happens server-side (app/api/push/notify), triggered by a Supabase Database Webhook
-- on INSERT into public.notifications, so every in-app notification can also reach a closed app.
create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_success_at timestamptz,
  last_failure_at timestamptz,
  failure_count integer not null default 0
);

create index if not exists push_subscriptions_user_idx on push_subscriptions (user_id);

alter table push_subscriptions enable row level security;

drop policy if exists "push_subscriptions read own" on push_subscriptions;
create policy "push_subscriptions read own" on push_subscriptions
  for select using (user_id = auth.uid());

drop policy if exists "push_subscriptions insert own" on push_subscriptions;
create policy "push_subscriptions insert own" on push_subscriptions
  for insert with check (user_id = auth.uid());

drop policy if exists "push_subscriptions delete own" on push_subscriptions;
create policy "push_subscriptions delete own" on push_subscriptions
  for delete using (user_id = auth.uid());

-- Updates (success/failure bookkeeping) are done only by the server with the service key.

insert into public.setup_health_probes(migration_num, object_name, probe_kind, spec)
values (102, 'push_subscriptions','table_exists','{"table":"push_subscriptions"}')
on conflict (migration_num,object_name) do update set probe_kind=excluded.probe_kind, spec=excluded.spec;
