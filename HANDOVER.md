# Engineering Handover — BPWI Monitoring (`bpwi-app`)

**Last updated:** 13 December 2026  
**Product:** **Plant Operations** (`BP Waterworks, Inc.`)  
**Stack:** Next.js 16 (App Router, React 19, strict TypeScript), Supabase (PostgreSQL, Auth, Storage, Realtime), MapLibre GL (`maplibre-gl`), Vercel

### Activity logger layouts

Group related FormField controls in `field-row` and add `field-row-pair` for before/after pairs. The shared CSS in `app/styles/layout-and-print.css` fits up to three controls per row and stacks them when space runs out. Use FormField's hint and error props to keep supporting text below the input. The authenticated Pavia workflow checks the three VFD controls in the operator logger at 1280px and 390px. The row lives in `components/activity-fields/PlantTelemetryFields.tsx` and uses labels from `lib/pump-vfd.ts`.

The remaining lint exceptions cover native images for field photos and signatures, full-page authentication transitions and a file download. Use Next Image for static logos. Keep hook dependencies explicit.

### PM links (migration 100)

Use the saved location ID and the task locations in pm_task_locations. The task card keeps its own ID. Confirm the scheduled and performed dates for early or late work. Standalone activities can match one planned task at the same site, on the same day and of the corresponding activity type. Adjacent dates require explicit selection. Asset labels are separate from sites.

Sync from logs only fills unlinked, unambiguous matches. It leaves existing links in place. For unresolved history, open the intended task in PM Plan and use Link log. The operation uses the caller's normal permissions. No backfill rewrites existing signed logs.

### Shared operational meters (migration 099)

Apply 099 after 098 before enabling the updated forms. Check **Sites & Wells → Meters** as a manager or admin. Confirm the serial and multiplier for each Wakeboard Plant meter (Distribution and Network A). These start at ×1 with no scheduled time. Each uses its own daily register. Wakeboard Wells 1 and 2 remain separate NWRB sources. Pavia meter definitions follow Plant settings. Add other standalone points at their saved locations, once per physical meter. Customer billing remains external.

**Meter Reading** and **Pump House Monitoring** share a daily record. Use spot mode only for extra observations. In Pavia Daily Readings, existing activity values are prefilled and locked. A different value from a concurrent or offline submission causes a conflict. Reload the register before resolving it. Legacy monthly activities remain in history. Manual NWRB exceptions are handled in NWRB.

**Meter Repair** records Checking, Repair or Both. For individual service, identify the account or meter serial. For plant and bulk work, select a registered meter. Only an Operational result can resolve a Pavia remark. Existing historical logs keep their original types.

### Daily registers and reporting (migration 098)

Apply 098 before releasing the operator forms. Check setup health, then link each active groundwater source to its saved well in NWRB. In **Daily well register**, a department head or admin selects the well, confirms its multiplier and Manila target time, and enables daily readings. Use a distinct saved well and source for each physical meter. Historical spot checks stay in their original logs.

Operators enter the displayed digits in Pump Monitoring. The target time is guidance. Each selected Manila activity date accepts one reading, and further pump checks can omit it. The first reading establishes a baseline. The interval volume in m³ equals the register difference times the configured multiplier. A lower value requires an explanation. Resolve offline duplicates by keeping the other checks and clearing the duplicate reading.

Verify the logs before reporting. The previous and current month-end readings supply opening and closing values. Gaps within a month reduce the recorded day count. Missing boundaries, pending checks and meter changes need review. Existing monthly entries take precedence. Automatic totals still require normal review and submission. Correct verified values through the daily register with a reason. A submitted quarter retains its figures until reopened.

Select the registered genset for refills and runs. A stock refill transfers litres into the tank. Direct purchases bypass store inventory. Record both gauge levels in the same unit for a measured run. Only measured diesel drops in litres enter diesel use totals. After a percentage reading and a litre refill, recheck the gauge before using a new baseline.

### Handover guide

This document is the day-one operational handover for incoming maintainers. It complements — without duplicating — the setup steps, security architecture, privacy rules, and full SQL catalog:

- **Setup, env vars & local bootstrap:** [`README.md`](README.md)
- **Security model, single-tenant architecture, RLS, triggers & RBAC matrix:** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- **Photo retention & telemetry PII scrub policy:** [`docs/PRIVACY_AND_RETENTION.md`](docs/PRIVACY_AND_RETENTION.md)
- **Full SQL migration index (`001`–`104`):** [`supabase/migrations/README.md`](supabase/migrations/README.md)

---

## 1. Current Release State & Deployment Action Items

**Release gate:** Vercel production builds run `scripts/check-db-migrations.mjs` and fail if the database is behind this repo or a schema check fails. Apply migrations, then redeploy. It needs `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` at build time. In an emergency set `SKIP_DB_CHECK=true`, redeploy, then remove it.

- **Latest database migration:** [`supabase/migrations/104_late_entry_and_time_correction.sql`](supabase/migrations/104_late_entry_and_time_correction.sql)
- **Action required before deploying frontend:** Apply migrations through `104` via `supabase db push` or the Supabase SQL Editor (full index in [`supabase/migrations/README.md`](supabase/migrations/README.md)). Recent milestone summary:

| Migration(s) | Key Change & Deployment Notes |
| --- | --- |
| `095` | Shows operators the latest Pavia maintenance dates across shifts, including individual bag housings and MMF units. |
| `100` | Saved site identity and transactional automatic PM linking. |
| `099` | Shared meter registry, official readings, spot checks and meter repair outcomes. |
| `098` | Daily well registers, automatic NWRB months and separate genset tank events. |
| `097` | Adds named network pressure points and records the applicable minimum with each reading. |
| `096` | Accomplishment reports can no longer be sent with flagged logs or approved with unverified logs, and flagging a log returns the report that contains it. |
| `094` | Uses the shared genset and NWRB source capabilities for organization-scoped writes. |
| `093` | Shares can_dispatch_job_orders() between direct inserts and bulk dispatch while preserving organization and creator checks. |
| `092` | Introduces centralized `STABLE` SQL role capability helpers (`public.can_*()`) aligned 1:1 with `computePermissions()` in `lib/permissions.ts`, refactors duplicated role checks in key `SECURITY DEFINER` RPCs and triggers to use them, fixes two real trigger regressions uncovered after removing stale test replays (`guard_dept_head_real_log_changes()` crashing on `accomplishment_reports` due to `new.pm_task_id`, and `notify_on_accomplishment_report()` firing on sample reports), and registers `092` probe in `setup_health_probes`. |
| `091` | Allows `scheduler` and `manager` (department head) roles to update `daily_activities.pm_task_id` (same-org validated) in `guard_dept_head_real_log_changes()` so "Sync from logs" on `/pm` can link and repair misdated activity-to-PM links without hitting `42501`; registers `091` probe in `setup_health_probes`. |
| `090` | One accomplishment report per person, per date, per shift: the database now rejects a second report (SQLSTATE `P0409`, `DUPLICATE_SHIFT_REPORT`) while leaving existing duplicates editable and deletable by admins. The Reports tab opens the existing report instead, and a queued offline copy merges into an existing draft/returned report (or is dropped if it was already sent/checked). |
| `089` | Replaces redundant `"Auto from ..."` consumable ledger notes with structured operational details across bag filter replacements/washing (BF housing numbers, `µm`, non-zero counts), chlorine refills/direct chlorination (Raw/Product/Both breakdown, sub-site, target tank & purpose), PAC/Polymer dosing units, DPD reagent tests (source activity, sample point/tank & Free Cl₂), genset fuel logs, and stock transfers; backfills existing auto-synced rows and registers `089` probe. |
| `088` | Restricts `create_bulk_job_orders()` to `admin` and `manager`, matching the `job_orders insert` policy; the SECURITY DEFINER RPC previously also let `scheduler` create real job orders. |
| `087` | Adds `create_bulk_job_orders(jsonb, text, text)` RPC and `bpwi.suppress_jo_insert_notify` guard in `notify_on_job_order_created()` so billing bulk disconnection/reconnection imports assign area codes + fieldmen cleanly and emit 1 grouped summary notification per fieldman per batch; registers `087` probes. |
| `086` | Adds `'submitted'` ("For Verification") status to `job_orders`, restricts operators to submitting JOs (`completed`/`cancelled`/reopen are supervisor-only), enables `scheduler` verify/return updates on real `job_orders`, auto-closes/returns `submitted` JOs when the linked `daily_activities` log is verified/flagged/undone (`sync_job_order_on_activity_review()`), and registers `086` probes. |
| `085` | Updates `touch_daily_activities_updated_at()` so an `admin` may verify real `daily_activities` they logged on behalf of another assigned `lead_operator_id` (`lead_operator_id IS NOT NULL` and distinct from `current_operator_id()`), while keeping self-verification blocked when `lead_operator_id` is null or matches the admin's own operator record, and registers `085` probe in `setup_health_probes`. |
| `084` | Allows an assigned `lead_operator_id` (`current_operator_id()`) to edit unverified real `daily_activities` logged on their behalf (e.g., by an admin), updates `generate_accomplishment_reminders()` so accomplishment attribution targets `lead_operator_id` first and only falls back to `logged_by` when null, and registers `084` probes in `setup_health_probes`. |
| `083` | Adds `job_orders.source_activity_id` (linking Pending follow-up tasks back to flagged or verified daily activities), enables Department Heads (`manager`) to dispatch and update real `job_orders` (DELETE remains admin-only), adds `notify_on_job_order_created()` notifications for assigned operators, and registers `083` probes in `setup_health_probes`. |
| `082` | Replaces the hardcoded `VALUES` list inside `setup_health()` with a declarative, service-role-only probe registry (`setup_health_probes`) and closed-whitelist evaluator (`eval_setup_health_probe()`), so future migrations register probes with a single `INSERT ... ON CONFLICT DO UPDATE` instead of copying the full function body. |
| `081` | Department heads/admins can flag a Noted incident report for revision with a required note: it returns to its creator (`reported_by`), who gets an "Incident Report Flagged for Revision" notification, edits and resubmits; the noting is cleared and a head must note it again. A head cannot flag their own report; `setup_health()` probe. |
| `080` | Noted incident reports can be re-edited by the reporter, department heads and admins: an edit sends the report back to Pending Note (`submitted`) and clears the head's noted name/time/signature so it must be noted again; heads are notified; `setup_health()` probe. |
| `079` | Shift-window attribution in `generate_accomplishment_reminders()` (1-hour early-in / 90-minute post-shift window, Rest Day spillover to adjacent working shifts, `area_codes` off-category filtering, and `entries[].source_activity_id` deduplication) plus `setup_health()` probe. |
| `078` | Post-shift Accomplishment Report reminders (`notifications.dedupe_key`, `generate_accomplishment_reminders()`, `sync_my_accomplishment_reminders()`), supervisor manual nudge RPC (`send_accomplishment_nudge()` with 4h cooldown), deep-linked report notifications, and auto-clearing on submission. |
| `077` | Incident-report review guard: reviewers can no longer change a submitted report's assignee or involved operators; `setup_health()` now probes the incident photo upload policy that 076 could silently skip. |
| `076` | Incident Reports (`BPHRD-F-0043`): `incident_reports` table with operator-own / Head-Admin-all RLS, server-bound `user_signatures` Prepared/Noted stamps, immutable noted records, notifications, `incident-*` private storage policies, and `setup_health()` probes. |
| `075` | Meter remark resolution fixes. If `supabase db push` had already recorded an earlier draft of `074`, run the current `074` file once in the SQL Editor, then `075`. |
| `074` | Pavia Plant persistent meter remarks (`pavia_meter_remarks`, Head/Admin-only writes), `plant_meter_repair` activity validation & auto-resolution trigger, and reading replacement reset auto-resolution trigger. |
| `073` | `setup_health()` now checks the request's JWT role instead of `current_user`. |
| `072` | Atomic org-chart RPCs (`restructure_org_positions`, `assign_user_to_position`), explicit `REVOKE EXECUTE FROM PUBLIC, anon` on remaining callable `SECURITY DEFINER` helpers, and `service_role` `setup_health()` probe for daily cron alerting. |
| `071` | `job_orders.completed_at` bounds vs `created_at` & `now()`, anti-self-verification on `daily_activities` for all roles, `list_staff_phone_numbers()` viewer restriction, and WGS-84 GPS bounds. |
| `069`–`070` | Enforces `CHLORINE_REAGENT` usage before Free Cl₂ readings, auto-deducts stock (with visible `WARNING` if unmapped), and wires DPD reagent costing into Pavia Plant. |
| `068` | Polymer (Cationic) dosing in grams (`÷1000` to kg). **Apply before deploying frontend** so gram entries are not deducted as kg. |
| `066`–`067` | Admin `setup_health()` probe (`Setup needs attention` banner) and restored per-operator `job_orders` read scope. |
| `060`–`065` | Washed bag-filter SKUs (`060`), NWRB quarterly extraction reporting & multi-permittee profiles (`061`–`064`), and `desludging` PM auto-completion (`065`). |
| `056`–`059` | Relational `location_id` FKs & temporal `genset_assignments` (`056`), Pavia Plant custom meters & Belcy 1" tap (`057`), and owner-only `user_signatures` with server-bound stamps (`058`–`059`). |
| `052`–`055` | 10-min self-undo (`052`), site hierarchy & Pavia PFD units (`053`–`054`), and non-destructive seeding + atomic `transfer_genset()` (`055`). |

- **Environment variables (Vercel / `.env.local`):** See [`.env.example`](.env.example) and [`README.md`](README.md) for the full table. In production, verify:
  - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
  - `SUPABASE_SECRET_KEY` (required for `/api/routes/compute` shared cache/rate-limit RPCs, `/api/activities/purge-photos`, and `/api/cron/setup-health`)
  - `CRON_SECRET` (guards daily scheduled photo/PII purge and setup-health cron runs)
  - Optional: `ALERT_WEBHOOK_URL` (Slack/Google Chat/webhook notifications for offline-sync errors, route `503`s, purge failures, and daily setup-health checks), `OSRM_BASE_URL`, custom `NEXT_PUBLIC_MAP_STREET_TILE_URL` / `_SATELLITE_TILE_URL`.
- **Sign-up is invite-only by default.** The self sign-up form appears only when `NEXT_PUBLIC_ALLOW_PUBLIC_SIGNUP=true` at **build time** ([`lib/signup-policy.ts`](lib/signup-policy.ts)). The UI flag only hides the form; the server-side control is Supabase Authentication → *Allow new users to sign up*. Keep the two in agreement.
- **Fonts are self-hosted** (`next/font/local` + `@fontsource-variable/*` in `app/layout.tsx`), so builds do not need network access to Google Fonts.
- **Scheduled jobs:**
  - Hourly `pg_cron` (where enabled): `purge_expired_sample_records()` deletes 24h `is_sample = true` records and queues `sample-*` photo paths in `sample_photo_cleanup`.
  - Daily Vercel Cron (`GET /api/activities/purge-photos` & `GET /api/cron/setup-health` with `Authorization: Bearer $CRON_SECRET`): purges expired private Storage photos, drains `sample_photo_cleanup`, executes `purge_expired_telemetry_pii(365)` & `purge_expired_route_compute_state()`, and runs the daily setup-health & env audit.

---

## 2. Core Product Surfaces & Recent Architecture

| Route | Key Entry Component(s) | Purpose & Recent Behavior |
| --- | --- | --- |
| `/` | [`Roster.tsx`](components/Roster.tsx), [`useRosterActions.ts`](components/useRosterActions.ts), [`RosterToolbar.tsx`](components/RosterToolbar.tsx), [`RosterGrid.tsx`](components/RosterGrid.tsx) | Monthly shift schedule. **Opens in read-only View Mode by default**; authorized editors click **Edit** / **Propose Changes** to reveal the paint palette (`FD` default station, contrast-checked shift accents). |
| `/activities` | [`ActivitiesMonitor.tsx`](components/ActivitiesMonitor.tsx), [`ActivityDetailPanel.tsx`](components/activities/ActivityDetailPanel.tsx), [`DutyMatrixSection.tsx`](components/activities/DutyMatrixSection.tsx) | Daily Operations Monitor: Today summary strip with real-history SVG [`Sparkline`](components/ui/Sparkline.tsx) trends, 1-line expandable crew strip, compact status/select filter chips, custom [`DatePickerButton`](components/ui/DatePickerButton.tsx), bulk verification + 7s Undo toast (`<= 10m` self-undo in Postgres `052`), keyboard shortcuts (`J`/`K`, `Enter`, `V`, `X`, `Esc`), and SlideOver record drawer with MapLibre [`MiniLocationMap`](components/MiniLocationMap.tsx). Also hosts Routes, Job Orders, Handovers, Pavia Plant, KPIs & Fuel, and Water Loss tabs. |
| `/sites`, `/sites/[site]` | [`SiteDirectoryView.tsx`](components/SiteDirectoryView.tsx), [`SiteDetailView.tsx`](components/SiteDetailView.tsx), [site detail sections](components/site-detail), [water quality chart](components/WaterQualityTrendChart.tsx), [interactive plot](components/WaterQualityPlot.tsx), [`lib/site-detail.ts`](lib/site-detail.ts) | Grouped site directory (**Treatment Plants** at top, **Network A `BAR·PRR·PR2·DHP`** & **Network B `LEG`** split into Facilities vs. Zones, `parent_id` attached assets) and per-site detail hubs combining 90d logs, sparklines, parent-rolled-up consumables stock, PM tasks, photos, and MapLibre `MiniLocationMap`. |
| Global Search (`Ctrl+K`) | [`Nav.tsx`](components/Nav.tsx), [`CommandPalette.tsx`](components/CommandPalette.tsx), [`app/api/search/route.ts`](app/api/search/route.ts) | Quick navigation & search across operators, canonical sites, activities, job orders, and actions; desktop header houses an account menu (`User Menu`) with role pill, dark mode, high-contrast toggle, and sign out. |
| `/field` | [`FieldOfflineShell.tsx`](components/FieldOfflineShell.tsx), [`MobileView.tsx`](components/MobileView.tsx) | Offline-first operator workspace backed by IndexedDB (`lib/offline-queue.ts`). Single Next-Task highlight without repetition, folded top-bar sync status, and field activity logging. |
| `/pm` | [`PmPlanner.tsx`](components/PmPlanner.tsx), [`PmDayInspector.tsx`](components/PmDayInspector.tsx) | Monthly/weekly PM calendar with holiday shading, recurrence builder (`lib/pm-recurrence.ts`), high-contrast out-of-month dates, and day inspector. |
| `/inventory` | [`InventoryManager.tsx`](components/InventoryManager.tsx) | Per-site consumables tables with stock-vs-minimum bars, row action menus, stock transfers (`048`–`050`), and audit ledger. |
| `/reports` | [`AccomplishmentReports.tsx`](components/AccomplishmentReports.tsx), [`BulkAccomplishmentPrintModal.tsx`](components/BulkAccomplishmentPrintModal.tsx) | Daily Accomplishment Reports (`BPEMS-F-002`) workflow, review, and bulk PDF/print export for checked/verified reports. |
| `/incidents` | [`IncidentReportsHub.tsx`](components/incidents/IncidentReportsHub.tsx), [`IncidentReportPrintSheet.tsx`](components/incidents/IncidentReportPrintSheet.tsx) | Incident Reports (`BPHRD-F-0043`) with Draft/Submit/Return/Noted workflow, server-bound Prepared & Noted signatures, optional site & photo evidence annex, and verbatim print/PDF output. |
| `/requests`, `/org-chart`, `/operators`, `/call-sheet`, `/leave`, `/generate` | Supporting domain components under `components/` | Department head change-request approvals (`approve_change_request`), org chart, user/station/location setup (`pm_locations`), standby/escalation sheet, leave summary, and rotation generator. |

---

## 3. Critical Invariants ("Do Not Break")

1. **Native company print forms must stay verbatim:**
   - Do **not** restyle or alter the paper form layouts of [`components/AccomplishmentFormSheet.tsx`](components/AccomplishmentFormSheet.tsx) (`BPEMS-F-002`), [`components/WellPulloutReportSheet.tsx`](components/WellPulloutReportSheet.tsx) (Pump & Motor Pull-out Report), or [`components/incidents/IncidentReportPrintSheet.tsx`](components/incidents/IncidentReportPrintSheet.tsx) (`BPHRD-F-0043` Incident Report Form). They match BPWI's official printed forms.
2. **Database RBAC, triggers & canonical site rules:**
   - Never relax `guard_dept_head_real_log_changes()` (`043` + `052`) or `validate_daily_activity_site()` (`051`).
   - Keep personal saved signatures isolated in owner-only `public.user_signatures` (`059`, never on org-readable `user_profiles`); prepared/verifier/checker stamps are bound server-side to `auth.uid()`'s saved profile signature, and `prepared_signature_data` is immutable after submission (`daily_activities`, `accomplishment_reports`) or creation (`job_orders`).
   - Every new table in `supabase/migrations/` **must** enable RLS (`ENABLE ROW LEVEL SECURITY`) and every `SECURITY DEFINER` function **must** pin `SET search_path = public` (enforced automatically by `lib/__tests__/migrations.test.ts` and `lib/__tests__/sql-integration.test.ts`).
   - A `SECURITY DEFINER` function that signed-in users can call skips RLS, so its own role check is the only protection. Every such function must be registered in `lib/__tests__/sql-integration/12-definer-authorization-audit.ts` as a read-only helper, self-service (`auth.uid()`), or with the exact app roles its body checks. The test fails for an unregistered function and for any role added to or removed from a registered one, so the change gets reviewed.
   - Every code `001`–`NNN` migration file must stay sequential with zero gaps and be written idempotently.
3. **Strict CSP & maps (`lib/csp.ts`, `proxy.ts`):**
   - Never render third-party `<iframe>` maps or inline scripts without the request nonce; CSP restricts `frame-src` / `default-src` to `'self'`.
   - Use [`components/MiniLocationMap.tsx`](components/MiniLocationMap.tsx) or [`components/FreeRouteMap.tsx`](components/FreeRouteMap.tsx) (MapLibre GL with CSP-whitelisted OpenFreeMap tiles / ESRI tiles and graceful WebGL fallback).
4. **Timezone & date formatting (`lib/date.ts`):**
   - All operational dates ("today", shift day, reading date, retention) use **Manila time (`Asia/Manila`, `+08:00`, no DST)** via `manilaToday()` / `formatManila()` / `fmtTimeManila()`.
   - UI short dates standardize on `Sun, 6 Dec` (`formatShortDayDate`) and `Sun, 6 Dec 2026` (`formatPrintDate`).
5. **Default operator login redirect & branding:**
   - Signed-in `operator` accounts land on `/field` unless `?view=roster` or `?m=` is passed.
   - Legacy `'Operations & Plant Schedule'` org titles normalize visually to `'Plant Operations'` via `normalizeAppTitleDisplay()` in [`lib/nav-title.ts`](lib/nav-title.ts).

---

## 4. Local Development & Verification

> **Windows PowerShell 5.1 note:** Invoke npm via `npm.cmd` and chain commands with `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }` instead of `&&`.

```powershell
npm.cmd install
npm.cmd run dev          # Local Next.js dev server

# Full verification suite (all 4 should pass before merging):
npm.cmd run typecheck    # TypeScript (--noEmit)
npm.cmd run lint         # ESLint across app, components, lib, proxy.ts
npm.cmd test             # Node unit tests + full PGlite SQL migration & RLS audit
npm.cmd run test:ui      # Vitest + Testing Library component/UI tests (jsdom)
```

- As of 11 Dec 2026: `typecheck` passed (0 errors), `lint` passed (0 errors, 0 warnings), `npm test` passed (**590 / 590** across **154** suites), `npm audit --omit=dev` found 0 vulnerabilities across production dependencies, and `npm run test:ui` covers **260** tests across **47** files. Re-run these and update this line whenever the counts change.

---

## 5. Known Tech Debt & Recommended Next Steps

0. **Enable staging E2E in CI:** the authenticated workflow tests skip unless a dedicated staging Supabase project is configured. Follow [`docs/STAGING_E2E.md`](docs/STAGING_E2E.md), then set the repository variable `STAGING_E2E_ENABLED=true`; the `e2e-staging` job then runs them on every push to `main` and fails if any is skipped.
1. **Configure production alerting webhook:** set `ALERT_WEBHOOK_URL` in Vercel Project Settings (Slack / Google Chat / generic JSON webhook) so operational alerts from `/api/telemetry/client-error`, `/api/routes/compute` (`503`s), `/api/activities/purge-photos`, and `/api/cron/setup-health` reach the on-call channel.
2. **Inline `style={{ ... }}` consolidation:** ratcheted downward by [`lib/__tests__/inline-style-ratchet.test.ts`](lib/__tests__/inline-style-ratchet.test.ts) (prerequisite for removing `style-src 'unsafe-inline'` in [`lib/csp.ts`](lib/csp.ts)). Migrate shared layout/card styles into [`app/styles/primitives.css`](app/styles/primitives.css) and lower `BASELINE` whenever inline styles are removed.
3. **Data access and component size.** Keep queries in typed library modules such as [the accomplishment API](lib/accomplishment-api.ts). Browser operations in [lib/browser](lib/browser) resolve the client when invoked. Use `browserQuery` for APIs that take a factory and `browserOperation` for APIs that take a client. Components import the bound functions. See [reading ownership and site identity](docs/ARCHITECTURE.md#12-site-identity-and-reading-ownership). The [data-access test](lib/__tests__/data-access-ratchet.test.ts) prohibits browser client imports and inline queries in components. The [file-size test](lib/__tests__/file-size-ratchet.test.ts) caps new files at 500 lines.
4. **Live browser & visual spot-checks:** Periodically verify dark/light contrast, mobile viewport heights (`390×844`), and live MapLibre vector tile rendering in Chromium after CSS edits, as Vitest runs in `jsdom` without WebGL.
