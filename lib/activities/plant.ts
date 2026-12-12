import type { ActivityPlugin } from './types.ts';
import { PLANT_PUMP_AND_GENSET_PLUGINS } from './plant-pumps-gensets.ts';
import {
  PLANT_TREATMENT_PLUGINS,
  validateBackwashTelemetry,
} from './plant-treatment.ts';
import { PLANT_WATER_AND_CHEMICAL_PLUGINS } from './plant-water-and-chemicals.ts';
import {
  TANK_CLEANING_PLUGIN,
  WELL_PULLOUT_PLUGIN,
} from './plant-tank-and-well.ts';

export { validateBackwashTelemetry };

export const PLANT_ACTIVITY_PLUGINS: readonly ActivityPlugin[] = [
  ...PLANT_PUMP_AND_GENSET_PLUGINS,
  ...PLANT_TREATMENT_PLUGINS,
  TANK_CLEANING_PLUGIN,
  ...PLANT_WATER_AND_CHEMICAL_PLUGINS,
  WELL_PULLOUT_PLUGIN,
];
