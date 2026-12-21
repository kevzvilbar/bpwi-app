'use client';

import { useEffect, useState } from 'react';
import { formatShortDayDate } from '@/lib/date';
import type { JobOrderRow } from '@/lib/activity-types';
import { formatMeterJoStatusLabel } from '@/lib/pavia-meter-jo';
import type { PaviaMeterFlag, PaviaPlantConfigRow } from '@/lib/pavia-plant-ops';
import {
  isRepairableRemarkStatus,
  PAVIA_METER_REMARK_STATUS_OPTIONS,
  resolvePaviaMeterFullLabel,
  suggestedRemarkStatusForFlag,
  type PaviaMeterRemarkRow,
  type PaviaMeterRemarkStatus,
} from '@/lib/pavia-meter-remarks';
import { AlertBanner, FormField, Modal } from '@/components/ui';

export type PaviaRemarkModalTarget =
  | { mode: 'confirm_flag'; flag: PaviaMeterFlag; date: string; existingOpen?: PaviaMeterRemarkRow | null }
  | { mode: 'inspect'; remark: PaviaMeterRemarkRow };

export interface PaviaMeterRemarkModalProps {
  target: PaviaRemarkModalTarget | null;
  plantConfig?: Partial<PaviaPlantConfigRow> | null;
  canLogRepair: boolean;
  saving: boolean;
  errorMsg: string;
  onClose: () => void;
  onSave: (input: {
    meterKey: string;
    remarkDate: string;
    status: PaviaMeterRemarkStatus;
    note: string;
    existingOpenId?: string | null;
  }) => Promise<void> | void;
  onResolve: (id: string, resolutionNote: string) => Promise<void> | void;
  onLogRepair: (meterKey: string) => void;
  linkedJo?: JobOrderRow | null;
  onCreateJobOrder?: (remark: PaviaMeterRemarkRow) => void;
}

/**
 * Head/Admin dialog to confirm an automatic Pavia Plant meter flag (`Stuck`, `Damaged`,
 * `Reading error`, or `No flow`), update an active remark, manually resolve it, or jump
 * straight to logging a `plant_meter_repair` activity when the meter is Stuck or Damaged.
 */
export default function PaviaMeterRemarkModal({
  target,
  plantConfig = null,
  canLogRepair,
  saving,
  errorMsg,
  onClose,
  onSave,
  onResolve,
  onLogRepair,
  linkedJo = null,
  onCreateJobOrder,
}: PaviaMeterRemarkModalProps) {
  const [status, setStatus] = useState<PaviaMeterRemarkStatus>('stuck');
  const [note, setNote] = useState<string>('');
  const [resolutionNote, setResolutionNote] = useState<string>('');

  const meterKey = target
    ? target.mode === 'confirm_flag'
      ? target.flag.meter
      : target.remark.meter_key
    : '';
  const remarkDate = target
    ? target.mode === 'confirm_flag'
      ? target.date
      : target.remark.remark_date
    : '';
  const existingRemark =
    target?.mode === 'inspect' ? target.remark : (target?.existingOpen ?? null);

  useEffect(() => {
    if (!target) return;
    if (target.mode === 'inspect') {
      setStatus(target.remark.status);
      setNote(target.remark.note ?? '');
    } else {
      setStatus(target.existingOpen?.status ?? suggestedRemarkStatusForFlag(target.flag.kind));
      setNote(target.existingOpen?.note ?? '');
    }
    setResolutionNote('');
  }, [target]);

  if (!target) return null;

  const meterLabel = resolvePaviaMeterFullLabel(meterKey, plantConfig as PaviaPlantConfigRow | null);
  const repairable = isRepairableRemarkStatus(status);
  const isInspect = target.mode === 'inspect';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave({
      meterKey,
      remarkDate,
      status,
      note,
      existingOpenId: existingRemark?.id ?? null,
    });
  };

  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      asForm
      onSubmit={handleSubmit}
      size="sm"
      busy={saving}
      titleId="pavia-meter-remark-title"
      title={isInspect ? 'Manage Meter Remark' : 'Confirm Meter Remark'}
      subtitle={
        <>
          <strong>{meterLabel}</strong> · Operating day <strong>{formatShortDayDate(remarkDate)}</strong>
        </>
      }
      footer={
        <div className="stack-sm w-full">
          {errorMsg && (
            <p role="alert" className="text-danger-sm font-bold pavia-remark-err">
              {errorMsg}
            </p>
          )}
          <div className="row-between-wrap">
            {existingRemark && isRepairableRemarkStatus(existingRemark.status) ? (
              <div className="row-wrap u-gap-6px">
                {canLogRepair && (
                  <button type="button" className="btn btn-sm" disabled={saving} onClick={() => onLogRepair(meterKey)}>
                    Log Meter Repair →
                  </button>
                )}
                {linkedJo ? (
                  <a href="/activities?tab=job-orders" className="btn btn-sm btn-ghost">
                    {linkedJo.jo_number} · {formatMeterJoStatusLabel(linkedJo.status)}
                  </a>
                ) : (
                  onCreateJobOrder && (
                    <button type="button" className="btn btn-sm" disabled={saving} onClick={() => onCreateJobOrder(existingRemark)}>
                      + Create JO
                    </button>
                  )
                )}
              </div>
            ) : (
              <span />
            )}
            <div className="row-end">
              <button type="button" className="btn" onClick={onClose} disabled={saving}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving…' : existingRemark ? 'Update Remark' : 'Confirm Remark'}
              </button>
            </div>
          </div>
        </div>
      }
    >
      {target.mode === 'confirm_flag' && (
        <AlertBanner tone="warn">
          <strong>Auto-detected flag:</strong> {target.flag.detail}
        </AlertBanner>
      )}

      {isInspect && (
        <div className="field-subpanel stack-xs">
          <div className="text-xs">
            Active since <strong>{formatShortDayDate(target.remark.remark_date)}</strong>. This remark stays
            visible on later operating days until resolved manually, by marking the meter Operational in Meter Repair, or by
            recording a Meter Replacement reset.
          </div>
        </div>
      )}

      <div className="stack-xs">
        <span className="field-label-text">Confirmed Meter Status *</span>
        <div className="pavia-remark-status-grid" role="radiogroup" aria-label="Confirmed meter status">
          {PAVIA_METER_REMARK_STATUS_OPTIONS.map((opt) => {
            const active = status === opt.value;
            return (
              <label
                key={opt.value}
                className={`pavia-remark-option${active ? ' is-selected' : ''}`}
              >
                <input
                  type="radio"
                  name="pavia-remark-status"
                  value={opt.value}
                  checked={active}
                  onChange={() => setStatus(opt.value)}
                />
                <span className="stack-xs">
                  <strong className="text-xs">{opt.label}</strong>
                  <span className="text-secondary-xs">{opt.description}</span>
                </span>
              </label>
            );
          })}
        </div>
      </div>

      <FormField label="Head / Admin Note (optional)">
        <textarea
          className="input ho-textarea"
          rows={2}
          placeholder="e.g. Checked register on site, impeller jammed; scheduled repair…"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </FormField>

      {repairable && (
        <div className="text-secondary-xs">
          Confirmed <strong>Stuck</strong> or <strong>Damaged</strong> remarks include a direct link to log
          a <strong>Meter Repair</strong> with this meter prefilled. Marking it Operational or saving a
          daily reading with <strong>Meter replaced?</strong> resolves this remark automatically.
        </div>
      )}

      {existingRemark && (
        <div className="field-subpanel stack-xs">
          <strong className="text-xs">Resolve Remark Manually</strong>
          <FormField label="Resolution note (optional)">
            <input
              type="text"
              className="input"
              placeholder="e.g. Verified normal reading on follow-up check"
              value={resolutionNote}
              onChange={(e) => setResolutionNote(e.target.value)}
            />
          </FormField>
          <div>
            <button
              type="button"
              className="btn btn-sm"
              disabled={saving}
              onClick={() => void onResolve(existingRemark.id, resolutionNote)}
            >
              Mark Remark Resolved
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
