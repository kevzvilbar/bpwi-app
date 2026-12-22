'use client';

import Image from 'next/image';
import type { CSSProperties, ReactNode } from 'react';
import { countHeadTeam, type OrgColorTheme, type OrgPositionRow } from '@/lib/org-chart';
import type { OrgChartMeta } from '@/components/OrgChartModals';
import { lineageOf } from '@/components/OrgChartConnectors';

export interface OrgChartHeadColumn {
  head: OrgPositionRow;
  groups: Array<[string, OrgPositionRow[]]>;
  span: number;
}

export type OrgCardVariant = 'executive' | 'head' | 'bridge' | 'support' | 'row' | 'standalone';

/** Mobile vertical hierarchical layout for the organizational chart (<= 640px). */
export default function OrgChartMobileTree({
  meta,
  editMode,
  canEdit,
  executives,
  supportGroup,
  execDirectStaff,
  headColumns,
  leadmen,
  orphanStaff,
  positionsCount,
  renderPersonCard,
  onOpenHeaderEditor,
  onAddPositionUnderHead,
}: {
  meta: OrgChartMeta;
  editMode: boolean;
  canEdit: boolean;
  executives: OrgPositionRow[];
  supportGroup: OrgPositionRow[];
  execDirectStaff: OrgPositionRow[];
  headColumns: OrgChartHeadColumn[];
  leadmen: OrgPositionRow[];
  orphanStaff: OrgPositionRow[];
  positionsCount: number;
  renderPersonCard: (
    pos: OrgPositionRow,
    variant?: OrgCardVariant,
    opts?: { staffCount?: number; parentTheme?: OrgColorTheme; centered?: boolean },
  ) => ReactNode;
  onOpenHeaderEditor: () => void;
  onAddPositionUnderHead: (draft: Partial<OrgPositionRow>) => void;
}) {
  return (
    <div className="responsive-cards">
      {/* Chart Header Card */}
      <div
        className={`card org-mobile-head${editMode && canEdit ? ' org-head--editable' : ''}`}
        onClick={() => editMode && canEdit && onOpenHeaderEditor()}
      >
        <div className="org-mobile-head__row">
          <Image src="/bpwi-logo.svg" alt="BPWI Logo" className="org-mobile-head__logo" width={40} height={30} unoptimized loading="eager" />
          <div className="u-min-width-0 u-flex-1">
            <div className="org-mobile-head__title">{meta.title}</div>
            <div className="text-secondary-sm">{meta.subtitle}</div>
          </div>
          {editMode && canEdit && (
            <button
              type="button"
              className="no-print btn btn-sm u-flex-shrink-0"
              onClick={(e) => {
                e.stopPropagation();
                onOpenHeaderEditor();
              }}
              title="Edit chart header & legends"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
              </svg>
              Edit
            </button>
          )}
        </div>
        {(meta.legend1 || meta.legend2) && (
          <div className="org-legend">
            <span className="org-legend__stat">
              {positionsCount} {positionsCount === 1 ? 'position' : 'positions'}
            </span>
            {meta.legend1 && <span className="org-legend__item">{meta.legend1}</span>}
            {meta.legend2 && <span className="org-legend__item org-legend__item--night">{meta.legend2}</span>}
          </div>
        )}
      </div>

      {/* Tier 1: Executive + Support Group + Direct Staff */}
      <div className="card u-8b82064">
        <div className="section-eyebrow">Executive</div>
        <div className="u-display-grid-gap-8px">
          {executives.map((ex) => renderPersonCard(ex, 'executive', { centered: false }))}
        </div>

        {supportGroup.length > 0 && (
          <div className="org-mobile-support">
            <div className="org-support__head">
              <span>Support Group</span>
              <span>Advisory &amp; control</span>
            </div>
            <div className="org-team__list">
              {supportGroup.map((s) => renderPersonCard(s, 'row'))}
            </div>
          </div>
        )}

        {execDirectStaff.length > 0 && (
          <div className="u-display-grid-gap-6px">
            <div className="section-eyebrow">Direct Reports</div>
            {execDirectStaff.map((s) => renderPersonCard(s, 'standalone'))}
          </div>
        )}
      </div>

      {/* Tier 2 & 3: Department Heads -> Leadmen -> Crew Groups */}
      {headColumns.map(({ head, groups }) => {
        const headLeadmen = leadmen.filter((l) => l.parent_position_id === head.id);
        const lineage = lineageOf(head.color_theme);
        const lineageVars = { '--lineage': lineage.bg, '--lineage-ink': lineage.ink } as CSSProperties;
        return (
          <div key={`m-${head.id}`} className="card u-8b82064">
            {renderPersonCard(head, 'head', {
              staffCount: countHeadTeam(groups, headLeadmen.length),
              centered: false,
            })}

            {headLeadmen.length > 0 && (
              <div className="org-mobile-branch">
                <div className="section-eyebrow">Leadman / Bridge</div>
                {headLeadmen.map((lm) => renderPersonCard(lm, 'bridge', { parentTheme: head.color_theme }))}
              </div>
            )}

            <div className="org-mobile-branch">
              {groups.length > 0 ? (
                groups.map(([groupName, members]) => (
                  <div key={`m-${head.id}-${groupName}`} className="org-team" style={lineageVars}>
                    <div className="org-team__header">
                      <span className="org-team__label">{groupName}</span>
                      <span className="org-team__count">{members.length}</span>
                    </div>
                    <div className="org-team__list">
                      {members.map((m) => renderPersonCard(m, 'row', { parentTheme: head.color_theme }))}
                    </div>
                  </div>
                ))
              ) : (
                <div className="org-team org-team--empty text-muted-xs" style={lineageVars}>
                  No staff assigned yet
                </div>
              )}
            </div>

            {editMode && canEdit && (
              <button
                type="button"
                className="btn btn-sm btn-add"
                onClick={() =>
                  onAddPositionUnderHead({
                    title: '',
                    department_group: head.department_group || 'OPERATIONS',
                    tier: 'staff',
                    parent_position_id: head.id,
                    secondary_parent_id: null,
                    holder_user_id: null,
                    holder_operator_id: null,
                    fallback_name: '',
                    shift_badge: '7AM–4PM',
                    color_theme: 'slate',
                    is_vacant: false,
                    is_active: true,
                    sort_order: positionsCount * 5,
                  })
                }
              >
                + Add Position under {head.department_group || head.title}
              </button>
            )}
          </div>
        );
      })}

      {orphanStaff.length > 0 && (
        <div className="org-orphan-box">
          <div className="section-eyebrow">Unassigned / Other Nodes</div>
          <div className="u-display-grid-gap-6px">
            {orphanStaff.map((s) => renderPersonCard(s, 'standalone'))}
          </div>
        </div>
      )}
    </div>
  );
}
