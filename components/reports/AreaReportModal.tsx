'use client';

import { useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import {
  REPORT_AREAS,
  buildAreaReport,
  buildPaviaAreaOpsReport,
  buildWakeboardAreaOpsReport,
  nextPeriod,
  previousPeriod,
  resolveCustomPeriod,
  resolvePeriod,
  type AreaReport,
  type PeriodKind,
  type ReportAreaId,
  type ReportPeriod,
} from '@/lib/area-report';
import { fetchAreaReportBundle } from '@/lib/area-report-api';
import { DatePickerButton, SegmentedTabs } from '@/components/ui';
import AreaReportPrintSheet from '@/components/reports/AreaReportPrintSheet';

export interface AreaReportModalProps {
  open: boolean;
  onClose: () => void;
  orgId: string;
  orgName: string;
  userName: string;
  today: string;
  initialAnchorDate?: string;
}

function formatManilaGeneratedLabel(): string {
  try {
    return new Intl.DateTimeFormat('en-PH', {
      timeZone: 'Asia/Manila',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 16);
  }
}

export default function AreaReportModal({
  open,
  onClose,
  orgId,
  orgName,
  userName,
  today,
  initialAnchorDate,
}: AreaReportModalProps) {
  const defaultAnchor = initialAnchorDate && /^\d{4}-\d{2}-\d{2}$/.test(initialAnchorDate) ? initialAnchorDate : today;
  const [selectedAreas, setSelectedAreas] = useState<ReportAreaId[]>(['PAVIA']);
  const [periodKind, setPeriodKind] = useState<PeriodKind>('week');
  const [anchorDate, setAnchorDate] = useState<string>(defaultAnchor);
  const [customFrom, setCustomFrom] = useState<string>(() => resolvePeriod('week', defaultAnchor).start);
  const [customTo, setCustomTo] = useState<string>(() => defaultAnchor);
  const [includeCosts, setIncludeCosts] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [generated, setGenerated] = useState<{
    report: AreaReport;
    generatedLabel: string;
    includeCosts: boolean;
  } | null>(null);

  if (!open) return null;

  const activePeriod: ReportPeriod =
    periodKind === 'custom'
      ? resolveCustomPeriod(customFrom || defaultAnchor, customTo || defaultAnchor)
      : resolvePeriod(periodKind, anchorDate);

  function toggleArea(id: ReportAreaId) {
    setSelectedAreas((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function stepPeriod(dir: -1 | 1) {
    if (periodKind === 'custom') return;
    const stepped = dir < 0 ? previousPeriod(activePeriod) : nextPeriod(activePeriod);
    setAnchorDate(stepped.start);
  }

  function handleClose() {
    if (busy) return;
    setGenerated(null);
    setError(null);
    onClose();
  }

  async function handleGenerate() {
    if (selectedAreas.length === 0 || busy) return;
    setError(null);
    setBusy(true);
    try {
      const prev = previousPeriod(activePeriod);
      const includePavia = selectedAreas.includes('PAVIA');
      const includeWakeboard = selectedAreas.includes('WAKEBOARD');
      const bundle = await fetchAreaReportBundle(supabaseBrowser, {
        orgId,
        currentPeriod: activePeriod,
        previousPeriod: prev,
        includePavia,
        includeCosts,
      });

      if (bundle.error) {
        setError(`Could not generate Area Report: ${bundle.error}`);
        return;
      }

      const paviaOps = includePavia
        ? buildPaviaAreaOpsReport({
            currentPeriod: activePeriod,
            previousPeriod: prev,
            today,
            readings: bundle.readings,
            priorReading: bundle.priorReading,
            nextReading: bundle.nextReading,
            activities: bundle.data.activities,
            costRates: bundle.costRates,
            plantConfig: bundle.plantConfig,
            inventoryUnitCosts: bundle.inventoryUnitCosts,
            includeCosts,
          })
        : null;

      const wakeboardOps = includeWakeboard
        ? buildWakeboardAreaOpsReport({
            currentPeriod: activePeriod,
            previousPeriod: prev,
            activities: bundle.data.activities,
            catalog: bundle.catalog,
          })
        : null;

      const report = buildAreaReport({
        areas: selectedAreas,
        period: activePeriod,
        data: bundle.data,
        catalog: bundle.catalog,
        asOf: today,
        paviaOps,
        wakeboardOps,
      });

      setGenerated({
        report,
        generatedLabel: formatManilaGeneratedLabel(),
        includeCosts,
      });
    } finally {
      setBusy(false);
    }
  }

  if (generated) {
    return (
      <AreaReportPrintSheet
        report={generated.report}
        orgName={orgName}
        preparedBy={userName}
        generatedLabel={generated.generatedLabel}
        includeCosts={generated.includeCosts}
        onBackToOptions={() => setGenerated(null)}
        onClose={handleClose}
      />
    );
  }

  return (
    <div
      className="modal-overlay no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ar-modal-title"
      onClick={handleClose}
    >
      <div className="modal-sheet ar-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ar-modal-head">
          <div>
            <h2 id="ar-modal-title">Generate Area Report (PDF)</h2>
            <p className="ar-modal-sub">
              Weekly (Mon–Sun), monthly, or custom date roll-up across operations, PMs, JOs, WQ, and costs.
            </p>
          </div>
          <button type="button" className="btn btn-sm" onClick={handleClose} disabled={busy} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="ar-modal-body">
          <div className="ar-field">
            <div className="ar-field-head">
              <span>Areas ({selectedAreas.length} selected)</span>
              <span className="ar-link-actions">
                <button type="button" className="ar-text-btn" onClick={() => setSelectedAreas(REPORT_AREAS.map((a) => a.id))}>
                  All
                </button>
                <button type="button" className="ar-text-btn" onClick={() => setSelectedAreas([])}>
                  None
                </button>
              </span>
            </div>
            <div className="ar-area-pills" role="group" aria-label="Report areas">
              {REPORT_AREAS.map((area) => {
                const active = selectedAreas.includes(area.id);
                return (
                  <button
                    key={area.id}
                    type="button"
                    aria-pressed={active}
                    className={`ar-pill${active ? ' is-active' : ''}`}
                    onClick={() => toggleArea(area.id)}
                  >
                    {area.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="ar-field">
            <div className="ar-field-head">
              <span>Period</span>
            </div>
            <div className="ar-period-row">
              <SegmentedTabs
                ariaLabel="Report period type"
                size="sm"
                value={periodKind}
                onChange={(next) => setPeriodKind(next)}
                items={[
                  { id: 'week', label: 'Week' },
                  { id: 'month', label: 'Month' },
                  { id: 'custom', label: 'Custom Range' },
                ]}
              />
            </div>

            {periodKind !== 'custom' ? (
              <div className="ar-period-row">
                <div className="ar-period-nav">
                  <button type="button" className="btn btn-sm" onClick={() => stepPeriod(-1)} aria-label="Previous period">
                    ‹
                  </button>
                  <span>{activePeriod.label}</span>
                  <button type="button" className="btn btn-sm" onClick={() => stepPeriod(1)} aria-label="Next period">
                    ›
                  </button>
                </div>
                <DatePickerButton
                  value={anchorDate}
                  today={today}
                  onChange={setAnchorDate}
                  ariaLabel="Jump to date"
                />
              </div>
            ) : (
              <div className="ar-date-range">
                <label className="ar-date-label">
                  From date
                  <input
                    type="date"
                    className="input"
                    aria-label="From date"
                    value={customFrom}
                    onChange={(e) => setCustomFrom(e.target.value)}
                  />
                </label>
                <label className="ar-date-label">
                  To date
                  <input
                    type="date"
                    className="input"
                    aria-label="To date"
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                  />
                </label>
              </div>
            )}
          </div>

          <label className="ar-cost-toggle">
            <input
              type="checkbox"
              checked={includeCosts}
              onChange={(e) => setIncludeCosts(e.target.checked)}
            />
            <span>
              <strong>Include Production Cost (₱)</strong>
              <br />
              Shows chemical, bag filter, grid power, genset diesel, and cost per m³ (Manager &amp; Admin only).
            </span>
          </label>

          {error && <div className="bjo-error" role="alert">{error}</div>}
        </div>

        <div className="ar-modal-foot">
          <button type="button" className="btn" onClick={handleClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handleGenerate()}
            disabled={busy || selectedAreas.length === 0}
          >
            {busy ? 'Generating…' : 'Generate PDF Report'}
          </button>
        </div>
      </div>
    </div>
  );
}
