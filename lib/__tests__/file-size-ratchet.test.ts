/**
 * File-size discipline ratchet (A7).
 *
 * - Every new `.ts`/`.tsx` file under `app/`, `components/`, or `lib/` (tests
 *   excluded) must stay at or below 500 lines.
 * - Existing files above 500 lines are grandfathered at their exact current
 *   line count so they can only shrink, never quietly grow into monoliths.
 * - Generated DB types (`lib/supabase/database.types.ts`) and verbatim company
 *   print forms (`AccomplishmentFormSheet.tsx`, `WellPulloutReportSheet.tsx`)
 *   are explicitly documented in the ceiling map.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const NEW_FILE_MAX_LINES = 500;

const GRANDFATHERED_CEILINGS: Record<string, number> = {
  'lib/supabase/database.types.ts': 2610,
  'lib/pavia-plant-ops.ts': 1813,
  'components/AccomplishmentReports.tsx': 1287,
  'components/useActivityLoggerForm.ts': 1283,
  'components/ActivitiesMonitor.tsx': 1217,
  'lib/activities/plant.ts': 1199,
  'components/nwrb/NwrbManager.tsx': 1089,
  'components/InventoryModals.tsx': 1035,
  'components/pavia-plant/PaviaDailyReadingModal.tsx': 993,
  'components/Nav.tsx': 967,
  'components/MobileView.tsx': 960,
  'components/Setup.tsx': 914,
  'lib/offline-sync-core.ts': 861,
  'components/GensetsManager.tsx': 857,
  'components/InventoryManager.tsx': 833,
  'lib/offline-queue.ts': 799,
  'components/SiteDetailView.tsx': 773,
  'lib/roster-helpers.ts': 770,
  'components/nwrb/NwrbSourceSetupModal.tsx': 763,
  'components/pavia-plant/PaviaPlantDashboard.tsx': 750,
  'components/SetupUsersAndAudit.tsx': 737,
  'components/RosterMobileViews.tsx': 715,
  'components/WellPulloutReportSheet.tsx': 713,
  'lib/accomplishment-shift-window.ts': 684,
  'components/ActivitiesPaviaPlantTab.tsx': 681,
  'components/useRosterActions.ts': 681,
  'components/ChangeRequests.tsx': 679,
  'lib/nwrb-extraction.ts': 679,
  'components/ReportSheetPrimitives.tsx': 674,
  'components/ActivitiesWaterLossTab.tsx': 672,
  'components/WaterQualityTrendChart.tsx': 672,
  'components/JobOrdersTab.tsx': 670,
  'components/PmPlanner.tsx': 648,
  'components/OrgChart.tsx': 644,
  'components/RosterToolbar.tsx': 639,
  'components/usePmPlannerState.ts': 639,
  'components/pavia-plant/PaviaPlantConfigModal.tsx': 628,
  'components/WellPulloutFields.tsx': 625,
  'components/SiteLocationsManager.tsx': 612,
  'lib/site-topology.ts': 611,
  'components/TankCleaningFields.tsx': 605,
  'components/TankCleaningReportSheet.tsx': 577,
  'components/RosterGrid.tsx': 574,
  'components/ActivitiesRoutesTab.tsx': 569,
  'components/ActivityLoggerModal.tsx': 564,
  'lib/well-pullout-types.ts': 564,
  'components/EmployeeAccomplishmentGenerator.tsx': 555,
  'components/PmLocationCombobox.tsx': 555,
  'lib/water-quality.ts': 553,
  'components/RouteBasesManager.tsx': 549,
  'lib/inventory.ts': 540,
  'app/api/routes/compute/route.ts': 538,
  'components/kpi/useActivitiesKpiData.ts': 523,
  'lib/pm-recurrence.ts': 520,
  'lib/water-loss-tabulation.ts': 507,
};

function walkCodeFiles(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules' || entry.name === '.next') continue;
      out.push(...walkCodeFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('file-size ratchet', () => {
  it('keeps new files <= 500 lines and prevents existing large files from growing', () => {
    const files = [
      ...walkCodeFiles(path.join(ROOT, 'app')),
      ...walkCodeFiles(path.join(ROOT, 'components')),
      ...walkCodeFiles(path.join(ROOT, 'lib')),
    ];
    const violations: string[] = [];
    for (const absPath of files) {
      const rel = path.relative(ROOT, absPath).split(path.sep).join('/');
      const lineCount = fs.readFileSync(absPath, 'utf8').split('\n').length;
      const ceiling = GRANDFATHERED_CEILINGS[rel] ?? NEW_FILE_MAX_LINES;
      if (lineCount > ceiling) {
        violations.push(`${rel}: ${lineCount} lines (ceiling ${ceiling})`);
      }
    }
    assert.deepEqual(
      violations,
      [],
      `File-size ratchet exceeded. Split logic into smaller modules:\n${violations.join('\n')}`,
    );
  });
});
