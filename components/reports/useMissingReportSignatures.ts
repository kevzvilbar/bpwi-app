'use client';

import { useEffect, type Dispatch, type SetStateAction } from 'react';
import type { AccomplishmentReportRow } from '@/lib/accomplishment-form';
import { fetchMissingReportSignatures } from '@/lib/browser/accomplishment';

type SigCache = Record<string, { prepared: string | null; checked: string | null }>;

/**
 * Signatures are kept out of the list query; fetch them for the reports on screen that do not have them yet.
 * `reportSigCache` seeds every requested id, so a report the query cannot see is not refetched forever.
 */
export function useMissingReportSignatures(
  reports: ReadonlyArray<AccomplishmentReportRow | null | undefined>,
  reportSigCache: SigCache,
  setReportSigCache: Dispatch<SetStateAction<SigCache>>,
) {
  // Depend on the pending UUIDs, even when the parent recreates the list.
  const pending = new Set<string>();
  for (const r of reports) {
    if (r?.id && r.prepared_signature_data === undefined && r.checked_signature_data === undefined && !reportSigCache[r.id]) {
      pending.add(r.id);
    }
  }
  const key = [...pending].sort().join('|');
  useEffect(() => {
    if (!key) return;
    const ids = key.split('|');
    let cancelled = false;
    void fetchMissingReportSignatures(ids).then((map) => {
      if (!cancelled && map) setReportSigCache((prev) => ({ ...prev, ...map }));
    });
    return () => {
      cancelled = true;
    };
  }, [key, setReportSigCache]);
}
