import { ACTIVITY_TYPES } from './activity-types.ts';
import { currentMeterType } from './meter-registry.ts';

// Menu keys are UI-only. Every action is an existing activity ID with its own
// validation, inventory movements, print columns and reporting semantics.
export interface ActivityGroup {
  key: string;
  label: string;
  prompt: string;
  actions: { id: string; label: string; hint: string }[];
}

export const ACTIVITY_GROUPS: ActivityGroup[] = [
  {
    key: 'group:complaint', label: 'Water Supply Complaint', prompt: 'Complaint type',
    actions: [
      { id: 'low_pressure', label: 'Low pressure', hint: 'Water is flowing, but pressure is low.' },
      { id: 'no_water_supply', label: 'No water supply', hint: 'There is no flow at the affected connection.' },
    ],
  },
  {
    key: 'group:leak', label: 'Leak Management', prompt: 'Leak activity',
    actions: [
      { id: 'leak_detection', label: 'Detection', hint: 'Investigate or locate a suspected leak.' },
      { id: 'leak_repair', label: 'Repair', hint: 'Record work performed on a leak.' },
    ],
  },
  {
    key: 'group:fuel', label: 'Genset Fuel', prompt: 'Fuel transaction',
    actions: [
      { id: 'genset_fuel_purchase', label: 'Purchase', hint: 'Buy fuel for storage.' },
      { id: 'genset_fuel_distribution', label: 'Distribution', hint: 'Transfer fuel to one or more sites.' },
      { id: 'genset_fuel_refill', label: 'Tank refill', hint: 'Fill a genset from stock or a direct purchase.' },
    ],
  },
];

const labels: Record<string, string> = {
  backwash: 'Backwashing',
  bag_filter_replacement: 'Bag Filter Maintenance',
  equipment_repair: 'Equipment Maintenance',
  water_sampling: 'Water Quality Sampling',
};

export function activityGroup(id: string) {
  return ACTIVITY_GROUPS.find(g => g.key === id || g.actions.some(a => a.id === id));
}

export function activityMenuKey(id: string) {
  return activityGroup(id)?.key ?? currentMeterType(id);
}

export function matchesActivityFilter(id: string, filter: string) {
  if (!filter) return true;
  if (filter.startsWith('group:')) return activityMenuKey(id) === filter;
  return currentMeterType(id) === currentMeterType(filter);
}

export function activityChoices(selected?: string) {
  const seen = new Set<string>();
  return ACTIVITY_TYPES.flatMap(t => {
    // Existing meter records still open with their original type and fields.
    if (currentMeterType(t.id) !== t.id && selected !== t.id) return [];
    const group = activityGroup(t.id);
    const id = group?.key ?? t.id;
    if (seen.has(id)) return [];
    seen.add(id);
    return [{ id, category: t.category, label: group?.label ?? labels[id] ?? t.label }];
  });
}
