'use client';

import TankLevels from './gensets/TankLevels';
import { useState, type Dispatch, type SetStateAction } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import ConfirmDialog from '@/components/ConfirmDialog';
import {
  canAssignGensetToLocation,
  normalizeGensetKey,
  type GensetAssignmentRow,
  type GensetRow,
  type GensetStatus,
  type GensetTransferRow,
} from '@/lib/gensets';
import {
  createGenset,
  deleteGenset,
  fetchGensetHistory,
  saveGensetEdit,
  swapGensetsRpc,
} from '@/lib/gensets-api';
import {
  createGensetTimestampSchema,
  gensetCreateFormSchema,
  gensetSwapFormSchema,
  validateWithZod,
} from '@/lib/form-schemas';
import type { PmLocationOption } from '@/lib/pm-locations';
import { GensetRegisterForm, GensetSwapForm } from '@/components/gensets/GensetCreateAndSwapForms';
import { GensetListCard } from '@/components/gensets/GensetListCard';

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
    const validated = validateWithZod(gensetCreateFormSchema, {
      controlNo: newControlNo,
      kva: newKva,
      location: newLocation,
      status: newStatus,
    });
    if (!validated.ok) return;
    const ctrl = validated.data.controlNo.replace(/\s+/g, ' ');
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
    const { data, error } = await createGenset(supabaseBrowser, {
      orgId,
      controlNo: ctrl,
      kvaRating: newKva.trim() || null,
      brandModel: newBrand.trim() || null,
      status: newStatus,
      currentLocation: cleanLoc,
    });
    setBusy(false);

    if (error) {
      setErrorMsg(error);
      return;
    }
    if (data) {
      setGensets((prev) => [...prev, data].sort((a, b) => a.control_no.localeCompare(b.control_no)));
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
    const validatedCtrl = validateWithZod(gensetCreateFormSchema, {
      controlNo: editControlNo,
      kva: editKva,
      location: editLocation,
      status: editStatus,
    });
    if (!validatedCtrl.ok) {
      setErrorMsg('Control # cannot be empty.');
      return;
    }
    const ctrl = validatedCtrl.data.controlNo.replace(/\s+/g, ' ');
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
      const tsRes = validateWithZod(createGensetTimestampSchema(), moveEffectiveAt);
      if (!tsRes.ok) {
        setErrorMsg(
          tsRes.error.includes('future')
            ? 'Transfer effective timestamp cannot be in the future.'
            : 'Enter a valid transfer date and time.',
        );
        return;
      }
      isoEffectiveAt = tsRes.data ?? undefined;
    }

    setBusy(true);
    setErrorMsg('');
    const { latestRow, metaSaved, error } = await saveGensetEdit(supabaseBrowser, {
      original,
      controlNo: ctrl,
      kvaRating: nextKva,
      brandModel: nextBrand,
      notes: nextNotes,
      status: editStatus,
      nextLocation: nextLoc,
      metaChanged,
      transferChanged,
      isoEffectiveAt,
      reason: moveReason.trim() || null,
    });
    setBusy(false);

    if (error) {
      if (metaSaved && latestRow) {
        setGensets((prev) =>
          prev.map((x) => (x.id === original.id ? latestRow : x)).sort((a, b) => a.control_no.localeCompare(b.control_no)),
        );
      }
      setErrorMsg(error);
      return;
    }
    if (latestRow) {
      setGensets((prev) =>
        prev.map((x) => (x.id === original.id ? latestRow : x)).sort((a, b) => a.control_no.localeCompare(b.control_no)),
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
    const { error } = await deleteGenset(supabaseBrowser, g.id);
    setBusy(false);
    setConfirmDelete(null);
    if (error) {
      setErrorMsg(error);
      return;
    }
    setGensets((prev) => prev.filter((x) => x.id !== g.id));
    if (editingId === g.id) setEditingId(null);
    if (historyForId === g.id) setHistoryForId(null);
  };

  const fetchHistoryRows = async (gensetId: string) => {
    setLoadingHistory(true);
    const res = await fetchGensetHistory(supabaseBrowser, gensetId);
    setLoadingHistory(false);
    if (res.error) {
      setErrorMsg(res.error);
      setAssignments([]);
      setTransfers([]);
      return;
    }
    setAssignments(res.assignments);
    setTransfers(res.transfers);
  };

  const handleSwapGensets = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !tableReady || busy) return;
    const swapRes = validateWithZod(gensetSwapFormSchema, {
      gensetAId: swapAId,
      gensetBId: swapBId,
      notes: swapReason,
      effectiveAt: swapEffectiveAt,
    });
    if (!swapRes.ok) return;

    let isoEffectiveAt: string | undefined;
    if (swapEffectiveAt.trim()) {
      const tsRes = validateWithZod(createGensetTimestampSchema(), swapEffectiveAt);
      if (!tsRes.ok) {
        setErrorMsg(
          tsRes.error.includes('future')
            ? 'Swap effective timestamp cannot be in the future.'
            : 'Enter a valid swap date and time.',
        );
        return;
      }
      isoEffectiveAt = tsRes.data ?? undefined;
    }

    setBusy(true);
    setErrorMsg('');
    const { gensetA, gensetB, error } = await swapGensetsRpc(supabaseBrowser, {
      gensetAId: swapAId,
      gensetBId: swapBId,
      isoEffectiveAt,
      reason: swapReason.trim() || null,
    });
    setBusy(false);

    if (error) {
      setErrorMsg(error);
      return;
    }

    if (gensetA || gensetB) {
      setGensets((prev) =>
        prev
          .map((g) => {
            if (gensetA && g.id === gensetA.id) return gensetA;
            if (gensetB && g.id === gensetB.id) return gensetB;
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

  return (
    <div className="u-display-grid-gap-10px">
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
        <GensetRegisterForm
          gensets={gensets}
          savedLocations={savedLocations}
          busy={busy}
          newControlNo={newControlNo}
          newKva={newKva}
          newBrand={newBrand}
          newStatus={newStatus}
          newLocation={newLocation}
          swapOpen={swapOpen}
          onChangeControlNo={setNewControlNo}
          onChangeKva={setNewKva}
          onChangeBrand={setNewBrand}
          onChangeStatus={setNewStatus}
          onChangeLocation={setNewLocation}
          onToggleSwap={() => {
            const actives = gensets.filter((x) => x.status === 'active' && Boolean(x.current_location));
            setSwapOpen((v) => !v);
            if (!swapAId && actives[0]) setSwapAId(actives[0].id);
            if (!swapBId && actives[1]) setSwapBId(actives[1].id);
          }}
          onSubmit={(e) => void handleAdd(e)}
        />
      )}

      {canEdit && tableReady && swapOpen && (
        <GensetSwapForm
          gensets={gensets}
          busy={busy}
          swapAId={swapAId}
          swapBId={swapBId}
          swapEffectiveAt={swapEffectiveAt}
          swapReason={swapReason}
          onChangeSwapAId={setSwapAId}
          onChangeSwapBId={setSwapBId}
          onChangeSwapEffectiveAt={setSwapEffectiveAt}
          onChangeSwapReason={setSwapReason}
          onCancel={() => setSwapOpen(false)}
          onSubmit={(e) => void handleSwapGensets(e)}
        />
      )}

      {tableReady && gensets.length > 0 && <details className="card shift-fold">
        <summary>Genset tank balances</summary>
        <TankLevels units={gensets} />
      </details>}
      <div className="u-display-grid-gap-8px">
        {gensets.length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', textAlign: 'center', padding: '14px 0' }}>
            No gensets registered yet.
          </div>
        ) : (
          gensets.map((g) => (
            <GensetListCard
              key={g.id}
              genset={g}
              gensets={gensets}
              savedLocations={savedLocations}
              canEdit={canEdit}
              tableReady={tableReady}
              busy={busy}
              isEditing={editingId === g.id}
              showHistory={historyForId === g.id}
              loadingHistory={loadingHistory}
              assignments={assignments}
              transfers={transfers}
              editControlNo={editControlNo}
              editKva={editKva}
              editBrand={editBrand}
              editStatus={editStatus}
              editLocation={editLocation}
              moveReason={moveReason}
              moveEffectiveAt={moveEffectiveAt}
              editNotes={editNotes}
              onChangeEditControlNo={setEditControlNo}
              onChangeEditKva={setEditKva}
              onChangeEditBrand={setEditBrand}
              onChangeEditStatus={setEditStatus}
              onChangeEditLocation={setEditLocation}
              onChangeMoveReason={setMoveReason}
              onChangeMoveEffectiveAt={setMoveEffectiveAt}
              onChangeEditNotes={setEditNotes}
              onStartEdit={() => startEdit(g)}
              onCancelEdit={() => setEditingId(null)}
              onSaveEdit={() => void handleSaveEdit(g)}
              onRequestDelete={() => setConfirmDelete(g)}
              onToggleHistory={() => void loadHistory(g.id)}
            />
          ))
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
