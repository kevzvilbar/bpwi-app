import type { OfflineMutationKind } from './offline-queue-policy.ts';

type Row = Record<string, unknown>;

/**
 * Human-readable summary for a queued field activity item in the offline queue inspector.
 */
export function describeQueuedActivity(payload: Row, editingId?: string | null): { title: string; subtitle: string } {
  const rawType = typeof payload.activity_type === 'string' ? payload.activity_type : 'field_activity';
  const typeLabel = rawType.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const isUpdate = typeof editingId === 'string' && editingId.trim().length > 0;
  const date = typeof payload.activity_date === 'string' ? payload.activity_date : '';
  const modernLocation = [
    typeof payload.site_or_well === 'string' ? payload.site_or_well.trim() : '',
    typeof payload.block_lot === 'string' ? payload.block_lot.trim() : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const legacyLocation =
    typeof payload.sub_site === 'string' && payload.sub_site.trim()
      ? payload.sub_site.trim()
      : typeof payload.location_note === 'string' && payload.location_note.trim()
        ? payload.location_note.trim()
        : '';
  const location = modernLocation || legacyLocation;
  const notes = typeof payload.notes === 'string' ? payload.notes.trim() : '';
  const subtitleParts = [date, location, notes ? notes.slice(0, 60) : ''].filter(Boolean);
  return {
    title: isUpdate ? `${typeLabel} (Update)` : typeLabel,
    subtitle: subtitleParts.join(' · ') || 'Queued field log',
  };
}

/**
 * Human-readable summary for a queued accomplishment report in the offline queue inspector.
 */
export function describeQueuedReport(payload: Row, editingId: string | null): { title: string; subtitle: string } {
  const date = typeof payload.report_date === 'string' ? payload.report_date : '';
  const status = typeof payload.status === 'string' ? payload.status : 'draft';
  const entryCount = Array.isArray(payload.entries) ? payload.entries.length : 0;
  const action = editingId ? 'Update' : status === 'submitted' ? 'Submit' : 'Save draft';
  const subtitleParts = [
    date,
    entryCount > 0 ? `${entryCount} row${entryCount === 1 ? '' : 's'}` : '',
    status === 'submitted' ? 'Pending send to head' : 'Draft',
  ].filter(Boolean);
  return {
    title: `Shift Report (${action})`,
    subtitle: subtitleParts.join(' · ') || 'Queued shift report',
  };
}

export function describeQueuedMutation(kind: OfflineMutationKind, payload: Row): { title: string; subtitle: string } {
  if (kind === 'pavia_daily_reading') {
    const rDate = typeof payload.reading_date === 'string' ? payload.reading_date : 'Daily';
    const power = payload.power_meter_kwh != null ? `${String(payload.power_meter_kwh)} kWh` : '';
    const dist = payload.distribution_m3 != null ? `${String(payload.distribution_m3)} m³ Dist` : '';
    return {
      title: `Pavia Plant Meters (${rDate})`,
      subtitle: [power, dist].filter(Boolean).join(' · ') || 'Queued Pavia Plant meter reading',
    };
  }
  if (kind === 'pm_task_status') {
    const status = typeof payload.status === 'string' ? payload.status : 'updated';
    const action = status === 'done' ? 'Mark Done' : status === 'planned' ? 'Reopen' : status;
    const taskTitle = typeof payload.taskTitle === 'string' ? payload.taskTitle : 'PM Task';
    const completedAt = typeof payload.completed_at === 'string' ? payload.completed_at : '';
    const remarks = typeof payload.remarks === 'string' ? payload.remarks : '';
    return {
      title: `PM Task (${action})`,
      subtitle: [taskTitle, completedAt, remarks].filter(Boolean).join(' · ') || 'Queued PM status change',
    };
  }
  if (kind === 'shift_handover') {
    const date = typeof payload.handover_date === 'string' ? payload.handover_date : '';
    const plant = typeof payload.plant_status === 'string' ? payload.plant_status : '';
    const summary = typeof payload.summary === 'string' ? payload.summary : '';
    return {
      title: 'Shift Handover',
      subtitle: [date, plant, summary].filter(Boolean).join(' · ') || 'Queued handover note',
    };
  }
  const joNumber = typeof payload.joNumber === 'string' && payload.joNumber ? payload.joNumber : 'Update';
  const status = typeof payload.status === 'string' ? payload.status : 'updated';
  const tat = typeof payload.tat_justification === 'string' ? payload.tat_justification : '';
  return {
    title: `Job Order (${joNumber})`,
    subtitle: [status, tat].filter(Boolean).join(' · ') || 'Queued job order update',
  };
}

/** Formats the sign-out warning message across queued mutations/logs and saved form drafts. */
export function describeSignOutOfflineWarning(summary: { queued: number; drafts: number }): string {
  const { queued, drafts } = summary;
  const parts: string[] = [];
  if (queued > 0) {
    parts.push(`${queued} queued offline item${queued === 1 ? '' : 's'} not yet uploaded`);
  }
  if (drafts > 0) {
    parts.push(`${drafts} saved form draft${drafts === 1 ? '' : 's'} (including attached photos)`);
  }
  if (parts.length === 0) return '';
  return `You have ${parts.join(' and ')} on this device. Signing out will permanently delete your unsaved and queued offline work so it cannot leak to the next user.`;
}
