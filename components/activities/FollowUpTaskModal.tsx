'use client';

import { useEffect, useState } from 'react';
import { EQUIPMENT_REPAIR_ACTIVITY_TYPE } from '@/lib/activities/equipment-repair';
import { ACTIVITY_BY_ID, ACTIVITY_TYPES, type DailyActivityRow, type JobOrderRow } from '@/lib/activity-types';
import { createJobOrderRow } from '@/lib/field-ops-api';
import { findJobOrderSlaByActivityType } from '@/lib/job-order-sla';
import { supabaseBrowser } from '@/lib/supabase/client';
import { AlertBanner, ChipButton, FormField, Modal } from '@/components/ui';

export interface FollowUpModalSource {
  act: DailyActivityRow;
  initialReason?: string;
  fromFlag?: boolean;
}

export function buildOpenFollowUpMap(jobOrders: readonly JobOrderRow[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const jo of jobOrders) {
    if (jo.source_activity_id && (jo.status === 'pending' || jo.status === 'in_progress')) {
      counts.set(jo.source_activity_id, (counts.get(jo.source_activity_id) ?? 0) + 1);
    }
  }
  return counts;
}

interface FollowUpTaskModalProps {
  open: boolean;
  source: FollowUpModalSource | null;
  orgId: string;
  userId: string;
  userSignatureData?: string | null;
  operators: Array<{ id: string; full_name: string }>;
  areas: Array<{ id: string; code: string; name: string | null }>;
  onClose: () => void;
  onCreated: (jo: JobOrderRow) => void;
  onError?: (msg: string) => void;
}

function buildDefaultTitle(src: FollowUpModalSource): string {
  const reason = src.initialReason?.trim();
  if (reason) return `Follow-up: ${reason.slice(0, 72)}`;
  const actLabel = ACTIVITY_BY_ID[src.act.activity_type]?.shortLabel ?? src.act.activity_type;
  return `Follow-up: ${actLabel}${src.act.site_or_well ? ` (${src.act.site_or_well})` : ''}`;
}

function buildDefaultDescription(src: FollowUpModalSource): string {
  const actLabel = ACTIVITY_BY_ID[src.act.activity_type]?.label ?? src.act.activity_type;
  const siteSuffix = src.act.site_or_well ? ` at ${src.act.site_or_well}` : '';
  const sourceRef = `Source activity: ${actLabel}${siteSuffix} (${src.act.activity_date}).`;
  const reason = src.initialReason?.trim();
  return reason ? `${reason}\n${sourceRef}` : sourceRef;
}

export default function FollowUpTaskModal({
  open,
  source,
  orgId,
  userId,
  userSignatureData,
  operators,
  areas,
  onClose,
  onCreated,
  onError,
}: FollowUpTaskModalProps) {
  const [activityType, setActivityType] = useState(EQUIPMENT_REPAIR_ACTIVITY_TYPE);
  const [priority, setPriority] = useState<'low' | 'medium' | 'high'>('high');
  const [title, setTitle] = useState('');
  const [siteOrWell, setSiteOrWell] = useState('');
  const [areaId, setAreaId] = useState('');
  const [assignedOps, setAssignedOps] = useState<string[]>([]);
  const [estHours, setEstHours] = useState('24');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !source) return;
    const sla = findJobOrderSlaByActivityType(EQUIPMENT_REPAIR_ACTIVITY_TYPE);
    setActivityType(EQUIPMENT_REPAIR_ACTIVITY_TYPE);
    setPriority(source.fromFlag ? 'high' : (sla?.defaultPriority ?? 'medium'));
    setTitle(buildDefaultTitle(source));
    setSiteOrWell(source.act.site_or_well ?? '');
    setAreaId(source.act.area_code_id ?? '');
    setAssignedOps(source.act.lead_operator_id ? [source.act.lead_operator_id] : []);
    setEstHours(String(sla?.slaHours ?? 24));
    setDescription(buildDefaultDescription(source));
    setErrMsg(null);
  }, [open, source]);

  function handleActivityTypeChange(nextType: string) {
    setActivityType(nextType);
    const sla = findJobOrderSlaByActivityType(nextType);
    if (sla) {
      setEstHours(String(sla.slaHours));
      if (!source?.fromFlag) setPriority(sla.defaultPriority);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!source || !title.trim()) {
      setErrMsg('Task title is required.');
      return;
    }
    setSaving(true);
    setErrMsg(null);
    const insertBody: Record<string, unknown> = {
      organization_id: orgId,
      jo_number: 'AUTO',
      title: title.trim(),
      activity_type: activityType || null,
      priority,
      area_code_id: areaId || null,
      site_or_well: siteOrWell.trim() || null,
      block_lot: source.act.block_lot || null,
      description: description.trim() || null,
      assigned_operator_ids: assignedOps,
      estimated_hours: Number(estHours) || 24,
      status: 'pending',
      source_activity_id: source.act.id,
      created_by: userId,
      prepared_signature_data: userSignatureData ?? null,
      is_sample: Boolean(source.act.is_sample),
    };
    const { data: created, error } = await createJobOrderRow(
      supabaseBrowser,
      insertBody,
      userSignatureData ?? null,
    );
    setSaving(false);
    if (error || !created) {
      const msg = error ?? 'Failed to create follow-up task.';
      setErrMsg(msg);
      onError?.(`Follow-up task error: ${msg}`);
      return;
    }
    onCreated(created);
    onClose();
  }

  const toggleOp = (opId: string) =>
    setAssignedOps((prev) => (prev.includes(opId) ? prev.filter((x) => x !== opId) : [...prev, opId]));

  return (
    <Modal
      open={open && source !== null}
      onClose={onClose}
      title="Create Pending Follow-Up Task"
      titleId="followup-task-modal-title"
      subtitle="Queues a pending Job Order linked to this activity and notifies assigned operators."
      asForm
      busy={saving}
      onSubmit={handleSubmit}
      footer={
        <div className="row-end w-full">
          <button type="button" className="btn btn-sm" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={saving || !title.trim()}>
            {saving ? 'Dispatching…' : 'Create Pending Task'}
          </button>
        </div>
      }
    >
      <div className="stack-sm">
        {errMsg && <AlertBanner tone="danger">{errMsg}</AlertBanner>}

        <div className="form-grid-sm">
          <FormField label="Task Title *">
            <input
              className="input"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Declog chlorine dosing pump"
            />
          </FormField>
          <FormField label="Repair / Activity Type">
            <select
              className="input"
              value={activityType}
              onChange={(e) => handleActivityTypeChange(e.target.value)}
            >
              {ACTIVITY_TYPES.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </FormField>
        </div>

        <div className="form-grid-sm">
          <FormField label="Priority">
            <select
              className="input"
              value={priority}
              onChange={(e) => setPriority(e.target.value as 'low' | 'medium' | 'high')}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High (Urgent)</option>
            </select>
          </FormField>
          <FormField label="SLA Target (Hours)">
            <input
              className="input"
              type="number"
              min="1"
              step="1"
              value={estHours}
              onChange={(e) => setEstHours(e.target.value)}
            />
          </FormField>
        </div>

        <div className="form-grid-sm">
          <FormField label="Site / Well / Plant">
            <input
              className="input"
              value={siteOrWell}
              onChange={(e) => setSiteOrWell(e.target.value)}
              placeholder="e.g. Pavia Plant"
            />
          </FormField>
          <FormField label="Station / Area">
            <select className="input" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
              <option value="">— Select Station —</option>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code}{a.name ? ` · ${a.name}` : ''}
                </option>
              ))}
            </select>
          </FormField>
        </div>

        <FormField label="Assign Crew Operators (notified on dispatch)">
          <div className="followup-crew-scroll">
            {operators.map((op) => {
              const selected = assignedOps.includes(op.id);
              return (
                <ChipButton
                  key={op.id}
                  size="sm"
                  active={selected}
                  onClick={() => toggleOp(op.id)}
                >
                  {selected ? '✓ ' : '+ '}
                  {op.full_name}
                </ChipButton>
              );
            })}
          </div>
        </FormField>

        <FormField label="Instructions / Notes">
          <textarea
            className="input u-min-height-54px"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </FormField>
      </div>
    </Modal>
  );
}
