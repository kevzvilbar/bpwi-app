'use client';

const QUICK_FLAG_REASONS = [
  'Check reading',
  'Missing photo',
  'Wrong site/location',
  'Incomplete details',
  'Dosing pump clogged — needs declogging',
] as const;

interface DetailFlagBoxProps {
  actId: string;
  isSample?: boolean;
  flagReason: string;
  onFlagReasonChange: (v: string) => void;
  onCancelFlag: () => void;
  onConfirmFlag: () => void;
  onConfirmFlagAndFollowUp?: () => void;
}

export default function DetailFlagBox({
  actId,
  isSample,
  flagReason,
  onFlagReasonChange,
  onCancelFlag,
  onConfirmFlag,
  onConfirmFlagAndFollowUp,
}: DetailFlagBoxProps) {
  return (
    <div
      className="card-pad-sm stack-xs"
      style={{ borderRadius: 8, background: 'var(--danger-bg)', border: '1px solid var(--danger-border)' }}
    >
      <label className="detail-section-title u-color-var-danger-fg" htmlFor={`flag-reason-${actId}`}>
        Reason for flagging
      </label>
      <div className="detail-flag-quick-chips" role="group" aria-label="Quick flag reasons">
        {QUICK_FLAG_REASONS.map((reason) => (
          <button
            key={reason}
            type="button"
            className={`detail-flag-chip${flagReason === reason ? ' is-active' : ''}`}
            onClick={() => onFlagReasonChange(reason)}
          >
            {reason}
          </button>
        ))}
      </div>
      <div className="row-wrap u-gap-6px">
        <input
          id={`flag-reason-${actId}`}
          className="input flex-1"
          placeholder="Explain what needs correction…"
          value={flagReason}
          onChange={(e) => onFlagReasonChange(e.target.value)}
          style={{ fontSize: 12.5, minWidth: 160 }}
        />
        <button type="button" className="btn btn-sm" onClick={onCancelFlag}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary btn-sm" onClick={onConfirmFlag}>
          Confirm Flag
        </button>
        {onConfirmFlagAndFollowUp && !isSample && (
          <button type="button" className="btn btn-sm" onClick={onConfirmFlagAndFollowUp}>
            Flag &amp; Create Follow-up
          </button>
        )}
      </div>
    </div>
  );
}
