'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { supabaseBrowser } from '@/lib/supabase/client';
import { getErrorMessage } from '@/lib/error-utils';
import { startHighAccuracyGpsCapture } from '@/lib/gps-accuracy';
import {
  computeBaseOperatorReassignments,
  isMissingRouteBasesTableError,
  type RouteBaseRow,
} from '@/lib/route-bases';
import { parseLatLngPair } from '@/lib/route-footprints';
import { AlertBanner, Badge } from '@/components/ui';

const GpsPinPickerModal = dynamic(() => import('@/components/GpsPinPickerModal'), { ssr: false });

export interface RouteBasesManagerProps {
  orgId: string;
  canManage: boolean;
  isAdmin?: boolean;
  tableReady: boolean;
  routeBases: RouteBaseRow[];
  operators: Array<{ id: string; full_name: string; position: string | null }>;
  firstStopCoords?: { lat: number; lng: number; sequence: number } | null;
  onRouteBasesChange: (next: RouteBaseRow[]) => void;
  onClose?: () => void;
}

const CARD_STYLE = {
  borderRadius: 8,
  background: 'var(--surface-muted)',
  border: '1px solid var(--border)',
};

export default function RouteBasesManager({
  orgId,
  canManage,
  isAdmin,
  tableReady,
  routeBases,
  operators,
  firstStopCoords,
  onRouteBasesChange,
  onClose,
}: RouteBasesManagerProps) {
  const opNameById = useMemo(() => new Map(operators.map((o) => [o.id, o.full_name])), [operators]);

  const [editingId, setEditingId] = useState<string | 'new' | null>(() =>
    routeBases.length === 0 && canManage && tableReady ? 'new' : null,
  );
  const [nameInput, setNameInput] = useState('');
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [isDefaultInput, setIsDefaultInput] = useState(false);
  const [opIdsInput, setOpIdsInput] = useState<string[]>([]);

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [capturingGps, setCapturingGps] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [hintCoords, setHintCoords] = useState<{ lat: number; lng: number; accuracy?: number } | null>(null);
  const cancelGpsRef = useRef<(() => void) | null>(null);

  useEffect(
    () => () => {
      cancelGpsRef.current?.();
      cancelGpsRef.current = null;
    },
    [],
  );

  const operatorCurrentBaseMap = useMemo(() => {
    const map = new Map<string, RouteBaseRow>();
    for (const base of routeBases) {
      for (const id of base.operator_ids ?? []) {
        if (!map.has(id)) map.set(id, base);
      }
    }
    return map;
  }, [routeBases]);

  const startCreate = () => {
    setEditingId('new');
    setNameInput('');
    setLatInput('');
    setLngInput('');
    setIsDefaultInput(routeBases.length === 0);
    setOpIdsInput([]);
    setErrorMsg('');
    setStatusMsg('');
  };

  const startEdit = (row: RouteBaseRow) => {
    setEditingId(row.id);
    setNameInput(row.name);
    setLatInput(row.lat.toFixed(6));
    setLngInput(row.lng.toFixed(6));
    setIsDefaultInput(row.is_default);
    setOpIdsInput([...(row.operator_ids ?? [])]);
    setErrorMsg('');
    setStatusMsg('');
  };

  const cancelEdit = () => {
    cancelGpsRef.current?.();
    cancelGpsRef.current = null;
    setCapturingGps(false);
    setEditingId(null);
    setErrorMsg('');
    setStatusMsg('');
  };

  const toggleOperator = (opId: string) => {
    setOpIdsInput((prev) =>
      prev.includes(opId) ? prev.filter((id) => id !== opId) : [...prev, opId],
    );
  };

  const captureGps = () => {
    if (capturingGps) {
      cancelGpsRef.current?.();
      cancelGpsRef.current = null;
      setCapturingGps(false);
      setStatusMsg('Cancelled GPS capture.');
      return;
    }
    setCapturingGps(true);
    setErrorMsg('');
    setStatusMsg('Locking high-accuracy GPS (target ≤3m, max 10m)…');
    cancelGpsRef.current = startHighAccuracyGpsCapture({
      onProgress: (prog) => {
        setHintCoords({ ...prog.lastCoords, accuracy: prog.bestAccuracy });
        setStatusMsg(
          prog.validCount > 0
            ? `Refining coordinates… ±${prog.currentAccuracy}m (${prog.validCount}/${prog.targetSamples} tight fixes)`
            : `Locking GPS… ±${prog.currentAccuracy}m (waiting for ≤10m · ${prog.elapsedSec}s)`,
        );
      },
      onLocked: (res) => {
        cancelGpsRef.current = null;
        setCapturingGps(false);
        const latStr = res.lat.toFixed(6);
        const lngStr = res.lng.toFixed(6);
        setLatInput(latStr);
        setLngInput(lngStr);
        setHintCoords({ lat: res.lat, lng: res.lng, accuracy: res.accuracy });
        setStatusMsg(`✓ Captured GPS (${latStr}, ${lngStr} · ±${res.accuracy}m)`);
      },
      onError: (failure) => {
        cancelGpsRef.current = null;
        setCapturingGps(false);
        if (failure.lastCoords) setHintCoords({ ...failure.lastCoords, accuracy: failure.bestAccuracy });
        setStatusMsg(failure.message);
      },
    });
  };

  const handleSave = async () => {
    if (!canManage || !tableReady || busy) return;
    const cleanedName = nameInput.trim().replace(/\s+/g, ' ');
    if (!cleanedName) {
      setErrorMsg('Enter a starting base name (e.g. Pavia Plant or Wakeboard Plant).');
      return;
    }
    const coords = parseLatLngPair(latInput, lngInput);
    if (!coords) {
      setErrorMsg('Enter valid numeric latitude (-90 to 90) and longitude (-180 to 180), not (0, 0).');
      return;
    }
    const targetId = editingId && editingId !== 'new' ? editingId : null;
    const lowerName = cleanedName.toLowerCase();
    if (routeBases.some((b) => b.id !== targetId && b.name.trim().toLowerCase() === lowerName)) {
      setErrorMsg(`Another starting base named "${cleanedName}" already exists.`);
      return;
    }

    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    const sb = supabaseBrowser();

    try {
      const { targetOperatorIds, updatedOthers } = computeBaseOperatorReassignments(
        routeBases,
        targetId,
        opIdsInput,
      );

      // Clear any previous default base before promoting this one so partial unique index never collides.
      const prevDefaults = isDefaultInput
        ? routeBases.filter((b) => b.is_default && b.id !== targetId)
        : [];
      for (const oldDef of prevDefaults) {
        const { error: clearErr } = await sb
          .from('route_bases')
          .update({ is_default: false })
          .eq('id', oldDef.id);
        if (clearErr) throw new Error(clearErr.message);
      }

      // Remove newly reassigned employees from their previous base rows.
      for (const upd of updatedOthers) {
        const { error: moveErr } = await sb
          .from('route_bases')
          .update({ operator_ids: upd.operator_ids })
          .eq('id', upd.id);
        if (moveErr) throw new Error(moveErr.message);
      }

      let savedRow: RouteBaseRow;
      if (targetId) {
        const { data, error } = await sb
          .from('route_bases')
          .update({
            name: cleanedName,
            lat: coords.lat,
            lng: coords.lng,
            is_default: isDefaultInput,
            operator_ids: targetOperatorIds,
          })
          .eq('id', targetId)
          .select('id, name, lat, lng, is_default, operator_ids, sort_order')
          .single();
        if (error || !data) throw new Error(error?.message || 'Could not update starting base.');
        savedRow = data as RouteBaseRow;
      } else {
        const nextSort =
          routeBases.length > 0 ? Math.max(...routeBases.map((b) => b.sort_order)) + 1 : 0;
        const { data, error } = await sb
          .from('route_bases')
          .insert({
            organization_id: orgId,
            name: cleanedName,
            lat: coords.lat,
            lng: coords.lng,
            is_default: isDefaultInput,
            operator_ids: targetOperatorIds,
            sort_order: nextSort,
          })
          .select('id, name, lat, lng, is_default, operator_ids, sort_order')
          .single();
        if (error || !data) {
          if (isMissingRouteBasesTableError(error)) {
            throw new Error('Route bases table is not installed yet. Run migration 044_route_bases.sql first.');
          }
          throw new Error(error?.message || 'Could not save starting base.');
        }
        savedRow = data as RouteBaseRow;
      }

      const otherMap = new Map(updatedOthers.map((u) => [u.id, u.operator_ids]));
      const clearedDefaultIds = new Set(prevDefaults.map((d) => d.id));
      let nextList = routeBases.map((b) => {
        if (b.id === savedRow.id) return savedRow;
        return {
          ...b,
          ...(clearedDefaultIds.has(b.id) ? { is_default: false } : {}),
          ...(otherMap.has(b.id) ? { operator_ids: otherMap.get(b.id)! } : {}),
        };
      });
      if (!targetId) {
        nextList = [...nextList, savedRow];
      }
      nextList.sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
      onRouteBasesChange(nextList);
      setEditingId(null);
      setStatusMsg(`✓ Saved "${savedRow.name}".`);
    } catch (err: unknown) {
      setErrorMsg(getErrorMessage(err, 'Failed to save starting base.'));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (row: RouteBaseRow) => {
    if (!canManage || !tableReady || busy) return;
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    const { error } = await supabaseBrowser().from('route_bases').delete().eq('id', row.id);
    setBusy(false);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    onRouteBasesChange(routeBases.filter((b) => b.id !== row.id));
    if (editingId === row.id) setEditingId(null);
    setStatusMsg(`Removed "${row.name}".`);
  };

  const parsedDraftCoords = parseLatLngPair(latInput, lngInput);

  return (
    <div className="card-pad-sm stack-sm" style={CARD_STYLE}>
      <div className="row-between-wrap" style={{ gap: 8 }}>
        <div>
          <strong style={{ fontSize: 13.5 }}>Shared Starting Bases &amp; Employee Groups</strong>
          <div className="text-secondary-xs">
            Assign groups of field staff to different plants/offices. Unassigned employees use the default base.
          </div>
        </div>
        <div className="row-wrap" style={{ gap: 6 }}>
          {canManage && tableReady && editingId === null && (
            <button type="button" className="btn btn-primary btn-sm" onClick={startCreate}>
              + Add Starting Base
            </button>
          )}
          {onClose && (
            <button type="button" className="btn btn-sm" onClick={onClose}>
              Done
            </button>
          )}
        </div>
      </div>

      {!tableReady && (
        <AlertBanner tone="warn">
          The <code>route_bases</code> table is not created in Supabase yet. Run migration{' '}
          <code>044_route_bases.sql</code> to save shared multi-base presets across devices.
        </AlertBanner>
      )}

      {errorMsg && <AlertBanner tone="danger">{errorMsg}</AlertBanner>}
      {statusMsg && !errorMsg && <div className="text-secondary-sm">{statusMsg}</div>}

      {/* Saved bases list */}
      {routeBases.length === 0 ? (
        <div className="text-secondary-sm">
          No shared starting bases configured yet.
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 8 }}>
          {routeBases.map((base) => {
            const assignedNames = (base.operator_ids ?? [])
              .map((id) => opNameById.get(id))
              .filter((n): n is string => Boolean(n));
            return (
              <div
                key={base.id}
                className="card card-pad-xs stack-xs"
                style={{ background: 'var(--surface)' }}
              >
                <div className="row-between-wrap" style={{ gap: 8 }}>
                  <div className="row-wrap" style={{ gap: 6, alignItems: 'center' }}>
                    <strong style={{ fontSize: 13 }}>{base.name}</strong>
                    {base.is_default && <Badge tone="ok">Default fallback</Badge>}
                    <span className="text-secondary-xs" style={{ fontFamily: 'monospace' }}>
                      {base.lat.toFixed(5)}, {base.lng.toFixed(5)}
                    </span>
                  </div>
                  {canManage && tableReady && (
                    <div className="row-wrap" style={{ gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busy}
                        onClick={() => startEdit(base)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ color: 'var(--danger)' }}
                        disabled={busy}
                        onClick={() => void handleDelete(base)}
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
                <div className="text-secondary-xs">
                  {assignedNames.length > 0
                    ? `Assigned (${assignedNames.length}): ${assignedNames.join(', ')}`
                    : base.is_default
                      ? 'Applies to all unassigned employees.'
                      : 'No employees assigned yet.'}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit form */}
      {canManage && tableReady && editingId !== null && (
        <div className="card card-pad-sm stack-sm" style={{ background: 'var(--surface)' }}>
          <strong style={{ fontSize: 13 }}>
            {editingId === 'new' ? 'New Starting Base' : 'Edit Starting Base'}
          </strong>

          <div className="row-wrap" style={{ alignItems: 'end', gap: 8 }}>
            <label className="field-label" style={{ flex: '1 1 180px', minWidth: 0 }}>
              <span>Base Name *</span>
              <input
                className="input"
                aria-label="Base Name"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="e.g. Pavia Plant or Wakeboard Plant"
              />
            </label>
            <label className="field-label" style={{ flex: '1 1 130px', minWidth: 0 }}>
              <span>Latitude *</span>
              <input
                className="input"
                aria-label="Base Latitude"
                inputMode="decimal"
                value={latInput}
                onChange={(e) => setLatInput(e.target.value)}
                placeholder="e.g. 10.775100"
              />
            </label>
            <label className="field-label" style={{ flex: '1 1 130px', minWidth: 0 }}>
              <span>Longitude *</span>
              <input
                className="input"
                aria-label="Base Longitude"
                inputMode="decimal"
                value={lngInput}
                onChange={(e) => setLngInput(e.target.value)}
                placeholder="e.g. 122.543200"
              />
            </label>
          </div>

          <div className="row-wrap" style={{ gap: 6 }}>
            <button type="button" className="btn btn-sm" onClick={captureGps}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                <circle cx="12" cy="10" r="3" />
              </svg>
              {capturingGps ? 'Locking ≤10m… (Cancel)' : 'Use Device GPS (≤10m)'}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                cancelGpsRef.current?.();
                cancelGpsRef.current = null;
                setCapturingGps(false);
                setPinModalOpen(true);
              }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6" />
                <line x1="8" y1="2" x2="8" y2="18" />
                <line x1="16" y1="6" x2="16" y2="22" />
              </svg>
              Pin on Map
            </button>
            {firstStopCoords && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  const latStr = firstStopCoords.lat.toFixed(6);
                  const lngStr = firstStopCoords.lng.toFixed(6);
                  setLatInput(latStr);
                  setLngInput(lngStr);
                  setStatusMsg(`Copied coordinates from Stop #${firstStopCoords.sequence}.`);
                }}
              >
                Use Stop #{firstStopCoords.sequence} GPS
              </button>
            )}
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={isDefaultInput}
              onChange={(e) => setIsDefaultInput(e.target.checked)}
            />
            <span>Set as default starting base for employees not assigned to another group</span>
          </label>

          <div className="stack-xs">
            <span className="field-label">Assign Employees to This Starting Base ({opIdsInput.length} selected)</span>
            <div className="row-wrap" style={{ gap: 6 }}>
              {operators.map((op) => {
                const selected = opIdsInput.includes(op.id);
                const prevBase = operatorCurrentBaseMap.get(op.id);
                const movedFromOther = prevBase && prevBase.id !== editingId && !selected;
                return (
                  <button
                    key={op.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleOperator(op.id)}
                    className="chip-btn badge"
                    style={{
                      cursor: 'pointer',
                      border: selected ? '1.5px solid var(--primary)' : '1px solid var(--border)',
                      background: selected ? 'var(--primary)' : 'var(--surface-muted)',
                      color: selected ? 'var(--primary-fg)' : 'var(--text-secondary)',
                    }}
                  >
                    {selected ? '✓ ' : '+ '}
                    {op.full_name}
                    {movedFromOther ? ` (${prevBase.name})` : ''}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="row-wrap" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy}
              onClick={() => void handleSave()}
            >
              {busy ? 'Saving…' : 'Save Base'}
            </button>
            <button type="button" className="btn btn-sm" disabled={busy} onClick={cancelEdit}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {pinModalOpen && (
        <GpsPinPickerModal
          open={pinModalOpen}
          isAdmin={isAdmin}
          initialLat={parsedDraftCoords?.lat ?? null}
          initialLng={parsedDraftCoords?.lng ?? null}
          hintCoords={hintCoords}
          title="Pin Starting Base Location"
          onClose={() => setPinModalOpen(false)}
          onConfirm={({ lat, lng }) => {
            const latStr = lat.toFixed(6);
            const lngStr = lng.toFixed(6);
            setPinModalOpen(false);
            setLatInput(latStr);
            setLngInput(lngStr);
            setStatusMsg(`✓ Pinned coordinates (${latStr}, ${lngStr})`);
          }}
        />
      )}
    </div>
  );
}
