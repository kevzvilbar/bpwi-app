import { supabaseBrowser } from '@/lib/supabase/client';

export async function savePressurePoint(orgId: string, id: string, name: string, area: string, minimum: number | null, farEnd = false) {
  const sites = supabaseBrowser().from('pm_locations');
  const result = await (id
    ? sites.update({ pressure_min_psi: minimum, pressure_far_end: farEnd }).eq('id', id).eq('organization_id', orgId).eq('is_active',true)
    : sites.insert({ organization_id: orgId, name, area_code: area, site_type: 'zone', pressure_min_psi: minimum, pressure_far_end: farEnd }))
    .select('id').single();
  if (result.error?.code === '23505') throw new Error('This site already exists. Choose the saved site instead.');
  if (result.error) throw new Error(result.error.message);
}
