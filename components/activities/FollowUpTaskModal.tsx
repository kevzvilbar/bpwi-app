'use client';
import {currentMeterType} from '@/lib/meter-registry';

import { useEffect, useState } from 'react';
import { EQUIPMENT_REPAIR_ACTIVITY_TYPE } from '@/lib/activities/equipment-repair';
import { ACTIVITY_BY_ID, ACTIVITY_TYPES, type DailyActivityRow, type JobOrderRow } from '@/lib/activity-types';
import { createJobOrderRow, updateJobOrderDetailsRow, updateJobOrderStatusRow } from '@/lib/field-ops-api';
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
    if (jo.source_activity_id && (jo.status === 'pending' || jo.status === 'in_progress' || jo.status === 'submitted')) {
      counts.set(jo.source_activity_id, (counts.get(jo.source_activity_id) ?? 0) + 1);
    }
  }
  return counts;
}

interface FollowUpTaskModalProps {
  open: boolean;
  source: FollowUpModalSource | null;
  editingJobOrder?: JobOrderRow | null;
  orgId: string;
  userId: string;
  userSignatureData?: string | null;
  operators: Array<{ id: string; full_name: string }>;
  areas: Array<{ id: string; code: string; name: string | null }>;
  onClose: () => void;
  onCreated: (jo: JobOrderRow) => void;
  onUpdated?: (jo: JobOrderRow) => void;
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
  editingJobOrder = null,
  orgId,
  userId,
  userSignatureData,
  operators,
  areas,
  onClose,
  onCreated,
  onUpdated,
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
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editingJobOrder) {
      setActivityType(editingJobOrder.activity_type ?? EQUIPMENT_REPAIR_ACTIVITY_TYPE);
      setPriority(editingJobOrder.priority);
      setTitle(editingJobOrder.title);
      setSiteOrWell(editingJobOrder.site_or_well ?? '');
      setAreaId(editingJobOrder.area_code_id ?? '');
      setAssignedOps(editingJobOrder.assigned_operator_ids ?? []);
      setEstHours(String(editingJobOrder.estimated_hours ?? 24));
      setDescription(editingJobOrder.description ?? '');
      setConfirmingCancel(false);
      setErrMsg(null);
      return;
    }
    if (!source) return;
    const sla = findJobOrderSlaByActivityType(EQUIPMENT_REPAIR_ACTIVITY_TYPE);
    setActivityType(EQUIPMENT_REPAIR_ACTIVITY_TYPE);
    setPriority(source.fromFlag ? 'high' : (sla?.defaultPriority ?? 'medium'));
    setTitle(buildDefaultTitle(source));
    setSiteOrWell(source.act.site_or_well ?? '');
    setAreaId(source.act.area_code_id ?? '');
    setAssignedOps(source.act.lead_operator_id ? [source.act.lead_operator_id] : []);
    setEstHours(String(sla?.slaHours ?? 24));
    setDescription(buildDefaultDescription(source));
    setConfirmingCancel(false);
    setErrMsg(null);
  }, [open, source, editingJobOrder]);

  function handleActivityTypeChange(nextType: string) {
    setActivityType(nextType);
    const sla = findJobOrderSlaByActivityType(nextType);
    if (sla) {
      setEstHours(String(sla.slaHours));
      if (!source?.fromFlag && !editingJobOrder) setPriority(sla.defaultPriority);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setErrMsg('Task title is required.');
      return;
    }
    if (editingJobOrder) {
      setSaving(true);
      setErrMsg(null);
      const { data: updated, error } = await updateJobOrderDetailsRow(supabaseBrowser, editingJobOrder.id, {
        title: title.trim(),
        activity_type: activityType || null,
        priority,
        area_code_id: areaId || null,
        site_or_well: siteOrWell.trim() || null,
        description: description.trim() || null,
        assigned_operator_ids: assignedOps,
        estimated_hours: Number(estHours) || 24,
      });
      setSaving(false);
      if (error || !updated) {
        const msg = error ?? 'Failed to update task.';
        setErrMsg(msg);
        onError?.(`Task update error: ${msg}`);
        return;
      }
      onUpdated?.(updated);
      onClose();
      return;
    }
    if (!source) {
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

  async function handleCancelTask() {
    if (!editingJobOrder) return;
    setSaving(true);
    setErrMsg(null);
    const { data: cancelled, error } = await updateJobOrderStatusRow(supabaseBrowser, editingJobOrder.id, {
      status: 'cancelled',
      completed_at: null,
    });
    setSaving(false);
    if (error || !cancelled) {
      const msg = error ?? 'Failed to cancel task.';
      setErrMsg(msg);
      onError?.(`Cancel task error: ${msg}`);
      return;
    }
    onUpdated?.(cancelled);
    onClose();
  }

  const toggleOp = (opId: string) =>
    setAssignedOps((prev) => (prev.includes(opId) ? prev.filter((x) => x !== opId) : [...prev, opId]));

  const isEdit = editingJobOrder !== null;
  const canCancelEdit = isEdit && (editingJobOrder.status === 'pending' || editingJobOrder.status === 'in_progress' || editingJobOrder.status === 'submitted');
  const modalTitle = isEdit
    ? (editingJobOrder.source_activity_id ? 'Edit Follow-Up Task' : 'Edit Job Order')
    : 'Create Pending Follow-Up Task';
  const modalSubtitle = isEdit
    ? `${editingJobOrder.jo_number} · Update crew, priority, site, or instructions.`
    : 'Queues a pending Job Order linked to this activity and notifies assigned operators.';

  return (
    <Modal
      open={open && (source !== null || isEdit)}
      onClose={onClose}
      title={modalTitle}
      titleId="followup-task-modal-title"
      subtitle={modalSubtitle}
      asForm
      busy={saving}
      onSubmit={handleSubmit}
      footer={
        <div className="row-between-wrap w-full u-gap-6px">
          <div className="row-wrap u-gap-6px">
            {canCancelEdit && !confirmingCancel && (
              <button
                type="button"
                className="btn btn-sm btn-danger-soft"
                disabled={saving}
                onClick={() => setConfirmingCancel(true)}
              >
                Cancel Task
              </button>
            )}
            {canCancelEdit && confirmingCancel && (
              <>
                <button
                  type="button"
                  className="btn btn-sm btn-danger-soft"
                  disabled={saving}
                  onClick={() => void handleCancelTask()}
                >
                  {saving ? 'Cancelling…' : 'Confirm Cancel Task'}
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={saving}
                  onClick={() => setConfirmingCancel(false)}
                >
                  Keep Open
                </button>
              </>
            )}
          </div>
          <div className="row-end">
            <button type="button" className="btn btn-sm" onClick={onClose} disabled={saving}>
              Close
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving || !title.trim()}>
              {saving ? (isEdit ? 'Saving…' : 'Dispatching…') : (isEdit ? 'Save Changes' : 'Create Pending Task')}
            </button>
          </div>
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
              {ACTIVITY_TYPES.filter(a=>currentMeterType(a.id)===a.id || activityType===a.id).map((a) => (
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

        <div className="field-group">
          <div className="field-label">
            <span>Assign Crew Operators (notified on dispatch)</span>
            <div className="followup-crew-scroll" role="group" aria-label="Assign Crew Operators">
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
          </div>
        </div>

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
