import {
  formatTriplet,
  scalarStr,
  withUnit,
  yesOnlyBool,
  type ActivityFieldSpec,
  type ActivityParameterRow,
  type ActivityPlugin,
} from './types.ts';
import { buildWellPulloutPayload, hydrateWellPulloutDetails } from '../well-pullout-types.ts';
import {
  buildTankCleaningPayload,
  computeTankDowntime,
  evaluateTankWaterQuality,
  hydrateTankCleaningDetails,
} from '../tank-cleaning-types.ts';
import {
  parseReagentSachets,
  validateTankCleaningChlorineReagents,
} from '../chlorine-reagent.ts';

const TANK_CLEANING_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'reportNo', label: 'Report No.' },
  { key: 'tankId', label: 'Tank ID / Name' },
  { key: 'tankType', label: 'Tank Type' },
  {
    key: 'tankCapacity',
    label: 'Tank Capacity',
    format: (val, d) => {
      const cap = scalarStr(val);
      if (!cap) return null;
      const unit = scalarStr(d.tankCapacityUnit);
      return unit ? `${cap} ${unit}` : cap;
    },
  },
  { key: 'dateStarted', label: 'Date Started' },
  { key: 'timeStarted', label: 'Time Started' },
  { key: 'dateFinished', label: 'Date Finished' },
  { key: 'timeFinished', label: 'Time Finished' },
  { key: 'totalDowntime', label: 'Total Downtime' },
  { key: 'sanitaryClearance', label: 'Sanitary Clearance' },
  { key: 'scopeSystemIsolation', label: 'Scope: System Isolation', format: yesOnlyBool },
  { key: 'scopeBypassEngaged', label: 'Scope: Bypass Line Engaged', format: yesOnlyBool },
  { key: 'scopeDrainingSludge', label: 'Scope: Draining & Sludge Removal', format: yesOnlyBool },
  { key: 'scopeSurfaceScrubbing', label: 'Scope: Surface Scrubbing & Washing', format: yesOnlyBool },
  { key: 'scopeDisinfection', label: 'Scope: Disinfection & Sanitization', format: yesOnlyBool },
  { key: 'disinfectionContactTime', label: 'Disinfection Contact Time' },
  { key: 'chlorineReagentSachets', label: 'Cl₂ DPD Reagents Used (pcs)', format: withUnit('pcs') },
  { key: 'chlorinePre', label: 'Free Cl₂ — Pre (mg/L)', format: withUnit('mg/L') },
  { key: 'chlorineDisinfection', label: 'Free Cl₂ — Disinfection (ppm)', format: withUnit('ppm') },
  { key: 'chlorinePost', label: 'Free Cl₂ — Post (mg/L)', format: withUnit('mg/L') },
  { key: 'turbidityPre', label: 'Turbidity — Pre (NTU)', format: withUnit('NTU') },
  { key: 'turbidityPost', label: 'Turbidity — Post (NTU)', format: withUnit('NTU') },
  { key: 'phPre', label: 'pH Level — Pre' },
  { key: 'phDisinfection', label: 'pH Level — Disinfection' },
  { key: 'phPost', label: 'pH Level — Post' },
  { key: 'odorPre', label: 'Odor & Appearance — Pre' },
  { key: 'odorPost', label: 'Odor & Appearance — Post' },
  { key: 'disinfectantUsed', label: 'Disinfectant Used' },
  { key: 'disinfectantQuantity', label: 'Total Quantity Used' },
  { key: 'condWallsFloor', label: 'Condition: Interior Walls & Floor' },
  { key: 'remWallsFloor', label: 'Remarks: Interior Walls & Floor' },
  { key: 'condRoofHatch', label: 'Condition: Roof, Ceiling & Manhole Hatch' },
  { key: 'remRoofHatch', label: 'Remarks: Roof, Ceiling & Manhole Hatch' },
  { key: 'condVentsScreen', label: 'Condition: Air Vents & Overflow Screen' },
  { key: 'remVentsScreen', label: 'Remarks: Air Vents & Overflow Screen' },
  { key: 'condValves', label: 'Condition: Inlet, Outlet & Drain Valves' },
  { key: 'remValves', label: 'Remarks: Inlet, Outlet & Drain Valves' },
  { key: 'condLadderGauge', label: 'Condition: Access Ladder & Level Gauge' },
  { key: 'remLadderGauge', label: 'Remarks: Access Ladder & Level Gauge' },
  { key: 'conclusionRecommendations', label: 'Conclusion & Recommendations' },
  { key: 'nextScheduledCleaningDate', label: 'Next Scheduled Cleaning Date' },
  { key: 'startPhotoRemarks', label: 'Start Photo Remarks' },
  { key: 'endPhotoRemarks', label: 'End Photo Remarks' },
  { key: 'notedByName', label: 'Noted By' },
  { key: 'approvedByName', label: 'Approved By' },
];

const TANK_CLEANING_SKIP_KEYS = new Set<string>([
  'tankCleaning',
  'tankCapacityUnit',
  'objective',
  'disinfectionConcentrationPpm',
  'startPhotoTime',
  'endPhotoTime',
]);

const WELL_PULLOUT_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'projectPumpStation', label: 'Project / Pump Station' },
  { key: 'contractorCoordinator', label: 'Contractor / Site Coordinator' },
  { key: 'timeReportedToEngineer', label: 'Time Reported to Electromech. Eng.' },
  { key: 'arrivalTimeAtSite', label: 'Arrival Time at Site' },
  { key: 'timeOfSetUp', label: 'Time of Set-up' },
  { key: 'dateStarted', label: 'Date Started' },
  { key: 'timeStarted', label: 'Time Started' },
  { key: 'dateFinished', label: 'Date Finished' },
  { key: 'timeFinished', label: 'Time Finished' },
  { key: 'beforePulloutFlowrateLps', label: 'Before Pull-Out Flowrate (LPS)', format: withUnit('LPS') },
  { key: 'beforePulloutPressurePsi', label: 'Before Pull-Out Discharge Pressure (PSI)', format: withUnit('PSI') },
  { key: 'beforePulloutRemarks', label: 'Before Pull-Out Remarks' },
  { key: 'afterPulloutTime', label: 'Time Completed (Pull-Out)' },
  { key: 'afterPulloutRemarks', label: 'After Pull-Out Remarks' },
  { key: 'pulledPumpBrand', label: 'Pulled Pump Brand' },
  { key: 'pulledPumpModel', label: 'Pulled Pump Model' },
  { key: 'pulledPumpStockNo', label: 'Pulled Pump Stock No.' },
  { key: 'pulledMotorBrand', label: 'Pulled Motor Brand' },
  { key: 'pulledMotorHpVoltPhase', label: 'Pulled Motor HP / Voltage / Phase' },
  { key: 'pulledMotorSerialNo', label: 'Pulled Motor Serial No.' },
  { key: 'pulledRiserPipeSizeMm', label: 'Pulled Riser Pipe Size (mm)', format: withUnit('mm') },
  { key: 'pulledRiserPipeMaterial', label: 'Riser Pipe Material' },
  { key: 'pulledRiserPipeCount', label: 'No. of Riser Pipes (Pulled)' },
  { key: 'wellCasingDiameterMm', label: 'Well Casing Dia. (mm)', format: withUnit('mm') },
  { key: 'wellDepthM', label: 'Well Depth (m)', format: withUnit('m') },
  { key: 'pumpSettingM', label: 'Pump Setting (m)', format: withUnit('m') },
  { key: 'swlMeters', label: 'Static Water Level — SWL (m)', format: withUnit('m') },
  { key: 'pwlMeters', label: 'Pumping Water Level — PWL (m)', format: withUnit('m') },
  { key: 'motorControlType', label: 'Motor Control Type' },
  { key: 'pulledCableSizeMm2', label: 'Pulled Cable Size (mm²)', format: withUnit('mm²') },
  { key: 'pulledCableLengthM', label: 'Pulled Cable Length (m)', format: withUnit('m') },
  { key: 'pulledCableSplicingCount', label: 'Pulled # of Splicing' },
  { key: 'pulledOverloadRelayRangeA', label: 'Pulled Overload Relay Range (A)', format: withUnit('A') },
  { key: 'pulledOverloadRelaySettingA', label: 'Pulled Overload Relay Setting (A)', format: withUnit('A') },
  { key: 'pulledMagneticContactorRatingA', label: 'Pulled Contactor Rating (A)', format: withUnit('A') },
  { key: 'beforeInstallTime', label: 'Time Started (Pre-Install)' },
  { key: 'checkNoLooseThread', label: 'Loose Threads on Couplings/Adapters?' },
  { key: 'checkNoVisibleCorrosion', label: 'Visible Damage / Corrosion on Pipes?' },
  { key: 'installPumpBrand', label: 'Installed Pump Brand' },
  { key: 'installPumpModel', label: 'Installed Pump Model' },
  { key: 'installPumpControlNo', label: 'Installed Pump Control No.' },
  { key: 'installPumpStatus', label: 'Installed Pump Status' },
  { key: 'installMotorBrand', label: 'Installed Motor Brand' },
  { key: 'installMotorHpVoltPhase', label: 'Installed Motor HP / Voltage / Phase' },
  { key: 'installMotorSerialNo', label: 'Installed Motor Serial No.' },
  { key: 'installMotorStatus', label: 'Installed Motor Status' },
  { key: 'afterInstallTime', label: 'Time Tested (Post-Install)' },
  { key: 'soundingPipeLengthM', label: 'Sounding Pipe Length (m)', format: withUnit('m') },
  { key: 'afterInstallFlowrateLps', label: 'Post-Install Flowrate (LPS)', format: withUnit('LPS') },
  { key: 'afterInstallPressurePsi', label: 'Post-Install Discharge Pressure (PSI)', format: withUnit('PSI') },
  { key: 'afterInstallRemarks', label: 'Post-Install Remarks' },
  { key: 'operationDuration', label: 'Operation Duration' },
  { key: 'reasonOfPullout', label: 'Reason of Pull-Out' },
  { key: 'overallRemarks', label: 'Over All Remarks' },
  { key: 'performedByContractor', label: 'Performed By (Contractor / Crew)' },
  { key: 'checkedByCoordinator', label: 'Checked By (Site Coordinator / Electrician)' },
  { key: 'notedByEngineer', label: 'Noted By (Electromech. Eng. / Tech. Head)' },
];

const WELL_PULLOUT_SKIP_KEYS = new Set<string>([
  'wellPullout',
  'signatureDataUrl',
  'reportMonth',
  'reportYear',
  'checkElectrodeNotZeroMeg',
  'beforeSpliceRemarks',
  'afterSpliceRemarks',
  'acceptIrAbove2Meg',
  'acceptCurrentWithin14Pct',
  'acceptVoltageWithin10Pct',
  'beforePulloutIrL1',
  'beforePulloutIrL2',
  'beforePulloutIrL3',
  'beforePulloutCurrentL1',
  'beforePulloutCurrentL2',
  'beforePulloutCurrentL3',
  'beforePulloutVoltageL1',
  'beforePulloutVoltageL2',
  'beforePulloutVoltageL3',
  'motorIrBeforeSpliceL1',
  'motorIrBeforeSpliceL2',
  'motorIrBeforeSpliceL3',
  'splicedIrL1',
  'splicedIrL2',
  'splicedIrL3',
  'noLoadCurrentL1',
  'noLoadCurrentL2',
  'noLoadCurrentL3',
  'afterInstallIrL1',
  'afterInstallIrL2',
  'afterInstallIrL3',
  'afterInstallCurrentL1',
  'afterInstallCurrentL2',
  'afterInstallCurrentL3',
  'afterInstallVoltageL1',
  'afterInstallVoltageL2',
  'afterInstallVoltageL3',
]);

export const TANK_CLEANING_PLUGIN: ActivityPlugin = {
  id: 'tank_cleaning',
  label: 'Tank Cleaning',
  shortLabel: 'Tank Clean',
  category: 'plant',
  color: '#0d9488',
  formColumn: { column_id: 'tank_cleaning', others_specify: '' },
  specialPrint: { mode: 'tank_cleaning', label: 'Tank Cleaning Report', color: 'var(--ok-fg)' },
  validate: ({ details }) =>
    validateTankCleaningChlorineReagents({
      chlorinePre: details.tankCleaning.chlorinePre,
      chlorinePost: details.tankCleaning.chlorinePost,
      reagentSachets: details.tankCleaning.chlorineReagentSachets,
    }),
  buildDetails: (f) => buildTankCleaningPayload(f.tankCleaning),
  formatTelemetry: (act) => {
    const tc = hydrateTankCleaningDetails(act.details ?? {});
    const parts: string[] = [];
    const tankDesc = [tc.tankId.trim() || act.site_or_well || '', tc.tankType].filter(Boolean).join(' · ');
    const cap = tc.tankCapacity.trim() ? ` (${tc.tankCapacity.trim()} ${tc.tankCapacityUnit})` : '';
    if (tankDesc || cap) parts.push(`Tank: ${tankDesc || 'Tank'}${cap}`);
    const dt =
      tc.totalDowntime.trim() ||
      computeTankDowntime(tc.dateStarted, tc.timeStarted, tc.dateFinished, tc.timeFinished, act.activity_date);
    if (dt) parts.push(`Downtime: ${dt}`);
    const sachets = parseReagentSachets(tc.chlorineReagentSachets);
    if (sachets !== null && Number.isFinite(sachets) && sachets > 0) parts.push(`DPD: ${sachets} pcs`);
    if (tc.chlorinePost.trim()) parts.push(`Post Cl₂: ${tc.chlorinePost.trim()} mg/L`);
    if (tc.turbidityPost.trim()) parts.push(`Turbidity: ${tc.turbidityPost.trim()} NTU`);
    if (tc.phPost.trim()) parts.push(`pH: ${tc.phPost.trim()}`);
    const evalRes = evaluateTankWaterQuality(tc);
    if (evalRes.overall !== 'INCOMPLETE') parts.push(evalRes.overall);
    return parts;
  },
  parameterSpecs: TANK_CLEANING_SPECS,
  parameterConfig: { flattenNestedKey: 'tankCleaning', skipKeys: TANK_CLEANING_SKIP_KEYS },
};

export const WELL_PULLOUT_PLUGIN: ActivityPlugin = {
  id: 'well_pull_out',
  label: 'Deep Well Pump & Motor Pull-Out',
  shortLabel: 'Pull-Out',
  category: 'plant',
  color: '#db2777',
  formColumn: { column_id: 'pm_pull_out', others_specify: '' },
  specialPrint: { mode: 'well_pull_out', label: 'Pull-Out Form', color: 'var(--accent)' },
  buildDetails: (f) => buildWellPulloutPayload(f.wellPullout),
  formatTelemetry: (act) => {
    const wp = hydrateWellPulloutDetails(act.details ?? {});
    const parts: string[] = [];
    if (wp.reasonOfPullout.trim()) parts.push(`Reason: ${wp.reasonOfPullout.trim()}`);
    const pulled = [wp.pulledPumpBrand.trim(), wp.pulledPumpModel.trim()].filter(Boolean).join(' ');
    if (pulled) parts.push(`Pulled: ${pulled}`);
    const installedBase = [wp.installPumpBrand.trim(), wp.installPumpModel.trim()].filter(Boolean).join(' ');
    if (installedBase) {
      const statusSuffix = wp.installPumpStatus ? ` (${wp.installPumpStatus})` : '';
      parts.push(`Installed: ${installedBase}${statusSuffix}`);
    } else if (wp.installPumpStatus) {
      parts.push(`Installed: ${wp.installPumpStatus}`);
    }
    if (wp.pumpSettingM.trim()) parts.push(`Setting: ${wp.pumpSettingM.trim()}m`);
    if (wp.swlMeters.trim() || wp.pwlMeters.trim()) {
      parts.push(`SWL/PWL: ${wp.swlMeters.trim() || '—'}m/${wp.pwlMeters.trim() || '—'}m`);
    }
    if (wp.operationDuration.trim()) parts.push(`Duration: ${wp.operationDuration.trim()}`);
    return parts;
  },
  parameterSpecs: WELL_PULLOUT_SPECS,
  parameterConfig: { flattenNestedKey: 'wellPullout', skipKeys: WELL_PULLOUT_SKIP_KEYS },
  appendParameterRows: (source): ActivityParameterRow[] => {
    const triplets: ReadonlyArray<[key: string, label: string, keys: readonly [string, string, string], unit: string]> = [
      ['beforePulloutIr', 'Before Pull-Out Insulation Resistance', ['beforePulloutIrL1', 'beforePulloutIrL2', 'beforePulloutIrL3'], 'mΩ'],
      ['beforePulloutCurrent', 'Before Pull-Out Current Reading', ['beforePulloutCurrentL1', 'beforePulloutCurrentL2', 'beforePulloutCurrentL3'], 'A'],
      ['beforePulloutVoltage', 'Before Pull-Out Voltage Reading', ['beforePulloutVoltageL1', 'beforePulloutVoltageL2', 'beforePulloutVoltageL3'], 'V'],
      ['motorIrBeforeSplice', 'Before Splicing IR', ['motorIrBeforeSpliceL1', 'motorIrBeforeSpliceL2', 'motorIrBeforeSpliceL3'], 'MΩ'],
      ['splicedIr', 'After Splicing IR', ['splicedIrL1', 'splicedIrL2', 'splicedIrL3'], 'MΩ'],
      ['noLoadCurrent', 'No Load Current Reading', ['noLoadCurrentL1', 'noLoadCurrentL2', 'noLoadCurrentL3'], 'A'],
      ['afterInstallIr', 'Post-Install Insulation Resistance', ['afterInstallIrL1', 'afterInstallIrL2', 'afterInstallIrL3'], 'MΩ'],
      ['afterInstallCurrent', 'Post-Install Current Reading', ['afterInstallCurrentL1', 'afterInstallCurrentL2', 'afterInstallCurrentL3'], 'A'],
      ['afterInstallVoltage', 'Post-Install Voltage Reading', ['afterInstallVoltageL1', 'afterInstallVoltageL2', 'afterInstallVoltageL3'], 'V'],
    ];
    const extra: ActivityParameterRow[] = [];
    for (const [tKey, label, keys, unit] of triplets) {
      const formatted = formatTriplet(source, keys, unit);
      if (formatted) extra.push({ key: tKey, label, value: formatted });
    }
    return extra;
  },
};
