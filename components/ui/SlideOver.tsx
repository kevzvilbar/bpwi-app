'use client';

import { useEffect, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export interface SlideOverProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  titleId: string;
  subtitle?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  busy?: boolean;
  asForm?: boolean;
  onSubmit?: (e: FormEvent) => void;
  footer?: ReactNode;
  children: ReactNode;
}

/** Right-aligned slide-over panel for focused record editing without inline table clutter. */
export function SlideOver({
  open,
  onClose,
  title,
  titleId,
  subtitle,
  size = 'md',
  busy = false,
  asForm = false,
  onSubmit,
  footer,
  children,
}: SlideOverProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  const panelClass = `slideover-panel slideover-${size}`;
  const content = (
    <>
      <div className="sheet-drag-handle" aria-hidden="true" />
      <div className="modal-header">
        <div>
          <h2 id={titleId} className="modal-title">
            {title}
          </h2>
          {subtitle && <div className="text-secondary-xs">{subtitle}</div>}
        </div>
        <button
          type="button"
          className="btn"
          onClick={() => !busy && onClose()}
          disabled={busy}
          aria-label="Close"
        >
          ✕
        </button>
      </div>
      <div className="modal-body">{children}</div>
      {footer && <div className="modal-footer">{footer}</div>}
    </>
  );

  const overlay = (
    <div
      className="drawer-overlay slideover-overlay no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      {asForm ? (
        <form className={panelClass} onClick={(e) => e.stopPropagation()} onSubmit={onSubmit}>
          {content}
        </form>
      ) : (
        <div className={panelClass} onClick={(e) => e.stopPropagation()}>
          {content}
        </div>
      )}
    </div>
  );

  // Render at <body> level: `.card` sets `contain: layout` + `container-type`, which turns any
  // card into the containing block for `position: fixed`, trapping the overlay inside the card
  // (clipped, offset, scrolling with the page) when a SlideOver is rendered inside one.
  if (typeof document === 'undefined') return overlay;
  return createPortal(overlay, document.body);
}
