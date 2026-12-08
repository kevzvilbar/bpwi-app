import {
  createDetailReaders,
  withUnit,
  type ActivityDetailFieldsState,
  type ActivityFieldSpec,
  type ActivityPlugin,
  type DailyActivityRow,
} from './types.ts';

export function isMeterFieldActivity(activityType: string): boolean {
  return (
    activityType === 'meter_inst' ||
    activityType === 'meter_replacement' ||
    activityType === 'meter_relocation' ||
    activityType === 'meter_check_indiv' ||
    activityType === 'meter_check_bulk'
  );
}

export function isMeterServiceActivity(activityType: string): boolean {
  return activityType === 'reconnection' || activityType === 'disconnection';
}

/** Validates required current meter reading (m³ >= 0) for reconnection and disconnection logs. */
export function validateMeterServiceReading(
  activityType: 'reconnection' | 'disconnection',
  rawReading: string,
): string | null {
  const trimmed = rawReading.trim();
  const n = Number(trimmed);
  if (!trimmed || !Number.isFinite(n) || n < 0) {
    return activityType === 'reconnection'
      ? 'Please enter the current meter reading upon reconnection (m³, 0 or higher).'
      : 'Please enter the meter reading upon disconnection (m³, 0 or higher).';
  }
  return null;
}

const METER_TEST_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'accountNumber', label: 'Account #' },
  { key: 'accountName', label: 'Account Name' },
  { key: 'meterBrand', label: 'Meter Brand' },
  { key: 'meterSerialNumber', label: 'Serial #' },
  { key: 'meterSize', label: 'Meter Size' },
  { key: 'meterNature', label: 'Meter Condition' },
  { key: 'testNature', label: 'Test Type' },
  { key: 'refVolumeM3', label: 'Ref. Volume (m³)', format: withUnit('m³') },
  { key: 'initialReading', label: 'Initial Reading (m³)', format: withUnit('m³') },
  { key: 'reading1', label: 'Trial 1 Reading (m³)', format: withUnit('m³') },
  { key: 'err1', label: 'Trial 1 Error (%)', format: withUnit('%') },
  { key: 'reading2', label: 'Trial 2 Reading (m³)', format: withUnit('m³') },
  { key: 'err2', label: 'Trial 2 Error (%)', format: withUnit('%') },
  { key: 'reading3', label: 'Trial 3 Reading (m³)', format: withUnit('m³') },
  { key: 'err3', label: 'Trial 3 Error (%)', format: withUnit('%') },
  { key: 'avgErr', label: 'Average Error (%)', format: withUnit('%') },
  { key: 'verdict', label: 'Verdict' },
  { key: 'recommendation', label: 'Recommendation' },
  { key: 'witnessedBy', label: 'Witnessed By' },
];

const METER_FIELD_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'accountNumber', label: 'Account #' },
  { key: 'accountName', label: 'Account Name' },
  { key: 'isMeterRunning', label: 'Meter Running?' },
  { key: 'needsDeclogging', label: 'Needs Declogging?' },
  { key: 'oldMeterBrand', label: 'Old Meter Brand' },
  { key: 'oldMeterSerial', label: 'Old Brand / Serial' },
  { key: 'oldMeterReading', label: 'Old Reading (m³)', format: withUnit('m³') },
  { key: 'newMeterBrand', label: 'New Meter Brand' },
  { key: 'newMeterSerial', label: 'New Brand / Serial' },
  { key: 'newMeterReading', label: 'New Initial Read (m³)', format: withUnit('m³') },
];

const RECONNECTION_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'accountNumber', label: 'Account #' },
  { key: 'accountName', label: 'Account Name' },
  { key: 'reconnectionReading', label: 'Current Meter Reading Upon Reconnection (m³)', format: withUnit('m³') },
  { key: 'currentMeterReading', label: 'Current Meter Reading Upon Reconnection (m³)', format: withUnit('m³') },
  // Legacy fallback fields for historical reconnection records
  { key: 'isMeterRunning', label: 'Meter Running?' },
  { key: 'needsDeclogging', label: 'Needs Declogging?' },
  { key: 'oldMeterBrand', label: 'Old Meter Brand' },
  { key: 'oldMeterSerial', label: 'Old Brand / Serial' },
  { key: 'oldMeterReading', label: 'Old Reading (m³)', format: withUnit('m³') },
  { key: 'newMeterBrand', label: 'New Meter Brand' },
  { key: 'newMeterSerial', label: 'New Brand / Serial' },
  { key: 'newMeterReading', label: 'New Initial Read (m³)', format: withUnit('m³') },
];

const DISCONNECTION_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'accountNumber', label: 'Account #' },
  { key: 'accountName', label: 'Account Name' },
  { key: 'disconnectionReading', label: 'Meter Reading Upon Disconnection (m³)', format: withUnit('m³') },
  { key: 'currentMeterReading', label: 'Meter Reading Upon Disconnection (m³)', format: withUnit('m³') },
];

function buildMeterFieldDetails(f: ActivityDetailFieldsState): Record<string, unknown> {
  return {
    accountNumber: f.accountNumber.trim() || null,
    accountName: f.accountName.trim() || null,
    isMeterRunning: f.isMeterRunning,
    needsDeclogging: f.needsDeclogging,
    oldMeterBrand: f.oldMeterBrand.trim() || null,
    oldMeterSerial: f.oldMeterSerial.trim() || null,
    oldMeterReading: f.oldMeterReading !== '' ? Number(f.oldMeterReading) : null,
    newMeterBrand: f.newMeterBrand.trim() || null,
    newMeterSerial: f.newMeterSerial.trim() || null,
    newMeterReading: f.newMeterReading !== '' ? Number(f.newMeterReading) : null,
  };
}

function buildMeterServiceDetails(kind: 'reconnection' | 'disconnection', f: ActivityDetailFieldsState): Record<string, unknown> {
  const trimmed = f.currentMeterReading.trim();
  const readingNum = trimmed !== '' ? Number(trimmed) : null;
  return {
    accountNumber: f.accountNumber.trim() || null,
    accountName: f.accountName.trim() || null,
    ...(kind === 'reconnection' ? { reconnectionReading: readingNum } : { disconnectionReading: readingNum }),
  };
}

function formatMeterFieldTelemetry(act: DailyActivityRow): string[] {
  const { str, prim } = createDetailReaders(act.details ?? {});
  const parts: string[] = [];
  const oldId = [str('oldMeterBrand'), str('oldMeterSerial')].filter(Boolean).join(' ');
  const oldRead = prim('oldMeterReading');
  if (oldId && oldRead !== null) parts.push(`Old: ${oldId} (${oldRead} m³)`);
  else if (oldId) parts.push(`Old: ${oldId}`);
  else if (oldRead !== null) parts.push(`Old Read: ${oldRead} m³`);

  const newId = [str('newMeterBrand'), str('newMeterSerial')].filter(Boolean).join(' ');
  const newRead = prim('newMeterReading');
  if (newId && newRead !== null) parts.push(`New: ${newId} (${newRead} m³)`);
  else if (newId) parts.push(`New: ${newId}`);
  else if (newRead !== null) parts.push(`New Read: ${newRead} m³`);

  const running = str('isMeterRunning');
  if (running === 'No') {
    parts.push('Meter Running: No');
  } else if (running === 'Yes' && (act.activity_type === 'meter_check_bulk' || act.activity_type === 'meter_check_indiv')) {
    parts.push('Meter Running: Yes');
  }
  if (str('needsDeclogging') === 'Yes') parts.push('Needs Declogging: Yes');
  return parts;
}

export const METERING_ACTIVITY_PLUGINS: readonly ActivityPlugin[] = [
  {
    id: 'meter_inst',
    label: 'Meter Installation',
    shortLabel: 'Meter Inst',
    category: 'metering',
    color: '#16a34a',
    formColumn: { column_id: 'meter_installation', others_specify: '' },
    buildDetails: buildMeterFieldDetails,
    formatTelemetry: formatMeterFieldTelemetry,
    parameterSpecs: METER_FIELD_SPECS,
  },
  {
    id: 'meter_replacement',
    label: 'Meter Replacement',
    shortLabel: 'Meter Repl',
    category: 'metering',
    color: '#15803d',
    formColumn: { column_id: 'meter_installation', others_specify: '' },
    buildDetails: buildMeterFieldDetails,
    formatTelemetry: formatMeterFieldTelemetry,
    parameterSpecs: METER_FIELD_SPECS,
  },
  {
    id: 'meter_relocation',
    label: 'Meter Relocation',
    shortLabel: 'Meter Reloc',
    category: 'metering',
    color: '#15803d',
    formColumn: { column_id: null, others_specify: 'METER RELOC' },
    buildDetails: buildMeterFieldDetails,
    formatTelemetry: formatMeterFieldTelemetry,
    parameterSpecs: METER_FIELD_SPECS,
  },
  {
    id: 'meter_test',
    label: 'Meter Test',
    shortLabel: 'Meter Test',
    category: 'metering',
    color: '#9333ea',
    formColumn: { column_id: 'meter_test', others_specify: '' },
    specialPrint: { mode: 'meter_test', label: 'Meter Certificate', color: 'var(--violet)' },
    skipDefaultAccountTelemetry: true,
    buildDetails: (f, meterCalc) => ({
      accountNumber: f.accountNumber.trim() || null,
      accountName: f.accountName.trim() || null,
      meterBrand: f.meterBrand.trim() || null,
      meterSerialNumber: f.meterSerialNumber.trim() || null,
      meterSize: f.meterSize.trim() || null,
      meterNature: f.meterNature,
      testNature: f.testNature,
      refVolumeM3: Number(f.refVolumeM3) || 0.01,
      initialReading: f.initialReading !== '' ? Number(f.initialReading) : null,
      reading1: f.reading1 !== '' ? Number(f.reading1) : null,
      reading2: f.reading2 !== '' ? Number(f.reading2) : null,
      reading3: f.reading3 !== '' ? Number(f.reading3) : null,
      ...meterCalc,
      witnessedBy: f.witnessedBy.trim() || null,
    }),
    formatTelemetry: (act) => {
      const { str, prim } = createDetailReaders(act.details ?? {});
      const parts: string[] = [];
      if (str('accountNumber')) parts.push(`Acct: ${str('accountNumber')}`);
      if (str('accountName')) parts.push(str('accountName'));
      const meterId = [str('meterBrand'), str('meterSerialNumber')].filter(Boolean).join(' ');
      if (meterId) parts.push(`Meter: ${meterId}`);
      if (prim('avgErr') !== null) {
        parts.push(`Avg Err: ${prim('avgErr')}% (${str('verdict')} · ${str('recommendation')})`);
      } else if (str('verdict')) {
        parts.push(`${str('verdict')}${str('recommendation') ? ` (${str('recommendation')})` : ''}`);
      }
      return parts;
    },
    parameterSpecs: METER_TEST_SPECS,
  },
  {
    id: 'meter_check_bulk',
    label: 'Meter Checking (Bulk)',
    shortLabel: 'Bulk Meter',
    category: 'metering',
    color: '#6d28d9',
    formColumn: { column_id: 'meter_test', others_specify: '' },
    buildDetails: buildMeterFieldDetails,
    formatTelemetry: formatMeterFieldTelemetry,
    parameterSpecs: METER_FIELD_SPECS,
  },
  {
    id: 'meter_check_indiv',
    label: 'Meter Checking (Individual)',
    shortLabel: 'Indiv Meter',
    category: 'metering',
    color: '#7e22ce',
    formColumn: { column_id: 'meter_test', others_specify: '' },
    buildDetails: buildMeterFieldDetails,
    formatTelemetry: formatMeterFieldTelemetry,
    parameterSpecs: METER_FIELD_SPECS,
  },
  {
    id: 'reconnection',
    label: 'Reconnection',
    shortLabel: 'Reconnect',
    category: 'metering',
    color: '#059669',
    formColumn: { column_id: 'rec', others_specify: '' },
    validate: ({ details }) => validateMeterServiceReading('reconnection', details.currentMeterReading),
    buildDetails: (f) => buildMeterServiceDetails('reconnection', f),
    formatTelemetry: (act) => {
      const { prim } = createDetailReaders(act.details ?? {});
      const read = prim('reconnectionReading') ?? prim('currentMeterReading');
      return read !== null ? [`Reading Upon Reconnection: ${read} m³`] : [];
    },
    parameterSpecs: RECONNECTION_SPECS,
  },
  {
    id: 'disconnection',
    label: 'Disconnection',
    shortLabel: 'Disconnect',
    category: 'metering',
    color: '#dc2626',
    formColumn: { column_id: 'disc', others_specify: '' },
    validate: ({ details }) => validateMeterServiceReading('disconnection', details.currentMeterReading),
    buildDetails: (f) => buildMeterServiceDetails('disconnection', f),
    formatTelemetry: (act) => {
      const { prim } = createDetailReaders(act.details ?? {});
      const read = prim('disconnectionReading') ?? prim('currentMeterReading');
      return read !== null ? [`Reading Upon Disconnection: ${read} m³`] : [];
    },
    parameterSpecs: DISCONNECTION_SPECS,
  },
];
