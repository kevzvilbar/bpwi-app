'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { fmtTimeManila, manilaNowMinutes, manilaToday } from '@/lib/date';
import { fetchAndPersistFieldSnapshot } from '@/lib/browser/offline';
import { pruneReviewWindow } from '@/lib/activity-review-queue';
import { getErrorMessage } from '@/lib/error-utils';
import type { DailyActivityRow } from '@/lib/activity-types';
import { USER_SIGNATURE_UPDATED_EVENT } from '@/components/SignaturePadModal';
import {
  loadFieldReferenceSnapshot,
  saveFieldReferenceSnapshot,
  type FieldReferenceSnapshot,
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
        const res = await fetchAndPersistFieldSnapshot(targetDate, (cachedForUser) => {
          setSnapshot((prev) => prev ?? cachedForUser);
          setLoadingInitial(false);
        });
        if (res.status === 'unauthenticated') {
          router.replace('/login');
          return;
        }
        if (res.status === 'error') {
          setSyncError(res.message);
          return;
        }
        if (res.warning) {
          setSyncError(res.warning);
        }
        setSnapshot(res.snapshot);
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

  if (!snapshot && (loadingInitial || (online && refreshing))) {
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
        onWorkChanged={() => { if (navigator.onLine) void refreshOnlineData(liveToday); }}
        unassignedWork={snapshot.unassignedWork} facilityStatuses={snapshot.facilityStatuses} ongoingOrders={snapshot.ongoingOrders}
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
