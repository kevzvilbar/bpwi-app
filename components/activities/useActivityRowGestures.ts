'use client';

import { useEffect, useRef, useState, type TouchEvent } from 'react';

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
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    };
  }, []);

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
        clearLongPress();
        if (canSwipeOrSelect) {
          longPressTimerRef.current = setTimeout(() => {
            suppressClickRef.current = true;
            onLongPressSelect(item.id);
            touchOriginRef.current = null;
          }, 450);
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
          setSwipeRow({ id: item.id, dx: Math.min(dx, 108) });
        } else if (swipeRow?.id === item.id && dx <= 10) {
          setSwipeRow(null);
        }
      },
      onTouchEnd: () => {
        clearLongPress();
        if (swipeRow?.id === item.id && swipeRow.dx >= 72) {
          suppressClickRef.current = true;
          setSwipeRow(null);
          touchOriginRef.current = null;
          onSwipeVerify(item);
          return;
        }
        setSwipeRow(null);
        touchOriginRef.current = null;
      },
      onTouchCancel: () => {
        clearLongPress();
        setSwipeRow(null);
        touchOriginRef.current = null;
      },
      onClick: () => {
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          return;
        }
        onRowClick(item, rowIdx);
      },
    };
  }

  return { getRowTouchHandlers };
}
