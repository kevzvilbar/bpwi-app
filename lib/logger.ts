/**
 * Unified structured JSON logger & optional operational webhook alerter.
 *
 * Keeps zero `@/` imports so Node's native test runner executes it directly.
 */

export type LogLevel = 'info' | 'warn' | 'error';

export interface LogEntry {
  level: LogLevel;
  tag: string;
  message: string;
  ts: string;
  meta?: Record<string, unknown>;
}

const PRIVATE_OR_LOCAL_HOST_RE =
  /^(?:localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|0\.0\.0\.0|\[::1\]|::1|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)$/i;

function emit(level: LogLevel, tag: string, message: string, meta?: Record<string, unknown>): void {
  const entry: LogEntry = {
    level,
    tag,
    message,
    ts: new Date().toISOString(),
    ...(meta && Object.keys(meta).length > 0 ? { meta } : {}),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.info(line);
  }
}

export function logInfo(tag: string, message: string, meta?: Record<string, unknown>): void {
  emit('info', tag, message, meta);
}

export function logWarn(tag: string, message: string, meta?: Record<string, unknown>): void {
  emit('warn', tag, message, meta);
}

export function logError(tag: string, message: string, meta?: Record<string, unknown>): void {
  emit('error', tag, message, meta);
}

/**
 * Validates an operator-configured server-side `ALERT_WEBHOOK_URL`.
 * Enforces https (http allowed only outside production) and rejects loopback/private/link-local hosts.
 */
export function isValidAlertWebhookUrl(raw: string | undefined, nodeEnv = process.env.NODE_ENV): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  const allowHttp = nodeEnv !== 'production';
  if (parsed.protocol !== 'https:' && !(allowHttp && parsed.protocol === 'http:')) {
    return null;
  }
  if (!parsed.hostname || PRIVATE_OR_LOCAL_HOST_RE.test(parsed.hostname)) {
    return null;
  }
  return parsed.toString();
}

/**
 * Logs a structured operational alert and, if `ALERT_WEBHOOK_URL` is configured, forwards a compact
 * JSON payload to the alerting webhook (Slack/Discord/PagerDuty/Vercel webhook) with a 4s timeout.
 * Never throws so callers never fail due to alerting transport issues.
 */
export async function sendOperationalAlert(
  event: string,
  payload: Record<string, unknown>,
  opts?: { webhookUrl?: string; fetchImpl?: typeof fetch; nodeEnv?: 'development' | 'production' | 'test' },
): Promise<{ delivered: boolean }> {
  const body = {
    type: 'operational_alert',
    app: 'bpwi-monitoring',
    event,
    ts: new Date().toISOString(),
    ...payload,
  };
  logError('operational_alert', event, payload);

  const url = isValidAlertWebhookUrl(
    opts?.webhookUrl !== undefined ? opts.webhookUrl : process.env.ALERT_WEBHOOK_URL,
    opts?.nodeEnv,
  );
  const fetchFn = opts?.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  if (!url || !fetchFn) {
    return { delivered: false };
  }

  try {
    const res = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...body,
        // Friendly top-level text summary for Slack/Teams/Discord generic webhooks
        text: `[BPWI Alert] ${event}: ${typeof payload.message === 'string' ? payload.message : JSON.stringify(payload).slice(0, 280)}`,
      }),
      signal: AbortSignal.timeout(4_000),
      // A validated public webhook must not be able to bounce the request to a private host.
      redirect: 'error',
    });
    if (!res.ok) {
      logWarn('alert_delivery_failed', event, { status: res.status });
    }
    return { delivered: res.ok };
  } catch {
    // Transport errors can contain the webhook URL, including its secret path.
    logWarn('alert_delivery_failed', event, { reason: 'transport_error' });
    return { delivered: false };
  }
}
