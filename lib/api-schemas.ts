import { z } from 'zod';
import { isValidActivityStoragePath } from './activity-media.ts';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(iso: string): boolean {
  if (!ISO_DATE_RE.test(iso)) return false;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const photoProxyQuerySchema = z.object({
  path: z
    .string()
    .trim()
    .min(1, 'Invalid photo path')
    .max(512, 'Invalid photo path')
    .refine((val) => isValidActivityStoragePath(val), 'Invalid photo path'),
});

export function parsePhotoProxyQuery(
  searchParams: URLSearchParams,
): { ok: true; path: string } | { ok: false; error: string } {
  const parsed = photoProxyQuerySchema.safeParse({
    path: searchParams.get('path') ?? '',
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message || 'Invalid photo path' };
  }
  return { ok: true, path: parsed.data.path };
}

export type PmExportStatus = 'planned' | 'done' | 'postponed';

const optionalIsoDateSchema = z
  .string()
  .trim()
  .refine((v) => v === '' || isValidCalendarDate(v), 'Invalid date format (expected YYYY-MM-DD)');

const pmExportQuerySchema = z.object({
  from: optionalIsoDateSchema,
  to: optionalIsoDateSchema,
  type: z.string().trim().max(64, 'Activity type filter is too long'),
  status: z.enum(['', 'planned', 'done', 'postponed'], {
    error: 'Invalid PM status filter',
  }),
  area: z.string().trim().max(160, 'Area filter is too long'),
  label: z.string().trim().max(80, 'Export filename label is too long'),
});

export interface ParsedPmExportQuery {
  from: string;
  to: string;
  typeFilter: string;
  statusFilter: PmExportStatus | null;
  areaFilter: string;
  safeLabel: string;
}

export function parsePmExportQuery(
  searchParams: URLSearchParams,
  defaultYear: string,
): { ok: true; data: ParsedPmExportQuery } | { ok: false; error: string } {
  const parsed = pmExportQuerySchema.safeParse({
    from: searchParams.get('from') ?? '',
    to: searchParams.get('to') ?? '',
    type: searchParams.get('type') ?? '',
    status: searchParams.get('status') ?? '',
    area: searchParams.get('area') ?? '',
    label: searchParams.get('label') ?? '',
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message || 'Invalid PM export query parameters' };
  }

  const from = parsed.data.from || `${defaultYear}-01-01`;
  const to = parsed.data.to || `${defaultYear}-12-31`;
  if (to < from) {
    return { ok: false, error: 'End date must be on or after start date' };
  }

  const rawLabel = parsed.data.label || `${from}_to_${to}`;
  const safeLabel = rawLabel.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80) || `${from}_to_${to}`;

  return {
    ok: true,
    data: {
      from,
      to,
      typeFilter: parsed.data.type,
      statusFilter: parsed.data.status === '' ? null : parsed.data.status,
      areaFilter: parsed.data.area,
      safeLabel,
    },
  };
}

const leaveExportQuerySchema = z.object({
  y: z
    .string()
    .trim()
    .refine((v) => v === '' || /^\d{4}$/.test(v), 'Invalid year parameter (expected 4-digit year)')
    .refine((v) => {
      if (v === '') return true;
      const n = Number(v);
      return Number.isInteger(n) && n >= 2000 && n <= 2100;
    }, 'Year must be between 2000 and 2100'),
});

export function parseLeaveExportQuery(
  searchParams: URLSearchParams,
  defaultYear: number,
): { ok: true; year: number } | { ok: false; error: string } {
  const parsed = leaveExportQuerySchema.safeParse({
    y: searchParams.get('y') ?? '',
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message || 'Invalid year parameter' };
  }
  const year = parsed.data.y === '' ? defaultYear : Number(parsed.data.y);
  return { ok: true, year };
}

const accomplishmentNudgeBodySchema = z.object({
  targetUserId: z.string().uuid('Invalid target employee ID'),
  reportDate: z
    .string()
    .trim()
    .refine((v) => isValidCalendarDate(v), 'Expected YYYY-MM-DD report date'),
  shiftTypeId: z.string().uuid('Invalid shift type ID').nullable().optional(),
  note: z.string().trim().max(240, 'Reminder note must be 240 characters or fewer').nullable().optional(),
});

export interface ParsedAccomplishmentNudgeBody {
  targetUserId: string;
  reportDate: string;
  shiftTypeId: string | null;
  note: string | null;
}

export function parseAccomplishmentNudgeBody(
  raw: unknown,
): { ok: true; data: ParsedAccomplishmentNudgeBody } | { ok: false; error: string } {
  const parsed = accomplishmentNudgeBodySchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message || 'Invalid reminder request.',
    };
  }
  return {
    ok: true,
    data: {
      targetUserId: parsed.data.targetUserId,
      reportDate: parsed.data.reportDate,
      shiftTypeId: parsed.data.shiftTypeId ?? null,
      note: parsed.data.note && parsed.data.note.length > 0 ? parsed.data.note : null,
    },
  };
}

const importOptionsQuerySchema = z.object({
  dryRun: z
    .string()
    .nullable()
    .transform((v) => v === 'true'),
  overwrite: z
    .string()
    .nullable()
    .transform((v) => v === 'true'),
});

export function parseImportQueryOptions(searchParams: URLSearchParams): {
  dryRun: boolean;
  overwrite: boolean;
} {
  const parsed = importOptionsQuerySchema.safeParse({
    dryRun: searchParams.get('dryRun'),
    overwrite: searchParams.get('overwrite'),
  });
  return parsed.success ? parsed.data : { dryRun: false, overwrite: false };
}
