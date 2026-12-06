'use client';

import { useEffect, useRef, useState, type TouchEvent } from 'react';

const SWIPE_VERIFY_PX = 72;
const SWIPE_MAX_PX = 108;
const LONG_PRESS_MS = 450;
/** Browsers fire no `click` after a drag, so a suppress flag must expire instead of waiting for one. */
const SUPPRESS_CLICK_MS = 400;

interface UseActivityRowGesturesOptions<T extends { id: string }> {
  onSwipeVerify: (item: T) => void;
  onLongPressSelect: (itemId: string) => void;
  onRowClick: (item: T, rowIdx: number) => void;
}

/**
 * Provides touch swipe-right-to-verify, long-press multi-select, and safe click handlers for activity list rows.
 */
export function useActivityRowGestures<T extends { id: string }>({
  onSwipeVerify,
  onLongPressSelect,
  onRowClick,
}: UseActivityRowGesturesOptions<T>) {
  const [swipeRow, setSwipeRow] = useState<{ id: string; dx: number } | null>(null);
  const touchOriginRef = useRef<{ id: string; x: number; y: number } | null>(null);
  const swipeDxRef = useRef(0);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
      if (suppressTimerRef.current) clearTimeout(suppressTimerRef.current);
    };
  }, []);

  /** Swallow the click that may follow a gesture, but never longer than SUPPRESS_CLICK_MS. */
  function suppressNextClick() {
    suppressClickRef.current = true;
    if (suppressTimerRef.current) clearTimeout(suppressTimerRef.current);
    suppressTimerRef.current = setTimeout(() => {
      suppressClickRef.current = false;
      suppressTimerRef.current = null;
    }, SUPPRESS_CLICK_MS);
  }

  function resetSwipe() {
    swipeDxRef.current = 0;
    setSwipeRow(null);
    touchOriginRef.current = null;
  }

  function clearLongPress() {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }

  function getRowTouchHandlers(item: T, rowIdx: number, canSwipeOrSelect: boolean) {
    return {
      style: swipeRow?.id === item.id ? { transform: `translateX(${swipeRow.dx}px)` } : undefined,
      onTouchStart: (e: TouchEvent<HTMLElement>) => {
        const touch = e.touches[0];
        if (!touch) return;
        touchOriginRef.current = { id: item.id, x: touch.clientX, y: touch.clientY };
        swipeDxRef.current = 0;
        clearLongPress();
        if (canSwipeOrSelect) {
          longPressTimerRef.current = setTimeout(() => {
            suppressNextClick();
            onLongPressSelect(item.id);
            touchOriginRef.current = null;
          }, LONG_PRESS_MS);
        }
      },
      onTouchMove: (e: TouchEvent<HTMLElement>) => {
        const origin = touchOriginRef.current;
        const touch = e.touches[0];
        if (!origin || origin.id !== item.id || !touch) return;
        const dx = touch.clientX - origin.x;
        const dy = touch.clientY - origin.y;
        if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
          clearLongPress();
        }
        if (canSwipeOrSelect && dx > 10 && dx > Math.abs(dy)) {
          swipeDxRef.current = Math.min(dx, SWIPE_MAX_PX);
          setSwipeRow({ id: item.id, dx: swipeDxRef.current });
        } else if (swipeDxRef.current > 0 && dx <= 10) {
          resetSwipe();
        }
      },
      onTouchEnd: () => {
        clearLongPress();
        const verified = canSwipeOrSelect && touchOriginRef.current?.id === item.id && swipeDxRef.current >= SWIPE_VERIFY_PX;
        resetSwipe();
        if (verified) {
          suppressNextClick();
          onSwipeVerify(item);
        }
      },
      onTouchCancel: () => {
        clearLongPress();
        resetSwipe();
      },
      onClick: () => {
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          if (suppressTimerRef.current) clearTimeout(suppressTimerRef.current);
          return;
        }
        onRowClick(item, rowIdx);
      },
    };
  }

  return { getRowTouchHandlers };
}
