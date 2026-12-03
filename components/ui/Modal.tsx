'use client';

import type { FormEvent, ReactNode } from 'react';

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

  return (
    <div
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
}
