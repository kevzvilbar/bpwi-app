'use client';

import TankCleaningChecklist from './print/TankCleaningChecklist';
import type { DailyActivityRow } from '@/lib/activity-types';
import { formatPrintDate } from '@/lib/date';
import { resolveActivityPhotoUrl } from '@/lib/activity-media';
import {
  DEFAULT_TANK_CLEANING_CONCLUSION,
  DEFAULT_TANK_CLEANING_OBJECTIVE,
  computeTankDowntime,
  evaluateTankWaterQuality,
  formatTankReportNumber,
  hydrateTankCleaningDetails,
} from '@/lib/tank-cleaning-types';
import { normalizePulloutTimeHHMM } from '@/lib/well-pullout-types';
import {
  PrintSectionHeader,
  PrintStatusTag,
  ReportLetterhead,
  ReportSignatureGrid,
  formatReportPrintedTs,
  type PrintStatusTone,
} from '@/components/ReportSheetPrimitives';

type LookupOp = { id: string; full_name: string; position: string | null };

interface TankCleaningReportSheetProps {
  activity: DailyActivityRow;
  orgName: string;
  areaLabel: string;
  leadOp: LookupOp | null;
  crewOps: LookupOp[];
  verifiedByName?: string | null;
  verifiedByTitle?: string | null;
  verifiedAt?: string | null;
  preparedSignatureUrl?: string | null;
  verifiedSignatureUrl?: string | null;
}

function formatTime12h(raw: string): string {
  const hhmm = normalizePulloutTimeHHMM(raw);
  if (!hhmm) return raw.trim();
  const [hStr, mStr] = hhmm.split(':');
  const h24 = Number(hStr);
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${mStr} ${ampm}`;
}

/** Derives the Manila "HH:MM" capture time from an uploaded photo's storage filename (`<epochMs>-<rand>.ext`). */
function photoTimeFromPath(path: string | null | undefined): string {
  const file = (path ?? '').split('/').pop() ?? '';
  const m = /^(\d{13})-/.exec(file);
  if (!m) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Manila',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(Number(m[1])));
  const hh = parts.find((x) => x.type === 'hour')?.value ?? '';
  const mm = parts.find((x) => x.type === 'minute')?.value ?? '';
  return hh && mm ? `${hh === '24' ? '00' : hh}:${mm}` : '';
}

export default function TankCleaningReportSheet({
  activity,
  orgName,
  areaLabel,
  leadOp,
  crewOps,
  verifiedByName = null,
  verifiedByTitle = null,
  verifiedAt = null,
  preparedSignatureUrl = null,
  verifiedSignatureUrl = null,
}: TankCleaningReportSheetProps) {
  const tc = hydrateTankCleaningDetails(activity.details ?? {});
  const evalRes = evaluateTankWaterQuality(tc);
  const reportNo = formatTankReportNumber(activity.activity_date, activity.id, tc.reportNo);
  const facilityName = activity.site_or_well || areaLabel || 'N/A';
  const gpsDisplay =
    activity.gps_lat != null && activity.gps_lng != null
      ? `${activity.gps_lat}, ${activity.gps_lng}`
      : 'N/A';
  const capacityDisplay = tc.tankCapacity.trim()
    ? `${tc.tankCapacity.trim()} ${tc.tankCapacityUnit}`
    : 'N/A';
  const tankDesc = [tc.tankId.trim() || activity.site_or_well || '', tc.tankType].filter(Boolean).join(' · ') || 'N/A';
  const startDateFmt = formatPrintDate(tc.dateStarted || activity.activity_date);
  const endDateFmt = formatPrintDate(tc.dateFinished || tc.dateStarted || activity.activity_date);
  const dateDisplay =
    startDateFmt && endDateFmt && startDateFmt !== endDateFmt
      ? `${startDateFmt} – ${endDateFmt}`
      : startDateFmt || 'N/A';

  const startHHMM = tc.timeStarted || (activity.started_at ? activity.started_at.slice(11, 16) : '');
  const endHHMM = tc.timeFinished || (activity.completed_at ? activity.completed_at.slice(11, 16) : '');
  const timeWindow =
    startHHMM || endHHMM
      ? `${startHHMM ? formatTime12h(startHHMM) : '—'} – ${endHHMM ? formatTime12h(endHHMM) : '—'}`
      : 'N/A';
  const downtimeDisplay =
    tc.totalDowntime.trim() ||
    computeTankDowntime(tc.dateStarted, tc.timeStarted, tc.dateFinished, tc.timeFinished, activity.activity_date) ||
    'N/A';

  const preparedByName = leadOp?.full_name ?? 'Unspecified';
  const preparedByRole = leadOp?.position ?? 'Field Operations Personnel';

  const seenIds = new Set<string>();
  const personnelList: Array<{ name: string; role: string }> = [];
  if (leadOp) {
    seenIds.add(leadOp.id);
    personnelList.push({
      name: leadOp.full_name,
      role: leadOp.position ? `${leadOp.position} (Technical Lead)` : 'Technical Lead',
    });
  }
  for (const op of crewOps) {
    if (seenIds.has(op.id)) continue;
    seenIds.add(op.id);
    personnelList.push({
      name: op.full_name,
      role: op.position || 'Maintenance / Operations Personnel',
    });
  }
  if (personnelList.length === 0) {
    personnelList.push({ name: 'Unspecified', role: 'Field Operations' });
  }

  const urls = activity.photo_urls ?? [];
  const paths = activity.photo_storage_paths ?? [];
  const startPhotoUrl = urls[0] ? resolveActivityPhotoUrl(urls[0], paths[0] ?? null) : '';
  const endIdx = urls.length >= 2 ? urls.length - 1 : -1;
  const endPhotoUrl =
    endIdx >= 0 && urls[endIdx] ? resolveActivityPhotoUrl(urls[endIdx], paths[endIdx] ?? null) : '';
  const isPurged = Boolean(activity.photos_purged_at);
  const purgedLabel = activity.photos_purged_at
    ? formatPrintDate(activity.photos_purged_at.slice(0, 10))
    : '';

  const waterRows = [
    {
      param: 'Free Residual Chlorine (mg/L)',
      pre: tc.chlorinePre,
      dis: tc.chlorineDisinfection,
      post: tc.chlorinePost,
      std: '0.30 – 1.50 mg/L',
      verdict: evalRes.chlorine,
    },
    {
      param: 'Turbidity (NTU)',
      pre: tc.turbidityPre,
      dis: 'N/A',
      post: tc.turbidityPost,
      std: '≤ 5.0 NTU',
      verdict: evalRes.turbidity,
    },
    {
      param: 'pH Level',
      pre: tc.phPre,
      dis: tc.phDisinfection,
      post: tc.phPost,
      std: '6.5 – 8.5',
      verdict: evalRes.ph,
    },
    {
      param: 'Odor & Appearance',
      pre: tc.odorPre,
      dis: 'N/A',
      post: tc.odorPost,
      std: 'Unobjectionable',
      verdict: evalRes.odor,
    },
  ];

  const inspectionRows = [
    { comp: 'Interior Walls & Floor', cond: tc.condWallsFloor, rem: tc.remWallsFloor },
    { comp: 'Roof, Ceiling & Manhole Hatch', cond: tc.condRoofHatch, rem: tc.remRoofHatch },
    { comp: 'Air Vents & Overflow Screen', cond: tc.condVentsScreen, rem: tc.remVentsScreen },
    { comp: 'Inlet, Outlet & Drain Valves', cond: tc.condValves, rem: tc.remValves },
    { comp: 'Access Ladder & Level Gauge', cond: tc.condLadderGauge, rem: tc.remLadderGauge },
  ];

  const clearanceText =
    evalRes.overall === 'CLEARED'
      ? 'Cleared for service'
      : evalRes.overall === 'HOLD'
        ? 'Hold — review required'
        : 'Pending verification';
  const clearanceTone: PrintStatusTone =
    evalRes.overall === 'CLEARED' ? 'ok' : evalRes.overall === 'HOLD' ? 'danger' : 'neutral';

  const renderPhotoCard = (
    title: string,
    imgUrl: string,
    timeRaw: string,
    remarks: string,
  ) => (
    <div className="paper-photo">
      <div className="paper-photo-heading">
        {title}
      </div>
      <div className="paper-photo-frame">
        {imgUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={imgUrl}
            alt={title}
            className="paper-photo-image"
          />
        ) : isPurged ? (
          <div className="paper-photo-message">
            <div className="paper-photo-title">
              PHOTO PURGED (30-DAY RETENTION POLICY)
            </div>
            <div>Automatically deleted on {purgedLabel} to conserve storage.</div>
          </div>
        ) : (
          <span className="paper-photo-missing">No photo attached</span>
        )}
      </div>
      <div className="paper-photo-info">
        <div><strong className="paper-ink">Time Taken:</strong> {timeRaw ? formatTime12h(timeRaw) : 'N/A'}</div>
        <div><strong className="paper-ink">GPS Coordinates:</strong> <span className="paper-tabular">{gpsDisplay}</span></div>
        <div><strong className="paper-ink">Remarks:</strong> {remarks.trim() || '—'}</div>
      </div>
    </div>
  );

  return (
    <div className="paper-tank">
      <ReportLetterhead
        variant="calm"
        orgName={orgName}
        eyebrow={`${orgName || 'BP Waterworks, Inc.'} · Operational Maintenance & Water Quality Assurance`}
        title="Tank Cleaning & Sanitation Accomplishment Report"
        refCode={reportNo}
        dateLabel={`Date: ${formatPrintDate(activity.activity_date)}`}
        rightSlot={<PrintStatusTag label={clearanceText} tone={clearanceTone} />}
      />

      {/* Metadata Summary Table */}
      <table className="paper-table paper-table-lined">
        <tbody>
          <tr>
            <th className="paper-meta-label-column">Facility / Site Name</th>
            <td className="paper-meta-value-column paper-strong">{facilityName}</td>
            <th className="paper-meta-label-column">Report No.</th>
            <td className="paper-meta-value-column paper-strong">{reportNo}</td>
          </tr>
          <tr>
            <th>GPS Coordinates</th>
            <td>{gpsDisplay}</td>
            <th>Tank Capacity</th>
            <td>{capacityDisplay}</td>
          </tr>
          <tr>
            <th>Tank ID &amp; Type</th>
            <td>{tankDesc}</td>
            <th>Date Conducted</th>
            <td>{dateDisplay}</td>
          </tr>
          <tr>
            <th>Time Window</th>
            <td>{timeWindow}</td>
            <th>Total Downtime</th>
            <td>{downtimeDisplay}</td>
          </tr>
          <tr>
            <th>Prepared By</th>
            <td colSpan={3}>
              <strong>{preparedByName}</strong> ({preparedByRole})
            </td>
          </tr>
          {verifiedByName && (
            <tr>
              <th>Verified By</th>
              <td colSpan={3}>
                <strong>{verifiedByName}</strong>
                {verifiedByTitle ? ` (${verifiedByTitle})` : ''}
                {verifiedAt ? ` · Verified ${formatReportPrintedTs(verifiedAt)}` : ''}
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {/* 1. Objective */}
      <div>
        <PrintSectionHeader title="1. Objective" />
        <div className="paper-tank-notes">
          {tc.objective || DEFAULT_TANK_CLEANING_OBJECTIVE}
        </div>
      </div>

      {/* 2. Scope of Work & Execution Summary */}
      <div>
        <PrintSectionHeader title="2. Scope of Work & Execution Summary" />
        <TankCleaningChecklist details={tc} />
      </div>

      {/* 3. Water Quality & Disinfection Log */}
      <div>
        <PrintSectionHeader title="3. Water Quality & Disinfection Log (PNSDW Standard)" />
        <table className="paper-table paper-table-lined">
          <thead>
            <tr>
              <th>Parameter</th>
              <th className="paper-center">Pre-Cleaning</th>
              <th className="paper-center">Disinfection</th>
              <th className="paper-center">Post-Cleaning</th>
              <th className="paper-center">Target Standard</th>
              <th className="paper-center paper-status-column">Status</th>
            </tr>
          </thead>
          <tbody>
            {waterRows.map((r) => (
              <tr key={r.param}>
                <td className="paper-strong">{r.param}</td>
                <td className="paper-center">{r.pre || '—'}</td>
                <td className="paper-center">{r.dis || '—'}</td>
                <td className="paper-center paper-strong">{r.post || '—'}</td>
                <td className="paper-center">{r.std}</td>
                <td className="paper-center">
                  {r.verdict === 'PASS' ? (
                    <PrintStatusTag label="Pass" tone="ok" />
                  ) : r.verdict === 'FAIL' ? (
                    <PrintStatusTag label="Fail" tone="danger" />
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="paper-disinfection">
          <strong className="paper-ink">Disinfectant Used:</strong> {tc.disinfectantUsed || 'N/A'} ·{' '}
          <strong className="paper-ink">Total Quantity Used:</strong> {tc.disinfectantQuantity || 'N/A'}
        </div>
      </div>

      {/* 4. Physical Inspection & Observations */}
      <div className="paper-keep">
        <PrintSectionHeader title="4. Physical Inspection & Observations" />
        <table className="paper-table paper-table-lined">
          <thead>
            <tr>
              <th className="paper-facility-column">Facility Component</th>
              <th className="paper-condition-column paper-center">Condition</th>
              <th>Remarks / Findings</th>
            </tr>
          </thead>
          <tbody>
            {inspectionRows.map((row) => (
              <tr key={row.comp}>
                <td className="paper-strong">{row.comp}</td>
                <td className="paper-center paper-strong">{row.cond || '—'}</td>
                <td>{row.rem || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="paper-callout paper-inspection-callout">
          <strong>Conclusion &amp; Recommendations:</strong>{' '}
          {tc.conclusionRecommendations.trim() || activity.notes || DEFAULT_TANK_CLEANING_CONCLUSION}
          {tc.nextScheduledCleaningDate.trim() && (
            <div className="paper-inspection-note">
              <strong>Next Scheduled Cleaning Date:</strong>{' '}
              {formatPrintDate(tc.nextScheduledCleaningDate)}
            </div>
          )}
        </div>
      </div>

      {/* 5. Manpower Involved */}
      <div className="paper-keep">
        <PrintSectionHeader title="5. Manpower Involved" />
        <table className="paper-table paper-table-lined">
          <thead>
            <tr>
              <th className="paper-index-column paper-center">No.</th>
              <th className="paper-person-column">Personnel Name</th>
              <th>Designation / Role</th>
            </tr>
          </thead>
          <tbody>
            {personnelList.map((person, idx) => (
              <tr key={`${person.name}-${idx}`}>
                <td className="paper-center">{idx + 1}</td>
                <td className="paper-strong">{person.name}</td>
                <td>{person.role}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 6. Photo Documentation (Start & End) */}
      <div className="paper-keep">
        <PrintSectionHeader title="6. Photo Documentation (Start & End)" />
        <div className="paper-photos">
          {renderPhotoCard(
            'Start of Activity (Pre-Cleaning / Initial Condition)',
            startPhotoUrl,
            tc.startPhotoTime || photoTimeFromPath(paths[0]) || startHHMM,
            tc.startPhotoRemarks,
          )}
          {renderPhotoCard(
            'End of Activity (Post-Cleaning / Sanitized Condition)',
            endPhotoUrl,
            tc.endPhotoTime || (endIdx >= 0 ? photoTimeFromPath(paths[endIdx]) : '') || endHHMM,
            tc.endPhotoRemarks,
          )}
        </div>
        <div className="paper-photo-note">
          Retention Policy: Attached field photos are automatically deleted 30 days after upload to conserve storage.
        </div>
      </div>

      {/* 7. Sign-Off & Verification */}
      <div className="paper-keep">
        <PrintSectionHeader title="7. Sign-Off & Verification" />
        <ReportSignatureGrid
          variant="calm"
          lineHeight={30}
          gap={20}
          marginTop={8}
          fontSize={10}
          entries={[
            {
              topLabel: 'Prepared By',
              signatureUrl: preparedSignatureUrl,
              signatureAlt: 'Prepared by signature',
              printedName: preparedByName,
              roleTitle: 'Prepared By',
              subtitle: `${preparedByRole} · Date: __________`,
            },
            {
              topLabel: 'Noted By',
              signatureUrl: verifiedSignatureUrl,
              signatureAlt: 'Verified by signature',
              printedName: tc.notedByName.trim() || verifiedByName?.trim() || ' ',
              roleTitle: 'Noted By',
              subtitle: verifiedByName
                ? tc.notedByName.trim() && tc.notedByName.trim().toLowerCase() !== verifiedByName.trim().toLowerCase()
                  ? `Technical Head / Supervisor · Verified by ${verifiedByName}${verifiedAt ? ` (${formatReportPrintedTs(verifiedAt)})` : ''}`
                  : `${verifiedByTitle || 'Technical Head / Supervisor'}${verifiedAt ? ` · Verified ${formatReportPrintedTs(verifiedAt)}` : ''}`
                : 'Technical Head / Supervisor · Date: __________',
            },
            {
              topLabel: 'Approved By',
              printedName: tc.approvedByName || ' ',
              roleTitle: 'Approved By',
              subtitle: 'Manager / Unit Head · Date: __________',
            },
          ]}
        />
      </div>
    </div>
  );
}
