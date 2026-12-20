'use client';

import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AccomplishmentEntry } from '@/lib/accomplishment-form';
import {
  describeLogBlockers,
  describeRefresh,
  entryLogStates,
  linkedLogIds,
  refreshEntriesFromLogs,
  reportLogBlockers,
  type LinkedLog,
  type LogReviewState,
} from '@/lib/accomplishment-log-review';
import { fetchLinkedLogs } from './accomplishment-api';

export type LinkedLogReview = {
  /** Review state per report row id, for rows that have a log behind them. */
  states: ReadonlyMap<string, LogReviewState>;
  /** Why the report cannot be sent (flagged logs), or null. */
  sendBlockReason: string | null;
  /** Why the report cannot be approved (logs not verified), or null. */
  approveBlockReason: string | null;
};

const NONE: LinkedLogReview = { states: new Map(), sendBlockReason: null, approveBlockReason: null };

/**
 * Live review state of the logs inside a set of report rows. Re-reads when the set of linked logs changes (or
 * `refreshKey` does), so the chips and disabled buttons follow the logs as heads verify or flag them.
 */
export function useLinkedLogs(
  sb: SupabaseClient,
  orgId: string,
  entries: readonly AccomplishmentEntry[],
  refreshKey: string | number | null = null,
): LinkedLogReview {
  const [logs, setLogs] = useState<ReadonlyMap<string, LinkedLog>>(new Map());
  const idsKey = useMemo(() => linkedLogIds(entries).sort().join(','), [entries]);

  useEffect(() => {
    if (!idsKey) {
      setLogs(new Map());
      return;
    }
    let cancelled = false;
    void fetchLinkedLogs(sb, orgId, idsKey.split(',')).then((res) => {
      if (!cancelled && res.ok) setLogs(new Map(res.logs.map((l) => [l.id, l])));
    });
    return () => {
      cancelled = true;
    };
  }, [sb, orgId, idsKey, refreshKey]);

  return useMemo(() => {
    if (!logs.size) return NONE;
    return {
      states: entryLogStates(entries, logs),
      sendBlockReason: describeLogBlockers(reportLogBlockers(entries, logs, 'submit'), 'submit'),
      approveBlockReason: describeLogBlockers(reportLogBlockers(entries, logs, 'approve'), 'approve'),
    };
  }, [entries, logs]);
}

/**
 * Fresh check right before sending or approving (the cached state above can be minutes old). Returns the reason
 * to stop, or null to go ahead. A failed lookup returns null: the database refuses the same cases when it saves.
 */
export async function guardReportLogs(
  sb: SupabaseClient,
  orgId: string,
  entries: readonly AccomplishmentEntry[],
  mode: 'submit' | 'approve',
): Promise<string | null> {
  const res = await fetchLinkedLogs(sb, orgId, linkedLogIds(entries));
  if (!res.ok) return null;
  return describeLogBlockers(reportLogBlockers(entries, new Map(res.logs.map((l) => [l.id, l])), mode), mode);
}

/**
 * When a draft or returned report is opened, brings its rows up to date with their logs: an operator who corrected a
 * flagged log sees the correction in the report without pulling everything again, and a hand-edited row is kept.
 * Runs once per opened report.
 */
export function useRefreshEntriesFromLogs(opts: {
  sb: SupabaseClient;
  orgId: string;
  reportId: string | null;
  editable: boolean;
  entries: readonly AccomplishmentEntry[];
  areaCodeById: ReadonlyMap<string, string>;
  setEntries: Dispatch<SetStateAction<AccomplishmentEntry[]>>;
  onNotice: (text: string) => void;
}) {
  const { sb, orgId, reportId, editable, entries, areaCodeById, setEntries, onNotice } = opts;
  const doneFor = useRef<string | null>(null);
  const latest = useRef({ entries, areaCodeById, setEntries, onNotice });
  latest.current = { entries, areaCodeById, setEntries, onNotice };

  useEffect(() => {
    if (!reportId || !editable || doneFor.current === reportId) return;
    const ids = linkedLogIds(latest.current.entries);
    if (!ids.length) return;
    doneFor.current = reportId;
    let cancelled = false;
    void fetchLinkedLogs(sb, orgId, ids).then((res) => {
      if (cancelled || !res.ok || !res.logs.length) return;
      const real = res.logs.filter((l) => !l.is_sample);
      const { areaCodeById: areas, entries: current, setEntries: apply, onNotice: notify } = latest.current;
      const notice = describeRefresh(refreshEntriesFromLogs(current, real, areas));
      apply((prev) => {
        const next = refreshEntriesFromLogs(prev, real, areas).entries;
        return next.every((e, i) => e === prev[i]) ? prev : next;
      });
      if (notice) notify(notice);
    });
    return () => {
      cancelled = true;
    };
  }, [sb, orgId, reportId, editable]);
}
