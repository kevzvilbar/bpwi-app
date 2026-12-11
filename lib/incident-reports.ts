/**
 * Pure domain logic, validation, filtering, and BPHRD-F-0043 print formatting helpers
 * for Incident Reports. Intentionally free of `@/` imports for fast `node:test` execution.
 */

export type IncidentReportStatus = 'draft' | 'submitted' | 'returned' | 'noted';
export type IncidentStatusFilter = 'all' | 'pending' | 'returned' | 'noted' | 'draft';
export type IncidentScopeTab = 'inbox' | 'mine';

export const INCIDENT_FORM_CODE = 'BPHRD-F-0043';
export const INCIDENT_FORM_TITLE = 'INCIDENT REPORT FORM';
export const INCIDENT_DEFAULT_LOCATION = 'ILOILO';
export const INCIDENT_MAX_PHOTOS = 4;

export interface IncidentSectionSpec {
  key: 'incident_details' | 'incident_causes' | 'immediate_action_plan' | 'follow_up_recommendation';
  label: string;
  prompt: string;
  minLines: number;
  required: boolean;
  placeholder: string;
}

export const INCIDENT_SECTIONS: readonly IncidentSectionSpec[] = [
  {
    key: 'incident_details',
    label: 'INCIDENT DETAILS:',
    prompt: '(How the incident happened, factors leading to the event and what took place. Be as specific as possible).',
    minLines: 5,
    required: true,
    placeholder: 'Describe clearly what happened, sequence of events, equipment or site involved, and who witnessed or responded...',
  },
  {
    key: 'incident_causes',
    label: 'INCIDENT CAUSES:',
    prompt: '(What are the possible source/origin of the incident?)',
    minLines: 4,
    required: true,
    placeholder: 'State the root or contributing cause(s) identified (equipment wear, power interruption, procedure gap, external factor, etc.)...',
  },
  {
    key: 'immediate_action_plan',
    label: 'IMMEDIATE ACTION PLAN:',
    prompt: '(What are the solutions made to solve the incident).',
    minLines: 4,
    required: true,
    placeholder: 'Detail the immediate containment, repair, isolation, or corrective actions taken on site...',
  },
  {
    key: 'follow_up_recommendation',
    label: 'FOLLOW UP RECOMMENDATION:',
    prompt: '(What are the suggestions or recommendation to the person involved)?',
    minLines: 3,
    required: false,
    placeholder: 'Optional preventive recommendations, follow-up checks, spare parts request, or coaching notes...',
  },
];

export interface IncidentReportRow {
  id: string;
  organization_id: string;
  status: IncidentReportStatus;
  reported_by: string | null;
  reporter_operator_id: string | null;
  assigned_superior_id: string | null;
  involved_operator_ids: string[];
  involved_employees: string;
  position: string;
  division_dept: string;
  immediate_superior: string;
  site_or_well: string | null;
  location: string;
  incident_date: string;
  incident_time: string;
  incident_details: string;
  incident_causes: string;
  immediate_action_plan: string;
  follow_up_recommendation: string;
  prepared_by_name: string;
  prepared_signature_data: string | null;
  submitted_at: string | null;
  noted_by: string | null;
  noted_at: string | null;
  noted_by_name: string | null;
  noted_signature_data: string | null;
  return_note: string | null;
  photo_urls: string[];
  photo_storage_paths: string[];
  created_at: string;
  updated_at: string;
}

export interface IncidentReportDraftInput {
  assigned_superior_id: string | null;
  involved_operator_ids: string[];
  involved_employees: string;
  position: string;
  division_dept: string;
  immediate_superior: string;
  site_or_well: string | null;
  location: string;
  incident_date: string;
  incident_time: string;
  incident_details: string;
  incident_causes: string;
  immediate_action_plan: string;
  follow_up_recommendation: string;
  prepared_by_name: string;
  photo_urls: string[];
  photo_storage_paths: string[];
}

export interface IncidentOperatorOption {
  id: string;
  full_name: string;
  position?: string | null;
  default_station?: string | null;
  department_head_id?: string | null;
}

export interface IncidentHeadOption {
  id: string;
  full_name: string;
  role: string;
  job_title?: string | null;
}

export interface IncidentValidationResult {
  valid: boolean;
  errors: Partial<Record<keyof IncidentReportDraftInput, string>>;
  summary: string;
}

export function getIncidentStatusMeta(status: IncidentReportStatus): {
  label: string;
  tone: 'neutral' | 'info' | 'warn' | 'ok';
} {
  switch (status) {
    case 'submitted':
      return { label: 'Pending Note', tone: 'info' };
    case 'returned':
      return { label: 'Returned', tone: 'warn' };
    case 'noted':
      return { label: 'Noted', tone: 'ok' };
    default:
      return { label: 'Draft', tone: 'neutral' };
  }
}

export function canFileIncidentReport(role: string): boolean {
  return role === 'admin' || role === 'manager' || role === 'operator' || role === 'scheduler';
}

export function canViewAllIncidents(role: string): boolean {
  return role === 'admin' || role === 'manager';
}

export function canEditIncidentReport(
  report: Pick<IncidentReportRow, 'status' | 'reported_by'>,
  ctx: { userId: string; role: string },
): boolean {
  if (report.status !== 'draft' && report.status !== 'returned') return false;
  return report.reported_by === ctx.userId || ctx.role === 'admin';
}

export function canDeleteIncidentReport(
  report: Pick<IncidentReportRow, 'status' | 'reported_by'>,
  ctx: { userId: string; role: string },
): boolean {
  if (ctx.role === 'admin') return true;
  return report.status === 'draft' && report.reported_by === ctx.userId;
}

export function getIncidentReviewCapability(
  report: Pick<IncidentReportRow, 'status' | 'reported_by'>,
  ctx: { userId: string; role: string },
): { canReview: boolean; canNote: boolean; canReturn: boolean; selfNoteBlocked: boolean } {
  const isReviewer = ctx.role === 'admin' || ctx.role === 'manager';
  if (!isReviewer || report.status !== 'submitted') {
    return { canReview: false, canNote: false, canReturn: false, selfNoteBlocked: false };
  }
  const selfNoteBlocked = ctx.role !== 'admin' && report.reported_by === ctx.userId;
  return {
    canReview: true,
    canNote: !selfNoteBlocked,
    canReturn: !selfNoteBlocked,
    selfNoteBlocked,
  };
}

export function composeLocationWithSite(siteOrWell: string | null | undefined, fallback = INCIDENT_DEFAULT_LOCATION): string {
  const cleanSite = (siteOrWell ?? '').trim();
  if (!cleanSite) return fallback;
  if (/iloilo/i.test(cleanSite)) return cleanSite;
  return `${cleanSite}, ${INCIDENT_DEFAULT_LOCATION}`;
}

export function buildDefaultIncidentDraft(ctx: {
  today: string;
  nowTime?: string;
  userName: string;
  userJobTitle?: string | null;
  operatorId?: string | null;
  operators: readonly IncidentOperatorOption[];
  heads: readonly IncidentHeadOption[];
}): IncidentReportDraftInput {
  const ownOp = ctx.operatorId ? ctx.operators.find((o) => o.id === ctx.operatorId) ?? null : null;
  const superiorHead = ownOp?.department_head_id
    ? ctx.heads.find((h) => h.id === ownOp.department_head_id) ?? null
    : ctx.heads.find((h) => h.role === 'manager') ?? ctx.heads[0] ?? null;

  return {
    assigned_superior_id: superiorHead?.id ?? null,
    involved_operator_ids: ownOp ? [ownOp.id] : [],
    involved_employees: ownOp?.full_name ?? ctx.userName.trim(),
    position: (ownOp?.position ?? ctx.userJobTitle ?? '').trim(),
    division_dept: (ownOp?.default_station ?? 'Operations').trim(),
    immediate_superior: superiorHead?.full_name ?? '',
    site_or_well: null,
    location: INCIDENT_DEFAULT_LOCATION,
    incident_date: ctx.today,
    incident_time: ctx.nowTime ?? '',
    incident_details: '',
    incident_causes: '',
    immediate_action_plan: '',
    follow_up_recommendation: '',
    prepared_by_name: ctx.userName.trim() || ownOp?.full_name || '',
    photo_urls: [],
    photo_storage_paths: [],
  };
}

export function draftFromIncidentRow(row: IncidentReportRow): IncidentReportDraftInput {
  return {
    assigned_superior_id: row.assigned_superior_id,
    involved_operator_ids: [...(row.involved_operator_ids ?? [])],
    involved_employees: row.involved_employees ?? '',
    position: row.position ?? '',
    division_dept: row.division_dept ?? '',
    immediate_superior: row.immediate_superior ?? '',
    site_or_well: row.site_or_well ?? null,
    location: row.location || INCIDENT_DEFAULT_LOCATION,
    incident_date: row.incident_date,
    incident_time: row.incident_time ?? '',
    incident_details: row.incident_details ?? '',
    incident_causes: row.incident_causes ?? '',
    immediate_action_plan: row.immediate_action_plan ?? '',
    follow_up_recommendation: row.follow_up_recommendation ?? '',
    prepared_by_name: row.prepared_by_name ?? '',
    photo_urls: [...(row.photo_urls ?? [])],
    photo_storage_paths: [...(row.photo_storage_paths ?? [])],
  };
}

export function validateIncidentForSubmit(draft: IncidentReportDraftInput): IncidentValidationResult {
  const errors: Partial<Record<keyof IncidentReportDraftInput, string>> = {};
  if (!draft.involved_employees.trim()) {
    errors.involved_employees = 'Enter the name(s) of involved employee(s).';
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test((draft.incident_date ?? '').trim())) {
    errors.incident_date = 'Select the date of the incident.';
  }
  if (!draft.incident_details.trim()) {
    errors.incident_details = 'Describe how the incident happened and what took place.';
  }
  if (!draft.incident_causes.trim()) {
    errors.incident_causes = 'Provide the possible source or origin of the incident.';
  }
  if (!draft.immediate_action_plan.trim()) {
    errors.immediate_action_plan = 'State the immediate solutions or actions taken.';
  }
  const firstMsg = Object.values(errors)[0] ?? '';
  return {
    valid: Object.keys(errors).length === 0,
    errors,
    summary: firstMsg,
  };
}

export function filterIncidentReports(
  reports: readonly IncidentReportRow[],
  opts: {
    scope: IncidentScopeTab;
    userId: string;
    status: IncidentStatusFilter;
    query: string;
  },
): IncidentReportRow[] {
  const tokens = opts.query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  return reports.filter((row) => {
    if (opts.scope === 'mine' && row.reported_by !== opts.userId) return false;
    if (opts.status === 'pending' && row.status !== 'submitted') return false;
    if (opts.status === 'draft' && row.status !== 'draft') return false;
    if (opts.status === 'returned' && row.status !== 'returned') return false;
    if (opts.status === 'noted' && row.status !== 'noted') return false;

    if (tokens.length > 0) {
      const haystack = [
        row.involved_employees,
        row.position,
        row.division_dept,
        row.immediate_superior,
        row.site_or_well ?? '',
        row.location,
        row.incident_date,
        row.incident_details,
        row.incident_causes,
        row.immediate_action_plan,
        row.prepared_by_name,
        row.noted_by_name ?? '',
      ]
        .join(' ')
        .toLowerCase();
      for (const tok of tokens) {
        if (!haystack.includes(tok)) return false;
      }
    }

    return true;
  });
}

export function formatIncidentPrintDate(isoDate: string | null | undefined): string {
  const clean = (isoDate ?? '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!match) return clean;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const monthName = months[monthIdx];
  if (!monthName) return clean;
  return `${monthName} ${day}, ${year}`;
}

export function formatIncidentPrintTime(rawTime: string | null | undefined): string {
  const clean = (rawTime ?? '').trim();
  if (!clean) return '';
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(clean);
  if (!match) return clean;
  const h24 = Number(match[1]);
  const mins = match[2];
  if (!Number.isFinite(h24) || h24 < 0 || h24 > 23) return clean;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return `${h12}:${mins} ${suffix}`;
}

/**
 * Wraps narrative text into individual ruled-line strings for the verbatim BPHRD-F-0043 form,
 * preserving explicit line breaks and padding up to `minLines` so blank or short forms retain
 * the exact ruled-line structure of the paper template.
 */
export function splitTextIntoRuledLines(
  text: string | null | undefined,
  minLines: number,
  maxCharsPerLine = 92,
): string[] {
  const normalized = (text ?? '').replace(/\r\n/g, '\n').trim();
  const lines: string[] = [];

  if (normalized) {
    const paragraphs = normalized.split('\n');
    for (const para of paragraphs) {
      const trimmed = para.trim();
      if (!trimmed) {
        lines.push('');
        continue;
      }
      const words = trimmed.split(/\s+/);
      let current = '';
      for (const word of words) {
        if (!current) {
          if (word.length <= maxCharsPerLine) {
            current = word;
          } else {
            for (let i = 0; i < word.length; i += maxCharsPerLine) {
              const chunk = word.slice(i, i + maxCharsPerLine);
              if (i + maxCharsPerLine < word.length) lines.push(chunk);
              else current = chunk;
            }
          }
        } else if (current.length + 1 + word.length <= maxCharsPerLine) {
          current = `${current} ${word}`;
        } else {
          lines.push(current);
          if (word.length <= maxCharsPerLine) {
            current = word;
          } else {
            current = '';
            for (let i = 0; i < word.length; i += maxCharsPerLine) {
              const chunk = word.slice(i, i + maxCharsPerLine);
              if (i + maxCharsPerLine < word.length) lines.push(chunk);
              else current = chunk;
            }
          }
        }
      }
      if (current) lines.push(current);
    }
  }

  while (lines.length < minLines) {
    lines.push('');
  }
  return lines;
}

export function isMissingIncidentReportsTableError(err: unknown): boolean {
  if (!err) return false;
  const e = err as { code?: string; message?: string };
  const combined = `${e.code ?? ''} ${e.message ?? ''}`;
  return /42P01|PGRST205|incident_reports.*does not exist|Could not find the table.*incident_reports/i.test(combined);
}
