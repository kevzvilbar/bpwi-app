# BPWI Monitoring — System & Security Architecture

## 1. System Overview

`bpwi-app` is the internal shift scheduling, field activity monitoring, preventive maintenance (PM), job-order dispatch, and accomplishment reporting platform for **BP Waterworks, Inc.** Built on **Next.js 16 App Router** (React 19, strict TypeScript), **Supabase** (PostgreSQL + Auth + Storage + Realtime), and **Vercel**:

- **Server-Rendered Data-Loader Pages (`page.tsx` RSC):**
  - `/` (Monthly Roster — defaults signed-in `operator` accounts to `/field` unless `?view=roster` or `?m=` is requested), `/activities` (Daily Activity Monitor, Job Orders, Shift Handovers, Employee KPIs & Fuel, Footprints & Routes), `/pm` (PM Planner), `/leave` (Leave Summary), `/call-sheet` (Call Sheet & Escalation), `/field` (Offline-First Field Tasks & Logger), `/generate` (Shift Cycle Generator), `/operators` (Operators & Setup, admin-only), `/org-chart` (Organizational Chart), `/reports` (Daily Accomplishment Reports / `BPEMS-F-002`), and `/requests` (Department Head Change Request Review Queue).
- **Client Entry & Error Boundary:**
  - `/login` (`app/login/page.tsx`, `'use client'`) for sign-in, pending-approval sign-up, and password recovery.
  - `app/error.tsx` (`'use client'`) global App Router error boundary.
- **Server API Route Handlers (`app/api/`):**
  - `GET /api/activities/photo` — Authenticated Storage proxy for private `activity-media` objects.
  - `GET` & `POST /api/activities/purge-photos` — Scheduled (`CRON_SECRET`) and manual supervisor purge for >30-day activity photos, queued 24h sample photos, and expired route-compute cache/rate state.
  - `GET /api/cron/setup-health` — Scheduled (`CRON_SECRET`) daily schema & environment readiness probe calling `setup_health()` and dispatching an operational alert when unapplied migrations or risky production flags are detected.
  - `POST /api/csp-report` — Browser Content Security Policy violation intake (Zod-validated).
  - `POST /api/telemetry/client-error` — Structured client & offline-sync failure intake (Zod-validated) with webhook alerting via `ALERT_WEBHOOK_URL`.
  - `POST /api/import` — Admin-only idempotent legacy JSON backup importer (10 MB limit, Zod-validated via `validateImportPayload`).
  - `GET /api/pm/export` — PM schedule CSV export.
  - `GET /api/reports/leave-export` — Leave summary CSV export.
  - `POST /api/routes/compute` — OSRM / Haversine route calculation (Zod-validated) backed by Postgres shared cache and per-user rate limits (`028`/`029`).
- **Offline Sync & Visibility-Aware Realtime:**
  - Field work queued offline stores in browser IndexedDB (`bpwi-field-sync-db` in `lib/offline-storage.ts` & `lib/offline-queue.ts`): `pending_activities`, `pending_reports`, `pending_mutations` (PM task status/reopens, shift handovers, and job-order status updates), `activity_drafts`, binary `photo_blobs`, and per-user `reference_snapshots`. Flushes coordinate across tabs via `navigator.locks` (`bpwi-outbox-flush`), apply exponential backoff with a max-attempt pause cap (never deleting operator work), and request persistent storage (`navigator.storage.persist()`).
  - Client islands (`ActivitiesMonitor`, `EditAccessBanner`, `MobileView`, `NotificationBell`) subscribe to Supabase Realtime channels with `visibilitychange`-aware pause/refresh behavior, including live `edit_grants` window notifications (`036`).

### 1.1 Single-Tenant Tenancy Model

`bpwi-app` is intentionally deployed as a **single-tenant** application for **BP Waterworks, Inc.** (`one organization per Supabase deployment`).

- Every domain table carries an `organization_id` column and enforces `organization_id = current_org()` in Postgres RLS as defense-in-depth and clean schema hygiene, not as a multi-tenant SaaS boundary.
- `handle_new_user()` (migration `032`) attaches self sign-ups to the deployment's only organization and never creates one. If a second `organizations` row exists, self sign-up fails with "Multiple organizations exist" until the extra row is removed (invites that carry an `organization_id` still work).
- If a separate company or subsidiary is ever onboarded, provision a **separate Supabase project and Vercel deployment** rather than sharing a single database instance.

---

### 1.2 Site identity and reading ownership

Sites & Wells owns `pm_locations`. Use `location_id` to identify the site within the organization. The display name in `daily_activities.site_or_well` can change. On insert, migration 100 resolves a supplied ID to the current name and rejects an unavailable site, including during offline replay. Older text-only records still exist. PM tasks can cover several sites through `pm_task_locations`. Preserve the selected task link when logging from a task. For standalone logs, use the matching rules in `lib/pm-activity-match.ts` and require confirmation for date changes.

| Operator screen | Authoritative record | How other screens use it |
| --- | --- | --- |
| Pumphouse Monitoring | `daily_activities.details` holds equipment observations such as gauge and filter pressures, fill time and VFD settings. | The optional official meter field uses the same register as Meter Reading. Spot checks stay on the activity and do not count toward daily production. |
| Meter Reading or Pumphouse Monitoring at a configured well | `well_meters` links the site to an NWRB source. `well_daily_readings` allows one official reading per source and date, linked to its activity. | The well register shows daily history. NWRB derives eligible monthly values from verified readings. |
| Meter Reading at a network point | Sites & Wells → Meters manages `network_meters` by `location_id`. Each point has its own ID, serial, multiplier and target time. `meter_days` stores one official value per organization, meter and date. | Several meters can share a site. Wakeboard distribution and the Network A connection are separate points. |
| Pavia Plant → Daily Reading or Meter Reading | `pavia_plant_daily_readings` owns the plant form. Its meter values share `meter_days` with the activity logger. | A matching submitted or verified activity can link to the plant day. A conflicting value is rejected. Review the linked form before changing an official reading. Pavia's NWRB sync derives months from the plant form. |
| Pressure Monitoring | One `daily_activities` log per observation. Migration 097 stamps the selected point ID, area and minimum PSI from `pm_locations` alongside `pressurePsi`. The point is identified by the log's `location_id`: migration 100 rewrites the site name from that ID on insert, so an offline device with an old name still stamps the right point. Migration 101 keeps the minimum PSI pinned at submission and marks far-end points (`pressure_far_end`). | The pressure monitor and weekly/monthly area reports use these point observations. Equipment gauges do not substitute for network pressure. |

The `meter_registry` view combines `well:<source_id>`, `point:<network_meter_id>` and `pavia:<meter_key>`. Read shared history through `meter_history`. Migrations 098 and 099 enforce uniqueness on the server, including competing offline submissions. On a duplicate, reload the existing record before correcting it. Never add plant and activity copies together.

For a continuous water register, volume in m³ is **(current register − previous register) × multiplier**. A single value is cumulative. Migration 098 uses verified previous and current month-end readings for `well_auto`. Missing intermediate days are reflected in the coverage count. An unverified row, reset, decrease, replacement, serial change or multiplier change prevents automatic calculation. Locked periods and manually owned months are protected.

### 1.3 Browser data access

Components call typed application operations. For APIs with an injectable client, `lib/browser/` binds the signed-in client or its factory at call time. The corresponding `lib/*-api.ts` modules own queries and mutations. Keep browser client imports, table queries, RPCs and channel creation out of components. The data-access ratchet enforces this boundary. Authorization remains in Postgres policies and guarded operations.

## 2. Defense-in-Depth Security Architecture

1. **Proxy & Session Boundaries (`proxy.ts`, `lib/middleware-rules.ts`):**
   - Generates a per-request cryptographic nonce (`generateCspNonce`) and sets strict `Content-Security-Policy` headers via `buildCspHeader` (`lib/csp.ts`: `script-src 'self' 'nonce-...' 'strict-dynamic'`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `report-uri /api/csp-report`).
   - Cookie-only `getSession()` in the request proxy gates unauthenticated page redirects; every RSC page and API route re-validates the session via `supabaseServer()` `auth.getUser()`.
2. **Postgres Row Level Security (RLS):**
   - Every table in `supabase/migrations/` enables `ROW LEVEL SECURITY` (enforced by `lib/__tests__/migrations.test.ts`), scoped by `organization_id = current_org()` and `current_role_name()`.
   - Storage bucket `activity-media` is private and org-prefixed (`<org_id>/<user_id>/...`), with role- and ownership-scoped delete protection (`activity_media_is_protected()` in `037`).
3. **JSONB Column-Diff & Integrity `BEFORE` Triggers:**
   - `guard_dept_head_real_log_changes()` (`035`, `042`, `043`): Fires `BEFORE INSERT OR UPDATE OR DELETE` on `daily_activities`, `job_orders`, `shift_handovers`, and `accomplishment_reports` so `manager` (department head) and `scheduler` users cannot create, edit, or delete real log records — allowing only narrow supervision updates (`status`/`verified_*`/`review_note`/`photo_hold*` on `daily_activities` for `manager`/`scheduler`; `status`/`checked_*`/`head_remarks` on `accomplishment_reports` for `manager`) while letting `manager` keep `is_sample = true` CRUD.
   - `enforce_sample_log_lifecycle()` (`034`, `037`), `touch_daily_activities_updated_at()` (`010`, `037`, `042`, `043`), and `guard_accomplishment_report_integrity()` (`037`) enforce immutable sample flags/expiry, `sample-*` photo isolation, `logged_by = auth.uid()` attribution, immutable `created_at`/`received_at` and non-admin `activity_date`, verified/checked immutability, and anti-self-review guards.
4. **`SECURITY DEFINER` RPCs & `service_role` Isolation:**
   - Privileged multi-table mutations and maintenance jobs run inside `SECURITY DEFINER SET search_path = public` functions (e.g., `approve_change_request` with row locking, `restructure_org_positions` / `assign_user_to_position` (`072`), `bootstrap_initial_org_admin`, `purge_expired_sample_records()`, `purge_expired_telemetry_pii(int)`, and route cache/rate-limit RPCs restricted to `service_role`). Every non-trigger `SECURITY DEFINER` function explicitly revokes `PUBLIC`/`anon` execute (enforced by migration & PGlite `pg_proc` tests).

---

## 3. RBAC Role Matrix (`lib/permissions.ts`)

All UI and helper checks derive from `computePermissions(ctx)` in `lib/permissions.ts`, backed by Postgres RLS:

| Capability | `admin` | `scheduler` | `manager` (Propose Mode) | `manager` (Active Edit Window) | `operator` | `viewer` | `is_active = false` (Pending) |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `canEditSchedule` | Yes | Yes | No (`canProposeRequests`) | Yes | No | No | No |
| `canGenerateSchedule` | Yes | Yes | No | No | No | No | No |
| `canProposeRequests` | No | No | Yes | No | No | No | No |
| `canApproveRequests` | Yes | Flag (`can_approve`) | Flag (`can_approve`) | Flag (`can_approve`) | Flag (`can_approve`) | Flag (`can_approve`) | No |
| `canClosePm` | Yes | Yes | No | Yes | Yes | No | No |
| `canLogActivity` (real logs) | Yes | No | No | No | Yes | No | No |
| `canLogSampleActivity` (24h) | Yes | No | Yes | Yes | No | No | No |
| `canVerifyActivity` | Yes | Yes | Yes | Yes | No | No | No |
| `canViewOrgChart` | Yes | Yes | Yes | Yes | No | No | No |
| `canEditOrgChart` | Yes | No | Yes | Yes | No | No | No |
| `canRestructureOrgChart` | Yes | No | No | No | No | No | No |
| `canExportPmCsv` | Yes | No | Yes | Yes | No | No | No |
| `canExportLeaveCsv` | Yes | Yes | Yes | Yes | No | No | No |
| `canAccessSetup` | Yes | No | No | No | No | No | No |

> **Fail-Closed Provisioning (`019`, `030`–`032`):** New self sign-ups default to `role = 'viewer'` and `is_active = false`, yielding `false` for every permission above until an `admin` verifies and activates the account. Sign-ups never auto-create organizations or auto-promote to `admin`.

---

## 4. Operations & Disaster Recovery Runbook

### 4.1 Database Backups & Restore
- **Hosted recovery coverage.** Check the actual Supabase project for the newest completed backup, retention window and available point-in-time recovery options. Record the latest recoverable time and compare it with the team's acceptable data loss. Track separately how to recover the files referenced by photo and signature records.
- **Automated local drill.** Run `node --test lib/__tests__/sql-integration.test.ts`. After migration replay, the suite archives the populated PGlite database in memory and restores it into a fresh instance. It compares every test row in operators, user profiles and daily activities, runs the application schema probes and commits an isolated test write. This drill covers synthetic Postgres data only.
  Activity dates in these scenarios must come from `recentDate()` in `lib/__tests__/sql-integration/context.ts`, never a literal date: the database accepts only the last 14 days, so a fixed date turns the suite red when it ages out. `sql-integration-relative-dates.test.ts` fails if one is added.
- **Hosted drill.** Restore an approved backup to an isolated recovery project with outbound notifications and production integrations disabled. Record the source backup time, start and completion times, operator and recovery target. Verify the restored schema through the admin setup check, compare representative operator, activity and schedule records with the backup inventory, and open a recovered attachment. Confirm a disposable edit persists only in the recovery project. Record missing records or files and time to usable service before declaring the drill successful. Keep production traffic on its existing project during the drill.
- **Idempotent JSON Import (`POST /api/import`):** Admins with an active session cookie can import or replay JSON backups (`operators`, `shift_types`, `area_codes`, `schedule_assignments`, `standby_assignments`, `pm_tasks`). Payloads are capped at 10 MB and validated via `validateImportPayload`.

### 4.2 Scheduled Maintenance & Retention Jobs

The daily setup check reports `alertDelivered` as `null` when no notification was needed, `true` when the webhook accepted the request, or `false` when delivery did not succeed. An unset webhook produces a production warning. A configured webhook that fails during an alert makes the scheduled check return HTTP 500, even for a warning. Inspect server logs for `alert_delivery_failed` and the HTTP status or transport error. Monitor cron failures independently of that webhook.

For a delivery drill, use an isolated staging deployment with a designated test receiver. Trigger a known setup warning, confirm the event arrives at the intended destination, then remove the warning and confirm a clean check. A clean check alone does not exercise delivery. Keep webhook URLs and authorization headers out of incident notes.
| Job | Trigger / Schedule | Mechanism | Purpose |
| --- | --- | --- | --- |
| Hourly Sample Purge | `pg_cron` `bpwi-purge-expired-samples` (`15 * * * *`) | `public.purge_expired_sample_records()` (`035`, `037`) | Deletes expired 24h `is_sample` rows across 4 log tables; queues Storage paths in `sample_photo_cleanup`. Monitored by `sample_cleanup_health()`. |
| Daily Photo, Cache & PII Purge | Vercel Cron (`vercel.json`: `0 18 * * *`) or manual `POST` | `GET /api/activities/purge-photos` (`Authorization: Bearer $CRON_SECRET`) | Calls `purge_expired_route_compute_state()`, `purge_expired_sample_records()`, drains `sample_photo_cleanup`, deletes >30d/>180d/≤365d `activity-media` objects, and runs `purge_expired_telemetry_pii(365)` to scrub expired GPS/signatures/witness & customer names (`038`, `042`). |
| Daily Setup Health Check | Vercel Cron (`vercel.json`: `0 0 * * *`) | `GET /api/cron/setup-health` (`Authorization: Bearer $CRON_SECRET`) | Calls `setup_health()` as `service_role`, verifies production env flags, and posts a webhook alert via `ALERT_WEBHOOK_URL` if any migration or env check fails. |
| Telemetry PII Retention (Manual Override) | On-demand SQL maintenance | `SELECT * FROM public.purge_expired_telemetry_pii(365);` (`038`, `042`, `service_role`) | Manual `service_role` invocation of the same 365-day (min 30-day) telemetry & customer PII scrub while retaining `job_orders.account_number` for billing audit. |

### 4.3 Production Environment Variables (`.env.example`)
- **Required:**
  - `NEXT_PUBLIC_SUPABASE_URL` — Supabase project URL.
  - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — Supabase anon/publishable key.
  - `SUPABASE_SECRET_KEY` — Server-only `service_role` secret key (required for `/api/import`, `/api/activities/purge-photos`, `/api/cron/setup-health`, and shared route cache/rate-limit RPCs).
  - `CRON_SECRET` — Bearer secret authenticating Vercel Cron requests to `GET /api/activities/purge-photos` and `GET /api/cron/setup-health`.
- **Optional (Alerting, Auth, CSP & Maps):**
  - `ALERT_WEBHOOK_URL` — Server-only webhook URL (Slack, Google Chat, Discord, or generic JSON webhook) receiving operational alerts on offline-sync failures, `/api/routes/compute` `503`s, purge cron failures, and daily setup-health regressions.
  - `NEXT_PUBLIC_VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` / `PUSH_WEBHOOK_SECRET` — Web Push (alerts while the app is closed). Generate keys with `npx web-push generate-vapid-keys`. Push stays off (the bell shows no toggle) until the public key is set. See section 4.4.
  - `NEXT_PUBLIC_ALLOW_PUBLIC_SIGNUP` — Invite-only unless set to `true` (`false` by default; `organizations.allowed_signup_domains` also restricts domains). The UI flag only hides the form: disable Supabase **Allow new users to sign up** to enforce it server-side.
  - `CSP_REPORT_ONLY` — Set `false` in production (`true` emits `Content-Security-Policy-Report-Only` for diagnostics).
  - `OSRM_BASE_URL` / `ALLOW_PUBLIC_OSRM_FALLBACK` — Optional self-hosted OSRM URL. When `OSRM_BASE_URL` is unset, public demo OSRM servers are **not** used by default: `/api/routes/compute` returns straight-line Haversine legs unless `ALLOW_PUBLIC_OSRM_FALLBACK=true` is set explicitly (see `resolveRoutingPolicy()` in `lib/route-compute-guard.ts`).
  - `NEXT_PUBLIC_MAP_STREET_TILE_URL`, `NEXT_PUBLIC_MAP_STREET_ATTRIBUTION`, `NEXT_PUBLIC_MAP_SATELLITE_TILE_URL`, `NEXT_PUBLIC_MAP_SATELLITE_ATTRIBUTION` — Custom XYZ tile templates (`{z}/{x}/{y}`) and attributions.

### 4.4 Web Push (alerts while the app is closed)
Works on the free Vercel and Supabase plans and does not need `ALERT_WEBHOOK_URL`.
1. Apply migration `102_push_subscriptions.sql`.
2. Generate VAPID keys (`npx web-push generate-vapid-keys`) and set `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`mailto:…`) and a long random `PUSH_WEBHOOK_SECRET` in Vercel, then redeploy.
3. In Supabase → Database → Webhooks, create a webhook on table `public.notifications`, event **Insert**, type HTTP Request, `POST https://<your-domain>/api/push/notify`, header `Authorization: Bearer <PUSH_WEBHOOK_SECRET>`.
4. Each user opens the bell → **Turn on** once per device. On iPhone the app must first be added to the Home Screen.

Every row inserted into `notifications` (flag/return of logs, approvals, post-shift reminders, and so on) is then also pushed to that user's devices. Dead devices (404/410, or 5 straight failures) are removed automatically. Vercel Hobby crons run at most once a day, so time-based reminders still follow the cron schedule; event-based alerts are immediate.
