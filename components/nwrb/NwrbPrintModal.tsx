'use client';

import { useState } from 'react';
import { buildPrintDocumentTitle } from '@/lib/print-document';
import {
  buildNwrbTwelveMonthRows,
  type NwrbMeterReplacementRow,
  type NwrbMonthlyReadingRow,
  type NwrbPermitteeProfile,
  type NwrbQuarterlySubmissionRow,
  type NwrbResolvedPeriod,
  type NwrbSourceRow,
} from '@/lib/nwrb-extraction';
import { orderSourcesByProfile, resolveSourcePermittee, type NwrbExtraPermitteeProfile } from '@/lib/nwrb-profiles';
import PrintableDocumentShell from '@/components/PrintableDocumentShell';
import NwrbFormSheet from '@/components/nwrb/NwrbFormSheet';

export interface NwrbPrintModalProps {
  open: boolean;
  onClose: () => void;
  permittee: NwrbPermitteeProfile;
  profiles?: NwrbExtraPermitteeProfile[];
  sources: NwrbSourceRow[];
  initialSelectedIds: string[];
  period: NwrbResolvedPeriod;
  readings: NwrbMonthlyReadingRow[];
  priorDecBySourceId: Map<string, number | null>;
  replacements: NwrbMeterReplacementRow[];
  submissions: NwrbQuarterlySubmissionRow[];
  currentUserSignature?: string | null;
}

export default function NwrbPrintModal({
  open,
  onClose,
  permittee,
  profiles = [],
  sources,
  initialSelectedIds,
  period,
  readings,
  priorDecBySourceId,
  replacements,
  submissions,
  currentUserSignature = null,
}: NwrbPrintModalProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>(initialSelectedIds);
  const [includeDigitalSigs, setIncludeDigitalSigs] = useState<boolean>(false);
  const [maskOutsidePeriod, setMaskOutsidePeriod] = useState<boolean>(false);

  if (!open) return null;

  // Print order follows the profile groups: default profile first, then extra profiles.
  const selectedSources = orderSourcesByProfile(
    sources.filter((s) => selectedIds.includes(s.id)),
    permittee,
    profiles,
  );
  const subBySourceId = new Map(
    submissions
      .filter((s) => s.report_year === period.year && s.period_key === period.periodKey)
      .map((s) => [s.source_id, s]),
  );

  const toggleSource = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const docTitle = buildPrintDocumentTitle([
    'NWRB-MED-21-Ro',
    period.label,
    selectedSources.length === 1 ? selectedSources[0].source_name : `${selectedSources.length}_Sources`,
  ]);

  return (
    <PrintableDocumentShell
      ariaLabel="NWRB Quarterly Water Extraction Print Preview"
      previewTitle={`NWRB-MED-21-Ro Preview (${selectedSources.length} source${selectedSources.length === 1 ? '' : 's'})`}
      documentTitle={docTitle}
      pagePreset="a4-portrait"
      maxWidth={860}
      printDisabled={selectedSources.length === 0}
      printLabel={
        selectedSources.length > 1
          ? `Print / Save PDF (${selectedSources.length} Forms)`
          : 'Print / Save PDF'
      }
      onClose={onClose}
    >
      <div className="no-print stack-sm" style={{ marginBottom: 14, paddingBottom: 12, borderBottom: '1px solid var(--border-light)' }}>
        <div className="row-between-wrap" style={{ gap: 10 }}>
          <div className="row-wrap" style={{ gap: 14 }}>
            <label className="row-xs" style={{ gap: 6, cursor: 'pointer', fontSize: 12.5 }}>
              <input
                type="checkbox"
                checked={includeDigitalSigs}
                onChange={(e) => setIncludeDigitalSigs(e.target.checked)}
              />
              <span>Print saved digital signatures (uncheck for wet-ink signature lines)</span>
            </label>
            <label className="row-xs" style={{ gap: 6, cursor: 'pointer', fontSize: 12.5 }}>
              <input
                type="checkbox"
                checked={maskOutsidePeriod}
                onChange={(e) => setMaskOutsidePeriod(e.target.checked)}
              />
              <span>Show only months inside {period.periodKey}</span>
            </label>
          </div>
          {sources.length > 1 && (
            <div className="row-xs" style={{ gap: 6 }}>
              <button
                type="button"
                className="btn btn-xs"
                onClick={() => setSelectedIds(sources.filter((s) => s.is_active).map((s) => s.id))}
              >
                Select All Active
              </button>
              <button type="button" className="btn btn-xs" onClick={() => setSelectedIds([])}>
                Clear
              </button>
            </div>
          )}
        </div>

        {sources.length > 1 && (
          <div className="row-wrap" style={{ gap: 6 }}>
            {orderSourcesByProfile(sources, permittee, profiles).map((src) => {
              const checked = selectedIds.includes(src.id);
              return (
                <label
                  key={src.id}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '3px 8px',
                    borderRadius: 6,
                    fontSize: 12,
                    cursor: 'pointer',
                    border: checked ? '1px solid var(--primary)' : '1px solid var(--border)',
                    background: checked ? 'var(--info-bg)' : 'var(--surface-muted)',
                  }}
                >
                  <input type="checkbox" checked={checked} onChange={() => toggleSource(src.id)} />
                  <span>{src.source_name}</span>
                </label>
              );
            })}
          </div>
        )}
      </div>

      {selectedSources.length === 0 ? (
        <div className="text-secondary-sm" style={{ padding: 24, textAlign: 'center' }}>
          Select at least one Well or Treatment Plant above to preview its NWRB-MED-21-Ro form.
        </div>
      ) : (
        <div className={selectedSources.length > 1 ? 'bpems-bulk-pages' : undefined}>
          {selectedSources.map((src) => {
            const sub = subBySourceId.get(src.id);
            const monthRows = buildNwrbTwelveMonthRows({
              sourceId: src.id,
              year: period.year,
              includedMonths: period.includedMonths,
              readings,
              replacements,
              priorDecFinalM3: priorDecBySourceId.get(src.id) ?? null,
              onlyIncludePeriodValues: maskOutsidePeriod,
            });
            const repsForPeriod = replacements
              .filter(
                (r) =>
                  r.source_id === src.id &&
                  r.date_replaced >= `${period.year}-01-01` &&
                  r.date_replaced <= `${period.year}-12-31`,
              )
              .sort((a, b) => b.date_replaced.localeCompare(a.date_replaced));

            const srcPermittee = resolveSourcePermittee(src, permittee, profiles);
            return (
              <div
                key={src.id}
                className={selectedSources.length > 1 ? 'bpems-bulk-page' : undefined}
              >
                <NwrbFormSheet
                  permittee={srcPermittee}
                  source={src}
                  period={period}
                  monthRows={monthRows}
                  preparedByName={sub?.prepared_by_name || srcPermittee.default_prepared_by_name}
                  preparedByTitle={sub?.prepared_by_title || srcPermittee.default_prepared_by_title}
                  submittedByName={sub?.submitted_by_name || srcPermittee.default_submitted_by_name}
                  submittedByTitle={sub?.submitted_by_title || srcPermittee.default_submitted_by_title}
                  preparedSignatureData={sub?.prepared_signature_data ?? currentUserSignature}
                  submittedSignatureData={sub?.submitted_signature_data ?? currentUserSignature}
                  includeDigitalSignatures={includeDigitalSigs || Boolean(sub?.include_digital_signatures)}
                  latestReplacement={repsForPeriod[0] ?? null}
                />
              </div>
            );
          })}
        </div>
      )}
    </PrintableDocumentShell>
  );
}
