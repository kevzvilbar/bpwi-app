'use client';

import { useMemo } from 'react';
import type { LinkedPmTask } from '@/lib/activity-types';
import { uniqueOperatorIds } from '@/lib/pm-credit';
import { ChipButton, FormField } from '@/components/ui';
import type { LoggerOperator, LoggerShift } from './types';

interface CrewAttributionSectionProps {
  operators: LoggerOperator[];
  shifts: LoggerShift[];
  currentOperatorId: string | null;
  linkedPmTask?: LinkedPmTask | null;
  isEditing: boolean;
  leadOpId: string;
  setLeadOpId: (id: string) => void;
  shiftTypeId: string;
  setShiftTypeId: (id: string) => void;
  crewOpIds: string[];
  setCrewOpIds: React.Dispatch<React.SetStateAction<string[]>>;
  toggleCrew: (id: string) => void;
  sameShiftOps: LoggerOperator[];
  otherOps: LoggerOperator[];
  showAllOps: boolean;
  setShowAllOps: React.Dispatch<React.SetStateAction<boolean>>;
}

/**
 * Lead operator, roster-linked shift, and opt-in co-operator/crew tagging panel.
 * For PM-linked new logs, planned teammates are never auto-tagged; instead they appear
 * in a dedicated 1-tap "Planned for this PM" strip so solo completions never over-credit
 * absent teammates while genuine team completions remain one tap away.
 */
export default function CrewAttributionSection({
  operators,
  shifts,
  currentOperatorId,
  linkedPmTask,
  isEditing,
  leadOpId,
  setLeadOpId,
  shiftTypeId,
  setShiftTypeId,
  crewOpIds,
  setCrewOpIds,
  toggleCrew,
  sameShiftOps,
  otherOps,
  showAllOps,
  setShowAllOps,
}: CrewAttributionSectionProps) {
  const opById = useMemo(() => new Map(operators.map((o) => [o.id, o])), [operators]);

  const plannedPmOps = useMemo(() => {
    if (isEditing || !linkedPmTask) return [];
    const ids = uniqueOperatorIds(linkedPmTask.assigned_operator_ids);
    return ids
      .filter((id) => id !== leadOpId)
      .map((id) => opById.get(id))
      .filter((o): o is LoggerOperator => Boolean(o));
  }, [isEditing, linkedPmTask, leadOpId, opById]);

  const plannedPmIdSet = useMemo(() => new Set(plannedPmOps.map((o) => o.id)), [plannedPmOps]);
  const untaggedPlannedOps = useMemo(
    () => plannedPmOps.filter((o) => !crewOpIds.includes(o.id)),
    [plannedPmOps, crewOpIds],
  );
  const taggedPlannedCount = plannedPmOps.length - untaggedPlannedOps.length;

  const visibleGeneralOps = useMemo(() => {
    const list = sameShiftOps.concat(showAllOps ? otherOps : []);
    if (plannedPmIdSet.size === 0) return list;
    return list.filter((op) => !plannedPmIdSet.has(op.id));
  }, [sameShiftOps, otherOps, showAllOps, plannedPmIdSet]);

  const remainingOtherCount = useMemo(
    () => otherOps.filter((op) => !plannedPmIdSet.has(op.id)).length,
    [otherOps, plannedPmIdSet],
  );

  function handlePlannedChipClick(opId: string) {
    if (!leadOpId) {
      setLeadOpId(opId);
      return;
    }
    toggleCrew(opId);
  }

  function handleSelectAllPlanned() {
    if (plannedPmOps.length === 0) return;
    if (!leadOpId) {
      const [first, ...rest] = plannedPmOps;
      setLeadOpId(first.id);
      setCrewOpIds((prev) => uniqueOperatorIds([...prev.filter((id) => id !== first.id), ...rest.map((o) => o.id)]));
      return;
    }
    setCrewOpIds((prev) => uniqueOperatorIds([...prev, ...plannedPmOps.map((o) => o.id)]));
  }

  function handleClearPlanned() {
    setCrewOpIds((prev) => prev.filter((id) => !plannedPmIdSet.has(id)));
  }

  return (
    <div className="field-subpanel">
      <div className="grid-auto-sm">
        <FormField label="Lead Operator">
          <select className="input" value={leadOpId} onChange={(e) => setLeadOpId(e.target.value)}>
            <option value="">— Unspecified —</option>
            {operators.map((o) => (
              <option key={o.id} value={o.id}>
                {o.full_name}
                {o.id === currentOperatorId ? ' (Me)' : ''}
              </option>
            ))}
          </select>
        </FormField>

        <FormField label="Shift (Roster-Linked)">
          <select className="input" value={shiftTypeId} onChange={(e) => setShiftTypeId(e.target.value)}>
            <option value="">— None —</option>
            {shifts.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code}
                {s.description ? ` · ${s.description}` : ''}
              </option>
            ))}
          </select>
        </FormField>
      </div>

      {plannedPmOps.length > 0 && (
        <div className="pm-planned-strip" role="region" aria-label="Planned personnel for this PM task">
          <div className="pm-planned-strip-hdr">
            <span className="pm-planned-strip-title">
              {!leadOpId
                ? `Planned for this PM (${plannedPmOps.length} — confirm who performed)`
                : `Planned teammates for this PM (${taggedPlannedCount}/${plannedPmOps.length} tagged)`}
            </span>
            <div className="pm-planned-strip-actions">
              {untaggedPlannedOps.length > 0 && (
                <button type="button" onClick={handleSelectAllPlanned} className="btn-link">
                  {!leadOpId
                    ? `+ Select all planned (${plannedPmOps.length})`
                    : `+ Tag all planned (+${untaggedPlannedOps.length})`}
                </button>
              )}
              {leadOpId && taggedPlannedCount > 0 && (
                <button type="button" onClick={handleClearPlanned} className="btn-link">
                  Clear planned
                </button>
              )}
            </div>
          </div>
          <span className="pm-planned-strip-hint">
            {!leadOpId
              ? 'Tap who actually did this PM (first tap sets Lead), or pick manually below.'
              : 'Not auto-tagged — tap only teammates who actually worked with you, or leave blank if done solo.'}
          </span>
          <div className="row-wrap">
            {plannedPmOps.map((op) => {
              const selected = crewOpIds.includes(op.id);
              return (
                <ChipButton
                  key={op.id}
                  size="xs"
                  active={selected}
                  tone="accent"
                  onClick={() => handlePlannedChipClick(op.id)}
                >
                  {selected ? '✓ ' : '+ '}
                  {op.full_name}
                  {op.id === currentOperatorId ? ' (Me)' : ''}
                </ChipButton>
              );
            })}
          </div>
        </div>
      )}

      <div className="stack-xs">
        <div className="row-between">
          <span className="text-xs font-bold">
            Tag Co-Operators / Crew ({crewOpIds.length} tagged — all receive credit)
          </span>
          {remainingOtherCount > 0 && (
            <button type="button" onClick={() => setShowAllOps((v) => !v)} className="btn-link">
              {showAllOps ? 'Hide off-shift ops' : `+ Show all (${remainingOtherCount} more)`}
            </button>
          )}
        </div>
        <div className="row-wrap">
          {visibleGeneralOps.map((op) => {
            const selected = crewOpIds.includes(op.id);
            const dashed = !sameShiftOps.includes(op);
            return (
              <ChipButton
                key={op.id}
                size="xs"
                active={selected}
                tone="accent"
                onClick={() => toggleCrew(op.id)}
                className={!selected && dashed ? 'chip-off-shift' : undefined}
              >
                {selected ? '✓ ' : '+ '}
                {op.full_name}
              </ChipButton>
            );
          })}
          {visibleGeneralOps.length === 0 && remainingOtherCount === 0 && (
            <span className="text-secondary-xs">
              {plannedPmOps.length > 0
                ? 'All other active operators are listed under Planned teammates above.'
                : 'No other active operators available.'}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
