/** An outage log records when the event happened, so its report must not call that time "Completed". */
export type OutageLookup =
  | { state: 'loading' | 'unknown' | 'ongoing' }
  | { state: 'restored' | 'shutdown-found'; at: string };

export function formatDowntime(fromIso: string, toMs: number): string | null {
  const ms = toMs - Date.parse(fromIso);
  if (!Number.isFinite(ms) || ms < 0) return null;
  const minutes = Math.floor(ms / 60000);
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** The time rows of an outage report. Only a confirmed open shutdown is ever called ongoing. */
export function outageTimeRows(
  event: 'shutdown' | 'restoration',
  eventAt: string | null,
  other: OutageLookup,
  nowMs: number,
  fmt: (iso: string) => string,
): [label: string, value: string][] {
  const at = eventAt ? fmt(eventAt) : 'N/A';
  const missing = other.state === 'loading' ? 'Checking…' : 'Not available';

  if (event === 'restoration') {
    const down = other.state === 'shutdown-found' ? other.at : null;
    return [
      ['Shutdown Time', down ? fmt(down) : missing],
      ['Restored', at],
      ['Downtime', (down && eventAt && formatDowntime(down, Date.parse(eventAt))) || missing],
    ];
  }

  const soFar = other.state === 'ongoing' && eventAt ? formatDowntime(eventAt, nowMs) : null;
  const restored = other.state === 'restored' ? other.at : null;
  return [
    ['Shutdown Time', at],
    ['Restored', restored ? fmt(restored) : other.state === 'ongoing' ? 'Not yet (ongoing)' : missing],
    ['Downtime', soFar ? `${soFar} as of printing`
      : (restored && eventAt && formatDowntime(eventAt, Date.parse(restored))) || missing],
  ];
}
