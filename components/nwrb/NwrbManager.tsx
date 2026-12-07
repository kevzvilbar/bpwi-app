'use client';

import { Fragment, useCallback, useMemo, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { getErrorMessage } from '@/lib/error-utils';
import type { PmLocationRow } from '@/lib/pm-locations';
import {
  buildNwrbQuarterCsv,
  buildNwrbTwelveMonthRows,
  computeGrantedPeriodVolumeM3,
  computeGrantUtilizationPct,
  derivePaviaMonthlyReadingsFromDaily,
  evaluateMeterReplacementNotice,
  formatNwrbNumber,
  isMissingNwrbSchemaError,
  resolveNwrbPeriod,
  resolveNwrbQuarterForMonth,
  type NwrbMeterReplacementRow,
  type NwrbMonthlyReadingRow,
  type NwrbPeriodKey,
  type NwrbPermitteeProfile,
  type NwrbQuarterlySubmissionRow,
  type NwrbSourceRow,
  type NwrbSubmissionStatus,
  type PaviaDailySnapshotForNwrb,
} from '@/lib/nwrb-extraction';
import {
  NWRB_EXTRA_PROFILE_COLUMNS,
  NWRB_SOURCE_COLUMNS,
  NWRB_SOURCE_COLUMNS_LEGACY,
  groupSourcesByProfile,
  isMissingNwrbProfileSchemaError,
  orderSourcesByProfile,
  resolveSourcePermittee,
  type NwrbExtraPermitteeProfile,
} from '@/lib/nwrb-profiles';
import { AlertBanner, Badge, EmptyState, PageHeader, SlideOver, StatCard } from '@/components/ui';
import NwrbSourceSetupModal from '@/components/nwrb/NwrbSourceSetupModal';
import NwrbBatchReadingModal from '@/components/nwrb/NwrbBatchReadingModal';
import NwrbMeterReplacementModal from '@/components/nwrb/NwrbMeterReplacementModal';
import NwrbPrintModal from '@/components/nwrb/NwrbPrintModal';

export interface NwrbManagerProps {
  orgId: string;
  userId: string;
  userName: string;
  userJobTitle: string;
  userSignatureData?: string | null;
  today: string;
  canManage: boolean;
  canLogReadings: boolean;
  schemaMissing: boolean;
  initialError?: string;
  pmLocations: PmLocationRow[];
  initialPermittee: NwrbPermitteeProfile;
  initialProfiles: NwrbExtraPermitteeProfile[];
  initialSources: NwrbSourceRow[];
  initialReadings: NwrbMonthlyReadingRow[];
  initialReplacements: NwrbMeterReplacementRow[];
  initialSubmissions: NwrbQuarterlySubmissionRow[];
  initialPaviaDailyReadings: PaviaDailySnapshotForNwrb[];
}

const QUARTER_OPTIONS: Array<{ key: NwrbPeriodKey; label: string; shortLabel: string }> = [
  { key: 'Q1', label: 'Q1 (Jan–Mar)', shortLabel: 'Q1 · Jan–Mar' },
  { key: 'Q2', label: 'Q2 (Apr–Jun)', shortLabel: 'Q2 · Apr–Jun' },
  { key: 'Q3', label: 'Q3 (Jul–Sep)', shortLabel: 'Q3 · Jul–Sep' },
  { key: 'Q4', label: 'Q4 (Oct–Dec)', shortLabel: 'Q4 · Oct–Dec' },
  { key: 'YTD', label: 'Full Year', shortLabel: 'Full Year' },
  { key: 'CUSTOM', label: 'Custom Range', shortLabel: 'Custom' },
];

export default function NwrbManager(p: NwrbManagerProps) {
  const defaultYear = Number(p.today.slice(0, 4)) || 2026;
  const defaultQuarter = resolveNwrbQuarterForMonth(Number(p.today.slice(5, 7)) || 1);

  const [year, setYear] = useState<number>(defaultYear);
  const [periodKey, setPeriodKey] = useState<NwrbPeriodKey>(defaultQuarter);
  const [customStart, setCustomStart] = useState<string>(`${defaultYear}-01-01`);
  const [customEnd, setCustomEnd] = useState<string>(p.today);
  const [kindFilter, setKindFilter] = useState<'all' | 'groundwater' | 'surfacewater'>('all');

  const [permittee, setPermittee] = useState<NwrbPermitteeProfile>(p.initialPermittee);
  const [profiles, setProfiles] = useState<NwrbExtraPermitteeProfile[]>(p.initialProfiles);
  const [sources, setSources] = useState<NwrbSourceRow[]>(p.initialSources);
  const [readings, setReadings] = useState<NwrbMonthlyReadingRow[]>(p.initialReadings);
  const [replacements, setReplacements] = useState<NwrbMeterReplacementRow[]>(p.initialReplacements);
  const [submissions, setSubmissions] = useState<NwrbQuarterlySubmissionRow[]>(p.initialSubmissions);
  const [paviaDaily, setPaviaDaily] = useState<PaviaDailySnapshotForNwrb[]>(p.initialPaviaDailyReadings);

  const [schemaMissing, setSchemaMissing] = useState<boolean>(p.schemaMissing);
  const [busy, setBusy] = useState<boolean>(false);
  const [errMsg, setErrMsg] = useState<string>(p.initialError ?? '');
  const [infoMsg, setInfoMsg] = useState<string>('');

  const [setupOpen, setSetupOpen] = useState<boolean>(false);
  const [setupSourceId, setSetupSourceId] = useState<string | null>(null);
  const [batchOpen, setBatchOpen] = useState<boolean>(false);
  const [batchSourceId, setBatchSourceId] = useState<string | null>(null);
  const [swapOpen, setSwapOpen] = useState<boolean>(false);
  const [swapSourceId, setSwapSourceId] = useState<string | null>(null);
  const [printIds, setPrintIds] = useState<string[] | null>(null);
  const [moreOpen, setMoreOpen] = useState<boolean>(false);

  const period = useMemo(
    () => resolveNwrbPeriod(year, periodKey, customStart, customEnd),
    [customEnd, customStart, periodKey, year],
  );

  const reloadData = useCallback(async (targetYear = year) => {
    setBusy(true);
    setErrMsg('');
    try {
      const sb = supabaseBrowser();
      const [permRes, srcResNew, readRes, repRes, subRes, paviaRes, profilesRes] = await Promise.all([
        sb
          .from('nwrb_permittee_profile')
          .select('organization_id, permittee_name, mailing_address, contact_person, email, tel_nos, mobile_nos, fax_nos, default_prepared_by_name, default_prepared_by_title, default_submitted_by_name, default_submitted_by_title, updated_at')
          .eq('organization_id', p.orgId)
          .maybeSingle(),
        sb
          .from('nwrb_sources')
          .select(NWRB_SOURCE_COLUMNS)
          .eq('organization_id', p.orgId)
          .order('sort_order')
          .order('source_name'),
        sb
          .from('nwrb_monthly_readings')
          .select('id, organization_id, source_id, reading_year, reading_month, reading_date, initial_m3, final_m3, consumption_m3, data_source, activity_id, photo_url, notes, logged_by, verified_by, verified_at')
          .eq('organization_id', p.orgId)
          .in('reading_year', [targetYear - 1, targetYear]),
        sb
          .from('nwrb_meter_replacements')
          .select('id, organization_id, source_id, date_replaced, old_serial_no, old_final_reading_m3, new_serial_no, new_initial_reading_m3, reported_to_nwrb_at, notes')
          .eq('organization_id', p.orgId)
          .order('date_replaced', { ascending: false }),
        sb
          .from('nwrb_quarterly_submissions')
          .select('id, organization_id, source_id, report_year, period_key, period_start, period_end, status, nwrb_ref_no, submitted_date, prepared_by, prepared_by_name, prepared_by_title, prepared_signature_data, submitted_by, submitted_by_name, submitted_by_title, submitted_signature_data, include_digital_signatures, notes')
          .eq('organization_id', p.orgId)
          .eq('report_year', targetYear),
        sb
          .from('pavia_plant_daily_readings')
          .select('reading_date, intake_raw_m3, pre_mmf_m3, distribution_m3, meter_reset_flags')
          .eq('organization_id', p.orgId)
          .gte('reading_date', `${targetYear - 1}-12-01`)
          .lte('reading_date', `${targetYear}-12-31`)
          .order('reading_date'),
        sb
          .from('nwrb_permittee_profiles')
          .select(NWRB_EXTRA_PROFILE_COLUMNS)
          .eq('organization_id', p.orgId)
          .order('sort_order')
          .order('profile_name'),
      ]);
      // Before migration 064 the profile column does not exist: fall back to the legacy column list.
      const srcRes = isMissingNwrbProfileSchemaError(srcResNew.error)
        ? await sb
            .from('nwrb_sources')
            .select(NWRB_SOURCE_COLUMNS_LEGACY)
            .eq('organization_id', p.orgId)
            .order('sort_order')
            .order('source_name')
        : srcResNew;

      if (srcRes.error && isMissingNwrbSchemaError(srcRes.error)) {
        setSchemaMissing(true);
        return;
      }
      const firstErr = permRes.error || srcRes.error || readRes.error || repRes.error || subRes.error;
      if (firstErr) throw firstErr;

      if (permRes.data) setPermittee(permRes.data as NwrbPermitteeProfile);
      setSources((srcRes.data ?? []) as unknown as NwrbSourceRow[]);
      setProfiles(profilesRes.error ? [] : ((profilesRes.data ?? []) as unknown as NwrbExtraPermitteeProfile[]));
      setReadings((readRes.data ?? []) as NwrbMonthlyReadingRow[]);
      setReplacements((repRes.data ?? []) as NwrbMeterReplacementRow[]);
      setSubmissions((subRes.data ?? []) as NwrbQuarterlySubmissionRow[]);
      if (!paviaRes.error && paviaRes.data) {
        setPaviaDaily(paviaRes.data as PaviaDailySnapshotForNwrb[]);
      }
    } catch (err: unknown) {
      setErrMsg(getErrorMessage(err, 'Failed to load NWRB records.'));
    } finally {
      setBusy(false);
    }
  }, [p.orgId, year]);

  const activeSources = useMemo(
    () =>
      orderSourcesByProfile(
        sources.filter((s) => {
          if (!s.is_active) return false;
          if (kindFilter !== 'all' && s.source_kind !== kindFilter) return false;
          return true;
        }),
        permittee,
        profiles,
      ),
    [kindFilter, permittee, profiles, sources],
  );

  const profileLabelBySourceId = useMemo(() => {
    const labels = new Map<string, string>();
    for (const g of groupSourcesByProfile(activeSources, permittee, profiles)) {
      for (const s of g.sources) labels.set(s.id, g.label);
    }
    return labels;
  }, [activeSources, permittee, profiles]);
  const showProfileHeaders = profiles.length > 0 && new Set(profileLabelBySourceId.values()).size > 1;

  const priorDecBySourceId = useMemo(() => {
    const map = new Map<string, number | null>();
    for (const r of readings) {
      if (r.reading_year === year - 1 && r.reading_month === 12) {
        map.set(r.source_id, r.final_m3 ?? null);
      }
    }
    return map;
  }, [readings, year]);

  const rowsBySource = useMemo(() => {
    const subMap = new Map(
      submissions
        .filter((s) => s.report_year === year && s.period_key === periodKey)
        .map((s) => [s.source_id, s]),
    );
    return activeSources.map((src) => {
      const monthRows = buildNwrbTwelveMonthRows({
        sourceId: src.id,
        year,
        includedMonths: period.includedMonths,
        readings,
        replacements,
        priorDecFinalM3: priorDecBySourceId.get(src.id) ?? null,
      });
      const periodRows = monthRows.filter((r) => r.inSelectedPeriod);
      const totalM3 = periodRows.reduce((sum, r) => sum + (r.consumptionM3 ?? 0), 0);
      const filledCount = periodRows.filter((r) => r.consumptionM3 !== null || r.finalM3 !== null).length;
      const grantedMaxM3 = computeGrantedPeriodVolumeM3(src.granted_lps, period.dayCount);
      const utilPct = computeGrantUtilizationPct(totalM3, grantedMaxM3);
      const submission = subMap.get(src.id) ?? null;

      return {
        source: src,
        monthRows,
        periodRows,
        totalM3,
        filledCount,
        expectedCount: periodRows.length,
        grantedMaxM3,
        utilPct,
        submission,
      };
    });
  }, [activeSources, period.dayCount, period.includedMonths, periodKey, priorDecBySourceId, readings, replacements, submissions, year]);

  const pendingReplacementNotices = useMemo(() => {
    const srcById = new Map(sources.map((s) => [s.id, s]));
    return replacements
      .map((rep) => ({
        rep,
        sourceName: srcById.get(rep.source_id)?.source_name ?? 'Unknown Source',
        notice: evaluateMeterReplacementNotice(rep, p.today),
      }))
      .filter((x) => x.notice.status !== 'reported');
  }, [p.today, replacements, sources]);

  const kpis = useMemo(() => {
    let totalExtracted = 0;
    let completeSources = 0;
    let submittedSources = 0;
    for (const item of rowsBySource) {
      totalExtracted += item.totalM3;
      if (item.expectedCount > 0 && item.filledCount >= item.expectedCount) completeSources += 1;
      if (item.submission?.status === 'submitted') submittedSources += 1;
    }
    return {
      totalExtracted,
      completeSources,
      submittedSources,
      totalSources: rowsBySource.length,
    };
  }, [rowsBySource]);

  async function syncPaviaFromDaily(src: NwrbSourceRow) {
    const col = src.pavia_meter_column ?? 'intake_raw_m3';
    const derived = derivePaviaMonthlyReadingsFromDaily(paviaDaily, year, col);
    const toUpsert = derived
      .filter((d) => d.finalM3 !== null || d.consumptionM3 !== null)
      .map((d) => ({
        organization_id: p.orgId,
        source_id: src.id,
        reading_year: year,
        reading_month: d.readingMonth,
        reading_date: d.readingDate,
        initial_m3: d.initialM3,
        final_m3: d.finalM3,
        consumption_m3: d.consumptionM3,
        data_source: 'pavia_auto' as const,
        logged_by: p.userId || null,
        updated_at: new Date().toISOString(),
      }));

    if (toUpsert.length === 0) {
      setInfoMsg(`No Pavia Plant daily readings found for ${year} yet.`);
      return;
    }
    setBusy(true);
    setErrMsg('');
    setInfoMsg('');
    try {
      const sb = supabaseBrowser();
      const { error: upErr } = await sb
        .from('nwrb_monthly_readings')
        .upsert(toUpsert, { onConflict: 'source_id,reading_year,reading_month' });
      if (upErr) throw upErr;
      setInfoMsg(`Synced ${toUpsert.length} month(s) from Pavia Daily Readings (${col}).`);
      await reloadData(year);
    } catch (err: unknown) {
      setErrMsg(getErrorMessage(err, 'Failed to sync Pavia daily readings.'));
    } finally {
      setBusy(false);
    }
  }

  async function seedSources() {
    setBusy(true);
    setErrMsg('');
    setInfoMsg('');
    try {
      const sb = supabaseBrowser();
      const { data, error: rpcErr } = await sb.rpc('seed_nwrb_sources_from_locations', { p_org_id: p.orgId });
      if (rpcErr) throw rpcErr;
      const count = typeof data === 'number' ? data : 0;
      setInfoMsg(count > 0 ? `Imported ${count} well/plant source(s) from Sites & Wells.` : 'All active wells and plants are already listed.');
      await reloadData(year);
    } catch (err: unknown) {
      setErrMsg(getErrorMessage(err, 'Failed to seed NWRB sources.'));
    } finally {
      setBusy(false);
    }
  }

  async function updateSubmissionStatus(source: NwrbSourceRow, nextStatus: NwrbSubmissionStatus) {
    setBusy(true);
    setErrMsg('');
    setInfoMsg('');
    try {
      const sb = supabaseBrowser();
      const existing = submissions.find(
        (s) => s.source_id === source.id && s.report_year === year && s.period_key === periodKey,
      );
      const stampSig = Boolean(p.userSignatureData) ? p.userSignatureData : null;
      const srcPermittee = resolveSourcePermittee(source, permittee, profiles);
      const { error: upErr } = await sb.from('nwrb_quarterly_submissions').upsert(
        {
          organization_id: p.orgId,
          source_id: source.id,
          report_year: year,
          period_key: periodKey,
          period_start: period.startDate,
          period_end: period.endDate,
          status: nextStatus,
          submitted_date: nextStatus === 'submitted' ? p.today : null,
          prepared_by: nextStatus === 'prepared' ? (p.userId || null) : existing?.prepared_by ?? null,
          prepared_by_name: existing?.prepared_by_name || srcPermittee.default_prepared_by_name || p.userName,
          prepared_by_title: existing?.prepared_by_title || srcPermittee.default_prepared_by_title || p.userJobTitle,
          prepared_signature_data:
            nextStatus === 'prepared' ? stampSig : existing?.prepared_signature_data ?? null,
          submitted_by: nextStatus === 'submitted' ? (p.userId || null) : null,
          submitted_by_name: existing?.submitted_by_name || srcPermittee.default_submitted_by_name || p.userName,
          submitted_by_title: existing?.submitted_by_title || srcPermittee.default_submitted_by_title || p.userJobTitle,
          submitted_signature_data: nextStatus === 'submitted' ? stampSig : null,
          include_digital_signatures: Boolean(stampSig),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'source_id,report_year,period_key' },
      );
      if (upErr) throw upErr;
      setInfoMsg(`${source.source_name} (${periodKey} ${year}) marked as ${nextStatus}.`);
      await reloadData(year);
    } catch (err: unknown) {
      setErrMsg(getErrorMessage(err, 'Failed to update submission status.'));
    } finally {
      setBusy(false);
    }
  }

  function handleExportCsv() {
    const csv = buildNwrbQuarterCsv(
      period,
      rowsBySource.map((r) => ({
        source: r.source,
        rows: r.monthRows,
        submission: r.submission,
      })),
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nwrb-extraction-${year}-${periodKey.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="nwrb-shell stack-md">
      <div className="card card-pad stack-sm nwrb-header-card">
        <PageHeader
          title="NWRB Water Extraction Reports"
          subtitle="NWRB-MED-21-Ro (MED FORM 2014) · Quarterly Groundwater & Surfacewater Withdrawal"
          actions={
            <>
              <button
                type="button"
                className="btn btn-sm mobile-only-block"
                aria-haspopup="dialog"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen(true)}
              >
                More
              </button>
              <div className="row-wrap desktop-only-flex" style={{ gap: 6 }}>
                {p.canLogReadings && !schemaMissing && activeSources.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary pavia-log-cta-btn"
                    onClick={() => {
                      setBatchSourceId(null);
                      setBatchOpen(true);
                    }}
                  >
                    + Enter Month Readings
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={schemaMissing || rowsBySource.length === 0}
                  onClick={() => setPrintIds(rowsBySource.map((r) => r.source.id))}
                >
                  Bulk Print Quarter (PDF)
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={schemaMissing || rowsBySource.length === 0}
                  onClick={handleExportCsv}
                >
                  Export CSV
                </button>
                {p.canManage && !schemaMissing && (
                  <>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        setSwapSourceId(null);
                        setSwapOpen(true);
                      }}
                    >
                      Meter Swap Log
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        setSetupSourceId(null);
                        setSetupOpen(true);
                      }}
                    >
                      Permits &amp; Setup
                    </button>
                  </>
                )}
              </div>
            </>
          }
        />

        {p.canLogReadings && !schemaMissing && activeSources.length > 0 && (
          <div className="mobile-only-block">
            <button
              type="button"
              className="btn btn-primary w-full pavia-log-cta-btn"
              style={{ minHeight: 44 }}
              onClick={() => {
                setBatchSourceId(null);
                setBatchOpen(true);
              }}
            >
              + Enter Month Readings
            </button>
          </div>
        )}
      </div>

      <SlideOver
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        title="NWRB Tools & Actions"
        titleId="nwrb-more-sheet-title"
        size="sm"
      >
        <div className="stack-xs">
          <button
            type="button"
            className="btn w-full"
            disabled={schemaMissing || rowsBySource.length === 0}
            onClick={() => {
              setMoreOpen(false);
              setPrintIds(rowsBySource.map((r) => r.source.id));
            }}
          >
            Bulk Print Quarter (PDF)
          </button>
          <button
            type="button"
            className="btn w-full"
            disabled={schemaMissing || rowsBySource.length === 0}
            onClick={() => {
              setMoreOpen(false);
              handleExportCsv();
            }}
          >
            Export CSV
          </button>
          {p.canManage && !schemaMissing && (
            <>
              <button
                type="button"
                className="btn w-full"
                onClick={() => {
                  setMoreOpen(false);
                  setSwapSourceId(null);
                  setSwapOpen(true);
                }}
              >
                Meter Swap Log
              </button>
              <button
                type="button"
                className="btn w-full"
                onClick={() => {
                  setMoreOpen(false);
                  setSetupSourceId(null);
                  setSetupOpen(true);
                }}
              >
                Permits &amp; Setup
              </button>
            </>
          )}
        </div>
      </SlideOver>

      {schemaMissing && (
        <AlertBanner tone="warn">
          <strong>Database migration pending:</strong> Run{' '}
          <code>supabase/migrations/061_nwrb_water_extraction.sql</code> to enable NWRB permit profiles, source tables,
          and quarterly reporting.
        </AlertBanner>
      )}
      {errMsg && <AlertBanner tone="danger">{errMsg}</AlertBanner>}
      {infoMsg && <AlertBanner tone="ok">{infoMsg}</AlertBanner>}

      {pendingReplacementNotices.length > 0 && (
        <AlertBanner tone={pendingReplacementNotices.some((n) => n.notice.status === 'overdue') ? 'danger' : 'warn'}>
          <strong>NWRB 5-Day Meter Replacement Notice Required:</strong>{' '}
          {pendingReplacementNotices
            .map(
              (x) =>
                `${x.sourceName} (replaced ${x.rep.date_replaced}, ${
                  x.notice.status === 'overdue'
                    ? `${x.notice.daysElapsed}d elapsed — OVERDUE`
                    : `${Math.max(0, x.notice.daysRemaining)}d left`
                })`,
            )
            .join(' · ')}
        </AlertBanner>
      )}

      {/* Filter Bar */}
      <div className="card card-pad-sm nwrb-filter-card">
        <div className="nwrb-filter-top">
          <label className="nwrb-year-label">
            <span>Year</span>
            <select
              className="input nwrb-year-select"
              aria-label="NWRB reporting year"
              value={String(year)}
              onChange={(e) => {
                const nextY = Number(e.target.value);
                setYear(nextY);
                void reloadData(nextY);
              }}
            >
              {[defaultYear - 1, defaultYear, defaultYear + 1].map((yOpt) => (
                <option key={yOpt} value={String(yOpt)}>
                  {yOpt}
                </option>
              ))}
            </select>
          </label>

          <div role="tablist" aria-label="Filter source kind" className="nwrb-segmented-track">
            {(
              [
                { id: 'all', label: `All (${sources.filter((s) => s.is_active).length})` },
                { id: 'groundwater', label: 'Wells' },
                { id: 'surfacewater', label: 'Plant' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={kindFilter === opt.id}
                className="nwrb-seg-btn"
                onClick={() => setKindFilter(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div role="tablist" aria-label="NWRB reporting period" className="nwrb-period-rail">
          {QUARTER_OPTIONS.map((q) => (
            <button
              key={q.key}
              type="button"
              role="tab"
              aria-selected={periodKey === q.key}
              className="nwrb-period-pill"
              onClick={() => setPeriodKey(q.key)}
            >
              {q.shortLabel}
            </button>
          ))}
        </div>

        {periodKey === 'CUSTOM' && (
          <div className="nwrb-custom-dates">
            <input
              className="input"
              type="date"
              aria-label="Period start"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
            />
            <input
              className="input"
              type="date"
              aria-label="Period end"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
            />
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="nwrb-kpi-grid">
        <StatCard
          label="Period Extracted"
          value={`${formatNwrbNumber(kpis.totalExtracted, 2) || '0.00'} m³`}
          subtitle={`${period.label} · ${period.dayCount} days`}
        />
        <StatCard
          label="Monthly Readings Complete"
          value={`${kpis.completeSources} / ${kpis.totalSources}`}
          subtitle="Sources with all period months logged"
          subtitleTone={kpis.completeSources === kpis.totalSources && kpis.totalSources > 0 ? 'ok' : 'warn'}
        />
        <StatCard
          label="Quarterly Submissions"
          value={`${kpis.submittedSources} / ${kpis.totalSources}`}
          subtitle="Marked Submitted to NWRB"
        />
        <StatCard
          label="Permittee / Water Utility"
          value={permittee.permittee_name || 'Not Set'}
          subtitle={
            profiles.length > 0
              ? `+ ${profiles.length} more permittee profile${profiles.length === 1 ? '' : 's'} (see groups below)`
              : permittee.default_submitted_by_name
                ? `Submitted by: ${permittee.default_submitted_by_name}`
                : 'Configure permittee in Permits & Setup'
          }
        />
      </div>

      {/* Source Compliance Matrix */}
      {rowsBySource.length === 0 ? (
        <div className="card card-pad">
          <EmptyState
            title="No NWRB wells or plant sources configured yet"
            description="Sync active wells and treatment plants from Sites & Wells to start tracking NWRB quarterly extraction."
            action={
              p.canManage && !schemaMissing ? (
                <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void seedSources()}>
                  ↻ Import Active Wells &amp; Plants
                </button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <>
          <div className="card card-pad-sm stack-sm nwrb-desktop-table">
            <div className="responsive-table-wrap">
              <table className="ui-datatable" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>Source &amp; Permit</th>
                    {periodKey !== 'YTD' && periodKey !== 'CUSTOM' ? (
                      period.includedMonths.map((m) => (
                        <th key={m} style={{ textAlign: 'right' }}>
                          {['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} (m³)
                        </th>
                      ))
                    ) : (
                      <th style={{ textAlign: 'right' }}>Months Logged</th>
                    )}
                    <th style={{ textAlign: 'right' }}>Period Total (m³)</th>
                    <th style={{ textAlign: 'right' }}>Granted Limit</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rowsBySource.map(({ source, periodRows, totalM3, filledCount, expectedCount, grantedMaxM3, utilPct, submission }, rowIdx) => {
                    const groupLabel = profileLabelBySourceId.get(source.id) ?? '';
                    const prevSource = rowIdx > 0 ? rowsBySource[rowIdx - 1].source : null;
                    const startsGroup =
                      showProfileHeaders &&
                      (!prevSource || profileLabelBySourceId.get(prevSource.id) !== groupLabel);
                    const matrixColSpan = 1 + (periodKey !== 'YTD' && periodKey !== 'CUSTOM' ? period.includedMonths.length : 1) + 4;
                    const statusTone =
                      submission?.status === 'submitted'
                        ? 'ok'
                        : submission?.status === 'prepared'
                          ? 'info'
                          : 'neutral';
                    const statusLabel =
                      submission?.status === 'submitted'
                        ? 'Submitted'
                        : submission?.status === 'prepared'
                          ? 'Prepared'
                          : 'Draft';

                    return (
                      <Fragment key={source.id}>
                      {startsGroup && (
                        <tr className="nwrb-profile-group-row">
                          <td colSpan={matrixColSpan}>
                            <strong>{groupLabel}</strong>
                            <span className="text-secondary-xs">
                              {' '}· {resolveSourcePermittee(source, permittee, profiles).permittee_name || 'Permittee not set'}
                            </span>
                          </td>
                        </tr>
                      )}
                      <tr>
                        <td>
                          <div className="font-bold">{source.source_name}</div>
                          <div className="text-secondary-xs">
                            {source.source_kind === 'surfacewater' ? 'Surfacewater' : 'Groundwater'} ·{' '}
                            {source.permit_no ? `WP ${source.permit_no}` : 'Permit not set'}
                            {source.granted_lps !== null ? ` · ${source.granted_lps} lps` : ''}
                          </div>
                        </td>

                        {periodKey !== 'YTD' && periodKey !== 'CUSTOM' ? (
                          periodRows.map((mr) => (
                            <td key={mr.monthNumber} className="tabular-nums" style={{ textAlign: 'right' }}>
                              {mr.consumptionM3 !== null ? formatNwrbNumber(mr.consumptionM3, 2) : '—'}
                            </td>
                          ))
                        ) : (
                          <td className="tabular-nums" style={{ textAlign: 'right' }}>
                            {filledCount} / {expectedCount}
                          </td>
                        )}

                        <td className="tabular-nums font-bold" style={{ textAlign: 'right' }}>
                          {formatNwrbNumber(totalM3, 2) || '0.00'}
                        </td>

                        <td className="tabular-nums" style={{ textAlign: 'right' }}>
                          {grantedMaxM3 !== null ? (
                            <div>
                              <Badge tone={utilPct !== null && utilPct > 100 ? 'danger' : 'ok'} size="sm">
                                {utilPct}% of {formatNwrbNumber(grantedMaxM3, 0)} m³
                              </Badge>
                            </div>
                          ) : (
                            <span className="text-muted-xs">Set LPS</span>
                          )}
                        </td>

                        <td>
                          <Badge tone={statusTone} size="sm">{statusLabel}</Badge>
                        </td>

                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div className="row-xs" style={{ gap: 4, justifyContent: 'flex-end' }}>
                            <button
                              type="button"
                              className="btn btn-xs btn-primary"
                              onClick={() => setPrintIds([source.id])}
                            >
                              Form / Print
                            </button>
                            {p.canLogReadings && (
                              <button
                                type="button"
                                className="btn btn-xs"
                                onClick={() => {
                                  setBatchSourceId(source.id);
                                  setBatchOpen(true);
                                }}
                              >
                                Readings
                              </button>
                            )}
                            {source.pavia_meter_column && p.canLogReadings && (
                              <button
                                type="button"
                                className="btn btn-xs"
                                disabled={busy}
                                onClick={() => void syncPaviaFromDaily(source)}
                                title={`Pull month-end ${source.pavia_meter_column} from Pavia Daily Readings`}
                              >
                                Sync Pavia
                              </button>
                            )}
                            {p.canManage && (
                              <>
                                {submission?.status !== 'submitted' ? (
                                  <button
                                    type="button"
                                    className="btn btn-xs"
                                    disabled={busy}
                                    onClick={() =>
                                      void updateSubmissionStatus(
                                        source,
                                        submission?.status === 'prepared' ? 'submitted' : 'prepared',
                                      )
                                    }
                                  >
                                    {submission?.status === 'prepared' ? 'Mark Submitted' : 'Mark Prepared'}
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  className="btn btn-xs"
                                  onClick={() => {
                                    setSetupSourceId(source.id);
                                    setSetupOpen(true);
                                  }}
                                >
                                  Config
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="nwrb-mobile-cards" aria-label="NWRB sources mobile list">
            {rowsBySource.map(({ source, periodRows, totalM3, filledCount, expectedCount, grantedMaxM3, utilPct, submission }, rowIdx) => {
              const groupLabel = profileLabelBySourceId.get(source.id) ?? '';
              const prevSource = rowIdx > 0 ? rowsBySource[rowIdx - 1].source : null;
              const startsGroup =
                showProfileHeaders &&
                (!prevSource || profileLabelBySourceId.get(prevSource.id) !== groupLabel);
              const statusTone =
                submission?.status === 'submitted'
                  ? 'ok'
                  : submission?.status === 'prepared'
                    ? 'info'
                    : 'neutral';
              const statusLabel =
                submission?.status === 'submitted'
                  ? 'Submitted'
                  : submission?.status === 'prepared'
                    ? 'Prepared'
                    : 'Draft';

              return (
                <Fragment key={source.id}>
                  {startsGroup && (
                    <div className="nwrb-mobile-group-hdr">
                      <strong>{groupLabel}</strong>
                      <span className="text-secondary-xs">
                        {' '}· {resolveSourcePermittee(source, permittee, profiles).permittee_name || 'Permittee not set'}
                      </span>
                    </div>
                  )}
                  <div className="card nwrb-source-card">
                    <div className="row-between-wrap" style={{ gap: 8, alignItems: 'flex-start' }}>
                      <div style={{ minWidth: 0, flex: '1 1 auto' }}>
                        <div className="font-bold" style={{ fontSize: 15 }}>{source.source_name}</div>
                        <div className="text-secondary-xs">
                          {source.source_kind === 'surfacewater' ? 'Surfacewater' : 'Groundwater'} ·{' '}
                          {source.permit_no ? `WP ${source.permit_no}` : 'Permit not set'}
                          {source.granted_lps !== null ? ` · ${source.granted_lps} lps` : ''}
                        </div>
                      </div>
                      <Badge tone={statusTone} size="sm">{statusLabel}</Badge>
                    </div>

                    {periodKey !== 'YTD' && periodKey !== 'CUSTOM' ? (
                      <div className="nwrb-month-mini-grid">
                        {periodRows.map((mr) => (
                          <div key={mr.monthNumber} className="nwrb-month-mini-cell">
                            <span className="text-muted-xs" style={{ fontWeight: 700 }}>
                              {['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][mr.monthNumber - 1]}
                            </span>
                            <span className="tabular-nums font-bold" style={{ fontSize: 13 }}>
                              {mr.consumptionM3 !== null ? `${formatNwrbNumber(mr.consumptionM3, 2)} m³` : '—'}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-secondary-xs">
                        Months logged: <strong className="tabular-nums">{filledCount} / {expectedCount}</strong>
                      </div>
                    )}

                    <div className="nwrb-source-totals-row">
                      <div>
                        <span className="text-secondary-xs">Period Total </span>
                        <strong className="tabular-nums" style={{ fontSize: 14 }}>
                          {formatNwrbNumber(totalM3, 2) || '0.00'} m³
                        </strong>
                      </div>
                      {grantedMaxM3 !== null ? (
                        <Badge tone={utilPct !== null && utilPct > 100 ? 'danger' : 'ok'} size="sm">
                          {utilPct}% of {formatNwrbNumber(grantedMaxM3, 0)} m³
                        </Badge>
                      ) : (
                        <span className="text-muted-xs">Set granted LPS</span>
                      )}
                    </div>

                    <div className="nwrb-source-card-actions">
                      <button
                        type="button"
                        className="btn btn-sm btn-primary pavia-log-cta-btn"
                        onClick={() => setPrintIds([source.id])}
                      >
                        Form / Print
                      </button>
                      {p.canLogReadings && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            setBatchSourceId(source.id);
                            setBatchOpen(true);
                          }}
                        >
                          Readings
                        </button>
                      )}
                      {source.pavia_meter_column && p.canLogReadings && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={busy}
                          onClick={() => void syncPaviaFromDaily(source)}
                        >
                          Sync Pavia
                        </button>
                      )}
                      {p.canManage && submission?.status !== 'submitted' && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={busy}
                          onClick={() =>
                            void updateSubmissionStatus(
                              source,
                              submission?.status === 'prepared' ? 'submitted' : 'prepared',
                            )
                          }
                        >
                          {submission?.status === 'prepared' ? 'Submitted' : 'Prepared'}
                        </button>
                      )}
                      {p.canManage && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            setSetupSourceId(source.id);
                            setSetupOpen(true);
                          }}
                        >
                          Config
                        </button>
                      )}
                    </div>
                  </div>
                </Fragment>
              );
            })}
          </div>
        </>
      )}

      {setupOpen && (
        <NwrbSourceSetupModal
          open={setupOpen}
          onClose={() => setSetupOpen(false)}
          orgId={p.orgId}
          userId={p.userId}
          permittee={permittee}
          profiles={profiles}
          sources={sources}
          pmLocations={p.pmLocations}
          initialSourceId={setupSourceId}
          onSaved={() => void reloadData(year)}
        />
      )}

      {batchOpen && (
        <NwrbBatchReadingModal
          open={batchOpen}
          onClose={() => setBatchOpen(false)}
          orgId={p.orgId}
          userId={p.userId}
          year={year}
          defaultMonth={period.includedMonths[period.includedMonths.length - 1] ?? (Number(p.today.slice(5, 7)) || 1)}
          sources={sources}
          readings={readings}
          replacements={replacements}
          initialSourceId={batchSourceId}
          onSaved={() => void reloadData(year)}
        />
      )}

      {swapOpen && (
        <NwrbMeterReplacementModal
          open={swapOpen}
          onClose={() => setSwapOpen(false)}
          orgId={p.orgId}
          userId={p.userId}
          today={p.today}
          sources={sources}
          replacements={replacements}
          initialSourceId={swapSourceId}
          onSaved={() => void reloadData(year)}
        />
      )}

      {printIds && (
        <NwrbPrintModal
          open={Boolean(printIds)}
          onClose={() => setPrintIds(null)}
          permittee={permittee}
          profiles={profiles}
          sources={sources}
          initialSelectedIds={printIds}
          period={period}
          readings={readings}
          priorDecBySourceId={priorDecBySourceId}
          replacements={replacements}
          submissions={submissions}
          currentUserSignature={p.userSignatureData}
        />
      )}
    </div>
  );
}
