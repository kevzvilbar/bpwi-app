import { NextResponse } from 'next/server';
import { getProfile } from '@/lib/profile';
import { buildSavedLocationCatalog, fetchPmLocations } from '@/lib/pm-locations';
import { resolveSiteMetadata } from '@/lib/site-topology';

export const dynamic = 'force-dynamic';

/** Authenticated JSON index for the global Ctrl+K command palette. */
export async function GET() {
  const p = await getProfile();
  if (!p.user || !p.isActive || !p.orgId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const [opsRes, areasRes, locationsRes, joRes] = await Promise.all([
    p.sb
      .from('operators')
      .select('id, full_name, position, default_station')
      .eq('is_active', true)
      .order('sort_order'),
    p.sb.from('area_codes').select('id, code, name, category, sub_sites').order('code'),
    fetchPmLocations(p.sb),
    p.sb
      .from('job_orders')
      .select('id, jo_number, title, site_or_well, status, priority, assigned_operator_ids, is_sample')
      .eq('is_sample', false)
      .order('created_at', { ascending: false })
      .limit(80),
  ]);

  const areas = areasRes.error ? [] : (areasRes.data ?? []);
  const pmLocations = locationsRes.error ? [] : (locationsRes.data ?? []);
  const catalog = buildSavedLocationCatalog(pmLocations, areas);
  const sites = catalog.map((opt) => {
    const meta = resolveSiteMetadata(opt);
    return {
      name: opt.name,
      stationCode: meta.areaCode ?? (meta.siteType === 'plant' ? 'Plant' : opt.stationCode ?? null),
    };
  });

  const rawJos = joRes.error ? [] : (joRes.data ?? []);
  const jobOrders = p.canVerifyActivity
    ? rawJos
    : rawJos.filter(
        (j) =>
          (j.assigned_operator_ids ?? []).length === 0 ||
          (p.operatorId && (j.assigned_operator_ids ?? []).includes(p.operatorId)),
      );

  return NextResponse.json(
    {
      operators: opsRes.error ? [] : (opsRes.data ?? []),
      sites,
      jobOrders: jobOrders.map((j) => ({
        id: j.id,
        jo_number: j.jo_number,
        title: j.title,
        site_or_well: j.site_or_well,
        status: j.status,
        priority: j.priority,
      })),
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
