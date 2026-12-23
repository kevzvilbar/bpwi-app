export type Op = { id: string; full_name: string; position: string | null };
export type Shift = {
  id: string;
  code: string;
  description: string | null;
  duration_hours: number;
  background_color: string;
  text_color: string;
  is_off: boolean;
};

export type Area = {
  id: string;
  code: string;
  name: string | null;
  category: string;
  background_color: string;
  text_color: string;
};

export type Row = {
  operator_id: string;
  schedule_date: string;
  shift_type_id: string | null;
  area_code_id: string | null;
};

export type Standby = {
  operator_id: string;
  schedule_date: string;
  standby_type: string;
};

export type HolidayItem = {
  holiday_date: string;
  name: string;
  holiday_type: string;
};

export type PmMarkTask = {
  scheduled_date: string;
  assigned_operator_ids: string[];
  status: string;
  title: string;
};

export type RosterDay = {
  date: string;
  dayNum: number;
  dow: number;
  dowLabel: string;
  isWeekend: boolean;
};

export type PendingCellEntry = {
  shift_type_id?: string | null;
  area_code_id?: string | null;
  standby_type?: string | null;
  status: string;
  isDraft?: boolean;
  action?: string;
};

export type ShiftHistoryItem = {
  kind: 'shift';
  opId: string;
  date: string;
  prev: Row | null;
  next: Row | null;
};

export type StandbyHistoryItem = {
  kind: 'standby';
  opId: string;
  date: string;
  prev: Standby | null;
  next: Standby | null;
};

export type HistoryEntry = (ShiftHistoryItem | StandbyHistoryItem)[];

export type ToolMode = 'paint' | 'erase' | 'standby' | 'copy';

export type GridRect = {
  startR: number;
  startC: number;
  endR: number;
  endC: number;
};

export type CopiedScheduleCell = {
  dRow: number;
  dCol: number;
  shift_type_id: string | null;
  area_code_id: string | null;
};

export type CopiedScheduleBlock = {
  rows: number;
  cols: number;
  cells: CopiedScheduleCell[];
  label: string;
  sourceKeys: ReadonlySet<string>;
};

export type RosterDragBatch = {
  active: boolean;
  visited: Set<string>;
  entries: ShiftHistoryItem[];
  upserts: Row[];
  deletes: { opId: string; date: string }[];
};
