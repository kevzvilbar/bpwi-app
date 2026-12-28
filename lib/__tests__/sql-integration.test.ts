import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { checkPmSiteIdentity } from './sql-integration/pm-site-identity.ts';
import { checkRegisters } from './sql-integration/field-registers.ts';
import { checkLowPressureAlerts, checkPressure } from './sql-integration/pressure.ts';
import { checkLateEntry } from './sql-integration/late-entry.ts';
import { checkShiftHistory } from './sql-integration/pavia-shift-history.ts';
import { runRecoveryDrill } from './sql-integration/recovery.ts';
import {
  createMigratedTestContext,
  withWideEntryWindow,
  replayAllMigrationsInOrder,
  type SqlIntegrationContext,
} from './sql-integration/context.ts';
import { runBootstrapAndChangeRequests } from './sql-integration/01-bootstrap-and-change-requests.ts';
import {
  runPmLocationsRoutesAndGensets,
  runSamplesAndDeptHeads,
} from './sql-integration/02-pm-routes-gensets-samples.ts';
import {
  runInventoryAndFieldIntegrity,
  runPhotoRetentionAndRoleBoundaries,
  runRlsHardeningAndPiiPurge,
} from './sql-integration/03-rls-inventory-and-retention.ts';
import {
  runPaviaChemicalsAndTransfers,
  runSiteTopologyAndHierarchy,
} from './sql-integration/04-pavia-topology-and-transfers.ts';
import {
  runGensetTransfersAndCustomMeters,
  runSignaturesAndWashedFilters,
} from './sql-integration/05-genset-transfers-signatures-filters.ts';
import { runNwrbAndDesludging } from './sql-integration/06-nwrb-and-desludging.ts';
import {
  runCatalogAuditAndReagentGate,
  runMeterRemarksIncidentsAndFinalPolicyAudit,
  runSecurityHardeningAndOrgChart,
} from './sql-integration/07-security-remarks-incidents-and-audit.ts';
import { runAccomplishmentRemindersAndNudge } from './sql-integration/08-accomplishment-reminders-and-nudge.ts';
import { runConsumableMovementNotes } from './sql-integration/09-consumable-movement-notes.ts';
import { runDefinerAuthorizationAudit } from './sql-integration/12-definer-authorization-audit.ts';
import { runOneAccomplishmentReportPerShift } from './sql-integration/10-one-report-per-shift.ts';
import { runPmTaskLinkSyncGuard } from './sql-integration/11-pm-task-link-sync.ts';
import { runAccomplishmentLogReviewGuard } from './sql-integration/13-accomplishment-log-review-guard.ts';

describe('PGlite SQL migrations (all) execution & security invariants', () => {
  let ctx: SqlIntegrationContext;

  before(async () => {
    ctx = await createMigratedTestContext();
  });

  it('enforces sign-up bootstrap lockdown, change requests, storage bucket, org seed, and station codes (001–022)', async () => {
    await runBootstrapAndChangeRequests(ctx);
  });

  it('enforces PM performers, PM locations catalog, route cache/rate-limits, audit scoping, and genset registry (024–033)', async () => {
    await runPmLocationsRoutesAndGensets(ctx);
  });

  it('enforces 24h auto-expiring sample logs, department head boundaries, and realtime edit grants (034–036)', async () => {
    await runSamplesAndDeptHeads(ctx);
  });

  it('enforces RLS hardening, trigger integrity guards, photo GIN indexes, and RA 10173 PII purge (037–038)', async () => {
    await runRlsHardeningAndPiiPurge(ctx);
  });

  it('enforces per-site consumables inventory, field integrity, and reviewed delete protections (039–041)', async () => {
    await runInventoryAndFieldIntegrity(ctx);
  });

  it('enforces photo storage RLS, retention ceilings, role boundaries, and shared route bases (042–044)', async () => {
    await runPhotoRetentionAndRoleBoundaries(ctx);
  });

  it('enforces Pavia chemicals, bag filters, plant config, stock transfers, and operator restrictions (045–049)', async () => {
    await runPaviaChemicalsAndTransfers(ctx);
  });

  it('enforces service area topology, site validation, merge RPC, undo verify, and parent stock rollup (050–053)', async () => {
    await runSiteTopologyAndHierarchy(ctx);
  });

  it('enforces Pavia PFD hierarchy, non-destructive seed, temporal genset swaps, and custom meters (054–057)', async () => {
    await runGensetTransfersAndCustomMeters(ctx);
  });

  it('enforces private user signatures, server-bound report stamps, and washed bag filter SKUs (058–060)', async () => {
    await runSignaturesAndWashedFilters(ctx);
  });

  it('enforces NWRB extraction reporting, permittee profiles, and desludging two-way PMS sync (061–065)', async () => {
    await runNwrbAndDesludging(ctx);
  });

  it('enforces catalog RLS/search_path audit and DPD chlorine reagent gate (066–069)', async () => {
    await runCatalogAuditAndReagentGate(ctx);
  });

  it('enforces JO timestamp bounds, self-verify lock, viewer phone privacy, GPS bounds, and org chart RPCs (071–072)', async () => {
    await withWideEntryWindow(ctx.db, () => runSecurityHardeningAndOrgChart(ctx));
  });

  it('enforces Pavia meter remarks, incident report lifecycle/reviewer guards, and end-state policy audit (074–077)', async () => {
    await withWideEntryWindow(ctx.db, () => runMeterRemarksIncidentsAndFinalPolicyAudit(ctx));
  });

  it('enforces post-shift accomplishment reminders, 90m grace window, deep links, auto-read, and supervisor nudge RPC (078)', async () => {
    await withWideEntryWindow(ctx.db, () => runAccomplishmentRemindersAndNudge(ctx));
  });

  it('generates enriched consumable movement notes across activity triggers and backfills legacy Auto notes (089)', async () => {
    await runConsumableMovementNotes(ctx);
  });

  it('rejects a second accomplishment report for the same person, date and shift while leaving existing duplicates editable (090)', async () => {
    await runOneAccomplishmentReportPerShift(ctx);
  });

  it('allows schedulers and department heads to sync daily_activities.pm_task_id within org while blocking cross-org or field edits (091)', async () => {
    await runPmTaskLinkSyncGuard(ctx);
  });

  it('audits callable SECURITY DEFINER functions for caller authorization', async () => {
    await runDefinerAuthorizationAudit(ctx);
  });

  it('shares only latest Pavia equipment work across shifts (095)', async () => {
    await checkShiftHistory(ctx);
  });

  it('refuses to send a report with flagged logs or approve it with unverified logs, and returns a report when one of its logs is flagged (096)', async () => {
    await runAccomplishmentLogReviewGuard(ctx);
  });

  it('validates pressure readings and preserves their original minimum (097)', async () => {
    await checkPressure(ctx);
    await checkLowPressureAlerts(ctx);
  });

  it('limits late entry to 3 days and lets admins correct times (104)', async () => checkLateEntry(ctx));

  it('uses site IDs and commits the PM and log together (100)', async () => checkPmSiteIdentity(ctx));
  it('enforces daily readings, NWRB boundaries and genset tank events (098)', async () => checkRegisters(ctx));

  it('keeps every migration idempotent when replayed in strictly ascending order', async () => {
    await replayAllMigrationsInOrder(ctx.db);
    const health = await ctx.runAs(ctx.adminId, async () => {
      const res = await ctx.db.query<{ health: { checks: { migration: number; object: string; ok: boolean }[] } }>(
        `select setup_health() as health`,
      );
      return res.rows[0].health;
    });
    assert.deepEqual(
      health.checks.filter((c) => !c.ok),
      [],
      'every setup_health() probe must still pass after replaying all migrations in order',
    );
  });

  it('restores a populated database archive with working schema probes and isolated writes', async () => {
    await runRecoveryDrill(ctx);
  });
});
