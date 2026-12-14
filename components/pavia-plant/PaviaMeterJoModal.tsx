'use client';

import { useEffect, useState } from 'react';
import { PLANT_METER_REPAIR_ACTIVITY_TYPE } from '@/lib/activities/plant-meter-repair';
import type { JobOrderRow } from '@/lib/activity-types';
import { createJobOrderRow } from '@/lib/field-ops-api';
import { buildPaviaMeterJoDefaults, formatMeterJoTag } from '@/lib/pavia-meter-jo';
import type { PaviaPlantConfigRow } from '@/lib/pavia-plant-ops';
import { resolvePaviaMeterFullLabel, type PaviaMeterRemarkRow } from '@/lib/pavia-meter-remarks';
import { supabaseBrowser } from '@/lib/supabase/client';
import { AlertBanner, ChipButton, FormField, Modal } from '@/components/ui';

interface PaviaMeterJoModalProps {
  remark: PaviaMeterRemarkRow | null;
  orgId: string;
  userId: string;
  plantConfig?: Partial<PaviaPlantConfigRow> | null;
  operators: readonly { id: string; full_name: string }[];
  areas: readonly { id: string; code: string; name?: string | null }[];
  onClose: () => void;
  onCreated: (jo: JobOrderRow) => void;
  onError?: (msg: string) => void;
}

export default function PaviaMeterJoModal({
  remark,
  orgId,
  userId,
  plantConfig = null,
  operators,
  areas,
  onClose,
  onCreated,
  onError,
}: PaviaMeterJoModalProps) {
  const [title, setTitle] = useState('');
  const [joNumber, setJoNumber] = useState('');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high'>('high');
  const [assignedOps, setAssignedOps] = useState<string[]>([]);
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const remarkId = remark?.id ?? null;
  useEffect(() => {
    if (!remark) return;
    const d = buildPaviaMeterJoDefaults(remark, plantConfig, areas);
    setTitle(d.title);
    setJoNumber('');
    setPriority(d.priority);
    setAssignedOps([]);
    setDescription(d.description);
    setErrMsg(null);
  }, [remarkId, remark, plantConfig, areas]);

  if (!remark) return null;

  const defaults = buildPaviaMeterJoDefaults(remark, plantConfig, areas);
  const meterLabel = resolvePaviaMeterFullLabel(remark.meter_key, plantConfig as PaviaPlantConfigRow | null);
  const toggleOp = (opId: string) =>
    setAssignedOps((prev) => (prev.includes(opId) ? prev.filter((x) => x !== opId) : [...prev, opId]));

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!remark || !title.trim()) return;
    setSaving(true);
    setErrMsg(null);
    const tag = formatMeterJoTag(remark.meter_key);
    const trimmedDesc = description.trim();
    const finalDesc = trimmedDesc.toLowerCase().includes(tag.toLowerCase())
      ? trimmedDesc
      : (trimmedDesc ? `${trimmedDesc}\n${tag}` : tag);
    const manualNo = joNumber.trim();
    const insertBody = {
      organization_id: orgId,
      jo_number: manualNo || 'AUTO',
      title: title.trim(),
      activity_type: PLANT_METER_REPAIR_ACTIVITY_TYPE,
      priority,
      area_code_id: defaults.areaCodeId,
      site_or_well: defaults.siteOrWell,
      description: finalDesc,
      assigned_operator_ids: assignedOps,
      estimated_hours: 24,
      status: 'pending' as const,
      created_by: userId,
      is_sample: false,
    };
    const { data: created, error } = await createJobOrderRow(supabaseBrowser, insertBody, null);
    setSaving(false);
    if (error || !created) {
      const msg = error ?? 'Failed to create job order.';
      const isDup = /duplicate key|23505|job_orders_org_number_uidx/i.test(msg);
      const display = isDup && manualNo ? `JO Number "${manualNo}" already exists — leave blank for AUTO.` : msg;
      setErrMsg(display);
      onError?.(`Job order error: ${display}`);
      return;
    }
    onCreated(created);
    onClose();
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Create Job Order for Meter"
      titleId="pavia-meter-jo-title"
      subtitle={`${meterLabel} · Dispatches a Plant Meter Repair JO without duplicating the meter remark`}
      asForm
      busy={saving}
      onSubmit={handleSubmit}
      footer={
        <div className="row-end w-full u-gap-6px">
          <button type="button" className="btn btn-sm" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={saving || !title.trim()}>
            {saving ? 'Dispatching…' : 'Dispatch JO'}
          </button>
        </div>
      }
    >
      <div className="stack-sm">
        {errMsg && <AlertBanner tone="danger">{errMsg}</AlertBanner>}
        <FormField label="Job Title *">
          <input className="input" required value={title} onChange={(e) => setTitle(e.target.value)} />
        </FormField>
        <div className="form-grid-sm">
          <FormField label="JO Number (optional)">
            <input className="input" value={joNumber} onChange={(e) => setJoNumber(e.target.value)} placeholder="Leave blank for AUTO" />
          </FormField>
          <FormField label="Priority">
            <select className="input" value={priority} onChange={(e) => setPriority(e.target.value as 'low' | 'medium' | 'high')}>
              <option value="high">High (Urgent)</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </FormField>
        </div>
        <div className="field-group">
          <div className="field-label">Assign Crew Operators</div>
          <div className="followup-crew-scroll" role="group" aria-label="Assign crew operators">
            {operators.map((op) => (
              <ChipButton key={op.id} active={assignedOps.includes(op.id)} onClick={() => toggleOp(op.id)}>
                {assignedOps.includes(op.id) ? '✓ ' : '+ '}{op.full_name}
              </ChipButton>
            ))}
          </div>
        </div>
        <FormField label="Instructions / Notes">
          <textarea className="input" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
        </FormField>
      </div>
    </Modal>
  );
}
