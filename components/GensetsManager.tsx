'use client';

import { useState, type Dispatch, type SetStateAction } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import ConfirmDialog from '@/components/ConfirmDialog';
import {
  canAssignGensetToLocation,
  findActiveGensetsAtFacilityRoot,
  GENSET_STATUS_LABELS,
  isGensetHostableLocation,
  isMissingGensetAssignmentsTableError,
  isMissingGensetsTableError,
  normalizeGensetKey,
  resolveGensetFacilityRoot,
  type GensetAssignmentRow,
  type GensetRow,
  type GensetStatus,
  type GensetTransferRow,
} from '@/lib/gensets';
import type { PmLocationOption } from '@/lib/pm-locations';

interface GensetsManagerProps {
  orgId: string;
  canEdit: boolean;
  tableReady: boolean;
  gensets: GensetRow[];
  setGensets: Dispatch<SetStateAction<GensetRow[]>>;
  savedLocations: PmLocationOption[];
}

export default function GensetsManager({
  orgId,
  canEdit,
  tableReady,
  gensets,
  setGensets,
  savedLocations,
}: GensetsManagerProps) {
  const [newControlNo, setNewControlNo] = useState('');
  const [newKva, setNewKva] = useState('');
  const [newBrand, setNewBrand] = useState('');
  const [newStatus, setNewStatus] = useState<GensetStatus>('active');
  const [newLocation, setNewLocation] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editControlNo, setEditControlNo] = useState('');
  const [editKva, setEditKva] = useState('');
  const [editBrand, setEditBrand] = useState('');
  const [editStatus, setEditStatus] = useState<GensetStatus>('active');
  const [editLocation, setEditLocation] = useState('');
  const [moveReason, setMoveReason] = useState('');
  const [moveEffectiveAt, setMoveEffectiveAt] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const [historyForId, setHistoryForId] = useState<string | null>(null);
  const [assignments, setAssignments] = useState<GensetAssignmentRow[]>([]);
  const [transfers, setTransfers] = useState<GensetTransferRow[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const [swapOpen, setSwapOpen] = useState(false);
  const [swapAId, setSwapAId] = useState('');
  const [swapBId, setSwapBId] = useState('');
  const [swapEffectiveAt, setSwapEffectiveAt] = useState('');
  const [swapReason, setSwapReason] = useState('');

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<GensetRow | null>(null);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !tableReady || busy) return;
    const ctrl = newControlNo.trim().replace(/\s+/g, ' ');
    if (!ctrl) return;
    if (gensets.some((g) => normalizeGensetKey(g.control_no) === normalizeGensetKey(ctrl))) {
      setErrorMsg(`Genset "${ctrl}" already exists in the registry.`);
      return;
    }
    const locCheck = canAssignGensetToLocation(gensets, newLocation, newStatus, undefined, savedLocations);
    if (!locCheck.ok) {
      setErrorMsg(locCheck.error);
      return;
    }

    setBusy(true);
    setErrorMsg('');
    const cleanLoc = newStatus === 'active' ? (newLocation.trim() || null) : null;
    const { data, error } = await supabaseBrowser()
      .from('gensets')
      .insert({
        organization_id: orgId,
        control_no: ctrl,
        kva_rating: newKva.trim() || null,
        brand_model: newBrand.trim() || null,
        status: newStatus,
        current_location: cleanLoc,
      })
      .select('id, control_no, brand_model, kva_rating, fuel_type, status, current_location, notes')
      .single();
    setBusy(false);

    if (error) {
      setErrorMsg(
        isMissingGensetsTableError(error)
          ? 'Gensets registry table is not installed yet. Run migration 033_genset_registry.sql first.'
          : error.message,
      );
      return;
    }
    if (data) {
      setGensets((prev) => [...prev, data as GensetRow].sort((a, b) => a.control_no.localeCompare(b.control_no)));
    }
    setNewControlNo('');
    setNewKva('');
    setNewBrand('');
    setNewStatus('active');
    setNewLocation('');
  };

  const startEdit = (g: GensetRow) => {
    setEditingId(g.id);
    setEditControlNo(g.control_no);
    setEditKva(g.kva_rating ?? '');
    setEditBrand(g.brand_model ?? '');
    setEditStatus(g.status);
    setEditLocation(g.status === 'active' ? (g.current_location ?? '') : '');
    setEditNotes(g.notes ?? '');
    setMoveReason('');
    setMoveEffectiveAt('');
    setErrorMsg('');
  };

  const handleSaveEdit = async (original: GensetRow) => {
    if (!canEdit || !tableReady || busy) return;
    const ctrl = editControlNo.trim().replace(/\s+/g, ' ');
    if (!ctrl) {
      setErrorMsg('Control # cannot be empty.');
      return;
    }
    if (gensets.some((g) => g.id !== original.id && normalizeGensetKey(g.control_no) === normalizeGensetKey(ctrl))) {
      setErrorMsg(`Another genset already uses Control # "${ctrl}".`);
      return;
    }
    const locCheck = canAssignGensetToLocation(gensets, editLocation, editStatus, original.id, savedLocations);
    if (!locCheck.ok) {
      setErrorMsg(locCheck.error);
      return;
    }

    const nextLoc = editStatus === 'active' ? (editLocation.trim() || null) : null;
    const origLoc = original.current_location ?? null;
    const nextKva = editKva.trim() || null;
    const nextBrand = editBrand.trim() || null;
    const nextNotes = editNotes.trim() || null;

    const metaChanged =
      ctrl !== original.control_no ||
      nextKva !== (original.kva_rating ?? null) ||
      nextBrand !== (original.brand_model ?? null) ||
      nextNotes !== (original.notes ?? null);
    const transferChanged = editStatus !== original.status || nextLoc !== origLoc;

    let isoEffectiveAt: string | undefined;
    if (transferChanged && moveEffectiveAt.trim()) {
      const parsed = new Date(moveEffectiveAt);
      if (Number.isNaN(parsed.getTime())) {
        setErrorMsg('Enter a valid transfer date and time.');
        return;
      }
      if (parsed.getTime() > Date.now() + 5 * 60_000) {
        setErrorMsg('Transfer effective timestamp cannot be in the future.');
        return;
      }
      isoEffectiveAt = parsed.toISOString();
    }

    setBusy(true);
    setErrorMsg('');
    const sb = supabaseBrowser();
    let latestRow: GensetRow | null = original;

    if (metaChanged) {
      const { data: metaData, error: metaError } = await sb
        .from('gensets')
        .update({
          control_no: ctrl,
          kva_rating: nextKva,
          brand_model: nextBrand,
          notes: nextNotes,
          updated_at: new Date().toISOString(),
        })
        .eq('id', original.id)
        .select('id, control_no, brand_model, kva_rating, fuel_type, status, current_location, notes')
        .single();

      if (metaError) {
        setBusy(false);
        setErrorMsg(metaError.message);
        return;
      }
      if (metaData) latestRow = metaData as GensetRow;
    }

    if (transferChanged) {
      const { data: rpcRes, error: rpcErr } = await sb.rpc('transfer_genset', {
        p_genset_id: original.id,
        p_to_location: nextLoc,
        p_new_status: editStatus,
        ...(isoEffectiveAt ? { p_effective_at: isoEffectiveAt } : {}),
        p_reason: moveReason.trim() || null,
      });

      if (rpcErr) {
        setBusy(false);
        if (metaChanged && latestRow) {
          setGensets((prev) =>
            prev.map((x) => (x.id === original.id ? latestRow! : x)).sort((a, b) => a.control_no.localeCompare(b.control_no)),
          );
        }
        setErrorMsg(rpcErr.message);
        return;
      }

      const payload = (rpcRes ?? {}) as { genset?: GensetRow };
      if (payload.genset) latestRow = payload.genset;
    }

    setBusy(false);
    if (latestRow) {
      setGensets((prev) =>
        prev.map((x) => (x.id === original.id ? latestRow! : x)).sort((a, b) => a.control_no.localeCompare(b.control_no)),
      );
    }
    setEditingId(null);
    if (historyForId === original.id || transferChanged) {
      setHistoryForId(original.id);
      await fetchHistoryRows(original.id);
    }
  };

  const handleDelete = async (g: GensetRow) => {
    if (!canEdit || !tableReady || busy) return;
    setBusy(true);
    setErrorMsg('');
    const { error } = await supabaseBrowser().from('gensets').delete().eq('id', g.id);
    setBusy(false);
    setConfirmDelete(null);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setGensets((prev) => prev.filter((x) => x.id !== g.id));
    if (editingId === g.id) setEditingId(null);
    if (historyForId === g.id) setHistoryForId(null);
  };

  const fetchHistoryRows = async (gensetId: string) => {
    setLoadingHistory(true);
    const sb = supabaseBrowser();
    const asgRes = await sb
      .from('genset_assignments')
      .select('id, genset_id, location_id, location_name, status, effective_from, effective_to, reason, assigned_by, created_at')
      .eq('genset_id', gensetId)
      .order('effective_from', { ascending: false })
      .limit(20);

    if (!asgRes.error && Array.isArray(asgRes.data)) {
      setLoadingHistory(false);
      setAssignments(asgRes.data as GensetAssignmentRow[]);
      setTransfers([]);
      return;
    }

    if (asgRes.error && !isMissingGensetAssignmentsTableError(asgRes.error)) {
      setLoadingHistory(false);
      setErrorMsg(asgRes.error.message);
      setAssignments([]);
      setTransfers([]);
      return;
    }

    const trRes = await sb
      .from('genset_transfers')
      .select('id, genset_id, from_location, to_location, from_status, to_status, reason, moved_by, moved_at')
      .eq('genset_id', gensetId)
      .order('moved_at', { ascending: false })
      .limit(20);
    setLoadingHistory(false);
    if (trRes.error) {
      setErrorMsg(trRes.error.message);
      setAssignments([]);
      setTransfers([]);
      return;
    }
    setAssignments([]);
    setTransfers((trRes.data ?? []) as GensetTransferRow[]);
  };

  const handleSwapGensets = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !tableReady || busy || !swapAId || !swapBId || swapAId === swapBId) return;

    let isoEffectiveAt: string | undefined;
    if (swapEffectiveAt.trim()) {
      const parsed = new Date(swapEffectiveAt);
      if (Number.isNaN(parsed.getTime())) {
        setErrorMsg('Enter a valid swap date and time.');
        return;
      }
      if (parsed.getTime() > Date.now() + 5 * 60_000) {
        setErrorMsg('Swap effective timestamp cannot be in the future.');
        return;
      }
      isoEffectiveAt = parsed.toISOString();
    }

    setBusy(true);
    setErrorMsg('');
    const { data, error } = await supabaseBrowser().rpc('swap_gensets', {
      p_genset_a_id: swapAId,
      p_genset_b_id: swapBId,
      ...(isoEffectiveAt ? { p_effective_at: isoEffectiveAt } : {}),
      p_reason: swapReason.trim() || null,
    });
    setBusy(false);

    if (error) {
      setErrorMsg(error.message);
      return;
    }

    const payload = (data ?? {}) as { genset_a?: GensetRow; genset_b?: GensetRow };
    if (payload.genset_a || payload.genset_b) {
      setGensets((prev) =>
        prev
          .map((g) => {
            if (payload.genset_a && g.id === payload.genset_a.id) return payload.genset_a;
            if (payload.genset_b && g.id === payload.genset_b.id) return payload.genset_b;
            return g;
          })
          .sort((a, b) => a.control_no.localeCompare(b.control_no)),
      );
    }

    const refreshedId = historyForId === swapAId || historyForId === swapBId ? historyForId : null;
    setSwapOpen(false);
    setSwapAId('');
    setSwapBId('');
    setSwapEffectiveAt('');
    setSwapReason('');
    if (refreshedId) {
      await fetchHistoryRows(refreshedId);
    }
  };

  const loadHistory = async (gensetId: string) => {
    if (historyForId === gensetId && !loadingHistory) {
      setHistoryForId(null);
      return;
    }
    setHistoryForId(gensetId);
    await fetchHistoryRows(gensetId);
  };

  const renderLocationOptions = (excludeId?: string, currentVal?: string, statusVal: GensetStatus = 'active') => {
    const cleanCurrent = currentVal?.trim() ?? '';
    const hostableLocations = savedLocations.filter(
      (l) => isGensetHostableLocation(l) || (cleanCurrent && normalizeGensetKey(l.name) === normalizeGensetKey(cleanCurrent)),
    );
    const knownNames = new Set(hostableLocations.map((l) => normalizeGensetKey(l.name)));
    const extraCurrent =
      cleanCurrent && !knownNames.has(normalizeGensetKey(cleanCurrent)) ? [cleanCurrent] : [];

    return (
      <>
        <option value="">
          {statusVal === 'active' ? '— Select host site —' : '— Yard / Standby (no site) —'}
        </option>
        {extraCurrent.map((loc) => (
          <option key={loc} value={loc}>
            {loc} (current)
          </option>
        ))}
        {hostableLocations.map((loc) => {
          const root = resolveGensetFacilityRoot(loc.name, savedLocations);
          const occupants = findActiveGensetsAtFacilityRoot(gensets, loc.name, savedLocations, excludeId);
          const full = occupants.length >= root.maxActiveGensets;
          const blocked = statusVal === 'active' && full;
          const occupancyNote = full
            ? root.maxActiveGensets === 1
              ? ` — Occupied by ${occupants[0].control_no}`
              : ` — Full ${occupants.length}/${root.maxActiveGensets} (${occupants.map((o) => o.control_no).join(', ')})`
            : root.maxActiveGensets > 1
              ? ` (${occupants.length}/${root.maxActiveGensets} active)`
              : '';
          return (
            <option key={loc.name} value={loc.name} disabled={blocked}>
              {loc.name}
              {occupancyNote}
            </option>
          );
        })}
      </>
    );
  };

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <style>{`
        .genset-site-field { grid-column: span 2; }
        @media (max-width: 480px) {
          .genset-site-field { grid-column: span 1; }
        }
      `}</style>
      {!tableReady && (
        <div
          style={{
            fontSize: 12,
            padding: '8px 10px',
            borderRadius: 6,
            background: 'var(--warn-bg)',
            color: 'var(--warn-fg)',
            border: '1px solid var(--warn-border)',
          }}
        >
          The <code>gensets</code> table is not installed in Supabase yet. Run migration{' '}
          <code>033_genset_registry.sql</code> to manage Genset Control #s and site assignments.
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          style={{
            fontSize: 12,
            padding: '7px 10px',
            borderRadius: 6,
            background: 'var(--danger-bg)',
            color: 'var(--danger-fg)',
            border: '1px solid var(--danger-border)',
            fontWeight: 600,
          }}
        >
          {errorMsg}
        </div>
      )}

      {canEdit && tableReady && (
        <form
          onSubmit={(e) => void handleAdd(e)}
          className="card"
          style={{ padding: 10, display: 'grid', gap: 8, background: 'var(--surface-muted)' }}
        >
          <div style={{ fontSize: 12.5, fontWeight: 700 }}>Register Genset</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))', gap: 8 }}>
            <label className="field-label" style={{ minWidth: 0 }}>
              Control #
              <input
                className="input"
                aria-label="Genset Control #"
                placeholder="e.g. GS-04"
                value={newControlNo}
                onChange={(e) => setNewControlNo(e.target.value)}
                disabled={busy}
              />
            </label>
            <label className="field-label" style={{ minWidth: 0 }}>
              kVA Rating
              <input
                className="input"
                aria-label="kVA Rating"
                placeholder="e.g. 100 kVA"
                value={newKva}
                onChange={(e) => setNewKva(e.target.value)}
                disabled={busy}
              />
            </label>
            <label className="field-label" style={{ minWidth: 0 }}>
              Brand / Model
              <input
                className="input"
                aria-label="Brand / Model"
                placeholder="Optional"
                value={newBrand}
                onChange={(e) => setNewBrand(e.target.value)}
                disabled={busy}
              />
            </label>
            <label className="field-label" style={{ minWidth: 0 }}>
              Status
              <select
                className="input"
                aria-label="Genset status"
                value={newStatus}
                onChange={(e) => {
                  const next = e.target.value as GensetStatus;
                  setNewStatus(next);
                  if (next !== 'active') setNewLocation('');
                }}
                disabled={busy}
              >
                {(Object.keys(GENSET_STATUS_LABELS) as GensetStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {GENSET_STATUS_LABELS[st]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field-label genset-site-field" style={{ minWidth: 0 }}>
              Assigned site
              <select
                className="input"
                aria-label="Assigned site"
                value={newStatus === 'active' ? newLocation : ''}
                onChange={(e) => setNewLocation(e.target.value)}
                disabled={busy || newStatus !== 'active'}
              >
                {renderLocationOptions(undefined, newLocation, newStatus)}
              </select>
            </label>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              Active gensets require an allowed host site (respecting each facility&apos;s capacity). Non-active units stay in Yard / Standby.
            </span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {gensets.filter((x) => x.status === 'active' && Boolean(x.current_location)).length >= 2 && (
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => {
                    const actives = gensets.filter((x) => x.status === 'active' && Boolean(x.current_location));
                    setSwapOpen((v) => !v);
                    if (!swapAId && actives[0]) setSwapAId(actives[0].id);
                    if (!swapBId && actives[1]) setSwapBId(actives[1].id);
                  }}
                >
                  {swapOpen ? 'Cancel Swap' : 'Swap 2 Units'}
                </button>
              )}
              <button
                type="submit"
                className="btn btn-add"
                disabled={busy || !newControlNo.trim() || (newStatus === 'active' && !newLocation.trim())}
              >
                + Add genset
              </button>
            </div>
          </div>
        </form>
      )}

      {canEdit && tableReady && swapOpen && (
        <form
          onSubmit={(e) => void handleSwapGensets(e)}
          className="card"
          style={{ padding: 10, display: 'grid', gap: 8, borderColor: 'var(--accent)', background: 'var(--surface)' }}
        >
          <div style={{ fontSize: 12.5, fontWeight: 700 }}>Atomic Swap Between Two Active Sites</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8 }}>
            <label className="field-label" style={{ minWidth: 0 }}>
              First Active Unit
              <select
                className="input"
                aria-label="Swap Unit A"
                value={swapAId}
                onChange={(e) => setSwapAId(e.target.value)}
                disabled={busy}
              >
                <option value="">— Select Unit A —</option>
                {gensets
                  .filter((x) => x.status === 'active' && Boolean(x.current_location))
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.control_no} · {x.current_location}
                    </option>
                  ))}
              </select>
            </label>
            <label className="field-label" style={{ minWidth: 0 }}>
              Second Active Unit
              <select
                className="input"
                aria-label="Swap Unit B"
                value={swapBId}
                onChange={(e) => setSwapBId(e.target.value)}
                disabled={busy}
              >
                <option value="">— Select Unit B —</option>
                {gensets
                  .filter((x) => x.status === 'active' && Boolean(x.current_location) && x.id !== swapAId)
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.control_no} · {x.current_location}
                    </option>
                  ))}
              </select>
            </label>
            <label className="field-label" style={{ minWidth: 0 }}>
              Swap effective date/time (optional)
              <input
                type="datetime-local"
                className="input"
                aria-label="Swap effective date/time"
                value={swapEffectiveAt}
                onChange={(e) => setSwapEffectiveAt(e.target.value)}
                disabled={busy}
              />
            </label>
            <label className="field-label" style={{ minWidth: 0 }}>
              Swap reason (optional)
              <input
                className="input"
                aria-label="Swap reason"
                placeholder="e.g. Direct kVA capacity swap"
                value={swapReason}
                onChange={(e) => setSwapReason(e.target.value)}
                disabled={busy}
              />
            </label>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <button type="button" className="btn" disabled={busy} onClick={() => setSwapOpen(false)}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || !swapAId || !swapBId || swapAId === swapBId}
            >
              Confirm Swap
            </button>
          </div>
        </form>
      )}

      <div style={{ display: 'grid', gap: 8 }}>
        {gensets.length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', textAlign: 'center', padding: '14px 0' }}>
            No gensets registered yet.
          </div>
        ) : (
          gensets.map((g) => {
            const isEditing = editingId === g.id;
            const showHistory = historyForId === g.id;
            const transferChanged =
              isEditing &&
              (editStatus !== g.status ||
                (editStatus === 'active' ? editLocation.trim() : '') !== (g.current_location ?? ''));
            return (
              <div key={g.id} className="card" style={{ padding: 10, display: 'grid', gap: 8 }}>
                {!isEditing ? (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ display: 'grid', gap: 2 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: 13.5 }}>{g.control_no}</strong>
                        {g.kva_rating && <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>· {g.kva_rating}</span>}
                        {g.brand_model && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>· {g.brand_model}</span>}
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            padding: '1px 7px',
                            borderRadius: 999,
                            background: g.status === 'active' ? 'var(--ok-bg)' : g.status === 'under_repair' ? 'var(--warn-bg)' : 'var(--surface-muted)',
                            color: g.status === 'active' ? 'var(--ok-fg)' : g.status === 'under_repair' ? 'var(--warn-fg)' : 'var(--text-secondary)',
                          }}
                        >
                          {GENSET_STATUS_LABELS[g.status]}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        Site: <b>{g.current_location || 'Yard / Unassigned'}</b>
                        {g.notes ? ` · ${g.notes}` : ''}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button type="button" className="btn" style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => void loadHistory(g.id)}>
                        {showHistory ? 'Hide history' : 'History'}
                      </button>
                      {canEdit && tableReady && (
                        <>
                          <button type="button" className="btn" style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => startEdit(g)}>
                            Move / Edit
                          </button>
                          <button
                            type="button"
                            className="btn"
                            style={{ padding: '4px 9px', fontSize: 12, color: 'var(--danger)' }}
                            disabled={busy}
                            onClick={() => setConfirmDelete(g)}
                          >
                            Delete
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'grid', gap: 8 }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))', gap: 8 }}>
                      <label className="field-label" style={{ minWidth: 0 }}>
                        Control #
                        <input className="input" aria-label="Edit Control #" value={editControlNo} onChange={(e) => setEditControlNo(e.target.value)} disabled={busy} />
                      </label>
                      <label className="field-label" style={{ minWidth: 0 }}>
                        kVA Rating
                        <input className="input" aria-label="Edit kVA" placeholder="kVA" value={editKva} onChange={(e) => setEditKva(e.target.value)} disabled={busy} />
                      </label>
                      <label className="field-label" style={{ minWidth: 0 }}>
                        Brand / Model
                        <input className="input" aria-label="Edit Brand" placeholder="Brand / Model" value={editBrand} onChange={(e) => setEditBrand(e.target.value)} disabled={busy} />
                      </label>
                      <label className="field-label" style={{ minWidth: 0 }}>
                        Status
                        <select
                          className="input"
                          aria-label="Edit status"
                          value={editStatus}
                          onChange={(e) => {
                            const next = e.target.value as GensetStatus;
                            setEditStatus(next);
                            if (next !== 'active') setEditLocation('');
                          }}
                          disabled={busy}
                        >
                          {(Object.keys(GENSET_STATUS_LABELS) as GensetStatus[]).map((st) => (
                            <option key={st} value={st}>
                              {GENSET_STATUS_LABELS[st]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="field-label genset-site-field" style={{ minWidth: 0 }}>
                        Assigned site
                        <select
                          className="input"
                          aria-label="Edit assigned site"
                          value={editStatus === 'active' ? editLocation : ''}
                          onChange={(e) => setEditLocation(e.target.value)}
                          disabled={busy || editStatus !== 'active'}
                        >
                          {renderLocationOptions(g.id, editLocation, editStatus)}
                        </select>
                      </label>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: transferChanged ? 'repeat(auto-fit, minmax(175px, 1fr))' : '1fr', gap: 8 }}>
                      {transferChanged && (
                        <>
                          <label className="field-label" style={{ minWidth: 0 }}>
                            Effective date/time (optional)
                            <input
                              type="datetime-local"
                              className="input"
                              aria-label="Effective date/time"
                              value={moveEffectiveAt}
                              onChange={(e) => setMoveEffectiveAt(e.target.value)}
                              disabled={busy}
                            />
                          </label>
                          <label className="field-label" style={{ minWidth: 0 }}>
                            Transfer / status reason (optional)
                            <input
                              className="input"
                              aria-label="Transfer / status reason"
                              placeholder="e.g. Backup swap or engine overhaul"
                              value={moveReason}
                              onChange={(e) => setMoveReason(e.target.value)}
                              disabled={busy}
                            />
                          </label>
                        </>
                      )}
                      <label className="field-label" style={{ minWidth: 0 }}>
                        Notes (optional)
                        <input
                          className="input"
                          placeholder="Notes (optional)"
                          value={editNotes}
                          onChange={(e) => setEditNotes(e.target.value)}
                          disabled={busy}
                        />
                      </label>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                      <button type="button" className="btn" disabled={busy} onClick={() => setEditingId(null)}>
                        Cancel
                      </button>
                      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleSaveEdit(g)}>
                        {busy ? 'Saving…' : 'Save changes'}
                      </button>
                    </div>
                  </div>
                )}

                {showHistory && (
                  <div style={{ borderTop: '1px solid var(--border-light)', paddingTop: 6, fontSize: 12, display: 'grid', gap: 4 }}>
                    <strong style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>Assignment &amp; Relocation History</strong>
                    {loadingHistory ? (
                      <span style={{ color: 'var(--text-muted)' }}>Loading…</span>
                    ) : assignments.length > 0 ? (
                      assignments.map((asg) => (
                        <div key={asg.id} style={{ color: 'var(--text-secondary)' }}>
                          <span>
                            {asg.effective_from.slice(0, 10)} → {asg.effective_to ? asg.effective_to.slice(0, 10) : 'Present'}:
                          </span>{' '}
                          <b>{asg.status === 'active' ? (asg.location_name || 'Assigned') : GENSET_STATUS_LABELS[asg.status]}</b>
                          {asg.reason ? ` (${asg.reason})` : ''}
                        </div>
                      ))
                    ) : transfers.length === 0 ? (
                      <span style={{ color: 'var(--text-muted)' }}>No relocations or status changes recorded yet.</span>
                    ) : (
                      transfers.map((tr) => {
                        const locMoved = (tr.from_location ?? '') !== (tr.to_location ?? '');
                        const statusMoved = tr.from_status && tr.to_status && tr.from_status !== tr.to_status;
                        return (
                          <div key={tr.id} style={{ color: 'var(--text-secondary)' }}>
                            <span>{tr.moved_at.slice(0, 10)}:</span>{' '}
                            {locMoved ? (
                              <>
                                <b>{tr.from_location || 'Yard'}</b> → <b>{tr.to_location || 'Yard'}</b>
                              </>
                            ) : (
                              <b>{tr.to_location || 'Yard'}</b>
                            )}
                            {statusMoved && tr.from_status && tr.to_status
                              ? ` · ${GENSET_STATUS_LABELS[tr.from_status]} → ${GENSET_STATUS_LABELS[tr.to_status]}`
                              : ''}
                            {tr.reason ? ` (${tr.reason})` : ''}
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <ConfirmDialog
        open={confirmDelete !== null}
        title={confirmDelete ? `Delete genset ${confirmDelete.control_no}?` : 'Delete genset?'}
        description="Deletes unused gensets with no history. Units that have relocation or status history cannot be deleted — edit and set Status to Retired instead."
        confirmLabel={busy ? 'Deleting…' : 'Delete genset'}
        tone="danger"
        busy={busy}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => (confirmDelete ? handleDelete(confirmDelete) : undefined)}
      />
    </div>
  );
}
