/**
 * Shared Zod validation schemas for client-side forms (Inventory, Gensets,
 * Setup, Organization Branding, and Incident Reports).
 *
 * Intentionally free of `@/` imports so Node's native test runner executes it directly.
 */

import { z } from 'zod';
import {
  computeCountAdjustmentDelta,
  normalizeInventorySiteKey,
  roundQty3,
  type ConsumableCategory,
} from './inventory.ts';

export type ZodValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; fieldErrors: Record<string, string> };

export function validateWithZod<T>(schema: z.ZodType<T>, input: unknown): ZodValidationResult<T> {
  const parsed = schema.safeParse(input);
  if (parsed.success) {
    return { ok: true, data: parsed.data };
  }
  const fieldErrors: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path.length > 0 ? issue.path.map(String).join('.') : '_form';
    if (!(key in fieldErrors)) {
      fieldErrors[key] = issue.message;
    }
  }
  const firstError = parsed.error.issues[0]?.message ?? 'Please check the form fields.';
  return { ok: false, error: firstError, fieldErrors };
}

/* ── Consumable Item (Inventory Catalog) ──────────────────────────────────── */

const CONSUMABLE_CATEGORIES: readonly [ConsumableCategory, ...ConsumableCategory[]] = [
  'chlorine',
  'fuel',
  'chemical',
  'lubricant',
  'supplies',
  'other',
];

function parseNonNegNumber(raw: string | number, fallbackZero = true): number {
  if (typeof raw === 'number') return raw;
  const trimmed = raw.trim();
  if (!trimmed) return fallbackZero ? 0 : Number.NaN;
  return Number(trimmed);
}

export const consumableItemFormSchema = z
  .object({
    name: z.string(),
    category: z.enum(CONSUMABLE_CATEGORIES),
    unit: z.string(),
    threshold: z.union([z.string(), z.number()]),
    unitCost: z.union([z.string(), z.number()]),
  })
  .superRefine((val, ctx) => {
    if (!val.name.trim()) {
      ctx.addIssue({ code: 'custom', path: ['name'], message: 'Item name is required.' });
      return;
    }
    if (!val.unit.trim()) {
      ctx.addIssue({ code: 'custom', path: ['unit'], message: 'Unit is required.' });
      return;
    }
    const numThreshold = parseNonNegNumber(val.threshold);
    if (!Number.isFinite(numThreshold) || numThreshold < 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['threshold'],
        message: 'Low-stock threshold must be 0 or greater.',
      });
      return;
    }
    const numUnitCost = parseNonNegNumber(val.unitCost);
    if (!Number.isFinite(numUnitCost) || numUnitCost < 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['unitCost'],
        message: 'Unit cost must be 0 or greater.',
      });
    }
  })
  .transform((val) => {
    const numThreshold = parseNonNegNumber(val.threshold);
    const numUnitCost = parseNonNegNumber(val.unitCost);
    return {
      name: val.name.trim(),
      category: val.category,
      unit: val.unit.trim(),
      lowStockThreshold: roundQty3(numThreshold),
      unitCost: Math.round(numUnitCost * 10000) / 10000,
    };
  });

/* ── Stock Movement (New) ─────────────────────────────────────────────────── */

export const stockMovementFormSchema = z
  .object({
    action: z.enum(['delivery', 'opening_stock', 'adjustment', 'manual_usage', 'transfer']),
    hasSelectedItem: z.boolean(),
    siteName: z.string(),
    destSiteName: z.string().optional().default(''),
    quantityInput: z.string(),
    effectiveQty: z.number(),
    currentBalance: z.number(),
    movementDate: z.string(),
    referenceNo: z.string().optional().default(''),
    notes: z.string().optional().default(''),
  })
  .superRefine((val, ctx) => {
    if (!val.hasSelectedItem) {
      ctx.addIssue({ code: 'custom', path: ['itemId'], message: 'Create or activate a consumable item first.' });
      return;
    }
    const cleanSite = val.siteName.trim().replace(/\s+/g, ' ');
    if (!cleanSite) {
      ctx.addIssue({ code: 'custom', path: ['siteName'], message: 'Enter or pick a well / pump site.' });
      return;
    }
    const parsedQty = Number(val.quantityInput);
    const hasValidNum = val.quantityInput.trim() !== '' && Number.isFinite(parsedQty);
    if (!hasValidNum) {
      ctx.addIssue({ code: 'custom', path: ['quantityInput'], message: 'Enter a valid quantity.' });
      return;
    }
    if (val.action === 'adjustment') {
      if (parsedQty < 0) {
        ctx.addIssue({ code: 'custom', path: ['quantityInput'], message: 'Physical count cannot be negative.' });
        return;
      }
      const delta = computeCountAdjustmentDelta(val.currentBalance, parsedQty);
      if (delta === 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['quantityInput'],
          message: 'Physical count already matches the current balance.',
        });
      }
      return;
    }
    if (val.action === 'transfer') {
      const qty = roundQty3(val.effectiveQty);
      if (qty <= 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['quantityInput'],
          message: 'Transfer quantity must be greater than 0.',
        });
        return;
      }
      const cleanDest = val.destSiteName.trim().replace(/\s+/g, ' ');
      if (!cleanDest) {
        ctx.addIssue({
          code: 'custom',
          path: ['destSiteName'],
          message: 'Enter a destination site for the transfer.',
        });
        return;
      }
      if (normalizeInventorySiteKey(cleanDest) === normalizeInventorySiteKey(cleanSite)) {
        ctx.addIssue({
          code: 'custom',
          path: ['destSiteName'],
          message: 'Source and destination sites must be different.',
        });
      }
      return;
    }
    const qty = roundQty3(val.effectiveQty);
    if (qty <= 0) {
      ctx.addIssue({ code: 'custom', path: ['quantityInput'], message: 'Quantity must be greater than 0.' });
    }
  })
  .transform((val) => {
    const cleanSite = val.siteName.trim().replace(/\s+/g, ' ');
    const cleanDest = val.destSiteName.trim().replace(/\s+/g, ' ');
    const parsedQty = Number(val.quantityInput);
    return {
      cleanSite,
      cleanDest,
      parsedQty,
      qty: roundQty3(val.effectiveQty),
      adjDelta: val.action === 'adjustment' ? computeCountAdjustmentDelta(val.currentBalance, parsedQty) : 0,
      cleanNote: val.notes.trim() || null,
      cleanRef: val.referenceNo.trim() || null,
    };
  });

/* ── Edit Manual Stock Movement ───────────────────────────────────────────── */

export const editStockMovementFormSchema = z
  .object({
    movementType: z.enum(['opening_stock', 'delivery', 'manual_usage', 'adjustment']),
    hasSelectedItem: z.boolean(),
    siteName: z.string(),
    quantityInput: z.string(),
    effectiveQty: z.number(),
    movementDate: z.string(),
  })
  .superRefine((val, ctx) => {
    if (!val.hasSelectedItem) {
      ctx.addIssue({ code: 'custom', path: ['itemId'], message: 'Select a valid consumable item.' });
      return;
    }
    const cleanSite = val.siteName.trim().replace(/\s+/g, ' ');
    if (!cleanSite) {
      ctx.addIssue({ code: 'custom', path: ['siteName'], message: 'Enter or pick a well / pump site.' });
      return;
    }
    const parsedQty = Number(val.quantityInput);
    const hasValidNum = val.quantityInput.trim() !== '' && Number.isFinite(parsedQty);
    if (!hasValidNum) {
      ctx.addIssue({ code: 'custom', path: ['quantityInput'], message: 'Enter a valid quantity.' });
      return;
    }
    if (!val.movementDate.trim()) {
      ctx.addIssue({ code: 'custom', path: ['movementDate'], message: 'Movement date is required.' });
      return;
    }
    if (val.movementType === 'adjustment') {
      if (roundQty3(parsedQty) === 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['quantityInput'],
          message: 'Adjustment delta cannot be 0 (delete the entry instead if it should be removed).',
        });
      }
      return;
    }
    if (roundQty3(val.effectiveQty) <= 0) {
      ctx.addIssue({ code: 'custom', path: ['quantityInput'], message: 'Quantity must be greater than 0.' });
    }
  })
  .transform((val) => {
    const cleanSite = val.siteName.trim().replace(/\s+/g, ' ');
    const parsedQty = Number(val.quantityInput);
    const nextDelta =
      val.movementType === 'adjustment'
        ? roundQty3(parsedQty)
        : val.movementType === 'manual_usage'
          ? -roundQty3(val.effectiveQty)
          : roundQty3(val.effectiveQty);
    return {
      cleanSite,
      nextDelta,
      movementDate: val.movementDate.trim(),
    };
  });

/* ── Gensets (Register, Edit/Move, Atomic Swap) ───────────────────────────── */

export function createGensetTimestampSchema(nowMs = Date.now()) {
  return z
    .string()
    .transform((raw) => raw.trim())
    .superRefine((trimmed, ctx) => {
      if (!trimmed) return;
      const dt = new Date(trimmed);
      if (Number.isNaN(dt.getTime())) {
        ctx.addIssue({ code: 'custom', message: 'Invalid date/time.' });
        return;
      }
      if (dt.getTime() > nowMs + 5 * 60 * 1000) {
        ctx.addIssue({ code: 'custom', message: 'Effective date/time cannot be in the future.' });
      }
    })
    .transform((trimmed) => (trimmed ? new Date(trimmed).toISOString() : null));
}

export const gensetCreateFormSchema = z.object({
  controlNo: z.string().trim().min(1, 'Control # is required (e.g. GS-01).'),
  kva: z.string().trim().optional().default(''),
  location: z.string().trim().optional().default(''),
  status: z.enum(['active', 'standby', 'under_repair', 'retired']),
  notes: z.string().trim().optional().default(''),
  effectiveAt: z.string().optional().default(''),
});

export const gensetSwapFormSchema = z
  .object({
    gensetAId: z.string().trim(),
    gensetBId: z.string().trim(),
    notes: z.string().trim().optional().default(''),
    effectiveAt: z.string().optional().default(''),
  })
  .superRefine((val, ctx) => {
    if (!val.gensetAId || !val.gensetBId || val.gensetAId === val.gensetBId) {
      ctx.addIssue({
        code: 'custom',
        path: ['gensetBId'],
        message: 'Pick two different gensets to swap.',
      });
    }
  });

/* ── Setup (Operators & Sign-up Domain Allowlist) ─────────────────────────── */

export const operatorDraftFormSchema = z
  .object({
    full_name: z.string().trim().min(1, 'Full name is required.'),
    position: z.string().optional().default(''),
    phone: z.string().optional().default(''),
    default_station: z.string().optional().default(''),
    sort_order: z.union([z.string(), z.number()]).optional().default(100),
    is_active: z.boolean().optional().default(true),
  })
  .transform((val) => {
    const parsedOrder = Number(val.sort_order);
    return {
      full_name: val.full_name,
      position: val.position.trim() || null,
      phone: val.phone.trim() || null,
      default_station: val.default_station.trim() || null,
      sort_order: Number.isFinite(parsedOrder) ? Math.trunc(parsedOrder) : 100,
      is_active: val.is_active,
    };
  });

const DOMAIN_RE = /^[a-z0-9.-]+\.[a-z]{2,}$/;

export const signupDomainsFormSchema = z
  .object({
    raw: z.string(),
  })
  .superRefine((val, ctx) => {
    const tokens = val.raw
      .split(/[\s,;]+/)
      .map((d) => d.trim().toLowerCase().replace(/^@+/, ''))
      .filter(Boolean);
    const invalid = tokens.find((d) => !DOMAIN_RE.test(d));
    if (invalid) {
      ctx.addIssue({
        code: 'custom',
        path: ['raw'],
        message: `Invalid email domain "${invalid}". Use domains like example.com.`,
      });
    }
  })
  .transform((val) => {
    const tokens = val.raw
      .split(/[\s,;]+/)
      .map((d) => d.trim().toLowerCase().replace(/^@+/, ''))
      .filter(Boolean);
    return Array.from(new Set(tokens));
  });

/* ── Organization Branding (Nav) ──────────────────────────────────────────── */

export const orgBrandingFormSchema = z
  .object({
    appTitle: z.string().max(120, 'App title must be 120 characters or fewer.'),
    orgName: z.string().max(120, 'Organization name must be 120 characters or fewer.'),
  })
  .transform((val) => ({
    appTitle: val.appTitle.trim() || 'BPWI Plant Operations',
    orgName: val.orgName.trim() || 'BP Waterworks, Inc.',
  }));

/* ── Incident Report Submit (BPHRD-F-0043) ────────────────────────────────── */

export const incidentReportSubmitSchema = z.object({
  involved_employees: z.string().trim().min(1, 'Enter the name(s) of involved employee(s).'),
  incident_date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Select the date of the incident.'),
  incident_details: z
    .string()
    .trim()
    .min(1, 'Describe how the incident happened and what took place.'),
  incident_causes: z
    .string()
    .trim()
    .min(1, 'Provide the possible source or origin of the incident.'),
  immediate_action_plan: z
    .string()
    .trim()
    .min(1, 'State the immediate solutions or actions taken.'),
});
