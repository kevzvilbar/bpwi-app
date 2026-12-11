# BPWI App: Action Items

**Repo:** `kevzvilbar/bpwi-app` @ `33dc77e`
**Reviewed:** 11 Dec 2026
**Scope:** static review plus `npm ci`, typecheck, lint, `npm test` and `npm audit`

**Baseline (all verified in this review):**
- Typecheck: clean.
- Lint: 0 errors, 9 warnings.
- `npm test`: 566/566 pass.
- `npm audit --omit=dev`: 0 vulnerabilities.

**Not verified:**
- Production build, Vitest UI suite and Playwright E2E were not run.
- Git history was not examined (shallow clone).
- RLS policies were spot-checked, not audited line by line across all 72 migrations.
- SQL findings below come from regex scans of the migration files, not from a live database. Confirm them against the catalog (see A5).

**Priority key:** P0 = fix soon (data integrity / silent data loss), P1 = next sprint, P2 = planned debt, P3 = housekeeping.

---

## Summary table

| ID | Pri | Item | Effort |
|----|-----|------|--------|
| A1 | P0 | Multi-step org-chart writes done from the browser with unchecked errors | S–M |
| A2 | P0 | Offline queue: no storage persistence, no cross-tab lock, no retry cap | M |
| A3 | P1 | Turn on staging E2E in CI | S |
| A4 | P1 | Error aggregation and alerting for field/offline failures | S |
| A5 | P1 | Explicit `REVOKE EXECUTE` on callable `SECURITY DEFINER` functions | S |
| A6 | P1 | Finish the data-access layer (browser DB calls and `select('*')`) | L (incremental) |
| A7 | P2 | Split god components and add tests for untested ones | L (incremental) |
| A8 | P2 | Retire inline styles and tighten CSP `style-src` | L (incremental) |
| A9 | P2 | Decide single-tenant vs multi-tenant and make code and docs agree | S |
| A10 | P2 | Replace hand-rolled payload validation with a schema library | M |
| A11 | P3 | Repo hygiene (lockfiles, tracked generated file, docs, lint, dates) | S |

---

## A1 (P0): Multi-step org-chart writes from the browser with unchecked errors

**Evidence**
- `components/OrgChart.tsx` ~L238–262 (the "absorb / restructure" flow) runs several sequential client-side writes.
  - Only the first update checks `error`.
  - These three do not: the `operators.department_head_id` update (~L249), the `secondary_parent_id` loop (~L254) and the `is_active: false` archive step (~L258).
  - The success banner ("Restructured N position(s)…") shows regardless of whether those writes succeeded.
- `components/Setup.tsx` ~L79 (`assignUserToOrgPosition`) vacates the user's old position without checking the result, then assigns the new one. A failure between the two leaves the user holding no position, or two.
- There is no transaction. A network drop or RLS denial midway leaves the org chart half-restructured with a success message on screen.

**Action**
1. Move each flow into a single `SECURITY DEFINER` RPC (for example `restructure_org_positions(source, target, archive_source)` and `assign_user_to_position(user, position)`).
   - Pin `search_path = public`.
   - Scope by `current_org()`.
   - Check admin or head permission inside the function.
2. Call the RPC from the component and surface its single error.
3. As a stopgap, check every `await sb.from(...).update(...)` result and stop on the first error.

**Done when**
- No `await sb.from(...).update/insert/delete` in these two files lacks an error check, or they are replaced by RPCs.
- There is a PGlite test (the repo already has the pattern) proving that a mid-flow failure leaves the chart unchanged.

---

## A2 (P0): Offline queue durability gaps

The offline design is otherwise strong (client UUIDs, `23505` idempotency, `expected_updated_at` conflict checks, per-user snapshots). These gaps matter because the queue holds work that exists nowhere else.

**Evidence (grep across `lib/` and `components/`)**
- No `navigator.storage.persist()` or `storage.estimate()` call. Browsers, especially mobile Safari and low-storage Android, may evict IndexedDB under pressure. That would silently destroy queued logs and photo blobs.
- No `navigator.locks` or `BroadcastChannel`. Two tabs, or the PWA plus a browser tab, can run the outbox flush at the same time. UUID idempotency protects row inserts. It does not protect duplicate photo uploads or the `attempts` and `lastError` bookkeeping.
- `attempts` is incremented in `offline-queue.ts` (~L228, 380, 518) but never read to cap retries, back off or dead-letter. A poison item is retried on every flush trigger, indefinitely.

**Action**
1. Call `navigator.storage.persist()` after first successful login or first queued item. Show a warning in the sync status if it returns `false`.
2. Wrap the flush in `navigator.locks.request('bpwi-outbox-flush', { ifAvailable: true }, ...)`, with a fallback for browsers without Web Locks.
3. Use `attempts` for exponential backoff using `lastAttemptAt`. After N failures (for example 8), mark the item "needs attention" in the UI and stop auto-retrying. Never delete it automatically.
4. Show queue size and oldest-item age prominently in the field UI, so an operator knows before leaving signal.

**Done when**
- Unit tests cover backoff and the retry cap using the existing `offline-sync.test.ts` fake-client pattern.
- A Playwright test, or a manual script, opens two tabs offline, goes online, and produces one row and one photo per queued item.

---

## A3 (P1): Enable staging E2E in CI

**Evidence:** `.github/workflows/ci.yml` runs the authenticated offline-sync and proposal/approval tests only if the repo variable `STAGING_E2E_ENABLED=true`. Otherwise CI prints a warning and passes. `HANDOVER.md` calls these the highest-risk flows.

**Action**
1. Follow `docs/STAGING_E2E.md`: dedicated staging Supabase project, GitHub secrets and the `E2E_STAGING_PROJECT_REF` guard.
2. Set `STAGING_E2E_ENABLED=true`.
3. Once it is green on `main`, make the `e2e-staging` job a required status check.
4. Delete the "disabled notice" job.

**Done when:** a PR that breaks proposal approval or offline sync fails CI.

---

## A4 (P1): Error aggregation and alerting

**Evidence:** client errors reach only `/api/telemetry/client-error`, which writes a JSON line with `console.error`. There are also 17 `console.*` calls in production code. Nothing aggregates or alerts.

**Action**
- Add a Vercel log drain or an error tracker (for example Sentry).
- Alert on:
  - `client_telemetry` events of kind offline-sync failure.
  - Repeated `/api/routes/compute` 503s.
  - Failures of the daily `/api/activities/purge-photos` cron (it returns HTTP 500 on RPC error, so alert on that).
- Review `setup_health()` output (`/api/admin/setup-health`) on a schedule, not only when an admin opens `/activities`.

**Done when:** a forced sync failure in staging produces an alert within minutes.

---

## A5 (P1): Explicit `REVOKE EXECUTE` on callable `SECURITY DEFINER` functions

**Evidence (regex scan of `supabase/migrations/*.sql`)**
- About 89 `SECURITY DEFINER` functions were found.
- About 37 have an explicit `REVOKE ... FROM PUBLIC/anon`. About 52 do not.
- Most of the 52 are trigger functions, which PostgREST cannot call as RPC. A few are normal callable functions:
  - `submit_change_request`
  - `has_edit_grant`
  - `is_approver`
  - `current_org`
  - `current_role_name`
  - `current_operator_id`
  - `parse_positive_consumable_qty`
- I read `submit_change_request`. For an anonymous caller `current_org()` is null, so it fails with "not found". So this is **defense-in-depth, not a demonstrated hole**.
- Postgres grants `EXECUTE` to `PUBLIC` by default, and Supabase also grants to `anon` and `authenticated`.

**Action**
1. Verify against the live DB:
   ```sql
   select p.proname, p.prokind, pg_get_function_identity_arguments(p.oid) as args,
          has_function_privilege('anon', p.oid, 'execute') as anon_exec
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosecdef
     and p.prorettype <> 'trigger'::regtype
   order by anon_exec desc, p.proname;
   ```
2. Add a migration (`072`) that runs `REVOKE EXECUTE ... FROM PUBLIC, anon` for every non-trigger definer function, then `GRANT EXECUTE ... TO authenticated` only where the client needs it.
3. Extend the existing migration guard test (`lib/__tests__/migrations.test.ts`) to fail when a non-trigger `SECURITY DEFINER` function is created without a matching revoke.

**Done when:** the query above returns zero rows with `anon_exec = true`, and the guard test enforces it for future migrations.

---

## A6 (P1): Finish the data-access layer

**Evidence**
- About 120 `supabaseBrowser()` call sites and 112 `insert/update/upsert/delete` calls live in components and pages.
- Heaviest files by `.from('…')` count:
  - `app/activities/page.tsx` (20)
  - `components/FieldOfflineShell.tsx` (18)
  - `components/Setup.tsx` (16)
  - `app/operators/page.tsx` (12)
  - `components/nwrb/NwrbManager.tsx` (10)
  - `app/pm/page.tsx` (10)
  - `app/page.tsx` (10)
- `app/api/import/route.ts` has 16 DB calls but is server-side and admin-only, so it is a different case.
- 15 `select('*')` sites in:
  - `OrgChart.tsx`
  - `ActivitiesPaviaPlantTab.tsx`
  - `PaviaPlantConfigModal.tsx`
  - `PaviaCostRatesModal.tsx`
  - `PaviaDailyReadingModal.tsx`
  - `ShiftHandoversTab.tsx`
- `lib/activity-verification-api.ts` already shows the target pattern.

**Action**
1. Replace each `select('*')` with an explicit column list (the Pavia files first). This is quick and removes the risk of leaking new sensitive columns.
2. Follow the handover plan. Move one query or mutation at a time into typed functions under `lib/…-api.ts`, with fake-client tests.
3. Start with the files that mutate (`Setup.tsx`, `OrgChart.tsx`, `InventoryModals.tsx`, `NwrbManager.tsx`).
4. Add a ratchet test, like the inline-style one, that fails if the count of `supabaseBrowser()` calls inside `components/` grows.
5. Defer a query-cache library until the layer exists.

**Done when:** the ratchet baseline drops each sprint, and there are zero `select('*')` in app code.

---

## A7 (P2): Split large components and fill test gaps

**Largest files**
| File | Lines |
|---|---|
| `components/AccomplishmentReports.tsx` | 1,286 |
| `components/useActivityLoggerForm.ts` | 1,282 |
| `components/ActivitiesMonitor.tsx` | 1,216 |
| `components/nwrb/NwrbManager.tsx` | 1,088 |
| `components/InventoryModals.tsx` | 1,036 |
| `components/Nav.tsx` | 965 |
| `components/MobileView.tsx` | 959 |
| `lib/pavia-plant-ops.ts` | 1,816 |
| `lib/activities/plant.ts` | 1,198 |

**Test references (rough grep of `components/__tests__` and `lib/__tests__`):** `InventoryModals` 0 and `NwrbManager` 0. `useActivityLoggerForm` and `ActivitiesMonitor` are each referenced by only 1 test file.

**Action**
- Add tests **before** splitting: one behavior test per major user action, using Testing Library and a fake client.
- Split by responsibility (data hooks, form state, presentational pieces).
- Split `useActivityLoggerForm` by activity type (it supports 20 activity types).
- Do not touch the verbatim print forms (`AccomplishmentFormSheet.tsx`, `WellPulloutReportSheet.tsx`). The handover marks them off limits.
- Set a soft limit of about 500 lines per file, enforced with an ESLint `max-lines` warning plus a ratchet.

---

## A8 (P2): Retire inline styles and tighten CSP

**Evidence:** about 2,540 `style={{}}` props (the ratchet test prevents growth). They force `style-src 'unsafe-inline'` in `lib/csp.ts`.

**Action**
1. Move repeated layout and card styles into `app/styles/*.css`, working file by file from the highest counts.
2. Keep truly dynamic values as CSS variables set via a single `style` attribute.
3. When the count reaches a few dozen, trial a nonce-based or hash-based `style-src` with `CSP_REPORT_ONLY=true` first.

**Done when:** `style-src` no longer contains `'unsafe-inline'` in report-only mode without violations in staging.

---

## A9 (P2): Single-tenant or multi-tenant? Pick one

**Evidence**
- Every table is keyed by `organization_id` and RLS uses `current_org()`.
- `handle_new_user()` (migration 032) raises "Multiple organizations exist; new users must be invited with an organization_id" when more than one org exists.
- The README documents a single-org bootstrap.
- Result: a second organization can be created in the data model, but self sign-up then breaks, and nothing is tested or documented for that case.

**Action**
- If single-tenant is intended, say so in `docs/ARCHITECTURE.md`. Optionally add a constraint or guard that prevents a second org row.
- If multi-tenant is a goal, add tests with two orgs proving no cross-org reads or writes on the high-value tables, and document the invite flow.

---

## A10 (P2): Payload validation library

**Evidence:** `package.json` has no schema library. Validation is hand-rolled (`lib/import-validation.ts`, `lib/client-telemetry.ts`, parts of `lib/csp-report.ts`). The import route accepts up to 10 MB and uses the service-role key.

**Action:** introduce `zod` (or similar) for API route inputs, starting with `/api/import` and `/api/routes/compute`. Keep the existing tests as the regression suite while migrating.

---

## A11 (P3): Housekeeping

- [ ] **Two lockfiles:** `bun.lock` and `package-lock.json` are both committed, and CI uses npm. Remove `bun.lock` or standardize on one.
- [ ] **Tracked generated file:** `public/maplibre-gl-worker.mjs` is tracked, and after `npm ci` plus the sync script it shows as modified. Either gitignore it and generate it at build, or make the sync deterministic and commit the result.
- [ ] **Handover readability:** `HANDOVER.md` section 1 is a single huge paragraph of migrations 052–071. Convert it to a table or changelog (`migration | purpose | deploy-order note`).
- [ ] **Lint warnings (9):**
  - 6× `window.location.href` in `login/page.tsx`, `Nav.tsx`, `PendingApproval.tsx` and `PmExportModal.tsx`. Note that full reloads on sign-out may be deliberate, so add a targeted disable comment with the reason if so.
  - 3× `<img>` for evidence photos (`ActivityFeedCard`, `ActivityMediaCapture`, `ActivityDetailPanel`). Similarly, a disable comment is reasonable because the images are private signed URLs.
- [ ] **Native date inputs:** replace the remaining `<input type="date">` in `ActivitiesWaterLossTab`, `PaviaPlantHeaderBar`, `AccomplishmentReports` and `InventoryModals` with `DatePickerButton`.
- [ ] **`console.*` in production code (17):** route through one logger helper so A4 can capture them.
- [ ] **Dependency policy:** several `^` ranges sit on brand-new majors (Next 16, React 19, Vitest 5, jsdom 31). Enable Dependabot or Renovate, and keep the lockfile as the source of truth.
- [ ] **Manual visual checks:** keep the periodic mobile (390×844) and MapLibre WebGL spot-checks from the handover, since jsdom cannot cover them.

---

## Things that are working well: do not regress

- CSP with per-request nonce, `strict-dynamic`, and `frame-ancestors 'none'`.
- Cron endpoint auth with `timingSafeEqual`, with the bypass in `proxy.ts` narrowly scoped to that one GET route.
- Dangerous features are off by default in production: legacy import, public OSRM fallback, in-memory rate-limit fallback and public sign-up.
- `handle_new_user()` (migration 032) fixed the earlier "first user becomes admin" behavior of migration 019. New users land as inactive viewers, and signup domains can be allow-listed.
- `user_profiles` writes are admin-only (migration 043), and signatures are isolated in an owner-only table (059).
- Tests that guard RLS on every new table, `search_path` pinning, and sequential migrations.
- No `using (true)` policies and no grants to `anon` or `public` were found in the migrations.
- Service worker caches only the `/field` shell and clears caches on sign-out.
- Candid, current handover documentation and the `setup_health()` probe.

---

## Suggested order

1. **This week:** A1 (stopgap error checks first), A3, A4.
2. **Next:** A2, A5, and the `select('*')` cleanup from A6.
3. **Ongoing:** A6 ratchet, then A7 and A8, one component or file group per sprint.
4. **When convenient:** A9, A10, A11.
