'use client';

import {
  INCIDENT_DEFAULT_LOCATION,
  INCIDENT_FORM_CODE,
  INCIDENT_FORM_TITLE,
  INCIDENT_SECTIONS,
  formatIncidentPrintDate,
  formatIncidentPrintTime,
  incidentRuleCount,
  normalizeRuledText,
  type IncidentReportRow,
} from '@/lib/incident-reports';
import { resolveActivityPhotoUrl } from '@/lib/activity-media';

export interface IncidentReportPrintSheetProps {
  report: IncidentReportRow;
  includePhotos?: boolean;
}

export default function IncidentReportPrintSheet({
  report,
  includePhotos = false,
}: IncidentReportPrintSheetProps) {
  const formattedDate = formatIncidentPrintDate(report.incident_date);
  const formattedTime = formatIncidentPrintTime(report.incident_time);
  const locationText = (report.location || INCIDENT_DEFAULT_LOCATION).trim();
  const showPreparedSignature =
    report.status !== 'draft' && Boolean(report.prepared_signature_data);
  const showNotedSignature =
    report.status === 'noted' && Boolean(report.noted_signature_data);
  const preparedName = report.status === 'draft' ? '' : (report.prepared_by_name || '').trim();
  const notedName = report.status === 'noted' ? (report.noted_by_name || '').trim() : '';

  const resolvedPhotos = (report.photo_urls ?? []).map((url, idx) => ({
    key: report.photo_storage_paths?.[idx] || `${url}-${idx}`,
    src: resolveActivityPhotoUrl(url, report.photo_storage_paths?.[idx]),
    index: idx + 1,
  }));

  return (
    <div className="bphrd-sheet-wrap">
      <article className="bphrd-sheet" aria-label="BPHRD-F-0043 Incident Report Form">
        <header className="bphrd-header">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/bpwi-logo.svg"
            alt="BP Waterworks, Inc."
            className="bphrd-logo"
          />
          <h1 className="bphrd-title">{INCIDENT_FORM_TITLE}</h1>
          <div aria-hidden="true" />
        </header>

        <div className="bphrd-meta-block">
          <div className="bphrd-field-row">
            <div className="bphrd-field bphrd-field-grow">
              <span className="bphrd-label">NAME OF INVOLVED EMPLOYEES:</span>
              <span className="bphrd-underline">{report.involved_employees || '\u00A0'}</span>
            </div>
            <div className="bphrd-field bphrd-field-pos">
              <span className="bphrd-label">POSITION:</span>
              <span className="bphrd-underline">{report.position || '\u00A0'}</span>
            </div>
          </div>

          <div className="bphrd-field-row">
            <div className="bphrd-field bphrd-field-grow">
              <span className="bphrd-label">DIV. / DEPT:</span>
              <span className="bphrd-underline">{report.division_dept || '\u00A0'}</span>
            </div>
            <div className="bphrd-field bphrd-field-grow">
              <span className="bphrd-label">IMMEDIATE SUPERIOR:</span>
              <span className="bphrd-underline">{report.immediate_superior || '\u00A0'}</span>
            </div>
          </div>
        </div>

        <p className="bphrd-desc-heading">DESCRIPTION OF INCIDENT:</p>

        <div className="bphrd-field-row bphrd-desc-row">
          <div className="bphrd-field bphrd-field-loc">
            <span className="bphrd-label">LOCATION:</span>
            <span className="bphrd-underline">{locationText || '\u00A0'}</span>
          </div>
          <div className="bphrd-field bphrd-field-date">
            <span className="bphrd-label">DATE:</span>
            <span className="bphrd-underline">{formattedDate || '\u00A0'}</span>
          </div>
          <div className="bphrd-field bphrd-field-time">
            <span className="bphrd-label">TIME:</span>
            <span className="bphrd-underline">{formattedTime || '\u00A0'}</span>
          </div>
        </div>

        {INCIDENT_SECTIONS.map((sec) => {
          const text = normalizeRuledText(report[sec.key]);
          return (
            <section key={sec.key} className="bphrd-section">
              <p className="bphrd-section-heading">
                {sec.label} {sec.prompt}
              </p>
              {/* The text wraps at the full width of the line; the rules are drawn behind it and clipped to its height. */}
              <div className="bphrd-ruled" data-min-lines={sec.minLines}>
                <div className="bphrd-ruled__rules" aria-hidden="true">
                  {Array.from({ length: incidentRuleCount(text, sec.minLines) }, (_, i) => (
                    <i key={i} />
                  ))}
                </div>
                <div className="bphrd-ruled__text">{text}</div>
              </div>
            </section>
          );
        })}

        <div className="bphrd-form-code">{INCIDENT_FORM_CODE}</div>

        <div className="bphrd-signatures">
          <div className="bphrd-sign-block">
            <div className="bphrd-sign-heading">PREPARED BY:</div>
            <div className="bphrd-sign-stage">
              {showPreparedSignature && report.prepared_signature_data && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={report.prepared_signature_data}
                  alt={`${preparedName || 'Prepared by'} signature`}
                  className="bphrd-sign-img"
                />
              )}
              <span className="bphrd-sign-name">{preparedName || '\u00A0'}</span>
            </div>
            <div className="bphrd-sign-caption">PRINT NAME &amp; SIGNATURE</div>
          </div>

          <div className="bphrd-sign-block">
            <div className="bphrd-sign-heading">NOTED BY:</div>
            <div className="bphrd-sign-stage">
              {showNotedSignature && report.noted_signature_data && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={report.noted_signature_data}
                  alt={`${notedName || 'Noted by'} signature`}
                  className="bphrd-sign-img"
                />
              )}
              <span className="bphrd-sign-name">{notedName || '\u00A0'}</span>
            </div>
            <div className="bphrd-sign-caption">PRINT NAME &amp; SIGNATURE</div>
          </div>
        </div>
      </article>

      {includePhotos && resolvedPhotos.length > 0 && (
        <article
          className="bphrd-sheet bphrd-annex-page"
          aria-label="BPHRD-F-0043 Photo Evidence Annex"
        >
          <header className="bphrd-header">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/bpwi-logo.svg"
              alt="BP Waterworks, Inc."
              className="bphrd-logo"
            />
            <h2 className="bphrd-title">INCIDENT PHOTO EVIDENCE</h2>
            <div className="bphrd-form-code">{INCIDENT_FORM_CODE}</div>
          </header>

          <p className="bphrd-annex-sub">
            <strong>Involved:</strong> {report.involved_employees || '—'} ·{' '}
            <strong>Location:</strong> {locationText} ·{' '}
            <strong>Date:</strong> {formattedDate || '—'}
            {formattedTime ? ` (${formattedTime})` : ''}
          </p>

          <div className="bphrd-annex-grid">
            {resolvedPhotos.map((ph) => (
              <figure key={ph.key} className="bphrd-annex-figure">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={ph.src}
                  alt={`Incident evidence photo ${ph.index}`}
                  className="bphrd-annex-img"
                />
                <figcaption className="bphrd-annex-cap">
                  Photo {ph.index} of {resolvedPhotos.length}
                </figcaption>
              </figure>
            ))}
          </div>
        </article>
      )}
    </div>
  );
}
