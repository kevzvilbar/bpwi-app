import type { DailyActivityRow } from './activities/types.ts';
import { formatTelemetryFromRegistry } from './activities/registry.ts';

export function formatTelemetrySummary(act: DailyActivityRow): string[] {
  return formatTelemetryFromRegistry(act);
}
