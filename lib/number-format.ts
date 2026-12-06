/**
 * en-US number formatter shared by the Pavia Plant UI.
 * Returns an em dash for null / undefined / non-finite values so empty meters never render "NaN".
 */
export function formatNumber(n: number | null | undefined, maxDecimals = 1): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: maxDecimals });
}
