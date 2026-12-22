import { createClient } from '@supabase/supabase-js';
import { expect } from '@playwright/test';
import { resolveMutationGuard } from '../lib/e2e-guard';
import { ACTIVITY_MEDIA_BUCKET } from '../lib/activity-media';
import { manilaToday, addIsoDays } from '../lib/date';

// Fixture setup and read-back go through the same authenticated RLS policies as the app.
async function signedIn(role: 'ADMIN' | 'OPERATOR') {
  const guard = resolveMutationGuard(process.env);
  if (!guard.allowed) throw new Error(guard.reason);
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await db.auth.signInWithPassword({
    email: process.env[`E2E_${role}_EMAIL`]!,
    password: process.env[`E2E_${role}_PASSWORD`]!,
  });
  if (error) throw error;
  return { db, id: data.user.id };
}

export async function fieldFixture() {
  const { db, id: adminId } = await signedIn('ADMIN');
  const { id: operatorUser } = await signedIn('OPERATOR');
  const { data: profile } = await db.from('user_profiles').select('organization_id,operator_id,role')
    .eq('id', operatorUser).single().throwOnError();
  expect(profile.role).toBe('operator');
  expect(profile.operator_id).toBeTruthy();
  const { data: site } = await db.from('pm_locations').select('id,name')
    .eq('organization_id', profile.organization_id).eq('name', 'BAR Well 1').eq('is_active', true).single().throwOnError();
  const day = manilaToday();
  const tag = 'E2E-' + crypto.randomUUID();
  const note = '[' + tag + '] pump inspection';
  const selected = crypto.randomUUID();
  const other = crypto.randomUUID();

  async function createTasks() {
    const base = {
      organization_id: profile.organization_id, activity_type: 'PUMP', title: 'Pump House Monitoring',
      locations: [site.name], assigned_operator_ids: [profile.operator_id], status: 'planned',
    };
    await db.from('pm_tasks').insert([
      { ...base, id: selected, scheduled_date: day, asset: tag },
      { ...base, id: other, scheduled_date: addIsoDays(day, 7), asset: 'Next-' + other },
    ]).throwOnError();
  }

  async function readLogs() {
    const { data } = await db.from('daily_activities')
      .select('id,logged_by,activity_type,activity_date,location_id,pm_task_id,status,verified_by,photo_urls,photo_storage_paths,photo_hold,is_sample')
      .eq('organization_id', profile.organization_id).eq('notes', note).throwOnError();
    return data;
  }

  async function checkLog(status: 'submitted' | 'verified', pmTask: string | null) {
    await expect.poll(readLogs, { timeout: 15_000 }).toEqual([expect.objectContaining({
      logged_by: operatorUser, activity_date: day, activity_type: 'pump_monitoring', location_id: site.id,
      status, pm_task_id: pmTask, is_sample: false, verified_by: status === 'verified' ? adminId : null,
    })]);
  }

  async function checkTasks() {
    const { data } = await db.from('pm_tasks').select('id,status,completed_at,completed_by_operator_ids')
      .in('id', [selected, other]).throwOnError();
    expect(data).toHaveLength(2);
    expect(data).toContainEqual(expect.objectContaining({
      id: selected, status: 'done', completed_at: day, completed_by_operator_ids: [profile.operator_id],
    }));
    expect(data).toContainEqual(expect.objectContaining({ id: other, status: 'planned', completed_at: null }));
  }

  const media = new Set<string>();
  async function capturePhotos() {
    for (const log of await readLogs()) {
      if (log.logged_by !== operatorUser) continue;
      for (const path of log.photo_storage_paths ?? []) {
        if (typeof path === 'string' && path.startsWith(profile.organization_id + '/') && path.includes('/q-')) media.add(path);
      }
    }
    return media.size;
  }

  async function cleanup() {
    await capturePhotos();
    const paths = [...media];
    await db.from('daily_activities').delete().eq('organization_id', profile.organization_id)
      .eq('logged_by', operatorUser).eq('notes', note).throwOnError();
    await db.from('pm_tasks').delete().in('id', [selected, other]).eq('organization_id', profile.organization_id).throwOnError();
    expect(await readLogs()).toHaveLength(0);
    if (paths.length) {
      const { data, error } = await db.storage.from(ACTIVITY_MEDIA_BUCKET).remove(paths);
      expect(error).toBeNull();
      expect(data).toHaveLength(paths.length);
    }
  }

  return { tag, note, selected, site, createTasks, capturePhotos, checkTasks, readLogs, checkLog, cleanup };
}
