/**
 * Canonical Pavia Plant Process Flow Diagram (Sheet No. 1) equipment & stage definitions.
 *
 * Intentionally uses zero `@/` imports so Node's native test runner executes it directly.
 */

export type PaviaPfdStageId =
  | 'intake_dosing'
  | 'flocculation'
  | 'clarification'
  | 'settling'
  | 'pre_mmf_feed'
  | 'filtration'
  | 'product_storage'
  | 'distribution';

export interface PaviaPfdUnitItem {
  id: string;
  label: string;
  shortLabel: string;
  kind: 'pump' | 'meter' | 'dosing' | 'basin' | 'filter' | 'tank';
  siteName?: string;
  detail?: string;
}

export interface PaviaPfdStageDef {
  id: PaviaPfdStageId;
  step: number;
  title: string;
  subtitle: string;
  pipeIn?: string;
  units: readonly PaviaPfdUnitItem[];
}

export interface PaviaPfdFiltrationTrainDef {
  mmfUnit: 'MMF 3' | 'MMF 4' | 'MMF 1' | 'MMF 2';
  housings: readonly [string, string, string];
  housingRangeLabel: string;
  hasBackwashDrain: true;
}

export const PAVIA_PLANT_CHILD_SITE_NAMES = [
  'Pavia Plant Floc Tank 1',
  'Pavia Plant Floc Tank 2',
  'Pavia Plant Floc Tank 3',
  'Pavia Plant Clarifier 1',
  'Pavia Plant Clarifier 2',
  'Pavia Plant Settling Tank 1',
  'Pavia Plant Settling Tank 2',
  'Pavia Plant Product Tank 1',
  'Pavia Plant Product Tank 2',
  'Pavia Plant Product Tank 3',
  'Pavia Plant Product Tank 4',
] as const;

export const PAVIA_PFD_FILTRATION_TRAINS: readonly PaviaPfdFiltrationTrainDef[] = [
  { mmfUnit: 'MMF 3', housings: ['BF1', 'BF2', 'BF3'], housingRangeLabel: 'BF1–BF3', hasBackwashDrain: true },
  { mmfUnit: 'MMF 4', housings: ['BF4', 'BF5', 'BF6'], housingRangeLabel: 'BF4–BF6', hasBackwashDrain: true },
  { mmfUnit: 'MMF 1', housings: ['BF7', 'BF8', 'BF9'], housingRangeLabel: 'BF7–BF9', hasBackwashDrain: true },
  { mmfUnit: 'MMF 2', housings: ['BF10', 'BF11', 'BF12'], housingRangeLabel: 'BF10–BF12', hasBackwashDrain: true },
] as const;

export const PAVIA_PFD_PIPE_LEGEND = [
  { size: '2 in', role: 'Chemical dosing injection' },
  { size: '4 in', role: 'Flocculation & MMF backwash drain' },
  { size: '8 in', role: 'Main intake, clarifier, MMF & product lines' },
  { size: '10 in', role: 'Distribution header to Network A' },
] as const;

export const PAVIA_PFD_STAGES: readonly PaviaPfdStageDef[] = [
  {
    id: 'intake_dosing',
    step: 1,
    title: 'Raw Intake & Dosing',
    subtitle: 'Submersible pump + 8-in ultrasonic + coagulant/polymer',
    pipeIn: '8 in',
    units: [
      {
        id: 'raw-submersible',
        label: 'Raw Intake Submersible Pump',
        shortLabel: 'Submersible Pump',
        kind: 'pump',
        detail: 'Raw source feed',
      },
      {
        id: 'intake-ultrasonic',
        label: 'Intake Ultrasonic Meter (8-in)',
        shortLabel: 'Intake Ultrasonic',
        kind: 'meter',
        detail: '8-in header',
      },
      {
        id: 'pac-dosing',
        label: 'PAC Dosing Pump',
        shortLabel: 'PAC Dosing Pump',
        kind: 'dosing',
        detail: '2-in line',
      },
      {
        id: 'polymer-dosing',
        label: 'Polymer Dosing Pump',
        shortLabel: 'Polymer Dosing Pump',
        kind: 'dosing',
        detail: '2-in line',
      },
    ],
  },
  {
    id: 'flocculation',
    step: 2,
    title: 'Flocculation',
    subtitle: '3 parallel flocculation tanks',
    pipeIn: '4 in',
    units: [
      {
        id: 'floc-1',
        label: 'Pavia Plant Floc Tank 1',
        shortLabel: 'Floc Tank 1',
        kind: 'basin',
        siteName: 'Pavia Plant Floc Tank 1',
      },
      {
        id: 'floc-2',
        label: 'Pavia Plant Floc Tank 2',
        shortLabel: 'Floc Tank 2',
        kind: 'basin',
        siteName: 'Pavia Plant Floc Tank 2',
      },
      {
        id: 'floc-3',
        label: 'Pavia Plant Floc Tank 3',
        shortLabel: 'Floc Tank 3',
        kind: 'basin',
        siteName: 'Pavia Plant Floc Tank 3',
      },
    ],
  },
  {
    id: 'clarification',
    step: 3,
    title: 'Clarification',
    subtitle: 'Bottom desludging valves',
    pipeIn: '8 in',
    units: [
      {
        id: 'clarifier-1',
        label: 'Pavia Plant Clarifier 1',
        shortLabel: 'Clarifier 1',
        kind: 'basin',
        siteName: 'Pavia Plant Clarifier 1',
        detail: 'Desludging valve',
      },
      {
        id: 'clarifier-2',
        label: 'Pavia Plant Clarifier 2',
        shortLabel: 'Clarifier 2',
        kind: 'basin',
        siteName: 'Pavia Plant Clarifier 2',
        detail: 'Desludging valve',
      },
    ],
  },
  {
    id: 'settling',
    step: 4,
    title: 'Settling',
    subtitle: 'Pre-booster settling basins',
    pipeIn: '8 in',
    units: [
      {
        id: 'settling-1',
        label: 'Pavia Plant Settling Tank 1',
        shortLabel: 'Settling Tank 1',
        kind: 'basin',
        siteName: 'Pavia Plant Settling Tank 1',
      },
      {
        id: 'settling-2',
        label: 'Pavia Plant Settling Tank 2',
        shortLabel: 'Settling Tank 2',
        kind: 'basin',
        siteName: 'Pavia Plant Settling Tank 2',
      },
    ],
  },
  {
    id: 'pre_mmf_feed',
    step: 5,
    title: 'Pre-MMF Feed',
    subtitle: 'Duty/standby booster pair + ultrasonic meter',
    pipeIn: '8 in',
    units: [
      {
        id: 'pre-mmf-booster',
        label: 'Pre-MMF Booster Pump',
        shortLabel: 'Booster Pump',
        kind: 'pump',
      },
      {
        id: 'pre-mmf-spare',
        label: 'Pre-MMF Spare Booster Pump',
        shortLabel: 'Spare Booster',
        kind: 'pump',
      },
      {
        id: 'pre-mmf-ultrasonic',
        label: 'Pre-MMF Ultrasonic Meter',
        shortLabel: 'Pre-MMF Ultrasonic',
        kind: 'meter',
      },
    ],
  },
  {
    id: 'filtration',
    step: 6,
    title: 'MMF & 5 µm Bag Filters',
    subtitle: 'Physical order MMF 3 → 4 → 1 → 2 + Backwash + Post-BF FE',
    pipeIn: '8 in',
    units: [
      {
        id: 'mmf-3',
        label: 'MMF 3 -> BF1, BF2, BF3',
        shortLabel: 'MMF 3 · BF1–3',
        kind: 'filter',
        detail: 'Backwash drain',
      },
      {
        id: 'mmf-4',
        label: 'MMF 4 -> BF4, BF5, BF6',
        shortLabel: 'MMF 4 · BF4–6',
        kind: 'filter',
        detail: 'Backwash drain',
      },
      {
        id: 'mmf-1',
        label: 'MMF 1 -> BF7, BF8, BF9',
        shortLabel: 'MMF 1 · BF7–9',
        kind: 'filter',
        detail: 'Backwash drain',
      },
      {
        id: 'mmf-2',
        label: 'MMF 2 -> BF10, BF11, BF12',
        shortLabel: 'MMF 2 · BF10–12',
        kind: 'filter',
        detail: 'Backwash drain',
      },
      {
        id: 'post-bf-fe',
        label: 'Post-BF Water Meter (FE)',
        shortLabel: 'Post-BF FE Meter',
        kind: 'meter',
      },
    ],
  },
  {
    id: 'product_storage',
    step: 7,
    title: 'Product Water Tanks',
    subtitle: '4 parallel product storage tanks',
    pipeIn: '8 in',
    units: [
      {
        id: 'product-1',
        label: 'Pavia Plant Product Tank 1',
        shortLabel: 'Product Tank 1',
        kind: 'tank',
        siteName: 'Pavia Plant Product Tank 1',
      },
      {
        id: 'product-2',
        label: 'Pavia Plant Product Tank 2',
        shortLabel: 'Product Tank 2',
        kind: 'tank',
        siteName: 'Pavia Plant Product Tank 2',
      },
      {
        id: 'product-3',
        label: 'Pavia Plant Product Tank 3',
        shortLabel: 'Product Tank 3',
        kind: 'tank',
        siteName: 'Pavia Plant Product Tank 3',
      },
      {
        id: 'product-4',
        label: 'Pavia Plant Product Tank 4',
        shortLabel: 'Product Tank 4',
        kind: 'tank',
        siteName: 'Pavia Plant Product Tank 4',
      },
    ],
  },
  {
    id: 'distribution',
    step: 8,
    title: 'Distribution & Cl2',
    subtitle: 'Boosters + post-chlorination + 10-in FE to Network A',
    pipeIn: '10 in',
    units: [
      {
        id: 'dist-booster',
        label: 'Distribution Booster Pump',
        shortLabel: 'Dist Booster',
        kind: 'pump',
      },
      {
        id: 'dist-spare',
        label: 'Distribution Spare Booster Pump',
        shortLabel: 'Dist Spare Booster',
        kind: 'pump',
      },
      {
        id: 'cl2-dosing',
        label: 'Chlorine Dosing Pump',
        shortLabel: 'Cl2 Dosing Pump',
        kind: 'dosing',
        detail: '2-in line',
      },
      {
        id: 'belcy-commercial-fe',
        label: 'Belcy Bldg. Meter (1" Commercial)',
        shortLabel: 'Belcy Bldg. (1")',
        kind: 'meter',
        detail: '1-in before mother meter',
      },
      {
        id: 'dist-fe',
        label: 'Distribution Water Meter (FE)',
        shortLabel: 'Distribution FE Meter',
        kind: 'meter',
        detail: 'To Network A',
      },
    ],
  },
] as const;
