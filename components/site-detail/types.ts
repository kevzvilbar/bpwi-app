import type { DailyActivityRow } from '@/lib/activity-types';
import type { ConsumableItemRow, ConsumableMovementRow, SiteInventorySummary } from '@/lib/inventory';
import type { RealServiceAreaCode } from '@/lib/site-topology';

export interface SiteChildSummary {
  name: string;
  siteType: string;
  tankType: string;
  isActive: boolean;
  notes?: string | null;
}

export interface SiteDetailMeta {
  siteType: string;
  tankType: string;
  serviceAreaCode: RealServiceAreaCode | null;
  networkGroup: string | null;
  isActive: boolean;
  notes?: string | null;
  parentSiteName?: string | null;
  inventoryRollupSiteName?: string | null;
  childSites?: SiteChildSummary[];
}

export interface SitePmTask {
  id: string;
  activity_type: string;
  title: string;
  locations: string[];
  asset: string | null;
  assigned_operator_ids: string[];
  scheduled_date: string;
  status: string;
  completed_at: string | null;
  remarks: string | null;
}

export interface SiteDetailViewProps {
  siteName: string;
  today: string;
  operatorView?: boolean;
  allSites: string[];
  activities: DailyActivityRow[];
  operators: Array<{ id: string; full_name: string }>;
  areas: Array<{ id: string; code: string; name: string | null }>;
  siteInventory: SiteInventorySummary | null;
  itemById: Record<string, ConsumableItemRow>;
  movements: ConsumableMovementRow[];
  pmTasks: SitePmTask[];
  siteMeta?: SiteDetailMeta;
  /** `?tab=` from the URL (deep link). */
  initialTab?: string;
}

export type SiteOperatorIndex = ReadonlyMap<string, SiteDetailViewProps['operators'][number]>;
