'use client';

export type ActivityStatusFilter = 'all' | 'submitted' | 'verified' | 'flagged' | 'revised';

const CHIPS: readonly { id: ActivityStatusFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'submitted', label: 'Submitted' },
  { id: 'verified', label: 'Verified' },
  { id: 'flagged', label: 'Flagged' },
  { id: 'revised', label: 'Revised' },
];

/** Status filter chips. Flagged and Revised show a count of that day's logs so they are hard to miss. */
export default function ActivityStatusChips({
  value,
  onChange,
  counts,
}: {
  value: ActivityStatusFilter;
  onChange: (next: ActivityStatusFilter) => void;
  counts: { flagged: number; revised: number };
}) {
  return (
    <div className="activity-status-chips" role="group" aria-label="Filter by status">
      {CHIPS.map((st) => {
        const n = st.id === 'flagged' ? counts.flagged : st.id === 'revised' ? counts.revised : 0;
        return (
          <button
            key={st.id}
            type="button"
            className={`filter-chip${value === st.id ? ' is-active' : ''}`}
            aria-pressed={value === st.id}
            onClick={() => onChange(st.id)}
          >
            {st.label}
            {n > 0 ? ` (${n})` : ''}
          </button>
        );
      })}
    </div>
  );
}
