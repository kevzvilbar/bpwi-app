'use client';

import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import {
  EQUIPMENT_QUICK_PICKS,
  EQUIPMENT_REPAIR_STATUSES,
  type EquipmentRepairFormState,
  type EquipmentRepairStatus,
} from '@/lib/activities/equipment-repair';
import { ChipButton, FieldSection, FormField } from '@/components/ui';

interface EquipmentRepairFieldsProps {
  fields: ActivityDetailFieldsState;
  setFields: React.Dispatch<React.SetStateAction<ActivityDetailFieldsState>>;
}

export function EquipmentRepairFields({ fields, setFields }: EquipmentRepairFieldsProps) {
  const er = fields.equipmentRepair;
  const patch = (updates: Partial<EquipmentRepairFormState>) =>
    setFields((prev) => ({
      ...prev,
      equipmentRepair: { ...prev.equipmentRepair, ...updates },
    }));

  return (
    <FieldSection
      title="Equipment / Pump Repair & Declogging"
      tone="warn"
    >
      <div className="stack-xs">
        <p className="text-secondary-xs u-margin-0">
          Log pump declogging, injector servicing, valve repair, or mechanical troubleshooting.
        </p>
        <FormField label="Quick-Pick Equipment / Asset">
          <div className="row-wrap u-gap-6px">
            {EQUIPMENT_QUICK_PICKS.map((pick) => (
              <ChipButton
                key={pick}
                size="sm"
                active={er.equipmentName === pick}
                onClick={() => patch({ equipmentName: pick })}
              >
                {pick}
              </ChipButton>
            ))}
          </div>
        </FormField>

        <div className="form-grid-sm">
          <FormField label="Equipment / Asset Name *">
            <input
              className="input"
              value={er.equipmentName}
              onChange={(e) => patch({ equipmentName: e.target.value })}
              placeholder="e.g. Chlorine Dosing Pump #1"
            />
          </FormField>
          <FormField label="Status After Repair">
            <select
              className="input"
              value={er.statusAfterRepair}
              onChange={(e) => patch({ statusAfterRepair: e.target.value as EquipmentRepairStatus })}
            >
              {EQUIPMENT_REPAIR_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </FormField>
        </div>

        <div className="form-grid-sm">
          <FormField label="Issue Found *">
            <input
              className="input"
              value={er.issueFound}
              onChange={(e) => patch({ issueFound: e.target.value })}
              placeholder="e.g. Clogged foot valve & injection check valve"
            />
          </FormField>
          <FormField label="Parts / Materials Used">
            <input
              className="input"
              value={er.partsUsed}
              onChange={(e) => patch({ partsUsed: e.target.value })}
              placeholder="e.g. PTFE tape, foot valve screen (optional)"
            />
          </FormField>
        </div>

        <FormField label="Action Taken / Repair Summary">
          <textarea
            className="input"
            rows={2}
            value={er.actionTaken}
            onChange={(e) => patch({ actionTaken: e.target.value })}
            placeholder="Describe declogging, flushing of dosing line, cleaning, or part replacement…"
          />
        </FormField>
      </div>
    </FieldSection>
  );
}
