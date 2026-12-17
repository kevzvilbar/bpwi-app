'use client';

import { useCallback } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AccomplishmentReportRow } from '@/lib/accomplishment-form';
import { duplicateInfo } from '@/lib/accomplishment-duplicate-detect';
import { getErrorMessage } from '@/lib/error-utils';
import { deleteAccomplishmentReport } from './accomplishment-api';

type Msg = { kind: 'ok' | 'err'; text: string } | null;

function describe(r: AccomplishmentReportRow): string {
  return `${r.prepared_by_name || 'Staff'}, ${r.report_date}, ${r.status}, ${r.entries.length} row${r.entries.length === 1 ? '' : 's'}`;
}

/** Admin action: delete a report that duplicates another one, after a confirmation that names both copies. */
export function useDeleteDuplicateReport(opts: {
  sb: SupabaseClient;
  reports: AccomplishmentReportRow[];
  setReports: (updater: (prev: AccomplishmentReportRow[]) => AccomplishmentReportRow[]) => void;
  setMsg: (m: Msg) => void;
  onDeleted: (keepId: string) => void;
}) {
  const { sb, reports, setReports, setMsg, onDeleted } = opts;
  return useCallback(
    async (report: AccomplishmentReportRow) => {
      const info = duplicateInfo(report, reports);
      if (!info) {
        setMsg({ kind: 'err', text: 'This report has no duplicate, so it was not deleted.' });
        return;
      }
      const warn = report.status === 'checked' ? '\n\nThis copy is already CHECKED and signed by a head.' : '';
      const ok = window.confirm(
        `Delete this duplicate?\n\nDelete: ${describe(report)}\nKeep: ${describe(info.keep)}${
          info.isSuggestedDelete ? '' : '\n\nNote: the other copy looks more complete.'
        }${warn}\n\nThis cannot be undone.`,
      );
      if (!ok) return;
      try {
        const res = await deleteAccomplishmentReport(sb, report.id);
        if (!res.ok) {
          setMsg({ kind: 'err', text: res.errorMessage ?? 'Failed to delete the report.' });
          return;
        }
        setReports((prev) => prev.filter((r) => r.id !== report.id));
        onDeleted(report.id === info.keep.id ? (info.twins[0]?.id ?? info.keep.id) : info.keep.id);
        setMsg({ kind: 'ok', text: 'Duplicate report deleted.' });
      } catch (err) {
        setMsg({ kind: 'err', text: getErrorMessage(err, 'Failed to delete the report.') });
      }
    },
    [sb, reports, setReports, setMsg, onDeleted],
  );
}
