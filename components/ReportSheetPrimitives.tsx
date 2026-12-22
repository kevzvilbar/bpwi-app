'use client';

import Image from 'next/image';
import type { CSSProperties, ReactNode } from 'react';

/** Fixed high-contrast print document tokens (intentionally theme-independent for physical paper). */
export const BPWI_COMPANY_ADDRESS =
  "Unit 1B–5B 2nd Floor, 5J's Commercial Building, Zone 7 Rd 8, Don Julio Subd., Pavia, Iloilo · Tel. (0917) 631-1427";

export const REPORT_BORDER = '1px solid #1e293b';
export const REPORT_BORDER_HEAVY = '1.5px solid #0f172a';
export const REPORT_SECTION_BAR_STYLE: CSSProperties = {
  background: '#e2e8f0',
  color: '#0f172a',
  padding: '5px 8px',
  fontWeight: 800,
  fontSize: 11.5,
  borderBottom: REPORT_BORDER,
};

export type PrintStatusTone = 'ok' | 'warn' | 'danger' | 'info' | 'neutral';

/** Calm hairline section divider with uppercase navy eyebrow and optional right slot. */
export function PrintSectionHeader({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle?: string;
  right?: ReactNode;
}) {
  return (
    <div className="paper-section">
      <div className="paper-section-heading">
        <span className="paper-section-title">
          {title}
        </span>
        {subtitle && (
          <span className="paper-section-subtitle">{subtitle}</span>
        )}
      </div>
      {right}
    </div>
  );
}

/** Subtle dot + hairline bordered status pill for print sheets. */
export function PrintStatusTag({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: PrintStatusTone;
}) {
  return (
    <span className="paper-status" data-tone={tone}>
      <span aria-hidden="true" className="paper-status-dot" />
      {label}
    </span>
  );
}

export function formatReportPrintedTs(ts: string | null | undefined): string {
  if (!ts) return 'N/A';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d);
}

export interface ReportLetterheadProps {
  orgName: string;
  title?: string;
  eyebrow?: string;
  subtitle?: string;
  refCode: string;
  dateLabel?: string;
  printedTs?: string;
  rightSlot?: ReactNode;
  variant?: 'standard' | 'accent' | 'compact' | 'calm';
}

/** Shared BPWI letterhead with logo, organization name/subtitle, and document reference block. */
export function ReportLetterhead({
  orgName,
  title,
  eyebrow,
  subtitle,
  refCode,
  dateLabel,
  printedTs,
  rightSlot,
  variant = 'standard',
}: ReportLetterheadProps) {
  const calm = variant === 'calm';
  const caption = subtitle && <div className="paper-subtitle">{subtitle}</div>;

  return (
    <div className="paper-letterhead" data-variant={variant} data-eyebrow={Boolean(eyebrow)}>
      <div className="paper-brand">
        <Image src="/bpwi-logo.png" alt="BP Waterworks, Inc." className="paper-logo" width={52} height={39} unoptimized loading="eager" />
        <div>
          <div className={calm || eyebrow ? 'paper-eyebrow' : 'paper-org'}>
            {eyebrow || orgName || 'BP Waterworks, Inc.'}
          </div>
          {!calm && caption}
          {title && <h1 className="paper-title">{title}</h1>}
          {calm && caption}
        </div>
      </div>
      <div className="paper-reference" data-slot={Boolean(rightSlot)}>
        <div className="paper-code">{refCode}</div>
        {dateLabel && <div className="paper-date">{dateLabel}</div>}
        {printedTs && <div className="paper-timestamp">Printed: {printedTs}</div>}
        {rightSlot}
      </div>
    </div>
  );
}

export interface ReportSignatureEntry {
  topLabel?: string;
  printedName?: string | null;
  signatureUrl?: string | null;
  signatureAlt?: string;
  emptySignatureText?: string;
  roleTitle: string;
  subtitle?: string;
}

export interface ReportSignatureGridProps {
  entries: ReportSignatureEntry[];
  variant?: 'underline' | 'boxed' | 'calm';
  lineHeight?: number;
  gap?: number;
  marginTop?: number;
  fontSize?: number;
}

/** Shared multi-column signatory block for print forms (underline or boxed table layout). */
export function ReportSignatureGrid({
  entries,
  variant = 'underline',
  lineHeight = 34,
  gap = 28,
  marginTop = 22,
  fontSize = 11,
}: ReportSignatureGridProps) {
  const anyHasSignature = entries.some((e) => Boolean(e.signatureUrl));
  const anyHasTopLabel = entries.some((e) => Boolean(e.topLabel));
  const anyHasPrintedName = entries.some((e) => Boolean(e.printedName?.trim()));
  const sigSlotHeight = fontSize <= 9 ? 20 : Math.max(30, Math.min(38, lineHeight));
  const nameLineHeight = Math.ceil(fontSize * 1.45);
  const totalLineBoxHeight = anyHasSignature
    ? anyHasPrintedName
      ? sigSlotHeight + nameLineHeight + 2
      : Math.max(lineHeight, sigSlotHeight + 4)
    : lineHeight;

  if (variant === 'boxed') {
    const colPct = `${(100 / Math.max(1, entries.length)).toFixed(2)}%`;
    return (
      <table className="paper-signature-boxes">
        <thead>
          <tr>
            {entries.map((entry, idx) => (
              <th key={idx} className="paper-box-heading">
                {entry.topLabel || entry.roleTitle}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            {entries.map((entry, idx) => (
              <td key={idx} className="paper-box-cell" style={{ width: colPct }}>
                <div className="paper-box-line" style={{ height: anyHasSignature ? 42 : 28 }}>
                  {entry.signatureUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={entry.signatureUrl}
                      alt={entry.signatureAlt || 'Signature'}
                      className="paper-box-image"
                    />
                  )}
                </div>
                <div className="paper-box-name">{entry.printedName || '\u00A0'}</div>
                <div className="paper-box-caption">
                  {entry.subtitle || entry.roleTitle}
                </div>
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    );
  }

  const isCalm = variant === 'calm';

  return (
    <div
      className="paper-signatures"
      data-variant={variant}
      data-small={fontSize <= 9}
      style={{
        gridTemplateColumns: `repeat(${entries.length}, 1fr)`,
        gap,
        marginTop,
        fontSize,
        '--signature-slot': `${sigSlotHeight}px`,
        '--signature-name': `${nameLineHeight}px`,
        '--signature-height': `${totalLineBoxHeight}px`,
        '--signature-subtitle': `${isCalm ? Math.max(9.5, fontSize - 1.5) : fontSize <= 9 ? 8.2 : Math.max(10, fontSize - 1)}px`,
      } as CSSProperties}
    >
      {entries.map((entry, idx) => (
        <div key={idx}>
          {anyHasTopLabel && (
            <div className="paper-signature-label">
              {entry.topLabel || '\u00A0'}
            </div>
          )}
          <div
            className="paper-signature-line"
            data-labeled={Boolean(entry.topLabel)}
            style={{ minHeight: totalLineBoxHeight }}
          >
            {anyHasSignature && anyHasPrintedName ? (
              !entry.printedName && entry.emptySignatureText ? (
                <div className="paper-signature-slot paper-signature-slot-full">
                  {entry.signatureUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={entry.signatureUrl}
                      alt={entry.signatureAlt || 'Signature'}
                      className="paper-signature-image-full"
                    />
                  ) : (
                    <span className="paper-signature-empty">
                      {entry.emptySignatureText}
                    </span>
                  )}
                </div>
              ) : (
                <>
                  <div className="paper-signature-slot">
                    {entry.signatureUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={entry.signatureUrl}
                        alt={entry.signatureAlt || 'Signature'}
                        className="paper-signature-image"
                      />
                    )}
                  </div>
                  <div className="paper-signature-name">
                    {entry.printedName || '\u00A0'}
                  </div>
                </>
              )
            ) : (
              <>
                {entry.signatureUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={entry.signatureUrl}
                    alt={entry.signatureAlt || 'Signature'}
                    className="paper-signature-image-solo"
                  />
                )}
                {entry.printedName ? (
                  <span>{entry.printedName}</span>
                ) : !entry.signatureUrl && entry.emptySignatureText ? (
                  <span className="paper-signature-empty">
                    {entry.emptySignatureText}
                  </span>
                ) : null}
              </>
            )}
          </div>
          {entry.roleTitle && (
            isCalm ? <div className="paper-signature-role">{entry.roleTitle}</div> : <b>{entry.roleTitle}</b>
          )}
          {entry.subtitle && (
            <div className="paper-signature-subtitle">
              {entry.subtitle}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
