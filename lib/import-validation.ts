import { z } from 'zod';

export interface LegacyOperator {
  id: string;
  name: string;
  role?: string | null;
  phone?: string | null;
  defaultStation?: string | null;
}

export interface LegacyShift {
  id: string;
  label: string;
  name?: string | null;
  hours?: number | null;
  isOff?: boolean;
  bg?: string | null;
  text?: string | null;
}

export interface LegacyArea {
  code: string;
  name?: string | null;
  isLeave?: boolean;
  bg?: string | null;
  text?: string | null;
}

export interface LegacyScheduleCell {
  shift?: string;
  text?: string | null;
  onCall?: string | null;
}

export interface LegacyPmCustomType {
  id?: string;
  label?: string;
  short?: string;
  color?: string;
}

export interface LegacyPmTypeOverride {
  label?: string;
  short?: string;
  color?: string;
}

export interface LegacyPmTask {
  id: string;
  type: string;
  sites?: string[];
  site?: string | null;
  asset?: string | null;
  assignees?: string[];
  date: string;
  status?: string | null;
  doneOn?: string | null;
  notes?: string | null;
}

export interface LegacyImportPayload {
  operators?: LegacyOperator[];
  shifts?: Record<string, LegacyShift>;
  areaLeaves?: LegacyArea[];
  schedule?: Record<string, Record<string, LegacyScheduleCell>>;
  pmTypeOverrides?: Record<string, LegacyPmTypeOverride>;
  pmCustomTypes?: LegacyPmCustomType[];
  pmTasks?: LegacyPmTask[];
}

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const NAMED_COLOR_RE = /^[a-zA-Z]{3,20}$/;
const ALLOWED_PM_STATUSES = new Set(['planned', 'done', 'postponed']);

function isValidCalendarDate(v: string): boolean {
  if (!DATE_KEY_RE.test(v)) return false;
  const [y, m, day] = v.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, day));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === day;
}

function isValidColorToken(raw: string): boolean {
  const trimmed = raw.trim();
  return HEX_COLOR_RE.test(trimmed) || NAMED_COLOR_RE.test(trimmed);
}

const nonEmptyString = z.string().refine((s) => s.trim().length > 0);
const optionalNullableString = z.string().nullable().optional();
const optionalNullableColor = z
  .string()
  .refine((v) => v === '' || isValidColorToken(v))
  .nullable()
  .optional();
const optionalColor = z
  .string()
  .refine((v) => v === '' || isValidColorToken(v))
  .optional();

const operatorSchema = z.object({
  id: nonEmptyString,
  name: nonEmptyString,
  role: optionalNullableString,
  phone: optionalNullableString,
  defaultStation: optionalNullableString,
});

const shiftSchema = z
  .object({
    id: nonEmptyString,
    label: z.string(),
    name: optionalNullableString,
    hours: z.number().finite().nullable().optional(),
    isOff: z.boolean().optional(),
    bg: optionalNullableColor,
    text: optionalNullableColor,
  })
  .refine((s) => s.label.trim().length > 0 || s.id === 'white', {
    message: 'must have non-empty string id and label',
  });

const areaSchema = z.object({
  code: nonEmptyString,
  name: optionalNullableString,
  isLeave: z.boolean().optional(),
  bg: optionalNullableColor,
  text: optionalNullableColor,
});

const scheduleCellSchema = z.object({
  shift: z.string().optional(),
  text: optionalNullableString,
  onCall: optionalNullableString,
});

const pmTypeOverrideSchema = z.object({
  label: z.string().optional(),
  short: z.string().optional(),
  color: optionalColor,
});

const pmCustomTypeSchema = z.object({
  id: z.string().optional(),
  label: z.string().optional(),
  short: z.string().optional(),
  color: optionalColor,
});

const pmTaskSchema = z.object({
  id: nonEmptyString,
  type: nonEmptyString,
  sites: z.array(z.string()).optional(),
  site: optionalNullableString,
  asset: optionalNullableString,
  assignees: z.array(z.string()).optional(),
  date: z.string().refine(isValidCalendarDate, {
    message: 'must use a valid YYYY-MM-DD calendar date',
  }),
  status: z
    .string()
    .refine((s) => s === '' || ALLOWED_PM_STATUSES.has(s), {
      message: 'status must be planned, done, or postponed',
    })
    .nullable()
    .optional(),
  doneOn: optionalNullableString,
  notes: optionalNullableString,
});

export const legacyImportPayloadSchema = z
  .object({
    operators: z.array(operatorSchema).optional(),
    shifts: z.record(z.string(), shiftSchema).optional(),
    areaLeaves: z.array(areaSchema).optional(),
    schedule: z.record(z.string(), z.record(z.string(), scheduleCellSchema)).optional(),
    pmTypeOverrides: z.record(z.string(), pmTypeOverrideSchema).optional(),
    pmCustomTypes: z.array(pmCustomTypeSchema).optional(),
    pmTasks: z.array(pmTaskSchema).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.operators) {
      const seen = new Set<string>();
      for (let i = 0; i < data.operators.length; i += 1) {
        const key = data.operators[i].id.trim();
        if (seen.has(key)) {
          ctx.addIssue({
            code: 'custom',
            path: ['operators', i, 'id'],
            message: `Duplicate operator id "${key}" in operators[${i}]`,
          });
          return;
        }
        seen.add(key);
      }
    }

    if (data.shifts) {
      const seen = new Set<string>();
      for (const [key, shift] of Object.entries(data.shifts)) {
        const sid = shift.id.trim();
        if (seen.has(sid)) {
          ctx.addIssue({
            code: 'custom',
            path: ['shifts', key, 'id'],
            message: `Duplicate shift id "${sid}" in shifts["${key}"]`,
          });
          return;
        }
        seen.add(sid);
      }
    }

    if (data.areaLeaves) {
      const seen = new Set<string>();
      for (let i = 0; i < data.areaLeaves.length; i += 1) {
        const codeKey = data.areaLeaves[i].code.trim().toUpperCase();
        if (seen.has(codeKey)) {
          ctx.addIssue({
            code: 'custom',
            path: ['areaLeaves', i, 'code'],
            message: `Duplicate area/leave code "${codeKey}" in areaLeaves[${i}]`,
          });
          return;
        }
        seen.add(codeKey);
      }
    }

    if (data.schedule) {
      for (const [legacyOp, days] of Object.entries(data.schedule)) {
        for (const dateKey of Object.keys(days)) {
          if (!isValidCalendarDate(dateKey)) {
            ctx.addIssue({
              code: 'custom',
              path: ['schedule', legacyOp, dateKey],
              message: `schedule["${legacyOp}"]["${dateKey}"] must use valid YYYY-MM-DD calendar dates`,
            });
            return;
          }
        }
      }
    }

    if (data.pmTasks) {
      const seen = new Set<string>();
      for (let i = 0; i < data.pmTasks.length; i += 1) {
        const tid = data.pmTasks[i].id.trim();
        if (seen.has(tid)) {
          ctx.addIssue({
            code: 'custom',
            path: ['pmTasks', i, 'id'],
            message: `Duplicate pmTasks id "${tid}" in pmTasks[${i}]`,
          });
          return;
        }
        seen.add(tid);
      }
    }
  });

function formatImportZodError(issue: z.ZodIssue): string {
  if (issue.code === 'custom' && issue.message && issue.message !== 'Invalid input') return issue.message;
  const p = issue.path;
  if (p.length === 0) return 'Import payload must be a JSON object';

  const section = String(p[0]);
  if (p.length === 1) {
    if (section === 'operators' || section === 'areaLeaves' || section === 'pmCustomTypes' || section === 'pmTasks') {
      return `${section} must be an array`;
    }
    if (section === 'shifts' || section === 'schedule' || section === 'pmTypeOverrides') {
      return `${section} must be an object map`;
    }
  }

  if (section === 'operators') {
    const idx = p[1];
    const field = p[2];
    if (field === 'id' || field === 'name' || p.length === 2) {
      return `operators[${String(idx)}] must have non-empty string id and name`;
    }
    return `operators[${String(idx)}] has invalid optional field types`;
  }
  if (section === 'shifts') {
    const key = String(p[1]);
    const field = p[2];
    if (field === 'id' || field === 'label' || p.length === 2) {
      return `shifts["${key}"] must have non-empty string id and label`;
    }
    return `shifts["${key}"] has invalid field values`;
  }
  if (section === 'areaLeaves') {
    const idx = String(p[1]);
    const field = p[2];
    if (field === 'code' || p.length === 2) {
      return `areaLeaves[${idx}] must have a non-empty string code`;
    }
    return `areaLeaves[${idx}] has invalid field values`;
  }
  if (section === 'schedule') {
    const opKey = String(p[1]);
    if (p.length === 2) return `schedule["${opKey}"] must be an object of dates`;
    return `schedule["${opKey}"]["${String(p[2])}"] has invalid cell values`;
  }
  if (section === 'pmTypeOverrides') {
    return `pmTypeOverrides["${String(p[1])}"] has invalid field values`;
  }
  if (section === 'pmCustomTypes') {
    return `pmCustomTypes[${String(p[1])}] has invalid field values`;
  }
  if (section === 'pmTasks') {
    const idx = String(p[1]);
    const field = p[2];
    if (field === 'id' || field === 'type' || p.length === 2) {
      return `pmTasks[${idx}] must have non-empty string id and type`;
    }
    if (field === 'date') {
      return `pmTasks[${idx}].date must use a valid YYYY-MM-DD calendar date`;
    }
    if (field === 'status') {
      return `pmTasks[${idx}].status must be planned, done, or postponed`;
    }
    return `pmTasks[${idx}] has invalid field types`;
  }

  return issue.message || 'Invalid import payload';
}

export function validateImportPayload(
  raw: unknown,
): { ok: true; data: LegacyImportPayload } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Import payload must be a JSON object' };
  }
  const parsed = legacyImportPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return { ok: false, error: first ? formatImportZodError(first) : 'Invalid import payload' };
  }
  return { ok: true, data: parsed.data };
}
