'use client';

import { useCallback } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AccomplishmentReportRow } from '@/lib/accomplishment-form';
import { getErrorMessage } from '@/lib/error-utils';
import { deleteAccomplishmentReport } from './accomplishment-api';

type Msg = { kind: 'ok' | 'err'; text: string } | null;

/** Admin action: clear every extra copy found by the duplicate check after one confirmation. */
export function useBulkDeleteDuplicates(opts: {
  sb: SupabaseClient;
  setReports: (updater: (prev: AccomplishmentReportRow[]) => AccomplishmentReportRow[]) => void;
  setMsg: (m: Msg) => void;
}) {
  const { sb, setReports, setMsg } = opts;
  return useCallback(
    async (rows: AccomplishmentReportRow[]) => {
      if (rows.length === 0) return;
      const checked = rows.filter((r) => r.status === 'checked').length;
      const lines = rows.slice(0, 8).map((r) => `- ${r.prepared_by_name || 'Staff'}, ${r.report_date}, ${r.status}, ${r.entries.length} row${r.entries.length === 1 ? '' : 's'}`);
      const more = rows.length > 8 ? `\n...and ${rows.length - 8} more` : '';
      const ok = window.confirm(
        `Delete ${rows.length} extra cop${rows.length === 1 ? 'y' : 'ies'}?\n\n${lines.join('\n')}${more}\n\n` +
          `The most complete report in each set is kept.${checked ? `\n${checked} of these ${checked === 1 ? 'is' : 'are'} already CHECKED.` : ''}\n\nThis cannot be undone.`,
      );
      if (!ok) return;
      const deleted = new Set<string>();
      let failure: string | null = null;
      for (const r of rows) {
        try {
          const res = await deleteAccomplishmentReport(sb, r.id);
          if (res.ok) deleted.add(r.id);
          else failure = res.errorMessage ?? 'Failed to delete a report.';
        } catch (err) {
          failure = getErrorMessage(err, 'Failed to delete a report.');
        }
      }
      if (deleted.size > 0) setReports((prev) => prev.filter((r) => !deleted.has(r.id)));
      setMsg(
        failure
          ? { kind: 'err', text: `Deleted ${deleted.size} of ${rows.length}. ${failure}` }
          : { kind: 'ok', text: `Deleted ${deleted.size} duplicate report${deleted.size === 1 ? '' : 's'}.` },
      );
    },
    [sb, setReports, setMsg],
  );
}
