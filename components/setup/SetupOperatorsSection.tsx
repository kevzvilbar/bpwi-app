'use client';

import type { Dispatch, FormEvent, SetStateAction } from 'react';
import type { Person } from '@/components/DepartmentHeads';
import type { SetupOp } from '@/components/SetupUsersAndAudit';
import { Badge, Button, ChipButton, FormField, SlideOver, Toolbar } from '@/components/ui';

export interface IndexedSetupOp {
  o: SetupOp;
  i: number;
}

export function filterSetupOperators(
  ops: SetupOp[],
  opStatusFilter: 'all' | 'active' | 'inactive',
  opSearch: string,
  headLabelMap: Map<string, string>,
): IndexedSetupOp[] {
  const opSearchLower = opSearch.trim().toLowerCase();
  return ops
    .map((o, i) => ({ o, i }))
    .filter(({ o }) => {
      if (opStatusFilter === 'active' && !o.is_active) return false;
      if (opStatusFilter === 'inactive' && o.is_active) return false;
      if (!opSearchLower) return true;
      const headLabel = (o.department_head_id ? headLabelMap.get(o.department_head_id) ?? '' : '').toLowerCase();
      return (
        o.full_name.toLowerCase().includes(opSearchLower) ||
        (o.position ?? '').toLowerCase().includes(opSearchLower) ||
        (o.phone_number ?? '').toLowerCase().includes(opSearchLower) ||
        (o.default_station ?? '').toLowerCase().includes(opSearchLower) ||
        headLabel.includes(opSearchLower)
      );
    });
}

export function SetupOperatorsToolbar(p: {
  opSearch: string;
  onSearchChange: (val: string) => void;
  opStatusFilter: 'all' | 'active' | 'inactive';
  onStatusFilterChange: (val: 'all' | 'active' | 'inactive') => void;
  totalCount: number;
  activeCount: number;
  inactiveCount: number;
}) {
  return (
    <Toolbar>
      <input
        type="search"
        className="input u-7527bef"
        aria-label="Filter operators"
        placeholder="Filter by name, position, station, head…"
        value={p.opSearch}
        onChange={(e) => p.onSearchChange(e.target.value)}
      />
      <div className="row-xs" role="group" aria-label="Filter operators by status">
        <ChipButton active={p.opStatusFilter === 'all'} size="xs" onClick={() => p.onStatusFilterChange('all')}>
          All ({p.totalCount})
        </ChipButton>
        <ChipButton active={p.opStatusFilter === 'active'} tone="ok" size="xs" onClick={() => p.onStatusFilterChange('active')}>
          Active ({p.activeCount})
        </ChipButton>
        <ChipButton active={p.opStatusFilter === 'inactive'} tone="warn" size="xs" onClick={() => p.onStatusFilterChange('inactive')}>
          Inactive ({p.inactiveCount})
        </ChipButton>
      </div>
      <span className="text-secondary-xs u-margin-left-auto">
        Use Deactivate to preserve schedule &amp; leave history.
      </span>
    </Toolbar>
  );
}

export function SetupOperatorsMobileCards(p: {
  filteredOperators: IndexedSetupOp[];
  headLabelMap: Map<string, string>;
  busy: string;
  onEdit: (op: SetupOp, index: number) => void;
  onToggleActive: (op: SetupOp, index: number) => void;
  onDelete: (op: SetupOp, index: number) => void;
}) {
  if (p.filteredOperators.length === 0) {
    return (
      <div className="card card-pad-lg text-center text-secondary-sm">
        No operators match your current search or filter.
      </div>
    );
  }
  return (
    <>
      {p.filteredOperators.map(({ o, i }) => (
        <div key={o.id ?? `mn${i}`} className="card card-pad-sm stack-xs">
          <div className="row-between">
            <div className="row-xs u-min-width-0">
              <span className="text-muted-xs font-bold">#{i + 1}</span>
              <strong className="truncate">{o.full_name}</strong>
            </div>
            <Badge tone={o.is_active ? 'ok' : 'neutral'} size="sm">
              {o.is_active ? 'Active' : 'Inactive'}
            </Badge>
          </div>
          <div className="text-secondary-xs">
            {o.position || 'No position'} · {o.default_station || 'No station'} · {o.phone_number || 'No phone'}
          </div>
          {o.department_head_id && (
            <div className="text-secondary-xs">
              Head: {p.headLabelMap.get(o.department_head_id) ?? 'Assigned'}
            </div>
          )}
          <div className="row-between-wrap u-padding-top-4px">
            <span className="text-muted-xs">Order #{o.sort_order}</span>
            <div className="row-xs">
              <Button size="sm" variant="primary" onClick={() => p.onEdit(o, i)}>
                Edit
              </Button>
              {o.id && (
                <Button
                  size="sm"
                  disabled={p.busy === `o${i}`}
                  onClick={() => p.onToggleActive(o, i)}
                >
                  {o.is_active ? 'Deactivate' : 'Reactivate'}
                </Button>
              )}
              {(!o.id || !o.is_active) && (
                <Button
                  size="sm"
                  variant="danger-soft"
                  onClick={() => p.onDelete(o, i)}
                >
                  Delete
                </Button>
              )}
            </div>
          </div>
        </div>
      ))}
    </>
  );
}

export function SetupOperatorsDesktopTable(p: {
  filteredOperators: IndexedSetupOp[];
  headLabelMap: Map<string, string>;
  busy: string;
  onEdit: (op: SetupOp, index: number) => void;
  onToggleActive: (op: SetupOp, index: number) => void;
  onDelete: (op: SetupOp, index: number) => void;
}) {
  return (
    <table className="data-table data-table-sticky">
      <thead>
        <tr>
          <th>#</th>
          <th>Order</th>
          <th>Full name</th>
          <th>Position</th>
          <th>Phone</th>
          <th>Default station</th>
          <th>Assigned Head</th>
          <th>Status</th>
          <th className="text-right">Actions</th>
        </tr>
      </thead>
      <tbody>
        {p.filteredOperators.length === 0 ? (
          <tr>
            <td colSpan={9} className="text-center text-secondary-sm u-padding-20px">
              No operators match your current search or filter.
            </td>
          </tr>
        ) : (
          p.filteredOperators.map(({ o, i }) => (
            <tr key={o.id ?? `n${i}`}>
              <td className="text-secondary-xs font-bold tabular-nums">#{i + 1}</td>
              <td className="tabular-nums">{o.sort_order}</td>
              <td className="font-bold">{o.full_name}</td>
              <td className="text-secondary-sm">{o.position || '—'}</td>
              <td className="text-secondary-sm tabular-nums">{o.phone_number || '—'}</td>
              <td className="text-secondary-sm">{o.default_station || '—'}</td>
              <td className="text-secondary-sm">
                {o.department_head_id ? (p.headLabelMap.get(o.department_head_id) ?? 'Assigned') : '— Unassigned —'}
              </td>
              <td>
                <Badge tone={o.is_active ? 'ok' : 'neutral'} size="sm">
                  {o.is_active ? 'Active' : 'Inactive'}
                </Badge>
              </td>
              <td className="text-right u-white-space-nowrap">
                <div className="row-xs" style={{ justifyContent: 'flex-end' }}>
                  <Button size="sm" onClick={() => p.onEdit(o, i)}>
                    Edit
                  </Button>
                  {o.id && (
                    <Button
                      size="sm"
                      disabled={p.busy === `o${i}`}
                      onClick={() => p.onToggleActive(o, i)}
                    >
                      {o.is_active ? 'Deactivate' : 'Reactivate'}
                    </Button>
                  )}
                  {(!o.id || !o.is_active) && (
                    <Button
                      size="sm"
                      variant="danger-soft"
                      onClick={() => p.onDelete(o, i)}
                    >
                      Delete
                    </Button>
                  )}
                </div>
              </td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}

export function SetupOperatorSlideOver(p: {
  editingOp: { index: number | null; draft: SetupOp } | null;
  setEditingOp: Dispatch<SetStateAction<{ index: number | null; draft: SetupOp } | null>>;
  busy: string;
  opFormErr: string;
  headOptions: Person[];
  onSubmit: (e: FormEvent) => void;
  onToggleActive: (op: SetupOp, index: number) => void;
}) {
  const { editingOp, setEditingOp } = p;
  return (
    <SlideOver
      open={editingOp !== null}
      onClose={() => !p.busy && setEditingOp(null)}
      asForm
      onSubmit={p.onSubmit}
      busy={p.busy === 'op-drawer'}
      titleId="operator-slideover-title"
      title={editingOp?.index === null ? 'Add Operator' : 'Edit Operator'}
      subtitle={
        editingOp?.draft.id
          ? 'Changes save directly to the operator directory.'
          : 'Create a new operator profile for scheduling and field logs.'
      }
      footer={
        <>
          {editingOp?.draft.id && editingOp.index !== null && (
            <Button
              size="sm"
              style={{ marginRight: 'auto' }}
              disabled={p.busy === 'op-drawer' || p.busy === `o${editingOp.index}`}
              onClick={() => {
                const targetIdx = editingOp.index!;
                const nextActive = !editingOp.draft.is_active;
                setEditingOp((cur) => (cur ? { ...cur, draft: { ...cur.draft, is_active: nextActive } } : cur));
                p.onToggleActive(editingOp.draft, targetIdx);
              }}
            >
              {editingOp.draft.is_active ? 'Deactivate' : 'Reactivate'}
            </Button>
          )}
          <Button onClick={() => setEditingOp(null)} disabled={p.busy === 'op-drawer'}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={p.busy === 'op-drawer'}>
            {p.busy === 'op-drawer' ? 'Saving…' : 'Save Operator'}
          </Button>
        </>
      }
    >
      {editingOp && (
        <>
          <FormField label="Full name *">
            <input
              className="input"
              required
              value={editingOp.draft.full_name}
              onChange={(e) =>
                setEditingOp((cur) =>
                  cur ? { ...cur, draft: { ...cur.draft, full_name: e.target.value } } : cur,
                )
              }
            />
          </FormField>
          <div className="form-grid-sm">
            <FormField label="Order">
              <input
                className="input"
                type="number"
                value={editingOp.draft.sort_order}
                onChange={(e) =>
                  setEditingOp((cur) =>
                    cur ? { ...cur, draft: { ...cur.draft, sort_order: +e.target.value || 1 } } : cur,
                  )
                }
              />
            </FormField>
            <FormField label="Position">
              <input
                className="input"
                value={editingOp.draft.position ?? ''}
                onChange={(e) =>
                  setEditingOp((cur) =>
                    cur ? { ...cur, draft: { ...cur.draft, position: e.target.value } } : cur,
                  )
                }
              />
            </FormField>
          </div>
          <div className="form-grid-sm">
            <FormField label="Phone">
              <input
                className="input"
                value={editingOp.draft.phone_number ?? ''}
                onChange={(e) =>
                  setEditingOp((cur) =>
                    cur ? { ...cur, draft: { ...cur.draft, phone_number: e.target.value } } : cur,
                  )
                }
              />
            </FormField>
            <FormField label="Default station">
              <input
                className="input"
                value={editingOp.draft.default_station ?? ''}
                onChange={(e) =>
                  setEditingOp((cur) =>
                    cur ? { ...cur, draft: { ...cur.draft, default_station: e.target.value } } : cur,
                  )
                }
              />
            </FormField>
          </div>
          <FormField label="Assigned Head">
            <select
              className="input"
              value={editingOp.draft.department_head_id ?? ''}
              onChange={(e) =>
                setEditingOp((cur) =>
                  cur
                    ? { ...cur, draft: { ...cur.draft, department_head_id: e.target.value || null } }
                    : cur,
                )
              }
            >
              <option value="">— Unassigned —</option>
              {p.headOptions.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.full_name ?? h.id}
                  {h.job_title ? ` (${h.job_title})` : ''}
                </option>
              ))}
            </select>
          </FormField>
          {p.opFormErr && (
            <div role="alert" className="field-error">
              {p.opFormErr}
            </div>
          )}
        </>
      )}
    </SlideOver>
  );
}
