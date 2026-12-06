'use client';

import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import {
  insertPmLocationWithFallback,
  isMissingPmLocationCapacityError,
  isMissingPmLocationMetadataError,
  isMissingPmLocationsTableError,
  normalizeLocationKey,
  type PmAreaWithSubSites,
  type PmLocationRow,
} from '@/lib/pm-locations';
import {
  SERVICE_AREA_CODE_OPTIONS,
  SITE_TYPE_OPTIONS,
  TANK_TYPE_OPTIONS,
  formatSiteTypeBadge,
  resolveSiteMetadata,
  type ServiceAreaCode,
  type SiteType,
  type TankType,
} from '@/lib/site-topology';

interface PmLocationsManagerModalProps {
  open: boolean;
  orgId: string;
  canEdit: boolean;
  tableReady: boolean;
  pmLocations: PmLocationRow[];
  setPmLocations: React.Dispatch<React.SetStateAction<PmLocationRow[]>>;
  areas: PmAreaWithSubSites[];
  onClose: () => void;
}

export default function PmLocationsManagerModal({
  open,
  orgId,
  canEdit,
  tableReady,
  pmLocations,
  setPmLocations,
  areas,
  onClose,
}: PmLocationsManagerModalProps) {
  const [newName, setNewName] = useState('');
  const [newMetaOverride, setNewMetaOverride] = useState<{
    siteType?: SiteType;
    areaCode?: ServiceAreaCode | '';
    tankType?: TankType;
    parentId?: string;
  }>({});
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [mergeSourceId, setMergeSourceId] = useState<string | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const inferredNewMeta = resolveSiteMetadata({ name: newName });
  const addSiteType = newMetaOverride.siteType ?? inferredNewMeta.siteType;
  const addAreaCode =
    newMetaOverride.areaCode !== undefined ? newMetaOverride.areaCode : (inferredNewMeta.areaCode ?? '');
  const addTankType = newMetaOverride.tankType ?? inferredNewMeta.tankType;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose, open]);

  if (!open) return null;

  const stationSubSites = areas
    .filter((a) => a.category === 'station' && (a.sub_sites ?? []).length > 0)
    .map((a) => ({ code: a.code, name: a.name, sites: a.sub_sites ?? [] }));

  const addLocation = async () => {
    if (!canEdit || !tableReady || busy) return;
    const cleaned = newName.trim().replace(/\s+/g, ' ');
    if (!cleaned) return;
    const key = normalizeLocationKey(cleaned);
    if (pmLocations.some((l) => normalizeLocationKey(l.name) === key)) {
      setErrorMsg(`"${cleaned}" is already in the saved PM locations list.`);
      return;
    }

    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    const nextSort =
      pmLocations.length > 0 ? Math.max(...pmLocations.map((l) => l.sort_order)) + 1 : 0;
    const networkGroup =
      addAreaCode === 'LEG' ? 'leganes' : addAreaCode ? 'bar_pr2_prr_dhp' : inferredNewMeta.networkGroup;

    const { data, error } = await insertPmLocationWithFallback(supabaseBrowser(), {
      organization_id: orgId,
      name: cleaned,
      sort_order: nextSort,
      parent_id: newMetaOverride.parentId || null,
      area_code: addAreaCode || null,
      site_type: addSiteType,
      tank_type: addTankType,
      network_group: networkGroup,
      is_active: true,
    });
    setBusy(false);

    if (error) {
      setErrorMsg(
        isMissingPmLocationsTableError(error)
          ? 'PM locations table is not yet installed. Run migration 027_pm_locations.sql first.'
          : error.message,
      );
      return;
    }
    if (data) {
      setPmLocations((prev) => [...prev, data as PmLocationRow]);
    }
    setNewName('');
    setNewMetaOverride({});
    setStatusMsg(`Added "${cleaned}".`);
  };

  const toggleActiveLocation = async (row: PmLocationRow) => {
    if (!canEdit || !tableReady || busy) return;
    const nextActive = row.is_active === false;
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    const { error } = await supabaseBrowser()
      .from('pm_locations')
      .update({ is_active: nextActive })
      .eq('id', row.id);
    setBusy(false);
    if (error) {
      setErrorMsg(
        isMissingPmLocationMetadataError(error)
          ? 'Apply migration 050_service_areas_and_site_topology.sql to toggle active/inactive sites.'
          : error.message,
      );
      return;
    }
    setPmLocations((prev) => prev.map((l) => (l.id === row.id ? { ...l, is_active: nextActive } : l)));
  };

  const mergeLocationInto = async (sourceRow: PmLocationRow) => {
    if (!canEdit || !tableReady || busy || !mergeTargetId || mergeTargetId === sourceRow.id) return;
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    const { data, error } = await supabaseBrowser().rpc('merge_pm_location', {
      p_source_id: sourceRow.id,
      p_target_id: mergeTargetId,
    });
    setBusy(false);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    const summary = (data ?? {}) as {
      target_name?: string;
      activities_updated?: number;
      pm_tasks_updated?: number;
      movements_updated?: number;
      job_orders_updated?: number;
      gensets_updated?: number;
    };
    setPmLocations((prev) => prev.filter((l) => l.id !== sourceRow.id));
    setMergeSourceId(null);
    setMergeTargetId('');
    const gensetSuffix =
      (summary.gensets_updated ?? 0) > 0
        ? `, ${summary.gensets_updated} genset${summary.gensets_updated === 1 ? '' : 's'}`
        : '';
    setStatusMsg(
      `Merged "${sourceRow.name}" into "${summary.target_name ?? 'canonical site'}" (${summary.activities_updated ?? 0} logs, ${summary.pm_tasks_updated ?? 0} PM tasks, ${summary.movements_updated ?? 0} inventory rows${gensetSuffix} updated).`,
    );
  };

  const updateMaxGensets = async (row: PmLocationRow, nextCap: number) => {
    if (!canEdit || !tableReady || busy) return;
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    const { error } = await supabaseBrowser()
      .from('pm_locations')
      .update({ max_active_gensets: nextCap })
      .eq('id', row.id);
    setBusy(false);
    if (error) {
      setErrorMsg(
        isMissingPmLocationCapacityError(error)
          ? 'Apply migration 055_non_destructive_seed_and_genset_hardening.sql to configure per-site genset capacity.'
          : error.message,
      );
      return;
    }
    setPmLocations((prev) =>
      prev.map((l) => (l.id === row.id ? { ...l, max_active_gensets: nextCap } : l)),
    );
  };

  const renameLocation = async (row: PmLocationRow) => {
    if (!canEdit || !tableReady || busy) return;
    const raw = edits[row.id] ?? row.name;
    const cleaned = raw.trim().replace(/\s+/g, ' ');
    if (!cleaned || cleaned === row.name) {
      setEdits((prev) => {
        const copy = { ...prev };
        delete copy[row.id];
        return copy;
      });
      return;
    }
    const key = normalizeLocationKey(cleaned);
    if (pmLocations.some((l) => l.id !== row.id && normalizeLocationKey(l.name) === key)) {
      setErrorMsg(`Another location named "${cleaned}" already exists.`);
      return;
    }

    setBusy(true);
    setErrorMsg('');
    const { error } = await supabaseBrowser()
      .from('pm_locations')
      .update({ name: cleaned })
      .eq('id', row.id);
    setBusy(false);

    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setPmLocations((prev) => prev.map((l) => (l.id === row.id ? { ...l, name: cleaned } : l)));
    setEdits((prev) => {
      const copy = { ...prev };
      delete copy[row.id];
      return copy;
    });
  };

  const deleteLocation = async (row: PmLocationRow) => {
    if (!canEdit || !tableReady || busy) return;
    setBusy(true);
    setErrorMsg('');
    const { error } = await supabaseBrowser().from('pm_locations').delete().eq('id', row.id);
    setBusy(false);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setPmLocations((prev) => prev.filter((l) => l.id !== row.id));
  };

  return (
    <div
      className="no-print modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pm-manage-locs-title"
      onClick={() => !busy && onClose()}
    >
      <div
        className="modal-sheet"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 520, display: 'grid', gap: 12 }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <h2 id="pm-manage-locs-title" style={{ margin: 0, fontSize: 16 }}>
            Manage Saved PM Locations
          </h2>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Done
          </button>
        </div>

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
            The <code>pm_locations</code> table is not created in Supabase yet. Run migration{' '}
            <code>027_pm_locations.sql</code> to add/edit PM locations here. Station sub-sites from Settings still appear in suggestions.
          </div>
        )}

        {errorMsg && (
          <div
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

        {statusMsg && (
          <div
            style={{
              fontSize: 12,
              padding: '7px 10px',
              borderRadius: 6,
              background: 'var(--ok-bg)',
              color: 'var(--ok-fg)',
              border: '1px solid var(--ok-border)',
              fontWeight: 600,
            }}
          >
            {statusMsg}
          </div>
        )}

        {canEdit && tableReady && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void addLocation();
            }}
            style={{ display: 'grid', gap: 6 }}
          >
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input
                className="input"
                style={{ flex: '1 1 160px', minWidth: 0 }}
                placeholder="Add saved area / site name…"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                disabled={busy}
              />
              <button
                type="submit"
                className="btn btn-add"
                style={{ flexShrink: 0 }}
                disabled={busy || !newName.trim()}
              >
                + Add
              </button>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <select
                aria-label="Site Type"
                className="input"
                style={{ flex: '1 1 130px', minWidth: 0, fontSize: 12 }}
                value={addSiteType}
                disabled={busy}
                onChange={(e) =>
                  setNewMetaOverride((prev) => ({ ...prev, siteType: e.target.value as SiteType }))
                }
              >
                {SITE_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    Type: {opt.label}
                  </option>
                ))}
              </select>
              <select
                aria-label="Service Area"
                className="input"
                style={{ flex: '1 1 130px', minWidth: 0, fontSize: 12 }}
                value={addAreaCode}
                disabled={busy}
                onChange={(e) =>
                  setNewMetaOverride((prev) => ({
                    ...prev,
                    areaCode: e.target.value as ServiceAreaCode | '',
                  }))
                }
              >
                <option value="">Area: None (Plant / General)</option>
                {SERVICE_AREA_CODE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <select
                aria-label="Parent Facility"
                className="input"
                style={{ flex: '1 1 140px', minWidth: 0, fontSize: 12 }}
                value={newMetaOverride.parentId ?? ''}
                disabled={busy}
                onChange={(e) =>
                  setNewMetaOverride((prev) => ({
                    ...prev,
                    parentId: e.target.value || '',
                  }))
                }
              >
                <option value="">Parent: Top-level facility</option>
                {pmLocations
                  .filter((l) => !l.parent_id && l.site_type !== 'zone')
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      Under {l.name}
                    </option>
                  ))}
              </select>
              <select
                aria-label="Tank Type"
                className="input"
                style={{ flex: '1 1 120px', minWidth: 0, fontSize: 12 }}
                value={addTankType}
                disabled={busy}
                onChange={(e) =>
                  setNewMetaOverride((prev) => ({ ...prev, tankType: e.target.value as TankType }))
                }
              >
                {TANK_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    Tank: {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </form>
        )}

        <div style={{ maxHeight: 260, overflowY: 'auto', display: 'grid', gap: 8 }}>
          {pmLocations.length === 0 ? (
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)', textAlign: 'center', padding: '12px 0' }}>
              No custom PM locations saved yet.
            </div>
          ) : (
            pmLocations.map((row) => {
              const draftName = edits[row.id] ?? row.name;
              const isDirty = draftName.trim() !== row.name;
              const isInactive = row.is_active === false;
              const isMergingThis = mergeSourceId === row.id;
              const parentName = row.parent_id
                ? pmLocations.find((l) => l.id === row.parent_id)?.name ?? null
                : null;
              return (
                <div key={row.id} style={{ display: 'grid', gap: 4 }}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    <input
                      className="input"
                      style={{ flex: '1 1 160px', minWidth: 0, opacity: isInactive ? 0.65 : 1 }}
                      value={draftName}
                      disabled={!canEdit || !tableReady || busy}
                      onChange={(e) => setEdits((prev) => ({ ...prev, [row.id]: e.target.value }))}
                    />
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        padding: '2px 7px',
                        borderRadius: 999,
                        background: isInactive ? 'var(--warn-bg)' : 'var(--surface-muted)',
                        color: isInactive ? 'var(--warn-fg)' : 'var(--text-secondary)',
                      }}
                    >
                      {formatSiteTypeBadge(row)}
                      {parentName ? ` · Under ${parentName}` : ''}
                      {isInactive ? ' · Inactive' : ''}
                    </span>
                    {canEdit && tableReady && isDirty && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ flexShrink: 0 }}
                        disabled={busy}
                        onClick={() => void renameLocation(row)}
                      >
                        Save
                      </button>
                    )}
                    {canEdit && tableReady && row.site_type !== 'zone' && row.site_type !== 'bulk_meter' && row.site_type !== 'sedimentation' && !row.parent_id && (
                      <select
                        aria-label={`Max gensets for ${row.name}`}
                        className="input"
                        style={{ width: 'auto', minWidth: 88, fontSize: 11.5, padding: '3px 6px', flexShrink: 0 }}
                        value={String(row.max_active_gensets ?? (row.name.toLowerCase() === 'pavia plant' ? 2 : 1))}
                        disabled={busy}
                        onChange={(e) => void updateMaxGensets(row, Number(e.target.value))}
                      >
                        <option value="0">0 gensets</option>
                        <option value="1">1 genset</option>
                        <option value="2">2 gensets</option>
                        <option value="3">3 gensets</option>
                        <option value="4">4 gensets</option>
                        <option value="5">5 gensets</option>
                      </select>
                    )}
                    {canEdit && tableReady && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ flexShrink: 0 }}
                        disabled={busy}
                        onClick={() => void toggleActiveLocation(row)}
                      >
                        {isInactive ? 'Activate' : 'Deactivate'}
                      </button>
                    )}
                    {canEdit && tableReady && pmLocations.length > 1 && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ flexShrink: 0 }}
                        disabled={busy}
                        onClick={() => {
                          if (isMergingThis) {
                            setMergeSourceId(null);
                            setMergeTargetId('');
                          } else {
                            setMergeSourceId(row.id);
                            setMergeTargetId('');
                          }
                        }}
                      >
                        {isMergingThis ? 'Cancel' : 'Merge…'}
                      </button>
                    )}
                    {canEdit && tableReady && (
                      <button
                        type="button"
                        className="btn"
                        style={{ color: 'var(--danger)', flexShrink: 0 }}
                        disabled={busy}
                        onClick={() => void deleteLocation(row)}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                  {isMergingThis && (
                    <div
                      style={{
                        display: 'flex',
                        gap: 6,
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        padding: '6px 8px',
                        borderRadius: 6,
                        background: 'var(--surface-muted)',
                      }}
                    >
                      <span style={{ fontSize: 11.5, fontWeight: 600 }}>Merge into canonical site:</span>
                      <select
                        aria-label={`Merge target for ${row.name}`}
                        className="input"
                        style={{ flex: '1 1 160px', fontSize: 12 }}
                        value={mergeTargetId}
                        disabled={busy}
                        onChange={(e) => setMergeTargetId(e.target.value)}
                      >
                        <option value="">— Pick canonical site —</option>
                        {pmLocations
                          .filter((other) => other.id !== row.id)
                          .map((other) => (
                            <option key={other.id} value={other.id}>
                              {other.name} ({formatSiteTypeBadge(other)})
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busy || !mergeTargetId}
                        onClick={() => void mergeLocationInto(row)}
                      >
                        Confirm Merge (Admin)
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {stationSubSites.length > 0 && (
          <div
            style={{
              borderTop: '1px solid var(--border-light)',
              paddingTop: 10,
              display: 'grid',
              gap: 6,
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
              From Settings → Areas &amp; Leave (Sub-sites / Wells):
            </div>
            <div style={{ display: 'grid', gap: 4, fontSize: 12, color: 'var(--text-muted)' }}>
              {stationSubSites.map((st) => (
                <div key={st.code}>
                  <b style={{ color: 'var(--text)' }}>{st.code}</b>: {st.sites.join(', ')}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
