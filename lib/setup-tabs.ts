/**
 * Pure Admin Setup group/tab mapping helpers.
 * Kept free of `@/` imports so Node's native test runner executes them directly.
 */

export type SetupGroupId = 'people' | 'scheduling' | 'access';

export type SetupTabId =
  | 'operators'
  | 'heads'
  | 'shifts'
  | 'areas'
  | 'holidays'
  | 'users'
  | 'audit';

export interface SetupGroupDef {
  id: SetupGroupId;
  label: string;
  tabs: readonly SetupTabId[];
}

export const SETUP_GROUPS: readonly SetupGroupDef[] = [
  {
    id: 'people',
    label: 'People',
    tabs: ['operators', 'heads'],
  },
  {
    id: 'scheduling',
    label: 'Scheduling',
    tabs: ['shifts', 'areas', 'holidays'],
  },
  {
    id: 'access',
    label: 'Access & Audit',
    tabs: ['users', 'audit'],
  },
] as const;

export function getSetupGroupForTab(tab: SetupTabId): SetupGroupId {
  const match = SETUP_GROUPS.find((g) => (g.tabs as readonly string[]).includes(tab));
  return match ? match.id : 'people';
}

export function getTabsForSetupGroup(group: SetupGroupId): readonly SetupTabId[] {
  const match = SETUP_GROUPS.find((g) => g.id === group);
  return match ? match.tabs : SETUP_GROUPS[0].tabs;
}

export function getDefaultTabForSetupGroup(group: SetupGroupId): SetupTabId {
  return getTabsForSetupGroup(group)[0];
}

export function shouldShowSetupSubTabs(tabs: readonly SetupTabId[]): boolean {
  return tabs.length > 1;
}
