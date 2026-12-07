'use client';

import type React from 'react';
import {
  DESLUDGING_CLARITY_OPTIONS,
  DESLUDGING_UNITS,
  INITIAL_DESLUDGING_STATE,
  type DesludgingClarity,
  type DesludgingFormState,
  type DesludgingUnitId,
} from '@/lib/desludging';
import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import { Badge, ChipButton, FieldSection, FormField } from '@/components/ui';

interface DesludgingFieldsProps {
  fields: ActivityDetailFieldsState;
  setFields: React.Dispatch<React.SetStateAction<ActivityDetailFieldsState>>;
}

const FLOC_UNITS = DESLUDGING_UNITS.filter((u) => u.group === 'floc');
const CLARIFIER_UNITS = DESLUDGING_UNITS.filter((u) => u.group === 'clarifier');

/**
 * Form section for Clarifier & Flocculation Tank Desludging at Pavia Plant.
 * Single source of truth feeding Pavia PFD, Daily Meters summary, Accomplishment Reports, and PMS desludging tasks.
 */
export default function DesludgingFields({ fields, setFields }: DesludgingFieldsProps) {
  const ds = { ...INITIAL_DESLUDGING_STATE, ...(fields?.desludging ?? {}) };
  const selected = new Set<DesludgingUnitId>(ds.units ?? []);

  const patch = (updates: Partial<DesludgingFormState>) =>
    setFields((prev) => ({
      ...prev,
      desludging: { ...INITIAL_DESLUDGING_STATE, ...(prev.desludging ?? {}), ...updates },
    }));

  const toggleUnit = (unitId: DesludgingUnitId) => {
    const nextSet = new Set(selected);
    if (nextSet.has(unitId)) nextSet.delete(unitId);
    else nextSet.add(unitId);
    patch({
      units: DESLUDGING_UNITS.map((u) => u.id).filter((id) => nextSet.has(id)),
    });
  };

  const selectGroup = (groupUnits: ReadonlyArray<{ id: DesludgingUnitId }>) => {
    const allChecked = groupUnits.every((u) => selected.has(u.id));
    const nextSet = new Set(selected);
    for (const u of groupUnits) {
      if (allChecked) nextSet.delete(u.id);
      else nextSet.add(u.id);
    }
    patch({
      units: DESLUDGING_UNITS.map((u) => u.id).filter((id) => nextSet.has(id)),
    });
  };

  const allFlocSelected = FLOC_UNITS.every((u) => selected.has(u.id));
  const bothClarifiersSelected = CLARIFIER_UNITS.every((u) => selected.has(u.id));

  return (
    <FieldSection
      title="Clarifier & Floc Tank Desludging (Pavia Plant)"
      tone="teal"
      badge={
        <Badge tone={selected.size > 0 ? 'ok' : 'neutral'} size="sm">
          {selected.size} {selected.size === 1 ? 'unit' : 'units'}
        </Badge>
      }
    >
      <div className="text-secondary-xs">
        Single source of truth — counts sync to <strong>Pavia Plant PFD</strong>,{' '}
        <strong>Daily Meters summary</strong>, <strong>Accomplishment Reports</strong>, and matching open{' '}
        <strong>PMS desludging tasks</strong>.
      </div>

      <div className="stack-xs">
        <div className="row-between-wrap" style={{ gap: 6 }}>
          <span className="text-secondary-xs" style={{ fontWeight: 700 }}>
            Flocculation Tanks (1–3) *
          </span>
          <button
            type="button"
            className="btn-link text-xs"
            onClick={() => selectGroup(FLOC_UNITS)}
          >
            {allFlocSelected ? 'Clear Floc Tanks' : 'Select All 3 Floc'}
          </button>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {FLOC_UNITS.map((u) => (
            <ChipButton
              key={u.id}
              active={selected.has(u.id)}
              onClick={() => toggleUnit(u.id)}
            >
              {u.shortLabel}
            </ChipButton>
          ))}
        </div>
      </div>

      <div className="stack-xs">
        <div className="row-between-wrap" style={{ gap: 6 }}>
          <span className="text-secondary-xs" style={{ fontWeight: 700 }}>
            Clarifiers (1–2) *
          </span>
          <button
            type="button"
            className="btn-link text-xs"
            onClick={() => selectGroup(CLARIFIER_UNITS)}
          >
            {bothClarifiersSelected ? 'Clear Clarifiers' : 'Select Both Clarifiers'}
          </button>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {CLARIFIER_UNITS.map((u) => (
            <ChipButton
              key={u.id}
              active={selected.has(u.id)}
              onClick={() => toggleUnit(u.id)}
            >
              {u.shortLabel}
            </ChipButton>
          ))}
        </div>
      </div>

      <div className="grid-3" style={{ gap: 10 }}>
        <FormField label="Desludge Runs / Cycles">
          <input
            className="input"
            type="number"
            min="1"
            max="50"
            step="1"
            placeholder="1 (default)"
            aria-label="Desludge Runs / Cycles"
            value={ds.runsCount}
            onChange={(e) => patch({ runsCount: e.target.value })}
          />
        </FormField>
        <FormField label="Discharge Clarity">
          <select
            className="input"
            aria-label="Desludge Discharge Clarity"
            value={ds.dischargeClarity}
            onChange={(e) => patch({ dischargeClarity: e.target.value as DesludgingClarity })}
          >
            {DESLUDGING_CLARITY_OPTIONS.map((opt) => (
              <option key={opt || '__empty__'} value={opt}>
                {opt || '— Not recorded —'}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="Est. Water Loss (m³)">
          <input
            className="input"
            type="number"
            min="0"
            step="0.1"
            placeholder="Optional"
            aria-label="Estimated Desludge Water Loss (m3)"
            value={ds.waterLossM3}
            onChange={(e) => patch({ waterLossM3: e.target.value })}
          />
        </FormField>
      </div>
    </FieldSection>
  );
}
