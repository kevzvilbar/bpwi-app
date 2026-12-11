/**
 * Best-effort, per-serverless-instance alert de-duplication. Callers must key on server-controlled values
 * only, otherwise a client can vary the key to get around the cooldown.
 */
export class AlertCooldown {
  private readonly state = new Map<string, { sentAt: number; suppressed: number }>();
  private readonly cooldownMs: number;

  constructor(cooldownMs = 5 * 60_000) {
    this.cooldownMs = cooldownMs;
  }

  /** Returns whether to send now, and how many repeats were held back since the last send. */
  take(key: string, nowMs = Date.now()): { send: boolean; suppressed: number } {
    const prev = this.state.get(key);
    if (prev && nowMs - prev.sentAt < this.cooldownMs) {
      prev.suppressed += 1;
      return { send: false, suppressed: prev.suppressed };
    }
    this.state.set(key, { sentAt: nowMs, suppressed: 0 });
    return { send: true, suppressed: prev?.suppressed ?? 0 };
  }
}
