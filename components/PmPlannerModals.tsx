'use client';

import type React from 'react';
import type { PmLocationOption } from '@/lib/pm-locations';
import type { GensetRow } from '@/lib/gensets';
import type {
  PmActivityChip,
  PmActivityType,
  PmConfirmDelete,
  PmDraft,
  PmOp,
} from '@/lib/pm-planner-helpers';
import PmTaskEditorModal from '@/components/pm/PmTaskEditorModal';
import PmDeleteConfirmModal from '@/components/pm/PmDeleteConfirmModal';
import PmActivityTypesModal from '@/components/pm/PmActivityTypesModal';

export {
  PM_PRESETS,
  pmActivityColor,
  addPmDays,
  addPmMonths,
  diffPmDays,
  formatPmDayHeading,
  formatPmShortDay,
  buildPmCalendarIcs,
  type PmTask,
  type PmOp,
  type PmActivityType,
  type PmActivityChip,
  type PmDraft,
  type PmConfirmDelete,
} from '@/lib/pm-planner-helpers';

interface PmPlannerModalsProps {
  canEdit: boolean;
  draft: PmDraft | null;
  setDraft: React.Dispatch<React.SetStateAction<PmDraft | null>>;
  busy: boolean;
  onSave: () => void;
  onRequestRemove: (scope: 'one' | 'series' | 'following', target?: { id: string; legacy_key: string | null; date: string }) => void;
  confirmDel: PmConfirmDelete | null;
  onCancelDelete: () => void;
  onExecuteDelete: () => void;
  editActsOpen: boolean;
  setEditActsOpen: (open: boolean) => void;
  actDraft: PmActivityType[];
  setActDraft: React.Dispatch<React.SetStateAction<PmActivityType[]>>;
  savingActs: boolean;
  onSaveActivities: () => void;
  activityChips: PmActivityChip[];
  operators: PmOp[];
  holidayByDate: Map<string, { holiday_date: string; name: string; holiday_type: string }>;
  getOperatorConflict: (date: string, opId: string) => string | null;
  savedLocationCatalog: PmLocationOption[];
  onOpenManageLocations: () => void;
  gensets?: GensetRow[];
  onOpenManageGensets?: () => void;
  modalError?: string;
}

export default function PmPlannerModals({
  canEdit,
  draft,
  setDraft,
  busy,
  onSave,
  onRequestRemove,
  confirmDel,
  onCancelDelete,
  onExecuteDelete,
  editActsOpen,
  setEditActsOpen,
  actDraft,
  setActDraft,
  savingActs,
  onSaveActivities,
  activityChips,
  operators,
  holidayByDate,
  getOperatorConflict,
  savedLocationCatalog,
  onOpenManageLocations,
  gensets = [],
  onOpenManageGensets,
  modalError,
}: PmPlannerModalsProps) {
  return (
    <>
      {draft && (
        <PmTaskEditorModal
          canEdit={canEdit}
          draft={draft}
          setDraft={setDraft}
          busy={busy}
          onSave={onSave}
          onRequestRemove={onRequestRemove}
          activityChips={activityChips}
          operators={operators}
          holidayByDate={holidayByDate}
          getOperatorConflict={getOperatorConflict}
          savedLocationCatalog={savedLocationCatalog}
          onOpenManageLocations={onOpenManageLocations}
          gensets={gensets}
          onOpenManageGensets={onOpenManageGensets}
          modalError={modalError}
        />
      )}

      {confirmDel && (
        <PmDeleteConfirmModal
          confirmDel={confirmDel}
          onCancelDelete={onCancelDelete}
          onExecuteDelete={onExecuteDelete}
        />
      )}

      {editActsOpen && (
        <PmActivityTypesModal
          setEditActsOpen={setEditActsOpen}
          actDraft={actDraft}
          setActDraft={setActDraft}
          savingActs={savingActs}
          onSaveActivities={onSaveActivities}
        />
      )}
    </>
  );
}
