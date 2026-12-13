'use client';

import { useCallback, useRef, useState, type TouchEvent } from 'react';

export type ReviewQueueMode = 'selected' | 'unverified' | null;

export interface DetailSwipeState {
  direction: 'verify' | 'flag' | null;
  ready: boolean;
  active: boolean;
}

const SWIPE_TRIGGER_PX = 88;
const SWIPE_MAX_PX = 120;
const EDGE_GUARD_PX = 24;
const IDLE_SWIPE: DetailSwipeState = { direction: null, ready: false, active: false };

interface UseDetailReviewQueueOptions {
  selectedId: string | null;
  onSelectId: (id: string | null) => void;
  canVerify: boolean;
  canFlag: boolean;
  disabled?: boolean;
  onSwipeVerify: () => void;
  onSwipeFlag: () => void;
  onQueueComplete?: (mode: Exclude<ReviewQueueMode, null>, reviewedCount: number) => void;
}

/**
 * Coordinates the Activity Detail review queue (selected logs or unverified feed)
 * and mobile left/right swipe-to-verify/flag gestures with map and edge guards.
 */
export function useDetailReviewQueue({
  selectedId,
  onSelectId,
  canVerify,
  canFlag,
  disabled = false,
  onSwipeVerify,
  onSwipeFlag,
  onQueueComplete,
}: UseDetailReviewQueueOptions) {
  const [queueIds, setQueueIds] = useState<string[]>([]);
  const [queueMode, setQueueMode] = useState<ReviewQueueMode>(null);
  const [reviewedCount, setReviewedCount] = useState(0);
  const [swipeState, setSwipeState] = useState<DetailSwipeState>(IDLE_SWIPE);

  const wrapRef = useRef<HTMLDivElement | null>(null);
  const originRef = useRef<{ x: number; y: number } | null>(null);
  const axisRef = useRef<'x' | 'y' | null>(null);
  const dxRef = useRef(0);
  const swipeStateRef = useRef<DetailSwipeState>(IDLE_SWIPE);

  const clearQueue = useCallback(() => {
    setQueueIds([]);
    setQueueMode(null);
    setReviewedCount(0);
  }, []);

  const openSelectedQueue = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      setQueueIds(ids);
      setQueueMode('selected');
      setReviewedCount(0);
      onSelectId(ids[0]);
    },
    [onSelectId],
  );

  const openUnverifiedQueue = useCallback(
    (clickedId: string, verifiableIds: string[]) => {
      if (verifiableIds.length > 0 && verifiableIds.includes(clickedId)) {
        setQueueIds(verifiableIds);
        setQueueMode('unverified');
        setReviewedCount(0);
        onSelectId(clickedId);
        return;
      }
      clearQueue();
      onSelectId(clickedId);
    },
    [clearQueue, onSelectId],
  );

  const currentIdx = selectedId ? queueIds.indexOf(selectedId) : -1;
  const inQueue = queueMode !== null && currentIdx >= 0 && queueIds.length > 0;
  const currentPosition = inQueue ? currentIdx + 1 : 0;
  const queueLength = inQueue ? queueIds.length : 0;
  const canPrev = inQueue && currentIdx > 0;
  const canNext = inQueue && currentIdx < queueIds.length - 1;

  const stepPrev = useCallback(() => {
    if (!canPrev) return;
    onSelectId(queueIds[currentIdx - 1]);
  }, [canPrev, currentIdx, onSelectId, queueIds]);

  const stepNext = useCallback(() => {
    if (!canNext) return;
    onSelectId(queueIds[currentIdx + 1]);
  }, [canNext, currentIdx, onSelectId, queueIds]);

  const advanceAfterAction = useCallback(
    (actedId: string) => {
      if (queueMode === null || queueIds.length === 0) return;
      const idx = queueIds.indexOf(actedId);
      const nextIds = queueIds.filter((id) => id !== actedId);
      const nextReviewed = reviewedCount + 1;
      if (nextIds.length === 0) {
        const completedMode = queueMode;
        clearQueue();
        onSelectId(null);
        onQueueComplete?.(completedMode, nextReviewed);
        return;
      }
      const nextIdx = idx >= 0 ? Math.min(idx, nextIds.length - 1) : 0;
      setQueueIds(nextIds);
      setReviewedCount(nextReviewed);
      onSelectId(nextIds[nextIdx]);
    },
    [clearQueue, onQueueComplete, onSelectId, queueIds, queueMode, reviewedCount],
  );

  const setSwipeSnapshot = useCallback((next: DetailSwipeState) => {
    const prev = swipeStateRef.current;
    if (prev.direction === next.direction && prev.ready === next.ready && prev.active === next.active) {
      return;
    }
    swipeStateRef.current = next;
    setSwipeState(next);
  }, []);

  const resetGesture = useCallback(() => {
    originRef.current = null;
    axisRef.current = null;
    dxRef.current = 0;
    if (wrapRef.current) {
      wrapRef.current.style.transform = '';
      wrapRef.current.classList.remove('is-dragging');
    }
    setSwipeSnapshot(IDLE_SWIPE);
  }, [setSwipeSnapshot]);

  const handleTouchStart = useCallback(
    (e: TouchEvent<HTMLElement>) => {
      if (disabled || (!canVerify && !canFlag) || e.touches.length !== 1) return;
      const touch = e.touches[0];
      const vw = typeof window !== 'undefined' ? window.innerWidth : 0;
      if (vw > EDGE_GUARD_PX * 2 && (touch.clientX < EDGE_GUARD_PX || touch.clientX > vw - EDGE_GUARD_PX)) {
        return;
      }
      const targetEl = e.target as Element | null;
      if (targetEl?.closest('.maplibregl-map, input, textarea, select, button, a')) {
        return;
      }
      originRef.current = { x: touch.clientX, y: touch.clientY };
      axisRef.current = null;
      dxRef.current = 0;
    },
    [disabled, canVerify, canFlag],
  );

  const handleTouchMove = useCallback(
    (e: TouchEvent<HTMLElement>) => {
      const origin = originRef.current;
      const touch = e.touches[0];
      if (!origin || !touch) return;

      const rawDx = touch.clientX - origin.x;
      const rawDy = touch.clientY - origin.y;

      if (axisRef.current === null) {
        if (Math.abs(rawDx) < 14 && Math.abs(rawDy) < 14) return;
        axisRef.current = Math.abs(rawDx) > Math.abs(rawDy) * 1.2 ? 'x' : 'y';
      }
      if (axisRef.current !== 'x') return;

      if ((rawDx > 0 && !canVerify) || (rawDx < 0 && !canFlag)) {
        dxRef.current = 0;
        if (wrapRef.current) wrapRef.current.style.transform = '';
        setSwipeSnapshot(IDLE_SWIPE);
        return;
      }

      const clamped = Math.max(-SWIPE_MAX_PX, Math.min(SWIPE_MAX_PX, rawDx));
      dxRef.current = clamped;
      if (wrapRef.current) {
        wrapRef.current.classList.add('is-dragging');
        wrapRef.current.style.transform = `translateX(${clamped}px)`;
      }
      setSwipeSnapshot({
        direction: clamped >= 0 ? 'verify' : 'flag',
        ready: Math.abs(clamped) >= SWIPE_TRIGGER_PX,
        active: true,
      });
    },
    [canVerify, canFlag, setSwipeSnapshot],
  );

  const handleTouchEnd = useCallback(() => {
    const committedDx = dxRef.current;
    const axis = axisRef.current;
    resetGesture();
    if (axis !== 'x' || disabled) return;
    if (committedDx >= SWIPE_TRIGGER_PX && canVerify) {
      onSwipeVerify();
    } else if (committedDx <= -SWIPE_TRIGGER_PX && canFlag) {
      onSwipeFlag();
    }
  }, [resetGesture, disabled, canVerify, canFlag, onSwipeVerify, onSwipeFlag]);

  return {
    queueMode: inQueue ? queueMode : null,
    currentPosition,
    queueLength,
    canPrev,
    canNext,
    swipeState,
    wrapRef,
    swipeHandlers: {
      onTouchStart: handleTouchStart,
      onTouchMove: handleTouchMove,
      onTouchEnd: handleTouchEnd,
      onTouchCancel: resetGesture,
    },
    openSelectedQueue,
    openUnverifiedQueue,
    clearQueue,
    stepPrev,
    stepNext,
    advanceAfterAction,
  };
}
