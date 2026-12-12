'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';
import { addIsoDays, fmtTimeManila, manilaNowMinutes, manilaToday } from '@/lib/date';
import { computePermissions } from '@/lib/permissions';
import { isMissingCompletedByColumnError } from '@/lib/pm-credit';
import { fetchPmLocations, isMissingPmLocationsTableError, type PmLocationRow } from '@/lib/pm-locations';
import type { GensetRow } from '@/lib/gensets';
import { isMissingPaviaPlantTableError } from '@/lib/pavia-plant-ops';
import {
  buildOwnActivityOrFilter,
  DAILY_ACTIVITY_LIST_COLUMNS,
  PM_TASK_COLUMNS,
  PM_TASK_COLUMNS_LEGACY,
} from '@/lib/query-columns';
import { pruneReviewWindow, reviewWindowStart } from '@/lib/activity-review-queue';
import { getErrorMessage } from '@/lib/error-utils';
import { isMissingSignatureSchemaError } from '@/lib/signature-utils';
import type { DailyActivityRow } from '@/lib/activity-types';
import type { ActivityProfileLookup } from '@/lib/activity-report-parameters';
import { USER_SIGNATURE_UPDATED_EVENT } from '@/components/SignaturePadModal';
import {
  loadFieldReferenceSnapshot,
  saveFieldReferenceSnapshot,
  type FieldReferenceSnapshot,
  type FieldSnapshotArea,
  type FieldSnapshotTask,
} from '@/lib/offline-queue';
import MobileView from '@/components/MobileView';
import { EmptyState, FieldWorkspaceSkeleton } from '@/components/ui';

/**
 * Offline-first app shell for `/field`.
 * Renders immediately from per-user IndexedDB reference data and refreshes quietly from Supabase when online,
 * using the device's live Manila date rather than an SSR-cached date.
 */
export default function FieldOfflineShell() {
  const router = useRouter();
  const [liveToday, setLiveToday] = useState<string>(() => manilaToday());
  const [nowMinutes, setNowMinutes] = useState<number>(() => manilaNowMinutes());
  const [online, setOnline] = useState<boolean>(true);
  const [snapshot, setSnapshot] = useState<FieldReferenceSnapshot | null>(null);
  const [loadingInitial, setLoadingInitial] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string>('');

  const refreshOnlineData = useCallback(
    async (targetDate: string) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      setRefreshing(true);
      setSyncError('');
      try {
        const sb = supabaseBrowser();
        const {
          data: { user },
        } = await sb.auth.getUser();
        if (!user) {
          router.replace('/login');
          return;
        }

        const cachedForUser = await loadFieldReferenceSnapshot(user.id);
        if (cachedForUser) {
          setSnapshot((prev) => prev ?? cachedForUser);
          setLoadingInitial(false);
        }

        const profRes = await sb
          .from('user_profiles')
          .select('organization_id, role, is_active, operator_id, can_approve')
          .eq('id', user.id)
          .maybeSingle();
        const prof = profRes.data;

        let loadedSigData: string | null = null;
        const sigRes = await sb
          .from('user_signatures')
          .select('signature_data')
          .eq('user_id', user.id)
          .maybeSingle();
        if (!sigRes.error) {
          loadedSigData = ((sigRes.data as { signature_data?: string | null } | null)?.signature_data ?? null) as string | null;
        } else if (isMissingSignatureSchemaError(sigRes.error)) {
          const legacySigRes = await sb
            .from('user_profiles')
            .select('signature_data')
            .eq('id', user.id)
            .maybeSingle();
          if (!legacySigRes.error) {
            loadedSigData = ((legacySigRes.data as { signature_data?: string | null } | null)?.signature_data ?? null) as string | null;
          }
        }

        if (!prof || prof.is_active === false || !prof.organization_id) {
          setSyncError('Your account is inactive or missing an organization.');
          return;
        }

        const role = String(prof.role ?? 'viewer');
        const isActive = true;
        let hasLiveEditGrant = false;
        if (role === 'manager') {
          const nowIso = new Date().toISOString();
          const { data: grantRows } = await sb
            .from('edit_grants')
            .select('id')
            .eq('user_id', user.id)
            .is('revoked_at', null)
            .lte('starts_at', nowIso)
            .gt('ends_at', nowIso)
            .limit(1);
          hasLiveEditGrant = Boolean(grantRows && grantRows.length > 0);
        }

        const perms = computePermissions({
          role,
          isActive,
          canApproveFlag: prof.can_approve === true,
          hasLiveEditGrant,
        });

        const operatorId = (prof.operator_id ?? null) as string | null;
        const orgId = String(prof.organization_id);
        const prevDate = addIsoDays(targetDate, -1);
        const pmFrom = addIsoDays(targetDate, -14);
        const pmTo = addIsoDays(targetDate, 30);
        const ownActFilter = !perms.canVerifyActivity ? buildOwnActivityOrFilter(user.id, operatorId) : null;

        const [areasPrimary, ops, profilesRes, shifts, allAsg, standby, tasksPrimary, actTypes, dailyActs, locationsRes, paviaTodayRes, gensetsRes, openGensetAsgRes, reviewQueueRes] = await Promise.all([
          sb.from('area_codes').select('id, code, name, category, sub_sites'),
          sb
            .from('operators')
            .select('id, full_name, position, default_station')
            .eq('is_active', true)
            .order('sort_order'),
          sb
            .from('user_profiles')
            .select('id, full_name, job_title, role')
            .order('full_name'),
          sb
            .from('shift_types')
            .select('id, code, description, start_time, end_time, background_color, text_color, is_off')
            .order('code'),
          sb
            .from('schedule_assignments')
            .select('operator_id, schedule_date, shift_type_id, area_code_id')
            .in('schedule_date', [targetDate, prevDate]),
          sb.from('standby_assignments').select('operator_id, standby_type').eq('schedule_date', targetDate),
          sb
            .from('pm_tasks')
            .select(PM_TASK_COLUMNS)
            .gte('scheduled_date', pmFrom)
            .lte('scheduled_date', pmTo)
            .order('scheduled_date'),
          sb.from('pm_activity_types').select('code, label, short_label, color'),
          (() => {
            let q = sb
              .from('daily_activities')
              .select(DAILY_ACTIVITY_LIST_COLUMNS)
              .eq('activity_date', targetDate)
              .order('created_at', { ascending: false });
            if (ownActFilter) q = q.or(ownActFilter);
            return q;
          })(),
          fetchPmLocations(sb),
          sb.from('pavia_plant_daily_readings').select('id').eq('reading_date', targetDate).limit(1),
          sb.from('gensets').select('id, control_no, brand_model, kva_rating, fuel_type, status, current_location, notes').order('control_no'),
          sb.from('genset_assignments').select('genset_id, effective_from').is('effective_to', null),
          // Flagged + resubmitted logs from the last 14 days (any day) so the field banner is not limited to today.
          (() => {
            let q = sb
              .from('daily_activities')
              .select(DAILY_ACTIVITY_LIST_COLUMNS)
              .gte('activity_date', reviewWindowStart(targetDate))
              .lte('activity_date', targetDate)
              .or('status.eq.flagged,and(status.eq.submitted,review_note.not.is.null)')
              .order('activity_date', { ascending: true })
              .order('created_at', { ascending: true })
              .limit(200);
            if (ownActFilter) q = q.or(ownActFilter);
            return q;
          })(),
        ]);

        let tasksData = (tasksPrimary.data ?? []) as FieldSnapshotTask[];
        let tasksError = tasksPrimary.error;
        if (isMissingCompletedByColumnError(tasksPrimary.error)) {
          const legacyRes = await sb
            .from('pm_tasks')
            .select(PM_TASK_COLUMNS_LEGACY)
            .gte('scheduled_date', pmFrom)
            .lte('scheduled_date', pmTo)
            .order('scheduled_date');
          tasksData = ((legacyRes.data ?? []) as FieldSnapshotTask[]).map((t) => ({
            ...t,
            completed_by_operator_ids: [],
          }));
          tasksError = legacyRes.error;
        }

        const areasRes = areasPrimary.error
          ? await sb.from('area_codes').select('id, code, name, category')
          : areasPrimary;

        const err =
          ops.error?.message ||
          shifts.error?.message ||
          areasRes.error?.message ||
          allAsg.error?.message ||
          standby.error?.message ||
          tasksError?.message ||
          '';
        if (err) {
          setSyncError(err);
          return;
        }

        const partialWarnings = [
          actTypes.error ? `activity types (${actTypes.error.message})` : '',
          dailyActs.error ? `recent activities (${dailyActs.error.message})` : '',
          locationsRes.error && !isMissingPmLocationsTableError(locationsRes.error)
            ? `saved locations (${locationsRes.error.message})`
            : '',
        ].filter(Boolean);
        if (partialWarnings.length > 0) {
          setSyncError(`Could not refresh all field data: ${partialWarnings.join(' · ')}`);
        }

        const asgRows = (allAsg.data ?? []) as Array<{
          operator_id: string;
          schedule_date: string;
          shift_type_id: string | null;
          area_code_id: string | null;
        }>;
        const nextSnapshot: FieldReferenceSnapshot = {
          userId: user.id,
          orgId,
          role,
          operatorId,
          canClosePm: perms.canClosePm,
          canLogActivity: perms.canLogActivity,
          canLogSampleActivity: perms.canLogSampleActivity,
          canVerifyActivity: perms.canVerifyActivity,
          userSignatureData: loadedSigData,
          savedAt: new Date().toISOString(),
          snapshotDate: targetDate,
          operators: ((ops.data ?? []) as Array<{
            id: string;
            full_name: string;
            position: string | null;
            default_station: string | null;
          }>).map((o) => ({
            id: o.id,
            full_name: o.full_name,
            position: o.position,
            phone_number: null,
            default_station: o.default_station,
          })),
          profiles: profilesRes.error
            ? (cachedForUser?.profiles ?? [])
            : ((profilesRes.data ?? []) as ActivityProfileLookup[]),
          shifts: (shifts.data ?? []) as FieldReferenceSnapshot['shifts'],
          areas: (areasRes.data ?? []) as FieldSnapshotArea[],
          assignments: asgRows
            .filter((r) => r.schedule_date === targetDate)
            .map(({ operator_id, shift_type_id, area_code_id }) => ({
              operator_id,
              shift_type_id,
              area_code_id,
            })),
          yesterdayAssignments: asgRows
            .filter((r) => r.schedule_date === prevDate)
            .map(({ operator_id, shift_type_id, area_code_id }) => ({
              operator_id,
              shift_type_id,
              area_code_id,
            })),
          standby: (standby.data ?? []) as FieldReferenceSnapshot['standby'],
          tasks: tasksData,
          activityTypes: actTypes.error
            ? (cachedForUser?.activityTypes ?? [])
            : ((actTypes.data ?? []) as FieldReferenceSnapshot['activityTypes']),
          recentActivities: dailyActs.error
            ? (cachedForUser?.recentActivities ?? [])
            : ((dailyActs.data ?? []) as DailyActivityRow[]),
          reviewQueue: reviewQueueRes.error
            ? (cachedForUser?.reviewQueue ?? [])
            : ((reviewQueueRes.data ?? []) as DailyActivityRow[]),
          pmLocations: locationsRes.error
            ? (cachedForUser?.pmLocations ?? [])
            : ((locationsRes.data ?? []) as PmLocationRow[]),
          gensets: (() => {
            if (gensetsRes.error) return cachedForUser?.gensets ?? [];
            const assignedMap = new Map<string, string>();
            if (!openGensetAsgRes.error && Array.isArray(openGensetAsgRes.data)) {
              for (const r of openGensetAsgRes.data as Array<{ genset_id: string; effective_from: string }>) {
                if (r.genset_id && r.effective_from) assignedMap.set(r.genset_id, r.effective_from);
              }
            }
            return ((gensetsRes.data ?? []) as GensetRow[]).map((g) => ({
              ...g,
              assigned_at: assignedMap.get(g.id) ?? null,
            }));
          })(),
          canManagePmLocations: perms.canEditSchedule,
          paviaTodayReadingLogged:
            isMissingPaviaPlantTableError(paviaTodayRes.error) || Boolean(paviaTodayRes.error)
              ? undefined
              : (paviaTodayRes.data ?? []).length > 0,
        };

        await saveFieldReferenceSnapshot(nextSnapshot);
        setSnapshot(nextSnapshot);
      } catch (err: unknown) {
        setSyncError(getErrorMessage(err, 'Could not refresh field data'));
      } finally {
        setLoadingInitial(false);
        setRefreshing(false);
      }
    },
    [router],
  );

  useEffect(() => {
    let active = true;
    const isNowOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    const rawQueryDate =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('d') : null;
    const initialDate = rawQueryDate && /^\d{4}-\d{2}-\d{2}$/.test(rawQueryDate) ? rawQueryDate : manilaToday();
    setOnline(isNowOnline);
    setLiveToday(initialDate);
    setNowMinutes(manilaNowMinutes());

    void loadFieldReferenceSnapshot()
      .then((cached) => {
        if (!active) return;
        if (cached) setSnapshot(cached);
        setLoadingInitial(false);
        if (isNowOnline) {
          void refreshOnlineData(initialDate);
        }
      })
      .catch(() => {
        if (!active) return;
        setLoadingInitial(false);
        if (isNowOnline) void refreshOnlineData(initialDate);
      });

    const onOnline = () => {
      setOnline(true);
      const d = manilaToday();
      setLiveToday(d);
      setNowMinutes(manilaNowMinutes());
      void refreshOnlineData(d);
    };
    const onOffline = () => {
      setOnline(false);
      setLiveToday(manilaToday());
      setNowMinutes(manilaNowMinutes());
    };
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      const d = manilaToday();
      setLiveToday(d);
      setNowMinutes(manilaNowMinutes());
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        void refreshOnlineData(d);
      }
    };
    const timer = setInterval(() => {
      setLiveToday(manilaToday());
      setNowMinutes(manilaNowMinutes());
    }, 60_000);

    const onSigUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ signatureData?: string | null }>).detail;
      const nextSig = detail?.signatureData ?? null;
      setSnapshot((prev) => {
        if (!prev) return prev;
        const updated: FieldReferenceSnapshot = { ...prev, userSignatureData: nextSig };
        void saveFieldReferenceSnapshot(updated);
        return updated;
      });
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener(USER_SIGNATURE_UPDATED_EVENT, onSigUpdated);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener(USER_SIGNATURE_UPDATED_EVENT, onSigUpdated);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refreshOnlineData]);

  if (loadingInitial && !snapshot) {
    return <FieldWorkspaceSkeleton label="Loading field workspace" />;
  }

  if (!snapshot) {
    return (
      <div className="tasks-shell stack-md">
        <EmptyState
          title="No offline field snapshot saved yet"
          description={
            online
              ? syncError || 'Signing in or loading reference data is required before logging offline.'
              : 'Connect to the internet once and sign in to download today’s operators, areas, shifts, and PM tasks to this phone.'
          }
          action={
            online ? (
              <button type="button" className="btn btn-primary" onClick={() => void refreshOnlineData(liveToday)}>
                Retry Sync
              </button>
            ) : undefined
          }
        />
      </div>
    );
  }

  const savedLabel = fmtTimeManila(snapshot.savedAt);
  const effectiveActivities =
    snapshot.snapshotDate === liveToday ? snapshot.recentActivities : ([] as DailyActivityRow[]);

  return (
    <div className="stack-sm">
      <MobileView
        key={`${liveToday}-${snapshot.savedAt}`}
        date={liveToday}
        today={liveToday}
        nowMinutes={nowMinutes}
        orgId={snapshot.orgId}
        userId={snapshot.userId}
        role={snapshot.role}
        operatorId={snapshot.operatorId}
        canClosePm={snapshot.canClosePm}
        canLogActivity={snapshot.canLogActivity}
        canLogSampleActivity={snapshot.canLogSampleActivity}
        canVerifyActivity={snapshot.canVerifyActivity}
        paviaTodayReadingLogged={snapshot.paviaTodayReadingLogged ?? null}
        userSignatureData={snapshot.userSignatureData ?? null}
        operators={snapshot.operators}
        profiles={snapshot.profiles}
        shifts={snapshot.shifts}
        areas={snapshot.areas}
        assignments={snapshot.assignments}
        yesterdayAssignments={snapshot.yesterdayAssignments}
        standby={snapshot.standby}
        tasks={snapshot.tasks}
        activityTypes={snapshot.activityTypes}
        initialActivities={effectiveActivities}
        initialReviewQueue={pruneReviewWindow(snapshot.reviewQueue ?? [], liveToday)}
        pmLocations={snapshot.pmLocations ?? []}
        gensets={snapshot.gensets ?? []}
        snapshotSavedAt={snapshot.savedAt}
        canManagePmLocations={Boolean(snapshot.canManagePmLocations)}
        onPmLocationAdded={(row) => {
          setSnapshot((prev) => {
            if (!prev) return prev;
            const existing = prev.pmLocations ?? [];
            if (existing.some((x) => x.id === row.id)) return prev;
            const updated: FieldReferenceSnapshot = {
              ...prev,
              pmLocations: [...existing, row],
            };
            void saveFieldReferenceSnapshot(updated);
            return updated;
          });
        }}
        syncStatus={{
          online,
          snapshotDate: snapshot.snapshotDate,
          savedLabel,
          refreshing,
          syncError: syncError || undefined,
          onRefresh: () => void refreshOnlineData(liveToday),
        }}
        disableSnapshotSave={true}
        error={syncError && online ? syncError : ''}
      />
    </div>
  );
}
