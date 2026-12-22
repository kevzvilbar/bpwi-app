'use client';

import Image from 'next/image';
import type { CSSProperties, ReactNode } from 'react';
import { countHeadTeam, type OrgColorTheme, type OrgPositionRow } from '@/lib/org-chart';
import type { OrgChartMeta } from '@/components/OrgChartModals';
import { BusConnector, lineageOf, StemDown } from '@/components/OrgChartConnectors';
import type { OrgCardVariant, OrgChartHeadColumn } from '@/components/OrgChartMobileTree';

/** Desktop architectural org-chart blueprint canvas (> 640px & print). */
export default function OrgChartDesktopCanvas({
  meta,
  editMode,
  canEdit,
  totalPositions,
  totalTeamCols,
  executives,
  supportGroup,
  execDirectStaff,
  headColumns,
  leadmen,
  orphanStaff,
  renderPersonCard,
  onOpenHeaderEditor,
}: {
  meta: OrgChartMeta;
  editMode: boolean;
  canEdit: boolean;
  totalPositions: number;
  totalTeamCols: number;
  executives: OrgPositionRow[];
  supportGroup: OrgPositionRow[];
  execDirectStaff: OrgPositionRow[];
  headColumns: OrgChartHeadColumn[];
  leadmen: OrgPositionRow[];
  orphanStaff: OrgPositionRow[];
  renderPersonCard: (
    pos: OrgPositionRow,
    variant?: OrgCardVariant,
    opts?: { staffCount?: number; parentTheme?: OrgColorTheme; centered?: boolean },
  ) => ReactNode;
  onOpenHeaderEditor: () => void;
}) {
  const deptGridTemplate = `repeat(${totalTeamCols}, minmax(225px, 1fr))`;

  return (
    <div className="responsive-table-wrap">
      <div className="org-canvas scroll-x">
        <div
          onClick={() => editMode && canEdit && onOpenHeaderEditor()}
          className={`org-head${editMode && canEdit ? ' org-head--editable' : ''}`}
          title={editMode && canEdit ? 'Click to edit chart title, subtitle, and shift legends' : undefined}
        >
          <div className="org-head__id">
            <Image src="/bpwi-logo.svg" alt="BPWI Logo" className="org-head__logo" width={46} height={36} unoptimized loading="eager" />
            <div>
              <div className="row-sm">
                <span className="org-head__title">{meta.title}</span>
                {editMode && canEdit && (
                  <button
                    type="button"
                    className="no-print btn btn-xs"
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
              <div className="org-head__sub">{meta.subtitle}</div>
            </div>
          </div>

          <div className="org-legend">
            <span className="org-legend__stat">
              {totalPositions} {totalPositions === 1 ? 'position' : 'positions'}
            </span>
            {(meta.legend1 || meta.legend2) && <span className="org-legend__sep" aria-hidden="true" />}
            {meta.legend1 && <span className="org-legend__item">{meta.legend1}</span>}
            {meta.legend2 && <span className="org-legend__item org-legend__item--night">{meta.legend2}</span>}
          </div>
        </div>

        {/* Tier 1: Executive + Support Group + Direct Staff */}
        <div className="org-exec-grid">
          <div />
          <div className="org-exec-center">
            <div className="org-exec-box">
              {executives.map((ex) => renderPersonCard(ex, 'executive'))}
            </div>
          </div>

          <div className="org-exec-side">
            {supportGroup.length > 0 && (
              <div className="org-support-wrap">
                <div className="org-support-link" aria-hidden="true" />
                <div className="org-support">
                  <div className="org-support__head">
                    <span>Support Group</span>
                    <span>Advisory &amp; control</span>
                  </div>
                  <div className="org-support__list">
                    {supportGroup.map((s) => renderPersonCard(s, 'support'))}
                  </div>
                </div>
              </div>
            )}
            {execDirectStaff.length > 0 && (
              <div className="org-direct-staff">
                {execDirectStaff.map((s) => renderPersonCard(s, 'standalone'))}
              </div>
            )}
          </div>
        </div>

        <StemDown height={22} />

        <BusConnector
          items={headColumns.map((col) => ({ key: `stem-${col.head.id}`, span: col.span }))}
          gridTemplateColumns={deptGridTemplate}
          height={20}
          dotColors={headColumns.map((col) => lineageOf(col.head.color_theme).bg)}
        />

        {/* Tier 2 & 3: Department Heads + Optional Leadman Bridge + Team Roster Panels */}
        <div className="org-dept-grid" style={{ gridTemplateColumns: deptGridTemplate }}>
          {headColumns.map(({ head, groups }) => {
            const headLeadmen = leadmen.filter((l) => l.parent_position_id === head.id);
            const lineage = lineageOf(head.color_theme);
            const lineageVars = { '--lineage': lineage.bg, '--lineage-ink': lineage.ink } as CSSProperties;
            return (
              <div key={head.id} className="org-dept-col" style={{ gridColumn: `span ${Math.max(1, groups.length)}` }}>
                {renderPersonCard(head, 'head', { staffCount: countHeadTeam(groups, headLeadmen.length) })}

                {headLeadmen.length > 0 && (
                  <>
                    <StemDown height={14} />
                    <div className="org-leadman-row">
                      {headLeadmen.map((lm) => (
                        <div key={lm.id} className="org-leadman-slot">
                          {renderPersonCard(lm, 'bridge', { parentTheme: head.color_theme })}
                        </div>
                      ))}
                    </div>
                  </>
                )}

                <StemDown height={14} />

                {groups.length > 0 ? (
                  <>
                    {groups.length > 1 && (
                      <BusConnector
                        items={groups.map(([gName]) => ({ key: `substem-${head.id}-${gName}` }))}
                        gridTemplateColumns={`repeat(${groups.length}, 1fr)`}
                        height={16}
                        dotColors={groups.map(() => lineage.bg)}
                      />
                    )}
                    <div className="org-subteam-grid" style={{ gridTemplateColumns: `repeat(${groups.length}, 1fr)` }}>
                      {groups.map(([groupName, members]) => (
                        <div key={`${head.id}-${groupName}`} className="org-team" style={lineageVars}>
                          <div className="org-team__header">
                            <span className="org-team__label">{groupName}</span>
                            <span className="org-team__count">{members.length}</span>
                          </div>
                          <div className="org-team__list">
                            {members.map((m) => renderPersonCard(m, 'row', { parentTheme: head.color_theme }))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="org-team org-team--empty text-muted-xs" style={lineageVars}>
                    No staff assigned yet
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {orphanStaff.length > 0 && (
          <div className="org-orphan-box">
            <div className="section-eyebrow">Unassigned / Other Nodes</div>
            <div className="row-wrap">{orphanStaff.map((s) => renderPersonCard(s, 'standalone'))}</div>
          </div>
        )}
      </div>
    </div>
  );
}
