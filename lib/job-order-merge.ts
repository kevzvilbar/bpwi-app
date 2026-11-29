/**
 * Merges open job orders and recent closed/cancelled job orders so older open/overdue
 * orders are never truncated behind a recent-150 cap, deduplicates by `id` (preferring
 * the open-order snapshot), and sorts newest-first.
 *
 * Uses zero `@/` imports so Node's native test runner executes it directly.
 */
export function mergeJobOrders<T extends { id: string; created_at: string }>(
  openOrders: T[],
  recentClosedOrders: T[],
): T[] {
  const byId = new Map<string, T>();
  for (const row of recentClosedOrders) {
    byId.set(row.id, row);
  }
  for (const row of openOrders) {
    byId.set(row.id, row);
  }
  return Array.from(byId.values()).sort((a, b) => {
    const cmp = b.created_at.localeCompare(a.created_at);
    return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
  });
}
