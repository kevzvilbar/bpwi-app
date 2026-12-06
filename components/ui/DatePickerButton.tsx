'use client';

import { useRef } from 'react';
import { formatPrintDate, formatShortDayDate } from '@/lib/date';

export interface DatePickerButtonProps {
  value: string;
  today?: string;
  onChange: (date: string) => void;
  ariaLabel?: string;
  className?: string;
  showYear?: boolean;
}

/**
 * Displays a unified calendar date label ("Sun, 6 Dec") over a native <input type="date"> picker.
 */
export function DatePickerButton({
  value,
  today,
  onChange,
  ariaLabel = 'Select date',
  className = '',
  showYear = false,
}: DatePickerButtonProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const differsYear = Boolean(today && value && today.slice(0, 4) !== value.slice(0, 4));
  const label = showYear || differsYear ? formatPrintDate(value) : formatShortDayDate(value);

  const openPicker = () => {
    const el = inputRef.current as (HTMLInputElement & { showPicker?: () => void }) | null;
    if (!el) return;
    try {
      el.showPicker?.();
    } catch {
      el.focus();
    }
  };

  return (
    <span className={['month-picker-btn date-picker-btn', className].filter(Boolean).join(' ')} onClick={openPicker}>
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        style={{ color: 'var(--text-secondary)', flexShrink: 0 }}
      >
        <rect x="3" y="4" width="18" height="18" rx="2" />
        <line x1="16" y1="2" x2="16" y2="6" />
        <line x1="8" y1="2" x2="8" y2="6" />
        <line x1="3" y1="10" x2="21" y2="10" />
      </svg>
      <span aria-hidden="true">{label}</span>
      <span aria-hidden="true" style={{ fontSize: 10, color: 'var(--text-secondary)' }}>▾</span>
      <input
        ref={inputRef}
        type="date"
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => {
          if (e.target.value) onChange(e.target.value);
        }}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          opacity: 0,
          cursor: 'pointer',
          border: 0,
          margin: 0,
        }}
      />
    </span>
  );
}
