'use client';

import {
  canEditIncidentReport,
  formatIncidentPrintDate,
  formatIncidentPrintTime,
  getIncidentStatusMeta,
  type IncidentReportRow,
} from '@/lib/incident-reports';
import { Badge, Card } from '@/components/ui';

interface IncidentReportListProps {
  reports: readonly IncidentReportRow[];
  userId: string;
  userRole: string;
  canViewAll: boolean;
  onOpenReview: (row: IncidentReportRow) => void;
  onOpenEdit: (row: IncidentReportRow) => void;
}

export default function IncidentReportList({
  reports,
  userId,
  userRole,
  canViewAll,
  onOpenReview,
  onOpenEdit,
}: IncidentReportListProps) {
  return (
    <>
      <Card className="inc-desktop-table-wrap">
        <table className="inc-table">
          <thead>
            <tr>
              <th>Date &amp; Time</th>
              <th>Involved Employee(s)</th>
              <th>Location / Site</th>
              <th>Incident Summary</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {reports.map((row) => {
              const meta = getIncidentStatusMeta(row.status);
              const editable = canEditIncidentReport(row, { userId, role: userRole });
              return (
                <tr key={row.id}>
                  <td className="inc-date-cell">
                    <div className="font-bold">{formatIncidentPrintDate(row.incident_date)}</div>
                    {row.incident_time && (
                      <div className="text-secondary-xs">{formatIncidentPrintTime(row.incident_time)}</div>
                    )}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="inc-row-title-btn"
                      onClick={() => onOpenReview(row)}
                    >
                      {row.involved_employees || 'Untitled Incident'}
                    </button>
                    <div className="text-secondary-xs">
                      {[row.position, row.division_dept].filter(Boolean).join(' · ') || '—'}
                    </div>
                  </td>
                  <td>
                    <div>{row.location}</div>
                    {row.site_or_well && (
                      <div className="text-secondary-xs">{row.site_or_well}</div>
                    )}
                  </td>
                  <td className="inc-summary-cell">
                    <div className="inc-summary-clamp">
                      {row.incident_details || 'Draft in progress…'}
                    </div>
                    {row.status === 'returned' && row.return_note && (
                      <div className="inc-return-inline">Returned: {row.return_note}</div>
                    )}
                  </td>
                  <td>
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                    {row.status === 'noted' && row.noted_by_name && (
                      <div className="text-secondary-xs">By {row.noted_by_name}</div>
                    )}
                  </td>
                  <td className="inc-actions-cell">
                    <div className="inc-actions-group">
                      <button
                        type="button"
                        className="btn btn-xs"
                        onClick={() => onOpenReview(row)}
                      >
                        {row.status === 'submitted' && canViewAll ? 'Review / Print' : 'View / Print'}
                      </button>
                      {editable && (
                        <button
                          type="button"
                          className="btn btn-xs"
                          onClick={() => onOpenEdit(row)}
                        >
                          {row.status === 'returned' || row.status === 'noted' ? 'Revise' : 'Edit'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      <div className="inc-mobile-cards">
        {reports.map((row) => {
          const meta = getIncidentStatusMeta(row.status);
          const editable = canEditIncidentReport(row, { userId, role: userRole });
          return (
            <Card key={row.id} className="inc-mobile-card">
              <div className="inc-mobile-card-head">
                <div>
                  <button
                    type="button"
                    className="inc-row-title-btn"
                    onClick={() => onOpenReview(row)}
                  >
                    {row.involved_employees || 'Untitled Incident'}
                  </button>
                  <div className="text-secondary-xs">
                    {[row.position, row.division_dept].filter(Boolean).join(' · ') || '—'}
                  </div>
                </div>
                <Badge tone={meta.tone}>{meta.label}</Badge>
              </div>

              <div className="inc-mobile-card-meta">
                <span>{formatIncidentPrintDate(row.incident_date)}</span>
                {row.incident_time && <span>{formatIncidentPrintTime(row.incident_time)}</span>}
                <span>{row.location}</span>
              </div>

              <div className="inc-summary-cell">
                <div className="inc-summary-clamp">
                  {row.incident_details || 'Draft in progress…'}
                </div>
                {row.status === 'returned' && row.return_note && (
                  <div className="inc-return-inline">Returned: {row.return_note}</div>
                )}
              </div>

              <div className="inc-mobile-card-actions">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onOpenReview(row)}
                >
                  {row.status === 'submitted' && canViewAll ? 'Review / Print' : 'View / Print'}
                </button>
                {editable && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onOpenEdit(row)}
                  >
                    {row.status === 'returned' || row.status === 'noted' ? 'Revise' : 'Edit'}
                  </button>
                )}
              </div>
            </Card>
          );
        })}
      </div>
    </>
  );
}
