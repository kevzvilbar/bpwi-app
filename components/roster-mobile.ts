import type { CSSProperties } from 'react';
import {
  cellKey, isHolidayArea, isLeaveArea, isOffPartnerArea, isRestArea, resolveShiftAccentColors,
  type Area, type Op, type RosterDay, type Row, type Shift, type Standby,
} from '@/lib/roster-helpers';

export type MobileRosterProps = {
  month: string;
  monthLabel?: string;
  today: string;
  days: RosterDay[];
  operators: Op[];
  operatorId?: string | null;
  cell: Map<string, Row>;
  standbyMap: Map<string, Standby>;
  shiftBy: Map<string, Shift>;
  areaBy: Map<string, Area>;
  shifts?: Shift[];
  search?: string;
  onSearchChange?: (val: string) => void;
  canOperate?: boolean;
  editMode?: boolean;
  isPropose?: boolean;
  onToggleEditMode?: () => void;
  onGoMonth?: (delta: number) => void;
  onGoToday?: () => void;
  canEdit: boolean;
  onCellTap: (opId: string, date: string) => void;
  onCellMenu: (op: Op, date: string, e?: { clientX: number; clientY: number }) => void;
};

function assignment(p: MobileRosterProps, operatorId: string, date: string) {
  const key = cellKey(operatorId, date);
  const row = p.cell.get(key);
  return {
    shift: row?.shift_type_id ? p.shiftBy.get(row.shift_type_id) : undefined,
    area: row?.area_code_id ? p.areaBy.get(row.area_code_id) : undefined,
    standby: p.standbyMap.get(key),
  };
}

export function mobileCoverage(p: MobileRosterProps, date: string) {
  let duty = 0;
  let sb = 0;
  let off = 0;
  let leave = 0;
  for (const op of p.operators) {
    const { shift, area, standby } = assignment(p, op.id, date);
    if (standby) sb += 1;
    if (isLeaveArea(area)) leave += 1;
    else if (isRestArea(area) || isHolidayArea(area) || shift?.is_off) off += 1;
    else if (shift) duty += 1;
  }
  return { duty, sb, off, leave };
}

export function mobileCell(p: MobileRosterProps, offShift: Shift | undefined, operatorId: string, date: string) {
  const { shift, area, standby } = assignment(p, operatorId, date);
  const isOffArea = isOffPartnerArea(area);
  const isWorking = Boolean(!isOffArea && shift && !shift.is_off);
  const accents = isWorking ? resolveShiftAccentColors(shift) : null;
  const style = accents ? {
    '--shift-accent-light': accents.light,
    '--shift-accent-dark': accents.dark,
  } as CSSProperties : undefined;
  return { area, standby, isOffArea, isWorking, effShift: isOffArea ? offShift ?? shift : shift, style };
}
