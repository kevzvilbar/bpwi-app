-- Use the same permissions as transfer_genset, swap_gensets and seed_nwrb_sources_from_locations.
-- Keep the separate read policies and the RPC-only transfer history unchanged.
alter policy "gensets write" on public.gensets
  to authenticated
  using (organization_id = public.current_org() and public.can_manage_gensets())
  with check (organization_id = public.current_org() and public.can_manage_gensets());

alter policy "nwrb_sources head write" on public.nwrb_sources
  using (organization_id = public.current_org() and public.can_manage_nwrb_sources())
  with check (organization_id = public.current_org() and public.can_manage_nwrb_sources());

insert into public.setup_health_probes (migration_num, object_name, probe_kind, spec)
values (94, 'genset and NWRB source write permissions', 'all',
  '{"checks":[
    {"kind":"policy_qual_ilike","spec":{"table":"gensets","policy":"gensets write","pattern":"%can_manage_gensets()%"}},
    {"kind":"policy_with_check_ilike","spec":{"table":"gensets","policy":"gensets write","pattern":"%can_manage_gensets()%"}},
    {"kind":"policy_qual_ilike","spec":{"table":"nwrb_sources","policy":"nwrb_sources head write","pattern":"%can_manage_nwrb_sources()%"}},
    {"kind":"policy_with_check_ilike","spec":{"table":"nwrb_sources","policy":"nwrb_sources head write","pattern":"%can_manage_nwrb_sources()%"}}
  ]}'::jsonb)
on conflict (migration_num, object_name) do update
set probe_kind = excluded.probe_kind, spec = excluded.spec;
