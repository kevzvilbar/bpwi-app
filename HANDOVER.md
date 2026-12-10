# Engineering Handover — BPWI Monitoring (`bpwi-app`)

**Last updated:** 8 December 2026  
**Product:** **Plant Operations** (`BP Waterworks, Inc.`)  
**Stack:** Next.js 16 (App Router, React 19, strict TypeScript), Supabase (PostgreSQL, Auth, Storage, Realtime), MapLibre GL (`maplibre-gl`), Vercel

This document is the day-one operational handover for incoming maintainers. It complements — without duplicating — the setup steps, security architecture, privacy rules, and full SQL catalog:

- **Setup, env vars & local bootstrap:** [`README.md`](README.md)
- **Security model, RLS, triggers & RBAC matrix:** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- **Photo retention & telemetry PII scrub policy:** [`docs/PRIVACY_AND_RETENTION.md`](docs/PRIVACY_AND_RETENTION.md)
- **Full SQL migration index (`001`–`071`):** [`supabase/migrations/README.md`](supabase/migrations/README.md)

---

## 1. Current Release State & Deployment Action Items

- **Latest database migration:** [`supabase/migrations/071_integrity_security_hardening.sql`](supabase/migrations/071_integrity_security_hardening.sql)
  - **Action required before deploying frontend:** Apply migrations through `071` (`071` validates `job_orders.completed_at` against `created_at` and `now()`, blocks self-verification on `daily_activities` for all roles including `admin`, restricts staff `phone_number` reads from `viewer` accounts via `list_staff_phone_numbers()`, enforces valid WGS-84 GPS bounds on `daily_activities`, and adds `setup_health()` probes for `071`; `070` makes a skipped reagent stock deduction visible as a Postgres WARNING and adds setup-health probes for `067`/`068`; `069` enforces strict Chlorine DPD Reagent usage before recording chlorine residual ppm readings across `water_sampling`, `pump_monitoring`, `chlorine_refill`, and `tank_cleaning` pre/post checks, auto-deducts `CHLORINE_REAGENT` stock, and wires DPD reagent costing into Pavia Plant; `068` lets Polymer (Cationic) dosing be logged in grams; it must be applied before the matching frontend so gram logs are not deducted as kg; `067` restores per-operator read scope on `job_orders` — operators no longer read job orders assigned only to others; `066` adds the admin-only `setup_health()` probe behind the **Setup needs attention** banner on `/activities`, which lists unapplied migrations and risky env config; `060` adds washed bag-filter ready stock; `061`–`064` add NWRB quarterly water-extraction reporting, Wakeboard well-only sources, a reading-integrity guard, and multiple permittee profiles; `065` adds `desludging` activity validation with automatic PM completion; full detail in [`supabase/migrations/README.md`](supabase/migrations/README.md). Earlier highlights: `052` enables 10-minute self-undo; `053`–`055` add site hierarchy, Pavia Plant PFD units, non-destructive seeding & genset capacity/immutable transfers; `056` adds backfilled & dual-written `location_id` FKs + `pm_task_locations`, location rename propagation, temporal `genset_assignments` with deferrable swap support via `swap_gensets()`, and event-time `genset_id` / `genset_assigned_at` reconciliation on activities & PM completions; `057` adds Pavia Plant custom meter labels, custom metering points, and the optional Belcy Bldg. 1" Commercial meter before Distribution; `058` adds saved user PNG/WebP digital signatures via `save_my_signature()` and immutable prepared/checker signature snapshots across Accomplishment Reports, Activity Logs, and Job Reports; `059` moves saved signatures into the owner-only `user_signatures` table, drops them from org-readable `user_profiles`, and binds prepared/verifier/checker stamps server-side to `auth.uid()`) via `supabase db push` or the Supabase SQL Editor.
- **Environment variables (Vercel / `.env.local`):** See [`.env.example`](.env.example) and [`README.md`](README.md) for the full table. In production, verify:
  - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
  - `SUPABASE_SECRET_KEY` (required for `/api/routes/compute` shared cache/rate-limit RPCs and `/api/activities/purge-photos`)
  - `CRON_SECRET` (guards daily scheduled photo & telemetry PII purges)
  - Optional: `OSRM_BASE_URL` (self-hosted OSRM router; otherwise Haversine legs are used unless `ALLOW_PUBLIC_OSRM_FALLBACK=true`), custom `NEXT_PUBLIC_MAP_STREET_TILE_URL` / `_SATELLITE_TILE_URL`.
- **Sign-up is invite-only by default.** The self sign-up form appears only when `NEXT_PUBLIC_ALLOW_PUBLIC_SIGNUP=true` at **build time** ([`lib/signup-policy.ts`](lib/signup-policy.ts)). The UI flag only hides the form; the server-side control is Supabase Authentication → *Allow new users to sign up*. Keep the two in agreement.
- **Fonts are self-hosted** (`next/font/local` + `@fontsource-variable/*` in `app/layout.tsx`), so builds do not need network access to Google Fonts.
- **Scheduled jobs:**
  - Hourly `pg_cron` (where enabled): `purge_expired_sample_records()` deletes 24h `is_sample = true` records and queues `sample-*` photo paths in `sample_photo_cleanup`.
  - Daily Vercel Cron (`GET /api/activities/purge-photos` with `Authorization: Bearer $CRON_SECRET`): deletes expired private Storage photos, drains `sample_photo_cleanup`, and executes `purge_expired_telemetry_pii(365)` & `purge_expired_route_compute_state()`.

---

## 2. Core Product Surfaces & Recent Architecture

| Route | Key Entry Component(s) | Purpose & Recent Behavior |
| --- | --- | --- |
| `/` | [`Roster.tsx`](components/Roster.tsx), [`useRosterActions.ts`](components/useRosterActions.ts), [`RosterToolbar.tsx`](components/RosterToolbar.tsx), [`RosterGrid.tsx`](components/RosterGrid.tsx) | Monthly shift schedule. **Opens in read-only View Mode by default**; authorized editors click **Edit** / **Propose Changes** to reveal the paint palette (`FD` default station, contrast-checked shift accents). |
| `/activities` | [`ActivitiesMonitor.tsx`](components/ActivitiesMonitor.tsx), [`ActivityDetailPanel.tsx`](components/activities/ActivityDetailPanel.tsx), [`DutyMatrixSection.tsx`](components/activities/DutyMatrixSection.tsx) | Daily Operations Monitor: Today summary strip with real-history SVG [`Sparkline`](components/ui/Sparkline.tsx) trends, 1-line expandable crew strip, compact status/select filter chips, custom [`DatePickerButton`](components/ui/DatePickerButton.tsx), bulk verification + 7s Undo toast (`<= 10m` self-undo in Postgres `052`), keyboard shortcuts (`J`/`K`, `Enter`, `V`, `X`, `Esc`), and SlideOver record drawer with MapLibre [`MiniLocationMap`](components/MiniLocationMap.tsx). Also hosts Routes, Job Orders, Handovers, Pavia Plant, KPIs & Fuel, and Water Loss tabs. |
| `/sites`, `/sites/[site]` | [`SiteDirectoryView.tsx`](components/SiteDirectoryView.tsx), [`SiteDetailView.tsx`](components/SiteDetailView.tsx), [`lib/site-detail.ts`](lib/site-detail.ts) | Grouped site directory (**Treatment Plants** at top, **Network A `BAR·PRR·PR2·DHP`** & **Network B `LEG`** split into Facilities vs. Zones, `parent_id` attached assets) and per-site detail hubs combining 90d logs, sparklines, parent-rolled-up consumables stock, PM tasks, photos, and MapLibre `MiniLocationMap`. |
| Global Search (`Ctrl+K`) | [`Nav.tsx`](components/Nav.tsx), [`CommandPalette.tsx`](components/CommandPalette.tsx), [`app/api/search/route.ts`](app/api/search/route.ts) | Quick navigation & search across operators, canonical sites, activities, job orders, and actions; desktop header houses an account menu (`User Menu`) with role pill, dark mode, high-contrast toggle, and sign out. |
| `/field` | [`FieldOfflineShell.tsx`](components/FieldOfflineShell.tsx), [`MobileView.tsx`](components/MobileView.tsx) | Offline-first operator workspace backed by IndexedDB (`lib/offline-queue.ts`). Single Next-Task highlight without repetition, folded top-bar sync status, and field activity logging. |
| `/pm` | [`PmPlanner.tsx`](components/PmPlanner.tsx), [`PmDayInspector.tsx`](components/PmDayInspector.tsx) | Monthly/weekly PM calendar with holiday shading, recurrence builder (`lib/pm-recurrence.ts`), high-contrast out-of-month dates, and day inspector. |
| `/inventory` | [`InventoryManager.tsx`](components/InventoryManager.tsx) | Per-site consumables tables with stock-vs-minimum bars, row action menus, stock transfers (`048`–`050`), and audit ledger. |
| `/reports` | [`AccomplishmentReports.tsx`](components/AccomplishmentReports.tsx), [`BulkAccomplishmentPrintModal.tsx`](components/BulkAccomplishmentPrintModal.tsx) | Daily Accomplishment Reports (`BPEMS-F-002`) workflow, review, and bulk PDF/print export for checked/verified reports. |
| `/requests`, `/org-chart`, `/operators`, `/call-sheet`, `/leave`, `/generate` | Supporting domain components under `components/` | Department head change-request approvals (`approve_change_request`), org chart, user/station/location setup (`pm_locations`), standby/escalation sheet, leave summary, and rotation generator. |

---

## 3. Critical Invariants ("Do Not Break")

1. **Native company print forms must stay verbatim:**
   - Do **not** restyle or alter the paper form layouts of [`components/AccomplishmentFormSheet.tsx`](components/AccomplishmentFormSheet.tsx) (`BPEMS-F-002`) or [`components/WellPulloutReportSheet.tsx`](components/WellPulloutReportSheet.tsx) (Pump & Motor Pull-out Report). They match BPWI's official printed forms.
2. **Database RBAC, triggers & canonical site rules:**
   - Never relax `guard_dept_head_real_log_changes()` (`043` + `052`) or `validate_daily_activity_site()` (`051`).
   - Keep personal saved signatures isolated in owner-only `public.user_signatures` (`059`, never on org-readable `user_profiles`); prepared/verifier/checker stamps are bound server-side to `auth.uid()`'s saved profile signature, and `prepared_signature_data` is immutable after submission (`daily_activities`, `accomplishment_reports`) or creation (`job_orders`).
   - Every new table in `supabase/migrations/` **must** enable RLS (`ENABLE ROW LEVEL SECURITY`) and every `SECURITY DEFINER` function **must** pin `SET search_path = public` (enforced automatically by `lib/__tests__/migrations.test.ts` and `lib/__tests__/sql-integration.test.ts`).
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

- As of 8 Dec 2026 (re-verified from a clean `npm ci`): `typecheck` passed (0 errors), `lint` passed (0 errors, 9 pre-existing warnings), `npm test` passed (**490 / 490** across **135** suites), `npm audit --omit=dev` found 0 vulnerabilities, and `npx vitest run` (`test:ui`) covers **172** tests across **35** files. Re-run these and update this line whenever the counts change.

---

## 5. Known Tech Debt & Recommended Next Steps

0. **Enable staging E2E in CI:** the authenticated workflow tests skip unless a dedicated staging Supabase project is configured. Follow [`docs/STAGING_E2E.md`](docs/STAGING_E2E.md), then set the repository variable `STAGING_E2E_ENABLED=true`; the `e2e-staging` job then runs them on every push to `main` and fails if any is skipped.

1. **Inline `style={{ ... }}` consolidation:** ~2,650 inline style props remain across `app/` and `components/` (a ratchet test, [`lib/__tests__/inline-style-ratchet.test.ts`](lib/__tests__/inline-style-ratchet.test.ts), now fails if the count grows and asks you to lower its baseline when it shrinks). Besides tidiness this is what forces `style-src 'unsafe-inline'` in [`lib/csp.ts`](lib/csp.ts); retiring inline styles is the prerequisite for a stricter CSP. Migrate shared layout/card styles into [`app/styles/primitives.css`](app/styles/primitives.css), [`app/styles/shell-and-ui.css`](app/styles/shell-and-ui.css), and [`app/styles/roster-and-responsive.css`](app/styles/roster-and-responsive.css), and track the count in each PR.
2. **Remaining native `<input type="date">` controls:** `ActivitiesMonitor.tsx` uses the unified [`DatePickerButton`](components/ui/DatePickerButton.tsx), while secondary dialogs/tabs (e.g., [`ActivitiesWaterLossTab.tsx`](components/ActivitiesWaterLossTab.tsx), [`PaviaPlantHeaderBar.tsx`](components/pavia/PaviaPlantHeaderBar.tsx), [`AccomplishmentReports.tsx`](components/AccomplishmentReports.tsx), [`InventoryModals.tsx`](components/InventoryModals.tsx)) still use browser-locale native date inputs (`MM/DD/YYYY` in `en-US` browsers). Swapping those to `DatePickerButton` would complete 100% visual date consistency.
3. **Live browser & visual spot-checks:** Periodically verify dark/light contrast, mobile viewport heights (`390×844`), and live MapLibre vector tile rendering in Chromium after CSS edits, as Vitest runs in `jsdom` without WebGL.
4. **ESLint warnings cleanup:** Clear the 9 pre-existing warnings (`@next/next/no-location-assign-relative-destination` on full-reload sign-out/login redirects and `@next/next/no-img-element` on activity evidence photos).
5. **Data-access layer (started):** components call `supabaseBrowser().from(...)` directly in ~170 places (plus `select('*')` in ~15). The duplicated verify/flag/undo write with its signature-schema fallback now lives in [`lib/activity-verification-api.ts`](lib/activity-verification-api.ts) with unit tests and is the pattern to follow: pull one query/mutation at a time out of the large components (`ActivitiesMonitor`, `useActivityLoggerForm`, `Nav`) into typed functions under `lib/`, covered by fake-client tests, before adding any query-cache library.
6. **Error monitoring:** client errors only reach `/api/telemetry/client-error` as structured logs. Add aggregation/alerting (for example a Vercel log drain or an error tracker) so silent offline-sync failures in the field are noticed.
