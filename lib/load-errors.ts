/**
 * A failed query must never render as "nothing to report". Pass each dataset a screen depends on with its
 * query error; returns a user-facing warning naming the ones that failed, or '' when all of them loaded.
 */
export function describeFailedLoads(results: ReadonlyArray<readonly [label: string, error: unknown]>): string {
  const failed = results.filter(([, error]) => Boolean(error)).map(([label]) => label);
  if (failed.length === 0) return '';
  return `Could not load: ${failed.join(', ')}. Empty or zero values on this screen may be wrong. Reload to try again.`;
}
