'use client';

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  resolvePositionDisplayName,
  wouldCreateCycle,
  type OrgColorTheme,
  type OrgOperatorLite,
  type OrgPositionRow,
  type OrgTier,
  type OrgUserLite,
} from '@/lib/org-chart';
import { deleteOrgPosition, restructureOrgPositions, saveOrgPosition, updateOrgChartMetaRpc } from '@/lib/browser/org-chart';
import {
  OrgAbsorbModal,
  OrgHeaderModal,
  OrgPositionModal,
  type OrgChartMeta,
} from '@/components/OrgChartModals';
import {
  DEFAULT_META,
  lineageOf,
  THEME_STYLES,
} from '@/components/OrgChartConnectors';
import OrgChartDesktopCanvas from '@/components/OrgChartDesktopCanvas';
import OrgChartMobileTree, { type OrgCardVariant } from '@/components/OrgChartMobileTree';
import { buildPrintDocumentTitle, printDocument } from '@/lib/print-document';

interface Props {
  orgId: string;
  role: string;
  canEdit: boolean;
  isAdmin: boolean;
  initialPositions: OrgPositionRow[];
  users: OrgUserLite[];
  operators: OrgOperatorLite[];
  initialMeta?: Partial<OrgChartMeta> | null;
  /** The saved header could not be read; saving would replace it with defaults. */
  metaLoadFailed?: boolean;
  migrationMissing?: boolean;
  error?: string;
}

export default function OrgChart(p: Props) {
  const [positions, setPositions] = useState<OrgPositionRow[]>(p.initialPositions);
  const [editMode, setEditMode] = useState<boolean>(false);
  const [showArchived, setShowArchived] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    p.error ? { kind: 'err', text: p.error } : null,
  );

  const [meta, setMeta] = useState<OrgChartMeta>({
    title: p.initialMeta?.title || DEFAULT_META.title,
    subtitle: p.initialMeta?.subtitle || DEFAULT_META.subtitle,
    legend1: p.initialMeta?.legend1 || DEFAULT_META.legend1,
    legend2: p.initialMeta?.legend2 || DEFAULT_META.legend2,
  });
  const [editingHeader, setEditingHeader] = useState<boolean>(false);
  const [draftMeta, setDraftMeta] = useState<OrgChartMeta>(meta);

  useEffect(() => {
    if (p.initialMeta) return;
    try {
      const raw = localStorage.getItem(`bpwi-org-meta-${p.orgId}`);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<OrgChartMeta>;
        setMeta((cur) => ({ ...cur, ...parsed }));
        setDraftMeta((cur) => ({ ...cur, ...parsed }));
      }
    } catch {
      // ignore localStorage read errors
    }
  }, [p.initialMeta, p.orgId]);

  const [editingPos, setEditingPos] = useState<Partial<OrgPositionRow> | null>(null);
  const [absorbOpen, setAbsorbOpen] = useState<boolean>(false);
  const [absorbSourceId, setAbsorbSourceId] = useState<string>('');
  const [absorbTargetId, setAbsorbTargetId] = useState<string>('');
  const [archiveSource, setArchiveSource] = useState<boolean>(true);

  const usersById = useMemo(() => new Map(p.users.map((u) => [u.id, u])), [p.users]);
  const opsById = useMemo(() => new Map(p.operators.map((o) => [o.id, o])), [p.operators]);

  const activePositions = useMemo(
    () => positions.filter((pos) => (showArchived ? true : pos.is_active)).sort((a, b) => a.sort_order - b.sort_order),
    [positions, showArchived],
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const matchedPositionIds = useMemo(() => {
    if (!normalizedQuery) return null;
    const set = new Set<string>();
    for (const pos of activePositions) {
      const { name } = resolvePositionDisplayName(pos, usersById, opsById);
      const hay = `${name} ${pos.title} ${pos.department_group} ${pos.shift_badge ?? ''}`.toLowerCase();
      if (hay.includes(normalizedQuery)) set.add(pos.id);
    }
    return set;
  }, [activePositions, normalizedQuery, usersById, opsById]);

  const executives = useMemo(() => activePositions.filter((x) => x.tier === 'executive'), [activePositions]);
  const supportGroup = useMemo(() => activePositions.filter((x) => x.tier === 'support'), [activePositions]);
  const heads = useMemo(() => activePositions.filter((x) => x.tier === 'head'), [activePositions]);
  const leadmen = useMemo(() => activePositions.filter((x) => x.tier === 'leadman'), [activePositions]);
  const staff = useMemo(() => activePositions.filter((x) => x.tier === 'staff'), [activePositions]);

  const execIds = useMemo(() => new Set(executives.map((e) => e.id)), [executives]);
  const execDirectStaff = useMemo(
    () => staff.filter((s) => s.parent_position_id && execIds.has(s.parent_position_id)),
    [staff, execIds],
  );

  const headColumns = useMemo(() => {
    return heads.map((head) => {
      const myLeadmenIds = new Set(
        leadmen.filter((l) => l.parent_position_id === head.id || l.secondary_parent_id === head.id).map((l) => l.id),
      );
      const myStaff = staff.filter(
        (s) => s.parent_position_id === head.id || (s.parent_position_id && myLeadmenIds.has(s.parent_position_id)),
      );
      const byGroup = new Map<string, OrgPositionRow[]>();
      for (const s of myStaff) {
        const g = s.department_group || head.department_group || 'TEAM';
        const list = byGroup.get(g) ?? [];
        list.push(s);
        byGroup.set(g, list);
      }
      const groups = Array.from(byGroup.entries());
      return { head, groups, span: Math.max(1, groups.length) };
    });
  }, [heads, leadmen, staff]);

  const totalTeamCols = useMemo(
    () => Math.max(1, headColumns.reduce((sum, col) => sum + col.span, 0)),
    [headColumns],
  );

  const assignedStaffIds = useMemo(() => {
    const ids = new Set<string>(execDirectStaff.map((s) => s.id));
    for (const col of headColumns) {
      for (const [, list] of col.groups) {
        for (const s of list) ids.add(s.id);
      }
    }
    return ids;
  }, [execDirectStaff, headColumns]);

  const orphanStaff = useMemo(
    () => staff.filter((s) => !assignedStaffIds.has(s.id)),
    [staff, assignedStaffIds],
  );

  async function saveHeaderMeta() {
    const next: OrgChartMeta = {
      title: draftMeta.title.trim() || DEFAULT_META.title,
      subtitle: draftMeta.subtitle.trim() || DEFAULT_META.subtitle,
      legend1: draftMeta.legend1.trim(),
      legend2: draftMeta.legend2.trim(),
    };
    setBusy(true);
    setMsg(null);
    const { error } = await updateOrgChartMetaRpc(p.orgId, { ...next });
    setBusy(false);
    if (error) {
      // Keep the editor open with the typed values so nothing looks saved when it was not.
      setMsg({ kind: 'err', text: error });
      return;
    }
    setMeta(next);
    try {
      localStorage.setItem(`bpwi-org-meta-${p.orgId}`, JSON.stringify(next));
    } catch {
      // ignore
    }
    setEditingHeader(false);
    setMsg({ kind: 'ok', text: 'Chart header updated.' });
  }

  async function savePosition() {
    if (!editingPos || !editingPos.title?.trim()) {
      setMsg({ kind: 'err', text: 'Position title is required.' });
      return;
    }
    if (editingPos.id && wouldCreateCycle(positions, editingPos.id, editingPos.parent_position_id ?? null)) {
      setMsg({ kind: 'err', text: 'Invalid reporting line: this would create a circular hierarchy.' });
      return;
    }
    setBusy(true);
    setMsg(null);

    const payload = {
      organization_id: p.orgId,
      title: editingPos.title.trim(),
      department_group: (editingPos.department_group ?? 'OPERATIONS').trim() || 'OPERATIONS',
      tier: (editingPos.tier ?? 'staff') as OrgTier,
      parent_position_id: editingPos.parent_position_id || null,
      secondary_parent_id: editingPos.secondary_parent_id || null,
      holder_user_id: editingPos.is_vacant ? null : (editingPos.holder_user_id || null),
      holder_operator_id: editingPos.is_vacant ? null : (editingPos.holder_operator_id || null),
      fallback_name: editingPos.is_vacant ? null : (editingPos.fallback_name?.trim() || null),
      shift_badge: editingPos.shift_badge?.trim() || null,
      color_theme: (editingPos.color_theme ?? 'slate') as OrgColorTheme,
      is_vacant: Boolean(editingPos.is_vacant),
      is_active: editingPos.is_active ?? true,
      sort_order: Number(editingPos.sort_order ?? 0),
    };

    const res = await saveOrgPosition(payload, editingPos.id ?? null);

    setBusy(false);
    if (res.error || !res.data) {
      setMsg({ kind: 'err', text: res.error ?? 'Failed to save position.' });
      return;
    }
    const saved = res.data;
    setPositions((prev) => (prev.some((x) => x.id === saved.id) ? prev.map((x) => (x.id === saved.id ? saved : x)) : [...prev, saved]));
    setEditingPos(null);
    setMsg({ kind: 'ok', text: `Saved "${saved.title}".` });
  }

  async function deletePosition(posId: string) {
    setBusy(true);
    const { error } = await deleteOrgPosition(posId);
    setBusy(false);
    if (error) {
      setMsg({ kind: 'err', text: error });
      return;
    }
    setPositions((prev) => prev.filter((x) => x.id !== posId));
    setEditingPos(null);
    setMsg({ kind: 'ok', text: 'Position removed.' });
  }

  async function runAbsorbDepartment() {
    if (!absorbSourceId || !absorbTargetId || absorbSourceId === absorbTargetId) {
      setMsg({ kind: 'err', text: 'Select two different department heads to merge/absorb.' });
      return;
    }
    setBusy(true);
    setMsg(null);
    const targetHead = positions.find((x) => x.id === absorbTargetId);
    const res = await restructureOrgPositions({
      orgId: p.orgId,
      sourceId: absorbSourceId,
      targetId: absorbTargetId,
      archiveSource,
    });
    setBusy(false);
    if (res.error) {
      setMsg({ kind: 'err', text: res.error });
      return;
    }
    if (res.positions) setPositions(res.positions);
    setAbsorbOpen(false);
    setMsg({ kind: 'ok', text: `Restructured ${res.movedCount} position(s) under ${targetHead?.title ?? 'target head'}.` });
  }

  function renderPersonCard(
    pos: OrgPositionRow,
    variant: OrgCardVariant = 'row',
    opts?: { staffCount?: number; parentTheme?: OrgColorTheme; centered?: boolean },
  ) {
    const { name } = resolvePositionDisplayName(pos, usersById, opsById);
    const theme = THEME_STYLES[pos.color_theme] ?? THEME_STYLES.slate;
    const isSolidHeader = pos.tier === 'executive' || pos.tier === 'head';
    const isNightCard = pos.color_theme === 'amber' && !isSolidHeader;
    const isCrossTheme =
      !isSolidHeader &&
      !isNightCard &&
      pos.color_theme !== 'slate' &&
      Boolean(opts?.parentTheme) &&
      pos.color_theme !== opts?.parentTheme;
    const editable = editMode && p.canEdit;
    const showCount = pos.tier === 'head' && !pos.is_vacant && opts?.staffCount !== undefined;
    const isMatch = matchedPositionIds ? matchedPositionIds.has(pos.id) : false;
    const isDimmed = matchedPositionIds ? !isMatch : false;

    const className = [
      'org-card',
      variant === 'row' && 'org-card--row',
      variant === 'support' && 'org-card--support',
      variant === 'bridge' && 'org-card--bridge',
      variant === 'executive' && 'org-card--executive',
      (opts?.centered ?? (variant === 'executive' || variant === 'head')) && 'org-card--centered',
      isSolidHeader && !pos.is_vacant && 'org-card--solid',
      pos.is_vacant ? 'org-card--vacant' : isNightCard && 'org-card--night',
      !pos.is_active && 'org-card--archived',
      editable && 'org-card--editable',
      isMatch && 'org-card--match',
      isDimmed && 'org-card--dimmed',
    ]
      .filter(Boolean)
      .join(' ');

    const vars = {
      '--org-bg': isSolidHeader ? theme.bg : undefined,
      '--org-fg': isSolidHeader ? theme.fg : undefined,
      '--org-shift-fg': pos.color_theme === 'amber' ? 'var(--warn-fg)' : theme.badgeFg,
      '--lineage': opts?.parentTheme ? lineageOf(opts.parentTheme).bg : undefined,
    } as CSSProperties;

    return (
      <div
        key={pos.id}
        className={className}
        style={vars}
        onClick={() => editable && setEditingPos({ ...pos })}
        onKeyDown={
          editable
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setEditingPos({ ...pos });
                }
              }
            : undefined
        }
        role={editable ? 'button' : undefined}
        tabIndex={editable ? 0 : undefined}
        title={editable ? `Click to edit ${name} (${pos.title})` : undefined}
      >
        <div className="org-card__body">
          {pos.tier === 'executive' && <div className="org-card__eyebrow">{pos.department_group}</div>}
          <div className="org-card__name">{name}</div>
          <div className="org-card__subrow">
            <span className="org-card__role">
              {pos.title}
              {!pos.is_active ? ' · Archived' : ''}
            </span>
            {pos.shift_badge && (
              <span className={`org-shift${isCrossTheme ? ' org-shift--cross' : ''}`}>
                {pos.shift_badge}
              </span>
            )}
          </div>
          {showCount && (
            <span className="org-card__count">
              {opts!.staffCount} {opts!.staffCount === 1 ? 'person' : 'people'}
            </span>
          )}
        </div>
      </div>
    );
  }

  const openHeaderEditor = () => {
    if (p.metaLoadFailed) {
      setMsg({ kind: 'err', text: 'Could not load the saved chart header, so it cannot be edited. Reload to try again.' });
      return;
    }
    setDraftMeta(meta);
    setEditingHeader(true);
  };

  return (
    <div className="stack-md org-page">
      <div className="no-print card card-pad-sm org-toolbar">
        <div>
          <h1 className="page-title">Master Organizational Chart</h1>
          <span className="text-secondary-xs">
            Heads &amp; Up · Auto-updates when heads resign or new heads sign up
          </span>
        </div>

        <div className="org-toolbar__actions">
          <div className="org-search">
            <svg className="org-search__icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              type="search"
              className="org-search__input"
              placeholder="Find name, role, or shift…"
              aria-label="Filter org chart by name, role, or shift"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                className="org-search__clear"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
            )}
          </div>
          {matchedPositionIds && (
            <span className="org-search__count" role="status" aria-live="polite">
              {matchedPositionIds.size} {matchedPositionIds.size === 1 ? 'match' : 'matches'}
            </span>
          )}
          {p.canEdit && (
            <>
              <button
                type="button"
                className={`btn ${editMode ? 'btn-primary' : ''}`}
                onClick={() => setEditMode((v) => !v)}
              >
                {editMode ? 'Done Editing' : 'Edit Org Chart'}
              </button>
              {editMode && (
                <>
                  <button type="button" className="btn" onClick={openHeaderEditor}>Edit Header</button>
                  <button
                    type="button"
                    className="btn btn-add"
                    onClick={() =>
                      setEditingPos({
                        title: '',
                        department_group: 'OPERATIONS',
                        tier: 'staff',
                        parent_position_id: heads[0]?.id ?? executives[0]?.id ?? null,
                        secondary_parent_id: null,
                        holder_user_id: null,
                        holder_operator_id: null,
                        fallback_name: '',
                        shift_badge: '7AM–4PM',
                        color_theme: 'slate',
                        is_vacant: false,
                        is_active: true,
                        sort_order: positions.length * 5,
                      })
                    }
                  >
                    + Add Position
                  </button>
                  {p.isAdmin && (
                    <button type="button" className="btn" onClick={() => setAbsorbOpen(true)}>
                      Restructure / Absorb Dept
                    </button>
                  )}
                  <label className="row-xs text-sm">
                    <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
                    Show archived
                  </label>
                </>
              )}
            </>
          )}
          <button
            type="button"
            className="btn"
            onClick={() =>
              printDocument({
                title: buildPrintDocumentTitle(['BPWI_Org_Chart', meta.title]),
                preset: 'a4-landscape',
              })
            }
          >
            Print / Save PDF
          </button>
        </div>
      </div>

      {p.migrationMissing && (
        <div className="no-print card card-pad-sm text-sm org-alert org-alert--warn">
          Run migration <code>supabase/migrations/015_org_chart.sql</code> in Supabase SQL Editor to enable and seed the editable Organizational Chart.
        </div>
      )}

      {msg && (
        <div
          className={`no-print card card-pad-xs text-sm org-alert ${msg.kind === 'err' ? 'org-alert--err' : 'org-alert--ok'}`}
          role="alert"
        >
          {msg.text}
        </div>
      )}

      {editMode && p.canEdit && (
        <div className="no-print text-secondary-sm org-edit-tip">
          Tip: Click the header or any person below to edit titles, shift schedules, reporting parents, or assign/vacate occupants.
        </div>
      )}

      {/* Visual Org Chart Canvas (Desktop) */}
      <OrgChartDesktopCanvas
        meta={meta}
        editMode={editMode}
        canEdit={p.canEdit}
        totalPositions={activePositions.length}
        totalTeamCols={totalTeamCols}
        executives={executives}
        supportGroup={supportGroup}
        execDirectStaff={execDirectStaff}
        headColumns={headColumns}
        leadmen={leadmen}
        orphanStaff={orphanStaff}
        renderPersonCard={renderPersonCard}
        onOpenHeaderEditor={openHeaderEditor}
      />

      {/* Mobile Vertical Org Tree (<= 640px) */}
      <OrgChartMobileTree
        meta={meta}
        editMode={editMode}
        canEdit={p.canEdit}
        executives={executives}
        supportGroup={supportGroup}
        execDirectStaff={execDirectStaff}
        headColumns={headColumns}
        leadmen={leadmen}
        orphanStaff={orphanStaff}
        positionsCount={activePositions.length}
        renderPersonCard={renderPersonCard}
        onOpenHeaderEditor={openHeaderEditor}
        onAddPositionUnderHead={setEditingPos}
      />

      {editingHeader && (
        <OrgHeaderModal
          draftMeta={draftMeta}
          busy={busy}
          onChange={setDraftMeta}
          onCancel={() => setEditingHeader(false)}
          onSave={saveHeaderMeta}
        />
      )}

      {editingPos && (
        <OrgPositionModal
          editingPos={editingPos}
          positions={positions}
          users={p.users}
          operators={p.operators}
          usersById={usersById}
          opsById={opsById}
          busy={busy}
          onChange={setEditingPos}
          onCancel={() => setEditingPos(null)}
          onSave={savePosition}
          onDelete={deletePosition}
        />
      )}

      {absorbOpen && p.isAdmin && (
        <OrgAbsorbModal
          heads={heads}
          usersById={usersById}
          opsById={opsById}
          absorbSourceId={absorbSourceId}
          absorbTargetId={absorbTargetId}
          archiveSource={archiveSource}
          busy={busy}
          onSourceChange={setAbsorbSourceId}
          onTargetChange={setAbsorbTargetId}
          onArchiveChange={setArchiveSource}
          onCancel={() => setAbsorbOpen(false)}
          onConfirm={runAbsorbDepartment}
        />
      )}
    </div>
  );
}
