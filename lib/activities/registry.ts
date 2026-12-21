import { sharedPlugins } from '../meter-registry.ts';
import { LEAK_INTERNAL_DETAIL_KEYS } from '../leak-volume-loss.ts';
import { FLUSHING_INTERNAL_DETAIL_KEYS } from '../flushing-volume.ts';
import { GENSET_INTERNAL_DETAIL_KEYS } from '../genset-monitoring.ts';
import { GROUNDS_ACTIVITY_PLUGINS } from './grounds.ts';
import { METERING_ACTIVITY_PLUGINS } from './metering.ts';
import { NETWORK_ACTIVITY_PLUGINS } from './network.ts';
import { PLANT_ACTIVITY_PLUGINS } from './plant.ts';
import { PLANT_METER_REPAIR_PLUGIN } from './plant-meter-repair.ts';
import { EQUIPMENT_REPAIR_PLUGIN } from './equipment-repair.ts';
import {
  formatAccountTelemetry,
  formatGenericValue,
  GPS_INTERNAL_DETAIL_KEYS,
  humanizeFallbackParameterKey,
  isRecord,
  type ActivityDetailFieldsState,
  type ActivityParameterRow,
  type ActivityPlugin,
  type ActivitySpecialPrintDef,
  type ActivityValidationContext,
  type DailyActivityRow,
  type FormatActivityParameterOptions,
  type MeterTestCalculation,
} from './types.ts';

export type {
  ActivityCategory,
  ActivityDetailFieldsState,
  ActivityFieldSpec,
  ActivityParameterRow,
  ActivityPlugin,
  ActivityPrintMode,
  ActivitySpecialPrintDef,
  ActivityTypeDef,
  ActivityValidationContext,
  DailyActivityRow,
  FormatActivityParameterOptions,
  MeterTestCalculation,
} from './types.ts';

export const ACTIVITY_PLUGINS: readonly ActivityPlugin[] = [
  ...PLANT_ACTIVITY_PLUGINS,
  PLANT_METER_REPAIR_PLUGIN,
  EQUIPMENT_REPAIR_PLUGIN,
  ...NETWORK_ACTIVITY_PLUGINS,
  ...sharedPlugins,
  ...METERING_ACTIVITY_PLUGINS,
  ...GROUNDS_ACTIVITY_PLUGINS,
];

export const ACTIVITY_PLUGIN_BY_ID: ReadonlyMap<string, ActivityPlugin> = new Map(
  ACTIVITY_PLUGINS.map((plugin) => [plugin.id, plugin]),
);

export function getActivityPlugin(activityType: string): ActivityPlugin | undefined {
  return ACTIVITY_PLUGIN_BY_ID.get(activityType);
}

export function validateActivityDetails(ctx: ActivityValidationContext): string | null {
  const plugin = getActivityPlugin(ctx.activityType);
  return plugin?.validate ? plugin.validate(ctx) : null;
}

export function buildActivityDetailsFromRegistry(
  activityType: string,
  f: ActivityDetailFieldsState,
  meterCalc: MeterTestCalculation,
): Record<string, unknown> {
  const plugin = getActivityPlugin(activityType);
  return plugin?.buildDetails ? plugin.buildDetails(f, meterCalc) : {};
}

export function formatTelemetryFromRegistry(act: DailyActivityRow): string[] {
  const plugin = getActivityPlugin(act.activity_type);
  const parts: string[] = [];
  if (!plugin?.skipDefaultAccountTelemetry) {
    const acct = formatAccountTelemetry(act.details ?? {});
    if (acct) parts.push(acct);
  }
  if (plugin?.formatTelemetry) {
    parts.push(...plugin.formatTelemetry(act));
  }
  return parts;
}

export function mapActivityToFormColumnFromRegistry(activityType: string): {
  column_id: string | null;
  others_specify: string;
} {
  const plugin = getActivityPlugin(activityType);
  return plugin ? { ...plugin.formColumn } : { column_id: null, others_specify: 'W.M' };
}

export function getSpecialPrintDef(activityType: string): ActivitySpecialPrintDef | undefined {
  return getActivityPlugin(activityType)?.specialPrint;
}

export function formatActivityParameterRowsFromRegistry(
  activityType: string,
  details: Record<string, unknown> | null | undefined,
  opts?: FormatActivityParameterOptions,
): ActivityParameterRow[] {
  const raw = isRecord(details) ? details : {};
  const plugin = getActivityPlugin(activityType);

  if (plugin?.formatParameterRowsOverride) {
    return plugin.formatParameterRowsOverride(raw);
  }

  let source: Record<string, unknown> = raw;
  const nestedKey = plugin?.parameterConfig?.flattenNestedKey;
  if (nestedKey && isRecord(raw[nestedKey])) {
    source = { ...(raw[nestedKey] as Record<string, unknown>), ...raw };
  }

  const pluginSkipKeys = plugin?.parameterConfig?.skipKeys;
  const skipLeak = opts?.skipLeakLossInternal !== false;
  const skipFlushing = opts?.skipFlushingInternal !== false;
  const skipGenset = opts?.skipGensetChecklist === true;

  const isInternalKey = (key: string): boolean =>
    GPS_INTERNAL_DETAIL_KEYS.has(key) ||
    Boolean(pluginSkipKeys?.has(key)) ||
    (skipLeak && LEAK_INTERNAL_DETAIL_KEYS.has(key)) ||
    (skipFlushing && FLUSHING_INTERNAL_DETAIL_KEYS.has(key)) ||
    (skipGenset && GENSET_INTERNAL_DETAIL_KEYS.has(key));

  const rows: ActivityParameterRow[] = [];
  const emitted = new Set<string>();

  for (const spec of plugin?.parameterSpecs ?? []) {
    emitted.add(spec.key);
    if (isInternalKey(spec.key)) continue;
    const rawVal = source[spec.key];
    const formatted = spec.format
      ? spec.format(rawVal, source)
      : formatGenericValue(spec.key, rawVal);
    if (formatted) {
      rows.push({ key: spec.key, label: spec.label, value: formatted });
    }
  }

  if (plugin?.appendParameterRows) {
    rows.push(...plugin.appendParameterRows(source));
  }

  for (const [key, rawVal] of Object.entries(source)) {
    if (emitted.has(key) || isInternalKey(key)) continue;
    const formatted = formatGenericValue(key, rawVal);
    if (formatted) {
      rows.push({
        key,
        label: humanizeFallbackParameterKey(key),
        value: formatted,
      });
    }
  }

  return rows;
}
