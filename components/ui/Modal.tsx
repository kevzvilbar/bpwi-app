'use client';

import { useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export interface ModalProps {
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

export function Modal({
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
}: ModalProps) {
  const overlayRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || busy) return;
      const allDialogs = document.querySelectorAll('.modal-overlay[role="dialog"]');
      if (allDialogs.length > 0 && allDialogs[allDialogs.length - 1] !== overlayRef.current) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  const sheetClass = `modal-sheet modal-sheet-flex modal-sheet-${size}`;
  const headerAndBody = (
    <>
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
      ref={overlayRef}
      className="modal-overlay no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      {asForm ? (
        <form className={sheetClass} onClick={(e) => e.stopPropagation()} onSubmit={onSubmit}>
          {headerAndBody}
        </form>
      ) : (
        <div className={sheetClass} onClick={(e) => e.stopPropagation()}>
          {headerAndBody}
        </div>
      )}
    </div>
  );

  if (typeof document === 'undefined') return overlay;
  return createPortal(overlay, document.body);
}
