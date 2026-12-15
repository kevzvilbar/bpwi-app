import type { JobOrderRow } from './activity-types.ts';
import { accountKey, joNumberKey, type BulkJoActivityType } from './job-order-bulk.ts';
import { getErrorMessage } from './error-utils.ts';
import { JOB_ORDER_COLUMNS } from './query-columns.ts';
import { isMissingSignatureSchemaError, stripSignatureColumns } from './signature-utils.ts';
import type { FieldOpsApiClientFactory } from './field-ops-api.ts';

const INSERT_CHUNK = 50;
const LOOKUP_CHUNK = 100;
const OPEN_STATUSES = ['pending', 'in_progress', 'submitted'] as const;

export interface BulkJoPrecheck {
  /** Upper-cased JO numbers (from the pasted list) that already exist in this organization. */
  existingJoNumbers: Set<string>;
  /** Normalized accounts that already have an open job order of the chosen type. */
  openAccountKeys: Set<string>;
}

/** Looks up which pasted JO numbers already exist and which accounts already have an open job order of this type. */
export async function precheckBulkJobOrders(
  getClient: FieldOpsApiClientFactory,
  orgId: string,
  activityType: BulkJoActivityType,
  joNumbers: readonly string[],
): Promise<{ data: BulkJoPrecheck | null; error: string | null }> {
  try {
    const sb = getClient();
    const existingJoNumbers = new Set<string>();
    const unique = Array.from(new Set(joNumbers.filter(Boolean)));
    for (let i = 0; i < unique.length; i += LOOKUP_CHUNK) {
      const { data, error } = await sb
        .from('job_orders')
        .select('jo_number')
        .eq('organization_id', orgId)
        .in('jo_number', unique.slice(i, i + LOOKUP_CHUNK));
      if (error) return { data: null, error: error.message };
      for (const row of (data ?? []) as { jo_number: string }[]) existingJoNumbers.add(joNumberKey(row.jo_number));
    }

    const openAccountKeys = new Set<string>();
    const { data: open, error: openErr } = await sb
      .from('job_orders')
      .select('account_number')
      .eq('organization_id', orgId)
      .eq('activity_type', activityType)
      .in('status', [...OPEN_STATUSES])
      .not('account_number', 'is', null)
      .limit(5000);
    if (openErr) return { data: null, error: openErr.message };
    for (const row of (open ?? []) as { account_number: string | null }[]) {
      if (row.account_number) openAccountKeys.add(accountKey(row.account_number));
    }
    return { data: { existingJoNumbers, openAccountKeys }, error: null };
  } catch (err: unknown) {
    return { data: null, error: getErrorMessage(err, 'Could not check existing job orders') };
  }
}

export interface BulkJoCreateResult {
  created: JobOrderRow[];
  failed: { joNumber: string; error: string }[];
}

function isDuplicateJoError(message: string): boolean {
  return /duplicate key|23505|job_orders_org_number_uidx/i.test(message);
}

async function insertRows(
  getClient: FieldOpsApiClientFactory,
  rows: Record<string, unknown>[],
): Promise<{ data: JobOrderRow[] | null; error: string | null }> {
  const sb = getClient();
  let { data, error } = await sb.from('job_orders').insert(rows).select(JOB_ORDER_COLUMNS);
  if (error && isMissingSignatureSchemaError(error)) {
    ({ data, error } = await sb
      .from('job_orders')
      .insert(rows.map((r) => stripSignatureColumns(r)))
      .select(JOB_ORDER_COLUMNS));
  }
  if (error) return { data: null, error: error.message };
  return { data: (data ?? []) as unknown as JobOrderRow[], error: null };
}

/**
 * Inserts job orders in chunks. A chunk that fails as a whole (for example a JO number that was
 * created by someone else after the preview) is retried row by row so one bad row never blocks the rest.
 */
export async function createJobOrdersBulk(
  getClient: FieldOpsApiClientFactory,
  rows: readonly Record<string, unknown>[],
): Promise<BulkJoCreateResult> {
  const result: BulkJoCreateResult = { created: [], failed: [] };
  for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
    const chunk = rows.slice(i, i + INSERT_CHUNK);
    try {
      const { data, error } = await insertRows(getClient, chunk);
      if (!error && data) {
        result.created.push(...data);
        continue;
      }
      for (const row of chunk) {
        const joNumber = String(row.jo_number ?? '');
        try {
          const one = await insertRows(getClient, [row]);
          if (one.error || !one.data) {
            result.failed.push({
              joNumber,
              error: isDuplicateJoError(one.error ?? '') ? 'JO number already exists' : (one.error ?? 'Insert failed'),
            });
          } else {
            result.created.push(...one.data);
          }
        } catch (err: unknown) {
          result.failed.push({ joNumber, error: getErrorMessage(err, 'Insert failed') });
        }
      }
    } catch (err: unknown) {
      for (const row of chunk) {
        result.failed.push({ joNumber: String(row.jo_number ?? ''), error: getErrorMessage(err, 'Insert failed') });
      }
    }
  }
  return result;
}
