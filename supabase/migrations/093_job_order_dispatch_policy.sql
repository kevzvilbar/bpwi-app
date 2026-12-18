-- Share the bulk RPC's dispatch rule. Only admins may attribute an order to someone else.
alter policy "job_orders insert" on public.job_orders
  to authenticated
  with check (
    organization_id = public.current_org()
    and public.can_dispatch_job_orders()
    and (created_by = auth.uid() or public.current_role_name() = 'admin')
  );

-- 083 previously looked for a literal manager role in the policy.
insert into public.setup_health_probes (migration_num, object_name, probe_kind, spec)
values
  (83, 'job_orders head dispatch policy', 'policy_with_check_ilike',
    '{"table":"job_orders","policy":"job_orders insert","pattern":"%created_by%auth.uid()%"}'::jsonb),
  (93, 'shared job order dispatch capability', 'policy_with_check_ilike',
    '{"table":"job_orders","policy":"job_orders insert","pattern":"%can_dispatch_job_orders()%"}'::jsonb)
on conflict (migration_num, object_name) do update
set probe_kind = excluded.probe_kind, spec = excluded.spec;
