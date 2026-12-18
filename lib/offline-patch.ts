type Row = Record<string, unknown>;

const ISO_TIMESTAMP_PREFIX_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function patchValuesEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a == null && b == null) return true;
  if (typeof a === 'string' && typeof b === 'string') {
    if (ISO_TIMESTAMP_PREFIX_RE.test(a) && ISO_TIMESTAMP_PREFIX_RE.test(b)) {
      const ta = Date.parse(a);
      const tb = Date.parse(b);
      if (Number.isFinite(ta) && Number.isFinite(tb)) return ta === tb;
    }
    return false;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!patchValuesEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a).filter((k) => a[k] !== undefined);
    const keysB = Object.keys(b).filter((k) => b[k] !== undefined);
    if (keysA.length !== keysB.length) return false;
    for (const k of keysA) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      if (!patchValuesEqual(a[k], b[k])) return false;
    }
    return true;
  }
  return false;
}

/**
 * Checks whether the current server row already reflects every field in `patch`
 * (used when a conditional optimistic-concurrency update affects 0 rows so lost-response
 * retries do not raise false conflicts).
 */
export function rowAlreadyMatchesPatch(serverRow: Row, patch: Row): boolean {
  let compared = 0;
  for (const [key, val] of Object.entries(patch)) {
    if (val === undefined || key === 'updated_at') continue;
    compared += 1;
    if (!patchValuesEqual(serverRow[key], val)) return false;
  }
  return compared > 0;
}
