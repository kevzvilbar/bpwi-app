'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import dynamic from 'next/dynamic';
import { supabaseBrowser } from '@/lib/supabase/client';
import {
  getDefaultTabForSetupGroup,
  getSetupGroupForTab,
  getTabsForSetupGroup,
  type SetupGroupId,
  type SetupTabId,
} from '@/lib/setup-tabs';
import {
  assignSetupUserToOrgPosition,
  deleteSetupTableRow,
  fetchRecentAuditLogs,
  saveSetupTableRow,
} from '@/lib/setup-api';
import { operatorDraftFormSchema, validateWithZod } from '@/lib/form-schemas';
import type { Grant, Person } from '@/components/DepartmentHeads';
import type { HolidayRow } from '@/components/HolidaysManager';
import type {
  OrgPosLite,
  SetupArea,
  SetupAuditLog,
  SetupOp,
  SetupShift,
  SetupUserProfile,
} from '@/components/SetupUsersAndAudit';
import {
  SetupDeleteConfirmModal,
  SetupNavHeader,
  SetupSignupDomainsCard,
} from '@/components/setup/SetupSignupDomainsCard';
import {
  filterSetupOperators,
  SetupOperatorSlideOver,
  SetupOperatorsDesktopTable,
  SetupOperatorsMobileCards,
  SetupOperatorsToolbar,
} from '@/components/setup/SetupOperatorsSection';

const DepartmentHeads = dynamic(() => import('@/components/DepartmentHeads'), { ssr: false });
const HolidaysManager = dynamic(() => import('@/components/HolidaysManager'), { ssr: false });
const SetupReferenceTabs = dynamic(() => import('@/components/SetupReferenceTabs'), { ssr: false });
const SetupUsersAndAudit = dynamic(() => import('@/components/SetupUsersAndAudit'), { ssr: false });
type Op = SetupOp;
type Shift = SetupShift;
type Area = SetupArea;
type UserProfile = SetupUserProfile;
type AuditLog = SetupAuditLog;

export default function Setup(p: {
  operators: Op[];
  shifts: Shift[];
  areas: Area[];
  users: UserProfile[];
  auditLogs?: AuditLog[];
  /** Department-head data is loaded separately from `users` so the Users tab never rewrites it. */
  people?: Person[];
  grants?: Grant[];
  holidays?: HolidayRow[];
  holidaysError?: string;
  orgPositions?: OrgPosLite[];
  headsError?: string;
  orgId: string;
  currentUserId?: string;
  isAdmin: boolean;
  initialTab?: 'operators' | 'users';
  allowedSignupDomains?: string[];
  error: string;
}) {
  const [tab, setTab] = useState<SetupTabId>(p.initialTab ?? 'operators');
  const [ops, setOps] = useState<Op[]>(p.operators);
  const [shifts, setShifts] = useState<Shift[]>(p.shifts);
  const [areas, setAreas] = useState<Area[]>(p.areas);
  const [users, setUsers] = useState<UserProfile[]>(p.users);
  const [orgPositions, setOrgPositions] = useState<OrgPosLite[]>(p.orgPositions ?? []);

  async function assignUserToOrgPosition(userId: string, newPosId: string) {
    setMsg('');
    const { error } = await assignSetupUserToOrgPosition(supabaseBrowser, userId, newPosId || null);
    if (error) {
      setMsg(error);
      return;
    }
    setOrgPositions((prev) =>
      prev.map((pos) =>
        pos.id === newPosId
          ? { ...pos, holder_user_id: userId, is_vacant: false }
          : pos.holder_user_id === userId
            ? { ...pos, holder_user_id: null, is_vacant: true }
            : pos,
      ),
    );
  }

  const [msg, setMsg] = useState(p.error);
  const [savedKey, setSavedKey] = useState('');
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState('');
  const [confirmDel, setConfirmDel] = useState<{ table: string; id: string; idx: number; label: string } | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(p.auditLogs ?? []);
  const [auditLoaded, setAuditLoaded] = useState<boolean>(Boolean(p.auditLogs));
  const [auditLoading, setAuditLoading] = useState<boolean>(false);
  const [auditError, setAuditError] = useState<string>('');
  const [opSearch, setOpSearch] = useState('');
  const [opStatusFilter, setOpStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [editingOp, setEditingOp] = useState<{ index: number | null; draft: Op } | null>(null);
  const [opFormErr, setOpFormErr] = useState('');

  const loadAuditLogs = useCallback(async (force = false) => {
    if (!p.isAdmin || (!force && auditLoaded)) return;
    setAuditLoading(true);
    setAuditError('');
    const { data, error } = await fetchRecentAuditLogs<AuditLog>(supabaseBrowser, 50);
    setAuditLoading(false);
    if (error) {
      setAuditError(error);
      return;
    }
    setAuditLogs(data);
    setAuditLoaded(true);
  }, [p.isAdmin, auditLoaded]);

  useEffect(() => {
    if (tab === 'audit' && !auditLoaded) {
      void loadAuditLogs();
    }
  }, [tab, auditLoaded, loadAuditLogs]);

  async function saveRow<T extends { id?: string }>(
    table: string,
    row: T,
    idx: number,
    key: string,
    setter: React.Dispatch<React.SetStateAction<T[]>>,
  ) {
    setBusy(key);
    setMsg('');
    setSavedKey('');
    const res = await saveSetupTableRow(
      supabaseBrowser,
      table,
      p.orgId,
      row as { id?: string } & Record<string, unknown>,
    );

    setBusy('');
    if (res.error) {
      setMsg(res.error);
      return;
    }
    if (res.data) {
      const merged =
        table === 'operators' || table === 'user_profiles'
          ? { ...(res.data as Record<string, unknown>), phone_number: (row as { phone_number?: string | null }).phone_number ?? null }
          : res.data;
      setter((list) => list.map((item, j) => (j === idx ? (merged as T) : item)));
    }
    setDirty((d) => {
      const n = new Set(d);
      n.delete(key);
      return n;
    });
    setSavedKey(key);
    setTimeout(() => setSavedKey((cur) => (cur === key ? '' : cur)), 2000);
  }

  async function executeDelete() {
    if (!confirmDel) return;
    const { table, id, idx } = confirmDel;
    setConfirmDel(null);
    const { error } = await deleteSetupTableRow(supabaseBrowser, table, id);
    if (error) {
      setMsg(error);
      return;
    }
    if (table === 'operators') setOps((x) => x.filter((_, i) => i !== idx));
    else if (table === 'shift_types') setShifts((x) => x.filter((_, i) => i !== idx));
    else if (table === 'area_codes') setAreas((x) => x.filter((_, i) => i !== idx));
  }

  function requestDelete<T extends { id?: string }>(
    table: string,
    id: string | undefined,
    idx: number,
    label: string,
    setter: React.Dispatch<React.SetStateAction<T[]>>,
  ) {
    if (!id) {
      setter((x) => x.filter((_, i) => i !== idx));
      return;
    }
    setConfirmDel({ table, id, idx, label });
  }

  async function toggleOperatorActive(o: Op, idx: number) {
    const nextRow = { ...o, is_active: !o.is_active };
    setOps((list) => list.map((r, j) => (j === idx ? nextRow : r)));
    if (o.id) {
      await saveRow('operators', nextRow, idx, `o${idx}`, setOps);
    }
  }

  const markDirty = (key: string) => setDirty((d) => new Set(d).add(key));

  function openNewOperatorDrawer() {
    setOpFormErr('');
    setEditingOp({
      index: null,
      draft: {
        full_name: '',
        position: '',
        phone_number: '',
        default_station: '',
        department_head_id: null,
        sort_order: ops.length + 1,
        is_active: true,
      },
    });
  }

  function openEditOperatorDrawer(op: Op, index: number) {
    setOpFormErr('');
    setEditingOp({ index, draft: { ...op } });
  }

  async function saveOperatorDraft(e: FormEvent) {
    e.preventDefault();
    if (!editingOp) return;
    const validated = validateWithZod(operatorDraftFormSchema, {
      full_name: editingOp.draft.full_name,
      position: editingOp.draft.position ?? '',
      phone: editingOp.draft.phone_number ?? '',
      default_station: editingOp.draft.default_station ?? '',
      sort_order: editingOp.draft.sort_order,
      is_active: editingOp.draft.is_active,
    });
    if (!validated.ok) {
      setOpFormErr(validated.error);
      return;
    }
    setOpFormErr('');
    setBusy('op-drawer');
    setMsg('');
    const payload = {
      ...editingOp.draft,
      full_name: validated.data.full_name,
      position: validated.data.position,
      phone_number: validated.data.phone,
      default_station: validated.data.default_station,
      sort_order: validated.data.sort_order,
    };
    const res = await saveSetupTableRow(
      supabaseBrowser,
      'operators',
      p.orgId,
      payload as { id?: string } & Record<string, unknown>,
    );

    setBusy('');
    if (res.error) {
      setOpFormErr(res.error);
      return;
    }
    if (res.data) {
      const saved = { ...(res.data as Omit<Op, 'phone_number'>), phone_number: payload.phone_number } as Op;
      setOps((prev) =>
        editingOp.index === null
          ? [...prev, saved]
          : prev.map((row, idx) => (idx === editingOp.index ? saved : row)),
      );
    }
    setEditingOp(null);
  }

  if (!p.isAdmin) {
    return <p style={{ padding: 20, color: 'var(--text-secondary)' }}>Only admins can manage operators and setup.</p>;
  }

  const pendingUsers = users.filter((u) => !u.is_active).length;
  const userNameMap = new Map(users.map((u) => [u.id, u.full_name || u.id.slice(0, 8)]));
  const opNameMap = new Map(ops.filter((o) => o.id).map((o) => [o.id as string, o.full_name]));
  const shiftCodeMap = new Map(shifts.filter((s) => s.id).map((s) => [s.id as string, s.code]));
  const areaCodeMap = new Map(areas.filter((a) => a.id).map((a) => [a.id as string, a.code]));

  const headOptions = (p.people ?? []).filter((x) => x.is_active && (x.role === 'manager' || x.role === 'admin'));
  const headLabelMap = new Map(
    headOptions.map((h) => [h.id, `${h.full_name ?? h.id}${h.job_title ? ` (${h.job_title})` : ''}`]),
  );

  const activeOpsCount = ops.filter((o) => o.is_active).length;
  const inactiveOpsCount = ops.length - activeOpsCount;
  const filteredOperators = filterSetupOperators(ops, opStatusFilter, opSearch, headLabelMap);

  const activeGroup: SetupGroupId = getSetupGroupForTab(tab);
  const groupTabIds = getTabsForSetupGroup(activeGroup);
  const headCount = (p.people ?? []).filter((x) => x.role === 'manager').length;

  const tabLabelById: Record<SetupTabId, string> = {
    operators: `Operators (${ops.length})`,
    heads: `Department heads (${headCount})`,
    shifts: `Shift types (${shifts.length})`,
    areas: `Areas & leave (${areas.length})`,
    holidays: `Holidays (${(p.holidays ?? []).length})`,
    users: `Users & roles (${users.length}${pendingUsers ? ` · ${pendingUsers} pending` : ''})`,
    audit: auditLoaded ? `Audit Log (${auditLogs.length})` : 'Audit Log',
  };

  function handleGroupChange(nextGroup: SetupGroupId) {
    if (nextGroup === activeGroup) return;
    setTab(getDefaultTabForSetupGroup(nextGroup));
  }

  return (
    <div style={{ padding: 14, maxWidth: 1440, margin: '0 auto' }}>
      <SetupNavHeader
        tab={tab}
        activeGroup={activeGroup}
        groupTabIds={groupTabIds}
        tabLabelById={tabLabelById}
        pendingUsers={pendingUsers}
        dirtyCount={dirty.size}
        msg={msg}
        onGroupChange={handleGroupChange}
        onTabChange={setTab}
        onAddOperator={openNewOperatorDrawer}
      />

      {tab === 'heads' && (
        <DepartmentHeads people={p.people ?? []} grants={p.grants ?? []} orgId={p.orgId} error={p.headsError ?? ''} />
      )}

      {tab === 'holidays' && (
        <HolidaysManager initialHolidays={p.holidays ?? []} orgId={p.orgId} isAdmin={p.isAdmin} error={p.holidaysError} />
      )}

      <div hidden={tab === 'heads' || tab === 'holidays'}>
        {tab === 'users' && p.isAdmin && (
          <SetupSignupDomainsCard orgId={p.orgId} initialDomains={p.allowedSignupDomains} />
        )}

        {tab === 'operators' && (
          <SetupOperatorsToolbar
            opSearch={opSearch}
            onSearchChange={setOpSearch}
            opStatusFilter={opStatusFilter}
            onStatusFilterChange={setOpStatusFilter}
            totalCount={ops.length}
            activeCount={activeOpsCount}
            inactiveCount={inactiveOpsCount}
          />
        )}

        {/* Mobile Cards (<= 640px) */}
        <div className="responsive-cards">
          {tab === 'operators' && (
            <SetupOperatorsMobileCards
              filteredOperators={filteredOperators}
              headLabelMap={headLabelMap}
              busy={busy}
              onEdit={openEditOperatorDrawer}
              onToggleActive={(o, i) => void toggleOperatorActive(o, i)}
              onDelete={(o, i) => requestDelete('operators', o.id, i, o.full_name || 'this operator', setOps)}
            />
          )}

          {(tab === 'shifts' || tab === 'areas') && (
            <SetupReferenceTabs
              mode="mobile"
              tab={tab}
              shifts={shifts}
              areas={areas}
              setShifts={setShifts}
              setAreas={setAreas}
              saveRow={saveRow}
              requestDelete={requestDelete}
              markDirty={markDirty}
              busy={busy}
              savedKey={savedKey}
              dirty={dirty}
            />
          )}

          {(tab === 'users' || tab === 'audit') && (
            <SetupUsersAndAudit
              mode="mobile"
              tab={tab}
              users={users}
              setUsers={setUsers}
              ops={ops}
              orgPositions={orgPositions}
              auditLogs={auditLogs}
              auditLoading={auditLoading}
              auditError={auditError}
              onRefreshAudit={() => void loadAuditLogs(true)}
              userNameMap={userNameMap}
              opNameMap={opNameMap}
              shiftCodeMap={shiftCodeMap}
              areaCodeMap={areaCodeMap}
              currentUserId={p.currentUserId}
              assignUserToOrgPosition={assignUserToOrgPosition}
              saveRow={saveRow}
              markDirty={markDirty}
              busy={busy}
              savedKey={savedKey}
              dirty={dirty}
            />
          )}
        </div>

        {/* Desktop Table (> 640px) */}
        <div className="card responsive-table-wrap" style={{ overflow: 'auto', maxHeight: '70vh' }}>
          {tab === 'operators' && (
            <SetupOperatorsDesktopTable
              filteredOperators={filteredOperators}
              headLabelMap={headLabelMap}
              busy={busy}
              onEdit={openEditOperatorDrawer}
              onToggleActive={(o, i) => void toggleOperatorActive(o, i)}
              onDelete={(o, i) => requestDelete('operators', o.id, i, o.full_name || 'this operator', setOps)}
            />
          )}

          {(tab === 'shifts' || tab === 'areas') && (
            <SetupReferenceTabs
              mode="desktop"
              tab={tab}
              shifts={shifts}
              areas={areas}
              setShifts={setShifts}
              setAreas={setAreas}
              saveRow={saveRow}
              requestDelete={requestDelete}
              markDirty={markDirty}
              busy={busy}
              savedKey={savedKey}
              dirty={dirty}
            />
          )}

          {(tab === 'users' || tab === 'audit') && (
            <SetupUsersAndAudit
              mode="desktop"
              tab={tab}
              users={users}
              setUsers={setUsers}
              ops={ops}
              orgPositions={orgPositions}
              auditLogs={auditLogs}
              auditLoading={auditLoading}
              auditError={auditError}
              onRefreshAudit={() => void loadAuditLogs(true)}
              userNameMap={userNameMap}
              opNameMap={opNameMap}
              shiftCodeMap={shiftCodeMap}
              areaCodeMap={areaCodeMap}
              currentUserId={p.currentUserId}
              assignUserToOrgPosition={assignUserToOrgPosition}
              saveRow={saveRow}
              markDirty={markDirty}
              busy={busy}
              savedKey={savedKey}
              dirty={dirty}
            />
          )}
        </div>
      </div>

      <SetupOperatorSlideOver
        editingOp={editingOp}
        setEditingOp={setEditingOp}
        busy={busy}
        opFormErr={opFormErr}
        headOptions={headOptions}
        onSubmit={saveOperatorDraft}
        onToggleActive={(o, i) => void toggleOperatorActive(o, i)}
      />

      <SetupDeleteConfirmModal
        confirmDel={confirmDel}
        onCancel={() => setConfirmDel(null)}
        onConfirm={() => void executeDelete()}
      />
    </div>
  );
}
