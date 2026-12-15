'use client';

import { useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import type { JobOrderRow } from '@/lib/activity-types';
import { computeSlaDeadlineManilaLocal } from '@/lib/job-order-sla';
import {
  BULK_JO_ACTIVITY_TYPES,
  BULK_JO_AREA_ORDER,
  BULK_JO_MAX_ROWS,
  buildBulkJoInsertRows,
  parseBulkJoText,
  summarizeBulkJoRows,
  validateBulkJoRows,
  type BulkJoActivityType,
  type BulkJoAreaKey,
  type BulkJoDelimiter,
  type BulkJoDetectedDelimiter,
  type BulkJoOperatorOption,
  type BulkJoRow,
} from '@/lib/job-order-bulk';
import { createJobOrdersBulk, precheckBulkJobOrders, type BulkJoCreateResult } from '@/lib/job-order-bulk-api';
import { Badge } from '@/components/ui';
import BulkJobOrderPreview from '@/components/activities/BulkJobOrderPreview';

type Area = { id: string; code: string; name: string | null };

interface BulkJobOrderModalProps {
  orgId: string;
  userId: string;
  userSignatureData: string | null;
  stationAreas: Area[];
  operators?: BulkJoOperatorOption[];
  onClose: () => void;
  onCreated: (jobOrders: JobOrderRow[]) => void;
  onBannerMsg: (msg: string) => void;
}

type Step = 'input' | 'preview' | 'done';

const TYPE_LABEL: Record<BulkJoActivityType, string> = {
  disconnection: 'Disconnection',
  reconnection: 'Reconnection',
};

/**
 * Creates many disconnection / reconnection job orders at once from a billing list
 * (paste from Excel or upload a CSV/TSV/PSV): JO number + account number are required,
 * service areas (`BAR`, `PRR`, `PR2`, `DHP`, `LEG`) are grouped automatically, and
 * fieldmen can be assigned per area, per row, or via an optional `Fieldman` column.
 */
export default function BulkJobOrderModal({
  orgId,
  userId,
  userSignatureData,
  stationAreas,
  operators = [],
  onClose,
  onCreated,
  onBannerMsg,
}: BulkJobOrderModalProps) {
  const [step, setStep] = useState<Step>('input');
  const [text, setText] = useState('');
  const [delimiter, setDelimiter] = useState<BulkJoDelimiter>('auto');
  const [detectedDelimiter, setDetectedDelimiter] = useState<BulkJoDetectedDelimiter>('\t');
  const [activityType, setActivityType] = useState<BulkJoActivityType>('disconnection');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [areaId, setAreaId] = useState('');
  const [deadline, setDeadline] = useState(() => computeSlaDeadlineManilaLocal(24));
  const [batchLabel, setBatchLabel] = useState('');
  const [rows, setRows] = useState<BulkJoRow[]>([]);
  const [areaOperatorIds, setAreaOperatorIds] = useState<Partial<Record<BulkJoAreaKey, string[]>>>({});
  const [rowOperatorOverrides, setRowOperatorOverrides] = useState<Record<number, string[]>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BulkJoCreateResult | null>(null);

  const summary = summarizeBulkJoRows(rows);

  async function loadFile(file: File | undefined) {
    if (!file) return;
    try {
      setText(await file.text());
      setError(null);
    } catch {
      setError('Could not read that file. Try pasting the rows instead.');
    }
  }

  async function checkList() {
    setError(null);
    setNotice(null);
    const parsed = parseBulkJoText(text, { delimiter, operators });
    if (parsed.fatal) {
      setError(parsed.fatal);
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setError('Bulk import needs a connection. Reconnect and try again.');
      return;
    }
    setBusy(true);
    const { data, error: precheckError } = await precheckBulkJobOrders(
      supabaseBrowser,
      orgId,
      activityType,
      parsed.rows.map((r) => r.joNumber),
    );
    setBusy(false);
    if (precheckError || !data) {
      setError(`Could not check existing job orders: ${precheckError ?? 'no response'}`);
      return;
    }
    setDetectedDelimiter(parsed.delimiter);
    setRows(validateBulkJoRows(parsed.rows, data));
    setAreaOperatorIds({});
    setRowOperatorOverrides({});
    setNotice(
      parsed.truncated
        ? `Only the first ${BULK_JO_MAX_ROWS} rows were read. Import the rest as a second batch.`
        : parsed.hadHeader
          ? null
          : 'No header row found — columns were read as: JO No., Account No., Site/Village/Phase, Block, Lot, Account Name.',
    );
    setStep('preview');
  }

  function handleSetAreaOperators(areaKey: BulkJoAreaKey, ids: string[]) {
    setAreaOperatorIds((prev) => ({ ...prev, [areaKey]: ids }));
  }

  function handleApplyOperatorsToAll(ids: string[]) {
    const next: Partial<Record<BulkJoAreaKey, string[]>> = {};
    for (const key of BULK_JO_AREA_ORDER) next[key] = [...ids];
    setAreaOperatorIds(next);
  }

  function handleSetRowOperators(line: number, ids: string[] | null) {
    setRowOperatorOverrides((prev) => {
      const next = { ...prev };
      if (ids === null) delete next[line];
      else next[line] = ids;
      return next;
    });
  }

  async function createAll() {
    const insertRows = buildBulkJoInsertRows(rows, {
      organizationId: orgId,
      userId,
      activityType,
      priority,
      areaCodeId: areaId || null,
      stationAreas,
      areaOperatorIds,
      rowOperatorOverrides,
      deadlineIso: deadline ? new Date(`${deadline}:00+08:00`).toISOString() : null,
      estimatedHours: 24,
      batchLabel,
      preparedSignatureData: userSignatureData,
    });
    if (insertRows.length === 0) return;
    setBusy(true);
    const res = await createJobOrdersBulk(supabaseBrowser, insertRows, { activityType, batchLabel });
    setBusy(false);
    setResult(res);
    if (res.created.length > 0) {
      onCreated(res.created);
      onBannerMsg(
        `✓ Created ${res.created.length} ${TYPE_LABEL[activityType].toLowerCase()} job order${res.created.length === 1 ? '' : 's'}${res.failed.length > 0 ? ` (${res.failed.length} failed)` : ''}.`,
      );
    }
    setStep('done');
  }

  return (
    <div className="modal-overlay no-print" role="dialog" aria-modal="true" aria-labelledby="bjo-title" onClick={() => !busy && onClose()}>
      <div className="modal-sheet bjo-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="bjo-head">
          <h2 id="bjo-title">Bulk Import Job Orders</h2>
          <button type="button" className="btn" onClick={onClose} disabled={busy} aria-label="Close">✕</button>
        </div>

        {step === 'input' && (
          <>
            <div className="bjo-body">
              <div className="bjo-grid">
                <label className="bjo-field">
                  Job type
                  <select className="input" value={activityType} onChange={(e) => setActivityType(e.target.value as BulkJoActivityType)}>
                    {BULK_JO_ACTIVITY_TYPES.map((t) => (
                      <option key={t} value={t}>{TYPE_LABEL[t]}</option>
                    ))}
                  </select>
                </label>
                <label className="bjo-field">
                  Priority
                  <select className="input" value={priority} onChange={(e) => setPriority(e.target.value as 'low' | 'medium' | 'high')}>
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High (Urgent)</option>
                  </select>
                </label>
                <label className="bjo-field">
                  Deadline (Manila time)
                  <input className="input" type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
                </label>
                <label className="bjo-field">
                  Fallback Area / Station (optional)
                  <select className="input" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
                    <option value="">— Auto-detect from account —</option>
                    {stationAreas.map((a) => (
                      <option key={a.id} value={a.id}>{a.code}{a.name ? ` · ${a.name}` : ''}</option>
                    ))}
                  </select>
                </label>
                <label className="bjo-field">
                  Delimiter
                  <select className="input" value={delimiter} onChange={(e) => setDelimiter(e.target.value as BulkJoDelimiter)}>
                    <option value="auto">Auto-detect (Tab, Comma, ;, |)</option>
                    <option value={'\t'}>Tab (Excel / Google Sheets)</option>
                    <option value=",">Comma (,)</option>
                    <option value=";">Semicolon (;)</option>
                    <option value="|">Pipe (|)</option>
                  </select>
                </label>
                <label className="bjo-field">
                  Batch label (optional)
                  <input className="input" value={batchLabel} onChange={(e) => setBatchLabel(e.target.value)} placeholder="e.g. Disconnection list 15 Dec" />
                </label>
              </div>
              <label className="bjo-field">
                Paste rows from Excel, or upload a CSV
                <textarea
                  className="input bjo-textarea"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  spellCheck={false}
                  placeholder={'JO No.\tAccount No.\tSite / Village / Phase\tBlock\tLot\tFieldman\nJO-1001\tBAR002003004\tPhase 2\t4\t9\tJuan Dela Cruz'}
                />
              </label>
              <label className="bjo-field">
                CSV / TSV file
                <input className="input" type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" onChange={(e) => void loadFile(e.target.files?.[0])} />
              </label>
              <div className="bjo-hint">
                Columns: <b>JO No.</b> and <b>Account No.</b> are required (JO number comes from billing). Area codes (<code>BAR</code>, <code>PRR</code>, <code>PR2</code>, <code>DHP</code>, <code>LEG</code>) are detected automatically from the account prefix or site and grouped in the preview so you can assign fieldmen per area or per row, or include an optional <b>Fieldman</b> column. Each assigned fieldman receives 1 summary notification per batch. Up to {BULK_JO_MAX_ROWS} rows per batch.
              </div>
              {error && <div className="bjo-error" role="alert">{error}</div>}
            </div>
            <div className="bjo-foot">
              <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={() => void checkList()} disabled={busy || text.trim() === ''}>
                {busy ? 'Checking…' : 'Check list'}
              </button>
            </div>
          </>
        )}

        {step === 'preview' && (
          <>
            <BulkJobOrderPreview
              rows={rows}
              activityType={activityType}
              detectedDelimiter={detectedDelimiter}
              notice={notice}
              operators={operators}
              areaOperatorIds={areaOperatorIds}
              rowOperatorOverrides={rowOperatorOverrides}
              onSetAreaOperators={handleSetAreaOperators}
              onApplyOperatorsToAll={handleApplyOperatorsToAll}
              onSetRowOperators={handleSetRowOperators}
            />
            <div className="bjo-foot">
              <button type="button" className="btn" onClick={() => setStep('input')} disabled={busy}>Back</button>
              <button type="button" className="btn btn-primary" onClick={() => void createAll()} disabled={busy || summary.ready === 0}>
                {busy ? 'Creating…' : `Create ${summary.ready} job order${summary.ready === 1 ? '' : 's'}`}
              </button>
            </div>
          </>
        )}

        {step === 'done' && result && (
          <>
            <div className="bjo-body">
              <div className="bjo-stats" aria-live="polite">
                <Badge tone="ok">{result.created.length} created</Badge>
                {result.failed.length > 0 && <Badge tone="danger">{result.failed.length} failed</Badge>}
              </div>
              {result.failed.length > 0 && (
                <ul className="bjo-rows" aria-label="Rows that failed">
                  {result.failed.map((f) => (
                    <li key={f.joNumber} className="bjo-row is-error">
                      <div className="bjo-row-main"><strong>{f.joNumber}</strong></div>
                      <div className="bjo-row-issue">✕ {f.error}</div>
                    </li>
                  ))}
                </ul>
              )}
              {result.created.length > 0 && (
                <div className="bjo-hint">They now appear in the Open list. Field crew can work through them from the job order list.</div>
              )}
            </div>
            <div className="bjo-foot">
              <button type="button" className="btn btn-primary" onClick={onClose}>Done</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
