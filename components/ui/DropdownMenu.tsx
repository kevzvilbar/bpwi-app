'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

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

function computeDropdownCoords(
  triggerRect: DOMRect,
  align: 'left' | 'right',
  measuredWidth: number,
  measuredHeight: number,
) {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
  const minWidth = Math.max(170, Math.round(triggerRect.width));
  const menuWidth = Math.max(measuredWidth, minWidth);
  const rawLeft = align === 'left' ? triggerRect.left : triggerRect.right - menuWidth;
  const left = Math.round(Math.max(8, Math.min(rawLeft, Math.max(8, vw - menuWidth - 8))));
  const belowTop = triggerRect.bottom + 4;
  const aboveTop = triggerRect.top - 4 - measuredHeight;
  const top = belowTop + measuredHeight > vh - 8 && aboveTop >= 8 ? Math.round(aboveTop) : Math.round(belowTop);
  return { top, left, minWidth };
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
  const [coords, setCoords] = useState({ top: 4, left: 8, minWidth: 170 });
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const visibleItems = items.filter((item) => !item.hidden);

  useLayoutEffect(() => {
    if (!open) return;
    const reposition = () => {
      const triggerEl = triggerRef.current;
      const menuEl = menuRef.current;
      if (!triggerEl || !menuEl) return;
      const triggerRect = triggerEl.getBoundingClientRect();
      const menuRect = menuEl.getBoundingClientRect();
      const estimatedH = visibleItems.length * 36 + 14;
      const next = computeDropdownCoords(
        triggerRect,
        align,
        menuRect.width || 170,
        menuRect.height || estimatedH,
      );
      menuEl.style.top = `${next.top}px`;
      menuEl.style.left = `${next.left}px`;
      menuEl.style.minWidth = `${next.minWidth}px`;
    };
    reposition();
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [align, open, visibleItems.length]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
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

  const menuEl = open ? (
    <div
      ref={menuRef}
      role="menu"
      className="card ui-dropdown-menu is-portal"
      style={{ top: coords.top, left: coords.left, minWidth: coords.minWidth }}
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
  ) : null;

  return (
    <div ref={wrapRef} className={['ui-dropdown', className].filter(Boolean).join(' ')}>
      <button
        ref={triggerRef}
        type="button"
        className={`btn${size ? ` btn-${size}` : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => {
          setOpen((prev) => {
            const nextOpen = !prev;
            if (nextOpen && triggerRef.current) {
              setCoords(
                computeDropdownCoords(
                  triggerRef.current.getBoundingClientRect(),
                  align,
                  170,
                  visibleItems.length * 36 + 14,
                ),
              );
            }
            return nextOpen;
          });
        }}
      >
        {label}
      </button>
      {menuEl && (typeof document !== 'undefined' ? createPortal(menuEl, document.body) : menuEl)}
    </div>
  );
}
