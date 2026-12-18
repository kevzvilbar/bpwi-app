# Staging E2E (authenticated workflows)

The three tests in [`e2e/workflows.spec.ts`](../e2e/workflows.spec.ts) exercise real authorization and data flows: offline log + photo sync then admin verify/hold, department-head proposal then admin rejection, and Pavia Plant / PM planner checks. They create and delete real rows, so they run **only against a dedicated staging Supabase project**, never production.

Without staging configured, CI still runs the smoke and PWA tests and these three are skipped. Once staging is enabled, the `e2e-staging` job in [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) runs them on every push to `main` and on same-repo pull requests, one run at a time (shared database), and **fails if any of them is skipped**, so a misconfigured secret cannot look green.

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
   - Make the active well `BAR Well 1` available to the field operator and PM planner. Include an active tank named `LEG Tank 1` in the site catalog. The offline test closes the field tab and opens a fresh one in the same offline browser context before reconnecting. It checks the verification and photo hold again after a page reload.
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

- The tests clean up after themselves on a best-effort basis (the offline test deletes its log, the proposal test rejects its request). After an interrupted run, check for leftover test logs, pending proposals and manager drafts. Keep the reserved Pavia fixture.
- Retention jobs (`/api/activities/purge-photos`, `purge_expired_telemetry_pii`) and approval *conflicts* are covered by unit and SQL tests but not yet by a browser workflow. They are the next candidates to add here.
