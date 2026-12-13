/**
 * Pure domain logic, validation, filtering, and BPHRD-F-0043 print formatting helpers
 * for Incident Reports. Intentionally free of `@/` imports for fast `node:test` execution.
 */

import { incidentReportSubmitSchema, validateWithZod } from './form-schemas.ts';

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
  if (report.status === 'noted') {
    // A noted report can be re-edited; saving sends it back to Pending Note for re-noting.
    return report.reported_by === ctx.userId || ctx.role === 'admin' || ctx.role === 'manager';
  }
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
): { canReview: boolean; canNote: boolean; canReturn: boolean; canFlag: boolean; selfNoteBlocked: boolean } {
  const isReviewer = ctx.role === 'admin' || ctx.role === 'manager';
  if (isReviewer && report.status === 'noted') {
    // Flag a noted report: it goes back to its creator for revision (migration 081). Not on your own report.
    const ownReport = ctx.role !== 'admin' && report.reported_by === ctx.userId;
    return { canReview: false, canNote: false, canReturn: false, canFlag: !ownReport, selfNoteBlocked: false };
  }
  if (!isReviewer || report.status !== 'submitted') {
    return { canReview: false, canNote: false, canReturn: false, canFlag: false, selfNoteBlocked: false };
  }
  const selfNoteBlocked = ctx.role !== 'admin' && report.reported_by === ctx.userId;
  return {
    canReview: true,
    canNote: !selfNoteBlocked,
    canReturn: !selfNoteBlocked,
    canFlag: false,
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
  const res = validateWithZod(incidentReportSubmitSchema, {
    involved_employees: draft.involved_employees ?? '',
    incident_date: draft.incident_date ?? '',
    incident_details: draft.incident_details ?? '',
    incident_causes: draft.incident_causes ?? '',
    immediate_action_plan: draft.immediate_action_plan ?? '',
  });
  if (res.ok) {
    return { valid: true, errors: {}, summary: '' };
  }
  const errors = res.fieldErrors as Partial<Record<keyof IncidentReportDraftInput, string>>;
  return {
    valid: false,
    errors,
    summary: res.error,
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
 * Cleans narrative text for the ruled-line areas of the verbatim BPHRD-F-0043 form: normalises line
 * endings, collapses runs of spaces inside each line and trims the ends, while keeping every explicit
 * line break (a blank line stays a blank ruled line). It does not wrap: the browser wraps the text at
 * the real width of the rule, so the words always run the full length of the line on screen and in print.
 */
export function normalizeRuledText(text: string | null | undefined): string {
  return (text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t\u00A0]+/g, ' ').trim())
    .join('\n')
    .trim();
}

/**
 * How many rule lines to draw behind a narrative: at least `minLines`, and enough to cover the text even on
 * the narrowest sheet (50 characters per line is far below what a line really holds). The rules are clipped
 * to the text height, so drawing more than needed is invisible.
 */
export function incidentRuleCount(normalizedText: string, minLines: number): number {
  const upperBound = normalizedText
    .split('\n')
    .reduce((sum, para) => sum + Math.max(1, Math.ceil(para.length / 50)), 0);
  return Math.min(400, Math.max(minLines, upperBound));
}

export function isMissingIncidentReportsTableError(err: unknown): boolean {
  if (!err) return false;
  const e = err as { code?: string; message?: string };
  const combined = `${e.code ?? ''} ${e.message ?? ''}`;
  return /42P01|PGRST205|incident_reports.*does not exist|Could not find the table.*incident_reports/i.test(combined);
}
