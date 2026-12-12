'use client';

import type { FormEvent } from 'react';
import {
  findActiveGensetsAtFacilityRoot,
  GENSET_STATUS_LABELS,
  isGensetHostableLocation,
  normalizeGensetKey,
  resolveGensetFacilityRoot,
  type GensetRow,
  type GensetStatus,
} from '@/lib/gensets';
import type { PmLocationOption } from '@/lib/pm-locations';

export function GensetLocationOptions(p: {
  gensets: GensetRow[];
  savedLocations: PmLocationOption[];
  excludeId?: string;
  currentVal?: string;
  statusVal?: GensetStatus;
}) {
  const statusVal = p.statusVal ?? 'active';
  const cleanCurrent = p.currentVal?.trim() ?? '';
  const hostableLocations = p.savedLocations.filter(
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
        const root = resolveGensetFacilityRoot(loc.name, p.savedLocations);
        const occupants = findActiveGensetsAtFacilityRoot(p.gensets, loc.name, p.savedLocations, p.excludeId);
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
}

export interface GensetRegisterFormProps {
  gensets: GensetRow[];
  savedLocations: PmLocationOption[];
  busy: boolean;
  newControlNo: string;
  newKva: string;
  newBrand: string;
  newStatus: GensetStatus;
  newLocation: string;
  swapOpen: boolean;
  onChangeControlNo: (val: string) => void;
  onChangeKva: (val: string) => void;
  onChangeBrand: (val: string) => void;
  onChangeStatus: (val: GensetStatus) => void;
  onChangeLocation: (val: string) => void;
  onToggleSwap: () => void;
  onSubmit: (e: FormEvent) => void;
}

export function GensetRegisterForm(p: GensetRegisterFormProps) {
  const activeCount = p.gensets.filter((x) => x.status === 'active' && Boolean(x.current_location)).length;

  return (
    <form
      onSubmit={p.onSubmit}
      className="card"
      style={{ padding: 10, display: 'grid', gap: 8, background: 'var(--surface-muted)' }}
    >
      <div className="u-font-size-12-5px-font-weight-700">Register Genset</div>
      <div className="u-bf2d2df">
        <label className="field-label u-min-width-0">
          Control #
          <input
            className="input"
            aria-label="Genset Control #"
            placeholder="e.g. GS-04"
            value={p.newControlNo}
            onChange={(e) => p.onChangeControlNo(e.target.value)}
            disabled={p.busy}
          />
        </label>
        <label className="field-label u-min-width-0">
          kVA Rating
          <input
            className="input"
            aria-label="kVA Rating"
            placeholder="e.g. 100 kVA"
            value={p.newKva}
            onChange={(e) => p.onChangeKva(e.target.value)}
            disabled={p.busy}
          />
        </label>
        <label className="field-label u-min-width-0">
          Brand / Model
          <input
            className="input"
            aria-label="Brand / Model"
            placeholder="Optional"
            value={p.newBrand}
            onChange={(e) => p.onChangeBrand(e.target.value)}
            disabled={p.busy}
          />
        </label>
        <label className="field-label u-min-width-0">
          Status
          <select
            className="input"
            aria-label="Genset status"
            value={p.newStatus}
            onChange={(e) => {
              const next = e.target.value as GensetStatus;
              p.onChangeStatus(next);
              if (next !== 'active') p.onChangeLocation('');
            }}
            disabled={p.busy}
          >
            {(Object.keys(GENSET_STATUS_LABELS) as GensetStatus[]).map((st) => (
              <option key={st} value={st}>
                {GENSET_STATUS_LABELS[st]}
              </option>
            ))}
          </select>
        </label>
        <label className="field-label genset-site-field u-min-width-0">
          Assigned site
          <select
            className="input"
            aria-label="Assigned site"
            value={p.newStatus === 'active' ? p.newLocation : ''}
            onChange={(e) => p.onChangeLocation(e.target.value)}
            disabled={p.busy || p.newStatus !== 'active'}
          >
            <GensetLocationOptions
              gensets={p.gensets}
              savedLocations={p.savedLocations}
              currentVal={p.newLocation}
              statusVal={p.newStatus}
            />
          </select>
        </label>
      </div>
      <div className="u-5ff2624">
        <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
          Active gensets require an allowed host site (respecting each facility&apos;s capacity). Non-active units stay in Yard / Standby.
        </span>
        <div className="u-2075ffb">
          {activeCount >= 2 && (
            <button
              type="button"
              className="btn"
              disabled={p.busy}
              onClick={p.onToggleSwap}
            >
              {p.swapOpen ? 'Cancel Swap' : 'Swap 2 Units'}
            </button>
          )}
          <button
            type="submit"
            className="btn btn-add"
            disabled={p.busy || !p.newControlNo.trim() || (p.newStatus === 'active' && !p.newLocation.trim())}
          >
            + Add genset
          </button>
        </div>
      </div>
    </form>
  );
}

export interface GensetSwapFormProps {
  gensets: GensetRow[];
  busy: boolean;
  swapAId: string;
  swapBId: string;
  swapEffectiveAt: string;
  swapReason: string;
  onChangeSwapAId: (val: string) => void;
  onChangeSwapBId: (val: string) => void;
  onChangeSwapEffectiveAt: (val: string) => void;
  onChangeSwapReason: (val: string) => void;
  onCancel: () => void;
  onSubmit: (e: FormEvent) => void;
}

export function GensetSwapForm(p: GensetSwapFormProps) {
  return (
    <form
      onSubmit={p.onSubmit}
      className="card"
      style={{ padding: 10, display: 'grid', gap: 8, borderColor: 'var(--accent)', background: 'var(--surface)' }}
    >
      <div className="u-font-size-12-5px-font-weight-700">Atomic Swap Between Two Active Sites</div>
      <div className="u-05c4c76">
        <label className="field-label u-min-width-0">
          First Active Unit
          <select
            className="input"
            aria-label="Swap Unit A"
            value={p.swapAId}
            onChange={(e) => p.onChangeSwapAId(e.target.value)}
            disabled={p.busy}
          >
            <option value="">— Select Unit A —</option>
            {p.gensets
              .filter((x) => x.status === 'active' && Boolean(x.current_location))
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.control_no} · {x.current_location}
                </option>
              ))}
          </select>
        </label>
        <label className="field-label u-min-width-0">
          Second Active Unit
          <select
            className="input"
            aria-label="Swap Unit B"
            value={p.swapBId}
            onChange={(e) => p.onChangeSwapBId(e.target.value)}
            disabled={p.busy}
          >
            <option value="">— Select Unit B —</option>
            {p.gensets
              .filter((x) => x.status === 'active' && Boolean(x.current_location) && x.id !== p.swapAId)
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.control_no} · {x.current_location}
                </option>
              ))}
          </select>
        </label>
        <label className="field-label u-min-width-0">
          Swap effective date/time (optional)
          <input
            type="datetime-local"
            className="input"
            aria-label="Swap effective date/time"
            value={p.swapEffectiveAt}
            onChange={(e) => p.onChangeSwapEffectiveAt(e.target.value)}
            disabled={p.busy}
          />
        </label>
        <label className="field-label u-min-width-0">
          Swap reason (optional)
          <input
            className="input"
            aria-label="Swap reason"
            placeholder="e.g. Direct kVA capacity swap"
            value={p.swapReason}
            onChange={(e) => p.onChangeSwapReason(e.target.value)}
            disabled={p.busy}
          />
        </label>
      </div>
      <div className="u-5f9384d">
        <button type="button" className="btn" disabled={p.busy} onClick={p.onCancel}>
          Cancel
        </button>
        <button
          type="submit"
          className="btn btn-primary"
          disabled={p.busy || !p.swapAId || !p.swapBId || p.swapAId === p.swapBId}
        >
          Confirm Swap
        </button>
      </div>
    </form>
  );
}
