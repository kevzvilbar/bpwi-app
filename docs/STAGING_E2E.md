# Authenticated browser workflows

## Disposable field tests

The **e2e-field** CI job runs on pushes and pull requests to main, including forks. It needs no staging secrets. With Docker running, Supabase CLI 2.117.0, Node 22, npm dependencies and Playwright Chromium installed (Chrome on Windows), run:

```sh
npm run test:e2e:field
```

The runner creates a temporary Supabase project, applies the repository migrations and creates short-lived operator, manager and admin accounts. Keep ports 57320–57322 and 3100 free. It builds Next.js for this local stack, so rebuild for your normal target before using `next start` afterward. The runner stops its own stack and discards its data when it exits normally or a test fails.

- **Offline submission and review.** An operator logs GPS and photo evidence offline, closes the tab, reopens the field shell and reconnects. The test checks for exactly one submitted record. An admin verifies the log, holds its photo, reloads, releases the hold and deletes the log.
- **PM completion and review.** An operator on a phone-sized screen completes today's task. A second task for the same site and activity seven days later must stay planned. The test checks the linked activity, performer, date and review status through authenticated database queries, then reloads the operator's Completed tab.
- **Roster proposal and rejection.** A department head proposes an alternative shift on day one of the current Manila month. The admin rejects the proposal. The manager checks the rejection reason and confirms the original assignment is unchanged.
- **Pavia reporting and PM site filters.** The admin checks that the PM planner offers tanks for tank cleaning and wells for well pull-out. The employee report must show one printed row for the reserved Pavia reading, including 12,345 kWh, even after reloading the source data. The operator then opens Pump House Monitoring and checks that all three VFD inputs align on desktop and stack within the phone viewport.

Both CI jobs check for a successful result from each of `@field-offline`, `@field-pm`, `@roster` and `@pavia`. The disposable job runs all four workflows serially.

## Dedicated staging

The optional staging job repeats all four workflows against a separately maintained project. Set `STAGING_E2E_ENABLED=true` after setup. CI serializes these runs on the shared staging project and checks the Playwright JSON report for missing or skipped workflows. Fork PRs run the disposable workflows without staging credentials.

## Safety guard

Mutation tests refuse to run unless `E2E_STAGING_PROJECT_REF` is set **and** matches the host of `NEXT_PUBLIC_SUPABASE_URL` (`<ref>.supabase.co`, or an exact local host such as `127.0.0.1`). Copying a production `.env.local` and setting `E2E_ALLOW_MUTATIONS=true` is therefore not enough to touch production. See [`lib/e2e-guard.ts`](../lib/e2e-guard.ts).

## One-time setup

1. **Create a separate Supabase project** for staging. Do not reuse production, and do not point it at production storage.
2. **Apply migrations**: `supabase link --project-ref <staging-ref>` then `supabase db push` (CI repeats `db push` before each run, so staging tracks the branch under test).
3. **Bootstrap the organization and admin** exactly as in the README (`bootstrap_initial_org_admin`).
4. **Create three test accounts** in Supabase Auth, give each a strong password, and activate them under *Operators & Setup → Users & roles*:
   - an `admin`,
   - a department head (`manager`),
   - an `operator`. Link it to an operator record so the roster, area and shift context the field logger auto-fills exist. Run the offline test once by hand to confirm.
5. **Prepare the staging fixtures.** Missing data should fail the workflow so that a passing run always exercises its assertions.
   - Give the dedicated manager no active direct-edit grant and no existing drafts. Provide an active operator in the first row of the current month's roster, no pending proposal on day one, and at least two distinct shifts. The test submits one change, rejects it as admin, and checks the manager's rejected tab after reloading.
   - Make the active well `BAR Well 1` available to the field operator and PM planner. Keep it free of unrelated Pump House Monitoring tasks during the tests. Include an active tank named `LEG Tank 1` in the site catalog. The offline test closes the field tab and opens a fresh one in the same offline browser context before reconnecting. It checks the verification and photo hold again after a page reload.
   - Make the active site `Pavia Plant` available in the field operator’s site picker. The layout check opens the form without submitting it.
   - Create an active operator named `E2E Pavia Operator`. Reserve 15 January 2025 for a single Pavia daily reading logged by that operator, with power meter `12345` kWh and notes `E2E-PAVIA-20250115`. Keep the reading time within that Manila calendar day and leave the employee's report unsaved. The test reads the fixture and checks the printed report row. It never edits that reading.
6. **Check the Setup banner**: sign in as admin and open `/activities`. A "Setup needs attention" banner means a migration or env setting is missing. Staging should show none (a missing `OSRM_BASE_URL` notice is expected and harmless).

## GitHub configuration

Create a GitHub **Environment** named `staging`, then add:

| Kind | Name | Value |
| --- | --- | --- |
| Repository variable | `STAGING_E2E_ENABLED` | `true` (turns the job on) |
| Environment variable | `STAGING_PROJECT_REF` | staging project ref |
| Environment secret | `STAGING_SUPABASE_URL` | `https://<ref>.supabase.co` |
| Environment secret | `STAGING_SUPABASE_PUBLISHABLE_KEY` | staging publishable (anon) key |
| Environment secret | `STAGING_SUPABASE_SECRET_KEY` | staging service-role key |
| Environment secret | `STAGING_CRON_SECRET` | any random string (staging only) |
| Environment secret | `SUPABASE_ACCESS_TOKEN` | Supabase personal access token (for `db push`) |
| Environment secret | `STAGING_DB_PASSWORD` | staging database password |
| Environment secrets | `E2E_ADMIN_EMAIL` / `_PASSWORD`, `E2E_MANAGER_EMAIL` / `_PASSWORD`, `E2E_OPERATOR_EMAIL` / `_PASSWORD` | the three test accounts |

Use a token and password that can reach **only** the staging project. Pull requests from forks never receive these secrets and the job does not run for them.

## Running locally

```bash
export NEXT_PUBLIC_SUPABASE_URL=https://<staging-ref>.supabase.co
export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=...
export SUPABASE_SECRET_KEY=... CRON_SECRET=...
export E2E_ALLOW_MUTATIONS=true E2E_STAGING_PROJECT_REF=<staging-ref>
export E2E_ADMIN_EMAIL=... E2E_ADMIN_PASSWORD=... E2E_MANAGER_EMAIL=... E2E_MANAGER_PASSWORD=... E2E_OPERATOR_EMAIL=... E2E_OPERATOR_PASSWORD=...
npm run build && npm run test:e2e
```

The skip message of each test states exactly which setting blocked it.

## Known limits

- The field tests remove their tagged logs, evidence and generated PM tasks. The proposal test rejects its request. After an interrupted run, check for leftover test logs, pending proposals and manager drafts. Keep the reserved Pavia fixture.
- Retention jobs (`/api/activities/purge-photos`, `purge_expired_telemetry_pii`) and approval *conflicts* are covered by unit and SQL tests but not yet by a browser workflow. They are the next candidates to add here.
