'use client';

import type { CSSProperties, ReactNode } from 'react';

/** Fixed high-contrast print document tokens (intentionally theme-independent for physical paper). */
export const BPWI_COMPANY_ADDRESS =
  "Unit 1B–5B 2nd Floor, 5J's Commercial Building, Zone 7 Rd 8, Don Julio Subd., Pavia, Iloilo · Tel. (0917) 631-1427";

export const REPORT_BORDER = '1px solid #1e293b';
export const REPORT_BORDER_HEAVY = '1.5px solid #0f172a';
export const REPORT_BORDER_LIGHT = '1px solid #cbd5e1';
export const REPORT_ACCENT = '#0369a1';

export const REPORT_TABLE_STYLE: CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: 11,
};

export const REPORT_TH_STYLE: CSSProperties = {
  borderBottom: REPORT_BORDER,
  borderRight: REPORT_BORDER,
  padding: '4px 8px',
  background: '#f1f5f9',
  color: '#0f172a',
  fontWeight: 800,
  textAlign: 'left',
};

export const REPORT_TD_STYLE: CSSProperties = {
  borderBottom: REPORT_BORDER,
  borderRight: REPORT_BORDER,
  padding: '4px 8px',
  color: '#0f172a',
};

export const REPORT_SECTION_BAR_STYLE: CSSProperties = {
  background: '#e2e8f0',
  color: '#0f172a',
  padding: '5px 8px',
  fontWeight: 800,
  fontSize: 11.5,
  borderBottom: REPORT_BORDER,
};

export const REPORT_META_BOX_STYLE: CSSProperties = {
  border: REPORT_BORDER,
  padding: '8px 10px',
  background: '#f8fafc',
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: '4px 14px',
  fontSize: 11,
};

/** Calm Control Room print tokens (theme-independent for PDF & physical paper). */
export const PRINT_NAVY = '#0b2a45';
export const PRINT_TEAL = '#0f6e8c';
export const PRINT_INK = '#0e1726';
export const PRINT_MUTED = '#5a6272';
export const PRINT_SURFACE_TINT = '#f6f6f4';
export const PRINT_SURFACE_BAND = '#f1f1ee';
export const PRINT_HAIRLINE = '1px solid #d6d6d0';
export const PRINT_RULE_NAVY = '1.5px solid #0b2a45';

export const PRINT_TABLE_STYLE: CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: 11,
  fontVariantNumeric: 'tabular-nums',
};

export const PRINT_TH_STYLE: CSSProperties = {
  borderBottom: PRINT_RULE_NAVY,
  padding: '6px 8px',
  background: PRINT_SURFACE_BAND,
  color: PRINT_NAVY,
  fontWeight: 700,
  fontSize: 10,
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
  textAlign: 'left',
};

export const PRINT_TD_STYLE: CSSProperties = {
  borderBottom: PRINT_HAIRLINE,
  padding: '6px 8px',
  color: PRINT_INK,
  verticalAlign: 'top',
};

export const PRINT_META_GRID_STYLE: CSSProperties = {
  border: PRINT_HAIRLINE,
  borderRadius: 6,
  padding: '10px 12px',
  background: PRINT_SURFACE_TINT,
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: '5px 16px',
  fontSize: 11,
  color: PRINT_INK,
};

export const PRINT_CALLOUT_STYLE: CSSProperties = {
  border: PRINT_HAIRLINE,
  borderLeft: `3px solid ${PRINT_TEAL}`,
  borderRadius: 6,
  padding: '10px 12px',
  background: PRINT_SURFACE_TINT,
};

export type PrintStatusTone = 'ok' | 'warn' | 'danger' | 'info' | 'neutral';

const PRINT_DOT_COLOR: Record<PrintStatusTone, string> = {
  ok: '#16a34a',
  warn: '#d97706',
  danger: '#dc2626',
  info: '#0f6e8c',
  neutral: '#6b7280',
};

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
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'baseline',
        gap: 8,
        borderBottom: PRINT_HAIRLINE,
        paddingBottom: 4,
        marginBottom: 8,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
        <span
          style={{
            fontSize: 10.5,
            fontWeight: 700,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            color: PRINT_NAVY,
          }}
        >
          {title}
        </span>
        {subtitle && (
          <span style={{ fontSize: 10, color: PRINT_MUTED }}>{subtitle}</span>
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
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        background: PRINT_SURFACE_TINT,
        border: PRINT_HAIRLINE,
        borderRadius: 999,
        padding: '2px 8px',
        fontSize: 10,
        fontWeight: 600,
        color: PRINT_INK,
        whiteSpace: 'nowrap',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 6,
          height: 6,
          borderRadius: 999,
          background: PRINT_DOT_COLOR[tone],
          flexShrink: 0,
        }}
      />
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
  const isAccent = variant === 'accent';
  const isCompact = variant === 'compact';
  const isCalm = variant === 'calm';

  if (isCalm) {
    return (
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          borderBottom: PRINT_RULE_NAVY,
          paddingBottom: 10,
          gap: 14,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/bpwi-logo.png"
            alt="BP Waterworks, Inc."
            style={{ width: 48, height: 36, objectFit: 'contain' }}
          />
          <div>
            <div
              style={{
                fontSize: 9.5,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.07em',
                color: PRINT_TEAL,
              }}
            >
              {eyebrow || orgName || 'BP Waterworks, Inc.'}
            </div>
            {title && (
              <h1
                style={{
                  margin: '2px 0 0',
                  fontSize: 17,
                  fontWeight: 700,
                  color: PRINT_NAVY,
                  letterSpacing: '-0.015em',
                  lineHeight: 1.2,
                }}
              >
                {title}
              </h1>
            )}
            {subtitle && (
              <div style={{ fontSize: 9.5, color: PRINT_MUTED, marginTop: 2 }}>{subtitle}</div>
            )}
          </div>
        </div>

        <div
          style={{
            textAlign: 'right',
            fontVariantNumeric: 'tabular-nums',
            display: 'grid',
            gap: 2,
            justifyItems: 'end',
          }}
        >
          <div style={{ fontWeight: 700, fontSize: 12.5, color: PRINT_NAVY }}>{refCode}</div>
          {dateLabel && (
            <div style={{ color: PRINT_MUTED, fontSize: 10.5, fontWeight: 600 }}>{dateLabel}</div>
          )}
          {printedTs && (
            <div style={{ color: PRINT_MUTED, fontSize: 9.5 }}>Printed: {printedTs}</div>
          )}
          {rightSlot}
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: isAccent ? 'flex-end' : 'center',
        borderBottom: isCompact ? 'none' : isAccent ? `2px solid ${REPORT_ACCENT}` : '2px solid #0f172a',
        paddingBottom: isCompact ? 2 : isAccent ? 6 : eyebrow ? 12 : 10,
        marginBottom: isCompact || isAccent ? 0 : eyebrow ? 18 : 0,
        gap: 12,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: isAccent || isCompact ? 10 : 12 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/bpwi-logo.png"
          alt="BP Waterworks, Inc."
          style={{
            width: isCompact ? 44 : isAccent ? 48 : 52,
            height: isCompact ? 33 : isAccent ? 36 : 39,
            objectFit: 'contain',
          }}
        />
        <div>
          {eyebrow ? (
            <div
              style={{
                fontSize: isAccent ? 9 : 11,
                fontWeight: isAccent ? 800 : 700,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                color: isAccent ? REPORT_ACCENT : '#334155',
              }}
            >
              {eyebrow}
            </div>
          ) : (
            <div
              style={{
                fontWeight: 800,
                fontSize: isCompact ? 12.5 : 13,
                letterSpacing: isCompact ? '0.02em' : undefined,
              }}
            >
              {orgName || 'BP Waterworks, Inc.'}
            </div>
          )}

          {subtitle && (
            <div style={{ fontSize: isCompact ? 8.2 : 10, color: '#475569' }}>{subtitle}</div>
          )}

          {title && (
            <h1
              style={{
                margin: eyebrow ? 0 : '2px 0 0',
                fontSize: eyebrow ? (isAccent ? 15.5 : 19) : 15,
                fontWeight: 800,
                color: '#0f172a',
                textTransform: eyebrow ? 'uppercase' : undefined,
                letterSpacing: isAccent ? undefined : '0.03em',
              }}
            >
              {title}
            </h1>
          )}
        </div>
      </div>

      <div
        style={{
          textAlign: 'right',
          fontSize: isCompact ? 8.2 : 11,
          display: rightSlot ? 'grid' : undefined,
          gap: rightSlot ? 3 : undefined,
          justifyItems: rightSlot ? 'end' : undefined,
        }}
      >
        <div style={{ fontWeight: 800, fontSize: isCompact ? 10 : eyebrow && !isAccent ? 15 : 13.5 }}>
          {refCode}
        </div>
        {dateLabel && (
          <div style={{ color: isCompact || (eyebrow && !isAccent) ? '#475569' : undefined }}>
            {dateLabel}
          </div>
        )}
        {printedTs && (
          <div style={{ color: '#475569', fontSize: 10 }}>Printed: {printedTs}</div>
        )}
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
      <table style={{ width: '100%', borderCollapse: 'collapse', border: REPORT_BORDER_HEAVY }}>
        <thead>
          <tr>
            {entries.map((entry, idx) => (
              <th
                key={idx}
                style={{
                  background: '#f1f5f9',
                  color: '#0f172a',
                  fontWeight: 800,
                  fontSize: 9.5,
                  padding: '4px 6px',
                  border: REPORT_BORDER_LIGHT,
                  textAlign: 'left',
                }}
              >
                {entry.topLabel || entry.roleTitle}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            {entries.map((entry, idx) => (
              <td
                key={idx}
                style={{
                  fontSize: 9.5,
                  padding: '6px 8px',
                  border: REPORT_BORDER_LIGHT,
                  color: '#0f172a',
                  verticalAlign: 'top',
                  width: colPct,
                }}
              >
                <div
                  style={{
                    height: anyHasSignature ? 42 : 28,
                    borderBottom: '1px solid #0f172a',
                    marginBottom: 4,
                    display: 'grid',
                    placeItems: 'center',
                    paddingBottom: 2,
                  }}
                >
                  {entry.signatureUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={entry.signatureUrl}
                      alt={entry.signatureAlt || 'Signature'}
                      style={{ maxHeight: 32, maxWidth: '100%', objectFit: 'contain' }}
                    />
                  )}
                </div>
                <div style={{ fontWeight: 800, fontSize: 9.5, minHeight: 14 }}>{entry.printedName || '\u00A0'}</div>
                <div style={{ fontSize: 8.5, color: '#475569' }}>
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
  const emptyTextColor = isCalm ? PRINT_MUTED : '#94a3b8';
  const emptyFontSize = isCalm ? 10.5 : 11;

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${entries.length}, 1fr)`,
        alignItems: 'start',
        gap,
        marginTop,
        textAlign: 'center',
        fontSize,
      }}
    >
      {entries.map((entry, idx) => (
        <div key={idx}>
          {anyHasTopLabel && (
            <div
              style={
                isCalm
                  ? {
                      textAlign: 'left',
                      fontSize: 9.5,
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      letterSpacing: '0.05em',
                      color: PRINT_MUTED,
                      minHeight: 14,
                    }
                  : { textAlign: 'left', fontWeight: 700, minHeight: 14 }
              }
            >
              {entry.topLabel || '\u00A0'}
            </div>
          )}
          <div
            style={{
              minHeight: totalLineBoxHeight,
              borderBottom: isCalm ? `1px solid ${PRINT_NAVY}` : '1px solid #0f172a',
              marginBottom: isCalm ? 4 : entry.topLabel ? 0 : 4,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'flex-end',
              alignItems: 'center',
              paddingBottom: 2,
              fontWeight: isCalm ? 600 : entry.topLabel ? 800 : 600,
              color: isCalm ? PRINT_INK : undefined,
            }}
          >
            {anyHasSignature && anyHasPrintedName ? (
              !entry.printedName && entry.emptySignatureText ? (
                <div
                  style={{
                    height: totalLineBoxHeight - 2,
                    width: '100%',
                    display: 'flex',
                    alignItems: 'flex-end',
                    justifyContent: 'center',
                  }}
                >
                  {entry.signatureUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={entry.signatureUrl}
                      alt={entry.signatureAlt || 'Signature'}
                      style={{
                        maxHeight: Math.max(sigSlotHeight, totalLineBoxHeight - 6),
                        maxWidth: '100%',
                        objectFit: 'contain',
                      }}
                    />
                  ) : (
                    <span style={{ fontSize: emptyFontSize, color: emptyTextColor, fontWeight: 400 }}>
                      {entry.emptySignatureText}
                    </span>
                  )}
                </div>
              ) : (
                <>
                  <div
                    style={{
                      height: sigSlotHeight,
                      width: '100%',
                      display: 'flex',
                      alignItems: 'flex-end',
                      justifyContent: 'center',
                    }}
                  >
                    {entry.signatureUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={entry.signatureUrl}
                        alt={entry.signatureAlt || 'Signature'}
                        style={{ maxHeight: sigSlotHeight, maxWidth: '100%', objectFit: 'contain' }}
                      />
                    )}
                  </div>
                  <div style={{ minHeight: nameLineHeight, lineHeight: 1.35, marginTop: 2, width: '100%' }}>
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
                    style={{
                      maxHeight: Math.max(24, totalLineBoxHeight - 6),
                      maxWidth: '100%',
                      objectFit: 'contain',
                    }}
                  />
                )}
                {entry.printedName ? (
                  <span>{entry.printedName}</span>
                ) : !entry.signatureUrl && entry.emptySignatureText ? (
                  <span style={{ fontSize: emptyFontSize, color: emptyTextColor, fontWeight: 400 }}>
                    {entry.emptySignatureText}
                  </span>
                ) : null}
              </>
            )}
          </div>
          {entry.roleTitle && (
            isCalm ? <div style={{ fontWeight: 700, color: PRINT_NAVY }}>{entry.roleTitle}</div> : <b>{entry.roleTitle}</b>
          )}
          {entry.subtitle && (
            <div
              style={
                isCalm
                  ? { fontSize: Math.max(9.5, fontSize - 1.5), color: PRINT_MUTED, marginTop: 1 }
                  : {
                      fontSize: fontSize <= 9 ? 8.2 : Math.max(10, fontSize - 1),
                      fontWeight: fontSize <= 9 ? 700 : 400,
                      color: fontSize <= 9 ? '#0f172a' : '#475569',
                      marginTop: fontSize <= 9 ? 2 : 0,
                    }
              }
            >
              {entry.subtitle}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
