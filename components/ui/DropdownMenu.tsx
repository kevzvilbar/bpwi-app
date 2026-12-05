'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

export interface DropdownMenuItem {
  id: string;
  label: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  hidden?: boolean;
}

export interface DropdownMenuProps {
  label: ReactNode;
  ariaLabel?: string;
  align?: 'left' | 'right';
  size?: 'sm' | 'xs';
  items: ReadonlyArray<DropdownMenuItem>;
  className?: string;
}

/** Accessible action popover menu to keep secondary toolbar commands off the primary row. */
export function DropdownMenu({
  label,
  ariaLabel,
  align = 'right',
  size,
  items,
  className = '',
}: DropdownMenuProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const visibleItems = items.filter((item) => !item.hidden);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (visibleItems.length === 0) return null;

  return (
    <div ref={wrapRef} className={['ui-dropdown', className].filter(Boolean).join(' ')}>
      <button
        ref={triggerRef}
        type="button"
        className={`btn${size ? ` btn-${size}` : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((prev) => !prev)}
      >
        {label}
      </button>
      {open && (
        <div
          role="menu"
          className={`card ui-dropdown-menu${align === 'left' ? ' align-left' : ' align-right'}`}
        >
          {visibleItems.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              className={`ui-dropdown-item${item.danger ? ' is-danger' : ''}`}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
