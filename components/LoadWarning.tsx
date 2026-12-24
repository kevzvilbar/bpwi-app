import { AlertBanner } from '@/components/ui/AlertBanner';
import { describeFailedLoads } from '@/lib/load-errors';

/** Banner naming the datasets that failed to load. Renders nothing when everything loaded. */
export function LoadWarning({ results }: { results: Parameters<typeof describeFailedLoads>[0] }) {
  const message = describeFailedLoads(results);
  return message ? <AlertBanner tone="danger">{message}</AlertBanner> : null;
}
