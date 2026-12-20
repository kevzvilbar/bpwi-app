'use client';

import { useEffect, type Dispatch, type SetStateAction } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AccomplishmentReportRow } from '@/lib/accomplishment-form';
import { fetchMissingReportSignatures } from './accomplishment-api';

type SigCache = Record<string, { prepared: string | null; checked: string | null }>;

/**
 * Signatures are kept out of the list query; fetch them for the reports on screen that do not have them yet.
 * `reportSigCache` seeds every requested id, so a report the query cannot see is not refetched forever.
 */
export function useMissingReportSignatures(
  sb: SupabaseClient,
  reports: ReadonlyArray<AccomplishmentReportRow | null | undefined>,
  reportSigCache: SigCache,
  setReportSigCache: Dispatch<SetStateAction<SigCache>>,
) {
  const key = reports.map((r) => r?.id ?? '').join('|');
  useEffect(() => {
    const candidates = reports.filter(
      (r): r is AccomplishmentReportRow =>
        Boolean(r && r.id && r.prepared_signature_data === undefined && r.checked_signature_data === undefined && !reportSigCache[r.id]),
    );
    const ids = Array.from(new Set(candidates.map((c) => c.id)));
    if (ids.length === 0) return;
    let cancelled = false;
    void fetchMissingReportSignatures(sb, ids).then((map) => {
      if (!cancelled && map) setReportSigCache((prev) => ({ ...prev, ...map }));
    });
    return () => {
      cancelled = true;
    };
    // `reports` is rebuilt every render; its ids (plus the cache) are what the effect depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reportSigCache, sb]);
}
