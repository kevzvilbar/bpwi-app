/**
 * Pure helpers for the admin "setup health" check (migration 066 + server env).
 *
 * Uses zero `@/` imports so Node's native test runner executes it directly.
 */

import { isValidAlertWebhookUrl } from './logger.ts';

export interface SetupHealthCheck {
  migration: number;
  object: string;
  ok: boolean;
}

export interface SetupHealth {
  checks: SetupHealthCheck[];
  pg_cron_available?: boolean;
}

export interface SetupIssue {
  /** `schema` = database objects missing; `env` = server configuration. */
  area: 'schema' | 'env';
  severity: 'error' | 'warn';
  message: string;
}

/** Summarizes failing schema probes, e.g. "Migration(s) 059, 061 not fully applied (user_signatures, nwrb_sources)". */
export function describeSchemaHealth(h: unknown, error?: { code?: string } | null): SetupIssue | null {
  if (error?.code === 'PGRST202' || error?.code === '42883') return schemaProbeMissingIssue();
  if (error) {
    return { area: 'schema', severity: 'error', message: 'The setup_health() database check failed. Check database connectivity and RPC permissions.' };
  }
  const checks = (h as Partial<SetupHealth> | null)?.checks;
  if (!Array.isArray(checks) || !checks.length || !checks.every(c =>
    c && Number.isInteger(c.migration) && typeof c.object === 'string' && c.object.trim() && typeof c.ok === 'boolean'
  )) {
    return { area: 'schema', severity: 'error', message: 'The setup_health() database check returned empty or invalid results. Verify the deployed migrations.' };
  }
  const failing = checks.filter(c => !c.ok);
  if (failing.length === 0) return null;
  const migrations = [...new Set(failing.map((c) => Number(c.migration)))].sort((a, b) => a - b);
  const objects = failing.map((c) => c.object);
  const label = migrations.map((n) => String(n).padStart(3, '0')).join(', ');
  return {
    area: 'schema',
    severity: 'error',
    message: `Migration(s) ${label} are not fully applied (missing: ${objects.join(', ')}). Run \`supabase db push\`, or apply those files in order in the Supabase SQL Editor, before relying on the related features.`,
  };
}

/** Issue shown when the database has no `setup_health()` function at all (migration 066 not applied). */
export function schemaProbeMissingIssue(): SetupIssue {
  return {
    area: 'schema',
    severity: 'warn',
    message:
      'The database setup check is unavailable: apply migration 066_setup_health.sql (and any earlier pending migrations) so schema problems can be detected.',
  };
}

/**
 * Evaluates server configuration. Never returns values, only which names are unset or risky.
 * Required variables are only enforced in production so local development stays quiet.
 */
export function evaluateServerEnv(
  env: Record<string, string | undefined>,
  nodeEnv: string | undefined,
): SetupIssue[] {
  const issues: SetupIssue[] = [];
  const isSet = (k: string) => Boolean(env[k]?.trim());
  const isTrue = (k: string) => env[k]?.trim().toLowerCase() === 'true';
  const production = nodeEnv === 'production';

  if (production) {
    if (!isSet('SUPABASE_SECRET_KEY')) {
      issues.push({
        area: 'env',
        severity: 'error',
        message:
          'SUPABASE_SECRET_KEY is not set: route computation fails closed and photo/telemetry purges cannot run.',
      });
    }
    if (!isSet('CRON_SECRET')) {
      issues.push({
        area: 'env',
        severity: 'error',
        message:
          'CRON_SECRET is not set: the daily /api/activities/purge-photos cron cannot authenticate, so photo and telemetry retention will not run.',
      });
    }
    if (!isValidAlertWebhookUrl(env.ALERT_WEBHOOK_URL, 'production')) {
      issues.push({
        area: 'env',
        severity: 'warn',
        message: isSet('ALERT_WEBHOOK_URL')
          ? 'ALERT_WEBHOOK_URL is invalid. Configure a public HTTPS webhook to receive operational alerts.'
          : 'ALERT_WEBHOOK_URL is unset. Operational alerts are only recorded in server logs.',
      });
    }
    if (isTrue('CSP_REPORT_ONLY')) {
      issues.push({
        area: 'env',
        severity: 'warn',
        message: 'CSP_REPORT_ONLY is true: the Content-Security-Policy is reporting violations but not blocking them.',
      });
    }
    if (isTrue('ALLOW_MEMORY_RATE_LIMIT_FALLBACK')) {
      issues.push({
        area: 'env',
        severity: 'warn',
        message:
          'ALLOW_MEMORY_RATE_LIMIT_FALLBACK is true: route rate limits are per serverless instance, not shared.',
      });
    }
  }
  if (!isSet('OSRM_BASE_URL') && !isTrue('ALLOW_PUBLIC_OSRM_FALLBACK')) {
    issues.push({
      area: 'env',
      severity: 'warn',
      message:
        'No road router is configured (OSRM_BASE_URL unset, public fallback off): routes use straight-line distances.',
    });
  }
  return issues;
}
