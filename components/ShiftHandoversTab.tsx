'use client';

import { useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import type { DailyActivityRow, ShiftHandoverRow } from '@/lib/activity-types';
import { getErrorMessage, isNetworkErrorMessage } from '@/lib/error-utils';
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

    try {
      const sb = supabaseBrowser();
      const { data, error } = await sb
        .from('shift_handovers')
        .insert(payload)
        .select('*')
        .single();

      setSavingHo(false);
      if (error) {
        if (isNetworkErrorMessage(error.message)) {
          await queueHandoverOffline();
          return;
        }
        onBannerMsg(`Handover save error: ${error.message}`);
        return;
      }
      onHandoverCreated(data as ShiftHandoverRow);
      setHoSummary('');
      setHoPending('');
      setHoChemFuel('');
      setHoIsSample(sampleOnlyHandover);
      onBannerMsg('✓ Shift handover recorded.');
    } catch (err: unknown) {
      const message = getErrorMessage(err, 'Handover save failed');
      if ((typeof navigator !== 'undefined' && !navigator.onLine) || isNetworkErrorMessage(message)) {
        await queueHandoverOffline();
        return;
      }
      setSavingHo(false);
      onBannerMsg(`Handover save error: ${message}`);
    }
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 14, alignItems: 'start' }}>
      <div style={{ display: 'grid', gap: 12, position: 'sticky', top: 68 }}>
        {/* Daily Huddle Brief Card */}
        <div className="card" style={{ padding: 14, display: 'grid', gap: 10 }}>
          <strong style={{ fontSize: 15 }}>Daily Operations Huddle Brief ({date})</strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
            <StatCard
              label="Field Activities Today"
              value={realDateActivities.length}
              subtitle={`${realDateActivities.filter((a) => a.status === 'verified').length} verified`}
              subtitleTone="ok"
            />
            <StatCard
              label="Open Alerts"
              value={<span style={{ fontSize: 16 }}>{idleOnDutyCount} idle on-duty</span>}
              subtitle={`${openHighJos} high-prio JO · ${overduePms} overdue PM`}
              subtitleTone={openHighJos + overduePms > 0 ? 'warn' : 'default'}
            />
          </div>
        </div>

        {canLogHandover && (
          <form className="card" onSubmit={handleSaveHandover} style={{ padding: 14, display: 'grid', gap: 10 }}>
            <strong style={{ fontSize: 14.5 }}>Log Shift Handover Note</strong>
            <div className="grid-2" style={{ gap: 8, alignItems: 'end' }}>
              <label style={{ display: 'grid', gap: 3, fontSize: 12, fontWeight: 600 }}>
                Station / Area
                <select className="input" value={hoAreaId} onChange={(e) => setHoAreaId(e.target.value)}>
                  <option value="">All / General</option>
                  {stationAreas.map((a) => (
                    <option key={a.id} value={a.id}>{a.code}</option>
                  ))}
                </select>
              </label>
              <label style={{ display: 'grid', gap: 3, fontSize: 12, fontWeight: 600 }}>
                Plant Status
                <select className="input" value={hoPlantStatus} onChange={(e) => setHoPlantStatus(e.target.value as 'normal' | 'watch' | 'critical')}>
                  <option value="normal">Normal</option>
                  <option value="watch">Watch / Caution</option>
                  <option value="critical">Critical Alert</option>
                </select>
              </label>
              <label style={{ display: 'grid', gap: 3, fontSize: 12, fontWeight: 600 }}>
                Outgoing Operator
                <select className="input" value={hoOutOpId} onChange={(e) => setHoOutOpId(e.target.value)}>
                  <option value="">— Select —</option>
                  {operators.map((o) => (
                    <option key={o.id} value={o.id}>{o.full_name}</option>
                  ))}
                </select>
              </label>
              <label style={{ display: 'grid', gap: 3, fontSize: 12, fontWeight: 600 }}>
                Incoming Operator
                <select className="input" value={hoInOpId} onChange={(e) => setHoInOpId(e.target.value)}>
                  <option value="">— Select —</option>
                  {operators.map((o) => (
                    <option key={o.id} value={o.id}>{o.full_name}</option>
                  ))}
                </select>
              </label>
            </div>
            <label style={{ display: 'grid', gap: 3, fontSize: 12, fontWeight: 600 }}>
              Shift Summary *
              <textarea
                className="input"
                required
                rows={2}
                placeholder="Pump run status, tank levels, major actions completed…"
                value={hoSummary}
                onChange={(e) => setHoSummary(e.target.value)}
                style={{ minHeight: 56 }}
              />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12, fontWeight: 600 }}>
              Pending / Follow-up Items
              <input className="input" value={hoPending} onChange={(e) => setHoPending(e.target.value)} placeholder="Items for incoming shift" />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12, fontWeight: 600 }}>
              Chemical / Fuel Notes
              <input className="input" value={hoChemFuel} onChange={(e) => setHoChemFuel(e.target.value)} placeholder="Chlorine stock, diesel level, etc." />
            </label>
            {sampleOnlyHandover ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, fontWeight: 600, padding: '6px 10px', borderRadius: 6, background: 'var(--warn-bg)', color: 'var(--warn-fg)', border: '1px solid var(--warn-border)' }}>
                <span>Sample mode only — department head handover entries auto-delete in 24h (real handovers are logged by operators or admins).</span>
              </div>
            ) : canLogSample && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, fontWeight: 600, padding: '6px 10px', borderRadius: 6, background: 'var(--warn-bg)', color: 'var(--warn-fg)', border: '1px solid var(--warn-border)', cursor: 'pointer' }}>
                <input type="checkbox" checked={hoIsSample} onChange={(e) => setHoIsSample(e.target.checked)} />
                <span>Log as sample (auto-deletes in 24h)</span>
              </label>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
              <button type="submit" className="btn btn-primary" style={{ justifySelf: 'start' }} disabled={savingHo}>
                {savingHo ? 'Saving Handover…' : sampleOnlyHandover ? 'Save Sample Handover' : 'Save Handover Entry'}
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="card" style={{ padding: 14, display: 'grid', gap: 10 }}>
        <strong style={{ fontSize: 14.5 }}>Recent Shift Handovers (Last 14 Days)</strong>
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
            const statusColor =
              h.plant_status === 'critical' ? 'var(--danger)' : h.plant_status === 'watch' ? 'var(--warn-fg)' : 'var(--ok-fg)';
            return (
              <div
                key={h.id}
                style={{
                  padding: 10,
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  borderLeft: `4px solid ${statusColor}`,
                  display: 'grid',
                  gap: 4,
                  fontSize: 12.5,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <b>{h.handover_date} · {area ? area.code : 'All Stations'}</b>
                  <span style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                    {h.is_sample && <SampleBadge expiresAt={h.sample_expires_at} />}
                    <Badge size="sm" tone={h.plant_status === 'critical' ? 'danger' : h.plant_status === 'watch' ? 'warn' : 'ok'}>
                      {h.plant_status.toUpperCase()}
                    </Badge>
                  </span>
                </div>
                {(outOp || inOp) && (
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    {outOp?.full_name ?? 'Outgoing'} → {inOp?.full_name ?? 'Incoming'}
                  </div>
                )}
                <div>{h.summary}</div>
                {h.pending_items && <div style={{ color: 'var(--warn-fg)' }}><b>Pending:</b> {h.pending_items}</div>}
                {h.chemical_fuel_notes && <div style={{ color: 'var(--text-secondary)' }}><b>Chem/Fuel:</b> {h.chemical_fuel_notes}</div>}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
