import { METER_CONFIGS, type MeterStringState } from './PaviaMeterInputsSection';
import type { GuardedMeter } from './PaviaUnusualReadings';
import {
  getActiveCustomMeters,
  resolvePaviaMeterLabel,
  type PaviaDailyReadingRow,
  type PaviaMeterResetFlags,
  type PaviaPlantConfigRow,
} from '@/lib/pavia-plant-ops';

/** The meters on the daily reading form, with their past readings. Values pre-filled from other logs are skipped. */
export type MeterSources = {
  plantConfig: Partial<PaviaPlantConfigRow> | null | undefined;
  readings: readonly PaviaDailyReadingRow[];
  values: MeterStringState;
  customValues: Record<string, string>;
  resetFlags: PaviaMeterResetFlags;
  locked: Partial<Record<string, string>>;
};

export function guardedMeters(p: MeterSources): GuardedMeter[] {
  const builtIn = METER_CONFIGS.map(({ key }) => ({
    key: key as string,
    label: resolvePaviaMeterLabel(p.plantConfig, key),
    unit: key === 'power_meter_kwh' ? 'kWh' : 'm³',
    multiplier: key === 'power_meter_kwh' ? Number(p.plantConfig?.power_meter_multiplier) || 1 : 1,
    value: p.values[key],
    read: (r: PaviaDailyReadingRow) => r[key],
  }));
  const custom = getActiveCustomMeters(p.plantConfig).map(({ key, name }) => ({
    key, label: name, unit: 'm³', multiplier: 1, value: p.customValues[key] ?? '',
    read: (r: PaviaDailyReadingRow) => r.custom_meter_readings?.[key],
  }));
  return [...builtIn, ...custom]
    .filter((m) => !(m.key in p.locked) && !p.resetFlags[m.key]?.replaced)
    .map(({ read, ...m }) => ({
      ...m,
      history: p.readings.map((r) => ({
        date: r.reading_date, value: read(r), replaced: Boolean(r.meter_reset_flags?.[m.key]?.replaced),
      })),
    }));
}
