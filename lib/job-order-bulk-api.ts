import type { JobOrderRow } from './activity-types.ts';
import { accountKey, joNumberKey, type BulkJoActivityType } from './job-order-bulk.ts';
import { getErrorMessage } from './error-utils.ts';
import { fetchAllPages } from './query-pagination.ts';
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
    const { data: open, error: openErr } = await fetchAllPages<{ account_number: string | null }>((from, to) =>
      sb
        .from('job_orders')
        .select('account_number')
        .eq('organization_id', orgId)
        .eq('activity_type', activityType)
        .in('status', [...OPEN_STATUSES])
        .not('account_number', 'is', null)
        .order('id', { ascending: true })
        .range(from, to),
    );
    if (openErr) return { data: null, error: openErr.message };
    for (const row of open) {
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

export interface CreateJobOrdersBulkOptions {
  activityType?: BulkJoActivityType;
  batchLabel?: string;
}

function isDuplicateJoError(message: string): boolean {
  return /duplicate key|23505|job_orders_org_number_uidx/i.test(message);
}

function isMissingBulkRpcError(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === '42883' || err.code === 'PGRST202') return true;
  return /could not find the function|does not exist/i.test(err.message ?? '');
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
 * Creates billing bulk job orders.
 * When `opts.activityType` is supplied, calls `create_bulk_job_orders` RPC first so assigned
 * fieldmen receive ONE grouped summary notification instead of one alert per job order.
 * Falls back transparently to chunked `.from('job_orders').insert(...)` if the RPC is not yet deployed.
 */
export async function createJobOrdersBulk(
  getClient: FieldOpsApiClientFactory,
  rows: readonly Record<string, unknown>[],
  opts?: CreateJobOrdersBulkOptions,
): Promise<BulkJoCreateResult> {
  if (rows.length === 0) return { created: [], failed: [] };

  let rpcMissing = false;
  if (opts?.activityType) {
    try {
      const sb = getClient();
      if (typeof sb.rpc === 'function') {
        const { data, error } = await sb.rpc('create_bulk_job_orders', {
          p_rows: rows,
          p_activity_type: opts.activityType,
          p_batch_label: opts.batchLabel?.trim() || null,
        });
        if (!error && data && typeof data === 'object') {
          const parsed = data as { created?: JobOrderRow[]; failed?: { joNumber: string; error: string }[] };
          return {
            created: Array.isArray(parsed.created) ? parsed.created : [],
            failed: Array.isArray(parsed.failed) ? parsed.failed : [],
          };
        }
        if (error && isMissingBulkRpcError(error)) rpcMissing = true;
        if (error && !isMissingBulkRpcError(error)) {
          const msg = error.message ?? 'Bulk import failed';
          return {
            created: [],
            failed: rows.map((row) => ({ joNumber: String(row.jo_number ?? ''), error: msg })),
          };
        }
      }
    } catch (err: unknown) {
      const msg = getErrorMessage(err, 'Bulk import failed');
      return {
        created: [],
        failed: rows.map((row) => ({ joNumber: String(row.jo_number ?? ''), error: msg })),
      };
    }
  }

  // Without the RPC a direct insert would send each fieldman one notification per job order, which is exactly what
  // the RPC exists to prevent. Assigned rows are refused until migration 087 is applied; unassigned ones still import.
  if (rpcMissing && rows.some((r) => Array.isArray(r.assigned_operator_ids) && r.assigned_operator_ids.length > 0)) {
    const error = 'Assigning fieldmen needs database migration 087 (create_bulk_job_orders). Apply it, or import without assigning anyone.';
    return { created: [], failed: rows.map((row) => ({ joNumber: String(row.jo_number ?? ''), error })) };
  }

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
