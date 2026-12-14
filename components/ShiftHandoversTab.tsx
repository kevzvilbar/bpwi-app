'use client';

import { useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import type { DailyActivityRow, ShiftHandoverRow } from '@/lib/activity-types';
import { formatHandoverStillDownLines, type JobOrderAttemptSummary } from '@/lib/job-order-attempts';
import { isNetworkErrorMessage } from '@/lib/error-utils';
import { insertShiftHandoverRow } from '@/lib/field-ops-api';
import { enqueueOfflineMutation } from '@/lib/offline-queue';
import { newClientId } from '@/lib/offline-sync-core';
import { Badge, EmptyState, StatCard } from '@/components/ui';
import { SampleBadge } from '@/components/SampleBadge';

type HoOp = { id: string; full_name: string };
type HoArea = { id: string; code: string };

interface ShiftHandoversTabProps {
  orgId: string;
  userId: string;
  operatorId: string | null;
  date: string;
  canLogHandover: boolean;
  canLogRealHandover?: boolean;
  canLogSample?: boolean;
  dateActivities: DailyActivityRow[];
  idleOnDutyCount: number;
  openHighJos: number;
  overduePms: number;
  handovers: ShiftHandoverRow[];
  operators: HoOp[];
  stationAreas: HoArea[];
  opBy: Map<string, HoOp>;
  areaBy: Map<string, HoArea>;
  onHandoverCreated: (ho: ShiftHandoverRow) => void;
  onBannerMsg: (msg: string) => void;
  stillDownJobOrders?: readonly JobOrderAttemptSummary[];
}

export default function ShiftHandoversTab({
  orgId,
  userId,
  operatorId,
  date,
  canLogHandover,
  canLogRealHandover = true,
  canLogSample = false,
  dateActivities,
  idleOnDutyCount,
  openHighJos,
  overduePms,
  handovers,
  operators,
  stationAreas,
  opBy,
  areaBy,
  onHandoverCreated,
  onBannerMsg,
  stillDownJobOrders = [],
}: ShiftHandoversTabProps) {
  const sampleOnlyHandover = !canLogRealHandover && canLogSample;
  const [hoAreaId, setHoAreaId] = useState('');
  const [hoOutOpId, setHoOutOpId] = useState(operatorId ?? '');
  const [hoInOpId, setHoInOpId] = useState('');
  const [hoPlantStatus, setHoPlantStatus] = useState<'normal' | 'watch' | 'critical'>('normal');
  const [hoSummary, setHoSummary] = useState('');
  const [hoPending, setHoPending] = useState('');
  const [hoChemFuel, setHoChemFuel] = useState('');
  const [hoIsSample, setHoIsSample] = useState(sampleOnlyHandover);
  const [savingHo, setSavingHo] = useState(false);
  const realDateActivities = dateActivities.filter((a) => !a.is_sample);

  async function handleSaveHandover(e: React.FormEvent) {
    e.preventDefault();
    if (!hoSummary.trim()) return;
    setSavingHo(true);

    const handoverId = newClientId();
    const createdAtIso = new Date().toISOString();
    const payload = {
      id: handoverId,
      organization_id: orgId,
      handover_date: date,
      shift_type_id: null,
      area_code_id: hoAreaId || null,
      outgoing_operator_id: hoOutOpId || null,
      incoming_operator_id: hoInOpId || null,
      plant_status: hoPlantStatus,
      summary: hoSummary.trim(),
      pending_items: hoPending.trim() || null,
      chemical_fuel_notes: hoChemFuel.trim() || null,
      created_by: userId,
      is_sample: sampleOnlyHandover ? true : (canLogSample ? hoIsSample : false),
      created_at: createdAtIso,
    };

    const queueHandoverOffline = async () => {
      await enqueueOfflineMutation({
        kind: 'shift_handover',
        targetId: handoverId,
        ownerUserId: userId,
        payload,
      });
      setSavingHo(false);
      onHandoverCreated(payload as ShiftHandoverRow);
      setHoSummary('');
      setHoPending('');
      setHoChemFuel('');
      setHoIsSample(sampleOnlyHandover);
      onBannerMsg('Saved offline — shift handover will sync when signal returns.');
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      await queueHandoverOffline();
      return;
    }

    const { data, error } = await insertShiftHandoverRow(supabaseBrowser, payload);
    if (error || !data) {
      const message = error ?? 'Handover save failed';
      if ((typeof navigator !== 'undefined' && !navigator.onLine) || isNetworkErrorMessage(message)) {
        await queueHandoverOffline();
        return;
      }
      setSavingHo(false);
      onBannerMsg(`Handover save error: ${message}`);
      return;
    }
    setSavingHo(false);
    onHandoverCreated(data);
    setHoSummary('');
    setHoPending('');
    setHoChemFuel('');
    setHoIsSample(sampleOnlyHandover);
    onBannerMsg('✓ Shift handover recorded.');
  }

  return (
    <div className="ho-layout">
      <div className="ho-sticky-col">
        {/* Daily Huddle Brief Card */}
        <div className="card ho-card">
          <strong className="ho-title">Daily Operations Huddle Brief ({date})</strong>
          <div className="ho-stat-grid">
            <StatCard
              label="Field Activities Today"
              value={realDateActivities.length}
              subtitle={`${realDateActivities.filter((a) => a.status === 'verified').length} verified`}
              subtitleTone="ok"
            />
            <StatCard
              label="Open Alerts"
              value={<span className="ho-idle-val">{idleOnDutyCount} idle on-duty</span>}
              subtitle={`${openHighJos} high-prio JO · ${overduePms} overdue PM`}
              subtitleTone={openHighJos + overduePms > 0 ? 'warn' : 'default'}
            />
          </div>
        </div>

        {canLogHandover && (
          <form className="card ho-card" onSubmit={handleSaveHandover}>
            <strong className="ho-subtitle">Log Shift Handover Note</strong>
            <div className="grid-2 ho-form-grid">
              <label className="ho-field">
                Station / Area
                <select className="input" value={hoAreaId} onChange={(e) => setHoAreaId(e.target.value)}>
                  <option value="">All / General</option>
                  {stationAreas.map((a) => (
                    <option key={a.id} value={a.id}>{a.code}</option>
                  ))}
                </select>
              </label>
              <label className="ho-field">
                Plant Status
                <select className="input" value={hoPlantStatus} onChange={(e) => setHoPlantStatus(e.target.value as 'normal' | 'watch' | 'critical')}>
                  <option value="normal">Normal</option>
                  <option value="watch">Watch / Caution</option>
                  <option value="critical">Critical Alert</option>
                </select>
              </label>
              <label className="ho-field">
                Outgoing Operator
                <select className="input" value={hoOutOpId} onChange={(e) => setHoOutOpId(e.target.value)}>
                  <option value="">— Select —</option>
                  {operators.map((o) => (
                    <option key={o.id} value={o.id}>{o.full_name}</option>
                  ))}
                </select>
              </label>
              <label className="ho-field">
                Incoming Operator
                <select className="input" value={hoInOpId} onChange={(e) => setHoInOpId(e.target.value)}>
                  <option value="">— Select —</option>
                  {operators.map((o) => (
                    <option key={o.id} value={o.id}>{o.full_name}</option>
                  ))}
                </select>
              </label>
            </div>
            <label className="ho-field">
              Shift Summary *
              <textarea
                className="input ho-textarea"
                required
                rows={2}
                placeholder="Pump run status, tank levels, major actions completed…"
                value={hoSummary}
                onChange={(e) => setHoSummary(e.target.value)}
              />
            </label>
            <label className="ho-field">
              Pending / Follow-up Items
              <input className="input" value={hoPending} onChange={(e) => setHoPending(e.target.value)} placeholder="Items for incoming shift" />
            </label>
            {stillDownJobOrders.length > 0 && (
              <div className="alert alert-warn stack-xs text-xs">
                <div className="row-between-wrap u-gap-6px">
                  <b>{stillDownJobOrders.length} unresolved equipment repair{stillDownJobOrders.length === 1 ? '' : 's'} active today</b>
                  <button
                    type="button"
                    className="btn btn-xs"
                    onClick={() => {
                      const lines = formatHandoverStillDownLines(stillDownJobOrders);
                      setHoPending((prev) => {
                        const existing = prev.trim();
                        const missing = lines.filter((l) => !existing.includes(l));
                        if (missing.length === 0) return prev;
                        return existing ? `${existing}; ${missing.join('; ')}` : missing.join('; ');
                      });
                      setHoPlantStatus((prev) => (prev === 'normal' ? 'watch' : prev));
                    }}
                  >
                    Carry Over to Pending Items
                  </button>
                </div>
                <ul className="monitor-alert-sublist">
                  {stillDownJobOrders.map((item) => (
                    <li key={item.jo.id}>
                      {item.jo.jo_number}: {item.latestEquipmentName ?? item.jo.title} ({item.attemptCount} attempt{item.attemptCount === 1 ? '' : 's'})
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <label className="ho-field">
              Chemical / Fuel Notes
              <input className="input" value={hoChemFuel} onChange={(e) => setHoChemFuel(e.target.value)} placeholder="Chlorine stock, diesel level, etc." />
            </label>
            {sampleOnlyHandover ? (
              <div className="ho-sample-notice">
                <span>Sample mode only — department head handover entries auto-delete in 24h (real handovers are logged by operators or admins).</span>
              </div>
            ) : canLogSample && (
              <label className="ho-sample-notice ho-sample-toggle">
                <input type="checkbox" checked={hoIsSample} onChange={(e) => setHoIsSample(e.target.checked)} />
                <span>Log as sample (auto-deletes in 24h)</span>
              </label>
            )}
            <div className="ho-submit-row">
              <button type="submit" className="btn btn-primary" disabled={savingHo}>
                {savingHo ? 'Saving Handover…' : sampleOnlyHandover ? 'Save Sample Handover' : 'Save Handover Entry'}
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="card ho-card">
        <strong className="ho-subtitle">Recent Shift Handovers (Last 14 Days)</strong>
        {handovers.length === 0 ? (
          <EmptyState
            minHeight={160}
            title="No handover entries logged yet."
            description="Outgoing operators can log shift notes and pending items on the left."
          />
        ) : (
          handovers.map((h) => {
            const area = h.area_code_id ? areaBy.get(h.area_code_id) : undefined;
            const outOp = h.outgoing_operator_id ? opBy.get(h.outgoing_operator_id) : undefined;
            const inOp = h.incoming_operator_id ? opBy.get(h.incoming_operator_id) : undefined;
            const statusClass =
              h.plant_status === 'critical'
                ? 'ho-entry ho-entry-critical'
                : h.plant_status === 'watch'
                  ? 'ho-entry ho-entry-watch'
                  : 'ho-entry';
            return (
              <div key={h.id} className={statusClass}>
                <div className="ho-entry-head">
                  <b>{h.handover_date} · {area ? area.code : 'All Stations'}</b>
                  <span className="ho-entry-badges">
                    {h.is_sample && <SampleBadge expiresAt={h.sample_expires_at} />}
                    <Badge size="sm" tone={h.plant_status === 'critical' ? 'danger' : h.plant_status === 'watch' ? 'warn' : 'ok'}>
                      {h.plant_status.toUpperCase()}
                    </Badge>
                  </span>
                </div>
                {(outOp || inOp) && (
                  <div className="ho-entry-ops">
                    {outOp?.full_name ?? 'Outgoing'} → {inOp?.full_name ?? 'Incoming'}
                  </div>
                )}
                <div>{h.summary}</div>
                {h.pending_items && <div className="ho-entry-pending"><b>Pending:</b> {h.pending_items}</div>}
                {h.chemical_fuel_notes && <div className="ho-entry-chem"><b>Chem/Fuel:</b> {h.chemical_fuel_notes}</div>}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
