'use client';

import { useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import type { JobOrderRow } from '@/lib/activity-types';
import { computeSlaDeadlineManilaLocal } from '@/lib/job-order-sla';
import {
  BULK_JO_ACTIVITY_TYPES,
  BULK_JO_MAX_ROWS,
  buildBulkJoInsertRows,
  parseBulkJoText,
  summarizeBulkJoRows,
  validateBulkJoRows,
  type BulkJoActivityType,
  type BulkJoRow,
} from '@/lib/job-order-bulk';
import { createJobOrdersBulk, precheckBulkJobOrders, type BulkJoCreateResult } from '@/lib/job-order-bulk-api';
import { Badge } from '@/components/ui';

type Area = { id: string; code: string; name: string | null };

interface BulkJobOrderModalProps {
  orgId: string;
  userId: string;
  userSignatureData: string | null;
  stationAreas: Area[];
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
 * (paste from Excel or upload a CSV): JO number + account number are required, location columns optional.
 * Shows a preview first; rows with problems are skipped, the rest are created.
 */
export default function BulkJobOrderModal({
  orgId,
  userId,
  userSignatureData,
  stationAreas,
  onClose,
  onCreated,
  onBannerMsg,
}: BulkJobOrderModalProps) {
  const [step, setStep] = useState<Step>('input');
  const [text, setText] = useState('');
  const [activityType, setActivityType] = useState<BulkJoActivityType>('disconnection');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [areaId, setAreaId] = useState('');
  const [deadline, setDeadline] = useState(() => computeSlaDeadlineManilaLocal(24));
  const [batchLabel, setBatchLabel] = useState('');
  const [rows, setRows] = useState<BulkJoRow[]>([]);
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
    const parsed = parseBulkJoText(text);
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
    setRows(validateBulkJoRows(parsed.rows, data));
    setNotice(
      parsed.truncated
        ? `Only the first ${BULK_JO_MAX_ROWS} rows were read. Import the rest as a second batch.`
        : parsed.hadHeader
          ? null
          : 'No header row found — columns were read as: JO No., Account No., Site/Village/Phase, Block, Lot, Account Name.',
    );
    setStep('preview');
  }

  async function createAll() {
    const insertRows = buildBulkJoInsertRows(rows, {
      organizationId: orgId,
      userId,
      activityType,
      priority,
      areaCodeId: areaId || null,
      deadlineIso: deadline ? new Date(`${deadline}:00+08:00`).toISOString() : null,
      estimatedHours: 24,
      batchLabel,
      preparedSignatureData: userSignatureData,
    });
    if (insertRows.length === 0) return;
    setBusy(true);
    const res = await createJobOrdersBulk(supabaseBrowser, insertRows);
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
                  Area / Station (optional)
                  <select className="input" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
                    <option value="">— None —</option>
                    {stationAreas.map((a) => (
                      <option key={a.id} value={a.id}>{a.code}{a.name ? ` · ${a.name}` : ''}</option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="bjo-field">
                Batch label (optional, saved in each job order&apos;s description)
                <input className="input" value={batchLabel} onChange={(e) => setBatchLabel(e.target.value)} placeholder="e.g. Disconnection list 15 Dec" />
              </label>
              <label className="bjo-field">
                Paste rows from Excel, or upload a CSV
                <textarea
                  className="input bjo-textarea"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  spellCheck={false}
                  placeholder={'JO No.\tAccount No.\tSite / Village / Phase\tBlock\tLot\nJO-1001\t001002003004\tPhase 2\t4\t9'}
                />
              </label>
              <label className="bjo-field">
                CSV file
                <input className="input" type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" onChange={(e) => void loadFile(e.target.files?.[0])} />
              </label>
              <div className="bjo-hint">
                Columns: <b>JO No.</b> and <b>Account No.</b> are required (the JO number comes from billing). Site/Village/Phase, Block, Lot and
                Account Name are optional. With a clean 12-character account number the phase, block and lot are filled in for you. A header row
                is read automatically; without one, use that order. Up to {BULK_JO_MAX_ROWS} rows per batch.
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
            <div className="bjo-body">
              <div className="bjo-stats" aria-live="polite">
                <Badge tone="ok">{summary.ready} ready</Badge>
                {summary.blocked > 0 && <Badge tone="danger">{summary.blocked} will be skipped</Badge>}
                {summary.withWarnings > 0 && <Badge tone="warn">{summary.withWarnings} with warnings</Badge>}
                <Badge tone="neutral">{TYPE_LABEL[activityType]}</Badge>
              </div>
              {notice && <div className="bjo-hint">{notice}</div>}
              <ul className="bjo-rows" aria-label="Rows to import">
                {rows.map((r) => {
                  const state = r.errors.length > 0 ? 'is-error' : r.warnings.length > 0 ? 'is-warn' : '';
                  return (
                    <li key={r.line} className={`bjo-row ${state}`}>
                      <div className="bjo-row-main">
                        <strong>{r.joNumber || '(no JO number)'}</strong>
                        <span>{r.accountNumber || '(no account)'}</span>
                      </div>
                      <div className="bjo-row-sub">
                        {[r.site, r.blockLot, r.accountName].filter(Boolean).join(' · ') || 'No location'}
                      </div>
                      {[...r.errors, ...r.warnings].map((msg) => (
                        <div key={msg} className="bjo-row-issue">{r.errors.includes(msg) ? '✕' : '⚠'} {msg}</div>
                      ))}
                    </li>
                  );
                })}
              </ul>
            </div>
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
