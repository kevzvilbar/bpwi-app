'use client';

import type { DetailSwipeState, ReviewQueueMode } from './useDetailReviewQueue';

interface DetailReviewQueueBarProps {
  queueMode: ReviewQueueMode;
  currentPosition: number;
  queueLength: number;
  canPrev: boolean;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  canVerify: boolean;
  canFlag: boolean;
  isFlagging: boolean;
  swipeState: DetailSwipeState;
}

/**
 * Mobile-friendly review progress bar (`1 of N · Prev / Skip`), swipe hint, and live
 * swipe commitment pill rendered at the top of the Activity Detail sheet.
 */
export default function DetailReviewQueueBar({
  queueMode,
  currentPosition,
  queueLength,
  canPrev,
  canNext,
  onPrev,
  onNext,
  canVerify,
  canFlag,
  isFlagging,
  swipeState,
}: DetailReviewQueueBarProps) {
  const showQueueBar = queueMode !== null && queueLength > 0;
  const swipeHintText =
    canVerify && canFlag
      ? '← Swipe left to Flag · Swipe right to Verify →'
      : canVerify
        ? 'Swipe right to Verify →'
        : canFlag
          ? '← Swipe left to Flag'
          : null;

  if (!showQueueBar && (!swipeHintText || isFlagging) && !swipeState.active) {
    return null;
  }

  return (
    <>
      {showQueueBar && (
        <div className="detail-review-bar" role="region" aria-label="Review queue progress">
          <div className="detail-review-meta">
            <span className="detail-review-counter tabular-nums">
              Reviewing {currentPosition} of {queueLength}
            </span>
            <span className="detail-review-badge">
              {queueMode === 'selected' ? 'Selected' : 'Unverified'}
            </span>
          </div>
          <div className="row-xs">
            <button
              type="button"
              className="btn btn-xs"
              disabled={!canPrev}
              onClick={onPrev}
            >
              ‹ Prev
            </button>
            <button
              type="button"
              className="btn btn-xs"
              disabled={!canNext}
              onClick={onNext}
            >
              Skip ›
            </button>
          </div>
        </div>
      )}

      {swipeState.active && swipeState.direction && (
        <div
          role="status"
          aria-live="polite"
          className={`detail-swipe-indicator ${swipeState.direction === 'verify' ? 'is-verify' : 'is-flag'}${swipeState.ready ? ' is-ready' : ''}`}
        >
          <span>
            {swipeState.direction === 'verify'
              ? swipeState.ready
                ? '✓ Release to Verify'
                : '→ Swipe right to Verify'
              : swipeState.ready
                ? '⚑ Release to Flag'
                : '← Swipe left to Flag'}
          </span>
        </div>
      )}

      {swipeHintText && !isFlagging && !swipeState.active && (
        <div className="detail-review-swipe-hint">{swipeHintText}</div>
      )}
    </>
  );
}
